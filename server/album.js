/* Album lấy hoàn toàn từ Odoo (addon sgt_album_web): buổi đi sự kiện (sgt.album.event), sự kiện trong buổi (sgt.album.event.item),
   ảnh / video (sgt.album.media), sảnh (sgt.album.hall).
   - Lưu trữ đám mây: Ảnh và video được tải lên Cloudinary (menggunakan Cloud Name, API Key, API Secret, Folder do Odoo quản lý
     trong Photo Album › Configuration › Cloudinary), Odoo chỉ lưu URL và kích thước (width, height).
   - Ảnh lớn (> 8 MB hoặc > maxDim) tự động được thu nhỏ trước khi tải lên để không vượt giới hạn 10 MB của gói Cloudinary.
   - Video lớn (> 20 MB) tự động tải lên theo từng phần (Chunked Upload 20 MB).
   - Giữ tương thích ngược với các bản ghi cũ lưu trong Odoo filestore (/media/odoo/...). */
import { createVideoPoster } from "./videoPoster.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import {
  createHash,
  randomUUID,
  randomBytes,
  scryptSync,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";

const TTL = 30 * 1000;
const CLD_TTL = 60 * 1000;
const CLD_CHUNK = 20 * 1024 * 1024; // 20 MiB per chunk for large videos
const IMG_MAX_BYTES = 8 * 1024 * 1024;

/** Gom theo buổi một lần cho mỗi snapshot, giữ thứ tự Odoo trả về trong từng nhóm. */
function groupByEvent(rows) {
  const groups = new Map();
  for (const row of rows) {
    const id = row.event_id?.[0];
    if (id == null) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  return groups;
}

/* loại ảnh → model + các trường được phép đọc qua /media/odoo (tương thích ngược bản ghi cũ) */
export const KINDS = {
  event: {
    model: "sgt.album.event",
    fields: ["cover_image", "cover_image_900", "group_photo", "group_photo_900"],
  },
  item: { model: "sgt.album.event.item", fields: ["poster", "poster_900"] },
  media: { model: "sgt.album.media", fields: ["image", "image_800"] },
};
const pad = (n) => String(n).padStart(2, "0");
/** 8.5 → '08:30'; 0 / trống → '' */
const hhmm = (f) => (f ? pad(Math.floor(f)) + ":" + pad(Math.round((f % 1) * 60) % 60) : "");
/** '08:30' → 8.5 */
const toFloat = (s) => {
  const m = /^(\d\d):(\d\d)$/.exec(s || "");
  return m ? +m[1] + +m[2] / 60 : 0;
};
/** giờ UTC của Odoo 'YYYY-MM-DD HH:MM:SS' → giờ Việt Nam cùng dạng */
const vnTime = (s) =>
  s
    ? new Date(String(s).replace(" ", "T") + "Z").toLocaleString("sv-SE", {
        timeZone: "Asia/Ho_Chi_Minh",
      })
    : "";
const stamp = (s) =>
  String(s || "")
    .replace(/\D/g, "")
    .slice(0, 14) || "0";

/** Chèn transformation vào URL Cloudinary */
function cldTransform(url, tr, forceExt) {
  if (!url || !url.includes("/upload/")) return url || null;
  let out = tr ? url.replace("/upload/", `/upload/${tr}/`) : url;
  if (forceExt) out = out.replace(/\.[a-zA-Z0-9]+(\?.*)?$/, `.${forceExt}$1`);
  return out;
}

/** Đọc định dạng ảnh từ vài byte đầu */
function imgType(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b.readUInt32BE(0) === 0x89504e47) return "image/png";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP")
    return "image/webp";
  if (b.toString("latin1", 0, 3) === "GIF") return "image/gif";
  return null;
}

/** Trích số tuần từ tên hoặc slug nếu có ghi rõ "Tuần XX" / "tuan-XX" */
function extractWeek(name, slug, fallbackWeek) {
  const m = /(?:tuần|tuan)[\s\-_]*(\d{1,2})\b/i.exec((name || "") + " " + (slug || ""));
  const w = m ? +m[1] : 0;
  return (w >= 1 && w <= 53 ? w : fallbackWeek) || null;
}

