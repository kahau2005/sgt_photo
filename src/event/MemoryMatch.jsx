import { useEffect, useState } from "react";
import Icon from "../ui/Icon.jsx";

const BEST_KEY = "sgt-memory-best-v1";
const savedBest = () => {
  try {
    return Math.max(0, Number(localStorage.getItem(BEST_KEY)) || 0);
  } catch {
    return 0;
  }
};

const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export default function MemoryMatch({ photos, onBackToMenu }) {
  const [phase, setPhase] = useState("play"); // 'play' | 'done'
  const [cards, setCards] = useState([]);
  const [flipped, setFlipped] = useState([]); // [index1, index2]
  const [matched, setMatched] = useState(new Set()); // Set of photoId (các cặp đã khớp và biến mất)
  const [moves, setMoves] = useState(0);
  const [timer, setTimer] = useState(0);
  const [isLock, setIsLock] = useState(false);
  const [best, setBest] = useState(savedBest);
  const [newBest, setNewBest] = useState(false);
  const [finalScore, setFinalScore] = useState(0);

  // Khởi tạo bài từ danh sách ảnh
  const initGame = (customPhotos = photos) => {
    const list = customPhotos || photos;
    if (!list || list.length < 4) return;
    const count = Math.min(6, list.length);
    const chosen = shuffle(list).slice(0, count);

    // Nhân đôi tạo thành 12 thẻ bài (6 cặp)
    const deck = [];
    chosen.forEach((p) => {
      deck.push({
        uid: `${p.id}-a`,
        photoId: p.id,
        thumb: p.thumb || p.src,
        eventName: p.eventName,
      });
      deck.push({
        uid: `${p.id}-b`,
        photoId: p.id,
        thumb: p.thumb || p.src,
        eventName: p.eventName,
      });
    });

    setCards(shuffle(deck));
    setFlipped([]);
    setMatched(new Set());
    setMoves(0);
    setTimer(0);
    setIsLock(false);
    setNewBest(false);
    setFinalScore(0);
    setPhase("play");
  };

  // Tự động khởi tạo ngay khi có đủ ảnh
  useEffect(() => {
    if (photos && photos.length >= 4) {
      initGame(photos);
    }
  }, [photos]);

  // Đồng hồ đếm thời gian khi đang chơi
  useEffect(() => {
    if (phase !== "play" || cards.length === 0) return undefined;
    const interval = setInterval(() => {
      setTimer((t) => t + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [phase, cards.length]);

  // Xử lý khi người chơi lật 1 thẻ bài
  const handleCardClick = (index) => {
    if (phase !== "play" || isLock) return;
    if (flipped.includes(index)) return;
    if (matched.has(cards[index].photoId)) return;

    const nextFlipped = [...flipped, index];
    setFlipped(nextFlipped);

    if (nextFlipped.length === 2) {
      setMoves((m) => m + 1);
      const [idx1, idx2] = nextFlipped;
      const card1 = cards[idx1];
      const card2 = cards[idx2];

      if (card1.photoId === card2.photoId) {
        // KHỚP CẶP: Giữ mở thoáng chốc (350ms) rồi biến mất hoàn toàn khỏi bàn chơi
        setIsLock(true);
        setTimeout(() => {
          const nextMatched = new Set(matched);
          nextMatched.add(card1.photoId);
          setMatched(nextMatched);
          setFlipped([]);
          setIsLock(false);

          const totalPairs = cards.length / 2;
          if (nextMatched.size >= totalPairs) {
            // Khi toàn bộ cặp bài đã biến mất hết -> hiển thị kết quả chiến thắng
            setTimeout(() => {
              const score = Math.max(100, Math.round(1200 - (moves + 1) * 35 - timer * 8));
              setFinalScore(score);
              if (score > best) {
                setBest(score);
                setNewBest(true);
                try {
                  localStorage.setItem(BEST_KEY, String(score));
                } catch {}
              }
              setPhase("done");
            }, 500);
          }
        }, 350);
      } else {
        // Không khớp: khóa tạm 750ms rồi úp lại
        setIsLock(true);
        setTimeout(() => {
          setFlipped([]);
          setIsLock(false);
        }, 750);
      }
    }
  };

  // Nếu chưa có ảnh hoặc chưa tạo được thẻ
  if (!photos || photos.length < 4 || cards.length === 0) {
    return (
      <div className="canvas-game-loading">
        <div className="game-loading-spinner" />
        <h4>Đang chuẩn bị 12 thẻ bài sự kiện…</h4>
        <p>Hệ thống đang xáo trộn các khoảnh khắc đáng nhớ tại SECC</p>
      </div>
    );
  }

  const totalPairs = cards.length / 2;
  const progressPercent = Math.round((matched.size / totalPairs) * 100);

  return (
    <div className={`canvas-game-layer canvas-memory phase-${phase}`}>
      {phase === "done" ? (
        <div className="arcade-screen-result" aria-live="polite">
          <div className="result-svg-badge">
            <Icon name="sparkle" size={38} />
          </div>
          <span className="idle-sub-badge">HOÀN THÀNH TOÀN BỘ CẶP ẢNH</span>
          <h2 className="result-heading">
            {moves <= 8
              ? "Trí Nhớ Siêu Phàm!"
              : moves <= 12
                ? "Rất Xuất Sắc!"
                : "Hoàn Thành Tốt Lắm!"}
          </h2>
          {newBest ? <div className="result-new-record">KỶ LỤC MỚI ĐƯỢC THIẾT LẬP!</div> : null}

          <div className="result-stats-board">
            <div className="stat-brick">
              <span className="stat-brick-num">{timer}s</span>
              <span className="stat-brick-lbl">Thời gian</span>
            </div>
            <div className="stat-brick">
              <span className="stat-brick-num">{moves}</span>
              <span className="stat-brick-lbl">Lượt lật</span>
            </div>
            <div className="stat-brick highlight">
              <span className="stat-brick-num">{finalScore}</span>
              <span className="stat-brick-lbl">Điểm số</span>
            </div>
            <div className="stat-brick">
              <span className="stat-brick-num">{best}</span>
              <span className="stat-brick-lbl">Kỷ lục máy</span>
            </div>
          </div>

          <div className="result-actions-row">
            <button type="button" className="arcade-big-launch-btn" onClick={() => initGame()}>
              <Icon name="undo" size={18} />
              <span>CHƠI LẠI VÁN MỚI</span>
            </button>
            {onBackToMenu ? (
              <button type="button" className="arcade-sub-btn" onClick={onBackToMenu}>
                <span>Về Menu Game</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="arcade-memory-arena">
          {/* HUD trên đầu bàn cờ */}
          <div className="canvas-hud-bar">
            {onBackToMenu ? (
              <button
                type="button"
                className="btn-back-menu"
                onClick={onBackToMenu}
                title="Quay lại menu chọn game"
              >
                <Icon name="left" size={15} />
                <span>Menu chọn game</span>
              </button>
            ) : null}

            <div className="hud-cell">
              <span className="hud-lbl">TIẾN ĐỘ GHÉP</span>
              <b className="hud-val pts">
                {matched.size}/{totalPairs} cặp đã tìm thấy
              </b>
            </div>

            <div className="hud-center-title">
              <span>GHÉP ĐÚNG ĐỂ CẶP THẺ BIẾN MẤT</span>
            </div>

            <div className="hud-group-right">
              <div className="hud-cell">
                <span className="hud-lbl">LƯỢT LẬT</span>
                <b className="hud-val">{moves}</b>
              </div>
              <div className="hud-timer-badge">
                <Icon name="timer" size={15} />
                <b>{timer}s</b>
              </div>
            </div>
          </div>

          {/* Thanh đo tiến độ hoàn thành */}
          <div className="canvas-timer-bar">
            <div
              className="canvas-timer-fill"
              style={{
                width: `${progressPercent}%`,
                background: "linear-gradient(90deg, #f59e0b, #ef4444)",
              }}
            />
          </div>

          {/* Khung chứa lưới 12 thẻ bài */}
          <div className="canvas-memory-scroll">
            <div className="canvas-memory-grid">
              {cards.map((card, index) => {
                const isFlipped = flipped.includes(index);
                const isMatched = matched.has(card.photoId);
                const isOpen = isFlipped || isMatched;

                return (
                  <button
                    key={card.uid}
                    type="button"
                    className={`mem-canvas-card ${isOpen ? "is-open" : ""} ${isMatched ? "is-matched" : ""}`}
                    onClick={() => handleCardClick(index)}
                    disabled={isOpen || isLock || isMatched}
                    style={
                      isMatched
                        ? {
                            opacity: 0,
                            visibility: "hidden",
                            pointerEvents: "none",
                            transform: "scale(0.08)",
                            transition:
                              "opacity .35s ease, transform .35s ease, visibility .35s ease",
                          }
                        : undefined
                    }
                    aria-label={`Thẻ số ${index + 1}`}
                  >
                    <div className="mem-card-inner">
                      {/* Mặt úp: hoa văn Saigon Trade Gaming tươi sáng */}
                      <div className="mem-card-face mem-card-back">
                        <div className="card-pattern">
                          <span className="card-logo">SGT</span>
                          <div className="card-center-mark">
                            <Icon name="camera" size={20} />
                          </div>
                          <span className="card-sub-code">PHOTO</span>
                        </div>
                      </div>

                      {/* Mặt ngửa: ảnh thực tế sự kiện */}
                      <div className="mem-card-face mem-card-front">
                        <img src={card.thumb} alt="" loading="lazy" />
                        {card.eventName ? (
                          <span className="card-caption">{card.eventName}</span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Nút hành động nhanh dưới chân */}
          <div className="canvas-memory-footer">
            <button type="button" className="arcade-link-btn" onClick={() => initGame()}>
              <Icon name="undo" size={14} /> Xáo bài làm lại ván này
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
