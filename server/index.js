/* API thư viện ảnh sự kiện Saigon Trade × SECC. Dữ liệu album lấy hoàn toàn từ Odoo (addon sgt_album_web, xem server/album.js):
   buổi đi sự kiện, sự kiện trong buổi, ảnh / video, sảnh. Máy chủ đọc / ghi Odoo bằng tài khoản kỹ thuật trong .env
   (ODOO_URL, ODOO_DB, ODOO_LOGIN, ODOO_PASSWORD); trình duyệt không bao giờ thấy các giá trị này.
   Đăng nhập web bằng tài khoản Odoo (POST /api/dang-nhap, chỉ người thuộc nhóm SGT Album Web; nhóm Administrator = Quản trị trên web):
   máy chủ cấp phiên qua cookie HttpOnly st_sid, không giữ mật khẩu. Phiên + kích thước ảnh đã đo lưu ở server/data/saigontrade.json,
   ảnh lấy từ Odoo được lưu sẵn ở server/media/odoo/. ADMIN_KEY (tuỳ chọn) vẫn dùng được làm mã quản trị cho script (header X-Admin-Key).
   Khi đã `npm run build`, server này phục vụ luôn bản build trong dist/ (npm start). */
import express from "express";
import multer from "multer";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { SEED } from "./seed.js";
import { sendZip } from "./zip.js";
import { odooClient } from "./odoo.js";
import { odooAlbum } from "./album.js";
import { createImagePreview } from "./imagePreview.js";

let sharp = null;
try {
  sharp = (await import("sharp")).default;
  sharp.cache({ files: 0 });
} catch (e) {
  /* không có sharp: không đo được kích thước ảnh */
  //test
}

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");
if (existsSync(join(ROOT, ".env"))) process.loadEnvFile(join(ROOT, ".env"));

const DATA = join(here, "data");
const DB_FILE = join(DATA, "saigontrade.json");
const CACHE = join(here, "media", "odoo");
const DIST = join(ROOT, "dist");
const PORT = Number(process.env.PORT) || 3001;
const imagePreview = createImagePreview({ sharp, cacheDir: join(CACHE, "previews") });
const ADMIN_KEY = String(process.env.ADMIN_KEY || "");

mkdirSync(DATA, { recursive: true });

/* ---------- Dữ liệu cục bộ: phiên đăng nhập, gợi ý phòng ban, kích thước ảnh đã đo ---------- */
function loadDb() {
  if (existsSync(DB_FILE)) {
    try {
      return JSON.parse(readFileSync(DB_FILE, "utf8"));
    } catch (e) {
      console.warn("[db] saigontrade.json hỏng, nạp lại từ seed.js");
    }
  }
  return structuredClone(SEED);
}
const db = loadDb();
db.sessions ||= {};
db.dims ||= {};
db.settings ||= structuredClone(SEED.settings);
db.reels ||= [];
/* album giờ nằm ở Odoo: db.events / db.photos cũ (dữ liệu cục bộ trước đây) không còn được dùng, giữ nguyên để có thể chuyển sang Odoo */
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const tmp = DB_FILE + ".tmp";
    writeFileSync(tmp, JSON.stringify(db, null, 2));
    renameSync(tmp, DB_FILE);
  }, 300);
}
save();

/* ---------- Tiện ích ---------- */
const fail = (res, status, detail) => res.status(status).json({ detail });
const now = () => new Date().toLocaleString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
const norm = (s) =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();
/** "Hội chợ Đà Lạt" → "hoi-cho-da-lat" */
const slug = (s) =>
  norm(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s) => DATE_RE.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Danh sách sảnh gửi lên: mảng (hoặc một chuỗi) → mảng đã gọn, bỏ trùng; sai giới hạn → null */
function hallList(v) {
  const hs = [...new Set((Array.isArray(v) ? v : [v]).map(norm).filter(Boolean))];
  return hs.length > 12 || hs.some((h) => h.length > 60) ? null : hs;
}
const utcNow = () => new Date().toISOString().slice(0, 19).replace("T", " ");

/* ---------- Phiên đăng nhập (tài khoản Odoo) ---------- */
const odoo = odooClient(process.env);
const album = odooAlbum({
  odoo,
  cacheDir: CACHE,
  dims: db.dims,
  saveDims: save,
  sharp,
  log: (...a) => console.log(...a),
});
const SID = "st_sid",
  SESSION_DAYS = 30;
const tokenHash = (t) => createHash("sha256").update(t).digest("hex");
const cookies = (req) =>
  Object.fromEntries(
    String(req.headers.cookie || "")
      .split(";")
      .map((c) => c.trim().split("="))
      .filter((x) => x[0])
      .map(([k, ...v]) => [k, v.join("=")]),
  );
const secureReq = (req) => req.secure || req.get("x-forwarded-proto") === "https";
function setSidCookie(req, res, token, maxAge) {
  res.setHeader(
    "Set-Cookie",
    `${SID}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}` +
      (secureReq(req) ? "; Secure" : ""),
  );
}
/** Người dùng của phiên (cookie st_sid) hoặc null; phiên hết hạn thì xoá */
function sessionUser(req) {
  const t = cookies(req)[SID];
  if (!t || t.length > 100) return null;
  const k = tokenHash(t),
    s = db.sessions[k];
  if (!s) return null;
  if (s.exp < Date.now()) {
    delete db.sessions[k];
    save();
    return null;
  }
  return s;
}
const userOut = (u) => (u ? { name: u.name, login: u.login, admin: !!u.admin } : null);
/* chống giả mạo yêu cầu từ trang khác (CSRF): ngoài cookie SameSite=Lax, các API ghi dữ liệu phải có header X-ST-Req
   (trang khác không tự thêm header được khi máy chủ không mở CORS) */
const fromPage = (req) => req.get("x-st-req") === "1";

