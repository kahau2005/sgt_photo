/* Thông báo nhỏ dưới đáy, tự ẩn sau 2,6 giây. n tăng mỗi lần gọi để vùng role=status đọc lại kể cả khi lặp câu cũ */
import { Fragment, useCallback, useEffect, useRef, useState } from "react";

export function useToast() {
  const [st, setSt] = useState({ msg: "", on: false, n: 0 });
  const t = useRef(0);
  const say = useCallback((msg) => {
    setSt((s) => ({ msg, on: true, n: s.n + 1 }));
    clearTimeout(t.current);
    t.current = setTimeout(() => setSt((s) => ({ ...s, on: false })), 2600);
  }, []);
  useEffect(() => () => clearTimeout(t.current), []);
  return [st, say];
}

export function Toast({ st }) {
  return (
    <div className={"toast" + (st.on ? " on" : "")} role="status">
      <Fragment key={st.n}>{st.msg}</Fragment>
    </div>
  );
}

/** Sao chép liên kết (điện thoại: mở bảng chia sẻ) */
export function shareLink(url, say) {
  if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) {
    navigator.share({ title: document.title, url }).catch(() => {});
    return;
  }
  if (navigator.clipboard && navigator.clipboard.writeText)
    navigator.clipboard.writeText(url).then(
      () => say("Đã sao chép liên kết"),
      () => say(url),
    );
  else say(url);
}
