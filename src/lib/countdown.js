/* Đếm ngược tới buổi sự kiện sắp diễn ra: giờ bắt đầu buổi, buổi kế tiếp, đồng hồ theo giây, file lịch .ics */
import { useEffect, useState } from "react";
import { COUNTDOWN, VENUE } from "../config.js";

/** Giờ bắt đầu của buổi (chưa nhập thì dùng giờ mặc định) */
export const timeOf = (e) => e.time || COUNTDOWN.openTime;
/** "08:00" hoặc "08:00–11:30" */
export const timeText = (e) => timeOf(e) + (e.timeEnd ? "–" + e.timeEnd : "");
/** Thời điểm bắt đầu buổi: ngày bắt đầu + giờ bắt đầu (giờ Việt Nam) */
export const startAt = (e) => new Date(e.start + "T" + timeOf(e) + ":00+07:00");

/** Sự kiện sắp diễn ra gần nhất (khai mạc sau thời điểm now) hoặc null */
export function nextEvent(events, now = Date.now()) {
  let best = null;
  for (const e of events || []) {
    const t = +startAt(e);
    if (t > now && (!best || t < best.t)) best = { e, t };
  }
  return best ? best.e : null;
}

/** Ngày YYYY-MM-DD theo giờ Việt Nam của thời điểm t (ms) */
const vnDay = (t) => new Date(t + 7 * 3600e3).toISOString().slice(0, 10);

/** Buổi đang diễn ra: đã tới giờ bắt đầu và chưa hết ngày kết thúc (không có ngày kết thúc thì hết ngày bắt đầu là xong);
   nhiều buổi cùng lúc thì lấy buổi bắt đầu muộn nhất; không có → null. Hiện ảnh bìa thay bộ đếm khi chưa có buổi sắp tới */
export function liveEvent(events, now = Date.now()) {
  const today = vnDay(now);
  let best = null;
  for (const e of events || []) {
    const t = +startAt(e);
    if (t <= now && (e.end || e.start) >= today && (!best || t > best.t)) best = { e, t };
  }
  return best ? best.e : null;
}

/** Thời điểm hiện tại, cập nhật mỗi khi sang giây mới (có thể tạm dừng khi ngoài tầm nhìn) */
export function useNow(active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    let t = 0;
    const tick = () => {
      setNow(Date.now());
      t = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    };
    t = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    return () => clearTimeout(t);
  }, [active]);
  return now;
}

/** ms còn lại → { d, h, m, s } */
export function parts(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  return {
    d: Math.floor(t / 86400),
    h: Math.floor((t % 86400) / 3600),
    m: Math.floor((t % 3600) / 60),
    s: t % 60,
  };
}

const WEEKDAY = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
/** "Thứ Hai, 02/11/2026" */
export function dayText(e) {
  const vn = new Date(
    startAt(e).getTime() + 7 * 3600e3,
  ); /* đọc theo giờ Việt Nam bất kể múi giờ máy */
  const p2 = (n) => String(n).padStart(2, "0");
  return (
    WEEKDAY[vn.getUTCDay()] +
    ", " +
    p2(vn.getUTCDate()) +
    "/" +
    p2(vn.getUTCMonth() + 1) +
    "/" +
    vn.getUTCFullYear()
  );
}

/** Tải file .ics để thêm sự kiện vào lịch (Google Calendar, Outlook, điện thoại) */
export function downloadIcs(e) {
  const at = startAt(e);
  /* kết thúc: giờ kết thúc của buổi → ngày kết thúc 17:00 → mặc định một buổi 4 tiếng */
  const end = e.timeEnd
    ? new Date((e.end || e.start) + "T" + e.timeEnd + ":00+07:00")
    : e.end
      ? new Date(e.end + "T17:00:00+07:00")
      : new Date(at.getTime() + 4 * 3600e3);
  const fmt = (d) =>
    d
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const esc = (s) =>
    String(s || "")
      .replace(/[\\,;]/g, (m) => "\\" + m)
      .replace(/\r?\n/g, "\\n");
  /* buổi nhiều sự kiện: liệt kê từng sự kiện trong phần mô tả */
  const items =
    e.items && e.items.length > 1
      ? e.items.map(
          (it) => "• " + it.name + (it.halls.length ? " (" + it.halls.join(", ") + ")" : ""),
        )
      : [];
  const desc = [e.desc, ...items].filter(Boolean).join("\n");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Saigon Trade//SECC//VI",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    "UID:" + e.id + "@saigontrade-secc",
    "DTSTAMP:" + fmt(new Date()),
    "DTSTART:" + fmt(at),
    "DTEND:" + fmt(end),
    "SUMMARY:" + esc(e.name),
    "LOCATION:" + esc([e.hall, VENUE.name, VENUE.address].filter(Boolean).join(", ")),
    "DESCRIPTION:" + esc(desc),
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  a.download = e.id + ".ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