function isAdmin(req) {
  if (req.user && req.user.admin && fromPage(req)) return true;
  if (!ADMIN_KEY) return false;
  const k = Buffer.from(String(req.get("x-admin-key") || "")),
    a = Buffer.from(ADMIN_KEY);
  return k.length === a.length && timingSafeEqual(k, a);
}
const needAdmin = (req, res, next) =>
  isAdmin(req)
    ? next()
    : fail(
        res,
        req.user ? 403 : 401,
        req.user
          ? "Tài khoản của bạn không có quyền Quản trị album (nhóm SGT Album Web › Administrator trong Odoo)."
          : "Bạn cần đăng nhập bằng tài khoản Odoo.",
      );
const needUser = (req, res, next) =>
  req.user && fromPage(req)
    ? next()
    : fail(res, 401, "Bạn cần đăng nhập bằng tài khoản Odoo để chia sẻ vào album.");

/** Giới hạn số lần trong một khoảng thời gian theo khoá (IP / người dùng) */
function limiter(max, ms) {
  const hits = new Map();
  return (key) => {
    const t = Date.now(),
      a = (hits.get(key) || []).filter((x) => t - x < ms);
    if (a.length >= max) {
      hits.set(key, a);
      return false;
    }
    a.push(t);
    hits.set(key, a);
    if (hits.size > 5000) hits.clear();
    return true;
  };
}
const ipOf = (req) => req.get("cf-connecting-ip") || req.ip;

/** Bọc route async: lỗi Odoo → 502 có thông báo tiếng Việt (giao diện hiện được) */
const odooDown = "Không kết nối được hệ thống Odoo, bạn thử lại sau ít phút nhé.";
const route = (fn) => (req, res, next) =>
  fn(req, res, next).catch((e) => {
    console.warn(`[odoo] ${req.method} ${req.path}: ${e.message}`);
    if (!res.headersSent) fail(res, 502, odooDown);
  });

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "12mb" }));
app.use((req, res, next) => {
  req.user = sessionUser(req);
  next();
});

/* ---------- Đăng nhập bằng tài khoản Odoo ---------- */
const loginLimit = limiter(10, 10 * 60 * 1000);
app.get("/api/toi", (req, res) => res.json({ user: userOut(req.user), odoo: odoo.enabled }));
app.post("/api/dang-nhap", async (req, res) => {
  const b = req.body || {},
    login = norm(b.login).toLowerCase(),
    password = String(b.password ?? "");
  if (!fromPage(req)) return fail(res, 400, "Yêu cầu không hợp lệ.");
  if (!login || !password || login.length > 120 || password.length > 200)
    return fail(res, 422, "Hãy nhập email và mật khẩu Odoo.");
  if (!loginLimit(ipOf(req)))
    return fail(res, 429, "Bạn thử đăng nhập nhiều lần quá, đợi 10 phút rồi thử lại nhé.");
  try {
    const u = await odoo.checkLogin(login, password);
    const token = randomBytes(32).toString("base64url"),
      t = Date.now();
    for (const [k, s] of Object.entries(db.sessions)) if (s.exp < t) delete db.sessions[k];
    db.sessions[tokenHash(token)] = { ...u, created: now(), exp: t + SESSION_DAYS * 864e5 };
    save();
    setSidCookie(req, res, token, SESSION_DAYS * 86400);
    console.log(`[auth] ${u.login} đăng nhập` + (u.admin ? " (quản trị)" : ""));
    res.json({ ok: true, user: userOut(u) });
  } catch (e) {
    const known = ["denied", "group", "mfa", "config"].includes(e.kind);
    if (!known) console.warn("[auth] lỗi kết nối Odoo:", e.message);
    fail(
      res,
      known ? (e.kind === "config" ? 503 : 401) : 502,
      known ? e.message : "Không kết nối được Odoo, bạn thử lại sau ít phút nhé.",
    );
  }
});
app.post("/api/dang-xuat", (req, res) => {
  const t = cookies(req)[SID];
  if (t && db.sessions[tokenHash(t)]) {
    delete db.sessions[tokenHash(t)];
    save();
  }
  setSidCookie(req, res, "", 0);
  res.json({ ok: true });
});

/* ---------- Cài đặt chung: sảnh lấy từ Odoo (Photo Album › Configuration › Halls) ---------- */
app.get(
  "/api/cai-dat",
  route(async (req, res) => {
    let halls = db.settings.halls;
    try {
      halls = (await album.get()).halls.map((h) => h.name);
    } catch (e) {
      /* Odoo lỗi: dùng danh sách mặc định */
    }
    res.json({ halls, departments: db.settings.departments, admin: !!ADMIN_KEY });
  }),
);

/* ---------- Kiểm tra mã quản trị (script) ---------- */
app.post("/api/quan-tri", (req, res) => {
  req.headers["x-admin-key"] = String(req.body?.key ?? "");
  if (isAdmin(req)) res.json({ ok: true });
  else fail(res, 403, "Mã quản trị không đúng.");
});

/* ---------- Buổi đi sự kiện ---------- */
app.get(
  "/api/su-kien",
  route(async (req, res) => {
    const s = await album.get();
    res.json({ events: s.events.map((e) => album.eventOut(s, e)) });
  }),
);

