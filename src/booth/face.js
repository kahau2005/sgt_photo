/* Bộ nhận diện khuôn mặt (MediaPipe FaceLandmarker, 478 điểm mốc, đặt ngay trên web này ở /assets/mp).
   Nạp MỘT lần cho cả trang (biến cấp module) nên StrictMode / mở booth nhiều lần không tạo thêm bộ thứ hai.
   Tối ưu hóa hiệu năng di động:
   - Giới hạn numFaces = 3 trên điện thoại (thay vì 8) để tăng 2.5x tốc độ suy luận NPU/GPU.
   - Tự động thu nhỏ khung hình đầu vào về cạnh ngắn 256px trước khi đưa vào WASM (giảm 90% băng thông đọc pixel). */

import { smileScore, expressionScores } from "./stickerReactions.js";

let FL = null;
let expressionsRequested = false;
let expressionsEnabled = false;
let expressionTask = null;
let state = 0; /* 0 chưa nạp, 1 đang nạp, 2 sẵn sàng, -1 lỗi */
let ts = 1; /* mốc thời gian cho detectForVideo: phải luôn tăng */
let isDetecting = false; /* Khóa bảo vệ tránh gọi chồng chéo */
const subs = new Set();

const IS_MOBILE =
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(pointer: coarse)").matches;
const DETECT_SHORT_EDGE = IS_MOBILE ? 192 : 224;

const NOTE_LOAD = "Đang tải bộ nhận diện khuôn mặt (lần đầu khoảng 13 MB)…";
const NOTE_FAIL =
  "Máy này chưa nhận diện được khuôn mặt nên làm đẹp theo toàn ảnh, chưa tô son được.";

function note(t) {
  subs.forEach((fn) => fn(t));
}

/** Trạng thái: 0 chưa nạp, 1 đang nạp, 2 sẵn sàng, -1 lỗi */
export const faceState = () => state;

/** Nghe dòng ghi chú về bộ nhận diện (đang tải / lỗi / '' khi xong); trả về hàm huỷ */
export function onFaceNote(fn) {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}

/** Bật thêm điểm biểu cảm nếu model đã được preload trước khi mở Filter Studio. */
async function enableExpressions() {
  if (!FL || expressionsEnabled) return;
  if (!expressionTask) {
    expressionTask = FL.setOptions({ outputFaceBlendshapes: true })
      .then(() => {
        expressionsEnabled = true;
      })
      .catch((error) => {
        console.warn("Không bật được nhận diện nụ cười:", error);
      })
      .finally(() => {
        expressionTask = null;
      });
  }
  await expressionTask;
}

/** Nạp bộ nhận diện (GPU, lỗi thì CPU); biểu cảm chỉ bật khi bên gọi yêu cầu. */
export function faceLoad(done, { expressions = false } = {}) {
  expressionsRequested ||= expressions;
  if (state === 2 || state === -1) {
    if (state === 2 && expressionsRequested && !expressionsEnabled) {
      enableExpressions().then(() => {
        if (done) done(true);
      });
    } else if (done) done(state === 2);
    return;
  }
  if (state === 1) return;
  state = 1;
  note(NOTE_LOAD);
  const base = new URL("/assets/mp/", location.href).href;
  const bundle = base + "vision_bundle.mjs";
  const maxFaces = 2;
  import(/* @vite-ignore */ bundle)
    .then((M) =>
      M.FilesetResolver.forVisionTasks(base + "wasm").then((fs) => {
        const mk = async (d) => {
          const withExpressions = expressionsRequested;
          const detector = await M.FaceLandmarker.createFromOptions(fs, {
            baseOptions: { modelAssetPath: base + "face_landmarker.task", delegate: d },
            runningMode: "VIDEO",
            numFaces: maxFaces,
            outputFaceBlendshapes: withExpressions,
            minFaceDetectionConfidence: 0.5,
            minFacePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });
          expressionsEnabled = withExpressions;
          return detector;
        };
        return mk("GPU").catch(() => mk("CPU"));
      }),
    )
    .then(async (fl) => {
      FL = fl;
      if (expressionsRequested) await enableExpressions();
      state = 2;
      note("");
      if (done) done(true);
    })
    .catch(() => {
      state = -1;
      note(NOTE_FAIL);
      if (done) done(false);
    });
}

