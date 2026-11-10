/* Lưới tam giác 3D Face Mesh (chuẩn MediaPipe 468 điểm) dùng cho WebGL Shaders.
   Thay thế toàn bộ việc vẽ 2D canvas trên CPU bằng GPU drawArrays/drawElements:
   - Cực kỳ nhẹ (chỉ gửi mảng toạ độ vài KB lên GPU).
   - Ôm khít theo độ cong 3D của môi, má, mắt khi nghiêng mặt hay quay mặt 3/4. */

// Các điểm mốc môi ngoài & môi trong theo thứ tự từ khoé trái (61/78) qua giữa sang khoé phải (291/308)
export const LIP_OUTER_TOP = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291];
export const LIP_INNER_TOP = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
export const LIP_OUTER_BOT = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291];
export const LIP_INNER_BOT = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308];

/** Tạo mảng đỉnh tam giác cho môi (mỗi đỉnh gồm [x, y, lipGrad]):
    lipGrad = 0.0 (viền ngoài môi), 1.0 (lòng môi) giúp shader tự tính gradient ombre nhạt dần ra viền tự nhiên */
export function buildLipMesh(P) {
  if (!P || P.length < 468) return null;
  const vertices = []; // x, y, grad

  function addQuad(p0, p1, p2, p3, g0, g1, g2, g3) {
    // 2 tam giác cho 1 ô tứ giác
    vertices.push(
      p0[0],
      p0[1],
      g0,
      p1[0],
      p1[1],
      g1,
      p2[0],
      p2[1],
      g2,

      p2[0],
      p2[1],
      g2,
      p1[0],
      p1[1],
      g1,
      p3[0],
      p3[1],
      g3,
    );
  }

  // 1. Môi trên
  for (let i = 0; i < LIP_OUTER_TOP.length - 1; i++) {
    const o0 = P[LIP_OUTER_TOP[i]],
      o1 = P[LIP_OUTER_TOP[i + 1]];
    const in0 = P[LIP_INNER_TOP[i]],
      in1 = P[LIP_INNER_TOP[i + 1]];
    // Hệ số độ dày từ khoé miệng ra giữa: giữa môi dày và đậm nhất, 2 khoé miệng mỏng dịu dần
    const w0 = Math.sin((i / 10) * Math.PI);
    const w1 = Math.sin(((i + 1) / 10) * Math.PI);
    addQuad(o0, in0, o1, in1, 0.0, 0.35 + 0.65 * w0, 0.0, 0.35 + 0.65 * w1);
  }

  // 2. Môi dưới
  for (let i = 0; i < LIP_OUTER_BOT.length - 1; i++) {
    const o0 = P[LIP_OUTER_BOT[i]],
      o1 = P[LIP_OUTER_BOT[i + 1]];
    const in0 = P[LIP_INNER_BOT[i]],
      in1 = P[LIP_INNER_BOT[i + 1]];
    const w0 = Math.sin((i / 10) * Math.PI);
    const w1 = Math.sin(((i + 1) / 10) * Math.PI);
    addQuad(o0, in0, o1, in1, 0.0, 0.35 + 0.65 * w0, 0.0, 0.35 + 0.65 * w1);
  }

  return new Float32Array(vertices);
}

// Chỉ số MediaPipe cho mắt, lông mày, viền mặt
export const FACE_LM = {
  OVAL: [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
    148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  ],
  EYE_L: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
  EYE_R: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  BROW_L: [276, 283, 282, 295, 285, 336, 296, 334, 293, 300],
  BROW_R: [46, 53, 52, 65, 55, 107, 66, 105, 63, 70],
  CHEEK_L: 425,
  CHEEK_R: 205,
  NOSE_TIP: 4,
  CHIN: 152,
  FOREHEAD: 10,
};
