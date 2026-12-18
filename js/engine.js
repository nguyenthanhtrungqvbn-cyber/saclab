// Bộ máy dựng ảnh bằng WebGL: chỉnh sáng/màu, LUT màu phim, đường cong, HSL, hạt, tối góc,
// tách tông, khử nhiễu, chỉnh ống kính, chỉnh cục bộ (mặt nạ), xuất Display P3, dither chống dải màu.
// WebGL1 một lượt (single pass) + một lượt phụ 128×128 cho độ trong (clarity), chỉ chạy khi cần.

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
uniform sampler2D u_blur;
uniform sampler2D u_m0, u_m1, u_m2, u_m3;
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
// mới
uniform vec4 u_splitT;   // hiHue(0..1), hiSat, shHue(0..1), shSat
uniform vec4 u_nr;       // nrLuma, nrColor, clarity, splitBalance
uniform vec4 u_lens;     // distort, vignette, ca, defringe
uniform vec4 u_misc;     // aspect, srcMax, dither, p3
uniform float u_maskOn;
uniform vec4 u_mGeo[4];  // radial: cx,cy,rx,ry | linear: x1,y1,x2,y2 (toạ độ ảnh 0..1, y hướng xuống)
uniform vec4 u_mPar[4];  // type(0 tắt,1 radial,2 linear,3 texture), feather, invert, angle | kênh texture
uniform vec4 u_mA[4];    // exposure, contrast, temp, tint (đã nhân amount)
uniform vec4 u_mB[4];    // sat, clarity, highlights, shadows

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

// Ống kính: méo hình (k1, tự phóng để không lộ viền) + quang sai màu ngang (R/B co giãn ngược nhau)
vec2 lensUV(vec2 uv){
  if (u_lens.x == 0.0) return uv;
  float asp = u_misc.x;
  vec2 p = (uv - 0.5) * vec2(asp, 1.0);
  float r2 = dot(p, p) / (0.25 * (asp * asp + 1.0));
  float a = u_lens.x * 0.08;
  float s = 1.0 - a * r2;
  if (a < 0.0) s /= (1.0 - a);
  return 0.5 + (uv - 0.5) * s;
}
vec3 src(vec2 uv){
  if (u_lens.z == 0.0) return texture2D(u_img, uv).rgb;
  vec2 d = uv - 0.5;
  float k = u_lens.z * 0.004;
  return vec3(texture2D(u_img, 0.5 + d * (1.0 + k)).r,
              texture2D(u_img, uv).g,
              texture2D(u_img, 0.5 + d * (1.0 - k)).b);
}

vec3 contrastFn(vec3 c, float k){
  if (k > 0.0) {
    vec3 sc = mix(2.0 * c * c, 1.0 - 2.0 * (1.0 - c) * (1.0 - c), step(0.5, c));
    return mix(c, sc, k * 0.8);
  }
  return mix(c, vec3(0.5), -k * 0.45);
}

float maskW(vec4 geo, vec4 par, vec4 tv){
  float t = par.x;
  float w = 0.0;
  float asp = u_misc.x;
  vec2 ip = vec2(v_uv.x, 1.0 - v_uv.y);
  if (t < 1.5) {
    vec2 d = (ip - geo.xy) * vec2(asp, 1.0);
    float ca = cos(par.w), sa = sin(par.w);
    d = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y);
    vec2 rr = max(geo.zw * vec2(asp, 1.0), vec2(1.0e-4));
    float r = length(d / rr);
    w = 1.0 - smoothstep(1.0 - max(par.y, 0.002), 1.0, r);
  } else if (t < 2.5) {
    vec2 sc = vec2(asp, 1.0);
    vec2 a = geo.xy * sc;
    vec2 ab = geo.zw * sc - a;
    float tt = dot(ip * sc - a, ab) / max(dot(ab, ab), 1.0e-8);
    w = 1.0 - smoothstep(0.0, 1.0, tt);
  } else {
    w = par.w < 0.5 ? tv.r * tv.a : (par.w < 1.5 ? tv.r : tv.a);
  }
  return par.z > 0.5 ? 1.0 - w : w;
}

