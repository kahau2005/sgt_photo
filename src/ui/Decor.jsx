/* Trang trí: nền hero (vivid gradient mesh + lớp hạt nhung + sticker nhiếp ảnh), băng chữ chạy kính lỏng */
import PhotoStickers from "./PhotoStickers.jsx";

export function HeroBg() {
  return (
    <div className="hero-bg" aria-hidden="true">
      {/* Vivid Gradient Mesh Canvas (Hòa trộn sáng rạng rỡ, đồng bộ tông ấm sang trọng Saigon Trade) */}
      <div className="vivid-mesh">
        <i className="mesh-node m-rose" />
        <i className="mesh-node m-amber" />
        <i className="mesh-node m-peach" />
        <i className="mesh-node m-luminous" />
        <i className="mesh-node m-blush" />
      </div>

      {/* Lớp hạt nhung mịn (Velvety Film Grain Texture) chống vỡ màu */}
      <div className="grain-texture" />

      {/* Sticker trang trí tinh tế */}
      <PhotoStickers />
    </div>
  );
}

/** Băng chữ chạy ngang vô tận (dạng Liquid Glass ribbon) */
export function Marquee({ items }) {
  const row = items.map((t, i) => (
    <span key={i} className={i % 3 === 1 ? "o" : undefined}>
      {t}
    </span>
  ));
  return (
    <div className="marquee" aria-hidden="true">
      <div className="mq-track">
        <div className="mq-row">{row}</div>
        <div className="mq-row">{row}</div>
      </div>
    </div>
  );
}
