/* Form "Thêm buổi đi sự kiện" (POST /api/su-kien, rồi POST /api/su-kien/:id/anh-bia?muc=<id> cho từng ảnh bìa đã chọn).
   Một buổi = một ngày + giờ bắt đầu / kết thúc, gồm một hoặc nhiều sự kiện; mỗi sự kiện có tên, sảnh (không bắt buộc,
   chọn được nhiều; "Khác…" để gõ thêm, cách nhau dấu phẩy), đơn vị tổ chức, mô tả, ảnh bìa riêng. Ảnh tải lên thuộc cả buổi */
import { useEffect, useRef, useState } from "react";
import { fpost, jpost } from "../lib/api.js";
import { prepare } from "../lib/image.js";
import { COUNTDOWN, VENUE } from "../config.js";
import { isoWeek } from "../lib/format.js";
import Icon from "./Icon.jsx";

/* ảnh bìa thu nhỏ trên trình duyệt, cùng cỡ với ảnh bìa lấy từ thư mục (server/folder-photos.js) */
const COVER = { maxEdge: 2400, thumbEdge: 900, quality: 0.88 };
const MAX_ITEMS = 10;
let seq = 0;
const blank = (fresh) => ({
  key: ++seq,
  fresh,
  name: "",
  halls: [],
  showOther: false,
  other: "",
  organizer: "",
  desc: "",
  cover: null,
});
const hallsOfItem = (x) => [
  ...new Set([
    ...x.halls,
    ...(x.showOther
      ? x.other
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : []),
  ]),
];
const dmy = (s) => s.split("-").reverse().join("/");

/** Một sự kiện trong buổi. cover: { url (xem trước), prep (ảnh đã thu nhỏ, null khi đang xử lý) } */
function ItemFields({ x, n, many, halls, busy, onPatch, onRemove, onPick }) {
  const fileRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const set = (k) => (e) => onPatch({ [k]: e.target.value });
  const toggle = (h) =>
    onPatch({ halls: x.halls.includes(h) ? x.halls.filter((v) => v !== h) : [...x.halls, h] });
  const preparing = !!x.cover && !x.cover.prep;
  const hid = "ef-halls-" + x.key;
  return (
    <div className="ef-item" role="group" aria-labelledby={"ef-n-" + x.key}>
      <div className="ef-item-h">
        <b id={"ef-n-" + x.key}>
          <span>{n}</span>
          {many ? "Sự kiện " + n : "Sự kiện"}
        </b>
        {many ? (
          <button type="button" className="link-btn" disabled={busy} onClick={onRemove}>
            <Icon name="trash" size={14} />
            Bỏ sự kiện này
          </button>
        ) : null}
      </div>
      <div className="ef-item-b">
        <div className="ef-col">
          <label className="fld">
            Tên sự kiện <em>*</em>
            <input
              value={x.name}
              onChange={set("name")}
              maxLength={120}
              placeholder="Ví dụ: Triển lãm Thực phẩm & Đồ uống 2026"
              autoFocus={x.fresh}
            />
          </label>
          <div className="fld">
            <span id={hid}>
              Sảnh tại {VENUE.short} <i>(chọn một hoặc nhiều, không bắt buộc)</i>
            </span>
            <div className="chips hall-chips" role="group" aria-labelledby={hid}>
              {halls.map((h) => (
                <button
                  key={h}
                  type="button"
                  className={"chip" + (x.halls.includes(h) ? " on" : "")}
                  aria-pressed={x.halls.includes(h)}
                  onClick={() => toggle(h)}
                >
                  {x.halls.includes(h) ? <Icon name="check" size={14} /> : null}
                  {h}
                </button>
              ))}
              <button
                type="button"
                className={"chip" + (x.showOther ? " on" : "")}
                aria-pressed={x.showOther}
                onClick={() => onPatch({ showOther: !x.showOther })}
              >
                {x.showOther ? <Icon name="check" size={14} /> : <Icon name="plus" size={14} />}
                Khác…
              </button>
            </div>
            {x.showOther ? (
              <input
                className="hall-other"
                value={x.other}
                onChange={set("other")}
                maxLength={200}
                aria-label="Sảnh hoặc khu vực khác"
                placeholder="Tên sảnh / khu vực khác, cách nhau bằng dấu phẩy"
              />
            ) : null}
          </div>
          <label className="fld">
            Đơn vị tổ chức
            <input
              value={x.organizer}
              onChange={set("organizer")}
              maxLength={120}
              placeholder="Ví dụ: Vinexad"
            />
          </label>
        </div>
        <div className="ef-col">
          <div className="fld">
            <span>
              Ảnh bìa <i>(tuỳ chọn, poster hoặc ảnh đại diện sự kiện)</i>
            </span>
            {x.cover ? (
              <div className="cover-pick">
                <span className="cover-pv">
                  <img
                    src={x.cover.url}
                    alt={"Ảnh bìa đã chọn cho " + (x.name || "sự kiện " + n)}
                  />
                  {preparing ? <span className="spin" aria-hidden="true" /> : null}
                </span>
                <div className="cover-acts">
                  <small>
                    {preparing
                      ? "Đang xử lý ảnh…"
                      : "Ảnh sẽ hiện trên thẻ sự kiện và bộ đếm ngược."}
                  </small>
                  <div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busy}
                      onClick={() => fileRef.current.click()}
                    >
                      <Icon name="image" size={15} />
                      Đổi ảnh
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busy}
                      onClick={() => onPick(null)}
                    >
                      <Icon name="x" size={15} />
                      Bỏ ảnh
                    </button>
                  </div>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    onPick(e.currentTarget.files[0]);
                    e.currentTarget.value = "";
                  }}
                />
              </div>
            ) : (
              <label
                className={"drop drop-cover" + (drag ? " on" : "")}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  onPick(e.dataTransfer.files[0]);
                }}
              >
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    onPick(e.currentTarget.files[0]);
                    e.currentTarget.value = "";
                  }}
                />
                <span className="drop-ic">
                  <Icon name="image" size={20} />
                </span>
                <b>Kéo thả hoặc bấm để chọn ảnh bìa</b>
                <small>JPG, PNG, WebP · tự thu gọn còn {COVER.maxEdge}px</small>
              </label>
            )}
          </div>
          <label className="fld">
            Mô tả ngắn
            <textarea
              rows={3}
              value={x.desc}
              onChange={set("desc")}
              maxLength={600}
              placeholder="Nội dung tham gia, gian hàng, thành phần nhân sự…"
            />
          </label>
        </div>
      </div>
    </div>
  );
}

