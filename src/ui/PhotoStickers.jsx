/* Bộ sticker chủ đề nhiếp ảnh (vẽ bằng SVG nguyên bản): máy ảnh retro, dải phim 35mm,
   ảnh polaroid dán băng dính, tia sáng flash, vòng khẩu độ và con dấu kỷ niệm.
   Phong cách Liquid Glass & Scrapbook hiện đại, nhẹ, sắc nét ở mọi độ phân giải. */

export function RetroCameraSticker({ className = "", style = {} }) {
  return (
    <div className={`pst-item ${className}`} style={style} aria-hidden="true">
      <svg viewBox="0 0 120 100" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient
            id="camBody"
            x1="0"
            y1="20"
            x2="120"
            y2="100"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#FF6B6B" />
            <stop offset="50%" stopColor="#EE5253" />
            <stop offset="100%" stopColor="#C23616" />
          </linearGradient>
          <linearGradient
            id="camTop"
            x1="0"
            y1="12"
            x2="120"
            y2="34"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#FFF5F5" />
            <stop offset="100%" stopColor="#FED7D7" />
          </linearGradient>
          <radialGradient id="camLens" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#4A5568" />
            <stop offset="60%" stopColor="#1A202C" />
            <stop offset="100%" stopColor="#0F172A" />
          </radialGradient>
          <linearGradient id="camGleam" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#67E8F9" stopOpacity="0.8" />
            <stop offset="50%" stopColor="#A855F7" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
          </linearGradient>
          <filter id="camDrop" x="-10%" y="-10%" width="130%" height="130%">
            <feDropShadow dx="0" dy="8" stdDeviation="6" floodColor="#B91C1C" floodOpacity="0.25" />
          </filter>
        </defs>
        <g filter="url(#camDrop)">
          {/* Nút chụp & bánh xe xoay */}
          <rect x="22" y="10" width="16" height="7" rx="3" fill="#E2E8F0" />
          <rect x="84" y="12" width="14" height="5" rx="2" fill="#CBD5E1" />
          {/* Nửa trên máy ảnh */}
          <path
            d="M12 28C12 22 16 17 22 17H98C104 17 108 22 108 28V36H12V28Z"
            fill="url(#camTop)"
          />
          {/* Kính ngắm & đèn flash nhỏ */}
          <rect
            x="24"
            y="22"
            width="14"
            height="9"
            rx="2"
            fill="#1E293B"
            stroke="#CBD5E1"
            strokeWidth="1"
          />
          <circle cx="94" cy="26" r="4.5" fill="#FBBF24" />
          <circle cx="94" cy="26" r="2.5" fill="#FEF08A" />
          {/* Thân máy chính */}
          <rect x="12" y="34" width="96" height="56" rx="14" fill="url(#camBody)" />
          {/* Vạch kẻ trang trí */}
          <path
            d="M12 48H108"
            stroke="#FFFFFF"
            strokeOpacity="0.25"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
          {/* Vành ống kính ngoài */}
          <circle cx="60" cy="62" r="24" fill="#FFFFFF" fillOpacity="0.9" />
          <circle cx="60" cy="62" r="22" fill="#E2E8F0" />
          {/* Vành ống kính kim loại */}
          <circle cx="60" cy="62" r="18.5" fill="url(#camLens)" />
          {/* Ánh phản chiếu thấu kính */}
          <ellipse
            cx="55"
            cy="56"
            rx="8"
            ry="5"
            transform="rotate(-30 55 56)"
            fill="url(#camGleam)"
          />
          <circle cx="66" cy="68" r="2.5" fill="#FFFFFF" fillOpacity="0.75" />
          {/* Logo/chấm nhỏ góc */}
          <circle cx="25" cy="74" r="3.5" fill="#FFFFFF" fillOpacity="0.6" />
        </g>
      </svg>
    </div>
  );
}

