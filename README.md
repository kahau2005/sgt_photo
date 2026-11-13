# Saigon Trade · Thư viện ảnh sự kiện SECC

Kho ảnh nội bộ lưu hình ảnh nhân sự Saigon Trade tham gia hội chợ, triển lãm, hội nghị tại các sảnh của
Trung tâm Hội chợ và Triển lãm Sài Gòn (SECC). React + Vite cho giao diện, Express cho API, dữ liệu lưu file JSON.

## Chạy

```bash
npm install
npm run dev          # API :3001 + giao diện http://127.0.0.1:5173
npm run preview      # build rồi chạy bản production trên http://localhost:3001
```

## Chức năng

- **Trang chủ** `/`: khung ảnh chính 5 sự kiện gần nhất, **bộ đếm ngược** tới sự kiện sắp diễn ra gần nhất
  (kèm "Thêm vào lịch" .ics, chỉ đường), danh sách sự kiện (mỗi sự kiện là một album), tìm theo tên sự kiện, sảnh hoặc
  **tên nhân sự** (không cần gõ dấu), lọc theo năm / sảnh.
- **Album** `/su-kien/<id>`: lọc theo nhân sự / phòng ban, xem ảnh (phím ← →, vuốt, Esc), tải từng ảnh,
  **tải cả album hoặc ảnh của một người dưới dạng .zip**, liên kết riêng cho từng ảnh (`?m=`) và từng người (`?nguoi=`).
- **Tải ảnh**: chọn hoặc kéo thả tối đa 100 ảnh mỗi lần. Ảnh được thu nhỏ còn cạnh dài 2560px ngay trên trình duyệt
  (xoá luôn EXIF, gồm vị trí GPS) rồi gửi lần lượt từng ảnh. Họ tên và phòng ban được nhớ cho lần sau.

## Tài khoản & quyền (tạm thời chỉ ở frontend)

| Vai trò  | Cách vào                                                         | Được làm                                                                       |
| -------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Khách    | không cần đăng nhập                                              | xem sự kiện, bộ đếm, album, tải ảnh / .zip về                                  |
| Quản trị | nút **Đăng nhập** (đầu trang hoặc chân trang): `admin` / `admin` | thêm sự kiện (sự kiện tương lai hiện ở bộ đếm), tải ảnh lên, xoá ảnh / sự kiện |

- Tài khoản khai báo trong `src/lib/auth.js`; phiên đăng nhập lưu trong tab (đóng tab là thoát).
- **Chưa phải bảo mật**: chỉ ẩn / hiện chức năng trên giao diện, mật khẩu nằm trong mã trang, API máy chủ chưa kiểm tra
  quyền. Giai đoạn backend sẽ thay bằng đăng nhập phía máy chủ và kiểm tra quyền ở từng API.
- Xoá ảnh / sự kiện vẫn cần máy chủ đặt `ADMIN_KEY=admin` (trong `.env`) — trang gửi mật khẩu admin làm mã quản trị.
- Bộ đếm dùng giờ khai mạc mặc định `COUNTDOWN.openTime` trong `src/config.js` (máy chủ hiện chỉ lưu ngày).

## Ảnh theo thư mục (`photo/`)

Mỗi thư mục con của `photo/` là một sự kiện:

```
photo/
  2026-tuan-45/
    thong-tin.json   tên sự kiện, sảnh, ngày (YYYY-MM-DD), đơn vị tổ chức, mô tả
    anh-bia/         1 ảnh bìa sự kiện → thẻ sự kiện + nền đầu trang album
    anh-chinh/       1 ảnh chính (ảnh tập thể) → khung ảnh đầu trang chủ + đầu trang album
    tat-ca-anh/      tất cả ảnh → lưới album; thư mục con = tên nhân sự (vd. tat-ca-anh/Nguyễn Văn An/)
  2026-tuan-44/ …
```

- Tên dạng `2026-tuan-45` → ngày mặc định Thứ Hai – Chủ Nhật của tuần ISO 45; sửa trong `thong-tin.json`.
- Chép ảnh (JPG / PNG / WebP) vào lúc server đang chạy là được, tải lại trang sau vài giây. `anh-bia/`, `anh-chinh/`
  có nhiều ảnh thì lấy ảnh mới nhất; ảnh để thẳng trong `tat-ca-anh/` ghi là "Ảnh sự kiện".
- Khung ảnh đầu trang chủ hiển thị ảnh chính của **5 sự kiện gần nhất**, tự "chụp" rồi chuyển ảnh mỗi ~4,5 giây
  (rê chuột vào thì dừng; bấm chấm để chọn ảnh, bấm ảnh để tự chụp). Thiếu ảnh chính thì dùng ảnh bìa.
