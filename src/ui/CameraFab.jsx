/* Nút chụp nổi: nút tròn đơn giản như nút chụp trên điện thoại, cố định ở giữa đáy màn hình; bấm là mở photo booth.
   Trang chủ: onClick mở booth ngay; trang khác (album): href về trang chủ với ?chup=1, trang chủ tự mở booth khi tải xong. */
export default function CameraFab({ onClick, href }) {
  const inner = (
    <>
      <i />
      <b>Chụp ảnh</b>
    </>
  );
  return href ? (
    <a className="cam-fab" href={href} aria-label="Mở máy ảnh để chụp hình">
      {inner}
    </a>
  ) : (
    <button
      className="cam-fab"
      type="button"
      onClick={onClick}
      aria-label="Mở máy ảnh để chụp hình"
    >
      {inner}
    </button>
  );
}

/** 4 góc khung ngắm cố định ở 4 góc màn hình (trang chủ), như đang nhìn qua máy quay */
export function Viewfinder() {
  return (
    <div className="vf-frame" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
