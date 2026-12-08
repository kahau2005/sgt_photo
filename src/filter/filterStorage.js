/**
 * Filter Storage & Cloud Sync Module:
 * - Lưu trữ bộ lọc AR vào Odoo (/api/filters) và tự động đẩy ảnh PNG Sticker lên Cloudinary (/api/filters/sticker).
 * - Hỗ trợ tải bộ lọc theo chuẩn TikTok (on-demand download + preload PNG stickers vào bộ nhớ đệm 60 FPS).
 */

import { PAGE } from "../lib/api.js";
import { preloadStickerImage } from "../booth/stickerEngine.js";

export const STORAGE_KEY = "sgt_custom_filters";
export const DOWNLOADED_KEY = "sgt_downloaded_filters";

const BUILTIN_IDS = new Set(["none", "natural", "beauty", "saigontrade"]);

// Filter mẫu mặc định khi chưa có bộ lọc nào
export const SAMPLE_FILTERS = [
  {
    id: "sgt_sample_stars",
    name: "SGT Ngôi Sao May Mắn",
    icon: "⭐",
    createdAt: new Date().toISOString(),
    status: "odoo",
    stickers: [
      {
        id: "stk_1",
        type: "emoji",
        emoji: "⭐",
        anchor: "cheeks",
        scale: 0.85,
        rotation: 15,
        opacity: 0.95,
      },
      {
        id: "stk_2",
        type: "emoji",
        emoji: "✨",
        anchor: "forehead",
        scale: 0.9,
        rotation: 0,
        opacity: 0.9,
      },
    ],
    beauty: {
      smooth: 55,
      bright: 28,
      rosy: 30,
      glow: 25,
      slim: 15,
      eyes: 12,
      lip: 25,
      blush: 30,
    },
    look: {
      lip: "rose",
      blush: "round",
    },
    color: {
      flt: "none",
      fltA: 0,
      ev: 0.1,
    },
  },
  {
    id: "sgt_sample_cat",
    name: "Mèo Con Dễ Thương",
    icon: "🐱",
    createdAt: new Date().toISOString(),
    status: "odoo",
    stickers: [
      {
        id: "stk_cat_ears",
        type: "emoji",
        emoji: "🐱",
        anchor: "head",
        scale: 1.6,
        rotation: 0,
        opacity: 1,
        offsetY: -10,
      },
      {
        id: "stk_cat_nose",
        type: "emoji",
        emoji: "🌸",
        anchor: "nose",
        scale: 0.55,
        rotation: 0,
        opacity: 0.9,
      },
    ],
    beauty: {
      smooth: 65,
      bright: 30,
      rosy: 35,
      glow: 30,
      slim: 20,
      eyes: 20,
      lip: 30,
      blush: 40,
    },
    look: {
      lip: "peach",
      blush: "peach",
    },
    color: {
      flt: "trong",
      fltA: 35,
      ev: 0.2,
    },
  },
];

/** Đọc danh sách ID các bộ lọc đã được tải về máy này (chuẩn TikTok) */
let downloadedSetCache = null;

function getDownloadedSet() {
  if (downloadedSetCache) return downloadedSetCache;
  try {
    const raw = localStorage.getItem(DOWNLOADED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    downloadedSetCache = new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    downloadedSetCache = new Set();
  }
  return downloadedSetCache;
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (!e.key || e.key === DOWNLOADED_KEY) downloadedSetCache = null;
  });
}

export function isFilterDownloaded(filterId) {
  if (!filterId || BUILTIN_IDS.has(filterId)) return true;
  return getDownloadedSet().has(filterId);
}

export function markFilterDownloaded(filterId) {
  if (!filterId) return;
  try {
    const s = getDownloadedSet();
    s.add(filterId);
    localStorage.setItem(DOWNLOADED_KEY, JSON.stringify([...s]));
    window.dispatchEvent(new CustomEvent("sgt_custom_filters_updated"));
  } catch (e) {}
}

/**
 * Tải gói tài nguyên của Filter khi người dùng bấm chọn (chuẩn TikTok):
 * - Tải trước (preload) toàn bộ ảnh PNG Sticker từ Cloudinary về RAM/Cache
 * - Báo tiến độ 0..100% qua callback onProgress(pct) để hiển thị vòng xoay tải TikTok
 */