app.post(
  "/api/su-kien",
  needAdmin,
  route(async (req, res) => {
    const b = req.body || {};
    if (b.website) return res.json({ ok: true }); /* bẫy spam: giả vờ thành công */
    const name = norm(b.name),
      organizer = norm(b.organizer),
      desc = String(b.desc ?? "").trim();
    const start = norm(b.start),
      end = norm(b.end),
      time = norm(b.time),
      timeEnd = norm(b.timeEnd);
    const halls = hallList(Array.isArray(b.halls) ? b.halls : b.hall);
    const raw = Array.isArray(b.items) ? b.items : [];
    const items = raw.map((x) => ({
      name: norm(x && x.name),
      halls: hallList(x && x.halls),
      organizer: norm(x && x.organizer),
      desc: String((x && x.desc) ?? "").trim(),
    }));
    if (name.length < 3 || name.length > 120)
      return fail(res, 422, "Hãy nhập tên buổi / sự kiện (3–120 ký tự).");
    if (!validDate(start)) return fail(res, 422, "Hãy chọn ngày của buổi đi sự kiện.");
    if (end && (!validDate(end) || end < start))
      return fail(res, 422, "Ngày kết thúc phải sau hoặc trùng ngày bắt đầu.");
    if ((time && !TIME_RE.test(time)) || (timeEnd && !TIME_RE.test(timeEnd)))
      return fail(res, 422, "Giờ phải dạng HH:MM (vd 08:30).");
    if (time && timeEnd && timeEnd <= time)
      return fail(res, 422, "Giờ kết thúc phải sau giờ bắt đầu.");
    if (!halls || items.some((it) => !it.halls))
      return fail(res, 422, "Tối đa 12 sảnh, mỗi tên sảnh tối đa 60 ký tự.");
    if (items.length > 10) return fail(res, 422, "Một buổi tối đa 10 sự kiện.");
    if (items.some((it) => it.name.length < 2 || it.name.length > 120))
      return fail(res, 422, "Hãy nhập tên cho từng sự kiện trong buổi (2–120 ký tự).");
    if (organizer.length > 120 || items.some((it) => it.organizer.length > 120))
      return fail(res, 422, "Tên đơn vị tổ chức dài quá 120 ký tự.");
    if (desc.length > 600 || items.some((it) => it.desc.length > 600))
      return fail(res, 422, "Mô tả dài quá 600 ký tự.");
    const event = await album.createEvent({
      name,
      start,
      end: end === start ? "" : end,
      time,
      timeEnd,
      halls,
      organizer,
      desc,
      items,
    });
    console.log(
      `[odoo] tạo buổi "${name}" (${event.id})` + (req.user ? " bởi " + req.user.login : ""),
    );
    res.json({ ok: true, event });
  }),
);

app.get(
  "/api/su-kien/:id",
  route(async (req, res) => {
    const s = await album.get(),
      e = album.findEvent(s, req.params.id);
    if (!e) return fail(res, 404, "Không tìm thấy sự kiện này.");
    const asc = [...s.events].reverse(),
      i = asc.indexOf(e);
    const brief = (x) => {
      if (!x) return null;
      const o = album.eventOut(s, x);
      return { id: o.id, name: o.name, start: o.start, hall: o.hall };
    };
    const photos = (s.mediaByEvent.get(e.id) || []).map(album.photoOut);
    res.json({
      event: album.eventOut(s, e),
      photos,
      prev: brief(asc[i - 1]),
      next: brief(asc[i + 1]),
    });
  }),
);

app.delete(
  "/api/su-kien/:id",
  needAdmin,
  route(async (req, res) => {
    const s = await album.get(),
      e = album.findEvent(s, req.params.id);
    if (!e) return fail(res, 404, "Không tìm thấy sự kiện này.");
    await album.removeEvent(e);
    console.log(`[odoo] xoá buổi ${e.slug}` + (req.user ? " bởi " + req.user.login : ""));
    res.json({ ok: true });
  }),
);

