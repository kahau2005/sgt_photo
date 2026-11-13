export const TABS = [
  ["smooth", "Mịn da", "skin"],
  ["bright", "Sáng da", "skin"],
  ["rosy", "Hồng hào", "skin"],
  ["glow", "Rạng rỡ", "skin"],
  ["tone", "Tông da", "skin"],
  ["eyes", "Mắt to", "skin"],
  ["slim", "Thon mặt", "skin"],
  ["lip", "Son môi", "makeup"],
  ["blush", "Má hồng", "makeup"],
];

export const GROUPS = [
  ["skin", "Da & dáng mặt"],
  ["makeup", "Trang điểm tự nhiên"],
];

export const FRAMES = [
  ["phim", "Dải phim"],
  ["poster", "Poster"],
  ["ongnhom", "Ống nhòm"],
  ["none", "Không khung"],
];

export const cls = (...a) => a.filter(Boolean).join(" ") || undefined;

export const mmss = (s) =>
  String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");

export const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
