/* Bộ hiệu ứng chuyển động dùng chung — phong cách trẻ trung, năng động, nhẹ nhàng (tắt hết khi bật "giảm chuyển động"):
   - .rv nảy nhẹ lên khi cuộn tới (gắn data-in), .rv.split nảy từng từ, .rv-f tiêu đề hiện mềm;
     thứ tự xuất hiện theo biến CSS --i. Dùng data-in chứ không thêm class để React không xoá mất khi render lại.
   - Trong lúc intro / màn chuyển trang còn che (html.intro-on) thì chưa chạy, xong mới chạy (sự kiện st:intro-done)
   - CountUp: số đếm tăng rồi "nảy"; confetti() pháo giấy tông đỏ / trắng, ripple() gợn khi bấm */
import { Fragment, useEffect, useRef, useState } from "react";
import { reduce, fine, lite } from "../lib/env.js";
import { num } from "../lib/format.js";

export const INTRO_DONE = "st:intro-done";
const introOn = () => document.documentElement.classList.contains("intro-on");

/** Gọi cb ngay nếu intro đã xong, không thì chờ; trả về hàm huỷ */
export function afterIntro(cb) {
  if (!introOn()) {
    cb();
    return () => {};
  }
  const on = () => cb();
  window.addEventListener(INTRO_DONE, on, { once: true });
  return () => window.removeEventListener(INTRO_DONE, on);
}

/* ---------- Hiện dần khi cuộn tới ---------- */
export function useReveal() {
  useEffect(() => {
    const SEL = ".rv:not([data-in]),.rv-f:not([data-in])";
    const show = (el) => el.setAttribute("data-in", "");
    if (reduce || !("IntersectionObserver" in window)) {
      const all = () => document.querySelectorAll(SEL).forEach(show);
      all();
      const mo = new MutationObserver(all);
      mo.observe(document.body, { childList: true, subtree: true });
      return () => mo.disconnect();
    }
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (e.isIntersecting) {
            show(e.target);
            io.unobserve(e.target);
          }
        }),
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
    );
    const seen = new WeakSet();
    const scan = () => {
      if (introOn()) return;
      document.querySelectorAll(SEL).forEach((el) => {
        if (!seen.has(el)) {
          seen.add(el);
          io.observe(el);
        }
      });
    };
    let q = 0;
    const mo = new MutationObserver((mutations) => {
      // Chỉ quét lại khi thực sự có phần tử DOM mới được thêm vào, bỏ qua thay đổi text/attribute
      const hasAdded = mutations.some((m) => [...m.addedNodes].some((node) => node.nodeType === 1));
      if (!hasAdded) return;
      if (!q)
        q = requestAnimationFrame(() => {
          q = 0;
          scan();
        });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    const undo = afterIntro(scan);
    return () => {
      undo();
      mo.disconnect();
      io.disconnect();
      cancelAnimationFrame(q);
    };
  }, []);
}

/** Tiêu đề nảy lên từng từ. parts: mảng từ (chuỗi hoặc phần tử React), mặc định tách từ text; phần tử '\n' = xuống dòng cố định.
   Trình đọc màn hình đọc text */
export function Split({ text, parts, as: Tag = "h1", className, id }) {
  const list = parts || String(text).split(" ");
  return (
    <Tag className={className} id={id}>
      <span className="sr">{text}</span>
      <span className="rv split" aria-hidden="true">
        {/* dấu cách đặt ngoài khối từ, nếu không trình duyệt bỏ mất khoảng trắng cuối khối inline-block */}
        {list.map((w, i) =>
          w === "\n" ? (
            <br key={i} />
          ) : (
            <Fragment key={i}>
              <span className="w">
                <span style={{ "--i": i }}>{w}</span>
              </span>
              {i < list.length - 1 && list[i + 1] !== "\n" ? " " : null}
            </Fragment>
          ),
        )}
      </span>
    </Tag>
  );
}

/** Chữ xoay vòng (lật lên từng từ); dừng ở từ đầu khi giảm chuyển động */
export function Rotator({ words, every = 2600 }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduce || lite || words.length < 2) return undefined;
    let iv = 0;
    const undo = afterIntro(() => {
      iv = setInterval(() => setI((n) => (n + 1) % words.length), every);
    });
    return () => {
      undo();
      clearInterval(iv);
    };
  }, [words, every]);
  return (
    <span className="rot">
      <span key={i} className="rot-w">
        {words[i]}
      </span>
    </span>
  );
}

