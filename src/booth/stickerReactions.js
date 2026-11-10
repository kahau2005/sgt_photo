// Chỉ lưu cấu hình vào JSON; trạng thái nhận diện và thời gian animation nằm trong bộ nhớ.
export const SMILE_BOUNCE = Object.freeze({
  version: 1,
  trigger: "smile",
  effect: "bounce",
  sensitivity: 0.5,
});

const HOLD_MS = 100;
const RELEASE_MS = 150;
const COOLDOWN_MS = 900;
const STALE_MS = 350;
export const BOUNCE_MS = 650;

export function normalizeReaction(value) {
  if (
    !value ||
    value.version !== 1 ||
    !["smile", "mouthOpen", "wink"].includes(value.trigger) ||
    !["bounce", "float", "pulse", "twinkle"].includes(value.effect)
  )
    return null;
  const sensitivity = value.sensitivity ?? 0.5;
  if (!Number.isFinite(sensitivity) || sensitivity < 0 || sensitivity > 1) return null;
  return { version: 1, trigger: value.trigger, effect: value.effect, sensitivity };
}

export function smileScore(categories) {
  const left = categories?.find((c) => c.categoryName === "mouthSmileLeft")?.score;
  const right = categories?.find((c) => c.categoryName === "mouthSmileRight")?.score;
  if (![left, right].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) return null;
  return (left + right) / 2;
}

/** Cần thả lỏng trước khi kích hoạt; giữ biểu cảm không làm hiệu ứng lặp lại. */
export function createSmileGate(sensitivity = 0.5, trigger = "smile") {
  // Nháy mắt thường chỉ kéo dài 1–2 khung nhận diện: không áp thời gian giữ của nụ cười.
  const wink = trigger === "wink";
  const holdMs = wink ? 0 : HOLD_MS;
  const smoothingMs = wink ? 12 : 60;
  const on = 0.75 - sensitivity * 0.4;
  const off = on - 0.2;
  let armed = false;
  let highSince = null;
  let lowSince = null;
  let lastFired = -Infinity;
  let lastAt = null;
  let filtered = null;

  return {
    update(score, now) {
      if (lastAt !== null && (now <= lastAt || now - lastAt > STALE_MS)) {
        armed = false;
        highSince = lowSince = filtered = null;
      }
      if (!Number.isFinite(score) || score < 0 || score > 1) {
        armed = false;
        highSince = lowSince = filtered = null;
        lastAt = now;
        return false;
      }
      const dt = lastAt === null ? 0 : Math.max(0, now - lastAt);
      filtered =
        filtered === null
          ? score
          : filtered + (score - filtered) * (1 - Math.exp(-dt / smoothingMs));
      lastAt = now;

      if (filtered <= off) {
        highSince = null;
        lowSince ??= now;
        if (now - lowSince >= RELEASE_MS) armed = true;
      } else {
        lowSince = null;
        if (filtered >= on && armed) {
          highSince ??= now;
          if (now - highSince >= holdMs) {
            // Tiêu thụ biểu cảm cả trong thời gian nghỉ để không kích hoạt trễ khi vẫn giữ biểu cảm.
            armed = false;
            highSince = null;
            if (now - lastFired >= COOLDOWN_MS) {
              lastFired = now;
              return true;
            }
          }
        } else highSince = null;
      }
      return false;
    },
  };
}

export function bounceAt(startedAt, now) {
  const elapsed = now - startedAt;
  if (elapsed <= 0 || elapsed >= BOUNCE_MS) return null;
  const t = elapsed / BOUNCE_MS;
  const pulse = Math.sin(Math.PI * t) ** 2;
  return { scale: 1 + 0.3 * pulse, lift: 0.16 * pulse };
}

function faceBox(face) {
  const p = face.raw || face.p;
  if (!p?.[234] || !p[454] || !p[10] || !p[152]) return null;
  const x = (p[234][0] + p[454][0]) / 2;
  const y = (p[10][1] + p[152][1]) / 2;
  const width = Math.hypot(p[234][0] - p[454][0], p[234][1] - p[454][1]);
  return [x, y, width].every(Number.isFinite) && width > 0 ? { x, y, width } : null;
}

/** Theo dõi vị trí độc lập với thứ tự khuôn mặt do MediaPipe trả về.
 * Khi các mặt chồng nhau khó phân biệt, bắt đầu lại thay vì nhận nhầm trạng thái.
 */
