/* Khung chung của các trang: thanh đầu trang (đăng nhập / tài khoản), chân trang, hộp đăng nhập */
import { thumbnail } from "../lib/thumbnail.js";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BRAND, VENUE } from "../config.js";
import { login, logout, useAuth } from "../lib/auth.js";
import { FX_KEY, lite, reduce, writeStore } from "../lib/env.js";
import Icon from "./Icon.jsx";
import Logo from "./Logo.jsx";
import Modal from "./Modal.jsx";

const OPEN_LOGIN = "st:login";
/** Mở hộp đăng nhập dùng chung của trang. */
export const openLogin = () => window.dispatchEvent(new Event(OPEN_LOGIN));

/** nav: [[href, nhãn, chỉ admin?]]; cta: nút chính chỉ admin thấy { label, icon, onClick | href }; say: thông báo */
export function Header({ nav, cta, say }) {
  const { user, admin } = useAuth();
  return (
    <header className="site-head">
      <div className="wrap head-row">
        <a className="brand" href="/" aria-label={BRAND.name + " · Trang chủ"}>
          <Logo />
        </a>
        <nav className="head-nav" aria-label="Điều hướng chính">
          {nav
            .filter((n) => admin || !n[2])
            .map(([href, label]) => (
              <a key={href} href={href}>
                {label}
              </a>
            ))}
        </nav>
        <div className="head-acts">
          {admin && cta ? (
            cta.href ? (
              <a className="btn btn-primary btn-sm" href={cta.href}>
                <Icon name={cta.icon || "upload"} size={16} />
                {cta.label}
              </a>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" onClick={cta.onClick}>
                <Icon name={cta.icon || "upload"} size={16} />
                {cta.label}
              </button>
            )
          ) : null}
          {user ? (
            <span className="acct">
              <a
                href="/gallery"
                className="acct-chip"
                style={{ textDecoration: "none" }}
                title={user.login + " · Mở Gallery cá nhân & AI Model"}
              >
                <Icon name="sparkle" size={15} />
                <span className="acct-nm">{user.name}</span>
              </a>
              <button
                type="button"
                className="icon-btn acct-out"
                aria-label="Đăng xuất"
                title="Đăng xuất"
                onClick={() =>
                  logout().then(() => {
                    if (say) say("Đã đăng xuất");
                  })
                }
              >
                <Icon name="logout" size={17} />
              </button>
            </span>
          ) : (
            <button type="button" className="btn btn-sm btn-login" onClick={openLogin}>
              <Icon name="user" size={16} />
              Đăng nhập
            </button>
          )}
        </div>
      </div>
      <span className="sp-bar" aria-hidden="true" />
    </header>
  );
}

/** Chân trang: mép trên là dải phim (lỗ răng cưa chạy chậm như phim đang quay), nền đỏ thương hiệu, nội dung căn giữa
    (logo, giới thiệu, địa chỉ SECC, link nhanh), dòng cuối mảnh. Trang trí: dải phim nghiêng chứa ảnh sự kiện gần đây (góc trái),
    vòng ống kính mờ xoay chậm (góc phải). photos: ảnh nhỏ cho dải phim (trống thì để khung tối) */
