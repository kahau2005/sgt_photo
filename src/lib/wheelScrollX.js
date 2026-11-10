import { useEffect } from "react";

/* Cho phép lăn chuột (deltaY) cuộn ngang một dải ngang (dải hiệu ứng, bộ lọc, mẫu làm đẹp...).
   - Chỉ bật trên desktop: con trỏ chuột/trackpad (hover: hover + pointer: fine).
     Trên điện thoại giữ nguyên vuốt dọc như cũ (không cảm ứng bị "chặn" cuộn).
   - Lăn tới đầu/cuối dải thì nhả sự kiện để trang vẫn cuộn dọc bình thường.
   - Lăn ngang sẵn (deltaX, ví dụ giữ Shift hoặc trackpad ngang) thì để trình duyệt tự xử lý. */
export function useWheelScrollX(ref) {
  useEffect(() => {
    const el = ref?.current;
    if (!el) return;
    const fine =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(hover: hover) and (pointer: fine)")
        : null;
    const onWheel = (e) => {
      if (!fine || !fine.matches) return;
      if (e.ctrlKey) return; // pinch-zoom
      const dx = e.deltaX;
      const dy = e.deltaY;
      if (!dy || Math.abs(dx) >= Math.abs(dy)) return; // đã là cuộn ngang
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 1) return; // dải không tràn ngang → không cần can thiệp
      const cur = el.scrollLeft;
      const next = cur + dy;
      if ((dy < 0 && cur <= 0) || (dy > 0 && cur >= max - 0.5)) return; // đã ở biên
      e.preventDefault();
      el.scrollLeft = next;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ref]);
}

export default useWheelScrollX;
