import "../styles/reels.css";
import { useState, useEffect, useMemo } from "react";
import Modal from "../ui/Modal.jsx";
import Icon from "../ui/Icon.jsx";
import { jget, jpost } from "../lib/api.js";

const POPULAR_TAGS = ["#SaigonTrade", "#SECC", "#TeamWork", "#HộiChợ", "#TriểnLãm"];

export default function CreateReelModal({ open, onClose, onCreated, initialPhoto, say }) {
  const [albumPhotos, setAlbumPhotos] = useState([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [selectedPhotos, setSelectedPhotos] = useState([]);
  const [caption, setCaption] = useState("");
  const [eventFilter, setEventFilter] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Nạp danh sách ảnh từ Odoo album khi mở modal
  useEffect(() => {
    if (!open) return;
    setLoadingPhotos(true);
    jget("/api/reels/album-photos")
      .then((res) => {
        setAlbumPhotos(res.photos || []);
      })
      .catch((err) => {
        console.warn("Lỗi tải ảnh album:", err);
      })
      .finally(() => {
        setLoadingPhotos(false);
      });
  }, [open]);

  // Nếu có ảnh chụp từ photo booth truyền vào -> tự động chọn ảnh đó đầu tiên
  useEffect(() => {
    if (open && initialPhoto) {
      setSelectedPhotos([initialPhoto]);
      setCaption((c) => (c ? c : "Khoảnh khắc chụp tại Photo Booth SGT ✨ #SaigonTrade"));
    } else if (open && !initialPhoto) {
      setSelectedPhotos([]);
      setCaption("");
    }
  }, [open, initialPhoto]);

  // Danh sách các sự kiện để lọc
  const events = useMemo(() => {
    const map = new Map();
    albumPhotos.forEach((p) => {
      if (p.eventId && p.eventName) {
        map.set(String(p.eventId), p.eventName);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [albumPhotos]);

  // Lọc ảnh theo sự kiện
  const filteredPhotos = useMemo(() => {
    if (!eventFilter) return albumPhotos;
    return albumPhotos.filter((p) => String(p.eventId) === String(eventFilter));
  }, [albumPhotos, eventFilter]);

  // Chọn / bỏ chọn ảnh
  const toggleSelectPhoto = (photo) => {
    setSelectedPhotos((prev) => {
      const idx = prev.findIndex((p) => p.id === photo.id || (p.src && p.src === photo.src));
      if (idx >= 0) {
        return prev.filter((_, i) => i !== idx);
      }
      if (prev.length >= 10) {
        say?.("Bạn chỉ có thể chọn tối đa 10 ảnh cho một bài Reel.");
        return prev;
      }
      return [...prev, photo];
    });
  };

  // Thêm hashtag vào caption
  const addTag = (tag) => {
    setCaption((prev) => {
      if (prev.includes(tag)) return prev;
      return prev ? `${prev} ${tag}` : tag;
    });
  };

  // Gửi tạo bài Reel
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedPhotos.length || submitting) return;
    setSubmitting(true);
    try {
      const res = await jpost("/api/reels", {
        caption: caption.trim(),
        photos: selectedPhotos,
      });
      say?.("Đã đăng bài viết Reel thành công! 🎉");
      if (onCreated) onCreated(res.reel);
      onClose();
    } catch (err) {
      say?.(err.message || "Không thể đăng bài Reel.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Đăng bài viết Reel"
      sub="Chọn ảnh từ các album sự kiện hoặc từ Photo Booth để chia sẻ khoảnh khắc."
      wide={true}
    >
      <form onSubmit={handleSubmit} className="create-reel-modal">
        {/* Bước 1: Chọn ảnh từ Album */}
        <div>
          <div className="create-reel-step-title">
            <span>
              <Icon name="image" size={16} /> Chọn ảnh từ Album ({selectedPhotos.length}/10)
            </span>
            {selectedPhotos.length > 0 ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: "2px 8px", fontSize: "12px" }}
                onClick={() => setSelectedPhotos([])}
              >
                Bỏ chọn tất cả
              </button>
            ) : null}
          </div>

          {events.length > 1 ? (
            <div className="create-reel-filter">
              <select
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                aria-label="Lọc theo sự kiện"
              >
                <option value="">Tất cả sự kiện ({albumPhotos.length} ảnh)</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {/* Dải ảnh đã chọn preview */}
          {selectedPhotos.length > 0 ? (
            <div className="create-reel-preview-strip">
              {selectedPhotos.map((p, i) => (
                <div
                  key={p.id || i}
                  className="create-reel-preview-thumb"
                  title="Bấm để bỏ chọn"
                  onClick={() => toggleSelectPhoto(p)}
                >
                  <img src={p.thumb || p.src} alt="" />
                  <span className="create-reel-badge-idx">{i + 1}</span>
                </div>
              ))}
            </div>
          ) : null}

          {/* Lưới chọn ảnh */}
          <div className="create-reel-grid" role="region" aria-label="Danh sách ảnh album">
            {loadingPhotos ? (
              <div
                style={{
                  gridColumn: "1 / -1",
                  textAlign: "center",
                  padding: "30px",
                  color: "var(--ink-3)",
                }}
              >
                Đang tải thư viện ảnh...
              </div>
            ) : filteredPhotos.length === 0 ? (
              <div
                style={{
                  gridColumn: "1 / -1",
                  textAlign: "center",
                  padding: "30px",
                  color: "var(--ink-3)",
                }}
              >
                Chưa có ảnh nào trong album. Hãy chụp ảnh từ Photo Booth trước nhé!
              </div>
            ) : (
              filteredPhotos.map((photo) => {
                const selIdx = selectedPhotos.findIndex(
                  (p) => p.id === photo.id || (p.src && p.src === photo.src),
                );
                const isSelected = selIdx >= 0;
                return (
                  <div
                    key={photo.id}
                    className={`create-reel-photo-item ${isSelected ? "selected" : ""}`}
                    onClick={() => toggleSelectPhoto(photo)}
                    role="checkbox"
                    aria-checked={isSelected}
                  >
                    <img src={photo.thumb || photo.src} alt="" loading="lazy" />
                    {isSelected ? (
                      <span className="create-reel-badge-idx">{selIdx + 1}</span>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Bước 2: Viết Caption & Hashtag */}
        <div>
          <div className="create-reel-step-title">
            <span>
              <Icon name="message" size={16} /> Viết Caption cho bài viết
            </span>
          </div>

          <div className="create-reel-caption-wrap">
            <textarea
              placeholder="Chia sẻ đôi điều về khoảnh khắc này... (VD: Đội ngũ SGT tại sự kiện SECC hôm nay 🎉)"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={3}
              maxLength={500}
            />
          </div>

          {/* Hashtag gợi ý */}
          <div className="create-reel-tags">
            {POPULAR_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                className="create-reel-tag-btn"
                onClick={() => addTag(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
        </div>

        {/* Nút Đăng bài */}
        <div className="create-reel-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={submitting}>
            Huỷ
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={selectedPhotos.length === 0 || submitting}
          >
            {submitting ? (
              "Đang đăng..."
            ) : (
              <>
                <Icon name="send" size={15} /> Đăng bài viết ({selectedPhotos.length} ảnh)
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
