// Bộ màu phim: dựng LUT 3D từ công thức. Các màu "kiểu Fujifilm" là mô phỏng tự dựng,
// không phải thuật toán gốc của Fujifilm.

export const LUT_N = 33;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lumaOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function rgb2hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6; if (h < 0) h += 1;
  }
  return [h, mx > 1e-6 ? d / mx : 0, mx];
}
function hsv2rgb(h, s, v) {
  const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}

function toneCurve(x, t) {
  if (t.gamma && t.gamma !== 1) x = Math.pow(x, t.gamma);
  const k = t.contrast || 0;
  if (k > 0) {
    const sc = x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);
    x = mix(x, sc, k);
  } else if (k < 0) {
    x = mix(x, 0.5, -k * 0.5);
  }
  // toe: làm cứng/mềm vùng tối; shoulder: nén vùng sáng
  if (t.toe) x = x - t.toe * 0.5 * x * Math.pow(1 - x, 3) * 4 * 0.25 * 4;
  if (t.shoulder) x = x - t.shoulder * 0.5 * (1 - x) * Math.pow(x, 3) * 4;
  const lo = t.lift || 0, hi = t.top ?? 1;
  return clamp01(lo + clamp01(x) * (hi - lo));
}

// Áp một công thức lên 1 điểm màu sRGB 0..1
function applyRecipe(rc, r, g, b) {
  if (rc.mono) {
    const w = rc.mono;
    const L = clamp01(r * w[0] + g * w[1] + b * w[2]);
    r = g = b = L;
  } else {
    if (rc.bands) {
      let [h, s, v] = rgb2hsv(r, g, b);
      let dh = 0, ds = 0, dl = 0;
      for (const bd of rc.bands) {
        let d = Math.abs(h * 360 - bd.h); d = Math.min(d, 360 - d);
        const w = Math.max(0, 1 - d / bd.w);
        if (w > 0) { dh += w * (bd.dh || 0); ds += w * (bd.ds || 0); dl += w * (bd.dl || 0); }
      }
      const chroma = sstep(0.03, 0.3, s);
      h = (h + (dh / 360) * chroma + 1) % 1;
      s = clamp01(s * (1 + ds));
      v = clamp01(v * (1 + dl * chroma));
      [r, g, b] = hsv2rgb(h, s, v);
    }
    if (rc.sat) {
      const L = lumaOf(r, g, b);
      // bão hoà mềm: giảm tác dụng với màu vốn đã rực để không bị bệt
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const k = rc.sat > 0 ? rc.sat * (1 - 0.5 * (mx - mn)) : rc.sat;
      r = L + (r - L) * (1 + k); g = L + (g - L) * (1 + k); b = L + (b - L) * (1 + k);
    }
  }
  const t = rc.tone || {};
  r = toneCurve(clamp01(r), t); g = toneCurve(clamp01(g), t); b = toneCurve(clamp01(b), t);
  if (rc.gain) { r *= rc.gain[0]; g *= rc.gain[1]; b *= rc.gain[2]; }
  if (rc.split) {
    const L = lumaOf(r, g, b);
    const ws = Math.pow(1 - L, 2), wh = Math.pow(L, 2);
    const sp = rc.split;
    if (sp.shadow) { r += sp.shadow[0] * ws; g += sp.shadow[1] * ws; b += sp.shadow[2] * ws; }
    if (sp.high) { r += sp.high[0] * wh; g += sp.high[1] * wh; b += sp.high[2] * wh; }
  }
  return [clamp01(r), clamp01(g), clamp01(b)];
}

// Trả về atlas RGBA (rộng n*n, cao n): điểm (b*n + r, g)
export function buildLut(recipe, n = LUT_N) {
  const data = new Uint8Array(n * n * n * 4);
  for (let bi = 0; bi < n; bi++) for (let gi = 0; gi < n; gi++) for (let ri = 0; ri < n; ri++) {
    const [r, g, b] = applyRecipe(recipe, ri / (n - 1), gi / (n - 1), bi / (n - 1));
    const o = (gi * n * n + bi * n + ri) * 4;
    data[o] = Math.round(r * 255); data[o + 1] = Math.round(g * 255); data[o + 2] = Math.round(b * 255); data[o + 3] = 255;
  }
  return { data, n };
}

