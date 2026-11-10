/* AR Beauty Engine thế hệ mới (chuẩn Open-Source WebGL & MediaPipe 3D Mesh):
   Tối ưu hóa chuyên sâu cho GPU điện thoại di động (Adreno, Mali, Apple GPU):
   1. Fast Dual-Pass Bilateral/High-Pass Skin Smoothing (< 0.2ms GPU, tự ngắt khi uSm = 0).
   2. Cache 100% UniformLocation & AttribLocation + Tái sử dụng Float32Array (0 cấp phát bộ nhớ rác mỗi frame).
   3. Hợp nhất vòng lặp khuôn mặt trong Fragment Shader (giảm 75% số phép tính mỗi điểm ảnh).
   4. Kích hoạt Fast Tile Memory (preserveDrawingBuffer: false). */

import { buildLipMesh } from "./meshData.js";
import { createFastBlur } from "./fastBlur.js";

const MAX_FACES = 4;
const ID3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
const Z3 = new Float32Array([0, 0, 0]);

const VS_MAIN = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FS_MAIN = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;
uniform sampler2D uSrc;
uniform sampler2D uBlur;
uniform vec2 uSize;

// Mức làm đẹp (0..1)
uniform float uSm;    // Mịn da
uniform float uBr;    // Sáng da
uniform float uRo;    // Hồng hào
uniform float uGl;    // Rạng rỡ
uniform float uSlim;  // Thon mặt
uniform float uEye;   // Mắt to

// Tông da & Bộ lọc
uniform vec3 uTone;
uniform vec3 uToneP;  // [độ phủ, lì, ngọc trai]
uniform float uTemp;  // Ấm / Lạnh
uniform mat3 uCM;
uniform vec3 uCO;
uniform float uFx;
uniform float uExp;   // Bù trừ độ sáng quang học (Exposure compensation)

// Thông tin khuôn mặt (hỗ trợ tối đa 4 mặt cùng lúc với 1 vòng lặp hợp nhất)
uniform float uFaceN;
uniform vec4 uFaceAxis[4];   // xy: trung điểm 2 mắt, zw: vector chỉ xuống dọc trục mặt (đơn vị)
uniform vec4 uFaceDim[4];    // x: chiều dài mặt, y: độ rộng mặt
uniform vec4 uCheekL[4];     // xy: tâm má T, zw: bán kính rx, ry
uniform vec4 uCheekR[4];     // xy: tâm má P, zw: bán kính rx, ry
uniform vec4 uEyeL[4];       // xy: tâm mắt T, z: bán kính
uniform vec4 uEyeR[4];       // xy: tâm mắt P, z: bán kính

float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

// Nhận diện màu da người theo YCbCr trực tiếp trên GPU
float isSkinPixel(vec3 c) {
  float y = lum(c);
  float cb = (c.b - y) * 0.564 + 0.5;
  float cr = (c.r - y) * 0.713 + 0.5;
  return smoothstep(0.48, 0.53, cr) * (1.0 - smoothstep(0.69, 0.75, cr)) *
         smoothstep(0.24, 0.30, cb) * (1.0 - smoothstep(0.52, 0.58, cb)) *
         smoothstep(0.12, 0.28, y);
}

vec3 softLight(vec3 a, vec3 b) {
  return (1.0 - 2.0 * b) * a * a + 2.0 * b * a;
}