/* ---------- Nhận tệp gửi lên (giữ trong bộ nhớ rồi chuyển thẳng sang Odoo) ---------- */
const PHOTO_TYPES = { "image/jpeg": 1, "image/png": 1, "image/webp": 1 };
const baseType = (m) =>
  String(m || "")
    .split(";")[0]
    .trim();
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 2, fields: 10 },
  fileFilter: (req, file, cb) => cb(null, !!PHOTO_TYPES[baseType(file.mimetype)]),
}).fields([
  { name: "photo", maxCount: 1 },
  { name: "thumb", maxCount: 1 },
]);
/* photo booth: ảnh JPG hoặc video MP4 / WebM quay trực tiếp trên trình duyệt; tải thẳng lên Cloudinary */
const BOOTH_TYPES = {
  "image/jpeg": 1,
  "video/mp4": 1,
  "video/webm": 1,
  "video/quicktime": 1,
  "video/x-matroska": 1,
};
const MP4_BOXES = new Set(["ftyp", "moov", "moof", "mdat", "free", "wide", "skip"]);
const boothUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 90 * 1024 * 1024, files: 1, fields: 6 },
  fileFilter: (req, file, cb) => cb(null, !!BOOTH_TYPES[baseType(file.mimetype)]),
}).single("file");
/** Kiểu tệp theo vài byte đầu (không tin mimetype trình duyệt gửi): 'photo' (JPEG / PNG / WebP) | 'video' (MP4 / WebM / MKV) | null */
function kindOf(buf) {
  const b = buf.subarray(0, 12);
  if (b.length < 12) return null;
  if (
    (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
    b.readUInt32BE(0) === 0x89504e47 ||
    (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP")
  )
    return "photo";
  if (MP4_BOXES.has(b.toString("latin1", 4, 8)) || b.readUInt32BE(0) === 0x1a45dfa3) return "video";
  return null;
}
/** Chạy multer rồi gọi fn; lỗi đọc / quá cỡ thì trả lỗi luôn */
const receive = (mw, tooBig, fn) => (req, res, next) =>
  mw(req, res, (err) => {
    if (err)
      return fail(
        res,
        err.code === "LIMIT_FILE_SIZE" ? 413 : 400,
        err.code === "LIMIT_FILE_SIZE"
          ? tooBig
          : "Không đọc được dữ liệu gửi lên, bạn thử lại nhé.",
      );
    fn(req, res, next).catch((e) => {
      console.warn(`[odoo] ${req.method} ${req.path}: ${e.message}`);
      if (res.headersSent) return;
      if (/Cloudinary|dung lượng|Định dạng tệp|kết nối/i.test(e.message))
        return fail(res, 400, e.message);
      fail(
        res,
        502,
        /too large|413/i.test(e.message) ? "Tệp lớn quá mức hệ thống nhận được." : odooDown,
      );
    });
  });

/* ---------- Tải ảnh lên album (khu Quản trị): ảnh gốc (đã thu nhỏ trên trình duyệt) vào Odoo, Odoo tự làm bản nhỏ ---------- */
app.post(
  "/api/su-kien/:id/anh",
  needAdmin,
  receive(photoUpload, "Ảnh lớn quá 15 MB.", async (req, res) => {
    const b = req.body || {};
    if (b.website) return res.json({ ok: true });
    const s = await album.get(),
      e = album.findEvent(s, req.params.id),
      photo = req.files?.photo?.[0];
    const name = norm(b.name),
      dept = norm(b.dept),
      caption = norm(b.caption);
    if (!e) return fail(res, 404, "Không tìm thấy sự kiện này.");
    if (name.length < 2 || name.length > 80) return fail(res, 422, "Hãy nhập họ và tên nhân sự.");
    if (dept.length > 60) return fail(res, 422, "Tên phòng ban dài quá 60 ký tự.");
    if (caption.length > 200) return fail(res, 422, "Ghi chú dài quá 200 ký tự.");
    if (!photo || kindOf(photo.buffer) !== "photo")
      return fail(res, 422, "Hãy chọn một ảnh JPG, PNG hoặc WebP.");
    const p = await album.addMedia(e, {
      type: "photo",
      buf: photo.buffer,
      person: name,
      department: dept,
      caption,
      uploaderId: req.user && req.user.uid,
      takenAt: utcNow(),
    });
    res.json({ ok: true, photo: p });
  }),
);

/* ---------- Ảnh bìa của buổi; ?muc=<id> = ảnh bìa (poster) của một sự kiện trong buổi ---------- */
app.post(
  "/api/su-kien/:id/anh-bia",
  needAdmin,
  receive(photoUpload, "Ảnh lớn quá 15 MB.", async (req, res) => {
    const s = await album.get(),
      e = album.findEvent(s, req.params.id),
      photo = req.files?.photo?.[0];
    const muc = String(req.query.muc || ""),
      itemId = /^i\d+$/.test(muc) ? +muc.slice(1) : 0;
    if (!e || (muc && !s.items.some((it) => it.id === itemId && it.event_id[0] === e.id)))
      return fail(res, 404, "Không tìm thấy sự kiện này.");
    if (!photo || kindOf(photo.buffer) !== "photo")
      return fail(res, 422, "Hãy chọn một ảnh JPG, PNG hoặc WebP.");
    res.json({ ok: true, event: await album.setCover(e, itemId, photo.buffer) });
  }),
);

/* ---------- Chia sẻ ảnh / video chụp ở photo booth vào album (chỉ người đã đăng nhập bằng tài khoản Odoo) ----------
   Ghi thẳng vào Odoo, người đăng (uploaded_by) = tài khoản Odoo đang đăng nhập web */
const boothLimit = limiter(40, 10 * 60 * 1000);
app.post(
  "/api/su-kien/:id/booth",
  needUser,
  (req, res, next) => {
    if (!boothLimit(req.user.uid))
      return fail(res, 429, "Bạn chia sẻ nhiều quá, đợi ít phút rồi thử lại nhé.");
    next();
  },
  receive(boothUpload, "Tệp lớn quá 90 MB.", async (req, res) => {
    const s = await album.get(),
      e = album.findEvent(s, req.params.id),
      f = req.file,
      kind = f ? kindOf(f.buffer) : null;
    if (!e) return fail(res, 404, "Không tìm thấy buổi sự kiện này.");
    const isImgMime = f && baseType(f.mimetype) === "image/jpeg";
    if (!f || !kind || (kind === "photo") !== isImgMime)
      return fail(res, 422, "Chỉ chia sẻ được ảnh JPG hoặc video MP4 / WebM chụp từ photo booth.");
    const isEbml = f.buffer.length >= 4 && f.buffer.readUInt32BE(0) === 0x1a45dfa3;
    const ext = kind === "photo" ? "jpg" : isEbml ? "webm" : "mp4";
    const p = await album.addMedia(e, {
      type: kind,
      buf: f.buffer,
      filename: "booth-" + now().replace(/\D/g, "") + "." + ext,
      person: req.user.name,
      caption: "Photo booth",
      uploaderId: req.user.uid,
      takenAt: utcNow(),
      w: Number(req.body?.w) || 0,
      h: Number(req.body?.h) || 0,
    });
    console.log(
      `[booth] ${req.user.login} chia sẻ ${kind === "video" ? "video" : "ảnh"} vào ${e.slug} → Odoo #${p.id}`,
    );
    res.json({ ok: true, photo: p, odoo: true });
  }),
);

app.delete(
  "/api/anh/:id",
  needUser,
  route(async (req, res) => {
    const id = Number(req.params.id),
      s = await album.get();
    const media = s.media.find((m) => m.id === id);
    if (!media) return fail(res, 404, "Không tìm thấy ảnh này.");
    const uploaderId = Array.isArray(media.uploaded_by) ? media.uploaded_by[0] : media.uploaded_by;
    const isOwner =
      (uploaderId && uploaderId === req.user.uid) ||
      (media.person && media.person.trim().toLowerCase() === req.user.name.trim().toLowerCase());
    const isAdmin = !!req.user.admin;
    if (!isOwner && !isAdmin) {
      return fail(
        res,
        403,
        "Bạn không có quyền xoá ảnh này (chỉ người đăng và quản trị viên mới có quyền xoá).",
      );
    }
    await album.removeMedia(id);
    console.log(
      `[album] ${req.user.login} đã xoá ảnh #${id} trong buổi ${media.event_id?.[1] || media.event_id}`,
    );
    res.json({ ok: true });
  }),
);

/* ---------- AR Filters & Sticker PNG (lưu cấu hình Filter vào Odoo, lưu ảnh PNG Sticker vào Cloudinary) ---------- */
const stickerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 4 },
  fileFilter: (req, file, cb) => cb(null, !!PHOTO_TYPES[baseType(file.mimetype)]),
}).single("sticker");

app.get(
  "/api/filters",
  route(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const filters = await album.getFilters(req.query.fresh === "1");
    res.json({ ok: true, filters });
  }),
);

