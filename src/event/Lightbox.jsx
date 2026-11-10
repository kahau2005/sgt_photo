/* Lightbox xem ảnh / video toàn màn hình.
   - Ảnh: vừa khung khi mở. Phóng to / thu nhỏ: con lăn chuột (quanh vị trí con trỏ), chụm 2 ngón, nút − / +, phím + / −,
     nhấp (chạm) đúp để phóng 2,5× tại chỗ đó; đã phóng to thì kéo để di chuyển (không kéo lố mép ảnh); nút % / phím 0 về vừa khung.
     Thu phóng ghi thẳng vào style.transform, không render lại React khi đang kéo.
   - Video: nằm gọn trong khung, có thanh điều khiển, tự phát. Không áp hiệu ứng biến hình (transform) lên thẻ video:
     trên một số card đồ hoạ Windows video bị transform sẽ chỉ còn tiếng, mất hình.
   - Chuyển: ‹ › / phím ← → / vuốt ngang (khi chưa phóng to) / dải ảnh nhỏ bên dưới. Đóng: ✕ / Esc / vuốt xuống / bấm nền.
   - Mỗi mục có liên kết riêng ?m=<id>; đang mở thì khoá cuộn trang. Chế độ Quản trị có thêm nút Xoá. */
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { setParam, fold } from "../lib/env.js";
import { stamp } from "../lib/format.js";
import Icon from "../ui/Icon.jsx";

const MAX_Z = 8,
  STEP = 1.5,
  DBL_Z = 2.5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Ảnh thu phóng / kéo được trong khung. onZoom(z): báo mức phóng (1 = vừa khung); onNav(±1), onClose(): vuốt / chạm nền */
