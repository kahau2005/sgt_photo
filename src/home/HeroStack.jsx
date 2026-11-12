/* Khung ảnh đầu trang chủ: ảnh tập thể của các buổi gần nhất (chỉ buổi đã có ảnh tập thể, tối đa 5), xếp chồng như ảnh in.
   Cứ ~4,5 giây tự "chụp" rồi chuyển ảnh (màn trập đóng mở + khung lấy nét, ảnh trên cùng bay ra sau); rê chuột / focus vào
   khung thì dừng tự chuyển. Bấm vào ảnh để tự chụp (thêm pháo giấy + lời nhắn), chấm bên dưới để nhảy tới ảnh, ảnh trên cùng
   có liên kết sang album. Chưa buổi nào có ảnh tập thể thì hiện một tấm tên SECC. Nghiêng nhẹ theo chuột. */
import { useEffect, useMemo, useRef, useState } from "react";
import { fine, lite, reduce } from "../lib/env.js";
import { dateRange, isoWeek } from "../lib/format.js";
import { VENUE } from "../config.js";
import { afterIntro, confetti } from "../ui/fx.jsx";

const N = 5,
  EVERY = 4500;
const R0 =
  4 / 3; /* tỉ lệ tạm (ảnh tập thể thường ngang) khi chưa biết kích thước ảnh / tấm chưa có ảnh */
const MSG = [
  "Tách! Một khoảnh khắc đã được lưu lại.",
  "Đẹp đấy! Album còn nhiều lắm nè.",
  "Có ảnh sự kiện à? Chia sẻ khoảnh khắc đáng nhớ cùng đồng nghiệp nhé!",
];
const EMPTY = { key: "trong", code: VENUE.short, title: VENUE.name, sub: VENUE.address };
const p2 = (n) => String(n).padStart(2, "0");
const range = (n) => [...Array(n).keys()];

/** Nghiêng nhẹ theo chuột. Ghi thẳng style.transform (không qua biến CSS → không tính lại style cả chồng ảnh);
   vòng lặp chỉ chạy khi đang rê chuột hoặc đang trở về thẳng, rảnh thì dừng hẳn (nhấp nhô khi rảnh do CSS lo) */
function useTilt(wrapRef, stackRef) {
  useEffect(() => {
    const wrap = wrapRef.current,
      el = stackRef.current;
    if (reduce || lite || !fine || !wrap || !el) return undefined;
    const tg = { x: 0, y: 0 },
      cur = { x: 0, y: 0 };
    let raf = 0;
    const tick = () => {
      cur.x += (tg.x - cur.x) * 0.1;
      cur.y += (tg.y - cur.y) * 0.1;
      el.style.transform =
        "rotateX(" + (-cur.y * 7).toFixed(2) + "deg) rotateY(" + (cur.x * 9).toFixed(2) + "deg)";
      raf =
        Math.abs(tg.x - cur.x) + Math.abs(tg.y - cur.y) > 0.002 ? requestAnimationFrame(tick) : 0;
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const move = (e) => {
      const r = wrap.getBoundingClientRect();
      tg.x = Math.max(-0.6, Math.min(0.6, (e.clientX - r.left) / r.width - 0.5));
      tg.y = Math.max(-0.6, Math.min(0.6, (e.clientY - r.top) / r.height - 0.5));
      kick();
    };
    const leave = () => {
      tg.x = 0;
      tg.y = 0;
      kick();
    };
    wrap.addEventListener("pointermove", move);
    wrap.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      wrap.removeEventListener("pointermove", move);
      wrap.removeEventListener("pointerleave", leave);
    };
  }, [wrapRef, stackRef]);
}

