/* Hiệu ứng toàn trang:
   - Màn đỏ: intro lần đầu mỗi phiên (logo nảy + lấp lánh, chữ nhảy từng ký tự; ~1,7 giây, chạm / Esc để bỏ qua),
     mở ra kiểu ống kính (vòng tròn rộng dần từ giữa).
   - Con trỏ chấm mềm (chỉ máy có chuột), gợn tròn khi bấm, nút từ tính, hiện dần khi cuộn, thanh tiến độ cuộn */
import { useEffect, useState } from "react";
import { fine, lite, mobile, reduce, readStore, writeStore } from "../lib/env.js";
import { BRAND, VENUE } from "../config.js";
import { INTRO_DONE, ripple, useMagnetic, useReveal } from "./fx.jsx";

const SEEN = "st_intro";
const html = document.documentElement;
const TAP = "a[href],button,[role=button],input,select,textarea,label,summary,.tile,.ev-card";

const skipCurtain = reduce || lite || mobile;
const showIntro = !skipCurtain && !readStore("sessionStorage", SEEN, false);
if (showIntro) html.classList.add("intro-on");

/* khung nhìn cắt sát nét logo (nét trải từ 20 đến 80) để logo lấp gần kín ô .cv-logo */
const MARK = (
  <svg className="cv-mark" viewBox="16 16 68 68" aria-hidden="true">
    <path pathLength="1" d="M45 26 24 45H76" />
    <path pathLength="1" d="M24 55H76L55 74" />
  </svg>
);

function Curtain() {
  const [st, setSt] = useState(showIntro ? "intro" : "gone");
  const finish = () => {
    writeStore("sessionStorage", SEEN, true);
    setSt("out");
  };

  useEffect(() => {
    if (st === "intro") {
      html.style.overflow = "hidden";
      const t = setTimeout(finish, 1750);
      const onKey = (e) => {
        if (e.key === "Escape" || e.key === "Enter") finish();
      };
      window.addEventListener("keydown", onKey);
      return () => {
        clearTimeout(t);
        window.removeEventListener("keydown", onKey);
        html.style.overflow = "";
      };
    }
    if (st === "out") {
      html.classList.remove("intro-on");
      window.dispatchEvent(new Event(INTRO_DONE));
      const t = setTimeout(() => setSt("gone"), 900);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [st]);

  if (st === "gone") return null;
  const word = BRAND.name.toUpperCase();
  return (
    <div
      className={"curtain full " + st}
      role="presentation"
      onClick={st === "intro" ? finish : undefined}
    >
      <div className="cv-front">
        <div className="cv-in">
          <div className="cv-logo">
            {MARK}
            <i className="sp s1" />
            <i className="sp s2" />
            <i className="sp s3" />
            <i className="sp s4" />
          </div>
          <div className="cv-word">
            {[...word].map((ch, i) => (
              <span key={i} style={{ "--i": i }}>
                {ch === " " ? " " : ch}
              </span>
            ))}
          </div>
          <div className="cv-sub">
            {BRAND.tagline} · {VENUE.short}
          </div>
          <div className="cv-dots">
            <i />
            <i />
            <i />
          </div>
          <div className="cv-skip">Chạm để bỏ qua</div>
        </div>
      </div>
    </div>
  );
}

/** Gợn tròn nhỏ khi bấm vào nút / thẻ */
function useTapRipple() {
  useEffect(() => {
    if (skipCurtain) return undefined;
    const on = (e) => {
      if (html.classList.contains("booth-open")) return;
      if (e.button === 0 && e.target.closest && e.target.closest(TAP)) ripple(e.clientX, e.clientY);
    };
    window.addEventListener("pointerdown", on);
    return () => window.removeEventListener("pointerdown", on);
  }, []);
}

/** html[data-scrolled] khi đã cuộn; thanh tiến độ .sp-bar (trong thanh đầu trang) co giãn bằng transform.
   Không đặt biến CSS lên <html>: đổi biến ở gốc bắt trình duyệt tính lại style cả trang mỗi lần cuộn */
function useScrollState() {
  useEffect(() => {
    let bar = null;
    let q = 0,
      scrolled = null,
      max = 0;
    const measure = () => {
      max = html.scrollHeight - innerHeight;
    };
    const upd = () => {
      q = 0;
      if (!bar?.isConnected) bar = document.querySelector(".sp-bar");
      if (bar)
        bar.style.transform =
          "scaleX(" + (max > 0 ? Math.min(1, scrollY / max).toFixed(4) : 0) + ")";
      const s = scrollY > 8;
      if (s !== scrolled) {
        scrolled = s;
        html.toggleAttribute("data-scrolled", s);
      }
    };
    const on = () => {
      if (!q) q = requestAnimationFrame(upd);
    };
    const onResize = () => {
      measure();
      on();
    };
    /* chiều cao trang đổi khi dữ liệu tải xong / lọc → đo lại */
    const ro = "ResizeObserver" in window ? new ResizeObserver(onResize) : null;
    if (ro) ro.observe(document.body);
    measure();
    upd();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(q);
    };
  }, []);
}

/** Dừng trang trí ở các vùng khuất, kể cả section vừa được tải muộn. */
function usePauseOffscreen() {
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return undefined;
    const selector = ".hero,.section,.site-foot";
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => entry.target.toggleAttribute("data-off", !entry.isIntersecting));
    });
    const observe = (node) => {
      if (node.nodeType !== 1) return;
      if (node.matches(selector)) io.observe(node);
      node.querySelectorAll(selector).forEach((el) => io.observe(el));
    };
    observe(document.body);
    const mo = new MutationObserver((entries) => {
      if (html.classList.contains("booth-open")) return;
      for (const entry of entries) {
        entry.addedNodes.forEach(observe);
        entry.removedNodes.forEach((node) => {
          if (node.nodeType !== 1) return;
          io.unobserve(node);
          node.querySelectorAll(selector).forEach((el) => io.unobserve(el));
        });
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    const onVisibility = () => html.classList.toggle("fx-hidden", document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      io.disconnect();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      html.classList.remove("fx-hidden");
    };
  }, []);
}

export default function Effects() {
  useReveal();
  useMagnetic();
  useScrollState();
  usePauseOffscreen();
  useTapRipple();
  return <Curtain />;
}
