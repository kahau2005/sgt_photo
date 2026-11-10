/* Gọi API: lỗi trả về Error có message tiếng Việt lấy từ "detail" và status HTTP */
export const NET_ERR = "Không kết nối được máy chủ, bạn kiểm tra mạng rồi thử lại nhé.";
export const GEN_ERR = "Có lỗi xảy ra, bạn thử lại nhé.";

async function readJson(r) {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const er = new Error(typeof d.detail === "string" ? d.detail : GEN_ERR);
    er.status = r.status;
    throw er;
  }
  return d;
}
const offline = () => {
  throw new Error(NET_ERR);
};
/** Header bắt buộc cho các API ghi dữ liệu (máy chủ dùng để chặn yêu cầu giả mạo từ trang khác) */
export const PAGE = { "X-ST-Req": "1" };

export function jget(url) {
  return fetch(url).then(readJson, offline);
}

export function jpost(url, body, headers) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...PAGE, ...headers },
    body: JSON.stringify(body),
  }).then(readJson, offline);
}

/** POST multipart (FormData) — dùng cho tải ảnh */
export function fpost(url, formData) {
  return fetch(url, { method: "POST", headers: PAGE, body: formData }).then(readJson, offline);
}

export function jdel(url, headers) {
  return fetch(url, { method: "DELETE", headers: { ...PAGE, ...headers } }).then(readJson, offline);
}
