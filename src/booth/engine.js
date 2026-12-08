import { createStickerReactions, expressionScores, normalizeReaction } from "./stickerReactions.js";
/* Bộ máy photo booth (JS thuần, React chỉ hiển thị giao diện):
   nguồn ảnh (camera / ảnh chọn từ máy), vòng vẽ khung ngắm, thu phóng + dời ảnh (kéo, chụm hai ngón, cuộn chuột),
   tỉ lệ khung như điện thoại: mặc định 9:16 (toàn màn hình như TikTok / Reels), đổi được 3:4 (ảnh camera), 1:1; xoay dọc / ngang
   (điện thoại: tự theo chiều máy),
   góc rộng, bám mặt (MediaPipe) + làm đẹp (WebGL, dự phòng canvas 2D), hẹn giờ (tắt / 3 / 5 / 10 giây), flash,
   chụp ảnh theo độ phân giải thật của camera như điện thoại (Chrome / Edge Android: ảnh tĩnh đầy đủ cảm biến qua ImageCapture, vd. 4032×3024;
   máy khác: khung hình camera ở mức cao nhất xin được; ảnh chọn từ máy giữ độ phân giải gốc; tối đa 4032 px, tối thiểu cạnh ngắn 1080 px),
   quay video 1080p như điện thoại (1080×1920 / 1920×1080, từ chính khung ngắm: có khung + làm đẹp, kèm tiếng từ micro;
   MP4 nếu trình duyệt hỗ trợ, không thì WebM), lưu / chia sẻ. Khung xem trước khi chụp ảnh chạy ở cạnh ngắn 720 px cho mượt.
   Giao diện đọc trạng thái qua subscribe / getSnapshot (useSyncExternalStore).
   close() dừng mọi thứ đang chạy (vòng vẽ, camera, hẹn giờ, đếm ngược, flash, rVFC, URL ảnh); attach() trả về hàm gỡ listener.
   Ảnh chỉ nằm trên máy người dùng (không gửi lên máy chủ): lưu về máy hoặc chia sẻ qua bảng chia sẻ của điện thoại. */
import { render as glRender } from "./beautyGL.js";
import { faceState, faceLoad, faceDetect } from "./face.js";
import { BX_DEF, loadBeauty, storeBeauty, prepShape, applyBeauty } from "./beauty.js";
import { LOOKS, defaultLook, cleanLook, resolveLook, glLook } from "./looks.js";
import {
  VI,
  FONTS,
  DEFAULT_TITLE,
  frameInfo,
  loadArt,
  drawFrame,
  coverRect,
  roundRect,
} from "./frames.js";
import { drawMakeup, hasMakeup } from "./makeup.js";
import { FILTERS, filterMatrix, filterCss } from "./filters.js";
import { getEffect, drawSaigonTradeCheeks, drawEffectStickers } from "./effects.js";
import { BRAND } from "../config.js";

let stillId = 0; /* mã ảnh tĩnh cho bộ đệm texture của WebGL (một context cho cả trang) */
const mkc = () => document.createElement("canvas");
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** Chạy lại animation CSS của el (gỡ rồi gắn lại class) */
function restartAnim(el, c) {
  if (!el) return;
  el.classList.remove(c);
  void el.offsetWidth;
  el.classList.add(c);
}
function saveBlob(blob, fname) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fname;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const pad = (n) => String(n).padStart(2, "0");
/* bộ lọc màu đã chọn (giữ cho lần sau): { k, a } */
const FILTER_STORE = "st_filter";
function loadFilter() {
  try {
    const o = JSON.parse(localStorage.getItem(FILTER_STORE) || "null");
    if (o && FILTERS.some((f) => f[0] === o.k))
      return { k: o.k, a: Math.max(0, Math.min(100, +o.a || 0)) };
  } catch (e) {
    /* bỏ qua */
  }
  return { k: "none", a: 80 };
}
function storeFilter(k, a) {
  try {
    localStorage.setItem(FILTER_STORE, JSON.stringify({ k, a }));
  } catch (e) {
    /* bỏ qua */
  }
}
const fileName = (ext = "jpg") => {
  const d = new Date();
  return (
    "saigontrade-secc-" +
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    "-" +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds()) +
    "." +
    ext
  );
};
export const TIMERS = [0, 3, 5, 10];
/* tỉ lệ khung như camera điện thoại: [cạnh ngắn, cạnh dài] khi cầm dọc; xoay ngang thì đổi chiều */
export const RATIOS = { "3:4": [3, 4], "9:16": [9, 16], "1:1": [1, 1] };
const RATIO_ORDER = ["9:16", "3:4", "1:1"];
const mq = (q) =>
  typeof window !== "undefined" && window.matchMedia ? window.matchMedia(q) : null;
const TOUCH = !!(mq("(pointer: coarse)") && mq("(pointer: coarse)").matches),
  LANDQ = mq("(orientation: landscape)");
// Nhớ cấu hình mở được qua các lần mount Booth để tránh khởi động lại camera nhiều lần.
const mobileCameraAttempts = new Map();

/** Nhận diện thiết bị di động (điện thoại / máy tính bảng nhỏ) vs máy tính / laptop */
export const isMobileDevice = () => {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const touchQuery = mq("(pointer: coarse)");
  const hasTouch = (navigator.maxTouchPoints || 0) > 0 || (touchQuery && touchQuery.matches);
  return isMobileUA || (hasTouch && Math.min(window.innerWidth, window.innerHeight) < 768);
};

/** Kiểm tra màn hình hoặc thiết bị đang ở hướng nằm ngang (landscape) */
export const isLandscape = () => {
  if (typeof window === "undefined") return true;
  if (window.innerWidth && window.innerHeight && window.innerWidth > window.innerHeight) {
    return true;
  }
  try {
    if (window.matchMedia && window.matchMedia("(orientation: landscape)").matches) {
      return true;
    }
  } catch (e) {}
  if (window.screen && window.screen.orientation && window.screen.orientation.type) {
    return window.screen.orientation.type.includes("landscape");
  }
  if (typeof window.screen?.orientation?.angle === "number") {
    return (
      Math.abs(window.screen.orientation.angle) === 90 || window.screen.orientation.angle === 270
    );
  }
  if (typeof window.orientation !== "undefined") {
    return Math.abs(window.orientation) === 90 || window.orientation === 270;
  }
  return false;
};
const PREVIEW_SHORT = 720,
  VIDEO_SHORT = 720,
  MIN_SHORT = 1080,
  MAX_LONG = TOUCH ? 1920 : 3200;
/** Nhãn tỉ lệ theo chiều đang chọn: '3:4' ngang → '4:3' */
export const ratioLabel = (r, land) => (land && r !== "1:1" ? r.split(":").reverse().join(":") : r);
export const MAX_REC = 60; /* giây quay tối đa */
/* định dạng quay: MP4 (H.264 + AAC, mở được ở mọi nơi) nếu trình duyệt hỗ trợ, không thì WebM */
const REC_TYPES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];
const recType = () =>
  typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported
    ? REC_TYPES.find((x) => MediaRecorder.isTypeSupported(x)) || ""
    : "";

const MSG_INSECURE =
  "Trình duyệt chưa cho mở camera ở địa chỉ này. Bạn bấm nút ảnh (bên trái nút chụp) để chụp bằng camera máy hoặc chọn ảnh có sẵn nhé.";
const MSG_NOCAM =
  "Chưa mở được camera. Hãy cho phép quyền camera, hoặc bấm nút ảnh (bên trái nút chụp) để chọn ảnh có sẵn.";
const MSG_NOSRC = "Chưa có hình để chụp. Hãy cho phép camera hoặc chọn một ảnh.";
const MSG_BADIMG = "Không đọc được ảnh này, bạn thử ảnh khác nhé.";
const MSG_NOREC =
  "Trình duyệt này chưa quay video được. Bạn dùng Chrome, Edge hoặc Safari bản mới nhé.";
const MSG_RECCAM = "Quay video cần camera: hãy cho phép quyền camera.";
const SHARE_TEXT = "Ảnh chụp cùng " + DEFAULT_TITLE;

