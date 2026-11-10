/* Trang điểm vẽ thêm lên ảnh sau bước làm đẹp, theo bảng trang điểm kiểu Meitu (mẫu ở looks.js):
   má hồng (tròn / xếch / sát dưới mắt / ngang qua mũi), chi tiết mắt (lông mi 7 kiểu, kẻ mắt 5 kiểu, phấn mắt lì / có nhũ, mắt cười,
   hai mí, kính áp tròng), lông mày, tạo khối, che quầng thâm. Son môi và tông da nằm trong WebGL (beautyGL.js).
   Vẽ theo 478 điểm mốc MediaPipe (toạ độ 0..1 của ảnh nguồn) lên đúng vùng ảnh đã vẽ r = {x, y, w, h}, trong cùng phép lật gương
   và vùng cắt của ảnh (nên luôn khớp khuôn mặt). Điểm mốc quanh mắt được dời theo hiệu ứng Mắt to / Thon mặt của WebGL
   để mi, kẻ mắt nằm đúng mí đã phóng. Mức từng hiệu ứng 0..100 ở B[mục]. Ảnh xem trước của các mẫu (thumbs.js) dùng chung
   paintEye / paintBlush trên một con mắt / khuôn mặt vẽ sẵn nên giống hệt kết quả thật. */
import { LM } from "./beautyGL.js";

/* mí trên / dưới từ khoé trong → khoé ngoài */
const UP = {
  r: [133, 173, 157, 158, 159, 160, 161, 246, 33],
  l: [362, 398, 384, 385, 386, 387, 388, 466, 263],
};
const LO = {
  r: [133, 155, 154, 153, 145, 144, 163, 7, 33],
  l: [362, 382, 381, 380, 374, 373, 390, 249, 263],
};
const EYE = { r: LM.EYR, l: LM.EYL };
const BROW = { r: LM.BRR, l: LM.BRL };

export const MAKEUP_KEYS = ["blush", "shadow", "aegyo", "contour", "eyebag"];
export const hasMakeup = (B) => MAKEUP_KEYS.some((k) => B[k] > 0);

