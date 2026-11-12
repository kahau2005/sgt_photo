/* Trang chủ: hero (khung ảnh chính 5 sự kiện gần nhất, nền chuyển động), bộ đếm ngược tới sự kiện sắp diễn ra,
   danh sách sự kiện tại SECC (tìm theo tên sự kiện hoặc tên nhân sự, lọc năm / sảnh), photo booth chụp ảnh với khung Saigon Trade.
   Khách chỉ xem; đăng nhập admin thì có thêm khu Quản trị (thêm sự kiện, tải ảnh). Dữ liệu: GET /api/su-kien, GET /api/cai-dat */
import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { thumbnail } from "../lib/thumbnail.js";
import { jget } from "../lib/api.js";
import { useAuth } from "../lib/auth.js";
import { liveEvent, nextEvent, timeText } from "../lib/countdown.js";
import { fold, reduce, setParam } from "../lib/env.js";
import { dateRange, eventStatus, num } from "../lib/format.js";
import { BRAND, VENUE } from "../config.js";
import { Header, Footer } from "../ui/Chrome.jsx";
import { Toast, useToast } from "../ui/Toast.jsx";
import { CountUp, Rotator, Split, useCardTilt } from "../ui/fx.jsx";
import { HeroBg, Marquee } from "../ui/Decor.jsx";
import Effects, { markReady } from "../ui/Effects.jsx";
import Icon from "../ui/Icon.jsx";
import HeroStack from "./HeroStack.jsx";
import Countdown from "./Countdown.jsx";
import DeferredSection from "../ui/DeferredSection.jsx";
import CameraFab, { Viewfinder } from "../ui/CameraFab.jsx";

/* Lazy load các component nặng — chỉ tải khi người dùng thực sự mở/cuộn tới */
const ReelSection = lazy(() => import("./ReelSection.jsx"));
const PhotoSection = lazy(() => import("./PhotoSection.jsx"));
const EventForm = lazy(() => import("../ui/EventForm.jsx"));
const UploadForm = lazy(() => import("../ui/UploadForm.jsx"));
const PhotoQuiz = lazy(() => import("../event/PhotoQuiz.jsx"));
const Booth = lazy(() => import("../booth/Booth.jsx"));

/* chữ xoay vòng trong tiêu đề hero */
const ROT = ["hội chợ", "triển lãm", "hội nghị", "sự kiện"];

/** 'Hall A1' → 'A1' (hiện to trên ảnh bìa trống); tên khác giữ nguyên */
const hallCode = (h) => (String(h).match(/^hall\s+(\w{1,3})$/i) || [])[1];
/** Các sảnh của sự kiện (có thể nhiều hoặc không có) */
const hallsOf = (e) => e.halls || (e.hall ? [e.hall] : []);

/** Cuộn tới một phần tử theo id (tôn trọng "giảm chuyển động"), rồi focus ô đầu tiên nếu có */
function goTo(id, focusSel) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  if (focusSel)
    setTimeout(
      () => {
        const f = el.querySelector(focusSel);
        if (f) f.focus({ preventScroll: true });
      },
      reduce ? 0 : 600,
    );
}