export function createBoothEngine() {
  const reactions = createStickerReactions();
  const saved = loadBeauty(),
    savedFilter = loadFilter();
  const S = {
    /* DOM (gắn ở attach) */
    view: null,
    ctx: null,
    vid: null,
    flashEl: null,
    pick: null,
    fx: { sfx() {}, toast() {} },
    /* nguồn ảnh */
    open: false,
    raf: 0,
    stream: null,
    facing: "user",
    dev: "",
    ultraTried: false,
    camSeq: 0,
    pickSeq: null,
    /* camera đang dùng: lật như gương (camera trước / webcam), deviceId hiện tại, deviceId trước khi bấm đổi camera */
    mirror: true,
    curDev: "",
    flipFrom: "",
    src: null,
    frame: "none",
    timer: 0,
    flash: false,
    counting: false,
    lastBlob: null,
    resUrl: "",
    title: "",
    info: frameInfo(""),
    lastName: "",
    /* chế độ ảnh / video; ghi hình: MediaRecorder trên luồng của canvas khung ngắm + micro */
    mode: "photo",
    rec: null,
    recOut: null,
    recChunks: [],
    recT0: 0,
    recIv: 0,
    recDrop: false,
    mic: null,
    lastKind: "photo",
    lastType: "image/jpeg",
    /* khổ khung: tỉ lệ + xoay ngang; camKey = kiểu luồng camera đang xin (đổi thì mở lại camera) */
    ratio: "9:16",
    land: typeof window !== "undefined" ? !isMobileDevice() || isLandscape() : false,
    camKey: "",
    lastW: 0,
    lastH: 0,
    /* thu phóng: z (≥ minZ = mức "thấy trọn khung hình"), px/py ∈ [-1, 1] dời ảnh; geom = phần ảnh thừa ra hai bên */
    z: 1,
    minZ: 1,
    zrMin: 1,
    wide: false,
    px: 0,
    py: 0,
    geom: { mx: 0, my: 0 },
    auto: false,
    tmp: mkc(),
    track: mkc(),
    frameSrc: null,
    /* làm đẹp */
    /* làm đẹp: mức từng mục (B), mẫu trang điểm đang chọn (look: son, má hồng, kiểu mi, kẻ mắt, phấn mắt, hai mí, kính áp tròng, tông da + lạnh/ấm) */
    B: saved.B,
    look: cleanLook(saved.look),
    lipHex: "",
    key: "smooth",
    effect: "none",
    baseState: null,
    beautyOn: true,
    ev: 0,
    focusTimer: null,
    /* bộ lọc màu: khoá, độ mạnh 0..100, ma trận màu tính sẵn */
    flt: savedFilter.k,
    fltA: savedFilter.a,
    fltM: filterMatrix(savedFilter.k),
    faces: [],
    faceVer: 0,
    miss: 0,
    faceFor: null,
    maskKey: "",
    dt: 8,
    frameN: 0,
    rv: false,
    rvH: 0,
    newFrame: true,
    q: 1,
    lt: 0,
    la: 30,
    ln: 0,
    cv: {
      soft: mkc(),
      glow: mkc(),
      wk: mkc(),
      ek: mkc(),
      maskLo: mkc(),
      skin: mkc(),
      white: mkc(),
      layer: mkc(),
    },
    /* hẹn giờ */
    timers: new Set(),
    cdIv: 0,
    hintT: 0,
  };

  /* ---- trạng thái giao diện (React đọc) ---- */
  let U = {
    frame: "none",
    key: "smooth",
    B: { ...S.B },
    look: { ...S.look },
    timer: 0,
    flash: false,
    wide: false,
    mode: "photo",
    rec: false,
    recSec: 0,
    resKind: "photo",
    ratio: "9:16",
    land: typeof window !== "undefined" ? !isMobileDevice() || isLandscape() : false,
    vw: typeof window !== "undefined" && (!isMobileDevice() || isLandscape()) ? 1280 : 720,
    vh: typeof window !== "undefined" && (!isMobileDevice() || isLandscape()) ? 720 : 1280,
    facing: "user",
    cams: 0,
    flt: S.flt,
    fltA: S.fltA,
    effect: "none",
    beautyOn: true,
    ev: 0,
    focus: null,
    z: 1,
    zMin: "1",
    res: false,
    resUrl: "",
    msg: "",
    note: "",
    hint: false,
    cd: 0,
    light: false,
  };
  const subs = new Set();
  function set(p) {
    let ch = false;
    for (const k in p)
      if (U[k] !== p[k]) {
        ch = true;
        break;
      }
    if (!ch) return;
    U = { ...U, ...p };
    subs.forEach((fn) => fn());
  }
  const later = (fn, ms) => {
    const t = setTimeout(() => {
      S.timers.delete(t);
      fn();
    }, ms);
    S.timers.add(t);
  };
  let sayTimer = null;
  const say = (t) => {
    if (sayTimer) {
      clearTimeout(sayTimer);
      sayTimer = null;
    }
    set({ msg: t || "" });
    if (t)
      sayTimer = setTimeout(() => {
        set({ msg: "" });
        sayTimer = null;
      }, 3200);
  };

  function srcSize() {
    if (S.frameSrc) return S.frameSrc;
    const im = S.src,
      v = S.vid;
    if (im)
      return {
        w: im.naturalWidth || im.width,
        h: im.naturalHeight || im.height,
        el: im,
        mirror: false,
      };
    if (v && v.readyState >= 2 && v.videoWidth)
      return { w: v.videoWidth, h: v.videoHeight, el: v, mirror: S.mirror };
    return null;
  }

  /** Khoá một frame camera ở độ phân giải preview: nhận diện và WebGL cùng đọc đúng canvas này. */
  function lockVideoFrame() {
    const v = S.vid;
    if (S.src || faceState() !== 2 || !v || v.readyState < 2 || !v.videoWidth) return null;
    const short = Math.min(v.videoWidth, v.videoHeight),
      k = Math.min(1, PREVIEW_SHORT / short);
    const w = Math.max(2, Math.round(v.videoWidth * k)),
      h = Math.max(2, Math.round(v.videoHeight * k)),
      cv = S.track;
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    cv.getContext("2d", { alpha: false }).drawImage(v, 0, 0, w, h);
    return { w, h, el: cv, mirror: S.mirror, synced: true };
  }

  /** Kiểm tra có đang bật tính năng nào cần nhận diện điểm mốc khuôn mặt hay không */
  function needFaceLandmarks() {
    if (S.effect && S.effect !== "none") return true;
    if (!S.beautyOn) return false;
    const B = S.B;
    if (
      (B.smooth || 0) > 0 ||
      (B.bright || 0) > 0 ||
      (B.rosy || 0) > 0 ||
      (B.blush || 0) > 0 ||
      (B.slim || 0) > 0 ||
      (B.eyes || 0) > 0 ||
      (B.lip || 0) > 0 ||
      (B.tone || 0) > 0
    )
      return true;
    return hasMakeup(B);
  }

  /* Bám mặt: nhịp dò AI tách rời (~22-24 FPS) kết hợp nội suy Lerp 60 FPS chuẩn TikTok,
     giúp luồng camera và shader làm đẹp luôn đạt 60 FPS không bao giờ bị drop frame. */
  let lastDetectTime = 0;
  function detect(src) {
    if (faceState() !== 2 || !src) return;
    if (!needFaceLandmarks()) {
      if (S.faces.length) {
        S.faces = [];
        reactions.reset();
        S.faceVer++;
      }
      return;
    }
    const now = performance.now(),
      still = src.el === S.src,
      vid = S.vid;
    if (still) {
      if (S.faceFor === S.src) return;
      S.faceFor = S.src;
      S.faces = [];
      reactions.reset();
    } else {
      if (S.faceFor) {
        S.faceFor = null;
        S.faces = [];
        reactions.reset();
      }
      if (!S.rv && vid.requestVideoFrameCallback) {
        S.rv = true;
        const cb = () => {
          S.newFrame = true;
          S.rvH = vid.requestVideoFrameCallback(cb);
        };
        cb();
      }
      if (S.rv && !S.newFrame) return; /* chỉ dò khi video có khung mới */
      /* Khóa nhịp AI ở 22-24 FPS (khoảng 42ms/lần) để CPU/GPU luôn rảnh rỗi phục vụ 60 FPS cho camera & shader */
      if (now - lastDetectTime < 42) return;
    }
    lastDetectTime = now;
    if (S.rv) S.newFrame = false;
    try {
      const r = faceDetect(src.el, now, true),
        L = (r && r.faceLandmarks) || [];
      if (!L.length) {
        if (++S.miss > 6 && S.faces.length) {
          S.faces = [];
          reactions.reset();
          S.faceVer++;
        }
        return;
      }
      S.miss = 0;
      const old = S.faces,
        used = {},
        nf = [];
      for (let fIdx = 0; fIdx < L.length; fIdx++) {
        const lm = L[fIdx],
          nPts = lm.length;
        const cx = (lm[234].x + lm[454].x) / 2,
          cy = (lm[10].y + lm[152].y) / 2;
        const fw = Math.hypot(lm[454].x - lm[234].x, lm[454].y - lm[234].y) || 0.3;
        let best = -1,
          bd = 0.25;
        for (let k = 0; k < old.length; k++) {
          if (used[k]) continue;
          const d = Math.hypot(old[k].cx - cx, old[k].cy - cy);
          if (d < bd) {
            bd = d;
            best = k;
          }
        }
        if (best >= 0 && old[best].p && old[best].p.length === nPts) {
          used[best] = 1;
          const fObj = old[best],
            oraw = fObj.raw;
          for (let i = 0; i < nPts; i++) {
            oraw[i][0] = lm[i].x;
            oraw[i][1] = lm[i].y;
          }
          fObj.seenAt = now;
          fObj.cx = cx;
          fObj.cy = cy;
          nf.push(fObj);
        } else {
          const P = new Array(nPts),
            raw = new Array(nPts);
          for (let i = 0; i < nPts; i++) {
            const qx = lm[i].x,
              qy = lm[i].y;
            P[i] = [qx, qy];
            raw[i] = [qx, qy];
          }
          nf.push({ p: P, makeup: P, raw, seenAt: now, cx, cy, cur: P });
        }
      }
      nf.forEach((face, index) => {
        face.expressions = expressionScores(r.faceBlendshapes?.[index]?.categories);
      });
      reactions.update(nf, getEffect(S.effect).stickers || [], now, { live: !S.src });
      S.faces = nf;
      S.faceVer++;
    } catch (e) {
      /* bỏ qua */
    }
    S.dt = S.dt * 0.8 + (performance.now() - now) * 0.2;
  }

  /* Nội suy mềm điểm mốc (Lerp) 60 FPS theo chuẩn TikTok:
     Dù AI dò ở 22-24 FPS thì các điểm mốc mặt và sticker vẫn lướt mượt mà ở 60 FPS */
  function lerpFaces() {
    const F = S.faces;
    if (!F || !F.length) return;
    const a = 0.42;
    for (let k = 0; k < F.length; k++) {
      const fObj = F[k],
        p = fObj.p,
        raw = fObj.raw;
      if (!p || !raw) continue;
      const n = Math.min(p.length, raw.length);
      for (let i = 0; i < n; i++) {
        p[i][0] += (raw[i][0] - p[i][0]) * a;
        p[i][1] += (raw[i][1] - p[i][1]) * a;
      }
      fObj.cur = p;
    }
  }

  /* giữ độ phân giải khung xem trước sắc nét chuẩn Full HD (chỉ giảm nhẹ xuống tối thiểu 0.85 nếu máy thực sự quá yếu < 18fps liên tục, và tự hồi phục về 1.0) */
  function perf() {
    const t = performance.now();
    if (S.lt) {
      const rawD = t - S.lt;
      if (rawD < 120) {
        S.la = S.la * 0.9 + rawD * 0.1;
        if (++S.ln > 36) {
          if (S.la > 55 && S.q > 0.85) {
            S.q = Math.max(0.85, +(S.q - 0.05).toFixed(2));
            S.ln = 0;
            S.la = 32;
          } else if (S.la < 24 && S.q < 1) {
            S.q = Math.min(1, +(S.q + 0.05).toFixed(2));
            S.ln = 0;
          }
        }
      }
    }
    S.lt = t;
  }
  /* WebGL làm đẹp (beautyGL.js): xử lý trực tiếp ở độ phân giải gốc của luồng camera (giống hệt trang /filter) để hình ảnh sắc nét tối đa */
  function glPrep(src, preview, need) {
    const B = S.B,
      bon = S.beautyOn;
    const sm = bon ? (B.smooth || 0) / 100 : 0;
    const br = bon ? (B.bright || 0) / 100 : 0;
    const ro = bon ? Math.min(1.0, ((B.rosy || 0) + (B.blush || 0) * 0.75) / 100) : 0;
    const gl = bon ? (B.glow || 0) / 100 : 0;
    const eyes = bon ? (B.eyes || 0) / 100 : 0;
    const slim = bon ? (B.slim || 0) / 100 : 0;
    const lip = bon ? (B.lip || 0) / 100 : 0;
    const toneAmt = bon ? (B.tone || 0) / 100 : 0;
    const fx = S.flt && S.flt !== "none" && S.fltM ? S.fltA / 100 : 0;
    const ev = S.ev || 0;
    if (
      sm <= 0.001 &&
      br <= 0.001 &&
      ro <= 0.001 &&
      gl <= 0.001 &&
      eyes <= 0.001 &&
      slim <= 0.001 &&
      lip <= 0.001 &&
      toneAmt <= 0.001 &&
      fx <= 0.001 &&
      Math.abs(ev) < 0.01
    ) {
      return src;
    }
    const still = src.el === S.src,
      F = S.faces;
    for (let i = 0; i < F.length; i++) F[i].cur = F[i].p;
    if (still && !S.src._stId) S.src._stId = ++stillId;
    /* Giữ nguyên độ phân giải HD gốc của camera (tối đa 1280px khi preview, giống trang /filter) để không phải scale 2 lần mỗi frame */
    const maxPrevW = 1280;
    const targetW = preview ? src.w : Math.max(src.w, Math.round(need));
    const ow = Math.max(
        64,
        Math.min(src.w, preview ? maxPrevW : MAX_LONG, Math.round(targetW * (preview ? S.q : 1))),
      ),
      oh = Math.round((ow * src.h) / src.w),
      g = glLook(S.look);
    const cv = glRender({
      el: src.el,
      w: src.w,
      h: src.h,
      still,
      key: still ? S.src._stId : 0,
      ow,
      oh,
      faces: faceState() === 2 ? F : [],
      ver: S.faceVer,
      sm,
      br,
      ro,
      gl,
      eyes,
      slim,
      lip,
      lipCol: g.lipCol,
      lipT: g.lipT,
      tone: g.tone,
      toneP: bon ? [toneAmt, g.toneM, g.toneS] : [0, 0, 0],
      temp: bon ? g.temp : 0,
      cm: S.fltM && S.fltM.cm,
      co: S.fltM && S.fltM.co,
      fx,
      fkey: S.flt,
      ev,
    });
    return cv ? { el: cv, w: ow, h: oh, mirror: src.mirror } : null;
  }
  /* Vẽ ảnh nguồn vào vùng area (bo góc / tròn) theo mức thu phóng + dời ảnh hiện tại, kèm làm đẹp */
  function paintPhoto(c, src, area, round) {
    const pv = c === S.ctx;
    const still = !!(src && src.el === S.src);
    const fullBleed =
      !round &&
      !(area.r > 0) &&
      area.x <= 0 &&
      area.y <= 0 &&
      area.w >= c.canvas.width &&
      area.h >= c.canvas.height;
    c.save();
    if (round) {
      c.beginPath();
      c.arc(area.x + area.w / 2, area.y + area.h / 2, area.w / 2, 0, Math.PI * 2);
      c.clip();
    } else if (!fullBleed) {
      roundRect(c, area.x, area.y, area.w, area.h, area.r || 0);
      c.clip();
    }
    if (src) {
      const r = coverRect(src.w, src.h, area.x, area.y, area.w, area.h),
        cx0 = area.x + area.w / 2,
        cy0 = area.y + area.h / 2;
      /* kc = tỉ lệ "thấy trọn khung hình" so với "phủ kín khung" (≤1): cho phép thu nhỏ tới mức thấy cả khung, phần trống được lấp bằng bản mờ của chính ảnh */
      const kc =
        Math.min(area.w / src.w, area.h / src.h) / Math.max(area.w / src.w, area.h / src.h);
      if (pv) S.minZ = kc;
      const z = Math.max(S.z, kc);
      const dw = r.dw * z,
        dh = r.dh * z,
        mx = Math.max(0, (dw - area.w) / 2),
        my = Math.max(0, (dh - area.h) / 2);
      if (pv) {
        S.geom.mx = mx;
        S.geom.my = my;
      }
      if (src.mirror) {
        c.translate(area.x * 2 + area.w, 0);
        c.scale(-1, 1);
      }
      if (dw < area.w - 1 || dh < area.h - 1) {
        const tw = 28,
          th = Math.max(8, Math.round((28 * area.h) / area.w)),
          rc = coverRect(src.w, src.h, 0, 0, tw, th),
          t = S.tmp;
        t.width = tw;
        t.height = th;
        t.getContext("2d").drawImage(src.el, rc.dx, rc.dy, rc.dw, rc.dh);
        c.imageSmoothingEnabled = true;
        c.imageSmoothingQuality = pv && !still ? "low" : "high";
        c.drawImage(t, area.x, area.y, area.w, area.h);
        c.fillStyle = "rgba(255,255,255,.18)";
        c.fillRect(area.x, area.y, area.w, area.h);
      }
      const gx = cx0 - dw / 2 + S.px * mx * (src.mirror ? -1 : 1),
        gy = cy0 - dh / 2 + S.py * my;
      if (pv) {
        detect(src);
        lerpFaces();
      }
      let s2 = glPrep(src, pv, dw);
      const usedGL = !!s2;
      if (!s2) {
        S.lipHex = glLook(S.look).lipHex;
        s2 = prepShape(S, src, pv);
      }
      /* máy không chạy WebGL: bộ lọc màu bằng CSS filter của canvas (nếu trình duyệt hỗ trợ) */
      const css = !usedGL && S.fltM && "filter" in c ? filterCss(S.flt, S.fltA / 100) : "";
      if (css && css !== "none") c.filter = css;
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = pv && !still ? "low" : "high";
      c.drawImage(s2.el, gx, gy, dw, dh);
      if (css && css !== "none") c.filter = "none";
      if (!usedGL && S.beautyOn) applyBeauty(S, c, s2, gx, gy, dw, dh, area);
      /* trang điểm 2D (chỉ chạy khi có bật phấn mắt / mắt cười / tạo khối / quầng thâm, hoặc khi máy không dùng được WebGL cho má hồng) */
      const need2DMakeup = !usedGL
        ? hasMakeup(S.B)
        : (S.B.shadow || 0) > 0 ||
          (S.B.aegyo || 0) > 0 ||
          (S.B.contour || 0) > 0 ||
          (S.B.eyebag || 0) > 0;
      if (S.beautyOn && faceState() === 2 && S.faces.length && need2DMakeup) {
        drawMakeup(
          c,
          S.faces,
          { x: gx, y: gy, w: dw, h: dh },
          S.B,
          {
            eyes: usedGL ? S.B.eyes / 100 : 0,
            slim: usedGL ? S.B.slim / 100 : 0,
            skipBlush: usedGL,
          },
          resolveLook(S.look),
        );
      }
      /* Hiệu ứng AR Stickers (Saigon Trade hoặc bộ lọc tự tạo) */
      if (faceState() === 2 && S.faces.length && S.effect !== "none") {
        drawEffectStickers(
          c,
          S.faces,
          { x: gx, y: gy, w: dw, h: dh },
          { eyes: usedGL ? S.B.eyes / 100 : 0, slim: usedGL ? S.B.slim / 100 : 0 },
          S.effect,
          src.mirror,
          S.src ? null : { runtime: reactions, now: performance.now() },
        );
      }
    } else {
      const g = c.createLinearGradient(area.x, area.y, area.x + area.w, area.y + area.h);
      g.addColorStop(0, "#34414f");
      g.addColorStop(1, "#1a222b");
      c.fillStyle = g;
      c.fillRect(area.x, area.y, area.w, area.h);
    }
    c.restore();
  }
  function compose(c, w, hh, kind, still) {
    const src = still || srcSize();
    drawFrame(c, w, hh, kind, (c2, area, round) => paintPhoto(c2, src, area, round), S.info);
  }
  function loop() {
    if (!S.open) return;
    perf();
    if (!U.res) {
      compose(S.ctx, S.view.width, S.view.height, S.frame);
    }
    if (Math.abs(S.zrMin - S.minZ) > 0.004) {
      S.zrMin = +S.minZ.toFixed(3);
      set({ zMin: S.minZ.toFixed(3) });
      if (S.z < S.minZ) zoomSet(S.minZ);
    }
    S.auto = false; /* mở camera: mặc định lấy rộng, đỡ cận mặt */
    S.raf = requestAnimationFrame(loop);
  }

  /** Lưu mức làm đẹp + màu / kiểu trang điểm cho lần sau */
  function saveLook() {
    storeBeauty(S.B, S.look);
  }

  /* ---- thu phóng + cắt ảnh ---- */
  function zoomSet(z) {
    S.z = Math.min(4, Math.max(S.minZ, z));
    S.px = clamp(S.px, -1, 1);
    S.py = clamp(S.py, -1, 1);
    S.zrMin = +S.minZ.toFixed(3);
    set({ z: S.z, zMin: S.minZ.toFixed(3), wide: S.wide });
  }
  function zoomReset(auto) {
    S.z = 1;
    S.px = 0;
    S.py = 0;
    S.auto = !!auto;
    zoomSet(1);
  }
  /* ---- khổ khung: tỉ lệ + xoay ---- */
  /** cỡ khung ngắm (cũng là cỡ video): cạnh ngắn 720 khi chụp ảnh, 1080 khi quay */
  function dims() {
    const [a, b] = RATIOS[S.ratio],
      s = S.mode === "video" ? VIDEO_SHORT : PREVIEW_SHORT,
      l = Math.round((s * b) / a);
    return S.land ? { w: l, h: s } : { w: s, h: l };
  }
  /** cỡ ảnh chụp: phần ảnh nguồn cắt đúng tỉ lệ (như điện thoại giữ nguyên độ phân giải cảm biến), cạnh dài ≤ 4032, cạnh ngắn ≥ 1080 */
  function outDims(src) {
    const [a, b] = RATIOS[S.ratio],
      A = S.land ? b / a : a / b;
    if (!src) {
      const d = dims();
      return { w: Math.round(d.w * 1.5), h: Math.round(d.h * 1.5) };
    }
    let cw = src.w,
      ch = src.h;
    if (cw / ch > A) cw = ch * A;
    else ch = cw / A;
    let k = Math.min(1, MAX_LONG / Math.max(cw, ch));
    if (Math.min(cw, ch) * k < MIN_SHORT) k = MIN_SHORT / Math.min(cw, ch);
    return { w: Math.round(cw * k), h: Math.round(ch * k) };
  }
  /** Khung hình camera chất lượng cao lúc bấm chụp: lấy trực tiếp từ video stream qua canvas sRGB
      để đảm bảo 100% khớp độ sáng (auto-exposure/gain), màu sắc và góc chụp với khung ngắm preview (WYSIWYG),
      loại bỏ hoàn toàn độ trễ trập và lỗi thiếu sáng của ImageCapture.takePhoto(). */
  function grabCameraStill() {
    if (S.src) return null;
    const v = S.vid;
    if (!v || v.readyState < 2 || !v.videoWidth) return null;
    const w = v.videoWidth,
      h = v.videoHeight;
    const cv = mkc();
    cv.width = w;
    cv.height = h;
    cv.getContext("2d", { alpha: false }).drawImage(v, 0, 0, w, h);
    return { w, h, el: cv, mirror: S.mirror, synced: true };
  }
  function applyDims() {
    const d = dims();
    if (S.view && (S.view.width !== d.w || S.view.height !== d.h)) {
      S.view.width = d.w;
      S.view.height = d.h;
    }
    set({ ratio: S.ratio, land: S.land, vw: d.w, vh: d.h });
  }
  /* luồng camera cần xin, theo tỉ lệ và chiều như app camera: 3:4 / 4:3 (trọn cảm biến, 1:1 cắt từ đây), 9:16 / 16:9 (như quay video) */
  const camKey = () => (S.land ? "L" : "P") + (S.ratio === "9:16" ? "169" : "43");
  function setShape(ratio, land) {
    if (S.rec || S.counting || !RATIOS[ratio]) return;
    const changed = ratio !== S.ratio || land !== S.land;
    const ratioChanged = ratio !== S.ratio;
    S.ratio = ratio;
    S.land = !!land;
    if (!changed) return;
    applyDims();
    zoomReset(!!S.stream && !S.src);
    /* Chỉ xin lại luồng camera khi tỉ lệ cảm biến thực sự đổi (3:4 <-> 9:16).
       Tuyệt đối KHÔNG xin lại camera khi chỉ xoay ngang/dọc vì sẽ gây ngắt stream, giật nháy đen và không chụp được */
    if (S.stream && ratioChanged && camKey() !== S.camKey) startCam();
  }
  function showHint() {
    set({ hint: true });
    clearTimeout(S.hintT);
    S.hintT = setTimeout(() => set({ hint: false }), 3800);
  }

  /* ---- camera ---- */
  function stopCam() {
    S.camSeq++; /* luồng đang xin dở (getUserMedia chưa trả) sẽ bị bỏ khi về */
    if (S.stream) {
      S.stream.getTracks().forEach((t) => t.stop());
      S.stream = null;
    }
    if (S.vid) S.vid.srcObject = null;
  }
  /* Góc rộng thật của phần cứng: iPhone có camera "Ultra Wide" mặt sau; Android cho thu nhỏ zoom camera nếu máy hỗ trợ */
  function hardWide() {
    try {
      const t = S.stream && S.stream.getVideoTracks()[0],
        cap = t && t.getCapabilities && t.getCapabilities();
      if (cap && cap.zoom && cap.zoom.min < 1)
        t.applyConstraints({ advanced: [{ zoom: cap.zoom.min }] }).catch(() => {});
    } catch (e) {
      /* bỏ qua */
    }
  }
  /* camera mở lại ở mức zoom phần cứng cũ (một số máy Android nhớ mức zoom): đưa về 1x như app camera, trừ khi đang bật Góc rộng */
  function lensAt1x(st) {
    try {
      const tr = st.getVideoTracks()[0],
        cap = tr.getCapabilities && tr.getCapabilities(),
        cur = tr.getSettings ? tr.getSettings().zoom : 0;
      if (!S.wide && cap && cap.zoom && cur > 1.01)
        tr.applyConstraints({ advanced: [{ zoom: Math.max(cap.zoom.min, 1) }] }).catch(() => {});
    } catch (e) {
      /* bỏ qua */
    }
  }
  /* Sau khi mở camera: biết camera nào (trước / sau) để lật như gương, đếm số camera (ẩn nút đổi khi chỉ có một),
     và nếu vừa bấm đổi camera mà trình duyệt vẫn trả đúng camera cũ (máy tính có nhiều webcam: không phân biệt trước / sau)
     thì chuyển sang camera kế tiếp trong danh sách */
  function afterCam(st) {
    const tr = st.getVideoTracks()[0],
      q = tr && tr.getSettings ? tr.getSettings() : {};
    S.mirror = q.facingMode ? q.facingMode === "user" : S.facing === "user" || !TOUCH;
    S.curDev = q.deviceId || "";
    if (q.facingMode === "user" || q.facingMode === "environment") S.facing = q.facingMode;
    set({ facing: S.facing });
    const md = navigator.mediaDevices;
    if (!md || !md.enumerateDevices) return;
    const from = S.flipFrom;
    S.flipFrom = "";
    md.enumerateDevices()
      .then((ds) => {
        const cams = ds.filter((d) => d.kind === "videoinput");
        set({ cams: cams.length });
        if (from && S.curDev && S.curDev === from && cams.length > 1 && S.open) {
          const i = cams.findIndex((d) => d.deviceId === S.curDev),
            next = cams[(i + 1) % cams.length];
          if (next && next.deviceId && next.deviceId !== S.curDev) {
            S.dev = next.deviceId;
            startCam();
          }
        }
      })
      .catch(() => {});
  }
  function findUltra(cb) {
    if (S.facing !== "environment" || !navigator.mediaDevices.enumerateDevices) {
      cb("");
      return;
    }
    navigator.mediaDevices
      .enumerateDevices()
      .then((ds) => {
        const u = ds.filter(
          (d) =>
            d.kind === "videoinput" &&
            /ultra|0[.,]5|wide/i.test(d.label) &&
            !/front|user/i.test(d.label),
        );
        const uw = u.filter((d) => /ultra|0[.,]5/i.test(d.label));
        cb((uw[0] || u[0] || {}).deviceId || "");
      })
      .catch(() => cb(""));
  }
  function startCam() {
    stopCam();
    say("");
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia || !window.isSecureContext) {
      say(MSG_INSECURE);
      if (S.pick) S.pick.setAttribute("capture", "user");
      return;
    }
    const my = S.camSeq,
      base = S.dev ? { deviceId: { exact: S.dev } } : { facingMode: S.facing };
    const vc = (w, h) => ({
      width: { ideal: w },
      height: { ideal: h },
      frameRate: { ideal: 30 },
      ...base,
    });
    const key = camKey(),
      CAM = { P43: [960, 1280], L43: [1280, 960], P169: [720, 1280], L169: [1280, 720] };
    const [iw, ih] = CAM[key],
      want = iw / ih,
      sensor = key.endsWith("169") ? 16 / 9 : 4 / 3;
    const vcA = (w, h, a, exact) => ({
      ...vc(w, h),
      aspectRatio: exact ? { exact: a } : { ideal: a },
    });
    /* Xin chuẩn HD 720p @ 30fps (giống hệt trang /filter) để phần cứng webcam luôn đạt 30/60 FPS mượt nhất,
       kết hợp GPU Micro-Sharpening trong shader để hình ảnh sắc nét mà không bị tụt FPS của chế độ MJPEG 1080p. */
    const tries = TOUCH
      ? [
          vcA(Math.max(iw, ih), Math.min(iw, ih), sensor, false),
          vcA(iw, ih, want, false),
          vc(iw, ih),
        ]
      : [vc(1280, 720), base];
    const fits = (st) => {
      if (!TOUCH) return true;
      const t = st.getVideoTracks()[0],
        q = t && t.getSettings ? t.getSettings() : {};
      if (!q.width || !q.height) return true;
      return Math.abs(Math.max(q.width, q.height) / Math.min(q.width, q.height) - sensor) < 0.08;
    };
    S.camKey = key;
    const cameraProfile = JSON.stringify([key, S.facing, S.dev]);
    const preferred = TOUCH ? (mobileCameraAttempts.get(cameraProfile) ?? 0) : 0;
    const order = [preferred, ...tries.keys()].filter((index, i) => i === 0 || index !== preferred);
    const tryOpen = (attempt) => {
      const index = order[attempt];
      const hasNext = attempt < order.length - 1;
      return md.getUserMedia({ video: tries[index], audio: false }).then(
        (s) => {
          if (my !== S.camSeq || !S.open) {
            s.getTracks().forEach((t) => t.stop());
            return;
          }
          if (hasNext && index !== tries.length - 1 && !fits(s)) {
            s.getTracks().forEach((t) => t.stop());
            return tryOpen(attempt + 1);
          }
          if (TOUCH) mobileCameraAttempts.set(cameraProfile, index);
          return s;
        },
        (err) => {
          if (my !== S.camSeq || !S.open) return;
          if (hasNext) return tryOpen(attempt + 1);
          throw err;
        },
      );
    };
    tryOpen(0)
      .then((s) => {
        if (!s) return;
        if (my !== S.camSeq || !S.open) {
          s.getTracks().forEach((t) => t.stop());
          return;
        } /* đã đóng / đổi nguồn trong lúc chờ */
        S.stream = s;
        S.vid.srcObject = s;
        S.vid.play().catch(() => {});
        S.src = null;
        reactions.reset();
        zoomReset();
        say("");
        lensAt1x(s);
        afterCam(s);
        if (S.wide && S.minZ >= 0.9) zoomSet(Math.max(S.minZ, 0.9));
        hardWide();
        if (S.facing === "environment" && !S.dev && !S.ultraTried) {
          S.ultraTried = true;
          findUltra((id) => {
            if (id && my === S.camSeq && S.open) {
              S.dev = id;
              startCam();
            }
          });
        }
      })
      .catch(() => {
        if (my === S.camSeq) say(MSG_NOCAM);
      });
  }

  /* ---- chụp ---- */
  /* Flash: máy có đèn pin (nhiều máy Android, camera sau) thì bật đèn; còn lại (iPhone, camera selfie) dùng màn hình sáng trắng ấm chiếu vào mặt rồi mới chụp */
  function fireLight(done) {
    if (!S.flash) {
      done();
      return;
    }
    const tr = S.stream && S.stream.getVideoTracks()[0];
    let torch = false;
    try {
      const cap = tr && tr.getCapabilities && tr.getCapabilities();
      if (cap && cap.torch && S.facing === "environment") {
        tr.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
        torch = true;
      }
    } catch (e) {
      /* bỏ qua */
    }
    if (!torch) set({ light: true });
    later(
      () => {
        done();
        later(() => {
          set({ light: false });
          if (torch) {
            try {
              tr.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
            } catch (e) {
              /* bỏ qua */
            }
          }
        }, 220);
      },
      torch ? 500 : 420,
    );
  }
  function snap() {
    if (!srcSize()) {
      say(MSG_NOSRC);
      return;
    }
    fireLight(() => {
      if (!S.open) return;
      /* Tạm dừng ngay vòng lặp preview để dồn 100% tài nguyên CPU/GPU cho việc kết xuất ảnh chụp */
      cancelAnimationFrame(S.raf);
      S.raf = 0;
      const still = grabCameraStill();
      restartAnim(S.flashEl, "on");
      S.fx.sfx("shutter");
      const src = still || srcSize();
      if (!src) {
        say(MSG_NOSRC);
        if (S.open && !S.raf) S.raf = requestAnimationFrame(loop);
        return;
      }
      /* Nhường 1 nhịp khung hình để hiệu ứng chớp flash và âm thanh chụp phát ngay lập tức không bị khựng */
      requestAnimationFrame(() => {
        if (!S.open) return;
        const d = outDims(src),
          cv = mkc();
        cv.width = d.w;
        cv.height = d.h;
        S.info = frameInfo(S.title);
        compose(cv.getContext("2d"), d.w, d.h, S.frame, src);
        cv.toBlob(
          (b) => {
            if (!S.open) return; /* đã đóng booth trong lúc nén ảnh */
            if (!b) {
              if (!S.raf) S.raf = requestAnimationFrame(loop);
              return;
            }
            S.lastBlob = b;
            S.lastName = fileName("jpg");
            S.lastKind = "photo";
            S.lastType = "image/jpeg";
            S.lastW = d.w;
            S.lastH = d.h;
            if (S.resUrl) URL.revokeObjectURL(S.resUrl);
            S.resUrl = URL.createObjectURL(b);
            set({ res: true, resUrl: S.resUrl, resKind: "photo" });
          },
          "image/jpeg",
          0.95,
        );
      });
    });
  }

  /* ---- mở / đóng ---- */
  function open(mode, seq) {
    reactions.reset();
    if (getEffect(S.effect).stickers?.some((stk) => normalizeReaction(stk.reaction)))
      faceLoad(undefined, { expressions: true });
    loadArt();
    if (faceState() === 0) faceLoad();
    S.open = true;
    S.q = 1;
    S.lt = 0;
    S.ln = 0;
    S.info = frameInfo(S.title);
    set({ res: false });
    const mobile = isMobileDevice();
    if (!mobile) {
      /* laptop / máy tính: mặc định camera nằm ngang */
      S.land = S.ratio !== "1:1";
    } else {
      /* điện thoại: khung theo chiều đang cầm máy (nằm ngang khi xoay ngang, dọc khi cầm dọc) */
      S.land = isLandscape() && S.ratio !== "1:1";
    }
    applyDims();
    if (document.fonts && document.fonts.load) {
      Promise.all(FONTS.map((f) => document.fonts.load(f, VI + " " + S.info.title))).catch(
        () => {},
      );
    }
    cancelAnimationFrame(S.raf);
    S.raf = requestAnimationFrame(loop);
    if (mode === "file") {
      /* mở hộp chọn ảnh ngay trong lần bấm (mỗi lần mở chỉ một lần, kể cả khi effect chạy lại) */
      if (S.pick && seq !== S.pickSeq) {
        S.pickSeq = seq;
        S.pick.removeAttribute("capture");
        S.pick.click();
      }
    } else {
      S.src = null;
      reactions.reset();
      startCam();
    } /* "Mở máy ảnh": luôn về camera (bỏ ảnh đã chọn lần trước) */
  }
  function close() {
    reactions.reset();
    stopRec(true);
    S.open = false;
    cancelAnimationFrame(S.raf);
    S.raf = 0;
    stopCam();
    S.counting = false;
    clearInterval(S.cdIv);
    S.cdIv = 0;
    S.timers.forEach((t) => clearTimeout(t));
    S.timers.clear();
    clearTimeout(S.hintT);
    if (S.focusTimer) {
      clearTimeout(S.focusTimer);
      S.focusTimer = null;
    }
    if (S.rvH && S.vid && S.vid.cancelVideoFrameCallback) S.vid.cancelVideoFrameCallback(S.rvH);
    S.rv = false;
    S.rvH = 0;
    if (S.resUrl) {
      URL.revokeObjectURL(S.resUrl);
      S.resUrl = "";
    }
    set({ res: false, resUrl: "", cd: 0, light: false, hint: false, focus: null, ev: 0 });
    S.ev = 0;
  }

  /** Gắn DOM: d = {view, vid, flash, pick, br, fx:{sfx, toast}} → hàm gỡ */
  function attach(d) {
    const view = d.view;
    S.view = view;
    S.ctx = view.getContext("2d", { alpha: false });
    S.vid = d.vid;
    S.flashEl = d.flash;
    S.pick = d.pick;
    if (d.fx) S.fx = d.fx;
    applyDims();
    /* điện thoại xoay ngang / dọc → tự động đổi tỉ lệ & khung ngắm tương ứng */
    let turnTimer = null;
    const onTurn = () => {
      if (!S.open || S.ratio === "1:1") return;
      const land = isLandscape();
      if (S.land !== land) {
        setShape(S.ratio, land);
      }
    };
    const onTurnDebounced = () => {
      onTurn();
      if (turnTimer) clearTimeout(turnTimer);
      turnTimer = setTimeout(onTurn, 150);
    };
    if (LANDQ && LANDQ.addEventListener) LANDQ.addEventListener("change", onTurnDebounced);
    if (typeof window !== "undefined") {
      window.addEventListener("resize", onTurnDebounced);
      window.addEventListener("orientationchange", onTurnDebounced);
      if (
        window.screen &&
        window.screen.orientation &&
        window.screen.orientation.addEventListener
      ) {
        window.screen.orientation.addEventListener("change", onTurnDebounced);
      }
    }
    /* kéo để dời ảnh, chụm hai ngón / cuộn chuột để thu phóng, chạm để lấy nét + vuốt chỉnh sáng */
    const pts = {};
    let drag = null,
      pinch = null,
      pressStart = null,
      dragEv = false;
    const dist = () => {
      const k = Object.keys(pts);
      if (k.length < 2) return 0;
      const a = pts[k[0]],
        b = pts[k[1]];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const down = (e) => {
      if (U.res) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      pressStart = { x: e.clientX, y: e.clientY, t: Date.now(), startEv: S.ev };
      try {
        view.setPointerCapture(e.pointerId);
      } catch (_) {
        /* bỏ qua */
      }
      if (Object.keys(pts).length === 2) {
        pinch = { d: dist(), z: S.z };
        drag = null;
        dragEv = false;
      } else {
        drag = { x: e.clientX, y: e.clientY, px: S.px, py: S.py };
        if (U.focus) {
          const df = Math.hypot(e.clientX - U.focus.sx, e.clientY - U.focus.sy);
          if (df < 120) dragEv = true;
        }
      }
      view.classList.add("grab");
    };
    const move = (e) => {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      const rb = view.getBoundingClientRect(),
        k = Math.min(
          rb.width / view.width,
          rb.height / view.height,
        ); /* canvas hiện theo object-fit: contain */
      if (pinch && Object.keys(pts).length >= 2) {
        const dd = dist();
        if (pinch.d > 0) zoomSet((pinch.z * dd) / pinch.d);
        return;
      }
      if (
        pressStart &&
        (dragEv ||
          (U.focus &&
            Math.abs(e.clientY - pressStart.y) > 8 &&
            Math.abs(e.clientY - pressStart.y) > Math.abs(e.clientX - pressStart.x)))
      ) {
        const dy = e.clientY - pressStart.y;
        S.ev = Math.max(-1.5, Math.min(1.5, +(pressStart.startEv - dy * 0.015).toFixed(2)));
        set({ ev: S.ev });
        if (S.focusTimer) {
          clearTimeout(S.focusTimer);
          S.focusTimer = setTimeout(() => {
            set({ focus: null });
            S.focusTimer = null;
          }, 3500);
        }
        return;
      }
      if (drag && S.z > 1) {
        const dx = (e.clientX - drag.x) / k,
          dy = (e.clientY - drag.y) / k;
        S.px = drag.px + (S.geom.mx ? dx / S.geom.mx : 0);
        S.py = drag.py + (S.geom.my ? dy / S.geom.my : 0);
        zoomSet(S.z);
      }
    };
    const up = (e) => {
      if (pressStart) {
        const d = Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y);
        const dt = Date.now() - pressStart.t;
        if (d < 12 && dt < 350 && !pinch) {
          /* Chạm vào màn hình để lấy nét (Tap to Focus) */
          const rb = view.getBoundingClientRect();
          if (
            e.clientX >= rb.left &&
            e.clientX <= rb.right &&
            e.clientY >= rb.top &&
            e.clientY <= rb.bottom
          ) {
            const sx = e.clientX,
              sy = e.clientY;
            if (S.stream) {
              try {
                const track = S.stream.getVideoTracks()[0];
                if (track && track.applyConstraints) {
                  const cap = (track.getCapabilities && track.getCapabilities()) || {};
                  const nx = (sx - rb.left) / rb.width;
                  const ny = (sy - rb.top) / rb.height;
                  if (cap.focusMode && cap.focusMode.includes("manual")) {
                    track
                      .applyConstraints({
                        advanced: [{ focusMode: "manual", pointsOfInterest: [{ x: nx, y: ny }] }],
                      })
                      .catch(() => {});
                  }
                }
              } catch (_) {}
            }
            set({ focus: { sx, sy, ts: Date.now() } });
            if (S.focusTimer) clearTimeout(S.focusTimer);
            S.focusTimer = setTimeout(() => {
              set({ focus: null });
              S.focusTimer = null;
            }, 3500);
          }
        }
      }
      delete pts[e.pointerId];
      const n = Object.keys(pts).length;
      if (n < 2) pinch = null;
      if (n === 1) {
        const k = Object.keys(pts)[0];
        drag = { x: pts[k].x, y: pts[k].y, px: S.px, py: S.py };
      } else if (n === 0) {
        drag = null;
        dragEv = false;
        pressStart = null;
        view.classList.remove("grab");
      }
    };
    const wheel = (e) => {
      if (U.res) return;
      e.preventDefault();
      zoomSet(S.z * (e.deltaY < 0 ? 1.08 : 1 / 1.08));
    };
    const store = () => saveLook();
    view.addEventListener("pointerdown", down);
    view.addEventListener("pointermove", move);
    view.addEventListener("pointerup", up);
    view.addEventListener("pointercancel", up);
    view.addEventListener("wheel", wheel, { passive: false });
    if (d.br) d.br.addEventListener("change", store);
    return () => {
      view.removeEventListener("pointerdown", down);
      view.removeEventListener("pointermove", move);
      view.removeEventListener("pointerup", up);
      view.removeEventListener("pointercancel", up);
      view.removeEventListener("wheel", wheel);
      if (d.br) d.br.removeEventListener("change", store);
      if (turnTimer) clearTimeout(turnTimer);
      if (LANDQ && LANDQ.removeEventListener) LANDQ.removeEventListener("change", onTurnDebounced);
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", onTurnDebounced);
        window.removeEventListener("orientationchange", onTurnDebounced);
        if (
          window.screen &&
          window.screen.orientation &&
          window.screen.orientation.removeEventListener
        ) {
          window.screen.orientation.removeEventListener("change", onTurnDebounced);
        }
      }
      view.classList.remove("grab");
      close();
    };
  }

  /* ---- nút điều khiển ---- */
  function onPick(e) {
    const inp = (e && e.currentTarget) || S.pick,
      f = inp && inp.files && inp.files[0];
    if (!f) return;
    const u = URL.createObjectURL(f),
      im = new Image();
    im.onload = () => {
      if (S.rec) {
        URL.revokeObjectURL(u);
        return;
      }
      S.src = im;
      reactions.reset();
      zoomReset();
      say("");
      stopCam();
      URL.revokeObjectURL(u);
      if (S.mode === "video") {
        S.mode = "photo";
        set({ mode: "photo" });
      } /* ảnh chọn từ máy chỉ để chụp ảnh */
      if (S.open) showHint();
    };
    im.onerror = () => {
      URL.revokeObjectURL(u);
      say(MSG_BADIMG);
    };
    im.src = u;
    inp.value = "";
  }
  function fileBtn() {
    const p = S.pick;
    if (!p || S.rec) return;
    p.removeAttribute("capture");
    if (!S.stream && (!navigator.mediaDevices || !window.isSecureContext))
      p.setAttribute("capture", "user");
    p.click();
  }
  function toggleWide() {
    /* Góc rộng: dùng camera/zoom rộng nhất của máy và nới nhẹ khung hình (không thu nhỏ camera thành ô nhỏ giữa khung) */
    S.wide = !S.wide;
    if (!S.wide) {
      zoomSet(1);
      S.dev = "";
      S.ultraTried = false;
      if (S.stream && S.facing === "environment") startCam();
      return;
    }
    zoomSet(
      S.minZ >= 0.9 ? Math.max(S.minZ, 0.9) : 1,
    ); /* chỉ nới khi khung gần vừa; không thu nhỏ camera ngang thành dải nhoè */
    if (S.stream) {
      hardWide();
      findUltra((id) => {
        if (id && id !== S.dev && S.open) {
          S.dev = id;
          startCam();
        }
      });
    }
  }
  /* Nút chụp: chế độ ảnh → chụp; chế độ video → bắt đầu / dừng quay. Có hẹn giờ thì đếm ngược trước (bấm lần nữa để huỷ đếm) */
  function shutter() {
    if (S.counting) {
      S.counting = false;
      clearInterval(S.cdIv);
      S.cdIv = 0;
      set({ cd: 0 });
      return;
    }
    if (S.rec) {
      stopRec(false);
      return;
    }
    const video = S.mode === "video";
    if (video && !recReady()) return;
    const go = () => (video ? startRec() : snap());
    if (!S.timer) {
      go();
      return;
    }
    S.counting = true;
    let n = S.timer;
    set({ cd: n });
    S.fx.sfx("tick");
    S.cdIv = setInterval(() => {
      n--;
      if (n < 1) {
        clearInterval(S.cdIv);
        S.cdIv = 0;
        S.counting = false;
        set({ cd: 0 });
        go();
      } else {
        set({ cd: n });
        S.fx.sfx("tick");
      }
    }, 1000);
  }

  /* ---- quay video ---- */
  function recReady() {
    if (!recType() || !S.view || !S.view.captureStream) {
      say(MSG_NOREC);
      return false;
    }
    if (!S.stream) {
      say(MSG_RECCAM);
      if (!S.src) startCam();
      return false;
    }
    return true;
  }
  async function startRec() {
    const type = recType();
    if (!S.open || !type) return;
    /* tiếng: xin micro lúc bắt đầu quay (không có quyền thì quay không tiếng) */
    if (!S.mic && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        S.mic = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
      } catch (e) {
        S.mic = null;
        S.fx.toast("Chưa có quyền micro nên video không có tiếng");
      }
    }
    if (!S.open || S.rec || !S.stream) {
      stopMic();
      return;
    }
    const out = S.view.captureStream(30);
    if (S.mic) S.mic.getAudioTracks().forEach((tr) => out.addTrack(tr));
    let rec;
    try {
      rec = new MediaRecorder(out, {
        mimeType: type,
        videoBitsPerSecond: Math.min(S.view.width, S.view.height) >= 1080 ? 8000000 : 5000000,
        audioBitsPerSecond: 128000,
      });
    } catch (e) {
      out.getVideoTracks().forEach((tr) => tr.stop());
      stopMic();
      say(MSG_NOREC);
      return;
    }
    S.rec = rec;
    S.recOut = out;
    S.recChunks = [];
    S.recDrop = false;
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size) S.recChunks.push(ev.data);
    };
    const actualMime = (rec.mimeType || type).split(";")[0] || "video/webm";
    rec.onstop = () => finishRec(actualMime);
    rec.onerror = () => {
      stopRec(true);
      say("Quay video bị gián đoạn, bạn thử quay lại nhé.");
    };
    rec.start(1000);
    S.recT0 = performance.now();
    set({ rec: true, recSec: 0 });
    S.fx.sfx("click");
    S.recIv = setInterval(() => {
      const s = Math.floor((performance.now() - S.recT0) / 1000);
      set({ recSec: s });
      if (s >= MAX_REC) stopRec(false);
    }, 250);
  }
  function stopMic() {
    if (S.mic) {
      S.mic.getTracks().forEach((tr) => tr.stop());
      S.mic = null;
    }
  }
  /** Dừng quay; drop = bỏ đoạn đã quay (đóng booth) */
  function stopRec(drop) {
    clearInterval(S.recIv);
    S.recIv = 0;
    const rec = S.rec;
    if (!rec) return;
    S.rec = null;
    S.recDrop = !!drop;
    set({ rec: false });
    if (rec.state !== "inactive") {
      if (!drop && rec.state === "recording" && rec.requestData) {
        try {
          rec.requestData();
        } catch (e) {
          /* bỏ qua */
        }
      }
      try {
        rec.stop();
      } catch (e) {
        /* bỏ qua */
      }
    }
    if (!drop) S.fx.sfx("shutter");
  }
  function finishRec(type) {
    const chunks = S.recChunks;
    S.recChunks = [];
    if (S.recOut) {
      S.recOut.getVideoTracks().forEach((tr) => tr.stop());
      S.recOut = null;
    }
    stopMic();
    if (S.recDrop || !S.open) return;
    const b = chunks.length ? new Blob(chunks, { type }) : null;
    if (!b || b.size < 1024) {
      say("Video quá ngắn, bạn giữ quay thêm vài giây nhé.");
      return;
    }
    S.lastBlob = b;
    S.lastKind = "video";
    S.lastType = type;
    S.lastName = fileName(type.includes("mp4") ? "mp4" : "webm");
    S.lastW = S.view.width;
    S.lastH = S.view.height;
    if (S.resUrl) URL.revokeObjectURL(S.resUrl);
    S.resUrl = URL.createObjectURL(b);
    set({ res: true, resUrl: S.resUrl, resKind: "video" });
  }

  const savedMsg = () => (S.lastKind === "video" ? "Đã lưu video về máy" : "Đã lưu ảnh về máy");
  function save() {
    if (!S.lastBlob) return;
    saveBlob(S.lastBlob, S.lastName || fileName());
    S.fx.toast(savedMsg());
  }
  /* Chia sẻ đúng file, không kèm đường link (kèm link thì Zalo, Messenger, Facebook thường bỏ ảnh và chỉ giữ link) */
  function share() {
    if (!S.lastBlob) return;
    const name = S.lastName || fileName(),
      f = new File([S.lastBlob], name, { type: S.lastType });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      navigator.share({ files: [f], title: BRAND.name, text: SHARE_TEXT }).catch((er) => {
        if (er && er.name === "AbortError") return;
        saveBlob(S.lastBlob, name);
        S.fx.toast(savedMsg() + ", bạn đăng lên Zalo hoặc Facebook nhé");
      });
    } else {
      saveBlob(S.lastBlob, name);
      S.fx.toast("Máy này chưa mở được bảng chia sẻ, " + savedMsg().toLowerCase());
    }
  }

  return {
    subscribe: (fn) => {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    getSnapshot: () => U,
    attach,
    open,
    close,
    onPick,
    fileBtn,
    shutter,
    save,
    share,
    toggleWide,
    /** Ảnh / video vừa chụp (để chia sẻ vào album) */
    result: () =>
      S.lastBlob
        ? {
            blob: S.lastBlob,
            kind: S.lastKind,
            type: S.lastType,
            name: S.lastName,
            w: S.lastW,
            h: S.lastH,
          }
        : null,
    /** Tỉ lệ kế tiếp: 3:4 → 9:16 → 1:1 */
    nextRatio: () =>
      setShape(RATIO_ORDER[(RATIO_ORDER.indexOf(S.ratio) + 1) % RATIO_ORDER.length], S.land),
    /** Xoay khung dọc ↔ ngang */
    toggleLand: () => setShape(S.ratio, !S.land),
    setShape,
    /** 'photo' | 'video' (không đổi được khi đang quay / đếm ngược); sang video thì bật camera nếu đang dùng ảnh chọn từ máy */
    setMode: (m) => {
      if (S.rec || S.counting || S.mode === m) return;
      S.mode = m;
      set({ mode: m, msg: "" });
      S.fx.sfx("click");
      /* giữ tỉ lệ đang chọn (mặc định 9:16 cho cả ảnh và video); chỉ đổi cỡ khung xem trước (quay video 1080p) */
      applyDims();
      zoomReset(!!S.stream && !S.src);
      if (m === "video" && !S.stream) {
        S.src = null;
        reactions.reset();
        startCam();
      } else if (S.stream && camKey() !== S.camKey) startCam();
    },
    /** Tên buổi + thông tin tuần/ngày in trên khung (nhận chuỗi hoặc object sự kiện); trống thì dùng câu mặc định */
    setTitle: (t) => {
      S.title = t || "";
      S.info = frameInfo(S.title);
    },
    /** dòng ghi chú dưới thanh làm đẹp (đang tải / lỗi bộ nhận diện) */
    note: (t) => set({ note: t || "" }),
    setFrame: (f) => {
      S.frame = f;
      set({ frame: f });
      S.fx.sfx("click");
    },
    /** Đổi camera trước ↔ sau (máy tính nhiều webcam: sang webcam kế tiếp) */
    flip: () => {
      if (S.rec || S.counting) return;
      S.flipFrom = S.stream ? S.curDev : "";
      S.src = null;
      reactions.reset();
      S.dev = "";
      S.ultraTried = false;
      S.facing = S.facing === "user" ? "environment" : "user";
      set({ facing: S.facing });
      S.fx.sfx("click");
      startCam();
    },
    zoomTo: (z) => zoomSet(z),
    zoomOut: () => zoomSet(S.z - 0.25),
    zoomIn: () => {
      zoomSet(S.z + 0.25);
      showHint();
    },
    zoomReset: () => zoomReset(!!S.stream && !S.src),
    again: () => {
      set({ res: false });
      if (!S.stream && !S.src) startCam();
      if (S.open && !S.raf) S.raf = requestAnimationFrame(loop);
    },
    /** Hẹn giờ: tắt → 3 → 5 → 10 giây → tắt */
    toggleTimer: () => {
      S.timer = TIMERS[(TIMERS.indexOf(S.timer) + 1) % TIMERS.length];
      set({ timer: S.timer });
    },
    toggleFlash: () => {
      S.flash = !S.flash;
      set({ flash: S.flash });
    },
    /* làm đẹp */
    setKey: (k) => {
      S.key = k;
      set({ key: k });
    },
    setLevel: (v) => {
      S.B[S.key] = v;
      set({ B: { ...S.B } });
      if (faceState() === 0) faceLoad();
    },
    /** Chọn mẫu cho một mục trang điểm (thẻ mẫu kiểu Meitu): 'none' = tắt mục; chọn khi mục đang tắt thì bật ở mức mặc định của mục */
    setLook: (cat, id) => {
      const L = LOOKS[cat];
      if (!L) return;
      if (id === "none") S.B[cat] = 0;
      else {
        if (!L.items || !L.items.some((x) => x[0] === id)) return;
        S.look[cat] = id;
        if (!S.B[cat]) S.B[cat] = L.def;
        if (faceState() === 0) faceLoad();
      }
      saveLook();
      set({ look: { ...S.look }, B: { ...S.B } });
      S.fx.sfx("click");
    },
    /** Tông da lạnh (−100) … ấm (+100) */
    setTemp: (v) => {
      S.look.temp = Math.max(-100, Math.min(100, Math.round(v)));
      saveLook();
      set({ look: { ...S.look } });
    },
    /** Đặt lại tất cả thông số làm đẹp và trang điểm về mặc định */
    resetBeauty: () => {
      Object.assign(S.B, BX_DEF);
      S.look = defaultLook();
      S.beautyOn = true;
      S.baseState = null;
      saveLook();
      set({ B: { ...S.B }, look: { ...S.look }, beautyOn: true, note: "" });
      if (S.fx && S.fx.sfx) S.fx.sfx("click");
    },
    /** Bộ lọc màu ('none' = gốc) và độ mạnh 0..100 */
    setFilter: (k) => {
      if (!FILTERS.some((f) => f[0] === k)) return;
      S.flt = k;
      S.fltM = filterMatrix(k);
      if (k !== "none" && !S.fltA) S.fltA = 80;
      storeFilter(S.flt, S.fltA);
      set({ flt: S.flt, fltA: S.fltA });
      S.fx.sfx("click");
    },
    setFilterAmt: (v) => {
      S.fltA = Math.max(0, Math.min(100, v));
      storeFilter(S.flt, S.fltA);
      set({ fltA: S.fltA });
    },
    /** Hiệu ứng AR & Filter kiểu TikTok ('none' | 'natural' | 'beauty' | 'saigontrade') */
    setEffect: (id) => {
      reactions.reset();
      const ef = getEffect(id);
      if (ef.stickers?.some((stk) => normalizeReaction(stk.reaction)))
        faceLoad(undefined, { expressions: true });
      if (ef.id !== "none") {
        // Lưu snapshot trạng thái ban đầu của người dùng trước khi áp dụng filter
        if (!S.baseState) {
          S.baseState = {
            B: { ...S.B },
            look: { ...S.look },
            flt: S.flt,
            fltA: S.fltA,
          };
        }
        if (ef.preset) {
          if (ef.preset.B) Object.assign(S.B, ef.preset.B);
          if (ef.preset.look) Object.assign(S.look, ef.preset.look);
          if (ef.preset.flt) {
            S.flt = ef.preset.flt;
            S.fltA = ef.preset.fltA || 0;
            S.fltM = filterMatrix(ef.preset.flt);
          } else {
            S.flt = "none";
            S.fltA = 0;
            S.fltM = null;
          }
        }
        S.effect = ef.id;
      } else {
        // Về GỐC: Khôi phục lại 100% thông số ban đầu của người dùng!
        if (S.baseState) {
          Object.assign(S.B, S.baseState.B);
          Object.assign(S.look, S.baseState.look);
          S.flt = S.baseState.flt;
          S.fltA = S.baseState.fltA;
          S.fltM = filterMatrix(S.flt);
          S.baseState = null;
        } else {
          S.B.lip = 0;
          S.B.blush = 0;
          S.flt = "none";
          S.fltA = 0;
          S.fltM = null;
        }
        S.effect = "none";
      }
      saveLook();
      storeFilter(S.flt, S.fltA);
      set({ effect: S.effect, B: { ...S.B }, look: { ...S.look }, flt: S.flt, fltA: S.fltA });
      if (faceState() === 0) faceLoad();
      S.fx.sfx("click");
    },
    /** Master Toggle Bật / Tắt toàn bộ làm đẹp (Before & After kiểu TikTok) */
    toggleBeauty: () => {
      S.beautyOn = !S.beautyOn;
      set({ beautyOn: S.beautyOn });
      S.fx.sfx("click");
    },
    setBeautyOn: (v) => {
      S.beautyOn = !!v;
      set({ beautyOn: S.beautyOn });
    },
    /** Tắt nhanh toàn bộ bộ lọc màu */
    clearFilter: () => {
      S.flt = "none";
      S.fltA = 0;
      S.fltM = null;
      storeFilter("none", 0);
      set({ flt: "none", fltA: 0 });
      S.fx.sfx("click");
    },
    /** Chỉnh độ bù sáng quang học */
    setExposure: (ev) => {
      S.ev = Math.max(-1.5, Math.min(1.5, ev));
      set({ ev: S.ev });
    },
    /** Đóng ô vuông lấy nét */
    clearFocus: () => {
      if (S.focusTimer) {
        clearTimeout(S.focusTimer);
        S.focusTimer = null;
      }
      set({ focus: null });
    },
  };
}