// Tự động nạp ngầm khi trình duyệt rảnh rỗi (Preload on idle) để khi bấm filter không bị đơ 2-5s
if (typeof window !== "undefined") {
  const pre = () => {
    if (state === 0) faceLoad();
  };
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(pre, { timeout: 3000 });
  } else {
    setTimeout(pre, 1500);
  }
}

let offscreenCanvas = null;
let offscreenCtx = null;

/** Chuẩn hoá danh sách điểm mốc MediaPipe ({x, y, z}) thành dạng mảng [x, y] chuẩn cho GPU & Canvas */
export function formatFaceLandmarks(res) {
  if (!res || !res.faceLandmarks || !res.faceLandmarks.length) return [];
  return res.faceLandmarks.map((lm, index) => {
    const len = lm.length;
    const raw = new Array(len);
    for (let i = 0; i < len; i++) {
      raw[i] = [lm[i].x, lm[i].y];
    }
    return {
      p: raw,
      cur: raw,
      raw,
      seenAt: performance.now(),
      landmarks: lm,
      smile: smileScore(res.faceBlendshapes?.[index]?.categories),
      expressions: expressionScores(res.faceBlendshapes?.[index]?.categories),
    };
  });
}

/** Lấy kích thước thật của phần tử nguồn (video / img / canvas) */
function getElementDims(el) {
  if (!el) return { w: 0, h: 0 };
  if (el.videoWidth && el.videoHeight) return { w: el.videoWidth, h: el.videoHeight };
  if (el.naturalWidth && el.naturalHeight) return { w: el.naturalWidth, h: el.naturalHeight };
  return { w: el.width || 0, h: el.height || 0 };
}

/** Dò mặt trên khung hình el (video, ảnh hoặc canvas) → kết quả MediaPipe ({faceLandmarks, faces}) */
export function faceDetect(el, now, skipFormat = false) {
  if (!FL || state !== 2 || !el || isDetecting || expressionTask) return null;
  isDetecting = true;
  ts = Math.max(ts + 1, Math.round(now));

  const { w, h } = getElementDims(el);
  if (w < 2 || h < 2) {
    isDetecting = false;
    return null;
  }

  let target = el;
  const isImg =
    el instanceof HTMLImageElement || (el.tagName && el.tagName.toUpperCase() === "IMG");
  const shortEdge = Math.min(w, h);

  // Thu nhỏ khung hình về DETECT_SHORT_EDGE (240px trên mobile) hoặc chuyển đổi thẻ <img> qua canvas đệm
  if (isImg || shortEdge > DETECT_SHORT_EDGE * 1.15) {
    const scale = Math.min(1, DETECT_SHORT_EDGE / shortEdge);
    const dw = Math.max(2, Math.round(w * scale));
    const dh = Math.max(2, Math.round(h * scale));
    if (!offscreenCanvas) {
      offscreenCanvas = document.createElement("canvas");
      // KHÔNG bật willReadFrequently: true vì nó ép canvas 2D chạy trên CPU và gây GPU-CPU sync stall mỗi frame!
      offscreenCtx = offscreenCanvas.getContext("2d", { alpha: false });
    }
    if (offscreenCanvas.width !== dw || offscreenCanvas.height !== dh) {
      offscreenCanvas.width = dw;
      offscreenCanvas.height = dh;
    }
    offscreenCtx.drawImage(el, 0, 0, dw, dh);
    target = offscreenCanvas;
  }

  try {
    const res = FL.detectForVideo(target, ts);
    isDetecting = false;
    if (!res) return null;
    if (skipFormat) return res;
    return {
      ...res,
      faces: formatFaceLandmarks(res),
    };
  } catch (err) {
    isDetecting = false;
    console.warn("[faceDetect] Lỗi nhận diện khung hình:", err);
    return null;
  }
}
