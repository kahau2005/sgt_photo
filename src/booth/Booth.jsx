/* PHOTO BOOTH: máy ảnh hoặc ảnh chọn từ máy → khung ngắm canvas với các kiểu khung (dải phim, poster, ống nhòm, không khung),
   kéo / chụm / cuộn chuột để cắt ảnh, góc rộng, làm đẹp theo khuôn mặt, chế độ Ảnh / Video, hẹn giờ (tắt / 3 / 5 / 10 giây), flash.
   Chụp / quay xong → lưu về máy, chia sẻ (bảng chia sẻ của điện thoại), Chia sẻ vào album (cần đăng nhập bằng tài khoản Odoo:
   lưu vào album web của buổi đã chọn và vào Odoo, ghi người đăng), chụp lại.
   Mở / đóng theo props: open, mode ('camera' | 'file'), seq (tăng mỗi lần mở); Esc hoặc ✕ để đóng.
   title: tên buổi in trên khung (buổi đang diễn ra hôm nay), trống thì in "Saigon Trade tại SECC".
   events / live: danh sách buổi để chọn khi chia sẻ (mặc định buổi đang diễn ra); onShared() sau khi chia sẻ xong (tải lại danh sách).
   Phần vẽ, camera, quay video, làm đẹp nằm trong engine.js; component này chỉ dựng giao diện và nối sự kiện. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createBoothEngine, MAX_REC, ratioLabel, isLandscape } from "./engine.js";
import { isoWeek } from "./frames.js";
import { FILTERS } from "./filters.js";
import { LOOKS } from "./looks.js";
import { EFFECTS, getAllEffects } from "./effects.js";
import {
  syncRemoteFilters,
  isFilterDownloaded,
  downloadFilterAssets,
} from "../filter/filterStorage.js";
import { thumb } from "./thumbs.js";
import { onFaceNote } from "./face.js";
import { sfx } from "./sfx.js";
import Icon from "../ui/Icon.jsx";
import { LoginForm } from "../ui/Chrome.jsx";
import { useAuth, refreshAuth } from "../lib/auth.js";
import { useWheelScrollX } from "../lib/wheelScrollX.js";
import { GEN_ERR, NET_ERR, PAGE } from "../lib/api.js";
import { BRAND } from "../config.js";

/* làm đẹp chia hai nhóm: da & dáng mặt (WebGL) / trang điểm tự nhiên (son môi trong WebGL, má hồng hữu cơ).
   Đã tối ưu chuẩn TikTok Camera: loại bỏ các nét vẽ 2D thô (lông mi, kẻ mắt, áp tròng) */
const TABS = [
  ["smooth", "Mịn da", "skin"],
  ["bright", "Sáng da", "skin"],
  ["rosy", "Hồng hào", "skin"],
  ["glow", "Rạng rỡ", "skin"],
  ["tone", "Tông da", "skin"],
  ["eyes", "Mắt to", "skin"],
  ["slim", "Thon mặt", "skin"],
  ["lip", "Son môi", "makeup"],
  ["blush", "Má hồng", "makeup"],
];
const EYE_TABS = [];
const EYE_KEYS = [];
const GROUPS = [
  ["skin", "Da & dáng mặt"],
  ["makeup", "Trang điểm tự nhiên"],
];
const FRAMES = [
  ["phim", "Dải phim"],
  ["poster", "Poster"],
  ["ongnhom", "Ống nhòm"],
  ["none", "Không khung"],
];
const cls = (...a) => a.filter(Boolean).join(" ") || undefined;
const mmss = (s) =>
  String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });

/** POST multipart có tiến độ (fetch chưa báo tiến độ tải lên) → JSON; lỗi → Error (status) với message tiếng Việt */
function upload(url, form, onPct) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.timeout = 300000;
    Object.entries(PAGE).forEach(([k, v]) => x.setRequestHeader(k, v));
    x.upload.onprogress = (e) => {
      if (e.lengthComputable) onPct(e.loaded / e.total);
    };
    x.onload = () => {
      let d = {};
      try {
        d = JSON.parse(x.responseText);
      } catch (e) {
        /* không phải JSON */
      }
      if (x.status >= 200 && x.status < 300) resolve(d);
      else
        reject(
          Object.assign(new Error(typeof d.detail === "string" ? d.detail : GEN_ERR), {
            status: x.status,
          }),
        );
    };
    x.onerror = () => reject(new Error(NET_ERR));
    x.ontimeout = () =>
      reject(new Error("Quá thời gian tải lên, bạn kiểm tra mạng rồi thử lại nhé."));
    x.send(form);
  });
}