app.post(
  "/api/filters/sticker",
  receive(stickerUpload, "Ảnh sticker lớn quá 8 MB.", async (req, res) => {
    const f = req.file;
    if (!f || kindOf(f.buffer) !== "photo")
      return fail(res, 422, "Hãy chọn ảnh sticker định dạng PNG, WebP hoặc JPG.");
    const ext = baseType(f.mimetype) === "image/webp" ? "webp" : "png";
    const safe = slug(f.originalname.replace(/\.[^.]+$/, "")) || "sticker";
    const info = await album.uploadSticker(f.buffer, `${safe}-${Date.now().toString(36)}.${ext}`);
    res.json({
      ok: true,
      url: info.url,
      public_id: info.public_id,
      width: info.width,
      height: info.height,
    });
  }),
);

app.post(
  "/api/filters",
  route(async (req, res) => {
    const b = req.body || {};
    const raw = b.filter || b;
    if (!raw || typeof raw !== "object" || !norm(raw.name)) {
      return fail(res, 422, "Hãy đặt tên cho bộ lọc trước khi lưu.");
    }
    try {
      const saved = await album.saveFilter(raw, req.user);
      console.log(
        `[filter] Đã lưu AR Filter "${saved.name}" (${saved.id}) vào Odoo` +
          (req.user ? " bởi " + req.user.login : ""),
      );
      res.json({ ok: true, filter: saved });
    } catch (e) {
      if (/Cloudinary|dung lượng|Định dạng tệp|kết nối/i.test(e.message))
        return fail(res, 400, e.message);
      throw e;
    }
  }),
);

app.delete(
  "/api/filters/:id",
  route(async (req, res) => {
    const code = norm(req.params.id);
    if (!code) return fail(res, 422, "Mã bộ lọc không hợp lệ.");
    await album.deleteFilter(code);
    console.log(`[filter] Đã xoá AR Filter ${code} khỏi Odoo`);
    res.json({ ok: true });
  }),
);

/* ---------- Bảng tin Reel (đăng bài kèm ảnh từ album, like, bình luận) ---------- */
function reelOut(r, currentUserLogin) {
  const likes = Array.isArray(r.likes) ? r.likes : [];
  const comments = Array.isArray(r.comments) ? r.comments : [];
  return {
    id: r.id,
    author: r.author || { name: "Thành viên Saigon Trade", login: "" },
    caption: r.caption || "",
    photos: r.photos || [],
    likeCount: likes.length,
    commentCount: comments.length,
    isLiked: !!(currentUserLogin && likes.includes(currentUserLogin)),
    comments: comments.map((c) => ({
      id: c.id,
      author: c.author || { name: "Thành viên", login: "" },
      text: c.text,
      createdAt: c.createdAt,
    })),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt || r.createdAt,
  };
}

app.get(
  "/api/reels",
  route(async (req, res) => {
    let odooReels = [];
    try {
      odooReels = await album.getReels(req.query.fresh === "1");
    } catch (e) {
      console.warn("[reel] lỗi lấy reels từ Odoo:", e.message);
    }
    // Nếu Odoo chưa có bài nào nhưng db.reels cục bộ có bài cũ -> tự động đồng bộ lên Odoo
    if (db.reels && db.reels.length && (!odooReels || !odooReels.length)) {
      try {
        for (const r of db.reels) {
          await album.saveReel(r, r.author);
        }
        odooReels = await album.getReels(true);
      } catch (e) {
        console.warn("[reel] lỗi đồng bộ reels sang Odoo:", e.message);
      }
    }
    const sourceList = odooReels && odooReels.length ? odooReels : db.reels || [];
    const list = sourceList.map((r) => reelOut(r, req.user?.login));
    res.json({ reels: list });
  }),
);

app.get(
  "/api/reels/album-photos",
  route(async (req, res) => {
    const s = await album.get();
    const evMap = new Map(s.events.map((e) => [e.id, e.name]));
    const photos = s.media.map((m) => {
      const p = album.photoOut(m);
      const evId = Array.isArray(m.event_id) ? m.event_id[0] : m.event_id;
      const evName = (Array.isArray(m.event_id) && m.event_id[1]) || evMap.get(evId) || "Sự kiện";
      return {
        ...p,
        eventId: evId ? String(evId) : null,
        eventName: evName,
      };
    });
    res.json({ photos });
  }),
);

app.post(
  "/api/reels",
  needUser,
  route(async (req, res) => {
    const b = req.body || {};
    const caption = norm(b.caption || "");
    const photos = Array.isArray(b.photos) ? b.photos : [];
    if (!photos.length) {
      return fail(res, 422, "Hãy chọn ít nhất một ảnh từ album để đăng Reel.");
    }
    const cleanPhotos = photos.slice(0, 10).map((p) => ({
      id: String(p.id || Date.now().toString(36)),
      src: String(p.src || ""),
      thumb: String(p.thumb || p.src || ""),
      w: Number(p.w) || null,
      h: Number(p.h) || null,
      type: p.type === "video" ? "video" : "photo",
      eventName: String(p.eventName || ""),
      eventId: p.eventId ? String(p.eventId) : "",
    }));
    const newReel = {
      id: "reel_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      author: {
        uid: req.user.uid,
        name: req.user.name,
        login: req.user.login,
      },
      caption,
      photos: cleanPhotos,
      likes: [],
      comments: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    let saved = newReel;
    try {
      saved = await album.saveReel(newReel, req.user);
      console.log(`[reel] Đã lưu Reel #${saved.id} vào Odoo #${saved.odooId}`);
    } catch (e) {
      console.warn("[reel] Chưa lưu được vào Odoo, lưu tạm bộ nhớ cục bộ:", e.message);
    }
    db.reels ||= [];
    db.reels.unshift(saved);
    save();
    console.log(`[reel] ${req.user.login} đã đăng Reel mới #${saved.id}`);
    res.json({ ok: true, reel: reelOut(saved, req.user.login) });
  }),
);