- Ảnh được thu nhỏ (bỏ EXIF/GPS) vào `server/media/thu-muc/<sự kiện>/` nhờ thư viện `sharp` (cài tuỳ chọn; thiếu thì
  dùng ảnh gốc). Ảnh gốc giữ nguyên trong `photo/`; file .zip của album dùng **ảnh gốc**.
- Xoá file ảnh = gỡ ảnh khỏi trang; xoá thư mục tuần = gỡ sự kiện (nếu chưa có ảnh tải lên qua web).
  Ảnh / sự kiện lấy từ thư mục không xoá được qua chế độ Quản trị (xoá trong thư mục).
- Tạo thêm thư mục tuần: `npm run tao-tuan -- <tuần> <số tuần>` (vd. `npm run tao-tuan -- 46 1`). Đổi vị trí: biến `PHOTO_DIR`.

## Hiệu ứng

Phong cách trẻ trung, năng động, nhẹ nhàng trong tông đỏ thương hiệu: chuyển động "nảy lò xo" (vượt đà một chút rồi dừng), bồng bềnh.

- **Intro**: logo nảy lên kèm tia sáng, chữ nhảy từng ký tự, ba chấm nhún; mở ra kiểu ống kính (lỗ tròn rộng dần).
  Chạy một lần mỗi phiên (chạm hoặc Esc để bỏ qua; mở tab mới để xem lại).
- **Chuyển trang**: vòng đỏ lan ra từ chỗ bấm, trang mới mở ra kiểu ống kính.
- **Hero**: tiêu đề nảy từng từ, chữ xoay vòng "sự kiện / hội chợ / triển lãm / hội nghị", nét vút đỏ dưới "Saigon Trade";
  chồng ảnh in nghiêng nhẹ theo chuột, bấm vào để "bấm máy" (chớp sáng + pháo giấy đỏ/trắng).
  Nền đốm màu đỏ uốn mềm, hình học nhỏ bay lơ lửng (vòng tròn, chấm, dấu cộng), băng chữ chạy tên các sảnh.
- Con trỏ chấm mềm, gợn tròn khi bấm, nút nhún khi bấm, số đếm tăng rồi nảy, thẻ sự kiện / ảnh nhấc lên khi rê,
  ảnh album rơi vào rồi thẳng lại, pháo giấy khi tải ảnh xong.
- Tất cả tự tắt khi máy bật chế độ **giảm chuyển động** (Reduce motion) của hệ điều hành.

**Hiệu năng**

- Chuyển động chạy liên tục chỉ dùng `transform` / `opacity` (GPU xử lý, không vẽ lại trang); không dùng
  `filter: blur`, `mix-blend-mode`, `backdrop-filter` hay animate `border-radius` / `box-shadow` cho chúng.
- Không đặt biến CSS lên `<html>` khi cuộn (đổi biến ở gốc bắt tính lại style cả trang): thanh tiến độ đổi `transform` trực tiếp.
- Vòng lặp JS (chồng ảnh nghiêng, con trỏ) chỉ chạy khi đang rê chuột, đứng yên thì dừng; xử lý chuột gộp theo khung hình.
- Hero cuộn khuất khỏi màn hình thì các chuyển động trang trí bên trong tạm dừng.
- **Chế độ nhẹ** (`html.fx-lite`): tự bật trên máy yếu (≤ 4 nhân CPU, ≤ 4 GB RAM, hoặc bật tiết kiệm dữ liệu),
  tắt các chuyển động chạy liên tục, chỉ giữ hiệu ứng xuất hiện một lần. Ai thấy chậm có thể tự chọn ở chân trang:
  **Hiệu ứng: Đầy đủ / Nhẹ** (lưu trong trình duyệt).

Mã nằm ở `src/ui/fx.jsx`, `src/ui/Effects.jsx`, `src/ui/Decor.jsx`, `src/home/HeroStack.jsx`, CSS ở `src/styles/motion.css`.

## Cấu hình

| Muốn đổi                                | Sửa ở                                                                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Tên, logo, địa chỉ SECC, kích thước ảnh | `src/config.js`. Logo hiện dùng `public/brand/saigontrade-logo.webp` (lấy từ saigontrade.vn, chữ trắng trên nền đỏ nên chỉ đặt trên nền đỏ) |
| Danh sách sảnh, gợi ý phòng ban         | `server/seed.js`, rồi xoá `server/data/saigontrade.json` để nạp lại                                                                         |
| Màu sắc, font                           | biến CSS đầu file `src/styles/brand.css` (đỏ thương hiệu `#B81E20`, đỏ đậm `#840305`, xám than `#263340`)                                   |
| Mã quản trị                             | chép `.env.example` thành `.env` và đặt `ADMIN_KEY=...`                                                                                     |

## Dữ liệu

