import { useState, useRef, useCallback, useEffect } from "react";
import Icon from "../ui/Icon.jsx";
import { openLogin } from "../ui/Chrome.jsx";

/** Định dạng thời gian tương đối: vừa xong, 5 phút trước, 2 giờ trước, v.v. */
function formatTime(isoStr) {
  if (!isoStr) return "";
  try {
    const d = new Date(isoStr);
    const now = new Date();
    const diffSec = Math.floor((now - d) / 1000);
    if (diffSec < 60) return "Vừa xong";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} phút trước`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour} giờ trước`;
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay < 7) return `${diffDay} ngày trước`;
    return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
  } catch (e) {
    return "";
  }
}

/** Lấy chữ cái đầu làm avatar */
function getInitials(name) {
  if (!name) return "ST";
  const parts = String(name).trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function ReelCard({
  reel,
  layer = 0,
  flyOut = null,
  user,
  onLike,
  onOpenComments,
  onDelete,
  onSwipe,
  say,
  isVisible = true,
}) {
  const isTop = layer === 0;

  const [photoIdx, setPhotoIdx] = useState(0);
  const [showHeartPop, setShowHeartPop] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const dragStartRef = useRef({ x: 0, y: 0 });
  const isDraggingRef = useRef(false);
  const lastTapRef = useRef(0);

  const photos = Array.isArray(reel.photos) ? reel.photos : [];
  const curPhoto = photos[photoIdx] || photos[0] || null;
  const isMulti = photos.length > 1;

  // Trạng thái phát video
  const videoRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [isVideoLoading, setIsVideoLoading] = useState(curPhoto?.type === "video");
  const [videoError, setVideoError] = useState(false);

  // Trạng thái nạp ảnh tĩnh (tránh màn hình đen khi đang tải)
  const imgRef = useRef(null);
  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    if (imgRef.current?.complete && imgRef.current?.naturalWidth > 0) {
      setImgLoaded(true);
    } else {
      setImgLoaded(false);
    }
  }, [curPhoto?.src, curPhoto?.thumb, photoIdx]);

  // Chỉ phát video khi thẻ bài đang ở vị trí trên cùng (isTop) VÀ mục Reel đang hiển thị trên màn hình (isVisible)
  useEffect(() => {
    if (!videoRef.current || curPhoto?.type !== "video") return;
    const v = videoRef.current;
    if (isTop && isVisible) {
      v.muted = isMuted;
      v.defaultMuted = true;
      setVideoError(false);
      const p = v.play();
      if (p && typeof p.catch === "function") {
        p.then(() => {
          setIsPlaying(true);
          setIsVideoLoading(false);
        }).catch((err) => {
          // Trình duyệt chặn autoplay khi chưa có tương tác -> hiển thị nút Play để bấm phát
          console.log("[reel] Autoplay paused, waiting for user tap:", err?.message);
          setIsPlaying(false);
          setIsVideoLoading(false);
        });
      }
    } else {
      v.pause();
      setIsPlaying(false);
      setIsVideoLoading(false);
    }
  }, [isTop, isVisible, curPhoto, photoIdx, isMuted]);

  // Bật / tắt âm thanh
  const toggleMute = (e) => {
    e?.stopPropagation();
    if (videoRef.current) {
      const next = !videoRef.current.muted;
      videoRef.current.muted = next;
      setIsMuted(next);
      if (videoRef.current.paused) {
        videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
      }
    }
  };

  // Tạm dừng / Tiếp tục phát video
  const togglePlayPause = (e) => {
    e?.stopPropagation();
    if (!videoRef.current || curPhoto?.type !== "video") return;
    const v = videoRef.current;
    if (v.paused) {
      v.muted = isMuted;
      v.play()
        .then(() => {
          setIsPlaying(true);
          setIsVideoLoading(false);
        })
        .catch(() => {
          // Nếu bị chặn tiếng, bật phát muted
          v.muted = true;
          setIsMuted(true);
          v.play().then(() => {
            setIsPlaying(true);
            setIsVideoLoading(false);
          }).catch(() => {});
        });
    } else {
      v.pause();
      setIsPlaying(false);
    }
  };

  const isLiked = !!reel.isLiked;
  const likeCount = reel.likeCount || 0;
  const comments = Array.isArray(reel.comments) ? reel.comments : [];
  const commentCount = reel.commentCount ?? comments.length;

  // Quyền xoá: Chỉ owner (người đăng) hoặc admin mới được xoá bài
  const isOwner =
    user &&
    ((reel.author?.login && reel.author.login === user.login) ||
      (reel.author?.uid && user.uid && reel.author.uid === user.uid));
  const canDelete = isOwner || !!user?.admin;

  // Chuyển ảnh trong cùng một bài (Instagram story tap style)
  const nextPhoto = (e) => {
    e?.stopPropagation();
    setPhotoIdx((i) => (i + 1) % photos.length);
  };
  const prevPhoto = (e) => {
    e?.stopPropagation();
    setPhotoIdx((i) => (i - 1 + photos.length) % photos.length);
  };

  // Thả tim
  const handleLike = (e) => {
    e?.stopPropagation();
    if (!user) {
      say?.("Vui lòng đăng nhập Odoo để thả tim bài viết.");
      openLogin();
      return;
    }
    onLike(reel.id);
  };

  // Nhấp đúp vào ảnh để thả tim (Double-tap to like) hoặc nhấp đơn để Play/Pause
  const handleDoubleTap = (e) => {
    if (
      e.target.closest("button") ||
      e.target.closest("a") ||
      e.target.closest(".tinder-card-actions") ||
      e.target.closest(".tinder-story-bars") ||
      e.target.closest(".tinder-top-bar")
    ) {
      return;
    }
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      e?.stopPropagation();
      setShowHeartPop(true);
      setTimeout(() => setShowHeartPop(false), 800);
      if (!isLiked) {
        if (!user) {
          say?.("Vui lòng đăng nhập Odoo để thả tim bài viết.");
          openLogin();
        } else {
          onLike(reel.id);
        }
      }
    } else {
      // Single tap -> nếu là video thì bật/tắt tạm dừng
      if (curPhoto?.type === "video" && isTop) {
        togglePlayPause(e);
      }
    }
    lastTapRef.current = now;
  };

  /* ==========================================================================
     XỬ LÝ THAO TÁC VUỐT (Swipe Gestures)
     ========================================================================== */
  const handleTouchStart = (e) => {
    if (!isTop) return;
    // Không kích hoạt kéo thả nếu người dùng chạm vào nút, liên kết hoặc thanh hành động
    if (
      e.target.closest("button") ||
      e.target.closest("a") ||
      e.target.closest(".tinder-card-actions") ||
      e.target.closest(".tinder-top-bar")
    ) {
      return;
    }
    isDraggingRef.current = true;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleTouchMove = (e) => {
    if (!isTop || !isDraggingRef.current) return;
    const dx = e.touches[0].clientX - dragStartRef.current.x;
    // Giữ cố định trục dọc (y = 0) để thao tác vuốt ngang tuyệt đối không làm thẻ bài bị đẩy lên
    setDragOffset({ x: dx, y: 0 });
  };

  const handleTouchEnd = () => {
    if (!isTop || !isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);

    const { x } = dragOffset;
    // Ngưỡng vuốt ngang (threshold 70px)
    if (x > 75) {
      // Vuốt phải: Thả tim + chuyển bài
      if (!isLiked && user) onLike(reel.id);
      onSwipe?.("right");
    } else if (x < -75) {
      // Vuốt trái: Chuyển bài tiếp theo
      onSwipe?.("left");
    } else {
      // Trả thẻ bài về chính giữa
      setDragOffset({ x: 0, y: 0 });
    }
  };

  // Mouse Drag cho desktop (tuỳ chọn kèm nút)
  const handleMouseDown = (e) => {
    if (!isTop || e.button !== 0) return;
    // Không bắt drag khi bấm vào nút hoặc link
    if (e.target.closest("button") || e.target.closest("a")) return;
    isDraggingRef.current = true;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };

    const onMouseMove = (ev) => {
      if (!isDraggingRef.current) return;
      const dx = ev.clientX - dragStartRef.current.x;
      const dy = ev.clientY - dragStartRef.current.y;
      setDragOffset({ x: dx, y: dy });
    };

    const onMouseUp = (ev) => {
      isDraggingRef.current = false;
      setIsDragging(false);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);

      const dx = ev.clientX - dragStartRef.current.x;
      const dy = ev.clientY - dragStartRef.current.y;
      if (dx > 90) {
        if (!isLiked && user) onLike(reel.id);
        onSwipe?.("right");
      } else if (dx < -90) {
        onSwipe?.("left");
      } else if (dy < -100) {
        onSwipe?.("left");
      } else {
        setDragOffset({ x: 0, y: 0 });
      }
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const authorName = reel.author?.name || "Thành viên Saigon Trade";
  const eventName =
    curPhoto?.eventName || photos.find((p) => p.eventName)?.eventName || "";

  // Tính toán góc xoay khi vuốt
  const rotateDeg = dragOffset.x * 0.08;
  const isDraggingCard = isTop && isDragging && (dragOffset.x !== 0 || dragOffset.y !== 0);

  // Hiệu ứng con dấu LIKE / PASS
  const showLikeStamp = isDraggingCard && dragOffset.x > 35;
  const showPassStamp = isDraggingCard && dragOffset.x < -35;

  // Dynamic style cho thẻ bài
  const cardStyle = isTop
    ? {
        transform: isDraggingCard
          ? `translate(${dragOffset.x}px, ${dragOffset.y}px) rotate(${rotateDeg}deg)`
          : undefined,
      }
    : undefined;

  return (
    <article
      className={`tinder-card card-layer-${layer} ${isDraggingCard ? "is-dragging" : ""} ${
        flyOut ? `fly-out-${flyOut}` : ""
      }`}
      style={cardStyle}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onMouseDown={handleMouseDown}
      onClick={handleDoubleTap}
      id={`reel-${reel.id}`}
    >
      <div className="tinder-card-inner">
        {/* Vùng Media (Ảnh / Video) */}
        {curPhoto ? (
          curPhoto.type === "video" ? (
            <div className="tinder-video-wrap">
              {/* Ảnh poster tĩnh luôn hiển thị trước, không bao giờ để lộ màn hình đen */}
              {(curPhoto.thumb || curPhoto.poster || curPhoto.src) && (
                <img
                  src={curPhoto.thumb || curPhoto.poster || curPhoto.src}
                  alt=""
                  className="tinder-media tinder-video-poster"
                  loading={layer <= 1 ? "eager" : "lazy"}
                  draggable={false}
                />
              )}
              <video
                ref={videoRef}
                src={isTop ? curPhoto.src : undefined}
                poster={curPhoto.thumb || curPhoto.poster || curPhoto.src}
                className="tinder-media tinder-video"
                autoPlay={isTop && isVisible}
                loop
                muted={isMuted}
                playsInline
                preload={isTop && isVisible ? "auto" : "none"}
                onWaiting={() => {
                  if (isPlaying) setIsVideoLoading(true);
                }}
                onPlaying={() => {
                  setIsVideoLoading(false);
                  setIsPlaying(true);
                }}
                onPause={() => {
                  setIsVideoLoading(false);
                  setIsPlaying(false);
                }}
                onCanPlay={() => {
                  setIsVideoLoading(false);
                }}
                onLoadedData={() => {
                  setIsVideoLoading(false);
                }}
                onError={(e) => {
                  console.warn("[reel] video error:", e);
                  setIsVideoLoading(false);
                  setVideoError(true);
                }}
              />

              {/* Nút bật/tắt tiếng âm thanh */}
              {isTop ? (
                <button
                  type="button"
                  className="tinder-sound-btn"
                  onClick={toggleMute}
                  title={isMuted ? "Bật âm thanh" : "Tắt âm thanh"}
                  aria-label={isMuted ? "Bật âm thanh" : "Tắt âm thanh"}
                >
                  <Icon name={isMuted ? "volumeX" : "volume"} size={16} />
                </button>
              ) : null}

              {/* Hiệu ứng Spinner chỉ khi video đang phát nhưng bị đệm mạng */}
              {isVideoLoading && isPlaying && !videoError ? (
                <div className="tinder-video-loader" aria-label="Đang nạp video...">
                  <div className="tinder-video-spin" />
                </div>
              ) : null}

              {/* Icon Tạm dừng / Nút Play to ở giữa khi video chưa phát */}
              {!isPlaying && !videoError && isTop ? (
                <div
                  className="tinder-video-play-hint"
                  onClick={togglePlayPause}
                  title="Bấm để phát video"
                >
                  <div className="tinder-play-icon">
                    <Icon name="play" size={32} />
                  </div>
                </div>
              ) : null}

              {/* Fallback khi video lỗi codec hoặc link */}
              {videoError ? (
                <div className="tinder-video-error">
                  <img
                    src={curPhoto.thumb || curPhoto.src}
                    alt=""
                    className="tinder-media"
                  />
                  <div className="tinder-video-error-badge">
                    <Icon name="alert" size={15} />
                    <span>Không thể phát video này</span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="tinder-photo-wrap">
              {!imgLoaded && (
                <div className="tinder-media-skeleton" aria-hidden="true" />
              )}
              <img
                ref={imgRef}
                src={curPhoto.thumb || curPhoto.src}
                alt=""
                className={`tinder-media tinder-photo-img ${imgLoaded ? "is-loaded" : "is-loading"}`}
                loading={layer <= 1 ? "eager" : "lazy"}
                decoding="async"
                draggable={false}
                onLoad={() => setImgLoaded(true)}
              />
            </div>
          )
        ) : null}

        {/* Thanh chỉ báo các ảnh (Story progress bars) */}
        {isMulti ? (
          <div className="tinder-story-bars">
            {photos.map((_, i) => (
              <div
                key={i}
                className={`tinder-story-bar ${i === photoIdx ? "active" : ""}`}
              />
            ))}
          </div>
        ) : null}

        {/* Các vùng chạm trái/phải chuyển ảnh bên trong bài */}
        {isTop && isMulti ? (
          <>
            <div
              className="tinder-tap-zone left"
              title="Ảnh trước"
              onClick={prevPhoto}
            />
            <div
              className="tinder-tap-zone right"
              title="Ảnh tiếp theo"
              onClick={nextPhoto}
            />
          </>
        ) : null}

        {/* Header trên cùng: Avatar, Tên, Xoá */}
        <div className="tinder-top-bar">
          <div className="tinder-author-info">
            <div className="tinder-avatar" aria-hidden="true">
              {getInitials(authorName)}
            </div>
            <div className="tinder-author-text">
              <span className="tinder-name">{authorName}</span>
              <span className="tinder-time">{formatTime(reel.createdAt)}</span>
            </div>
          </div>

          {canDelete && onDelete && isTop ? (
            <button
              type="button"
              className="tinder-del-btn"
              title="Xoá bài viết này"
              aria-label="Xoá bài viết này"
              onClick={(e) => {
                e.stopPropagation();
                if (window.confirm("Bạn có chắc chắn muốn xoá bài viết Reel này?")) {
                  onDelete(reel.id);
                }
              }}
            >
              <Icon name="trash" size={15} />
            </button>
          ) : null}
        </div>

        {/* Con dấu LIKE / PASS khi vuốt */}
        {isTop ? (
          <>
            <div
              className="tinder-stamp like"
              style={{ opacity: showLikeStamp ? Math.min(1, dragOffset.x / 80) : 0 }}
            >
              THÍCH ❤️
            </div>
            <div
              className="tinder-stamp pass"
              style={{ opacity: showPassStamp ? Math.min(1, Math.abs(dragOffset.x) / 80) : 0 }}
            >
              TIẾP ⏩
            </div>
          </>
        ) : null}

        {/* Tim bay khi nhấp đúp */}
        {showHeartPop ? (
          <div className="tinder-heart-pop">
            <Icon name="heartFill" size={88} />
          </div>
        ) : null}

        {/* Lớp phủ thông tin dưới đáy thẻ bài: Event tag, Caption, Nút bấm */}
        <div className="tinder-bottom-overlay">
          {eventName ? (
            <span className="tinder-event-tag" title={eventName}>
              <Icon name="pin" size={12} />
              {eventName}
            </span>
          ) : null}

          {reel.caption ? (
            <p className="tinder-caption">{reel.caption}</p>
          ) : null}

          {/* Thanh tương tác trên card */}
          <div className="tinder-card-actions">
            <div className="tinder-act-group">
              <button
                type="button"
                className={`tinder-pill-btn ${isLiked ? "liked" : ""}`}
                onClick={handleLike}
                aria-label={isLiked ? "Bỏ thích" : "Thích"}
              >
                <Icon name={isLiked ? "heartFill" : "heart"} size={17} />
                <span>{likeCount}</span>
              </button>

              <button
                type="button"
                className="tinder-pill-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenComments?.(reel);
                }}
                aria-label="Xem bình luận"
              >
                <Icon name="message" size={17} />
                <span>{commentCount}</span>
              </button>
            </div>

            <button
              type="button"
              className="tinder-pill-btn"
              title="Sao chép liên kết bài viết"
              onClick={(e) => {
                e.stopPropagation();
                const url = `${window.location.origin}/#reel-${reel.id}`;
                if (navigator.clipboard) {
                  navigator.clipboard.writeText(url).then(() => {
                    say?.("Đã sao chép liên kết bài viết!");
                  });
                }
              }}
            >
              <Icon name="share" size={15} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
