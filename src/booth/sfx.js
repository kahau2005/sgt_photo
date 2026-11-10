/* Âm thanh của photo booth (WebAudio, chỉ phát sau khi người dùng bấm): tiếng chụp, tiếng đếm hẹn giờ, tiếng bấm nút */
let AC = null;
function ac() {
  if (!AC) {
    try {
      AC = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {
      /* không hỗ trợ */
    }
  }
  if (AC && AC.state === "suspended") AC.resume();
  return AC;
}
function tone(f, d, type, g, f2) {
  const c = ac();
  if (!c) return;
  const o = c.createOscillator(),
    v = c.createGain(),
    t = c.currentTime;
  o.type = type || "sine";
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  v.gain.setValueAtTime(g, t);
  v.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(v);
  v.connect(c.destination);
  o.start(t);
  o.stop(t + d + 0.02);
}
function noise(d, g, hp) {
  const c = ac();
  if (!c) return;
  const n = Math.floor(c.sampleRate * d),
    b = c.createBuffer(1, n, c.sampleRate),
    a = b.getChannelData(0);
  for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = c.createBufferSource(),
    f = c.createBiquadFilter(),
    v = c.createGain();
  s.buffer = b;
  f.type = "highpass";
  f.frequency.value = hp || 1500;
  v.gain.value = g;
  s.connect(f);
  f.connect(v);
  v.connect(c.destination);
  s.start();
}

const SFX = {
  click: () => tone(1200, 0.04, "square", 0.025),
  tick: () => tone(660, 0.07, "triangle", 0.06),
  shutter: () => {
    noise(0.04, 0.22, 2500);
    setTimeout(() => noise(0.07, 0.18, 900), 75);
  },
};

/** Phát hiệu ứng âm thanh: 'click' | 'tick' | 'shutter' */
export function sfx(name) {
  try {
    if (SFX[name]) SFX[name]();
  } catch (e) {
    /* bỏ qua */
  }
}
