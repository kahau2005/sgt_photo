import React, { useEffect, useRef, useState, useCallback } from "react";
import Icon from "../ui/Icon.jsx";
import { faceLoad, faceState, faceDetect } from "../booth/face.js";
import {
  createStickerReactions,
  SMILE_BOUNCE,
  normalizeReaction,
  reactionAt,
} from "../booth/stickerReactions.js";
import {
  drawCustomStickers,
  drawAnchorWireframe,
  drawStickerOverlay,
  hitTestStickers,
  findNearestAnchor,
  FACE_ANCHORS,
} from "../booth/stickerEngine.js";
import { renderBeauty } from "../booth/beauty/beautyCore.js";
import { filterMatrix } from "../booth/filters.js";
import {
  getCustomFilters,
  saveCustomFilter,
  saveFilterToOdoo,
  deleteCustomFilter,
  exportFiltersJson,
  importFiltersJson,
  syncRemoteFilters,
  uploadStickerToCloudinary,
  generateAutoFilter,
  isFilterDownloaded,
  downloadFilterAssets,
} from "./filterStorage.js";

// Danh mục Sticker chia theo nhóm trực quan
const STICKER_CATEGORIES = {
  interactive: {
    name: "Tương tác",
    items: [
      {
        type: "emoji",
        emoji: "🌻",
        name: "Hoa vui khi cười",
        anchor: "cheeks",
        scale: 0.9,
        rotation: 0,
        opacity: 1,
        reaction: { ...SMILE_BOUNCE, sensitivity: 0.75, effect: "pulse" },
      },
      {
        type: "emoji",
        emoji: "🔥",
        name: "Bùng cháy khi há miệng",
        anchor: "head",
        scale: 1.3,
        rotation: 0,
        opacity: 1,
        reaction: { ...SMILE_BOUNCE, trigger: "mouthOpen", sensitivity: 0.75, effect: "pulse" },
      },
      {
        type: "emoji",
        emoji: "🫧",
        name: "Bong bóng khi há miệng",
        anchor: "chin",
        scale: 1.1,
        rotation: 0,
        opacity: 0.95,
        reaction: { ...SMILE_BOUNCE, trigger: "mouthOpen", sensitivity: 0.75, effect: "float" },
      },
      {
        type: "emoji",
        emoji: "🌟",
        name: "Sao lóe khi nháy mắt",
        anchor: "leftEye",
        scale: 0.8,
        rotation: 0,
        opacity: 1,
        reaction: { ...SMILE_BOUNCE, trigger: "wink", sensitivity: 0.75, effect: "twinkle" },
      },
    ],
  },
  sgt: {
    name: "Saigon Trade",
    items: [
      {
        type: "badge_sgt",
        name: "Huy hiệu SGT",
        label: "SGT",
        anchor: "cheeks",
        scale: 1,
        rotation: 0,
        opacity: 1,
      },
      {
        type: "emoji",
        emoji: "⭐",
        name: "Ngôi sao SGT",
        anchor: "cheeks",
        scale: 0.85,
        rotation: 15,
        opacity: 0.95,
      },
    ],
  },
  accessories: {
    name: "Phụ kiện",
    items: [
      {
        type: "emoji",
        emoji: "👑",
        name: "Vương miện",
        anchor: "head",
        scale: 1.4,
        rotation: 0,
        opacity: 1,
        offsetY: -12,
      },
      {
        type: "emoji",
        emoji: "🎀",
        name: "Nơ hồng",
        anchor: "head",
        scale: 1.25,
        rotation: -10,
        opacity: 1,
      },
      {
        type: "emoji",
        emoji: "🕶️",
        name: "Kính râm",
        anchor: "nose",
        scale: 1.65,
        rotation: 0,
        opacity: 1,
        offsetY: -14,
      },
      {
        type: "emoji",
        emoji: "🎩",
        name: "Mũ ảo thuật",
        anchor: "head",
        scale: 1.35,
        rotation: 5,
        opacity: 1,
        offsetY: -15,
      },
    ],
  },
  cute: {
    name: "Dễ thương",
    items: [
      {
        type: "emoji",
        emoji: "💗",
        name: "Tim nảy khi cười",
        anchor: "cheeks",
        scale: 0.9,
        rotation: 0,
        opacity: 1,
        reaction: SMILE_BOUNCE,
      },
      {
        type: "emoji",
        emoji: "🐱",
        name: "Tai mèo",
        anchor: "head",
        scale: 1.6,
        rotation: 0,
        opacity: 1,
        offsetY: -15,
      },
      {
        type: "emoji",
        emoji: "💖",
        name: "Má tim hồng",
        anchor: "cheeks",
        scale: 0.9,
        rotation: 12,
        opacity: 0.92,
      },
      {
        type: "emoji",
        emoji: "✨",
        name: "Sao lấp lánh",
        anchor: "forehead",
        scale: 0.95,
        rotation: 0,
        opacity: 0.9,
      },
      {
        type: "emoji",
        emoji: "🌸",
        name: "Hoa anh đào",
        anchor: "nose",
        scale: 0.65,
        rotation: 0,
        opacity: 0.9,
      },
      {
        type: "emoji",
        emoji: "🦋",
        name: "Bướm xuân",
        anchor: "cheeks",
        scale: 0.85,
        rotation: -15,
        opacity: 0.95,
      },
      {
        type: "emoji",
        emoji: "💎",
        name: "Kim cương",
        anchor: "forehead",
        scale: 0.85,
        rotation: 0,
        opacity: 0.95,
      },
    ],
  },
};

// Mẫu Filter 1-Chạm thiết kế sẵn (Templates)
const PRESET_TEMPLATES = [
  {
    name: "Cười thả tim",
    icon: "💗",
    desc: "Thả lỏng rồi cười để tim bay lên; độ nhạy 75%",
    stickers: [
      {
        id: "smile_hearts",
        type: "emoji",
        emoji: "💗",
        name: "Tim bay khi cười",
        anchor: "cheeks",
        scale: 0.9,
        rotation: 0,
        opacity: 1,
        reaction: { ...SMILE_BOUNCE, sensitivity: 0.75, effect: "float" },
      },
    ],
    beauty: {
      smooth: 35,
      bright: 15,
      rosy: 15,
      glow: 10,
      slim: 0,
      eyes: 0,
      lip: 0,
      blush: 0,
      temp: 0,
    },
    look: { lip: "rose", blush: "round" },
    color: { ev: 0, flt: "none", fltA: 0 },
  },
  {
    name: "Saigon Trade Hero",
    icon: "SGT",
    desc: "Huy hiệu SGT má + Da sáng hồng + Bù sáng",
    stickers: [
      {
        id: "stk_sgt_1",
        type: "badge_sgt",
        name: "Huy hiệu SGT",
        anchor: "cheeks",
        scale: 1,
        rotation: 0,
        opacity: 1,
      },
    ],
    beauty: {
      smooth: 50,
      bright: 25,
      rosy: 30,
      glow: 20,
      slim: 12,
      eyes: 10,
      lip: 20,
      blush: 30,
      temp: 0,
    },
    look: { lip: "rose", blush: "round" },
    color: { ev: 0.15, flt: "none", fltA: 0 },
  },
  {
    name: "K-Beauty Glass Skin",
    icon: "🌸",
    desc: "Da sứ trong veo + Son đào ombre + Má hồng",
    stickers: [
      {
        id: "stk_spk",
        type: "emoji",
        emoji: "✨",
        name: "Lấp lánh",
        anchor: "forehead",
        scale: 0.9,
        rotation: 0,
        opacity: 0.85,
      },
      {
        id: "stk_hrt",
        type: "emoji",
        emoji: "💖",
        name: "Tim má",
        anchor: "cheeks",
        scale: 0.8,
        rotation: 10,
        opacity: 0.88,
      },
    ],
    beauty: {
      smooth: 65,
      bright: 35,
      rosy: 35,
      glow: 30,
      slim: 18,
      eyes: 16,
      lip: 28,
      blush: 38,
      temp: 10,
    },
    look: { lip: "peach", blush: "peach" },
    color: { ev: 0.2, flt: "trong", fltA: 35 },
  },
  {
    name: "Mèo Con Đáng Yêu",
    icon: "🐱",
    desc: "Tai mèo xinh + Mũi hoa đào + Thon gọn cằm",
    stickers: [
      {
        id: "stk_ears",
        type: "emoji",
        emoji: "🐱",
        name: "Tai mèo",
        anchor: "head",
        scale: 1.6,
        rotation: 0,
        opacity: 1,
        offsetY: -14,
      },
      {
        id: "stk_flw",
        type: "emoji",
        emoji: "🌸",
        name: "Hoa mũi",
        anchor: "nose",
        scale: 0.6,
        rotation: 0,
        opacity: 0.9,
      },
    ],
    beauty: {
      smooth: 60,
      bright: 30,
      rosy: 32,
      glow: 22,
      slim: 22,
      eyes: 18,
      lip: 25,
      blush: 35,
      temp: 5,
    },
    look: { lip: "rose", blush: "round" },
    color: { ev: 0.1, flt: "none", fltA: 0 },
  },
  {
    name: "Party Queen",
    icon: "👑",
    desc: "Vương miện vàng hoàng gia + Son đỏ velvet",
    stickers: [
      {
        id: "stk_crn",
        type: "emoji",
        emoji: "👑",
        name: "Vương miện",
        anchor: "head",
        scale: 1.45,
        rotation: 0,
        opacity: 1,
        offsetY: -12,
      },
      {
        id: "stk_star",
        type: "emoji",
        emoji: "⭐",
        name: "Ngôi sao",
        anchor: "cheeks",
        scale: 0.8,
        rotation: 15,
        opacity: 0.9,
      },
    ],
    beauty: {
      smooth: 58,
      bright: 28,
      rosy: 35,
      glow: 25,
      slim: 15,
      eyes: 15,
      lip: 35,
      blush: 32,
      temp: 0,
    },
    look: { lip: "velvet", blush: "peach" },
    color: { ev: 0.15, flt: "am", fltA: 25 },
  },
  {
    name: "Cool & Retro",
    icon: "🕶️",
    desc: "Kính râm ngầu + Màu phim cổ điển ấm áp",
    stickers: [
      {
        id: "stk_gls",
        type: "emoji",
        emoji: "🕶️",
        name: "Kính râm",
        anchor: "nose",
        scale: 1.65,
        rotation: 0,
        opacity: 1,
        offsetY: -14,
      },
    ],
    beauty: {
      smooth: 40,
      bright: 15,
      rosy: 20,
      glow: 15,
      slim: 10,
      eyes: 8,
      lip: 15,
      blush: 20,
      temp: 15,
    },
    look: { lip: "nude", blush: "cold" },
    color: { ev: 0.1, flt: "film", fltA: 40 },
  },
];

