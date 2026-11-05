/** @odoo-module **/
/* Album kanban (photos / videos of one visit) with an "Upload Photos / Videos" button.
   Files are sent in 8 MiB chunks to /sgt_album_web/upload/chunk (2 files at a time, 2 chunks per file in parallel,
   each chunk retried up to 3 times), then /sgt_album_web/upload/finish creates the media record.
   Compared with the standard Binary field (whole file base64-encoded in one request, max 128 MiB): ~25% less data,
   no size limit in practice, a live progress bar, and a lost connection only costs one chunk. */
import { onWillUnmount, useState } from "@odoo/owl";
import { _t } from "@web/core/l10n/translation";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { KanbanController } from "@web/views/kanban/kanban_controller";
import { kanbanView } from "@web/views/kanban/kanban_view";

const CHUNK = 8 * 1024 * 1024;
const FILES_AT_ONCE = 2;
const CHUNKS_AT_ONCE = 2;
const RETRIES = 3;
const ACCEPT = "image/*,video/*,.mov,.mp4,.m4v,.heic";

function randomId() {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** POST a FormData (with the CSRF token); onProgress(bytesSent) while uploading; resolves with the JSON reply */
function post(url, form, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url);
        if (onProgress) {
            xhr.upload.addEventListener("progress", (ev) => onProgress(ev.loaded));
        }
        xhr.addEventListener("load", () => {
            let data = null;
            try {
                data = JSON.parse(xhr.responseText);
            } catch {
                // not JSON (proxy error page, session expired...)
            }
            if (xhr.status >= 200 && xhr.status < 300 && data && !data.error) {
                resolve(data);
            } else {
                const err = new Error((data && data.error) || _t("Server answered %s", xhr.status));
                err.fatal = xhr.status === 400 || xhr.status === 403; // do not retry refused files
                reject(err);
            }
        });
        xhr.addEventListener("error", () => reject(new Error(_t("Network error"))));
        xhr.addEventListener("timeout", () => reject(new Error(_t("Network timeout"))));
        form.append("csrf_token", odoo.csrf_token);
        xhr.send(form);
    });
}

function fmtSize(bytes) {
    if (bytes >= 1024 ** 3) {
        return (bytes / 1024 ** 3).toFixed(1) + " GB";
    }
    if (bytes >= 1024 ** 2) {
        return (bytes / 1024 ** 2).toFixed(bytes >= 100 * 1024 ** 2 ? 0 : 1) + " MB";
    }
    return Math.max(1, Math.round(bytes / 1024)) + " KB";
}

export class SgtMediaKanbanController extends KanbanController {
    setup() {
        super.setup();
        this.notification = useService("notification");
        this.sgtUp = useState({ busy: false, done: 0, total: 0, sent: 0, bytes: 0, speed: 0, current: "" });
        const warn = (ev) => {
            if (this.sgtUp.busy) {
                ev.preventDefault();
                ev.returnValue = "";
            }
        };
        window.addEventListener("beforeunload", warn);
        onWillUnmount(() => {
            window.removeEventListener("beforeunload", warn);
            this.sgtInput?.remove();
        });
    }

    /** the visit of this album (the button only shows inside an album) */
    get sgtEventId() {
        return this.props.context.default_event_id;
    }

    get sgtPct() {
        const u = this.sgtUp;
        return u.bytes ? Math.min(100, Math.floor((u.sent / u.bytes) * 100)) : 0;
    }

    get sgtInfo() {
        const u = this.sgtUp;
        const left = u.speed > 0 ? Math.max(0, (u.bytes - u.sent) / u.speed) : 0;
        const eta = left > 90 ? Math.round(left / 60) + " min" : left > 0 ? Math.round(left) + " s" : "";
        return [
            `${fmtSize(u.sent)} / ${fmtSize(u.bytes)}`,
            u.speed > 0 ? fmtSize(u.speed) + "/s" : "",
            eta && _t("%s left", eta),
        ].filter(Boolean).join(" · ");
    }

