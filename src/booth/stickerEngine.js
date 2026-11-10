/**
 * Sticker Engine for MediaPipe Face Mesh (468 landmarks)
 * Định vị và vẽ sticker bám theo các điểm mốc giải phẫu khuôn mặt theo thời gian thực (60 FPS).
 */

import { mapper, lerp, off } from "./makeup.js";

// Bảng các điểm neo định vị giải phẫu chuẩn MediaPipe 468
export const FACE_ANCHORS = {
  head: { id: "head", name: "Trên đầu (vương miện, tai mèo)", index: 10, yOffset: -0.55 },
  forehead: { id: "forehead", name: "Giữa trán (ấn đường, hoa văn)", index: 151, yOffset: 0 },
  nose: { id: "nose", name: "Chóp mũi (icon mũi heo, chấm sao)", index: 4, yOffset: 0 },
  cheeks: {
    id: "cheeks",
    name: "Hai gò má (má hồng, logo SGT, tim)",
    index: [205, 425],
    bilateral: true,
  },
  leftEye: { id: "leftEye", name: "Dưới mắt trái (lệ rơi, sao)", index: 374, yOffset: 0.1 },
  rightEye: { id: "rightEye", name: "Dưới mắt phải (lệ rơi, sao)", index: 145, yOffset: 0.1 },
  chin: { id: "chin", name: "Cằm (râu mèo, nốt ruồi duyên)", index: 152, yOffset: 0 },
};

// Cache các đối tượng Image và Sprite để vẽ tức thì trên canvas 60 FPS (0 shadowBlur mỗi frame)
const imgCache = new Map();
const emojiCache = new Map();
let badgeSprite = null;

export function getCachedImage(src) {
  if (!src) return null;
  let entry = imgCache.get(src);
  if (!entry) {
    const im = new Image();
    if (!src.startsWith("data:")) im.crossOrigin = "anonymous";
    entry = { im, ready: false, waiters: [] };
    im.onload = () => {
      entry.ready = true;
      entry.waiters.splice(0).forEach((fn) => fn(im));
    };
    im.onerror = () => {
      entry.waiters.splice(0).forEach((fn) => fn(null));
    };
    im.src = src;
    imgCache.set(src, entry);
  }
  return entry.ready ? entry.im : null;
}

/** Tải trước (preload) ảnh sticker PNG từ Cloudinary về bộ nhớ đệm kiểu TikTok */
export function preloadStickerImage(src) {
  if (!src) return Promise.resolve(null);
  let entry = imgCache.get(src);
  if (entry && entry.ready) return Promise.resolve(entry.im);
  if (!entry) getCachedImage(src);
  entry = imgCache.get(src);
  if (!entry || entry.ready) return Promise.resolve(entry ? entry.im : null);
  return new Promise((resolve) => {
    entry.waiters.push(resolve);
  });
}

function getEmojiSprite(emoji) {
  let cv = emojiCache.get(emoji);
  if (cv) return cv;
  cv = document.createElement("canvas");
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext("2d");
  ctx.font = '96px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = 6;
  ctx.fillText(emoji, 64, 68);
  emojiCache.set(emoji, cv);
  return cv;
}

function getBadgeSprite() {
  if (badgeSprite) return badgeSprite;
  const cv = document.createElement("canvas");
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext("2d");
  ctx.translate(64, 64);
  const r = 54;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = "#b81e20";
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = '900 35px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SGT", 0, 2);
  badgeSprite = cv;
  return cv;
}

/**
 * Tính khoảng cách Euclid giữa 2 điểm
 */
