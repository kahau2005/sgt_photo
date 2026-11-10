/* Logo Saigon Trade (chỉ logo, không kèm dòng chữ phụ). Logo ảnh (BRAND.logo) là chữ trắng trên nền đỏ,
   nên đặt trên nền đỏ thương hiệu; không có ảnh thì vẽ biểu tượng bằng SVG (nét trắng, nền trong suốt) */
import { BRAND } from "../config.js";

export default function Logo() {
  return (
    <span className="logo">
      {BRAND.logo ? (
        <img className="logo-img" src={BRAND.logo} alt={BRAND.name} width="144" height="44" />
      ) : (
        <span className="logo-fb">
          <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true">
            <path
              d="M18 10.5 9.5 18H30.5M9.5 21.5H30.5L22 29.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <b>{BRAND.name.toUpperCase()}</b>
        </span>
      )}
    </span>
  );
}