app.post(
  "/api/reels/:id/like",
  needUser,
  route(async (req, res) => {
    const id = req.params.id;
    let list = [];
    try {
      list = await album.getReels();
    } catch (e) {}
    let reel = list.find((r) => r.id === id);
    if (!reel) {
      db.reels ||= [];
      reel = db.reels.find((r) => r.id === id);
    }
    if (!reel) return fail(res, 404, "Không tìm thấy bài viết Reel này.");
    reel.likes = Array.isArray(reel.likes) ? reel.likes : [];
    const idx = reel.likes.indexOf(req.user.login);
    let isLiked = false;
    if (idx >= 0) {
      reel.likes.splice(idx, 1);
      isLiked = false;
    } else {
      reel.likes.push(req.user.login);
      isLiked = true;
    }
    reel.updatedAt = new Date().toISOString();
    try {
      await album.saveReel(reel, reel.author);
    } catch (e) {
      console.warn("[reel] Lỗi cập nhật like lên Odoo:", e.message);
    }
    db.reels ||= [];
    const localIdx = db.reels.findIndex((r) => r.id === id);
    if (localIdx >= 0) db.reels[localIdx] = reel;
    else db.reels.unshift(reel);
    save();
    res.json({ ok: true, isLiked, likeCount: reel.likes.length });
  }),
);

app.post(
  "/api/reels/:id/comments",
  needUser,
  route(async (req, res) => {
    const id = req.params.id;
    const text = norm(req.body?.text || "");
    if (!text) return fail(res, 422, "Nội dung bình luận không được để trống.");
    if (text.length > 500) return fail(res, 422, "Bình luận tối đa 500 ký tự.");
    let list = [];
    try {
      list = await album.getReels();
    } catch (e) {}
    let reel = list.find((r) => r.id === id);
    if (!reel) {
      db.reels ||= [];
      reel = db.reels.find((r) => r.id === id);
    }
    if (!reel) return fail(res, 404, "Không tìm thấy bài viết Reel này.");
    reel.comments = Array.isArray(reel.comments) ? reel.comments : [];
    const newComment = {
      id: "cmt_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      author: {
        uid: req.user.uid,
        name: req.user.name,
        login: req.user.login,
      },
      text,
      createdAt: new Date().toISOString(),
    };
    reel.comments.push(newComment);
    reel.updatedAt = new Date().toISOString();
    try {
      await album.saveReel(reel, reel.author);
    } catch (e) {
      console.warn("[reel] Lỗi cập nhật bình luận lên Odoo:", e.message);
    }
    db.reels ||= [];
    const localIdx = db.reels.findIndex((r) => r.id === id);
    if (localIdx >= 0) db.reels[localIdx] = reel;
    else db.reels.unshift(reel);
    save();
    res.json({ ok: true, comment: newComment, comments: reel.comments });
  }),
);

app.delete(
  "/api/reels/:id",
  needUser,
  route(async (req, res) => {
    const id = req.params.id;
    let list = [];
    try {
      list = await album.getReels();
    } catch (e) {}
    let reel = list.find((r) => r.id === id);
    if (!reel) {
      db.reels ||= [];
      reel = db.reels.find((r) => r.id === id);
    }
    if (!reel) return fail(res, 404, "Không tìm thấy bài viết Reel này.");
    const isOwner =
      (reel.author?.login && reel.author.login === req.user.login) ||
      (reel.author?.uid && reel.author.uid === req.user.uid);
    const isAdminUser = !!req.user.admin;
    if (!isOwner && !isAdminUser) {
      return fail(
        res,
        403,
        "Bạn không có quyền xoá bài viết này (chỉ người đăng và quản trị viên mới có quyền xoá).",
      );
    }
    try {
      await album.deleteReel(id);
      console.log(`[reel] Đã xoá Reel #${id} khỏi Odoo`);
    } catch (e) {
      console.warn("[reel] Lỗi xoá Reel trên Odoo:", e.message);
    }
    db.reels ||= [];
    const idx = db.reels.findIndex((r) => r.id === id);
    if (idx >= 0) db.reels.splice(idx, 1);
    save();
    console.log(`[reel] ${req.user.login} đã xoá Reel #${id}`);
    res.json({ ok: true });
  }),
);

