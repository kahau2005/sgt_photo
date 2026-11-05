/* Album lấy hoàn toàn từ Odoo (addon sgt_album_web): buổi đi sự kiện (sgt.album.event), sự kiện trong buổi (sgt.album.event.item),
   ảnh / video (sgt.album.media), sảnh (sgt.album.hall). Máy chủ đọc bằng tài khoản kỹ thuật (.env) rồi trả về đúng dạng API cũ
   nên giao diện không phải đổi.
   - Ảnh nhanh: danh sách (không kèm ảnh) giữ trong bộ nhớ 30 giây, quá hạn vẫn trả bản cũ và làm mới ở nền; ghi xong thì làm mới ngay.
   - Ảnh: /media/odoo/<loại>/<id>/<trường>?v=<lần sửa> lấy từ Odoo một lần (JSON-RPC, lỗi quyền báo rõ chứ không trả ảnh giữ chỗ),
     lưu vào server/media/odoo/, sau đó phát từ đĩa với cache dài hạn. Kích thước ảnh đo bằng sharp, nhớ lại để giao diện dựng khung đúng tỉ lệ.
   - Video: /media/odoo/video/<id> chuyển tiếp từ /web/content của Odoo, giữ header Range nên tua được, không lưu cả file. */
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const TTL = 30 * 1000;
/* loại ảnh → model + các trường được phép đọc qua /media/odoo */
export const KINDS = {
  event: { model: 'sgt.album.event', fields: ['cover_image', 'cover_image_900', 'group_photo', 'group_photo_900'] },
  item: { model: 'sgt.album.event.item', fields: ['poster', 'poster_900'] },
  media: { model: 'sgt.album.media', fields: ['image', 'image_800'] },
};
const pad = n => String(n).padStart(2, '0');
/** 8.5 → '08:30'; 0 / trống → '' */
const hhmm = f => (f ? pad(Math.floor(f)) + ':' + pad(Math.round((f % 1) * 60) % 60) : '');
/** '08:30' → 8.5 */
const toFloat = s => { const m = /^(\d\d):(\d\d)$/.exec(s || ''); return m ? +m[1] + +m[2] / 60 : 0; };
/** giờ UTC của Odoo 'YYYY-MM-DD HH:MM:SS' → giờ Việt Nam cùng dạng */
const vnTime = s => (s ? new Date(String(s).replace(' ', 'T') + 'Z').toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) : '');
const stamp = s => String(s || '').replace(/\D/g, '').slice(0, 14) || '0';
/** Đọc định dạng ảnh từ vài byte đầu */
function imgType(b) {
  if (b[0] === 0xFF && b[1] === 0xD8) return 'image/jpeg';
  if (b.readUInt32BE(0) === 0x89504E47) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 3) === 'GIF') return 'image/gif';
  return null;
}

