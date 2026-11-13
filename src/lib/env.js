/* Tiện ích chung */
const mm = (q) =>
  typeof window !== "undefined" && window.matchMedia ? window.matchMedia(q).matches : false;

/** Người dùng bật "giảm chuyển động" trong hệ điều hành */
export const reduce = mm("(prefers-reduced-motion: reduce)");
/** Có chuột (con trỏ chính xác) */
export const fine = mm("(pointer:fine)");
/** Giao diện gọn cho điện thoại và thiết bị cảm ứng. */
export const mobile = mm("(max-width: 768px), (pointer: coarse)");

/** localStorage / sessionStorage có thể bị chặn (cửa sổ ẩn danh, chặn cookie): luôn bọc try/catch */
export function readStore(store, key, fallback) {
  try {
    const v = window[store].getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch (e) {
    return fallback;
  }
}
export function writeStore(store, key, value) {
  try {
    if (value == null) window[store].removeItem(key);
    else window[store].setItem(key, JSON.stringify(value));
  } catch (e) {
    /* bỏ qua */
  }
}

/** Chế độ hiệu ứng nhẹ (html.fx-lite): tắt các chuyển động chạy liên tục. Tự bật khi máy yếu
   (≤ 4 nhân CPU, ≤ 4 GB RAM hoặc đang tiết kiệm dữ liệu), người dùng đổi được ở chân trang (lưu localStorage) */
export const FX_KEY = "st_fx";
const nav = typeof navigator !== "undefined" ? navigator : {};
const weak =
  (nav.hardwareConcurrency || 8) <= 4 ||
  (nav.deviceMemory || 8) <= 4 ||
  !!(nav.connection && nav.connection.saveData);
const fxPref = typeof window !== "undefined" ? readStore("localStorage", FX_KEY, null) : null;
export const lite = !reduce && (fxPref ? fxPref === "lite" : weak);
if (lite) document.documentElement.classList.add("fx-lite");

/** Đổi một tham số trên URL (giữ các tham số khác), không thêm lịch sử */
export function setParam(k, v) {
  try {
    const u = new URL(location.href);
    if (v == null || v === "") u.searchParams.delete(k);
    else u.searchParams.set(k, v);
    history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  } catch (e) {
    /* bỏ qua */
  }
}

/** Bỏ dấu tiếng Việt + chữ thường, dùng để tìm kiếm */
export const fold = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