export function FilmStripSticker({ className = "", style = {} }) {
  return (
    <div className={`pst-item ${className}`} style={style} aria-hidden="true">
      <svg viewBox="0 0 110 90" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient
            id="filmBase"
            x1="5"
            y1="10"
            x2="105"
            y2="80"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
          <linearGradient id="picGrad1" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FDA4AF" />
            <stop offset="100%" stopColor="#FB7185" />
          </linearGradient>
          <linearGradient id="picGrad2" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FED7AA" />
            <stop offset="100%" stopColor="#F97316" />
          </linearGradient>
          <filter id="filmDrop" x="-10%" y="-10%" width="130%" height="130%">
            <feDropShadow dx="0" dy="6" stdDeviation="5" floodColor="#0F172A" floodOpacity="0.22" />
          </filter>
        </defs>
        <g filter="url(#filmDrop)">
          {/* Thân dải phim uốn nhẹ */}
          <rect
            x="8"
            y="12"
            width="94"
            height="64"
            rx="8"
            fill="url(#filmBase)"
            stroke="#334155"
            strokeWidth="1"
          />
          {/* Hàng lỗ răng cưa trên */}
          {[16, 28, 40, 52, 64, 76, 88].map((x, i) => (
            <rect
              key={"top-" + i}
              x={x}
              y="16"
              width="6"
              height="7"
              rx="1.5"
              fill="#FFFFFF"
              fillOpacity="0.85"
            />
          ))}
          {/* Khung ảnh 1 */}
          <rect x="16" y="27" width="34" height="34" rx="4" fill="url(#picGrad1)" />
          <circle cx="33" cy="40" r="6" fill="#FFFFFF" fillOpacity="0.8" />
          <path
            d="M20 56C23 50 30 50 35 54C38 51 44 51 47 56H20Z"
            fill="#FFFFFF"
            fillOpacity="0.65"
          />
          {/* Khung ảnh 2 */}
          <rect x="58" y="27" width="36" height="34" rx="4" fill="url(#picGrad2)" />
          <path d="M66 38L73 47H85L78 38H66Z" fill="#FFFFFF" fillOpacity="0.75" />
          <circle cx="82" cy="35" r="3" fill="#FEF08A" />
          {/* Hàng lỗ răng cưa dưới */}
          {[16, 28, 40, 52, 64, 76, 88].map((x, i) => (
            <rect
              key={"bot-" + i}
              x={x}
              y="65"
              width="6"
              height="7"
              rx="1.5"
              fill="#FFFFFF"
              fillOpacity="0.85"
            />
          ))}
        </g>
      </svg>
    </div>
  );
}

export function PolaroidMiniSticker({ className = "", style = {} }) {
  return (
    <div className={`pst-item ${className}`} style={style} aria-hidden="true">
      <svg viewBox="0 0 100 110" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <filter id="polDrop" x="-15%" y="-10%" width="135%" height="130%">
            <feDropShadow dx="0" dy="7" stdDeviation="6" floodColor="#B91C1C" floodOpacity="0.18" />
          </filter>
          <linearGradient
            id="photoSunset"
            x1="16"
            y1="20"
            x2="84"
            y2="76"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#FB7185" />
            <stop offset="50%" stopColor="#F43F5E" />
            <stop offset="100%" stopColor="#E11D48" />
          </linearGradient>
        </defs>
        <g filter="url(#polDrop)">
          {/* Băng dính Washi Tape nghiêng */}
          <rect
            x="30"
            y="2"
            width="40"
            height="13"
            rx="2"
            fill="#FDE047"
            fillOpacity="0.85"
            transform="rotate(-4 50 8)"
          />
          {/* Khung ảnh Polaroid trắng */}
          <rect
            x="10"
            y="10"
            width="80"
            height="92"
            rx="6"
            fill="#FFFFFF"
            stroke="#F1F5F9"
            strokeWidth="1"
          />
          {/* Phần ảnh vuông bên trong */}
          <rect x="18" y="18" width="64" height="58" rx="4" fill="url(#photoSunset)" />
          {/* Hình tim cười / mặt cười trong ảnh */}
          <path
            d="M50 48C50 48 40 40 36 34C32 28 38 22 44 26C47 28 50 32 50 32C50 32 53 28 56 26C62 22 68 28 64 34C60 40 50 48 50 48Z"
            fill="#FFFFFF"
            fillOpacity="0.9"
          />
          {/* Dòng chữ viết tay "Say Cheese!" */}
          <path
            d="M26 84C32 82 40 85 46 83M52 83C58 84 66 82 72 83"
            stroke="#DC2626"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="74" cy="83" r="1.5" fill="#DC2626" />
        </g>
      </svg>
    </div>
  );
}

export function SparkleFlashSticker({ className = "", style = {} }) {
  return (
    <div className={`pst-item ${className}`} style={style} aria-hidden="true">
      <svg viewBox="0 0 60 60" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="spkGrad" x1="0" y1="0" x2="60" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFBEB" />
            <stop offset="40%" stopColor="#FDE047" />
            <stop offset="100%" stopColor="#F59E0B" />
          </linearGradient>
          <filter id="spkGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>
        <g filter="url(#spkGlow)">
          {/* Ngôi sao 4 cánh chính */}
          <path
            d="M30 4C30 18 34 26 48 30C34 34 30 42 30 56C30 42 26 34 12 30C26 26 30 18 30 4Z"
            fill="url(#spkGrad)"
          />
          {/* Ánh chéo nhỏ */}
          <path
            d="M30 18C30 25 32 28 39 30C32 32 30 35 30 42C30 35 28 32 21 30C28 28 30 25 30 18Z"
            fill="#FFFFFF"
            fillOpacity="0.85"
          />
          <circle cx="30" cy="30" r="3.5" fill="#FFFFFF" />
        </g>
      </svg>
    </div>
  );
}