    /** open the file picker (a hidden input kept in the page, created on first use) */
    sgtPick() {
        if (!this.sgtInput) {
            const input = document.createElement("input");
            Object.assign(input, { type: "file", multiple: true, accept: ACCEPT, className: "d-none" });
            input.addEventListener("change", () => {
                const files = [...(input.files || [])];
                input.value = "";
                this.sgtOnFiles(files);
            });
            document.body.appendChild(input);
            this.sgtInput = input;
        }
        this.sgtInput.click();
    }

    async sgtOnFiles(files) {
        if (!files.length || this.sgtUp.busy) {
            return;
        }
        const u = this.sgtUp;
        Object.assign(u, { busy: true, done: 0, total: files.length, sent: 0, bytes: files.reduce((s, f) => s + f.size, 0), speed: 0 });
        const progress = new Map(); // file → bytes sent
        const t0 = Date.now();
        const track = (file, bytes) => {
            progress.set(file, Math.min(file.size, bytes));
            let s = 0;
            for (const v of progress.values()) {
                s += v;
            }
            u.sent = s;
            const secs = (Date.now() - t0) / 1000;
            if (secs > 1.5) {
                u.speed = s / secs;
            }
        };
        const queue = [...files];
        const failed = [];
        let okCount = 0;
        const worker = async () => {
            while (queue.length) {
                const file = queue.shift();
                u.current = file.name;
                try {
                    await this.sgtUploadFile(file, (b) => track(file, b));
                    okCount++;
                } catch (e) {
                    failed.push(`${file.name}: ${e.message}`);
                    track(file, file.size);
                }
                u.done++;
            }
        };
        try {
            await Promise.all(Array.from({ length: Math.min(FILES_AT_ONCE, files.length) }, worker));
        } finally {
            u.busy = false;
            u.current = "";
        }
        if (okCount) {
            this.notification.add(_t("%s file(s) added to the album.", okCount), { type: "success" });
        }
        if (failed.length) {
            this.notification.add(failed.join("\n"), { title: _t("Some files were not uploaded"), type: "danger", sticky: true });
        }
        await this.model.load();
    }

    /** upload one file in chunks, then ask the server to assemble it into a photo / video of this visit */
    async sgtUploadFile(file, onBytes) {
        if (!file.size) {
            throw new Error(_t("empty file"));
        }
        const id = randomId();
        const n = Math.ceil(file.size / CHUNK);
        const sentPerChunk = new Array(n).fill(0);
        const report = () => onBytes(sentPerChunk.reduce((a, b) => a + b, 0));
        let next = 0;
        const sendChunks = async () => {
            while (next < n) {
                const i = next++;
                const blob = file.slice(i * CHUNK, Math.min(file.size, (i + 1) * CHUNK));
                for (let attempt = 1; ; attempt++) {
                    const form = new FormData();
                    form.append("upload_id", id);
                    form.append("index", String(i));
                    form.append("chunk", blob, "chunk");
                    try {
                        await post("/sgt_album_web/upload/chunk", form, (b) => {
                            sentPerChunk[i] = Math.min(blob.size, b);
                            report();
                        });
                        sentPerChunk[i] = blob.size;
                        report();
                        break;
                    } catch (e) {
                        sentPerChunk[i] = 0;
                        report();
                        if (e.fatal || attempt >= RETRIES) {
                            throw e;
                        }
                        await wait(1500 * attempt);
                    }
                }
            }
        };
        await Promise.all(Array.from({ length: Math.min(CHUNKS_AT_ONCE, n) }, sendChunks));
        const form = new FormData();
        form.append("upload_id", id);
        form.append("total", String(n));
        form.append("size", String(file.size));
        form.append("filename", file.name);
        form.append("mimetype", file.type || "");
        form.append("event_id", String(this.sgtEventId));
        form.append("last_modified", String(file.lastModified || ""));
        return post("/sgt_album_web/upload/finish", form);
    }
}

registry.category("views").add("sgt_album_media_kanban", {
    ...kanbanView,
    Controller: SgtMediaKanbanController,
    buttonTemplate: "sgt_album_web.MediaKanban.Buttons",
});