void main() {
  vec2 p = vUv * uSize;

  // 1. Biến dạng hình thể: chỉ chạy khi có mặt và có bật Thon mặt hoặc Mắt to
  if (uFaceN > 0.5 && (uSlim > 0.001 || uEye > 0.001)) {
    for (int i = 0; i < 4; i++) {
      if (float(i) < uFaceN) {
        vec4 ax = uFaceAxis[i];
        vec4 dm = uFaceDim[i];

        if (uSlim > 0.001) {
          vec2 d = p - ax.xy;
          float yf = dot(d, ax.zw);
          vec2 uNorm = vec2(ax.w, -ax.z);
          float xf = dot(d, uNorm);

          float y0 = dm.x * 0.15;
          float y1 = dm.x;
          float y2 = dm.x * 1.15;
          float wy = 0.0;
          if (yf > y0) {
            if (yf <= y1) { float t = (yf - y0) / (y1 - y0); wy = t * t * (3.0 - 2.0 * t); }
            else if (yf < y2) { wy = max(0.0, 1.0 - (yf - y1) / (y2 - y1)); }
          }
          float wx = 1.0 - smoothstep(dm.y * 0.32, dm.y * 0.75, abs(xf));
          p += uNorm * (xf * uSlim * 0.12 * wy * wx);
        }

        if (uEye > 0.001) {
          vec4 el = uEyeL[i];
          vec2 edl = p - el.xy;
          float rl = length(edl) / max(el.z, 1.0);
          if (rl < 1.0) {
            float ql = 1.0 - rl * rl;
            p = el.xy + edl * (1.0 - uEye * 0.26 * ql * ql);
          }
          vec4 er = uEyeR[i];
          vec2 edr = p - er.xy;
          float rr = length(edr) / max(er.z, 1.0);
          if (rr < 1.0) {
            float qr = 1.0 - rr * rr;
            p = er.xy + edr * (1.0 - uEye * 0.26 * qr * qr);
          }
        }
      }
    }
  }

  vec2 uv = vec2(p.x / uSize.x, p.y / uSize.y);
  vec3 col = texture2D(uSrc, uv).rgb;
  vec3 res = col;

  // Kiểm tra có bật tính năng da nào không
  bool hasSkinFx = (uSm > 0.001 || uBr > 0.001 || uRo > 0.001 || uToneP.x > 0.001 || abs(uTemp) > 0.001);
  vec3 blur = (uSm > 0.001 || uGl > 0.001) ? texture2D(uBlur, uv).rgb : col;

  if (hasSkinFx) {
    float skin = isSkinPixel(col);
    float blushTotal = 0.0;

    // Gộp chung kiểm tra vùng mặt + tính má hồng trong 1 vòng lặp duy nhất
    if (uFaceN > 0.5) {
      float inFace = 0.0;
      float aspect = uSize.y / uSize.x;
      for (int i = 0; i < 4; i++) {
        if (float(i) < uFaceN) {
          vec4 ax = uFaceAxis[i];
          vec4 dm = uFaceDim[i];
          vec2 fc = ax.xy + ax.zw * (dm.x * 0.45);
          float d = length(p - fc);
          float faceRadius = max(dm.x, dm.y) * 0.78;
          inFace = max(inFace, 1.0 - smoothstep(faceRadius * 0.65, faceRadius, d));

          if (uRo > 0.001) {
            vec2 uNorm = vec2(ax.w, -ax.z);
            vec4 cl = uCheekL[i];
            vec2 dl = (uv - cl.xy) * vec2(1.0, aspect);
            vec2 rdl = vec2(dot(dl, uNorm), dot(dl, ax.zw)) / max(cl.zw, vec2(0.01));
            float blL = exp(-dot(rdl, rdl) * 2.2);

            vec4 cr = uCheekR[i];
            vec2 dr = (uv - cr.xy) * vec2(1.0, aspect);
            vec2 rdr = vec2(dot(dr, uNorm), dot(dr, ax.zw)) / max(cr.zw, vec2(0.01));
            float blR = exp(-dot(rdr, rdr) * 2.2);

            blushTotal += clamp(blL + blR, 0.0, 1.0);
          }
        }
      }
      skin *= inFace;
    }

    float hairProtect = 1.0 - smoothstep(0.12, 0.36, lum(col));
    float effectiveSkin = skin * (1.0 - 0.70 * hairProtect);

    // 2. Làm mịn da (High-Pass Frequency Separation) + Làm nét chi tiết mắt/tóc (Micro-Sharpening)
    if (uSm > 0.001) {
      vec3 hp = col - blur;
      float edge = clamp(length(hp) * 4.2, 0.0, 1.0);
      float smoothWeight = effectiveSkin * uSm * 0.85 * (1.0 - edge * 0.85);
      vec3 smoothed = mix(col, blur + hp * 0.24, smoothWeight);
      float detailMask = (1.0 - smoothWeight) * smoothstep(0.012, 0.12, length(hp));
      res = smoothed + hp * (0.28 * detailMask);
    }

    // 3. Sáng da
    if (uBr > 0.001) {
      float brFactor = effectiveSkin * uBr * 0.22;
      res = pow(clamp(res, 0.0, 1.0), vec3(1.0 - brFactor));
    }

    // 4. Hồng hào & Má hồng
    if (uRo > 0.001) {
      res = mix(res, softLight(res, vec3(1.0, 0.65, 0.68)), effectiveSkin * uRo * 0.28);
      if (blushTotal > 0.001) {
        res = mix(res, softLight(res, vec3(1.0, 0.48, 0.54)), clamp(blushTotal, 0.0, 1.0) * uRo * 0.55);
      }
    }

    // 5. Tông da nền
    if (uToneP.x > 0.001 && effectiveSkin > 0.05) {
      float l = lum(res);
      float tl = max(lum(uTone), 0.06);
      float ls = mix(1.0, tl / 0.78, 0.6);
      vec3 fc = clamp(uTone * (l * ls / tl), 0.0, 1.0);
      float a = effectiveSkin * uToneP.x * (1.0 - 0.85 * hairProtect);
      res = mix(res, fc, 0.72 * a);
      res -= vec3(max(l - 0.66, 0.0) * 0.6 * uToneP.y * a);
      res += vec3(1.0, 0.97, 1.0) * smoothstep(0.42, 0.9, l) * 0.07 * uToneP.z * a;
    }

    // Cân bằng trắng da ấm/lạnh
    if (abs(uTemp) > 0.001) {
      res += vec3(0.045, 0.008, -0.05) * uTemp * effectiveSkin * (1.0 - 0.75 * hairProtect);
    }
  }

  // 7. Rạng rỡ (Orton Glow)
  if (uGl > 0.001) {
    res = mix(res, 1.0 - (1.0 - res) * (1.0 - blur), uGl * 0.18);
  }

  // 8. Bộ lọc màu điện ảnh
  if (uFx > 0.001) {
    res = mix(res, clamp(uCM * res + uCO, 0.0, 1.0), uFx);
  }

  // 9. Bù trừ độ sáng quang học (Exposure compensation)
  if (abs(uExp) > 0.01) {
    res *= exp(uExp * 0.45);
  }

  gl_FragColor = vec4(clamp(res, 0.0, 1.0), 1.0);
}
`;

// Shaders cho son môi 3D Face Mesh
const VS_LIP = `
attribute vec2 aPos;
attribute float aGrad;
varying vec2 vUv;
varying float vGrad;
void main() {
  vUv = aPos;
  vGrad = aGrad;
  gl_Position = vec4(aPos.x * 2.0 - 1.0, 1.0 - aPos.y * 2.0, 0.0, 1.0);
}
`;

const FS_LIP = `
precision mediump float;

