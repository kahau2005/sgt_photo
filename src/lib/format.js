/* Định dạng ngày, số cho giao diện */
const parts = (s) => {
  const [y, m, d] = String(s).split("-");
  return { y, m, d };
};

/** '2026-04-08','2026-04-11' → '08–11/04/2026' */
export function dateRange(start, end) {
  if (!start) return "";
  const a = parts(start);
  if (!end || end === start) return `${a.d}/${a.m}/${a.y}`;
  const b = parts(end);
  if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d}/${b.m}/${b.y}`;
  if (a.y === b.y) return `${a.d}/${a.m} – ${b.d}/${b.m}/${b.y}`;
  return `${a.d}/${a.m}/${a.y} – ${b.d}/${b.m}/${b.y}`;
}

/** Hôm nay theo giờ Việt Nam, dạng YYYY-MM-DD */
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });

/** Trạng thái sự kiện so với hôm nay; time (HH:MM, giờ bắt đầu): ngày bắt đầu là hôm nay mà chưa tới giờ thì vẫn là sắp diễn ra */
export function eventStatus(start, end, time) {
  const t = today(),
    last = end || start;
  const nowHM = new Date().toLocaleTimeString("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
  });
  if (start > t || (start === t && time && nowHM < time))
    return { key: "soon", label: "Sắp diễn ra" };
  if (last >= t) return { key: "live", label: "Đang diễn ra" };
  return { key: "past", label: "Đã diễn ra" };
}

export const num = (n) => Number(n || 0).toLocaleString("vi-VN");

/** Tuần ISO của ngày 'YYYY-MM-DD' (tuần bắt đầu Thứ Hai) */
export function isoWeek(s) {
  const t = new Date(String(s).slice(0, 10) + "T00:00:00Z");
  if (Number.isNaN(+t)) return null;
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
}

/** '2026-04-08 14:05:00' → '14:05 · 08/04/2026' */
export function stamp(s) {
  const m = String(s || "").match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/);
  return m ? `${m[4]}:${m[5]} · ${m[3]}/${m[2]}/${m[1]}` : "";
}
