// Bộ máy dựng ảnh bằng WebGL: chỉnh sáng/màu, LUT màu phim, đường cong, HSL, hạt, tối góc.

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main(){ v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_img;
uniform sampler2D u_lut;
uniform sampler2D u_curve;
uniform vec2 u_texel;
uniform float u_original;
uniform float u_split;
uniform sampler2D u_fx;
uniform float u_fxAmt;
uniform vec4 u_fxTint;
uniform float u_exposure, u_contrast, u_highlights, u_shadows, u_whites, u_blacks;
uniform float u_temp, u_tint, u_sat, u_vib, u_fade, u_sharpen, u_grain, u_vignette;
uniform float u_lutSize, u_lutAmt, u_curveOn, u_hslOn;
uniform vec3 u_hsl[8];
uniform vec2 u_grainScale;

const vec3 LW = vec3(0.2126, 0.7152, 0.0722);

float luma(vec3 c){ return dot(c, LW); }

vec3 rgb2hsv(vec3 c){
  vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c){
  vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

vec3 sampleLut(vec3 c){
  float n = u_lutSize;
  c = clamp(c, 0.0, 1.0);
  float b = c.b * (n - 1.0);
  float b0 = floor(b);
  float b1 = min(b0 + 1.0, n - 1.0);
  float f = b - b0;
  float x = (c.r * (n - 1.0) + 0.5) / n;
  float y = (c.g * (n - 1.0) + 0.5) / n;
  vec3 lo = texture2D(u_lut, vec2((b0 + x) / n, y)).rgb;
  vec3 hi = texture2D(u_lut, vec2((b1 + x) / n, y)).rgb;
  return mix(lo, hi, f);
}

float bandW(float h, float c, float w){
  float d = abs(h - c);
  d = min(d, 1.0 - d);
  return max(0.0, 1.0 - d / w);
}

float hash(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main(){
  vec3 c = texture2D(u_img, v_uv).rgb;
  if (u_original > 0.5 || v_uv.x < u_split) { gl_FragColor = vec4(c, 1.0); return; }

  // Độ nét (unsharp mask 4 điểm)
  if (u_sharpen != 0.0) {
    vec3 blur = (texture2D(u_img, v_uv + vec2(u_texel.x, 0.0)).rgb
               + texture2D(u_img, v_uv - vec2(u_texel.x, 0.0)).rgb
               + texture2D(u_img, v_uv + vec2(0.0, u_texel.y)).rgb
               + texture2D(u_img, v_uv - vec2(0.0, u_texel.y)).rgb) * 0.25;
    c = clamp(c + (c - blur) * u_sharpen * 1.6, 0.0, 1.0);
  }

  // Phơi sáng + cân bằng trắng trong không gian tuyến tính
  vec3 lin = pow(c, vec3(2.2));
  lin *= exp2(u_exposure * 2.0);
  vec3 wb = vec3(1.0 + 0.30 * u_temp, 1.0 - 0.22 * u_tint, 1.0 - 0.30 * u_temp);
  wb /= dot(wb, LW);
  lin *= wb;
  // nén vùng sáng mềm để không cháy gắt
  lin = lin / (1.0 + max(lin - 0.8, 0.0) * 0.6);
  c = pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2));

  // Tương phản
  if (u_contrast > 0.0) {
    vec3 sc = mix(2.0 * c * c, 1.0 - 2.0 * (1.0 - c) * (1.0 - c), step(0.5, c));
    c = mix(c, sc, u_contrast * 0.8);
  } else {
    c = mix(c, vec3(0.5), -u_contrast * 0.45);
  }

  // Vùng sáng / vùng tối / trắng / đen
  float L = luma(c);
  float dL = u_shadows * 2.0 * L * pow(1.0 - L, 3.0)
           + u_highlights * 2.0 * (1.0 - L) * pow(L, 3.0)
           + u_whites * 0.30 * L * L
           + u_blacks * 0.18 * pow(1.0 - L, 4.0);
  float L2 = clamp(L + dL, 0.0, 1.0);
  c = mix(c + (L2 - L), c * (L2 / max(L, 0.001)), smoothstep(0.0, 0.3, L));
  c = clamp(c, 0.0, 1.0);

  // Màu phim (LUT)
  if (u_lutAmt > 0.0) c = mix(c, sampleLut(c), u_lutAmt);

  // Đường cong
  if (u_curveOn > 0.5) {
    c.r = texture2D(u_curve, vec2((c.r * 255.0 + 0.5) / 256.0, 0.5)).r;
    c.g = texture2D(u_curve, vec2((c.g * 255.0 + 0.5) / 256.0, 0.5)).g;
    c.b = texture2D(u_curve, vec2((c.b * 255.0 + 0.5) / 256.0, 0.5)).b;
  }

  // HSL theo từng dải màu
  if (u_hslOn > 0.5) {
    vec3 hsv = rgb2hsv(c);
    float h = hsv.x;
    float w[8];
    w[0] = bandW(h, 0.0, 0.070);
    w[1] = bandW(h, 0.083, 0.075);
    w[2] = bandW(h, 0.167, 0.110);
    w[3] = bandW(h, 0.333, 0.170);
    w[4] = bandW(h, 0.500, 0.150);
    w[5] = bandW(h, 0.667, 0.150);
    w[6] = bandW(h, 0.778, 0.110);
    w[7] = bandW(h, 0.889, 0.110);
    vec3 adj = vec3(0.0);
    for (int i = 0; i < 8; i++) adj += w[i] * u_hsl[i];
    float chroma = smoothstep(0.02, 0.25, hsv.y);
    hsv.x = fract(hsv.x + adj.x * 0.083 * chroma);
    hsv.y = clamp(hsv.y * (1.0 + adj.y), 0.0, 1.0);
    hsv.z = clamp(hsv.z * (1.0 + adj.z * 0.5 * chroma), 0.0, 1.0);
    c = hsv2rgb(hsv);
  }

  // Rực màu thông minh + bão hoà
  L = luma(c);
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  c = mix(vec3(L), c, 1.0 + u_vib * (1.0 - (mx - mn)) * 1.2);
  c = mix(vec3(L), c, 1.0 + u_sat);

  // Hiệu ứng ánh sáng: phủ màu (soft light) + vệt sáng (screen)
  if (u_fxAmt > 0.0) {
    vec3 t = u_fxTint.rgb;
    vec3 sl = mix(2.0 * c * t + c * c * (1.0 - 2.0 * t), sqrt(c) * (2.0 * t - 1.0) + 2.0 * c * (1.0 - t), step(0.5, t));
    c = mix(c, sl, u_fxTint.a * u_fxAmt);
    vec3 fx = texture2D(u_fx, v_uv).rgb * u_fxAmt;
    c = 1.0 - (1.0 - c) * (1.0 - fx);
  }

  // Phai màu (nâng điểm đen)
  c = mix(c, c * 0.82 + 0.13, u_fade);

  // Tối góc
  float d = distance(v_uv, vec2(0.5)) * 1.4142;
  c *= 1.0 - smoothstep(0.35, 1.05, d) * u_vignette * 0.75;

  // Hạt phim
  if (u_grain > 0.0) {
    vec2 g = floor(v_uv * u_grainScale);
    float n = (hash(g) + hash(g + 17.31) - 1.0);
    float Lg = luma(c);
    c += n * u_grain * 0.16 * (1.0 - 0.6 * abs(Lg - 0.5) * 2.0);
  }

  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export const DEFAULT_PARAMS = {
  exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  temp: 0, tint: 0, sat: 0, vib: 0, fade: 0, sharpen: 0, grain: 0, vignette: 0,
};

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error('Shader: ' + gl.getShaderInfoLog(s));
  }
  return s;
}