/** Thẻ xem trước: buổi sẽ hiện thế nào trên trang chủ (cập nhật theo từng chữ gõ) */
function Preview({ f, items }) {
  const first = items.find((x) => x.cover) || items[0],
    halls = [...new Set(items.flatMap(hallsOfItem))];
  const named = items.map((x) => x.name.trim()).filter(Boolean);
  const title =
    f.name.trim() ||
    (items.length === 1 ? named[0] : "") ||
    (f.start ? "Buổi đi sự kiện " + dmy(f.start) : "Tên buổi đi sự kiện");
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
  const st = !f.start
    ? null
    : f.start > today
      ? ["soon", "Sắp diễn ra"]
      : f.start === today
        ? ["live", "Đang diễn ra"]
        : ["done", "Đã diễn ra"];
  return (
    <aside className="ef-side" aria-label="Xem trước">
      <p className="ef-side-h">
        <Icon name="image" size={15} />
        Xem trước trên trang chủ
      </p>
      <div className="efp">
        <div className="efp-cover">
          {first && first.cover ? (
            <img src={first.cover.url} alt="" />
          ) : (
            <span className="efp-ph">{halls[0] || VENUE.short}</span>
          )}
          {st ? <span className={"badge st-" + st[0]}>{st[1]}</span> : null}
          {items.length > 1 ? (
            <span className="efp-n">
              <Icon name="folder" size={13} />
              {items.length} sự kiện
            </span>
          ) : null}
        </div>
        <div className="efp-b">
          <p className="efp-date">
            <Icon name="calendar" size={13} />
            {f.start ? "Tuần " + isoWeek(f.start) + " · " + dmy(f.start) : "Chưa chọn ngày"}
            {f.time ? " · " + f.time + (f.timeEnd ? "–" + f.timeEnd : "") : ""}
          </p>
          <h4>{title}</h4>
          {items.length > 1 ? (
            <ul>
              {items.map((x, i) => (
                <li key={x.key}>{x.name.trim() || "Sự kiện " + (i + 1)}</li>
              ))}
            </ul>
          ) : (
            <p className="efp-hall">
              <Icon name="pin" size={13} />
              {halls.join(", ") || VENUE.short}
              {items[0].organizer ? " · " + items[0].organizer : ""}
            </p>
          )}
        </div>
      </div>
      <ul className="ef-tips">
        <li>
          Buổi sắp tới hiện ở bộ đếm ngược trang chủ (để trống giờ thì tính {COUNTDOWN.openTime}).
        </li>
        <li>Nhập ngày đã qua để lưu album cũ.</li>
        <li>Ảnh tải lên thuộc cả buổi; tạo xong sẽ chuyển sang bước tải ảnh.</li>
      </ul>
    </aside>
  );
}