// Đọc file .cube (LUT 3D) -> atlas
export function parseCube(text) {
  let n = 0, dmin = [0, 0, 0], dmax = [1, 1, 1];
  const vals = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const up = line.toUpperCase();
    if (up.startsWith('LUT_3D_SIZE')) { n = parseInt(line.split(/\s+/)[1], 10); continue; }
    if (up.startsWith('LUT_1D_SIZE')) throw new Error('File .cube này là LUT 1D, app chỉ dùng LUT 3D.');
    if (up.startsWith('DOMAIN_MIN')) { dmin = line.split(/\s+/).slice(1).map(Number); continue; }
    if (up.startsWith('DOMAIN_MAX')) { dmax = line.split(/\s+/).slice(1).map(Number); continue; }
    if (/^[A-Z_]/.test(up)) continue;
    const p = line.split(/\s+/);
    if (p.length >= 3) vals.push(+p[0], +p[1], +p[2]);
  }
  if (!n || vals.length < n * n * n * 3) throw new Error('File .cube không hợp lệ hoặc thiếu dữ liệu.');
  const src = (ri, gi, bi, c) => {
    const v = vals[(bi * n * n + gi * n + ri) * 3 + c];
    return clamp01((v - dmin[c]) / ((dmax[c] - dmin[c]) || 1));
  };
  // Giới hạn 64 để atlas không vượt 4096px
  const m = Math.min(n, 64);
  const data = new Uint8Array(m * m * m * 4);
  const tri = (fr, fg, fb, c) => {
    const x = fr * (n - 1), y = fg * (n - 1), z = fb * (n - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
    const x1 = Math.min(x0 + 1, n - 1), y1 = Math.min(y0 + 1, n - 1), z1 = Math.min(z0 + 1, n - 1);
    const tx = x - x0, ty = y - y0, tz = z - z0;
    const c00 = mix(src(x0, y0, z0, c), src(x1, y0, z0, c), tx), c10 = mix(src(x0, y1, z0, c), src(x1, y1, z0, c), tx);
    const c01 = mix(src(x0, y0, z1, c), src(x1, y0, z1, c), tx), c11 = mix(src(x0, y1, z1, c), src(x1, y1, z1, c), tx);
    return mix(mix(c00, c10, ty), mix(c01, c11, ty), tz);
  };
  for (let bi = 0; bi < m; bi++) for (let gi = 0; gi < m; gi++) for (let ri = 0; ri < m; ri++) {
    const o = (gi * m * m + bi * m + ri) * 4;
    for (let c = 0; c < 3; c++) {
      const v = m === n ? src(ri, gi, bi, c) : tri(ri / (m - 1), gi / (m - 1), bi / (m - 1), c);
      data[o + c] = Math.round(v * 255);
    }
    data[o + 3] = 255;
  }
  return { data, n: m };
}

// Áp LUT lên ImageData bằng CPU (dùng cho ảnh thu nhỏ)
export function applyLutToImageData(img, lut, amount = 1) {
  const { data: L, n } = lut;
  const d = img.data, s = (n - 1) / 255;
  for (let i = 0; i < d.length; i += 4) {
    const ri = Math.round(d[i] * s), gi = Math.round(d[i + 1] * s), bi = Math.round(d[i + 2] * s);
    const o = (gi * n * n + bi * n + ri) * 4;
    d[i] = mix(d[i], L[o], amount); d[i + 1] = mix(d[i + 1], L[o + 1], amount); d[i + 2] = mix(d[i + 2], L[o + 2], amount);
  }
  return img;
}

const B = { red: 0, orange: 30, yellow: 60, green: 120, aqua: 180, blue: 235, purple: 280, magenta: 320 };
const band = (name, w, dh, ds, dl) => ({ h: B[name], w, dh, ds, dl });