const rgba = (hex, a) =>
  `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
const lumHex = (hex) =>
  (parseInt(hex.slice(1, 3), 16) * 0.299 +
    parseInt(hex.slice(3, 5), 16) * 0.587 +
    parseInt(hex.slice(5, 7), 16) * 0.114) /
  255;
export const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const norm = (x, y) => {
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp01 = (u) => Math.min(0.99, Math.max(0.01, u));
const sstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const off = (p, v, k) => ({ x: p.x + v.x * k, y: p.y + v.y * k });

/** Điểm mốc (0..1) → toạ độ vẽ, kèm dời theo Mắt to (cùng công thức với shader FS_B, giải ngược vài vòng) và Thon mặt xoay theo góc nghiêng */
export function mapper(P, r, warpEyes, warpSlim) {
  const toPx = (p) => {
    if (!p) return { x: r.x, y: r.y };
    const px = typeof p[0] === "number" ? p[0] : typeof p.x === "number" ? p.x : 0;
    const py = typeof p[1] === "number" ? p[1] : typeof p.y === "number" ? p.y : 0;
    return { x: r.x + px * r.w, y: r.y + py * r.h };
  };
  const eyes = [
    { out: 263, inn: 362 }, // trái (left eye)
    { out: 33, inn: 133 }, // phải (right eye)
  ].map(({ out, inn }) => {
    const pOut = toPx(P[out]),
      pInn = toPx(P[inn]);
    return {
      x: (pOut.x + pInn.x) / 2,
      y: (pOut.y + pInn.y) / 2,
      R: Math.max(4, Math.hypot(pOut.x - pInn.x, pOut.y - pInn.y) * 1.45),
    };
  });

  const p33 = toPx(P[33]),
    p263 = toPx(P[263]);
  const eyeMid = {
    x: (p33.x + p263.x) / 2,
    y: (p33.y + p263.y) / 2,
  };
  const chinPt = toPx(P[152]);
  const vdx = chinPt.x - eyeMid.x,
    vdy = chinPt.y - eyeMid.y;
  const faceLen = Math.hypot(vdx, vdy) || 1;
  const udx = vdx / faceLen,
    udy = vdy / faceLen; /* vector đơn vị dọc trục mặt (chỉ xuống) */
  const urx = udy,
    ury = -udx; /* vector đơn vị vuông góc trục mặt (chỉ sang phải, khớp FS_B) */
  const p454 = toPx(P[454]),
    p234 = toPx(P[234]);
  const fw = Math.hypot(p454.x - p234.x, p454.y - p234.y) || 1;
  const y0 = faceLen * 0.15,
    y1 = faceLen,
    y2 = faceLen * 1.15;

  return (i) => {
    let q = toPx(P[i]);
    if (warpSlim > 0) {
      /* thon mặt: co về trục mặt xoay ở vùng dưới mắt theo toạ độ mặt */
      const dx = q.x - eyeMid.x,
        dy = q.y - eyeMid.y;
      const yf = dx * udx + dy * udy;
      const xf = dx * urx + dy * ury;
      let wy = 0;
      if (yf > y0) {
        if (yf <= y1) {
          const t = (yf - y0) / (y1 - y0);
          wy = t * t * (3 - 2 * t);
        } else if (yf < y2) {
          wy = Math.max(0, 1 - (yf - y1) / (y2 - y1));
        }
      }
      const absXf = Math.abs(xf);
      const minX = fw * 0.35,
        maxX = fw * 0.75;
      const wx = 1 - Math.min(1, Math.max(0, (absXf - minX) / (maxX - minX)));
      const deform = xf - xf / (1 + warpSlim * 0.12 * wy * wx);
      q = { x: q.x - urx * deform, y: q.y - ury * deform };
    }
    if (warpEyes > 0) {
      /* mắt to: điểm nguồn s hiện ở bán kính r với s = r·(1 − E·0.28·(1 − r²/R²)²) */
      for (const e of eyes) {
        const dx = q.x - e.x,
          dy = q.y - e.y,
          s = Math.hypot(dx, dy);
        if (s >= e.R || s < 1e-3) continue;
        let ro = s;
        for (let k = 0; k < 6; k++) {
          const qq = 1 - (ro / e.R) ** 2;
          ro = s / (1 - warpEyes * 0.28 * qq * qq);
        }
        q = { x: e.x + (dx / s) * ro, y: e.y + (dy / s) * ro };
      }
    }
    return q;
  };
}

/** Điểm trên đường gấp khúc theo tỉ lệ độ dài t (0..1) */
function along(pts, t) {
  const seg = [];
  let L = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    seg.push(d);
    L += d;
  }
  let need = t * L;
  for (let i = 0; i < seg.length; i++) {
    if (need <= seg[i] || i === seg.length - 1)
      return lerp(pts[i], pts[i + 1], seg[i] ? Math.min(1, need / seg[i]) : 0);
    need -= seg[i];
  }
  return pts[pts.length - 1];
}

/** Hệ trục của một mắt: độ rộng, hướng ra khoé ngoài (t), hướng lên (n: phía lông mày) */
function eyeAxes(up, lo) {
  const a = up[0],
    b = up[up.length - 1],
    ew = Math.hypot(b.x - a.x, b.y - a.y) || 1,
    t = norm(b.x - a.x, b.y - a.y);
  let n = { x: -t.y, y: t.x };
  const um = up[Math.floor(up.length / 2)],
    lm = lo[Math.floor(lo.length / 2)];
  if ((um.x - lm.x) * n.x + (um.y - lm.y) * n.y < 0) n = { x: -n.x, y: -n.y };
  return { ew, t, n };
}

/* số ngẫu nhiên cố định theo chỉ số (sợi mi không nhảy giữa các khung hình) */
const rnd = (k) => {
  const x = Math.sin(k * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const trace = (c, pts) => pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));

/* vẽ "bóng mờ" của một hình (tô hoặc nét): hình thật đẩy ra ngoài khung, bóng dời ngược về đúng chỗ nên mép tự mờ dần.
   shadowOffset tính theo điểm ảnh thật, không theo phép biến đổi (lật gương) nên đổi dấu theo hệ số a của ma trận */
function soft(c, op, col, blur, pts, close, stroke) {
  const far = 20000,
    a = (c.getTransform ? c.getTransform().a : 1) || 1;
  c.save();
  c.globalCompositeOperation = op;
  c.shadowColor = col;
  c.shadowBlur = Math.max(1, blur);
  c.shadowOffsetX = far;
  c.translate(-far / a, 0);
  c.beginPath();
  trace(c, pts);
  if (close) c.closePath();
  if (stroke) {
    c.lineWidth = stroke;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.strokeStyle = "#000";
    c.stroke();
  } else {
    c.fillStyle = "#000";
    c.fill();
  }
  c.restore();
}

/** vệt mềm hình elip (gradient toả tròn) tại tâm (x, y), bán kính rx × ry, xoay góc a; core: phần lõi giữ đậm (0..1) trước khi nhạt dần;
    core = 'soft': nhạt dần đều từ tâm như phấn tán (gần dạng chuông) */
function blob(c, x, y, rx, ry, a, col, op, core = 0) {
  c.save();
  c.globalCompositeOperation = op;
  c.translate(x, y);
  c.rotate(a);
  c.scale(rx, ry);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1),
    al = +col.match(/([\d.]+)\)$/)[1],
    at = (k) => col.replace(/[\d.]+\)$/, (al * k).toFixed(4) + ")");
  if (core === "soft")
    [
      [0, 1],
      [0.3, 0.86],
      [0.55, 0.52],
      [0.78, 0.18],
      [1, 0],
    ].forEach(([s, k]) => g.addColorStop(s, at(k)));
  else {
    g.addColorStop(0, col);
    if (core > 0) g.addColorStop(core, col);
    g.addColorStop(1, at(0));
  }
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, 1, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/* ---------- lông mi ----------
   n sợi; len: độ dài; peak: chỗ dài nhất (0 khoé trong → 1 khoé ngoài; outer = dài dần ra đuôi); fan: độ xoè ra đuôi; w: độ dày sợi;
   base: độ đậm chân mi; clump: số sợi gom thành một chùm nhọn (0 = sợi rời); low / lowLen / lowSpike: mi dưới */
const LASH = {
  natural: { n: 24, len: 1, peak: 0.55, fan: 1.25, w: 1, base: 1 },
  thick: { n: 32, len: 1.3, peak: 0.55, fan: 1.25, w: 1.45, base: 1.4 },
  korean: {
    n: 33,
    len: 1.15,
    peak: 0.6,
    fan: 1.1,
    w: 1.05,
    base: 1.2,
    clump: 3,
    low: 7,
    lowLen: 0.75,
  } /* mi bó Hàn: sợi gom chùm */,
  fox: {
    n: 28,
    len: 1.35,
    outer: true,
    fan: 2.1,
    w: 1.15,
    base: 1.5,
  } /* hồ ly: dồn ra đuôi, xếch */,
  fairy: {
    n: 24,
    len: 1.25,
    peak: 0.5,
    fan: 1.3,
    w: 0.95,
    base: 1,
    clump: 3,
    low: 15,
    lowLen: 1.2,
    lowSpike: true,
  } /* mi tiên */,
  witch: {
    n: 44,
    len: 1.6,
    peak: 0.72,
    fan: 1.7,
    w: 1.75,
    base: 2.4,
    low: 9,
    lowLen: 1,
  } /* phù thuỷ: dày, dài, đậm */,
};
/* Mi thật hơn: mỗi sợi là một shape Bézier thuôn từ chân đến ngọn, thay vì stroke có độ dày đều. */
const REAL_LASH = {
  natural: { n: 38, len: 0.82, peak: 0.58, fan: 0.82, w: 0.72, base: 0.65 },
  thick: { n: 50, len: 1.02, peak: 0.58, fan: 0.9, w: 1.05, base: 0.95, volume: true },
  korean: {
    n: 42,
    len: 0.95,
    peak: 0.62,
    fan: 0.78,
    w: 0.82,
    base: 0.78,
    clump: 3,
    spike: 1.28,
    low: 7,
    lowLen: 0.62,
  },
  fox: { n: 42, len: 1.05, outer: true, fan: 1.45, w: 0.86, base: 0.9 },
  fairy: {
    n: 39,
    len: 1.08,
    peak: 0.52,
    fan: 0.95,
    w: 0.72,
    base: 0.68,
    clump: 3,
    spike: 1.4,
    low: 12,
    lowLen: 0.9,
  },
  witch: {
    n: 56,
    len: 1.28,
    peak: 0.7,
    fan: 1.25,
    w: 1.22,
    base: 1.25,
    volume: true,
    low: 9,
    lowLen: 0.75,
  },
};
function lashesReal(c, up, lo, lv, st) {
  const p = REAL_LASH[st] || REAL_LASH.natural,
    { ew, t, n } = eyeAxes(up, lo);
  const alpha = Math.min(0.82, (0.3 + 0.34 * lv) * (st === "witch" ? 1.12 : 1));
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  c.strokeStyle = `rgba(18,11,12,${alpha * 0.7})`;
  c.lineWidth = Math.max(0.35, ew * 0.0045 * (0.45 + lv) * p.base);
  c.beginPath();
  trace(c, up);
  c.stroke();
  const L0 = ew * (0.032 + 0.072 * lv) * p.len;
  /* Fox-eye đạt đỉnh trước khoé ngoài rồi hạ nhẹ; doll/fairy đạt đỉnh ở giữa. */
  const prof = (u) =>
    p.outer
      ? u < 0.86
        ? 0.18 + 0.95 * sstep(0.06, 0.86, u)
        : 1.13 - 0.35 * sstep(0.86, 1, u)
      : 0.28 + 0.74 * Math.exp(-(((u - p.peak) / 0.35) ** 2));
  const direction = (u, j, normal = n) => {
    const fan = (u - 0.42) * p.fan + (rnd(j) - 0.5) * 0.18;
    return norm(normal.x + t.x * fan, normal.y + t.y * fan);
  };
  const strand = (b, d, len, width, curl, a) => {
    const side = { x: -d.y, y: d.x },
      tip = off(b, d, len);
    const c1 = {
      x: b.x + d.x * len * 0.34 + curl.x * len * 0.1,
      y: b.y + d.y * len * 0.34 + curl.y * len * 0.1,
    };
    const c2 = {
      x: b.x + d.x * len * 0.76 + curl.x * len * 0.17,
      y: b.y + d.y * len * 0.76 + curl.y * len * 0.17,
    };
    c.fillStyle = `rgba(17,10,11,${a})`;
    c.beginPath();
    c.moveTo(b.x + side.x * width, b.y + side.y * width);
    c.bezierCurveTo(
      c1.x + side.x * width * 0.72,
      c1.y + side.y * width * 0.72,
      c2.x + side.x * width * 0.22,
      c2.y + side.y * width * 0.22,
      tip.x,
      tip.y,
    );
    c.bezierCurveTo(
      c2.x - side.x * width * 0.22,
      c2.y - side.y * width * 0.22,
      c1.x - side.x * width * 0.72,
      c1.y - side.y * width * 0.72,
      b.x - side.x * width,
      b.y - side.y * width,
    );
    c.closePath();
    c.fill();
  };
  for (let k = 1; k < p.n; k++) {
    let u,
      guide,
      lengthBoost = 1;
    if (p.clump) {
      const g = Math.floor(k / p.clump),
        slot = k % p.clump,
        groups = Math.ceil(p.n / p.clump);
      guide = clamp01((g + 0.5) / groups);
      u = clamp01(guide + (slot - (p.clump - 1) / 2) * 0.013);
      lengthBoost = slot === Math.floor(p.clump / 2) ? p.spike : 0.72 + 0.12 * rnd(k + 8);
    } else {
      u = clamp01((k + (rnd(k) - 0.5) * 0.52) / p.n);
      guide = u;
    }
    const b = along(up, u),
      d = direction(guide, k + 90),
      len = L0 * prof(guide) * (0.82 + 0.32 * rnd(k + 50)) * lengthBoost;
    const width = Math.max(0.22, ew * 0.0028 * (0.55 + lv) * p.w * (0.78 + 0.36 * rnd(k + 20)));
    const curl = norm(n.x + t.x * (guide - 0.5) * 0.3, n.y + t.y * (guide - 0.5) * 0.3);
    strand(b, d, len, width, curl, alpha * (0.72 + 0.28 * rnd(k + 70)));
    /* Volume fan: thêm một sợi phụ ngắn và mảnh cạnh sợi chính, không tăng độ dày chân mi. */
    if (p.volume && k % 2) {
      const u2 = clamp01(u + 0.0065),
        b2 = along(up, u2),
        d2 = direction(u2, k + 190);
      strand(b2, d2, len * (0.72 + 0.1 * rnd(k + 210)), width * 0.62, curl, alpha * 0.52);
    }
  }
  if (p.low) {
    const dn = { x: -n.x, y: -n.y };
    for (let k = 0; k < p.low; k++) {
      const u = 0.32 + (0.62 * (k + 0.5)) / p.low,
        b = off(along(lo, u), n, -ew * 0.012);
      const d = direction(u, k + 300, dn),
        len =
          ew * (0.018 + 0.035 * lv) * p.lowLen * (0.7 + 0.45 * u) * (0.85 + 0.25 * rnd(k + 330));
      strand(b, d, len, Math.max(0.18, ew * 0.0019 * (0.5 + lv)), dn, alpha * 0.58);
    }
  }
  c.restore();
}

function lashes(c, up, lo, lv, st) {
  const p = LASH[st] || LASH.natural,
    { ew, t, n } = eyeAxes(up, lo);
  const col = `rgba(16,10,10,${Math.min(0.88, (0.3 + 0.3 * lv) * (st === "witch" ? 1.12 : 1))})`;
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  c.strokeStyle = col;
  c.fillStyle = col;
  c.shadowColor = col;
  c.shadowBlur = Math.max(0.6, ew * 0.012); /* viền mềm, không sắc như nét vẽ */
  c.lineWidth = Math.max(0.65, ew * 0.009 * (0.35 + lv) * p.base); /* chân mi dọc mí */
  c.beginPath();
  trace(c, up);
  c.stroke();
  const L0 = ew * (0.045 + 0.1 * lv) * p.len;
  const prof = (u) =>
    p.outer
      ? 0.22 + 0.95 * sstep(0.15, 0.95, u)
      : 0.38 + 0.75 * Math.exp(-(((u - p.peak) / 0.34) ** 2));
  const dir = (u, j) => {
    const f = (u - 0.38) * p.fan + (rnd(j) - 0.5) * 0.28;
    return norm(n.x + t.x * f, n.y + t.y * f);
  };
  const wid = (u, j) =>
    Math.max(0.6, ew * 0.0085 * (0.6 + lv) * (1.05 - u * 0.3) * (0.75 + 0.5 * rnd(j)) * p.w);
  /* một sợi cong vểnh theo hướng curl (lên với mi trên, xuống với mi dưới) */
  const strand = (b, tip, curl, w) => {
    const L = dist(b, tip),
      mx = (b.x + tip.x) / 2 + curl.x * L * 0.18,
      my = (b.y + tip.y) / 2 + curl.y * L * 0.18;
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(b.x, b.y);
    c.quadraticCurveTo(mx, my, tip.x, tip.y);
    c.stroke();
  };
  if (p.clump) {
    /* chùm: chân trải dọc mí, ngọn chụm lại một điểm */
    const G = Math.round(p.n / p.clump);
    for (let g = 0; g < G; g++) {
      const uc = clamp01((g + 0.5 + (rnd(g + 7) - 0.5) * 0.3) / G),
        d = dir(uc, g + 90),
        b0 = along(up, uc);
      const tip = off(b0, d, L0 * prof(uc) * (0.85 + 0.3 * rnd(g + 50)));
      for (let s = 0; s < p.clump; s++) {
        const b = along(up, clamp01(uc + (s - (p.clump - 1) / 2) * 0.024));
        strand(
          b,
          {
            x: tip.x + (rnd(g * 9 + s) - 0.5) * ew * 0.01,
            y: tip.y + (rnd(g * 9 + s + 3) - 0.5) * ew * 0.01,
          },
          n,
          wid(uc, g * 5 + s) * 0.9,
        );
      }
    }
  } else {
    for (let k = 1; k < p.n; k++) {
      const u = clamp01((k + (rnd(k) - 0.5) * 0.6) / p.n),
        b = along(up, u);
      strand(
        b,
        off(b, dir(u, k + 90), L0 * prof(u) * (0.78 + 0.44 * rnd(k + 50))),
        n,
        wid(u, k + 20),
      );
    }
  }
  if (p.low) {
    /* mi dưới: mảnh, ngắn, chỉ xuống và hơi xoè ra đuôi mắt */
    const dn = { x: -n.x, y: -n.y };
    for (let k = 0; k < p.low; k++) {
      const u = 0.3 + (0.65 * (k + 0.5)) / p.low,
        b = off(along(lo, u), n, -ew * 0.025),
        len = ew * (0.035 + 0.06 * lv) * p.lowLen * (0.6 + 0.6 * u) * (0.8 + 0.4 * rnd(k + 300));
      const d = norm(dn.x + t.x * (u - 0.25) * 0.9, dn.y + t.y * (u - 0.25) * 0.9);
      if (p.lowSpike && k % 3 === 1) spike(c, b, d, len * 1.5, ew * 0.011, t);
      else strand(b, off(b, d, len), dn, Math.max(0.5, ew * 0.006 * (0.6 + lv)));
    }
  }
  c.restore();
}

/* một chùm mi nhọn (kiểu anime / búp bê): tam giác thon cong từ chân mi tới ngọn */
function spike(c, p, d, len, bw, curl) {
  const q = { x: -d.y, y: d.x },
    tip = { x: p.x + d.x * len + curl.x * len * 0.18, y: p.y + d.y * len + curl.y * len * 0.18 };
  const m = {
    x: p.x + d.x * len * 0.5 + curl.x * len * 0.12,
    y: p.y + d.y * len * 0.5 + curl.y * len * 0.12,
  };
  c.beginPath();
  c.moveTo(p.x + q.x * bw, p.y + q.y * bw);
  c.quadraticCurveTo(m.x + q.x * bw * 0.45, m.y + q.y * bw * 0.45, tip.x, tip.y);
  c.quadraticCurveTo(m.x - q.x * bw * 0.45, m.y - q.y * bw * 0.45, p.x - q.x * bw, p.y - q.y * bw);
  c.closePath();
  c.fill();
}

/* mi anime: chân mi đậm, 7 chùm mi nhọn dài dần ra đuôi mắt và xoè mạnh, sợi mảnh xen giữa, vài chùm mi dưới chỉ xuống */
function lashesAnime(c, up, lo, lv) {
  const { ew, t, n } = eyeAxes(up, lo),
    col = `rgba(10,6,6,${0.62 + 0.33 * lv})`;
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  c.strokeStyle = col;
  c.fillStyle = col;
  c.shadowColor = col;
  c.shadowBlur = Math.max(0.6, ew * 0.01);
  c.lineWidth = Math.max(1, ew * 0.026 * (0.5 + lv));
  c.beginPath();
  trace(c, up);
  c.stroke();
  /* sợi mảnh nền */
  for (let k = 1; k < 20; k++) {
    const u = k / 20,
      p = along(up, u),
      len = ew * (0.06 + 0.1 * lv) * (0.6 + 0.6 * u);
    const d = norm(n.x + t.x * (u - 0.3) * 1.5, n.y + t.y * (u - 0.3) * 1.5);
    c.lineWidth = Math.max(0.6, ew * 0.008 * (0.6 + lv));
    c.beginPath();
    c.moveTo(p.x, p.y);
    c.quadraticCurveTo(
      p.x + d.x * len * 0.5 + n.x * len * 0.2,
      p.y + d.y * len * 0.5 + n.y * len * 0.2,
      p.x + d.x * len,
      p.y + d.y * len,
    );
    c.stroke();
  }
  /* chùm mi trên */
  [0.16, 0.3, 0.44, 0.57, 0.69, 0.8, 0.92].forEach((u, k) => {
    const p = along(up, u),
      fan = (u - 0.25) * 1.9,
      d = norm(n.x + t.x * fan, n.y + t.y * fan);
    const len = ew * (0.13 + 0.22 * lv) * (0.6 + 0.65 * u) * (k % 2 ? 0.86 : 1);
    spike(c, p, d, len, ew * (0.02 + 0.012 * lv), t);
  });
  /* chùm mi dưới */
  [0.38, 0.55, 0.7, 0.84].forEach((u) => {
    const p = off(along(lo, u), n, -ew * 0.025),
      d = norm(-n.x + t.x * (u - 0.3) * 0.9, -n.y + t.y * (u - 0.3) * 0.9);
    spike(c, p, d, ew * (0.05 + 0.08 * lv) * (0.7 + 0.5 * u), ew * (0.012 + 0.008 * lv), t);
  });
  c.restore();
}

/* ---------- kẻ mắt: th độ dày, start chỗ bắt đầu (từ khoé trong), wl độ dài đuôi, wd hướng đuôi [ra ngoài, lên], lower: kéo theo mí dưới ---------- */
const LINER = {
  thin: { th: 0.5, start: 0.2, wl: 0, taper: true },
  wing: { th: 1, start: 0.12, wl: 1, wd: [0.85, 0.55] },
  cat: { th: 1.3, start: 0.04, wl: 1.75, wd: [0.78, 0.66] },
  puppy: { th: 1, start: 0.25, wl: 0.8, wd: [0.96, -0.28], lower: true },
};
function liner(c, up, lo, lv, st) {
  if (st === "smoky") {
    smoky(c, up, lo, lv);
    return;
  }
  const p = LINER[st] || LINER.wing,
    { ew, t, n } = eyeAxes(up, lo);
  const th = (u) =>
    ew *
    (0.008 + 0.045 * lv) *
    p.th *
    Math.min(1, Math.max(0, (u - p.start) / (1 - p.start))) ** 0.8 *
    (p.taper ? 1 - 0.75 * sstep(0.8, 1, u) : 1);
  const S = 16,
    pts = [];
  for (let k = 0; k <= S; k++) {
    const u = p.start + ((1 - p.start) * k) / S;
    pts.push({ u, p: along(up, u) });
  }
  const out = up[up.length - 1],
    wing = norm(
      t.x * (p.wd ? p.wd[0] : 1) + n.x * (p.wd ? p.wd[1] : 0),
      t.y * (p.wd ? p.wd[0] : 1) + n.y * (p.wd ? p.wd[1] : 0),
    );
  const col = `rgba(14,9,9,${0.5 + 0.4 * lv})`;
  c.save();
  c.fillStyle = col;
  c.shadowColor = col;
  c.shadowBlur = Math.max(0.6, ew * 0.012);
  c.beginPath();
  pts.forEach(({ p: q }, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
  if (p.wl) {
    const wl = ew * (0.1 + 0.22 * lv) * p.wl;
    c.lineTo(out.x + wing.x * wl, out.y + wing.y * wl);
  } /* đuôi kẻ mắt */
  for (let i = pts.length - 1; i >= 0; i--) {
    const { u, p: q } = pts[i],
      w = th(u);
    c.lineTo(q.x + n.x * w, q.y + n.y * w);
  }
  c.closePath();
  c.fill();
  if (p.lower) {
    /* cún con: nét mảnh dọc 1/3 ngoài mí dưới, nối vào đuôi chúc xuống */
    const lp = [];
    for (let k = 0; k <= 8; k++) lp.push(along(lo, 0.62 + (0.38 * k) / 8));
    const wl = ew * (0.1 + 0.22 * lv) * p.wl,
      tip = { x: out.x + wing.x * wl, y: out.y + wing.y * wl };
    c.beginPath();
    trace(c, lp);
    c.lineTo(tip.x, tip.y);
    for (let k = lp.length - 1; k >= 0; k--) {
      const w = ew * 0.016 * lv * (k / 8);
      c.lineTo(lp[k].x - n.x * w, lp[k].y - n.y * w);
    }
    c.closePath();
    c.fill();
  }
  c.restore();
}
/* kẻ mắt khói: dải tán mờ dọc mí trên (dày dần ra đuôi) và nửa ngoài mí dưới, thêm một nét mảnh sát chân mi */
function smoky(c, up, lo, lv) {
  const { ew, t, n } = eyeAxes(up, lo),
    A = [],
    B = [],
    C = [],
    D = [];
  for (let k = 0; k <= 14; k++) {
    const u = 0.08 + (0.92 * k) / 14,
      q = along(up, u);
    A.push(q);
    B.push(off(off(q, n, ew * (0.04 + 0.1 * lv) * (0.4 + 0.8 * u)), t, ew * 0.05 * u));
  }
  for (let k = 0; k <= 8; k++) {
    const u = 0.45 + (0.55 * k) / 8,
      q = along(lo, u);
    C.push(q);
    D.push(off(q, n, -ew * 0.05 * (0.3 + lv) * (k / 8)));
  }
  soft(c, "multiply", `rgba(42,28,26,${0.4 + 0.4 * lv})`, ew * 0.06, [...A, ...B.reverse()], true);
  soft(c, "multiply", `rgba(42,28,26,${0.28 + 0.3 * lv})`, ew * 0.05, [...C, ...D.reverse()], true);
  soft(
    c,
    "source-over",
    `rgba(16,10,10,${0.45 + 0.35 * lv})`,
    ew * 0.012,
    A,
    false,
    Math.max(1, ew * 0.018),
  );
}

/* ---------- phấn mắt: vệt màu tán mờ trên mí, đậm sát mí và đuôi mắt, nhạt dần lên lông mày; loại có nhũ thêm ánh sáng + hạt nhũ ---------- */
function eyeshadow(c, up, lo, brow, lv, sh) {
  const { ew, t, n } = eyeAxes(up, lo),
    bm = brow.reduce((s, p) => ({ x: s.x + p.x / brow.length, y: s.y + p.y / brow.length }), {
      x: 0,
      y: 0,
    });
  const um = along(up, 0.5),
    gap = Math.max(ew * 0.25, (bm.x - um.x) * n.x + (bm.y - um.y) * n.y),
    glit = sh.kind === "glitter";
  const pts = [];
  for (let k = 0; k <= 12; k++) pts.push(along(up, k / 12));
  const hAt = (u) => gap * (0.28 + 0.22 * Math.sin(Math.PI * u) + 0.12 * u);
  const top = pts
    .slice()
    .reverse()
    .map((p, k, arr) => {
      const u = 1 - k / (arr.length - 1);
      return off(off(p, n, hAt(u)), t, ew * 0.08 * u);
    });
  soft(
    c,
    "multiply",
    rgba(sh.c, (0.3 + 0.55 * lv) * (glit ? 0.7 : 1)),
    ew * 0.12,
    [...pts, ...top],
    true,
  );
  if (!glit) return;
  const mid = off(along(up, 0.5), n, hAt(0.5) * 0.35),
    ang = Math.atan2(t.y, t.x);
  blob(c, mid.x, mid.y, ew * 0.3, ew * 0.12, ang, `rgba(255,243,222,${0.4 * lv})`, "screen");
  c.save();
  c.globalCompositeOperation = "lighter";
  for (let k = 0; k < 46; k++) {
    const u = 0.08 + 0.86 * rnd(k + 400),
      h = rnd(k + 500) * 0.8,
      q = off(along(up, u), n, hAt(u) * h * 0.85 + ew * 0.015);
    const r = ew * (0.004 + 0.009 * rnd(k + 600)),
      a = (0.25 + 0.6 * rnd(k + 700)) * lv * (1 - h * 0.6);
    c.fillStyle = k % 3 ? `rgba(255,236,200,${a})` : `rgba(255,255,255,${a})`;
    c.beginPath();
    c.arc(q.x, q.y, r, 0, Math.PI * 2);
    c.fill();
    if (k % 11 === 0) {
      /* vài hạt lấp lánh hình sao bốn cánh */
      c.strokeStyle = `rgba(255,255,255,${a * 0.9})`;
      c.lineWidth = Math.max(0.5, r * 0.35);
      c.beginPath();
      c.moveTo(q.x - r * 3, q.y);
      c.lineTo(q.x + r * 3, q.y);
      c.moveTo(q.x, q.y - r * 3);
      c.lineTo(q.x, q.y + r * 3);
      c.stroke();
    }
  }
  c.restore();
}

/* mắt cười (bọng mỡ dưới mắt kiểu Hàn): dải sáng phồng ngay dưới mi dưới + nếp bóng mờ bên dưới */
function aegyo(c, up, lo, lv) {
  const { ew, n } = eyeAxes(up, lo),
    A = [],
    B = [];
  for (let k = 0; k <= 12; k++) {
    const u = 0.1 + (0.8 * k) / 12,
      q = along(lo, u),
      s = Math.sin((Math.PI * k) / 12);
    A.push(off(q, n, -ew * (0.05 + 0.02 * s)));
    B.push(off(q, n, -ew * (0.07 + 0.16 * s)));
  }
  soft(
    c,
    "screen",
    `rgba(255,234,226,${0.12 + 0.24 * lv})`,
    ew * 0.08,
    [...A, ...B.slice().reverse()],
    true,
  );
  soft(
    c,
    "multiply",
    `rgba(160,108,98,${0.06 + 0.16 * lv})`,
    ew * 0.05,
    B.slice(2, -2),
    false,
    Math.max(1, ew * 0.03),
  );
}

/* hai mí: nếp gấp mảnh trên mí (song song: đều; rẻ quạt: hẹp ở khoé trong, rộng dần ra đuôi) + bóng rất nhẹ giữa mí và nếp */
function crease(c, up, lo, lv, st) {
  const { ew, t, n } = eyeAxes(up, lo),
    lid = [],
    cr = [];
  for (let k = 0; k <= 14; k++) {
    const u = 0.1 + (0.85 * k) / 14,
      q = along(up, u),
      h = ew * (st === "fan" ? 0.035 + 0.11 * u : 0.085 + 0.02 * Math.sin(Math.PI * u));
    lid.push(q);
    cr.push(off(off(q, n, h), t, ew * 0.02 * u));
  }
  soft(
    c,
    "multiply",
    `rgba(150,100,90,${0.05 + 0.1 * lv})`,
    ew * 0.04,
    [...lid, ...cr.slice().reverse()],
    true,
  );
  soft(
    c,
    "multiply",
    `rgba(105,64,54,${0.16 + 0.26 * lv})`,
    ew * 0.02,
    cr.slice(1, -1),
    false,
    Math.max(0.8, ew * 0.013),
  );
}

/* kính áp tròng: tô màu mống mắt (giữ vân, độ sáng và đồng tử), cắt theo khe mắt; loại giãn tròng vẽ to hơn mống mắt + viền tối rõ */
function lens(c, up, lo, ic, ir, lv, L) {
  const R = ir * (L.big ? 1.14 : 1.02),
    dark = lumHex(L.c) < 0.2;
  const ring = (al, inner) => {
    const g = c.createRadialGradient(ic.x, ic.y, 0, ic.x, ic.y, R);
    g.addColorStop(0, rgba(L.c, 0));
    g.addColorStop(inner * 0.75, rgba(L.c, 0));
    g.addColorStop(inner, rgba(L.c, al));
    g.addColorStop(0.86, rgba(L.c, al));
    g.addColorStop(1, rgba(L.c, 0));
    return g;
  };
  c.save();
  c.beginPath();
  trace(c, up);
  for (let i = lo.length - 2; i > 0; i--) c.lineTo(lo[i].x, lo[i].y);
  c.closePath();
  c.clip();
  const disc = () => {
    c.beginPath();
    c.arc(ic.x, ic.y, R, 0, Math.PI * 2);
  };
  if (dark) {
    c.globalCompositeOperation = "multiply";
    c.fillStyle = ring(0.55 * lv, 0.32);
    disc();
    c.fill();
  } else {
    c.globalCompositeOperation = "color";
    c.fillStyle = ring(0.72 * lv, 0.36);
    disc();
    c.fill();
    c.globalCompositeOperation = "screen";
    c.fillStyle = ring(0.24 * lv, 0.4);
    disc();
    c.fill(); /* màu hiện rõ trên tròng mắt tối */
    c.globalCompositeOperation = "soft-light";
    c.strokeStyle = `rgba(255,255,255,${0.3 * lv})`;
    c.lineWidth = Math.max(0.5, R * 0.035);
    c.beginPath();
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2 + rnd(k + 800) * 0.15,
        r0 = R * (0.42 + 0.08 * rnd(k)),
        r1 = R * (0.74 + 0.1 * rnd(k + 9));
      c.moveTo(ic.x + Math.cos(a) * r0, ic.y + Math.sin(a) * r0);
      c.lineTo(ic.x + Math.cos(a) * r1, ic.y + Math.sin(a) * r1);
    }
    c.stroke(); /* vân tia */
  }
  c.globalCompositeOperation = "multiply"; /* viền ngoài tối (limbal ring) */
  c.strokeStyle = `rgba(36,24,22,${(L.big ? 0.62 : 0.38) * lv})`;
  c.lineWidth = R * (L.big ? 0.15 : 0.09);
  c.shadowColor = c.strokeStyle;
  c.shadowBlur = R * 0.12;
  c.beginPath();
  c.arc(ic.x, ic.y, R * 0.93, 0, Math.PI * 2);
  c.stroke();
  c.restore();
}

/* ---------- lông mày: dựng lại từ đường giữa + độ dày của lông mày thật (10 điểm: mép dưới ngoài → trong, mép trên trong → ngoài)
   rồi đổi dáng: flat làm phẳng (mày ngang), arch nhấn đỉnh cong ở 1/3 ngoài, th độ dày, taper vuốt nhỏ đuôi, ext kéo dài đuôi, dark độ đậm.
   Vẽ bóng mờ (mép tự mờ) + vài chục sợi mảnh (đầu mày dựng lên, đuôi nằm xuôi) cho giống lông thật ---------- */
const BROWS = {
  natural: { flat: 0, arch: 0, th: 1, taper: 0.5, ext: 0, dark: 1 },
  straight: { flat: 0.75, arch: 0, th: 1.15, taper: 0.3, ext: 0.04, dark: 1 },
  arch: { flat: 0, arch: 0.09, th: 1, taper: 0.6, ext: 0.03, dark: 1 },
  willow: { flat: 0.2, arch: 0.04, th: 0.72, taper: 0.85, ext: 0.1, dark: 0.9 },
  bold: { flat: 0.3, arch: 0, th: 1.45, taper: 0.25, ext: 0.03, dark: 1.2 },
};
function brow(c, pts, ew, lv, Bw) {
  const p = BROWS[Bw.shape] || BROWS.natural,
    h = pts.length / 2;
  /* Không tạo “hai hàng chân mày”: mọi lớp màu và sợi mới chỉ được phép nằm trong
     polygon mày thật (nới rất nhẹ ở mép để feather không bị cắt cứng). */
  const center = pts.reduce((s, q) => ({ x: s.x + q.x / pts.length, y: s.y + q.y / pts.length }), {
    x: 0,
    y: 0,
  });
  const clip = pts.map((q) => ({
    x: center.x + (q.x - center.x) * 1.07,
    y: center.y + (q.y - center.y) * 1.12,
  }));
  c.save();
  c.beginPath();
  trace(c, clip);
  c.closePath();
  c.clip();
  const lower = pts.slice(0, h),
    upper = pts.slice(h).reverse(); /* cả hai: đuôi (ngoài) → đầu mày (trong) */
  const mid = lower.map((q, i) => lerp(q, upper[i], 0.5)),
    wid = lower.map((q, i) => dist(q, upper[i]));
  const head = mid[mid.length - 1],
    L = dist(mid[0], head) || 1,
    td = norm(mid[1].x - mid[0].x, mid[1].y - mid[0].y);
  let up = { x: -td.y, y: td.x };
  if ((upper[2].x - lower[2].x) * up.x + (upper[2].y - lower[2].y) * up.y < 0)
    up = { x: -up.x, y: -up.y };
  const line = p.ext ? [off(off(mid[0], td, -L * p.ext), up, -L * p.ext * 0.35), ...mid] : mid;
  const wAt = (u) => {
    const f = u * (wid.length - 1),
      i = Math.min(wid.length - 2, Math.floor(f));
    return wid[i] + (wid[i + 1] - wid[i]) * (f - i);
  };
  const N = 18,
    A = [],
    Bt = [];
  for (let k = 0; k <= N; k++) {
    const u = k / N;
    let q = lerp(along(line, u), lerp(line[0], head, u), p.flat);
    q = off(q, up, L * p.arch * Math.exp(-(((u - 0.3) / 0.22) ** 2)));
    const w =
      wAt(u) *
      p.th *
      (1 - p.taper * 0.8 * (1 - sstep(0, 0.55, u))) *
      (0.82 + 0.18 * sstep(1, 0.85, u));
    A.push(off(q, up, w / 2));
    Bt.push(off(q, up, -w / 2));
  }
  soft(
    c,
    "multiply",
    rgba(Bw.c, Math.min(0.72, (0.08 + 0.26 * lv) * p.dark)),
    ew * 0.04,
    [...A, ...Bt.slice().reverse()],
    true,
  );
  c.save();
  c.globalCompositeOperation = "multiply";
  c.lineCap = "round";
  c.strokeStyle = rgba(Bw.c, Math.min(0.58, 0.18 * lv * p.dark));
  c.lineWidth = Math.max(0.45, ew * 0.0045);
  c.beginPath();
  for (let k = 0; k < 36; k++) {
    const u = 0.04 + 0.94 * rnd(k + 900),
      i = Math.min(N - 1, Math.max(1, Math.round(u * N))),
      a0 = A[i],
      b0 = Bt[i];
    const base = lerp(b0, a0, 0.15 + 0.6 * rnd(k + 950)),
      out = norm(A[i - 1].x - A[i + 1].x, A[i - 1].y - A[i + 1].y);
    const tilt = 0.3 + 1.6 * sstep(0.65, 1, u),
      d = norm(out.x + up.x * tilt, out.y + up.y * tilt),
      len = dist(a0, b0) * (0.55 + 0.4 * rnd(k + 990));
    c.moveTo(base.x, base.y);
    c.lineTo(base.x + d.x * len, base.y + d.y * len);
  }
  c.stroke();
  c.restore();
  c.restore();
}

/** Tạo khối theo kiểu: natural · nose (mũi cao: bóng hai bên sống mũi + sáng sống mũi, đầu mũi) · vline (cằm V: bóng hàm + sáng cằm) ·
    cheek (gò má: hõm má sâu + sáng đỉnh gò má) · glow (chỉ bắt sáng: trán, sống mũi, gò má, cằm, môi trên).
    F = { fw, ang, sides: [{ hollow, jaw, noseSide, cheekTop, s }], bridge, tip, forehead, chin, cupid } */
export function paintContour(c, F, kind, lv) {
  const { fw, ang } = F,
    sh = (k) => `rgba(118,78,62,${(k * 1.3 * lv).toFixed(4)})`,
    hi = (k) => `rgba(255,244,232,${(k * lv).toFixed(4)})`;
  const W = {
    natural: [0.3, 0.32, 0.26],
    nose: [0.14, 0.14, 0.46],
    vline: [0.2, 0.5, 0.2],
    cheek: [0.42, 0.2, 0.2],
    glow: [0, 0, 0],
  }[kind] || [0.3, 0.32, 0.26];
  for (const s of F.sides) {
    if (W[0])
      blob(
        c,
        s.hollow.x,
        s.hollow.y,
        fw * (kind === "cheek" ? 0.2 : 0.17),
        fw * (kind === "cheek" ? 0.066 : 0.055),
        ang + s.s * 0.45,
        sh(W[0]),
        "multiply",
        "soft",
      );
    if (W[1])
      blob(
        c,
        s.jaw.x,
        s.jaw.y,
        fw * (kind === "vline" ? 0.16 : 0.12),
        fw * (kind === "vline" ? 0.072 : 0.06),
        ang + s.s * 1.1,
        sh(W[1]),
        "multiply",
        "soft",
      );
    if (W[2])
      blob(
        c,
        s.noseSide.x,
        s.noseSide.y,
        fw * 0.025,
        fw * (kind === "nose" ? 0.13 : 0.1),
        ang,
        sh(W[2]),
        "multiply",
        "soft",
      );
    if (kind === "cheek" || kind === "glow")
      blob(
        c,
        s.cheekTop.x,
        s.cheekTop.y,
        fw * 0.1,
        fw * 0.045,
        ang + s.s * 0.35,
        hi(0.34),
        "screen",
        "soft",
      );
  }
  if (kind === "nose" || kind === "glow") {
    blob(c, F.bridge.x, F.bridge.y, fw * 0.022, fw * 0.11, ang, hi(0.38), "screen", "soft");
    blob(c, F.tip.x, F.tip.y, fw * 0.03, fw * 0.022, ang, hi(0.28), "screen", "soft");
  }
  if (kind === "vline" || kind === "glow")
    blob(c, F.chin.x, F.chin.y, fw * 0.05, fw * 0.035, ang, hi(0.32), "screen", "soft");
  if (kind === "glow") {
    blob(c, F.forehead.x, F.forehead.y, fw * 0.12, fw * 0.06, ang, hi(0.28), "screen", "soft");
    blob(c, F.cupid.x, F.cupid.y, fw * 0.035, fw * 0.012, ang, hi(0.32), "screen", "soft");
  }
}

/** Một con mắt: e = { up, lo (mí trên / dưới khoé trong → khoé ngoài), brow (viền lông mày), ic, ir (tâm, bán kính mống mắt) };
    B = mức (0..100), L = mẫu đang chọn (resolveLook ở looks.js).
    Đã loại bỏ hoàn toàn các nét vẽ 2D cứng nhắc (mi giả, kẻ mắt, áp tròng thô) theo chuẩn TikTok Camera tự nhiên */
export function paintEye(c, e, B, L) {
  const { up, lo } = e,
    { ew, t, n } = eyeAxes(up, lo),
    ang = Math.atan2(t.y, t.x);
  if (B.eyebag > 0) {
    /* che quầng thâm: làm sáng dịu vùng dưới mắt */
    const mid = lerp(lo[4], lo[0], 0.15);
    blob(
      c,
      mid.x - n.x * ew * 0.22,
      mid.y - n.y * ew * 0.22,
      ew * 0.55,
      ew * 0.2,
      ang,
      `rgba(255,236,224,${(0.28 * B.eyebag) / 100})`,
      "screen",
    );
  }
  if (B.aegyo > 0) aegyo(c, up, lo, (0.55 * B.aegyo) / 100);
  if (B.shadow > 0) eyeshadow(c, up, lo, e.brow, (0.45 * B.shadow) / 100, L.shadow);
}

/** Má hồng theo kiểu đánh tán sương hữu cơ: Soft-light hoà lẫn vào màu da tự nhiên thay vì đè mảng màu phẳng */
export function paintBlush(c, F, bl, lv) {
  const { fw, ang } = F;
  const two = (o, rx, ry, rot, k = 1) => {
    blob(c, o.x, o.y, rx, ry, rot, rgba(bl.c, 0.45 * lv * k), "soft-light", "soft");
    blob(c, o.x, o.y, rx * 0.8, ry * 0.8, rot, rgba(bl.c, 0.22 * lv * k), "soft-light", "soft");
  };
  for (const k of F.cheeks) {
    const sc = k.sc != null ? k.sc : 1;
    if (bl.shape === "round") two(k.apple, fw * 0.16 * sc, fw * 0.14 * sc, ang);
    else if (bl.shape === "under")
      two(lerp(k.under, k.apple, 0.35), fw * 0.18 * sc, fw * 0.1 * sc, ang - k.side * 0.08);
    else if (bl.shape === "band")
      two(lerp(k.under, k.apple, 0.55), fw * 0.19 * sc, fw * 0.1 * sc, ang + k.side * 0.1);
    else two(lerp(k.apple, k.ear, 0.2), fw * 0.2 * sc, fw * 0.13 * sc, ang + k.side * 0.32);
  }
  if (bl.shape === "band") two(F.nose, fw * 0.09, fw * 0.055, ang, 0.7);
  else if (bl.shape === "under") two(F.nose, fw * 0.06, fw * 0.042, ang, 0.45);
}

/** Vẽ toàn bộ trang điểm cho các khuôn mặt (faces[i].p = 478 điểm) lên vùng ảnh r; B = mức (0..100); L = mẫu (resolveLook) */
export function drawMakeup(c, faces, r, B, warp, L) {
  for (const f of faces) {
    const P = f.p || f.cur;
    if (!P || P.length < 468) continue;
    const m = mapper(P, r, warp.eyes, warp.slim),
      pt = (i) => m(i);
    const EP = f.makeup || P,
      em = EP === P ? m : mapper(EP, r, warp.eyes, warp.slim),
      ept = (i) => em(i);
    const fw = Math.hypot(pt(454).x - pt(234).x, pt(454).y - pt(234).y),
      ang = Math.atan2(pt(263).y - pt(33).y, pt(263).x - pt(33).x);
    const dn = { x: -Math.sin(ang), y: Math.cos(ang) }; /* hướng xuống theo mặt */
    if (B.blush > 0 && !warp.skipBlush) {
      paintBlush(
        c,
        {
          fw,
          ang,
          nose: lerp(pt(195), pt(4), 0.55),
          cheeks: [
            [205, 234, 145, 1],
            [425, 454, 374, -1],
          ].map(([ch, ear, lid, side]) => {
            const wCheek = Math.hypot(pt(ear).x - pt(ch).x, pt(ear).y - pt(ch).y);
            const sc = Math.min(1.0, Math.max(0.4, wCheek / (fw * 0.32)));
            return {
              apple: off(lerp(pt(ch), pt(ear), 0.2), dn, -fw * 0.015),
              ear: pt(ear),
              under: off(pt(lid), dn, fw * 0.075),
              side,
              sc,
            };
          }),
        },
        L.blush,
        B.blush / 100,
      );
    }
    for (const s of ["r", "l"]) {
      const up = UP[s].map(ept),
        lo = LO[s].map(ept);
      let ic = null,
        ir = 0;
      if (EP.length >= 478) {
        /* mống mắt: tâm + 4 điểm viền (phải, trên, trái, dưới); lấy bộ gần mắt này hơn */
        const ec = lerp(up[0], up[up.length - 1], 0.5),
          i0 = dist(ept(468), ec) < dist(ept(473), ec) ? 468 : 473;
        ic = ept(i0);
        ir = (dist(ept(i0 + 1), ept(i0 + 3)) + dist(ept(i0 + 2), ept(i0 + 4))) / 4;
      }
      paintEye(c, { up, lo, brow: BROW[s].map(ept), ic, ir }, B, L);
    }
    if (B.contour > 0) {
      /* tạo khối: hõm má, hai bên hàm, hai bên sống mũi + vùng bắt sáng tuỳ kiểu */
      paintContour(
        c,
        {
          fw,
          ang,
          bridge: lerp(pt(6), pt(4), 0.45),
          tip: pt(4),
          forehead: lerp(pt(10), pt(168), 0.4),
          chin: lerp(pt(152), pt(17), 0.45),
          cupid: off(pt(0), dn, -fw * 0.012),
          sides: [
            [234, 61, 172, 129, 117, 1],
            [454, 291, 397, 358, 346, -1],
          ].map(([ear, mouth, jaw, ns, top, s]) => ({
            hollow: off(lerp(pt(ear), pt(mouth), 0.34), dn, fw * 0.035),
            jaw: lerp(pt(jaw), pt(ear), 0.25),
            noseSide: lerp(pt(ns), pt(168), 0.55),
            cheekTop: off(pt(top), dn, -fw * 0.01),
            s,
          })),
        },
        L.contour,
        B.contour / 100,
      );
    }
  }
}
