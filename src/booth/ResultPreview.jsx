import Icon from "../ui/Icon.jsx";

export default function ResultPreview({
  u,
  resVideo,
  shared,
  isShared,
  setSheet,
  say,
  eng,
  onPostReel,
  hasEvents = true,
  isPersonalSaved = false,
  inGalleryPage = false,
  personalPct = -1,
  onSavePersonal,
  onClose,
}) {
  return (
    <div className={"bx-res" + (u.res ? " on" : "")}>
      {resVideo ? (
        u.res ? (
          <video
            key={u.resUrl}
            src={u.resUrl || undefined}
            controls
            autoPlay
            playsInline
            loop
            aria-label="Video vừa quay"
          />
        ) : null
      ) : (
        <img alt="Ảnh vừa chụp" src={u.resUrl || undefined} />
      )}
      <div className="acts">
        {isShared ? (
          <>
            <a className="btn btn-primary" href={"/su-kien/" + shared.event}>
              <Icon name="check" size={17} />
              Đã chia sẻ · Xem album
            </a>
            <button
              className="btn btn-primary btn-shine"
              type="button"
              style={{ background: "linear-gradient(135deg, #b81e20, #e0245e)" }}
              onClick={() => {
                if (shared.photo?.src) {
                  onPostReel?.({ ...shared.photo, eventId: shared.event });
                } else {
                  say("Chưa có link ảnh đã lưu để đăng Reel.");
                }
              }}
            >
              <Icon name="reel" size={17} />
              Đăng lên Reel
            </button>
          </>
        ) : hasEvents ? (
          <button className="btn btn-primary" type="button" onClick={() => setSheet("album")}>
            <Icon name="folder" size={17} />
            Chia sẻ vào album
          </button>
        ) : null}
        {!resVideo ? (
          isPersonalSaved ? (
            inGalleryPage ? (
              <button className="btn btn-primary" type="button" onClick={onClose}>
                <Icon name="check" size={17} />
                Đã lưu · Xem trong Gallery
              </button>
            ) : (
              <a className="btn btn-light" href="/gallery">
                <Icon name="sparkle" size={17} />
                Đã lưu · Mở Gallery
              </a>
            )
          ) : (
            <button
              className={hasEvents ? "btn btn-light" : "btn btn-primary"}
              type="button"
              disabled={personalPct >= 0}
              onClick={onSavePersonal}
            >
              <Icon name="sparkle" size={17} />
              {personalPct >= 99
                ? "Đang lưu…"
                : personalPct >= 0
                  ? `Đang lưu ${personalPct}%`
                  : "Lưu vào Gallery"}
            </button>
          )
        ) : null}
        <button className="btn btn-light" type="button" onClick={eng.save}>
          <Icon name="download" size={17} />
          {resVideo ? "Lưu video" : "Lưu ảnh"}
        </button>
        <button className="btn btn-light" type="button" onClick={eng.share}>
          <Icon name="share" size={17} />
          Chia sẻ
        </button>
        <button className="btn btn-ghost-light" type="button" onClick={eng.again}>
          <Icon name={resVideo ? "video" : "camera"} size={17} />
          {resVideo ? "Quay lại" : "Chụp lại"}
        </button>
      </div>
    </div>
  );
}