// group: 'fuji' | 'film' | 'bw'
export const LOOKS = [
  { id: 'provia', group: 'fuji', name: 'Provia', sub: 'Chuẩn', recipe: {
    sat: 0.06, tone: { contrast: 0.10 },
    bands: [band('blue', 50, 0, 0.05, -0.03)] } },
  { id: 'velvia', group: 'fuji', name: 'Velvia', sub: 'Rực rỡ', recipe: {
    sat: 0.38, tone: { contrast: 0.26, toe: 0.15 },
    bands: [band('blue', 55, -4, 0.12, -0.10), band('green', 60, -6, 0.12, -0.04), band('red', 35, 0, 0.06, -0.03), band('aqua', 40, 6, 0.08, -0.05)] } },
  { id: 'astia', group: 'fuji', name: 'Astia', sub: 'Mềm', recipe: {
    sat: 0.14, tone: { contrast: 0.02, shoulder: 0.15, lift: 0.012 },
    bands: [band('orange', 35, 0, -0.04, 0.03), band('blue', 50, 0, 0.06, 0)] } },
  { id: 'classic-chrome', group: 'fuji', name: 'Classic Chrome', sub: 'Trầm', recipe: {
    sat: -0.24, tone: { contrast: 0.20, toe: 0.30, shoulder: 0.10 },
    bands: [band('blue', 55, -10, -0.12, -0.14), band('aqua', 45, -6, -0.15, -0.08), band('red', 35, 4, -0.10, -0.05), band('green', 60, 8, -0.14, -0.04), band('yellow', 35, -4, -0.06, 0)],
    split: { shadow: [-0.006, 0.004, 0.006], high: [0.010, 0.006, -0.008] } } },
  { id: 'reala-ace', group: 'fuji', name: 'Reala Ace', sub: 'Trung thực', recipe: {
    sat: -0.02, tone: { contrast: 0.12, shoulder: 0.10 },
    bands: [band('orange', 35, -2, -0.03, 0.02), band('green', 60, 4, -0.05, 0), band('blue', 50, -3, 0, -0.04)],
    split: { shadow: [-0.004, 0, 0.006] } } },
  { id: 'pro-neg-hi', group: 'fuji', name: 'Pro Neg. Hi', sub: 'Chân dung', recipe: {
    sat: -0.08, tone: { contrast: 0.16, shoulder: 0.12 },
    bands: [band('orange', 35, 0, -0.05, 0.03)] } },
  { id: 'pro-neg-std', group: 'fuji', name: 'Pro Neg. Std', sub: 'Dịu', recipe: {
    sat: -0.14, tone: { contrast: -0.12, shoulder: 0.15, lift: 0.015 },
    bands: [band('orange', 35, 0, -0.05, 0.03)] } },
  { id: 'classic-neg', group: 'fuji', name: 'Classic Neg.', sub: 'Phim âm bản', recipe: {
    sat: -0.12, tone: { contrast: 0.30, toe: 0.25, shoulder: 0.18 },
    bands: [band('red', 35, 6, 0.10, -0.10), band('orange', 30, 3, -0.04, 0), band('green', 65, 22, -0.22, -0.06), band('aqua', 45, 8, -0.10, -0.05), band('blue', 55, -12, -0.10, -0.08), band('yellow', 35, 6, -0.12, 0)],
    split: { shadow: [-0.020, 0.008, 0.016], high: [0.022, 0.008, -0.020] } } },
  { id: 'nostalgic-neg', group: 'fuji', name: 'Nostalgic Neg.', sub: 'Hoài niệm', recipe: {
    sat: 0.06, tone: { contrast: 0.06, shoulder: 0.25, lift: 0.02 },
    bands: [band('orange', 40, -3, 0.10, 0), band('yellow', 35, -8, 0.08, 0), band('blue', 55, -8, -0.12, -0.04), band('green', 60, -8, -0.08, 0)],
    split: { shadow: [0.010, 0.002, -0.006], high: [0.040, 0.018, -0.036] } } },
  { id: 'eterna', group: 'fuji', name: 'Eterna', sub: 'Điện ảnh', recipe: {
    sat: -0.30, tone: { contrast: -0.22, shoulder: 0.25, lift: 0.035, top: 0.97 },
    bands: [band('blue', 55, -6, -0.05, 0), band('green', 60, 6, -0.08, 0)],
    split: { shadow: [-0.008, 0.006, 0.008] } } },
  { id: 'eterna-bb', group: 'fuji', name: 'Eterna Bleach', sub: 'Tẩy bạc', recipe: {
    sat: -0.55, tone: { contrast: 0.42, toe: 0.20 },
    split: { shadow: [-0.006, 0.004, 0.006] } } },

  { id: 'acros', group: 'bw', name: 'Acros', sub: 'Đen trắng', recipe: {
    mono: [0.24, 0.66, 0.10], tone: { contrast: 0.24, toe: 0.20, shoulder: 0.10 } } },
  { id: 'acros-r', group: 'bw', name: 'Acros + R', sub: 'Kính lọc đỏ', recipe: {
    mono: [0.62, 0.34, 0.04], tone: { contrast: 0.30, toe: 0.25, shoulder: 0.10 } } },
  { id: 'acros-ye', group: 'bw', name: 'Acros + Ye', sub: 'Kính lọc vàng', recipe: {
    mono: [0.42, 0.52, 0.06], tone: { contrast: 0.26, toe: 0.20, shoulder: 0.10 } } },
  { id: 'acros-g', group: 'bw', name: 'Acros + G', sub: 'Kính lọc lục', recipe: {
    mono: [0.16, 0.76, 0.08], tone: { contrast: 0.24, toe: 0.20, shoulder: 0.10 } } },
  { id: 'mono', group: 'bw', name: 'Monochrome', sub: 'Trung tính', recipe: {
    mono: [0.2126, 0.7152, 0.0722], tone: { contrast: 0.08 } } },
  { id: 'sepia', group: 'bw', name: 'Sepia', sub: 'Nâu cổ', recipe: {
    mono: [0.30, 0.60, 0.10], tone: { contrast: 0.06, lift: 0.02 }, gain: [1.07, 0.98, 0.84] } },

  { id: 'gold', group: 'film', name: 'Nắng vàng', sub: 'Ấm', recipe: {
    sat: 0.14, tone: { contrast: 0.12, shoulder: 0.15 },
    bands: [band('yellow', 40, -6, 0.10, 0), band('green', 60, -10, 0, 0), band('blue', 50, 0, -0.08, 0)],
    split: { shadow: [0.006, 0, -0.010], high: [0.030, 0.014, -0.030] } } },
  { id: 'portra', group: 'film', name: 'Da hồng', sub: 'Chân dung phim', recipe: {
    sat: -0.04, tone: { contrast: 0.02, shoulder: 0.28, lift: 0.025 },
    bands: [band('orange', 35, -3, -0.04, 0.05), band('green', 60, 10, -0.14, 0), band('blue', 55, -8, -0.10, 0.03)],
    split: { shadow: [0, 0.006, 0.006], high: [0.016, 0.006, -0.014] } } },
  { id: 'teal-orange', group: 'film', name: 'Teal & Orange', sub: 'Điện ảnh', recipe: {
    sat: 0.06, tone: { contrast: 0.20, toe: 0.12 },
    bands: [band('blue', 60, -22, 0.05, -0.05), band('green', 60, 30, -0.20, -0.04), band('orange', 40, 0, 0.14, 0), band('yellow', 30, -10, 0, 0)],
    split: { shadow: [-0.030, 0.012, 0.030], high: [0.030, 0.010, -0.030] } } },
  { id: 'cool', group: 'film', name: 'Sương lạnh', sub: 'Xanh trong', recipe: {
    sat: -0.10, tone: { contrast: 0.04, lift: 0.03, shoulder: 0.15 }, gain: [0.96, 1.0, 1.05],
    split: { shadow: [-0.010, 0.004, 0.020] } } },
  { id: 'faded', group: 'film', name: 'Phim cũ', sub: 'Phai màu', recipe: {
    sat: -0.20, tone: { contrast: -0.06, lift: 0.07, top: 0.95, shoulder: 0.20 },
    bands: [band('green', 60, 12, -0.10, 0)],
    split: { shadow: [0.010, 0.012, 0.022], high: [0.024, 0.016, -0.016] } } },
  { id: 'lomo', group: 'film', name: 'Lomo', sub: 'Đậm gắt', recipe: {
    sat: 0.28, tone: { contrast: 0.36, toe: 0.25 },
    bands: [band('blue', 55, -8, 0.10, -0.06), band('red', 35, 0, 0.10, 0)],
    split: { shadow: [-0.010, 0.010, 0.024], high: [0.020, 0.012, -0.016] } } },
  { id: 'pastel', group: 'film', name: 'Pastel', sub: 'Nhẹ nhàng', recipe: {
    sat: -0.16, tone: { contrast: -0.20, lift: 0.05, gamma: 0.92, shoulder: 0.10 },
    split: { high: [0.012, 0.004, 0.010] } } },
];

export const LOOK_GROUPS = [
  { id: 'fuji', name: 'Kiểu Fujifilm' },
  { id: 'bw', name: 'Đen trắng' },
  { id: 'film', name: 'Màu phim khác' },
  { id: 'custom', name: 'LUT của tôi' },
];

const cache = new Map();
export function getLookLut(look) {
  if (look.lut) return look.lut;           // LUT nhập từ .cube
  if (!cache.has(look.id)) cache.set(look.id, buildLut(look.recipe));
  return cache.get(look.id);
}
