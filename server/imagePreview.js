import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";

/** Cache WebP riêng, không thay bản gốc. Gộp yêu cầu trùng và chỉ encode một ảnh mỗi lần. */
export function createImagePreview({ sharp, cacheDir }) {
  const inflight = new Map();
  let queue = Promise.resolve();
  return async (source, requestedWidth) => {
    if (!sharp || !source || source.type === "image/gif") return source;
    const width = [160, 480, 800, 900].includes(Number(requestedWidth))
      ? Number(requestedWidth)
      : 900;
    const info = await stat(source.file);
    const key = createHash("sha256")
      .update(`${source.file}:${info.size}:${info.mtimeMs}:${width}:webp-v1`)
      .digest("hex");
    const file = join(cacheDir, `${key}.webp`);
    const result = { file, type: "image/webp" };
    try {
      await access(file);
      return result;
    } catch {
      /* Chưa tạo bản cache. */
    }
    if (inflight.has(key)) return inflight.get(key);
    const job = queue.then(async () => {
      await mkdir(cacheDir, { recursive: true });
      const tmp = `${file}.${randomUUID()}.tmp`;
      try {
        await sharp(source.file)
          .rotate()
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: 78, effort: 4 })
          .toFile(tmp);
        await rename(tmp, file);
        return result;
      } finally {
        await rm(tmp, { force: true });
      }
    });
    queue = job.catch(() => {});
    const pending = job.finally(() => inflight.delete(key));
    inflight.set(key, pending);
    return pending;
  };
}
