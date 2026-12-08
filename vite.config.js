import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const API = process.env.API_URL || "http://127.0.0.1:3001";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SERVER_DIR = here("./server").replace(/\\/g, "/");
const LEGACY_DIR = here("./_legacy").replace(/\\/g, "/");
const PHOTO_DIR = here("./photo").replace(
  /\\/g,
  "/",
); /* ảnh gốc (còn EXIF/GPS): chỉ phát bản đã thu nhỏ qua /media */

/* Rewrite URL cho SPA routes:
   - /filter → filter.html
   - /su-kien/<id> → index.html */
function routeRewrite() {
  const rw = (req, _res, next) => {
    if (req.url && /^\/filter\/?(\?.*)?$/.test(req.url)) req.url = "/filter.html";
    else if (req.url && /^\/gallery\/?(\?.*)?$/.test(req.url)) req.url = "/gallery.html";
    else if (req.url && /^\/su-kien\/[a-z0-9-]+\/?(\?.*)?$/.test(req.url)) req.url = "/index.html";
    next();
  };
  return {
    name: "route-rewrite",
    configureServer(server) {
      server.middlewares.use(rw);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rw);
    },
  };
}

export default defineConfig({
  plugins: [react(), routeRewrite()],
  server: {
    host: true /* cố định IPv4: trình duyệt và công cụ kiểm thử dùng chung một địa chỉ */,
    port: 5173,
    strictPort: true,
    allowedHosts: [
      ".trycloudflare.com",
      ".ngrok-free.app",
      ".pmhau.io.vn",
      "ribbon-spoken-lifter.ngrok-free.dev",
      "dreaded-chain-securely.ngrok-free.dev",
    ],
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        SERVER_DIR + "/**",
        LEGACY_DIR + "/**",
        PHOTO_DIR + "/**",
      ],
    } /* không cho đọc dữ liệu / ảnh / mã cũ qua dev server */,
    /* không theo dõi ảnh / dữ liệu: đỡ tốn tài nguyên, và trên Windows thư mục đang bị theo dõi thì không đổi tên / xoá được */
    watch: {
      ignored: [
        PHOTO_DIR + "/**",
        SERVER_DIR + "/data/**",
        SERVER_DIR + "/media/**",
        LEGACY_DIR + "/**",
      ],
    },
    proxy: { "/api": API, "/media": API },
  },
  preview: { proxy: { "/api": API, "/media": API } },
  optimizeDeps: {
    entries: ["index.html", "filter.html", "gallery.html"],
  } /* không quét các trang cũ trong _legacy/ */,
  build: {
    rollupOptions: {
      input: {
        main: here("./index.html"),
        filter: here("./filter.html"),
        gallery: here("./gallery.html"),
      },
    },
  },
});
