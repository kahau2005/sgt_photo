/* PHOTO BOOTH: máy ảnh hoặc ảnh chọn từ máy → khung ngắm canvas với các kiểu khung (dải phim, poster, ống nhòm, không khung),
   kéo / chụm / cuộn chuột để cắt ảnh, góc rộng, làm đẹp theo khuôn mặt, chế độ Ảnh / Video, hẹn giờ (tắt / 3 / 5 / 10 giây), flash.
   Chụp / quay xong → lưu về máy, chia sẻ (bảng chia sẻ của điện thoại), Chia sẻ vào album (cần đăng nhập bằng tài khoản Odoo:
   lưu vào album web của buổi đã chọn và vào Odoo, ghi người đăng), chụp lại.
   Mở / đóng theo props: open, mode ('camera' | 'file'), seq (tăng mỗi lần mở); Esc hoặc ✕ để đóng.
   title: tên buổi in trên khung (buổi đang diễn ra hôm nay), trống thì in "Saigon Trade tại SECC".
   events / live: danh sách buổi để chọn khi chia sẻ (mặc định buổi đang diễn ra); onShared() sau khi chia sẻ xong (tải lại danh sách).
   Phần vẽ, camera, quay video, làm đẹp nằm trong engine.js; component này chỉ dựng giao diện và nối sự kiện. */
import "../styles/booth.css";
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
import { BRAND } from "../config.js";
import { TABS, GROUPS, FRAMES, cls, mmss, today } from "./constants.js";
import AlbumShare, { upload } from "./AlbumShare.jsx";
import BoothToolbar from "./BoothToolbar.jsx";
import ResultPreview from "./ResultPreview.jsx";
import FilterPanel from "./panels/FilterPanel.jsx";
import BeautyPanel from "./panels/BeautyPanel.jsx";
import ZoomPanel from "./panels/ZoomPanel.jsx";

