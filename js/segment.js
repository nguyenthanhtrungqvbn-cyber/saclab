// segment.js — tách người khỏi nền bằng MediaPipe Image Segmenter (selfie_segmenter, chạy trên máy).
//   loadSegModel(onProgress)  -> Promise<void>
//   personMask(canvas)        -> Promise<HTMLCanvasElement|null>  mặt nạ (alpha = người), cạnh dài ≤ MASK_SIDE
//   applyBg(src, mask, bg)    -> canvas mới: người giữ nguyên, nền được làm mờ / thay màu / bỏ đi
//   BG_FILLS                  danh sách nền thay thế

const VENDOR = new URL('../vendor/mediapipe/', import.meta.url);
const URLS = {
  bundle: new URL('vision_bundle.mjs', VENDOR).href,
  loader: new URL('vision_wasm_internal.js', VENDOR).href,
  wasm: new URL('vision_wasm_internal.wasm', VENDOR).href,
  model: new URL('selfie_segmenter.tflite', VENDOR).href,
};
const SIZE_WASM = 14754812, SIZE_MODEL = 249537;
const MASK_SIDE = 1024;
const SEG_SIDE = 512;

let seg = null, loading = null;
const err = (msg, cause) => { const e = new Error(msg); if (cause) e.cause = cause; return e; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

async function fetchBytes(url, onBytes) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw err(`HTTP ${res.status} ${url}`);
  if (!res.body || !res.body.getReader) { const b = new Uint8Array(await res.arrayBuffer()); onBytes(b.length); return b; }
  const rd = res.body.getReader(), parts = [];
  let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onBytes(got); }
  const out = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function loadSegModel(onProgress) {
  const prog = typeof onProgress === 'function' ? onProgress : () => {};
  if (seg) return Promise.resolve();
  if (loading) return loading;
  loading = (async () => {
    if (typeof WebAssembly !== 'object') throw err('Trình duyệt không hỗ trợ WebAssembly nên không tách nền được.');
    let blobUrl = null;
    try {
      let gw = 0, gm = 0;
      const tick = () => prog(Math.min(0.92, 0.92 * (Math.min(gw, SIZE_WASM) + Math.min(gm, SIZE_MODEL)) / (SIZE_WASM + SIZE_MODEL)));
      const [mod, wasm, model] = await Promise.all([
        import(URLS.bundle),
        fetchBytes(URLS.wasm, (n) => { gw = n; tick(); }),
        fetchBytes(URLS.model, (n) => { gm = n; tick(); }),
      ]);
      blobUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
      prog(0.95);
      seg = await mod.ImageSegmenter.createFromOptions({ wasmLoaderPath: URLS.loader, wasmBinaryPath: blobUrl }, {
        baseOptions: { modelAssetBuffer: model, delegate: 'CPU' },
        runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
      });
    } catch (e) {
      seg = null;
      throw err('Không tải được mô hình tách nền. Kiểm tra kết nối mạng rồi thử lại.', e);
    } finally { if (blobUrl) URL.revokeObjectURL(blobUrl); }
    prog(1);
  })();
  loading.catch(() => {}).finally(() => { loading = null; });
  return loading;
}

// chạy mô hình trên một vùng (sx,sy,sw,sh) của ảnh; trả Float32Array kích thước ow×oh (xác suất là người)
function runRegion(img, sx, sy, sw, sh, ow, oh) {
  const k = Math.min(1, SEG_SIDE / Math.max(sw, sh));
  const iw = Math.max(1, Math.round(sw * k)), ih = Math.max(1, Math.round(sh * k));
  const c = mk(iw, ih), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, sx, sy, sw, sh, 0, 0, iw, ih);
  const res = seg.segment(c);
  try {
    const ms = res.confidenceMasks || [];
    const m = ms.length > 1 ? ms[ms.length - 1] : ms[0];
    if (!m) return null;
    const f = m.getAsFloat32Array(), mw = m.width, mh = m.height;
    // phóng về ow×oh (song tuyến)
    const out = new Float32Array(ow * oh);
    for (let y = 0; y < oh; y++) {
      const fy = clamp((y + 0.5) * mh / oh - 0.5, 0, mh - 1), y0 = Math.floor(fy), y1 = Math.min(mh - 1, y0 + 1), ty = fy - y0;
      for (let xx = 0; xx < ow; xx++) {
        const fx = clamp((xx + 0.5) * mw / ow - 0.5, 0, mw - 1), x0 = Math.floor(fx), x1 = Math.min(mw - 1, x0 + 1), tx = fx - x0;
        const a = f[y0 * mw + x0] + (f[y0 * mw + x1] - f[y0 * mw + x0]) * tx;
        const b = f[y1 * mw + x0] + (f[y1 * mw + x1] - f[y1 * mw + x0]) * tx;
        out[y * ow + xx] = a + (b - a) * ty;
      }
    }
    return out;
  } finally { if (res && res.close) res.close(); }
}

