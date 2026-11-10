/* Kết nối Odoo 19 qua JSON-RPC theo phiên web (giống trình duyệt):
   - checkLogin(login, password): đăng nhập web bằng tài khoản Odoo (chỉ nhận người thuộc nhóm SGT Album Web), xong thì huỷ phiên Odoo đó,
     máy chủ không giữ mật khẩu.
   - pushMedia(...): tài khoản kỹ thuật (ODOO_LOGIN / ODOO_PASSWORD trong .env) ghi ảnh / video chia sẻ từ photo booth vào Odoo
     (sgt.album.media), ghi rõ người đăng (uploaded_by). Chỉ máy chủ gọi Odoo, trình duyệt không bao giờ thấy các giá trị này. */
export const GROUP_USER = "sgt_album_web.group_sgt_album_web_user";
export const GROUP_ADMIN = "sgt_album_web.group_sgt_album_web_admin";

class OdooError extends Error {
  constructor(message, kind) {
    super(message);
    this.kind = kind || "";
  }
}

/** Một phiên Odoo (cookie session_id riêng) */
function session(url, db) {
  let sid = "";
  async function rpc(path, params, timeout = 60000) {
    const r = await fetch(url + path, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(timeout),
      headers: {
        "Content-Type": "application/json",
        ...(sid ? { Cookie: "session_id=" + sid } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", id: Date.now(), params }),
    });
    for (const c of r.headers.getSetCookie ? r.headers.getSetCookie() : []) {
      const m = /^session_id=([^;]*)/.exec(c);
      if (m) sid = m[1];
    }
    if (!r.ok) throw new OdooError("Odoo trả lỗi HTTP " + r.status, "http");
    const d = await r.json();
    if (d.error) {
      const x = d.error.data || {};
      throw new OdooError(x.message || d.error.message || "Odoo báo lỗi", x.name || "");
    }
    return d.result;
  }
  return {
    async login(login, password) {
      const r = await rpc("/web/session/authenticate", { db, login, password });
      if (!r || !r.uid)
        throw new OdooError(
          "Tài khoản này cần xác thực hai lớp nên chưa đăng nhập được từ web.",
          "mfa",
        );
      return r;
    },
    call: (model, method, args = [], kwargs = {}, timeout) =>
      rpc(`/web/dataset/call_kw/${model}/${method}`, { model, method, args, kwargs }, timeout),
    logout: () => rpc("/web/session/destroy", {}).catch(() => {}),
    reset: () => {
      sid = "";
    },
    get open() {
      return !!sid;
    },
    get sid() {
      return sid;
    },
  };
}

export function odooClient(env) {
  const url = String(env.ODOO_URL || "").replace(/\/+$/, ""),
    db = String(env.ODOO_DB || "");
  const tech = { login: String(env.ODOO_LOGIN || ""), password: String(env.ODOO_PASSWORD || "") };
  const enabled = !!(url && db);
  const canPush = enabled && !!(tech.login && tech.password);

  /** Kiểm tra tài khoản Odoo → { uid, name, login, admin }; sai mật khẩu / không thuộc nhóm → lỗi có message tiếng Việt */
  async function checkLogin(login, password) {
    if (!enabled)
      throw new OdooError(
        "Máy chủ chưa cấu hình kết nối Odoo (ODOO_URL, ODOO_DB trong .env).",
        "config",
      );
    const s = session(url, db);
    let info;
    try {
      info = await s.login(login, password);
    } catch (e) {
      if (/AccessDenied/.test(e.kind) || /denied|wrong login|invalid/i.test(e.message)) {
        throw new OdooError(
          /too many|cooldown/i.test(e.message)
            ? "Đăng nhập sai quá nhiều lần, bạn đợi ít phút rồi thử lại."
            : "Sai email hoặc mật khẩu Odoo.",
          "denied",
        );
      }
      throw e;
    }
    try {
      const uid = info.uid;
      const [isUser, isAdmin] = await Promise.all([
        s.call("res.users", "has_group", [[uid], GROUP_USER]),
        s.call("res.users", "has_group", [[uid], GROUP_ADMIN]),
      ]);
      if (!isUser && !isAdmin)
        throw new OdooError(
          "Tài khoản chưa được cấp quyền SGT Album Web trong Odoo (Settings › Users › SGT Album Web Access).",
          "group",
        );
      const [u] = await s.call("res.users", "read", [[uid], ["name", "login"]]);
      return {
        uid,
        name: (u && u.name) || info.name || login,
        login: (u && u.login) || login,
        admin: !!isAdmin,
      };
    } finally {
      s.logout();
    }
  }

  /* tài khoản kỹ thuật: một phiên dùng chung, tự đăng nhập lại khi hết hạn */
  const t = session(url, db);
  async function call(model, method, args, kwargs, timeout) {
    if (!t.open) await t.login(tech.login, tech.password);
    try {
      return await t.call(model, method, args, kwargs, timeout);
    } catch (e) {
      if (!/SessionExpired/.test(e.kind) && !/session/i.test(e.message)) throw e;
      t.reset();
      await t.login(tech.login, tech.password);
      return t.call(model, method, args, kwargs, timeout);
    }
  }

  /** Buổi trong Odoo ứng với buổi trên web: cùng slug → cùng ngày (ưu tiên trùng tên) → trùng tên → chưa có thì tạo mới (slug = id trên web) */
  async function eventFor(e) {
    const f = ["id", "name"];
    let r = await call("sgt.album.event", "search_read", [[["slug", "=", e.id]]], {
      fields: f,
      limit: 1,
      context: { active_test: false },
    });
    if (!r.length) {
      r = await call("sgt.album.event", "search_read", [[["date_start", "=", e.start]]], {
        fields: f,
        order: "id",
      });
      r = r.filter((x) => x.name === e.name).concat(r.filter((x) => x.name !== e.name));
    }
    if (!r.length)
      r = await call("sgt.album.event", "search_read", [[["name", "=", e.name]]], {
        fields: f,
        order: "date_start desc",
        limit: 1,
      });
    if (r.length) return r[0].id;
    const [h, m] = String(e.time || "")
      .split(":")
      .map(Number);
    return call("sgt.album.event", "create", [
      {
        name: e.name,
        slug: e.id,
        date_start: e.start,
        date_end: e.end || false,
        time_start: Number.isFinite(h) ? h + (m || 0) / 60 : 8,
        description: e.desc || false,
      },
    ]);
  }

  /** Tải thô một đường dẫn của Odoo (vd /web/content/... cho video) bằng phiên kỹ thuật, giữ nguyên header Range.
      Odoo trả 404 / chuyển hướng đăng nhập khi phiên hết hạn → đăng nhập lại rồi thử một lần nữa */
  async function raw(path, headers = {}, signal) {
    const go = () =>
      fetch(url + path, {
        headers: { ...headers, Cookie: "session_id=" + t.sid },
        redirect: "manual",
        signal,
      });
    if (!t.open) await t.login(tech.login, tech.password);
    let r = await go();
    if (r.status === 404 || (r.status >= 300 && r.status < 400)) {
      try {
        await r.body?.cancel();
      } catch (e) {
        /* bỏ qua */
      }
      t.reset();
      await t.login(tech.login, tech.password);
      r = await go();
    }
    return r;
  }

  /** Ghi một ảnh / video vào Odoo; key chống ghi trùng khi gửi lại (source_file). Trả về id sgt.album.media */
  async function pushMedia({
    event,
    key,
    type,
    data,
    filename,
    uploaderId,
    person,
    caption,
    takenAt,
  }) {
    const found = await call("sgt.album.media", "search", [[["source_file", "=", key]]], {
      limit: 1,
    });
    if (found.length) return found[0];
    const eventId = await eventFor(event);
    const vals = {
      event_id: eventId,
      media_type: type,
      person: person || false,
      caption: caption || false,
      taken_at: takenAt,
      source_file: key,
      uploaded_by: uploaderId || false,
    };
    if (type === "video")
      Object.assign(vals, { video_file: data.toString("base64"), video_filename: filename });
    else vals.image = data.toString("base64");
    return call("sgt.album.media", "create", [vals], {}, 300000);
  }

  return { enabled, canPush, checkLogin, pushMedia, call, raw };
}
