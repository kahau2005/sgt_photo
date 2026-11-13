/* Bộ đếm ngược tới buổi sắp diễn ra gần nhất (admin thêm ở khu Quản trị), thiết kế như một tấm VÉ THAM DỰ:
   cuống vé (nền tối) là poster + mô tả, đường xé nét đứt có hai khuyết tròn, thân vé là tên buổi, các ô Ngày / Giờ / Sảnh /
   Địa điểm, thời gian còn lại (chữ số cuộn như đồng hồ cơ, giây màu đỏ), mã vạch trang trí và các nút. Rê chuột: vé nhấc lên,
   poster thẳng lại. Tới giờ bắt đầu thì tự chuyển sang buổi kế tiếp.
   Buổi có nhiều sự kiện: poster trên cuống vé tự chuyển lần lượt (rê chuột / focus bàn phím thì dừng), danh sách sự kiện
   trong thân vé bấm để xem poster + mô tả của từng sự kiện.
   Chưa có buổi sắp tới: ảnh bìa buổi đang diễn ra trong khung ngắm máy ảnh (CoverShow.jsx); buổi đã xong (qua ngày kết thúc,
   không có ngày kết thúc thì qua ngày bắt đầu) thì không hiện nữa.
   Chưa có buổi nào: khách không thấy mục này, admin thấy lời nhắc thêm buổi. */
import { Fragment, useEffect, useRef, useState } from "react";
import {
  dayText,
  liveEvent,
  nextEvent,
  parts,
  startAt,
  timeText,
  downloadIcs,
  useNow,
} from "../lib/countdown.js";
import { isoWeek } from "../lib/format.js";
import { reduce } from "../lib/env.js";
import { BRAND, VENUE } from "../config.js";
import { Split } from "../ui/fx.jsx";
import { thumbnail } from "../lib/thumbnail.js";
import Icon from "../ui/Icon.jsx";
import CoverShow from "./CoverShow.jsx";

const SWAP_MS = 5500; /* poster tự chuyển sau mỗi chừng này (buổi nhiều sự kiện) */
const DIGITS = Array.from({ length: 10 }, (_, n) => <i key={n}>{n}</i>);
const p2 = (n) => String(n).padStart(2, "0");
const dmy = (s) => s.split("-").reverse().join("/");

/** Đồng hồ cơ: mỗi chữ số là một dải 0–9 dịch lên -1.12em mỗi số. Dựng lại cột (lần đầu / đổi số chữ số) thì tắt
   transition, hai khung hình sau mới bật → không cuộn từ 0 lên lúc mới hiện */
function Odo({ str }) {
  const len = str.length;
  const [built, setBuilt] = useState(-1);
  useEffect(() => {
    let r2 = 0;
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => setBuilt(len));
    });
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
    };
  }, [len]);
  const still = built !== len;
  return (
    <span className="odo" aria-hidden="true">
      <Fragment key={len}>
        {Array.from(str, (c, i) => (
          <span className="col" key={i}>
            <span
              style={{
                transform: "translateY(" + -1.12 * +c + "em)",
                transition: still ? "none" : undefined,
              }}
            >
              {DIGITS}
            </span>
          </span>
        ))}
      </Fragment>
    </span>
  );
}

/** Mô tả sự kiện (trên cuống vé): dài quá thì gọn lại vài dòng, có nút xem thêm. title / sub: tên + sảnh (buổi nhiều sự kiện) */
function Desc({ text, title, sub }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false),
    [long, setLong] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || open) return undefined;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 1);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [text, open]);
  return (
    <div className="tk-desc">
      {title ? (
        <div className="tk-desc-t">
          <b>{title}</b>
          {sub ? <small>{sub}</small> : null}
        </div>
      ) : null}
      {text ? (
        <p ref={ref} className={open ? "open" : undefined}>
          {text}
        </p>
      ) : null}
      {long ? (
        <button
          type="button"
          className="link-btn"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? "Thu gọn" : "Xem thêm"}
        </button>
      ) : null}
    </div>
  );
}

