/* Ảnh xem trước cho thẻ mẫu trang điểm (như các ô mẫu của Meitu): vẽ bằng canvas rồi giữ lại dạng data URL (mỗi mẫu vẽ một lần).
   Mắt (lông mi, kẻ mắt, phấn mắt, hai mí, kính áp tròng) và má hồng dùng chính hàm vẽ trang điểm thật (makeup.js) trên một con mắt /
   khuôn mặt minh hoạ, nên thẻ giống kết quả trên ảnh. Son môi: đôi môi minh hoạ theo màu + chất son. Tông da: vệt kem nền. */
import { paintEye, paintBlush, paintContour } from "./makeup.js";
import { resolveLook, defaultLook } from "./looks.js";

const S = 112; /* cỡ vẽ (thẻ hiện ~54px, đủ nét trên màn hình mật độ cao) */
const cache = new Map();

const qb = (a, cp, b, n) =>
  Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1),
      u = 1 - t;
    return {
      x: u * u * a.x + 2 * u * t * cp.x + t * t * b.x,
      y: u * u * a.y + 2 * u * t * cp.y + t * t * b.y,
    };
  });
const trace = (c, pts) => pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
const mixHex = (h, w, k) => {
  const a = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)),
    b = [1, 3, 5].map((i) => parseInt(w.slice(i, i + 2), 16));
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",")})`;
};
function skinBg(c) {
  const g = c.createRadialGradient(S / 2, S * 0.55, 6, S / 2, S / 2, S * 0.78);
  g.addColorStop(0, "#fbf1ec");
  g.addColorStop(1, "#efd9cf");
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
}

/* con mắt minh hoạ (mắt phải nhìn thẳng): khoé trong bên trái, khoé ngoài bên phải hơi xếch; bg = false: không phủ nền (vẽ thu nhỏ) */
function eyeArt(c, bg = true) {
  if (bg) skinBg(c);
  const A = { x: 20, y: 66 },
    B = { x: 94, y: 58 };
  const up = qb(A, { x: 52, y: 34 }, B, 9),
    lo = qb(A, { x: 60, y: 82 }, B, 9),
    ic = { x: 57, y: 61 },
    ir = 13.5;
  c.save();
  c.beginPath();
  trace(c, up);
  for (let i = lo.length - 2; i > 0; i--) c.lineTo(lo[i].x, lo[i].y);
  c.closePath();
  c.clip();
  c.fillStyle = "#fdfaf8";
  c.fillRect(0, 0, S, S);
  const ig = c.createRadialGradient(ic.x, ic.y, 2, ic.x, ic.y, ir);
  ig.addColorStop(0, "#2a1a12");
  ig.addColorStop(0.35, "#5a3a28");
  ig.addColorStop(0.8, "#6e4a34");
  ig.addColorStop(1, "#3a2418");
  c.fillStyle = ig;
  c.beginPath();
  c.arc(ic.x, ic.y, ir, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#120a08";
  c.beginPath();
  c.arc(ic.x, ic.y, 5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "rgba(255,255,255,.9)";
  c.beginPath();
  c.arc(ic.x + 4.5, ic.y - 4.5, 2.6, 0, Math.PI * 2);
  c.fill();
  const sh = c.createLinearGradient(0, 36, 0, 54); /* bóng mí trên đổ xuống tròng mắt */
  sh.addColorStop(0, "rgba(110,70,60,.45)");
  sh.addColorStop(1, "rgba(110,70,60,0)");
  c.fillStyle = sh;
  c.fillRect(0, 30, S, 26);
  c.restore();
  c.lineCap = "round";
  c.strokeStyle = "rgba(90,58,50,.6)";
  c.lineWidth = 1.3;
  c.beginPath();
  trace(c, up);
  c.stroke();
  c.strokeStyle = "rgba(160,112,100,.45)";
  c.lineWidth = 1;
  c.beginPath();
  trace(c, lo);
  c.stroke();
  return { up, lo, brow: qb({ x: 16, y: 30 }, { x: 54, y: 10 }, { x: 98, y: 22 }, 10), ic, ir };
}

/* đôi môi minh hoạ: tô màu son theo chất (lì / mịn / bóng / trộn màu) */
function lipArt(c, it) {
  skinBg(c);
  const col = it[2],
    tex = it[3];
  const lips = () => {
    c.beginPath();
    c.moveTo(18, 58);
    c.bezierCurveTo(28, 46, 42, 38, 50, 45);
    c.quadraticCurveTo(56, 41, 62, 45);
    c.bezierCurveTo(70, 38, 84, 46, 94, 58);
    c.bezierCurveTo(86, 80, 70, 88, 56, 88);
    c.bezierCurveTo(42, 88, 26, 80, 18, 58);
    c.closePath();
  };
  c.save();
  lips();
  c.clip();
  if (tex === "ombre") {
    const g = c.createRadialGradient(56, 60, 2, 56, 62, 42);
    g.addColorStop(0, col);
    g.addColorStop(0.35, col);
    g.addColorStop(1, mixHex(col, "#f2c9bd", 0.8));
    c.fillStyle = g;
  } else c.fillStyle = col;
  c.fillRect(0, 0, S, S);
  const sh = c.createLinearGradient(0, 40, 0, 90); /* khối môi: trên tối, dưới sáng dần */
  sh.addColorStop(0, "rgba(0,0,0,.18)");
  sh.addColorStop(0.45, "rgba(0,0,0,0)");
  sh.addColorStop(1, "rgba(0,0,0,.14)");
  c.fillStyle = sh;
  c.fillRect(0, 0, S, S);
  if (tex !== "matte") {
    /* ánh sáng trên môi dưới (bóng thì rõ và sắc) */
    const gl = tex === "gloss";
    const h = c.createRadialGradient(56, 74, 1, 56, 74, gl ? 18 : 22);
    h.addColorStop(0, `rgba(255,255,255,${gl ? 0.85 : 0.35})`);
    h.addColorStop(gl ? 0.35 : 0.2, `rgba(255,255,255,${gl ? 0.55 : 0.18})`);
    h.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = h;
    c.save();
    c.translate(56, 74);
    c.scale(1.5, 0.45);
    c.translate(-56, -74);
    c.fillRect(0, 0, S, S);
    c.restore();
    if (gl) {
      c.fillStyle = "rgba(255,255,255,.7)";
      c.beginPath();
      c.ellipse(70, 50, 5, 1.6, -0.35, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
  c.strokeStyle = "rgba(70,20,24,.35)";
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(20, 59);
  c.bezierCurveTo(36, 63, 46, 60, 56, 62);
  c.bezierCurveTo(66, 60, 76, 63, 92, 59);
  c.stroke();
}

/* lông mày: dáng + màu của mẫu, mắt nhỏ bên dưới cho dễ hình dung */
function browArt(c, it) {
  skinBg(c);
  c.save();
  c.translate(10, 44);
  c.scale(0.78, 0.78);
  eyeArt(c, false);
  c.restore();
  const pts = [
    { x: 100, y: 44 },
    { x: 82, y: 38 },
    { x: 64, y: 37 },
    { x: 46, y: 39 },
    { x: 28, y: 45 } /* mép dưới: đuôi → đầu */,
    { x: 28, y: 33 },
    { x: 46, y: 27 },
    { x: 64, y: 24 },
    { x: 82, y: 27 },
    { x: 100, y: 39 },
  ]; /* mép trên: đầu → đuôi */
  paintEye(
    c,
    {
      up: [
        { x: 26, y: 70 },
        { x: 60, y: 58 },
        { x: 88, y: 66 },
      ],
      lo: [
        { x: 26, y: 70 },
        { x: 58, y: 80 },
        { x: 88, y: 66 },
      ],
      brow: pts,
    },
    { brow: 85 },
    resolveLook({ ...defaultLook(), brow: it[0] }),
  );
}

/* khuôn mặt minh hoạ nhỏ để xem kiểu đánh má hồng / tạo khối (paint vẽ hiệu ứng trong lòng mặt) */
function faceArt(c, paint) {
  c.fillStyle = "#f5f2f0";
  c.fillRect(0, 0, S, S);
  c.fillStyle = "#2b211d";
  c.beginPath();
  c.ellipse(56, 46, 44, 40, 0, Math.PI, 0);
  c.lineTo(100, 100);
  c.lineTo(12, 100);
  c.closePath();
  c.fill();
  const face = () => {
    c.beginPath();
    c.moveTo(27, 50);
    c.bezierCurveTo(27, 22, 85, 22, 85, 50);
    c.bezierCurveTo(85, 80, 70, 100, 56, 100);
    c.bezierCurveTo(42, 100, 27, 80, 27, 50);
    c.closePath();
  };
  face();
  c.fillStyle = "#f8e4d9";
  c.fill();
  c.save();
  face();
  c.clip();
  paint(c);
  c.restore();
  c.fillStyle = "#2b211d";
  c.beginPath();
  c.moveTo(24, 54);
  c.bezierCurveTo(24, 12, 88, 10, 88, 48);
  c.bezierCurveTo(70, 34, 44, 34, 24, 54);
  c.fill(); /* tóc mái */
  c.strokeStyle = "#5a3f33";
  c.lineWidth = 1.6;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(37, 52);
  c.quadraticCurveTo(43, 49, 49, 51);
  c.moveTo(63, 51);
  c.quadraticCurveTo(69, 49, 75, 52);
  c.stroke();
  c.fillStyle = "#2a1d18";
  c.beginPath();
  c.ellipse(44, 60, 4.6, 2.2, 0, 0, Math.PI * 2);
  c.ellipse(68, 60, 4.6, 2.2, 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "rgba(150,100,90,.55)";
  c.lineWidth = 1.1;
  c.beginPath();
  c.moveTo(56, 64);
  c.quadraticCurveTo(54, 71, 52, 75);
  c.moveTo(52, 76);
  c.quadraticCurveTo(56, 78, 60, 76);
  c.stroke();
  c.fillStyle = "#e48a86";
  c.beginPath();
  c.moveTo(48, 84);
  c.quadraticCurveTo(56, 80, 64, 84);
  c.quadraticCurveTo(56, 90, 48, 84);
  c.fill();
}

/* tông da: vệt kem nền trên nền cùng tông */
function toneArt(c, it) {
  c.fillStyle = mixHex(it[2], "#ffffff", 0.55);
  c.fillRect(0, 0, S, S);
  c.lineCap = "round";
  c.strokeStyle = it[2];
  c.lineWidth = 26;
  c.beginPath();
  c.moveTo(26, 80);
  c.bezierCurveTo(44, 50, 64, 86, 88, 40);
  c.stroke();
  c.strokeStyle = "rgba(255,255,255,.55)";
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(30, 70);
  c.bezierCurveTo(46, 48, 62, 76, 82, 42);
  c.stroke();
  if (it[4] > 0.5) {
    /* ánh ngọc trai */
    c.fillStyle = "rgba(255,255,255,.9)";
    [
      [40, 62],
      [58, 70],
      [72, 52],
      [50, 56],
      [80, 46],
    ].forEach(([x, y], k) => {
      c.beginPath();
      c.arc(x, y, k % 2 ? 1.2 : 1.8, 0, Math.PI * 2);
      c.fill();
    });
  }
}

const EYE_CATS = ["lash", "liner", "shadow", "lid", "lens"];

/** data URL ảnh xem trước của mẫu it (một dòng trong LOOKS[cat].items) */
export function thumb(cat, it) {
  const key = cat + ":" + it[0];
  if (cache.has(key)) return cache.get(key);
  let url = "";
  try {
    const cv = document.createElement("canvas");
    cv.width = S;
    cv.height = S;
    const c = cv.getContext("2d");
    if (EYE_CATS.includes(cat)) {
      const e = eyeArt(c),
        L = resolveLook({ ...defaultLook(), [cat]: it[0] }),
        B = { [cat]: 72 };
      if (cat === "shadow") B.lash = 35; /* thêm chút mi cho mắt có hồn */
      paintEye(c, e, B, L);
    } else if (cat === "lip") lipArt(c, it);
    else if (cat === "blush") {
      faceArt(c, (g) =>
        paintBlush(
          g,
          {
            fw: 58,
            ang: 0,
            nose: { x: 56, y: 71 },
            cheeks: [
              { apple: { x: 41, y: 74 }, under: { x: 44, y: 66 }, ear: { x: 28, y: 66 }, side: 1 },
              { apple: { x: 71, y: 74 }, under: { x: 68, y: 66 }, ear: { x: 84, y: 66 }, side: -1 },
            ],
          },
          { c: it[2], shape: it[3] },
          0.8,
        ),
      );
    } else if (cat === "contour") {
      faceArt(c, (g) =>
        paintContour(
          g,
          {
            fw: 58,
            ang: 0,
            bridge: { x: 56, y: 63 },
            tip: { x: 55, y: 74 },
            forehead: { x: 56, y: 44 },
            chin: { x: 56, y: 95 },
            cupid: { x: 56, y: 81 },
            sides: [
              {
                hollow: { x: 35, y: 79 },
                jaw: { x: 34, y: 88 },
                noseSide: { x: 52, y: 67 },
                cheekTop: { x: 40, y: 67 },
                s: 1,
              },
              {
                hollow: { x: 77, y: 79 },
                jaw: { x: 78, y: 88 },
                noseSide: { x: 60, y: 67 },
                cheekTop: { x: 72, y: 67 },
                s: -1,
              },
            ],
          },
          it[0],
          1.4,
        ),
      );
    } else if (cat === "brow") browArt(c, it);
    else if (cat === "tone") toneArt(c, it);
    url = cv.toDataURL("image/png");
  } catch (e) {
    url = "";
  }
  cache.set(key, url);
  return url;
}
