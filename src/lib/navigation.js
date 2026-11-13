import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const albumPath = /^\/su-kien\/([a-z0-9-]+)\/?$/;
export const albumId = (pathname) => pathname.match(albumPath)?.[1];

function currentRoute(scrollTop) {
  return { pathname: location.pathname, search: location.search, hash: location.hash, scrollTop };
}

export function useNavigation(onLeave) {
  const [route, setRoute] = useState(currentRoute);
  const entry = useRef(0);
  const nextEntry = useRef(0);
  const positions = useRef(new Map());
  const restore = useRef(null);
  const restoredRoute = useRef(null);

  const changeRoute = useCallback(
    (target) => {
      positions.current.set(entry.current, window.scrollY);
      if (target) {
        entry.current = ++nextEntry.current;
        history.pushState({ photoEntry: entry.current }, "", target);
      } else {
        entry.current = history.state?.photoEntry ?? ++nextEntry.current;
        nextEntry.current = Math.max(nextEntry.current, entry.current);
        history.replaceState({ ...history.state, photoEntry: entry.current }, "");
      }
      restore.current?.();
      onLeave();
      setRoute(currentRoute(positions.current.get(entry.current)));
    },
    [onLeave],
  );

  const navigate = useCallback(
    (href) => {
      const target = new URL(href, location.href);
      if (target.href === location.href) {
        onLeave();
        if (target.hash) document.getElementById(target.hash.slice(1))?.scrollIntoView();
        else window.scrollTo({ top: 0, behavior: "instant" });
        return;
      }
      const previous = new URL(location.href);
      changeRoute(target.href);
      if (target.pathname === previous.pathname && target.hash !== previous.hash) {
        window.dispatchEvent(
          new HashChangeEvent("hashchange", { oldURL: previous.href, newURL: target.href }),
        );
      }
    },
    [changeRoute, onLeave],
  );

  useLayoutEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    entry.current = history.state?.photoEntry ?? 0;
    nextEntry.current = entry.current;
    history.replaceState({ ...history.state, photoEntry: entry.current }, "");
    return () => {
      restore.current?.();
      history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    const onClick = (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target.closest?.("a[href]");
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download"))
        return;
      const url = new URL(link.href, location.href);
      if (url.origin !== location.origin || (url.pathname !== "/" && !albumId(url.pathname)))
        return;
      event.preventDefault();
      navigate(url.href);
    };
    const onPop = () => changeRoute();
    document.addEventListener("click", onClick);
    window.addEventListener("popstate", onPop);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("popstate", onPop);
    };
  }, [changeRoute, navigate]);

  const onReady = useCallback(() => {
    if (restoredRoute.current === route) return;
    restoredRoute.current = route;
    restore.current?.();
    if (route.scrollTop == null) {
      if (route.hash)
        document.getElementById(route.hash.slice(1))?.scrollIntoView({ behavior: "instant" });
      return;
    }

    const scroll = () => window.scrollTo({ top: route.scrollTop, behavior: "instant" });
    scroll();
    if (window.scrollY >= route.scrollTop || !("ResizeObserver" in window)) return;
    // Nội dung tải muộn có thể làm trang chưa đủ dài để khôi phục vị trí cuộn.
    const observer = new ResizeObserver(() => {
      scroll();
      if (window.scrollY >= route.scrollTop) stop();
    });
    const timer = setTimeout(() => stop(), 2000);
    const stop = () => {
      observer.disconnect();
      clearTimeout(timer);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", stop);
      restore.current = null;
    };
    observer.observe(document.body);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("keydown", stop);
    restore.current = stop;
  }, [route]);

  useLayoutEffect(() => {
    if (!route.hash && route.scrollTop == null) window.scrollTo({ top: 0, behavior: "instant" });
    // Hộp thoại hoặc anchor có thể cần đợi nội dung route tải xong.
    if (route.hash && route.scrollTop == null) {
      document.getElementById(route.hash.slice(1))?.scrollIntoView({ behavior: "instant" });
    }
  }, [route]);

  return { route, navigate, onReady };
}
