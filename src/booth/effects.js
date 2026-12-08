/* Hiệu ứng AR & Filter kiểu TikTok:
   - "none": Gốc / Không hiệu ứng
   - "beauty": Glow Xinh (Filter làm đẹp ví dụ: mịn da, sáng hồng, son đào, mắt to, thon gọn)
   - "saigontrade": Saigon Trade Event (Icon logo Saigon Trade trên 2 gò má + làm đẹp tiêu chuẩn)
   Tối ưu hóa hiệu năng di động:
   - Lưu đệm (Sprite Cache) huy hiệu Saigon Trade 256x256px một lần duy nhất, loại bỏ hoàn toàn shadowBlur mỗi frame.
*/

import { mapper, lerp, off } from "./makeup.js";
import { getCustomFilters } from "../filter/filterStorage.js";
import { drawCustomStickers } from "./stickerEngine.js";

export const BUILTIN_EFFECTS = [
  {
    id: "none",
    name: "Gốc",
    sub: "Tự nhiên",
    icon: "none",
  },
  {
    id: "natural",
    name: "Nhẹ Nhàng",
    sub: "Thanh thuần",
    icon: "natural",
    preset: {
      B: {
        smooth: 38,
        bright: 18,
        rosy: 22,
        glow: 15,
        slim: 10,
        eyes: 8,
        lip: 32,
        blush: 24,
      },
      look: {
        lip: "rose" /* Hồng đất nhẹ nhàng */,
        blush: "round" /* Má hồng tròn phớt nhẹ */,
      },
      flt: "none",
      fltA: 0,
    },
  },
  {
    id: "beauty",
    name: "Glow Xinh",
    sub: "Làm đẹp mẫu",
    icon: "sparkle",
    preset: {
      B: {
        smooth: 65,
        bright: 35,
        rosy: 35,
        glow: 30,
        slim: 20,
        eyes: 18,
        lip: 50,
        blush: 45,
      },
      look: {
        lip: "peach" /* Đào căng bóng */,
        blush: "peach" /* Má đào */,
      },
      flt: "trong" /* Bộ lọc Trong trẻo */,
      fltA: 40,
    },
  },
  {
    id: "saigontrade",
    name: "Saigon Trade",
    sub: "Icon 2 má + đẹp",
    icon: "sgt",
    preset: {
      B: {
        smooth: 50,
        bright: 25,
        rosy: 30,
        glow: 20,
        slim: 14,
        eyes: 12,
        lip: 20 /* Môi nhạt nhẹ tự nhiên */,
        blush: 30,
      },
      look: {
        lip: "rose" /* Hồng đất nhẹ nhàng */,
        blush: "round" /* Hồng tròn tự nhiên */,
      },
      flt: "none",
      fltA: 0,
    },
  },
];

export function getCustomEffects() {
  try {
    const custom = getCustomFilters();
    return custom.map((f) => ({
      id: f.id,
      name: f.name || "Bộ lọc",
      sub: "Tùy chỉnh",
      icon: f.icon || "✨",
      isCustom: true,
      stickers: f.stickers || [],
      preset: {
        B: { ...f.beauty },
        look: { ...f.look },
        flt: (f.color && f.color.flt) || "none",
        fltA: (f.color && f.color.fltA) || 0,
        ev: (f.color && f.color.ev) || 0,
      },
    }));
  } catch (e) {
    return [];
  }
}

let cachedEffects = null;
let cachedEffectMap = null;

export function invalidateEffectsCache() {
  cachedEffects = null;
  cachedEffectMap = null;
}

if (typeof window !== "undefined") {
  window.addEventListener("sgt_custom_filters_updated", invalidateEffectsCache);
  window.addEventListener("storage", invalidateEffectsCache);
}

export function getAllEffects() {
  if (cachedEffects) return cachedEffects;
  cachedEffects = [...BUILTIN_EFFECTS, ...getCustomEffects()];
  cachedEffectMap = new Map(cachedEffects.map((e) => [e.id, e]));
  return cachedEffects;
}

export const EFFECTS = getAllEffects();

export const getEffect = (id) => {
  if (!cachedEffectMap) getAllEffects();
  return cachedEffectMap.get(id) || BUILTIN_EFFECTS[0];
};

// Bộ đệm Sprite 256x256 cho huy hiệu Saigon Trade (vẽ 1 lần, dùng mãi mãi ở 60 FPS)
let sgtBadgeSprite = null;

