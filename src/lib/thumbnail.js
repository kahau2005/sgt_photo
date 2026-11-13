/** Chỉ tối ưu bản xem trước Odoo; URL tải ảnh gốc và Cloudinary giữ nguyên. */
export function thumbnail(src, width = 900) {
  if (
    !src ||
    !/^\/media\/odoo\/(event|item|media)\/\d+\/(cover_image_900|group_photo_900|poster_900|image_800)(\?|$)/.test(
      src,
    )
  )
    return src;
  const [path, query = ""] = src.split("?");
  const params = new URLSearchParams(query);
  params.set("preview", "webp");
  params.set("w", String(width));
  return `${path}?${params}`;
}