/** Bảng "Chia sẻ vào album": chưa đăng nhập → form đăng nhập Odoo; đã đăng nhập → chọn buổi, gửi (có tiến độ) */
function AlbumShare({ getResult, kind, events, live, defaultEvId, onClose, onDone, say }) {
  const { user } = useAuth();
  const list = useMemo(
    () => [...events].sort((a, b) => (b.start || "").localeCompare(a.start || "")).slice(0, 40),
    [events],
  );
  const [ev, setEv] = useState(() => {
    if (defaultEvId && list.some((e) => e.id === defaultEvId)) return defaultEvId;
    if (live) return live.id;
    const d = today(),
      past = list.find((e) => e.start <= d);
    return (past || list[0] || {}).id || "";
  });
  const [pct, setPct] = useState(-1);
  const [err, setErr] = useState("");
  const what = kind === "video" ? "video" : "ảnh";
  const send = () => {
    const r = getResult();
    if (!r || !ev || pct >= 0) return;
    const f = new FormData();
    f.append("w", String(r.w));
    f.append("h", String(r.h));
    f.append("file", r.blob, r.name);
    setErr("");
    setPct(0);
    upload("/api/su-kien/" + encodeURIComponent(ev) + "/booth", f, (p) =>
      setPct(Math.min(99, Math.round(p * 100))),
    ).then(
      (d) => {
        setPct(-1);
        const e = list.find((x) => x.id === ev);
        say(
          `Đã chia sẻ ${what} vào album “${e ? e.name : ev}”` +
            (d.odoo ? " (đã lưu vào Odoo)" : ""),
        );
        onDone(ev, d.photo);
      },
      (er) => {
        setPct(-1);
        setErr(er.message);
        if (er.status === 401) refreshAuth();
      },
    );
  };
  return (
    <div className="bx-sheet" role="dialog" aria-modal="true" aria-labelledby="bxShT">
      <div className="bx-sheet-hd">
        <h3 id="bxShT">
          <Icon name="folder" size={18} />
          Chia sẻ vào album
        </h3>
        <button type="button" className="icon-btn" aria-label="Đóng" onClick={onClose}>
          <Icon name="x" size={18} />
        </button>
      </div>
      {!user ? (
        <>
          <p className="bx-sheet-sub">
            Đăng nhập bằng tài khoản Odoo của {BRAND.name} để chia sẻ {what} này vào album.{" "}
            {what[0].toUpperCase() + what.slice(1)} sẽ hiện trên album web và được lưu vào Odoo, ghi
            tên bạn là người đăng.
          </p>
          <LoginForm onDone={(u) => say("Xin chào, " + u.name)} />
        </>
      ) : !list.length ? (
        <p className="bx-sheet-sub">Chưa có buổi sự kiện nào để chia sẻ vào.</p>
      ) : (
        <div className="form">
          <label className="fld">
            Buổi sự kiện
            <select value={ev} onChange={(e) => setEv(e.target.value)} disabled={pct >= 0}>
              {list.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                  {live && e.id === live.id ? " (đang diễn ra)" : ""}
                </option>
              ))}
            </select>
          </label>
          <p className="bx-sheet-who">
            <Icon name="user" size={15} />
            Người đăng: <b>{user.name}</b>
          </p>
          {pct >= 0 ? (
            <div className="bar" aria-label="Đang gửi">
              <i style={{ width: pct + "%" }} />
            </div>
          ) : null}
          <p className="form-err" role="alert">
            {err}
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={send}
              disabled={pct >= 0 || !ev}
            >
              <Icon name="upload" size={16} />
              {pct >= 99
                ? "Đang lưu lên đám mây..."
                : pct >= 0
                  ? `Đang gửi ${pct}%`
                  : `Gửi ${what} vào album`}
            </button>
          </div>
          <p className="bx-sheet-sub sm">
            {what[0].toUpperCase() + what.slice(1)} sẽ hiện trên album web của buổi đã chọn và được
            lưu vào Odoo.
          </p>
        </div>
      )}
    </div>
  );
}

