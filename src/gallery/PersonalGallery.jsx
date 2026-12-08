/* Trang Kho Lưu Trữ Ảnh Model Cá Nhân (/gallery):
   Chỉ lưu trữ các ảnh Model do chính người dùng đăng nhập tải lên và lưu trong Odoo (file lưu trên Cloudinary). */
import { useCallback, useEffect, useRef, useState } from "react";
import { jget, fpost, jdel } from "../lib/api.js";
import { useAuth, refreshAuth } from "../lib/auth.js";
import { prepare } from "../lib/image.js";
import { BRAND } from "../config.js";
import { Header, Footer, LoginForm } from "../ui/Chrome.jsx";
import { Toast, useToast } from "../ui/Toast.jsx";
import Effects from "../ui/Effects.jsx";
import Modal from "../ui/Modal.jsx";
import Icon from "../ui/Icon.jsx";

const MAX_RAW_BYTES = 12 * 1024 * 1024;

/** Tải trực tiếp file ảnh về máy từ URL Cloudinary */
async function downloadImage(url, filename) {
  if (!url) return;
  const dlUrl = url.includes("/upload/")
    ? url.replace("/upload/", "/upload/fl_attachment/")
    : url;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error("fetch");
    const blob = await r.blob();
    const obj = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = obj;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(obj), 3000);
  } catch {
    const a = document.createElement("a");
    a.href = dlUrl;
    a.download = filename;
    a.target = "_blank";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

export default function PersonalGallery() {
  const [toast, say] = useToast();
  const { user, ready } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [upProg, setUpProg] = useState(null); /* { done, total } */
  const [dragOver, setDragOver] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [viewIdx, setViewIdx] = useState(-1);
  const fileRef = useRef(null);

  const loadModels = useCallback(() => {
    if (!user) return Promise.resolve();
    setLoading(true);
    setLoadErr("");
    return jget("/api/gallery").then(
      (r) => {
        setItems(Array.isArray(r.items) ? r.items : []);
        setLoading(false);
      },
      (er) => {
        setLoading(false);
        setLoadErr(er.message);
        if (er.status === 401) refreshAuth();
      },
    );
  }, [user]);

  useEffect(() => {
    if (user) {
      loadModels();
    } else {
      setItems([]);
      setLoadErr("");
    }
  }, [user, loadModels]);

  const handleFiles = async (rawFiles) => {
    if (!user || upProg) return;
    const files = Array.from(rawFiles || []).filter(
      (f) => f && /^image\/(jpeg|png|webp)$/i.test(f.type),
    );
    if (!files.length) {
      say("Hãy chọn tệp ảnh định dạng JPG, PNG hoặc WebP.");
      return;
    }
    setUpProg({ done: 0, total: files.length });
    let okCount = 0;
    let lastErr = "";
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const fd = new FormData();
        if (file.size > MAX_RAW_BYTES) {
          const prep = await prepare(file, { maxEdge: 2560, thumbEdge: 400, quality: 0.9 });
          fd.append("w", String(prep.w));
          fd.append("h", String(prep.h));
          fd.append("file", prep.photo, file.name.replace(/\.[^.]+$/, "") + ".jpg");
        } else {
          fd.append("file", file, file.name);
        }
        const r = await fpost("/api/gallery/model", fd);
        if (r && r.item) {
          okCount++;
          setItems((prev) => [r.item, ...prev.filter((x) => x.id !== r.item.id)]);
        }
      } catch (er) {
        lastErr = er.message;
        if (er.status === 401) {
          refreshAuth();
          break;
        }
      }
      setUpProg({ done: i + 1, total: files.length });
    }
    setUpProg(null);
    if (fileRef.current) fileRef.current.value = "";
    if (okCount > 0) {
      say(
        `Đã lưu ${okCount} ảnh Model vào kho cá nhân` +
          (lastErr ? ` (có lỗi: ${lastErr})` : "!"),
      );
    } else if (lastErr) {
      say(lastErr);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDel || deleting) return;
    setDeleting(true);
    try {
      await jdel(`/api/gallery/${encodeURIComponent(confirmDel.id)}`);
      setItems((prev) => prev.filter((x) => x.id !== confirmDel.id));
      setViewIdx(-1);
      setConfirmDel(null);
      say("Đã xoá ảnh Model khỏi kho cá nhân.");
    } catch (er) {
      say(er.message);
      if (er.status === 401) refreshAuth();
    } finally {
      setDeleting(false);
    }
  };

  const activeItem = viewIdx >= 0 && items[viewIdx] ? items[viewIdx] : null;

  useEffect(() => {
    if (!activeItem) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setViewIdx(-1);
      else if (e.key === "ArrowLeft")
        setViewIdx((idx) => (idx - 1 + items.length) % items.length);
      else if (e.key === "ArrowRight")
        setViewIdx((idx) => (idx + 1) % items.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeItem, items.length]);

  return (
    <>
      <Effects />
      <Header
        say={say}
        nav={[
          ["/#su-kien", "Sự kiện"],
          ["/#reel", "Reel"],
          ["/gallery", "Gallery"],
          ["/#quan-tri", "Quản trị", true],
        ]}
      />

      <section className="pg-hero">
        <div className="wrap pg-hero-row">
          <div className="pg-hero-copy">
            <p className="eyebrow">{BRAND.name} · Không gian cá nhân</p>
            <h1>
              Kho lưu trữ <span>Model</span> cá nhân
            </h1>
            <p className="pg-lead">
              Nơi lưu trữ riêng các hình ảnh Model do chính bạn tạo ra, đồng bộ trực tiếp với tài
              khoản Odoo của bạn.
            </p>
          </div>
          {user ? (
            <div className="pg-hero-side">
              <div className="hero-metrics" style={{ marginTop: 0 }}>
                <div className="hm-item">
                  <span className="hm-num">{items.length}</span>
                  <span className="hm-label">Ảnh Model đã lưu</span>
                </div>
              </div>
              <div className="pg-hero-acts">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!!upProg}
                  onClick={() => fileRef.current?.click()}
                >
                  <Icon name="upload" size={17} />
                  {upProg
                    ? `Đang tải lên (${upProg.done}/${upProg.total})…`
                    : "Tải ảnh Model lên"}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={(e) => handleFiles(e.target.files)}
      />

      <main className="pg-main">
        <div className="wrap">
          {!ready ? (
            <div className="pg-grid" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="pg-card">
                  <div className="sk pg-sk-thumb" />
                  <div className="pg-card-body">
                    <span className="sk w60" />
                    <span className="sk w80" />
                  </div>
                </div>
              ))}
            </div>
          ) : !user ? (
            <div className="pg-auth-wrap">
              <div className="pg-auth-head">
                <span className="pg-auth-ic">
                  <Icon name="lock" size={22} />
                </span>
                <div>
                  <h2>Đăng nhập để mở Kho Model</h2>
                </div>
              </div>
              <p className="pg-auth-sub">
                Kho ảnh Model cá nhân gắn riêng với từng tài khoản Odoo của {BRAND.name}. Đăng nhập
                để xem và lưu trữ các hình ảnh Model của bạn.
              </p>
              <LoginForm onDone={(u) => say("Xin chào, " + u.name)} />
            </div>
          ) : (
            <div
              className={"pg-board" + (dragOver ? " is-dragover" : "")}
              onDragOver={(e) => {
                e.preventDefault();
                if (!dragOver) setDragOver(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
              }}
            >
              <div className="pg-board-head">
                <div className="pg-board-title">
                  <Icon name="sparkle" size={19} />
                  <span>Bộ sưu tập Model của {user.name}</span>
                  <span className="pg-count-pill">{items.length}</span>
                </div>
                <span className="pg-board-hint">
                  Hỗ trợ kéo thả ảnh JPG, PNG, WebP vào khung này để lưu nhanh
                </span>
              </div>

              <div className="pg-pane">
                {upProg ? (
                  <div className="pg-upload-status" role="status">
                    <div className="pg-upload-row">
                      <span>
                        Đang lưu ảnh Model lên đám mây &amp; Odoo ({upProg.done}/{upProg.total})…
                      </span>
                      <span>{Math.round((upProg.done / upProg.total) * 100)}%</span>
                    </div>
                    <div className="bar">
                      <i style={{ width: `${Math.max(8, Math.round((upProg.done / upProg.total) * 100))}%` }} />
                    </div>
                  </div>
                ) : null}

                {loadErr ? (
                  <div className="empty sm">
                    <p>{loadErr}</p>
                    <button type="button" className="btn btn-outline btn-sm" onClick={loadModels}>
                      Thử lại
                    </button>
                  </div>
                ) : loading && !items.length ? (
                  <div className="pg-grid" aria-busy="true">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="pg-card">
                        <div className="sk pg-sk-thumb" />
                        <div className="pg-card-body">
                          <span className="sk w60" />
                          <span className="sk w80" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : items.length ? (
                  <div className="pg-grid">
                    {items.map((m, idx) => (
                      <article key={m.id} className="pg-card">
                        <button
                          type="button"
                          className="pg-thumb-wrap"
                          onClick={() => setViewIdx(idx)}
                          aria-label="Xem phóng to ảnh Model"
                        >
                          <img
                            className="pg-img"
                            src={m.thumb}
                            alt="Ảnh Model"
                            loading={idx < 6 ? "eager" : "lazy"}
                            decoding="async"
                          />
                          <span className="pg-badge">
                            <Icon name="sparkle" size={12} />
                            Model
                          </span>
                        </button>
                        <div className="pg-card-body">
                          <div className="pg-meta">
                            <span>
                              <Icon name="clock" size={13} />
                              {m.created ? m.created.slice(0, 16) : "Vừa lưu"}
                            </span>
                          </div>
                          <div className="pg-actions">
                            <button
                              type="button"
                              className="btn btn-outline pg-btn-dl"
                              onClick={() => downloadImage(m.src, `sgt-model-${m.id}.jpg`)}
                            >
                              <Icon name="download" size={15} />
                              Tải về
                            </button>
                            <button
                              type="button"
                              className="pg-icon-act del"
                              title="Xoá ảnh Model này"
                              aria-label="Xoá ảnh Model này"
                              onClick={() => setConfirmDel(m)}
                            >
                              <Icon name="trash" size={16} />
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="empty">
                    <span className="empty-ic">
                      <Icon name="sparkle" size={28} />
                    </span>
                    <h2>Chưa có ảnh Model nào được lưu</h2>
                    <p>
                      Bấm nút <b>Tải ảnh Model lên</b> (hoặc kéo thả file ảnh vào đây) để lưu trữ
                      các ảnh Model của bạn vào hệ thống Odoo.
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!!upProg}
                      onClick={() => fileRef.current?.click()}
                    >
                      <Icon name="upload" size={17} />
                      Tải ảnh Model lên
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Lightbox xem ảnh Model phóng to */}
      {activeItem ? (
        <div
          className="pg-lb"
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh Model phóng to"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setViewIdx(-1);
          }}
        >
          <div className="pg-lb-top">
            <div className="pg-lb-title">
              <Icon name="sparkle" size={17} />
              <span>
                Ảnh Model
                {activeItem.created ? " · " + activeItem.created.slice(0, 16) : ""}
              </span>
            </div>
            <button
              type="button"
              className="icon-btn"
              style={{ background: "rgba(255,255,255,0.16)", color: "#fff" }}
              aria-label="Đóng"
              onClick={() => setViewIdx(-1)}
            >
              <Icon name="x" size={19} />
            </button>
          </div>
          <div
            className="pg-lb-stage"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setViewIdx(-1);
            }}
          >
            {items.length > 1 ? (
              <button
                type="button"
                className="pg-lb-nav prev"
                aria-label="Ảnh trước"
                onClick={() => setViewIdx((idx) => (idx - 1 + items.length) % items.length)}
              >
                <Icon name="prev" size={22} />
              </button>
            ) : null}
            <img src={activeItem.src} alt="" />
            {items.length > 1 ? (
              <button
                type="button"
                className="pg-lb-nav next"
                aria-label="Ảnh tiếp theo"
                onClick={() => setViewIdx((idx) => (idx + 1) % items.length)}
              >
                <Icon name="next" size={22} />
              </button>
            ) : null}
          </div>
          <div className="pg-lb-foot">
            <button
              type="button"
              className="btn btn-ghost-light"
              onClick={() => downloadImage(activeItem.src, `sgt-model-${activeItem.id}.jpg`)}
            >
              <Icon name="download" size={16} />
              Tải ảnh về
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setConfirmDel(activeItem)}
            >
              <Icon name="trash" size={16} />
              Xoá
            </button>
          </div>
        </div>
      ) : null}

      {/* Hộp xác nhận xoá */}
      <Modal
        open={!!confirmDel}
        onClose={() => !deleting && setConfirmDel(null)}
        title="Xoá ảnh Model này?"
        sub="Ảnh Model này sẽ bị xoá vĩnh viễn khỏi kho lưu trữ cá nhân của bạn trên Odoo."
      >
        <div className="form-actions" style={{ justifyContent: "flex-end", marginTop: 12 }}>
          <button
            type="button"
            className="btn btn-outline"
            disabled={deleting}
            onClick={() => setConfirmDel(null)}
          >
            Huỷ
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={deleting}
            onClick={handleConfirmDelete}
          >
            <Icon name="trash" size={16} />
            {deleting ? "Đang xoá…" : "Xoá ảnh"}
          </button>
        </div>
      </Modal>

      <Footer say={say} photos={items.map((x) => x.thumb).slice(0, 4)} />
      <Toast st={toast} />
    </>
  );
}
