import Icon from "../ui/Icon.jsx";
import { ratioLabel } from "./engine.js";
import { cls } from "./constants.js";

export default function BoothToolbar({
  u,
  eng,
  panel,
  setPanel,
  openFilterPanel,
  beautyActive,
  filterActive,
  effectActive,
  curEffect,
  more,
  setMore,
  busy,
  video,
  children,
}) {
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
    <>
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
        {children}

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
            className={cls("bx-shut", video && "vid", u.rec && "recording", u.cd > 0 && "counting")}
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
    </>
  );
}