export async function downloadFilterAssets(effectOrFilter, onProgress) {
  const id = effectOrFilter && effectOrFilter.id;
  if (!id || BUILTIN_IDS.has(id)) {
    if (onProgress) onProgress(100);
    return true;
  }

  const stickers = effectOrFilter.stickers || [];
  const imgUrls = stickers.map((s) => s && s.url).filter(Boolean);
  const already = isFilterDownloaded(id);

  // Nếu đã tải trước đó, chỉ đảm bảo ảnh PNG đã nạp vào RAM rồi trả về ngay
  if (already) {
    if (imgUrls.length) {
      await Promise.all(imgUrls.map((u) => preloadStickerImage(u)));
    }
    if (onProgress) onProgress(100);
    return true;
  }

  let pct = 12;
  if (onProgress) onProgress(pct);

  const stepTimer = setInterval(() => {
    pct = Math.min(90, pct + 14);
    if (onProgress) onProgress(pct);
  }, 80);

  try {
    const minWait = new Promise((r) => setTimeout(r, 360));
    if (imgUrls.length) {
      let loaded = 0;
      await Promise.all([
        minWait,
        ...imgUrls.map((u) =>
          preloadStickerImage(u).then((res) => {
            loaded++;
            pct = Math.max(pct, Math.min(95, Math.round((loaded / imgUrls.length) * 90)));
            if (onProgress) onProgress(pct);
            return res;
          }),
        ),
      ]);
    } else {
      await minWait;
    }
    clearInterval(stepTimer);
    if (onProgress) onProgress(100);
    markFilterDownloaded(id);
    return true;
  } catch (e) {
    clearInterval(stepTimer);
    if (onProgress) onProgress(100);
    return false;
  }
}

/** Lấy danh sách toàn bộ bộ lọc từ bộ nhớ đệm cục bộ */
export function getCustomFilters() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(SAMPLE_FILTERS));
      return SAMPLE_FILTERS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error("[filterStorage] Lỗi đọc filter từ localStorage:", err);
    return [];
  }
}

const bc =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("sgt_custom_filters_channel")
    : null;
if (bc) {
  bc.onmessage = () => {
    window.dispatchEvent(new CustomEvent("sgt_custom_filters_updated"));
  };
}
function notifyFiltersUpdated() {
  window.dispatchEvent(new CustomEvent("sgt_custom_filters_updated"));
  if (bc) {
    try {
      bc.postMessage({ ts: Date.now() });
    } catch {}
  }
}

/** Đồng bộ danh sách bộ lọc từ Odoo (/api/filters) về trình duyệt */
let syncingPromise = null;
export function syncRemoteFilters() {
  if (syncingPromise) return syncingPromise;
  syncingPromise = fetch("/api/filters?fresh=1", { cache: "no-store", credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data || !Array.isArray(data.filters)) return getCustomFilters();
      const remote = data.filters;
      const local = getCustomFilters();
      const map = new Map();
      // 1. Ưu tiên các filter từ Odoo lên đầu
      for (const rf of remote) {
        if (rf && rf.id) map.set(rf.id, { ...rf, status: "odoo" });
      }
      // 2. Giữ lại các filter vừa tạo cục bộ hoặc mẫu có sẵn
      for (const lf of local) {
        if (lf && lf.id && !map.has(lf.id)) {
          map.set(lf.id, lf);
        }
      }
      for (const sf of SAMPLE_FILTERS) {
        if (sf && sf.id && !map.has(sf.id)) {
          map.set(sf.id, sf);
        }
      }
      const merged = Array.from(map.values());
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      notifyFiltersUpdated();
      return merged;
    })
    .catch(() => getCustomFilters())
    .finally(() => {
      syncingPromise = null;
    });
  return syncingPromise;
}