export function Footer({ say, photos = [] }) {
  const { user, admin } = useAuth();
  const pics = photos.filter(Boolean).slice(0, 4);
  return (
    <footer className="site-foot">
      <div className="foot-film" aria-hidden="true" />
      <div className="foot-deco" aria-hidden="true">
        <div className="foot-strip">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              style={pics[i] ? { backgroundImage: `url("${thumbnail(pics[i])}")` } : undefined}
            />
          ))}
        </div>
        <div className="foot-lens">
          <i />
        </div>
      </div>
      <div className="wrap foot-main">
        <a className="brand foot-logo" href="/" aria-label={BRAND.name + " · Trang chủ"}>
          <Logo />
        </a>
        <p className="foot-tag">
          Lưu giữ khoảnh khắc đội ngũ {BRAND.name} tại hội chợ, triển lãm và hội nghị ở{" "}
          {VENUE.short}.
        </p>
        <p className="foot-addr">
          <Icon name="pin" size={15} />
          <span>
            <b>{VENUE.short}</b> · {VENUE.address}
          </span>
          <a href={VENUE.map} target="_blank" rel="noopener">
            Bản đồ <Icon name="right" size={13} />
          </a>
        </p>
        <nav className="foot-nav" aria-label="Liên kết nhanh">
          <a href="/#su-kien">Sự kiện</a>
          <a href="/#chup-anh">Chụp ảnh</a>
          <a href="/gallery">Gallery cá nhân</a>
          {admin ? <a href="/#quan-tri">Quản trị</a> : null}
        </nav>
      </div>
      <div className="wrap foot-bar">
        <span>
          © {new Date().getFullYear()} {BRAND.name} · Lưu hành nội bộ
        </span>
        <span className="foot-tools">
          {reduce ? null : (
            <button
              type="button"
              className="foot-admin"
              title="Máy chạy chậm thì chọn Nhẹ để tắt các chuyển động chạy liên tục"
              onClick={() => {
                writeStore("localStorage", FX_KEY, lite ? "full" : "lite");
                location.reload();
              }}
            >
              Hiệu ứng: {lite ? "Nhẹ" : "Đầy đủ"}
            </button>
          )}
          {user ? (
            <button
              type="button"
              className="foot-admin on"
              onClick={() => logout().then(() => say("Đã đăng xuất"))}
            >
              <Icon name="logout" size={14} />
              Đăng xuất ({user.name})
            </button>
          ) : (
            <button type="button" className="foot-admin" onClick={openLogin}>
              <Icon name="lock" size={14} />
              Đăng nhập bằng tài khoản Odoo
            </button>
          )}
        </span>
      </div>
      {/* Đưa hộp thoại ra ngoài footer để animation vẫn chạy khi footer khuất. */}
      {createPortal(<LoginModal say={say} />, document.body)}
    </footer>
  );
}

/** Hộp đăng nhập: mở bằng openLogin() từ bất kỳ đâu trên trang */
function LoginModal({ say }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(OPEN_LOGIN, on);
    return () => window.removeEventListener(OPEN_LOGIN, on);
  }, []);
  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title="Đăng nhập"
      sub="Dùng email và mật khẩu Odoo của Saigon Trade. Đăng nhập để chia sẻ ảnh vào album; xem ảnh không cần đăng nhập."
    >
      <LoginForm
        onDone={(u) => {
          setOpen(false);
          say("Xin chào, " + u.name);
        }}
      />
    </Modal>
  );
}

/** Form đăng nhập bằng tài khoản Odoo (dùng ở hộp đăng nhập và trong photo booth) */
export function LoginForm({ onDone, autoFocus = true }) {
  const [name, setName] = useState("");
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = (e) => {
    e.preventDefault();
    if (busy) return;
    if (!name.trim() || !pass) {
      setErr("Hãy nhập email và mật khẩu Odoo.");
      return;
    }
    setBusy(true);
    setErr("");
    login(name.trim(), pass).then(
      (u) => {
        setBusy(false);
        onDone(u);
      },
      (er) => {
        setBusy(false);
        setErr(er.message);
        setPass("");
      },
    );
  };
  return (
    <form className="form" onSubmit={submit} noValidate>
      <label className="fld">
        Email Odoo
        <input
          type="email"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck="false"
          autoFocus={autoFocus}
          placeholder="ten@saigontrade.vn"
        />
      </label>
      <label className="fld">
        Mật khẩu
        <span className="pass">
          <input
            type={show ? "text" : "password"}
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            autoComplete="current-password"
          />
          <button
            type="button"
            className="link-btn"
            onClick={() => setShow((s) => !s)}
            aria-pressed={show}
          >
            {show ? "Ẩn" : "Hiện"}
          </button>
        </span>
      </label>
      <p className="form-err" role="alert">
        {err}
      </p>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <Icon name="lock" size={16} />
          {busy ? "Đang kiểm tra…" : "Đăng nhập"}
        </button>
      </div>
    </form>
  );
}