- `server/data/saigontrade.json`: sự kiện + thông tin ảnh (tạo tự động lần chạy đầu).
- `server/media/anh/`: file ảnh (`*.jpg`) và ảnh thu nhỏ (`*_t.jpg`).

Sao lưu định kỳ hai thư mục này là đủ để giữ toàn bộ thư viện.

## API

| Method     | Đường dẫn                          | Ghi chú                                                             |
| ---------- | ---------------------------------- | ------------------------------------------------------------------- |
| GET        | `/api/cai-dat`                     | `{halls, departments, admin}`                                       |
| GET / POST | `/api/su-kien`                     | danh sách / tạo sự kiện `{name, start, end, hall, organizer, desc}` |
| GET        | `/api/su-kien/:id`                 | `{event, photos, prev, next}`                                       |
| POST       | `/api/su-kien/:id/anh`             | multipart: `name, dept, caption, w, h, photo, thumb`                |
| GET        | `/api/su-kien/:id/zip?nguoi=`      | tải album .zip                                                      |
| POST       | `/api/quan-tri`                    | kiểm tra mã `{key}`                                                 |
| DELETE     | `/api/anh/:id`, `/api/su-kien/:id` | cần header `X-Admin-Key`                                            |

## Mã cũ

Bản trước (trang sự kiện "Tôn vinh Gia sư") được giữ nguyên trong `_legacy/`, gồm cả dữ liệu đăng ký cũ
(`_legacy/server/data`, `_legacy/server/uploads`). Không có phần nào của trang mới dùng tới thư mục này,
có thể xoá khi không cần nữa.

### Thumbnail và ảnh gốc trên trang sự kiện

- Lưới dùng ảnh `thumb` (giới hạn 800px); ảnh tập thể dùng bản 900px. Lightbox mới tải `src` gốc khi mở từng ảnh, giữ preview trong lúc chờ, không tải trước ảnh gốc kế tiếp.
- Video Cloudinary dùng poster JPEG từ khung hình đầu (`so_0`), không tải video để dựng thumbnail. Video cũ trong Odoo dùng `/media/odoo/video/:id/poster?v=...`.
- Máy chạy API cần **FFmpeg** trong PATH để tạo poster cho video Odoo (CachyOS: `sudo pacman -S ffmpeg`). Dockerfile đã cài FFmpeg. Không cần cài lại nếu `ffmpeg -version` chạy được.
- Poster Odoo được tạo lần đầu rồi lưu trong `server/media/odoo/`, dùng revision `write_date` để tránh nhầm ảnh cũ. Tạo tuần tự, gộp yêu cầu trùng, giới hạn 45 giây mỗi video; FFmpeg đọc qua HTTP Range để seek, không gửi cookie Odoo cho trình duyệt. Lần đầu với MOV lớn có thể mất vài chục giây. Nếu tạo lỗi, giữ ô video với nút mở, không tự tải video gốc ở lưới.
- Đây là tối ưu tải thumbnail/ảnh. Video MOV gốc vẫn có thể không phát được trên trình duyệt thiếu codec tương ứng; chưa thêm transcoding cho video Odoo.
- Kiểm tra: `node --test tests/videoPoster.test.js` (cần FFmpeg và quyền mở HTTP loopback), `npm run build`.

## Hiệu năng homepage

- Reel, minigame và preview Photo Booth chỉ mount khi cách viewport tối đa 400px; các link hash vẫn mở trực tiếp đúng mục. CSS Reel/Booth tải cùng component.
- Mobile dùng 3 thẻ Reel, kéo thẻ bằng Pointer Events + `requestAnimationFrame`, nhường cuộn dọc và hủy gesture khi trình duyệt phát `pointercancel`.
- Mobile bỏ intro/chờ chuyển trang, dùng nền hero tĩnh, giảm blur; animation trang trí tạm dừng khi section khuất hoặc tab ẩn.
- Thumbnail Odoo trên homepage dùng `preview=webp&w=900` (ảnh nhỏ: `w=160`). API tạo WebP bằng `sharp`, giữ ảnh gốc, cache ở `server/media/odoo/previews/`, gộp request trùng và encode tuần tự. Thiếu `sharp` hoặc encode lỗi sẽ trả thumbnail cũ. Cần restart API sau khi cập nhật server nếu không chạy watch.
- API gom item và media theo sự kiện khi làm mới snapshot Odoo. Danh sách và chi tiết sự kiện lấy nhóm tương ứng mà không quét lại toàn bộ kho media.
- Kiểm tra: `node --test tests/albumSnapshot.test.js tests/imagePreview.test.js`, `npm run build`. Kiểm tra trình duyệt thêm các link `/#reel`, `/#minigame`, `/#chup-anh`, vuốt ngang Reel, cuộn dọc và mở Photo Booth từ nút nổi.