/** events: danh sách sự kiện, mới nhất trước (lấy tối đa 5 buổi đã có ảnh tập thể); say: hiện thông báo */
export default function HeroStack({ events, say }) {
  const wrapRef = useRef(null),
    stackRef = useRef(null),
    clockRef = useRef(null);
  const [order, setOrder] = useState([]); /* order[0] = tấm đang ở trên cùng */
  const [leaving, setLeaving] = useState(-1);
  const [ret, setRet] = useState(-1);
  const snaps = useRef(0),
    busy = useRef(false),
    hold = useRef(false),
    timers = useRef([]);
  const [ratios, setRatios] = useState(
    {},
  ); /* tỉ lệ đo được khi ảnh tải xong (ảnh không có sẵn kích thước) */
  useTilt(wrapRef, stackRef);

  const cards = useMemo(() => {
    const list = (events || [])
      .filter((e) => e.group)
      .slice(0, N)
      .map((e) => {
        const w = e.week || isoWeek(e.start),
          g = e.group;
        return {
          key: e.id,
          href: "/su-kien/" + e.id,
          src: g.thumb,
          r: g.w && g.h ? g.w / g.h : null,
          title: e.name,
          sub:
            (w ? "Tuần " + w + " · " : "") +
            dateRange(e.start, e.end) +
            (e.hall ? " · " + e.hall : ""),
        };
      });
    return list.length ? list : [EMPTY];
  }, [events]);
  const many = cards.length > 1;
  /* số tấm đổi (dữ liệu vừa tải / thêm ảnh tập thể) → xếp lại từ đầu */
  const ord = order.length === cards.length ? order : range(cards.length);
  const orderRef = useRef(ord);
  orderRef.current = ord;

  /* đồng hồ trên khung ngắm */
  useEffect(() => {
    const upd = () => {
      if (document.hidden || wrapRef.current?.closest(".hero")?.hasAttribute("data-off")) return;
      const d = new Date();
      if (clockRef.current)
        clockRef.current.textContent =
          p2(d.getHours()) + ":" + p2(d.getMinutes()) + ":" + p2(d.getSeconds());
    };
    upd();
    const iv = setInterval(upd, 1000);
    return () => clearInterval(iv);
  }, []);

  /* khung lấy nét chạy lại khi intro xong */
  useEffect(
    () =>
      afterIntro(() => {
        if (stackRef.current) stackRef.current.classList.add("focus");
      }),
    [],
  );
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn, ms) => {
    timers.current.push(setTimeout(fn, ms));
  };

  /** "Chụp" rồi chuyển: màn trập + lấy nét, tấm trên cùng bay ra sau. to: tấm muốn đưa lên (mặc định tấm kế tiếp) */
  const shoot = (to) => {
    const o = orderRef.current,
      top = o[0];
    if (busy.current || to === top) return false;
    const el = stackRef.current;
    const snap = () => {
      if (el) {
        el.classList.remove("shoot");
        void el.offsetWidth;
        el.classList.add("shoot");
      }
    };
    if (o.length < 2) {
      if (!reduce) snap();
      return true;
    } /* một tấm: chỉ chớp màn trập, không chuyển */
    busy.current = true;
    const p = to == null ? 1 : o.indexOf(to);
    const next = [...o.slice(p), ...o.slice(0, p)];
    if (reduce) {
      setOrder(next);
      busy.current = false;
      return true;
    }
    snap();
    later(() => setLeaving(top), 170);
    later(() => {
      setOrder(next);
      setLeaving(-1);
      setRet(top);
    }, 650);
    later(() => {
      setRet(-1);
      busy.current = false;
    }, 1250);
    return true;
  };

  /* tự chuyển ảnh: chỉ khi khung đang hiện trên màn hình, tab đang mở và không ai rê chuột / focus vào */
  useEffect(() => {
    if (reduce) return undefined;
    let iv = 0,
      vis = true;
    const io =
      "IntersectionObserver" in window && wrapRef.current
        ? new IntersectionObserver((es) => {
            vis = es[0].isIntersecting;
          })
        : null;
    if (io) io.observe(wrapRef.current);
    const undo = afterIntro(() => {
      iv = setInterval(() => {
        if (vis && !hold.current && !document.hidden && orderRef.current.length > 1) shoot();
      }, EVERY);
    });
    return () => {
      undo();
      clearInterval(iv);
      if (io) io.disconnect();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onClick = (e) => {
    if (e.target.closest("a")) return; /* liên kết "Xem album" tự xử lý */
    if (!shoot()) return;
    const r = stackRef.current.getBoundingClientRect();
    confetti(e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 3, 40);
    say(MSG[snaps.current++ % MSG.length]);
  };
  const holdOn = () => {
      hold.current = true;
    },
    holdOff = () => {
      hold.current = false;
    };
  /* mỗi tấm co giãn theo tỉ lệ ảnh của nó (--r); khung ngắm + màn trập theo tấm trên cùng (--r0) */
  const ratioOf = (c) => c.r || ratios[c.key] || R0;
  const onImg = (key) => (e) => {
    const im = e.currentTarget,
      r = im.naturalWidth / im.naturalHeight;
    if (r > 0 && Math.abs((ratios[key] || 0) - r) > 0.01) setRatios((s) => ({ ...s, [key]: r }));
  };

  return (
    <div
      className="stack-wrap"
      ref={wrapRef}
      onPointerEnter={holdOn}
      onPointerLeave={holdOff}
      onFocus={holdOn}
      onBlur={holdOff}
    >
      <div className="stack-float">
        <div
          className="stack"
          ref={stackRef}
          role="group"
          aria-label={
            cards[0] === EMPTY
              ? VENUE.name
              : "Ảnh tập thể " + cards.length + " buổi sự kiện gần nhất"
          }
          onClick={onClick}
          style={{ "--r0": ratioOf(cards[ord[0]]) }}
        >
          {cards.map((c, i) => {
            const k = ord.indexOf(i);
            return (
              <figure
                key={c.key}
                className={"pc k" + k + (leaving === i ? " leave" : "") + (ret === i ? " ret" : "")}
                aria-hidden={k === 0 ? undefined : true}
                style={{ "--r": ratioOf(c) }}
              >
                <span className="tape" />
                <div className="pc-img">
                  {c.src ? (
                    <img
                      src={c.src}
                      alt={k === 0 ? "Ảnh tập thể " + c.title : ""}
                      draggable="false"
                      decoding="async"
                      onLoad={c.r ? undefined : onImg(c.key)}
                    />
                  ) : (
                    <div className="pc-ph">
                      <span>{c.code}</span>
                      <small>{VENUE.short}</small>
                    </div>
                  )}
                </div>
                <figcaption>
                  <span className="pc-t">
                    <b>{c.title}</b>
                    <small>{c.sub}</small>
                  </span>
                  {c.href ? (
                    <a className="pc-link" href={c.href} tabIndex={k === 0 ? 0 : -1}>
                      Xem album →
                    </a>
                  ) : null}
                </figcaption>
              </figure>
            );
          })}
          <div className="vf">
            <i />
            <i />
            <i />
            <i />
            <span className="af" />
            <span className="rec">
              <b />
              REC <span ref={clockRef} />
            </span>
          </div>
          <div className="shutter">
            <i />
          </div>
        </div>
      </div>
      {many ? (
        <div className="stack-dots" role="group" aria-label="Chọn ảnh">
          {cards.map((c, i) => (
            <button
              key={c.key}
              type="button"
              className={ord[0] === i ? "on" : undefined}
              aria-current={ord[0] === i ? "true" : undefined}
              aria-label={"Ảnh " + (i + 1) + ": " + c.title}
              onClick={() => shoot(i)}
            />
          ))}
        </div>
      ) : null}
      <p className="stack-hint">Chạm để chụp</p>
    </div>
  );
}