const EYE_TABS = [];
const EYE_KEYS = [];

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
  onPersonalSaved,
}) {
  const { user } = useAuth();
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
  const [filterTab, setFilterTab] =
    useState("all"); /* danh mục filter kiểu TikTok: 'all' | 'ar' | 'color' */
  const [more, setMore] = useState(false);
  const [bgroup, setBgroup] = useState("skin"); /* nhóm làm đẹp đang xem */
  const [eyeKey, setEyeKey] =
    useState("lash"); /* mục mắt xem gần nhất (bấm "Chi tiết mắt" thì mở lại mục này) */
  const [shared, setShared] =
    useState(null); /* { url: kết quả đã chia sẻ, event } để không gửi trùng */
  const [personalSaved, setPersonalSaved] = useState(null); /* { url, item } đã lưu vào Gallery cá nhân */
  const [personalPct, setPersonalPct] = useState(-1);
  const [effectsList, setEffectsList] = useState(() => getAllEffects());
  const [dlProgress, setDlProgress] = useState(
    {},
  ); /* { [filterId]: pct (0..100) } khi đang tải filter kiểu TikTok */
  const sortedEvents = useMemo(() => {
    const sorted = [...events].sort((a, b) => (b.start || "").localeCompare(a.start || ""));
    const recent = sorted.slice(0, 40);
    // Album đang mở vẫn phải chọn được khi nằm ngoài danh sách gần đây.
    const selected = sorted.find((event) => event.id === initialEventId);
    return selected && !recent.includes(selected) ? [selected, ...recent] : recent;
  }, [events, initialEventId]);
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

  /* Tự động xoay icon & khung hình theo hướng thiết bị */
  const uLandRef = useRef(u.land);
  const uRatioRef = useRef(u.ratio);
  const iconRotRef = useRef(iconRot);
  uLandRef.current = u.land;
  uRatioRef.current = u.ratio;
  iconRotRef.current = iconRot;

  useEffect(() => {
    if (!open) return undefined;

    let resizeTimer = null;
    const syncOrientation = () => {
      const isLand = isLandscape();
      let angle = 0;
      if (window.screen?.orientation && typeof window.screen.orientation.angle === "number") {
        angle = window.screen.orientation.angle;
      } else if (typeof window.orientation === "number") {
        angle = window.orientation;
      }

      let newRot = 0;
      if (angle === 90) newRot = 90;
      else if (angle === 270 || angle === -90) newRot = -90;
      else if (angle === 180) newRot = 180;
      else if (isLand) newRot = 90;
      else newRot = 0;

      if (iconRotRef.current !== newRot) {
        setIconRot(newRot);
      }

      // Chỉ cập nhật khi trạng thái thực sự thay đổi để tránh vòng lặp giật nháy
      if (uRatioRef.current !== "1:1" && uLandRef.current !== isLand) {
        eng.setShape(uRatioRef.current, isLand);
      }
    };

    const onTurn = () => {
      syncOrientation();
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(syncOrientation, 150);
    };

    onTurn();
    window.addEventListener("resize", onTurn);
    window.addEventListener("orientationchange", onTurn);
    if (window.screen?.orientation) {
      window.screen.orientation.addEventListener("change", onTurn);
    }

    // Xoay icon theo cảm biến (có throttle 100ms và deadband chống rung giật)
    let motionTimer = null;
    const onDeviceMotion = (e) => {
      if (motionTimer) return;
      motionTimer = setTimeout(() => {
        motionTimer = null;
      }, 100);

      const gamma = e.gamma;
      const beta = e.beta;
      if (gamma === null || beta === null) return;
      if (Math.abs(beta) < 65) {
        let rot = iconRotRef.current;
        if (gamma > 55) rot = -90;
        else if (gamma < -55) rot = 90;
        else if (Math.abs(gamma) < 25 && (rot === 90 || rot === -90)) {
          if (!isLandscape()) rot = 0;
        }
        if (rot !== iconRotRef.current) {
          setIconRot(rot);
        }
      }
    };

    if (window.DeviceOrientationEvent) {
      window.addEventListener("deviceorientation", onDeviceMotion, true);
    }

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (motionTimer) clearTimeout(motionTimer);
      window.removeEventListener("resize", onTurn);
      window.removeEventListener("orientationchange", onTurn);
      if (window.screen?.orientation) {
        window.screen.orientation.removeEventListener("change", onTurn);
      }
      if (window.DeviceOrientationEvent) {
        window.removeEventListener("deviceorientation", onDeviceMotion, true);
      }
    };
  }, [open, eng]);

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
  const isPersonalSaved = personalSaved && personalSaved.url === u.resUrl;
  const inGalleryPage =
    typeof location !== "undefined" && /^\/gallery(\/|$)/.test(location.pathname);

  const doSavePersonal = () => {
    const r = eng.result();
    if (!r || resVideo || personalPct >= 0) return;
    const f = new FormData();
    f.append("w", String(r.w));
    f.append("h", String(r.h));
    f.append("file", r.blob, r.name);
    setPersonalPct(0);
    upload("/api/gallery/photo", f, (p) =>
      setPersonalPct(Math.min(99, Math.round(p * 100))),
    ).then(
      (d) => {
        setPersonalPct(-1);
        setPersonalSaved({ url: u.resUrl, item: d.item || null });
        if (say) say("Đã lưu ảnh vào Gallery cá nhân!");
        if (onPersonalSaved && d.item) onPersonalSaved(d.item);
      },
      (er) => {
        setPersonalPct(-1);
        if (say) say(er.message);
        if (er.status === 401) {
          refreshAuth();
          setSheet("gallery");
        }
      },
    );
  };

  const handleSavePersonal = () => {
    if (isPersonalSaved || personalPct >= 0) return;
    if (!user) {
      setSheet("gallery");
      return;
    }
    doSavePersonal();
  };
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

            <FilterPanel
              panel={panel}
              filterTab={filterTab}
              setFilterTab={setFilterTab}
              u={u}
              eng={eng}
              effectsList={effectsList}
              dlProgress={dlProgress}
              handleSelectEffect={handleSelectEffect}
            />
            <BeautyPanel
              panel={panel}
              u={u}
              eng={eng}
              bgroup={bgroup}
              setBgroup={setBgroup}
              look={look}
              lv={lv}
              onTab={onTab}
              btRef={btRef}
              cardsRef={cardsRef}
              brRef={brRef}
            />
            <ZoomPanel panel={panel} u={u} eng={eng} />
          </div>

          <div className="bx-priv">
            <Icon name="lock" size={11} />
            Ảnh chỉ bạn xem được, trừ khi bạn chia sẻ vào album
          </div>
        </div>

        <BoothToolbar
          u={u}
          eng={eng}
          panel={panel}
          setPanel={setPanel}
          openFilterPanel={openFilterPanel}
          beautyActive={beautyActive}
          filterActive={filterActive}
          effectActive={effectActive}
          curEffect={curEffect}
          more={more}
          setMore={setMore}
          busy={busy}
          video={video}
        />
      </div>

      <div className={cls("bx-light", u.light && "on")} aria-hidden="true" />
      <div className="bx-flash" ref={flashRef} />

      <ResultPreview
        u={u}
        resVideo={resVideo}
        shared={shared}
        isShared={isShared}
        setSheet={setSheet}
        say={say}
        eng={eng}
        onPostReel={onPostReel}
        hasEvents={sortedEvents.length > 0}
        isPersonalSaved={isPersonalSaved}
        inGalleryPage={inGalleryPage}
        personalPct={personalPct}
        onSavePersonal={handleSavePersonal}
        onClose={onClose}
      />

      <input type="file" accept="image/*" hidden ref={pickRef} onChange={eng.onPick} />
      {/* bảng Chia sẻ vào album: cố định giữa màn hình trên lớp nền mờ; bấm ra ngoài (hoặc Esc) để đóng */}
      {sheet && u.res ? (
        <div
          className="bx-modal"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSheet(false);
          }}
        >
          {sheet === "gallery" ? (
            <div className="bx-sheet" role="dialog" aria-modal="true" aria-labelledby="bxGalShT">
              <div className="bx-sheet-hd">
                <h3 id="bxGalShT">
                  <Icon name="sparkle" size={18} />
                  Lưu vào Gallery cá nhân
                </h3>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Đóng"
                  onClick={() => setSheet(false)}
                >
                  <Icon name="x" size={18} />
                </button>
              </div>
              <p className="bx-sheet-sub">
                Đăng nhập bằng tài khoản Odoo của {BRAND.name} để lưu ảnh này vào Gallery riêng của
                bạn và tạo ảnh AI Model.
              </p>
              <LoginForm
                onDone={(usr) => {
                  setSheet(false);
                  if (say) say("Xin chào, " + usr.name);
                  doSavePersonal();
                }}
              />
            </div>
          ) : (
            <AlbumShare
              getResult={eng.result}
              kind={u.resKind}
              events={sortedEvents}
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
          )}
        </div>
      ) : null}
    </div>
  );
}