vec3 toP3(vec3 c){
  vec3 a = abs(c);
  vec3 lin = sign(c) * mix(a / 12.92, pow((a + 0.055) / 1.055, vec3(2.4)), step(0.04045, a));
  mat3 M = mat3(0.8224621, 0.0331941, 0.0170827,
                0.1775380, 0.9668058, 0.0723974,
                0.0,       0.0,       0.9105199);
  lin = clamp(M * lin, 0.0, 1.0);
  return mix(lin * 12.92, 1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lin));
}

vec4 finish(vec3 c){
  if (u_misc.w > 0.5) c = toP3(c);
  if (u_misc.z > 0.0) {
    // interleaved gradient noise ±0.5/255 → triệt dải màu khi lượng tử 8-bit
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    c += (n - 0.5) * u_misc.z / 255.0;
  }
  return vec4(clamp(c, 0.0, 1.0), 1.0);
}

void main(){
  if (u_original > 0.5 || v_uv.x < u_split) {
    vec3 o = texture2D(u_img, v_uv).rgb;
    if (u_misc.w > 0.5) o = toP3(min(o, 1.0));
    gl_FragColor = vec4(clamp(o, 0.0, 1.0), 1.0); return;
  }
  vec2 suv = lensUV(v_uv);
  vec3 c = src(suv);

  // Mặt nạ chỉnh cục bộ: cộng dồn lượng chỉnh theo trọng số
  vec4 la = vec4(0.0), lb = vec4(0.0);
  if (u_maskOn > 0.5) {
    float w;
    if (u_mPar[0].x > 0.5) { w = maskW(u_mGeo[0], u_mPar[0], u_mPar[0].x > 2.5 ? texture2D(u_m0, suv) : vec4(0.0)); la += w * u_mA[0]; lb += w * u_mB[0]; }
    if (u_mPar[1].x > 0.5) { w = maskW(u_mGeo[1], u_mPar[1], u_mPar[1].x > 2.5 ? texture2D(u_m1, suv) : vec4(0.0)); la += w * u_mA[1]; lb += w * u_mB[1]; }
    if (u_mPar[2].x > 0.5) { w = maskW(u_mGeo[2], u_mPar[2], u_mPar[2].x > 2.5 ? texture2D(u_m2, suv) : vec4(0.0)); la += w * u_mA[2]; lb += w * u_mB[2]; }
    if (u_mPar[3].x > 0.5) { w = maskW(u_mGeo[3], u_mPar[3], u_mPar[3].x > 2.5 ? texture2D(u_m3, suv) : vec4(0.0)); la += w * u_mA[3]; lb += w * u_mB[3]; }
  }

  // Khử nhiễu độ sáng: bilateral 3×3 (bước 1.5 texel, lọc tuyến tính → phủ ~5×5)
  if (u_nr.x > 0.0) {
    float L0 = luma(c);
    float sig = 0.015 + 0.11 * u_nr.x;
    float inv = -0.5 / (sig * sig);
    float sum = 0.0, ws = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      float l = luma(src(suv + vec2(float(i), float(j)) * 1.5 * u_texel));
      float d = l - L0;
      float wt = exp(d * d * inv);
      sum += l * wt; ws += wt;
    }
    c += (sum / ws - L0) * min(1.0, u_nr.x * 1.5);
  }
  // Khử nhiễu màu: 12 điểm xoắn ốc bán kính lớn, chỉ trên kênh màu (giữ nguyên độ sáng), có giữ viền
  if (u_nr.y > 0.0) {
    float L0 = luma(c);
    vec3 ch0 = c - L0;
    vec3 acc = ch0; float ws = 1.0;
    float R = 2.5 + 6.0 * u_nr.y;
    float sc = 0.04 + 0.22 * u_nr.y;
    float invC = -0.5 / (sc * sc);
    for (int i = 0; i < 12; i++) {
      float fi = float(i);
      float ang = fi * 2.39996;
      vec2 o = vec2(cos(ang), sin(ang)) * sqrt((fi + 0.5) / 12.0) * R;
      vec3 s = src(suv + o * u_texel);
      float ls = luma(s);
      vec3 ch = s - ls;
      float dl = ls - L0;
      vec3 dc = ch - ch0;
      float wt = exp(dl * dl * -55.0 + dot(dc, dc) * invC);
      acc += ch * wt; ws += wt;
    }
    c = L0 + mix(ch0, acc / ws, min(1.0, u_nr.y * 1.4));
  }

  // Khử viền tím / xanh lá cạnh vùng tương phản cao
  if (u_lens.w > 0.0) {
    float Lc = luma(c);
    // viền màu chỉ xuất hiện sát vùng rất sáng → cần cả độ chênh lớn lẫn một hàng xóm sáng
    float l1 = luma(src(suv + vec2(3.0 * u_texel.x, 0.0)));
    float l2 = luma(src(suv - vec2(3.0 * u_texel.x, 0.0)));
    float l3 = luma(src(suv + vec2(0.0, 3.0 * u_texel.y)));
    float l4 = luma(src(suv - vec2(0.0, 3.0 * u_texel.y)));
    float lmax = max(max(l1, l2), max(l3, l4));
    float e = max(max(abs(l1 - Lc), abs(l2 - Lc)), max(abs(l3 - Lc), abs(l4 - Lc)));
    float purple = min(c.r, c.b) - c.g;
    float green = c.g - max(c.r, c.b);
    float f = max(smoothstep(0.02, 0.14, purple), smoothstep(0.02, 0.14, green));
    float wd = f * smoothstep(0.08, 0.25, e) * smoothstep(0.6, 0.85, lmax) * min(1.0, u_lens.w * 1.3);
    c = mix(c, vec3(Lc), wd);
  }

  // Độ nét (unsharp mask 4 điểm)
  if (u_sharpen != 0.0) {
    vec3 blur = (src(suv + vec2(u_texel.x, 0.0))
               + src(suv - vec2(u_texel.x, 0.0))
               + src(suv + vec2(0.0, u_texel.y))
               + src(suv - vec2(0.0, u_texel.y))) * 0.25;
    c = clamp(c + (c - blur) * u_sharpen * 1.6, 0.0, u_misc.y);
  }
  float Lbase = luma(c);

  // Phơi sáng + cân bằng trắng trong không gian tuyến tính
  vec3 lin = pow(c, vec3(2.2));
  lin *= exp2(u_exposure * 2.0);
  vec3 wb = vec3(1.0 + 0.30 * u_temp, 1.0 - 0.22 * u_tint, 1.0 - 0.30 * u_temp);
  wb /= dot(wb, LW);
  lin *= wb;
  if (la.x != 0.0 || la.z != 0.0 || la.w != 0.0) {
    vec3 wl = vec3(1.0 + 0.30 * la.z, 1.0 - 0.22 * la.w, 1.0 - 0.30 * la.z);
    wl /= dot(wl, LW);
    lin *= wl * exp2(la.x * 2.0);
  }
  // Sửa tối góc ống kính (tách riêng khỏi tối góc sáng tạo)
  if (u_lens.y != 0.0) {
    float asp = u_misc.x;
    vec2 p = (v_uv - 0.5) * vec2(asp, 1.0);
    float r2 = dot(p, p) / (0.25 * (asp * asp + 1.0));
    lin *= max(0.0, 1.0 + u_lens.y * 0.8 * (0.6 * r2 + 0.4 * r2 * r2));
  }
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
  if (la.y != 0.0) c = contrastFn(c, clamp(la.y, -1.0, 1.0));

  // Vùng sáng / vùng tối / trắng / đen
  float L = luma(c);
  float dL = (u_shadows + lb.w) * 2.0 * L * pow(1.0 - L, 3.0)
           + (u_highlights + lb.z) * 2.0 * (1.0 - L) * pow(L, 3.0)
           + u_whites * 0.30 * L * L
           + u_blacks * 0.18 * pow(1.0 - L, 4.0);
  float L2 = clamp(L + dL, 0.0, 1.0);
  c = mix(c + (L2 - L), c * (L2 / max(L, 0.001)), smoothstep(0.0, 0.3, L));
  c = clamp(c, 0.0, 1.0);

  // Độ trong (clarity): tương phản cục bộ vùng trung tính, từ ảnh mờ 128px
  float cl = u_nr.z + lb.y;
  if (cl != 0.0) {
    vec2 bt = vec2(0.7 / 128.0);
    vec3 bl = (texture2D(u_blur, suv) * 2.0
             + texture2D(u_blur, suv + bt) + texture2D(u_blur, suv - bt)
             + texture2D(u_blur, suv + vec2(bt.x, -bt.y)) + texture2D(u_blur, suv + vec2(-bt.x, bt.y))).rgb / 6.0;
    float det = Lbase - luma(bl);
    det = det / (1.0 + abs(det) * 4.0);
    float Lc = luma(c);
    float mid = 1.0 - pow(abs(2.0 * Lc - 1.0), 2.0);
    c = clamp(c + det * cl * 1.2 * mid, 0.0, 1.0);
  }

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
  if (lb.x != 0.0) c = mix(vec3(L), c, max(0.0, 1.0 + lb.x));

  // Tách tông: vùng tối nhân màu, vùng sáng "screen" màu → đen giữ đen, trắng giữ trắng; giữ độ sáng
  if (u_splitT.y + u_splitT.w > 0.0) {
    float Ls = clamp(luma(c), 0.0, 1.0);
    float piv = 0.5 - u_nr.w * 0.25;
    float wB = smoothstep(piv - 0.45, piv + 0.45, Ls);
    float wH = wB * smoothstep(0.0, 0.5, Ls);
    float wS = (1.0 - wB) * smoothstep(1.0, 0.5, Ls);
    vec3 th = hsv2rgb(vec3(u_splitT.x, 1.0, 1.0)); th -= luma(th);
    vec3 ts = hsv2rgb(vec3(u_splitT.z, 1.0, 1.0)); ts -= luma(ts);
    vec3 cs = c * (1.0 + ts * u_splitT.w * 0.6);
    vec3 chh = 1.0 - (1.0 - c) * (1.0 - th * u_splitT.y * 0.6);
    vec3 r = c + (cs - c) * wS + (chh - c) * wH;
    r += (luma(c) - luma(r)) * 0.85;
    c = r;
  }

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

  gl_FragColor = finish(c);
}`;

// Lượt phụ: thu nhỏ ảnh nguồn về 128×128 (lọc hộp 4×4 điểm) cho độ trong
const FRAG_DOWN = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_img;
uniform vec2 u_step;
void main(){
  vec3 s = vec3(0.0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++)
    s += texture2D(u_img, v_uv + (vec2(float(i), float(j)) - 1.5) * u_step).rgb;
  gl_FragColor = vec4(min(s / 16.0, 1.0), 1.0);
}`;