/** Số đếm tăng dần khi hiện trong màn hình rồi "nảy" một cái (giá trị đổi sau đó thì chạy tiếp từ số cũ) */
export function CountUp({ value, dur = 1400 }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(reduce ? value : 0);
  const [pop, setPop] = useState(false);
  const S = useRef({ from: 0, started: false }).current;
  useEffect(() => {
    if (reduce) {
      setShown(value);
      return undefined;
    }
    let raf = 0,
      undo = () => {},
      io = null;
    const run = () => {
      const a = S.from,
        t0 = performance.now();
      setPop(false);
      const step = (t) => {
        const p = Math.min(1, (t - t0) / dur),
          e = 1 - Math.pow(1 - p, 3);
        setShown(Math.round(a + (value - a) * e));
        if (p < 1) raf = requestAnimationFrame(step);
        else {
          S.from = value;
          setPop(true);
        }
      };
      raf = requestAnimationFrame(step);
    };
    if (S.started) run();
    else if ("IntersectionObserver" in window && ref.current) {
      io = new IntersectionObserver(
        (es) => {
          if (!es[0].isIntersecting) return;
          io.disconnect();
          io = null;
          undo = afterIntro(() => {
            S.started = true;
            run();
          });
        },
        { threshold: 0.4 },
      );
      io.observe(ref.current);
    } else {
      S.started = true;
      run();
    }
    return () => {
      cancelAnimationFrame(raf);
      undo();
      if (io) io.disconnect();
    };
  }, [value, dur, S]);
  return (
    <span ref={ref} className={"countup" + (pop ? " pop" : "")}>
      {num(shown)}
    </span>
  );
}

/** Gộp sự kiện dày (pointermove…) thành tối đa một lần xử lý mỗi khung hình, với sự kiện mới nhất */
export function perFrame(fn) {
  let raf = 0,
    last = null;
  const run = () => {
    raf = 0;
    fn(last);
  };
  const on = (e) => {
    last = e;
    if (!raf) raf = requestAnimationFrame(run);
  };
  on.cancel = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  return on;
}

/* ---------- Nút "từ tính" nhích nhẹ theo chuột ---------- */
export function useMagnetic() {
  useEffect(() => {
    if (!fine || reduce || lite) return undefined;
    let cur = null;
    const reset = () => {
      if (cur) {
        cur.style.translate = "";
        cur = null;
      }
    };
    const move = perFrame((e) => {
      const b = e.target.closest ? e.target.closest(".btn:not(:disabled)") : null;
      if (cur && cur !== b) reset();
      if (!b || b.closest("dialog")) return;
      cur = b;
      const r = b.getBoundingClientRect(),
        dx = e.clientX - (r.left + r.width / 2),
        dy = e.clientY - (r.top + r.height / 2);
      b.style.translate = `${(dx * 0.08).toFixed(1)}px ${(dy * 0.14).toFixed(1)}px`;
    });
    document.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", reset);
    return () => {
      move.cancel();
      document.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", reset);
      reset();
    };
  }, []);
}

/** Vệt sáng theo chuột cho thẻ con (selector) trong containerRef: đặt --gx --gy và data-tilt trên thẻ đang rê */
export function useCardTilt(containerRef, selector) {
  useEffect(() => {
    const box = containerRef.current;
    if (!box || !fine || reduce || lite) return undefined;
    let cur = null;
    const reset = () => {
      if (cur) {
        cur.removeAttribute("data-tilt");
        cur = null;
      }
    };
    const move = perFrame((e) => {
      const c = e.target.closest(selector);
      if (c !== cur) reset();
      if (!c) return;
      cur = c;
      const r = c.getBoundingClientRect();
      c.setAttribute("data-tilt", "");
      c.style.setProperty("--gx", (((e.clientX - r.left) / r.width) * 100).toFixed(1) + "%");
      c.style.setProperty("--gy", (((e.clientY - r.top) / r.height) * 100).toFixed(1) + "%");
    });
    const leave = () => {
      move.cancel();
      reset();
    };
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerleave", leave);
    return () => {
      move.cancel();
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerleave", leave);
      reset();
    };
  }, [containerRef, selector]);
}

