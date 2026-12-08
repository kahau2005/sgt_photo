/* Trang Gallery cá nhân & AI Model (/gallery):
   - Mỗi người dùng đăng nhập bằng tài khoản Odoo có kho ảnh chụp riêng tư.
   - Tab 1 (Ảnh đã chụp): dưới mỗi ảnh có nút "✨ Tạo Model" gửi ảnh gốc + Prompt cấu hình trên Odoo sang Gemini AI.
   - Tab 2 (Model): hiển thị các hình AI Model đã tạo, hỗ trợ xem đối chiếu, tải về máy và xoá. */
import { useCallback, useEffect, useState, lazy, Suspense } from "react";
import { jget, jpost, jdel } from "../lib/api.js";
import { useAuth, refreshAuth } from "../lib/auth.js";
import { BRAND } from "../config.js";
import { Header, Footer, LoginForm } from "../ui/Chrome.jsx";
import { Toast, useToast } from "../ui/Toast.jsx";
import Effects from "../ui/Effects.jsx";
import CameraFab from "../ui/CameraFab.jsx";
import Modal from "../ui/Modal.jsx";
import Icon from "../ui/Icon.jsx";

const Booth = lazy(() => import("../booth/Booth.jsx"));

/** Ép trình duyệt tải file ảnh về máy từ URL Cloudinary (chèn fl_attachment hoặc fetch blob) */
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
  const { user, admin, ready } = useAuth();
  const [tab, setTab] = useState(() =>
    typeof location !== "undefined" && location.hash === "#model" ? "model" : "photo",
  );
  const [photos, setPhotos] = useState([]);
  const [models, setModels] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  /* map { [photoId]: true } cho phép biết ảnh nào đang tạo AI Model */
  const [generating, setGenerating] = useState({});
  /* ảnh Model vừa tạo xong gần nhất để hiện thanh mở nhanh */
  const [justCreated, setJustCreated] = useState(null);
  /* mục đang chờ xác nhận xoá */
  const [confirmDel, setConfirmDel] = useState(null);
  const [deleting, setDeleting] = useState(false);
  /* Lightbox xem ảnh lớn: { list: 'photo' | 'model', index: number } */
  const [viewer, setViewer] = useState(null);
  /* Photo Booth mở trực tiếp tại trang /gallery */
  const [booth, setBooth] = useState({ open: false, mode: "camera", seq: 0 });
  /* Danh sách buổi sự kiện để nếu user muốn vừa lưu Gallery vừa chia sẻ vào sự kiện trong Booth vẫn có đủ */
  const [events, setEvents] = useState([]);

  /* Cấu hình Gemini AI & Prompt (chỉ dành cho Quản trị viên, đồng bộ trực tiếp lên Odoo) */
  const [cfgOpen, setCfgOpen] = useState(false);
  const [aiStatus, setAiStatus] = useState(null); /* { hasKey, maskedKey, model, prompt } */
  const [cfgKey, setCfgKey] = useState("");
  const [cfgShowKey, setCfgShowKey] = useState(false);
  const [cfgModel, setCfgModel] = useState("gemini-2.5-flash-image");
  const [cfgPrompt, setCfgPrompt] = useState("");
  const [cfgBusy, setCfgBusy] = useState(false);
  const [cfgErr, setCfgErr] = useState("");
  const [cfgOk, setCfgOk] = useState("");

  const openBooth = useCallback(
    (mode = "camera") => setBooth((b) => ({ open: true, mode, seq: b.seq + 1 })),
    [],
  );
  const closeBooth = useCallback(() => setBooth((b) => (b.open ? { ...b, open: false } : b)), []);

  const loadGallery = useCallback(() => {
    if (!user) return Promise.resolve();
    setLoading(true);
    setLoadErr("");
    return jget("/api/gallery").then(
      (r) => {
        setPhotos(Array.isArray(r.photos) ? r.photos : []);
        setModels(Array.isArray(r.models) ? r.models : []);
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
      loadGallery();
      jget("/api/su-kien").then(
        (r) => setEvents(r.events || []),
        () => {},
      );
    } else {
      setPhotos([]);
      setModels([]);
      setLoadErr("");
      setJustCreated(null);
      setAiStatus(null);
    }
  }, [user, loadGallery]);

  const openAiConfigModal = () => {
    setCfgErr("");
    setCfgOk("");
    setCfgKey("");
    setCfgOpen(true);
    jget("/api/gallery/ai-config").then(
      (r) => {
        if (r && r.config) {
          setAiStatus(r.config);
          setCfgModel(r.config.model || "gemini-2.5-flash-image");
          setCfgPrompt(r.config.prompt || "");
        }
      },
      (er) => setCfgErr(er.message),
    );
  };

  const handleTestAiConfig = async () => {
    if (cfgBusy) return;
    setCfgBusy(true);
    setCfgErr("");
    setCfgOk("");
    try {
      const r = await jpost("/api/gallery/ai-config/test", {
        apiKey: cfgKey.trim(),
        model: cfgModel.trim(),
      });
      setCfgOk(`Kết nối thành công tới model "${r.displayName || cfgModel}"!`);
    } catch (er) {
      setCfgErr(er.message);
    } finally {
      setCfgBusy(false);
    }
  };

  const handleSaveAiConfig = async (e) => {
    e.preventDefault();
    if (cfgBusy) return;
    if (!cfgPrompt.trim()) {
      setCfgErr("Hãy nhập nội dung Prompt tạo ảnh AI Model.");
      return;
    }
    setCfgBusy(true);
    setCfgErr("");
    setCfgOk("");
    try {
      const r = await jpost("/api/gallery/ai-config", {
        apiKey: cfgKey.trim(),
        model: cfgModel.trim() || "gemini-2.5-flash-image",
        prompt: cfgPrompt.trim(),
      });
      if (r && r.config) {
        setAiStatus(r.config);
        setCfgKey("");
      }
      setCfgOpen(false);
      say("Đã lưu cấu hình Gemini AI & Prompt lên Odoo!");
    } catch (er) {
      setCfgErr(er.message);
    } finally {
      setCfgBusy(false);
    }
  };

  const switchTab = (nextTab) => {
    setTab(nextTab);
    if (typeof history !== "undefined") {
      history.replaceState(null, "", nextTab === "model" ? "#model" : location.pathname);
    }
  };

  const handleGenerateModel = async (photo) => {
    if (!photo || generating[photo.id]) return;
    setGenerating((g) => ({ ...g, [photo.id]: true }));
    say("Đang tạo ảnh AI Model theo Prompt trên Odoo…");
    try {
      const r = await jpost(`/api/gallery/${encodeURIComponent(photo.id)}/model`, {});
      if (r && r.item) {
        setModels((prev) => [r.item, ...prev.filter((x) => x.id !== r.item.id)]);
        setJustCreated(r.item);
        say("Đã tạo xong ảnh AI Model!");
      }
    } catch (er) {
      say(er.message);
      if (er.status === 401) refreshAuth();
    } finally {
      setGenerating((g) => {
        const next = { ...g };
        delete next[photo.id];
        return next;
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDel || deleting) return;
    setDeleting(true);
    try {
      await jdel(`/api/gallery/${encodeURIComponent(confirmDel.id)}`);
      setPhotos((prev) => prev.filter((x) => x.id !== confirmDel.id));
      setModels((prev) => prev.filter((x) => x.id !== confirmDel.id));
      if (justCreated && justCreated.id === confirmDel.id) setJustCreated(null);
      setViewer(null);
      setConfirmDel(null);
      say("Đã xoá ảnh khỏi Gallery cá nhân.");
    } catch (er) {
      say(er.message);
      if (er.status === 401) refreshAuth();
    } finally {
      setDeleting(false);
    }
  };

  const activeList = viewer ? (viewer.list === "model" ? models : photos) : [];
  const activeItem = viewer && activeList[viewer.index] ? activeList[viewer.index] : null;

  useEffect(() => {
    if (!activeItem) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setViewer(null);
      else if (e.key === "ArrowLeft")
        setViewer((v) =>
          v ? { ...v, index: (v.index - 1 + activeList.length) % activeList.length } : null,
        );
      else if (e.key === "ArrowRight")
        setViewer((v) => (v ? { ...v, index: (v.index + 1) % activeList.length } : null));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeItem, activeList.length]);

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
              Gallery cá nhân &amp; <span>AI Model</span>
            </h1>
            <p className="pg-lead">
              Lưu giữ riêng những khung hình bạn chụp từ Photo Booth và biến ảnh chân dung thành
              hình <b>Model Studio</b> chỉ với một chạm từ Prompt thiết lập sẵn trên Odoo.
            </p>
          </div>
          {user ? (
            <div className="pg-hero-side">
              <div className="hero-metrics" style={{ marginTop: 0 }}>
                <div className="hm-item">
                  <span className="hm-num">{photos.length}</span>
                  <span className="hm-label">Ảnh đã chụp</span>
                </div>
                <div className="hm-sep" aria-hidden="true" />
                <div className="hm-item">
                  <span className="hm-num">{models.length}</span>
                  <span className="hm-label">Model AI</span>
                </div>
              </div>
              <div className="pg-hero-acts">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => openBooth("camera")}
                >
                  <Icon name="camera" size={17} />
                  Chụp ảnh mới
                </button>
                <button
                  type="button"
                  className="btn btn-ghost-light"
                  onClick={() => openBooth("file")}
                >
                  <Icon name="upload" size={16} />
                  Chọn ảnh từ máy
                </button>
                {admin ? (
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ borderRadius: 999 }}
                    onClick={openAiConfigModal}
                  >
                    <Icon name="sparkle" size={16} />
                    Cấu hình Gemini &amp; Prompt
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </section>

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
                  <h2>Đăng nhập để mở Gallery</h2>
                </div>
              </div>
              <p className="pg-auth-sub">
                Gallery cá nhân được bảo mật riêng cho từng tài khoản Odoo của {BRAND.name}. Chỉ
                mình bạn mới xem, chụp lưu và tạo ảnh AI Model trong kho này.
              </p>
              <LoginForm onDone={(u) => say("Xin chào, " + u.name)} />
            </div>
          ) : (
            <div className="studio card pg-board">
              <div className="studio-tabs" role="tablist" aria-label="Danh mục Gallery cá nhân">
                <button
                  type="button"
                  role="tab"
                  id="pg-tab-photo"
                  aria-selected={tab === "photo"}
                  aria-controls="pg-pane-photo"
                  className={tab === "photo" ? "on" : undefined}
                  onClick={() => switchTab("photo")}
                >
                  <span className="studio-n">1</span>
                  <Icon name="camera" size={19} />
                  <span>
                    <b>
                      Ảnh đã chụp <span className="pg-tab-count">{photos.length}</span>
                    </b>
                    <small>Ảnh cá nhân lưu từ Photo Booth · Bấm Tạo Model dưới từng ảnh</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id="pg-tab-model"
                  aria-selected={tab === "model"}
                  aria-controls="pg-pane-model"
                  className={tab === "model" ? "on" : undefined}
                  onClick={() => switchTab("model")}
                >
                  <span className="studio-n">2</span>
                  <Icon name="sparkle" size={19} />
                  <span>
                    <b>
                      Model <span className="pg-tab-count">{models.length}</span>
                    </b>
                    <small>Hình AI được tạo tự động từ Prompt cấu hình trên Odoo</small>
                  </span>
                </button>
              </div>

              <div className="pg-pane">
                {loadErr ? (
                  <div className="empty sm">
                    <p>{loadErr}</p>
                    <button type="button" className="btn btn-outline btn-sm" onClick={loadGallery}>
                      Thử lại
                    </button>
                  </div>
                ) : null}

                {justCreated && tab === "photo" ? (
                  <div className="pg-just-banner" role="status">
                    <div className="pg-just-info">
                      <img src={justCreated.thumb} alt="Ảnh Model vừa tạo" />
                      <div>
                        <b>Ảnh AI Model mới của bạn đã sẵn sàng!</b>
                        <div style={{ fontSize: "13px", color: "var(--ink-2)" }}>
                          Đã lưu tự động vào tab Model của bạn.
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setJustCreated(null);
                        switchTab("model");
                      }}
                    >
                      <Icon name="sparkle" size={15} />
                      Xem ở tab Model
                    </button>
                  </div>
                ) : null}

                {/* TAB 1: ẢNH ĐÃ CHỤP */}
                <div
                  role="tabpanel"
                  id="pg-pane-photo"
                  aria-labelledby="pg-tab-photo"
                  hidden={tab !== "photo"}
                >
                  {loading && !photos.length ? (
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
                  ) : photos.length ? (
                    <div className="pg-grid">
                      {photos.map((p, idx) => {
                        const isGen = !!generating[p.id];
                        return (
                          <article
                            key={p.id}
                            className={"pg-card" + (isGen ? " is-generating" : "")}
                          >
                            <button
                              type="button"
                              className="pg-thumb-wrap"
                              onClick={() => setViewer({ list: "photo", index: idx })}
                              aria-label="Phóng to ảnh đã chụp"
                            >
                              <img
                                className="pg-img"
                                src={p.thumb}
                                alt="Ảnh cá nhân"
                                loading={idx < 6 ? "eager" : "lazy"}
                                decoding="async"
                              />
                              {isGen ? (
                                <span className="pg-gen-overlay">
                                  <i className="pg-spin" aria-hidden="true" />
                                  <span>AI đang tạo Model…</span>
                                </span>
                              ) : null}
                            </button>
                            <div className="pg-card-body">
                              <div className="pg-meta">
                                <span>
                                  <Icon name="clock" size={13} />
                                  {p.created ? p.created.slice(0, 16) : "Vừa chụp"}
                                </span>
                              </div>
                              <div className="pg-actions">
                                <button
                                  type="button"
                                  className="btn pg-btn-model"
                                  disabled={isGen}
                                  onClick={() => handleGenerateModel(p)}
                                >
                                  <Icon name="sparkle" size={15} />
                                  {isGen ? "Đang tạo…" : "Tạo Model"}
                                </button>
                                <button
                                  type="button"
                                  className="pg-icon-act"
                                  title="Tải ảnh về máy"
                                  aria-label="Tải ảnh về máy"
                                  onClick={() => downloadImage(p.src, `sgt-gallery-${p.id}.jpg`)}
                                >
                                  <Icon name="download" size={16} />
                                </button>
                                <button
                                  type="button"
                                  className="pg-icon-act del"
                                  title="Xoá ảnh này"
                                  aria-label="Xoá ảnh này"
                                  disabled={isGen}
                                  onClick={() => setConfirmDel(p)}
                                >
                                  <Icon name="trash" size={16} />
                                </button>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : !loadErr ? (
                    <div className="empty">
                      <span className="empty-ic">
                        <Icon name="camera" size={28} />
                      </span>
                      <h2>Chưa có ảnh nào trong Gallery cá nhân</h2>
                      <p>
                        Mở máy ảnh Photo Booth chụp một tấm hình và bấm <b>Lưu vào Gallery</b> để
                        bắt đầu tạo ảnh AI Model của riêng bạn.
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => openBooth("camera")}
                      >
                        <Icon name="camera" size={17} />
                        Mở máy ảnh chụp ngay
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* TAB 2: AI MODEL */}
                <div
                  role="tabpanel"
                  id="pg-pane-model"
                  aria-labelledby="pg-tab-model"
                  hidden={tab !== "model"}
                >
                  {loading && !models.length ? (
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
                  ) : models.length ? (
                    <div className="pg-grid">
                      {models.map((m, idx) => (
                        <article key={m.id} className="pg-card">
                          <button
                            type="button"
                            className="pg-thumb-wrap"
                            onClick={() => setViewer({ list: "model", index: idx })}
                            aria-label="Phóng to ảnh AI Model"
                          >
                            <img
                              className="pg-img"
                              src={m.thumb}
                              alt="Ảnh AI Model"
                              loading={idx < 6 ? "eager" : "lazy"}
                              decoding="async"
                            />
                            <span className="pg-badge">
                              <Icon name="sparkle" size={12} />
                              AI Model
                            </span>
                            {m.sourceThumb ? (
                              <span className="pg-src-pip" title="Ảnh chụp gốc">
                                <img src={m.sourceThumb} alt="Ảnh gốc" loading="lazy" />
                              </span>
                            ) : null}
                          </button>
                          <div className="pg-card-body">
                            <div className="pg-meta">
                              <span>
                                <Icon name="clock" size={13} />
                                {m.created ? m.created.slice(0, 16) : "Vừa tạo"}
                              </span>
                            </div>
                            <div className="pg-actions">
                              <button
                                type="button"
                                className="btn btn-outline pg-btn-dl"
                                onClick={() => downloadImage(m.src, `sgt-ai-model-${m.id}.png`)}
                              >
                                <Icon name="download" size={15} />
                                Tải Model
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
                  ) : !loadErr ? (
                    <div className="empty">
                      <span className="empty-ic">
                        <Icon name="sparkle" size={28} />
                      </span>
                      <h2>Chưa có ảnh AI Model nào</h2>
                      <p>
                        {photos.length
                          ? "Chọn một tấm ảnh ở tab Ảnh đã chụp rồi bấm nút “✨ Tạo Model” ngay bên dưới ảnh để AI khởi tạo cho bạn."
                          : "Hãy chụp một tấm ảnh vào Gallery trước, sau đó bấm nút “✨ Tạo Model” dưới ảnh."}
                      </p>
                      {photos.length ? (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => switchTab("photo")}
                        >
                          <Icon name="image" size={16} />
                          Sang chọn ảnh để tạo Model
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => openBooth("camera")}
                        >
                          <Icon name="camera" size={17} />
                          Chụp ảnh ngay
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Lightbox phóng to ảnh */}
      {activeItem ? (
        <div
          className="pg-lb"
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh phóng to"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setViewer(null);
          }}
        >
          <div className="pg-lb-top">
            <div className="pg-lb-title">
              <Icon name={activeItem.tab === "model" ? "sparkle" : "camera"} size={17} />
              <span>
                {activeItem.tab === "model" ? "Ảnh AI Model" : "Ảnh chụp cá nhân"}
                {activeItem.created ? " · " + activeItem.created.slice(0, 16) : ""}
              </span>
            </div>
            <button
              type="button"
              className="icon-btn"
              style={{ background: "rgba(255,255,255,0.16)", color: "#fff" }}
              aria-label="Đóng"
              onClick={() => setViewer(null)}
            >
              <Icon name="x" size={19} />
            </button>
          </div>
          <div
            className="pg-lb-stage"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setViewer(null);
            }}
          >
            {activeList.length > 1 ? (
              <button
                type="button"
                className="pg-lb-nav prev"
                aria-label="Ảnh trước"
                onClick={() =>
                  setViewer((v) => ({
                    ...v,
                    index: (v.index - 1 + activeList.length) % activeList.length,
                  }))
                }
              >
                <Icon name="prev" size={22} />
              </button>
            ) : null}
            <img src={activeItem.src} alt="" />
            {activeList.length > 1 ? (
              <button
                type="button"
                className="pg-lb-nav next"
                aria-label="Ảnh tiếp theo"
                onClick={() =>
                  setViewer((v) => ({
                    ...v,
                    index: (v.index + 1) % activeList.length,
                  }))
                }
              >
                <Icon name="next" size={22} />
              </button>
            ) : null}
          </div>
          <div className="pg-lb-foot">
            {activeItem.tab === "photo" ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!!generating[activeItem.id]}
                onClick={() => {
                  const target = activeItem;
                  setViewer(null);
                  handleGenerateModel(target);
                }}
              >
                <Icon name="sparkle" size={16} />
                {generating[activeItem.id] ? "Đang tạo Model…" : "Tạo Model từ ảnh này"}
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost-light"
              onClick={() =>
                downloadImage(
                  activeItem.src,
                  activeItem.tab === "model"
                    ? `sgt-ai-model-${activeItem.id}.png`
                    : `sgt-gallery-${activeItem.id}.jpg`,
                )
              }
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
        title="Xoá ảnh khỏi Gallery?"
        sub={
          confirmDel && confirmDel.tab === "model"
            ? "Ảnh AI Model này sẽ bị xoá vĩnh viễn khỏi Gallery cá nhân của bạn."
            : "Tấm ảnh này sẽ bị xoá vĩnh viễn khỏi Gallery cá nhân của bạn."
        }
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

      {/* Hộp Cấu hình Gemini AI & Prompt lưu trực tiếp lên Odoo (Chỉ Quản trị viên thấy) */}
      <Modal
        open={admin && cfgOpen}
        onClose={() => !cfgBusy && setCfgOpen(false)}
        title="Cấu hình Gemini AI & Prompt (Odoo)"
        sub="Thông tin API Key, Model và Prompt bên dưới được mã hoá và lưu trực tiếp trên hệ thống Odoo (đồng bộ với Photo Album › Configuration)."
      >
        <form className="form" onSubmit={handleSaveAiConfig} noValidate>
          <label className="fld">
            Gemini API Key
            <span className="pass">
              <input
                type={cfgShowKey ? "text" : "password"}
                value={cfgKey}
                onChange={(e) => setCfgKey(e.target.value)}
                autoComplete="off"
                spellCheck="false"
                placeholder={
                  aiStatus && aiStatus.hasKey
                    ? `Đã lưu trên Odoo (${aiStatus.maskedKey}) — bỏ trống nếu giữ nguyên`
                    : "AIzaSy..."
                }
              />
              <button
                type="button"
                className="link-btn"
                onClick={() => setCfgShowKey((s) => !s)}
                aria-pressed={cfgShowKey}
              >
                {cfgShowKey ? "Ẩn" : "Hiện"}
              </button>
            </span>
            <small className="pg-cfg-hint">
              Lấy khoá tại Google AI Studio (aistudio.google.com).
            </small>
          </label>
          <label className="fld">
            Gemini Image Model
            <input
              type="text"
              value={cfgModel}
              onChange={(e) => setCfgModel(e.target.value)}
              placeholder="gemini-2.5-flash-image"
            />
          </label>
          <label className="fld">
            Prompt tạo ảnh AI Model (áp dụng khi bấm “Tạo Model”)
            <textarea
              rows={5}
              value={cfgPrompt}
              onChange={(e) => setCfgPrompt(e.target.value)}
              placeholder="Nhập câu lệnh Prompt biến ảnh chụp của thành viên thành ảnh Model..."
            />
          </label>
          {cfgOk ? <p className="pg-cfg-ok">{cfgOk}</p> : null}
          {cfgErr ? (
            <p className="form-err" role="alert">
              {cfgErr}
            </p>
          ) : null}
          <div className="form-actions" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-outline"
              disabled={cfgBusy}
              onClick={handleTestAiConfig}
            >
              Kiểm tra kết nối
            </button>
            <button type="submit" className="btn btn-primary" disabled={cfgBusy}>
              <Icon name="check" size={16} />
              {cfgBusy ? "Đang lưu…" : "Lưu lên Odoo"}
            </button>
          </div>
        </form>
      </Modal>

      <Footer
        say={say}
        photos={[...models, ...photos].map((x) => x.thumb).slice(0, 4)}
      />
      {user ? <CameraFab onClick={() => openBooth("camera")} /> : null}

      {booth.open ? (
        <Suspense fallback={null}>
          <Booth
            open={booth.open}
            mode={booth.mode}
            seq={booth.seq}
            title=""
            onClose={closeBooth}
            say={say}
            events={events}
            onPersonalSaved={(item) => {
              setPhotos((prev) => [item, ...prev.filter((x) => x.id !== item.id)]);
              switchTab("photo");
            }}
          />
        </Suspense>
      ) : null}

      <Toast st={toast} />
    </>
  );
}