function dist(p1, p2) {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

/**
 * Vẽ một sticker tại vị trí (x, y) với kích thước, góc quay và độ trong suốt
 */
function drawSingleSticker(c, stk, x, y, baseSize, faceAngle, mirror) {
  const scale = stk.scale || 1;
  const size = baseSize * scale;
  const rotRad = ((stk.rotation || 0) * Math.PI) / 180 + faceAngle;
  const opacity = typeof stk.opacity === "number" ? stk.opacity : 1;

  c.save();
  c.translate(x, y);
  c.rotate(rotRad);

  // Khử lật gương khi dùng camera trước để chữ & logo đọc xuôi
  if (mirror) c.scale(-1, 1);

  c.globalAlpha = Math.max(0, Math.min(1, opacity));
  if (stk.blend) c.globalCompositeOperation = stk.blend;

  if (stk.type === "badge_sgt") {
    const sp = getBadgeSprite();
    const d = size * 1.15;
    c.drawImage(sp, -d * 0.5, -d * 0.5, d, d);
  } else if (stk.type === "emoji" && stk.emoji) {
    const sp = getEmojiSprite(stk.emoji);
    const d = size * 1.25;
    c.drawImage(sp, -d * 0.5, -d * 0.5, d, d);
  } else if (stk.url) {
    const img = getCachedImage(stk.url);
    if (img) {
      const nw = img.naturalWidth || img.width || 1;
      const nh = img.naturalHeight || img.height || 1;
      const maxD = Math.max(nw, nh) || 1;
      const dw = size * (nw / maxD);
      const dh = size * (nh / maxD);
      c.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
    }
  }

  c.restore();
}

/**
 * Tính toán tọa độ và kích thước thực tế của sticker trên canvas
 */
export function getStickerCoords(stk, P, rRect, warp = { eyes: 0, slim: 0 }) {
  if (!P || P.length < 468) return null;
  const m = mapper(P, rRect, warp.eyes || 0, warp.slim || 0);
  const pt = (i) => m(i);

  const fw = Math.hypot(pt(454).x - pt(234).x, pt(454).y - pt(234).y);
  if (fw < 10) return null;

  const ang = Math.atan2(pt(263).y - pt(33).y, pt(263).x - pt(33).x);
  const baseUnit = fw * 0.32;
  const size = baseUnit * (stk.scale || 1);
  const anchorKey = stk.anchor || "cheeks";

  if (anchorKey === "cheeks") {
    const rPt = pt(205),
      lPt = pt(425);
    const earR = pt(234),
      earL = pt(454);

    const rx = rPt.x * 0.72 + earR.x * 0.28 + (stk.offsetX || 0) * fw * 0.01;
    const ry = rPt.y * 0.85 + earR.y * 0.15 + (stk.offsetY || 0) * fw * 0.01;
    const lx = lPt.x * 0.72 + earL.x * 0.28 - (stk.offsetX || 0) * fw * 0.01;
    const ly = lPt.y * 0.85 + earL.y * 0.15 + (stk.offsetY || 0) * fw * 0.01;

    return {
      isBilateral: true,
      size,
      ang,
      fw,
      points: [
        { x: rx, y: ry, side: "r" },
        { x: lx, y: ly, side: "l" },
      ],
    };
  }

  let anchorIdx = 10;
  let yOffsetRate = 0;
  if (anchorKey === "head") {
    anchorIdx = 10;
    yOffsetRate = -0.55;
  } else if (anchorKey === "forehead") {
    anchorIdx = 151;
  } else if (anchorKey === "nose") {
    anchorIdx = 4;
  } else if (anchorKey === "chin") {
    anchorIdx = 152;
  } else if (anchorKey === "leftEye") {
    anchorIdx = 374;
  } else if (anchorKey === "rightEye") {
    anchorIdx = 145;
  } else if (typeof stk.landmarkIndex === "number") {
    anchorIdx = stk.landmarkIndex;
  }

  const anchorPt = pt(anchorIdx);
  const posX = anchorPt.x + (stk.offsetX || 0) * fw * 0.01;
  const posY = anchorPt.y + (yOffsetRate + (stk.offsetY || 0) * 0.01) * fw;

  return {
    isBilateral: false,
    size,
    ang,
    fw,
    points: [{ x: posX, y: posY, side: "c" }],
  };
}

/**
 * Tìm điểm neo gần vị trí con trỏ chuột nhất (Magnetic Snapping)
 */
export function findNearestAnchor(mx, my, P, rRect) {
  if (!P || P.length < 468) return null;
  const m = mapper(P, rRect, 0, 0);
  const pt = (i) => m(i);

  const targets = [
    { key: "cheeks", pt: pt(205), name: "Gò má phải" },
    { key: "cheeks", pt: pt(425), name: "Gò má trái" },
    { key: "forehead", pt: pt(151), name: "Trán" },
    { key: "nose", pt: pt(4), name: "Mũi" },
    { key: "chin", pt: pt(152), name: "Cằm" },
    { key: "head", pt: pt(10), name: "Trên đầu" },
    { key: "leftEye", pt: pt(374), name: "Dưới mắt trái" },
    { key: "rightEye", pt: pt(145), name: "Dưới mắt phải" },
  ];

  let nearest = null;
  let minDist = Infinity;

  for (const t of targets) {
    const d = Math.hypot(mx - t.pt.x, my - t.pt.y);
    if (d < minDist) {
      minDist = d;
      nearest = { key: t.key, dist: d, pt: t.pt, name: t.name };
    }
  }

  return {
    ...nearest,
    isSnapped: minDist < 60, // Hút dính khi cách điểm mốc dưới 60px
  };
}

/**
 * Kiểm tra xem vị trí chuột (mx, my) chạm vào sticker nào và chạm vào tay cầm nào
 */
export function hitTestStickers(mx, my, stickers, P, rRect) {
  if (!stickers || !stickers.length || !P) return null;

  for (let i = stickers.length - 1; i >= 0; i--) {
    const stk = stickers[i];
    const coords = getStickerCoords(stk, P, rRect);
    if (!coords) continue;

    const r = coords.size * 0.5;

    for (const p of coords.points) {
      // 1. Kiểm tra nút Xóa (góc trên phải)
      const delX = p.x + r * 0.85;
      const delY = p.y - r * 0.85;
      if (Math.hypot(mx - delX, my - delY) < 18) {
        return { index: i, handle: "delete", point: p };
      }

      // 2. Kiểm tra tay cầm Xoay (đỉnh trên)
      const rotX = p.x;
      const rotY = p.y - r - 22;
      if (Math.hypot(mx - rotX, my - rotY) < 18) {
        return { index: i, handle: "rotate", point: p };
      }

      // 3. Kiểm tra tay cầm Co giãn kích thước (góc dưới phải)
      const scaleX = p.x + r;
      const scaleY = p.y + r;
      if (Math.hypot(mx - scaleX, my - scaleY) < 18) {
        return { index: i, handle: "scale", point: p };
      }

      // 4. Kiểm tra thân sticker (Di chuyển)
      if (Math.hypot(mx - p.x, my - p.y) < r * 1.1) {
        return { index: i, handle: "body", point: p };
      }
    }
  }

  return null;
}

/**
 * Vẽ khung tương tác bao quanh sticker đang chọn
 */
export function drawStickerOverlay(c, stk, P, rRect) {
  if (!c || !stk || !P) return;
  const coords = getStickerCoords(stk, P, rRect);
  if (!coords) return;

  for (const p of coords.points) {
    const half = coords.size * 0.5;
    const rotRad = ((stk.rotation || 0) * Math.PI) / 180 + coords.ang;

    c.save();
    c.translate(p.x, p.y);
    c.rotate(rotRad);

    // 1. Khung viền chọn (Bounding Box)
    c.beginPath();
    c.roundRect(-half - 4, -half - 4, coords.size + 8, coords.size + 8, 8);
    c.lineWidth = 1.5;
    c.strokeStyle = "#00d2d3";
    c.setLineDash([4, 4]);
    c.stroke();
    c.setLineDash([]);

    // 2. Tay cầm xoay ở đỉnh
    c.beginPath();
    c.moveTo(0, -half - 4);
    c.lineTo(0, -half - 22);
    c.strokeStyle = "#00d2d3";
    c.lineWidth = 1.5;
    c.stroke();

    c.beginPath();
    c.arc(0, -half - 22, 6, 0, Math.PI * 2);
    c.fillStyle = "#ffffff";
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = "#00d2d3";
    c.stroke();

    // 3. Tay cầm co giãn ở góc dưới phải
    c.beginPath();
    c.arc(half + 4, half + 4, 6, 0, Math.PI * 2);
    c.fillStyle = "#ffffff";
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = "#00d2d3";
    c.stroke();

    // 4. Nút Xóa ở góc trên phải
    c.beginPath();
    c.arc(half + 4, -half - 4, 8, 0, Math.PI * 2);
    c.fillStyle = "#ff3b5c";
    c.fill();
    c.strokeStyle = "#ffffff";
    c.lineWidth = 1.5;
    c.stroke();

    c.beginPath();
    c.moveTo(half + 1, -half - 7);
    c.lineTo(half + 7, -half - 1);
    c.moveTo(half + 7, -half - 7);
    c.lineTo(half + 1, -half - 1);
    c.strokeStyle = "#ffffff";
    c.lineWidth = 1.5;
    c.stroke();

    c.restore();
  }
}

/**
 * Vẽ toàn bộ sticker tùy chỉnh lên danh sách khuôn mặt
 * @param {CanvasRenderingContext2D} c - Canvas context 2D
 * @param {Array} faces - Danh sách khuôn mặt từ FaceLandmarker
 * @param {Object|number} area - Khung ảnh {x, y, w, h} hoặc số tỉ lệ r
 * @param {Array} stickers - Danh sách sticker của bộ lọc
 * @param {Object} warp - Tham số Mắt to / Thon mặt { eyes, slim }
 * @param {boolean} mirror - Có đang lật gương camera trước không
 * @param {Object|null} reactionFrame - Runtime và thời gian animation, chỉ dùng khi preview tương tác
 */
export function drawCustomStickers(
  c,
  faces,
  area,
  stickers,
  warp = { eyes: 0, slim: 0 },
  mirror = false,
  reactionFrame = null,
) {
  if (!c || !faces || !faces.length || !stickers || !stickers.length) return;

  const isRect = area && typeof area.w === "number";
  const rRect = isRect
    ? area
    : { x: 0, y: 0, w: c.canvas ? c.canvas.width : 720, h: c.canvas ? c.canvas.height : 1280 };

  for (const f of faces) {
    const P = f.p || f.cur;
    if (!P || P.length < 468) continue;

    const m = mapper(P, rRect, warp.eyes || 0, warp.slim || 0);
    const pt = (i) => m(i);

    // Chiều rộng khuôn mặt giữa 2 bên tai
    const fw = Math.hypot(pt(454).x - pt(234).x, pt(454).y - pt(234).y);
    if (fw < 20) continue;

    // Góc nghiêng đầu tính từ 2 khóe mắt
    const ang = Math.atan2(pt(263).y - pt(33).y, pt(263).x - pt(33).x);
    // Kích thước chuẩn tương đối của 1 sticker theo tỉ lệ mặt
    const baseUnit = fw * 0.32;

    for (const stk of stickers) {
      const anchorKey = stk.anchor || "cheeks";
      const reaction =
        reactionFrame && stk.id !== reactionFrame.pausedStickerId
          ? reactionFrame.preview?.id === stk.id
            ? (reactionFrame.preview.sample(stk, reactionFrame.now) ??
              reactionFrame.runtime.sample(f, stk, reactionFrame.now))
            : reactionFrame.runtime.sample(f, stk, reactionFrame.now)
          : null;
      const drawnSticker =
        reaction?.opacity === undefined
          ? stk
          : { ...stk, opacity: (stk.opacity ?? 1) * reaction.opacity };
      const animatedUnit = baseUnit * (reaction?.scale ?? 1);
      const lift = fw * (reaction?.lift ?? 0);

      if (anchorKey === "cheeks") {
        // Vẽ 2 bên gò má đối xứng
        const rPt = pt(205); // má phải
        const lPt = pt(425); // má trái
        const earR = pt(234);
        const earL = pt(454);

        const rx = rPt.x * 0.72 + earR.x * 0.28 + (stk.offsetX || 0) * fw * 0.01;
        const ry = rPt.y * 0.85 + earR.y * 0.15 + (stk.offsetY || 0) * fw * 0.01;
        const lx = lPt.x * 0.72 + earL.x * 0.28 - (stk.offsetX || 0) * fw * 0.01;
        const ly = lPt.y * 0.85 + earL.y * 0.15 + (stk.offsetY || 0) * fw * 0.01;

        drawSingleSticker(c, drawnSticker, rx, ry - lift, animatedUnit, ang, mirror);
        drawSingleSticker(c, drawnSticker, lx, ly - lift, animatedUnit, ang, mirror);
      } else {
        let anchorIdx = 10;
        let yOffsetRate = 0;

        if (anchorKey === "head") {
          anchorIdx = 10;
          yOffsetRate = -0.55;
        } else if (anchorKey === "forehead") {
          anchorIdx = 151;
        } else if (anchorKey === "nose") {
          anchorIdx = 4;
        } else if (anchorKey === "chin") {
          anchorIdx = 152;
        } else if (anchorKey === "leftEye") {
          anchorIdx = 374;
        } else if (anchorKey === "rightEye") {
          anchorIdx = 145;
        } else if (typeof stk.landmarkIndex === "number") {
          anchorIdx = stk.landmarkIndex;
        }

        const anchorPt = pt(anchorIdx);
        const posX = anchorPt.x + (stk.offsetX || 0) * fw * 0.01;
        const posY = anchorPt.y + (yOffsetRate + (stk.offsetY || 0) * 0.01) * fw;

        drawSingleSticker(c, drawnSticker, posX, posY - lift, animatedUnit, ang, mirror);
      }
    }
  }
}

/**
 * Vẽ khung màng lưới các điểm neo (Landmark Wireframe) để người dùng dễ quan sát khi thiết kế
 */
export function drawAnchorWireframe(c, faces, area, activeAnchor = null, mirror = false) {
  if (!c || !faces || !faces.length) return;

  const isRect = area && typeof area.w === "number";
  const rRect = isRect
    ? area
    : { x: 0, y: 0, w: c.canvas ? c.canvas.width : 720, h: c.canvas ? c.canvas.height : 1280 };

  for (const f of faces) {
    const P = f.p || f.cur;
    if (!P || P.length < 468) continue;

    const m = mapper(P, rRect, 0, 0);
    const pt = (i) => m(i);

    const keyPoints = [
      { id: "head", idx: 10, label: "Đầu" },
      { id: "forehead", idx: 151, label: "Trán" },
      { id: "nose", idx: 4, label: "Mũi" },
      { id: "cheeks", idx: 205, label: "Má R" },
      { id: "cheeks", idx: 425, label: "Má L" },
      { id: "chin", idx: 152, label: "Cằm" },
      { id: "leftEye", idx: 374, label: "Mắt T" },
      { id: "rightEye", idx: 145, label: "Mắt P" },
    ];

    for (const kp of keyPoints) {
      const p = pt(kp.idx);
      const isActive = activeAnchor === kp.id;

      c.save();
      c.beginPath();
      c.arc(p.x, p.y, isActive ? 9 : 5, 0, Math.PI * 2);
      c.fillStyle = isActive ? "#00e676" : "rgba(255, 255, 255, 0.75)";
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = isActive ? "#ffffff" : "rgba(0, 0, 0, 0.6)";
      c.stroke();

      if (isActive) {
        c.beginPath();
        c.arc(p.x, p.y, 16, 0, Math.PI * 2);
        c.strokeStyle = "rgba(0, 230, 118, 0.6)";
        c.lineWidth = 2;
        c.stroke();
      }

      c.font = '700 10px "Be Vietnam Pro", sans-serif';
      c.fillStyle = "#ffffff";
      c.textAlign = "center";

      // Khử lật chữ khi canvas đang ở chế độ đảo gương camera
      if (mirror) {
        c.save();
        c.translate(p.x, p.y - (isActive ? 18 : 10));
        c.scale(-1, 1);
        c.fillText(kp.label, 0, 0);
        c.restore();
      } else {
        c.fillText(kp.label, p.x, p.y - (isActive ? 18 : 10));
      }
      c.restore();
    }
  }
}
