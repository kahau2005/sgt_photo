/* Hiệu ứng toàn trang, đặt một lần ở mỗi trang:
   - Màn đỏ: intro lần đầu mỗi phiên (logo nảy + lấp lánh, chữ nhảy từng ký tự; ~1,7 giây, chạm / Esc để bỏ qua),
     mở ra kiểu ống kính (vòng tròn rộng dần từ giữa). Bấm liên kết sang trang khác: vòng đỏ lan ra từ chỗ bấm → trang mới mở ra
   - Con trỏ chấm mềm (chỉ máy có chuột), gợn tròn khi bấm, nút từ tính, hiện dần khi cuộn, thanh tiến độ cuộn */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { fine, lite, mobile, reduce, readStore, writeStore } from "../lib/env.js";
import { BRAND, VENUE } from "../config.js";
import { INTRO_DONE, ripple, useMagnetic, useReveal } from "./fx.jsx";

const SEEN = "st_intro",
  NAV = "st_nav",
  READY = "st:page-ready";
/* thời gian (ms): logo vẽ xong lúc ~560 ở trạng thái 'in' (motion.css) → chuyển trang ngay sau đó;
   trang mới giữ màn đỏ tối thiểu ENTER_MIN, chờ dữ liệu tối đa ENTER_MAX rồi mới mở ra */
const LEAVE_AT = 640,
  ENTER_MIN = 160,
  ENTER_MAX = 1200;

/** Trang gọi khi dữ liệu chính đã tải xong (hoặc lỗi) → màn đỏ của lần chuyển trang mở ra, không lộ trang trống */
export function markReady() {
  if (window.__stReady) return;
  window.__stReady = true;
  window.dispatchEvent(new Event(READY));
}
const html = document.documentElement;
const TAP = "a[href],button,[role=button],input,select,textarea,label,summary,.tile,.ev-card";

/* trạng thái ban đầu tính một lần khi nạp trang, gắn ngay html.intro-on để các hiệu ứng khác chờ */
const skipCurtain = reduce || lite || mobile;
const START = skipCurtain
  ? "gone"
  : readStore("sessionStorage", NAV, false)
    ? "enter"
    : readStore("sessionStorage", SEEN, false)
      ? "gone"
      : "intro";
if (START !== "gone") html.classList.add("intro-on");

/* khung nhìn cắt sát nét logo (nét trải từ 20 đến 80) để logo lấp gần kín ô .cv-logo */
const MARK = (
  <svg className="cv-mark" viewBox="16 16 68 68" aria-hidden="true">
    <path pathLength="1" d="M45 26 24 45H76" />
    <path pathLength="1" d="M24 55H76L55 74" />
  </svg>
);

function Curtain() {
  const [st, setSt] = useState(START); /* intro | enter | out | in | gone */
  const [at, setAt] = useState({ x: "50%", y: "50%" }); /* tâm vòng tròn khi chuyển trang */
  const wasIntro = useRef(START === "intro");
  const target = useRef("");
  const finish = () => {
    writeStore("sessionStorage", SEEN, true);
    setSt("out");
  };

  /* màn che React đã vẽ (cùng khung hình) → gỡ lớp phủ tạm trong HTML (html.cv-pre, xem index.html) */
  useLayoutEffect(() => {
    html.classList.remove("cv-pre");
    if (skipCurtain) writeStore("sessionStorage", NAV, null);
  }, []);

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
    if (st === "enter") {
      /* giữ màn đỏ tới khi trang báo dữ liệu đã sẵn sàng (markReady), ít nhất ENTER_MIN, nhiều nhất ENTER_MAX */
      writeStore("sessionStorage", NAV, null);
      const t0 = performance.now();
      let tMin = 0;
      const open = () => {
        clearTimeout(tMin);
        tMin = setTimeout(() => setSt("out"), Math.max(0, ENTER_MIN - (performance.now() - t0)));
      };
      if (window.__stReady) open();
      else window.addEventListener(READY, open, { once: true });
      const tMax = setTimeout(() => setSt("out"), ENTER_MAX);
      return () => {
        clearTimeout(tMin);
        clearTimeout(tMax);
        window.removeEventListener(READY, open);
      };
    }
    if (st === "out") {
      html.classList.remove("intro-on");
      window.dispatchEvent(new Event(INTRO_DONE));
      const t = setTimeout(() => setSt("gone"), 900);
      return () => clearTimeout(t);
    }
    if (st === "in") {
      const t = setTimeout(() => {
        location.href = target.current;
      }, LEAVE_AT); /* đợi vòng đỏ phủ kín + logo vẽ xong */
      return () => clearTimeout(t);
    }
    return undefined;
  }, [st]); // eslint-disable-line react-hooks/exhaustive-deps

  /* bấm liên kết sang trang khác của site → vòng đỏ lan ra từ chỗ bấm rồi mới chuyển */
  useEffect(() => {
    if (skipCurtain) return undefined;
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return;
      const a = e.target.closest && e.target.closest("a[href]");
      if (!a || a.target || a.hasAttribute("download")) return;
      const u = new URL(a.href, location.href);
      if (
        u.origin !== location.origin ||
        u.pathname === location.pathname ||
        /^\/(api|media)\//.test(u.pathname)
      )
        return;
      e.preventDefault();
      writeStore("sessionStorage", NAV, true);
      target.current = u.href;
      wasIntro.current = false;
      setAt({ x: (e.clientX || innerWidth / 2) + "px", y: (e.clientY || innerHeight / 2) + "px" });
      setSt("in");
    };
    /* quay lại bằng nút Back (trang lấy từ bộ nhớ đệm) → bỏ màn che */
    const onShow = (e) => {
      if (e.persisted) {
        html.classList.remove("intro-on", "cv-pre");
        writeStore("sessionStorage", NAV, null);
        setSt("gone");
      }
    };
    document.addEventListener("click", onClick);
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  if (st === "gone") return null;
  const full = wasIntro.current;
  const word = BRAND.name.toUpperCase();
  return (
    <div
      className={"curtain " + st + (full ? " full" : "")}
      role="presentation"
      style={{ "--cx": at.x, "--cy": at.y }}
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
          {full ? (
            <>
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
            </>
          ) : null}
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
    const bar = document.querySelector(".sp-bar");
    let q = 0,
      scrolled = null,
      max = 0;
    const measure = () => {
      max = html.scrollHeight - innerHeight;
    };
    const upd = () => {
      q = 0;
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