export default function Booth({
  open,
  mode,
  seq,
  title,
  onClose,
  say,
  events = [],
  live = null,
  initialEventId = "",
  onShared,
  onPostReel,
}) {
  const engRef = useRef(null);
  if (!engRef.current) engRef.current = createBoothEngine();
  const eng = engRef.current;
  const u = useSyncExternalStore(eng.subscribe, eng.getSnapshot);
  const rootRef = useRef(null),
    viewRef = useRef(null),
    vidRef = useRef(null),
    flashRef = useRef(null),
    pickRef = useRef(null),
    closeRef = useRef(null),
    btRef = useRef(null),
    brRef = useRef(null),
    fxRowRef = useRef(null),
    fltRowRef = useRef(null),
    fltRef = useRef(null),
    cardsRef = useRef(null);
  const [sheet, setSheet] = useState(false);
  /* bảng công cụ đang mở: 'frame' | 'beauty' | 'zoom' | 'filter' | '' (mặc định đóng hết cho khung ngắm sạch như app camera); more = mở rộng cột nút bên phải */
  const [panel, setPanel] = useState("");
  const [filterTab, setFilterTab] = useState("all"); /* danh mục filter kiểu TikTok: 'all' | 'ar' | 'color' */
  const [more, setMore] = useState(false);
  const [bgroup, setBgroup] = useState("skin"); /* nhóm làm đẹp đang xem */
  const [eyeKey, setEyeKey] =
    useState("lash"); /* mục mắt xem gần nhất (bấm "Chi tiết mắt" thì mở lại mục này) */
  const [shared, setShared] =
    useState(null); /* { url: kết quả đã chia sẻ, event } để không gửi trùng */
  const [effectsList, setEffectsList] = useState(() => getAllEffects());
  const [dlProgress, setDlProgress] = useState(
    {},
  ); /* { [filterId]: pct (0..100) } khi đang tải filter kiểu TikTok */
  const sortedEvents = useMemo(
    () => [...events].sort((a, b) => (b.start || "").localeCompare(a.start || "")).slice(0, 40),
    [events],
  );
  const [frameEvId, setFrameEvId] = useState("");
  /* góc xoay icon theo hướng cầm máy (0, 90, -90, 180 độ) */
  const [iconRot, setIconRot] = useState(0);

  const openFilterPanel = (tab = "all") => {
    setFilterTab(tab);
    setPanel((v) => (v === "filter" || v === "effect" ? "" : "filter"));
  };

  /* Trên desktop: lăn chuột (không cần giữ Shift) cuộn thẻ làm đẹp */
  useWheelScrollX(cardsRef);

  /* Tự động chọn sự kiện cho khung ảnh: ưu tiên sự kiện truyền từ URL (?su-kien=) → sự kiện đang diễn ra (live) → sự kiện gần nhất */
  useEffect(() => {
    if (initialEventId && sortedEvents.some((e) => e.id === initialEventId)) {
      setFrameEvId(initialEventId);
      return;
    }
    setFrameEvId((prev) => {
      if (prev === "__today__" || (prev && sortedEvents.some((e) => e.id === prev))) return prev;
      if (live && live.id) return live.id;
      const d = today(),
        curWeek = isoWeek(d);
      const sameWeek = sortedEvents.find((e) => (e.week || isoWeek(e.start)) === curWeek);
      if (sameWeek) return sameWeek.id;
      const past = sortedEvents.find((e) => e.start <= d);
      return (past || sortedEvents[0] || {}).id || "";
    });
  }, [initialEventId, live, sortedEvents]);

  const activeFrameEvent = useMemo(() => {
    if (frameEvId === "__today__") return null;
    return sortedEvents.find((e) => e.id === frameEvId) || live || null;
  }, [frameEvId, sortedEvents, live]);

  useEffect(() => {
    const onUpd = () => setEffectsList(getAllEffects());
    const onFocus = () => syncRemoteFilters();
    window.addEventListener("sgt_custom_filters_updated", onUpd);
    window.addEventListener("storage", onUpd);
    window.addEventListener("focus", onFocus);
    syncRemoteFilters();
    return () => {
      window.removeEventListener("sgt_custom_filters_updated", onUpd);
      window.removeEventListener("storage", onUpd);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  /* Khi mở Booth hoặc mở bảng Hiệu ứng / Bộ lọc → tự đồng bộ danh sách filter mới nhất từ Odoo */
  useEffect(() => {
    if (open || panel === "effect" || panel === "filter") syncRemoteFilters();
  }, [open, panel]);

  /* Chọn hiệu ứng theo chuẩn TikTok: nếu chưa tải về máy thì hiện vòng xoay tải gói sticker PNG từ Cloudinary rồi áp dụng */
  const handleSelectEffect = async (ef) => {
    if (!ef) return;
    if (!ef.isCustom || isFilterDownloaded(ef.id)) {
      await downloadFilterAssets(ef);
      eng.setEffect(ef.id);
      return;
    }
    if (dlProgress[ef.id] !== undefined) return;
    setDlProgress((prev) => ({ ...prev, [ef.id]: 10 }));
    await downloadFilterAssets(ef, (pct) => {
      setDlProgress((prev) => ({ ...prev, [ef.id]: pct }));
    });
    setDlProgress((prev) => {
      const next = { ...prev };
      delete next[ef.id];
      return next;
    });
    setEffectsList(getAllEffects());
    eng.setEffect(ef.id);
  };

  const closeFn = useRef(onClose),
    sheetRef = useRef(false);
  closeFn.current = onClose;
  sheetRef.current = sheet;

  /* gắn canvas / video vào bộ máy (kéo, chụm, cuộn chuột trên khung ngắm; lưu mức làm đẹp khi thả thanh trượt) */
  useLayoutEffect(
    () =>
      eng.attach({
        view: viewRef.current,
        vid: vidRef.current,
        flash: flashRef.current,
        pick: pickRef.current,
        br: brRef.current,
        fx: { sfx, toast: say },
      }),
    [eng, say],
  );
  /* ghi chú khi đang tải / không nạp được bộ nhận diện khuôn mặt */
  useLayoutEffect(() => onFaceNote(eng.note), [eng]);
  useLayoutEffect(() => {
    eng.setTitle(activeFrameEvent || title || "");
  }, [eng, activeFrameEvent, title]);
  /* kết quả mới → đóng bảng chia sẻ */
  useEffect(() => {
    setSheet(false);
  }, [u.resUrl, u.res]);

  /* bề ngang khung ảnh đang hiện (--fw): lớp nút trải theo khung, tối thiểu 600px. Khung ngang rộng thì ✕ và cột công cụ ra sát
     hai mép khung thay vì gom ở giữa che ảnh. Tính lại khi đổi cỡ màn hình hoặc đổi tỉ lệ khung (canvas đổi width / height) */
  useLayoutEffect(() => {
    if (!open) return undefined;
    const root = rootRef.current,
      view = viewRef.current;
    const lay = () => {
      const vw = root.clientWidth,
        vh = root.clientHeight,
        a = view.width / view.height || 9 / 16;
      if (vw && vh) {
        // Khi xoay ngang trên điện thoại hoặc màn hình ngang thấp: bung full 100% chiều rộng
        if (vw > vh && vh < 600) {
          root.style.setProperty("--fw", vw + "px");
        } else {
          root.style.setProperty("--fw", Math.min(vw, vh * a) + "px");
        }
      }
    };
    lay();
    const ro = new ResizeObserver(lay),
      mo = new MutationObserver(lay);
    ro.observe(root);
    mo.observe(view, { attributes: true, attributeFilter: ["width", "height"] });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [open]);

  /* mở: chặn cuộn trang, bật vòng vẽ + camera (hoặc hộp chọn ảnh, ngay trong lần bấm); đóng: dừng hết, trả focus về nút đã mở */
  useLayoutEffect(() => {
    if (!open) return undefined;
    const html = document.documentElement,
      back = document.activeElement;
    html.classList.add("no-scroll");
    eng.open(mode, seq);
    if (closeRef.current) closeRef.current.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (sheetRef.current) setSheet(false);
      else closeFn.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      eng.close();
      setSheet(false);
      html.classList.remove("no-scroll");
      if (back && back.focus) back.focus({ preventScroll: true });
    };
  }, [eng, open, mode, seq]);

  /* Tự động xoay icon & khung hình theo hướng thiết bị (hỗ trợ cả khi bật Khoá xoay màn hình trên điện thoại) */
  useEffect(() => {
    if (!open) return undefined;

    let resizeTimer = null;
    const syncOrientation = () => {
      let angle = 0;
      if (window.screen?.orientation && typeof window.screen.orientation.angle === "number") {
        angle = window.screen.orientation.angle;
      } else if (typeof window.orientation === "number") {
        angle = window.orientation;
      }
      if (angle === 90) setIconRot(90);
      else if (angle === 270 || angle === -90) setIconRot(-90);
      else if (angle === 180) setIconRot(180);
      else {
        if (window.innerWidth > window.innerHeight) setIconRot(90);
        else setIconRot(0);
      }

      // Tự động chuyển đổi khung camera sang ngang / dọc
      const land = isLandscape();
      if (u.ratio !== "1:1") {
        eng.setShape(u.ratio, land);
      }
    };

    const onTurnDebounced = () => {
      syncOrientation();
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(syncOrientation, 150);
    };

    onTurnDebounced();
    window.addEventListener("resize", onTurnDebounced);
    window.addEventListener("orientationchange", onTurnDebounced);
    if (window.screen?.orientation) {
      window.screen.orientation.addEventListener("change", onTurnDebounced);
    }

    let lastAngle = 0;
    const onDeviceMotion = (e) => {
      const gamma = e.gamma; // [-90, 90] độ nghiêng trái/phải
      const beta = e.beta;   // [-180, 180] độ nghiêng trước/sau
      if (gamma === null || beta === null) return;
      // Khi cầm máy để chụp ảnh/quay video (không đặt ngửa/úp phẳng trên bàn)
      if (Math.abs(beta) < 65) {
        if (gamma > 45) {
          // Xoay ngang sang phải
          if (lastAngle !== -90) {
            lastAngle = -90;
            setIconRot(-90);
            if (!u.land && u.ratio !== "1:1") eng.setShape(u.ratio, true);
          }
        } else if (gamma < -45) {
          // Xoay ngang sang trái
          if (lastAngle !== 90) {
            lastAngle = 90;
            setIconRot(90);
            if (!u.land && u.ratio !== "1:1") eng.setShape(u.ratio, true);
          }
        } else if (Math.abs(gamma) < 25) {
          // Dựng đứng máy (portrait)
          if (lastAngle !== 0) {
            lastAngle = 0;
            setIconRot(0);
            const isRealLandscape = window.innerWidth > window.innerHeight;
            if (!isRealLandscape && u.land && u.ratio !== "1:1") {
              eng.setShape(u.ratio, false);
            }
          }
        }
      }
    };

    if (window.DeviceOrientationEvent) {
      window.addEventListener("deviceorientation", onDeviceMotion, true);
    }

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener("resize", onTurnDebounced);
      window.removeEventListener("orientationchange", onTurnDebounced);
      if (window.screen?.orientation) {
        window.screen.orientation.removeEventListener("change", onTurnDebounced);
      }
      if (window.DeviceOrientationEvent) {
        window.removeEventListener("deviceorientation", onDeviceMotion, true);
      }
    };
  }, [open, eng, u.land, u.ratio]);

  const onTab = (e, k) => {
    eng.setKey(k);
    const b = e.currentTarget,
      bt = btRef.current;
    if (bt && b.offsetLeft !== undefined)
      bt.scrollLeft = b.offsetLeft - (bt.clientWidth - b.offsetWidth) / 2;
  };
  const lv = u.B[u.key],
    look = LOOKS[u.key],
    eyeOn = EYE_KEYS.includes(u.key);
  const video = u.mode === "video",
    resVideo = u.resKind === "video",
    busy = u.rec || u.cd > 0;
  const isShared = shared && shared.url === u.resUrl;
  const hasBeautyLevel = Object.values(u.B || {}).some((v) => v > 0);
  const beautyActive = u.beautyOn && hasBeautyLevel;
  const filterActive = u.flt && u.flt !== "none" && u.fltA > 0;
  const effectActive = u.effect && u.effect !== "none";
  const curEffect = effectsList.find((e) => e.id === u.effect) || effectsList[0];

  /* nút trên cột dọc bên phải (kiểu TikTok): biểu tượng + nhãn nhỏ, huy hiệu (vd 3s) nếu có */
  const rail = (key, icon, label, onClick, o = {}) => (
    <button
      key={key}
      type="button"
      className={cls("bx-rb", o.on && "on", o.dimmed && "dimmed")}
      onClick={onClick}
      disabled={o.disabled}
      hidden={o.hidden}
      aria-label={o.aria || label}
      aria-pressed={o.pressed}
      aria-expanded={o.expanded}
      title={o.aria || label}
    >
      <Icon name={icon} size={26} />
      {o.badge ? <b>{o.badge}</b> : null}
      {o.dot ? <span className="bx-dot" aria-hidden="true" /> : null}
      <small>{label}</small>
    </button>
  );
  const toggle = (k) => () => setPanel((p) => (p === k ? "" : k));

  return (
    <div
      id="booth"
      role="dialog"
      aria-modal="true"
      aria-label={"Photo booth " + BRAND.name}
      ref={rootRef}
      className={cls(open && "on", busy && "busy", u.land && "bx-land")}
      style={{ "--bx-icon-rot": `${iconRot}deg` }}
      data-rot={iconRot}
      data-land={u.land ? "true" : "false"}
      data-ratio={u.ratio}
      aria-hidden={open ? undefined : "true"}
    >
      {/* khung ngắm: màn rộng thì nút nằm ngoài khung, điện thoại dọc thì nút đè lên như app camera; chạm vào khung ngắm tự đóng Bottom Sheet */}
      <div
        className="bx-stage"
        onClick={() => {
          if (panel) setPanel("");
        }}
      >
        <canvas id="bxView" width="720" height="1280" ref={viewRef} />
        <video id="bxVid" playsInline muted autoPlay ref={vidRef} />
        <div className="bx-cd" style={u.cd ? { display: "grid" } : undefined}>
          <span key={u.cd}>{u.cd || null}</span>
        </div>
        <div className="bx-msg" style={u.msg ? { display: "block" } : undefined}>
          {u.msg}
        </div>
        <div className={cls("bx-hint", u.hint && "on")} role="status">
          Kéo để dời ảnh · Chụm hai ngón hoặc cuộn chuột để thu phóng
        </div>

        {/* Khung lấy nét Tap to Focus + Thanh kéo độ sáng mặt trời ☀️ */}
        {u.focus ? (
          <div
            className="bx-focus-reticle"
            style={{ left: `${u.focus.sx}px`, top: `${u.focus.sy}px` }}
            key={u.focus.ts}
          >
            <div className="bx-focus-box">
              <span className="tl" />
              <span className="tr" />
              <span className="bl" />
              <span className="br" />
            </div>
            <div className="bx-sun-bar">
              <div className="bx-sun-track" />
              <div className="bx-sun-icon" style={{ transform: `translateY(${-u.ev * 26}px)` }}>
                <Icon name="sun" size={16} />
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="bx-ui">
        <div className="bx-top">
          <button
            className="bx-x"
            type="button"
            aria-label="Đóng"
            ref={closeRef}
            onClick={() => onClose()}
          >
            <Icon name="x" size={26} />
          </button>
          {u.rec ? (
            <span className="bx-pill rec" role="status">
              <i />
              REC {mmss(u.recSec)} <small>/ {mmss(MAX_REC)}</small>
            </span>
          ) : (
            <span className="bx-pill">
              <i />
              Photo booth · {BRAND.name}
            </span>
          )}
        </div>

        <div
          className="bx-rail"
          role="toolbar"
          aria-label="Tuỳ chọn chụp"
          aria-orientation="vertical"
        >
          {rail("flip", "flip", u.facing === "user" ? "Cam trước" : "Cam sau", eng.flip, {
            hidden: u.cams === 1,
            disabled: busy,
            aria:
              "Đổi camera trước / sau (đang dùng camera " +
              (u.facing === "user" ? "trước" : "sau") +
              ")",
          })}
          {rail("flash", u.flash ? "zap" : "zapoff", "Flash", eng.toggleFlash, {
            on: u.flash,
            pressed: u.flash,
            disabled: video,
            aria: "Flash " + (u.flash ? "bật" : "tắt"),
          })}
          {rail("timer", "timer", "Hẹn giờ", eng.toggleTimer, {
            on: u.timer > 0,
            badge: u.timer ? u.timer + "s" : null,
            disabled: busy,
            aria: "Hẹn giờ: " + (u.timer ? u.timer + " giây" : "tắt") + ". Bấm để đổi",
          })}
          {rail("ratio", "fit", ratioLabel(u.ratio, u.land), eng.nextRatio, {
            disabled: busy,
            aria: "Tỉ lệ khung " + ratioLabel(u.ratio, u.land) + ". Bấm để đổi 9:16, 3:4, 1:1",
          })}
          <hr />
          {rail("frame", "frame", "Khung", toggle("frame"), {
            on: panel === "frame" || u.frame !== "none",
            expanded: panel === "frame",
          })}
          {rail("beauty", "sparkle", "Làm đẹp", toggle("beauty"), {
            on: beautyActive,
            expanded: panel === "beauty",
            dot: beautyActive,
            dimmed: !u.beautyOn,
            badge: !u.beautyOn ? "TẮT" : null,
          })}
          {rail("filter", "filters", "Bộ lọc", () => openFilterPanel("all"), {
            on: filterActive || effectActive,
            expanded: panel === "filter" || panel === "effect",
            dot: filterActive || effectActive,
            dimmed: !filterActive && !effectActive,
          })}
          {more
            ? rail("rotate", "rotate", u.land ? "Ngang" : "Dọc", eng.toggleLand, {
                on: u.land,
                pressed: u.land,
                disabled: busy || u.ratio === "1:1",
                aria: "Khung " + (u.land ? "ngang" : "dọc") + ". Bấm để xoay",
              })
            : null}
          {more
            ? rail("zoom", "search", "Thu phóng", toggle("zoom"), {
                on: panel === "zoom" || u.wide,
                expanded: panel === "zoom",
              })
            : null}
          {rail("more", more ? "up" : "down", more ? "Thu gọn" : "Thêm", () => setMore((m) => !m), {
            expanded: more,
          })}
        </div>

        <div className="bx-bottom">
          {/* bảng công cụ dạng TikTok Bottom Sheet (trượt từ đáy màn hình, không che mặt) */}
          <div className="bx-panel" hidden={!panel}>
            <div className="bx-sheet-bar">
              <span className="bx-sheet-handle" aria-hidden="true" />
              <div className="bx-sheet-header">
                <span className="bx-sheet-title">
                  {panel === "frame"
                    ? "Chọn khung ảnh"
                    : panel === "filter" || panel === "effect"
                      ? "Chọn Filter & Hiệu ứng"
                      : panel === "beauty"
                        ? "Làm đẹp & Trang điểm"
                        : "Thu phóng & Cắt ảnh"}
                </span>
                <button
                  type="button"
                  className="bx-sheet-close"
                  aria-label="Xong"
                  onClick={() => setPanel("")}
                >
                  <Icon name="check" size={14} />
                  <span>Xong</span>
                </button>
              </div>
            </div>

            <div className="bx-frames" hidden={panel !== "frame"}>
              {FRAMES.map(([f, t]) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={u.frame === f}
                  className={u.frame === f ? "on" : undefined}
                  onClick={() => eng.setFrame(f)}
                >
                  {t}
                </button>
              ))}
              {sortedEvents.length > 0 && u.frame !== "none" ? (
                <label
                  className="bx-frame-ev"
                  style={{
                    gridColumn: "1 / -1",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    marginTop: "6px",
                    fontSize: "12px",
                    color: "rgba(255,255,255,0.85)",
                  }}
                >
                  <span style={{ whiteSpace: "nowrap" }}>Tuần / Sự kiện:</span>
                  <select
                    value={frameEvId || (activeFrameEvent ? activeFrameEvent.id : "__today__")}
                    onChange={(e) => setFrameEvId(e.target.value)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: "6px 10px",
                      borderRadius: "8px",
                      background: "rgba(255,255,255,0.12)",
                      color: "#fff",
                      border: "1px solid rgba(255,255,255,0.2)",
                      fontSize: "12px",
                    }}
                  >
                    {sortedEvents.map((e) => {
                      const wk = e.week || isoWeek(e.start);
                      return (
                        <option key={e.id} value={e.id} style={{ color: "#111" }}>
                          {wk ? `Tuần ${wk} · ` : ""}
                          {e.name}
                          {live && e.id === live.id ? " (đang diễn ra)" : ""}
                        </option>
                      );
                    })}
                    <option value="__today__" style={{ color: "#111" }}>
                      Hôm nay (Tuần {isoWeek(today())})
                    </option>
                  </select>
                </label>
              ) : null}
            </div>

            <div className="bx-filters" hidden={panel !== "filter" && panel !== "effect"}>
              {/* Category Tabs kiểu TikTok */}
              <div className="bx-flt-tabs" role="tablist" aria-label="Danh mục Filter">
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterTab === "all"}
                  className={cls("bx-flt-tab", filterTab === "all" && "active")}
                  onClick={() => setFilterTab("all")}
                >
                  Tất cả ({effectsList.length + FILTERS.length - 1})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterTab === "ar"}
                  className={cls("bx-flt-tab", filterTab === "ar" && "active")}
                  onClick={() => setFilterTab("ar")}
                >
                  Hiệu ứng AR ({effectsList.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterTab === "color"}
                  className={cls("bx-flt-tab", filterTab === "color" && "active")}
                  onClick={() => setFilterTab("color")}
                >
                  Màu điện ảnh ({FILTERS.length})
                </button>
                <a
                  href="/filter"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bx-flt-create-link"
                  title="Tạo Filter mới trên Odoo"
                >
                  <Icon name="plus" size={12} />
                  <span>Tạo mới</span>
                </a>
              </div>

              {/* Slider độ mạnh bộ lọc màu khi đang bật */}
              {u.flt !== "none" && (filterTab === "color" || filterTab === "all") ? (
                <div className="bx-flt-slider-wrap">
                  <div className="bx-flt-slider-head">
                    <span>
                      Độ mạnh màu <b>{FILTERS.find((f) => f[0] === u.flt)?.[1] || ""}</b>: <b>{u.fltA}%</b>
                    </span>
                    <button
                      type="button"
                      className="bx-flt-clear-btn"
                      onClick={eng.clearFilter}
                      title="Tắt bộ lọc màu"
                    >
                      <Icon name="x" size={12} />
                      <span>Tắt màu</span>
                    </button>
                  </div>
                  <div className="bx-bs">
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={u.fltA}
                      aria-label="Độ mạnh bộ lọc"
                      onChange={(e) => eng.setFilterAmt(+e.target.value)}
                    />
                    <output>{u.fltA}</output>
                  </div>
                </div>
              ) : null}

              {/* Lưới dọc Vertical Grid cuộn mượt chuẩn TikTok */}
              <div
                className="bx-fx-grid"
                role="listbox"
                aria-label="Chọn hiệu ứng AR & Bộ lọc màu"
              >
                {/* Nút Tạo Filter Mới luôn ở đầu khi ở tab AR hoặc Tất cả */}
                {filterTab === "all" || filterTab === "ar" ? (
                  <a
                    href="/filter"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="bx-fx-bubble bx-fx-create-btn"
                    title="Tạo Filter mới trên Odoo"
                    aria-label="Tạo Filter mới"
                  >
                    <div className="bx-fx-circle create">
                      <Icon name="plus" size={22} />
                    </div>
                    <small className="bx-fx-name">Tạo Filter</small>
                  </a>
                ) : null}

                {/* Danh sách Hiệu ứng AR */}
                {(filterTab === "all" || filterTab === "ar") &&
                  effectsList.map((ef) => {
                    const on = u.effect === ef.id;
                    const pct = dlProgress[ef.id];
                    const isDownloading = pct !== undefined;
                    const downloaded = !ef.isCustom || isFilterDownloaded(ef.id);
                    const dash = 88;
                    const offset = dash - (dash * (pct || 0)) / 100;
                    return (
                      <button
                        key={"ef_" + ef.id}
                        type="button"
                        role="option"
                        aria-selected={on}
                        className={cls("bx-fx-bubble", on && "on")}
                        onClick={() => handleSelectEffect(ef)}
                        title={ef.name + (!downloaded ? " (Bấm để tải hiệu ứng)" : "")}
                        aria-label={ef.name}
                      >
                        <div className={cls("bx-fx-circle", ef.icon)}>
                          {ef.icon === "sgt" ? (
                            <span className="sgt-mark">SGT</span>
                          ) : ef.icon === "sparkle" ? (
                            <Icon name="sparkle" size={22} />
                          ) : ef.icon === "natural" ? (
                            <Icon name="leaf" size={22} />
                          ) : ef.icon === "none" ? (
                            <Icon name="ban" size={24} />
                          ) : (
                            <span className="bx-fx-emoji">{ef.icon}</span>
                          )}
                          {isDownloading ? (
                            <span className="bx-fx-dl-overlay" aria-label={`Đang tải ${pct}%`}>
                              <svg className="bx-fx-dl-spin" viewBox="0 0 34 34">
                                <circle className="bg" cx="17" cy="17" r="14" />
                                <circle
                                  className="fg"
                                  cx="17"
                                  cy="17"
                                  r="14"
                                  strokeDasharray={dash}
                                  strokeDashoffset={offset}
                                />
                              </svg>
                            </span>
                          ) : null}
                        </div>
                        {!downloaded && !isDownloading ? (
                          <span className="bx-fx-dl-badge" title="Tải về từ đám mây">
                            <Icon name="download" size={10} />
                          </span>
                        ) : null}
                        <small className="bx-fx-name">{ef.name}</small>
                      </button>
                    );
                  })}

                {/* Header phân cách nếu xem Tất cả */}
                {filterTab === "all" ? (
                  <div className="bx-flt-sec-title">Bộ lọc màu điện ảnh</div>
                ) : null}

                {/* Danh sách Bộ lọc màu */}
                {(filterTab === "all" || filterTab === "color") &&
                  FILTERS.map(([k, t, , sw]) => (
                    <button
                      key={"flt_" + k}
                      type="button"
                      role="option"
                      aria-selected={u.flt === k}
                      className={cls("bx-flt-item", u.flt === k && "on")}
                      onClick={() => eng.setFilter(k)}
                      title={t}
                      aria-label={t}
                    >
                      <i
                        style={{
                          background:
                            k === "none"
                              ? "rgba(255,255,255,0.08)"
                              : `linear-gradient(135deg, ${sw[0]}, ${sw[1]})`,
                        }}
                      >
                        {k === "none" ? <Icon name="ban" size={16} /> : null}
                      </i>
                      <small className="bx-flt-name">{t}</small>
                    </button>
                  ))}
              </div>
            </div>
            <div className="bx-beauty" hidden={panel !== "beauty"}>
              <div className="bx-beauty-top">
                <div className="bx-seg" role="group" aria-label="Nhóm làm đẹp">
                  {GROUPS.map(([g, t]) => (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={bgroup === g}
                      className={bgroup === g ? "on" : undefined}
                      onClick={() => {
                        setBgroup(g);
                        eng.setKey(TABS.find((x) => x[2] === g)[0]);
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <div className="bx-beauty-actions">
                  <button
                    type="button"
                    className="bx-reset-all-btn"
                    onClick={eng.resetBeauty}
                    title="Đặt lại toàn bộ thông số làm đẹp về mặc định"
                  >
                    <Icon name="undo" size={13} />
                    <span>Đặt lại tất cả</span>
                  </button>
                  <button
                    type="button"
                    className={cls("bx-master-toggle", u.beautyOn && "on")}
                    onClick={eng.toggleBeauty}
                    aria-pressed={u.beautyOn}
                    title={u.beautyOn ? "Tắt làm đẹp (so sánh trước/sau)" : "Bật làm đẹp"}
                  >
                    <Icon name="sparkle" size={14} />
                    <span>{u.beautyOn ? "Đang bật" : "Đã tắt"}</span>
                  </button>
                </div>
              </div>
              <div className="bx-bt" role="tablist" aria-label="Làm đẹp" ref={btRef}>
                {TABS.filter((x) => x[2] === bgroup).map(([k, t]) => {
                  const on = k === u.key,
                    has = u.B[k] > 0;
                  return (
                    <button
                      key={k}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      className={cls(on && "on", has && "has")}
                      onClick={(e) => onTab(e, k)}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
              {/* thẻ mẫu: "Không" tắt mục; bấm mẫu là bật ở mức vừa phải rồi chỉnh tiếp bằng thanh cường độ */}
              {look && look.items ? (
                <div className="bx-cards" role="listbox" aria-label="Mẫu" ref={cardsRef}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={!lv}
                    className={cls("bx-card", !lv && "on")}
                    onClick={() => eng.setLook(u.key, "none")}
                  >
                    <span className="bx-none" aria-hidden="true" />
                    <small>{u.key === "tone" ? "Gốc" : "Không"}</small>
                  </button>
                  {look.items.map((it) => {
                    const on = lv > 0 && u.look[u.key] === it[0];
                    return (
                      <button
                        key={it[0]}
                        type="button"
                        role="option"
                        aria-selected={on}
                        className={cls("bx-card", on && "on")}
                        onClick={() => eng.setLook(u.key, it[0])}
                      >
                        <img src={thumb(u.key, it)} alt="" draggable="false" />
                        <small>{it[1]}</small>
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <div className="bx-bs">
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={lv}
                  aria-label="Cường độ"
                  ref={brRef}
                  onChange={(e) => eng.setLevel(+e.target.value)}
                />
                <output>{lv}</output>
                <button
                  type="button"
                  className="bx-rs"
                  aria-label="Đặt lại làm đẹp"
                  title="Đặt lại"
                  onClick={eng.resetBeauty}
                >
                  <Icon name="undo" size={15} />
                </button>
              </div>
              {u.key === "tone" ? (
                <div className="bx-bs bx-temp">
                  <small>Lạnh</small>
                  <input
                    type="range"
                    min="-100"
                    max="100"
                    step="1"
                    value={u.look.temp}
                    aria-label="Tông da lạnh hay ấm"
                    onChange={(e) => eng.setTemp(+e.target.value)}
                  />
                  <small>Ấm</small>
                </div>
              ) : null}
              <div
                className="bx-bn"
                role="status"
                style={u.note ? { display: "block" } : undefined}
              >
                {u.note}
              </div>
            </div>
            <div
              className="bx-zoom"
              role="group"
              aria-label="Thu phóng và cắt ảnh"
              hidden={panel !== "zoom"}
            >
              <button type="button" aria-label="Thu nhỏ" onClick={eng.zoomOut}>
                −
              </button>
              <input
                type="range"
                min={u.zMin}
                max="4"
                step="0.01"
                value={u.z}
                aria-label="Thu phóng ảnh"
                onChange={(e) => eng.zoomTo(parseFloat(e.target.value))}
              />
              <button type="button" aria-label="Phóng to" onClick={eng.zoomIn}>
                +
              </button>
              <button
                type="button"
                className={cls("bx-reset bx-wide", u.wide && "on")}
                aria-pressed={String(u.wide)}
                aria-label="Góc rộng: thấy cả khung hình"
                onClick={eng.toggleWide}
              >
                Góc rộng
              </button>
              <button type="button" className="bx-reset" onClick={eng.zoomReset}>
                Đặt lại
              </button>
            </div>
          </div>

          <div className="bx-mode" role="tablist" aria-label="Chế độ">
            <button
              type="button"
              role="tab"
              className={video ? undefined : "on"}
              aria-selected={!video}
              disabled={busy}
              onClick={() => eng.setMode("photo")}
            >
              Ảnh
            </button>
            <button
              type="button"
              role="tab"
              className={video ? "on" : undefined}
              aria-selected={video}
              disabled={busy}
              onClick={() => eng.setMode("video")}
            >
              Video
            </button>
          </div>
          <div className="bx-row">
            <button
              className="bx-gal"
              type="button"
              aria-label="Chọn ảnh từ thư viện"
              title="Chọn ảnh từ máy"
              disabled={u.rec}
              onClick={eng.fileBtn}
            >
              <span>
                <Icon name="image" size={22} />
              </span>
              <small>Thư viện</small>
            </button>
            <button
              className={cls(
                "bx-shut",
                video && "vid",
                u.rec && "recording",
                u.cd > 0 && "counting",
              )}
              type="button"
              onClick={eng.shutter}
              aria-label={
                u.cd > 0 ? "Huỷ hẹn giờ" : u.rec ? "Dừng quay" : video ? "Bắt đầu quay" : "Chụp"
              }
            >
              <i />
            </button>
            <button
              className={cls(
                "bx-fx-btn",
                (effectActive || filterActive) && "active",
                (panel === "filter" || panel === "effect") && "open",
              )}
              type="button"
              aria-label="Hiệu ứng AR & Filter"
              title="Hiệu ứng"
              disabled={u.rec}
              onClick={() => openFilterPanel("ar")}
            >
              <span className="bx-fx-thumb">
                {u.effect === "saigontrade" ? (
                  <span className="bx-fx-badge sgt">SGT</span>
                ) : u.effect === "natural" ? (
                  <span className="bx-fx-badge natural">
                    <Icon name="leaf" size={18} />
                  </span>
                ) : u.effect === "beauty" ? (
                  <span className="bx-fx-badge beauty">
                    <Icon name="sparkle" size={20} />
                  </span>
                ) : curEffect && curEffect.isCustom ? (
                  <span className="bx-fx-badge custom">{curEffect.icon || "✨"}</span>
                ) : (
                  <Icon name="sparkle" size={22} />
                )}
              </span>
              <small>Hiệu ứng</small>
            </button>
          </div>
          <div className="bx-priv">
            <Icon name="lock" size={11} />
            Ảnh chỉ bạn xem được, trừ khi bạn chia sẻ vào album
          </div>
        </div>
      </div>

      <div className={cls("bx-light", u.light && "on")} aria-hidden="true" />
      <div className="bx-flash" ref={flashRef} />

      <div className={cls("bx-res", u.res && "on")}>
        {resVideo ? (
          u.res ? (
            <video
              key={u.resUrl}
              src={u.resUrl || undefined}
              controls
              autoPlay
              playsInline
              loop
              aria-label="Video vừa quay"
            />
          ) : null
        ) : (
          <img alt="Ảnh vừa chụp" src={u.resUrl || undefined} />
        )}
        <div className="acts">
          {isShared ? (
            <>
              <a className="btn btn-primary" href={"/su-kien/" + shared.event}>
                <Icon name="check" size={17} />
                Đã chia sẻ · Xem album
              </a>
              <button
                className="btn btn-primary btn-shine"
                type="button"
                style={{ background: "linear-gradient(135deg, #b81e20, #e0245e)" }}
                onClick={() => {
                  if (onPostReel) {
                    onPostReel(
                      shared.photo || {
                        src: u.resUrl,
                        thumb: u.resUrl,
                        type: resVideo ? "video" : "photo",
                        eventId: shared.event,
                      },
                    );
                  }
                }}
              >
                <Icon name="reel" size={17} />
                Đăng lên Reel
              </button>
            </>
          ) : (
            <button className="btn btn-primary" type="button" onClick={() => setSheet(true)}>
              <Icon name="folder" size={17} />
              Chia sẻ vào album
            </button>
          )}
          <button className="btn btn-light" type="button" onClick={eng.save}>
            <Icon name="download" size={17} />
            {resVideo ? "Lưu video" : "Lưu ảnh"}
          </button>
          <button className="btn btn-light" type="button" onClick={eng.share}>
            <Icon name="share" size={17} />
            Chia sẻ
          </button>
          <button className="btn btn-ghost-light" type="button" onClick={eng.again}>
            <Icon name={resVideo ? "video" : "camera"} size={17} />
            {resVideo ? "Quay lại" : "Chụp lại"}
          </button>
        </div>
      </div>

      <input type="file" accept="image/*" hidden ref={pickRef} onChange={eng.onPick} />
      {/* bảng Chia sẻ vào album: cố định giữa màn hình trên lớp nền mờ; bấm ra ngoài (hoặc Esc) để đóng */}
      {sheet && u.res ? (
        <div
          className="bx-modal"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSheet(false);
          }}
        >
          <AlbumShare
            getResult={eng.result}
            kind={u.resKind}
            events={events}
            live={live}
            defaultEvId={activeFrameEvent ? activeFrameEvent.id : ""}
            say={say}
            onClose={() => setSheet(false)}
            onDone={(id, photo) => {
              setShared({ url: u.resUrl, event: id, photo: photo || null });
              setSheet(false);
              if (onShared) onShared(id);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
