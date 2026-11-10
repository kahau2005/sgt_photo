/* Ba kiểu khung của photo booth theo nhận diện Saigon Trade (đỏ #B81E20, đỏ đậm, xám than, trắng), vẽ thẳng trên canvas,
   ở mọi tỉ lệ như camera điện thoại (3:4, 9:16, 1:1; dọc hoặc ngang). Toạ độ theo cạnh ngắn chuẩn 1080 (s = cạnh ngắn / 1080).
   info = { title, date, week, year }: chữ in trên khung (tên buổi đang diễn ra hôm nay hoặc câu mặc định, ngày chụp, tuần). */
import { BRAND, VENUE } from "../config.js";

/* Bộ chữ tiếng Việt: nạp sẵn đủ dấu cho canvas */
export const VI =
  "ÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐàáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ";
export const FONTS = [
  '800 64px "Be Vietnam Pro"',
  '700 26px "Be Vietnam Pro"',
  '300 26px "Be Vietnam Pro"',
];
const SANS = '"Be Vietnam Pro",system-ui,-apple-system,"Segoe UI",sans-serif';
const MONO = 'ui-monospace,"Cascadia Mono",Consolas,monospace';
const RED = "#b81e20",
  RED_D = "#840305",
  RED_L = "#ef5a5d",
  DEEP = "#1a222b";
export const DEFAULT_TITLE = BRAND.name + " tại " + VENUE.short;
const SITE = "saigontrade.vn";

const pad = (n) => String(n).padStart(2, "0");

/** Ngày hiện tại theo múi giờ Việt Nam (YYYY-MM-DD) */
function vnTodayYmd() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
}

/** Tính tuần ISO và năm ISO từ chuỗi 'YYYY-MM-DD' (hoặc đối tượng Date) */
export function isoWeek(d) {
  let y, m, day;
  if (typeof d === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(d.trim());
    if (match) {
      y = +match[1];
      m = +match[2] - 1;
      day = +match[3];
    }
  }
  if (y === undefined) {
    const dt = d instanceof Date && !Number.isNaN(+d) ? d : new Date();
    const vn = dt.toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).split("-");
    y = +vn[0];
    m = +vn[1] - 1;
    day = +vn[2];
  }
  const t = new Date(Date.UTC(y, m, day));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
}

/** Trích số tuần nếu trong tên hoặc mã sự kiện có ghi rõ "Tuần XX" / "tuan-XX" */
function weekFromText(str) {
  const m = /(?:tuần|tuan)[\s\-_]*(\d{1,2})\b/i.exec(String(str || ""));
  const w = m ? +m[1] : 0;
  return w >= 1 && w <= 53 ? w : null;
}

const fmtDmy = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};

/** Chữ in trên khung: nhận chuỗi title hoặc object sự kiện { name, title, start, date, week, year, useEventDate } */
export function frameInfo(input) {
  const todayYmd = vnTodayYmd();
  const todayDate = fmtDmy(todayYmd);
  const todayYear = +todayYmd.slice(0, 4);
  const todayWeek = isoWeek(todayYmd);

  if (input && typeof input === "object") {
    const rawTitle = String(input.title || input.name || "").trim();
    const title = rawTitle || DEFAULT_TITLE;
    const startYmd = String(input.start || "").slice(0, 10);
    const explicitWeek = Number(input.week) || weekFromText(rawTitle + " " + (input.id || ""));
    const week = explicitWeek || (startYmd ? isoWeek(startYmd) : todayWeek);
    const year = Number(input.year) || (startYmd ? +startYmd.slice(0, 4) : todayYear);
    const date = input.date || (input.useEventDate && startYmd ? fmtDmy(startYmd) : todayDate);
    return { title, date, week, year };
  }

  const rawTitle = String(input || "").trim();
  const explicitWeek = weekFromText(rawTitle);
  return {
    title: rawTitle || DEFAULT_TITLE,
    date: todayDate,
    week: explicitWeek || todayWeek,
    year: todayYear,
  };
}

