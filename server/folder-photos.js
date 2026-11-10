/* Ảnh theo thư mục: mỗi thư mục con của photo/ là một buổi đi sự kiện
     photo/2026-tuan-45/
       thong-tin.json   tên / sảnh / ngày / giờ (gio, gio_ket_thuc) / đơn vị tổ chức / mô tả (tuỳ chọn);
                        su_kien: [{ ten, sanh, don_vi, mo_ta, bia }] = các sự kiện trong buổi, bia = tên file ảnh bìa trong anh-bia/
       anh-bia/         ảnh bìa sự kiện → thẻ sự kiện + nền đầu trang album
       anh-chinh/       ảnh chính (ảnh tập thể) → khung ảnh đầu trang chủ + đầu trang album
       tat-ca-anh/      tất cả ảnh và video → lưới album; thư mục con bên trong = tên nhân sự (vd tat-ca-anh/Nguyễn Văn An/)
   - Tên thư mục dạng 2026-tuan-45 → ngày mặc định Thứ Hai – Chủ Nhật của tuần ISO đó
   - anh-bia / anh-chinh có nhiều ảnh: lấy ảnh sửa gần nhất. Ảnh để thẳng trong thư mục tuần (cách cũ) coi là ảnh chính
   Ảnh được thu nhỏ (có sharp: bỏ EXIF/GPS) vào server/media/thu-muc/<sự kiện>/; ảnh gốc giữ nguyên, file .zip dùng ảnh gốc.
   Video (mp4, m4v, mov, webm) không xử lý gì: phát thẳng file gốc qua /media/video/<đường dẫn trong photo/> (xem server/index.js).
   Server quét lại khi thư mục thay đổi (fs.watch), nên chép ảnh vào rồi tải lại trang là thấy. */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  watch,
} from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";

export const SUB = { cover: "anh-bia", main: "anh-chinh", all: "tat-ca-anh" };
const DEFAULT_PERSON = "Ảnh sự kiện"; /* tên cho ảnh để thẳng trong tat-ca-anh/ */
const IMG = /\.(jpe?g|png|webp)$/i;
export const VID = /\.(mp4|m4v|mov|webm)$/i;
const WEEK_DIR = /^(\d{4})-tuan-(\d{1,2})$/;
/* cỡ ảnh tạo ra: [cạnh dài bản xem, cạnh dài bản thu nhỏ] */
const SIZE = { bia: [2400, 900], chinh: [2000, 900], anh: [2560, 800] };

let sharp = null;
try {
  sharp = (await import("sharp")).default;
} catch (e) {
  /* không có sharp: dùng ảnh gốc */
}
/* sharp mặc định giữ file ảnh đã đọc ở trạng thái mở; trên Windows như vậy khoá luôn file và thư mục chứa nó
   (không đổi tên / xoá được thư mục tuần khi server đang chạy) → không giữ file nào */
if (sharp) sharp.cache({ files: 0 });

/** Thứ Hai của tuần ISO (năm, tuần) */
export function isoWeekMonday(year, week) {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const d = new Date(jan4);
  d.setUTCDate(jan4.getUTCDate() - (jan4.getUTCDay() || 7) + 1 + (week - 1) * 7);
  return d;
}
const ymd = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x;
};
const okDate = (s) =>
  typeof s === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const okTime = (s) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
/** "sanh" trong thong-tin.json: chuỗi (nhiều sảnh cách nhau dấu phẩy) hoặc mảng → mảng */
const hallsIn = (v) =>
  [
    ...new Set(
      (Array.isArray(v) ? v : String(v || "").split(","))
        .map((s) => String(s).trim().slice(0, 60))
        .filter(Boolean),
    ),
  ].slice(0, 12);
const stamp = (ms) => new Date(ms).toLocaleString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
const hash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 10);

function readInfo(dir, log) {
  const f = join(dir, "thong-tin.json");
  if (!existsSync(f)) return {};
  try {
    return JSON.parse(readFileSync(f, "utf8").replace(/^﻿/, ""));
  } /* Notepad có thể lưu kèm BOM */ catch (e) {
    log(`[photo] ${f} không đọc được (${e.message}), dùng thông tin mặc định`);
    return {};
  }
}

/** Ảnh (hoặc tệp khớp re) trong một thư mục (không đệ quy): [{ n, path, st }] */
function images(dir, re = IMG) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && re.test(d.name))
    .map((d) => ({ n: d.name, path: join(dir, d.name), st: statSync(join(dir, d.name)) }));
}
const newest = (list) => list.slice().sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)[0] || null;
const keyOf = (img) => img.st.size + ":" + Math.round(img.st.mtimeMs);

