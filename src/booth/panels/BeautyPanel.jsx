import Icon from "../../ui/Icon.jsx";
import { thumb } from "../thumbs.js";
import { GROUPS, TABS, cls } from "../constants.js";

export default function BeautyPanel({
  panel,
  u,
  eng,
  bgroup,
  setBgroup,
  look,
  lv,
  onTab,
  btRef,
  cardsRef,
  brRef,
}) {
  if (panel !== "beauty") return null;

  return (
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
      <div className="bx-bn" role="status" style={u.note ? { display: "block" } : undefined}>
        {u.note}
      </div>
    </div>
  );
}