/* Logo (chữ trắng trên nền đỏ, BRAND.logo): nạp một lần cho cả trang; ready(fn) gọi fn khi logo đã tải xong */
let LOGO = null;
export function loadArt(ready) {
  if (!BRAND.logo) return;
  if (!LOGO) {
    LOGO = new Image();
    LOGO.src = BRAND.logo;
  }
  if (ready) {
    if (LOGO.complete) ready();
    else LOGO.addEventListener("load", ready, { once: true });
  }
}
const logoImg = () => (LOGO && LOGO.complete && LOGO.naturalWidth ? LOGO : null);
const MARK =
  typeof Path2D !== "undefined" ? new Path2D("M18 10.5 9.5 18H30.5M9.5 21.5H30.5L22 29.5") : null;

/** Logo rộng lw tại (x, y), trả về chiều cao. blend: hoà nền đỏ của logo vào nền đỏ bên dưới (không lộ ô chữ nhật);
   không blend thì vẽ thành thẻ bo góc. Chưa có ảnh logo thì vẽ biểu tượng mũi tên + chữ */
function drawLogo(c, x, y, lw, s, blend) {
  const im = logoImg(),
    lh = im ? (lw * im.naturalHeight) / im.naturalWidth : lw * 0.3;
  c.save();
  if (!blend) {
    roundRect(c, x, y, lw, lh, 10 * s);
    c.clip();
  }
  if (im) {
    if (blend) c.globalCompositeOperation = "lighten";
    c.drawImage(im, x, y, lw, lh);
  } else {
    if (!blend) {
      c.fillStyle = RED;
      c.fillRect(x, y, lw, lh);
    }
    const k = (lh * 0.8) / 40;
    c.save();
    c.translate(x + lh * 0.12, y + lh * 0.1);
    c.scale(k, k);
    c.strokeStyle = "#fff";
    c.lineWidth = 2.6;
    c.lineCap = "round";
    c.lineJoin = "round";
    if (MARK) c.stroke(MARK);
    c.restore();
    c.fillStyle = "#fff";
    c.textAlign = "left";
    c.textBaseline = "middle";
    setFont(c, 300, lh * 0.34);
    c.fillText(BRAND.name.toUpperCase(), x + lh * 1.05, y + lh / 2, lw - lh * 1.15);
  }
  c.restore();
  return lh;
}

export function roundRect(c, x, y, w, hh, r) {
  c.beginPath();
  if (c.roundRect) c.roundRect(x, y, w, hh, r);
  else c.rect(x, y, w, hh);
}
/** Vùng vẽ để ảnh sw×sh phủ kín khung (x, y, w, hh) */
export function coverRect(sw, sh, x, y, w, hh) {
  const k = Math.max(w / sw, hh / sh),
    dw = sw * k,
    dh = sh * k;
  return { dx: x + (w - dw) / 2, dy: y + (hh - dh) / 2, dw, dh };
}
function setFont(c, wt, size, fam) {
  c.font = wt + " " + Math.round(size) + "px " + (fam || SANS);
}
function track(c, px) {
  if ("letterSpacing" in c) c.letterSpacing = Math.round(px) + "px";
}

/* Ngắt chữ thành tối đa n dòng vừa rộng maxW, tự thu nhỏ cỡ chữ (tới min); vẫn dài thì cắt "…". Có bộ nhớ đệm vì vẽ mỗi khung hình */
const FIT = new Map();
function fit(c, text, maxW, size, min, n, wt) {
  const key = [text, Math.round(maxW), Math.round(size), n, wt].join("|");
  if (FIT.has(key)) return FIT.get(key);
  let out = null;
  for (let sz = size; !out; sz = Math.max(min, sz * 0.92)) {
    setFont(c, wt, sz);
    const lines = [];
    let cur = "";
    String(text)
      .split(/\s+/)
      .filter(Boolean)
      .forEach((wd) => {
        const t = cur ? cur + " " + wd : wd;
        if (!cur || c.measureText(t).width <= maxW) cur = t;
        else {
          lines.push(cur);
          cur = wd;
        }
      });
    if (cur) lines.push(cur);
    const ok = lines.length <= n && lines.every((l) => c.measureText(l).width <= maxW);
    if (ok || sz <= min) {
      if (lines.length > n) {
        lines.length = n;
        lines[n - 1] += "…";
      }
      out = { size: sz, lines: lines.map((l) => clip(c, l, maxW)) };
    }
  }
  if (FIT.size > 60) FIT.clear();
  FIT.set(key, out);
  return out;
}
function clip(c, t, maxW) {
  if (c.measureText(t).width <= maxW) return t;
  let s = t.replace(/…$/, "");
  while (s.length > 1 && c.measureText(s + "…").width > maxW) s = s.slice(0, -1);
  return s.trimEnd() + "…";
}
/** Vẽ các dòng chữ đã ngắt, dòng cuối nằm ở đường chân y → trả về đường chân của dòng đầu */
function lines(c, f, x, yLast, wt, lh) {
  setFont(c, wt, f.size);
  const step = f.size * (lh || 1.16),
    y0 = yLast - (f.lines.length - 1) * step;
  f.lines.forEach((l, i) => c.fillText(l, x, y0 + i * step));
  return y0;
}
/* bốn góc khung ngắm */
function brackets(c, x, y, w, hh, len, lw, col) {
  c.save();
  c.strokeStyle = col;
  c.lineWidth = lw;
  c.lineCap = "square";
  c.beginPath();
  c.moveTo(x, y + len);
  c.lineTo(x, y);
  c.lineTo(x + len, y);
  c.moveTo(x + w - len, y);
  c.lineTo(x + w, y);
  c.lineTo(x + w, y + len);
  c.moveTo(x, y + hh - len);
  c.lineTo(x, y + hh);
  c.lineTo(x + len, y + hh);
  c.moveTo(x + w - len, y + hh);
  c.lineTo(x + w, y + hh);
  c.lineTo(x + w, y + hh - len);
  c.stroke();
  c.restore();
}

