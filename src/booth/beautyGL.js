/* Bộ làm đẹp WebGL chuyển tiếp sang AR Beauty Engine thế hệ mới (beauty/beautyCore.js).
   Giữ nguyên giao diện API và các định nghĩa LM để tương thích 100% với toàn bộ hệ thống Photo Booth:
   - LM: Chỉ số các mốc mặt MediaPipe 478.
   - foreheadOval: Hàm nới trán lên chân tóc.
   - render: Gọi trực tiếp renderBeauty (chuẩn Open-Source WebGL 60 FPS, không lag). */

import { renderBeauty } from "./beauty/beautyCore.js";

export const LM = {
  OVAL: [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
    148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  ],
  EYL: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
  EYR: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  BRL: [276, 283, 282, 295, 285, 336, 296, 334, 293, 300],
  BRR: [46, 53, 52, 65, 55, 107, 66, 105, 63, 70],
  OUT: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185],
  IN: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191],
};

/** Viền mặt nới lên tới chân tóc */
export function foreheadOval(P, k, aspect) {
  const top = P[10],
    chin = P[152];
  let ux = top[0] - chin[0],
    uy = (top[1] - chin[1]) * aspect;
  const len = Math.hypot(ux, uy) || 1;
  ux /= len;
  uy /= len;
  const cx = (top[0] + chin[0]) / 2,
    cy = (top[1] + chin[1]) / 2;
  return LM.OVAL.map((i) => {
    const p = P[i],
      t = ((p[0] - cx) * ux + (p[1] - cy) * aspect * uy) / (len / 2);
    const w = t > 0.15 ? Math.pow((t - 0.15) / 0.85, 1.4) : 0,
      push = w * k * len;
    return [p[0] + ux * push, p[1] + (uy * push) / aspect];
  });
}

/** Hàm render làm đẹp GPU thế hệ mới: 60 FPS, không lag */
export function render(o) {
  return renderBeauty(o);
}

export const ok = () => true;
