/* Chuẩn bị ảnh trên trình duyệt trước khi tải lên: thu nhỏ còn cạnh dài ≤ maxEdge (JPEG) + một ảnh thu nhỏ cho lưới.
   Vẽ lại qua canvas nên EXIF (kể cả vị trí GPS) bị bỏ; trình duyệt hiện đại tự xoay ảnh theo EXIF khi vẽ. */

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file),
      im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(url);
      resolve(im);
    };
    im.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("decode"));
    };
    im.src = url;
  });
}

function encode(im, w0, h0, edge, quality) {
  const k = Math.min(1, edge / Math.max(w0, h0));
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(w0 * k));
  cv.height = Math.max(1, Math.round(h0 * k));
  const g = cv.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, cv.width, cv.height); /* PNG trong suốt → nền trắng khi đổi sang JPEG */
  g.imageSmoothingQuality = "high";
  g.drawImage(im, 0, 0, cv.width, cv.height);
  return new Promise((resolve, reject) =>
    cv.toBlob(
      (b) => (b ? resolve({ blob: b, w: cv.width, h: cv.height }) : reject(new Error("encode"))),
      "image/jpeg",
      quality,
    ),
  );
}

/** file → { photo: Blob, thumb: Blob, w, h } (w/h của ảnh lưu trữ). Lỗi đọc ảnh → reject với message dễ hiểu */
export async function prepare(file, { maxEdge, thumbEdge, quality }) {
  let im;
  try {
    im = await loadImage(file);
  } catch (e) {
    throw new Error(
      /hei[cf]/i.test(file.type + file.name)
        ? "Trình duyệt này chưa đọc được ảnh HEIC"
        : "Không đọc được ảnh này",
    );
  }
  const w0 = im.naturalWidth,
    h0 = im.naturalHeight;
  const photo = await encode(im, w0, h0, maxEdge, quality);
  const thumb = await encode(im, w0, h0, thumbEdge, 0.8);
  return { photo: photo.blob, thumb: thumb.blob, w: photo.w, h: photo.h };
}
