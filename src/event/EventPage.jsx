/* Trang album một sự kiện /su-kien/:id. Đầu trang kiểu tạp chí: nền trắng, tiêu đề chữ lớn, số tuần in chìm, số ảnh / video,
   poster như ảnh polaroid; ảnh tập thể lớn ngay dưới (bấm để xem cỡ lớn). Thanh lọc dính trên cùng khi cuộn: Tất cả / Ảnh / Video
   (kèm số lượng), lọc theo người khi đến từ ô tìm kiếm trang chủ (?nguoi=), phòng ban. Lưới ảnh 3 cột, lightbox, tải .zip.
   Khách chỉ xem; đăng nhập admin thì tải ảnh lên, xoá ảnh / sự kiện. Dữ liệu: GET /api/su-kien/:id */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { jget, jdel } from "../lib/api.js";
import { setParam } from "../lib/env.js";
import { dateRange, eventStatus, isoWeek } from "../lib/format.js";
import { BRAND, VENUE } from "../config.js";
import { authHeaders, useAuth } from "../lib/auth.js";
import { parts, startAt, timeText, useNow } from "../lib/countdown.js";
import { Header, Footer } from "../ui/Chrome.jsx";
import { Toast, useToast, shareLink } from "../ui/Toast.jsx";
import { CountUp, Split } from "../ui/fx.jsx";
import Effects, { markReady } from "../ui/Effects.jsx";
import Icon from "../ui/Icon.jsx";
import Modal from "../ui/Modal.jsx";
import UploadForm from "../ui/UploadForm.jsx";
import Lightbox from "./Lightbox.jsx";
import CameraFab from "../ui/CameraFab.jsx";

const id = decodeURIComponent((location.pathname.match(/\/su-kien\/([^/]+)/) || [])[1] || "");
const ALL = "";
const GROUP_ID = "tap-the"; /* ?m=tap-the mở thẳng ảnh tập thể */
const TYPES = [
  ["all", "Tất cả"],
  ["anh", "Ảnh"],
  ["video", "Video"],
];
const kindOf = (p) =>
  p.type === "video" ? "video" : "anh"; /* video lấy từ tat-ca-anh/ trong thư mục ảnh */
const fmtDur = (s) =>
  s > 0 && Number.isFinite(s)
    ? Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0")
    : "";

/** Khung hình đầu của video (ưu tiên poster từ Cloudinary nếu có): chỉ tải khi ô sắp hiện trên màn hình; onMeta(video) khi biết kích thước / thời lượng */
function VideoFrame({ src, poster, style, onMeta }) {
  const ref = useRef(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) {
      setOn(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setOn(true);
          io.disconnect();
        }
      },
      { rootMargin: "400px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <video
      ref={ref}
      src={on ? src + "#t=0.1" : undefined}
      poster={poster || undefined}
      preload="metadata"
      muted
      playsInline
      disablePictureInPicture
      tabIndex={-1}
      aria-hidden="true"
      style={style}
      onLoadedMetadata={(e) => onMeta(e.currentTarget)}
    />
  );
}

/** Một ô trong lưới: ảnh nhỏ, hoặc video (khung hình đầu + nút ▶ + thời lượng) */
function Tile({ p, i, onOpen }) {
  const vid = p.type === "video";
  const [meta, setMeta] = useState(null); /* video: { r: tỉ lệ, d: thời lượng (giây) } */
  const ar = p.w && p.h ? p.w + " / " + p.h : meta ? String(meta.r) : vid ? "16 / 9" : null;
  const style = ar ? { aspectRatio: ar } : undefined;
  return (
    <button
      className={"tile rv" + (vid ? " is-video" : "")}
      style={{ "--i": i % 6 }}
      type="button"
      onClick={onOpen}
      aria-label={
        (vid ? "Xem video của " : "Xem ảnh của ") + p.name + (p.caption ? ": " + p.caption : "")
      }
    >
      {vid ? (
        <VideoFrame
          src={p.src}
          poster={p.thumb}
          style={style}
          onMeta={(v) =>
            setMeta({
              r: v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9,
              d: v.duration,
            })
          }
        />
      ) : (
        <img src={p.thumb} alt="" loading="lazy" decoding="async" style={style} />
      )}
      {vid ? (
        <span className="tile-play" aria-hidden="true">
          <Icon name="play" size={22} />
        </span>
      ) : null}
      {vid && meta && fmtDur(meta.d) ? <span className="tile-dur">{fmtDur(meta.d)}</span> : null}
      <span className="tile-cap">
        <b>{p.name}</b>
        {p.dept ? <small>{p.dept}</small> : null}
      </span>
    </button>
  );
}

