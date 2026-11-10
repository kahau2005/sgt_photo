/* Extract one JPEG without downloading a complete legacy MOV into the browser.
   The loopback bridge keeps Odoo authentication inside odoo.raw and supports seeking. */
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";

const run = promisify(execFile);
export async function createVideoPoster({ odoo, id, file }) {
  const token = randomUUID();
  const ac = new AbortController();
  const bridge = createServer(async (req, res) => {
    if (req.url !== "/" + token) {
      res.writeHead(404).end();
      return;
    }
    try {
      const upstream = await odoo.raw(
        `/web/content/sgt.album.media/${id}/video_file`,
        req.headers.range ? { Range: req.headers.range } : {},
        ac.signal,
      );
      res.statusCode = upstream.status;
      for (const h of ["content-type", "content-length", "content-range", "accept-ranges"])
        if (upstream.headers.has(h)) res.setHeader(h, upstream.headers.get(h));
      if (!upstream.body) {
        res.end();
        return;
      }
      const stream = Readable.fromWeb(upstream.body);
      stream.on("error", () => res.destroy());
      res.on("close", () => stream.destroy());
      stream.pipe(res);
    } catch {
      res.destroy();
    }
  });
  const tmp = file + "." + token + ".jpg";
  try {
    await new Promise((resolve, reject) => {
      bridge.once("error", reject);
      bridge.listen(0, "127.0.0.1", resolve);
    });
    await run(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-y",
        "-ss",
        "0",
        "-i",
        `http://127.0.0.1:${bridge.address().port}/${token}`,
        "-frames:v",
        "1",
        "-vf",
        "scale=800:800:force_original_aspect_ratio=decrease",
        "-threads",
        "1",
        "-q:v",
        "4",
        tmp,
      ],
      { timeout: 45000, maxBuffer: 65536 },
    );
    await rename(tmp, file);
  } finally {
    ac.abort();
    bridge.closeAllConnections();
    bridge.close();
    await rm(tmp, { force: true });
  }
}
