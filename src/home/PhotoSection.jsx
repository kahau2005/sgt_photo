/* PHOTO BOOTH trên trang chủ: 3 tấm ảnh mẫu xếp chồng (Dải phim / Poster / Ống nhòm) được vẽ bằng đúng code khung của booth
   trên ảnh tập thể mới nhất của album, tự đổi tấm lên trước; bấm tấm phía sau (hoặc tên khung) để đưa lên. Bên cạnh là lời mời
   mở máy ảnh / chọn ảnh. onOpen('camera' | 'file') mở booth; ảnh chụp chỉ nằm trên máy người dùng, không tải lên đâu cả. */
import { useEffect, useRef, useState } from "react";
import "../styles/booth.css";
import { BRAND, VENUE } from "../config.js";
import { reduce, lite } from "../lib/env.js";
import { FONTS, VI, coverRect, drawFrame, frameInfo, loadArt, roundRect } from "../booth/frames.js";
import { thumbnail } from "../lib/thumbnail.js";
import Icon from "../ui/Icon.jsx";

const FR = [
  ["phim", "Dải phim"],
  ["poster", "Poster"],
  ["ongnhom", "Ống nhòm"],
];
const CW = 540,
  CH = 720; /* 3:4 như ảnh chụp bằng điện thoại; nét trên màn hình mật độ 2x với thẻ rộng ~270px */
const CAM =
  typeof Path2D !== "undefined"
    ? new Path2D(
        "M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3ZM15 13a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
      )
    : null;

/** Vẽ ảnh mẫu vào vùng khung (bo góc hoặc tròn); chưa có ảnh thì nền xám than + biểu tượng máy ảnh */
const painter = (img) => (c, a, round) => {
  c.save();
  if (round) {
    c.beginPath();
    c.arc(a.x + a.w / 2, a.y + a.h / 2, a.w / 2, 0, Math.PI * 2);
    c.clip();
  } else {
    roundRect(c, a.x, a.y, a.w, a.h, a.r || 0);
    c.clip();
  }
  if (img) {
    const r = coverRect(img.naturalWidth, img.naturalHeight, a.x, a.y, a.w, a.h);
    c.drawImage(img, r.dx, r.dy, r.dw, r.dh);
  } else {
    const g = c.createLinearGradient(a.x, a.y, a.x + a.w, a.y + a.h);
    g.addColorStop(0, "#3a4756");
    g.addColorStop(1, "#1a222b");
    c.fillStyle = g;
    c.fillRect(a.x, a.y, a.w, a.h);
    if (CAM) {
      const k = Math.min(a.w, a.h) / 110;
      c.translate(a.x + a.w / 2 - 12 * k, a.y + a.h / 2 - 14 * k);
      c.scale(k, k);
      c.strokeStyle = "rgba(255,255,255,.28)";
      c.lineWidth = 1.4;
      c.lineJoin = "round";
      c.stroke(CAM);
    }
  }
  c.restore();
};

function Deck({ photo, title, event }) {
  const refs = useRef([]);
  const [front, setFront] = useState(0);
  const [hold, setHold] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const deckRef = useRef(null);

  useEffect(() => {
    const el = deckRef.current;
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

  /* vẽ lại khi có ảnh mẫu / logo / font */
  useEffect(() => {
    let img = null,
      dead = false;
    const draw = () => {
      if (dead) return;
      const info = frameInfo(event ? { ...event, useEventDate: true } : title);
      refs.current.forEach((cv, i) => {
        if (cv) drawFrame(cv.getContext("2d"), CW, CH, FR[i][0], painter(img), info);
      });
    };
    draw();
    loadArt(draw);
    const fontText = (event && event.name) || title || "";
    if (document.fonts && document.fonts.load)
      Promise.all(FONTS.map((f) => document.fonts.load(f, VI + " " + fontText))).then(
        draw,
        () => {},
      );
    if (photo) {
      const im = new Image();
      im.decoding = "async";
      im.onload = () => {
        img = im;
        draw();
      };
      im.src = thumbnail(photo);
    }
    return () => {
      dead = true;
    };
  }, [photo, title, event]);

  /* tự đưa tấm kế tiếp lên trước (dừng khi rê chuột vào, khi không nhìn thấy, khi giảm chuyển động hoặc chế độ hiệu ứng nhẹ) */
  useEffect(() => {
    if (reduce || lite || hold || !isVisible) return undefined;
    const t = setInterval(() => setFront((f) => (f + 1) % FR.length), 2800);
    return () => clearInterval(t);
  }, [hold, isVisible]);

  return (
    <div className="ptz-side rv" ref={deckRef}>
      <div
        className="ptz-deck"
        aria-hidden="true"
        onMouseEnter={() => setHold(true)}
        onMouseLeave={() => setHold(false)}
      >
        {FR.map(([k], i) => (
          <canvas
            key={k}
            className="ptz-card"
            width={CW}
            height={CH}
            data-pos={(i - front + FR.length) % FR.length}
            ref={(el) => {
              refs.current[i] = el;
            }}
            onClick={() => setFront(i)}
          />
        ))}
      </div>
      <div className="ptz-names" role="group" aria-label="Kiểu khung">
        {FR.map(([k, t], i) => (
          <button
            key={k}
            type="button"
            className={i === front ? "on" : undefined}
            aria-pressed={i === front}
            onClick={() => {
              setFront(i);
              setHold(true);
            }}
          >
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function PhotoSection({ onOpen, photo, title, event }) {
  return (
    <>
      <div className="wrap ptz">
        <Deck photo={photo} title={title} event={event} />
        <div className="copy">
          <p className="eyebrow dark rv">Photo booth</p>
          <h2 className="rv-f" id="ptzT">
            Bấm máy cùng {BRAND.name}
          </h2>
          <p className="sec-sub rv" style={{ "--i": 2 }}>
            Chụp ảnh hoặc quay video với khung của {BRAND.name} tại {VENUE.short}: chỉnh làm đẹp,
            chọn khung dải phim, poster, ống nhòm hoặc không khung, rồi lưu về máy, gửi cho đồng
            nghiệp hoặc chia sẻ vào album của buổi sự kiện (đăng nhập bằng tài khoản Odoo).
          </p>
          <p className="ptz-priv rv" style={{ "--i": 3 }}>
            <Icon name="lock" size={15} />
            Ảnh của bạn được bảo mật, chỉ bạn mới có thể xem (trừ khi bạn chọn Chia sẻ vào album).
          </p>
          <div className="acts rv" style={{ "--i": 4 }}>
            <button
              className="btn btn-primary btn-shine"
              type="button"
              onClick={() => onOpen("camera")}
            >
              <Icon name="camera" size={17} />
              Mở máy ảnh
            </button>
            <button className="btn btn-outline" type="button" onClick={() => onOpen("file")}>
              <Icon name="image" size={17} />
              Chọn ảnh từ máy
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