function getSgtBadgeSprite() {
  if (sgtBadgeSprite) return sgtBadgeSprite;
  const size = 256;
  const half = size / 2;
  const r = 80; // r * 1.6 = 128 = half
  const cv = document.createElement("canvas");
  cv.width = size;
  cv.height = size;
  const c = cv.getContext("2d");

  c.translate(half, half);

  // 1. Phấn má hồng đào ửng nhẹ phía dưới sticker (hòa hợp tự nhiên vào gò má)
  const blush = c.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 1.6);
  blush.addColorStop(0, "rgba(244, 114, 138, 0.38)");
  blush.addColorStop(0.65, "rgba(244, 114, 138, 0.18)");
  blush.addColorStop(1, "rgba(244, 114, 138, 0)");
  c.beginPath();
  c.arc(0, 0, r * 1.6, 0, Math.PI * 2);
  c.fillStyle = blush;
  c.fill();

  // 2. Đổ bóng mờ cho sticker dán nổi 3D (chỉ tính 1 lần duy nhất khi tạo sprite)
  c.shadowColor = "rgba(0, 0, 0, 0.28)";
  c.shadowBlur = r * 0.28;
  c.shadowOffsetY = r * 0.1;

  // 3. Viền ngoài màu trắng tinh khiết
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.fillStyle = "#ffffff";
  c.fill();
  c.shadowColor = "transparent";
  c.shadowBlur = 0;
  c.shadowOffsetY = 0;

  // 4. Vòng tròn nền đỏ thương hiệu Saigon Trade (#b81e20)
  c.beginPath();
  c.arc(0, 0, r * 0.9, 0, Math.PI * 2);
  c.fillStyle = "#b81e20";
  c.fill();

  // 5. Vòng chỉ vàng gold hoàng gia (#f6d365)
  c.beginPath();
  c.arc(0, 0, r * 0.85, 0, Math.PI * 2);
  c.lineWidth = r * 0.045;
  c.strokeStyle = "rgba(246, 211, 101, 0.9)";
  c.stroke();

  // 6. Biểu tượng 2 mũi tên giao thương Saigon Trade
  const s = (r * 0.68) / 40;
  c.save();
  c.translate(-20 * s, -23.5 * s);
  c.scale(s, s);
  c.strokeStyle = "#ffffff";
  c.lineWidth = 3.2;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  c.moveTo(18, 10.5);
  c.lineTo(9.5, 18);
  c.lineTo(30.5, 18);
  c.moveTo(9.5, 21.5);
  c.lineTo(30.5, 21.5);
  c.lineTo(22, 29.5);
  c.stroke();
  c.restore();

  // 7. Chữ SAIGON TRADE sắc nét
  c.fillStyle = "#ffffff";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `800 ${Math.round(r * 0.27)}px "Be Vietnam Pro", system-ui, sans-serif`;
  c.fillText("SAIGON", 0, r * 0.33);
  c.font = `700 ${Math.round(r * 0.22)}px "Be Vietnam Pro", system-ui, sans-serif`;
  c.fillText("TRADE", 0, r * 0.6);

  // 8. Đốm sáng phản chiếu bóng kính (Gloss Lustre Sheen)
  const gloss = c.createLinearGradient(-r * 0.6, -r * 0.75, 0, 0);
  gloss.addColorStop(0, "rgba(255, 255, 255, 0.45)");
  gloss.addColorStop(1, "rgba(255, 255, 255, 0)");
  c.beginPath();
  c.arc(0, 0, r * 0.78, -Math.PI * 0.75, -Math.PI * 0.15);
  c.lineWidth = r * 0.11;
  c.strokeStyle = gloss;
  c.stroke();

  sgtBadgeSprite = cv;
  return cv;
}

/** Vẽ huy hiệu sự kiện Saigon Trade lên 1 bên má bằng Sprite phần cứng siêu tốc */
function drawSaigonTradeBadge(c, x, y, r, ang, mirror) {
  if (r < 4) return;
  c.save();
  c.translate(x, y);

  if (mirror) {
    c.scale(-1, 1);
    c.rotate(-ang);
  } else {
    c.rotate(ang);
  }

  const sprite = getSgtBadgeSprite();
  const span = r * 1.6;
  c.drawImage(sprite, -span, -span, span * 2, span * 2);

  c.restore();
}

/** Vẽ icon Saigon Trade lên 2 bên má của tất cả các khuôn mặt */
export function drawSaigonTradeCheeks(c, faces, r, warp, mirror = false) {
  if (!faces || !faces.length) return;
  for (const f of faces) {
    const P = f.p || f.cur;
    if (!P || P.length < 468) continue;
    const m = mapper(P, r, warp.eyes, warp.slim),
      pt = (i) => m(i);
    const fw = Math.hypot(pt(454).x - pt(234).x, pt(454).y - pt(234).y);
    const ang = Math.atan2(pt(263).y - pt(33).y, pt(263).x - pt(33).x);
    const dn = { x: -Math.sin(ang), y: Math.cos(ang) };

    const cheeks = [
      [205, 234, 1],
      [425, 454, -1],
    ].map(([ch, ear, side]) => {
      const wCheek = Math.hypot(pt(ear).x - pt(ch).x, pt(ear).y - pt(ch).y);
      const sc = Math.min(1.0, Math.max(0.4, wCheek / (fw * 0.32)));
      return {
        pos: off(lerp(pt(ch), pt(ear), 0.2), dn, -fw * 0.012),
        side,
        sc,
      };
    });

    for (const ch of cheeks) {
      drawSaigonTradeBadge(c, ch.pos.x, ch.pos.y, fw * 0.088 * ch.sc, ang, mirror);
    }
  }
}

/** Vẽ toàn bộ sticker (Saigon Trade hoặc sticker tùy chỉnh) của hiệu ứng đang chọn */
export function drawEffectStickers(
  c,
  faces,
  area,
  warp,
  effectId,
  mirror = false,
  reactionFrame = null,
) {
  if (effectId === "saigontrade") {
    drawSaigonTradeCheeks(c, faces, area, warp, mirror);
    return;
  }
  const ef = getEffect(effectId);
  if (ef && ef.stickers && ef.stickers.length) {
    drawCustomStickers(c, faces, area, ef.stickers, warp, mirror, reactionFrame);
  }
}
