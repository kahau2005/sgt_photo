/* Form tải ảnh lên một sự kiện: chọn / kéo thả nhiều ảnh → thu nhỏ ngay trên máy → gửi lần lượt từng ảnh (POST /api/su-kien/:id/anh).
   Họ tên + phòng ban được nhớ trong localStorage cho lần sau. */
import { useEffect, useRef, useState } from "react";
import { fpost } from "../lib/api.js";
import { prepare } from "../lib/image.js";
import { readStore, writeStore } from "../lib/env.js";
import { dateRange } from "../lib/format.js";
import { PHOTO } from "../config.js";
import { confetti, flash } from "./fx.jsx";
import Icon from "./Icon.jsx";

const PREF = "st_staff";
const IMG_RE = /\.(jpe?g|png|webp|hei[cf])$/i;
let seq = 0;

/**
 * eventId: sự kiện nhận ảnh. events + onEventChange: hiện ô chọn sự kiện (trang chủ); onNewEvent: nút "Thêm sự kiện".
 * departments: gợi ý phòng ban. albumLink: hiện liên kết "Xem album" sau khi tải xong. onUploaded(eventId, photos)
 */
export default function UploadForm({
  eventId,
  events,
  onEventChange,
  onNewEvent,
  departments,
  albumLink,
  onUploaded,
}) {
  const pref = useRef(readStore("localStorage", PREF, {})).current || {};
  const [name, setName] = useState(pref.name || "");
  const [dept, setDept] = useState(pref.dept || "");
  const [caption, setCaption] = useState("");
  const [items, setItems] = useState(
    [],
  ); /* { key, file, st: wait|prep|ready|bad|up|done|fail, prep, url, msg } */
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState(null);
  const [drag, setDrag] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const alive = useRef(true);
  const nameRef = useRef(null),
    hpRef = useRef(null),
    btnRef = useRef(null);

  const patch = (key, v) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...v } : i)));

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      itemsRef.current.forEach((i) => i.url && URL.revokeObjectURL(i.url));
    };
  }, []);

  /* xử lý lần lượt từng ảnh vừa chọn (thu nhỏ + tạo ảnh xem trước) */
  useEffect(() => {
    if (items.some((i) => i.st === "prep")) return;
    const next = items.find((i) => i.st === "wait");
    if (!next) return;
    patch(next.key, { st: "prep" });
    prepare(next.file, PHOTO).then(
      (p) => {
        const url = URL.createObjectURL(p.thumb);
        if (!alive.current || !itemsRef.current.some((i) => i.key === next.key)) {
          URL.revokeObjectURL(url);
          return;
        }
        patch(next.key, { st: "ready", prep: p, url });
      },
      (e) => {
        if (alive.current) patch(next.key, { st: "bad", msg: e.message });
      },
    );
  }, [items]);

  const addFiles = (fl) => {
    const arr = Array.from(fl || []).filter((f) => /^image\//.test(f.type) || IMG_RE.test(f.name));
    if (!arr.length) {
      setErr("Chỉ nhận tệp ảnh (JPG, PNG, WebP).");
      return;
    }
    const room = Math.max(0, PHOTO.maxBatch - itemsRef.current.length);
    setResult(null);
    setErr(
      arr.length > room
        ? `Mỗi lần tải tối đa ${PHOTO.maxBatch} ảnh, đã bỏ bớt ${arr.length - room} ảnh.`
        : "",
    );
    setItems((list) => [
      ...list,
      ...arr.slice(0, room).map((file) => ({ key: ++seq, file, st: "wait" })),
    ]);
  };
  const remove = (key) => {
    const it = itemsRef.current.find((i) => i.key === key);
    if (it && it.url) URL.revokeObjectURL(it.url);
    setItems((list) => list.filter((i) => i.key !== key));
  };
  const clearAll = () => {
    itemsRef.current.forEach((i) => i.url && URL.revokeObjectURL(i.url));
    setItems([]);
    setErr("");
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    setResult(null);
    const ev = eventId,
      nm = name.trim().replace(/\s+/g, " "),
      dp = dept.trim();
    if (!ev) {
      setErr("Hãy chọn sự kiện bạn đã tham gia.");
      return;
    }
    if (nm.length < 2) {
      setErr("Hãy nhập họ và tên nhân sự.");
      nameRef.current.focus();
      return;
    }
    const list = itemsRef.current;
    if (list.some((i) => i.st === "wait" || i.st === "prep")) {
      setErr("Ảnh đang được xử lý, bạn chờ vài giây nhé.");
      return;
    }
    const todo = list.filter((i) => i.st === "ready" || i.st === "fail");
    if (!todo.length) {
      setErr("Hãy chọn ít nhất một ảnh hợp lệ.");
      return;
    }
    writeStore("localStorage", PREF, { name: nm, dept: dp });
    setBusy(true);
    const uploaded = [],
      doneKeys = new Set();
    let lastErr = "";
    for (const it of todo) {
      if (!alive.current) return;
      patch(it.key, { st: "up", msg: "" });
      const fd = new FormData();
      fd.append("name", nm);
      fd.append("dept", dp);
      fd.append("caption", caption.trim());
      fd.append("w", it.prep.w);
      fd.append("h", it.prep.h);
      fd.append("website", hpRef.current.value);
      fd.append("photo", it.prep.photo, "photo.jpg");
      fd.append("thumb", it.prep.thumb, "thumb.jpg");
      try {
        const r = await fpost("/api/su-kien/" + encodeURIComponent(ev) + "/anh", fd);
        patch(it.key, { st: "done" });
        doneKeys.add(it.key);
        if (r.photo) uploaded.push(r.photo);
      } catch (er) {
        patch(it.key, { st: "fail", msg: er.message });
        lastErr = er.message;
        if (er.status === 404 || er.status === 422)
          break; /* sự kiện không còn / thông tin sai: dừng, không thử tiếp từng ảnh */
      }
    }
    if (!alive.current) return;
    setBusy(false);
    todo.forEach((i) => {
      if (doneKeys.has(i.key) && i.url) URL.revokeObjectURL(i.url);
    });
    setItems((l) => l.filter((i) => !doneKeys.has(i.key)));
    const left = todo.length - doneKeys.size;
    if (doneKeys.size) {
      const r = btnRef.current && btnRef.current.getBoundingClientRect();
      flash();
      confetti(r ? r.left + r.width / 2 : innerWidth / 2, r ? r.top : innerHeight / 2);
      setResult({ count: doneKeys.size, ev });
      if (!left) setCaption("");
      if (onUploaded) onUploaded(ev, uploaded);
    }
    if (left) setErr(`${left} ảnh chưa tải lên được: ${lastErr} Bấm “Tải lên” để thử lại.`);
  };

  const n = (c) => items.filter((i) => c.includes(i.st)).length;
  const ready = n(["ready", "fail"]),
    pending = n(["wait", "prep"]),
    bad = n(["bad"]);
  const sending = n(["up"]),
    sent = n(["done"]),
    total = sending + sent + n(["fail"]) + (busy ? n(["ready"]) : 0);
  const evName = events && result ? (events.find((x) => x.id === result.ev) || {}).name : "";

  return (
    <form className="form up-form" onSubmit={submit} noValidate autoComplete="off">
      <div className="up-cols">
        <div className="up-fields form">
          {events ? (
            <div className="fld">
              <span className="fld-row">
                <label htmlFor="up-ev">
                  Sự kiện <em>*</em>
                </label>
                {onNewEvent ? (
                  <button type="button" className="link-btn" onClick={onNewEvent}>
                    <Icon name="plus" size={14} />
                    Thêm sự kiện
                  </button>
                ) : null}
              </span>
              <select
                id="up-ev"
                value={eventId || ""}
                onChange={(e) => onEventChange(e.target.value)}
                disabled={busy}
              >
                <option value="">— Chọn sự kiện đã tham gia —</option>
                {events.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name + " · " + dateRange(x.start, x.end)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="row2">
            <label className="fld">
              Họ và tên nhân sự <em>*</em>
              <input
                ref={nameRef}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                autoComplete="name"
                disabled={busy}
              />
            </label>
            <label className="fld">
              Phòng ban
              <input
                value={dept}
                onChange={(e) => setDept(e.target.value)}
                maxLength={60}
                list="dl-dept"
                disabled={busy}
              />
            </label>
          </div>
          <datalist id="dl-dept">
            {(departments || []).map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
          <label className="fld">
            Ghi chú cho ảnh <i>(tuỳ chọn, áp dụng cho cả lượt tải này)</i>
            <input
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={200}
              placeholder="Ví dụ: Gian hàng ngày khai mạc"
              disabled={busy}
            />
          </label>
          <p className="up-note">
            <Icon name="lock" size={14} />
            Ảnh tự thu gọn và được xoá thông tin vị trí (GPS) ngay trên máy trước khi gửi.
          </p>
        </div>
        <div className="up-media form">
          <label
            className={"drop" + (drag ? " on" : "") + (busy ? " off" : "")}
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy) setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              if (!busy) addFiles(e.dataTransfer.files);
            }}
          >
            <input
              type="file"
              multiple
              accept="image/*"
              disabled={busy}
              onChange={(e) => {
                addFiles(e.currentTarget.files);
                e.currentTarget.value = "";
              }}
            />
            <span className="drop-ic">
              <Icon name="upload" size={22} />
            </span>
            <b>Kéo thả ảnh vào đây hoặc bấm để chọn</b>
            <small>
              JPG, PNG, WebP · tối đa {PHOTO.maxBatch} ảnh mỗi lần · tự thu gọn còn {PHOTO.maxEdge}
              px
            </small>
          </label>

          {items.length ? (
            <>
              <ul className="up-list">
                {items.map((i) => (
                  <li
                    key={i.key}
                    className={"up-item s-" + i.st}
                    title={i.msg ? i.file.name + ": " + i.msg : i.file.name}
                  >
                    {i.url ? (
                      <img src={i.url} alt="" />
                    ) : (
                      <span className="up-ph">
                        <Icon name="image" size={18} />
                      </span>
                    )}
                    {i.st === "wait" || i.st === "prep" || i.st === "up" ? (
                      <span className="spin" aria-hidden="true" />
                    ) : null}
                    {i.st === "done" ? (
                      <span className="up-badge ok">
                        <Icon name="check" size={14} />
                      </span>
                    ) : null}
                    {i.st === "bad" || i.st === "fail" ? (
                      <span className="up-badge bad">
                        <Icon name="alert" size={14} />
                      </span>
                    ) : null}
                    {!busy ? (
                      <button
                        type="button"
                        className="up-rm"
                        aria-label={"Bỏ ảnh " + i.file.name}
                        onClick={() => remove(i.key)}
                      >
                        <Icon name="x" size={12} />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
              <div className="up-sum">
                <span>
                  {busy
                    ? `Đang tải ${Math.min(sent + 1, total)}/${total} ảnh…`
                    : `${ready} ảnh sẵn sàng` +
                      (pending ? ` · đang xử lý ${pending}` : "") +
                      (bad ? ` · ${bad} ảnh không đọc được (sẽ bỏ qua)` : "")}
                </span>
                {!busy ? (
                  <button type="button" className="link-btn" onClick={clearAll}>
                    Bỏ chọn tất cả
                  </button>
                ) : null}
              </div>
              {busy ? (
                <div className="bar" aria-hidden="true">
                  <i style={{ width: (total ? (sent / total) * 100 : 0) + "%" }} />
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      <input
        className="hp"
        name="website"
        ref={hpRef}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
      />
      <p className="form-err" role="alert">
        {err}
      </p>
      {result ? (
        <div className="form-ok" role="status">
          <Icon name="check" size={18} />
          <span>
            Đã tải lên {result.count} ảnh{evName ? <> vào album “{evName}”</> : null}. Cảm ơn bạn!
          </span>
          {albumLink ? (
            <a
              href={
                "/su-kien/" +
                result.ev +
                "?nguoi=" +
                encodeURIComponent(name.trim().replace(/\s+/g, " "))
              }
            >
              Xem ảnh của bạn <Icon name="right" size={14} />
            </a>
          ) : null}
        </div>
      ) : null}
      <div className="form-actions">
        <button
          type="submit"
          ref={btnRef}
          className="btn btn-primary btn-shine"
          disabled={busy || pending > 0 || !ready}
        >
          <Icon name="upload" size={16} />
          {busy ? "Đang tải lên…" : ready ? `Tải lên ${ready} ảnh` : "Tải lên"}
        </button>
      </div>
    </form>
  );
}