/** Buổi sắp diễn ra: "Bắt đầu sau 3 ngày 14:22:05" (đồng hồ riêng, không bắt cả trang vẽ lại mỗi giây) */
function Until({ ev }) {
  const now = useNow(),
    ms = +startAt(ev) - now;
  if (ms <= 0) return null;
  const t = parts(ms),
    p2 = (n) => String(n).padStart(2, "0");
  return (
    <span className="ev-until">
      <Icon name="clock" size={15} />
      Bắt đầu sau {t.d ? t.d + " ngày " : ""}
      {p2(t.h)}:{p2(t.m)}:{p2(t.s)}
    </span>
  );
}

function NavCard({ x, label, alignEnd }) {
  return (
    <a
      className={"nav-card rv" + (alignEnd ? " end" : "")}
      style={{ "--i": alignEnd ? 1 : 0 }}
      href={"/su-kien/" + x.id}
    >
      <small>{label}</small>
      <b>{x.name}</b>
      <span>
        {dateRange(x.start)}
        {x.hall ? " · " + x.hall : ""}
      </span>
    </a>
  );
}

export default function EventPage() {
  const [toast, say] = useToast();
  const { user, admin } = useAuth();
  const [settings, setSettings] = useState(null);
  const [d, setD] = useState(null); /* { event, photos, prev, next } */
  const [error, setError] = useState(null); /* { status, message } */
  const [who, setWho] = useState(() => new URLSearchParams(location.search).get("nguoi") || ALL);
  const [dept, setDept] = useState(ALL);
  const [type, setType] = useState("all");
  const [upOpen, setUpOpen] = useState(false);
  const lbRef = useRef(null),
    lbGroupRef = useRef(null);
  const deepLinked = useRef(false);

  const load = useCallback(
    () =>
      jget("/api/su-kien/" + encodeURIComponent(id)).then(setD, (er) =>
        setError({ status: er.status, message: er.message }),
      ),
    [],
  );
  useEffect(() => {
    load();
    jget("/api/cai-dat").then(setSettings, () => {});
  }, [load]);

  /* dữ liệu đã có (hoặc lỗi) → màn đỏ chuyển trang mở ra */
  useEffect(() => {
    if (d || error) markReady();
  }, [d, error]);

  const ev = d && d.event;
  useEffect(() => {
    if (ev) document.title = ev.name + " · Album ảnh | " + BRAND.name;
    else if (error) document.title = "Không tìm thấy sự kiện | " + BRAND.name;
  }, [ev, error]);

  const photos = d ? d.photos : [];
  /* ảnh tập thể xem trong lightbox riêng (không lẫn vào bộ lọc nhân sự) */
  const groupList = useMemo(
    () =>
      d && d.event.group
        ? [
            {
              id: GROUP_ID,
              src: d.event.group.src,
              thumb: d.event.group.thumb,
              w: d.event.group.w,
              h: d.event.group.h,
              name: "Ảnh tập thể",
              dept: d.event.name,
              caption: "",
              created: d.event.group.created,
            },
          ]
        : [],
    [d],
  );
  /* số mục theo loại (nút lọc), tên người có ảnh, phòng ban */
  const counts = useMemo(() => {
    const c = { all: photos.length, anh: 0, video: 0 };
    photos.forEach((p) => {
      c[kindOf(p)]++;
    });
    return c;
  }, [photos]);
  const names = useMemo(() => new Set(photos.map((p) => p.name)), [photos]);
  const depts = useMemo(
    () =>
      [...new Set(photos.map((p) => p.dept).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "vi"),
      ),
    [photos],
  );
  const shown = useMemo(
    () =>
      photos.filter(
        (p) =>
          (type === "all" || kindOf(p) === type) &&
          (!who || p.name === who) &&
          (!dept || p.dept === dept),
      ),
    [photos, type, who, dept],
  );

  /* ?nguoi= không còn ảnh nào (đã xoá / gõ sai) → bỏ lọc */
  useEffect(() => {
    if (d && who && !names.has(who)) setWho(ALL);
  }, [d, who, names]);
  useEffect(() => {
    setParam("nguoi", who || null);
  }, [who]);

  /* ?m=<id> mở thẳng ảnh đó (một lần, sau khi tải xong) */
  useEffect(() => {
    if (!d || deepLinked.current) return;
    deepLinked.current = true;
    const m = new URLSearchParams(location.search).get("m");
    if (m === GROUP_ID && d.event.group) {
      lbGroupRef.current.open(0);
      return;
    }
    const at = m ? shown.findIndex((p) => p.id === m) : -1;
    if (at >= 0) lbRef.current.open(at);
  }, [d, shown]);

  const onUploaded = () => load();

  const onDelete = (p) => {
    if (!window.confirm("Xoá vĩnh viễn ảnh này của " + p.name + "?")) return;
    jdel("/api/anh/" + p.id, authHeaders()).then(
      () => {
        setD((s) => ({ ...s, photos: s.photos.filter((x) => x.id !== p.id) }));
        say("Đã xoá ảnh");
      },
      (er) => say(er.message),
    );
  };

  const canDeletePhoto = useCallback(
    (p) => {
      if (!p) return false;
      if (admin) return true;
      if (!user) return false;
      const uploaderId = p.uploaderId;
      if (uploaderId && user.uid && uploaderId === user.uid) return true;
      if (
        p.name &&
        user.name &&
        p.name.trim().toLowerCase() === user.name.trim().toLowerCase()
      )
        return true;
      return false;
    },
    [admin, user],
  );
  const onDeleteEvent = () => {
    if (!window.confirm(`Xoá vĩnh viễn sự kiện “${ev.name}” cùng ${photos.length} ảnh?`)) return;
    jdel("/api/su-kien/" + ev.id, authHeaders()).then(
      () => {
        location.href = "/#su-kien";
      },
      (er) => say(er.message),
    );
  };

  const zipHref = ev
    ? "/api/su-kien/" + ev.id + "/zip" + (who ? "?nguoi=" + encodeURIComponent(who) : "")
    : "";
  const status = ev ? eventStatus(ev.start, ev.end, ev.time) : null;
  const g = ev && ev.group,
    openGroup = () => lbGroupRef.current.open(0);
  const week = ev ? ev.week || isoWeek(ev.start) : null;
  const resetFilters = () => {
    setType("all");
    setWho(ALL);
    setDept(ALL);
  };

  return (
    <>
      <Effects />
      <Header
        say={say}
        nav={[
          ["/#su-kien", "Tất cả sự kiện"],
          ["/#dem-nguoc", "Sắp diễn ra"],
          ["/#quan-tri", "Quản trị", true],
        ]}
        cta={ev ? { label: "Tải ảnh lên", onClick: () => setUpOpen(true) } : null}
      />

      {/* đầu trang kiểu tạp chí: nền trắng, tiêu đề chữ lớn, số tuần in chìm phía sau, poster như ảnh polaroid;
         ảnh tập thể lớn ngay dưới (bấm để xem cỡ lớn), nhãn nổi ở góc có nút tải */}
      <section
        className="ev-mag"
        style={ev && ev.coverRatio ? { "--r": ev.coverRatio } : undefined}
      >
        <div className="wrap">
          <nav className="crumbs" aria-label="Đường dẫn">
            <a href="/">Trang chủ</a>
            <span aria-hidden="true">/</span>
            <a href="/#su-kien">Sự kiện</a>
            {ev ? (
              <>
                <span aria-hidden="true">/</span>
                <span aria-current="page">{ev.name}</span>
              </>
            ) : null}
          </nav>
          {error ? (
            <div className="ev-missing">
              <h1>{error.status === 404 ? "Không tìm thấy sự kiện" : "Chưa tải được album"}</h1>
              <p>
                {error.status === 404 ? "Sự kiện này không tồn tại hoặc đã bị xoá." : error.message}
              </p>
              <a className="btn btn-primary" href="/#su-kien">
                <Icon name="left" size={16} />
                Xem danh sách sự kiện
              </a>
            </div>
          ) : ev ? (
            <>
              <div
                className={"ev-mag-head" + (g ? " has-photo" : "") + (ev.banner ? "" : " no-pol")}
              >
                {week ? (
                  <span className="ev-wm" aria-hidden="true">
                    {week}
                  </span>
                ) : null}
                <div className="ev-mag-main">
                  <p className="ev-ey rv">
                    {status.label} · {dateRange(ev.start, ev.end)}
                    {ev.time ? " · " + timeText(ev) : ""} · {ev.hall || VENUE.short}
                  </p>
                  <Split text={ev.name} />
                  <div className="ev-info rv" style={{ "--i": 3 }}>
                    {ev.organizer ? (
                      <span>
                        <Icon name="building" size={15} />
                        {ev.organizer}
                      </span>
                    ) : null}
                    <Until ev={ev} />
                  </div>
                  {ev.desc ? (
                    <p className="ev-desc rv" style={{ "--i": 4 }}>
                      {ev.desc}
                    </p>
                  ) : null}
                  <div className="ev-nums rv" style={{ "--i": 5 }}>
                    <div>
                      <b>
                        <CountUp value={ev.photos} />
                      </b>
                      <span>Ảnh</span>
                    </div>
                    <div>
                      <b>
                        <CountUp value={ev.videos || 0} />
                      </b>
                      <span>Video</span>
                    </div>
                    {week ? (
                      <div>
                        <b>{week}</b>
                        <span>Tuần</span>
                      </div>
                    ) : null}
                  </div>
                  <div className="ev-acts rv" style={{ "--i": 6 }}>
                    {admin ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setUpOpen(true)}
                      >
                        <Icon name="upload" size={16} />
                        Tải ảnh lên
                      </button>
                    ) : null}
                    {photos.length || g ? (
                      <a
                        className={"btn " + (admin ? "btn-outline" : "btn-primary")}
                        href={zipHref}
                        download
                      >
                        <Icon name="download" size={16} />
                        {who ? "Tải ảnh của " + who : "Tải cả album"} (.zip)
                      </a>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => shareLink(location.origin + "/su-kien/" + ev.id, say)}
                    >
                      <Icon name="link" size={16} />
                      Chia sẻ
                    </button>
                    {admin ? (
                      <button type="button" className="btn btn-danger" onClick={onDeleteEvent}>
                        <Icon name="trash" size={16} />
                        Xoá sự kiện
                      </button>
                    ) : null}
                  </div>
                </div>
                {ev.banner ? (
                  <a
                    className="ev-pol rv"
                    style={{ "--i": 3 }}
                    href={ev.banner}
                    target="_blank"
                    rel="noopener"
                    aria-label="Xem poster sự kiện cỡ lớn"
                  >
                    <img src={ev.cover} alt="" decoding="async" />
                    <small>Poster sự kiện</small>
                  </a>
                ) : null}
              </div>
              {g ? (
                <figure
                  className="ev-group rv"
                  style={g.w && g.h ? { "--gr": g.w / g.h } : undefined}
                >
                  <button
                    type="button"
                    className="ev-group-img"
                    aria-label="Xem ảnh tập thể cỡ lớn"
                    onClick={openGroup}
                  >
                    <img
                      src={g.src}
                      alt={"Ảnh tập thể " + ev.name}
                      decoding="async"
                      style={g.w && g.h ? { aspectRatio: g.w + " / " + g.h } : undefined}
                    />
                  </button>
                  <figcaption>
                    <b>Ảnh tập thể</b>
                    <span>{dateRange(ev.start, ev.end)}</span>
                    <a
                      href={g.src}
                      download={"anh-tap-the-" + ev.id + ".jpg"}
                      aria-label="Tải ảnh tập thể"
                    >
                      <Icon name="download" size={15} />
                    </a>
                  </figcaption>
                </figure>
              ) : null}
            </>
          ) : (
            <div className="ev-loading" aria-busy="true">
              <span className="sk w60" />
              <span className="sk w40" />
            </div>
          )}
        </div>
      </section>

      {/* thanh lọc dính dưới thanh đầu trang khi cuộn: loại media (kèm số lượng), người (từ ô tìm kiếm), phòng ban */}
      {ev && photos.length ? (
        <div className="ev-bar">
          <div className="wrap ev-bar-in">
            <div className="chips" role="group" aria-label="Lọc theo loại">
              {TYPES.map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={"chip" + (type === k ? " on" : "")}
                  aria-pressed={type === k}
                  onClick={() => setType(k)}
                >
                  {lbl} <small>{counts[k]}</small>
                </button>
              ))}
              {who ? (
                <button
                  type="button"
                  className="chip on who"
                  aria-label={"Bỏ lọc ảnh của " + who}
                  onClick={() => setWho(ALL)}
                >
                  Ảnh của {who}
                  <Icon name="x" size={14} />
                </button>
              ) : null}
            </div>
            {depts.length > 1 ? (
              <label className="sel">
                <span className="sr">Phòng ban</span>
                <select value={dept} onChange={(e) => setDept(e.target.value)}>
                  <option value={ALL}>Mọi phòng ban</option>
                  {depts.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        </div>
      ) : null}

      <main className="wrap album">
        {/* buổi nhiều sự kiện: thẻ từng sự kiện (ảnh bìa bấm để xem cỡ lớn, sảnh, đơn vị, mô tả); ảnh bên dưới là của cả buổi */}
        {ev && ev.items && ev.items.length > 1 ? (
          <section className="ev-subs-sec" aria-labelledby="ev-subs-h">
            <h2 id="ev-subs-h" className="ev-subs-h rv">
              Các sự kiện trong buổi <small>{ev.items.length}</small>
            </h2>
            <div className="ev-subs">
              {ev.items.map((it, i) => (
                <article key={it.id} className="ev-sub rv" style={{ "--i": i % 6 }}>
                  {it.cover ? (
                    <a
                      className="ev-sub-img"
                      href={it.banner || it.cover}
                      target="_blank"
                      rel="noopener"
                      aria-label={"Xem ảnh bìa " + it.name + " cỡ lớn"}
                    >
                      <img src={it.cover} alt="" loading="lazy" decoding="async" />
                    </a>
                  ) : (
                    <div className="ev-sub-img">
                      <div className="ev-ph">
                        <span className="txt">{it.halls.join(" · ") || VENUE.short}</span>
                      </div>
                    </div>
                  )}
                  <div className="ev-sub-b">
                    <h3>{it.name}</h3>
                    <p className="ev-sub-m">
                      <Icon name="pin" size={14} />
                      {it.halls.join(", ") || VENUE.short}
                      {it.organizer ? " · " + it.organizer : ""}
                    </p>
                    {it.desc ? <p className="ev-sub-d">{it.desc}</p> : null}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}
        {ev && shown.length ? (
          <div className="grid">
            {shown.map((p, i) => (
              <Tile key={p.id} p={p} i={i} onOpen={() => lbRef.current.open(i)} />
            ))}
          </div>
        ) : null}

        {ev && photos.length && !shown.length ? (
          <div className="empty sm">
            <p>
              {type === "video" && !counts.video
                ? "Album chưa có video nào."
                : "Không có mục nào khớp bộ lọc."}
            </p>
            <button type="button" className="btn btn-outline btn-sm" onClick={resetFilters}>
              Xem tất cả
            </button>
          </div>
        ) : null}

        {ev && !photos.length ? (
          /* album trống: ba khung ảnh minh hoạ, lời nhắn + nút (admin: tải ảnh lên; khách: xem sự kiện khác) */
          <div className="empty al-empty rv">
            <div className="al-frames" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <h2>
              {admin
                ? ev.group
                  ? "Chưa có thêm ảnh nào"
                  : "Album đang chờ những tấm ảnh đầu tiên"
                : ev.group
                  ? "Ảnh và video khác sẽ được đăng sớm"
                  : "Ảnh và video sẽ được đăng ngay sau sự kiện"}
            </h2>
            <p>
              {admin
                ? ev.group
                  ? "Ảnh tập thể đã có ở trên. Tải thêm ảnh của sự kiện lên nhé."
                  : "Hãy tải những hình ảnh đầu tiên của sự kiện lên album."
                : ev.group
                  ? "Ảnh tập thể đã có ở trên. Các khoảnh khắc khác của buổi sẽ được cập nhật sau."
                  : "Mọi khoảnh khắc của " +
                    BRAND.name +
                    " tại sự kiện này sẽ có mặt ở đây. Hẹn gặp lại bạn sau nhé!"}
            </p>
            {admin ? (
              <button type="button" className="btn btn-primary" onClick={() => setUpOpen(true)}>
                <Icon name="upload" size={16} />
                Tải ảnh lên
              </button>
            ) : (
              <a className="btn btn-primary" href="/#su-kien">
                <Icon name="folder" size={16} />
                Xem các sự kiện khác
              </a>
            )}
          </div>
        ) : null}

        {d && (d.prev || d.next) ? (
          <nav className="pn" aria-label="Sự kiện khác">
            {d.prev ? <NavCard x={d.prev} label="← Sự kiện trước" /> : <span />}
            {d.next ? <NavCard x={d.next} label="Sự kiện sau →" alignEnd /> : null}
          </nav>
        ) : null}
      </main>

      <Footer
        say={say}
        photos={[...photos.filter((x) => x.thumb).map((x) => x.thumb), ev && ev.cover]}
      />
      <CameraFab href={ev ? "/?chup=1&su-kien=" + encodeURIComponent(ev.id) : "/?chup=1"} />

      <Modal
        open={upOpen && admin}
        onClose={() => setUpOpen(false)}
        wide
        title="Tải ảnh lên album"
        sub={ev ? ev.name + " · " + dateRange(ev.start, ev.end) : ""}
      >
        {ev ? (
          <UploadForm
            eventId={ev.id}
            departments={settings ? settings.departments : []}
            onUploaded={onUploaded}
          />
        ) : null}
      </Modal>
      <Lightbox
        ref={lbGroupRef}
        list={groupList}
        eventId={id}
        onShare={() => shareLink(location.href, say)}
      />
      <Lightbox
        ref={lbRef}
        list={shown}
        eventId={id}
        onShare={() => shareLink(location.href, say)}
        onDelete={onDelete}
        canDelete={canDeletePhoto}
      />
      <Toast st={toast} />
    </>
  );
}
