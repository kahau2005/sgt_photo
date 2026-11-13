/* Nút chụp nổi mở Photo Booth trên trang đang xem. */
export default function CameraFab({ onClick }) {
  return (
    <button
      className="cam-fab"
      type="button"
      onClick={onClick}
      aria-label="Mở máy ảnh để chụp hình"
    >
      <i />
      <b>Chụp ảnh</b>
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
