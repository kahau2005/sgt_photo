/* Bảng trang điểm kiểu app làm đẹp (tham khảo Meitu): mỗi mục có một hàng mẫu (thẻ có ảnh xem trước, vẽ ở thumbs.js) và thanh cường độ.
   Mức 0..100 nằm ở B[mục] (beauty.js), mẫu đang chọn nằm ở look[mục]. Chọn mẫu khi mục đang tắt thì bật ở mức def.
   Son môi và tông da vẽ trong WebGL (beautyGL.js); má hồng, mắt vẽ theo điểm mốc khuôn mặt (makeup.js). */

/* mỗi mẫu: [khoá, tên, ...chi tiết] */
export const LOOKS = {
  /* son: [khoá, tên, màu, chất son: matte lì · satin mịn · gloss bóng · ombre trộn màu (đậm lòng môi, nhạt ra viền)] */
  lip: {
    def: 45,
    items: [
      ["velvet", "Hồng nhung", "#c9405d", "matte"],
      ["honey", "Nâu mật", "#9a4a36", "gloss"],
      ["peach", "Đào căng", "#f0705f", "gloss"],
      ["rose", "Hồng đất", "#c2566a", "satin"],
      ["guava", "Hồng ổi", "#ec6c88", "matte"],
      ["coral", "San hô", "#ee6a52", "satin"],
      ["cherry", "Đỏ cherry", "#b8202f", "matte"],
      ["ombre", "Lòng môi đỏ", "#c8253a", "ombre"],
      ["ombrep", "Lòng môi hồng", "#e2547a", "ombre"],
      ["nude", "Nude", "#c98a7e", "satin"],
    ],
  },
  /* má hồng: [khoá, tên, màu, kiểu đánh: round tròn giữa táo má · lift xếch lên thái dương · under sát dưới mắt · band ngang má qua mũi] */
  blush: {
    def: 55,
    items: [
      ["round", "Hồng tròn", "#f27b93", "round"],
      ["peach", "Má đào", "#f5a07c", "lift"],
      ["lav", "Tím oải hương", "#b996d8", "round"],
      ["dragon", "Thanh long", "#e0507f", "under"],
      ["cold", "Tê cóng", "#ef6f7c", "band"],
      ["coral", "San hô", "#ee7f6c", "lift"],
      ["sun", "Say nắng", "#f08a7e", "under"],
    ],
  },
  /* chi tiết mắt */
  lash: {
    def: 60,
    items: [
      ["natural", "Tự nhiên"],
      ["thick", "Dày"],
      ["korean", "Mi bó Hàn"],
      ["fox", "Hồ ly"],
      ["fairy", "Mi tiên"],
      ["anime", "Anime"],
      ["witch", "Phù thủy"],
    ],
  },
  liner: {
    def: 50,
    items: [
      ["thin", "Mảnh"],
      ["wing", "Đuôi nhẹ"],
      ["cat", "Mắt mèo"],
      ["puppy", "Cún con"],
      ["smoky", "Khói"],
    ],
  },
  /* phấn mắt: [khoá, tên, màu, matte lì · glitter có nhũ] */
  shadow: {
    def: 50,
    items: [
      ["brown", "Nâu ấm", "#8a5a44", "matte"],
      ["peach", "Hồng đào", "#d97b8f", "matte"],
      ["orange", "Cam cháy", "#e08a5a", "matte"],
      ["smoke", "Tím khói", "#6d5a7a", "matte"],
      ["wine", "Đỏ rượu", "#8e3a4a", "matte"],
      ["gold", "Nhũ vàng", "#c9a46a", "glitter"],
      ["pinkg", "Nhũ hồng", "#e09aac", "glitter"],
    ],
  },
  aegyo: { def: 50, items: null } /* mắt cười (bọng mỡ dưới mắt): chỉ có thanh cường độ */,
  /* lông mày: [khoá, tên, màu, dáng: natural theo mày thật · straight ngang kiểu Hàn · arch cong · willow lá liễu · bold rậm] */
  brow: {
    def: 55,
    items: [
      ["natural", "Tự nhiên", "#3b2a22", "natural"],
      ["straight", "Mày ngang", "#3d2c24", "straight"],
      ["arch", "Mày cong", "#3b2a22", "arch"],
      ["willow", "Lá liễu", "#4a3428", "willow"],
      ["bold", "Mày rậm", "#2a1f1a", "bold"],
      ["brown", "Nâu sáng", "#7a5440", "natural"],
      ["gray", "Nâu xám", "#5a524c", "straight"],
    ],
  },
  /* tạo khối: [khoá = kiểu, tên] (natural tự nhiên · nose mũi cao · vline cằm V · cheek gò má · glow chỉ bắt sáng) */
  contour: {
    def: 50,
    items: [
      ["natural", "Tự nhiên"],
      ["nose", "Mũi cao"],
      ["vline", "Cằm V"],
      ["cheek", "Gò má"],
      ["glow", "Bắt sáng"],
    ],
  },
  lid: {
    def: 55,
    items: [
      ["parallel", "Song song"],
      ["fan", "Rẻ quạt"],
    ],
  } /* hai mí */,
  /* kính áp tròng: [khoá, tên, màu, 1 = giãn tròng (mắt to tròn)] */
  lens: {
    def: 60,
    items: [
      ["brown", "Nâu hạt dẻ", "#8b5a2b", 0],
      ["choco", "Nâu socola", "#5b3a26", 1],
      ["gray", "Xám khói", "#8d939c", 0],
      ["blue", "Xanh biển", "#3d7fbf", 0],
      ["green", "Xanh lục", "#4f8f5f", 0],
      ["black", "Đen to tròn", "#1c1416", 1],
    ],
  },
  /* tông da (lớp nền): [khoá, tên, màu nền, độ lì (bớt bóng dầu), độ ánh ngọc trai] */
  tone: {
    def: 45,
    items: [
      ["matte", "Mát", "#e8c9b3", 1, 0],
      ["cream", "Kem", "#f1d6bc", 0.3, 0.2],
      ["pearl", "Ngọc trai", "#f3dbe0", 0, 1],
      ["light", "Nhẹ", "#efd3c2", 0.2, 0.3],
      ["tan", "Rám nắng", "#c99272", 0.4, 0],
    ],
  },
};

