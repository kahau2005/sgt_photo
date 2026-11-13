import Icon from "../../ui/Icon.jsx";
import { FILTERS } from "../filters.js";
import { cls } from "../constants.js";
import { isFilterDownloaded } from "../../filter/filterStorage.js";

export default function FilterPanel({
  panel,
  filterTab,
  setFilterTab,
  u,
  eng,
  effectsList,
  dlProgress,
  handleSelectEffect,
}) {
  if (panel !== "filter" && panel !== "effect") return null;

  return (
    <div className="bx-filters" hidden={panel !== "filter" && panel !== "effect"}>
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

      <div className="bx-fx-grid" role="listbox" aria-label="Chọn hiệu ứng AR & Bộ lọc màu">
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

        {filterTab === "all" ? <div className="bx-flt-sec-title">Bộ lọc màu điện ảnh</div> : null}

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
  );
}