export function ApertureSticker({ className = "", style = {} }) {
  return (
    <div className={`pst-item ${className}`} style={style} aria-hidden="true">
      <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient
            id="apertureRim"
            x1="0"
            y1="0"
            x2="80"
            y2="80"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#FF8F70" />
            <stop offset="100%" stopColor="#E11D48" />
          </linearGradient>
          <filter id="apDrop" x="-10%" y="-10%" width="130%" height="130%">
            <feDropShadow dx="0" dy="5" stdDeviation="5" floodColor="#E11D48" floodOpacity="0.2" />
          </filter>
        </defs>
        <g filter="url(#apDrop)">
          {/* Vòng ngoài */}
          <circle
            cx="40"
            cy="40"
            r="35"
            stroke="url(#apertureRim)"
            strokeWidth="3"
            fill="#FFFFFF"
            fillOpacity="0.75"
          />
          <circle cx="40" cy="40" r="29" stroke="#FDA4AF" strokeWidth="1" strokeDasharray="3 3" />
          {/* Các lá khẩu độ */}
          <path d="M40 18L57 28L47 47L30 37Z" fill="#F43F5E" fillOpacity="0.8" />
          <path d="M57 28L62 47L45 57L40 38Z" fill="#E11D48" fillOpacity="0.85" />
          <path d="M62 47L49 62L32 52L45 37Z" fill="#BE123C" fillOpacity="0.8" />
          <path d="M49 62L32 62L22 43L39 43Z" fill="#FB7185" fillOpacity="0.85" />
          <path d="M32 62L18 47L28 28L42 43Z" fill="#FDA4AF" fillOpacity="0.85" />
          <path d="M18 47L23 28L40 18L35 37Z" fill="#F43F5E" fillOpacity="0.75" />
          {/* Tâm sáng */}
          <polygon points="40,32 47,37 47,43 40,48 33,43 33,37" fill="#FFFFFF" />
        </g>
      </svg>
    </div>
  );
}

export function MemoriesBadgeSticker({ className = "", style = {} }) {
  return (
    <div className={`pst-item ${className}`} style={style} aria-hidden="true">
      <svg viewBox="0 0 96 96" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="stampBg" x1="0" y1="0" x2="96" y2="96" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFF1F2" />
            <stop offset="100%" stopColor="#FFE4E6" />
          </linearGradient>
          <filter id="badgeDrop" x="-10%" y="-10%" width="130%" height="130%">
            <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#B91C1C" floodOpacity="0.18" />
          </filter>
        </defs>
        <g filter="url(#badgeDrop)">
          {/* Viền tròn răng cưa tem thư / stamp */}
          <circle
            cx="48"
            cy="48"
            r="42"
            fill="url(#stampBg)"
            stroke="#E11D48"
            strokeWidth="2.5"
            strokeDasharray="5 3"
          />
          <circle cx="48" cy="48" r="34" fill="#FFFFFF" stroke="#FDA4AF" strokeWidth="1.5" />
          {/* Icon máy ảnh mini ở tâm */}
          <rect x="36" y="40" width="24" height="17" rx="3.5" fill="#E11D48" />
          <rect x="44" y="37" width="8" height="3" rx="1" fill="#BE123C" />
          <circle cx="48" cy="48.5" r="4.5" fill="#FFFFFF" />
          <circle cx="48" cy="48.5" r="2.5" fill="#E11D48" />
          {/* Ngôi sao nhỏ trang trí */}
          <path
            d="M48 22L49.5 25.5L53 27L49.5 28.5L48 32L46.5 28.5L43 27L46.5 25.5L48 22Z"
            fill="#F59E0B"
          />
          <path
            d="M48 64L49.5 67.5L53 69L49.5 70.5L48 74L46.5 70.5L43 69L46.5 67.5L48 64Z"
            fill="#F59E0B"
          />
        </g>
      </svg>
    </div>
  );
}

/** Tập hợp các sticker trang trí rải quanh vùng Hero (giữ lại các chi tiết nhẹ nhàng bên cạnh khung ảnh) */
export default function PhotoStickers() {
  return (
    <div className="pst-layer" aria-hidden="true">
      {/* Tấm polaroid kẹp ghim bên cạnh chồng ảnh */}
      <PolaroidMiniSticker className="pst-pos-pol" />
      {/* Con dấu kỷ niệm góc trên */}
      <MemoriesBadgeSticker className="pst-pos-badge" />
      {/* Các tia sáng flash lấp lánh nhẹ */}
      <SparkleFlashSticker className="pst-pos-spk1" />
      <SparkleFlashSticker className="pst-pos-spk2" />
    </div>
  );
}
