/* ===== Làm đẹp theo khuôn mặt (bản canvas 2D) =====
   Bộ nhận diện khuôn mặt (MediaPipe, đặt ngay trên web này) cho 478 điểm mốc trên mặt. Từ đó:
   · Mịn da / Sáng da: chỉ áp lên vùng da (mặt nạ khuôn mặt trừ mắt, lông mày, môi) nên tóc, mắt, môi, nền vẫn nét.
   · Hồng hào: má hồng đúng vị trí gò má. Rạng rỡ: vệt sáng trên trán, sống mũi, gò má, cằm.
   · Mắt to: phóng nhẹ vùng mắt. Thon mặt: thu hẹp dần từ gò má xuống cằm (V-line). Son môi: tô theo viền môi; Sáng da cũng làm trắng răng khi cười.
   Chưa có mặt (hoặc máy chưa nạp được bộ nhận diện) thì tự về chế độ làm đẹp toàn ảnh. Chỉ dùng drawImage + chế độ hoà trộn của canvas nên chạy cả trên iPhone.
   Bản WebGL (beautyGL.js) được ưu tiên; bản này dùng khi máy không chạy được WebGL.
   S = trạng thái của booth: { B, lipHex, faces, faceVer, maskKey, cv: {soft, glow, wk, ek, maskLo, skin, white, layer} } */
import { LM, foreheadOval } from "./beautyGL.js";
import { faceState } from "./face.js";

/* mức mặc định (0..100); tông da và trang điểm (son, má hồng, chi tiết mắt, lông mày, tạo khối, quầng thâm: mẫu ở looks.js) mặc định tắt */
export const BX_DEF = {
  smooth: 40,
  bright: 25,
  rosy: 20,
  glow: 15,
  eyes: 15,
  slim: 10,
  tone: 0,
  lip: 0,
  blush: 0,
  lash: 0,
  liner: 0,
  shadow: 0,
  aegyo: 0,
  lid: 0,
  lens: 0,
  brow: 0,
  contour: 0,
  eyebag: 0,
};
const STORE = "st_beauty";

/** Mức làm đẹp đã lưu (localStorage 'st_beauty') → { B, look } (look = mẫu trang điểm đang chọn, chuẩn hoá ở looks.js) */
export function loadBeauty() {
  const B = { ...BX_DEF };
  let look = null;
  try {
    const o = JSON.parse(localStorage.getItem(STORE) || "null");
    if (o) {
      for (const k in BX_DEF) if (typeof o[k] === "number") B[k] = Math.max(0, Math.min(100, o[k]));
      look = o.look || null;
    }
  } catch (e) {
    /* bỏ qua */
  }
  return { B, look };
}
export function storeBeauty(B, look) {
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...B, look }));
  } catch (e) {
    /* bỏ qua */
  }
}

