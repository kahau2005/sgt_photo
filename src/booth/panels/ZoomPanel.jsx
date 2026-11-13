import { cls } from "../constants.js";

export default function ZoomPanel({ panel, u, eng }) {
  if (panel !== "zoom") return null;

  return (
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
  );
}
