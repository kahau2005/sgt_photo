import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { jget } from "./lib/api.js";
import { liveEvent } from "./lib/countdown.js";
import { setParam } from "./lib/env.js";
import { albumId, useNavigation } from "./lib/navigation.js";
import Effects from "./ui/Effects.jsx";
import { Toast, useToast } from "./ui/Toast.jsx";

const HomePage = lazy(() => import("./home/HomePage.jsx"));
const EventPage = lazy(() => import("./event/EventPage.jsx"));
const Booth = lazy(() => import("./booth/Booth.jsx"));
const CreateReelModal = lazy(() => import("./home/CreateReelModal.jsx"));
const homeTitle = document.title;
const emptyEvents = [];

export default function App() {
  const [toast, say] = useToast();
  const [events, setEvents] = useState(null);
  const [failed, setFailed] = useState(false);
  const [booth, setBooth] = useState(null);
  const [reelPhoto, setReelPhoto] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const request = useRef(0);
  const boothSequence = useRef(0);

  const closeBooth = useCallback(() => setBooth(null), []);
  const closeReel = useCallback(() => setReelPhoto(null), []);
  const closeOverlays = useCallback(() => {
    closeBooth();
    closeReel();
  }, [closeBooth, closeReel]);
  const { route, navigate, onReady } = useNavigation(closeOverlays);
  const id = albumId(route.pathname);

  const load = useCallback(() => {
    const sequence = ++request.current;
    return jget("/api/su-kien").then(
      (result) => {
        if (sequence !== request.current) return;
        setEvents(result.events);
        setFailed(false);
      },
      () => {
        if (sequence === request.current) setFailed(true);
      },
    );
  }, []);
  const live = events ? liveEvent(events) : null;

  const openBooth = useCallback((mode, eventId = "", event = null) => {
    setBooth({ mode, eventId, event, seq: ++boothSequence.current });
  }, []);
  useEffect(() => {
    document.title = id ? "Album sự kiện · Saigon Trade" : homeTitle;
  }, [id]);
  useEffect(() => {
    if (id) return;
    const params = new URLSearchParams(location.search);
    if (params.get("chup") !== "1") return;
    setParam("chup", null);
    setParam("su-kien", null);
    openBooth("camera", params.get("su-kien") || "");
  }, [id, route, openBooth]);
  const boothOpen = !!booth;
  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle("booth-open", boothOpen);
    if (boothOpen) {
      document.querySelectorAll(".app-bg video").forEach((v) => {
        try {
          if (!v.paused) v.pause();
        } catch {}
      });
    }
    return () => html.classList.remove("booth-open");
  }, [boothOpen]);
  useEffect(() => {
    if (id && boothOpen) load();
  }, [id, boothOpen, load]);

  const currentEvent = booth?.event;
  const boothEvents = useMemo(() => {
    const list = events || emptyEvents;
    return currentEvent && !list.some((event) => event.id === currentEvent.id)
      ? [currentEvent, ...list]
      : list;
  }, [events, currentEvent]);

  function onShared(eventId) {
    load();
    if (eventId === albumId(location.pathname)) setRefresh((value) => value + 1);
  }

  function onPostReel(photo) {
    closeBooth();
    setReelPhoto(photo);
  }

  return (
    <>
      <div className="app-bg" aria-hidden={boothOpen || undefined}>
        <Effects />
        <Suspense fallback={null}>
          {id ? (
            <EventPage
              key={route.pathname + route.search}
              id={id}
              search={route.search}
              onReady={onReady}
              openBooth={openBooth}
              refresh={refresh}
              navigate={navigate}
              say={say}
            />
          ) : (
            <HomePage
              events={events}
              failed={failed}
              live={live}
              load={load}
              onReady={onReady}
              openBooth={openBooth}
              say={say}
              createReelPhoto={reelPhoto}
              onClearCreateReelPhoto={closeReel}
            />
          )}
        </Suspense>
      </div>
      {booth ? (
        <Suspense fallback={null}>
          <Booth
            open
            mode={booth.mode}
            seq={booth.seq}
            title={currentEvent?.name || live?.name || ""}
            onClose={closeBooth}
            say={say}
            events={boothEvents}
            live={live}
            initialEventId={booth.eventId}
            onShared={onShared}
            onPostReel={onPostReel}
          />
        </Suspense>
      ) : null}
      {id && reelPhoto ? (
        <Suspense fallback={null}>
          <CreateReelModal open initialPhoto={reelPhoto} onClose={closeReel} say={say} />
        </Suspense>
      ) : null}
      <Toast st={toast} />
    </>
  );
}
