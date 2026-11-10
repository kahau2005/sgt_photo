/* Đăng nhập bằng tài khoản Odoo. Máy chủ kiểm tra email / mật khẩu với Odoo (chỉ nhận người thuộc nhóm SGT Album Web),
   rồi cấp phiên qua cookie HttpOnly (trình duyệt không đọc được, đóng tab vẫn còn, 30 ngày). Mật khẩu không lưu ở đâu cả.
   - Khách: xem sự kiện và ảnh.
   - Đã đăng nhập: chia sẻ ảnh / video từ photo booth vào album (lưu cả vào Odoo, ghi người đăng).
   - Quản trị (nhóm SGT Album Web › Administrator trong Odoo): thêm sự kiện, tải ảnh lên, xoá ảnh / sự kiện.
   Quyền được máy chủ kiểm tra ở từng API; ở đây chỉ để ẩn / hiện chức năng. */
import { useSyncExternalStore } from "react";
import { jget, jpost } from "./api.js";

let user = null;
let ready = false;
const subs = new Set();
const set = (u) => {
  user = u;
  ready = true;
  subs.forEach((f) => f());
};

/** Hỏi lại máy chủ phiên hiện tại (khi tải trang, hoặc khi API báo hết phiên) */
export function refreshAuth() {
  return jget("/api/toi").then(
    (r) => set(r.user),
    () => set(null),
  );
}
if (typeof window !== "undefined") refreshAuth();

/** Đăng nhập: đúng → { name, login, admin }; sai → Error với message tiếng Việt */
export async function login(email, password) {
  const r = await jpost("/api/dang-nhap", { login: email, password });
  set(r.user);
  return r.user;
}
export async function logout() {
  await jpost("/api/dang-xuat", {}).catch(() => {});
  set(null);
}

/** Giữ để tương thích: phiên nằm ở cookie nên không cần header riêng */
export const authHeaders = () => ({});

const subscribe = (f) => {
  subs.add(f);
  return () => subs.delete(f);
};
/** { user, admin, ready } — tự cập nhật khi đăng nhập / đăng xuất */
export function useAuth() {
  const u = useSyncExternalStore(
    subscribe,
    () => user,
    () => null,
  );
  const r = useSyncExternalStore(
    subscribe,
    () => ready,
    () => false,
  );
  return { user: u, admin: !!u && u.admin, ready: r };
}