/** events: danh sách sự kiện; admin: đang đăng nhập quản trị; onAdd: tới form thêm sự kiện */
export default function Countdown({ events, admin, onAdd }) {
  const [isVisible, setIsVisible] = useState(true);
  const now = useNow(isVisible);
  const ticket = useRef(null);
  const [bad, setBad] = useState(null); /* ảnh bìa tải lỗi → hiện tấm tên sự kiện */
  const [sel, setSel] = useState({ id: "", i: 0 }); /* sự kiện đang xem trong buổi nhiều sự kiện */
  const [hover, setHover] = useState(false),
    [focus, setFocus] = useState(false);
  const up = events ? nextEvent(events, now) : null;
  const ev = up || (events ? liveEvent(events, now) : null),
    recent = !up && !!ev; /* recent: không có buổi sắp tới, có buổi đang diễn ra */
  const has = !!up,
    evId = up ? up.id : "";
  const its = up && up.items ? up.items : [],
    multi = its.length > 1,
    n = its.length;
  const a = multi && sel.id === evId ? Math.min(sel.i, n - 1) : 0;
  /* vé khuất khỏi màn hình → không tự chuyển poster */
  useEffect(() => {
    const el = ticket.current;
    if (!el || !("IntersectionObserver" in window)) return undefined;
    const io = new IntersectionObserver(([e]) => {
      setIsVisible(e.isIntersecting);
      el.toggleAttribute("data-off", !e.isIntersecting);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [has]);
  /* poster tự chuyển lần lượt; dừng khi rê chuột / focus bàn phím trong vé, vé khuất hoặc tab ẩn; bấm chọn thì đếm lại từ đầu */
  useEffect(() => {
    if (!multi || reduce || hover || focus) return undefined;
    const t = setInterval(() => {
      if (document.hidden || (ticket.current && ticket.current.hasAttribute("data-off"))) return;
      setSel({ id: evId, i: (a + 1) % n });
    }, SWAP_MS);
    return () => clearInterval(t);
  }, [multi, hover, focus, evId, a, n]);
  if (!events) return null;
  if (!ev) {
    if (!admin) return null;
    return (
      <section className="section" id="dem-nguoc">
        <div className="wrap">
          <div className="empty rv">
            <span className="empty-ic">
              <Icon name="clock" size={28} />
            </span>
            <h2>Chưa có sự kiện sắp diễn ra</h2>
            <p>
              Thêm buổi đi sự kiện có ngày trong tương lai, bộ đếm ngược sẽ hiện ở đây cho mọi người
              cùng xem.
            </p>
            <button type="button" className="btn btn-primary" onClick={onAdd}>
              <Icon name="plus" size={16} />
              Thêm buổi đi sự kiện
            </button>
          </div>
        </div>
      </section>
    );
  }
  if (recent) return <CoverShow ev={ev} admin={admin} onAdd={onAdd} />;
  const t = parts(+startAt(ev) - now),
    week = ev.week || isoWeek(ev.start);
  const no = "Nº " + ev.start.slice(0, 4) + "-" + p2(week || 0);
  const cur = multi ? its[a] : null,
    src = multi ? cur.cover : ev.cover;
  const pic = src && src !== bad ? src : null,
    desc = (ev.desc || "").trim();
  const where = (it) => [it.halls.join(", "), it.organizer].filter(Boolean).join(" · ");
  const choose = (i) => setSel({ id: evId, i });
  return (
    <section className="section tk-sec" id="dem-nguoc" aria-labelledby="tk-title">
      <div className="wrap">
        {/* chỉ dừng tự chuyển khi focus bằng bàn phím; bấm chuột vào một sự kiện thì vẫn chạy tiếp (đếm lại từ đầu) */}
        <article
          className="tk rv"
          ref={ticket}
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse") setHover(true);
          }}
          onPointerLeave={() => setHover(false)}
          onFocus={(e) => setFocus(e.target.matches(":focus-visible"))}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
          }}
        >
          {/* cuống vé: poster (đổi sự kiện thì dựng lại tấm ảnh để chạy hiệu ứng chuyển) + mô tả */}
          <div className="tk-stub">
            <figure
              className={"tk-pic" + (multi ? " swap" : "")}
              key={"pic-" + (multi ? cur.id : "one")}
              style={{ "--r": (multi ? cur.ratio : ev.coverRatio) || 1.48 }}
            >
              {pic ? (
                <img
                  src={thumbnail(pic)}
                  alt={"Ảnh bìa " + (multi ? cur.name : ev.name)}
                  decoding="async"
                  onError={() => setBad(pic)}
                />
              ) : (
                <span className="tk-ph">
                  <b>{cur ? cur.name : ev.name}</b>
                  <small>{(cur ? cur.halls.join(" · ") : ev.hall) || VENUE.short}</small>
                </span>
              )}
            </figure>
            {multi ? (
              <div className="tk-dots" role="group" aria-label="Chọn sự kiện trong buổi">
                {its.map((it, i) => (
                  <button
                    key={it.id}
                    type="button"
                    className={i === a ? "on" : undefined}
                    aria-label={it.name}
                    aria-pressed={i === a}
                    onClick={() => choose(i)}
                  />
                ))}
              </div>
            ) : null}
            {multi ? (
              <Desc
                key={"desc-" + cur.id}
                title={cur.name}
                sub={where(cur)}
                text={(cur.desc || "").trim()}
              />
            ) : desc ? (
              <Desc text={desc} />
            ) : admin ? (
              <div className="tk-desc none">
                <p>Sự kiện chưa có mô tả.</p>
              </div>
            ) : null}
            <span className="tk-no" aria-hidden="true">
              {no}
            </span>
          </div>
          <div className="tk-perf" aria-hidden="true" />
          <div className="tk-body">
            <div className="tk-top">
              <span>
                <i aria-hidden="true" />
                {multi ? "Vé tham dự · " + n + " sự kiện" : "Vé tham dự · " + BRAND.name}
              </span>
              <span>{no}</span>
            </div>
            <Split as="h2" id="tk-title" text={ev.name} />
            <dl className="tk-fields">
              <div>
                <dt>Ngày</dt>
                <dd>
                  {dayText(ev)}
                  {ev.end ? " → " + dmy(ev.end) : ""}
                </dd>
              </div>
              <div>
                <dt>Giờ</dt>
                <dd>{timeText(ev)}</dd>
              </div>
              <div>
                <dt>Sảnh</dt>
                <dd>{ev.hall || VENUE.short}</dd>
              </div>
              <div>
                <dt>Địa điểm</dt>
                <dd>{VENUE.short}</dd>
              </div>
            </dl>
            {multi ? (
              <ol className="tk-items" aria-label={"Trong buổi có " + n + " sự kiện"}>
                {its.map((it, i) => (
                  <li key={it.id}>
                    <button
                      type="button"
                      className={i === a ? "on" : undefined}
                      aria-pressed={i === a}
                      onClick={() => choose(i)}
                    >
                      {it.cover ? (
                        <img
                          src={thumbnail(it.cover, 160)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <span className="tk-it-n">{i + 1}</span>
                      )}
                      <span className="tk-it-t">
                        <b>{it.name}</b>
                        <small>{where(it) || VENUE.short}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            ) : null}
            <div className="tk-left">
              <div>
                <small>
                  <i aria-hidden="true" />
                  Còn lại
                </small>
                <div
                  className="tk-time"
                  role="timer"
                  aria-live="off"
                  aria-label={`Còn ${t.d} ngày ${t.h} giờ ${t.m} phút ${t.s} giây`}
                >
                  <Odo str={p2(t.d)} />
                  <em>ngày</em>
                  <Odo str={p2(t.h)} />
                  <b>:</b>
                  <Odo str={p2(t.m)} />
                  <b>:</b>
                  <span className="s">
                    <Odo str={p2(t.s)} />
                  </span>
                </div>
                <p className="tk-sub">nữa là tới giờ bắt đầu khởi hành đến {VENUE.name}.</p>
              </div>
              <div className="tk-code" aria-hidden="true">
                <i />
                <span>{"SECC-" + ev.start.replace(/-/g, "")}</span>
              </div>
            </div>
          </div>
        </article>
        {/* các nút để riêng bên dưới vé */}
        <div className="tk-acts rv" style={{ "--i": 2 }}>
          <a className="btn btn-primary btn-shine" href={"/su-kien/" + ev.id}>
            <Icon name="folder" size={16} />
            Xem album sự kiện
          </a>
          <button type="button" className="btn btn-outline" onClick={() => downloadIcs(ev)}>
            <Icon name="calendar" size={16} />
            Thêm vào lịch
          </button>
          <a className="btn btn-outline" href={VENUE.map} target="_blank" rel="noopener">
            <Icon name="pin" size={16} />
            Chỉ đường
          </a>
        </div>
      </div>
    </section>
  );
}
