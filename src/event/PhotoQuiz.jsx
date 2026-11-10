import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { jget } from "../lib/api.js";
import Icon from "../ui/Icon.jsx";
import {
  RetroCameraSticker,
  FilmStripSticker,
  PolaroidMiniSticker,
  SparkleFlashSticker,
  ApertureSticker,
  MemoriesBadgeSticker,
} from "../ui/PhotoStickers.jsx";
import MemoryMatch from "./MemoryMatch.jsx";

const LIMIT = 15;
const QUIZ_BEST_KEY = "sgt-photo-quiz-best-v1";
const MEMORY_BEST_KEY = "sgt-memory-best-v1";

const savedBest = (key) => {
  try {
    return Math.max(0, Number(localStorage.getItem(key)) || 0);
  } catch {
    return 0;
  }
};

const preload = (src) =>
  new Promise((resolve) => {
    if (!src) {
      resolve();
      return;
    }
    const image = new Image();
    image.onload = async () => {
      try {
        if (image.decode) await image.decode();
      } catch {}
      resolve();
    };
    image.onerror = () => resolve();
    image.src = src;
  });

const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

function makeQuestions(photos) {
  return shuffle(photos)
    .slice(0, Math.min(5, photos.length))
    .map((correct) => ({
      correct,
      choices: shuffle([
        correct,
        ...shuffle(photos.filter((p) => p.id !== correct.id)).slice(0, 3),
      ]),
      x: 18 + Math.floor(Math.random() * 65),
      y: 18 + Math.floor(Math.random() * 65),
      zoom: 6 + Math.random() * 2,
    }));
}