/* ---------- Tải cả album (.zip), ?nguoi=<họ tên> để chỉ lấy ảnh của một nhân sự (tệp lấy từ Odoo lúc gửi) ---------- */
const safeName = (s) =>
  norm(s)
    .replace(/[\\/:*?"<>|]+/g, "-")
    .slice(0, 80) || "Khong-ten";
/** '75.30 Mb' (bin_size của Odoo) → số byte ước lượng */
const sizeOf = (s) => {
  const m = /([\d.]+)\s*(bytes|kb|mb|gb)/i.exec(String(s || ""));
  return m ? +m[1] * { bytes: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }[m[2].toLowerCase()] : 0;
};
app.get(
  "/api/su-kien/:id/zip",
  route(async (req, res) => {
    const s = await album.get(),
      e = album.findEvent(s, req.params.id);
    if (!e) return fail(res, 404, "Không tìm thấy sự kiện này.");
    const who = norm(req.query.nguoi);
    const list = s.media
      .filter((m) => m.event_id[0] === e.id)
      .map((m) => ({ m, p: album.photoOut(m) }))
      .filter((x) => !who || x.p.name === who);
    const extras = who
      ? []
      : [
          ["anh-chinh", "group_photo", e.group_photo_url, e.group_photo],
          ["anh-bia", "cover_image", e.cover_url, e.cover_image],
        ].filter((x) => x[2] || x[3]);
    const posters = who
      ? []
      : s.items.filter((it) => it.event_id[0] === e.id && (it.poster_url || it.poster));
    if (!list.length && !extras.length && !posters.length)
      return fail(res, 404, "Chưa có ảnh nào để tải.");
    const fetchBuf = async (url) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return Buffer.from(await r.arrayBuffer());
    };
    const img = async (kind, id, field, v, url) => {
      if (url) return fetchBuf(url);
      const r = await album.image(kind, id, field, v);
      if (!r) throw new Error("missing");
      return readFileSync(r.file);
    };
    const extFromUrl = (url, r) => {
      if (url) {
        const m = /\.(png|webp|gif|jpe?g)(\?|$)/i.exec(url);
        if (m) return m[1].toLowerCase().replace("jpeg", "jpg");
      }
      return r && r.type === "image/png" ? "png" : r && r.type === "image/webp" ? "webp" : "jpg";
    };
    const count = {},
      entries = [];
    for (const [label, field, cldUrl] of extras) {
      const r = cldUrl ? null : await album.image("event", e.id, field, e.write_date);
      entries.push({
        name: `${label}-${e.slug}.${extFromUrl(cldUrl, r)}`,
        data: () => img("event", e.id, field, e.write_date, cldUrl),
        created: now(),
      });
    }
    for (const it of posters) {
      entries.push({
        name: `anh-bia-${slug(it.name) || it.id}.jpg`,
        data: () => img("item", it.id, "poster", it.write_date, it.poster_url),
        created: now(),
      });
    }
    for (const { m, p } of list) {
      const folder = safeName(p.name || "Chung"),
        n = (count[folder] = (count[folder] || 0) + 1),
        base = folder + "/" + e.slug + "-" + String(n).padStart(3, "0");
      entries.push(
        p.type === "video"
          ? {
              name: base + "." + ((m.video_filename || "").split(".").pop().toLowerCase() || "mp4"),
              data: () => album.videoData(m.id),
              created: p.created,
            }
          : {
              name: base + ".jpg",
              data: () => img("media", m.id, "image", m.write_date, m.cloudinary_url),
              created: p.created,
            },
      );
    }
    /* định dạng zip thường chỉ chứa được < 4 GB: báo trước thay vì gửi file hỏng */
    const big = list.reduce((t, { m }) => t + sizeOf(m.video_file), 0);
    if (big > 0xffffffff - 256 * 1024 * 1024)
      return fail(
        res,
        413,
        "Album lớn quá 4 GB nên không tải được thành một file .zip. Bạn tải từng ảnh / video trong album nhé.",
      );
    sendZip(res, e.slug + (who ? "-" + (slug(who) || "nhan-su") : "") + ".zip", entries);
  }),
);

/* ---------- Gallery Cá Nhân & Tạo Ảnh AI Model (/gallery) ---------- */
const needAuthGet = (req, res, next) =>
  req.user
    ? next()
    : fail(res, 401, "Bạn cần đăng nhập bằng tài khoản Odoo để xem Gallery cá nhân.");

const needAdminGet = (req, res, next) =>
  req.user && req.user.admin
    ? next()
    : fail(
        res,
        req.user ? 403 : 401,
        "Chỉ Quản trị viên Album mới có quyền xem hoặc chỉnh sửa cấu hình Gemini AI & Prompt.",
      );

const galleryPhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 6 },
  fileFilter: (req, file, cb) => cb(null, !!PHOTO_TYPES[baseType(file.mimetype)]),
}).single("file");

const aiModelLimit = limiter(10, 10 * 60 * 1000);
const sendGalleryErr = (res, e) => {
  if (res.headersSent) return;
  if (e && e.httpStatus) return fail(res, e.httpStatus, e.message);
  if (
    /Gemini|Cloudinary|Upgrade|Chưa cấu hình|Hãy nhập|Kết nối|bộ lọc an toàn|không trả về|quá tải|Mã ảnh|Chỉ có thể|Không tải được/i.test(
      String((e && e.message) || ""),
    )
  ) {
    return fail(res, 400, e.message);
  }
  fail(res, 502, odooDown);
};

app.get("/api/gallery/ai-config", needAdminGet, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const config = await album.getAiConfigForAdmin();
    res.json({ ok: true, config });
  } catch (e) {
    console.warn(`[gallery] GET /api/gallery/ai-config: ${e.message}`);
    sendGalleryErr(res, e);
  }
});

app.post("/api/gallery/ai-config", needAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const config = await album.saveAiConfig({
      apiKey: b.apiKey !== undefined ? String(b.apiKey) : undefined,
      model: b.model !== undefined ? norm(b.model) : undefined,
      prompt: b.prompt !== undefined ? String(b.prompt).trim() : undefined,
    });
    console.log(`[gallery] ${req.user?.login || "admin"} đã cập nhật cấu hình Gemini AI & Prompt trên Odoo`);
    res.json({ ok: true, config });
  } catch (e) {
    console.warn(`[gallery] POST /api/gallery/ai-config: ${e.message}`);
    sendGalleryErr(res, e);
  }
});

app.post("/api/gallery/ai-config/test", needAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const result = await album.testAiConfig({
      apiKey: b.apiKey !== undefined ? String(b.apiKey) : undefined,
      model: b.model !== undefined ? norm(b.model) : undefined,
    });
    res.json({ ok: true, displayName: result.displayName });
  } catch (e) {
    sendGalleryErr(res, e);
  }
});

app.get("/api/gallery", needAuthGet, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const data = await album.listPersonalMedia(req.user.uid);
    res.json({ ok: true, photos: data.photos, models: data.models });
  } catch (e) {
    console.warn(`[gallery] GET /api/gallery (${req.user.login}): ${e.message}`);
    sendGalleryErr(res, e);
  }
});

