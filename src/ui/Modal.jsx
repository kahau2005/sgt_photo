/* Hộp thoại dùng <dialog> gốc của trình duyệt (tự khoá focus, Esc để đóng). Nội dung chỉ dựng khi mở → form luôn mới */
import { useEffect, useId, useRef } from "react";
import Icon from "./Icon.jsx";

export default function Modal({ open, onClose, title, sub, children, wide }) {
  const ref = useRef(null);
  const tid = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={"modal" + (wide ? " wide" : "")}
      aria-labelledby={tid}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="modal-in">
          <div className="modal-head">
            <div>
              <h2 id={tid}>{title}</h2>
              {sub ? <p>{sub}</p> : null}
            </div>
            <button type="button" className="icon-btn" aria-label="Đóng" onClick={onClose}>
              <Icon name="x" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
