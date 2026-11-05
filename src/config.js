/* Cấu hình chung của trang: sửa ở đây khi có thông tin mới.
   Danh sách sảnh và gợi ý phòng ban nằm ở server/seed.js (máy chủ dùng chung để kiểm tra dữ liệu). */
export const BRAND = {
  name: 'Saigon Trade',
  tagline: 'Thư viện ảnh sự kiện',
  logo: '/brand/saigontrade-logo.webp', /* logo chữ trắng trên nền đỏ (đặt file trong public/brand/); để trống dùng logo vẽ bằng SVG */
};

/* Bộ đếm ngược trang chủ: đếm tới giờ bắt đầu của buổi sắp diễn ra gần nhất (giờ Việt Nam).
   Buổi chưa nhập giờ (form "Thêm buổi" hoặc "gio" trong thong-tin.json) thì dùng giờ mặc định này */
export const COUNTDOWN = { openTime: '08:00' };

export const VENUE = {
  short: 'SECC',
  name: 'Trung tâm Hội chợ và Triển lãm Sài Gòn',
  address: '799 Nguyễn Văn Linh, TP. Hồ Chí Minh',
  map: 'https://www.google.com/maps/search/?api=1&query=SECC+799+Nguyen+Van+Linh+Ho+Chi+Minh',
};

/* Ảnh được thu nhỏ trên trình duyệt trước khi tải lên (cũng xoá luôn EXIF, gồm vị trí GPS) */
export const PHOTO = {
  maxEdge: 2560,   /* cạnh dài tối đa của ảnh lưu trữ (px) */
  thumbEdge: 800,  /* cạnh dài của ảnh thu nhỏ hiện trên lưới (px) */
  quality: 0.9,    /* chất lượng JPEG của ảnh lưu trữ */
  maxBatch: 100,   /* số ảnh tối đa mỗi lần tải */
};