/** Thẻ một buổi. Buổi nhiều sự kiện: ảnh bìa của sự kiện đầu + poster nhỏ của các sự kiện còn lại, liệt kê tên từng sự kiện */
function EventCard({ e, match, i }) {
  const st = eventStatus(e.start, e.end, e.time),
    hs = hallsOf(e),
    its = e.items || [],
    multi = its.length > 1;
  const code = !multi && hs.length === 1 ? hallCode(hs[0]) : null;
  const minis = multi ? its.filter((it) => it.cover && it.cover !== e.cover).slice(0, 3) : [];
  return (
    <a
      className="ev-card rv"
      style={{ "--i": i % 6 }}
      href={"/su-kien/" + e.id + (match ? "?nguoi=" + encodeURIComponent(match) : "")}
    >
      <div className="ev-cover">
        {e.cover ? (
          <img src={thumbnail(e.cover)} alt="" loading="lazy" decoding="async" />
        ) : (
          <div className="ev-ph">
            <span className={code ? "big" : "txt"}>{code || hs.join(" · ") || VENUE.short}</span>
            {hs.length ? <small>{VENUE.short}</small> : null}
          </div>
        )}
        <div className="badges">
          <span className={"badge st-" + st.key}>{st.label}</span>
        </div>
        {multi ? (
          <div className="ev-multi">
            <span className="ev-count">
              <Icon name="folder" size={13} />
              {its.length} sự kiện
            </span>
            {minis.length ? (
              <span className="ev-minis">
                {minis.map((it) => (
                  <img key={it.id} src={thumbnail(it.cover, 160)} alt="" loading="lazy" decoding="async" />
                ))}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="ev-body">
        <p className="ev-date">
          <Icon name="calendar" size={14} />
          {e.week ? "Tuần " + e.week + " · " : ""}
          {dateRange(e.start, e.end)}
          {e.time ? " · " + timeText(e) : ""}
        </p>
        <h3>{e.name}</h3>
        {multi ? (
          <ul className="ev-items">
            {its.slice(0, 2).map((it) => (
              <li key={it.id}>
                <b>{it.name}</b>
                {it.halls.length ? <small> · {it.halls.join(", ")}</small> : null}
              </li>
            ))}
            {its.length > 2 ? <li className="more">và {its.length - 2} sự kiện khác</li> : null}
          </ul>
        ) : (
          <p className="ev-hall">
            <Icon name="pin" size={14} />
            {hs.join(", ") || VENUE.short}
            {e.organizer ? " · " + e.organizer : ""}
          </p>
        )}
        {match ? (
          <p className="ev-match">
            <Icon name="users" size={14} />
            Có ảnh của {match}
          </p>
        ) : null}
        <div className="ev-foot">
          <span>
            <Icon name="image" size={15} />
            {num(e.photos)} ảnh
          </span>
          <span>
            <Icon name="video" size={15} />
            {num(e.videos || 0)} video
          </span>
          <Icon name="right" size={18} className="go" />
        </div>
      </div>
    </a>
  );
}

export default function HomePage() {
  const [toast, say] = useToast();
  const { admin } = useAuth();
  const [settings, setSettings] = useState(null);
  const [events, setEvents] = useState(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const [year, setYear] = useState("");
  const [hall, setHall] = useState("");
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState(""); /* sự kiện đang chọn trong form tải ảnh */
  const [formKey, setFormKey] = useState(0); /* đổi để làm mới form thêm sự kiện sau khi tạo xong */
  const [adminTab, setAdminTab] = useState(() =>
    typeof location !== "undefined" && location.hash === "#tai-anh" ? "upload" : "event",
  );
  /* link #tai-anh / #them-su-kien (nút "Tải ảnh lên" trên thanh đầu, hero…) mở đúng tab của khu Quản trị */
  useEffect(() => {
    const on = () => {
      const h = location.hash;
      if (h !== "#tai-anh" && h !== "#them-su-kien") return;
      setAdminTab(h === "#tai-anh" ? "upload" : "event");
      setTimeout(() => goTo("quan-tri"), 30);
    };
    on();
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const [booth, setBooth] = useState({ open: false, mode: "camera", seq: 0, eventId: "" });
  const [createReelPhoto, setCreateReelPhoto] = useState(null);
  const gridRef = useRef(null);
  useCardTilt(gridRef, ".ev-card");
  const openBooth = useCallback(
    (mode, eventId = "") =>
      setBooth((b) => ({ open: true, mode, seq: b.seq + 1, eventId: eventId || b.eventId || "" })),
    [],
  );
  const closeBooth = useCallback(() => setBooth((b) => (b.open ? { ...b, open: false } : b)), []);
  /* đến từ nút chụp nổi ở trang khác (/?chup=1&su-kien=<slug>): mở máy ảnh ngay với đúng sự kiện */
  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    if (sp.get("chup") === "1") {
      const evSlug = sp.get("su-kien") || "";
      setParam("chup", null);
      if (evSlug) setParam("su-kien", null);
      openBooth("camera", evSlug);
    }
  }, [openBooth]);

  const load = useCallback(
    () =>
      jget("/api/su-kien").then(
        (r) => {
          setEvents(r.events);
          setFailed(false);
        },
        () => setFailed(true),
      ),
    [],
  );
  useEffect(() => {
    load();
    jget("/api/cai-dat").then(setSettings, () => {});
  }, [load]);
  /* dữ liệu đã có (hoặc lỗi) → màn đỏ chuyển trang mở ra */
  useEffect(() => {
    if (events || failed) markReady();
  }, [events, failed]);

  const list = events || [];
  const upcoming = events ? nextEvent(events) : null;
  const live = events
    ? liveEvent(events)
    : null; /* buổi đang diễn ra hôm nay: tên in lên khung ảnh của photo booth */
  /* sự kiện mẫu cho 3 khung minh hoạ của photo booth: ưu tiên buổi đang diễn ra có ảnh, không có thì buổi mới nhất có ảnh tập thể / ảnh bìa */
  const sampleEvent = useMemo(
    () =>
      live && (live.group || live.cover)
        ? live
        : list.find((x) => x.group) || list.find((x) => x.cover) || live || null,
    [list, live],
  );
  const sample = useMemo(
    () => (sampleEvent ? (sampleEvent.group ? sampleEvent.group.thumb : sampleEvent.cover) : null),
    [sampleEvent],
  );
  const years = useMemo(
    () => [...new Set(list.map((e) => e.start.slice(0, 4)))].sort().reverse(),
    [list],
  );
  const halls = useMemo(
    () => [...new Set(list.flatMap(hallsOf))].sort((a, b) => a.localeCompare(b, "vi")),
    [list],
  );
  const stats = useMemo(
    () => ({
      events: list.length,
      photos: list.reduce((s, e) => s + e.photos, 0),
      videos: list.reduce((s, e) => s + (e.videos || 0), 0),
    }),
    [list],
  );

  /* tìm theo tên sự kiện / sảnh / đơn vị tổ chức, hoặc tên nhân sự có ảnh trong sự kiện */
  const shown = useMemo(() => {
    const k = fold(q);
    return list
      .filter((e) => (!year || e.start.startsWith(year)) && (!hall || hallsOf(e).includes(hall)))
      .map((e) => {
        if (!k) return { e };
        if (
          fold(
            [
              e.name,
              e.hall,
              e.organizer,
              e.desc,
              ...(e.items || []).flatMap((it) => [it.name, it.organizer, it.desc]),
            ].join(" "),
          ).includes(k)
        )
          return { e };
        const who = e.names.find((n) => fold(n).includes(k));
        return who ? { e, match: who } : null;
      })
      .filter(Boolean);
  }, [list, q, year, hall]);
  const pageCount = Math.max(1, Math.ceil(shown.length / 9));
  const safePage = Math.min(page, pageCount);
  const pageEvents = shown.slice((safePage - 1) * 9, safePage * 9);
  const pageNumbers = useMemo(() => {
    let from = Math.max(1, safePage - 2),
      to = Math.min(pageCount, from + 4);
    from = Math.max(1, to - 4);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }, [safePage, pageCount]);
  useEffect(() => {
    setPage(1);
  }, [q, year, hall, events]);
  const goPage = (n) => {
    setPage(Math.max(1, Math.min(pageCount, n)));
    setTimeout(
      () =>
        document
          .getElementById("su-kien")
          ?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }),
      20,
    );
  };
  const filtered = !!(q || year || hall);
  const ticker = [
    VENUE.short,
    ...(settings ? settings.halls : []),
    BRAND.name,
    "Hội chợ",
    "Triển lãm",
    "Hội nghị",
  ];

  const toAddEvent = () => {
    setAdminTab("event");
    setTimeout(() => goTo("quan-tri", "#them-su-kien input"), 30);
  };
  const onCreated = (ev, warn) => {
    setSel(ev.id);
    setFormKey((k) => k + 1);
    setAdminTab("upload"); /* tạo xong: sang bước tải ảnh, chọn sẵn buổi vừa tạo */
    say("Đã thêm buổi “" + ev.name + "”" + (warn ? ", nhưng " + warn : ""));
    load();
  };

  return (
    <>
      <Effects />
      <Header
        say={say}
        nav={[
          ...(upcoming ? [["#dem-nguoc", "Sắp diễn ra"]] : []),
          ["#su-kien", "Sự kiện"],
          ["#reel", "Reel"],
          ...(events && stats.photos >= 4 ? [["#minigame", "Minigame"]] : []),
          ["#chup-anh", "Chụp ảnh"],
          ["#quan-tri", "Quản trị", true],
        ]}
        cta={{ label: "Tải ảnh lên", href: "#tai-anh" }}
      />

      <section className="hero">
        <HeroBg />
        <div className="wrap hero-grid">
          <div className="hero-main">
            <p className="eyebrow rv">{BRAND.name} · Thư viện ảnh nội bộ</p>
            {/* 3 dòng cố định: "Album hình ảnh" / "Saigon Trade tại" (không tách) / chữ xoay + SECC */}
            <Split
              text={`Album hình ảnh ${BRAND.name} tại hội chợ, triển lãm ${VENUE.short}`}
              parts={[
                "Album",
                "hình",
                "ảnh",
                "\n",
                <span className="nowrap">
                  <span className="hl">
                    {BRAND.name}
                    <svg className="squiggle" viewBox="0 0 300 16" preserveAspectRatio="none">
                      <path pathLength="1" d="M4 12C90 5 200 3 296 7" />
                    </svg>
                  </span>{" "}
                  tại
                </span>,
                "\n",
                <Rotator words={ROT} />,
                VENUE.short,
              ]}
            />
            <p className="lead rv" style={{ "--i": 5 }}>
              Lưu giữ tập trung ảnh đội ngũ tham gia hội chợ, triển lãm và hội nghị tại các sảnh của{" "}
              {VENUE.name}. Tìm lại dễ dàng theo sự kiện, theo sảnh và theo từng nhân sự.
            </p>
            <div className="hero-metrics rv" style={{ "--i": 6 }}>
              <div className="hm-item">
                <span className="hm-num">{events ? <CountUp value={stats.events} /> : "–"}</span>
                <span className="hm-label">Sự kiện</span>
              </div>
              <div className="hm-sep" aria-hidden="true" />
              <div className="hm-item">
                <span className="hm-num">{events ? <CountUp value={stats.photos} /> : "–"}</span>
                <span className="hm-label">Ảnh đã lưu</span>
              </div>
              <div className="hm-sep" aria-hidden="true" />
              <div className="hm-item">
                <span className="hm-num">{events ? <CountUp value={stats.videos} /> : "–"}</span>
                <span className="hm-label">Video đã lưu</span>
              </div>
            </div>
            <div className="hero-cta rv" style={{ "--i": 7 }}>
              {admin ? (
                <a className="btn btn-primary btn-shine" href="#tai-anh">
                  <Icon name="upload" size={16} />
                  Tải ảnh lên
                </a>
              ) : (
                <a className="btn btn-primary btn-shine" href="#su-kien">
                  <Icon name="folder" size={16} />
                  Xem album sự kiện
                </a>
              )}
              {admin ? (
                <a className="btn btn-ghost-light" href="#su-kien">
                  <Icon name="folder" size={16} />
                  Xem album sự kiện
                </a>
              ) : upcoming ? (
                <a className="btn btn-ghost-light" href="#dem-nguoc">
                  <Icon name="clock" size={16} />
                  Sự kiện sắp diễn ra
                </a>
              ) : null}
            </div>
            <p className="hero-venue rv" style={{ "--i": 9 }}>
              <Icon name="pin" size={16} />
              <span>
                <b>{VENUE.short}</b> · {VENUE.address}
              </span>
              <a href={VENUE.map} target="_blank" rel="noopener">
                Bản đồ <Icon name="right" size={14} />
              </a>
            </p>
          </div>
          <div className="rv hero-side" style={{ "--i": 4 }}>
            <HeroStack events={events} say={say} />
          </div>
        </div>
        <Marquee items={ticker} />
      </section>

      <Countdown events={events} admin={admin} onAdd={toAddEvent} />

      <section className="section" id="su-kien">
        <div className="wrap" ref={gridRef}>
          <div className="sec-head">
            <div>
              <p className="eyebrow dark rv">Album</p>
              <h2 className="rv-f">Sự kiện tại {VENUE.short}</h2>
              <p className="sec-sub rv" style={{ "--i": 2 }}>
                Mỗi sự kiện là một album. Gõ tên của bạn để tìm những sự kiện có ảnh của mình.
              </p>
            </div>
            {admin ? (
              <div className="rv" style={{ "--i": 3 }}>
                <button type="button" className="btn btn-outline" onClick={toAddEvent}>
                  <Icon name="plus" size={16} />
                  Thêm sự kiện
                </button>
              </div>
            ) : null}
          </div>

          <div className="toolbar rv" style={{ "--i": 3 }}>
            <label className="search">
              <Icon name="search" size={18} />
              <span className="sr">Tìm kiếm</span>
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Tìm sự kiện, sảnh hoặc tên nhân sự…"
              />
            </label>
            <label className="sel">
              <span className="sr">Năm</span>
              <select value={year} onChange={(e) => setYear(e.target.value)}>
                <option value="">Mọi năm</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <label className="sel">
              <span className="sr">Sảnh</span>
              <select value={hall} onChange={(e) => setHall(e.target.value)}>
                <option value="">Mọi sảnh</option>
                {halls.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>
            <span className="count" aria-live="polite">
              {events ? shown.length + " / " + list.length + " sự kiện" : ""}
            </span>
          </div>

          {failed ? (
            <div className="empty sm">
              <p>Chưa tải được danh sách sự kiện. Bạn kiểm tra kết nối rồi thử lại nhé.</p>
              <button type="button" className="btn btn-outline btn-sm" onClick={load}>
                Thử lại
              </button>
            </div>
          ) : !events ? (
            <div className="ev-grid" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="ev-card sk-card">
                  <div className="ev-cover sk" />
                  <div className="ev-body">
                    <span className="sk w40" />
                    <span className="sk w80" />
                    <span className="sk w60" />
                  </div>
                </div>
              ))}
            </div>
          ) : shown.length ? (
            <div className="ev-grid">
              {pageEvents.map(({ e, match }, i) => (
                <EventCard key={e.id} e={e} match={match} i={i} />
              ))}
            </div>
          ) : filtered ? (
            <div className="empty sm">
              <p>Không có sự kiện nào khớp bộ lọc.</p>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setQ("");
                  setYear("");
                  setHall("");
                }}
              >
                Bỏ lọc
              </button>
            </div>
          ) : (
            <div className="empty rv">
              <span className="empty-ic">
                <Icon name="folder" size={28} />
              </span>
              <h2>Chưa có sự kiện nào</h2>
              <p>
                {admin
                  ? "Thêm sự kiện đầu tiên rồi tải ảnh của đội ngũ lên album."
                  : "Album các sự kiện sẽ được cập nhật sớm."}
              </p>
              {admin ? (
                <button type="button" className="btn btn-primary" onClick={toAddEvent}>
                  <Icon name="plus" size={16} />
                  Thêm sự kiện
                </button>
              ) : null}
            </div>
          )}
          {events && shown.length > 0 && pageCount > 1 ? (
            <nav className="pager" aria-label="Phân trang sự kiện">
              <button
                type="button"
                className="pager-arrow"
                disabled={safePage === 1}
                onClick={() => goPage(safePage - 1)}
                aria-label="Trang trước"
              >
                <Icon name="prev" size={17} />
                Trước
              </button>
              <div className="pager-pages">
                {pageNumbers.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={safePage === n ? "on" : undefined}
                    aria-current={safePage === n ? "page" : undefined}
                    onClick={() => goPage(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="pager-arrow"
                disabled={safePage === pageCount}
                onClick={() => goPage(safePage + 1)}
              >
                Sau
                <Icon name="next" size={17} />
              </button>
            </nav>
          ) : null}
        </div>
      </section>

      <DeferredSection id="reel" className="section reel-sec" label="Bảng tin Reel" force={!!createReelPhoto}>
        <ReelSection
          say={say}
          createReelPhoto={createReelPhoto}
          onClearCreateReelPhoto={() => setCreateReelPhoto(null)}
        />
      </DeferredSection>

      {events && stats.photos >= 4 ? (
        <DeferredSection id="minigame" className="section alt game-section" label="Minigame ảnh">
          <div className="wrap"><PhotoQuiz events={list} /></div>
        </DeferredSection>
      ) : null}

      <DeferredSection id="chup-anh" className="section ptz-sec" label="Photo Booth">
        <PhotoSection
          onOpen={openBooth}
          photo={sample}
          title={live ? live.name : ""}
          event={sampleEvent}
        />
      </DeferredSection>

      {admin ? (
        <section className="section alt" id="quan-tri">
          <div className="wrap">
            <div className="sec-head">
              <div>
                <p className="eyebrow dark rv">Quản trị</p>
                <h2 className="rv-f">Thêm sự kiện & tải ảnh</h2>
                <p className="sec-sub rv" style={{ "--i": 2 }}>
                  Bạn đang đăng nhập quyền quản trị. Sự kiện sắp diễn ra gần nhất tự hiện ở bộ đếm
                  ngược trên trang chủ.
                </p>
              </div>
            </div>
            <div className="studio card rv" style={{ "--i": 1 }}>
              <div className="studio-tabs" role="tablist" aria-label="Việc quản trị">
                {[
                  [
                    "event",
                    "calendar",
                    "Thêm buổi đi sự kiện",
                    "Ngày giờ, các sự kiện, sảnh, ảnh bìa",
                  ],
                  ["upload", "upload", "Tải ảnh lên album", "Ảnh của nhân sự vào buổi đã có"],
                ].map(([k, ic, t, s], i) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    id={"tab-" + k}
                    aria-selected={adminTab === k}
                    aria-controls={"pane-" + k}
                    className={adminTab === k ? "on" : undefined}
                    onClick={() => setAdminTab(k)}
                  >
                    <span className="studio-n">{i + 1}</span>
                    <Icon name={ic} size={18} />
                    <span>
                      <b>{t}</b>
                      <small>{s}</small>
                    </span>
                  </button>
                ))}
              </div>
              <div
                className="studio-pane"
                role="tabpanel"
                id="pane-event"
                aria-labelledby="tab-event"
                hidden={adminTab !== "event"}
              >
                <div id="them-su-kien">
                  <Suspense fallback={<div className="loading-ph">Đang tải...</div>}>
                    <EventForm
                      key={formKey}
                      halls={settings ? settings.halls : []}
                      onCreated={onCreated}
                    />
                  </Suspense>
                </div>
              </div>
              <div
                className="studio-pane"
                role="tabpanel"
                id="pane-upload"
                aria-labelledby="tab-upload"
                hidden={adminTab !== "upload"}
              >
                <div id="tai-anh">
                  <Suspense fallback={<div className="loading-ph">Đang tải...</div>}>
                    <UploadForm
                      eventId={sel}
                      events={list}
                      onEventChange={setSel}
                      onNewEvent={toAddEvent}
                      departments={settings ? settings.departments : []}
                      albumLink
                      onUploaded={() => load()}
                    />
                  </Suspense>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <Footer say={say} photos={list.map((e) => (e.group ? e.group.thumb : e.cover))} />
      <Viewfinder />
      <CameraFab onClick={() => openBooth("camera")} />
      {booth.open ? (
        <Suspense fallback={null}>
          <Booth
            open={booth.open}
            mode={booth.mode}
            seq={booth.seq}
            title={live ? live.name : ""}
            onClose={closeBooth}
            say={say}
            events={list}
            live={live}
            initialEventId={booth.eventId}
            onShared={() => load()}
            onPostReel={(photo) => {
              closeBooth();
              setCreateReelPhoto(photo);
            }}
          />
        </Suspense>
      ) : null}
      <Toast st={toast} />
    </>
  );
}
