/* Khung ảnh đầu trang chủ: Dải phim điện ảnh 35mm (Cinematic Film Strip Slider)
   Hiển thị ảnh tập thể của các buổi sự kiện gần nhất dạng dải phim máy ảnh analog.
   Trượt mượt mà 100% bằng GPU transform 2D, hỗ trợ vuốt chạm trên điện thoại,
   tự động dừng khi khuất tầm nhìn, siêu nhẹ và không gây giật lag. */
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { dateRange, isoWeek } from "../lib/format.js";
import { VENUE } from "../config.js";
import { confetti } from "../ui/fx.jsx";
import { thumbnail } from "../lib/thumbnail.js";
import { lite, reduce } from "../lib/env.js";
import Icon from "../ui/Icon.jsx";

const N = 5;
const AUTO_PLAY_MS = 4500;
const EMPTY = {
  key: "trong",
  id: "trong",
  title: VENUE.name,
  sub: VENUE.address,
  code: VENUE.short,
  expCode: "EXP 01",
  href: "",
  src: "",
};

export default function HeroStack({ events, say }) {
  const [active, setActive] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [loaded, setLoaded] = useState(() => new Set());
  const wrapRef = useRef(null);

  // Xử lý vuốt cảm ứng trên điện thoại
  const touchStartRef = useRef(0);
  const touchDeltaRef = useRef(0);

  const cards = useMemo(() => {
    const list = (events || [])
      .filter((e) => e.group || e.cover)
      .slice(0, N)
      .map((e, idx) => {
        const w = e.week || isoWeek(e.start);
        const img = e.group ? e.group.thumb || e.group.src : e.cover;
        return {
          key: e.id,
          id: e.id,
          href: "/su-kien/" + e.id,
          src: img,
          title: e.name,
          expCode: `EXP ${String(idx + 1).padStart(2, "0")}`,
          sub:
            (w ? `Tuần ${w} · ` : "") + dateRange(e.start, e.end) + (e.hall ? ` · ${e.hall}` : ""),
        };
      });
    return list.length ? list : [EMPTY];
  }, [events]);

  const count = cards.length;
  const currentCard = cards[active] || cards[0];

  // Chuyển slide tiếp theo
  const nextSlide = useCallback(() => {
    if (count <= 1) return;
    setActive((prev) => (prev + 1) % count);
  }, [count]);

  // Chuyển slide trước đó
  const prevSlide = useCallback(() => {
    if (count <= 1) return;
    setActive((prev) => (prev - 1 + count) % count);
  }, [count]);

  // Đóng băng timer khi khuất màn hình
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !("IntersectionObserver" in window)) {
      setIsVisible(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry.isIntersecting);
      },
      { threshold: 0.1 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Chỉ cấp src cho ảnh đang xem; nạp trước ảnh kế khi slider xuất hiện.
  useEffect(() => {
    setLoaded((previous) => {
      const urls = new Set(previous);
      urls.add(currentCard.src);
      if (isVisible) urls.add(cards[(active + 1) % count].src);
      return urls.size === previous.size ? previous : urls;
    });
  }, [active, cards, count, currentCard.src, isVisible]);

  // Tự động trượt sau mỗi 4.5 giây
  useEffect(() => {
    if (reduce || lite || count <= 1 || isPaused || !isVisible) return undefined;
    const timer = setInterval(() => {
      if (document.hidden) return;
      nextSlide();
    }, AUTO_PLAY_MS);
    return () => clearInterval(timer);
  }, [count, isPaused, isVisible, nextSlide]);

  // Vuốt chạm trên thiết bị di động
  const handleTouchStart = (e) => {
    touchStartRef.current = e.touches[0].clientX;
    touchDeltaRef.current = 0;
    setIsPaused(true);
  };

  const handleTouchMove = (e) => {
    touchDeltaRef.current = e.touches[0].clientX - touchStartRef.current;
  };

  const handleTouchEnd = () => {
    setIsPaused(false);
    const delta = touchDeltaRef.current;
    if (delta > 40) {
      prevSlide();
    } else if (delta < -40) {
      nextSlide();
    }
  };

  const handleImageClick = (e, card) => {
    if (e.target.closest("a")) return;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (rect) {
      confetti(
        e.clientX || rect.left + rect.width / 2,
        e.clientY || rect.top + rect.height / 3,
        30,
      );
    }
    say?.(`Đang xem khung ảnh ${card.expCode}: ${card.title}`);
  };

  return (
    <div
      className="film-slider-wrap"
      ref={wrapRef}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
    >
      <div
        className="film-carrier"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          touchDeltaRef.current = 0;
          setIsPaused(false);
        }}
      >
        {/* Dải lỗ đục phim trên (Sprocket Holes & Film Code) */}
        <div className="film-sprockets-bar top" aria-hidden="true">
          <div className="film-holes">
            {[...Array(4)].map((_, i) => (
              <i key={i} className="film-hole" />
            ))}
          </div>
          <span className="film-brand-text">
            <Icon name="reel" size={13} />
            <span className="film-brand-name">SGT COLOR FILM</span>
            <span className="film-iso">· 400 ISO</span>
          </span>
          <span className="film-frame-code">{currentCard.expCode || "EXP 01"}</span>
          <div className="film-holes">
            {[...Array(4)].map((_, i) => (
              <i key={i} className="film-hole" />
            ))}
          </div>
        </div>

        {/* Khung cửa sổ hiển thị ảnh trượt */}
        <div className="film-viewport">
          <div className="film-track" style={{ transform: `translate3d(-${active * 100}%, 0, 0)` }}>
            {cards.map((card, i) => (
              <div
                key={card.key}
                className={`film-slide ${i === active ? "is-active" : ""}`}
                onClick={(e) => handleImageClick(e, card)}
              >
                {card.src ? (
                  <img
                    src={i === active || loaded.has(card.src) ? thumbnail(card.src) : undefined}
                    alt={card.title}
                    className="film-slide-img"
                    loading="eager"
                    fetchPriority={i === active ? "high" : "low"}
                    decoding="async"
                    draggable={false}
                  />
                ) : (
                  <div className="film-empty-box">
                    <span>{card.code || VENUE.short}</span>
                    <small>{VENUE.name}</small>
                  </div>
                )}

                {/* Vệt sáng quét ống kính máy ảnh cơ khi chuyển khung */}
                <div className="film-gleam-line" aria-hidden="true" />

                {/* Thẻ thông tin sự kiện trên dải phim */}
                <div className="film-caption-overlay">
                  <div className="film-caption-meta">
                    <h3 className="film-caption-title">{card.title}</h3>
                    <p className="film-caption-sub">{card.sub}</p>
                  </div>
                  {card.href ? (
                    <a href={card.href} className="film-album-btn">
                      <span>Xem album</span>
                      <Icon name="right" size={13} />
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Dải lỗ đục phim dưới (Barcode & Safety Film) */}
        <div className="film-sprockets-bar bottom" aria-hidden="true">
          <div className="film-holes">
            {[...Array(4)].map((_, i) => (
              <i key={i} className="film-hole" />
            ))}
          </div>
          <span className="film-barcode-text">||| | |||| | ||| |</span>
          <span className="film-safety-text">SAFETY FILM · {VENUE.short}</span>
          <div className="film-holes">
            {[...Array(4)].map((_, i) => (
              <i key={i} className="film-hole" />
            ))}
          </div>
        </div>
      </div>

      {/* Thanh điều khiển & Bộ chỉ báo số khung hình */}
      {count > 1 ? (
        <div className="film-controls">
          <div className="film-pagination" role="group" aria-label="Chọn khung hình phim">
            {cards.map((card, i) => (
              <button
                key={card.key}
                type="button"
                className={`film-dot ${i === active ? "is-active" : ""}`}
                onClick={() => setActive(i)}
                aria-label={`Khung ${i + 1}: ${card.title}`}
              >
                <span className="dot-full">{card.expCode}</span>
                <span className="dot-short">{String(i + 1).padStart(2, "0")}</span>
              </button>
            ))}
          </div>

          <div className="film-nav-group">
            <button
              type="button"
              className="film-nav-btn"
              onClick={prevSlide}
              aria-label="Khung ảnh trước"
              title="Khung ảnh trước"
            >
              <Icon name="prev" size={17} />
            </button>
            <button
              type="button"
              className="film-nav-btn"
              onClick={nextSlide}
              aria-label="Khung ảnh tiếp theo"
              title="Khung ảnh tiếp theo"
            >
              <Icon name="next" size={17} />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