/* ---- thon mặt: chia vùng cằm thành các dải ngang, mỗi dải co lại quanh trục mặt; hai bên dải kéo giãn nhẹ để nền liền mạch ---- */
function slimPrm(P, ww, wh) {
  const X = (i) => P[i][0] * ww,
    Y = (i) => P[i][1] * wh,
    cx = (X(10) + X(152)) / 2,
    eyeY = (Y(33) + Y(263)) / 2,
    chin = Y(152),
    fh = chin - Y(10),
    fw = Math.abs(X(454) - X(234));
  return {
    cx,
    y0: eyeY + (chin - eyeY) * 0.15,
    y1: chin,
    y2: chin + fh * 0.14,
    H: fw * 0.62,
    E: fw * 0.55,
  };
}
function slimS(m, y, sl) {
  let w;
  if (y <= m.y0) w = 0;
  else if (y <= m.y1) {
    const t = (y - m.y0) / (m.y1 - m.y0);
    w = t * t * (3 - 2 * t);
  } else w = Math.max(0, 1 - (y - m.y1) / (m.y2 - m.y1));
  return 1 - sl * 0.11 * w;
}
function slimX(m, x, y, sl) {
  const s = slimS(m, y, sl),
    dx = x - m.cx,
    H = m.H,
    E = m.E;
  if (Math.abs(dx) <= H) return m.cx + dx * s;
  if (dx < 0) {
    if (dx < -H - E) return x;
    const t = (x - (m.cx - H - E)) / E;
    return m.cx - H - E + t * (E + H * (1 - s));
  }
  if (dx > H + E) return x;
  const t2 = (x - (m.cx + H)) / E;
  return m.cx + H * s + t2 * (E + H * (1 - s));
}
function slim(g, src, ww, wh, P, sl) {
  const m = slimPrm(P, ww, wh),
    N = 26,
    step = (m.y2 - m.y0) / N,
    kx = src.w / ww,
    ky = src.h / wh,
    xl = Math.max(0, m.cx - m.H - m.E),
    xr = Math.min(ww, m.cx + m.H + m.E),
    c0 = m.cx - m.H,
    c1 = m.cx + m.H;
  const D = (sx0, sx1, dx0, dx1, ys, hh) => {
    if (sx1 - sx0 < 1 || dx1 - dx0 < 1) return;
    g.drawImage(src.el, sx0 * kx, ys * ky, (sx1 - sx0) * kx, hh * ky, dx0, ys, dx1 - dx0, hh);
  };
  for (let i = 0; i < N; i++) {
    const ys = m.y0 + i * step,
      s = slimS(m, ys + step / 2, sl),
      hh = step + 1.2;
    D(xl, c0, xl, m.cx - m.H * s, ys, hh);
    D(c0, c1, m.cx - m.H * s, m.cx + m.H * s, ys, hh);
    D(c1, xr, m.cx + m.H * s, xr, ys, hh);
  }
}
/* ---- mắt to: phóng nhẹ vùng quanh mắt, viền hoà dần vào ảnh ---- */
function eyes(S, g, ww, wh, P, ey) {
  const ek = S.cv.ek;
  [LM.EYL, LM.EYR].forEach((ids) => {
    const xs = ids.map((i) => P[i][0] * ww),
      ys = ids.map((i) => P[i][1] * wh),
      mnx = Math.min(...xs),
      mxx = Math.max(...xs),
      cx = (mnx + mxx) / 2,
      cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const D = Math.ceil((mxx - mnx) * 2.5),
      f = 1 + ey * 0.2,
      sw = D / f;
    if (D < 8) return;
    ek.width = D;
    ek.height = D;
    const t = ek.getContext("2d");
    t.drawImage(g.canvas, cx - sw / 2, cy - sw / 2, sw, sw, 0, 0, D, D);
    t.globalCompositeOperation = "destination-in";
    const gr = t.createRadialGradient(D / 2, D / 2, 0, D / 2, D / 2, D / 2);
    gr.addColorStop(0, "rgba(0,0,0,1)");
    gr.addColorStop(0.55, "rgba(0,0,0,1)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    t.fillStyle = gr;
    t.fillRect(0, 0, D, D);
    g.drawImage(ek, cx - D / 2, cy - D / 2);
  });
}
/** Tạo ảnh nguồn đã chỉnh dáng (thon mặt, mắt to); điểm mốc của mỗi mặt được dời theo (f.q) để lớp trang điểm khớp ảnh mới */
export function prepShape(S, src, preview) {
  const F = S.faces,
    sl = S.B.slim / 100,
    ey = S.B.eyes / 100;
  F.forEach((f) => {
    f.q = f.p;
  });
  if (!F.length || (sl <= 0 && ey <= 0)) return src;
  const ww = Math.min(src.w, preview ? 640 : 900),
    wh = Math.round((ww * src.h) / src.w),
    wk = S.cv.wk;
  if (wk.width !== ww || wk.height !== wh) {
    wk.width = ww;
    wk.height = wh;
  }
  const g = wk.getContext("2d");
  g.drawImage(src.el, 0, 0, ww, wh);
  F.forEach((f) => {
    if (sl > 0) {
      const m = slimPrm(f.p, ww, wh);
      slim(g, src, ww, wh, f.p, sl);
      f.q = f.p.map((p) => [slimX(m, p[0] * ww, p[1] * wh, sl) / ww, p[1]]);
    }
    if (ey > 0) eyes(S, g, ww, wh, f.q, ey);
  });
  return { el: wk, w: ww, h: wh, mirror: src.mirror };
}
/* ---- mặt nạ vùng da (cache theo khuôn mặt + khung): mặt trừ mắt, lông mày, môi; dựng ở 1/4 độ phân giải rồi phóng lên nên viền tự mềm ---- */
function skinMask(S, area, gx, gy, gw, gh) {
  const key = [
    S.faceVer,
    S.B.slim,
    S.B.eyes,
    gx | 0,
    gy | 0,
    gw | 0,
    gh | 0,
    area.w | 0,
    area.h | 0,
  ].join();
  if (key === S.maskKey) return true;
  const { maskLo, skin, white } = S.cv;
  const K = 0.25,
    aw = Math.ceil(area.w),
    ah = Math.ceil(area.h),
    mw = Math.ceil(aw * K),
    mh = Math.ceil(ah * K);
  maskLo.width = mw;
  maskLo.height = mh;
  const m = maskLo.getContext("2d");
  m.fillStyle = "#000";
  const path = (ids, P, k) => {
    const pts = ids.map((i) => [
      (gx + P[i][0] * gw - area.x) * K,
      (gy + P[i][1] * gh - area.y) * K,
    ]);
    let cx = 0,
      cy = 0;
    pts.forEach((p) => {
      cx += p[0];
      cy += p[1];
    });
    cx /= pts.length;
    cy /= pts.length;
    m.beginPath();
    pts.forEach((p, j) => {
      const x = cx + (p[0] - cx) * k,
        y = cy + (p[1] - cy) * k;
      if (j) m.lineTo(x, y);
      else m.moveTo(x, y);
    });
    m.closePath();
  };
  S.faces.forEach((f) => {
    /* viền mặt nới nhẹ lên trán (bản 2D không lọc được theo màu da như WebGL nên chỉ nới ít để không lấn vào tóc) */
    const ov = foreheadOval(f.q, 0.1, gh / gw).map((p) => [
      (gx + p[0] * gw - area.x) * K,
      (gy + p[1] * gh - area.y) * K,
    ]);
    let ocx = 0,
      ocy = 0;
    ov.forEach((p) => {
      ocx += p[0];
      ocy += p[1];
    });
    ocx /= ov.length;
    ocy /= ov.length;
    m.globalCompositeOperation = "source-over";
    m.beginPath();
    ov.forEach((p, j) => {
      const x = ocx + (p[0] - ocx) * 0.97,
        y = ocy + (p[1] - ocy) * 0.97;
      if (j) m.lineTo(x, y);
      else m.moveTo(x, y);
    });
    m.closePath();
    m.fill();
    m.globalCompositeOperation = "destination-out";
    [
      [LM.EYL, 1.25],
      [LM.EYR, 1.25],
      [LM.OUT, 1.15],
    ].forEach((z) => {
      path(z[0], f.q, z[1]);
      m.fill();
    });
  });
  skin.width = aw;
  skin.height = ah;
  const k = skin.getContext("2d");
  k.imageSmoothingEnabled = true;
  k.imageSmoothingQuality = "high";
  k.drawImage(maskLo, 0, 0, aw, ah);
  white.width = aw;
  white.height = ah;
  const w = white.getContext("2d");
  w.drawImage(skin, 0, 0);
  w.globalCompositeOperation = "source-in";
  w.fillStyle = "#fff";
  w.fillRect(0, 0, aw, ah);
  S.maskKey = key;
  return true;
}
function spot(c, x, y, rx, ry, rgb, a, op) {
  c.save();
  c.globalCompositeOperation = op;
  c.translate(x, y);
  c.scale(1, ry / rx);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, "rgba(" + rgb + "," + a.toFixed(3) + ")");
  g.addColorStop(0.55, "rgba(" + rgb + "," + (a * 0.45).toFixed(3) + ")");
  g.addColorStop(1, "rgba(" + rgb + ",0)");
  c.fillStyle = g;
  c.fillRect(-rx, -rx, rx * 2, rx * 2);
  c.restore();
}
function ring(c, pts, gx, gy, gw, gh) {
  const n = pts.length,
    P = pts.map((p) => [gx + p[0] * gw, gy + p[1] * gh]),
    m0 = [(P[n - 1][0] + P[0][0]) / 2, (P[n - 1][1] + P[0][1]) / 2];
  c.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) {
    const a = P[i],
      b = P[(i + 1) % n];
    c.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  c.closePath();
}
function paintLips(S, c, q, gx, gy, gw, gh, v) {
  const col = S.lipHex || "#c9405d",
    a = v / 100;
  const open = Math.abs(q[14][1] - q[13][1]) * gh > Math.abs(q[152][1] - q[10][1]) * gh * 0.035;
  c.save();
  c.beginPath();
  ring(
    c,
    LM.OUT.map((i) => q[i]),
    gx,
    gy,
    gw,
    gh,
  );
  if (open)
    ring(
      c,
      LM.IN.map((i) => q[i]),
      gx,
      gy,
      gw,
      gh,
    );
  c.shadowColor = col;
  c.shadowBlur = Math.max(2, gw * 0.0035);
  c.globalCompositeOperation = "multiply";
  c.globalAlpha = Math.min(0.75, a * 0.75);
  c.fillStyle = col;
  c.fill(open ? "evenodd" : "nonzero");
  c.shadowBlur = 0;
  c.globalCompositeOperation = "soft-light";
  c.globalAlpha = Math.min(0.9, a * 0.9);
  c.fill(open ? "evenodd" : "nonzero");
  c.restore();
}
/** Phủ lớp làm đẹp lên ảnh src vừa vẽ ở (gx, gy, gw, gh) trong vùng area của khung */
export function applyBeauty(S, c, src, gx, gy, gw, gh, area) {
  if (!src) return;
  const B = S.B,
    sm = B.smooth / 100,
    br = B.bright / 100,
    ro = B.rosy / 100,
    gl = B.glow / 100,
    F = S.faces;
  const face = faceState() === 2 && F.length && skinMask(S, area, gx, gy, gw, gh);
  const { soft, glow, layer, skin, white } = S.cv;
  const mw = Math.max(160, Math.min(320, Math.round(gw / 3.2))),
    mh = Math.max(8, Math.round((mw * src.h) / src.w));
  if (sm > 0 || gl > 0) {
    soft.width = mw;
    soft.height = mh;
    soft.getContext("2d").drawImage(src.el, 0, 0, mw, mh);
  }
  if (face && sm > 0) {
    /* trước khi nhoè, tô mắt/lông mày/môi bằng màu da trung bình để màu tối của chúng không loang sang da (quầng khói quanh mắt) */
    const sg = soft.getContext("2d");
    F.forEach((f) => {
      if (f.skinVer !== S.faceVer) {
        let r = 0,
          g2 = 0,
          b2 = 0,
          n = 0;
        [205, 425, 117, 346].forEach((i) => {
          try {
            const d = sg.getImageData(
              Math.max(0, Math.round(f.q[i][0] * mw) - 3),
              Math.max(0, Math.round(f.q[i][1] * mh) - 3),
              6,
              6,
            ).data;
            for (let k = 0; k < d.length; k += 4) {
              r += d[k];
              g2 += d[k + 1];
              b2 += d[k + 2];
              n++;
            }
          } catch (e) {
            /* bỏ qua */
          }
        });
        f.skinC = n
          ? "rgb(" + Math.round(r / n) + "," + Math.round(g2 / n) + "," + Math.round(b2 / n) + ")"
          : "#d9a98a";
        f.skinVer = S.faceVer;
      }
      sg.fillStyle = f.skinC;
      [
        [LM.EYL, 1.5],
        [LM.EYR, 1.5],
        [LM.BRL, 1.35],
        [LM.BRR, 1.35],
        [LM.OUT, 1.3],
      ].forEach((z) => {
        const pts = z[0].map((i) => [f.q[i][0] * mw, f.q[i][1] * mh]);
        let cx = 0,
          cy = 0;
        pts.forEach((p) => {
          cx += p[0];
          cy += p[1];
        });
        cx /= pts.length;
        cy /= pts.length;
        sg.beginPath();
        pts.forEach((p, j) => {
          const x = cx + (p[0] - cx) * z[1],
            y = cy + (p[1] - cy) * z[1];
          if (j) sg.lineTo(x, y);
          else sg.moveTo(x, y);
        });
        sg.closePath();
        sg.fill();
      });
    });
  }
  c.save();
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = "high";
  if (face) {
    const aw = Math.ceil(area.w),
      ah = Math.ceil(area.h);
    if (sm > 0) {
      /* mịn da: bản nhoè chỉ phủ trong vùng da */
      layer.width = aw;
      layer.height = ah;
      const l = layer.getContext("2d");
      l.imageSmoothingEnabled = true;
      l.imageSmoothingQuality = "high";
      l.drawImage(soft, gx - area.x, gy - area.y, gw, gh);
      l.globalCompositeOperation = "destination-in";
      l.drawImage(skin, 0, 0);
      c.globalAlpha = Math.min(0.9, sm * 0.85);
      c.drawImage(layer, area.x, area.y);
    }
    if (br > 0) {
      /* sáng da: chỉ trên da */
      c.globalCompositeOperation = "soft-light";
      c.globalAlpha = Math.min(1, br * 0.6);
      c.drawImage(white, area.x, area.y);
      c.globalCompositeOperation = "screen";
      c.globalAlpha = br * 0.09;
      c.drawImage(white, area.x, area.y);
    }
    c.globalAlpha = 1;
    F.forEach((f) => {
      const q = f.q,
        X = (i) => gx + q[i][0] * gw,
        Y = (i) => gy + q[i][1] * gh,
        fw = Math.abs(X(454) - X(234)),
        fh = Math.abs(Y(152) - Y(10));
      if (ro > 0) {
        spot(c, X(205), Y(205), fw * 0.19, fw * 0.14, "255,100,140", ro * 0.36, "multiply");
        spot(c, X(425), Y(425), fw * 0.19, fw * 0.14, "255,100,140", ro * 0.36, "multiply");
      }
      if (gl > 0) {
        /* vệt sáng: trán, sống mũi, gò má, cằm */
        spot(
          c,
          X(10) * 0.55 + X(168) * 0.45,
          Y(10) * 0.55 + Y(168) * 0.45,
          fw * 0.24,
          fw * 0.13,
          "255,255,255",
          gl * 0.6,
          "soft-light",
        );
        spot(
          c,
          (X(168) + X(6)) / 2,
          (Y(168) + Y(6)) / 2,
          fw * 0.06,
          fw * 0.18,
          "255,255,255",
          gl * 0.55,
          "soft-light",
        );
        spot(c, X(117), Y(117), fw * 0.13, fw * 0.09, "255,255,255", gl * 0.45, "soft-light");
        spot(c, X(346), Y(346), fw * 0.13, fw * 0.09, "255,255,255", gl * 0.45, "soft-light");
        spot(
          c,
          X(152),
          Y(152) - fh * 0.06,
          fw * 0.13,
          fw * 0.06,
          "255,255,255",
          gl * 0.35,
          "soft-light",
        );
      }
      if (br > 0) {
        /* quầng thâm dưới mắt sáng lên; răng trắng hơn khi miệng mở */
        [LM.EYL, LM.EYR].forEach((ids) => {
          const xs = ids.map((i) => X(i)),
            ys = ids.map((i) => Y(i)),
            mnx = Math.min(...xs),
            mxx = Math.max(...xs);
          spot(
            c,
            (mnx + mxx) / 2,
            Math.max(...ys) + (mxx - mnx) * 0.32,
            (mxx - mnx) * 0.8,
            (mxx - mnx) * 0.3,
            "255,255,255",
            br * 0.55,
            "soft-light",
          );
        });
        if (Math.abs(Y(14) - Y(13)) > fh * 0.028) {
          c.save();
          c.beginPath();
          ring(
            c,
            LM.IN.map((i) => q[i]),
            gx,
            gy,
            gw,
            gh,
          );
          c.globalCompositeOperation = "soft-light";
          c.fillStyle = "#fff";
          c.globalAlpha = Math.min(1, br * 0.8);
          c.fill();
          c.globalAlpha = br * 0.14;
          c.globalCompositeOperation = "screen";
          c.fill();
          c.restore();
        }
      }
    });
    if (gl > 0) {
      glow.width = 40;
      glow.height = Math.max(8, Math.round((40 * src.h) / src.w));
      glow.getContext("2d").drawImage(soft, 0, 0, glow.width, glow.height);
      c.globalCompositeOperation = "screen";
      c.globalAlpha = gl * 0.12;
      c.drawImage(glow, gx, gy, gw, gh);
    }
    c.restore();
    if (B.lip > 0)
      F.forEach((f) => {
        paintLips(S, c, f.q, gx, gy, gw, gh, B.lip);
      });
    return;
  }
  /* chưa thấy mặt: làm đẹp toàn ảnh, nhẹ tay */
  if (sm > 0) {
    c.globalAlpha = sm * 0.4;
    c.drawImage(soft, gx, gy, gw, gh);
    c.globalCompositeOperation = "overlay";
    c.globalAlpha = 0.1 + sm * 0.12;
    c.drawImage(src.el, gx, gy, gw, gh);
  }
  if (gl > 0) {
    glow.width = 40;
    glow.height = Math.max(8, Math.round((40 * src.h) / src.w));
    glow.getContext("2d").drawImage(soft, 0, 0, glow.width, glow.height);
    c.globalCompositeOperation = "screen";
    c.globalAlpha = gl * 0.2;
    c.drawImage(glow, gx, gy, gw, gh);
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = "soft-light";
  if (ro > 0) {
    c.fillStyle = "rgba(255,120,165," + (ro * 0.22).toFixed(3) + ")";
    c.fillRect(area.x, area.y, area.w, area.h);
  }
  if (br > 0) {
    c.fillStyle = "rgba(255,255,255," + (br * 0.18).toFixed(3) + ")";
    c.fillRect(area.x, area.y, area.w, area.h);
  }
  c.restore();
}