/**
 * ctx: { root (thư mục photo), media (server/media), db, save, slug, now, log }
 * Trả về { scan, watch, hasSharp } — scan() gọi chồng nhau thì gộp lại chạy thêm một lượt
 */
export function folderPhotos(ctx) {
  const { root, media, db, save, slug, now, log } = ctx;
  const out = join(media, "thu-muc");
  mkdirSync(root, { recursive: true });
  mkdirSync(out, { recursive: true });
  const rel = (p) => p.slice(root.length + 1).replace(/\\/g, "/");
  const rmUrl = (u) => {
    if (u && u.startsWith("/media/thu-muc/")) {
      try {
        rmSync(join(out, u.slice("/media/thu-muc/".length)));
      } catch (e) {
        /* đã mất */
      }
    }
  };
  const rmImg = (x) => {
    if (x) {
      rmUrl(x.src);
      if (x.thumb !== x.src) rmUrl(x.thumb);
    }
  };

  /** Thu nhỏ một ảnh vào media/thu-muc/<id>/ → { src, thumb, w, h } */
  async function render(img, id, kind) {
    const dir = join(out, id),
      base = kind + "-" + hash(rel(img.path) + ":" + keyOf(img)),
      url = "/media/thu-muc/" + id + "/";
    mkdirSync(dir, { recursive: true });
    if (!sharp) {
      const name = base + img.n.slice(img.n.lastIndexOf(".")).toLowerCase();
      copyFileSync(img.path, join(dir, name));
      return { src: url + name, thumb: url + name, w: null, h: null };
    }
    const [big, small] = SIZE[kind];
    const r = await sharp(img.path)
      .rotate()
      .resize({ width: big, height: big, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true })
      .toFile(join(dir, base + ".jpg"));
    await sharp(img.path)
      .rotate()
      .resize({ width: small, height: small, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toFile(join(dir, base + "_t.jpg"));
    return { src: url + base + ".jpg", thumb: url + base + "_t.jpg", w: r.width, h: r.height };
  }

  /** Ảnh bìa / ảnh chính: giữ một ảnh (mới nhất) cho e[field]; trả về true nếu có thay đổi */
  async function single(e, field, list, kind, label) {
    const img = newest(list);
    if (!img) {
      if (!e[field]) return false;
      rmImg(e[field]);
      delete e[field];
      return true;
    }
    const key = keyOf(img),
      file = rel(img.path);
    if (e[field] && e[field].key === key && e[field].file === file) return false;
    try {
      const g = await render(img, e.id, kind);
      rmImg(e[field]);
      e[field] = { ...g, key, file, created: now() };
      log(`[photo] ${e.folder}: ${label} ${img.n}`);
      return true;
    } catch (er) {
      log(`[photo] ${file} không xử lý được: ${er.message}`);
      return false;
    }
  }

  /** su_kien trong thong-tin.json → e.items; ảnh bìa từng sự kiện lấy theo tên file "bia" trong anh-bia/.
     Ảnh đã thu nhỏ dùng lại theo file + lần sửa (không theo thứ tự, nên đổi thứ tự / đổi ảnh giữa các sự kiện vẫn đúng) */
  async function syncItems(e, list, covers) {
    const prev = e.items || [],
      before = new Map();
    prev.forEach((o) => {
      if (o.coverImg) before.set(o.coverImg.file + "|" + o.coverImg.key, o.coverImg);
    });
    const items = [];
    for (const [i, x] of list.entries()) {
      const it = {
        id: "k" + (i + 1),
        name:
          String((x && x.ten) || "")
            .trim()
            .slice(0, 120) || `Sự kiện ${i + 1}`,
        halls: hallsIn(x && x.sanh),
        organizer: String((x && x.don_vi) || "")
          .trim()
          .slice(0, 120),
        desc: String((x && x.mo_ta) || "")
          .trim()
          .slice(0, 600),
      };
      const want = String((x && x.bia) || "")
        .trim()
        .toLowerCase();
      const img = want ? covers.find((c) => c.n.toLowerCase() === want) : null;
      if (want && !img)
        log(
          `[photo] ${e.folder}: không thấy ảnh bìa "${x.bia}" trong ${SUB.cover}/ cho "${it.name}"`,
        );
      if (img) {
        const k = rel(img.path) + "|" + keyOf(img);
        let cov = before.get(k);
        if (!cov) {
          try {
            cov = {
              ...(await render(img, e.id, "bia")),
              key: keyOf(img),
              file: rel(img.path),
              created: now(),
            };
            log(`[photo] ${e.folder}: ảnh bìa "${it.name}" ${img.n}`);
          } catch (er) {
            log(`[photo] ${rel(img.path)} không xử lý được: ${er.message}`);
          }
        }
        if (cov) it.coverImg = cov;
      }
      items.push(it);
    }
    const used = new Set(items.map((it) => it.coverImg && it.coverImg.src));
    prev.forEach((o) => {
      if (o.coverImg && !used.has(o.coverImg.src)) rmImg(o.coverImg);
    });
    if (JSON.stringify(items) === JSON.stringify(prev)) return false;
    e.items = items;
    return true;
  }

  /** URL phát video gốc: /media/video/<đường dẫn trong photo/>, mã hoá từng đoạn (tên thư mục có dấu, dấu cách, #…) */
  const videoUrl = (path) =>
    "/media/video/" + rel(path).split("/").map(encodeURIComponent).join("/");

  /** tat-ca-anh/: đồng bộ ảnh + video với db.photos (source 'folder'); thư mục con = tên nhân sự */
  async function syncAll(e, dir) {
    const media = (d) => [...images(d), ...images(d, VID).map((f) => ({ ...f, video: true }))];
    const files = media(dir).map((f) => ({ ...f, person: DEFAULT_PERSON }));
    if (existsSync(dir)) {
      for (const d of readdirSync(dir, { withFileTypes: true })) {
        if (d.isDirectory() && !d.name.startsWith("."))
          media(join(dir, d.name)).forEach((f) =>
            files.push({ ...f, person: d.name.trim().slice(0, 80) || DEFAULT_PERSON }),
          );
      }
    }
    const mine = db.photos.filter((p) => p.event === e.id && p.source === "folder");
    const byFile = new Map(mine.map((p) => [p.orig, p]));
    const keep = new Set();
    let added = 0,
      updated = 0,
      n = 0;
    for (const f of files.sort((a, b) => a.st.mtimeMs - b.st.mtimeMs)) {
      const file = rel(f.path),
        key = keyOf(f),
        p = byFile.get(file);
      keep.add(file);
      if (p && p.key === key) continue;
      try {
        /* video: không thu nhỏ, không có ảnh nhỏ (giao diện lấy khung hình đầu của video) */
        const g = f.video
          ? { type: "video", src: videoUrl(f.path), thumb: null, w: null, h: null }
          : await render(f, e.id, "anh");
        if (p) {
          rmImg(p);
          Object.assign(p, g, { key, name: f.person, created: stamp(f.st.mtimeMs) });
          updated++;
        } else {
          db.photos.push({
            id: randomBytes(6).toString("hex"),
            event: e.id,
            ...g,
            name: f.person,
            dept: "",
            caption: "",
            created: stamp(f.st.mtimeMs),
            source: "folder",
            orig: file,
            key,
          });
          added++;
        }
        if (++n % 25 === 0) {
          save();
          log(`[photo] ${e.folder}: đã xử lý ${n} ảnh / video…`);
        }
      } catch (er) {
        log(`[photo] ${file} không xử lý được: ${er.message}`);
      }
    }
    const gone = mine.filter((p) => !keep.has(p.orig));
    gone.forEach(rmImg);
    if (gone.length) db.photos = db.photos.filter((p) => !gone.includes(p));
    if (added || updated || gone.length)
      log(`[photo] ${e.folder}: ảnh + video +${added} ~${updated} −${gone.length}`);
    return !!(added || updated || gone.length);
  }

  async function scanOnce() {
    let changed = false;
    const dirs = readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("."))
      .map((d) => d.name);
    const seen = new Set();
    for (const name of dirs) {
      const dir = join(root, name),
        info = readInfo(dir, log),
        id = slug(name);
      if (!id) continue;
      seen.add(id);
      const wk = name.match(WEEK_DIR),
        mon = wk ? isoWeekMonday(+wk[1], +wk[2]) : null;
      /* ngày sai định dạng YYYY-MM-DD → dùng mặc định theo tuần; den_ngay: "" = sự kiện một ngày */
      const start = okDate(info.tu_ngay) ? info.tu_ngay : mon ? ymd(mon) : ymd(new Date());
      let end =
        info.den_ngay === ""
          ? ""
          : okDate(info.den_ngay)
            ? info.den_ngay
            : mon
              ? ymd(addDays(mon, 6))
              : "";
      if (end && end <= start) end = "";
      if ((info.tu_ngay && !okDate(info.tu_ngay)) || (info.den_ngay && !okDate(info.den_ngay)))
        log(`[photo] ${name}/thong-tin.json: ngày phải dạng YYYY-MM-DD (vd 2026-11-05)`);
      if ((info.gio && !okTime(info.gio)) || (info.gio_ket_thuc && !okTime(info.gio_ket_thuc)))
        log(`[photo] ${name}/thong-tin.json: giờ phải dạng HH:MM (vd 08:30)`);
      if (info.su_kien && !Array.isArray(info.su_kien))
        log(`[photo] ${name}/thong-tin.json: "su_kien" phải là danh sách [ {...}, {...} ]`);
      const list = Array.isArray(info.su_kien)
        ? info.su_kien.filter((x) => x && typeof x === "object").slice(0, 10)
        : [];
      const time = okTime(info.gio) ? info.gio : "";
      const fields = {
        name: String(info.ten || (wk ? `Sự kiện tuần ${+wk[2]}/${wk[1]}` : name))
          .trim()
          .slice(0, 120),
        start,
        end,
        time,
        timeEnd:
          okTime(info.gio_ket_thuc) && (!time || info.gio_ket_thuc > time) ? info.gio_ket_thuc : "",
        /* có danh sách sự kiện mà không ghi sảnh cho buổi → sảnh lấy từ từng sự kiện */
        hall: info.sanh ? hallsIn(info.sanh).join(", ") : list.length ? "" : "SECC",
        organizer: String(info.don_vi || "")
          .trim()
          .slice(0, 120),
        desc: String(info.mo_ta || "")
          .trim()
          .slice(0, 600),
        week: wk ? +wk[2] : null,
      };
      let e = db.events.find((x) => x.id === id);
      if (!e) {
        e = { id, created: now() };
        db.events.push(e);
        changed = true;
        log(`[photo] thêm sự kiện ${id}`);
      }
      for (const [k, v] of Object.entries(fields))
        if (e[k] !== v) {
          e[k] = v;
          changed = true;
        }
      e.source = "folder";
      e.folder = name;

      const mainList = images(join(dir, SUB.main)),
        covers = images(join(dir, SUB.cover));
      /* nhiều sự kiện trong buổi: mỗi sự kiện một ảnh bìa riêng; không thì một ảnh bìa (mới nhất) cho cả buổi.
         Gỡ ảnh bìa kiểu cũ trước rồi mới tạo kiểu mới (cùng một ảnh gốc cho ra cùng tên file đã thu nhỏ) */
      if (list.length) {
        if (e.coverImg) {
          rmImg(e.coverImg);
          delete e.coverImg;
          changed = true;
        }
        if (await syncItems(e, list, covers)) changed = true;
      } else {
        if (e.items) {
          e.items.forEach((o) => rmImg(o.coverImg));
          delete e.items;
          changed = true;
        }
        if (await single(e, "coverImg", covers, "bia", "ảnh bìa")) changed = true;
      }
      if (await single(e, "group", mainList.length ? mainList : images(dir), "chinh", "ảnh chính"))
        changed = true;
      if (await syncAll(e, join(dir, SUB.all))) changed = true;
    }
    /* thư mục đã bị xoá: gỡ ảnh lấy từ thư mục; sự kiện không còn ảnh tải lên qua web thì xoá luôn */
    for (const e of [...db.events]) {
      if (e.source !== "folder" || seen.has(e.id)) continue;
      rmImg(e.coverImg);
      rmImg(e.group);
      delete e.coverImg;
      delete e.group;
      delete e.items;
      delete e.source;
      delete e.folder;
      db.photos = db.photos.filter((p) => !(p.event === e.id && p.source === "folder"));
      rmSync(join(out, e.id), { recursive: true, force: true });
      if (!db.photos.some((p) => p.event === e.id)) db.events = db.events.filter((x) => x !== e);
      changed = true;
      log(`[photo] thư mục của ${e.id} không còn, đã gỡ ảnh lấy từ thư mục`);
    }
    if (changed) save();
  }

  let running = null,
    again = false;
  async function scan() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        try {
          await scanOnce();
        } catch (er) {
          log("[photo] lỗi quét: " + er.message);
        }
      } while (again);
    })();
    try {
      await running;
    } finally {
      running = null;
    }
  }

  function watchFolder() {
    let t = 0;
    try {
      /* chép nhiều ảnh lớn cần thời gian → chờ thư mục yên 800ms rồi mới quét */
      watch(root, { recursive: true }, () => {
        clearTimeout(t);
        t = setTimeout(scan, 800);
      }).on("error", (er) => log("[photo] ngừng theo dõi thư mục: " + er.message));
    } catch (er) {
      log(
        "[photo] không theo dõi được thư mục (" +
          er.message +
          "), khởi động lại server để quét lại",
      );
    }
  }

  return { scan, watch: watchFolder, hasSharp: !!sharp };
}
