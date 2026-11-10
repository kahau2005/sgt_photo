/* Bộ lọc màu kiểu TikTok / app camera: mỗi bộ lọc là vài thông số (độ sáng, tương phản, độ bão hoà, nhiệt độ màu, sắc hồng,
   độ phai) → một ma trận màu 3×3 + độ lệch, áp trong bước WebGL (beautyGL.js) với độ mạnh 0..1.
   Máy không chạy được WebGL thì dùng ctx.filter của canvas (CSS filter) cho gần giống, nếu trình duyệt hỗ trợ. */

/** [khoá, tên, thông số, màu minh hoạ cho nút] - Tinh chỉnh chuẩn nước màu TikTok / Film 35mm */
export const FILTERS = [
  ["none", "Gốc", {}, ["#d9d9d9", "#8a8a8a"]],
  [
    "trong",
    "Trong trẻo",
    { b: 0.04, c: 1.06, s: 1.1, w: -0.4, tint: 0.35 },
    ["#e0f2fe", "#38bdf8"],
  ],
  ["dao", "Hồng đào", { b: 0.05, c: 1.03, s: 1.15, w: 0.15, tint: 1.25 }, ["#fce7f3", "#f43f5e"]],
  ["nang", "Nắng ấm", { b: 0.03, c: 1.08, s: 1.12, w: 1.25, tint: -0.15 }, ["#fef3c7", "#f59e0b"]],
  [
    "film",
    "Phim xưa",
    { c: 1.04, s: 0.92, w: 0.45, tint: 0.25, fade: 0.75 },
    ["#fef3c7", "#78350f"],
  ],
  [
    "trang",
    "Trắng sáng",
    { b: 0.08, c: 0.96, s: 0.92, w: -0.18, fade: 0.35 },
    ["#ffffff", "#cbd5e1"],
  ],
  ["lanh", "Xanh mát", { b: 0.02, c: 1.08, s: 0.96, w: -1.05 }, ["#cffafe", "#0891b2"]],
  ["ruc", "Rực rỡ", { b: 0.02, c: 1.14, s: 1.28, tint: 0.2 }, ["#fee2e2", "#dc2626"]],
  ["bw", "Đen trắng", { c: 1.22, s: 0, fade: 0.2 }, ["#f8fafc", "#0f172a"]],
];
const BY = Object.fromEntries(FILTERS.map((f) => [f[0], f]));
export const filterName = (k) => (BY[k] || BY.none)[1];

const LW = [0.299, 0.587, 0.114];
const mul = (A, B) =>
  [0, 1, 2].map((r) =>
    [0, 1, 2].map((c) => A[r][0] * B[0][c] + A[r][1] * B[1][c] + A[r][2] * B[2][c]),
  );

/** Ma trận màu của bộ lọc k → { cm: Float32Array(9) theo cột (cho uniformMatrix3fv), co: Float32Array(3) } hoặc null nếu 'Gốc' */
export function filterMatrix(k) {
  const f = BY[k];
  if (!f || k === "none") return null;
  const { b = 0, c = 1, s = 1, w = 0, tint = 0, fade = 0 } = f[2];
  /* độ bão hoà quanh độ sáng (Rec. 601) */
  let M = [0, 1, 2].map((r) => [0, 1, 2].map((col) => (1 - s) * LW[col] + (r === col ? s : 0)));
  /* nhiệt độ màu (ấm: thêm đỏ / bớt xanh dương) + sắc hồng (bớt xanh lá) */
  M = mul(
    [
      [1 + 0.08 * w + 0.03 * tint, 0, 0],
      [0, 1 + 0.015 * w - 0.05 * tint, 0],
      [0, 0, 1 - 0.08 * w + 0.02 * tint],
    ],
    M,
  );
  /* tương phản quanh 0.5, rồi độ phai (nâng vùng tối, giảm vùng sáng) */
  const k2 = c * (1 - 0.12 * fade);
  M = M.map((row) => row.map((x) => x * k2));
  const off = 0.5 * (1 - c) * (1 - 0.12 * fade) + 0.07 * fade + b;
  const co = [off, off, off];
  /* theo cột cho WebGL */
  const cm = new Float32Array([
    M[0][0],
    M[1][0],
    M[2][0],
    M[0][1],
    M[1][1],
    M[2][1],
    M[0][2],
    M[1][2],
    M[2][2],
  ]);
  return { cm, co: new Float32Array(co) };
}

/** CSS filter gần đúng cho canvas 2D (máy không có WebGL); amt 0..1 */
export function filterCss(k, amt) {
  const f = BY[k];
  if (!f || k === "none" || !amt) return "none";
  const { b = 0, c = 1, s = 1, w = 0, tint = 0, fade = 0 } = f[2],
    m = (x) => 1 + (x - 1) * amt;
  return [
    `brightness(${m(1 + b * 1.4)})`,
    `contrast(${m(c * (1 - 0.15 * fade))})`,
    `saturate(${m(s)})`,
    w > 0 || fade > 0 ? `sepia(${(0.12 * Math.max(w, 0) + 0.2 * fade) * amt})` : "",
    w < 0 ? `hue-rotate(${-6 * w * amt}deg)` : "",
    tint > 0 ? `hue-rotate(${-4 * tint * amt}deg)` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