export function createEngine(canvas) {
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, alpha: false, antialias: false, premultipliedAlpha: false })
    || canvas.getContext('experimental-webgl', { preserveDrawingBuffer: true });
  if (!gl) throw new Error('Thiết bị không hỗ trợ WebGL');

  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Program: ' + gl.getProgramInfoLog(prog));
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const U = {};
  const names = ['u_img', 'u_lut', 'u_curve', 'u_texel', 'u_original', 'u_exposure', 'u_contrast', 'u_highlights',
    'u_shadows', 'u_whites', 'u_blacks', 'u_temp', 'u_tint', 'u_sat', 'u_vib', 'u_fade', 'u_sharpen', 'u_grain',
    'u_vignette', 'u_split', 'u_fx', 'u_fxAmt', 'u_fxTint', 'u_lutSize', 'u_lutAmt', 'u_curveOn', 'u_hslOn', 'u_grainScale'];
  for (const n of names) U[n] = gl.getUniformLocation(prog, n);
  U.u_hsl = gl.getUniformLocation(prog, 'u_hsl[0]');

  function makeTex(unit) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  const texImg = makeTex(0);
  const texLut = makeTex(1);
  const texCurve = makeTex(2);
  const texFx = makeTex(3);
  gl.uniform1i(U.u_img, 0);
  gl.uniform1i(U.u_lut, 1);
  gl.uniform1i(U.u_curve, 2);
  gl.uniform1i(U.u_fx, 3);

  let hasFx = false, fxTint = [0.5, 0.5, 0.5, 0];
  let srcW = 1, srcH = 1, hasLut = false, lutSize = 2, hasCurve = false, hasSource = false;

  return {
    canvas,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),

    setSource(drawable, w, h) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texImg);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawable);
      srcW = w; srcH = h; hasSource = true;
    },

    setSize(w, h) {
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    },

    // data: Uint8Array RGBA của atlas (rộng n*n, cao n); null = tắt
    setLut(data, n) {
      if (!data) { hasLut = false; return; }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texLut);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n * n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      hasLut = true; lutSize = n;
    },

    // data: Uint8Array 256*4; null = tắt
    setCurve(data) {
      if (!data) { hasCurve = false; return; }
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, texCurve);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      hasCurve = true;
    },

    // canvas hiệu ứng ánh sáng (cùng tỉ lệ với ảnh); null = tắt
    setFx(drawable, tint) {
      if (!drawable) { hasFx = false; return; }
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, texFx);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawable);
      hasFx = true; fxTint = tint || [0.5, 0.5, 0.5, 0];
    },

    render(p, opts = {}) {
      if (!hasSource) return;
      const w = canvas.width, h = canvas.height;
      gl.viewport(0, 0, w, h);
      const k = Math.max(1, Math.max(srcW, srcH) / 1600);
      gl.uniform2f(U.u_texel, k / srcW, k / srcH);
      gl.uniform1f(U.u_original, opts.original ? 1 : 0);
      gl.uniform1f(U.u_split, opts.split == null ? -1 : opts.split);
      gl.uniform1f(U.u_fxAmt, hasFx ? (opts.fxAmt ?? 0) : 0);
      gl.uniform4f(U.u_fxTint, fxTint[0], fxTint[1], fxTint[2], fxTint[3]);
      for (const key of Object.keys(DEFAULT_PARAMS)) gl.uniform1f(U['u_' + key], p[key] || 0);
      gl.uniform1f(U.u_lutSize, lutSize);
      gl.uniform1f(U.u_lutAmt, hasLut ? (opts.lutAmt ?? 1) : 0);
      gl.uniform1f(U.u_curveOn, hasCurve ? 1 : 0);
      const hsl = opts.hsl;
      let hslOn = false;
      const flat = new Float32Array(24);
      if (hsl) for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) {
        const v = hsl[i][j] || 0; flat[i * 3 + j] = v; if (v) hslOn = true;
      }
      gl.uniform3fv(U.u_hsl, flat);
      gl.uniform1f(U.u_hslOn, hslOn ? 1 : 0);
      const aspect = srcW / srcH;
      const gr = 1100;
      gl.uniform2f(U.u_grainScale, aspect >= 1 ? gr : gr * aspect, aspect >= 1 ? gr / aspect : gr);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}