const BASE_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks',
  'temp', 'tint', 'sat', 'vib', 'fade', 'sharpen', 'grain', 'vignette'];

export const DEFAULT_PARAMS = {
  exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  temp: 0, tint: 0, sat: 0, vib: 0, fade: 0, sharpen: 0, grain: 0, vignette: 0,
  // Độ trong -1..1
  clarity: 0,
  // Tách tông: hue độ 0..360, sat 0..1, balance -1..1 (+ = thiên vùng sáng)
  splitHiHue: 0, splitHiSat: 0, splitShHue: 0, splitShSat: 0, splitBalance: 0,
  // Khử nhiễu 0..1
  nrLuma: 0, nrColor: 0,
  // Ống kính: méo -1..1 (+ sửa méo thùng/barrel, − sửa méo gối/pincushion), tối góc -1..1 (+ làm sáng góc),
  // quang sai màu -1..1, khử viền tím/xanh 0..1
  lensDistort: 0, lensVignette: 0, lensCA: 0, defringe: 0,
};

export const MAX_MASKS = 4;
const MASK_TYPES = { radial: 1, linear: 2, brush: 3, texture: 3 };

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error('Shader: ' + gl.getShaderInfoLog(s));
  }
  return s;
}

function link(gl, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'a_pos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Program: ' + gl.getProgramInfoLog(p));
  return p;
}

