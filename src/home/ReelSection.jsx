import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from "react";
import { jget, jpost, jdel } from "../lib/api.js";
import { useAuth } from "../lib/auth.js";
import { openLogin } from "../ui/Chrome.jsx";
import Icon from "../ui/Icon.jsx";
import ReelCard from "./ReelCard.jsx";

const CreateReelModal = lazy(() => import("./CreateReelModal.jsx"));

export default function ReelSection({
  say,
  createReelPhoto,
  onClearCreateReelPhoto,
}) {
  const { user } = useAuth();
  const [reels, setReels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flyOut, setFlyOut] = useState(null); // 'left' | 'right' | null
  const [modalOpen, setModalOpen] = useState(false);
  const [activeCommentReel, setActiveCommentReel] = useState(null);
  const [commentText, setCommentText] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);

  // Chỉ cho phép phát video khi mục Reel thực sự lọt vào tầm nhìn màn hình
  const sectionRef = useRef(null);
  const [isSectionVisible, setIsSectionVisible] = useState(false);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || !("IntersectionObserver" in window)) {
      setIsSectionVisible(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        setIsSectionVisible(entry.isIntersecting);
      },
      { threshold: 0.1 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Nạp danh sách bài viết Reel
  const loadReels = useCallback(() => {
    setLoading(true);
    jget("/api/reels")
      .then((res) => {
        setReels(res.reels || []);
      })
      .catch((err) => {
        console.warn("Lỗi tải danh sách Reel:", err);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    loadReels();
  }, [loadReels, user]);

  // Chủ động tải trước ảnh thumbnail của 2 bài viết đầu tiên ngay khi có danh sách Reel
  useEffect(() => {
    if (!reels.length) return;
    for (let i = 0; i < Math.min(2, reels.length); i++) {
      const p = reels[i]?.photos?.[0];
      const url = p?.thumb || p?.poster || p?.src;
      if (url) {
        const img = new Image();
        img.src = url;
      }
    }
  }, [reels]);

  // Khi người dùng chuyển bài (currentIndex đổi), tải trước bài kế tiếp vào bộ nhớ đệm
  useEffect(() => {
    if (!reels.length) return;
    const nextIdx = (currentIndex + 1) % reels.length;
    const p = reels[nextIdx]?.photos?.[0];
    const url = p?.thumb || p?.poster || p?.src;
    if (url) {
      const img = new Image();
      img.src = url;
    }
  }, [reels, currentIndex]);

  // Khóa cuộn trang khi bảng bình luận đang mở
  useEffect(() => {
    if (activeCommentReel) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = prev;
      };
    }
  }, [activeCommentReel]);

  // Nếu có ảnh chụp từ photo booth chuyển sang -> tự động mở modal tạo Reel
  useEffect(() => {
    if (createReelPhoto) {
      setModalOpen(true);
      const el = document.getElementById("reel");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }, [createReelPhoto]);

  // Điều khiển chuyển bài tiếp theo (Next card)
  const handleNext = useCallback(
    (direction = "left") => {
      if (!reels.length || flyOut) return;
      setFlyOut(direction);
      setTimeout(() => {
        setCurrentIndex((prev) => (prev + 1) % reels.length);
        setFlyOut(null);
      }, 320);
    },
    [reels.length, flyOut],
  );

  // Điều khiển quay lại bài trước (Prev card - chỉ trên máy tính)
  const handlePrev = useCallback(() => {
    if (!reels.length || flyOut) return;
    setCurrentIndex((prev) => (prev - 1 + reels.length) % reels.length);
  }, [reels.length, flyOut]);

  // Hỗ trợ phím mũi tên trên bàn phím máy tính
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Không bắt phím khi đang nhập bình luận hoặc modal đang mở
      if (modalOpen || activeCommentReel || e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") {
        return;
      }
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        handleNext("left");
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        handlePrev();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleNext, handlePrev, modalOpen, activeCommentReel]);

  // Thả tim bài viết
  const handleToggleLike = async (reelId) => {
    setReels((prev) =>
      prev.map((r) => {
        if (r.id !== reelId) return r;
        const nowLiked = !r.isLiked;
        return {
          ...r,
          isLiked: nowLiked,
          likeCount: Math.max(0, (r.likeCount || 0) + (nowLiked ? 1 : -1)),
        };
      }),
    );
    try {
      const res = await jpost(`/api/reels/${reelId}/like`, {});
      setReels((prev) =>
        prev.map((r) =>
          r.id === reelId
            ? { ...r, isLiked: res.isLiked, likeCount: res.likeCount }
            : r,
        ),
      );
    } catch (err) {
      say?.(err.message || "Không thể thích bài viết.");
      loadReels();
    }
  };

  // Gửi bình luận mới
  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!commentText.trim() || submittingComment || !activeCommentReel) return;
    if (!user) {
      say?.("Vui lòng đăng nhập Odoo để bình luận.");
      openLogin();
      return;
    }
    setSubmittingComment(true);
    const reelId = activeCommentReel.id;
    try {
      const res = await jpost(`/api/reels/${reelId}/comments`, {
        text: commentText.trim(),
      });
      setReels((prev) =>
        prev.map((r) => {
          if (r.id !== reelId) return r;
          return {
            ...r,
            comments: res.comments,
            commentCount: res.comments.length,
          };
        }),
      );
      setActiveCommentReel((cur) =>
        cur && cur.id === reelId
          ? { ...cur, comments: res.comments, commentCount: res.comments.length }
          : cur,
      );
      setCommentText("");
      say?.("Đã gửi bình luận!");
    } catch (err) {
      say?.(err.message || "Không thể gửi bình luận.");
    } finally {
      setSubmittingComment(false);
    }
  };

  // Xoá bài viết (chỉ owner hoặc admin)
  const handleDeleteReel = async (reelId) => {
    try {
      await jdel(`/api/reels/${reelId}`);
      setReels((prev) => prev.filter((r) => r.id !== reelId));
      if (currentIndex >= reels.length - 1) {
        setCurrentIndex(0);
      }
      say?.("Đã xoá bài viết Reel.");
    } catch (err) {
      say?.(err.message || "Không thể xoá bài viết.");
    }
  };

  // Mở modal tạo Reel (kiểm tra đăng nhập)
  const handleOpenCreate = () => {
    if (!user) {
      say?.("Vui lòng đăng nhập Odoo để tạo bài viết Reel.");
      openLogin();
      return;
    }
    setModalOpen(true);
  };

  const handleCloseModal = () => {
    setModalOpen(false);
    if (onClearCreateReelPhoto) onClearCreateReelPhoto();
  };

  const handleReelCreated = (newReel) => {
    setReels((prev) => [newReel, ...prev]);
    setCurrentIndex(0);
  };

  // Lấy danh sách 5 bài viết xếp chồng (Tinder Stack of 5 cards)
  const stackCards = useMemo(() => {
    if (!reels.length) return [];
    const count = Math.min(5, reels.length);
    const result = [];
    for (let i = 0; i < count; i++) {
      const idx = (currentIndex + i) % reels.length;
      result.push({ reel: reels[idx], layer: i });
    }
    return result;
  }, [reels, currentIndex]);

  const activeReel = reels[currentIndex] || null;

  return (
    <section className="section reel-sec" id="reel" ref={sectionRef}>
      <div className="wrap">
        {/* Header mục Reel */}
        <div className="reel-head">
          <div className="reel-head-text">
            <p className="eyebrow dark rv">Khoảnh khắc & Thước phim</p>
            <h2 className="rv-f">Bảng tin Reel Saigon Trade</h2>
            <p className="sec-sub rv" style={{ "--i": 2 }}>
              Lướt xem khoảnh khắc các sự kiện SECC theo phong cách thẻ bài hiện đại.
              Vuốt hoặc dùng phím điều hướng để khám phá!
            </p>
          </div>

          <div className="reel-head-acts rv" style={{ "--i": 3 }}>
            <button
              type="button"
              className="btn btn-primary btn-shine"
              onClick={handleOpenCreate}
            >
              <Icon name="plus" size={17} />
              Đăng Reel mới
            </button>
          </div>
        </div>

        {/* Banner nhắc đăng nhập nếu chưa đăng nhập */}
        {!user ? (
          <div className="reel-guest-banner rv" style={{ "--i": 3 }}>
            <div className="reel-guest-info">
              <span className="reel-guest-icon">
                <Icon name="lock" size={18} />
              </span>
              <span>
                Đăng nhập bằng tài khoản Odoo của Saigon Trade để thả tim, bình luận và đăng bài viết Reel của bạn!
              </span>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={openLogin}
            >
              Đăng nhập ngay
            </button>
          </div>
        ) : null}

        {/* VÙNG CHỨA TINDER CARD STACK */}
        <div className="tinder-container">
          {loading ? (
            <div className="reel-empty">
              <p>Đang tải bảng tin Reel...</p>
            </div>
          ) : reels.length === 0 ? (
            <div className="reel-empty">
              <span className="reel-empty-ic">
                <Icon name="reel" size={28} />
              </span>
              <h3>Chưa có bài viết Reel nào</h3>
              <p style={{ color: "var(--ink-2)", margin: "8px 0 20px" }}>
                Hãy là người đầu tiên chia sẻ khoảnh khắc sự kiện cùng đồng đội!
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleOpenCreate}
              >
                <Icon name="plus" size={16} />
                Đăng bài viết đầu tiên
              </button>
            </div>
          ) : (
            <>
              {/* Nút mũi tên lớn 2 bên (CHỈ HIỆN TRÊN MÁY TÍNH - TỰ ĐỘNG ẨN TRÊN ĐIỆN THOẠI) */}
              <button
                type="button"
                className="tinder-desktop-nav-btn prev"
                aria-label="Bài viết trước (Phím ←)"
                title="Bài viết trước (Phím ←)"
                onClick={handlePrev}
              >
                <Icon name="prev" size={22} />
              </button>

              <button
                type="button"
                className="tinder-desktop-nav-btn next"
                aria-label="Bài viết tiếp theo (Phím →)"
                title="Bài viết tiếp theo (Phím →)"
                onClick={() => handleNext("left")}
              >
                <Icon name="next" size={22} />
              </button>

              {/* STACK 5 THẺ BÀI XẾP ĐÈ LÊN NHAU */}
              <div className="tinder-stack-wrap">
                {stackCards
                  .slice()
                  .reverse()
                  .map(({ reel, layer }) => (
                    <ReelCard
                      key={reel.id}
                      reel={reel}
                      layer={layer}
                      flyOut={layer === 0 ? flyOut : null}
                      user={user}
                      onLike={handleToggleLike}
                      onOpenComments={(r) => setActiveCommentReel(r)}
                      onDelete={handleDeleteReel}
                      onSwipe={handleNext}
                      say={say}
                      isVisible={isSectionVisible}
                    />
                  ))}
              </div>

              {/* THANH ĐIỀU KHIỂN BÊN DƯỚI THẺ BÀI TRÊN MÁY TÍNH (Ẩn nút chuyển trên điện thoại) */}
              <div className="tinder-desktop-bar">
                <button
                  type="button"
                  className="tinder-action-circle pass-btn"
                  title="Bài trước"
                  aria-label="Bài trước"
                  onClick={handlePrev}
                >
                  <Icon name="prev" size={20} />
                </button>

                <button
                  type="button"
                  className={`tinder-action-circle heart-btn ${activeReel?.isLiked ? "liked" : ""}`}
                  title={activeReel?.isLiked ? "Bỏ thích" : "Thả tim"}
                  aria-label="Thả tim"
                  onClick={() => {
                    if (activeReel) handleToggleLike(activeReel.id);
                  }}
                >
                  <Icon name={activeReel?.isLiked ? "heartFill" : "heart"} size={26} />
                </button>

                <button
                  type="button"
                  className="tinder-action-circle"
                  title="Bình luận"
                  aria-label="Bình luận"
                  onClick={() => {
                    if (activeReel) setActiveCommentReel(activeReel);
                  }}
                >
                  <Icon name="message" size={22} />
                </button>

                <button
                  type="button"
                  className="tinder-action-circle next-btn"
                  title="Bài tiếp theo"
                  aria-label="Bài tiếp theo"
                  onClick={() => handleNext("left")}
                >
                  <Icon name="next" size={20} />
                </button>
              </div>

              {/* DÒNG HƯỚNG DẪN VUỐT TRÊN ĐIỆN THOẠI (Chỉ hiện trên mobile) */}
              <div className="tinder-mobile-hint">
                <Icon name="flip" size={15} />
                <span>Vuốt sang trái / phải để chuyển bài</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* BẢNG BÌNH LUẬN TRƯỢT LÊN (Comment Sheet) */}
      {activeCommentReel ? (
        <div
          className="tinder-comment-overlay"
          onClick={() => setActiveCommentReel(null)}
          onTouchMove={(e) => e.stopPropagation()}
        >
          <div
            className="tinder-comment-sheet"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
          >
            <div className="tinder-comment-hd">
              <h3>
                <Icon name="message" size={18} />
                Bình luận ({activeCommentReel.comments?.length || 0})
              </h3>
              <button
                type="button"
                className="icon-btn"
                aria-label="Đóng"
                onClick={() => setActiveCommentReel(null)}
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            <div className="tinder-comment-body">
              {!activeCommentReel.comments?.length ? (
                <div className="tinder-comment-empty">
                  Chưa có bình luận nào. Hãy là người đầu tiên để lại lời nhắn!
                </div>
              ) : (
                activeCommentReel.comments.map((c) => (
                  <div key={c.id} className="tinder-comment-item">
                    <span className="tinder-comment-author">
                      {c.author?.name || "Thành viên"}:
                    </span>
                    <div>
                      <span className="tinder-comment-text">{c.text}</span>
                      <div className="tinder-comment-time">
                        {new Date(c.createdAt).toLocaleTimeString("vi-VN", {
                          hour: "2-digit",
                          minute: "2-digit",
                          day: "2-digit",
                          month: "2-digit",
                        })}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="tinder-comment-ft">
              <form className="tinder-comment-form" onSubmit={handleAddComment}>
                <input
                  type="text"
                  className="tinder-comment-input"
                  placeholder={user ? "Viết bình luận..." : "Đăng nhập để bình luận..."}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  onFocus={() => {
                    if (!user) {
                      say?.("Vui lòng đăng nhập Odoo để bình luận.");
                      openLogin();
                    }
                  }}
                />
                <button
                  type="submit"
                  className="tinder-comment-send"
                  disabled={!commentText.trim() || submittingComment}
                  aria-label="Gửi bình luận"
                >
                  <Icon name="send" size={16} />
                </button>
              </form>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal Tạo bài viết Reel */}
      {modalOpen ? (
        <Suspense fallback={null}>
          <CreateReelModal
            open={modalOpen}
            onClose={handleCloseModal}
            onCreated={handleReelCreated}
            initialPhoto={createReelPhoto}
            say={say}
          />
        </Suspense>
      ) : null}
    </section>
  );
}