/** mẫu mặc định của từng mục; temp = tông lạnh (−100) … ấm (+100) cho da */
export const defaultLook = () => ({
  lip: "velvet",
  blush: "round",
  lash: "natural",
  liner: "wing",
  shadow: "brown",
  lid: "parallel",
  lens: "brown",
  brow: "natural",
  contour: "natural",
  tone: "cream",
  temp: 0,
});

/** mẫu theo khoá (không có thì mẫu đầu) */
export function lookItem(cat, id) {
  const L = LOOKS[cat];
  if (!L || !L.items) return null;
  return L.items.find((x) => x[0] === id) || L.items[0];
}

/** chuẩn hoá look đã lưu: khoá lạ thì về mặc định */
export function cleanLook(o) {
  const d = defaultLook();
  if (!o || typeof o !== "object") return d;
  for (const k in d) {
    if (k === "temp") {
      if (typeof o.temp === "number") d.temp = Math.max(-100, Math.min(100, Math.round(o.temp)));
    } else if (typeof o[k] === "string" && LOOKS[k].items.some((x) => x[0] === o[k])) d[k] = o[k];
  }
  return d;
}

/** chi tiết mẫu đang chọn cho phần vẽ theo điểm mốc (makeup.js) */
export function resolveLook(L) {
  const bl = lookItem("blush", L.blush),
    sh = lookItem("shadow", L.shadow),
    ln = lookItem("lens", L.lens),
    br = lookItem("brow", L.brow);
  return {
    lash: L.lash,
    liner: L.liner,
    lid: L.lid,
    contour: L.contour,
    brow: { c: br[2], shape: br[3] },
    blush: { c: bl[2], shape: bl[3] },
    shadow: { c: sh[2], kind: sh[3] },
    lens: { c: ln[2], big: !!ln[3] },
  };
}

const rgb = (h) => [
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
];
/** son + tông da cho WebGL: { lipCol [r,g,b], lipT [lì, bóng, trộn màu], tone [r,g,b], toneP [độ phủ (gán ở engine), lì, ngọc trai], temp −1..1 } */
export function glLook(L) {
  const lp = lookItem("lip", L.lip),
    tn = lookItem("tone", L.tone),
    t = lp[3];
  return {
    lipHex: lp[2],
    lipCol: rgb(lp[2]),
    lipT: [
      t === "matte" ? 1 : t === "satin" ? 0.4 : 0,
      t === "gloss" ? 1 : t === "satin" ? 0.35 : t === "ombre" ? 0.3 : 0,
      t === "ombre" ? 1 : 0,
    ],
    tone: rgb(tn[2]),
    toneM: tn[3],
    toneS: tn[4],
    temp: (L.temp || 0) / 100,
  };
}
