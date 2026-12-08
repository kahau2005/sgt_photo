/* Chưa có buổi sắp tới: ảnh bìa của buổi đang diễn ra trong khung ngắm máy ảnh, theo kiểu hero tonvinhgiasu
   (buổi xong rồi thì Countdown không hiện mục này nữa, xem liveEvent trong lib/countdown.js).
   Khung co theo đúng tỉ lệ ảnh bìa (poster thường có chữ nên không cắt, cũng không chừa khoảng trống hai bên), giới hạn chiều cao
   để poster dọc không quá dài. Ảnh nghiêng 3D theo chuột (rảnh thì tự lắc nhẹ), ánh sáng lướt, sao lấp lánh trôi theo độ nghiêng,
   khung lấy nét khi hiện. Buổi nhiều sự kiện: poster lần lượt từng sự kiện (chấm bên dưới để chọn).
   Dưới ảnh là thanh REC (trạng thái, tên buổi, ngày, sảnh, số ảnh / video) và các nút. */
import { thumbnail } from "../lib/thumbnail.js";
import { useEffect, useRef, useState } from "react";
import { dateRange, num } from "../lib/format.js";
import { fine, lite, reduce } from "../lib/env.js";
import { timeText } from "../lib/countdown.js";
import { VENUE } from "../config.js";
import { afterIntro } from "../ui/fx.jsx";
import Icon from "../ui/Icon.jsx";

const SWAP_MS = 5500;
const R0 = 16 / 9; /* tỉ lệ tạm khi chưa biết kích thước ảnh / tấm chưa có ảnh */
/* sao lấp lánh: vị trí, độ trôi theo độ nghiêng (d, px), cỡ, độ trễ, màu */
const STARS = [
  { d: 26, x: 9, y: 14, s: 20 },
  { d: 14, x: 28, y: 8, s: 12, dl: 1 },
  { d: 34, x: 74, y: 11, s: 18, dl: 0.6, red: true },
  { d: 20, x: 91, y: 36, s: 14, dl: 1.7 },
  { d: 40, x: 57, y: 70, s: 12, dl: 0.3, red: true },
  { d: 30, x: 6, y: 64, s: 11, dl: 1.3 },
];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Nghiêng 3D + ánh sáng + sao trôi; chỉ chạy khi khung đang trên màn hình, tắt khi giảm chuyển động / chế độ nhẹ */
function useCamTilt(tiltRef) {
  useEffect(() => {
    const tilt = tiltRef.current;
    if (reduce || lite || !tilt) return undefined;
    const stars = [...tilt.querySelectorAll(".cvb-st")];
    const tg = { x: 0, y: 0 },
      cur = { x: 0, y: 0 };
    let active = false,
      idleT = 0,
      vis = true,
      raf = 0;
    const io =
      "IntersectionObserver" in window
        ? new IntersectionObserver((es) => {
            vis = es[0].isIntersecting;
          })
        : null;
    if (io) io.observe(tilt);
    /* rê chuột: nghiêng theo con trỏ; 2,6 giây không động đậy (0,4 giây sau khi rời ảnh) thì về tự lắc */
    const move = (e) => {
      const r = tilt.getBoundingClientRect();
      tg.x = clamp((e.clientX - r.left) / r.width - 0.5, -0.6, 0.6);
      tg.y = clamp((e.clientY - r.top) / r.height - 0.5, -0.6, 0.6);
      active = true;
      clearTimeout(idleT);
      idleT = setTimeout(() => {
        active = false;
      }, 2600);
    };
    const leave = () => {
      clearTimeout(idleT);
      idleT = setTimeout(() => {
        active = false;
      }, 400);
    };
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      if (!vis || document.hidden || document.documentElement.classList.contains("booth-open"))
        return;
      if (!active) {
        tg.x = Math.sin(t / 2700) * 0.28;
        tg.y = Math.cos(t / 3400) * 0.18;
      }
      cur.x += (tg.x - cur.x) * 0.07;
      cur.y += (tg.y - cur.y) * 0.07;
      tilt.style.setProperty("--rx", (-cur.y * 7).toFixed(2) + "deg");
      tilt.style.setProperty("--ry", (cur.x * 10).toFixed(2) + "deg");
      tilt.style.setProperty("--gx", (50 + cur.x * 90).toFixed(1) + "%");
      tilt.style.setProperty("--gy", (35 + cur.y * 90).toFixed(1) + "%");
      stars.forEach((s) => {
        const d = +s.dataset.d || 20;
        s.style.transform =
          "translate3d(" + (-cur.x * d).toFixed(1) + "px," + (-cur.y * d).toFixed(1) + "px,0)";
      });
    };
    if (fine) {
      tilt.addEventListener("pointermove", move);
      tilt.addEventListener("pointerleave", leave);
    }
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(idleT);
      if (io) io.disconnect();
      tilt.removeEventListener("pointermove", move);
      tilt.removeEventListener("pointerleave", leave);
    };
  }, [tiltRef]);
}