export function odooAlbum({ odoo, cacheDir, dims, saveDims, sharp, log = () => {} }) {
  mkdirSync(cacheDir, { recursive: true });
  let snap = null,
    snapAt = 0,
    loading = null;
  let cldCfg = null,
    cldCfgAt = 0;
  let aiCfg = null,
    aiCfgAt = 0;

  /** Lấy cấu hình Cloudinary từ Odoo (cache 60s) */
  async function getCloudinaryConfig(fresh = false) {
    if (!fresh && cldCfg && Date.now() - cldCfgAt < CLD_TTL) return cldCfg;
    try {
      const cfg = await odoo.call("sgt.album.config", "get_cloudinary_config", []);
      if (cfg && cfg.enabled) {
        cldCfg = cfg;
        cldCfgAt = Date.now();
        return cfg;
      }
      throw new Error(
        "Chưa cấu hình Cloudinary trong Odoo (Photo Album › Configuration › Cloudinary).",
      );
    } catch (e) {
      if (/Chưa cấu hình Cloudinary/i.test(e.message)) throw e;
      log("[cloudinary] không đọc được cấu hình từ Odoo: " + e.message);
      throw new Error(
        "Chưa cấu hình Cloudinary trong Odoo. Vui lòng vào Photo Album › Configuration › Cloudinary để thiết lập.",
      );
    }
  }

  /** Ký tham số SHA-1 chuẩn Cloudinary */
  function signCloudinary(params, apiSecret) {
    const str = Object.keys(params)
      .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
      .sort()
      .map((k) => `${k}=${params[k]}`)
      .join("&");
    return createHash("sha1")
      .update(str + apiSecret, "utf8")
      .digest("hex");
  }

  /** Tải Buffer ảnh / video lên Cloudinary (tự nén ảnh lớn và cắt chunk 20 MB cho video lớn; giữ kênh trong suốt alpha cho sticker PNG) */
  async function uploadToCloudinary(
    buf,
    {
      filename = "file",
      resourceType = "image",
      subfolder = "",
      maxDim = 2560,
      preserveAlpha = false,
    } = {},
  ) {
    const cfg = await getCloudinaryConfig();
    let data = buf;

    if (resourceType === "image" && sharp) {
      try {
        const meta = await sharp(data).metadata();
        const needResize =
          (meta.width && meta.width > maxDim) || (meta.height && meta.height > maxDim);
        const tooHeavy = data.length > IMG_MAX_BYTES;
        const keepAlpha = preserveAlpha || subfolder === "stickers";
        if (needResize || tooHeavy) {
          const pipeline = sharp(data)
            .rotate()
            .resize({ width: maxDim, height: maxDim, fit: "inside", withoutEnlargement: true });
          data = await (
            keepAlpha
              ? pipeline.png({ compressionLevel: 8 })
              : pipeline.jpeg({ quality: tooHeavy ? 82 : 88, mozjpeg: true })
          ).toBuffer();
        }
      } catch (e) {
        /* giữ nguyên nếu sharp không đọc được */
      }
    }

    const folder = [cfg.folder, subfolder]
      .map((s) => String(s || "").replace(/^\/+|\/+$/g, ""))
      .filter(Boolean)
      .join("/");
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signCloudinary({ folder, timestamp }, cfg.api_secret);
    const endpoint = `https://api.cloudinary.com/v1_1/${cfg.cloud_name}/${resourceType}/upload`;
    const lowerName = String(filename || "").toLowerCase();
    const mime =
      resourceType === "video"
        ? lowerName.endsWith(".webm")
          ? "video/webm"
          : lowerName.endsWith(".mov")
            ? "video/quicktime"
            : lowerName.endsWith(".mkv")
              ? "video/x-matroska"
              : "video/mp4"
        : imgType(data) || "image/jpeg";

    const formatCldError = (status, rawMsg) => {
      const msg = String(rawMsg || `HTTP ${status}`);
      const m = /File size too large\.\s*Got\s*(\d+)\.\s*Maximum is\s*(\d+)/i.exec(msg);
      if (m) {
        const gotMb = (Number(m[1]) / (1024 * 1024)).toFixed(1);
        const maxMb = (Number(m[2]) / (1024 * 1024)).toFixed(0);
        return `Tệp vượt quá dung lượng tối đa của gói Cloudinary (${gotMb} MB / tối đa ${maxMb} MB). Vui lòng nén nhẹ hơn hoặc nâng cấp gói Cloudinary.`;
      }
      if (
        status === 401 ||
        status === 403 ||
        /Invalid Signature|Invalid api_key|Must supply api_key|unknown api_key/i.test(msg)
      ) {
        return `Xác thực Cloudinary thất bại (${msg}). Vui lòng kiểm tra lại API Key / API Secret trong Odoo (Photo Album › Configuration › Cloudinary).`;
      }
      if (status === 404 || /cloud_name is disabled|Unknown cloud_name/i.test(msg)) {
        return `Không tìm thấy Cloud Name trên Cloudinary (${msg}). Vui lòng kiểm tra lại Cloud Name trong cấu hình.`;
      }
      if (status === 420 || status === 429 || /Rate Limit|quota|plan limit/i.test(msg)) {
        return `Tài khoản Cloudinary đã chạm giới hạn băng thông / dung lượng hoặc tần suất gọi API (${msg}).`;
      }
      if (/Unsupported video format|Invalid image file|Invalid video file|corrupt/i.test(msg)) {
        return `Định dạng tệp không hợp lệ hoặc tệp bị hỏng (${msg}). Vui lòng kiểm tra lại tệp tin.`;
      }
      return `Lỗi tải lên Cloudinary (HTTP ${status}): ${msg}`;
    };

    const postChunk = async (chunkBuf, extraHeaders = {}) => {
      let lastErr;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const form = new FormData();
          form.append("api_key", cfg.api_key);
          form.append("timestamp", timestamp);
          if (folder) form.append("folder", folder);
          form.append("signature", signature);
          form.append("file", new Blob([chunkBuf], { type: mime }), filename);

          const r = await fetch(endpoint, {
            method: "POST",
            headers: extraHeaders,
            body: form,
            signal: AbortSignal.timeout(300000),
          });
          const json = await r.json().catch(() => ({}));
          if (!r.ok) {
            const rawMsg = (json.error && json.error.message) || `HTTP ${r.status}`;
            if ((r.status >= 500 || r.status === 429) && attempt < 3) {
              await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
              continue;
            }
            if (r.status === 401 || r.status === 403 || r.status === 404) cldCfg = null;
            throw new Error(formatCldError(r.status, rawMsg));
          }
          return json;
        } catch (err) {
          lastErr = err;
          if (
            /Tệp vượt quá|Xác thực Cloudinary|Không tìm thấy Cloud Name|Định dạng tệp|Lỗi tải lên Cloudinary/.test(
              err.message,
            )
          ) {
            throw err;
          }
          if (attempt < 3) {
            await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
          }
        }
      }
      throw new Error(
        `Không thể kết nối tới máy chủ Cloudinary sau 3 lần thử (${lastErr ? lastErr.message : "Lỗi mạng"}). Vui lòng kiểm tra kết nối mạng và thử lại.`,
      );
    };

    let res;
    if (data.length <= CLD_CHUNK) {
      res = await postChunk(data);
    } else {
      const uploadId = randomUUID().replace(/-/g, "");
      const total = data.length;
      for (let offset = 0; offset < total; offset += CLD_CHUNK) {
        const slice = data.subarray(offset, Math.min(total, offset + CLD_CHUNK));
        const end = offset + slice.length - 1;
        res = await postChunk(slice, {
          "X-Unique-Upload-Id": uploadId,
          "Content-Range": `bytes ${offset}-${end}/${total}`,
        });
      }
    }

    return {
      url: res.secure_url || res.url,
      public_id: res.public_id,
      width: Number(res.width) || 0,
      height: Number(res.height) || 0,
    };
  }

  /** Xoá một tài nguyên trên Cloudinary theo public_id (dùng khi xoá filter chứa sticker PNG) */
  async function destroyFromCloudinary(publicId, resourceType = "image") {
    if (!publicId) return false;
    try {
      const cfg = await getCloudinaryConfig();
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = signCloudinary({ public_id: publicId, timestamp }, cfg.api_secret);
      const form = new FormData();
      form.append("api_key", cfg.api_key);
      form.append("public_id", publicId);
      form.append("timestamp", timestamp);
      form.append("signature", signature);
      const r = await fetch(
        `https://api.cloudinary.com/v1_1/${cfg.cloud_name}/${resourceType}/destroy`,
        {
          method: "POST",
          body: form,
          signal: AbortSignal.timeout(30000),
        },
      );
      const json = await r.json().catch(() => ({}));
      return json.result === "ok";
    } catch (e) {
      log("[cloudinary] lỗi xoá asset " + publicId + ": " + e.message);
      return false;
    }
  }

  /* ---------- ảnh nhanh của toàn bộ album (không kèm dữ liệu ảnh) ---------- */
  async function load() {
    const ctx = { bin_size: true, active_test: true };
    const eventFieldsNew = [
      "name",
      "slug",
      "date_start",
      "date_end",
      "time_start",
      "time_end",
      "week",
      "hall_ids",
      "organizer",
      "description",
      "item_ids",
      "photo_count",
      "video_count",
      "cover_url",
      "cover_thumb_url",
      "cover_width",
      "cover_height",
      "group_photo_url",
      "group_photo_thumb_url",
      "group_photo_width",
      "group_photo_height",
      "cover_image",
      "group_photo",
      "write_date",
      "create_date",
    ];
    const eventFieldsLegacy = [
      "name",
      "slug",
      "date_start",
      "date_end",
      "time_start",
      "time_end",
      "week",
      "hall_ids",
      "organizer",
      "description",
      "item_ids",
      "photo_count",
      "video_count",
      "cover_image",
      "group_photo",
      "write_date",
      "create_date",
    ];

    let halls,
      events,
      hasCloudinaryFields = true;
    try {
      [halls, events] = await Promise.all([
        odoo.call("sgt.album.hall", "search_read", [[]], {
          fields: ["name", "sequence"],
          order: "sequence, name",
        }),
        odoo.call("sgt.album.event", "search_read", [[]], {
          fields: eventFieldsNew,
          order: "date_start desc, id desc",
          context: ctx,
        }),
      ]);
    } catch (e) {
      hasCloudinaryFields = false;
      [halls, events] = await Promise.all([
        odoo.call("sgt.album.hall", "search_read", [[]], {
          fields: ["name", "sequence"],
          order: "sequence, name",
        }),
        odoo.call("sgt.album.event", "search_read", [[]], {
          fields: eventFieldsLegacy,
          order: "date_start desc, id desc",
          context: ctx,
        }),
      ]);
    }

    events = events.filter(
      (e) =>
        e.slug !== "sgt-ar-filters-store" &&
        e.slug !== "__sgt_ar_filters_store__" &&
        e.slug !== "sgt-reels-feed-store" &&
        e.slug !== "sgt-personal-gallery-store" &&
        e.slug !== "sgt-ai-config-store",
    );
    const ids = events.map((e) => e.id);
    const itemFields = hasCloudinaryFields
      ? [
          "event_id",
          "sequence",
          "name",
          "hall_ids",
          "organizer",
          "description",
          "poster_url",
          "poster_thumb_url",
          "poster_width",
          "poster_height",
          "poster",
          "write_date",
        ]
      : [
          "event_id",
          "sequence",
          "name",
          "hall_ids",
          "organizer",
          "description",
          "poster",
          "write_date",
        ];
    const mediaFields = hasCloudinaryFields
      ? [
          "event_id",
          "media_type",
          "person",
          "department",
          "caption",
          "taken_at",
          "video_filename",
          "video_file",
          "uploaded_by",
          "image",
          "cloudinary_url",
          "cloudinary_thumb_url",
          "width",
          "height",
          "write_date",
        ]
      : [
          "event_id",
          "media_type",
          "person",
          "department",
          "caption",
          "taken_at",
          "video_filename",
          "video_file",
          "uploaded_by",
          "image",
          "write_date",
        ];

    const [items, media] = ids.length
      ? await Promise.all([
          odoo.call("sgt.album.event.item", "search_read", [[["event_id", "in", ids]]], {
            fields: itemFields,
            order: "sequence, id",
            context: ctx,
          }),
          odoo.call("sgt.album.media", "search_read", [[["event_id", "in", ids]]], {
            fields: mediaFields,
            order: "taken_at desc, id desc",
            context: ctx,
          }),
        ])
      : [[], []];
    const hallName = new Map(halls.map((h) => [h.id, h.name]));
    return {
      halls,
      hallName,
      events,
      items,
      media,
      itemsByEvent: groupByEvent(items),
      mediaByEvent: groupByEvent(media),
      at: Date.now(),
    };
  }

  /** Ảnh nhanh hiện tại; fresh = bắt buộc làm mới (sau khi ghi) */
  async function get(fresh) {
    const stale = !snap || Date.now() - snapAt > TTL;
    if (fresh || !snap || stale) {
      if (!loading) {
        loading = load()
          .then((s) => {
            snap = s;
            snapAt = Date.now();
            prefetch(s);
            return s;
          })
          .finally(() => {
            loading = null;
          });
      }
      if (fresh || !snap) return loading;
      loading.catch((e) => log("[odoo] làm mới album lỗi: " + e.message));
    }
    return snap;
  }

  /* ---------- đường dẫn ảnh + kích thước đã biết ---------- */
  const imgUrl = (kind, id, field, v) => `/media/odoo/${kind}/${id}/${field}?v=${stamp(v)}`;
  const dimKey = (kind, id, field) => kind + "-" + id + "-" + field.replace(/_\d+$/, "");
  const dimOf = (kind, id, field) => dims[dimKey(kind, id, field)] || null;
  const ratio = (d) => (d && d[0] && d[1] ? Math.round((d[0] / d[1]) * 1e4) / 1e4 : null);

  function itemOut(s, it) {
    const d =
      it.poster_width && it.poster_height
        ? [it.poster_width, it.poster_height]
        : dimOf("item", it.id, "poster");
    const cover =
      it.poster_thumb_url ||
      (it.poster_url
        ? cldTransform(it.poster_url, "c_limit,w_900,h_900,f_auto,q_auto")
        : it.poster
          ? imgUrl("item", it.id, "poster_900", it.write_date)
          : null);
    const banner =
      it.poster_url || (it.poster ? imgUrl("item", it.id, "poster", it.write_date) : null);
    return {
      id: "i" + it.id,
      name: it.name,
      halls: it.hall_ids.map((h) => s.hallName.get(h)).filter(Boolean),
      organizer: it.organizer || "",
      desc: it.description || "",
      cover,
      banner,
      ratio: ratio(d),
    };
  }

  function photoOut(m) {
    const vid = m.media_type === "video";
    const d = vid
      ? m.width && m.height
        ? [m.width, m.height]
        : null
      : m.width && m.height
        ? [m.width, m.height]
        : dimOf("media", m.id, "image");
    const rawCldUrl = m.cloudinary_url || null;
    /* Chuẩn hoá định dạng phát video (.webm quay trực tiếp trên web Chrome/Android, hoặc .mov/.mkv/.avi... → .mp4 H.264/AAC)
       để mọi trình duyệt (đặc biệt Safari trên iPhone/iPad) đều phát mượt và hiển thị đúng tổng thời lượng video */
    const vidPlayUrl =
      vid && rawCldUrl && /\.(webm|mov|mkv|avi|3gp|m4v|wmv|flv)(\?.*)?$/i.test(rawCldUrl)
        ? cldTransform(rawCldUrl, "f_mp4,vc_auto,q_auto", "mp4")
        : rawCldUrl;
    const src = vid
      ? vidPlayUrl || `/media/odoo/video/${m.id}?v=${stamp(m.write_date)}`
      : rawCldUrl || imgUrl("media", m.id, "image", m.write_date);
    const thumb = vid
      ? rawCldUrl
        ? cldTransform(rawCldUrl, "so_0,c_limit,w_800,h_800,f_jpg,q_auto", "jpg")
        : `/media/odoo/video/${m.id}/poster?v=${stamp(m.write_date)}`
      : m.cloudinary_thumb_url ||
        (rawCldUrl
          ? cldTransform(rawCldUrl, "c_limit,w_800,h_800,f_auto,q_auto")
          : imgUrl("media", m.id, "image_800", m.write_date));
    const uploaderId = Array.isArray(m.uploaded_by) ? m.uploaded_by[0] : m.uploaded_by || null;
    const uploaderName = Array.isArray(m.uploaded_by)
      ? m.uploaded_by[1]
      : typeof m.uploaded_by === "string"
        ? m.uploaded_by
        : "";
    return {
      id: String(m.id),
      type: vid ? "video" : "photo",
      src,
      thumb,
      w: d ? d[0] : null,
      h: d ? d[1] : null,
      name: m.person || uploaderName || "",
      uploaderId,
      uploaderName,
      dept: m.department || "",
      caption: m.caption || "",
      created: vnTime(m.taken_at),
    };
  }

  function eventOut(s, e) {
    const its = (s.itemsByEvent.get(e.id) || []).map((it) => itemOut(s, it));
    const ph = s.mediaByEvent.get(e.id) || [];
    const names = [
      ...new Set(
        ph.map((m) => m.person || (m.uploaded_by ? m.uploaded_by[1] : "")).filter(Boolean),
      ),
    ];
    const halls = [
      ...new Set([
        ...e.hall_ids.map((h) => s.hallName.get(h)).filter(Boolean),
        ...its.flatMap((it) => it.halls),
      ]),
    ];
    const lastPic = ph.find((m) => m.media_type === "photo");

    const hasGroup = !!(e.group_photo_url || e.group_photo);
    const gDim =
      e.group_photo_width && e.group_photo_height
        ? [e.group_photo_width, e.group_photo_height]
        : e.group_photo
          ? dimOf("event", e.id, "group_photo")
          : null;
    const group = hasGroup
      ? {
          src: e.group_photo_url || imgUrl("event", e.id, "group_photo", e.write_date),
          thumb:
            e.group_photo_thumb_url ||
            (e.group_photo_url
              ? cldTransform(e.group_photo_url, "c_limit,w_900,h_900,f_auto,q_auto")
              : imgUrl("event", e.id, "group_photo_900", e.write_date)),
          w: gDim ? gDim[0] : null,
          h: gDim ? gDim[1] : null,
          created: vnTime(e.write_date),
        }
      : null;

    const first = its.find((it) => it.cover);
    const hasCover = !!(e.cover_url || e.cover_image);
    const cDim =
      e.cover_width && e.cover_height
        ? [e.cover_width, e.cover_height]
        : e.cover_image
          ? dimOf("event", e.id, "cover_image")
          : null;
    const coverThumb =
      e.cover_thumb_url ||
      (e.cover_url
        ? cldTransform(e.cover_url, "c_limit,w_900,h_900,f_auto,q_auto")
        : e.cover_image
          ? imgUrl("event", e.id, "cover_image_900", e.write_date)
          : null);
    const coverFull =
      e.cover_url || (e.cover_image ? imgUrl("event", e.id, "cover_image", e.write_date) : null);
    const lastPicThumb = lastPic
      ? lastPic.cloudinary_thumb_url ||
        (lastPic.cloudinary_url
          ? cldTransform(lastPic.cloudinary_url, "c_limit,w_800,h_800,f_auto,q_auto")
          : imgUrl("media", lastPic.id, "image_800", lastPic.write_date))
      : null;

    return {
      id: e.slug,
      odooId: e.id,
      name: e.name,
      start: e.date_start || "",
      end: e.date_end && e.date_end !== e.date_start ? e.date_end : "",
      time: hhmm(e.time_start),
      timeEnd: hhmm(e.time_end),
      hall: halls.join(", "),
      halls,
      items: its,
      organizer:
        e.organizer || [...new Set(its.map((it) => it.organizer).filter(Boolean))].join(", "),
      desc: e.description || (its.length === 1 ? its[0].desc : ""),
      week: extractWeek(e.name, e.slug, e.week),
      photos: e.photo_count,
      videos: e.video_count,
      people: names.length,
      names,
      group,
      /* ảnh bìa: ảnh bìa buổi → ảnh bìa sự kiện đầu tiên → ảnh tập thể → ảnh mới nhất; banner = bản lớn */
      cover: hasCover ? coverThumb : first ? first.cover : group ? group.thumb : lastPicThumb,
      banner: hasCover ? coverFull : first ? first.banner : null,
      coverRatio: hasCover ? ratio(cDim) : first ? first.ratio : null,
    };
  }
  const findEvent = (s, slug) => s.events.find((e) => e.slug === slug);

  /* ---------- ảnh cũ lưu trong Odoo: lấy một lần, lưu đĩa ---------- */
  const inflight = new Map();
  function image(kind, id, field, v) {
    const K = KINDS[kind];
    if (!K || !K.fields.includes(field) || !(id > 0)) return Promise.resolve(null);
    const base = `${kind}-${id}-${field}-${stamp(v)}`;
    for (const ext of ["jpg", "png", "webp", "gif"]) {
      const f = join(cacheDir, base + "." + ext);
      if (existsSync(f))
        return Promise.resolve({ file: f, type: ext === "jpg" ? "image/jpeg" : "image/" + ext });
    }
    if (inflight.has(base)) return inflight.get(base);
    const p = (async () => {
      const [r] = await odoo.call(K.model, "read", [[id], [field]]);
      if (!r || !r[field]) return null;
      const buf = Buffer.from(r[field], "base64"),
        type = imgType(buf);
      if (!type) return null;
      const ext = type === "image/jpeg" ? "jpg" : type.slice(6),
        f = join(cacheDir, base + "." + ext);
      writeFileSync(f + ".tmp", buf);
      renameSync(f + ".tmp", f);
      if (sharp) {
        try {
          const m = await sharp(buf).metadata(),
            k = dimKey(kind, id, field);
          const cur = dims[k],
            full = !/_\d+$/.test(field);
          if (
            m.width &&
            m.height &&
            (full || !cur || Math.abs(cur[0] / cur[1] - m.width / m.height) > 0.002)
          ) {
            dims[k] = [m.width, m.height];
            saveDims();
          }
        } catch (e) {
          /* bỏ qua */
        }
      }
      return { file: f, type };
    })().finally(() => inflight.delete(base));
    inflight.set(base, p);
    return p;
  }

  /* đo trước ảnh cũ trong Odoo (bản ghi Cloudinary đã có sẵn width / height nên không cần tải) */
  let prefetching = false;
  async function prefetch(s) {
    if (prefetching) return;
    prefetching = true;
    try {
      const jobs = [];
      for (const e of s.events) {
        if (e.cover_image && !e.cover_url && !dimOf("event", e.id, "cover_image"))
          jobs.push(["event", e.id, "cover_image_900", e.write_date]);
        if (e.group_photo && !e.group_photo_url && !dimOf("event", e.id, "group_photo"))
          jobs.push(["event", e.id, "group_photo_900", e.write_date]);
      }
      for (const it of s.items)
        if (it.poster && !it.poster_url && !dimOf("item", it.id, "poster"))
          jobs.push(["item", it.id, "poster_900", it.write_date]);
      for (const j of jobs) await image(...j).catch(() => null);
    } finally {
      prefetching = false;
    }
  }

  /* Limit legacy decoding to one job, share concurrent requests, cache by actual revision. */
  const posters = new Map();
  let posterQueue = Promise.resolve();
  async function videoPoster(id) {
    const s = await get();
    const m = s.media.find((x) => x.id === id && x.media_type === "video");
    if (!m || m.cloudinary_url) return null;
    const file = join(cacheDir, `video-${id}-poster-${stamp(m.write_date)}.jpg`);
    if (existsSync(file)) return file;
    if (!posters.has(file)) {
      const job = posterQueue.then(() => createVideoPoster({ odoo, id, file })).then(() => file);
      posterQueue = job.catch(() => {});
      posters.set(file, job);
      job.finally(() => posters.delete(file)).catch(() => {});
    }
    return posters.get(file);
  }

  /* ---------- video cũ trong Odoo: chuyển tiếp (hoặc redirect nếu có cloudinary_url) ---------- */
  async function video(req, res, id) {
    const s = await get();
    const m = s.media.find((x) => x.id === id && x.media_type === "video");
    if (!m) return false;
    if (m.cloudinary_url) {
      res.redirect(302, m.cloudinary_url);
      return true;
    }
    const ac = new AbortController();
    res.on("close", () => ac.abort());
    const headers = {};
    if (req.headers.range) headers.Range = req.headers.range;
    const r = await odoo.raw(`/web/content/sgt.album.media/${id}/video_file`, headers, ac.signal);
    if (!r.ok && r.status !== 206) {
      try {
        await r.body?.cancel();
      } catch (e) {
        /* bỏ qua */
      }
      return false;
    }
    res.status(r.status);
    for (const h of [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
      "last-modified",
      "etag",
    ]) {
      const v = r.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    if (!r.headers.get("accept-ranges")) res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!r.body) {
      res.end();
      return true;
    }
    Readable.fromWeb(r.body)
      .on("error", () => res.destroy())
      .pipe(res);
    return true;
  }

  /** Toàn bộ dữ liệu một video (để đóng gói .zip) */
  async function videoData(id) {
    const s = await get();
    const m = s.media.find((x) => x.id === id);
    if (m && m.cloudinary_url) {
      const r = await fetch(m.cloudinary_url);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return Buffer.from(await r.arrayBuffer());
    }
    const r = await odoo.raw(`/web/content/sgt.album.media/${id}/video_file`);
    if (!r.ok) throw new Error("HTTP " + r.status);
    return Buffer.from(await r.arrayBuffer());
  }

  /* ---------- ghi (tải thẳng lên Cloudinary rồi lưu URL vào Odoo) ---------- */
  async function hallIds(names) {
    const s = await get();
    const out = [];
    for (const n of names || []) {
      const h = s.halls.find((x) => x.name.toLowerCase() === String(n).toLowerCase());
      out.push(h ? h.id : await odoo.call("sgt.album.hall", "create", [{ name: n }]));
    }
    return out;
  }

  async function createEvent({ name, start, end, time, timeEnd, halls, organizer, desc, items }) {
    const vals = {
      name,
      date_start: start,
      date_end: end || false,
      time_start: time ? toFloat(time) : 8,
      time_end: timeEnd ? toFloat(timeEnd) : 0,
      hall_ids: [[6, 0, await hallIds(halls)]],
      organizer: organizer || false,
      description: desc || false,
      item_ids: [],
    };
    for (const it of items || []) {
      vals.item_ids.push([
        0,
        0,
        {
          name: it.name,
          hall_ids: [[6, 0, await hallIds(it.halls)]],
          organizer: it.organizer || false,
          description: it.desc || false,
        },
      ]);
    }
    const id = await odoo.call("sgt.album.event", "create", [vals]);
    const s = await get(true);
    return eventOut(
      s,
      s.events.find((e) => e.id === id),
    );
  }

  /** Ảnh bìa của buổi (itemId trống) hoặc của một sự kiện trong buổi → tải lên Cloudinary rồi lưu URL */
  async function setCover(e, itemId, buf) {
    if (itemId) {
      const info = await uploadToCloudinary(buf, {
        filename: `poster-${itemId}.jpg`,
        resourceType: "image",
        subfolder: "posters",
        maxDim: 2400,
      });
      await odoo.call(
        "sgt.album.event.item",
        "write",
        [
          [itemId],
          {
            poster_url: info.url,
            poster_public_id: info.public_id,
            poster_width: info.width,
            poster_height: info.height,
            poster: false,
          },
        ],
        { context: { skip_cloudinary_intercept: true } },
        60000,
      );
    } else {
      const info = await uploadToCloudinary(buf, {
        filename: `cover-${e.slug || e.id}.jpg`,
        resourceType: "image",
        subfolder: "covers",
        maxDim: 2400,
      });
      await odoo.call(
        "sgt.album.event",
        "write",
        [
          [e.id],
          {
            cover_url: info.url,
            cover_public_id: info.public_id,
            cover_width: info.width,
            cover_height: info.height,
            cover_image: false,
          },
        ],
        { context: { skip_cloudinary_intercept: true } },
        60000,
      );
    }
    const s = await get(true);
    return eventOut(
      s,
      s.events.find((x) => x.id === e.id),
    );
  }

  /** Thêm một ảnh / video vào buổi; tải lên Cloudinary trước rồi ghi URL vào Odoo */
  async function addMedia(
    e,
    { type, buf, filename, person, department, caption, uploaderId, takenAt, w = 0, h = 0 },
  ) {
    const rtype = type === "video" ? "video" : "image";
    const fname = filename || (type === "video" ? "video.mp4" : "photo.jpg");
    const info = await uploadToCloudinary(buf, {
      filename: fname,
      resourceType: rtype,
      subfolder: e.slug || String(e.id),
      maxDim: 2560,
    });
    const vals = {
      event_id: e.id,
      media_type: type,
      person: person || false,
      department: department || false,
      caption: caption || false,
      taken_at: takenAt || new Date().toISOString().slice(0, 19).replace("T", " "),
      cloudinary_url: info.url,
      cloudinary_public_id: info.public_id,
      width: info.width || w || 0,
      height: info.height || h || 0,
    };
    if (uploaderId) vals.uploaded_by = uploaderId;
    if (type === "video") vals.video_filename = fname;
    const id = await odoo.call(
      "sgt.album.media",
      "create",
      [vals],
      { context: { skip_cloudinary_intercept: true } },
      60000,
    );
    const s = await get(true);
    const m = s.media.find((x) => x.id === id);
    return m ? photoOut(m) : { id: String(id), src: info.url };
  }

  async function removeMedia(id) {
    await odoo.call("sgt.album.media", "unlink", [[id]]);
    await get(true);
  }
  async function removeEvent(e) {
    await odoo.call("sgt.album.event", "unlink", [[e.id]]);
    await get(true);
  }

  /* ---------- Quản lý AR Filter / Hiệu ứng lưu trong Odoo & Sticker PNG trên Cloudinary ---------- */
  const FILTER_STORE_SLUG = "sgt-ar-filters-store";
  let filtersCache = null,
    filtersAt = 0;

  /** Tải một ảnh sticker PNG/WebP lên Cloudinary (giữ nền trong suốt) */
  async function uploadSticker(buf, filename = "sticker.png") {
    return uploadToCloudinary(buf, {
      filename,
      resourceType: "image",
      subfolder: "stickers",
      maxDim: 512,
      preserveAlpha: true,
    });
  }

  /** Đảm bảo mọi sticker có ảnh data:image/... trong bộ lọc đều được đẩy lên Cloudinary */
  async function uploadFilterStickersToCloudinary(stickers) {
    if (!Array.isArray(stickers)) return [];
    const out = [];
    for (const rawStk of stickers) {
      if (!rawStk || typeof rawStk !== "object") continue;
      const stk = { ...rawStk };
      const u = String(stk.url || stk.src || "");
      if (u.startsWith("data:image/")) {
        const comma = u.indexOf(",");
        if (comma > 0) {
          const header = u.slice(0, comma).toLowerCase();
          const b64 = u.slice(comma + 1);
          const ext = header.includes("webp") ? "webp" : "png";
          const buf = Buffer.from(b64, "base64");
          const fname = `${stk.id || "stk-" + Date.now()}.${ext}`;
          const info = await uploadSticker(buf, fname);
          stk.url = info.url;
          if (stk.src) stk.src = info.url;
          stk.public_id = info.public_id;
          stk.width = info.width;
          stk.height = info.height;
        }
      }
      out.push(stk);
    }
    return out;
  }

  /** Đảm bảo có bản ghi cha chứa danh sách AR Filters trong Odoo và đọc từng dòng AR Filter từ sgt.album.event.item */
  async function ensureFilterStoreEvent() {
    const rows = await odoo.call(
      "sgt.album.event",
      "search_read",
      [[["slug", "=", FILTER_STORE_SLUG]]],
      {
        fields: ["id", "name", "active", "description"],
        limit: 1,
        context: { active_test: false },
      },
    );
    if (rows.length) {
      const storeId = rows[0].id;
      const storeTitle = "✨ Kho Hiệu Ứng & AR Filters (Filter Studio)";
      /* Tự động di chuyển dữ liệu JSON cũ trong description (nếu có) sang từng dòng bản ghi riêng biệt */
      if (rows[0].description && rows[0].description.trim().startsWith("[")) {
        try {
          const oldList = JSON.parse(rows[0].description);
          if (Array.isArray(oldList) && oldList.length) {
            for (const f of oldList) {
              const firstImgStk = (f.stickers || []).find(
                (s) => s && (s.url || s.src) && String(s.url || s.src).startsWith("http"),
              );
              await odoo.call(
                "sgt.album.event.item",
                "create",
                [
                  {
                    event_id: storeId,
                    name: `${f.icon || "✨"} ${f.name || "Bộ lọc SGT"}`,
                    organizer: f.id || "filter_" + Date.now().toString(36),
                    description: JSON.stringify(f, null, 2),
                    poster_url: firstImgStk ? firstImgStk.url || firstImgStk.src : false,
                    poster_public_id: firstImgStk ? firstImgStk.public_id || false : false,
                  },
                ],
                { context: { skip_cloudinary_intercept: true } },
              );
            }
          }
        } catch (e) {
          /* bỏ qua */
        }
      }
      if (!rows[0].active || rows[0].name !== storeTitle) {
        await odoo.call(
          "sgt.album.event",
          "write",
          [
            [storeId],
            {
              name: storeTitle,
              organizer: "Filter Studio (/filter)",
              description:
                "Danh sách các AR Filter & Hiệu ứng đã upload từ trang /filter (mỗi dòng bên dưới là 1 bộ lọc).",
              active: true,
            },
          ],
          { context: { active_test: false } },
        );
      }
      return storeId;
    }
    return odoo.call(
      "sgt.album.event",
      "create",
      [
        {
          name: "✨ Kho Hiệu Ứng & AR Filters (Filter Studio)",
          slug: FILTER_STORE_SLUG,
          organizer: "Filter Studio (/filter)",
          description:
            "Danh sách các AR Filter & Hiệu ứng đã upload từ trang /filter (mỗi dòng bên dưới là 1 bộ lọc).",
          date_start: new Date().toISOString().slice(0, 10),
          active: true,
        },
      ],
      { context: { active_test: false } },
    );
  }

  async function readFilterItemsFromOdoo() {
    const storeId = await ensureFilterStoreEvent();
    const items = await odoo.call(
      "sgt.album.event.item",
      "search_read",
      [[["event_id", "=", storeId]]],
      {
        fields: [
          "id",
          "name",
          "organizer",
          "description",
          "poster_url",
          "poster_public_id",
          "write_date",
          "create_date",
        ],
        order: "sequence, id desc",
        context: { active_test: false },
      },
    );
    return items.map((it) => {
      let cfg = {};
      try {
        cfg = JSON.parse(it.description || "{}");
      } catch (e) {
        /* bỏ qua */
      }
      const rawTitle = String(it.name || cfg.name || "Bộ lọc SGT").trim();
      return {
        ...cfg,
        id: it.organizer || cfg.id || "filter_" + it.id,
        odooId: it.id,
        name: cfg.name || rawTitle.replace(/^[^\w\p{L}]+\s*/u, "") || rawTitle,
        icon: cfg.icon || "✨",
        status: "odoo",
        updatedAt: it.write_date || it.create_date || cfg.updatedAt,
      };
    });
  }

  /** Lấy danh sách toàn bộ AR Filter từ Odoo */
  async function getFilters(fresh = false) {
    if (!fresh && filtersCache && Date.now() - filtersAt < 1500) return filtersCache;
    const list = await readFilterItemsFromOdoo();
    filtersCache = list;
    filtersAt = Date.now();
    return list;
  }

  /** Lưu hoặc cập nhật một AR Filter vào Odoo (tự động đẩy các sticker PNG lên Cloudinary) */
  async function saveFilter(rawFilter, user = null) {
    const code = String(rawFilter.id || "filter_" + Date.now().toString(36))
      .trim()
      .slice(0, 80);
    const name =
      String(rawFilter.name || "Bộ lọc SGT")
        .trim()
        .slice(0, 120) || "Bộ lọc SGT";
    const icon =
      String(rawFilter.icon || "✨")
        .trim()
        .slice(0, 32) || "✨";
    const author =
      (user && user.name) ||
      String(rawFilter.author || "")
        .trim()
        .slice(0, 80) ||
      "Saigon Trade";

    const uploadedStickers = await uploadFilterStickersToCloudinary(rawFilter.stickers || []);
    const cleanFilter = {
      id: code,
      name,
      icon,
      author,
      stickers: uploadedStickers,
      beauty: rawFilter.beauty || {},
      look: rawFilter.look || {},
      color: rawFilter.color || {},
      status: "odoo",
      updatedAt: new Date().toISOString(),
    };
    const configJson = JSON.stringify(cleanFilter, null, 2);
    const firstImgStk = uploadedStickers.find(
      (s) => s && (s.url || s.src) && String(s.url || s.src).startsWith("http"),
    );

    const storeId = await ensureFilterStoreEvent();
    const existingItems = await odoo.call(
      "sgt.album.event.item",
      "search_read",
      [
        [
          ["event_id", "=", storeId],
          ["organizer", "=", code],
        ],
      ],
      {
        fields: ["id"],
        limit: 1,
        context: { active_test: false },
      },
    );
    const itemVals = {
      event_id: storeId,
      name: `${icon} ${name}`,
      organizer: code,
      description: configJson,
      poster_url: firstImgStk ? firstImgStk.url || firstImgStk.src : false,
      poster_public_id: firstImgStk ? firstImgStk.public_id || false : false,
    };
    if (existingItems.length) {
      await odoo.call("sgt.album.event.item", "write", [[existingItems[0].id], itemVals], {
        context: { skip_cloudinary_intercept: true },
      });
      cleanFilter.odooId = existingItems[0].id;
    } else {
      const newId = await odoo.call("sgt.album.event.item", "create", [itemVals], {
        context: { skip_cloudinary_intercept: true },
      });
      cleanFilter.odooId = newId;
    }

    filtersCache = null;
    return cleanFilter;
  }

  /** Xoá một AR Filter khỏi Odoo và xoá các sticker PNG tương ứng trên Cloudinary */
  async function deleteFilter(code) {
    const cleanCode = String(code || "").trim();
    if (!cleanCode) return false;
    const publicIds = new Set();

    const storeId = await ensureFilterStoreEvent();
    const existing = await odoo.call(
      "sgt.album.event.item",
      "search_read",
      [
        [
          ["event_id", "=", storeId],
          ["organizer", "=", cleanCode],
        ],
      ],
      {
        fields: ["id", "description", "poster_public_id"],
        context: { active_test: false },
      },
    );
    for (const r of existing) {
      if (r.poster_public_id) publicIds.add(r.poster_public_id);
      try {
        const cfg = JSON.parse(r.description || "{}");
        for (const stk of cfg.stickers || []) {
          if (stk && stk.public_id) publicIds.add(stk.public_id);
        }
      } catch (e) {
        /* bỏ qua */
      }
    }
    if (existing.length) {
      await odoo.call("sgt.album.event.item", "unlink", [existing.map((r) => r.id)]);
    }

    for (const pid of publicIds) {
      await destroyFromCloudinary(pid, "image");
    }
    filtersCache = null;
    return true;
  }

  /* ---------- Quản lý Bảng tin Reel & Khoảnh khắc lưu trong Odoo ---------- */
  const REELS_STORE_SLUG = "sgt-reels-feed-store";
  let reelsCache = null,
    reelsAt = 0;

  async function ensureReelsStoreEvent() {
    const rows = await odoo.call(
      "sgt.album.event",
      "search_read",
      [[["slug", "=", REELS_STORE_SLUG]]],
      {
        fields: ["id", "name", "active", "description"],
        limit: 1,
        context: { active_test: false },
      },
    );
    const storeTitle = "🎬 Bảng tin Reel & Khoảnh khắc (Reels Feed)";
    if (rows.length) {
      const storeId = rows[0].id;
      if (!rows[0].active || rows[0].name !== storeTitle) {
        await odoo.call(
          "sgt.album.event",
          "write",
          [
            [storeId],
            {
              name: storeTitle,
              organizer: "Saigon Trade Reels",
              description:
                "Kho lưu trữ các bài đăng Reel & Khoảnh khắc từ người dùng (mỗi dòng bên dưới là 1 bài đăng).",
              active: true,
            },
          ],
          { context: { active_test: false } },
        );
      }
      return storeId;
    }
    return odoo.call(
      "sgt.album.event",
      "create",
      [
        {
          name: storeTitle,
          slug: REELS_STORE_SLUG,
          organizer: "Saigon Trade Reels",
          description:
            "Kho lưu trữ các bài đăng Reel & Khoảnh khắc từ người dùng (mỗi dòng bên dưới là 1 bài đăng).",
          date_start: new Date().toISOString().slice(0, 10),
          active: true,
        },
      ],
      { context: { active_test: false } },
    );
  }

  async function readReelItemsFromOdoo() {
    const storeId = await ensureReelsStoreEvent();
    const items = await odoo.call(
      "sgt.album.event.item",
      "search_read",
      [[["event_id", "=", storeId]]],
      {
        fields: [
          "id",
          "name",
          "organizer",
          "description",
          "poster_url",
          "poster_thumb_url",
          "write_date",
          "create_date",
        ],
        order: "id desc",
        context: { active_test: false },
      },
    );
    return items.map((it) => {
      let cfg = {};
      try {
        cfg = JSON.parse(it.description || "{}");
      } catch (e) {}
      const rawTitle = String(it.name || cfg.caption || "Bài viết Reel").trim();
      return {
        ...cfg,
        id: it.organizer || cfg.id || "reel_" + it.id,
        odooId: it.id,
        author: cfg.author || {
          name: rawTitle.replace(/^🎬\s*\[(.*?)\]\s*/, "$1") || "Thành viên Saigon Trade",
          login: "",
        },
        caption: cfg.caption || rawTitle.replace(/^🎬\s*\[.*?\]\s*/, "") || "",
        photos:
          cfg.photos ||
          (it.poster_url
            ? [
                {
                  id: "p_" + it.id,
                  src: it.poster_url,
                  thumb: it.poster_thumb_url || it.poster_url,
                  type: "photo",
                },
              ]
            : []),
        likes: Array.isArray(cfg.likes) ? cfg.likes : [],
        comments: Array.isArray(cfg.comments) ? cfg.comments : [],
        createdAt: it.create_date || cfg.createdAt || new Date().toISOString(),
        updatedAt: it.write_date || cfg.updatedAt || new Date().toISOString(),
      };
    });
  }

  async function getReels(fresh = false) {
    if (!fresh && reelsCache && Date.now() - reelsAt < 2000) return reelsCache;
    try {
      const list = await readReelItemsFromOdoo();
      reelsCache = list;
      reelsAt = Date.now();
      return list;
    } catch (err) {
      console.warn("[reels] Chưa đọc được Reels từ Odoo, dùng cache:", err.message);
      return reelsCache || [];
    }
  }

  async function saveReel(rawReel, user = null) {
    const code = String(
      rawReel.id || "reel_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    )
      .trim()
      .slice(0, 80);
    const authorName = (user && user.name) || rawReel.author?.name || "Thành viên Saigon Trade";
    const authorLogin = (user && user.login) || rawReel.author?.login || "";
    const authorUid = (user && user.uid) || rawReel.author?.uid || null;
    const caption = String(rawReel.caption || "").trim();

    const cleanReel = {
      id: code,
      author: {
        uid: authorUid,
        name: authorName,
        login: authorLogin,
      },
      caption,
      photos: Array.isArray(rawReel.photos) ? rawReel.photos : [],
      likes: Array.isArray(rawReel.likes) ? rawReel.likes : [],
      comments: Array.isArray(rawReel.comments) ? rawReel.comments : [],
      createdAt: rawReel.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const configJson = JSON.stringify(cleanReel, null, 2);
    const firstPhoto = cleanReel.photos[0] || null;

    const storeId = await ensureReelsStoreEvent();
    const existingItems = await odoo.call(
      "sgt.album.event.item",
      "search_read",
      [
        [
          ["event_id", "=", storeId],
          ["organizer", "=", code],
        ],
      ],
      { fields: ["id"], limit: 1, context: { active_test: false } },
    );

    const itemVals = {
      event_id: storeId,
      name: `🎬 [${authorName}] ${caption ? caption.slice(0, 70) : "Khoảnh khắc sự kiện"}`,
      organizer: code,
      description: configJson,
      poster_url: firstPhoto?.src || false,
      poster_thumb_url: firstPhoto?.thumb || firstPhoto?.src || false,
      poster_width: firstPhoto?.w || 0,
      poster_height: firstPhoto?.h || 0,
    };

    if (existingItems.length) {
      await odoo.call("sgt.album.event.item", "write", [[existingItems[0].id], itemVals], {
        context: { skip_cloudinary_intercept: true },
      });
      cleanReel.odooId = existingItems[0].id;
    } else {
      const newId = await odoo.call("sgt.album.event.item", "create", [itemVals], {
        context: { skip_cloudinary_intercept: true },
      });
      cleanReel.odooId = newId;
    }

    reelsCache = null;
    return cleanReel;
  }

  async function deleteReel(code) {
    const cleanCode = String(code || "").trim();
    if (!cleanCode) return false;
    const storeId = await ensureReelsStoreEvent();
    const existing = await odoo.call(
      "sgt.album.event.item",
      "search_read",
      [
        [
          ["event_id", "=", storeId],
          ["organizer", "=", cleanCode],
        ],
      ],
      { fields: ["id"], context: { active_test: false } },
    );
    if (existing.length) {
      await odoo.call("sgt.album.event.item", "unlink", [existing.map((r) => r.id)]);
    }
    reelsCache = null;
    return true;
  }

  /* ---------- Gallery Cá Nhân & Tạo Ảnh AI Model (Google Gemini + Odoo Config) ---------- */
  const PERSONAL_STORE_SLUG = "sgt-personal-gallery-store";
  const AI_CONFIG_STORE_SLUG = "sgt-ai-config-store";
  const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash-image";
  const DEFAULT_AI_PROMPT =
    "Transform the person in this photo into a high-end professional fashion studio model portrait. " +
    "Preserve the exact facial identity, facial features, expression, and likeness of the person. " +
    "Dress them in a sleek, modern smart-casual editorial outfit with refined studio lighting, " +
    "soft rim light, clean warm neutral backdrop, natural skin texture, crisp 85mm lens bokeh, photorealistic.";

  /* Mã hoá AES-256-GCM cho API Key khi lưu trong store dự phòng trên Odoo (khi Odoo remote chưa restart Python) */
  const secretKey = scryptSync(
    String(process.env.ODOO_PASSWORD || process.env.ADMIN_KEY || "sgt_photo_key"),
    "sgt_album_ai_salt_v1",
    32,
  );
  function encSecret(plain) {
    const s = String(plain || "").trim();
    if (!s) return "";
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", secretKey, iv);
    const enc = Buffer.concat([cipher.update(s, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `enc1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
  }
  function decSecret(val) {
    const s = String(val || "").trim();
    if (!s) return "";
    if (!s.startsWith("enc1:")) return s;
    try {
      const [, ivB64, tagB64, dataB64] = s.split(":");
      const decipher = createDecipheriv("aes-256-gcm", secretKey, Buffer.from(ivB64, "base64"));
      decipher.setAuthTag(Buffer.from(tagB64, "base64"));
      return Buffer.concat([
        decipher.update(Buffer.from(dataB64, "base64")),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      return "";
    }
  }

  async function ensureHiddenStore(slugName, title, desc) {
    const rows = await odoo.call(
      "sgt.album.event",
      "search_read",
      [[["slug", "=", slugName]]],
      {
        fields: ["id", "name", "active", "description"],
        limit: 1,
        context: { active_test: false },
      },
    );
    if (rows.length) return rows[0];
    const id = await odoo.call(
      "sgt.album.event",
      "create",
      [
        {
          name: title,
          slug: slugName,
          organizer: "Saigon Trade System",
          description: desc,
          date_start: new Date().toISOString().slice(0, 10),
          active: false,
        },
      ],
      { context: { active_test: false } },
    );
    return { id, name: title, active: false, description: desc };
  }

  async function readRawAiConfigFromOdoo() {
    /* 1. Ưu tiên đọc từ method native sgt.album.config.get_ai_config (nếu Odoo đã nâng cấp addon Python mới) */
    try {
      const cfg = await odoo.call("sgt.album.config", "get_ai_config", []);
      if (cfg && (cfg.api_key || cfg.prompt)) {
        return {
          api_key: String(cfg.api_key || "").trim(),
          model: String(cfg.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL,
          prompt: String(cfg.prompt || DEFAULT_AI_PROMPT).trim() || DEFAULT_AI_PROMPT,
        };
      }
    } catch {
      /* Odoo remote chưa restart Python bản 19.0.2.6.0 -> đọc tiếp từ ir.config_parameter / store */
    }

    /* 2. Thử đọc trực tiếp từ ir.config_parameter của Odoo */
    try {
      const [k, m, p] = await Promise.all([
        odoo.call("ir.config_parameter", "get_param", ["sgt_album_web.gemini_api_key"]),
        odoo.call("ir.config_parameter", "get_param", ["sgt_album_web.gemini_model"]),
        odoo.call("ir.config_parameter", "get_param", ["sgt_album_web.ai_model_prompt"]),
      ]);
      if (k || m || p) {
        return {
          api_key: String(k || "").trim(),
          model: String(m || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL,
          prompt: String(p || DEFAULT_AI_PROMPT).trim() || DEFAULT_AI_PROMPT,
        };
      }
    } catch {
      /* Tài khoản kỹ thuật không có quyền ir.config_parameter trực tiếp */
    }

    /* 3. Đọc từ bản ghi cấu hình ẩn sgt-ai-config-store trên Odoo */
    const row = await ensureHiddenStore(
      AI_CONFIG_STORE_SLUG,
      "⚙️ Cấu hình AI Model Studio (Gemini & Prompt)",
      JSON.stringify({ keyEnc: "", model: DEFAULT_GEMINI_MODEL, prompt: DEFAULT_AI_PROMPT }),
    );
    let parsed = {};
    try {
      parsed = JSON.parse(row.description || "{}");
    } catch {}
    return {
      api_key: decSecret(parsed.keyEnc || parsed.api_key || ""),
      model: String(parsed.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL,
      prompt: String(parsed.prompt || DEFAULT_AI_PROMPT).trim() || DEFAULT_AI_PROMPT,
    };
  }

  async function getAiConfig(fresh = false) {
    if (!fresh && aiCfg && Date.now() - aiCfgAt < CLD_TTL) return aiCfg;
    const cfg = await readRawAiConfigFromOdoo();
    aiCfg = cfg;
    aiCfgAt = Date.now();
    return cfg;
  }

  async function getAiConfigForAdmin() {
    const cfg = await getAiConfig(true);
    const k = cfg.api_key || "";
    const masked =
      k.length > 10 ? `${k.slice(0, 6)}••••••••${k.slice(-4)}` : k ? "••••••••" : "";
    return {
      hasKey: !!k,
      maskedKey: masked,
      model: cfg.model || DEFAULT_GEMINI_MODEL,
      prompt: cfg.prompt || DEFAULT_AI_PROMPT,
    };
  }

  async function saveAiConfig({ apiKey, model, prompt }) {
    const cur = await readRawAiConfigFromOdoo();
    const nextKey =
      apiKey !== undefined && String(apiKey).trim() !== ""
        ? String(apiKey).trim()
        : cur.api_key;
    const nextModel = String(model || cur.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
    const nextPrompt = String(prompt || cur.prompt || DEFAULT_AI_PROMPT).trim() || DEFAULT_AI_PROMPT;

    /* Đồng bộ vào tất cả tầng cấu hình trên Odoo để cả Web lẫn Odoo Settings đều khớp 100% */
    let savedSomewhere = false;
    try {
      await odoo.call("sgt.album.config", "set_ai_config", [
        { api_key: nextKey, model: nextModel, prompt: nextPrompt },
      ]);
      savedSomewhere = true;
    } catch {}

    try {
      await Promise.all([
        odoo.call("ir.config_parameter", "set_param", ["sgt_album_web.gemini_api_key", nextKey]),
        odoo.call("ir.config_parameter", "set_param", ["sgt_album_web.gemini_model", nextModel]),
        odoo.call("ir.config_parameter", "set_param", ["sgt_album_web.ai_model_prompt", nextPrompt]),
      ]);
      savedSomewhere = true;
    } catch {}

    const store = await ensureHiddenStore(
      AI_CONFIG_STORE_SLUG,
      "⚙️ Cấu hình AI Model Studio (Gemini & Prompt)",
      "{}",
    );
    await odoo.call(
      "sgt.album.event",
      "write",
      [
        [store.id],
        {
          description: JSON.stringify(
            {
              keyEnc: encSecret(nextKey),
              model: nextModel,
              prompt: nextPrompt,
              updatedAt: new Date().toISOString(),
            },
            null,
            2,
          ),
          active: false,
        },
      ],
      { context: { active_test: false } },
    );
    savedSomewhere = true;

    if (!savedSomewhere) {
      throw new Error("Không thể lưu cấu hình AI lên Odoo.");
    }
    aiCfg = { api_key: nextKey, model: nextModel, prompt: nextPrompt };
    aiCfgAt = Date.now();
    return getAiConfigForAdmin();
  }

  async function testAiConfig({ apiKey, model }) {
    const cur = await readRawAiConfigFromOdoo();
    const keyToTest =
      apiKey !== undefined && String(apiKey).trim() !== ""
        ? String(apiKey).trim()
        : cur.api_key;
    const modelToTest = String(model || cur.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
    if (!keyToTest) {
      throw new Error("Hãy nhập Gemini API Key trước khi kiểm tra kết nối.");
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelToTest)}`;
    const r = await fetch(url, {
      headers: { "x-goog-api-key": keyToTest },
      signal: AbortSignal.timeout(15000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (d.error && d.error.message) || `HTTP ${r.status}`;
      throw new Error(`Kết nối Gemini AI thất bại: ${msg}`);
    }
    return {
      ok: true,
      displayName: d.displayName || d.name || modelToTest,
    };
  }

  async function ensurePersonalGalleryStore() {
    const row = await ensureHiddenStore(
      PERSONAL_STORE_SLUG,
      "🔒 Kho Gallery Cá Nhân & AI Model (Personal Galleries)",
      "Kho lưu trữ riêng tư ảnh chụp cá nhân và ảnh AI Model của từng thành viên trên trang /gallery.",
    );
    return row.id;
  }

  function parsePersonalItem(it) {
    let meta = {};
    try {
      meta = JSON.parse(it.description || "{}");
    } catch {}
    const org = String(it.organizer || "");
    const m = /^u_(\d+):(photo|model)$/.exec(org);
    const uid = Number(meta.uid) || (m ? Number(m[1]) : 0);
    const tab = meta.tab === "model" || (m && m[2] === "model") ? "model" : "photo";
    const srcUrl = it.poster_url || "";
    const thumbUrl =
      it.poster_thumb_url ||
      (srcUrl ? cldTransform(srcUrl, "c_limit,w_800,h_800,f_auto,q_auto") : "");
    return {
      id: String(it.id),
      uid,
      tab,
      sourceId: meta.sourceId ? String(meta.sourceId) : null,
      src: srcUrl,
      thumb: thumbUrl || srcUrl,
      w: Number(it.poster_width || meta.w) || null,
      h: Number(it.poster_height || meta.h) || null,
      created: vnTime(it.create_date || meta.createdAt),
    };
  }

  async function listPersonalMedia(uid) {
    const storeId = await ensurePersonalGalleryStore();
    const rows = await odoo.call(
      "sgt.album.event.item",
      "search_read",
      [
        [
          ["event_id", "=", storeId],
          ["organizer", "=like", `u_${uid}:%`],
        ],
      ],
      {
        fields: [
          "id",
          "name",
          "organizer",
          "description",
          "poster_url",
          "poster_thumb_url",
          "poster_width",
          "poster_height",
          "create_date",
        ],
        order: "id desc",
        context: { active_test: false },
      },
    );
    const all = rows.map(parsePersonalItem).filter((x) => x.uid === uid && x.src);
    const srcMap = new Map(all.filter((x) => x.tab === "photo").map((x) => [x.id, x.thumb]));
    return {
      photos: all.filter((x) => x.tab === "photo"),
      models: all
        .filter((x) => x.tab === "model")
        .map((x) => ({ ...x, sourceThumb: x.sourceId ? srcMap.get(x.sourceId) || null : null })),
    };
  }

  async function addPersonalPhoto(
    uid,
    { buf, filename = "gallery.jpg", w = 0, h = 0, userName = "" },
  ) {
    const info = await uploadToCloudinary(buf, {
      filename,
      resourceType: "image",
      subfolder: `personal/u_${uid}`,
      maxDim: 2560,
    });
    const createdAt = new Date().toISOString().slice(0, 19).replace("T", " ");
    try {
      const storeId = await ensurePersonalGalleryStore();
      const meta = {
        uid,
        tab: "photo",
        w: info.width || w || 0,
        h: info.height || h || 0,
        createdAt,
      };
      const id = await odoo.call(
        "sgt.album.event.item",
        "create",
        [
          {
            event_id: storeId,
            name: `📸 [Ảnh cá nhân] ${userName || "User #" + uid}`,
            organizer: `u_${uid}:photo`,
            description: JSON.stringify(meta),
            poster_url: info.url,
            poster_public_id: info.public_id,
            poster_width: info.width || w || 0,
            poster_height: info.height || h || 0,
          },
        ],
        { context: { skip_cloudinary_intercept: true, active_test: false } },
        60000,
      );
      return {
        id: String(id),
        tab: "photo",
        sourceId: null,
        src: info.url,
        thumb: cldTransform(info.url, "c_limit,w_800,h_800,f_auto,q_auto") || info.url,
        w: info.width || w || null,
        h: info.height || h || null,
        created: vnTime(createdAt),
      };
    } catch (e) {
      await destroyFromCloudinary(info.public_id, "image").catch(() => {});
      throw e;
    }
  }

  async function generatePersonalModel(uid, photoId, userName = "") {
    const idNum = Number(photoId);
    if (!Number.isInteger(idNum) || idNum <= 0) {
      throw new Error("Mã ảnh gốc không hợp lệ.");
    }
    const storeId = await ensurePersonalGalleryStore();
    const rows = await odoo.call(
      "sgt.album.event.item",
      "read",
      [
        [idNum],
        [
          "id",
          "event_id",
          "organizer",
          "description",
          "poster_url",
          "poster_thumb_url",
        ],
      ],
      { context: { active_test: false } },
    );
    const rawRec = rows && rows[0];
    const parsedSrc = rawRec ? parsePersonalItem(rawRec) : null;
    const evId = rawRec && Array.isArray(rawRec.event_id) ? rawRec.event_id[0] : rawRec?.event_id;
    if (!rawRec || evId !== storeId || !parsedSrc || parsedSrc.uid !== uid) {
      const er = new Error("Không tìm thấy ảnh gốc trong Gallery cá nhân của bạn.");
      er.httpStatus = 404;
      throw er;
    }
    if (parsedSrc.tab !== "photo") {
      throw new Error("Chỉ có thể tạo Model từ ảnh chụp gốc.");
    }

    const cfg = await getAiConfig();
    if (!cfg.api_key) {
      throw new Error(
        "Chưa cấu hình Gemini API Key. Quản trị viên vui lòng bấm nút “Cấu hình Gemini & Prompt” trên trang Gallery (hoặc trong Odoo Configuration) để nhập API Key.",
      );
    }

    const fetchUrl =
      cldTransform(parsedSrc.src, "c_limit,w_1536,h_1536,f_jpg,q_90", "jpg") || parsedSrc.src;
    const imgRes = await fetch(fetchUrl, { signal: AbortSignal.timeout(30000) });
    if (!imgRes.ok) {
      throw new Error("Không tải được ảnh gốc từ đám mây để gửi sang AI. Bạn thử lại nhé.");
    }
    const srcB64 = Buffer.from(await imgRes.arrayBuffer()).toString("base64");

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
    const aiRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": cfg.api_key,
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: cfg.prompt },
              { inline_data: { mime_type: "image/jpeg", data: srcB64 } },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"],
        },
      }),
      signal: AbortSignal.timeout(120000),
    });

    const aiJson = await aiRes.json().catch(() => ({}));
    if (!aiRes.ok) {
      const rawErr = (aiJson.error && aiJson.error.message) || `HTTP ${aiRes.status}`;
      if (aiRes.status === 400 && /API key not valid|API_KEY_INVALID/i.test(rawErr)) {
        aiCfg = null;
        throw new Error("Gemini API Key không hợp lệ. Vui lòng kiểm tra lại trong mục Cấu hình Gemini & Prompt.");
      }
      if (aiRes.status === 401 || aiRes.status === 403) {
        aiCfg = null;
        throw new Error(`Xác thực Gemini AI thất bại (${rawErr}). Vui lòng kiểm tra quyền API Key.`);
      }
      if (aiRes.status === 404) {
        aiCfg = null;
        throw new Error(
          `Không tìm thấy model AI "${cfg.model}" trên Google Gemini. Vui lòng kiểm tra tên Model trong cấu hình.`,
        );
      }
      if (aiRes.status === 429) {
        throw new Error(
          "Hệ thống AI đang quá tải hoặc chạm giới hạn quota Gemini API, bạn đợi ít phút rồi thử lại nhé.",
        );
      }
      throw new Error(`Lỗi tạo ảnh từ Gemini AI: ${rawErr}`);
    }

    const parts = aiJson.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find(
      (p) => (p.inlineData && p.inlineData.data) || (p.inline_data && p.inline_data.data),
    );
    const outData = imgPart
      ? (imgPart.inlineData && imgPart.inlineData.data) ||
        (imgPart.inline_data && imgPart.inline_data.data)
      : null;
    const outMime = imgPart
      ? (imgPart.inlineData && imgPart.inlineData.mimeType) ||
        (imgPart.inline_data && imgPart.inline_data.mime_type) ||
        "image/png"
      : "image/png";

    if (!outData) {
      const reason = aiJson.candidates?.[0]?.finishReason || "";
      throw new Error(
        reason && /SAFETY|PROHIBITED|RECITATION/i.test(reason)
          ? "AI từ chối xử lý ảnh này do bộ lọc an toàn. Bạn hãy thử một tấm ảnh chân dung khác rõ nét hơn nhé."
          : "AI không trả về hình ảnh. Vui lòng kiểm tra lại Model có hỗ trợ tạo ảnh (vd: gemini-2.5-flash-image) hoặc thử lại.",
      );
    }

    const outBuf = Buffer.from(outData, "base64");
    const ext = outMime.includes("jpeg") || outMime.includes("jpg") ? "jpg" : "png";
    const info = await uploadToCloudinary(outBuf, {
      filename: `model-${idNum}-${Date.now().toString(36)}.${ext}`,
      resourceType: "image",
      subfolder: `personal/u_${uid}/models`,
      maxDim: 2560,
    });

    const createdAt = new Date().toISOString().slice(0, 19).replace("T", " ");
    try {
      const meta = {
        uid,
        tab: "model",
        sourceId: String(idNum),
        promptUsed: cfg.prompt,
        w: info.width || 0,
        h: info.height || 0,
        createdAt,
      };
      const newId = await odoo.call(
        "sgt.album.event.item",
        "create",
        [
          {
            event_id: storeId,
            name: `✨ [AI Model] ${userName || "User #" + uid}`,
            organizer: `u_${uid}:model`,
            description: JSON.stringify(meta),
            poster_url: info.url,
            poster_public_id: info.public_id,
            poster_width: info.width || 0,
            poster_height: info.height || 0,
          },
        ],
        { context: { skip_cloudinary_intercept: true, active_test: false } },
        60000,
      );
      return {
        id: String(newId),
        tab: "model",
        sourceId: String(idNum),
        sourceThumb: parsedSrc.thumb,
        src: info.url,
        thumb: cldTransform(info.url, "c_limit,w_800,h_800,f_auto,q_auto") || info.url,
        w: info.width || null,
        h: info.height || null,
        created: vnTime(createdAt),
      };
    } catch (e) {
      await destroyFromCloudinary(info.public_id, "image").catch(() => {});
      throw e;
    }
  }

  async function removePersonalMedia(uid, id) {
    const idNum = Number(id);
    if (!Number.isInteger(idNum) || idNum <= 0) {
      const er = new Error("Mã ảnh không hợp lệ.");
      er.httpStatus = 422;
      throw er;
    }
    const storeId = await ensurePersonalGalleryStore();
    const rows = await odoo.call(
      "sgt.album.event.item",
      "read",
      [[idNum], ["id", "event_id", "organizer", "description"]],
      { context: { active_test: false } },
    );
    const rec = rows && rows[0];
    const evId = rec && Array.isArray(rec.event_id) ? rec.event_id[0] : rec?.event_id;
    if (!rec || evId !== storeId) {
      const er = new Error("Không tìm thấy ảnh này trong Gallery cá nhân.");
      er.httpStatus = 404;
      throw er;
    }
    const parsed = parsePersonalItem(rec);
    if (parsed.uid !== uid) {
      const er = new Error("Bạn chỉ có thể xoá ảnh trong Gallery cá nhân của chính mình.");
      er.httpStatus = 403;
      throw er;
    }
    await odoo.call("sgt.album.event.item", "unlink", [[idNum]]);
    return true;
  }

  return {
    get,
    eventOut,
    photoOut,
    findEvent,
    image,
    video,
    videoData,
    videoPoster,
    createEvent,
    setCover,
    addMedia,
    removeMedia,
    removeEvent,
    uploadToCloudinary,
    uploadSticker,
    getFilters,
    saveFilter,
    deleteFilter,
    getReels,
    saveReel,
    deleteReel,
    listPersonalMedia,
    addPersonalPhoto,
    generatePersonalModel,
    removePersonalMedia,
    getAiConfigForAdmin,
    saveAiConfig,
    testAiConfig,
  };
}