export async function personMask(img) {
  if (!seg) throw err('Mô hình tách nền chưa sẵn sàng.');
  const W = img.width, H = img.height;
  const k = Math.min(1, MASK_SIDE / Math.max(W, H));
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  let p = runRegion(img, 0, 0, W, H, w, h);
  if (!p) return null;
  // vùng có người
  let x0 = w, y0 = h, x1 = -1, y1 = -1, cnt = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (p[y * w + x] > 0.5) { cnt++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (cnt < w * h * 0.002) return null;
  // lần 2: chạy lại trên vùng có người để chi tiết hơn
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bw * bh < w * h * 0.6) {
    const mx = bw * 0.12 + 4, my = bh * 0.12 + 4;
    const cx0 = Math.max(0, Math.floor(x0 - mx)), cy0 = Math.max(0, Math.floor(y0 - my));
    const cx1 = Math.min(w, Math.ceil(x1 + 1 + mx)), cy1 = Math.min(h, Math.ceil(y1 + 1 + my));
    const cw = cx1 - cx0, ch = cy1 - cy0;
    const q = runRegion(img, cx0 / k, cy0 / k, cw / k, ch / k, cw, ch);
    if (q) {
      const np = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const inside = x >= cx0 && x < cx1 && y >= cy0 && y < cy1;
        np[y * w + x] = inside ? q[(y - cy0) * cw + (x - cx0)] : 0;
      }
      p = np;
    }
  }
  // tinh chỉnh viền bằng guided filter theo ảnh gốc (bám tóc, vai…)
  const g = mk(w, h), gx = g.getContext('2d', { willReadFrequently: true });
  gx.imageSmoothingQuality = 'high'; gx.drawImage(img, 0, 0, w, h);
  const d = gx.getImageData(0, 0, w, h).data, N = w * h;
  const I = new Float32Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4) I[i] = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255;
  const r = Math.max(2, Math.round(Math.max(w, h) / 160));
  const q = guided(I, p, w, h, r, 1e-3);
  const r2 = Math.max(1, Math.round(r / 3));
  const q2 = guided(I, q, w, h, r2, 4e-4);
  const out = gx.createImageData(w, h), o = out.data;
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    let a = (q2[i] - 0.5) * 1.35 + 0.5;
    a = clamp(a, 0, 1);
    o[j] = o[j + 1] = o[j + 2] = 255; o[j + 3] = Math.round(a * 255);
  }
  const mc = mk(w, h);
  mc.getContext('2d').putImageData(out, 0, 0);
  g.width = g.height = 0;
  return mc;
}

function guided(I, p, w, h, r, eps) {
  const N = w * h, tmp = new Float32Array(N), col = new Float64Array(w);
  const mI = new Float32Array(N), mp = new Float32Array(N), Ip = new Float32Array(N), II = new Float32Array(N);
  for (let i = 0; i < N; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mIp = new Float32Array(N), mII = new Float32Array(N);
  box(I, mI, tmp, col, w, h, r); box(p, mp, tmp, col, w, h, r);
  box(Ip, mIp, tmp, col, w, h, r); box(II, mII, tmp, col, w, h, r);
  const a = Ip, b = II; // tái dùng bộ nhớ
  for (let i = 0; i < N; i++) {
    const v = mII[i] - mI[i] * mI[i], cv = mIp[i] - mI[i] * mp[i];
    a[i] = cv / (v + eps); b[i] = mp[i] - a[i] * mI[i];
  }
  box(a, mIp, tmp, col, w, h, r); box(b, mII, tmp, col, w, h, r);
  const q = new Float32Array(N);
  for (let i = 0; i < N; i++) q[i] = mIp[i] * I[i] + mII[i];
  return q;
}

function box(src, dst, tmp, col, w, h, rad) {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s = 0;
    for (let x = 0; x <= Math.min(rad, w - 1); x++) s += src[row + x];
    for (let x = 0; x < w; x++) {
      const a = Math.max(0, x - rad), b = Math.min(w, x + rad + 1);
      tmp[row + x] = s / (b - a);
      if (x + rad + 1 < w) s += src[row + x + rad + 1];
      if (x - rad >= 0) s -= src[row + x - rad];
    }
  }
  col.fill(0);
  for (let y = 0; y <= Math.min(rad, h - 1); y++) { const row = y * w; for (let x = 0; x < w; x++) col[x] += tmp[row + x]; }
  for (let y = 0; y < h; y++) {
    const a = Math.max(0, y - rad), b = Math.min(h, y + rad + 1), inv = 1 / (b - a), row = y * w;
    for (let x = 0; x < w; x++) dst[row + x] = col[x] * inv;
    if (y + rad + 1 < h) { const r2 = (y + rad + 1) * w; for (let x = 0; x < w; x++) col[x] += tmp[r2 + x]; }
    if (y - rad >= 0) { const r2 = (y - rad) * w; for (let x = 0; x < w; x++) col[x] -= tmp[r2 + x]; }
  }
}