/* ---------- Chớp sáng, hạt bay, gợn khi bấm ---------- */
/* hộp thoại <dialog> đang mở nằm ở lớp trên cùng, che mọi thứ ngoài nó → gắn hiệu ứng vào trong hộp thoại */
const host = (el) => {
  const h = document.querySelector("dialog[open]") || document.body;
  if (el.parentNode !== h) h.appendChild(el);
};
let flashEl = null;
export function flash() {
  if (reduce) return;
  if (!flashEl) {
    flashEl = document.createElement("div");
    flashEl.className = "fx-flash";
  }
  host(flashEl);
  flashEl.classList.remove("go");
  void flashEl.offsetWidth;
  flashEl.classList.add("go");
}

/** Gợn tròn nhỏ tại điểm bấm */
export function ripple(x, y) {
  if (reduce) return;
  const el = document.createElement("span");
  el.className = "fx-ripple";
  el.style.left = x + "px";
  el.style.top = y + "px";
  host(el);
  el.addEventListener("animationend", () => el.remove(), { once: true });
}

const PALETTE = ["#b81e20", "#e0353a", "#ffffff", "#840305", "#d5dae0", "#ef4f52"];
const SHAPES = ["pill", "dot", "star", "pill", "dot", "pill"];
const rnd = (a, b) => a + Math.random() * (b - a);
let cv = null,
  parts = [],
  raf = 0,
  dpr = 1;

function drawShape(g, p) {
  const s = p.s;
  g.beginPath();
  if (p.k === "dot") g.arc(0, 0, s * 0.45, 0, Math.PI * 2);
  else if (p.k === "star") {
    g.moveTo(0, -s);
    g.quadraticCurveTo(0, 0, s, 0);
    g.quadraticCurveTo(0, 0, 0, s);
    g.quadraticCurveTo(0, 0, -s, 0);
    g.quadraticCurveTo(0, 0, 0, -s);
  } else {
    const w = s * 1.3,
      h = s * 0.55;
    if (g.roundRect) g.roundRect(-w / 2, -h / 2, w, h, h / 2);
    else g.rect(-w / 2, -h / 2, w, h);
  }
  g.fill();
}

function spawn(list) {
  if (reduce) return;
  if (!cv) {
    cv = document.createElement("canvas");
    cv.className = "fx-confetti";
    cv.setAttribute("aria-hidden", "true");
  }
  host(cv);
  if (!raf) {
    dpr = Math.min(1.5, devicePixelRatio || 1);
    cv.width = innerWidth * dpr;
    cv.height = innerHeight * dpr;
  } /* hạt nhỏ, không cần nét 2x */
  parts.push(...list);
  if (raf) return;
  const g = cv.getContext("2d");
  const tick = () => {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life < p.max);
    for (const p of parts) {
      p.life++;
      p.vy += p.gr;
      p.vx *= p.dr;
      p.vy *= p.dr;
      p.r += p.vr;
      p.x += p.vx + Math.sin((p.life + p.ph) / 12) * p.wob;
      p.y += p.vy;
      const t = p.life / p.max,
        sc = Math.min(1, p.life / 7) * (1 - t * 0.35);
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.r);
      g.scale(sc, sc);
      g.globalAlpha = Math.min(1, (1 - t) * 2.5);
      g.fillStyle = p.c;
      drawShape(g, p);
      g.restore();
    }
    raf = parts.length ? requestAnimationFrame(tick) : 0;
    if (!raf) g.clearRect(0, 0, innerWidth, innerHeight);
  };
  raf = requestAnimationFrame(tick);
}

/** Pháo giấy: mảnh bo tròn, chấm, tia sáng nhỏ bung ra rồi rơi chậm, đung đưa nhẹ */
export function confetti(x = innerWidth / 2, y = innerHeight / 2, n = 70) {
  spawn(
    Array.from({ length: n }, (_, i) => {
      const a = -Math.PI / 2 + rnd(-1, 1) * 1.1,
        v = rnd(5, 11);
      return {
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        gr: 0.2,
        dr: 0.975,
        wob: rnd(0, 0.7),
        ph: rnd(0, 90),
        r: rnd(-0.5, 0.5),
        vr: rnd(-0.06, 0.06),
        s: rnd(5, 10),
        k: SHAPES[i % SHAPES.length],
        c: PALETTE[i % PALETTE.length],
        life: 0,
        max: rnd(90, 130),
      };
    }),
  );
}