/** halls: danh sách sảnh; onCreated(event, warn); autoFocus: focus ô đầu khi hiện (dùng trong hộp thoại, không dùng khi form nằm sẵn trên trang) */
export default function EventForm({ halls, onCreated, autoFocus }) {
  const [f, setF] = useState({ name: "", start: "", time: COUNTDOWN.openTime, timeEnd: "" });
  const [items, setItems] = useState(() => [blank(false)]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const hpRef = useRef(null),
    itemsRef = useRef(items);
  itemsRef.current = items;
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const patch = (key, p) =>
    setItems((list) => list.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const find = (key) => itemsRef.current.find((x) => x.key === key);

  /* rời form: bỏ các URL xem trước ảnh bìa */
  useEffect(
    () => () =>
      itemsRef.current.forEach((x) => {
        if (x.cover) URL.revokeObjectURL(x.cover.url);
      }),
    [],
  );

  /** Chọn / đổi / bỏ (file = null) ảnh bìa của một sự kiện; ảnh được thu nhỏ ngay để báo lỗi sớm */
  const pick = (key, file) => {
    const old = find(key);
    if (file && !/^image\//.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
      setErr("Ảnh bìa phải là tệp ảnh (JPG, PNG, WebP).");
      return;
    }
    if (old && old.cover) URL.revokeObjectURL(old.cover.url);
    if (!file) {
      patch(key, { cover: null });
      return;
    }
    setErr("");
    const tok = {},
      url = URL.createObjectURL(file);
    patch(key, { cover: { url, prep: null, tok } });
    const mine = () => {
      const x = find(key);
      return x && x.cover && x.cover.tok === tok ? x : null;
    };
    prepare(file, COVER).then(
      (p) => {
        const x = mine();
        if (x) patch(key, { cover: { ...x.cover, prep: p } });
      },
      (er) => {
        if (mine()) {
          URL.revokeObjectURL(url);
          patch(key, { cover: null });
          setErr(er.message + ", bạn chọn ảnh khác nhé.");
        }
      },
    );
  };
  const remove = (key) => {
    const x = find(key);
    if (x && x.cover) URL.revokeObjectURL(x.cover.url);
    setItems((list) => list.filter((v) => v.key !== key));
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    const list = items.map((x) => ({
      name: x.name.trim(),
      halls: hallsOfItem(x),
      organizer: x.organizer,
      desc: x.desc,
    }));
    const noName = list.findIndex((x) => x.name.length < 2);
    if (noName >= 0) {
      setErr(list.length > 1 ? `Hãy nhập tên cho sự kiện ${noName + 1}.` : "Hãy nhập tên sự kiện.");
      return;
    }
    if (!f.start) {
      setErr("Hãy chọn ngày của buổi.");
      return;
    }
    if (f.time && f.timeEnd && f.timeEnd <= f.time) {
      setErr("Giờ kết thúc phải sau giờ bắt đầu.");
      return;
    }
    if (list.some((x) => x.halls.some((h) => h.length > 60))) {
      setErr("Tên sảnh tối đa 60 ký tự.");
      return;
    }
    /* tên buổi để trống: một sự kiện thì lấy tên sự kiện, nhiều sự kiện thì "Buổi đi sự kiện <ngày>" */
    let name = f.name.trim() || (list.length === 1 ? list[0].name : "");
    if (name.length < 3) name = "Buổi đi sự kiện " + dmy(f.start);
    setBusy(true);
    let ev;
    try {
      ev = (
        await jpost("/api/su-kien", {
          name,
          start: f.start,
          time: f.time,
          timeEnd: f.timeEnd,
          items: list,
          website: hpRef.current.value,
        })
      ).event;
    } catch (er) {
      setErr(er.message);
      setBusy(false);
      return;
    }
    if (!ev) {
      setBusy(false);
      return;
    }
    const failed = [];
    for (const [i, x] of items.entries()) {
      if (!x.cover || !x.cover.prep || !ev.items[i]) continue;
      const p = x.cover.prep,
        fd = new FormData();
      fd.append("w", p.w);
      fd.append("h", p.h);
      fd.append("photo", p.photo, "cover.jpg");
      fd.append("thumb", p.thumb, "cover_t.jpg");
      try {
        ev =
          (
            await fpost(
              "/api/su-kien/" +
                encodeURIComponent(ev.id) +
                "/anh-bia?muc=" +
                encodeURIComponent(ev.items[i].id),
              fd,
            )
          ).event || ev;
      } catch (er) {
        failed.push("“" + list[i].name + "” (" + er.message + ")");
      }
    }
    onCreated(ev, failed.length ? "chưa lưu được ảnh bìa " + failed.join(", ") : "");
  };

  const preparing = items.some((x) => x.cover && !x.cover.prep);
  return (
    <form className="ef" onSubmit={submit} noValidate autoComplete="off">
      <div className="ef-main form">
        <section className="ef-step">
          <h4 className="ef-step-h">
            <span>1</span>Thời gian<small>Một buổi có một ngày giờ</small>
          </h4>
          <div className="ef-time">
            <label className="fld ef-name">
              Tên buổi <i>(tuỳ chọn)</i>
              <input
                value={f.name}
                onChange={set("name")}
                maxLength={120}
                placeholder="Để trống thì lấy tên sự kiện"
                autoFocus={autoFocus}
              />
            </label>
            <label className="fld">
              Ngày <em>*</em>
              <input type="date" value={f.start} onChange={set("start")} />
            </label>
            <label className="fld">
              Bắt đầu
              <input type="time" value={f.time} onChange={set("time")} />
            </label>
            <label className="fld">
              Kết thúc
              <input
                type="time"
                value={f.timeEnd}
                min={f.time || undefined}
                onChange={set("timeEnd")}
              />
            </label>
          </div>
        </section>
        <section className="ef-step">
          <h4 className="ef-step-h">
            <span>2</span>Sự kiện trong buổi<small>Mỗi sự kiện có sảnh, ảnh bìa, mô tả riêng</small>
          </h4>
          <div className="ef-items">
            {items.map((x, i) => (
              <ItemFields
                key={x.key}
                x={x}
                n={i + 1}
                many={items.length > 1}
                halls={halls}
                busy={busy}
                onPatch={(p) => patch(x.key, p)}
                onRemove={() => remove(x.key)}
                onPick={(file) => pick(x.key, file)}
              />
            ))}
            {items.length < MAX_ITEMS ? (
              <button
                type="button"
                className="ef-add"
                disabled={busy}
                onClick={() => setItems((list) => [...list, blank(true)])}
              >
                <Icon name="plus" size={16} />
                Thêm sự kiện trong buổi
              </button>
            ) : null}
          </div>
        </section>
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
        <div className="ef-submit">
          <span>
            {f.start ? dmy(f.start) + (f.time ? " · " + f.time : "") : "Chưa chọn ngày"} ·{" "}
            {items.length} sự kiện
          </span>
          <button type="submit" className="btn btn-primary btn-shine" disabled={busy || preparing}>
            <Icon name="check" size={16} />
            {busy
              ? "Đang lưu…"
              : items.length > 1
                ? `Tạo buổi (${items.length} sự kiện)`
                : "Tạo buổi"}
          </button>
        </div>
      </div>
      <Preview f={f} items={items} />
    </form>
  );
}