/* ---------- Nền thay thế ---------- */
export const BG_FILLS = [
  { id: 'cut', name: 'Trong suốt' },
  { id: '#ffffff', name: 'Trắng' }, { id: '#111111', name: 'Đen' }, { id: '#d9d9d6', name: 'Xám' },
  { id: '#f3ead9', name: 'Kem' }, { id: '#ffd6e0', name: 'Hồng' }, { id: '#cfe3ff', name: 'Xanh' },
  { id: '#2f6fd6', name: 'Xanh thẻ' }, { id: '#d23b3b', name: 'Đỏ thẻ' },
  { id: 'g:sunset', name: 'Hoàng hôn', stops: ['#ff9a5a', '#ff5e7e', '#6a3d9a'] },
  { id: 'g:sky', name: 'Bầu trời', stops: ['#8fd3ff', '#d7f0ff', '#ffffff'] },
  { id: 'g:pastel', name: 'Pastel', stops: ['#fbc2eb', '#a6c1ee'] },
  { id: 'g:mint', name: 'Bạc hà', stops: ['#d4fc79', '#96e6a1'] },
  { id: 'g:night', name: 'Đêm', stops: ['#0f2027', '#203a43', '#2c5364'] },
  { id: 'g:studio', name: 'Studio', radial: true, stops: ['#f2f2f2', '#9a9a9a'] },
];

export function paintFill(ctx, id, W, H) {
  const f = BG_FILLS.find((x) => x.id === id);
  if (id === 'cut') { // ô bàn cờ (chỉ để xem trước)
    const s = Math.max(8, Math.round(Math.max(W, H) / 48));
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#d6d6d6';
    for (let y = 0; y < H; y += s) for (let x = ((y / s) & 1) * s; x < W; x += 2 * s) ctx.fillRect(x, y, s, s);
    return;
  }
  if (f && f.stops) {
    const gr = f.radial ? ctx.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H * 0.4, Math.hypot(W, H) * 0.6) : ctx.createLinearGradient(0, 0, 0, H);
    f.stops.forEach((c, i) => gr.addColorStop(i / (f.stops.length - 1), c));
    ctx.fillStyle = gr;
  } else ctx.fillStyle = id || '#ffffff';
  ctx.fillRect(0, 0, W, H);
}

// nền mờ không bị "quầng" của người: làm mờ có chuẩn hoá theo trọng số nền
function blurredBackground(src, mask, amt, W, H) {
  const L = 480, k = Math.min(1, L / Math.max(W, H));
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), N = w * h;
  const c = mk(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(mask, 0, 0, w, h);
  const md = x.getImageData(0, 0, w, h).data;
  x.clearRect(0, 0, w, h); x.drawImage(src, 0, 0, w, h);
  const img = x.getImageData(0, 0, w, h), d = img.data;
  const rad = Math.max(1, Math.round((0.004 + amt * 0.03) * Math.max(w, h)));
  const wt = new Float32Array(N), ch = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    const m = md[j + 3] / 255, bw = Math.pow(1 - m, 2);
    wt[i] = bw; ch[0][i] = d[j] * bw; ch[1][i] = d[j + 1] * bw; ch[2][i] = d[j + 2] * bw;
  }
  const tmp = new Float32Array(N), col = new Float64Array(w), t2 = new Float32Array(N);
  const blur3 = (a) => { box(a, t2, tmp, col, w, h, rad); box(t2, a, tmp, col, w, h, rad); box(a, t2, tmp, col, w, h, rad); a.set(t2); };
  blur3(wt); for (const a of ch) blur3(a);
  // chỗ bị người che kín: dùng ảnh mờ thường
  const plain = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
  for (let i = 0, j = 0; i < N; i++, j += 4) { plain[0][i] = d[j]; plain[1][i] = d[j + 1]; plain[2][i] = d[j + 2]; }
  const r2 = rad * 2;
  for (const a of plain) { box(a, t2, tmp, col, w, h, r2); box(t2, a, tmp, col, w, h, r2); }
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    const ww = wt[i], t = clamp(ww / 0.08, 0, 1);
    for (let c2 = 0; c2 < 3; c2++) {
      const v = ww > 1e-4 ? ch[c2][i] / ww : plain[c2][i];
      d[j + c2] = v * t + plain[c2][i] * (1 - t);
    }
    d[j + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return c;
}

/**
 * bg = { mode:'blur'|'fill', amt:0..1, fill:id }
 * forExport: với nền 'cut' trả ảnh có nền trong suốt thay vì bàn cờ
 */
export function applyBg(src, mask, bg, forExport) {
  const W = src.width, H = src.height;
  const out = mk(W, H), x = out.getContext('2d');
  x.imageSmoothingQuality = 'high';
  // lớp người
  const person = mk(W, H), px = person.getContext('2d');
  px.imageSmoothingQuality = 'high';
  px.drawImage(src, 0, 0);
  px.globalCompositeOperation = 'destination-in';
  px.drawImage(mask, 0, 0, W, H);
  if (bg.mode === 'blur') {
    const b = blurredBackground(src, mask, clamp(bg.amt, 0, 1), W, H);
    x.drawImage(b, 0, 0, W, H);
    b.width = b.height = 0;
  } else if (!(forExport && bg.fill === 'cut')) paintFill(x, bg.fill, W, H);
  x.drawImage(person, 0, 0);
  person.width = person.height = 0;
  return out;
}