/** Tải trực tiếp 1 file ảnh PNG/WebP sticker lên Cloudinary qua máy chủ */
export async function uploadStickerToCloudinary(file) {
  const fd = new FormData();
  fd.append("sticker", file);
  const r = await fetch("/api/filters/sticker", {
    method: "POST",
    headers: PAGE,
    credentials: "same-origin",
    body: fd,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.url) {
    throw new Error(data.detail || "Không tải được sticker PNG lên Cloudinary.");
  }
  return data; // { ok: true, url, public_id, width, height }
}

/** Lưu bộ lọc vào localStorage (cục bộ) */
export function saveCustomFilter(filter) {
  if (!filter || !filter.id) return false;
  try {
    const list = getCustomFilters();
    const idx = list.findIndex((f) => f.id === filter.id);
    const updated = {
      ...filter,
      updatedAt: new Date().toISOString(),
      status: filter.status || "local",
    };

    if (idx >= 0) {
      list[idx] = updated;
    } else {
      list.unshift(updated);
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    markFilterDownloaded(filter.id);
    notifyFiltersUpdated();
    return true;
  } catch (err) {
    console.error("[filterStorage] Lỗi lưu filter:", err);
    return false;
  }
}

/** Lưu bộ lọc lên Odoo (và tự động chuyển mọi ảnh PNG sticker lên Cloudinary) */
export async function saveFilterToOdoo(filter) {
  if (!filter || !filter.id) throw new Error("Bộ lọc không hợp lệ.");
  // Lưu tạm cục bộ trước để phản hồi tức thì
  saveCustomFilter(filter);

  const r = await fetch("/api/filters", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...PAGE },
    credentials: "same-origin",
    body: JSON.stringify({ filter }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.filter) {
    throw new Error(data.detail || "Chưa lưu được bộ lọc lên Odoo.");
  }
  saveCustomFilter({ ...data.filter, status: "odoo" });
  return data.filter;
}

/** Xóa một bộ lọc khỏi cả localStorage và Odoo (kèm xóa sticker PNG trên Cloudinary) */
export async function deleteCustomFilter(id) {
  try {
    const list = getCustomFilters().filter((f) => f.id !== id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    notifyFiltersUpdated();
    await fetch("/api/filters/" + encodeURIComponent(id), {
      method: "DELETE",
      headers: PAGE,
      credentials: "same-origin",
    }).catch(() => {});
    notifyFiltersUpdated();
    return true;
  } catch (err) {
    console.error("[filterStorage] Lỗi xóa filter:", err);
    return false;
  }
}

/** Tự động sinh một bộ lọc sáng tạo ngẫu nhiên (1 chạm) */
const AUTO_THEMES = [
  {
    name: "Nữ Thần SECC",
    icon: "👑",
    stickers: [
      {
        type: "emoji",
        emoji: "👑",
        name: "Vương miện",
        anchor: "head",
        scale: 1.45,
        rotation: 0,
        opacity: 1,
        offsetY: -12,
      },
      {
        type: "badge_sgt",
        name: "Huy hiệu SGT",
        anchor: "cheeks",
        scale: 0.9,
        rotation: 0,
        opacity: 0.95,
      },
    ],
    beauty: {
      smooth: 62,
      bright: 32,
      rosy: 34,
      glow: 28,
      slim: 18,
      eyes: 16,
      lip: 32,
      blush: 34,
      temp: 8,
    },
    look: { lip: "velvet", blush: "peach" },
    color: { ev: 0.15, flt: "trong", fltA: 35 },
  },
  {
    name: "Đào Phai Hàn Quốc",
    icon: "🌸",
    stickers: [
      {
        type: "emoji",
        emoji: "🌸",
        name: "Hoa anh đào",
        anchor: "forehead",
        scale: 0.85,
        rotation: 0,
        opacity: 0.92,
      },
      {
        type: "emoji",
        emoji: "💖",
        name: "Má tim hồng",
        anchor: "cheeks",
        scale: 0.85,
        rotation: 10,
        opacity: 0.9,
      },
    ],
    beauty: {
      smooth: 68,
      bright: 36,
      rosy: 38,
      glow: 32,
      slim: 20,
      eyes: 18,
      lip: 30,
      blush: 42,
      temp: 12,
    },
    look: { lip: "peach", blush: "under" },
    color: { ev: 0.2, flt: "hong", fltA: 40 },
  },
  {
    name: "SGT Hào Quang Sự Kiện",
    icon: "✨",
    stickers: [
      {
        type: "badge_sgt",
        name: "Huy hiệu SGT",
        anchor: "cheeks",
        scale: 1,
        rotation: 0,
        opacity: 1,
      },
      {
        type: "emoji",
        emoji: "✨",
        name: "Sao lấp lánh",
        anchor: "forehead",
        scale: 0.95,
        rotation: 0,
        opacity: 0.9,
      },
    ],
    beauty: {
      smooth: 55,
      bright: 28,
      rosy: 30,
      glow: 25,
      slim: 14,
      eyes: 12,
      lip: 24,
      blush: 30,
      temp: 5,
    },
    look: { lip: "rose", blush: "round" },
    color: { ev: 0.15, flt: "trong", fltA: 25 },
  },
  {
    name: "Mèo Xinh Tinh Nghịch",
    icon: "🐱",
    stickers: [
      {
        type: "emoji",
        emoji: "🐱",
        name: "Tai mèo",
        anchor: "head",
        scale: 1.6,
        rotation: 0,
        opacity: 1,
        offsetY: -14,
      },
      {
        type: "emoji",
        emoji: "🎀",
        name: "Nơ hồng",
        anchor: "cheeks",
        scale: 0.8,
        rotation: -12,
        opacity: 0.95,
      },
    ],
    beauty: {
      smooth: 60,
      bright: 30,
      rosy: 35,
      glow: 24,
      slim: 22,
      eyes: 20,
      lip: 28,
      blush: 38,
      temp: 6,
    },
    look: { lip: "coral", blush: "round" },
    color: { ev: 0.15, flt: "trong", fltA: 30 },
  },
  {
    name: "Hồ Điệp Mùa Xuân",
    icon: "🦋",
    stickers: [
      {
        type: "emoji",
        emoji: "🦋",
        name: "Bướm xuân",
        anchor: "cheeks",
        scale: 0.9,
        rotation: -15,
        opacity: 0.95,
      },
      {
        type: "emoji",
        emoji: "💎",
        name: "Kim cương trán",
        anchor: "forehead",
        scale: 0.8,
        rotation: 0,
        opacity: 0.9,
      },
    ],
    beauty: {
      smooth: 64,
      bright: 34,
      rosy: 30,
      glow: 30,
      slim: 16,
      eyes: 15,
      lip: 34,
      blush: 32,
      temp: 0,
    },
    look: { lip: "cherry", blush: "peach" },
    color: { ev: 0.15, flt: "am", fltA: 30 },
  },
  {
    name: "Retro Vibe Sài Gòn",
    icon: "🕶️",
    stickers: [
      {
        type: "emoji",
        emoji: "🕶️",
        name: "Kính râm",
        anchor: "nose",
        scale: 1.65,
        rotation: 0,
        opacity: 1,
        offsetY: -14,
      },
      {
        type: "emoji",
        emoji: "⭐",
        name: "Ngôi sao SGT",
        anchor: "cheeks",
        scale: 0.8,
        rotation: 15,
        opacity: 0.9,
      },
    ],
    beauty: {
      smooth: 48,
      bright: 20,
      rosy: 22,
      glow: 18,
      slim: 12,
      eyes: 10,
      lip: 22,
      blush: 24,
      temp: 15,
    },
    look: { lip: "nude", blush: "cold" },
    color: { ev: 0.1, flt: "film", fltA: 45 },
  },
];

let lastAutoIdx = -1;
export function generateAutoFilter() {
  let idx = Math.floor(Math.random() * AUTO_THEMES.length);
  if (idx === lastAutoIdx) idx = (idx + 1) % AUTO_THEMES.length;
  lastAutoIdx = idx;
  const tpl = AUTO_THEMES[idx];
  const stamp = Date.now().toString(36);
  return {
    id: "filter_" + stamp,
    name: tpl.name,
    icon: tpl.icon,
    stickers: tpl.stickers.map((s, i) => ({ ...s, id: `stk_${stamp}_${i}` })),
    beauty: { ...tpl.beauty },
    look: { ...tpl.look },
    color: { ...tpl.color },
  };
}

/** Xuất danh sách filter ra chuỗi JSON để tải về */
export function exportFiltersJson() {
  const list = getCustomFilters();
  return JSON.stringify(list, null, 2);
}

/** Nhập danh sách filter từ tệp JSON */
export function importFiltersJson(jsonStr) {
  try {
    const imported = JSON.parse(jsonStr);
    if (!Array.isArray(imported)) throw new Error("Dữ liệu không phải là danh sách");

    const current = getCustomFilters();
    const map = new Map(current.map((f) => [f.id, f]));

    for (const item of imported) {
      if (item && item.id && item.name) {
        map.set(item.id, { ...item, status: item.status || "local" });
      }
    }

    const merged = Array.from(map.values());
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    window.dispatchEvent(new CustomEvent("sgt_custom_filters_updated"));
    return { success: true, count: imported.length };
  } catch (err) {
    return { success: false, error: err.message };
  }
}
