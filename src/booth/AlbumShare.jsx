import { useState } from "react";
import Icon from "../ui/Icon.jsx";
import { LoginForm } from "../ui/Chrome.jsx";
import { useAuth, refreshAuth } from "../lib/auth.js";
import { BRAND } from "../config.js";
import { GEN_ERR, NET_ERR, PAGE } from "../lib/api.js";

export function upload(url, form, onPct) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.timeout = 300000;
    Object.entries(PAGE).forEach(([k, v]) => x.setRequestHeader(k, v));
    x.upload.onprogress = (e) => {
      if (e.lengthComputable) onPct(e.loaded / e.total);
    };
    x.onload = () => {
      let d = {};
      try {
        d = JSON.parse(x.responseText);
      } catch (e) {
        /* không phải JSON */
      }
      if (x.status >= 200 && x.status < 300) resolve(d);
      else
        reject(
          Object.assign(new Error(typeof d.detail === "string" ? d.detail : GEN_ERR), {
            status: x.status,
          }),
        );
    };
    x.onerror = () => reject(new Error(NET_ERR));
    x.ontimeout = () =>
      reject(new Error("Quá thời gian tải lên, bạn kiểm tra mạng rồi thử lại nhé."));
    x.send(form);
  });
}

export default function AlbumShare({
  getResult,
  kind,
  events: list,
  live,
  defaultEvId,
  onClose,
  onDone,
  say,
}) {
  const { user } = useAuth();
  const [ev, setEv] = useState(() => {
    if (defaultEvId && list.some((e) => e.id === defaultEvId)) return defaultEvId;
    if (live) return live.id;
    const d = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }),
      past = list.find((e) => e.start <= d);
    return (past || list[0] || {}).id || "";
  });
  const [pct, setPct] = useState(-1);
  const [err, setErr] = useState("");
  const what = kind === "video" ? "video" : "ảnh";

  const send = () => {
    const r = getResult();
    if (!r || !ev || pct >= 0) return;
    const f = new FormData();
    f.append("w", String(r.w));
    f.append("h", String(r.h));
    f.append("file", r.blob, r.name);
    setErr("");
    setPct(0);
    upload("/api/su-kien/" + encodeURIComponent(ev) + "/booth", f, (p) =>
      setPct(Math.min(99, Math.round(p * 100))),
    ).then(
      (d) => {
        setPct(-1);
        const e = list.find((x) => x.id === ev);
        say(
          `Đã chia sẻ ${what} vào album “${e ? e.name : ev}”` +
            (d.odoo ? " (đã lưu vào Odoo)" : ""),
        );
        onDone(ev, d.photo);
      },
      (er) => {
        setPct(-1);
        setErr(er.message);
        if (er.status === 401) refreshAuth();
      },
    );
  };

  return (
    <div className="bx-sheet" role="dialog" aria-modal="true" aria-labelledby="bxShT">
      <div className="bx-sheet-hd">
        <h3 id="bxShT">
          <Icon name="folder" size={18} />
          Chia sẻ vào album
        </h3>
        <button type="button" className="icon-btn" aria-label="Đóng" onClick={onClose}>
          <Icon name="x" size={18} />
        </button>
      </div>
      {!user ? (
        <>
          <p className="bx-sheet-sub">
            Đăng nhập bằng tài khoản Odoo của {BRAND.name} để chia sẻ {what} này vào album.{" "}
            {what[0].toUpperCase() + what.slice(1)} sẽ hiện trên album web và được lưu vào Odoo, ghi
            tên bạn là người đăng.
          </p>
          <LoginForm onDone={(u) => say("Xin chào, " + u.name)} />
        </>
      ) : !list.length ? (
        <p className="bx-sheet-sub">Chưa có buổi sự kiện nào để chia sẻ vào.</p>
      ) : (
        <div className="form">
          <label className="fld">
            Buổi sự kiện
            <select value={ev} onChange={(e) => setEv(e.target.value)} disabled={pct >= 0}>
              {list.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                  {live && e.id === live.id ? " (đang diễn ra)" : ""}
                </option>
              ))}
            </select>
          </label>
          <p className="bx-sheet-who">
            <Icon name="user" size={15} />
            Người đăng: <b>{user.name}</b>
          </p>
          {pct >= 0 ? (
            <div className="bar" aria-label="Đang gửi">
              <i style={{ width: pct + "%" }} />
            </div>
          ) : null}
          <p className="form-err" role="alert">
            {err}
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={send}
              disabled={pct >= 0 || !ev}
            >
              <Icon name="upload" size={16} />
              {pct >= 99
                ? "Đang lưu lên đám mây..."
                : pct >= 0
                  ? `Đang gửi ${pct}%`
                  : `Gửi ${what} vào album`}
            </button>
          </div>
          <p className="bx-sheet-sub sm">
            {what[0].toUpperCase() + what.slice(1)} sẽ hiện trên album web của buổi đã chọn và được
            lưu vào Odoo.
          </p>
        </div>
      )}
    </div>
  );
}