export function createStickerReactions() {
  let tracks = [];
  let faceTracks = new WeakMap();

  return {
    reset() {
      tracks = [];
      faceTracks = new WeakMap();
    },
    update(faces, stickers, now, { live = true, pausedStickerId = null } = {}) {
      if (!live) {
        this.reset();
        return;
      }
      const configs = new Map();
      for (const sticker of stickers) {
        const config = normalizeReaction(sticker.reaction);
        if (sticker.id && config && sticker.id !== pausedStickerId) configs.set(sticker.id, config);
      }
      const boxes = faces.map(faceBox);
      const candidates = boxes.map((box) =>
        !box
          ? []
          : tracks.filter(
              (track) =>
                now - track.seenAt <= STALE_MS &&
                box.width / track.box.width > 0.6 &&
                box.width / track.box.width < 1.67 &&
                Math.hypot(box.x - track.box.x, box.y - track.box.y) <
                  Math.min(box.width, track.box.width) * 0.6,
            ),
      );
      const next = [];
      faceTracks = new WeakMap();
      faces.forEach((face, index) => {
        const box = boxes[index];
        if (!box) return;
        const matches = candidates[index];
        const match =
          matches.length === 1 && candidates.filter((c) => c.includes(matches[0])).length === 1
            ? matches[0]
            : null;
        const track = match || { states: new Map() };
        track.box = box;
        track.seenAt = now;
        for (const id of track.states.keys()) if (!configs.has(id)) track.states.delete(id);
        for (const [id, config] of configs) {
          let state = track.states.get(id);
          if (!state || state.key !== JSON.stringify(config)) {
            state = {
              key: JSON.stringify(config),
              gate: createSmileGate(config.sensitivity, config.trigger),
              startedAt: null,
            };
            track.states.set(id, state);
          }
          if (
            state.gate.update(
              face.expressions?.[config.trigger] ??
                (config.trigger === "smile" ? face.smile : null),
              now,
            )
          )
            state.startedAt = now;
          if (
            !Number.isFinite(
              face.expressions?.[config.trigger] ??
                (config.trigger === "smile" ? face.smile : null),
            )
          )
            state.startedAt = null;
        }
        next.push(track);
        faceTracks.set(face, track);
      });
      tracks = next;
    },
    sample(face, sticker, now) {
      const track = faceTracks.get(face);
      const config = normalizeReaction(sticker.reaction);
      const state = track?.states.get(sticker.id);
      if (
        !config ||
        !state ||
        state.key !== JSON.stringify(config) ||
        now - track.seenAt > STALE_MS ||
        state.startedAt === null
      )
        return null;
      return reactionAt(config.effect, state.startedAt, now);
    },
  };
}

export function expressionScores(categories) {
  const score = (name) => {
    const value = categories?.find((c) => c.categoryName === name)?.score;
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
  };
  const left = score("eyeBlinkLeft"),
    right = score("eyeBlinkRight");
  return {
    smile: smileScore(categories),
    mouthOpen: score("jawOpen"),
    // Chỉ nhận nháy một mắt; chớp cả hai mắt không được tính là nháy mắt.
    wink:
      left === null || right === null
        ? null
        : Math.min(left, right) > 0.5 || Math.abs(left - right) < 0.25
          ? 0
          : Math.max(left, right),
  };
}

export function reactionAt(effect, startedAt, now) {
  if (effect === "bounce") return bounceAt(startedAt, now);
  if (!["float", "pulse", "twinkle"].includes(effect)) return null;
  const t = (now - startedAt) / 1000;
  if (t <= 0 || t >= 1) return null;
  // Hai nhịp phóng to liên tiếp, trở về kích thước gốc ở cuối hiệu ứng.
  if (effect === "pulse") {
    return { scale: 1 + 0.4 * Math.sin(2 * Math.PI * t) ** 2, lift: 0 };
  }
  // Nhấp nháy ba nhịp, giữ độ sáng tối thiểu để sticker không biến mất đột ngột.
  if (effect === "twinkle") {
    const flash = Math.sin(3 * Math.PI * t) ** 2;
    return { scale: 1 + 0.2 * flash, lift: 0, opacity: 1 - 0.75 * flash };
  }
  return { scale: 1 + 0.15 * t, lift: 0.65 * t, opacity: 1 - t };
}