// float32 → half (IEEE 754 binary16), làm tròn gần nhất
const _f = new Float32Array(1), _u = new Uint32Array(_f.buffer);
function toHalf(v) {
  _f[0] = v; const x = _u[0];
  const sign = (x >>> 16) & 0x8000;
  const e = ((x >>> 23) & 0xff) - 112;
  let m = x & 0x7fffff;
  if (e <= 0) {
    if (e < -10) return sign;
    m |= 0x800000;
    const sh = 14 - e;
    let h = m >> sh;
    if ((m >> (sh - 1)) & 1) h++;
    return sign | h;
  }
  if (e >= 31) return sign | 0x7bff; // kẹp về số hữu hạn lớn nhất
  let h = sign | (e << 10) | (m >> 13);
  if (m & 0x1000) h++;
  return h;
}

export function createEngine(canvas, options = {}) {
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, alpha: false, antialias: false, premultipliedAlpha: false })
    || canvas.getContext('experimental-webgl', { preserveDrawingBuffer: true });
  if (!gl) throw new Error('Thiết bị không hỗ trợ WebGL');

  const prog = link(gl, FRAG);
  const progDown = link(gl, FRAG_DOWN);
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const U = {};
  const names = ['u_img', 'u_lut', 'u_curve', 'u_blur', 'u_m0', 'u_m1', 'u_m2', 'u_m3', 'u_texel', 'u_original',
    ...BASE_KEYS.map((k) => 'u_' + k),
    'u_split', 'u_fx', 'u_fxAmt', 'u_fxTint', 'u_lutSize', 'u_lutAmt', 'u_curveOn', 'u_hslOn', 'u_grainScale',
    'u_splitT', 'u_nr', 'u_lens', 'u_misc', 'u_maskOn'];
  for (const n of names) U[n] = gl.getUniformLocation(prog, n);
  U.u_hsl = gl.getUniformLocation(prog, 'u_hsl[0]');
  for (const n of ['u_mGeo', 'u_mPar', 'u_mA', 'u_mB']) U[n] = gl.getUniformLocation(prog, n + '[0]');
  const UD = { img: gl.getUniformLocation(progDown, 'u_img'), step: gl.getUniformLocation(progDown, 'u_step') };

  const maxUnits = gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS);
  const maskSlots = Math.max(0, Math.min(MAX_MASKS, maxUnits - 5));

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
  const texBlur = makeTex(4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 128, 128, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fboBlur = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboBlur);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texBlur, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const maskTex = []; // theo slot (setMaskTexture), {tex, ch}
  gl.uniform1i(U.u_img, 0);
  gl.uniform1i(U.u_lut, 1);
  gl.uniform1i(U.u_curve, 2);
  gl.uniform1i(U.u_fx, 3);
  gl.uniform1i(U.u_blur, 4);
  for (let i = 0; i < 4; i++) gl.uniform1i(U['u_m' + i], i < maskSlots ? 5 + i : 4);
  gl.useProgram(progDown);
  gl.uniform1i(UD.img, 0);
  gl.useProgram(prog);

  // Số thực nửa độ chính xác (16-bit) cho nguồn RAW
  const extHalf = gl.getExtension('OES_texture_half_float');
  const extHalfLin = gl.getExtension('OES_texture_half_float_linear');
  const halfOK = !!(extHalf && extHalfLin);

  let hasFx = false, fxTint = [0.5, 0.5, 0.5, 0];
  let srcW = 1, srcH = 1, hasLut = false, lutSize = 2, hasCurve = false, hasSource = false;
  let srcMax = 1, blurDirty = true, highPrecision = false;

  const p3Supported = 'drawingBufferColorSpace' in gl;
  function applyColorSpace(cs) {
    if (!p3Supported) return cs === 'srgb';
    try { gl.drawingBufferColorSpace = cs === 'display-p3' ? 'display-p3' : 'srgb'; } catch (e) { return false; }
    return gl.drawingBufferColorSpace === (cs === 'display-p3' ? 'display-p3' : 'srgb');
  }
  if (options.colorSpace) applyColorSpace(options.colorSpace);

  function uploadImg(fn) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texImg);
    fn();
    hasSource = true; blurDirty = true;
  }

  function updateBlur() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboBlur);
    gl.viewport(0, 0, 128, 128);
    gl.useProgram(progDown);
    gl.uniform2f(UD.step, 1 / 512, 1 / 512);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texImg);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(prog);
    blurDirty = false;
  }

  const fl = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
  const geo = new Float32Array(16), par = new Float32Array(16), mA = new Float32Array(16), mB = new Float32Array(16);

  return {
    canvas,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxMasks: maskSlots,
    supportsHalfFloat: halfOK,
    supportsP3: p3Supported,
    get highPrecision() { return highPrecision; },
    get colorSpace() { return p3Supported ? gl.drawingBufferColorSpace : 'srgb'; },

    setSource(drawable, w, h) {
      uploadImg(() => {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawable);
      });
      srcW = w; srcH = h; srcMax = 1; highPrecision = false;
    },

    // Nguồn độ chính xác cao (vd. RAW 16-bit). data: Uint16Array (0..max, mặc định 65535) hoặc Float32Array (0..1, có thể >1),
    // RGB hoặc RGBA (tự nhận theo độ dài), hàng đầu tiên là hàng TRÊN cùng của ảnh.
    // opts.linear = true nếu dữ liệu tuyến tính (sẽ mã hoá gamma 2.2 như ảnh thường); opts.max cho Uint16.
    // Trả về true nếu dùng texture half-float, false nếu phải lùi về 8-bit.
    setSourceFloat(data, w, h, opts = {}) {
      const N = w * h;
      const ch = Math.round(data.length / N);
      if (ch !== 3 && ch !== 4) throw new Error('setSourceFloat: dữ liệu phải là RGB hoặc RGBA');
      const isU16 = data instanceof Uint16Array;
      const max = opts.max || 65535;
      const g = opts.linear ? 1 / 2.2 : 1;
      let conv;
      if (halfOK) {
        if (isU16) {
          const lut = new Uint16Array(max + 1);
          for (let i = 0; i <= max; i++) lut[i] = toHalf(Math.pow(i / max, g));
          conv = (v) => lut[v > max ? max : v];
        } else conv = opts.linear ? (v) => toHalf(v > 0 ? Math.pow(v, g) : 0) : (v) => toHalf(v > 0 ? v : 0);
        const out = new Uint16Array(N * 3);
        for (let y = 0; y < h; y++) {
          let si = y * w * ch, di = (h - 1 - y) * w * 3;
          for (let x = 0; x < w; x++, si += ch, di += 3) {
            out[di] = conv(data[si]); out[di + 1] = conv(data[si + 1]); out[di + 2] = conv(data[si + 2]);
          }
        }
        let ok = true;
        uploadImg(() => {
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
          while (gl.getError()) { /* xoá lỗi cũ */ }
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, w, h, 0, gl.RGB, extHalf.HALF_FLOAT_OES, out);
          if (gl.getError()) ok = false;
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        });
        if (ok) { srcW = w; srcH = h; srcMax = 64; highPrecision = true; return true; }
      }
      // lùi về 8-bit
      const out8 = new Uint8Array(N * 4);
      const s8 = isU16 ? 255 / max : 255;
      for (let y = 0; y < h; y++) {
        let si = y * w * ch, di = (h - 1 - y) * w * 4;
        for (let x = 0; x < w; x++, si += ch, di += 4) {
          for (let k = 0; k < 3; k++) {
            let v = data[si + k] * s8;
            if (g !== 1) v = 255 * Math.pow(Math.max(0, v / 255), g);
            out8[di + k] = v < 0 ? 0 : v > 255 ? 255 : v + 0.5;
          }
          out8[di + 3] = 255;
        }
      }
      uploadImg(() => {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, out8);
      });
      srcW = w; srcH = h; srcMax = 1; highPrecision = false;
      return false;
    },

    setSize(w, h) {
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    },

    // 'srgb' | 'display-p3'. Trả về true nếu áp dụng được. Cần render lại sau khi đổi.
    setColorSpace(cs) { return applyColorSpace(cs); },

    // Mặt nạ dạng ảnh (cọ vẽ, tách người, trời…) cho slot i (0..3), cùng khung với ảnh nguồn.
    // channel: 'ra' (mặc định, trọng số = R×A: hợp cả canvas nền đen-trắng đục lẫn nét trắng trên nền trong suốt
    // và mặt nạ người của segment.js), 'r' hoặc 'a'. drawable = null để xoá.
    setMaskTexture(i, drawable, channel = 'ra') {
      if (i < 0 || i >= MAX_MASKS) return;
      if (!drawable) { if (maskTex[i]) { gl.deleteTexture(maskTex[i].tex); maskTex[i] = null; } return; }
      let m = maskTex[i];
      if (!m) {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        m = maskTex[i] = { tex: t, ch: 0 };
      }
      m.ch = channel === 'r' ? 1 : channel === 'a' ? 2 : 0;
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, m.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawable);
      gl.bindTexture(gl.TEXTURE_2D, texBlur); // trả unit 4 về texture ảnh mờ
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

    // opts: { original, split, lutAmt, hsl, fxAmt, dither (mặc định true), masks: [mask, ...] (tối đa 4) }
    render(p, opts = {}) {
      if (!hasSource) return;
      // mặt nạ
      geo.fill(0); par.fill(0); mA.fill(0); mB.fill(0);
      let maskOn = false, maskClar = false;
      const masks = Array.isArray(opts.masks) ? opts.masks : [];
      for (let i = 0; i < Math.min(masks.length, maskSlots); i++) {
        const m = masks[i];
        if (!m || m.enabled === false) continue;
        const t = MASK_TYPES[m.type] || 0;
        if (!t) continue;
        const a = m.adjust || {};
        const amt = fl(m.amount, 1);
        const o = i * 4;
        if (t === 1) {
          geo[o] = fl(m.cx, 0.5); geo[o + 1] = fl(m.cy, 0.5); geo[o + 2] = fl(m.rx, 0.25); geo[o + 3] = fl(m.ry, fl(m.rx, 0.25));
          par[o + 3] = fl(m.angle);
        } else if (t === 2) {
          geo[o] = fl(m.x1, 0.5); geo[o + 1] = fl(m.y1, 0); geo[o + 2] = fl(m.x2, 0.5); geo[o + 3] = fl(m.y2, 0.5);
        } else {
          const mt = maskTex[m.slot ?? i];
          if (!mt) continue;
          gl.activeTexture(gl.TEXTURE5 + i);
          gl.bindTexture(gl.TEXTURE_2D, mt.tex);
          par[o + 3] = mt.ch;
        }
        par[o] = t; par[o + 1] = Math.min(1, Math.max(0, fl(m.feather, 0.5))); par[o + 2] = m.invert ? 1 : 0;
        mA[o] = fl(a.exposure) * amt; mA[o + 1] = fl(a.contrast) * amt; mA[o + 2] = fl(a.temp) * amt; mA[o + 3] = fl(a.tint) * amt;
        mB[o] = fl(a.sat) * amt; mB[o + 1] = fl(a.clarity) * amt; mB[o + 2] = fl(a.highlights) * amt; mB[o + 3] = fl(a.shadows) * amt;
        if (mB[o + 1]) maskClar = true;
        maskOn = true;
      }
      if ((fl(p.clarity) || maskClar) && blurDirty) updateBlur();

      const w = canvas.width, h = canvas.height;
      gl.viewport(0, 0, w, h);
      const k = Math.max(1, Math.max(srcW, srcH) / 1600);
      gl.uniform2f(U.u_texel, k / srcW, k / srcH);
      gl.uniform1f(U.u_original, opts.original ? 1 : 0);
      gl.uniform1f(U.u_split, opts.split == null ? -1 : opts.split);
      gl.uniform1f(U.u_fxAmt, hasFx ? (opts.fxAmt ?? 0) : 0);
      gl.uniform4f(U.u_fxTint, fxTint[0], fxTint[1], fxTint[2], fxTint[3]);
      for (const key of BASE_KEYS) gl.uniform1f(U['u_' + key], p[key] || 0);
      gl.uniform4f(U.u_splitT, (fl(p.splitHiHue) % 360 + 360) % 360 / 360, Math.max(0, fl(p.splitHiSat)),
        (fl(p.splitShHue) % 360 + 360) % 360 / 360, Math.max(0, fl(p.splitShSat)));
      gl.uniform4f(U.u_nr, Math.max(0, fl(p.nrLuma)), Math.max(0, fl(p.nrColor)), fl(p.clarity), fl(p.splitBalance));
      gl.uniform4f(U.u_lens, fl(p.lensDistort), fl(p.lensVignette), fl(p.lensCA), Math.max(0, fl(p.defringe)));
      const p3 = p3Supported && gl.drawingBufferColorSpace === 'display-p3';
      gl.uniform4f(U.u_misc, srcW / srcH, srcMax, opts.dither === false ? 0 : 1, p3 ? 1 : 0);
      gl.uniform1f(U.u_maskOn, maskOn ? 1 : 0);
      gl.uniform4fv(U.u_mGeo, geo); gl.uniform4fv(U.u_mPar, par);
      gl.uniform4fv(U.u_mA, mA); gl.uniform4fv(U.u_mB, mB);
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
