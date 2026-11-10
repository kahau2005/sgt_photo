/* Tạo thư mục tuần để bỏ ảnh sự kiện vào: node scripts/tao-tuan.js [tuần] [số tuần] [năm]
   Mặc định: tuần hiện tại, 5 tuần, năm hiện tại. Đếm lùi từ tuần đã cho (qua năm cũ nếu cần).
   Ví dụ: npm run tao-tuan -- 45 5   → photo/2026-tuan-45, 2026-tuan-44, …, 2026-tuan-41
   Mỗi tuần có thong-tin.json + anh-bia/, anh-chinh/, tat-ca-anh/. Không ghi đè thư mục / thong-tin.json đã có. */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.env.PHOTO_DIR || join(ROOT, "photo");
const SUBS = ["anh-bia", "anh-chinh", "tat-ca-anh"]; /* khớp SUB trong server/folder-photos.js */
const ymd = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x;
};

/** Tuần ISO của một ngày → { year, week } */
function isoWeekOf(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y0 = Date.UTC(t.getUTCFullYear(), 0, 1);
  return { year: t.getUTCFullYear(), week: Math.ceil(((t - y0) / 86400000 + 1) / 7) };
}
/** Thứ Hai của tuần ISO */
function isoWeekMonday(year, week) {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  return addDays(jan4, -(jan4.getUTCDay() || 7) + 1 + (week - 1) * 7);
}

const now = isoWeekOf(new Date());
const week = Number(process.argv[2]) || now.week;
const count = Math.min(52, Math.max(1, Number(process.argv[3]) || 5));
const year = Number(process.argv[4]) || now.year;

mkdirSync(DIR, { recursive: true });
writeFileSync(
  join(DIR, "HUONG-DAN.txt"),
  [
    "ẢNH SỰ KIỆN THEO THƯ MỤC",
    "========================",
    "",
    "Mỗi thư mục con trong photo/ là một buổi đi sự kiện. Tên dạng 2026-tuan-45 thì ngày mặc định là Thứ Hai – Chủ Nhật của tuần 45.",
    "",
    "  2026-tuan-45/",
    "    thong-tin.json   tên, sảnh, ngày (YYYY-MM-DD), giờ (gio, gio_ket_thuc dạng HH:MM), đơn vị tổ chức, mô tả.",
    '                     den_ngay để "" nếu chỉ một ngày. Giờ "gio" là giờ bộ đếm ngược trên trang chủ đếm tới.',
    "    anh-bia/         ảnh bìa (poster): hiện trên thẻ sự kiện, bộ đếm ngược và làm nền đầu trang album.",
    "    anh-chinh/       1 ảnh chính (ảnh tập thể): hiện trong khung ảnh đầu trang chủ và đầu trang album.",
    "    tat-ca-anh/      tất cả ảnh VÀ VIDEO của sự kiện: hiện trong lưới album (nút lọc Tất cả / Ảnh / Video).",
    "                     Tạo thư mục con theo tên nhân sự (vd tat-ca-anh/Nguyễn Văn An/) để lọc ảnh theo người;",
    '                     ảnh / video để thẳng trong tat-ca-anh/ ghi là "Ảnh sự kiện".',
    "",
    "anh-bia / anh-chinh có nhiều ảnh thì lấy ảnh mới chép vào nhất. Ảnh JPG, PNG hoặc WebP.",
    "",
    "VIDEO (trong tat-ca-anh/): MP4, M4V, MOV hoặc WebM. Nên dùng MP4 (H.264) để mọi trình duyệt đều phát được;",
    'iPhone: Cài đặt > Camera > Định dạng > "Tương thích nhất". File .mov kiểu HEVC có thể không phát được trên Chrome / Windows.',
    "Video KHÔNG được thu nhỏ và KHÔNG bị xoá thông tin vị trí (GPS) như ảnh: web phát thẳng file gốc, nên video càng nặng",
    "thì người xem càng tốn dung lượng. Album trên 4 GB (thường do video) không tải được thành một file .zip.",
    "",
    'MỘT BUỔI ĐI NHIỀU SỰ KIỆN: điền "su_kien" trong thong-tin.json, mỗi sự kiện một mục; "bia" là tên file poster trong anh-bia/.',
    "Cả buổi dùng chung một ngày giờ và một album ảnh. Ví dụ:",
    '  "gio": "08:00",',
    '  "gio_ket_thuc": "11:30",',
    '  "su_kien": [',
    '    { "ten": "VIETSTOCK 2026", "sanh": "Hall A1", "don_vi": "Informa", "mo_ta": "Gian hàng chăn nuôi", "bia": "vietstock.jpg" },',
    '    { "ten": "Food Expo 2026", "sanh": ["Hall B1", "Hall B2"], "bia": "food-expo.png" }',
    "  ]",
    'Để "su_kien": [] (trống) thì cả thư mục là một sự kiện như cũ.',
    "",
    "Chép ảnh vào khi server đang chạy là được: tải lại trang web sau vài giây (nhiều ảnh thì lâu hơn chút).",
    "Ảnh được thu nhỏ để hiện trên web (bỏ thông tin GPS); ảnh gốc ở đây giữ nguyên, nút tải .zip dùng ảnh gốc.",
    "",
    "Trang chủ hiển thị ảnh chính của 5 sự kiện gần nhất trong khung ảnh đầu trang.",
    "Thêm tuần mới: npm run tao-tuan -- <tuần> <số tuần>   (vd: npm run tao-tuan -- 46 1)",
    "Xoá thư mục tuần = gỡ sự kiện đó khỏi trang (nếu chưa có ảnh nào khác tải lên qua web).",
    "Xoá một file ảnh trong thư mục = gỡ ảnh đó khỏi trang.",
    "",
  ].join("\r\n"),
);

let made = 0;
for (let i = 0; i < count; i++) {
  const mon = addDays(isoWeekMonday(year, week), -7 * i);
  const w = isoWeekOf(mon);
  const name = `${w.year}-tuan-${String(w.week).padStart(2, "0")}`;
  const dir = join(DIR, name),
    info = join(dir, "thong-tin.json");
  if (!existsSync(dir)) made++;
  SUBS.forEach((s) => mkdirSync(join(dir, s), { recursive: true }));
  if (!existsSync(info)) {
    writeFileSync(
      info,
      JSON.stringify(
        {
          ten: `Sự kiện tuần ${w.week}/${w.year}`,
          sanh: "Hall A1",
          tu_ngay: ymd(mon),
          den_ngay: ymd(addDays(mon, 6)),
          gio: "08:00",
          gio_ket_thuc: "",
          don_vi: "",
          mo_ta: "",
          su_kien: [],
        },
        null,
        2,
      ) + "\n",
    );
  }
  console.log(`${name}  (${ymd(mon)} → ${ymd(addDays(mon, 6))})  ${SUBS.join(", ")}`);
}
console.log(`\n${made} thư mục tuần mới trong ${DIR}`);