const ZoomImage = forwardRef(function ZoomImage({ it, onZoom, onNav, onClose }, ref) {
  const wrapRef = useRef(null),
    imgRef = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [nat, setNat] = useState(() => (it.w && it.h ? { w: it.w, h: it.h } : null));
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const T = useRef({ z: 1, x: 0, y: 0 }).current;

  /* kích thước vừa khung (ảnh nhỏ hơn khung thì giữ nguyên cỡ, không phóng mờ) */
  const f = nat && box.w ? Math.min(box.w / nat.w, box.h / nat.h, 1) : 0;
  const fw = nat ? nat.w * f : 0,
    fh = nat ? nat.h * f : 0;
  const S = useRef({}).current;
  S.fw = fw;
  S.fh = fh;
  S.box = box;

  const apply = useCallback(
    (anim) => {
      const el = imgRef.current;
      if (!el) return;
      el.style.transition = anim ? "transform .28s cubic-bezier(.25,.8,.25,1)" : "none";
      el.style.transform = "translate3d(" + T.x + "px," + T.y + "px,0) scale(" + T.z + ")";
      if (wrapRef.current) wrapRef.current.classList.toggle("zoomed", T.z > 1.001);
    },
    [T],
  );
  /* không cho kéo lố: mép ảnh không vào sâu hơn mép khung */
  const bound = useCallback(() => {
    const mx = Math.max(0, (S.fw * T.z - S.box.w) / 2),
      my = Math.max(0, (S.fh * T.z - S.box.h) / 2);
    T.x = clamp(T.x, -mx, mx);
    T.y = clamp(T.y, -my, my);
  }, [S, T]);
  /** phóng tới mức z quanh điểm (px, py) tính từ tâm khung */
  const zoomTo = useCallback(
    (z, px = 0, py = 0, anim = true) => {
      z = clamp(z, 1, MAX_Z);
      const k = z / T.z;
      T.x = px - (px - T.x) * k;
      T.y = py - (py - T.y) * k;
      T.z = z;
      if (z === 1) {
        T.x = 0;
        T.y = 0;
      }
      bound();
      apply(anim);
      onZoom(z);
    },
    [T, bound, apply, onZoom],
  );
  useImperativeHandle(ref, () => ({ zoomBy: (k) => zoomTo(T.z * k), reset: () => zoomTo(1) }), [
    T,
    zoomTo,
  ]);

  /* đo khung (và đo lại khi đổi cỡ cửa sổ) */
  useLayoutEffect(() => {
    const el = wrapRef.current;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox((b) => (b.w === r.width && b.h === r.height ? b : { w: r.width, h: r.height }));
    };
    measure();
    if (!("ResizeObserver" in window)) {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    bound();
    apply(false);
  }, [fw, fh, box, bound, apply]);
  useEffect(() => {
    onZoom(1);
  }, [onZoom]);

  /* chuột / cảm ứng: kéo khi đã phóng to, chụm 2 ngón, chạm đúp, vuốt (chưa phóng to), chạm nền để đóng */
  useEffect(() => {
    const el = wrapRef.current;
    const pts = new Map();
    let start = null,
      pinch = null,
      lastTap = null;
    const at = (cx, cy) => {
      const r = el.getBoundingClientRect();
      return [cx - r.left - r.width / 2, cy - r.top - r.height / 2];
    };
    const down = (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* bỏ qua */
      }
      if (pts.size === 1)
        start = {
          x: e.clientX,
          y: e.clientY,
          tx: T.x,
          ty: T.y,
          onImg: e.target === imgRef.current || e.target.classList?.contains("lb-ph"),
          moved: false,
          type: e.pointerType,
        };
      else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: T.z };
        if (start) start.moved = true;
      }
    };
    const move = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()];
        const [px, py] = at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        zoomTo((pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.d, px, py, false);
        return;
      }
      if (!start) return;
      const dx = e.clientX - start.x,
        dy = e.clientY - start.y;
      if (Math.abs(dx) + Math.abs(dy) > 5) start.moved = true;
      if (T.z > 1.001) {
        T.x = start.tx + dx;
        T.y = start.ty + dy;
        bound();
        apply(false);
        el.classList.add("drag");
      }
    };
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      el.classList.remove("drag");
      if (pinch) {
        if (pts.size < 2) pinch = null;
        /* còn một ngón: tiếp tục kéo từ vị trí ngón đó */
        if (pts.size === 1) {
          const [p] = [...pts.values()];
          start = {
            x: p[0],
            y: p[1],
            tx: T.x,
            ty: T.y,
            onImg: true,
            moved: true,
            type: e.pointerType,
          };
        } else start = null;
        return;
      }
      if (!start) return;
      const s = start,
        dx = e.clientX - s.x,
        dy = e.clientY - s.y;
      start = null;
      if (s.moved) {
        /* vuốt khi chưa phóng to (cảm ứng / bút) */
        if (T.z <= 1.001 && s.type !== "mouse") {
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) onNav(dx < 0 ? 1 : -1);
          else if (dy > 110 && dy > Math.abs(dx) * 1.5) onClose();
        }
        return;
      }
      /* chạm / nhấp: hai lần liên tiếp trên ảnh → phóng to / về vừa khung; một lần trên nền (chưa phóng to) → đóng */
      const now = Date.now();
      if (
        s.onImg &&
        lastTap &&
        now - lastTap.t < 320 &&
        Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30
      ) {
        lastTap = null;
        const [px, py] = at(e.clientX, e.clientY);
        zoomTo(T.z > 1.001 ? 1 : DBL_Z, px, py);
        return;
      }
      lastTap = s.onImg ? { t: now, x: e.clientX, y: e.clientY } : null;
      if (!s.onImg && T.z <= 1.001) onClose();
    };
    const cancel = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!pts.size) start = null;
      el.classList.remove("drag");
    };
    /* con lăn: phóng quanh con trỏ; ctrl + con lăn (chụm trên touchpad) nhạy hơn */
    const wheel = (e) => {
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      const [px, py] = at(e.clientX, e.clientY);
      zoomTo(T.z * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018)), px, py, false);
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      el.removeEventListener("wheel", wheel);
    };
  }, [T, zoomTo, bound, apply, onNav, onClose]);

  const pos = nat
    ? { width: fw, height: fh, left: (box.w - fw) / 2, top: (box.h - fh) / 2 }
    : undefined;
  return (
    <div className="lb-zoom" ref={wrapRef}>
      {/* ảnh nhỏ hiện ngay trong lúc chờ ảnh lớn tải */}
      {!loaded && it.thumb ? (
        <img
          className={"lb-ph" + (nat ? "" : " lb-preview-fit")}
          src={it.thumb}
          alt=""
          style={pos}
          draggable="false"
          onLoad={(e) => {
            if (!nat) setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight });
          }}
        />
      ) : null}
      <img
        ref={imgRef}
        className={"lb-img" + (loaded ? " on" : "") + (nat ? "" : " measuring")}
        src={it.src}
        decoding="async"
        fetchPriority="high"
        onError={() => setFailed(true)}
        alt={it.caption || "Ảnh của " + it.name}
        style={pos}
        draggable="false"
        onLoad={(e) => {
          const im = e.currentTarget;
          setNat({ w: im.naturalWidth, h: im.naturalHeight });
          setLoaded(true);
        }}
      />
      {!loaded ? (
        <span className="lb-load-status" role="status">
          {failed ? "Chưa tải được ảnh gốc. Đóng rồi mở lại để thử lại." : "Đang tải ảnh gốc…"}
        </span>
      ) : null}
    </div>
  );
});