export default function PhotoQuiz({ events }) {
  const candidates = useMemo(() => events.filter((e) => e.photos > 0).slice(0, 10), [events]);
  const [pool, setPool] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  // Chế độ màn hình: 'menu' (Menu chính) | 'quiz' (Đoán ảnh zoom) | 'memory' (Lật thẻ tìm cặp)
  const [gameMode, setGameMode] = useState("menu");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const stationRef = useRef(null);

  // Trạng thái chung của Quiz
  const [phase, setPhase] = useState("idle"); // 'idle' | 'play' | 'reveal' | 'done'
  const [questions, setQuestions] = useState([]);
  const [at, setAt] = useState(0);
  const [time, setTime] = useState(LIMIT);
  const [picked, setPicked] = useState(null);
  const [score, setScore] = useState(0);
  const [right, setRight] = useState(0);
  const [quizBest, setQuizBest] = useState(() => savedBest(QUIZ_BEST_KEY));
  const [memoryBest, setMemoryBest] = useState(() => savedBest(MEMORY_BEST_KEY));
  const [newBest, setNewBest] = useState(false);

  // Toàn màn hình
  const toggleFullscreen = () => {
    const el = stationRef.current;
    if (!el) return;

    if (!document.fullscreenElement) {
      if (el.requestFullscreen) {
        el.requestFullscreen()
          .then(() => setIsFullscreen(true))
          .catch(() => setIsFullscreen(true));
      } else {
        setIsFullscreen(true);
      }
    } else {
      if (document.exitFullscreen) {
        document
          .exitFullscreen()
          .then(() => setIsFullscreen(false))
          .catch(() => setIsFullscreen(false));
      } else {
        setIsFullscreen(false);
      }
    }
  };

  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const handleKey = (e) => {
      if (e.key === "Escape" && isFullscreen) {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    document.addEventListener("webkitfullscreenchange", handleFsChange);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
      document.removeEventListener("webkitfullscreenchange", handleFsChange);
      window.removeEventListener("keydown", handleKey);
    };
  }, [isFullscreen]);

  // Nạp ảnh cho minigame
  const loadPool = async () => {
    if (pool.length >= 4) return pool;
    setLoading(true);
    setLoadError("");
    try {
      const results = await Promise.allSettled(
        candidates.map((e) => jget("/api/su-kien/" + encodeURIComponent(e.id))),
      );
      const loaded = results.flatMap((r) =>
        r.status === "fulfilled"
          ? r.value.photos
              .filter((p) => p.type !== "video" && (p.thumb || p.src))
              .map((p) => ({
                ...p,
                eventName: r.value.event.name,
                eventId: r.value.event.id,
              }))
          : [],
      );
      if (loaded.length < 4) throw new Error("Chưa có đủ ảnh sự kiện để bắt đầu.");
      setPool(loaded);
      return loaded;
    } catch (error) {
      setLoadError(error.message || "Chưa tải được ảnh cho minigame.");
      throw error;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (candidates.length && pool.length < 4) {
      loadPool().catch(() => {});
    }
    setQuizBest(savedBest(QUIZ_BEST_KEY));
    setMemoryBest(savedBest(MEMORY_BEST_KEY));
  }, [candidates]);

  // Bắt đầu game Đoán ảnh
  const beginQuiz = async (loadedPhotos) => {
    const nextQuestions = makeQuestions(loadedPhotos);
    setLoading(true);
    const sources = new Set(
      nextQuestions.flatMap((question) => [
        question.correct.src || question.correct.thumb,
        ...question.choices.map((photo) => photo.thumb || photo.src),
      ]),
    );
    await Promise.all([...sources].map(preload));
    setQuestions(nextQuestions);
    setAt(0);
    setTime(LIMIT);
    setPicked(null);
    setScore(0);
    setRight(0);
    setNewBest(false);
    setPhase("play");
    setLoading(false);
  };

  const startQuiz = async () => {
    try {
      setLoading(true);
      const photos = pool.length >= 4 ? pool : await loadPool();
      await beginQuiz(photos);
    } catch (err) {
      setLoadError(err.message || "Chưa tải được ảnh cho minigame.");
      setLoading(false);
    }
  };

  const selectGame = async (mode) => {
    setGameMode(mode);
    setLoadError("");
    if (mode === "quiz") {
      await startQuiz();
    } else if (mode === "memory") {
      if (pool.length < 4) {
        try {
          await loadPool();
        } catch {}
      }
    }
  };

  // Chọn đáp án
  const q = questions[at];
  const chooseQuiz = (chosenId) => {
    if (phase !== "play" || !q) return;
    setPicked(chosenId);
    if (chosenId === q.correct.id) {
      setScore((s) => s + time * 20);
      setRight((n) => n + 1);
    }
    setPhase("reveal");
  };

  // Đếm ngược thời gian
  useEffect(() => {
    if (phase !== "play" || gameMode !== "quiz") return undefined;
    const timer = setInterval(
      () =>
        setTime((t) => {
          if (t <= 1) {
            setPicked("");
            setPhase("reveal");
            return 0;
          }
          return t - 1;
        }),
      1000,
    );
    return () => clearInterval(timer);
  }, [phase, at, gameMode]);

  const nextQuiz = () => {
    if (at + 1 >= questions.length) {
      if (score > quizBest) {
        setQuizBest(score);
        setNewBest(true);
        try {
          localStorage.setItem(QUIZ_BEST_KEY, String(score));
        } catch {}
      }
      setPhase("done");
    } else {
      setAt((n) => n + 1);
      setTime(LIMIT);
      setPicked(null);
      setPhase("play");
    }
  };

  const resetActiveGame = () => {
    if (gameMode === "quiz") startQuiz();
  };

  const quizMessage =
    right === questions.length
      ? "Khả năng quan sát cực kỳ chuẩn xác!"
      : right >= 3
        ? "Bạn nhận diện sự kiện rất tốt!"
        : "Cùng quan sát kỹ hơn ở lượt tiếp theo nhé!";

  // Toàn bộ cỗ máy Arcade Console Tươi Sáng
  const stationContent = (
    <div ref={stationRef} className={`arcade-cabinet ${isFullscreen ? "is-fullscreen" : ""}`}>
      {/* 1. BẢNG HIỆU MARQUEE SÁNG TƯƠI ĐỈNH MÁY */}
      <div className="cabinet-marquee">
        {/* Góc trái: Trạng thái người chơi & Thẻ xèng */}
        <div className="marquee-left">
          <div className="marquee-player-pill">
            <span className="arcade-led-live" />
            <span className="player-tag">PLAYER 1</span>
          </div>
          <span className="arcade-coin-pill">SECC EDITION</span>
        </div>

        {/* Giữa: Biển hiệu Saigon Trade Arcade tươi sáng */}
        <div className="marquee-center">
          <div className="marquee-neon-sign">
            <Icon name="sparkle" size={14} className="neon-sparkle" />
            <span className="neon-text">SAIGON TRADE ARCADE</span>
            <Icon name="sparkle" size={14} className="neon-sparkle" />
          </div>
          <div className="marquee-sub-glow">PHOTO INTERACTIVE CENTER</div>
        </div>

        {/* Góc phải: Điểm cao Kỷ lục & Nút Toàn màn hình */}
        <div className="marquee-right">
          <div className="marquee-hiscore-box">
            <span className="hiscore-lbl">
              <Icon name="zap" size={12} /> KỶ LỤC
            </span>
            <span className="hiscore-val">{gameMode === "memory" ? memoryBest : quizBest}</span>
          </div>
          <button
            type="button"
            className={`arcade-max-btn ${isFullscreen ? "active" : ""}`}
            onClick={toggleFullscreen}
            title={isFullscreen ? "Thu nhỏ lại (Esc)" : "Toàn màn hình"}
            aria-label="Toàn màn hình"
          >
            <Icon name="fit" size={15} />
            <span>{isFullscreen ? "THU NHỎ" : "MAX"}</span>
          </button>
        </div>
      </div>

      {/* 2. MÀN HÌNH CHÍNH TƯƠI SÁNG (Bright Crisp Display Screen) */}
      <div className="cabinet-screen-housing">
        {/* 4 Góc ngắm Reticle đỏ tươi */}
        <div className="arcade-reticle reticle-tl" aria-hidden="true" />
        <div className="arcade-reticle reticle-tr" aria-hidden="true" />
        <div className="arcade-reticle reticle-bl" aria-hidden="true" />
        <div className="arcade-reticle reticle-br" aria-hidden="true" />

        {/* Trạng thái đang tải ảnh */}
        {loading && (
          <div className="canvas-game-loading">
            <div className="game-loading-spinner" />
            <h4>Đang chuẩn bị dữ liệu ảnh SECC…</h4>
            <p>Hệ thống đang nạp các bức ảnh sắc nét cho thử thách</p>
          </div>
        )}

        {/* A. MÀN HÌNH CHỌN GAME TƯƠI SÁNG THEO PHONG CÁCH THẺ TRẮNG THANH LỊCH (CHUẨN IMAGE 2) */}
        {!loading && gameMode === "menu" && (
          <div className="arcade-cartridge-select">
            <div className="cartridge-header">
              <div className="arcade-insert-badge">THỬ THÁCH TƯƠNG TÁC KHO ẢNH</div>
              <h3 className="cartridge-main-title">CHỌN TRÒ CHƠI BẮT ĐẦU</h3>
              <p className="cartridge-sub-title">
                Chọn 1 trong 2 thử thách dưới đây để thử tài cùng kho ảnh sự kiện SECC
              </p>
            </div>

            <div className="pq-cards-list">
              {/* Thẻ Game 1: Đoán Ảnh Từ Mảnh Ghép (Form Chuẩn Image 2) */}
              <div
                className="pq-intro-card"
                onClick={() => selectGame("quiz")}
                tabIndex={0}
                role="button"
                aria-label="Chơi game Đoán ảnh từ mảnh ghép"
              >
                <div className="pq-mark">
                  <Icon name="camera" size={28} />
                </div>
                <div className="pq-intro-body">
                  <p className="eyebrow dark">— MINIGAME · KHOẢNG 1 PHÚT</p>
                  <h2>Đoán ảnh từ mảnh ghép</h2>
                  <p>
                    Ảnh bắt đầu thật gần rồi từ từ thu nhỏ. Nhận ra càng sớm, điểm của bạn càng cao.
                  </p>
                  {quizBest > 0 ? (
                    <small className="pq-best">
                      <Icon name="zap" size={13} /> Kỷ lục: <b>{quizBest} điểm</b>
                    </small>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-shine"
                  onClick={(e) => {
                    e.stopPropagation();
                    selectGame("quiz");
                  }}
                >
                  <Icon name="play" size={16} /> Chơi ngay
                </button>
              </div>

              {/* Thẻ Game 2: Lật Thẻ Tìm Cặp Ảnh (Form Chuẩn Image 2) */}
              <div
                className="pq-intro-card"
                onClick={() => selectGame("memory")}
                tabIndex={0}
                role="button"
                aria-label="Chơi game Lật thẻ tìm cặp ảnh"
              >
                <div className="pq-mark pq-mark-memory">
                  <Icon name="frame" size={28} />
                </div>
                <div className="pq-intro-body">
                  <p className="eyebrow dark">— MINIGAME · KHOẢNG 1 PHÚT</p>
                  <h2>Lật thẻ tìm cặp ảnh</h2>
                  <p>
                    Lật các cặp ảnh sự kiện giống nhau để làm biến mất toàn bộ bàn chơi. Càng nhanh
                    điểm càng cao.
                  </p>
                  {memoryBest > 0 ? (
                    <small className="pq-best">
                      <Icon name="zap" size={13} /> Kỷ lục: <b>{memoryBest} điểm</b>
                    </small>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-shine"
                  onClick={(e) => {
                    e.stopPropagation();
                    selectGame("memory");
                  }}
                >
                  <Icon name="play" size={16} /> Chơi ngay
                </button>
              </div>
            </div>
          </div>
        )}

        {/* B. MÀN HÌNH BÀN CHƠI GAME 2: LẬT THẺ TÌM CẶP ẢNH */}
        {!loading && gameMode === "memory" && (
          <MemoryMatch photos={pool} onBackToMenu={() => setGameMode("menu")} />
        )}

        {/* C. MÀN HÌNH BÀN CHƠI GAME 1: ĐOÁN ẢNH TỪ MẢNH GHÉP */}
        {!loading && gameMode === "quiz" && (
          <div className={`canvas-game-layer canvas-quiz phase-${phase}`}>
            {phase === "done" ? (
              <div className="arcade-screen-result" aria-live="polite">
                <div className="result-svg-badge">
                  <Icon name="sparkle" size={40} />
                </div>
                <span className="idle-sub-badge">HOÀN THÀNH LƯỢT CHƠI</span>
                <h2 className="result-heading">{quizMessage}</h2>
                {newBest ? (
                  <div className="result-new-record">KỶ LỤC MỚI ĐƯỢC THIẾT LẬP!</div>
                ) : null}

                <div className="result-stats-board">
                  <div className="stat-brick">
                    <span className="stat-brick-num">
                      {right}/{questions.length}
                    </span>
                    <span className="stat-brick-lbl">Câu đúng</span>
                  </div>
                  <div className="stat-brick highlight">
                    <span className="stat-brick-num">{score}</span>
                    <span className="stat-brick-lbl">Điểm đạt được</span>
                  </div>
                  <div className="stat-brick">
                    <span className="stat-brick-num">{quizBest}</span>
                    <span className="stat-brick-lbl">Điểm kỷ lục</span>
                  </div>
                </div>

                <div className="result-actions-row">
                  <button type="button" className="arcade-big-launch-btn" onClick={startQuiz}>
                    <Icon name="undo" size={18} />
                    <span>CHƠI LẠI VÁN MỚI</span>
                  </button>
                  <button
                    type="button"
                    className="arcade-sub-btn"
                    onClick={() => setGameMode("menu")}
                  >
                    <span>Về Menu Game</span>
                  </button>
                </div>
              </div>
            ) : q ? (
              <div className="arcade-quiz-arena">
                {/* HUD Arcade phía trên */}
                <div className="canvas-hud-bar">
                  <button
                    type="button"
                    className="btn-back-menu"
                    onClick={() => setGameMode("menu")}
                    title="Quay lại menu chọn game"
                  >
                    <Icon name="left" size={15} />
                    <span>Menu chọn game</span>
                  </button>

                  <div className="hud-cell">
                    <span className="hud-lbl">CÂU HỎI</span>
                    <b className="hud-val">
                      {at + 1}/{questions.length}
                    </b>
                  </div>

                  <div className="hud-center-title">
                    <span>ĐÂY LÀ ẢNH CỦA SỰ KIỆN NÀO?</span>
                  </div>

                  <div className="hud-group-right">
                    <div className="hud-cell">
                      <span className="hud-lbl">ĐIỂM</span>
                      <b className="hud-val pts">+{time * 20}</b>
                    </div>
                    <div className={`hud-timer-badge ${time <= 5 ? "critical" : ""}`}>
                      <Icon name="timer" size={15} />
                      <b>{time}s</b>
                    </div>
                  </div>
                </div>

                {/* Thanh thời gian chạy */}
                <div className="canvas-timer-bar">
                  <div
                    className={`canvas-timer-fill ${time <= 5 ? "critical" : ""}`}
                    style={{ width: `${(time / LIMIT) * 100}%` }}
                  />
                </div>

                {/* Khung ảnh Zoom */}
                <div className={`canvas-zoom-viewport ${phase === "reveal" ? "is-reveal" : ""}`}>
                  <img
                    key={q.correct.id + "-" + at}
                    src={q.correct.src || q.correct.thumb}
                    alt={phase === "reveal" ? "Đáp án ảnh đầy đủ" : "Chi tiết ảnh đang phóng to"}
                    style={
                      phase === "reveal"
                        ? undefined
                        : {
                            transform: `scale(${1 + (q.zoom - 1) * (time / LIMIT)})`,
                            transformOrigin: `${q.x}% ${q.y}%`,
                          }
                    }
                  />
                  <div className="canvas-zoom-indicator">
                    {phase === "play" ? (
                      <>
                        <span className="reticle-dot" />
                        <span>Ống kính đang zoom-out tự động ({time}s)</span>
                      </>
                    ) : (
                      <span className="answer-tag">
                        <Icon name="check" size={15} />
                        {q.correct.eventName || "Đáp án chính xác"}
                      </span>
                    )}
                  </div>
                </div>

                {/* 4 Đáp án lựa chọn kiểu phím A B C D */}
                <div className="canvas-choices-grid" role="group" aria-label="Chọn ảnh gốc">
                  {q.choices.map((p, i) => {
                    const letters = ["A", "B", "C", "D"];
                    const correct = p.id === q.correct.id;
                    const selected = picked === p.id;
                    const state =
                      phase === "reveal"
                        ? correct
                          ? " correct"
                          : selected
                            ? " wrong"
                            : " dim"
                        : "";
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`canvas-choice-card ${state}`}
                        disabled={phase === "reveal"}
                        onClick={() => chooseQuiz(p.id)}
                        aria-label={`Đáp án ${letters[i]}`}
                      >
                        <img src={p.thumb || p.src} alt="" />
                        <span className="choice-number">{letters[i]}</span>
                        {phase === "reveal" && correct ? (
                          <span className="choice-correct-mark">
                            <Icon name="check" size={16} />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Chân hiển thị kết quả */}
                {phase === "reveal" ? (
                  <div className="canvas-reveal-footer" aria-live="polite">
                    <div className="reveal-status-msg">
                      {picked === q.correct.id ? (
                        <span className="msg-win">
                          <Icon name="check" size={16} /> Chính xác tuyệt đối!
                        </span>
                      ) : picked === "" ? (
                        <span className="msg-timeout">
                          <Icon name="timer" size={16} /> Hết thời gian!
                        </span>
                      ) : (
                        <span className="msg-fail">
                          <Icon name="alert" size={16} /> Chưa chính xác!
                        </span>
                      )}
                    </div>
                    <button type="button" className="arcade-next-btn" onClick={nextQuiz}>
                      <span>{at + 1 === questions.length ? "XEM KẾT QUẢ" : "CÂU TIẾP THEO"}</span>
                      <Icon name="right" size={16} />
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="canvas-game-loading">
                <div className="game-loading-spinner" />
                <h4>Đang chuẩn bị câu hỏi…</h4>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4. BÀN ĐIỀU KHIỂN ĐÁY MÁY TƯƠI SÁNG (Gamepad & Hints) */}
      <div className="cabinet-bottom-deck">
        <div className="deck-dpad-group">
          <div className="dpad-cross" aria-hidden="true">
            <span className="dpad-stem-v" />
            <span className="dpad-stem-h" />
            <span className="dpad-core" />
          </div>
          <div className="dpad-brand">
            <span className="dpad-brand-title">SAIGON TRADE GAMING SYSTEM</span>
            <span className="dpad-brand-sub">SECC EDITION 2026</span>
          </div>
        </div>

        <div className="deck-hint-group">
          <Icon name="pin" size={15} />
          <span className="deck-hint-text">DÙNG CHUỘT HOẶC CHẠM MÀN HÌNH ĐỂ THAO TÁC</span>
        </div>

        <div className="deck-buttons-group" aria-hidden="true">
          <span className="gamepad-btn btn-x">X</span>
          <span className="gamepad-btn btn-y">Y</span>
          <span className="gamepad-btn btn-a">A</span>
          <span className="gamepad-btn btn-b">B</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="arcade-hub-section" aria-labelledby="arcade-title">
      {/* Các sticker SVG tươi tắn trang trí xung quanh khung máy */}
      <div className="arcade-deco-stickers" aria-hidden="true">
        <RetroCameraSticker className="game-deco-sticker sticker-cam" />
        <PolaroidMiniSticker className="game-deco-sticker sticker-pol" />
        <SparkleFlashSticker className="game-deco-sticker sticker-spk1" />
        <SparkleFlashSticker className="game-deco-sticker sticker-spk2" />
        <ApertureSticker className="game-deco-sticker sticker-aperture" />
        <MemoriesBadgeSticker className="game-deco-sticker sticker-badge" />
        <FilmStripSticker className="game-deco-sticker sticker-film" />
      </div>

      <div className="arcade-section-header">
        <div className="arcade-badge">
          <span className="arcade-pulse-dot" />
          <span>SAIGON TRADE ARCADE · GÓC GIẢI TRÍ NỘI BỘ</span>
        </div>
        <h2 id="arcade-title">Thử Thách Tinh Mắt & Trí Nhớ Ảnh</h2>
        <p>Phòng máy minigame tương tác kết nối cùng toàn bộ kho ảnh sự kiện SECC.</p>
      </div>

      {isFullscreen && !document.fullscreenElement
        ? createPortal(stationContent, document.body)
        : stationContent}
    </div>
  );
}