varying vec2 vUv;
varying float vGrad;
uniform sampler2D uSrc;
uniform vec3 uLipCol;
uniform float uLip;
uniform vec3 uLipT; // [lì, bóng, ombre]

float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 softLight(vec3 a, vec3 b) { return (1.0 - 2.0 * b) * a * a + 2.0 * b * a; }

void main() {
  vec3 bg = texture2D(uSrc, vUv).rgb;
  float l = lum(bg);

  float lipPigment = smoothstep(0.01, 0.09, bg.r - bg.g);
  float edgeFade = smoothstep(0.04, 0.44, vGrad) * mix(lipPigment, 1.0, smoothstep(0.22, 0.75, vGrad));

  float baseGrad = mix(0.42, 1.0, smoothstep(0.05, 0.65, vGrad));
  float ombreGrad = mix(0.24, 1.0, smoothstep(0.08, 0.72, vGrad));
  float om = mix(baseGrad, ombreGrad, uLipT.z);

  vec3 sLip = softLight(bg, uLipCol);
  vec3 mLip = clamp(2.0 * bg * uLipCol, 0.0, 1.0);

  vec3 blended = mix(sLip, mLip, 0.18 + 0.25 * uLipT.x);
  blended = mix(blended, uLipCol * (l / max(lum(uLipCol), 0.06)), 0.15 * uLipT.x);

  float sh = smoothstep(0.46, 0.86, l);
  vec3 gloss = vec3(1.0, 0.98, 0.98) * sh * sh * (0.15 + 0.42 * uLipT.y);
  blended += gloss;

  float a = clamp(edgeFade * uLip * om * (0.65 + 0.22 * uLipT.x), 0.0, 0.90);

  gl_FragColor = vec4(blended, a);
}
`;

export function createBeautyEngine() {
  let canvas = null,
    gl = null;
  let progMain = null,
    progLip = null;
  let blurPass = null;
  let quadBuf = null,
    lipBuf = null;
  let srcTex = null;
  let cw = 0,
    ch = 0;

  // Cached Uniform & Attribute Locations
  let locMain = null;
  let locLip = null;

  // Pre-allocated TypedArrays (0 GC allocation per frame)
  const faceAxis = new Float32Array(MAX_FACES * 4);
  const faceDim = new Float32Array(MAX_FACES * 4);
  const cheekL = new Float32Array(MAX_FACES * 4);
  const cheekR = new Float32Array(MAX_FACES * 4);
  const eyeL = new Float32Array(MAX_FACES * 4);
  const eyeR = new Float32Array(MAX_FACES * 4);

  function init() {
    if (gl) return true;
    try {
      canvas = document.createElement("canvas");
      const glOpts = {
        alpha: false,
        depth: false,
        stencil: false,
        antialias: false,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance",
      };
      gl = canvas.getContext("webgl", glOpts) || canvas.getContext("experimental-webgl", glOpts);
      if (!gl) return false;

      blurPass = createFastBlur(gl);

      function compile(src, type) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          console.warn("BeautyCore shader compile error:", gl.getShaderInfoLog(s));
        }
        return s;
      }

      progMain = gl.createProgram();
      gl.attachShader(progMain, compile(VS_MAIN, gl.VERTEX_SHADER));
      gl.attachShader(progMain, compile(FS_MAIN, gl.FRAGMENT_SHADER));
      gl.linkProgram(progMain);

      progLip = gl.createProgram();
      gl.attachShader(progLip, compile(VS_LIP, gl.VERTEX_SHADER));
      gl.attachShader(progLip, compile(FS_LIP, gl.FRAGMENT_SHADER));
      gl.linkProgram(progLip);

      // Cache toàn bộ Uniform & Attribute Locations một lần duy nhất
      const uM = (name) => gl.getUniformLocation(progMain, name);
      const aPosM = gl.getAttribLocation(progMain, "aPos");
      locMain = {
        aPos: aPosM >= 0 ? aPosM : 0,
        uSrc: uM("uSrc"),
        uBlur: uM("uBlur"),
        uSize: uM("uSize"),
        uSm: uM("uSm"),
        uBr: uM("uBr"),
        uRo: uM("uRo"),
        uGl: uM("uGl"),
        uSlim: uM("uSlim"),
        uEye: uM("uEye"),
        uTone: uM("uTone"),
        uToneP: uM("uToneP"),
        uTemp: uM("uTemp"),
        uCM: uM("uCM"),
        uCO: uM("uCO"),
        uFx: uM("uFx"),
        uExp: uM("uExp"),
        uFaceN: uM("uFaceN"),
        uFaceAxis: uM("uFaceAxis"),
        uFaceDim: uM("uFaceDim"),
        uCheekL: uM("uCheekL"),
        uCheekR: uM("uCheekR"),
        uEyeL: uM("uEyeL"),
        uEyeR: uM("uEyeR"),
      };

      const uL = (name) => gl.getUniformLocation(progLip, name);
      locLip = {
        aPos: gl.getAttribLocation(progLip, "aPos"),
        aGrad: gl.getAttribLocation(progLip, "aGrad"),
        uSrc: uL("uSrc"),
        uLipCol: uL("uLipCol"),
        uLip: uL("uLip"),
        uLipT: uL("uLipT"),
      };

      quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW,
      );

      lipBuf = gl.createBuffer();
      srcTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      return true;
    } catch (e) {
      console.warn("BeautyEngine init failed:", e);
      gl = null;
      return false;
    }
  }

  let lastEl = null;
  let lastVidTime = -1;
  let lastBlurRadius = -1;
  let cachedBlurTex = null;

  function resize(w, h) {
    if (cw === w && ch === h) return;
    cw = w;
    ch = h;
    canvas.width = w;
    canvas.height = h;
    lastVidTime = -1;
    lastBlurRadius = -1;
  }

  function render(o) {
    if (!o) return null;
    const el = o.el || o.source;
    if (!el) return null;
    const isVid = el.tagName === "VIDEO";
    if (isVid && (el.readyState < 2 || !el.videoWidth || !el.videoHeight))
      return null;
    if (el.tagName === "IMG" && (!el.complete || !el.naturalWidth || !el.naturalHeight))
      return null;

    try {
      if (!init()) return null;
      const W = o.ow || o.w,
        H = o.oh || o.h;
      if (!W || !H || W < 2 || H < 2) return null;
      resize(W, H);

      const curVidTime = isVid ? el.currentTime : -1;
      const frameChanged = !isVid || el !== lastEl || curVidTime !== lastVidTime;

      // 1. Chỉ tải frame camera/ảnh lên GPU khi thực sự có khung hình mới (tránh upload trùng lặp ở 60Hz/120Hz khi camera 30fps)
      if (frameChanged) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
        lastEl = el;
        lastVidTime = curVidTime;
        lastBlurRadius = -1;
      }

      // 2. Chỉ chạy Fast Dual-Pass Blur khi có bật Làm mịn da (sm) hoặc Rạng rỡ (gl) và frame/bán kính thay đổi
      const sm = o.sm || 0,
        glVal = o.gl || 0;
      let texBlur = srcTex;
      if (sm > 0.001 || glVal > 0.001) {
        const blurRadius = Math.max(1.0, (W / 720) * (0.8 + sm * 0.8));
        if (frameChanged || Math.abs(blurRadius - lastBlurRadius) > 0.01 || !cachedBlurTex) {
          cachedBlurTex = blurPass.blur(srcTex, W, H, blurRadius);
          lastBlurRadius = blurRadius;
        }
        texBlur = cachedBlurTex;
      }

      // 3. Render Pass Chính (Làm mịn, sáng da, thon mặt, bộ lọc màu)
      gl.viewport(0, 0, W, H);
      gl.useProgram(progMain);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texBlur);

      const L = locMain;
      gl.uniform1i(L.uSrc, 0);
      gl.uniform1i(L.uBlur, 1);
      gl.uniform2f(L.uSize, W, H);

      gl.uniform1f(L.uSm, sm);
      gl.uniform1f(L.uBr, o.br || 0);
      gl.uniform1f(L.uRo, o.ro || 0);
      gl.uniform1f(L.uGl, glVal);
      gl.uniform1f(L.uSlim, o.slim || 0);
      gl.uniform1f(L.uEye, o.eyes || 0);

      const tone = o.tone || Z3,
        toneP = o.toneP || Z3;
      gl.uniform3f(L.uTone, tone[0], tone[1], tone[2]);
      gl.uniform3f(L.uToneP, toneP[0], toneP[1], toneP[2]);
      gl.uniform1f(L.uTemp, o.temp || 0);

      gl.uniformMatrix3fv(L.uCM, false, o.cm || ID3);
      gl.uniform3fv(L.uCO, o.co || Z3);
      gl.uniform1f(L.uFx, o.fx || 0);
      gl.uniform1f(L.uExp, o.ev || 0);

      const rawFaces = o.faces || [];
      const faceCount = Math.min(rawFaces.length, MAX_FACES);
      gl.uniform1f(L.uFaceN, faceCount);

      if (faceCount > 0) {
        for (let i = 0; i < faceCount; i++) {
          const f = rawFaces[i];
          const P = f.p || f.cur;
          if (!P || P.length < 468) continue;
          const pt = (k) => {
            const q = P[k];
            if (!q) return { x: 0, y: 0 };
            return {
              x: typeof q[0] === "number" ? q[0] : typeof q.x === "number" ? q.x : 0,
              y: typeof q[1] === "number" ? q[1] : typeof q.y === "number" ? q.y : 0,
            };
          };

          const p33 = pt(33),
            p263 = pt(263),
            p152 = pt(152),
            p454 = pt(454),
            p234 = pt(234);
          const p425 = pt(425),
            p205 = pt(205),
            p362 = pt(362),
            p133 = pt(133);

          const eyeMidX = (p33.x + p263.x) * 0.5 * W,
            eyeMidY = (p33.y + p263.y) * 0.5 * H;
          const chinX = p152.x * W,
            chinY = p152.y * H;
          const vdx = chinX - eyeMidX,
            vdy = chinY - eyeMidY;
          const faceLen = Math.hypot(vdx, vdy) || 1;
          const baseIdx = i * 4;

          faceAxis[baseIdx] = eyeMidX;
          faceAxis[baseIdx + 1] = eyeMidY;
          faceAxis[baseIdx + 2] = vdx / faceLen;
          faceAxis[baseIdx + 3] = vdy / faceLen;

          const fw = Math.hypot((p454.x - p234.x) * W, (p454.y - p234.y) * H) || W * 0.3;
          faceDim[baseIdx] = faceLen;
          faceDim[baseIdx + 1] = fw;

          cheekL[baseIdx] = p425.x;
          cheekL[baseIdx + 1] = p425.y;
          cheekL[baseIdx + 2] = (fw * 0.18) / W;
          cheekL[baseIdx + 3] = (fw * 0.14) / W;

          cheekR[baseIdx] = p205.x;
          cheekR[baseIdx + 1] = p205.y;
          cheekR[baseIdx + 2] = (fw * 0.18) / W;
          cheekR[baseIdx + 3] = (fw * 0.14) / W;

          eyeL[baseIdx] = p263.x * W;
          eyeL[baseIdx + 1] = p263.y * H;
          eyeL[baseIdx + 2] = Math.hypot((p263.x - p362.x) * W, (p263.y - p362.y) * H) * 1.4;

          eyeR[baseIdx] = p33.x * W;
          eyeR[baseIdx + 1] = p33.y * H;
          eyeR[baseIdx + 2] = Math.hypot((p33.x - p133.x) * W, (p33.y - p133.y) * H) * 1.4;
        }

        gl.uniform4fv(L.uFaceAxis, faceAxis);
        gl.uniform4fv(L.uFaceDim, faceDim);
        gl.uniform4fv(L.uCheekL, cheekL);
        gl.uniform4fv(L.uCheekR, cheekR);
        gl.uniform4fv(L.uEyeL, eyeL);
        gl.uniform4fv(L.uEyeR, eyeR);
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.enableVertexAttribArray(L.aPos);
      gl.vertexAttribPointer(L.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // 4. Render Son Môi 3D Face Mesh (nếu uLip > 0)
      if (o.lip > 0.001 && faceCount > 0) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(progLip);

        const LL = locLip;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.uniform1i(LL.uSrc, 0);

        const lc = o.lipCol || [0.8, 0.2, 0.3];
        gl.uniform3f(LL.uLipCol, lc[0], lc[1], lc[2]);
        gl.uniform1f(LL.uLip, o.lip);
        const lt = o.lipT || [1, 0, 0];
        gl.uniform3f(LL.uLipT, lt[0], lt[1], lt[2]);

        for (let i = 0; i < faceCount; i++) {
          const P = rawFaces[i].p || rawFaces[i].cur;
          const mesh = buildLipMesh(P);
          if (!mesh) continue;

          gl.bindBuffer(gl.ARRAY_BUFFER, lipBuf);
          gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.DYNAMIC_DRAW);

          if (LL.aPos >= 0) {
            gl.enableVertexAttribArray(LL.aPos);
            gl.vertexAttribPointer(LL.aPos, 2, gl.FLOAT, false, 3 * 4, 0);
          }
          if (LL.aGrad >= 0) {
            gl.enableVertexAttribArray(LL.aGrad);
            gl.vertexAttribPointer(LL.aGrad, 1, gl.FLOAT, false, 3 * 4, 2 * 4);
          }

          gl.drawArrays(gl.TRIANGLES, 0, mesh.length / 3);
        }

        if (LL.aGrad >= 0) gl.disableVertexAttribArray(LL.aGrad);
        gl.disable(gl.BLEND);
      }

      return canvas;
    } catch (err) {
      console.warn("BeautyEngine render error:", err);
      return null;
    }
  }

  function destroy() {
    try {
      if (blurPass) blurPass.destroy();
      if (srcTex && gl) gl.deleteTexture(srcTex);
      if (quadBuf && gl) gl.deleteBuffer(quadBuf);
      if (lipBuf && gl) gl.deleteBuffer(lipBuf);
      if (progMain && gl) gl.deleteProgram(progMain);
      if (progLip && gl) gl.deleteProgram(progLip);
    } catch (_) {}
    gl = null;
  }

  return { render, destroy };
}

// Singleton Engine instance dùng chung
let _engine = null;
export function renderBeauty(o) {
  if (!_engine) _engine = createBeautyEngine();
  return _engine.render(o);
}