/** ev: buổi đang diễn ra; admin + onAdd: nút thêm buổi sắp tới */
export default function CoverShow({ ev, admin, onAdd }) {
  const tiltRef = useRef(null);
  const [sel, setSel] = useState({ id: "", i: 0 });
  const [hover, setHover] = useState(false);
  const [bad, setBad] = useState({}); /* ảnh tải lỗi */
  const [measured, setMeasured] = useState(
    {},
  ); /* tỉ lệ đo khi ảnh tải xong (máy chủ chưa biết kích thước) */
  useCamTilt(tiltRef);

  /* các ảnh để chiếu: poster từng sự kiện trong buổi → ảnh bìa buổi → ảnh tập thể; không có thì hiện tấm tên buổi */
  const g = ev.group,
    its = ev.items && ev.items.length > 1 ? ev.items : [];
  const slides = (
    its.length
      ? its.map((it) => ({ id: it.id, name: it.name, src: it.cover || it.banner, r: it.ratio }))
      : [
          ev.cover || ev.banner
            ? { id: "one", name: ev.name, src: ev.cover || ev.banner, r: ev.coverRatio }
            : {
                id: "one",
                name: ev.name,
                src: g && (g.thumb || g.src),
                r: g && g.w && g.h ? g.w / g.h : null,
              },
        ]
  ).map((s) => (s.src && bad[s.src] ? { ...s, src: null } : s));
  const n = slides.length,
    a = sel.id === ev.id ? Math.min(sel.i, n - 1) : 0,
    cur = slides[a];
  const ratio = (cur.src && (cur.r || measured[cur.src])) || R0;
  const go = (i) => setSel({ id: ev.id, i: (i + n) % n });
  const onLoad = (e) => {
    const im = e.currentTarget,
      r = im.naturalWidth / im.naturalHeight;
    if (r > 0 && !cur.r && Math.abs((measured[cur.src] || 0) - r) > 0.01)
      setMeasured((m) => ({ ...m, [cur.src]: r }));
  };

  /* nhiều poster: tự chuyển, dừng khi rê chuột / tab ẩn */
  useEffect(() => {
    if (n < 2 || reduce || hover) return undefined;
    let t = 0;
    const undo = afterIntro(() => {
      t = setInterval(() => {
        if (!document.hidden) setSel({ id: ev.id, i: (a + 1) % n });
      }, SWAP_MS);
    });
    return () => {
      undo();
      clearInterval(t);
    };
  }, [n, a, hover, ev.id]);

  const when = dateRange(ev.start, ev.end) + (ev.time ? " · " + timeText(ev) : "");
  return (
    <section className="section cvb-sec" id="dem-nguoc" aria-labelledby="cvb-title">
      <div className="wrap">
        <h2 className="sr" id="cvb-title">
          {"Đang diễn ra: " + ev.name}
        </h2>
        <div className="cvb rv">
          {/* --r: tỉ lệ ảnh bìa đang hiện → khung (và thanh REC) co đúng theo ảnh */}
          <div className="cvb-cam" style={{ "--r": ratio }}>
            <div
              className="cvb-vf"
              onPointerEnter={() => setHover(true)}
              onPointerLeave={() => setHover(false)}
            >
              <div className="cvb-tilt" ref={tiltRef}>
                {cur.src ? (
                  <img
                    className="cvb-img"
                    src={thumbnail(cur.src)}
                    alt={"Ảnh bìa " + cur.name}
                    decoding="async"
                    key={cur.id}
                    onLoad={onLoad}
                    onError={() => setBad((b) => ({ ...b, [cur.src]: true }))}
                  />
                ) : (
                  <div className="cvb-ph" key={cur.id}>
                    <b>{cur.name}</b>
                    <small>{VENUE.short}</small>
                  </div>
                )}
                <span className="cvb-af" aria-hidden="true" />
                <span className="cvb-glare" aria-hidden="true" />
                {STARS.map((s, i) => (
                  <span
                    key={i}
                    className={"cvb-st" + (s.red ? " red" : "")}
                    data-d={s.d}
                    aria-hidden="true"
                    style={{
                      left: s.x + "%",
                      top: s.y + "%",
                      "--s": s.s + "px",
                      "--dl": (s.dl || 0) + "s",
                    }}
                  >
                    <i />
                  </span>
                ))}
              </div>
              <span className="c tl" />
              <span className="c tr" />
              <span className="c bl" />
              <span className="c br" />
            </div>
            {n > 1 ? (
              <div className="cvb-dots" role="group" aria-label="Chọn sự kiện trong buổi">
                {slides.map((s, i) => (
                  <button
                    key={s.id}
                    type="button"
                    className={i === a ? "on" : undefined}
                    aria-label={s.name}
                    aria-pressed={i === a}
                    onClick={() => go(i)}
                  />
                ))}
              </div>
            ) : null}
            <div className="cvb-bar">
              <span className="cvb-rec">
                <i />
                Đang diễn ra
              </span>
              <span>
                <b>{ev.name}</b>
                {n > 1 ? " · " + (a + 1) + "/" + n + " " + cur.name : ""}
              </span>
              <span>
                {when}
                {ev.hall ? " · " + ev.hall : ""}
              </span>
              <span>
                <b>{num(ev.photos)}</b> ảnh · <b>{num(ev.videos || 0)}</b> video
              </span>
            </div>
          </div>
          <div className="cvb-acts">
            <a className="btn btn-primary btn-shine" href={"/su-kien/" + ev.id}>
              <Icon name="folder" size={16} />
              Xem album sự kiện
            </a>
            <a className="btn btn-outline" href={VENUE.map} target="_blank" rel="noopener">
              <Icon name="pin" size={16} />
              Chỉ đường
            </a>
            {admin ? (
              <button type="button" className="btn btn-outline" onClick={onAdd}>
                <Icon name="plus" size={16} />
                Thêm buổi sắp tới
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
