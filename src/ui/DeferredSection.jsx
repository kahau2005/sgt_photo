import { Suspense, useEffect, useRef, useState } from "react";

// Giữ đích liên kết và chỗ trống; chỉ dựng nội dung khi sắp cuộn tới.
export default function DeferredSection({ id, className, label, force = false, children }) {
  const ref = useRef(null);
  const [ready, setReady] = useState(() => location.hash === `#${id}`);
  useEffect(() => {
    const onHash = () => {
      if (location.hash === `#${id}`) setReady(true);
    };
    window.addEventListener("hashchange", onHash);
    if (!("IntersectionObserver" in window)) setReady(true);
    const io =
      "IntersectionObserver" in window
        ? new IntersectionObserver(
            ([entry]) => {
              if (entry.isIntersecting) {
                setReady(true);
                io.disconnect();
              }
            },
            { rootMargin: "400px 0px" },
          )
        : null;
    if (ref.current) io?.observe(ref.current);
    return () => {
      io?.disconnect();
      window.removeEventListener("hashchange", onHash);
    };
  }, [id]);

  const placeholder = (
    <div className="deferred-placeholder wrap" role="status">
      {label}
    </div>
  );
  return (
    <section id={id} className={`deferred-section ${className}`} ref={ref} aria-label={label}>
      {ready || force ? (
        <Suspense fallback={placeholder}>
          {children}
          <AnchorReady id={id} />
        </Suspense>
      ) : (
        placeholder
      )}
    </section>
  );
}

// Hash trực tiếp vẫn tới đúng mục sau khi chunk tải xong.
function AnchorReady({ id }) {
  useEffect(() => {
    if (location.hash === `#${id}`)
      document.getElementById(id)?.scrollIntoView({ behavior: "instant", block: "start" });
  }, [id]);
  return null;
}