export function odooAlbum({ odoo, cacheDir, dims, saveDims, sharp, log = () => {} }) {
  mkdirSync(cacheDir, { recursive: true });
  let snap = null, snapAt = 0, loading = null;

  /* ---------- ảnh nhanh của toàn bộ album (không kèm dữ liệu ảnh) ---------- */
  async function load() {
    const ctx = { bin_size: true, active_test: true };
    const [halls, events] = await Promise.all([
      odoo.call('sgt.album.hall', 'search_read', [[]], { fields: ['name', 'sequence'], order: 'sequence, name' }),
      odoo.call('sgt.album.event', 'search_read', [[]], {
        fields: ['name', 'slug', 'date_start', 'date_end', 'time_start', 'time_end', 'week', 'hall_ids', 'organizer', 'description',
          'item_ids', 'photo_count', 'video_count', 'cover_image', 'group_photo', 'write_date', 'create_date'],
        order: 'date_start desc, id desc', context: ctx,
      }),
    ]);
    const ids = events.map(e => e.id);
    const [items, media] = ids.length ? await Promise.all([
      odoo.call('sgt.album.event.item', 'search_read', [[['event_id', 'in', ids]]], {
        fields: ['event_id', 'sequence', 'name', 'hall_ids', 'organizer', 'description', 'poster', 'write_date'], order: 'sequence, id', context: ctx,
      }),
      odoo.call('sgt.album.media', 'search_read', [[['event_id', 'in', ids]]], {
        fields: ['event_id', 'media_type', 'person', 'department', 'caption', 'taken_at', 'video_filename', 'video_file', 'uploaded_by', 'image', 'write_date'],
        order: 'taken_at desc, id desc', context: ctx,
      }),
    ]) : [[], []];
    const hallName = new Map(halls.map(h => [h.id, h.name]));
    return { halls, hallName, events, items, media, at: Date.now() };
  }
  /** Ảnh nhanh hiện tại; fresh = bắt buộc làm mới (sau khi ghi) */
  async function get(fresh) {
    const stale = !snap || Date.now() - snapAt > TTL;
    if (fresh || !snap || stale) {
      if (!loading) {
        loading = load().then(s => { snap = s; snapAt = Date.now(); prefetch(s); return s; }).finally(() => { loading = null; });
      }
      if (fresh || !snap) return loading;
      loading.catch(e => log('[odoo] làm mới album lỗi: ' + e.message));
    }
    return snap;
  }

  /* ---------- đường dẫn ảnh + kích thước đã biết ---------- */
  const imgUrl = (kind, id, field, v) => `/media/odoo/${kind}/${id}/${field}?v=${stamp(v)}`;
  const dimKey = (kind, id, field) => kind + '-' + id + '-' + field.replace(/_\d+$/, '');
  const dimOf = (kind, id, field) => dims[dimKey(kind, id, field)] || null;
  const ratio = d => (d ? Math.round((d[0] / d[1]) * 1e4) / 1e4 : null);

  function itemOut(s, it) {
    const d = dimOf('item', it.id, 'poster');
    return {
      id: 'i' + it.id, name: it.name, halls: it.hall_ids.map(h => s.hallName.get(h)).filter(Boolean), organizer: it.organizer || '', desc: it.description || '',
      cover: it.poster ? imgUrl('item', it.id, 'poster_900', it.write_date) : null, banner: it.poster ? imgUrl('item', it.id, 'poster', it.write_date) : null, ratio: ratio(d),
    };
  }
  function photoOut(m) {
    const vid = m.media_type === 'video', d = vid ? null : dimOf('media', m.id, 'image');
    return {
      id: String(m.id), type: vid ? 'video' : 'photo',
      src: vid ? `/media/odoo/video/${m.id}?v=${stamp(m.write_date)}` : imgUrl('media', m.id, 'image', m.write_date),
      thumb: vid ? null : imgUrl('media', m.id, 'image_800', m.write_date),
      w: d ? d[0] : null, h: d ? d[1] : null,
      name: m.person || (m.uploaded_by ? m.uploaded_by[1] : '') || '', dept: m.department || '', caption: m.caption || '', created: vnTime(m.taken_at),
    };
  }
  function eventOut(s, e) {
    const its = s.items.filter(it => it.event_id[0] === e.id).map(it => itemOut(s, it));
    const ph = s.media.filter(m => m.event_id[0] === e.id);
    const names = [...new Set(ph.map(m => m.person || (m.uploaded_by ? m.uploaded_by[1] : '')).filter(Boolean))];
    const halls = [...new Set([...e.hall_ids.map(h => s.hallName.get(h)).filter(Boolean), ...its.flatMap(it => it.halls)])];
    const lastPic = ph.find(m => m.media_type === 'photo');
    const g = e.group_photo ? dimOf('event', e.id, 'group_photo') : null;
    const group = e.group_photo ? {
      src: imgUrl('event', e.id, 'group_photo', e.write_date), thumb: imgUrl('event', e.id, 'group_photo_900', e.write_date),
      w: g ? g[0] : null, h: g ? g[1] : null, created: vnTime(e.write_date),
    } : null;
    const first = its.find(it => it.cover);
    return {
      id: e.slug, odooId: e.id, name: e.name, start: e.date_start || '', end: e.date_end && e.date_end !== e.date_start ? e.date_end : '',
      time: hhmm(e.time_start), timeEnd: hhmm(e.time_end),
      hall: halls.join(', '), halls, items: its,
      organizer: e.organizer || [...new Set(its.map(it => it.organizer).filter(Boolean))].join(', '),
      desc: e.description || (its.length === 1 ? its[0].desc : ''),
      week: e.week || null, photos: e.photo_count, videos: e.video_count, people: names.length, names, group,
      /* ảnh bìa: ảnh bìa buổi → ảnh bìa sự kiện đầu tiên → ảnh tập thể → ảnh mới nhất; banner = bản lớn */
      cover: e.cover_image ? imgUrl('event', e.id, 'cover_image_900', e.write_date) : first ? first.cover : group ? group.thumb : lastPic ? imgUrl('media', lastPic.id, 'image_800', lastPic.write_date) : null,
      banner: e.cover_image ? imgUrl('event', e.id, 'cover_image', e.write_date) : first ? first.banner : null,
      coverRatio: e.cover_image ? ratio(dimOf('event', e.id, 'cover_image')) : first ? first.ratio : null,
    };
  }
  const findEvent = (s, slug) => s.events.find(e => e.slug === slug);

  /* ---------- ảnh: lấy từ Odoo một lần, lưu đĩa ---------- */
  const inflight = new Map();
  /** → { file, type } (đã có trên đĩa) */
  function image(kind, id, field, v) {
    const K = KINDS[kind];
    if (!K || !K.fields.includes(field) || !(id > 0)) return Promise.resolve(null);
    const base = `${kind}-${id}-${field}-${stamp(v)}`;
    for (const ext of ['jpg', 'png', 'webp', 'gif']) {
      const f = join(cacheDir, base + '.' + ext);
      if (existsSync(f)) return Promise.resolve({ file: f, type: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext });
    }
    if (inflight.has(base)) return inflight.get(base);
    const p = (async () => {
      const [r] = await odoo.call(K.model, 'read', [[id], [field]]);
      if (!r || !r[field]) return null;
      const buf = Buffer.from(r[field], 'base64'), type = imgType(buf);
      if (!type) return null;
      const ext = type === 'image/jpeg' ? 'jpg' : type.slice(6), f = join(cacheDir, base + '.' + ext);
      writeFileSync(f + '.tmp', buf); renameSync(f + '.tmp', f);
      if (sharp) {
        try {
          const m = await sharp(buf).metadata(), k = dimKey(kind, id, field);
          /* bản thu nhỏ cùng tỉ lệ với bản gốc (giao diện chỉ cần tỉ lệ để dựng khung); có bản gốc thì lấy kích thước bản gốc */
          const cur = dims[k], full = !/_\d+$/.test(field);
          if (m.width && m.height && (full || !cur || Math.abs(cur[0] / cur[1] - m.width / m.height) > 0.002)) { dims[k] = [m.width, m.height]; saveDims(); }
        } catch (e) { /* bỏ qua */ }
      }
      return { file: f, type };
    })().finally(() => inflight.delete(base));
    inflight.set(base, p);
    return p;
  }
  /* đo trước ảnh bìa / ảnh tập thể / poster (bản 900px, nhẹ) để lần sau giao diện có sẵn tỉ lệ */
  let prefetching = false;
  async function prefetch(s) {
    if (prefetching) return;
    prefetching = true;
    try {
      const jobs = [];
      for (const e of s.events) {
        if (e.cover_image && !dimOf('event', e.id, 'cover_image')) jobs.push(['event', e.id, 'cover_image_900', e.write_date]);
        if (e.group_photo && !dimOf('event', e.id, 'group_photo')) jobs.push(['event', e.id, 'group_photo_900', e.write_date]);
      }
      for (const it of s.items) if (it.poster && !dimOf('item', it.id, 'poster')) jobs.push(['item', it.id, 'poster_900', it.write_date]);
      for (const j of jobs) await image(...j).catch(() => null);
    } finally { prefetching = false; }
  }

  /* ---------- video: chuyển tiếp từ Odoo (giữ Range để tua) ---------- */
  async function video(req, res, id) {
    const s = await get();
    const m = s.media.find(x => x.id === id && x.media_type === 'video');
    if (!m) return false;
    const ac = new AbortController();
    res.on('close', () => ac.abort());
    const headers = {};
    if (req.headers.range) headers.Range = req.headers.range;
    const r = await odoo.raw(`/web/content/sgt.album.media/${id}/video_file`, headers, ac.signal);
    if (!r.ok && r.status !== 206) { try { await r.body?.cancel(); } catch (e) { /* bỏ qua */ } return false; }
    res.status(r.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
      const v = r.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    if (!r.headers.get('accept-ranges')) res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!r.body) { res.end(); return true; }
    Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
    return true;
  }
  /** Toàn bộ dữ liệu một video (để đóng gói .zip) */
  async function videoData(id) {
    const r = await odoo.raw(`/web/content/sgt.album.media/${id}/video_file`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return Buffer.from(await r.arrayBuffer());
  }

  /* ---------- ghi ---------- */
  async function hallIds(names) {
    const s = await get();
    const out = [];
    for (const n of names || []) {
      const h = s.halls.find(x => x.name.toLowerCase() === String(n).toLowerCase());
      out.push(h ? h.id : await odoo.call('sgt.album.hall', 'create', [{ name: n }]));
    }
    return out;
  }
  async function createEvent({ name, start, end, time, timeEnd, halls, organizer, desc, items }) {
    const vals = {
      name, date_start: start, date_end: end || false, time_start: time ? toFloat(time) : 8, time_end: timeEnd ? toFloat(timeEnd) : 0,
      hall_ids: [[6, 0, await hallIds(halls)]], organizer: organizer || false, description: desc || false,
      item_ids: [],
    };
    for (const it of items || []) {
      vals.item_ids.push([0, 0, { name: it.name, hall_ids: [[6, 0, await hallIds(it.halls)]], organizer: it.organizer || false, description: it.desc || false }]);
    }
    const id = await odoo.call('sgt.album.event', 'create', [vals]);
    const s = await get(true);
    return eventOut(s, s.events.find(e => e.id === id));
  }
  /** Ảnh bìa của buổi (itemId trống) hoặc của một sự kiện trong buổi */
  async function setCover(e, itemId, buf) {
    if (itemId) await odoo.call('sgt.album.event.item', 'write', [[itemId], { poster: buf.toString('base64') }], {}, 120000);
    else await odoo.call('sgt.album.event', 'write', [[e.id], { cover_image: buf.toString('base64') }], {}, 120000);
    const s = await get(true);
    return eventOut(s, s.events.find(x => x.id === e.id));
  }
  /** Thêm một ảnh / video vào buổi; uploaderId = người đăng (tài khoản Odoo đã đăng nhập web) */
  async function addMedia(e, { type, buf, filename, person, department, caption, uploaderId, takenAt }) {
    const vals = {
      event_id: e.id, media_type: type, person: person || false, department: department || false, caption: caption || false,
      taken_at: takenAt || new Date().toISOString().slice(0, 19).replace('T', ' '),
    };
    if (uploaderId) vals.uploaded_by = uploaderId;
    if (type === 'video') Object.assign(vals, { video_file: buf.toString('base64'), video_filename: filename || 'video.mp4' });
    else vals.image = buf.toString('base64');
    const id = await odoo.call('sgt.album.media', 'create', [vals], {}, 300000);
    const s = await get(true);
    const m = s.media.find(x => x.id === id);
    return m ? photoOut(m) : { id: String(id) };
  }
  async function removeMedia(id) { await odoo.call('sgt.album.media', 'unlink', [[id]]); await get(true); }
  async function removeEvent(e) { await odoo.call('sgt.album.event', 'unlink', [[e.id]]); await get(true); }

  return { get, eventOut, photoOut, findEvent, image, video, videoData, createEvent, setCover, addMedia, removeMedia, removeEvent };
}