/** Vẽ cả khung `kind` ('phim' | 'poster' | 'ongnhom' | 'none') lên c (w×hh), dùng được ở mọi tỉ lệ (3:4, 9:16, 1:1, dọc / ngang);
    photo(c, area, round) vẽ ảnh vào vùng area. 'none' = không khung: chỉ ảnh, tràn hết khổ.
    s = cạnh ngắn / 1080 nên chữ, logo giữ cùng cỡ ở mọi tỉ lệ; bố cục tự đổi khi khung ngang / vuông */
export function drawFrame(c, w, hh, kind, photo, info) {
  if (kind === "none") {
    photo(c, { x: 0, y: 0, w, h: hh });
    return;
  }
  const s = Math.min(w, hh) / 1080,
    land = w > hh * 1.05,
    sq = !land && hh < w * 1.05;
  const I = info || {},
    T = { title: I.title || DEFAULT_TITLE, date: I.date || "", week: I.week, year: I.year };
  c.save();
  c.textBaseline = "alphabetic";
  if (kind === "phim") film(c, w, hh, s, land, photo, T);
  else if (kind === "poster") poster(c, w, hh, s, land || sq, photo, T);
  else lens(c, w, hh, s, land, sq, photo, T);
  c.restore();
}

/* DẢI PHIM: ảnh tràn khung, dải lỗ phim hai bên (khung ngang: trên và dưới), logo + ngày ở trên, tên buổi ở chân ảnh */
function film(c, w, hh, s, land, photo, T) {
  let g, i;
  photo(c, { x: 0, y: 0, w, h: hh });
  const sw = 42 * s,
    edge = land ? sw : 0,
    bh = (land ? 400 : 470) * s;
  g = c.createLinearGradient(0, edge, 0, edge + 280 * s);
  g.addColorStop(0, "rgba(26,34,43,.6)");
  g.addColorStop(1, "rgba(26,34,43,0)");
  c.fillStyle = g;
  c.fillRect(0, edge, w, 280 * s);
  g = c.createLinearGradient(0, hh - edge - bh, 0, hh - edge);
  g.addColorStop(0, "rgba(26,34,43,0)");
  g.addColorStop(0.55, "rgba(26,34,43,.62)");
  g.addColorStop(1, "rgba(20,26,33,.92)");
  c.fillStyle = g;
  c.fillRect(0, hh - edge - bh, w, bh);
  c.fillStyle = "rgba(20,26,33,.95)";
  if (land) {
    c.fillRect(0, 0, w, sw);
    c.fillRect(0, hh - sw, w, sw);
  } else {
    c.fillRect(0, 0, sw, hh);
    c.fillRect(w - sw, 0, sw, hh);
  }
  c.fillStyle = "#f6f6f7";
  if (land)
    for (i = 14 * s; i < w - 20 * s; i += 52 * s) {
      roundRect(c, i, 13 * s, 28 * s, 16 * s, 4 * s);
      c.fill();
      roundRect(c, i, hh - 29 * s, 28 * s, 16 * s, 4 * s);
      c.fill();
    }
  else
    for (i = 14 * s; i < hh - 20 * s; i += 52 * s) {
      roundRect(c, 13 * s, i, 16 * s, 28 * s, 4 * s);
      c.fill();
      roundRect(c, w - 29 * s, i, 16 * s, 28 * s, 4 * s);
      c.fill();
    }
  const x0 = (land ? 64 : 88) * s,
    top = edge + 46 * s,
    mw = Math.min(w - 2 * x0, 1100 * s);
  const lh = drawLogo(c, x0, top, 250 * s, s);
  /* ngày chụp kiểu máy quay: chấm đỏ + ngày */
  c.textAlign = "right";
  c.fillStyle = "#fff";
  setFont(c, 600, 30 * s, MONO);
  track(c, 2 * s);
  c.shadowColor = "rgba(0,0,0,.45)";
  c.shadowBlur = 10 * s;
  const dt = T.date.replace(/\//g, "."),
    dw = c.measureText(dt).width,
    ym = top + lh / 2 + 10 * s;
  c.fillText(dt, w - x0, ym);
  c.fillStyle = RED_L;
  c.beginPath();
  c.arc(w - x0 - dw - 22 * s, ym - 10 * s, 9 * s, 0, Math.PI * 2);
  c.fill();
  track(c, 0);
  c.textAlign = "left";
  const f = fit(c, T.title, mw, 66 * s, 40 * s, 2, 800);
  c.fillStyle = "#fff";
  const y0 = lines(c, f, x0, hh - edge - (land ? 100 : 116) * s, 800);
  c.shadowBlur = 0;
  c.fillStyle = RED;
  c.fillRect(x0, y0 - f.size - 30 * s, 64 * s, 7 * s);
  c.fillStyle = "rgba(255,255,255,.88)";
  setFont(c, 700, 24 * s);
  track(c, 4 * s);
  c.fillText(
    (VENUE.short + (T.week ? " · TUẦN " + T.week : "")).toUpperCase(),
    x0 + 84 * s,
    y0 - f.size - 18 * s,
  );
  track(c, 1 * s);
  setFont(c, 400, 28 * s);
  c.fillStyle = "rgba(255,255,255,.72)";
  c.fillText(T.date + " · " + SITE, x0, hh - edge - (land ? 50 : 62) * s);
}

/* POSTER: nền sáng, băng đỏ chéo trên đầu mang logo, ảnh trong khung trắng, thẻ tuần đỏ ở góc, tên buổi bên dưới.
   compact (khung ngang / vuông): băng đỏ và phần chữ thấp hơn để ảnh còn đủ cao */
function poster(c, w, hh, s, compact, photo, T) {
  let g, i;
  c.fillStyle = "#f6f6f7";
  c.fillRect(0, 0, w, hh);
  const hb = (compact ? 250 : 360) * s,
    slope = (compact ? 80 : 110) * s;
  g = c.createLinearGradient(0, 0, w, hb);
  g.addColorStop(0, RED);
  g.addColorStop(0.45, RED);
  g.addColorStop(1, RED_D);
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(w, 0);
  c.lineTo(w, hb - slope);
  c.lineTo(0, hb);
  c.closePath();
  c.fill();
  c.save();
  c.clip();
  c.strokeStyle = "rgba(255,255,255,.06)";
  c.lineWidth = 14 * s;
  for (i = -hb; i < w; i += 46 * s) {
    c.beginPath();
    c.moveTo(i, hb);
    c.lineTo(i + hb, 0);
    c.stroke();
  }
  c.fillStyle = "rgba(255,255,255,.08)";
  setFont(c, 800, (compact ? 180 : 250) * s);
  c.textAlign = "right";
  c.fillText(VENUE.short, w + 18 * s, (compact ? 168 : 236) * s);
  c.restore();
  c.textAlign = "left";
  const ly = (compact ? 40 : 56) * s,
    mx = (compact ? 80 : 96) * s;
  const lh = drawLogo(c, mx - 20 * s, ly, (compact ? 260 : 300) * s, s, true);
  c.textAlign = "right";
  c.fillStyle = "rgba(255,255,255,.9)";
  setFont(c, 700, 24 * s);
  track(c, 4 * s);
  c.fillText("ALBUM SỰ KIỆN", w - mx + 20 * s, ly + lh / 2 + 9 * s);
  track(c, 0);
  c.textAlign = "left";
  const top = (compact ? 165 : 222) * s,
    bottom = (compact ? 215 : 308) * s;
  const ar = { x: mx, y: top, w: w - 2 * mx, h: hh - top - bottom, r: 14 * s };
  c.save();
  c.shadowColor = "rgba(29,35,43,.28)";
  c.shadowBlur = 44 * s;
  c.shadowOffsetY = 20 * s;
  c.fillStyle = "#fff";
  roundRect(c, ar.x - 18 * s, ar.y - 18 * s, ar.w + 36 * s, ar.h + 36 * s, ar.r + 12 * s);
  c.fill();
  c.restore();
  photo(c, ar);
  /* thẻ tuần đỏ chồng lên góc dưới phải của ảnh */
  const tw = 196 * s,
    th = 178 * s;
  c.save();
  c.translate(ar.x + ar.w - tw / 2 + 6 * s, ar.y + ar.h + 30 * s);
  c.rotate(-0.07);
  c.shadowColor = "rgba(132,3,5,.4)";
  c.shadowBlur = 26 * s;
  c.shadowOffsetY = 12 * s;
  c.fillStyle = RED;
  roundRect(c, -tw / 2, -th / 2, tw, th, 12 * s);
  c.fill();
  c.shadowColor = "transparent";
  c.textAlign = "center";
  c.fillStyle = "#fff";
  setFont(c, 700, 22 * s);
  track(c, 5 * s);
  c.fillText(T.week ? "TUẦN" : VENUE.short, 0, -th / 2 + 44 * s);
  track(c, 0);
  setFont(c, 800, 82 * s);
  c.fillText(T.week ? String(T.week).padStart(2, "0") : "★", 0, 34 * s);
  setFont(c, 600, 22 * s, MONO);
  track(c, 3 * s);
  c.fillStyle = "rgba(255,255,255,.8)";
  c.fillText(String(T.year || ""), 0, th / 2 - 22 * s);
  c.restore();
  c.textAlign = "left";
  const f = fit(c, T.title, ar.w - tw - 30 * s, (compact ? 48 : 54) * s, 34 * s, 2, 800);
  c.fillStyle = "#1d232b";
  const yl = hh - (compact ? 80 : 104) * s;
  lines(c, f, ar.x - 4 * s, yl - (f.lines.length > 1 ? 0 : 14 * s), 800);
  c.fillStyle = RED;
  setFont(c, 700, 26 * s);
  track(c, 2 * s);
  c.fillText(VENUE.short + " · " + T.date, ar.x - 4 * s, hh - (compact ? 34 : 54) * s);
}

/* vành ống kính quanh tròng (cx, cy, R): vạch chia, 4 vạch chỉ hướng, vành đỏ, ảnh trong tròng, vệt loá */
function ring(c, cx, cy, R, s, photo) {
  let i;
  c.save();
  c.translate(cx, cy);
  c.lineCap = "round";
  for (i = 0; i < 120; i++) {
    const long = i % 10 === 0;
    c.lineWidth = (long ? 3.6 : 2.2) * s;
    c.strokeStyle = long ? RED_L : "rgba(255,255,255,.5)";
    c.save();
    c.rotate((i * Math.PI * 2) / 120);
    c.beginPath();
    c.moveTo(0, -(R + 62 * s));
    c.lineTo(0, -(R + (long ? 104 : 88) * s));
    c.stroke();
    c.restore();
  }
  c.fillStyle = "#fff";
  for (i = 0; i < 4; i++) {
    c.save();
    c.rotate((i * Math.PI) / 2);
    c.beginPath();
    c.moveTo(0, -(R + 112 * s));
    c.lineTo(-11 * s, -(R + 132 * s));
    c.lineTo(11 * s, -(R + 132 * s));
    c.closePath();
    c.fill();
    c.restore();
  }
  c.restore();
  const rg = c.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
  rg.addColorStop(0, RED_L);
  rg.addColorStop(0.5, RED);
  rg.addColorStop(1, RED_D);
  c.save();
  c.shadowColor = "rgba(0,0,0,.45)";
  c.shadowBlur = 34 * s;
  c.shadowOffsetY = 12 * s;
  c.beginPath();
  c.arc(cx, cy, R + 22 * s, 0, Math.PI * 2);
  c.strokeStyle = rg;
  c.lineWidth = 46 * s;
  c.stroke();
  c.restore();
  c.beginPath();
  c.arc(cx, cy, R + 46 * s, 0, Math.PI * 2);
  c.strokeStyle = "rgba(255,255,255,.6)";
  c.lineWidth = 2.4 * s;
  c.stroke();
  c.beginPath();
  c.arc(cx, cy, R - 2 * s, 0, Math.PI * 2);
  c.strokeStyle = "rgba(255,255,255,.4)";
  c.lineWidth = 2 * s;
  c.stroke();
  photo(c, { x: cx - R, y: cy - R, w: R * 2, h: R * 2 }, true);
  c.save();
  c.beginPath();
  c.arc(cx, cy, R, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = "rgba(255,255,255,.16)";
  c.beginPath();
  c.ellipse(cx - R * 0.36, cy - R * 0.56, R * 0.38, R * 0.15, -0.55, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/* ỐNG NHÒM: nền xám than, ảnh trong tròng kính, vành đỏ + vạch chia như ống kính, góc khung ngắm.
   Dọc: logo trên, tròng giữa, chữ dưới. Vuông: logo / chữ ở hai góc trái. Ngang: tròng bên phải, logo + chữ cột trái */
function lens(c, w, hh, s, land, sq, photo, T) {
  let cx, cy, R;
  if (land) {
    R = Math.min(hh / 2 - 150 * s, w * 0.24);
    cx = w - R - 172 * s;
    cy = hh / 2;
  } else if (sq) {
    R = 280 * s;
    cx = w / 2;
    cy = hh / 2;
  } else {
    const topR = 175 * s,
      avail = hh - topR - 250 * s;
    R = Math.min(w / 2 - 160 * s, avail / 2 - 150 * s);
    cx = w / 2;
    cy = topR + avail / 2;
  }
  let g = c.createRadialGradient(cx, cy, R * 0.6, cx, cy, Math.max(w, hh) * 0.7);
  g.addColorStop(0, "#34414f");
  g.addColorStop(1, DEEP);
  c.fillStyle = g;
  c.fillRect(0, 0, w, hh);
  g = c.createRadialGradient(cx, cy, R, cx, cy, R + 260 * s);
  g.addColorStop(0, "rgba(184,30,32,.42)");
  g.addColorStop(1, "rgba(184,30,32,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, w, hh);
  brackets(c, 44 * s, 44 * s, w - 88 * s, hh - 88 * s, 64 * s, 5 * s, "rgba(255,255,255,.55)");
  ring(c, cx, cy, R, s, photo);
  const sub = (VENUE.short + " · " + T.date + (T.week ? " · W" + T.week : "")).toUpperCase();
  if (land || sq) {
    const tx = (land ? 80 : 64) * s,
      tw = land ? cx - R - 140 * s - tx - 20 * s : 380 * s;
    drawLogo(c, tx, (land ? 70 : 60) * s, (land ? 280 : 230) * s, s);
    c.textAlign = "left";
    const f = fit(c, T.title, tw, (land ? 54 : 40) * s, (land ? 34 : 28) * s, 2, 800);
    c.fillStyle = "#fff";
    lines(c, f, tx, hh - (land ? 150 : 96) * s, 800);
    c.fillStyle = RED_L;
    setFont(c, 600, (land ? 24 : 20) * s, MONO);
    track(c, 3 * s);
    const subLines =
      c.measureText(sub).width > tw
        ? [VENUE.short + (T.week ? " · W" + T.week : ""), T.date]
        : [sub];
    subLines.forEach((t, i) =>
      c.fillText(t.toUpperCase(), tx, hh - (land ? 104 : 60) * s + i * 30 * s),
    );
  } else {
    drawLogo(c, (w - 280 * s) / 2, 64 * s, 280 * s, s);
    c.textAlign = "center";
    const f = fit(c, T.title, w - 220 * s, 54 * s, 34 * s, 2, 800);
    c.fillStyle = "#fff";
    lines(c, f, cx, hh - 128 * s, 800);
    c.fillStyle = RED_L;
    setFont(c, 600, 26 * s, MONO);
    track(c, 4 * s);
    c.fillText(sub, cx, hh - 74 * s);
  }
}
