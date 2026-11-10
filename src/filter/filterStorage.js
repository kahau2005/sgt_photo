/**
 * Filter Storage Module: Quản lý lưu trữ bộ lọc tùy chỉnh
 * Lưu trữ local-first tại localStorage ('sgt_custom_filters').
 * Kiến trúc sẵn sàng mở rộng cho kiểm duyệt quản trị viên và kho filter cộng đồng.
 */

export const STORAGE_KEY = "sgt_custom_filters";

// Filter mẫu mặc định khi chưa có bộ lọc nào được tạo
export const SAMPLE_FILTERS = [
  {
    id: "sgt_sample_stars",
    name: "SGT Ngôi Sao May Mắn",
    icon: "⭐",
    createdAt: new Date().toISOString(),
    status: "local", // 'local' | 'pending' | 'published'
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
    status: "local",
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

/** Lấy danh sách toàn bộ bộ lọc tự tạo */
export function getCustomFilters() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // Khởi tạo mẫu lần đầu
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

/** Lưu hoặc cập nhật một bộ lọc */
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
    // Phát event để Photo Booth cùng tab tự cập nhật ngay
    window.dispatchEvent(new CustomEvent("sgt_custom_filters_updated"));
    return true;
  } catch (err) {
    console.error("[filterStorage] Lỗi lưu filter:", err);
    return false;
  }
}

/** Xóa một bộ lọc theo ID */
export function deleteCustomFilter(id) {
  try {
    const list = getCustomFilters().filter((f) => f.id !== id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent("sgt_custom_filters_updated"));
    return true;
  } catch (err) {
    console.error("[filterStorage] Lỗi xóa filter:", err);
    return false;
  }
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
        map.set(item.id, { ...item, status: "local" });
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

/** Placeholder sẵn sàng kết nối API gửi duyệt lên kho filter cộng đồng */
export async function submitForReview(filterId) {
  // Sau này kết nối API POST /api/filters/submit-review
  return {
    success: true,
    message: "Đã lưu cục bộ. Tính năng kiểm duyệt máy chủ sẽ cập nhật ở phiên bản tiếp theo!",
  };
}