app.post(
  "/api/gallery/photo",
  needUser,
  (req, res, next) => {
    if (!boothLimit(req.user.uid))
      return fail(res, 429, "Bạn lưu ảnh nhiều quá, đợi ít phút rồi thử lại nhé.");
    next();
  },
  (req, res, next) =>
    galleryPhotoUpload(req, res, async (err) => {
      if (err) {
        return fail(
          res,
          err.code === "LIMIT_FILE_SIZE" ? 413 : 400,
          err.code === "LIMIT_FILE_SIZE"
            ? "Ảnh lớn quá 15 MB."
            : "Không đọc được tệp ảnh gửi lên, bạn thử lại nhé.",
        );
      }
      const f = req.file;
      if (!f || kindOf(f.buffer) !== "photo") {
        return fail(res, 422, "Chỉ lưu được ảnh định dạng JPG, PNG hoặc WebP vào Gallery cá nhân.");
      }
      try {
        const ext =
          baseType(f.mimetype) === "image/png"
            ? "png"
            : baseType(f.mimetype) === "image/webp"
              ? "webp"
              : "jpg";
        const item = await album.addPersonalPhoto(req.user.uid, {
          buf: f.buffer,
          filename: "gallery-" + now().replace(/\D/g, "") + "." + ext,
          w: Number(req.body?.w) || 0,
          h: Number(req.body?.h) || 0,
          userName: req.user.name,
        });
        console.log(`[gallery] ${req.user.login} lưu ảnh cá nhân → Odoo #${item.id}`);
        res.json({ ok: true, item });
      } catch (e) {
        console.warn(`[gallery] POST /api/gallery/photo (${req.user.login}): ${e.message}`);
        sendGalleryErr(res, e);
      }
    }),
);

app.post("/api/gallery/:id(\\d+)/model", needUser, async (req, res) => {
  if (!aiModelLimit(req.user.uid)) {
    return fail(
      res,
      429,
      "Bạn đã tạo nhiều ảnh Model liên tiếp, đợi ít phút rồi tạo tiếp nhé.",
    );
  }
  try {
    const item = await album.generatePersonalModel(
      req.user.uid,
      Number(req.params.id),
      req.user.name,
    );
    console.log(
      `[gallery] ${req.user.login} tạo AI Model từ ảnh #${req.params.id} → Odoo #${item.id}`,
    );
    res.json({ ok: true, item });
  } catch (e) {
    console.warn(`[gallery] POST /api/gallery/${req.params.id}/model (${req.user.login}): ${e.message}`);
    sendGalleryErr(res, e);
  }
});

app.delete("/api/gallery/:id(\\d+)", needUser, async (req, res) => {
  try {
    await album.removePersonalMedia(req.user.uid, Number(req.params.id));
    console.log(`[gallery] ${req.user.login} xoá mục #${req.params.id} khỏi Gallery cá nhân`);
    res.json({ ok: true });
  } catch (e) {
    console.warn(`[gallery] DELETE /api/gallery/${req.params.id} (${req.user.login}): ${e.message}`);
    sendGalleryErr(res, e);
  }
});

/* ---------- Ảnh / video từ Odoo ---------- */
app.get(
  "/media/odoo/video/:id(\\d+)/poster",
  route(async (req, res) => {
    try {
      const file = await album.videoPoster(Number(req.params.id));
      if (!file) return fail(res, 404, "Không tìm thấy thumbnail video.");
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.type("image/jpeg").sendFile(file);
    } catch {
      fail(res, 503, "Chưa tạo được thumbnail video. Kiểm tra FFmpeg trên máy chủ.");
    }
  }),
);
app.get(
  "/media/odoo/video/:id(\\d+)",
  route(async (req, res) => {
    if (!(await album.video(req, res, Number(req.params.id))))
      fail(res, 404, "Không tìm thấy video này.");
  }),
);
app.get(
  "/media/odoo/:kind(event|item|media)/:id(\\d+)/:field",
  route(async (req, res) => {
    let r = await album.image(
      req.params.kind,
      Number(req.params.id),
      req.params.field,
      String(req.query.v || ""),
    );
    if (!r) return fail(res, 404, "Không tìm thấy ảnh này.");
    if (req.query.preview === "webp" && /_\d+$/.test(req.params.field)) {
      try {
        r = await imagePreview(r, req.query.w);
      } catch {
        // Encode lỗi vẫn trả thumbnail cũ để giao diện không mất ảnh.
      }
    }
    res.setHeader(
      "Cache-Control",
      req.query.v ? "private, max-age=31536000, immutable" : "private, max-age=300",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.type(r.type).sendFile(r.file);
  }),
);

/* ---------- Phần còn lại ---------- */
app.use("/api", (req, res) => fail(res, 404, "Not Found"));
app.use("/media", (req, res) => fail(res, 404, "Not Found"));

if (existsSync(DIST)) {
  app.use(express.static(DIST, { index: false }));
  app.get(/^\/filter\/?$/, (req, res) => res.sendFile(join(DIST, "filter.html")));
  app.get(/^\/gallery\/?$/, (req, res) => res.sendFile(join(DIST, "gallery.html")));
  app.get("*", (req, res) => res.sendFile(join(DIST, "index.html")));
}

/* JSON hỏng hoặc lỗi bất ngờ → luôn trả {detail} để giao diện hiện được thông báo */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  fail(
    res,
    err.status || 500,
    err.type === "entity.parse.failed"
      ? "Dữ liệu gửi lên không hợp lệ."
      : "Có lỗi xảy ra, bạn thử lại nhé.",
  );
});

app
  .listen(PORT, () => {
    console.log(
      `[api] http://localhost:${PORT}` +
        (existsSync(DIST) ? "  (phục vụ kèm bản build dist/)" : ""),
    );
    if (!odoo.canPush)
      console.warn(
        "[odoo] thiếu ODOO_URL / ODOO_DB / ODOO_LOGIN / ODOO_PASSWORD trong .env: album không tải được",
      );
    else {
      console.log(`[odoo] album lấy từ ${process.env.ODOO_URL} (${process.env.ODOO_DB})`);
      album.get().then(
        (s) => console.log(`[odoo] ${s.events.length} buổi, ${s.media.length} ảnh / video`),
        (e) => console.warn("[odoo] chưa tải được album: " + e.message),
      );
    }
  })
  .on("error", (e) => {
    if (e.code !== "EADDRINUSE") throw e;
    console.error(
      `[api] Cổng ${PORT} đang bận: có thể API đã chạy ở một terminal khác. Tắt nó đi, hoặc chạy cổng khác (PORT=3002) và trỏ Vite tới đó (API_URL=http://127.0.0.1:3002).`,
    );
    process.exit(1);
  });