const POPULAR_EMOJIS = [
  "✨",
  "⭐",
  "🌸",
  "👑",
  "🐱",
  "💖",
  "🎉",
  "🎀",
  "🔥",
  "💎",
  "🍉",
  "🦋",
  "🔴",
];

const LIP_COLORS = [
  { id: "rose", name: "Hồng đất", color: "#c2566a" },
  { id: "peach", name: "Đào căng", color: "#f0705f" },
  { id: "velvet", name: "Hồng nhung", color: "#c9405d" },
  { id: "coral", name: "San hô", color: "#ee6a52" },
  { id: "cherry", name: "Đỏ cherry", color: "#b8202f" },
  { id: "nude", name: "Nude Tây", color: "#c98a7e" },
  { id: "ombre", name: "Lòng môi đỏ", color: "#c8253a" },
];

const BLUSH_STYLES = [
  { id: "round", name: "Hồng tròn tự nhiên" },
  { id: "peach", name: "Má đào xếch cao" },
  { id: "under", name: "Dưới mắt lệ đào" },
  { id: "cold", name: "Say nắng ngang mũi" },
];

export default function FilterStudio() {
  // Trạng thái Filter đang thiết kế
  const [filterId, setFilterId] = useState(() => "filter_" + Date.now().toString(36));
  const [filterName, setFilterName] = useState("Bộ Lọc SGT Xinh");
  const [filterIcon, setFilterIcon] = useState("✨");
  const [stickers, setStickers] = useState([
    {
      id: "stk_init_1",
      type: "badge_sgt",
      name: "Huy hiệu SGT",
      anchor: "cheeks",
      scale: 1,
      rotation: 0,
      opacity: 1,
    },
  ]);
  const [selectedStkIdx, setSelectedStkIdx] = useState(0);

  // Thông số Làm đẹp
  const [beauty, setBeauty] = useState({
    smooth: 55,
    bright: 25,
    rosy: 30,
    glow: 20,
    slim: 15,
    eyes: 12,
    lip: 20,
    blush: 30,
    tone: "cream",
    temp: 0,
  });

  // Thông số Trang điểm & Màu sắc
  const [look, setLook] = useState({ lip: "rose", blush: "round" });
  const [color, setColor] = useState({ ev: 0.1, flt: "none", fltA: 0 });

  // Giao diện & Chế độ Model
  const [activeTab, setActiveTab] = useState("stickers"); // 'stickers' | 'presets' | 'skin' | 'makeup' | 'color' | 'myFilters'
  const [modelKey, setModelKey] = useState("demo-1"); // 'demo-1' | 'demo-2' | 'upload' | 'camera'
  const [stkCategory, setStkCategory] = useState("sgt");
  const [showWireframe, setShowWireframe] = useState(true);
  const [snappedAnchor, setSnappedAnchor] = useState(null);
  const [faceCount, setFaceCount] = useState(0);
  const [compareBefore, setCompareBefore] = useState(false);
  const [toast, setToast] = useState("");
  const [savedList, setSavedList] = useState(() => getCustomFilters());
  const [savingOdoo, setSavingOdoo] = useState(false);
  const [uploadingStk, setUploadingStk] = useState(false);
  const [dlFilterId, setDlFilterId] = useState("");
  const [dlPct, setDlPct] = useState(0);

  // Đồng bộ danh sách bộ lọc từ Odoo khi mở Filter Studio
  useEffect(() => {
    const onUpd = () => setSavedList(getCustomFilters());
    window.addEventListener("sgt_custom_filters_updated", onUpd);
    syncRemoteFilters().then((list) => {
      if (Array.isArray(list)) setSavedList(list);
    });
    return () => window.removeEventListener("sgt_custom_filters_updated", onUpd);
  }, []);

  // Refs
  const canvasRef = useRef(null);
  const canvasBoxRef = useRef(null); // Khung preview ngoài canvas (điều khiển tỉ lệ hiển thị)
  const videoRef = useRef(null);
  const sampleImgRef = useRef(null);
  const streamRef = useRef(null);
  const animRef = useRef(null);
  const facesRef = useRef([]);
  const dragStateRef = useRef(null); // { mode, stkIdx, startMx, startMy, startDist, startAngle, ... }
  const faceCountRef = useRef(0);
  const lastDetectRef = useRef(0);
  const previewRef = useRef(null);
  const reactionsRef = useRef(null);
  if (!reactionsRef.current) reactionsRef.current = createStickerReactions();
  useEffect(() => {
    reactionsRef.current.reset();
    previewRef.current = null;
  }, [filterId]);

  // Sync refs để vòng lặp 60 FPS đọc trực tiếp không cần restart useEffect hay re-render React
  const beautyRef = useRef(beauty);
  beautyRef.current = beauty;
  const lookRef = useRef(look);
  lookRef.current = look;
  const colorRef = useRef(color);
  colorRef.current = color;
  const stickersRef = useRef(stickers);
  stickersRef.current = stickers;
  const compareBeforeRef = useRef(compareBefore);
  compareBeforeRef.current = compareBefore;
  const showWireframeRef = useRef(showWireframe);
  showWireframeRef.current = showWireframe;
  const snappedAnchorRef = useRef(snappedAnchor);
  snappedAnchorRef.current = snappedAnchor;
  const selectedStkIdxRef = useRef(selectedStkIdx);
  selectedStkIdxRef.current = selectedStkIdx;

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  };

  // Nạp Model (Demo ảnh hoặc Webcam)
  useEffect(() => {
    let cancelled = false;
    let ownedStream = null;
    facesRef.current = [];
    faceCountRef.current = 0;
    setFaceCount(0);
    reactionsRef.current.reset();
    previewRef.current = null;
    faceLoad(undefined, { expressions: true });

    if (modelKey === "camera") {
      if (sampleImgRef.current) sampleImgRef.current = null;
      navigator.mediaDevices
        ?.getUserMedia({
          // Webcam laptop gốc 16:9 ngang — chuẩn HD 720p @ 30fps mượt 60 FPS kết hợp GPU Micro-Sharpening
          video: {
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        })
        .then((s) => {
          if (cancelled) {
            s.getTracks().forEach((t) => t.stop());
            return;
          }
          ownedStream = s;
          streamRef.current = s;
          if (videoRef.current) {
            videoRef.current.srcObject = s;
            videoRef.current.play().catch(() => {});
          }
        })
        .catch((err) => {
          if (cancelled) return;
          console.warn("Không thể mở camera, chuyển sang demo:", err);
          setModelKey("demo-1");
        });
    } else {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      // Ảnh upload đã được nạp bởi handleUploadUserPortrait.
      if (modelKey === "upload")
        return () => {
          cancelled = true;
        };
      sampleImgRef.current = null;
      // Nạp ảnh mẫu nội bộ (100% offline)
      const imgPath = modelKey === "demo-2" ? "/assets/demo/demo-2.jpg" : "/assets/demo/demo-1.jpg";
      const img = new Image();
      img.src = imgPath;
      img.onload = () => {
        if (cancelled) return;
        sampleImgRef.current = img;
        facesRef.current = []; // Yêu cầu dò lại mặt trên ảnh mới
      };
      img.onerror = () => {
        console.warn("Lỗi nạp ảnh demo:", imgPath);
      };
    }

    return () => {
      cancelled = true;
      ownedStream?.getTracks().forEach((t) => t.stop());
      if (streamRef.current === ownedStream) streamRef.current = null;
      if (videoRef.current?.srcObject === ownedStream) videoRef.current.srcObject = null;
      reactionsRef.current.reset();
      previewRef.current = null;
    };
  }, [modelKey]);

  // Vòng lặp Render 60 FPS tách biệt theo chuẩn TikTok (0 lag, 0 delay, 0 re-render rác)
  useEffect(() => {
    let active = true;
    let lastSource = null;
    let lastVideoTime = -1;
    let detectedStill = false;

    const renderLoop = () => {
      if (!active) return;
      const cv = canvasRef.current;
      if (cv) {
        const c = cv.getContext("2d");
        const v = videoRef.current;
        const im = sampleImgRef.current;

        const srcEl =
          modelKey === "camera" && v && v.readyState >= 2 ? v : im && im.complete ? im : null;

        if (srcEl) {
          if (srcEl !== lastSource) {
            lastSource = srcEl;
            lastVideoTime = -1;
            detectedStill = false;
            lastDetectRef.current = 0;
            facesRef.current = [];
            reactionsRef.current.reset();
            previewRef.current = null;
          }
          const sw = srcEl.videoWidth || srcEl.naturalWidth || 720;
          const sh = srcEl.videoHeight || srcEl.naturalHeight || 1280;

          if (cv.width !== sw || cv.height !== sh) {
            cv.width = sw;
            cv.height = sh;
            // Đặt khung preview bám đúng tỉ lệ nguồn (webcam 16:9 → khung ngang rộng full)
            const box = canvasBoxRef.current;
            if (box && sw > 0 && sh > 0) {
              box.style.setProperty("--fs-aspect", `${sw} / ${sh}`);
              box.style.setProperty("--fs-aspect-num", String(sw / sh));
            }
          }

          const now = performance.now();

          // 1. Nhận diện khuôn mặt (MediaPipe FaceLandmarker) - nhịp tách rời ~24 FPS để không nghẽn 60 FPS
          // Ảnh tĩnh chỉ cần nhận diện một lần; camera chỉ xử lý frame mới.
          const freshFrame =
            modelKey === "camera" ? v.currentTime !== lastVideoTime : !detectedStill;
          if (faceState() === 2 && freshFrame && now - lastDetectRef.current > 42) {
            lastDetectRef.current = now;
            lastVideoTime = v?.currentTime ?? -1;
            try {
              const res = faceDetect(srcEl, now);
              if (res?.faces) {
                if (modelKey !== "camera") detectedStill = true;
                facesRef.current = res.faces;
                reactionsRef.current.update(res.faces, stickersRef.current, now, {
                  live: modelKey === "camera" && !compareBeforeRef.current,
                  pausedStickerId: stickersRef.current[dragStateRef.current?.stkIdx]?.id,
                });
                if (faceCountRef.current !== res.faces.length) {
                  faceCountRef.current = res.faces.length;
                  setFaceCount(res.faces.length); // Chỉ set state khi số lượng mặt thay đổi thực sự
                }
              }
            } catch (e) {}
          }
          // Không giữ khuôn mặt/biểu cảm cũ khi camera dừng hoặc nhận diện lỗi.
          if (
            modelKey === "camera" &&
            facesRef.current.length &&
            now - facesRef.current[0].seenAt > 350
          ) {
            facesRef.current = [];
            reactionsRef.current.reset();
            previewRef.current = null;
            faceCountRef.current = 0;
            setFaceCount(0);
          }

          // 2. Nội suy điểm mốc mềm (Lerp 60 FPS) giúp bám mặt & sticker mượt như nhung
          const faces = facesRef.current;
          if (faces && faces.length) {
            for (let f = 0; f < faces.length; f++) {
              const fObj = faces[f];
              if (!fObj.p || !fObj.raw) continue;
              const n = Math.min(fObj.p.length, fObj.raw.length);
              for (let i = 0; i < n; i++) {
                fObj.p[i][0] += (fObj.raw[i][0] - fObj.p[i][0]) * 0.42;
                fObj.p[i][1] += (fObj.raw[i][1] - fObj.p[i][1]) * 0.42;
              }
              fObj.cur = fObj.p;
            }
          }

          const rRect = { x: 0, y: 0, w: sw, h: sh };
          const b = beautyRef.current;
          const col = colorRef.current;
          const stks = stickersRef.current;
          const compBefore = compareBeforeRef.current;
          const wire = showWireframeRef.current;
          const snap = snappedAnchorRef.current;
          const selIdx = selectedStkIdxRef.current;
          const mirror = modelKey === "camera";

          // Camera trước hiển thị như gương; ảnh và các lớp phủ dùng cùng hệ tọa độ.
          c.save();
          if (mirror) {
            c.translate(sw, 0);
            c.scale(-1, 1);
          }

          // 3. Vẽ hình ảnh nguồn (hoặc áp dụng WebGL Beauty nếu không ở chế độ So sánh Before)
          if (compBefore || !faces || faces.length === 0) {
            c.drawImage(srcEl, 0, 0, sw, sh);
          } else {
            const fltM = col.flt && col.flt !== "none" ? filterMatrix(col.flt) : null;
            let outCv = null;
            try {
              outCv = renderBeauty({
                el: srcEl,
                w: sw,
                h: sh,
                faces,
                sm: (b.smooth || 0) / 100,
                br: (b.bright || 0) / 100,
                ro: (b.rosy || 0) / 100,
                gl: (b.glow || 0) / 100,
                slim: (b.slim || 0) / 100,
                eyes: (b.eyes || 0) / 100,
                lip: (b.lip || 0) / 100,
                temp: b.temp || 0,
                cm: fltM ? fltM.cm : null,
                co: fltM ? fltM.co : null,
                fx: col.flt && col.flt !== "none" ? (col.fltA || 0) / 100 : 0,
                ev: col.ev || 0,
              });
            } catch (err) {}

            if (outCv) {
              c.drawImage(outCv, 0, 0, sw, sh);
            } else {
              c.drawImage(srcEl, 0, 0, sw, sh);
            }

            // 4. Vẽ Sticker khuôn mặt
            drawCustomStickers(
              c,
              faces,
              rRect,
              stks,
              {
                eyes: (b.eyes || 0) / 100,
                slim: (b.slim || 0) / 100,
              },
              mirror,
              {
                runtime: reactionsRef.current,
                preview: previewRef.current,
                now,
                pausedStickerId: stks[dragStateRef.current?.stkIdx]?.id,
              },
            );

            // 5. Vẽ khung điểm neo và khung tương tác của sticker đang chọn
            if (wire) {
              drawAnchorWireframe(c, faces, rRect, snap, mirror);
            }

            if (selIdx >= 0 && selIdx < stks.length && faces[0]) {
              drawStickerOverlay(c, stks[selIdx], faces[0].p, rRect);
            }
          }
          c.restore();
        }
      }
      animRef.current = requestAnimationFrame(renderLoop);
    };

    animRef.current = requestAnimationFrame(renderLoop);
    return () => {
      active = false;
      if (animRef.current) cancelAnimationFrame(animRef.current);
      reactionsRef.current.reset();
      previewRef.current = null;
    };
  }, [modelKey]);

  // Tô màu phần track slider đã kéo qua — tính % từ min/max/value, chạy sau mỗi lần render
  useEffect(() => {
    document.querySelectorAll(".fs-range").forEach((el) => {
      const min = +el.min || 0;
      const max = +el.max || 0;
      const val = +el.value || 0;
      const p = max > min ? ((val - min) / (max - min)) * 100 : 0;
      el.style.setProperty("--p", `${Math.min(100, Math.max(0, p)).toFixed(1)}%`);
    });
  });

  // Đổi toạ độ Pointer sang toạ độ Canvas
  const getCanvasPoint = useCallback(
    (e) => {
      const cv = canvasRef.current;
      if (!cv) return { x: 0, y: 0 };
      const rect = cv.getBoundingClientRect();
      const clientX = e.clientX ?? (e.touches && e.touches[0]?.clientX) ?? 0;
      const clientY = e.clientY ?? (e.touches && e.touches[0]?.clientY) ?? 0;
      const scaleX = cv.width / rect.width;
      const scaleY = cv.height / rect.height;
      const x = (clientX - rect.left) * scaleX;
      return {
        x: modelKey === "camera" ? cv.width - x : x,
        y: (clientY - rect.top) * scaleY,
      };
    },
    [modelKey],
  );

  // Xử lý Chạm / Chuột bấm xuống trên Canvas (Direct Interaction)
  const handlePointerDown = (e) => {
    const pt = getCanvasPoint(e);
    const faces = facesRef.current;
    if (!faces || !faces[0]) return;

    const rRect = { x: 0, y: 0, w: canvasRef.current.width, h: canvasRef.current.height };
    const hit = hitTestStickers(pt.x, pt.y, stickers, faces[0].p, rRect);

    if (hit) {
      setSelectedStkIdx(hit.index);
      const stk = stickers[hit.index];

      if (hit.handle === "delete") {
        // Bấm nút ✕: Xóa sticker ngay lập tức
        setStickers((prev) => prev.filter((_, i) => i !== hit.index));
        setSelectedStkIdx(-1);
        showToast("Đã xóa sticker");
        return;
      }

      // Khởi tạo trạng thái kéo
      dragStateRef.current = {
        mode: hit.handle, // 'body' | 'rotate' | 'scale'
        stkIdx: hit.index,
        startMx: pt.x,
        startMy: pt.y,
        centerPt: hit.point,
        initOffsetX: stk.offsetX || 0,
        initOffsetY: stk.offsetY || 0,
        initScale: stk.scale || 1,
        initRot: stk.rotation || 0,
        startDist: Math.hypot(pt.x - hit.point.x, pt.y - hit.point.y) || 1,
        startAngle: Math.atan2(pt.y - hit.point.y, pt.x - hit.point.x),
      };
    }
  };

  // Xử lý Rê chuột / Kéo ngón tay trên Canvas
  const handlePointerMove = (e) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const pt = getCanvasPoint(e);
    const faces = facesRef.current;
    if (!faces || !faces[0]) return;

    const rRect = { x: 0, y: 0, w: canvasRef.current.width, h: canvasRef.current.height };
    const P = faces[0].p;

    setStickers((prev) => {
      const copy = [...prev];
      const cur = { ...copy[drag.stkIdx] };
      if (!cur) return prev;

      if (drag.mode === "body") {
        // 1. Kiểm tra hút dính thông minh (Magnetic Landmark Snapping)
        const snap = findNearestAnchor(pt.x, pt.y, P, rRect);

        if (snap && snap.isSnapped) {
          cur.anchor = snap.key;
          cur.offsetX = 0;
          cur.offsetY = 0;
          setSnappedAnchor(snap.key);
        } else {
          // Kéo tự do: tính toán độ dịch chuyển
          const fw = Math.hypot(P[454][0] - P[234][0], P[454][1] - P[234][1]) * rRect.w || 200;
          const dx = ((pt.x - drag.startMx) / fw) * 100;
          const dy = ((pt.y - drag.startMy) / fw) * 100;
          cur.offsetX = Math.round(drag.initOffsetX + dx);
          cur.offsetY = Math.round(drag.initOffsetY + dy);
          setSnappedAnchor(null);
        }
      } else if (drag.mode === "rotate") {
        // 2. Xoay góc tự do
        const curAngle = Math.atan2(pt.y - drag.centerPt.y, pt.x - drag.centerPt.x);
        const deltaDeg = ((curAngle - drag.startAngle) * 180) / Math.PI;
        cur.rotation = Math.round((drag.initRot + deltaDeg) % 360);
      } else if (drag.mode === "scale") {
        // 3. Phóng to / Thu nhỏ
        const curDist = Math.hypot(pt.x - drag.centerPt.x, pt.y - drag.centerPt.y);
        const scaleRatio = curDist / drag.startDist;
        cur.scale = Math.max(0.2, Math.min(2.8, +(drag.initScale * scaleRatio).toFixed(2)));
      }

      copy[drag.stkIdx] = cur;
      return copy;
    });
  };

  // Thả chuột / Kết thúc kéo
  const handlePointerUp = () => {
    dragStateRef.current = null;
    setSnappedAnchor(null);
  };

  // Thêm sticker từ danh mục
  const handleAddPresetSticker = (item) => {
    const newStk = {
      ...item,
      id: "stk_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    };
    setStickers((prev) => [...prev, newStk]);
    setSelectedStkIdx(stickers.length);
    showToast(`Đã thêm: ${item.name} (chạm kéo trên mặt để dời)`);
  };

  // Tải tệp ảnh chân dung mẫu từ máy
  const handleUploadUserPortrait = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.src = ev.target.result;
      img.onload = () => {
        sampleImgRef.current = img;
        facesRef.current = [];
        setModelKey("upload");
        showToast("Đã tải ảnh chân dung lên!");
      };
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  // Tải tệp PNG sticker từ máy → đẩy thẳng lên Cloudinary
  const handleUploadCustomSticker = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const stkName = file.name.replace(/\.[^/.]+$/, "");
    const stkId = "stk_custom_" + Date.now().toString(36);
    setUploadingStk(true);
    showToast("Đang tải sticker PNG lên Cloudinary...");
    try {
      const uploaded = await uploadStickerToCloudinary(file);
      const newStk = {
        id: stkId,
        name: stkName,
        type: "image",
        url: uploaded.url,
        public_id: uploaded.public_id,
        width: uploaded.width,
        height: uploaded.height,
        anchor: "cheeks",
        scale: 1,
        rotation: 0,
        opacity: 1,
      };
      setStickers((prev) => {
        const next = [...prev, newStk];
        setSelectedStkIdx(next.length - 1);
        return next;
      });
      showToast("Đã lưu ảnh sticker PNG lên Cloudinary!");
    } catch (err) {
      // Dự phòng đọc Base64 để vẫn hiện trên canvas và sẽ tự đẩy lên Cloudinary khi bấm Lưu Bộ Lọc
      const reader = new FileReader();
      reader.onload = (ev) => {
        const newStk = {
          id: stkId,
          name: stkName,
          type: "image",
          url: ev.target.result,
          anchor: "cheeks",
          scale: 1,
          rotation: 0,
          opacity: 1,
        };
        setStickers((prev) => {
          const next = [...prev, newStk];
          setSelectedStkIdx(next.length - 1);
          return next;
        });
        showToast("Đã nạp sticker (sẽ đẩy lên Cloudinary khi Lưu Bộ Lọc)");
      };
      reader.readAsDataURL(file);
    } finally {
      setUploadingStk(false);
    }
  };

  // Đặt lại để tạo một Filter mới tinh
  const handleResetNewFilter = () => {
    setFilterId("filter_" + Date.now().toString(36));
    setFilterName("Bộ Lọc SGT Mới");
    setFilterIcon("✨");
    setStickers([]);
    setBeauty({
      smooth: 55,
      bright: 25,
      rosy: 30,
      glow: 20,
      slim: 15,
      eyes: 12,
      lip: 20,
      blush: 30,
      tone: "cream",
      temp: 0,
    });
    setLook({ lip: "rose", blush: "round" });
    setColor({ ev: 0.1, flt: "none", fltA: 0 });
    setSelectedStkIdx(-1);
    showToast("Đã tạo khung bộ lọc mới! Hãy tuỳ chỉnh rồi bấm Upload Filter.");
  };

  // Áp dụng bộ lọc mẫu 1-chạm (Template)
  const handleApplyTemplate = (tpl) => {
    setFilterId("filter_" + Date.now().toString(36));
    setFilterName(tpl.name);
    setFilterIcon(tpl.icon);
    setStickers(tpl.stickers || []);
    setBeauty(tpl.beauty);
    setLook(tpl.look);
    setColor(tpl.color);
    setSelectedStkIdx(0);
    showToast(`Đã áp dụng mẫu: ${tpl.name}`);
  };

  // Upload bộ lọc vừa tạo lên Odoo (& đẩy sticker PNG lên Cloudinary)
  const handleUploadFilter = async () => {
    if (savingOdoo) return;
    const filterObj = {
      id: filterId,
      name: filterName.trim() || "Bộ lọc chưa đặt tên",
      icon: filterIcon,
      stickers,
      beauty,
      look,
      color,
    };
    setSavingOdoo(true);
    showToast("Đang upload Filter vào Odoo & Cloudinary...");
    try {
      const saved = await saveFilterToOdoo(filterObj);
      if (Array.isArray(saved.stickers)) setStickers(saved.stickers);
      setSavedList(getCustomFilters());
      // Cấp ID mới để lần bấm Upload Filter tiếp theo tạo bản mới (trừ khi chọn sửa từ tab Đã Lưu)
      setFilterId("filter_" + Date.now().toString(36));
      showToast(`Đã upload filter “${saved.name}” lên Odoo & Cloudinary thành công!`);
    } catch (err) {
      saveCustomFilter(filterObj);
      setSavedList(getCustomFilters());
      showToast(err.message || "Đã lưu tạm cục bộ.");
    } finally {
      setSavingOdoo(false);
    }
  };

  // Xuất file JSON
  const handleExportJson = () => {
    const jsonStr = exportFiltersJson();
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sgt_filters_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Đã xuất tệp JSON cấu hình bộ lọc!");
  };

  // Nhập file JSON và tự động upload lên Odoo + Cloudinary
  const handleImportJson = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const res = importFiltersJson(ev.target.result);
      if (res.success) {
        const list = getCustomFilters();
        setSavedList(list);
        showToast(`Đang upload ${res.count} bộ lọc lên Odoo & Cloudinary...`);
        for (const item of list) {
          if (item.status !== "odoo") {
            try {
              await saveFilterToOdoo(item);
            } catch {}
          }
        }
        setSavedList(getCustomFilters());
        showToast(`Đã nhập & upload ${res.count} bộ lọc lên Odoo!`);
      } else {
        alert("Lỗi nạp tệp: " + res.error);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  // Áp dụng filter đã lưu (tải về kiểu TikTok nếu chưa có trong bộ nhớ máy)
  const handleLoadSaved = async (f) => {
    if (!f || dlFilterId) return;
    if (!isFilterDownloaded(f.id)) {
      setDlFilterId(f.id);
      setDlPct(10);
      await downloadFilterAssets(f, (pct) => setDlPct(pct));
      setDlFilterId("");
      setDlPct(0);
    } else {
      await downloadFilterAssets(f);
    }
    setFilterId(f.id);
    setFilterName(f.name);
    setFilterIcon(f.icon || "✨");
    setStickers(f.stickers || []);
    if (f.beauty) setBeauty(f.beauty);
    if (f.look) setLook(f.look);
    if (f.color) setColor(f.color);
    showToast(`Đã tải & áp dụng: ${f.name}`);
  };

  const currentStk = stickers[selectedStkIdx];

  return (
    <div className="fs-body">
      {/* 1. Header Bar */}
      <header className="fs-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <a href="/" className="fs-brand" title="Quay về Trang chủ Saigon Trade">
            <span className="fs-logo-mark">SGT</span>
            <span>Filter Studio</span>
          </a>

          <div className="fs-title-bar">
            <button
              type="button"
              className="fs-icon-btn"
              title="Đổi biểu tượng"
              onClick={() => {
                const nextIdx = (POPULAR_EMOJIS.indexOf(filterIcon) + 1) % POPULAR_EMOJIS.length;
                setFilterIcon(POPULAR_EMOJIS[nextIdx]);
              }}
            >
              {filterIcon}
            </button>
            <input
              type="text"
              className="fs-name-input"
              value={filterName}
              onChange={(e) => setFilterName(e.target.value)}
              placeholder="Đặt tên bộ lọc..."
            />
          </div>
        </div>

        <div className="fs-actions">
          {/* Nút Giữ để so sánh Trước / Sau */}
          <button
            type="button"
            className="fs-btn compare"
            onMouseDown={() => setCompareBefore(true)}
            onMouseUp={() => setCompareBefore(false)}
            onTouchStart={() => setCompareBefore(true)}
            onTouchEnd={() => setCompareBefore(false)}
            title="Nhấn giữ để so sánh ảnh gốc"
          >
            <Icon name="sparkle" size={14} />
            <span>{compareBefore ? "Đang xem ảnh gốc" : "Giữ xem gốc"}</span>
          </button>

          <button
            type="button"
            className="fs-btn"
            onClick={handleResetNewFilter}
            title="Làm mới để thiết kế bộ lọc mới"
          >
            <Icon name="plus" size={14} />
            <span>Tạo Mới</span>
          </button>

          <label className="fs-btn" title="Nhập cấu hình từ máy">
            <Icon name="folder" size={14} />
            <span>Nhập JSON</span>
            <input
              type="file"
              accept=".json"
              style={{ display: "none" }}
              onChange={handleImportJson}
            />
          </label>

          <button type="button" className="fs-btn" onClick={handleExportJson} title="Xuất tệp JSON">
            <Icon name="download" size={14} />
            <span>Xuất JSON</span>
          </button>

          <button
            type="button"
            className="fs-btn primary"
            onClick={handleUploadFilter}
            disabled={savingOdoo || uploadingStk}
            title="Upload bộ lọc vừa tạo lên Odoo và lưu sticker PNG lên Cloudinary"
          >
            <Icon name="upload" size={14} />
            <span>{savingOdoo ? "Đang Upload..." : "Upload Filter"}</span>
          </button>

          <a href="/" className="fs-btn" title="Mở Photo Booth thử nghiệm">
            <Icon name="camera" size={14} />
            <span>Photo Booth</span>
          </a>
        </div>
      </header>

      {/* 2. Main Studio Workspace */}
      <div className="fs-workspace">
        {/* Left Stage View */}
        <div className="fs-stage-wrap">
          {/* Status Badge */}
          <div className="fs-status-pill">
            <span className={`fs-status-dot ${faceState() === 1 ? "loading" : ""}`} />
            <span>
              {faceState() === 2
                ? `Đã nhận diện: ${faceCount} khuôn mặt`
                : faceState() === 1
                  ? "Đang nạp AI..."
                  : "Chưa thấy mặt"}
            </span>
          </div>

          {/* Model Selector Bar above Canvas */}
          <div className="fs-model-bar">
            <button
              type="button"
              className={`fs-model-pill ${modelKey === "demo-1" ? "active" : ""}`}
              onClick={() => setModelKey("demo-1")}
            >
              <Icon name="user" size={13} />
              <span>Mẫu Nữ 1</span>
            </button>
            <button
              type="button"
              className={`fs-model-pill ${modelKey === "demo-2" ? "active" : ""}`}
              onClick={() => setModelKey("demo-2")}
            >
              <Icon name="user" size={13} />
              <span>Mẫu Nữ 2</span>
            </button>
            <label className={`fs-model-pill ${modelKey === "upload" ? "active" : ""}`}>
              <Icon name="upload" size={13} />
              <span>Tải ảnh</span>
              <input
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={handleUploadUserPortrait}
              />
            </label>
            <button
              type="button"
              className={`fs-model-pill ${modelKey === "camera" ? "active" : ""}`}
              onClick={() => setModelKey("camera")}
            >
              <Icon name="camera" size={13} />
              <span>Camera</span>
            </button>
          </div>

          {/* Canvas Box (Direct Touch/Mouse Dragging) */}
          <div
            ref={canvasBoxRef}
            className="fs-canvas-box"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          >
            <canvas ref={canvasRef} className="fs-canvas" width={1920} height={1080} />
            <video ref={videoRef} className="fs-hidden-video" playsInline muted autoPlay />
          </div>

          {/* Bottom Toolbar under Canvas */}
          <div className="fs-stage-toolbar">
            <button
              type="button"
              className={`fs-tool-btn ${showWireframe ? "active" : ""}`}
              onClick={() => setShowWireframe((v) => !v)}
              title="Hiện các điểm neo giải phẫu trên mặt"
            >
              <Icon name="fit" size={14} />
              <span>Điểm neo: {showWireframe ? "BẬT" : "TẮT"}</span>
            </button>

            <span style={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>
              {stickers.some((stk) => normalizeReaction(stk.reaction))
                ? modelKey === "camera"
                  ? "Thả lỏng rồi thực hiện biểu cảm đã chọn. Thả lỏng trước lần kích hoạt tiếp theo."
                  : "Mở Camera để nhận diện biểu cảm hoặc bấm Thử hiệu ứng trên ảnh mẫu."
                : "Mẹo: Kéo trực tiếp sticker trên mặt để định vị, xoay và chỉnh cỡ"}
            </span>
          </div>
        </div>

        {/* Right Inspector Panel */}
        <div className="fs-inspector">
          {/* Tabs */}
          <div className="fs-tabs">
            <button
              type="button"
              className={`fs-tab ${activeTab === "stickers" ? "active" : ""}`}
              onClick={() => setActiveTab("stickers")}
            >
              <Icon name="image" size={13} />
              <span>Sticker</span>
            </button>
            <button
              type="button"
              className={`fs-tab ${activeTab === "presets" ? "active" : ""}`}
              onClick={() => setActiveTab("presets")}
            >
              <Icon name="sparkle" size={13} />
              <span>Mẫu Sẵn</span>
            </button>
            <button
              type="button"
              className={`fs-tab ${activeTab === "skin" ? "active" : ""}`}
              onClick={() => setActiveTab("skin")}
            >
              <Icon name="user" size={13} />
              <span>Da & Dáng</span>
            </button>
            <button
              type="button"
              className={`fs-tab ${activeTab === "makeup" ? "active" : ""}`}
              onClick={() => setActiveTab("makeup")}
            >
              <Icon name="sparkle" size={13} />
              <span>Makeup</span>
            </button>
            <button
              type="button"
              className={`fs-tab ${activeTab === "color" ? "active" : ""}`}
              onClick={() => setActiveTab("color")}
            >
              <Icon name="filters" size={13} />
              <span>Màu Sắc</span>
            </button>
            <button
              type="button"
              className={`fs-tab ${activeTab === "myFilters" ? "active" : ""}`}
              onClick={() => setActiveTab("myFilters")}
            >
              <Icon name="folder" size={13} />
              <span>Đã Lưu ({savedList.length})</span>
            </button>
          </div>

          <div className="fs-tab-content">
            {/* TAB 1: STICKERS */}
            {activeTab === "stickers" && (
              <>
                <div className="fs-section">
                  <div className="fs-sec-title">
                    <span>Thư Viện Sticker Bấm Thêm</span>
                    <label
                      className="fs-btn"
                      style={{ padding: "3px 8px", fontSize: 11, opacity: uploadingStk ? 0.6 : 1 }}
                    >
                      {uploadingStk ? "Đang tải PNG..." : "+ Tải PNG (Cloudinary)"}
                      <input
                        type="file"
                        accept="image/png,image/webp"
                        disabled={uploadingStk}
                        style={{ display: "none" }}
                        onChange={handleUploadCustomSticker}
                      />
                    </label>
                  </div>

                  {/* Sub-category Tabs */}
                  <div className="fs-subcat-tabs">
                    {Object.entries(STICKER_CATEGORIES).map(([key, cat]) => (
                      <button
                        key={key}
                        type="button"
                        className={`fs-subcat-btn ${stkCategory === key ? "active" : ""}`}
                        onClick={() => setStkCategory(key)}
                      >
                        {cat.name}
                      </button>
                    ))}
                  </div>

                  <div className="fs-sticker-grid">
                    {STICKER_CATEGORIES[stkCategory]?.items.map((stk, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className="fs-sticker-item"
                        title={`Thêm ${stk.name}`}
                        onClick={() => handleAddPresetSticker(stk)}
                      >
                        {stk.type === "badge_sgt" ? (
                          <span className="fs-custom-stk-badge">SGT</span>
                        ) : (
                          <span>{stk.emoji}</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="fs-section">
                  <div className="fs-sec-title">
                    <span>Sticker Trên Mặt ({stickers.length})</span>
                  </div>
                  {stickers.length === 0 ? (
                    <div
                      style={{
                        fontSize: 12,
                        color: "rgba(255,255,255,0.5)",
                        textAlign: "center",
                        padding: "12px 0",
                      }}
                    >
                      Chưa có sticker nào. Chọn từ thư viện mẫu ở trên!
                    </div>
                  ) : (
                    stickers.map((stk, idx) => (
                      <div
                        key={stk.id}
                        className={`fs-layer-card ${selectedStkIdx === idx ? "selected" : ""}`}
                        onClick={() => setSelectedStkIdx(idx)}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 20 }}>
                            {stk.type === "badge_sgt" ? (
                              <span className="fs-custom-stk-badge sm">SGT</span>
                            ) : (
                              stk.emoji || <Icon name="image" size={16} />
                            )}
                          </span>
                          <div>
                            <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                              {stk.name || `Sticker #${idx + 1}`}
                            </div>
                            <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.5)" }}>
                              Neo: {FACE_ANCHORS[stk.anchor]?.name?.split(" ")[0] || stk.anchor}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            type="button"
                            className="fs-del-btn"
                            title="Xóa sticker này"
                            onClick={(e) => {
                              e.stopPropagation();
                              setStickers((prev) => prev.filter((_, i) => i !== idx));
                              if (selectedStkIdx === idx) setSelectedStkIdx(-1);
                            }}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {currentStk && (
                  <div className="fs-section">
                    <div className="fs-sec-title">
                      <span>Tinh chỉnh: {currentStk.name}</span>
                    </div>

                    <div className="fs-slider-row">
                      <label>
                        Kích hoạt khi
                        <select
                          className="fs-select"
                          aria-label="Kích hoạt khi"
                          value={normalizeReaction(currentStk.reaction)?.trigger || "none"}
                          onChange={(e) => {
                            const trigger = e.target.value;
                            previewRef.current = null;
                            setStickers((prev) =>
                              prev.map((stk, i) =>
                                i !== selectedStkIdx
                                  ? stk
                                  : {
                                      ...stk,
                                      reaction:
                                        trigger === "none"
                                          ? undefined
                                          : {
                                              ...(normalizeReaction(stk.reaction) || SMILE_BOUNCE),
                                              trigger,
                                            },
                                    },
                              ),
                            );
                          }}
                        >
                          <option value="none">Luôn hiển thị (tĩnh)</option>
                          <option value="smile">Cười</option>
                          <option value="mouthOpen">Há miệng</option>
                          <option value="wink">Nháy một mắt</option>
                        </select>
                      </label>
                      {normalizeReaction(currentStk.reaction) && (
                        <>
                          <label>
                            Hiệu ứng
                            <select
                              className="fs-select"
                              aria-label="Hiệu ứng"
                              value={currentStk.reaction.effect}
                              onChange={(e) => {
                                const effect = e.target.value;
                                previewRef.current = null;
                                setStickers((prev) =>
                                  prev.map((stk, i) =>
                                    i !== selectedStkIdx
                                      ? stk
                                      : { ...stk, reaction: { ...stk.reaction, effect } },
                                  ),
                                );
                              }}
                            >
                              <option value="bounce">Nảy nhẹ</option>
                              <option value="float">Bay lên rồi mờ dần</option>
                              <option value="pulse">Phóng to hai nhịp</option>
                              <option value="twinkle">Lóe sáng ba nhịp</option>
                            </select>
                          </label>
                          <label>
                            Độ nhạy: {Math.round((currentStk.reaction.sensitivity ?? 0.5) * 100)}%
                            <input
                              className="fs-range"
                              type="range"
                              aria-label="Độ nhạy biểu cảm"
                              min="0"
                              max="1"
                              step="0.05"
                              value={currentStk.reaction.sensitivity ?? 0.5}
                              onChange={(e) => {
                                const sensitivity = +e.target.value;
                                previewRef.current = null;
                                setStickers((prev) =>
                                  prev.map((stk, i) =>
                                    i !== selectedStkIdx
                                      ? stk
                                      : { ...stk, reaction: { ...stk.reaction, sensitivity } },
                                  ),
                                );
                              }}
                            />
                          </label>
                          <button
                            className="fs-btn"
                            type="button"
                            disabled={!faceCount}
                            onClick={() => {
                              const startedAt = performance.now();
                              const config = JSON.stringify(currentStk.reaction);
                              previewRef.current = {
                                id: currentStk.id,
                                sample: (stk, now) =>
                                  JSON.stringify(stk.reaction) === config
                                    ? reactionAt(stk.reaction.effect, startedAt, now)
                                    : null,
                              };
                            }}
                          >
                            Thử hiệu ứng
                          </button>
                          <small>
                            {faceCount
                              ? "Thử animation trên các khuôn mặt đang thấy; camera nhận diện biểu cảm thật."
                              : "Cần ảnh hoặc camera có khuôn mặt để thử hiệu ứng."}
                          </small>
                        </>
                      )}
                    </div>

                    <div className="fs-slider-row">
                      <div className="fs-slider-header">
                        <span>Điểm neo giải phẫu</span>
                      </div>
                      <select
                        className="fs-select"
                        value={currentStk.anchor || "cheeks"}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStickers((prev) => {
                            const c = [...prev];
                            c[selectedStkIdx] = {
                              ...c[selectedStkIdx],
                              anchor: val,
                              offsetX: 0,
                              offsetY: 0,
                            };
                            return c;
                          });
                        }}
                      >
                        {Object.values(FACE_ANCHORS).map((anc) => (
                          <option key={anc.id} value={anc.id}>
                            {anc.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="fs-slider-row">
                      <div className="fs-slider-header">
                        <span>Kích thước</span>
                        <span className="fs-slider-val">
                          {Math.round((currentStk.scale || 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        className="fs-range"
                        min="0.2"
                        max="2.5"
                        step="0.05"
                        value={currentStk.scale || 1}
                        onChange={(e) => {
                          const val = +e.target.value;
                          setStickers((prev) => {
                            const c = [...prev];
                            c[selectedStkIdx] = { ...c[selectedStkIdx], scale: val };
                            return c;
                          });
                        }}
                      />
                    </div>

                    <div className="fs-slider-row">
                      <div className="fs-slider-header">
                        <span>Góc xoay</span>
                        <span className="fs-slider-val">{currentStk.rotation || 0}°</span>
                      </div>
                      <input
                        type="range"
                        className="fs-range"
                        min="-180"
                        max="180"
                        step="1"
                        value={currentStk.rotation || 0}
                        onChange={(e) => {
                          const val = +e.target.value;
                          setStickers((prev) => {
                            const c = [...prev];
                            c[selectedStkIdx] = { ...c[selectedStkIdx], rotation: val };
                            return c;
                          });
                        }}
                      />
                    </div>

                    <div className="fs-slider-row">
                      <div className="fs-slider-header">
                        <span>Độ trong suốt</span>
                        <span className="fs-slider-val">
                          {Math.round((currentStk.opacity ?? 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        className="fs-range"
                        min="0.1"
                        max="1"
                        step="0.05"
                        value={currentStk.opacity ?? 1}
                        onChange={(e) => {
                          const val = +e.target.value;
                          setStickers((prev) => {
                            const c = [...prev];
                            c[selectedStkIdx] = { ...c[selectedStkIdx], opacity: val };
                            return c;
                          });
                        }}
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            {/* TAB 2: PRESETS (1-CLICK TEMPLATES) */}
            {activeTab === "presets" && (
              <div className="fs-section">
                <div className="fs-sec-title">
                  <span>Mẫu Bộ Lọc Có Sẵn (1 Chạm)</span>
                </div>
                <div className="fs-presets-grid">
                  {PRESET_TEMPLATES.map((tpl, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="fs-preset-card"
                      onClick={() => handleApplyTemplate(tpl)}
                    >
                      <span className="fs-preset-icon">
                        {tpl.icon === "SGT" ? (
                          <span className="fs-custom-stk-badge sm">SGT</span>
                        ) : (
                          tpl.icon
                        )}
                      </span>
                      <span className="fs-preset-name">{tpl.name}</span>
                      <span className="fs-preset-desc">{tpl.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 3: SKIN & SHAPE */}
            {activeTab === "skin" && (
              <div className="fs-section">
                <div className="fs-sec-title">
                  <span>Da & Dáng Mặt (WebGL 60 FPS)</span>
                  <button
                    type="button"
                    className="fs-del-btn"
                    style={{ fontSize: 11, color: "var(--fs-cyan)" }}
                    onClick={() =>
                      setBeauty({
                        smooth: 40,
                        bright: 25,
                        rosy: 20,
                        glow: 15,
                        slim: 10,
                        eyes: 10,
                        lip: 0,
                        blush: 0,
                        tone: "cream",
                        temp: 0,
                      })
                    }
                  >
                    Đặt lại
                  </button>
                </div>

                <div className="fs-slider-row">
                  <div className="fs-slider-header">
                    <span>Mịn da tự nhiên</span>
                    <span className="fs-slider-val">{beauty.smooth}</span>
                  </div>
                  <input
                    type="range"
                    className="fs-range"
                    min="0"
                    max="100"
                    value={beauty.smooth}
                    onChange={(e) => setBeauty((b) => ({ ...b, smooth: +e.target.value }))}
                  />
                </div>

                <div className="fs-slider-row">
                  <div className="fs-slider-header">
                    <span>Sáng da</span>
                    <span className="fs-slider-val">{beauty.bright}</span>
                  </div>
                  <input
                    type="range"
                    className="fs-range"
                    min="0"
                    max="100"
                    value={beauty.bright}
                    onChange={(e) => setBeauty((b) => ({ ...b, bright: +e.target.value }))}
                  />
                </div>

                <div className="fs-slider-row">
                  <div className="fs-slider-header">
                    <span>Hồng hào tươi tắn</span>
                    <span className="fs-slider-val">{beauty.rosy}</span>
                  </div>
                  <input
                    type="range"
                    className="fs-range"
                    min="0"
                    max="100"
                    value={beauty.rosy}
                    onChange={(e) => setBeauty((b) => ({ ...b, rosy: +e.target.value }))}
                  />
                </div>

                <div className="fs-slider-row">
                  <div className="fs-slider-header">
                    <span>Rạng rỡ căng bóng</span>
                    <span className="fs-slider-val">{beauty.glow}</span>
                  </div>
                  <input
                    type="range"
                    className="fs-range"
                    min="0"
                    max="100"
                    value={beauty.glow}
                    onChange={(e) => setBeauty((b) => ({ ...b, glow: +e.target.value }))}
                  />
                </div>

                <div className="fs-slider-row">
                  <div className="fs-slider-header">
                    <span>Thon gọn cằm V-line</span>
                    <span className="fs-slider-val">{beauty.slim}</span>
                  </div>
                  <input
                    type="range"
                    className="fs-range"
                    min="0"
                    max="100"
                    value={beauty.slim}
                    onChange={(e) => setBeauty((b) => ({ ...b, slim: +e.target.value }))}
                  />
                </div>

                <div className="fs-slider-row">
                  <div className="fs-slider-header">
                    <span>Mắt to tròn</span>
                    <span className="fs-slider-val">{beauty.eyes}</span>
                  </div>
                  <input
                    type="range"
                    className="fs-range"
                    min="0"
                    max="100"
                    value={beauty.eyes}
                    onChange={(e) => setBeauty((b) => ({ ...b, eyes: +e.target.value }))}
                  />
                </div>

                <div className="fs-slider-row">
                  <div className="fs-slider-header">
                    <span>Tông da (Lạnh - Ấm)</span>
                    <span className="fs-slider-val">{beauty.temp || 0}</span>
                  </div>
                  <input
                    type="range"
                    className="fs-range"
                    min="-100"
                    max="100"
                    value={beauty.temp || 0}
                    onChange={(e) => setBeauty((b) => ({ ...b, temp: +e.target.value }))}
                  />
                </div>
              </div>
            )}

            {/* TAB 4: MAKEUP */}
            {activeTab === "makeup" && (
              <>
                <div className="fs-section">
                  <div className="fs-sec-title">
                    <span>Son Môi</span>
                    <span style={{ fontSize: 11, color: "var(--fs-cyan)" }}>{look.lip}</span>
                  </div>

                  <div className="fs-slider-row">
                    <div className="fs-slider-header">
                      <span>Độ đậm son môi</span>
                      <span className="fs-slider-val">{beauty.lip}</span>
                    </div>
                    <input
                      type="range"
                      className="fs-range"
                      min="0"
                      max="100"
                      value={beauty.lip}
                      onChange={(e) => setBeauty((b) => ({ ...b, lip: +e.target.value }))}
                    />
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                    {LIP_COLORS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setLook((l) => ({ ...l, lip: item.id }))}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "4px 8px",
                          borderRadius: 99,
                          border:
                            look.lip === item.id
                              ? "2px solid #fff"
                              : "1px solid rgba(255,255,255,0.15)",
                          background: "rgba(255,255,255,0.06)",
                          color: "#fff",
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        <span
                          style={{
                            width: 12,
                            height: 12,
                            borderRadius: "50%",
                            background: item.color,
                          }}
                        />
                        <span>{item.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="fs-section">
                  <div className="fs-sec-title">
                    <span>Má Hồng</span>
                  </div>

                  <div className="fs-slider-row">
                    <div className="fs-slider-header">
                      <span>Độ đậm má hồng</span>
                      <span className="fs-slider-val">{beauty.blush}</span>
                    </div>
                    <input
                      type="range"
                      className="fs-range"
                      min="0"
                      max="100"
                      value={beauty.blush}
                      onChange={(e) => setBeauty((b) => ({ ...b, blush: +e.target.value }))}
                    />
                  </div>

                  <div className="fs-slider-row">
                    <div className="fs-slider-header">
                      <span>Kiểu đánh má</span>
                    </div>
                    <select
                      className="fs-select"
                      value={look.blush}
                      onChange={(e) => setLook((l) => ({ ...l, blush: e.target.value }))}
                    >
                      {BLUSH_STYLES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </>
            )}

            {/* TAB 5: COLOR & OPTICS */}
            {activeTab === "color" && (
              <div className="fs-section">
                <div className="fs-sec-title">
                  <span>Màu Sắc & Bù Sáng Quang Học</span>
                </div>

                <div className="fs-slider-row">
                  <div className="fs-slider-header">
                    <span>Bù sáng quang học EV</span>
                    <span className="fs-slider-val">
                      {color.ev > 0 ? `+${color.ev}` : color.ev}
                    </span>
                  </div>
                  <input
                    type="range"
                    className="fs-range"
                    min="-1.5"
                    max="1.5"
                    step="0.05"
                    value={color.ev || 0}
                    onChange={(e) => setColor((c) => ({ ...c, ev: +e.target.value }))}
                  />
                </div>

                <div className="fs-slider-row">
                  <div className="fs-slider-header">
                    <span>Bộ lọc điện ảnh</span>
                  </div>
                  <select
                    className="fs-select"
                    value={color.flt || "none"}
                    onChange={(e) => setColor((c) => ({ ...c, flt: e.target.value }))}
                  >
                    <option value="none">Gốc (Không lọc)</option>
                    <option value="trong">Trong trẻo (Hàn Quốc)</option>
                    <option value="am">Ấm áp (Nắng chiều SECC)</option>
                    <option value="film">Điện ảnh cổ điển</option>
                    <option value="hong">Hồng phấn nhẹ nhàng</option>
                  </select>
                </div>

                {color.flt !== "none" && (
                  <div className="fs-slider-row">
                    <div className="fs-slider-header">
                      <span>Độ mạnh bộ lọc</span>
                      <span className="fs-slider-val">{color.fltA}%</span>
                    </div>
                    <input
                      type="range"
                      className="fs-range"
                      min="0"
                      max="100"
                      value={color.fltA}
                      onChange={(e) => setColor((c) => ({ ...c, fltA: +e.target.value }))}
                    />
                  </div>
                )}
              </div>
            )}

            {/* TAB 6: MY FILTERS */}
            {activeTab === "myFilters" && (
              <div className="fs-section">
                <div className="fs-sec-title">
                  <span>Kho Bộ Lọc Trên Odoo ({savedList.length})</span>
                  <button
                    type="button"
                    className="fs-btn"
                    style={{ padding: "3px 8px", fontSize: 11 }}
                    onClick={() => syncRemoteFilters().then((list) => setSavedList(list))}
                  >
                    Đồng bộ Odoo
                  </button>
                </div>

                {savedList.length === 0 ? (
                  <div
                    style={{
                      fontSize: 12,
                      color: "rgba(255,255,255,0.5)",
                      textAlign: "center",
                      padding: "16px 0",
                    }}
                  >
                    Chưa có bộ lọc nào được lưu. Thiết kế xong hãy bấm "Upload Filter"!
                  </div>
                ) : (
                  savedList.map((f) => {
                    const downloaded = isFilterDownloaded(f.id);
                    const isDownloading = dlFilterId === f.id;
                    return (
                      <div
                        key={f.id}
                        className={`fs-layer-card ${filterId === f.id ? "selected" : ""}`}
                        onClick={() => handleLoadSaved(f)}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span
                            style={{
                              fontSize: 24,
                              position: "relative",
                              display: "inline-grid",
                              placeItems: "center",
                              width: 36,
                              height: 36,
                              borderRadius: "50%",
                              background: "rgba(255,255,255,0.08)",
                            }}
                          >
                            {f.icon || "✨"}
                            {!downloaded && !isDownloading ? (
                              <span
                                style={{
                                  position: "absolute",
                                  right: -2,
                                  bottom: -2,
                                  width: 15,
                                  height: 15,
                                  borderRadius: "50%",
                                  background: "#111",
                                  border: "1px solid rgba(255,255,255,0.7)",
                                  display: "grid",
                                  placeItems: "center",
                                }}
                                title="Bấm để tải từ đám mây"
                              >
                                <Icon name="download" size={9} />
                              </span>
                            ) : null}
                          </span>
                          <div>
                            <div style={{ fontSize: 13, fontWeight: 700 }}>{f.name}</div>
                            <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.5)" }}>
                              {isDownloading
                                ? `Đang tải về máy ${dlPct}%...`
                                : `${f.stickers?.length || 0} sticker · ${f.status === "odoo" ? "Đã upload Odoo" : "Chưa upload"}${!downloaded ? " · Chưa tải về" : " · Đã tải sẵn"}`}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          {f.status !== "odoo" && (
                            <button
                              type="button"
                              className="fs-btn primary"
                              style={{ padding: "4px 8px", fontSize: 11 }}
                              title="Upload bộ lọc này lên Odoo & Cloudinary"
                              onClick={async (e) => {
                                e.stopPropagation();
                                setSavingOdoo(true);
                                try {
                                  await saveFilterToOdoo(f);
                                  setSavedList(getCustomFilters());
                                  showToast(`Đã upload “${f.name}” lên Odoo!`);
                                } catch (err) {
                                  showToast(err.message || "Lỗi upload filter");
                                } finally {
                                  setSavingOdoo(false);
                                }
                              }}
                            >
                              <Icon name="upload" size={12} />
                              <span>Upload</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="fs-del-btn"
                            title="Xóa bộ lọc khỏi Odoo"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (
                                confirm(`Bạn có chắc muốn xóa bộ lọc "${f.name}" khỏi Odoo không?`)
                              ) {
                                deleteCustomFilter(f.id);
                                setSavedList(getCustomFilters());
                                showToast("Đã xóa bộ lọc khỏi Odoo");
                              }
                            }}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Nút Upload Filter cố định dưới chân bảng chỉnh sửa */}
          <div
            style={{
              padding: "12px 16px",
              borderTop: "1px solid rgba(255,255,255,0.08)",
              background: "rgba(15,18,28,0.95)",
              display: "flex",
              gap: 8,
            }}
          >
            <button
              type="button"
              className="fs-btn primary"
              style={{
                flex: 1,
                justifyContent: "center",
                padding: "10px 14px",
                fontSize: 13.5,
                fontWeight: 700,
              }}
              onClick={handleUploadFilter}
              disabled={savingOdoo || uploadingStk}
            >
              <Icon name="upload" size={16} />
              <span>
                {savingOdoo
                  ? "Đang Upload Filter lên Odoo & Cloudinary..."
                  : `Upload Filter “${filterName || "Mới"}”`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* 3. Toast Message */}
      {toast && <div className="fs-toast">{toast}</div>}
    </div>
  );
}
