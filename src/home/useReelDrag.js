import { useEffect, useRef } from "react";

/** Kéo thẻ bằng DOM mỗi frame, không render lại React theo từng pointermove. */
export function useReelDrag({ enabled, onSwipe }) {
  const ref = useRef(null);
  const drag = useRef(null);
  const frame = useRef(0);
  const suppressClickUntil = useRef(0);

  const reset = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    const el = ref.current;
    const pointerId = drag.current?.id;
    drag.current = null;
    if (!el) return;
    el.removeAttribute("data-dragging");
    el.style.removeProperty("transform");
    el.style.removeProperty("--drag-like");
    el.style.removeProperty("--drag-pass");
    if (pointerId != null && el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
  };

  useEffect(() => {
    if (!enabled) reset();
    return reset;
  }, [enabled]);

  const move = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const x = e.clientX - d.x,
      y = e.clientY - d.y;
    if (!d.horizontal) {
      if (Math.max(Math.abs(x), Math.abs(y)) < 8) return;
      // Nhường thao tác dọc cho trình duyệt để cuộn trang tự nhiên.
      if (Math.abs(y) >= Math.abs(x)) {
        reset();
        return;
      }
      d.horizontal = true;
      ref.current.setPointerCapture(e.pointerId);
    }
    d.dx = x;
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        const current = drag.current,
          el = ref.current;
        if (!current || !el) return;
        el.setAttribute("data-dragging", "");
        el.style.transform = `translate3d(${current.dx}px, 0, 0) rotate(${current.dx * 0.08}deg)`;
        el.style.setProperty("--drag-like", current.dx > 35 ? Math.min(1, current.dx / 80) : 0);
        el.style.setProperty("--drag-pass", current.dx < -35 ? Math.min(1, -current.dx / 80) : 0);
      });
  };

  const finish = (e, cancelled = false) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (d.horizontal) suppressClickUntil.current = performance.now() + 400;
    const dx = e.clientX - d.x;
    reset();
    if (!cancelled && d.horizontal && Math.abs(dx) > 75) onSwipe(dx > 0 ? "right" : "left");
  };

  return {
    ref,
    onPointerDown: (e) => {
      if (
        !enabled ||
        !e.isPrimary ||
        e.button !== 0 ||
        e.target.closest("button,a,input,textarea,.tinder-card-actions,.tinder-top-bar")
      )
        return;
      reset();
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, horizontal: false };
    },
    onPointerMove: move,
    onPointerUp: (e) => finish(e),
    onPointerCancel: (e) => finish(e, true),
    onLostPointerCapture: (e) => {
      // Chuyển capture ngầm từ ảnh con sang thẻ không phải hủy gesture.
      if (e.target === e.currentTarget) finish(e, true);
    },
    onClickCapture: (e) => {
      if (performance.now() < suppressClickUntil.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
  };
}