/** list: các mục đang hiện trên lưới; eventId: để đặt tên file tải về; onShare(); onDelete(item); canDelete(item) (admin hoặc người đăng) */
const Lightbox = forwardRef(function Lightbox(
  { list, eventId, onShare, onDelete, canDelete },
  ref,
) {
  const lbRef = useRef(null),
    xRef = useRef(null),
    zoomRef = useRef(null),
    stripRef = useRef(null);
  const [cur, setCur] = useState(-1); /* -1 = đóng */
  const [z, setZ] = useState(1);
  const S = useRef({ cur: -1, n: 0 }).current; /* đọc đồng bộ trong handler phím */
  S.cur = cur;
  S.n = list.length;

  const show = useCallback(
    (i) => {
      if (!S.n) return;
      setCur(((i % S.n) + S.n) % S.n);
    },
    [S],
  );
  const close = useCallback(() => {
    setCur(-1);
    setParam("m", null);
  }, []);
  const nav = useCallback((d) => show(S.cur + d), [S, show]);
  useImperativeHandle(ref, () => ({ open: show }), [show]);

  const it = cur >= 0 ? list[cur] : null;
  const open = !!it,
    vid = !!it && it.type === "video",
    many = list.length > 1;

  /* danh sách đổi (xoá, đổi bộ lọc) → giữ trong giới hạn, hết thì đóng */
  useEffect(() => {
    if (cur < 0) return;
    if (!list.length) close();
    else if (cur >= list.length) setCur(list.length - 1);
  }, [list, cur, close]);

  /* Liên kết riêng + đưa ảnh nhỏ đang xem vào giữa dải. Chỉ tải ảnh gốc đang mở. */
  useEffect(() => {
    if (!it) return;
    setParam("m", it.id);
    const th = stripRef.current && stripRef.current.children[cur];
    if (th) th.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [it, cur, list, many]);

  /* mở: khoá cuộn trang, đưa focus vào nút Đóng; đóng: trả focus */
  useLayoutEffect(() => {
    if (!open) return undefined;
    const back = document.activeElement,
      html = document.documentElement;
    html.style.overflow = "hidden";
    if (xRef.current) xRef.current.focus({ preventScroll: true });
    return () => {
      html.style.overflow = "";
      if (back && back.focus) back.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      const onVideo = e.target && e.target.tagName === "VIDEO";
      if (e.key === "Escape") close();
      else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !onVideo)
        nav(e.key === "ArrowLeft" ? -1 : 1); /* trên video: ← → để tua */
      else if (zoomRef.current && (e.key === "+" || e.key === "=")) zoomRef.current.zoomBy(STEP);
      else if (zoomRef.current && (e.key === "-" || e.key === "_"))
        zoomRef.current.zoomBy(1 / STEP);
      else if (zoomRef.current && e.key === "0") zoomRef.current.reset();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, nav, close]);

  const onBackdrop = (e) => {
    if (e.target === e.currentTarget) close();
  };
  const dlName = it
    ? eventId +
      "-" +
      (fold(it.name)
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "anh") +
      "-" +
      it.id +
      "." +
      it.src.split(".").pop()
    : "";
  const zoomed = z > 1.001;

  return (
    <div
      className="lb"
      ref={lbRef}
      role="dialog"
      aria-modal="true"
      aria-label="Xem ảnh và video"
      hidden={!open}
    >
      <div className="lb-top">
        <div className="lb-info">
          <span className="lb-count">{open ? cur + 1 + " / " + list.length : ""}</span>
          {it ? (
            <div className="lb-meta">
              <b>
                {it.name}
                {it.dept ? <span> · {it.dept}</span> : null}
              </b>
              <small>
                {it.caption ? it.caption + " · " : ""}
                {stamp(it.created)}
              </small>
            </div>
          ) : null}
        </div>
        <div className="lb-tools">
          {it ? (
            <a
              className="lb-b"
              href={it.src}
              download={dlName}
              title={vid ? "Tải video gốc" : "Tải ảnh gốc"}
              aria-label={vid ? "Tải video" : "Tải ảnh"}
            >
              <Icon name="download" size={19} />
            </a>
          ) : null}
          <button
            className="lb-b"
            type="button"
            title="Sao chép liên kết"
            aria-label="Sao chép liên kết"
            onClick={onShare}
          >
            <Icon name="link" size={19} />
          </button>
          {onDelete && it && (canDelete ? canDelete(it) : true) ? (
            <button
              className="lb-b danger"
              type="button"
              title="Xoá"
              aria-label="Xoá"
              onClick={() => onDelete(it)}
            >
              <Icon name="trash" size={19} />
            </button>
          ) : null}
          <button
            className="lb-b close"
            type="button"
            aria-label="Đóng"
            title="Đóng (Esc)"
            ref={xRef}
            onClick={close}
          >
            <Icon name="x" size={20} />
          </button>
        </div>
      </div>

      <div className="lb-stage" onClick={onBackdrop}>
        {it ? (
          vid ? (
            <div className="lb-video" key={it.id} onClick={onBackdrop}>
              <video
                src={it.src}
                poster={it.thumb || undefined}
                controls
                autoPlay
                playsInline
                aria-label={it.caption || "Video của " + it.name}
              />
            </div>
          ) : (
            <ZoomImage
              key={it.id}
              ref={zoomRef}
              it={it}
              onZoom={setZ}
              onNav={nav}
              onClose={close}
            />
          )
        ) : null}
        {many ? (
          <button className="lb-nav prev" type="button" aria-label="Trước" onClick={() => nav(-1)}>
            <Icon name="prev" size={24} />
          </button>
        ) : null}
        {many ? (
          <button className="lb-nav next" type="button" aria-label="Sau" onClick={() => nav(1)}>
            <Icon name="next" size={24} />
          </button>
        ) : null}
        {it && !vid ? (
          <div className="lb-zoombar" role="group" aria-label="Thu phóng">
            <button
              type="button"
              aria-label="Thu nhỏ"
              title="Thu nhỏ (−)"
              disabled={!zoomed}
              onClick={() => zoomRef.current.zoomBy(1 / STEP)}
            >
              <Icon name="minus" size={18} />
            </button>
            <button
              type="button"
              className="pct"
              title="Vừa khung (0)"
              onClick={() => zoomRef.current.reset()}
            >
              {Math.round(z * 100)}%
            </button>
            <button
              type="button"
              aria-label="Phóng to"
              title="Phóng to (+)"
              disabled={z >= MAX_Z}
              onClick={() => zoomRef.current.zoomBy(STEP)}
            >
              <Icon name="plus" size={18} />
            </button>
            <button
              type="button"
              aria-label="Vừa khung"
              title="Vừa khung (0)"
              disabled={!zoomed}
              onClick={() => zoomRef.current.reset()}
            >
              <Icon name="fit" size={17} />
            </button>
            <span className="lb-hint">
              {zoomed ? "Kéo để di chuyển" : "Cuộn chuột hoặc nhấp đúp để phóng to"}
            </span>
          </div>
        ) : null}
      </div>

      {/* dải ảnh nhỏ để chuyển nhanh (video: ô tối có ▶, không tải video) */}
      {open && many ? (
        <div className="lb-strip" ref={stripRef} role="group" aria-label="Chọn ảnh / video">
          {list.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={i === cur ? "on" : undefined}
              aria-current={i === cur ? "true" : undefined}
              aria-label={(p.type === "video" ? "Video " : "Ảnh ") + (i + 1) + ": " + p.name}
              onClick={() => show(i)}
            >
              {p.type === "video" ? (
                <span className="lb-th-v">
                  <Icon name="play" size={16} />
                </span>
              ) : (
                <img src={p.thumb} alt="" loading="lazy" decoding="async" />
              )}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
});

export default Lightbox;
