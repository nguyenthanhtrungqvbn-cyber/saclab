import { createEngine, DEFAULT_PARAMS } from './engine.js';
import { LOOKS, LOOK_GROUPS, getLookLut, parseCube, applyLutToImageData } from './looks.js';
import { Overlay } from './overlay.js';
import { CropTool, bakeTransform } from './crop.js';
import { FACE_PARAMS, AUTO_BEAUTY, isNeutral, applyFace } from './reshape.js';
import { DECOR_GROUPS, DECORS, decorGeom, drawDecorUnder, drawDecorOver, applyClip, decorThumb } from './decor.js';
import { LIGHTS, drawLight, lightThumb } from './light.js';
import { RetouchTool, applyOp, applyOps, transformOps, stretchBand, unstretchY } from './retouch.js';
import { BG_FILLS, applyBg, paintFill } from './segment.js';
import { MAKEUP_PARTS, MAKEUP_LOOKS, makeupOn, applyMakeup } from './makeup.js';

const MAX_PIXELS = 16_000_000;
const PREVIEW_MAX = 1800;
const $ = (s, el = document) => el.querySelector(s);
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- Biểu tượng ---------- */
const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const I = {
  open: svg('<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="8.5" cy="10" r="1.6"/><path d="M21 15l-4.5-4.5L8 19"/>'),
  undo: svg('<path d="M8 6L4 10l4 4"/><path d="M4 10h10a6 6 0 010 12h-3"/>'),
  redo: svg('<path d="M16 6l4 4-4 4"/><path d="M20 10H10a6 6 0 000 12h3"/>'),
  reset: svg('<path d="M4 12a8 8 0 108-8H7"/><path d="M10 1L7 4l3 3"/>'),
  compare: svg('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 2v20"/><path d="M12 4h6a3 3 0 013 3v10a3 3 0 01-3 3h-6z" fill="currentColor" stroke="none" opacity=".35"/>'),
  looks: svg('<circle cx="9" cy="9" r="6"/><circle cx="15" cy="9" r="6"/><circle cx="12" cy="15" r="6"/>'),
  adjust: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  crop: svg('<path d="M7 2v15h15"/><path d="M2 7h15v15"/>'),
  text: svg('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
  sticker: svg('<path d="M20 12.5V7a3 3 0 00-3-3H7a3 3 0 00-3 3v10a3 3 0 003 3h5.5z"/><path d="M20 12.5c-4 0-7.5 3.500-7.500 7.500"/><path d="M8.500 10h.01M14 10h.01"/><path d="M8.500 13.500c1 1 2.500 1.200 3.500.6"/>'),
  draw: svg('<path d="M4 20l1-4L16.500 4.500a2.100 2.100 0 013 3L8 19z"/><path d="M14.500 6.500l3 3"/>'),
  light: svg('<circle cx="12" cy="12" r="4.500"/><path d="M12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22M5 5l1.800 1.800M17.200 17.200L19 19M5 19l1.800-1.800M17.200 6.800L19 5"/>'),
  beauty: svg('<path d="M12 3l1.600 4.400L18 9l-4.400 1.600L12 15l-1.600-4.400L6 9l4.400-1.600z"/><path d="M19 15l.700 1.800L21.500 17.500l-1.800.700L19 20l-.700-1.800L16.500 17.500l1.800-.700z"/>'),
  frame: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="7" width="10" height="10" rx="1"/>'),
  collage: svg('<rect x="3" y="3" width="8" height="11" rx="1.500"/><rect x="13" y="3" width="8" height="7" rx="1.500"/><rect x="3" y="16" width="8" height="5" rx="1.500"/><rect x="13" y="12" width="8" height="9" rx="1.500"/>'),
  clarity: svg('<path d="M12 3l2.500 5.500L20 9.500l-4 4 1 6-5-3-5 3 1-6-4-4 5.500-1z"/>'),
  blur: svg('<circle cx="12" cy="8" r="3.2"/><path d="M6 20c.6-3.600 3-5.500 6-5.500s5.400 1.900 6 5.500"/><path d="M3 4h2M3 8h2M3 12h2M19 4h2M19 8h2M19 12h2" opacity=".55"/>'),
  none: svg('<circle cx="12" cy="12" r="9"/><path d="M5.600 5.600l12.800 12.800"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  exposure: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900l2.100 2.100M17 17l2.100 2.100M4.900 19.100L7 17M17 7l2.100-2.100"/>'),
  contrast: svg('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 010 18z" fill="currentColor" stroke="none"/>'),
  highlights: svg('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 019 9h-9z" fill="currentColor" stroke="none"/>'),
  shadows: svg('<circle cx="12" cy="12" r="9"/><path d="M12 21a9 9 0 01-9-9h9z" fill="currentColor" stroke="none"/>'),
  whites: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 12h16" opacity=".5"/><path d="M8 8h8"/>'),
  blacks: svg('<rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor" fill-opacity=".35"/><path d="M8 16h8"/>'),
  temp: svg('<path d="M10 14V5a2 2 0 014 0v9a4 4 0 11-4 0z"/><path d="M12 11v6"/>'),
  tint: svg('<path d="M12 3s6 6.500 6 11a6 6 0 01-12 0c0-4.500 6-11 6-11z"/>'),
  sat: svg('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M9 5v14M15 5v14"/>'),
  vib: svg('<path d="M3 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0"/>'),
  fade: svg('<path d="M3 18L10 9l4 5 3-3 4 7z"/><path d="M3 5h18" opacity=".4"/>'),
  sharpen: svg('<path d="M12 3l9 17H3z"/>'),
  grain: svg('<path d="M6 6h.01M12 5h.01M18 7h.01M8 11h.01M15 11h.01M5 16h.01M11 17h.01M17 16h.01M20 12h.01M13 14h.01"/>', 'stroke-width="2.600"'),
  vignette: svg('<rect x="3" y="5" width="18" height="14" rx="3"/><ellipse cx="12" cy="12" rx="5" ry="3.500"/>'),
};

/* ---------- Danh mục ---------- */
// thanh mục dưới: mỗi mục có thể gồm vài bảng con
const TABS = [
  ['looks', 'Màu phim', I.looks, ['looks']],
  ['edit', 'Chỉnh sửa', I.adjust, ['adjust', 'light', 'crop', 'erase']],
  ['beauty', 'Làm đẹp', I.beauty, ['beauty', 'body']],
  ['blur', 'Phông & mờ', I.blur, ['blur']],
  ['deco', 'Chữ & vẽ', I.text, ['text', 'sticker', 'draw']],
  ['frame', 'Khung', I.frame, ['frame']],
  ['collage', 'Ghép ảnh', I.collage, null],
];
const SUB_NAMES = { adjust: 'Chỉnh màu', light: 'Ánh sáng', crop: 'Cắt xoay', beauty: 'Mặt & da', body: 'Dáng người', erase: 'Xoá vật thể', text: 'Chữ', sticker: 'Nhãn dán', draw: 'Vẽ' };
const groupOf = (tab) => TABS.find((t) => t[3] && t[3].includes(tab));
// [key, nhãn, min, max]
const ADJ = [
  ['exposure', 'Phơi sáng', -100, 100], ['contrast', 'Tương phản', -100, 100], ['highlights', 'Vùng sáng', -100, 100],
  ['shadows', 'Vùng tối', -100, 100], ['whites', 'Trắng', -100, 100], ['blacks', 'Đen', -100, 100],
  ['temp', 'Nhiệt độ', -100, 100], ['tint', 'Tint', -100, 100], ['sat', 'Bão hoà', -100, 100], ['vib', 'Rực màu', -100, 100],
  ['fade', 'Phai màu', 0, 100], ['clarity', 'Độ trong', -100, 100], ['sharpen', 'Độ nét', 0, 100], ['grain', 'Hạt phim', 0, 100], ['vignette', 'Tối góc', -100, 100],
];
const HSL_BANDS = [['Đỏ', '#e5484d'], ['Cam', '#f08c2e'], ['Vàng', '#f2cf3a'], ['Lục', '#4caf50'], ['Ngọc', '#35c2c1'], ['Lam', '#3b82f6'], ['Tím', '#8b5cf6'], ['Hồng', '#e056c1']];
const COLORS = ['#ffffff', '#111111', '#f5b83d', '#ff6b4a', '#e5484d', '#ff8fb1', '#8b5cf6', '#3b82f6', '#35c2c1', '#4caf50', '#f2cf3a', '#8a6a4a'];
const FRAME_COLORS = ['#ffffff', '#111111', '#f3ead9', '#d9d9d6', '#2b2b2e', '#f5d7c8', '#c9d8cf', '#f5b83d'];
const FONTS = [['sans', 'Không chân'], ['serif', 'Có chân'], ['display', 'Tiêu đề'], ['hand', 'Viết tay'], ['mono', 'Đánh máy']];
const ASPECTS = [['Tự do', null], ['Gốc', 'original'], ['1:1', 1], ['4:5', 4 / 5], ['3:4', 3 / 4], ['2:3', 2 / 3], ['9:16', 9 / 16], ['16:9', 16 / 9], ['3:2', 3 / 2], ['4:3', 4 / 3]];
const STICKERS = {
  'Cảm xúc': '😀 😂 🥰 😍 😎 🤩 🥳 😇 😜 🤔 😴 😭 😡 🥺 😱 🤗 🫶 👍 👏 🙌 ✌️ 🤟 💪 🙏',
  'Trang trí': '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💖 ✨ ⭐ 🌟 💫 🔥 💥 🎀 🎉 🎈 👑 💎 🌈 ☁️ ☀️ 🌙',
  'Thiên nhiên': '🌸 🌺 🌻 🌹 🌷 🍀 🌿 🍃 🍂 🌴 🌵 🌊 🏔️ 🌋 🐶 🐱 🐰 🦊 🐼 🦋 🐝 🐠 🕊️ 🦄',
  'Ăn uống': '☕ 🧋 🍵 🍺 🍷 🍰 🎂 🍩 🍪 🍓 🍉 🍑 🍜 🍣 🍕 🍔 🍟 🌮 🍦 🥐',
  'Du lịch': '✈️ 🚗 🛵 🚲 ⛵ 🏖️ 🏕️ 🗺️ 📍 📷 🎒 🕶️ 🏠 🗼 🎡 ⛩️ 🎵 🎧 ⚽ 🏆',
  'Ký hiệu': '♡ ★ ☆ ✦ ✿ ❀ ☾ ☼ ➜ ✓ ✗ ∞ # @ & ! ?',
};

/* ---------- Trạng thái ---------- */
const idCurve = () => [[0, 0], [1, 1]];
const newState = () => ({
  params: { ...DEFAULT_PARAMS }, lookId: null, lookAmt: 1,
  curves: { rgb: idCurve(), r: idCurve(), g: idCurve(), b: idCurve() },
  hsl: Array.from({ length: 8 }, () => [0, 0, 0]),
  frame: { size: 0, color: '#ffffff', square: false, mode: 'border', decor: null, decorText: '', shotOn: true, info: { camera: '', lens: '', shot: '', date: '', place: '', extra: [] } },
  geom: null,
  retouch: [],
  light: { id: null, amt: 0.7, x: 0.75, y: 0.25 },
  face: null,
  bg: null, // { mode:'blur'|'fill', amt, fill }
  makeup: null,
  masks: [], // chỉnh cục bộ (định dạng của engine)
  body: null, // { y0, y1, k } kéo dài chân (tỉ lệ theo ảnh trước khi kéo)
});
let state = newState();
const ui = {
  tab: 'looks', lookGroup: 'fuji', adjMode: 'basic', adjKey: 'exposure', curveCh: 'rgb', hslBand: 0,
  aspect: null, stickerCat: 'Cảm xúc',
  textStyle: { color: '#ffffff', font: 'sans', weight: 700, stroke: null, bg: null, align: 'center' },
  brush: { type: 'pen', color: '#ffffff', size: 0.012, opacity: 1, eraser: false },
  save: { fmt: 'jpg95', size: 0, p3: false },
  beautyMode: 'face',
  beautyBrush: { heal: { size: 0.02 }, smooth: { size: 0.05, strength: 0.6 } },
  blurMode: 'bokeh',
  faceKey: 'slim',
  mkPart: 'lip',
  splitKey: 'splitHiHue', detailKey: 'nrLuma', maskSel: 0, maskKey: 'exposure',
  bodyMode: 'legs',
  warpBrush: { size: 0.08 },
  lastSub: {},
  blurBrush: { mosaic: { size: 0.05, strength: 0.5 }, blur: { size: 0.06, strength: 0.5 }, maskAdd: { size: 0.03 }, maskErase: { size: 0.03 } },
  eraseBrush: { size: 0.04 },
  maskBrush: null,
};
let original = null, work = null, preview = null;
let base = null; // ảnh sau cắt xoay + xoá mụn, trước khi chỉnh dáng mặt
let engine, overlay, retouch = null, crop = null;
let comparing = false, hasImage = false;
const customLooks = [];
let history = [], hIndex = -1;

const dom = {
  viewport: $('#viewport'), empty: $('#empty'), frame: $('#frame'), stage: $('#stage'), gl: $('#gl'),
  cropHost: $('#cropHost'), panel: $('#panel'), tabs: $('#tabs'), toast: $('#toast'), busy: $('#busy'),
  busyText: $('#busyText'), badge: $('#badge'), sheet: $('#sheet'), sheetCard: $('#sheetCard'),
  file: $('#fileInput'), cube: $('#cubeInput'),
};

/* ---------- Tiện ích ---------- */
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function freeCanvas(c) { if (c) { c.width = 0; c.height = 0; } }
let toastTimer;
function toast(msg, ms = 2400) {
  dom.toast.textContent = msg; dom.toast.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { dom.toast.hidden = true; }, ms);
}
function busy(msg) { if (msg) { dom.busyText.textContent = msg; dom.busy.hidden = false; } else dom.busy.hidden = true; }
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const allLooks = () => LOOKS.concat(customLooks);
const findLook = (id) => allLooks().find((l) => l.id === id) || null;

/* ---------- Đường cong ---------- */
function curveLut(pts) {
  const n = pts.length, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const out = new Float32Array(256);
  if (n < 2) { for (let i = 0; i < 256; i++) out[i] = i / 255; return out; }
  const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  let k = 0;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    let y;
    if (x <= xs[0]) y = ys[0];
    else if (x >= xs[n - 1]) y = ys[n - 1];
    else {
      while (k < n - 2 && x > xs[k + 1]) k++;
      const h = xs[k + 1] - xs[k], t = (x - xs[k]) / h, t2 = t * t, t3 = t2 * t;
      y = (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
    }
    out[i] = Math.min(1, Math.max(0, y));
  }
  return out;
}
const isIdCurve = (p) => p.length === 2 && p[0][0] === 0 && p[0][1] === 0 && p[1][0] === 1 && p[1][1] === 1;
function syncCurves() {
  const c = state.curves;
  if (isIdCurve(c.rgb) && isIdCurve(c.r) && isIdCurve(c.g) && isIdCurve(c.b)) { engine.setCurve(null); return; }
  const M = curveLut(c.rgb), R = curveLut(c.r), G = curveLut(c.g), B = curveLut(c.b);
  const data = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) {
    const j = Math.round(M[i] * 255);
    data[i * 4] = Math.round(R[j] * 255); data[i * 4 + 1] = Math.round(G[j] * 255); data[i * 4 + 2] = Math.round(B[j] * 255); data[i * 4 + 3] = 255;
  }
  engine.setCurve(data);
}
function syncLook() {
  const look = findLook(state.lookId);
  if (!look) { engine.setLut(null); return; }
  const lut = getLookLut(look);
  engine.setLut(lut.data, lut.n);
}

/* ---------- Công thức màu: lưu, sao chép, dán, áp hàng loạt ---------- */
const RECIPE_KEYS = ['params', 'lookId', 'lookAmt', 'curves', 'hsl', 'light'];
const recipeOf = (st) => JSON.parse(JSON.stringify(Object.fromEntries(RECIPE_KEYS.map((k) => [k, st[k]]))));
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { toast('Bộ nhớ trình duyệt đầy, không lưu được.', 3500); return false; } };
function applyRecipe(r) {
  if (!r) return;
  const base0 = newState();
  for (const k of RECIPE_KEYS) state[k] = r[k] !== undefined ? JSON.parse(JSON.stringify(r[k])) : base0[k];
  state.params = { ...DEFAULT_PARAMS, ...state.params };
  if (state.lookId && !findLook(state.lookId)) state.lookId = null;
  syncLook(); syncCurves(); syncLight(); render(); commit(); renderPanel();
}
function savePreset() {
  const name = prompt('Tên công thức:', 'Công thức ' + (lsGet('mmlab-presets', []).length + 1));
  if (name == null) return;
  const list = lsGet('mmlab-presets', []);
  list.unshift({ id: 'p' + Date.now().toString(36), name: name.trim().slice(0, 30) || 'Công thức', r: recipeOf(state) });
  if (lsSet('mmlab-presets', list)) { toast('Đã lưu công thức.'); renderPanel(); }
}
function copyRecipe() { if (lsSet('mmlab-clip', recipeOf(state))) toast('Đã sao chép công thức màu. Mở ảnh khác rồi bấm Dán.', 3000); }
function pasteRecipe() { const r = lsGet('mmlab-clip', null); if (!r) { toast('Chưa sao chép công thức nào.'); return; } applyRecipe(r); toast('Đã dán công thức màu.'); }
// Áp công thức hiện tại cho nhiều ảnh, xuất JPEG
function batchApply() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.multiple = true; inp.accept = 'image/*,.dng,.raf,.cr2,.cr3,.nef,.arw,.orf,.rw2,.pef,.srw';
  inp.addEventListener('change', async () => {
    const files = [...inp.files].slice(0, 30);
    if (!files.length) return;
    const out = [];
    try {
      for (let i = 0; i < files.length; i++) {
        busy(`Đang áp màu ${i + 1}/${files.length}…`);
        await nextFrame();
        try {
          const c = await decodeToCanvas(files[i]);
          const k = Math.min(1, engine.maxTextureSize / Math.max(c.width, c.height));
          const w = Math.round(c.width * k), h = Math.round(c.height * k);
          engine.setSource(c, w, h); engine.setSize(w, h);
          if (state.light && state.light.id) lightTo(makeCanvas(w, h));
          engine.render(state.params, { lutAmt: state.lookAmt, hsl: state.hsl, fxAmt: state.light && state.light.id ? state.light.amt : 0 });
          const o = makeCanvas(w, h); o.getContext('2d').drawImage(engine.canvas, 0, 0);
          let blob = await new Promise((res) => o.toBlob(res, 'image/jpeg', 0.92));
          if (blob) { try { const m = await import('./exif-write.js'); const seg = await m.extractExifSegment(files[i]); if (seg) blob = await m.injectExif(blob, seg, { width: w, height: h }); } catch (_) {} }
          freeCanvas(o); freeCanvas(c);
          if (blob) out.push(new File([blob], files[i].name.replace(/\.[^.]+$/, '') + '-mmlab.jpg', { type: 'image/jpeg' }));
        } catch (e) { console.warn(e); }
      }
    } finally { if (hasImage) { useSource(); renderNow(); } busy(null); }
    if (!out.length) { toast('Không xử lý được ảnh nào.'); return; }
    const c = dom.sheetCard; c.textContent = '';
    c.append(el('<h2>Đã áp màu xong</h2>'), el(`<p>${out.length}/${files.length} ảnh</p>`));
    const can = !!(navigator.canShare && navigator.canShare({ files: out }));
    if (can) {
      const sh = el('<button class="big">Lưu tất cả vào Ảnh</button>');
      sh.addEventListener('click', async () => { try { await navigator.share({ files: out }); } catch (e) { if (e.name !== 'AbortError') toast('Không mở được bảng chia sẻ.', 3000); } });
      c.append(sh);
    } else {
      const dl = el('<button class="big">Tải tất cả</button>');
      dl.addEventListener('click', () => { for (const f of out) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); } });
      c.append(dl);
    }
    const done = el('<button class="big alt">Xong</button>'); done.addEventListener('click', closeSheet);
    c.append(done);
    dom.sheet.hidden = false;
  });
  inp.click();
}

/* ---------- Dựng hình ---------- */
let rafId = 0;
function renderNow() {
  if (!hasImage) return;
  engine.render(state.params, { lutAmt: state.lookAmt, hsl: state.hsl, original: comparing, split: ui.split, fxAmt: state.light && state.light.id ? state.light.amt : 0, masks: liveMasks() });
  drawMaskGuides();
  clipOverlays();
}
function render() { if (!rafId) rafId = requestAnimationFrame(() => { rafId = 0; renderNow(); }); }

function frameGeom(w, h) {
  const fr = state.frame;
  if (fr.mode === 'decor' && fr.decor) {
    // tính khung trên ảnh chuẩn hoá cạnh dài 1600 px rồi quy về kích thước ảnh thật
    const q = 1600 / Math.max(w, h);
    const g = decorGeom(fr.decor, Math.round(w * q), Math.round(h * q)), k = 1 / q;
    return { W: g.W * k, H: g.H * k, x: g.x * k, y: g.y * k, pw: g.w * k, ph: g.h * k, bar: null, decor: g };
  }
  if (fr.mode === 'info') {
    const m = Math.min(w, h), L = Math.max(w, h);
    const b = Math.round(Math.max(fr.size, 0.018) * m);
    const bar = Math.round(L * 0.085);
    return { W: w + 2 * b, H: h + 2 * b + bar, x: b, y: b, bar: { y: h + 2 * b, h: bar } };
  }
  const b = Math.round(fr.size * Math.min(w, h));
  let W = w + 2 * b, H = h + 2 * b, x = b, y = b;
  if (fr.square) { const S = Math.max(W, H); x = Math.round((S - w) / 2); y = Math.round((S - h) / 2); W = H = S; }
  return { W, H, x, y, bar: null };
}

/* ---------- Khung thông tin máy chụp ---------- */
const infoCanvas = el('<canvas class="infobar" hidden></canvas>');
dom.frame.append(infoCanvas);
/* ---------- Khung trang trí ---------- */
const decorUnder = el('<canvas class="decor-under" hidden></canvas>'), decorOver = el('<canvas class="decor-over" hidden></canvas>');
dom.frame.prepend(decorUnder); dom.frame.append(decorOver);
const decorOpts = () => (state.frame.decorText ? { text: state.frame.decorText } : {});
// vẽ phần khung phủ lên ảnh: nền khung ở ngoài vùng cắt (ảnh hình tròn, tim…) + hoa lá đè mép
function paintDecorOver(ctx, g, k, Wpx, Hpx) {
  const id = state.frame.decor, o = decorOpts();
  if (g.clip) {
    const t = makeCanvas(Wpx, Hpx), x = t.getContext('2d');
    x.setTransform(k, 0, 0, k, 0, 0); drawDecorUnder(x, id, g, o);
    x.save(); x.globalCompositeOperation = 'destination-out'; applyClip(x, g); x.fillRect(-10, -10, g.W + 20, g.H + 20); x.restore();
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(t, 0, 0); ctx.restore();
    freeCanvas(t);
  }
  ctx.save(); ctx.setTransform(k, 0, 0, k, 0, 0); drawDecorOver(ctx, id, g, o); ctx.restore();
}
function drawDecorPreview(s, f) {
  const on = !!f.decor;
  decorUnder.hidden = decorOver.hidden = !on;
  dom.frame.classList.toggle('decor', on);
  if (!on) return;
  const g = f.decor, dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = f.W * s, ch = f.H * s, pw = Math.max(1, Math.round(cw * dpr)), ph = Math.max(1, Math.round(ch * dpr));
  const k = pw / g.W;
  for (const c of [decorUnder, decorOver]) { c.style.cssText = `position:absolute;left:0;top:0;width:${cw}px;height:${ch}px`; c.width = pw; c.height = ph; }
  const u = decorUnder.getContext('2d'); u.setTransform(k, 0, 0, k, 0, 0); drawDecorUnder(u, state.frame.decor, g, decorOpts());
  paintDecorOver(decorOver.getContext('2d'), g, k, pw, ph);
}
function infoTextColor(bg) {
  const n = parseInt(bg.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? ['#141414', '#6b6b6b'] : ['#f4f4f4', '#a8a8a8'];
}
function fitText(ctx, text, maxW) {
  if (!text || ctx.measureText(text).width <= maxW) return text || '';
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
// Vẽ dải thông tin vào vùng (x, y, w, h) của ctx
function drawInfoBar(ctx, x, y, w, h) {
  const fr = state.frame, info = fr.info;
  const [c1, c2] = infoTextColor(fr.color);
  ctx.save();
  ctx.fillStyle = fr.color; ctx.fillRect(x, y, w, h);
  const pad = h * 0.42, mid = y + h / 2;
  const big = h * 0.26, small = h * 0.19;
  const font = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", "Segoe UI", Roboto, sans-serif';
  const half = (w - pad * 2) / 2 - h * 0.3;
  ctx.textBaseline = 'alphabetic';
  // trái: máy + ống kính
  ctx.textAlign = 'left';
  const cam = info.camera || 'Mật Mía Lab';
  ctx.fillStyle = c1;
  if (fr.shotOn) {
    ctx.font = `400 ${big}px ${font}`;
    const pre = 'Shot on ';
    const pw = ctx.measureText(pre).width;
    ctx.fillText(pre, x + pad, mid - h * 0.04);
    ctx.font = `700 ${big}px ${font}`;
    ctx.fillText(fitText(ctx, cam, half - pw), x + pad + pw, mid - h * 0.04);
  } else {
    ctx.font = `700 ${big}px ${font}`;
    ctx.fillText(fitText(ctx, cam, half), x + pad, mid - h * 0.04);
  }
  ctx.fillStyle = c2; ctx.font = `400 ${small}px ${font}`;
  const extras = (info.extra || []).filter((e) => e.value && e.value.trim()).map((e) => (e.label && e.label.trim() ? `${e.label.trim()}: ${e.value.trim()}` : e.value.trim()));
  const left2 = [info.lens, ...extras].filter(Boolean).join('  ·  ');
  if (left2) ctx.fillText(fitText(ctx, left2, half), x + pad, mid + h * 0.26);
  // phải: thông số + ngày giờ, địa điểm
  ctx.textAlign = 'right';
  ctx.fillStyle = c1; ctx.font = `600 ${big}px ${font}`;
  const rx = x + w - pad;
  const shot = info.shot || '';
  if (shot) ctx.fillText(fitText(ctx, shot, half), rx, mid - h * 0.04);
  const sub = [info.date, info.place].filter(Boolean).join('  ·  ');
  ctx.fillStyle = c2; ctx.font = `400 ${small}px ${font}`;
  if (sub) ctx.fillText(fitText(ctx, sub, half), rx, shot ? mid + h * 0.26 : mid + small * 0.35);
  // vạch ngăn
  const rw = Math.max(ctx.measureText(sub).width, (ctx.font = `600 ${big}px ${font}`, ctx.measureText(shot).width));
  const lx = rx - Math.min(rw, half) - h * 0.28;
  if (shot || sub) { ctx.fillStyle = c2; ctx.globalAlpha = 0.5; ctx.fillRect(lx, mid - h * 0.24, Math.max(1, h * 0.012), h * 0.48); }
  ctx.restore();
}
function drawInfoPreview(scale) {
  const f = frameGeom(work.width, work.height);
  if (!f.bar) { infoCanvas.hidden = true; return; }
  const dpr = Math.min(3, window.devicePixelRatio || 1) * Math.min(3, view.z || 1);
  const cw = f.W * scale, ch = f.bar.h * scale;
  infoCanvas.hidden = false;
  infoCanvas.style.cssText = `position:absolute;left:0;top:${f.bar.y * scale}px;width:${cw}px;height:${ch}px`;
  infoCanvas.width = Math.max(1, Math.round(cw * dpr)); infoCanvas.height = Math.max(1, Math.round(ch * dpr));
  const ctx = infoCanvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawInfoBar(ctx, 0, 0, cw, ch);
}
function fmtDate(d) { return d ? d.replace(/^(\d{4})-(\d{2})-(\d{2})/, '$1.$2.$3') : ''; }
function fmtGps(g) {
  if (!g) return '';
  const f = (v, p, n) => `${Math.abs(v).toFixed(4)}°${v >= 0 ? p : n}`;
  return `${f(g.lat, 'N', 'S')} ${f(g.lon, 'E', 'W')}`;
}
// Khối chữ thông tin máy dạng nhãn dán: kéo, chụm để phóng to, xoay được
function infoBlockURL() {
  const fr = state.frame, info = fr.info;
  const font = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", "Segoe UI", Roboto, sans-serif';
  const extras = (info.extra || []).filter((e) => e.value && e.value.trim()).map((e) => (e.label && e.label.trim() ? `${e.label.trim()}: ${e.value.trim()}` : e.value.trim()));
  const lines = [];
  lines.push({ pre: fr.shotOn ? 'Shot on ' : '', main: info.camera || 'Mật Mía Lab', size: 64, weight: 700 });
  if (info.shot) lines.push({ main: info.shot, size: 44, weight: 600 });
  const l3 = [info.lens, ...extras].filter(Boolean).join('  ·  ');
  if (l3) lines.push({ main: l3, size: 36, weight: 400 });
  const l4 = [info.date, info.place].filter(Boolean).join('  ·  ');
  if (l4) lines.push({ main: l4, size: 36, weight: 400 });
  const m = document.createElement('canvas').getContext('2d');
  let W = 0, H = 0;
  for (const l of lines) {
    m.font = `400 ${l.size}px ${font}`; const pw = l.pre ? m.measureText(l.pre).width : 0;
    m.font = `${l.weight} ${l.size}px ${font}`; l.pw = pw; l.w = pw + m.measureText(l.main).width;
    W = Math.max(W, l.w); H += l.size * 1.35;
  }
  const pad = 24, c = makeCanvas(Math.ceil(W + pad * 2), Math.ceil(H + pad * 2)), x = c.getContext('2d');
  x.textBaseline = 'top';
  x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = 10; x.shadowOffsetY = 2;
  let y = pad;
  lines.forEach((l, i) => {
    x.fillStyle = i === 0 ? '#ffffff' : 'rgba(255,255,255,.88)';
    if (l.pre) { x.font = `400 ${l.size}px ${font}`; x.fillText(l.pre, pad, y); }
    x.font = `${l.weight} ${l.size}px ${font}`; x.fillText(l.main, pad + l.pw, y);
    y += l.size * 1.35;
  });
  return c.toDataURL('image/png');
}
function placeInfoOnPhoto() {
  if (!hasImage) return;
  const src = infoBlockURL();
  let keep = null;
  if (ui.infoSticker) {
    const st = overlay.getState();
    const old = (st.items || []).find((it) => it.src === ui.infoSticker);
    if (old) { keep = { x: old.x, y: old.y, rot: old.rot, scale: old.scale, size: old.size }; st.items = st.items.filter((it) => it !== old); overlay.setState(st); }
  }
  setTab('sticker');
  overlay.addSticker(src);
  const short = Math.min(work.width, work.height);
  overlay.updateSelected(keep || { size: short * 0.6, y: work.height * 0.82, x: work.width * 0.5 });
  ui.infoSticker = src;
  commit();
  toast('Kéo để di chuyển, chụm hai ngón hoặc kéo góc để phóng to, thu nhỏ.', 3500);
}
async function infoFromFile(file) {
  try {
    const m = await import('./exif.js');
    const ex = await m.readExif(file);
    if (!ex) return null;
    return { camera: m.cameraLabel(ex) || '', lens: m.lensLabel(ex) || '', shot: m.shotSummary(ex) || '', date: fmtDate(ex.date), place: fmtGps(ex.gps) };
  } catch (e) { console.warn('exif', e); return null; }
}
function layout() {
  if (!hasImage) return;
  const pad = 12;
  const vw = dom.viewport.clientWidth - pad * 2, vh = dom.viewport.clientHeight - pad * 2;
  if (vw <= 0 || vh <= 0) return;
  const w = work.width, h = work.height, f = frameGeom(w, h);
  const s = Math.min(vw / f.W, vh / f.H);
  const fs = dom.frame.style, ss = dom.stage.style;
  fs.width = f.W * s + 'px'; fs.height = f.H * s + 'px';
  fs.left = pad + (vw - f.W * s) / 2 + 'px'; fs.top = pad + (vh - f.H * s) / 2 + 'px';
  fs.background = f.decor ? 'transparent' : (f.W > w || f.H > h) ? state.frame.color : 'transparent';
  ss.left = f.x * s + 'px'; ss.top = f.y * s + 'px'; ss.width = (f.pw || w) * s + 'px'; ss.height = (f.ph || h) * s + 'px';
  drawInfoPreview(s);
  drawDecorPreview(s, f);
  view.fx = pad + (vw - f.W * s) / 2; view.fy = pad + (vh - f.H * s) / 2;
  view.W = f.W * s; view.H = f.H * s;
  applyView();
  overlay.redraw();
}
new ResizeObserver(layout).observe(dom.viewport);

/* ---------- Phóng to / kéo ảnh ---------- */
const ZMAX = 6, HI_AT = 1.6;
const view = { z: 1, tx: 0, ty: 0, fx: 0, fy: 0, W: 1, H: 1 };
let previewHi = null, hiActive = false;
function clampView() {
  if (view.z <= 1.001) { view.z = 1; view.tx = 0; view.ty = 0; return; }
  const vw = dom.viewport.clientWidth, vh = dom.viewport.clientHeight;
  const sw = view.W * view.z, sh = view.H * view.z;
  const fit = (t, f, s, v) => {
    if (s <= v) return (v - s) / 2 - f;                // nhỏ hơn khung: căn giữa
    return Math.min(-f, Math.max(v - s - f, t));          // lớn hơn: không để hở mép
  };
  view.tx = fit(view.tx, view.fx, sw, vw);
  view.ty = fit(view.ty, view.fy, sh, vh);
}
function applyView() {
  clampView();
  dom.frame.style.transformOrigin = '0 0';
  dom.frame.style.transform = view.z === 1 ? '' : `translate(${view.tx}px,${view.ty}px) scale(${view.z})`;
  if (overlay && overlay.setResolutionScale) overlay.setResolutionScale(Math.min(4, view.z));
  syncHiRes();
}
function syncHiRes() {
  if (!hasImage) return;
  const want = view.z >= HI_AT && Math.max(work.width, work.height) > PREVIEW_MAX;
  if (want === hiActive) return;
  hiActive = want;
  if (want && !previewHi) {
    const k = Math.min(1, 4096 / Math.max(work.width, work.height), engine.maxTextureSize / Math.max(work.width, work.height));
    previewHi = makeCanvas(Math.round(work.width * k), Math.round(work.height * k));
    const c = previewHi.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(work, 0, 0, previewHi.width, previewHi.height);
  }
  useSource();
  renderNow();
}
let raw16 = null, raw16Cache = null;
const pristine = () => !!raw16 && work === original && engine.setSourceFloat;
// thu/phóng dữ liệu 16-bit RGBA (song tuyến, lấy trung bình khi thu nhỏ nhiều)
function resample16(r, dw, dh) {
  if (r.w === dw && r.h === dh) return r.data16;
  const out = new Uint16Array(dw * dh * 4), d = r.data16, sw = r.w, sh = r.h;
  const fx = sw / dw, fy = sh / dh, nx = Math.max(1, Math.round(fx)), ny = Math.max(1, Math.round(fy));
  for (let y = 0; y < dh; y++) {
    const y0 = Math.min(sh - ny, Math.floor(y * fy));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.min(sw - nx, Math.floor(x * fx));
      let a = 0, b = 0, c = 0;
      for (let j = 0; j < ny; j++) { let i = ((y0 + j) * sw + x0) * 4; for (let k = 0; k < nx; k++, i += 4) { a += d[i]; b += d[i + 1]; c += d[i + 2]; } }
      const n = nx * ny, o = (y * dw + x) * 4;
      out[o] = a / n; out[o + 1] = b / n; out[o + 2] = c / n; out[o + 3] = 65535;
    }
  }
  return out;
}
function source16(w, h) {
  if (raw16Cache && raw16Cache.w === w && raw16Cache.h === h) return raw16Cache.data;
  const data = resample16(raw16, w, h);
  if (w * h <= 4e6) raw16Cache = { w, h, data };
  return data;
}
function useSource() {
  const src = hiActive && previewHi ? previewHi : preview;
  if (!(pristine() && engine.setSourceFloat(source16(src.width, src.height), src.width, src.height))) engine.setSource(src, src.width, src.height);
  engine.setSize(src.width, src.height);
  syncLight();
  syncMaskTex();
}
/* ---------- Hiệu ứng ánh sáng ---------- */
let fxCanvas = null;
function lightTo(canvas) {
  const L = state.light, def = LIGHTS.find((l) => l.id === L.id);
  if (!def) { engine.setFx(null); return; }
  drawLight(canvas.getContext('2d'), L.id, canvas.width, canvas.height, { x: L.x, y: L.y, seed: 7 });
  engine.setFx(canvas, def.tint);
}
function syncLight() {
  if (!hasImage) return;
  if (!state.light || !state.light.id) { engine.setFx(null); return; }
  // bản xem trước: hiệu ứng mềm nên vẽ ở độ phân giải thấp cho nhanh
  const k = Math.min(1, 900 / Math.max(work.width, work.height));
  const w = Math.max(1, Math.round(work.width * k)), h = Math.max(1, Math.round(work.height * k));
  if (!fxCanvas || fxCanvas.width !== w || fxCanvas.height !== h) fxCanvas = makeCanvas(w, h);
  lightTo(fxCanvas);
}
(function lightDrag() {
  let pid = null;
  const set = (e) => {
    const r = dom.stage.getBoundingClientRect();
    state.light.x = Math.min(1.2, Math.max(-0.2, (e.clientX - r.left) / r.width));
    state.light.y = Math.min(1.2, Math.max(-0.2, (e.clientY - r.top) / r.height));
    syncLight(); render();
  };
  dom.viewport.addEventListener('pointerdown', (e) => {
    if (e.isPrimary) pid = null; // ngón trước bị nhấc ra ngoài ảnh: bỏ, không kẹt
    if (ui.tab !== 'light' || !hasImage || !state.light.id || pid !== null) return;
    if (!dom.frame.contains(e.target) && e.target !== dom.viewport) return;
    pid = e.pointerId; set(e);
  }, { capture: true });
  window.addEventListener('pointermove', (e) => { if (e.pointerId === pid) set(e); }, { capture: true });
  const up = (e) => { if (e.pointerId === pid) { pid = null; commit(); } };
  window.addEventListener('pointerup', up, { capture: true });
  window.addEventListener('pointercancel', up, { capture: true });
})();
function zoomAt(z, cx, cy) {
  // giữ nguyên điểm ảnh đang nằm dưới (cx, cy) (toạ độ trong viewport)
  z = Math.min(ZMAX, Math.max(1, z));
  const qx = (cx - view.fx - view.tx) / view.z, qy = (cy - view.fy - view.ty) / view.z;
  view.z = z;
  view.tx = cx - view.fx - z * qx; view.ty = cy - view.fy - z * qy;
  applyView();
}
function resetView(animate) {
  if (animate) { dom.frame.style.transition = 'transform .22s ease'; setTimeout(() => { dom.frame.style.transition = ''; }, 260); }
  view.z = 1; view.tx = 0; view.ty = 0; applyView();
}
function animZoomAt(z, cx, cy) {
  dom.frame.style.transition = 'transform .22s ease';
  setTimeout(() => { dom.frame.style.transition = ''; }, 260);
  zoomAt(z, cx, cy);
}
(function viewGestures() {
  const vp = dom.viewport;
  const ptrs = new Map();
  let g = null;              // { type:'pinch'|'pan', ... }
  let lastTap = null;
  const local = (e) => { const r = vp.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const active = () => hasImage && !dom.frame.hidden && ui.tab !== 'crop' && dom.sheet.hidden;
  const overlayMode = () => (ui.tab === 'draw' || ui.tab === 'beauty' || ui.tab === 'blur' || ui.tab === 'erase' || ui.tab === 'body' || ui.tab === 'light' ? 'draw' : (ui.tab === 'text' || ui.tab === 'sticker') ? 'select' : 'idle');
  const swallow = (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };

  vp.addEventListener('pointerdown', (e) => {
    if (!active() || !dom.frame.contains(e.target) && e.target !== vp) return;
    if (e.isPrimary) { ptrs.clear(); g = null; } // ngón đầu tiên: xoá các ngón cũ bị kẹt
    if (e.target.closest && e.target.closest('.cmp-knob, .cmp-line, .mhandle, .legline')) return;
    const p = local(e);
    ptrs.set(e.pointerId, { ...p, t: performance.now(), sx: p.x, sy: p.y });
    const mode = overlayMode();
    if (ptrs.size === 2) {
      // hai ngón: phóng to ảnh, trừ khi đang chọn chữ/nhãn dán (khi đó hai ngón dùng để chỉnh vật thể)
      if (mode === 'select' && overlay.getSelected()) { g = null; return; }
      overlay.cancelGesture();
      const [a, b] = [...ptrs.values()];
      g = { type: 'pinch', d0: Math.hypot(b.x - a.x, b.y - a.y) || 1, z0: view.z, mx0: (a.x + b.x) / 2, my0: (a.y + b.y) / 2, tx0: view.tx, ty0: view.ty };
      lastTap = null;
      swallow(e);
      return;
    }
    if (ptrs.size === 1) {
      // chạm hai lần: phóng to đúng chỗ chạm / về vừa màn hình
      const now = performance.now();
      if (mode !== 'draw' && lastTap && now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) {
        lastTap = null;
        overlay.cancelGesture();
        if (view.z > 1.05) resetView(true); else animZoomAt(2.5, p.x, p.y);
        g = { type: 'done' };
        swallow(e);
        return;
      }
      if (mode === 'idle' && ui.split != null) {
        // đang so sánh: kéo một ngón ở đâu trên ảnh cũng dời được đường chia
        g = { type: 'split' };
        splitTo(e.clientX);
        swallow(e);
      } else if (mode === 'idle' && view.z > 1) {
        g = { type: 'pan', x0: p.x, y0: p.y, tx0: view.tx, ty0: view.ty };
        swallow(e);
      } else g = null;
    }
  }, { capture: true });

  window.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const p = local(e);
    const rec = ptrs.get(e.pointerId);
    rec.x = p.x; rec.y = p.y;
    if (!g) return;
    if (g.type === 'pinch' && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const z = Math.min(ZMAX, Math.max(1, g.z0 * d / g.d0));
      const qx = (g.mx0 - view.fx - g.tx0) / g.z0, qy = (g.my0 - view.fy - g.ty0) / g.z0;
      view.z = z; view.tx = mx - view.fx - z * qx; view.ty = my - view.fy - z * qy;
      applyView();
      swallow(e);
    } else if (g.type === 'pan') {
      view.tx = g.tx0 + p.x - g.x0; view.ty = g.ty0 + p.y - g.y0;
      applyView();
      swallow(e);
    } else if (g.type === 'split') { splitTo(e.clientX); swallow(e); }
    else if (g.type === 'done') swallow(e);
  }, { capture: true });

  const end = (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const rec = ptrs.get(e.pointerId);
    ptrs.delete(e.pointerId);
    const took = !!g;
    if (g && g.type === 'pinch' && ptrs.size === 1 && overlayMode() === 'idle' && view.z > 1 && ui.split == null) {
      const [r] = [...ptrs.values()];
      g = { type: 'pan', x0: r.x, y0: r.y, tx0: view.tx, ty0: view.ty };
    } else if (ptrs.size === 0) {
      const quick = performance.now() - rec.t < 250 && Math.hypot(rec.x - rec.sx, rec.y - rec.sy) < 10;
      if (!took || (g && g.type === 'pan' && quick)) lastTap = quick ? { t: performance.now(), x: rec.x, y: rec.y } : null;
      else lastTap = null;
      if (g && g.type === 'pinch' && view.z < 1.05) resetView(true);
      g = null;
    }
    if (took) swallow(e);
  };
  // nghe ở cả cửa sổ: nhấc ngón ở ngoài ảnh (trên bảng công cụ) vẫn được tính
  window.addEventListener('pointerup', end, { capture: true });
  window.addEventListener('pointercancel', end, { capture: true });

  // máy tính: lăn chuột để phóng to
  vp.addEventListener('wheel', (e) => {
    if (!active()) return;
    e.preventDefault();
    const p = local(e);
    zoomAt(view.z * Math.exp(-e.deltaY * 0.0022), p.x, p.y);
  }, { passive: false });
  vp.addEventListener('dblclick', (e) => e.preventDefault());
})();

/* ---------- So sánh ảnh gốc bằng thanh kéo ---------- */
const cmpEl = el(`<div class="cmp" hidden><div class="cmp-line"></div><div class="cmp-knob"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l-5 6 5 6M15 6l5 6-5 6"/></svg></div><span class="cmp-tag l">GỐC</span><span class="cmp-tag r">ĐÃ CHỈNH</span></div>`);
dom.stage.append(cmpEl);
function clipOverlays() {
  for (const c of dom.stage.children) {
    if (c === dom.gl || c === cmpEl) continue;
    c.style.clipPath = ui.split == null ? '' : `inset(0 0 0 ${(ui.split * 100).toFixed(2)}%)`;
  }
  if (ui.split != null) cmpEl.style.setProperty('--x', (ui.split * 100).toFixed(2) + '%');
}
function splitTo(clientX) {
  const r = dom.stage.getBoundingClientRect();
  if (r.width) setSplit((clientX - r.left) / r.width);
}
function setSplit(v) {
  if (!hasImage) return;
  ui.split = v == null ? null : Math.min(1, Math.max(0, v));
  cmpEl.hidden = ui.split == null;
  $('#btnCompare').classList.toggle('on', ui.split != null);
  renderNow();
}
(function splitDrag() {
  let pid = null;
  const move = (e) => {
    const r = dom.stage.getBoundingClientRect();
    setSplit((e.clientX - r.left) / r.width);
  };
  cmpEl.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.cmp-knob, .cmp-line')) return;
    e.preventDefault(); e.stopPropagation();
    pid = e.pointerId; try { cmpEl.setPointerCapture(pid); } catch (_) { /* sự kiện giả lập */ } move(e);
  });
  window.addEventListener('pointermove', (e) => { if (e.pointerId === pid) { e.preventDefault(); move(e); } }, { capture: true });
  const up = (e) => { if (e.pointerId === pid) pid = null; };
  window.addEventListener('pointerup', up, { capture: true }); window.addEventListener('pointercancel', up, { capture: true });
})();

function setWork(canvas) {
  if (work && work !== original && work !== canvas && work !== base && work !== preStretch && work !== cutSrc) freeCanvas(work);
  work = canvas;
  freeCanvas(previewHi); previewHi = null; hiActive = false;
  view.z = 1; view.tx = 0; view.ty = 0;
  const k = Math.min(1, PREVIEW_MAX / Math.max(work.width, work.height), engine.maxTextureSize / Math.max(work.width, work.height));
  const pw = Math.max(1, Math.round(work.width * k)), ph = Math.max(1, Math.round(work.height * k));
  freeCanvas(preview);
  preview = makeCanvas(pw, ph);
  const ctx = preview.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(work, 0, 0, pw, ph);
  engine.setSource(preview, pw, ph);
  engine.setSize(pw, ph);
  syncLight();
  overlay.setImageSize(work.width, work.height);
  if (retouch) retouch.setImageSize(work.width, work.height);
  layout();
  buildThumbs();
  renderNow();
}
function rebake() {
  let b;
  if (state.geom) b = bakeTransform(original, state.geom, 1);
  else if (state.retouch.length) { b = makeCanvas(original.width, original.height); b.getContext('2d').drawImage(original, 0, 0); }
  else b = original;
  if (state.retouch.length) applyOps(b, state.retouch);
  const old = base;
  base = b;
  if (needFaces() && !faceReady()) setTimeout(() => ensureFaces().then((ok) => ok && needFaces() && applyFaceFull()), 0);
  if (bgOn() && !bgReady()) setTimeout(() => ensureMask().then((ok) => ok && bgOn() && applyFaceFull()), 0);
  setWork(layers(b));
  if (old && old !== original && old !== base && old !== work) freeCanvas(old);
}
// Đổi ảnh đang sửa mà không đặt lại khung nhìn
function replaceWork(c) {
  if (work && work !== original && work !== base && work !== c && work !== preStretch && work !== cutSrc) freeCanvas(work);
  const resized = !work || work.width !== c.width || work.height !== c.height;
  work = c;
  if (resized) {
    // kích thước đổi (kéo chân): dựng lại bản xem trước, giữ nguyên khung nhìn
    const k = Math.min(1, PREVIEW_MAX / Math.max(work.width, work.height), engine.maxTextureSize / Math.max(work.width, work.height));
    freeCanvas(preview); preview = makeCanvas(Math.max(1, Math.round(work.width * k)), Math.max(1, Math.round(work.height * k)));
    freeCanvas(previewHi); previewHi = null; hiActive = false; previewBase = null;
    overlay.setImageSize(work.width, work.height);
    if (retouch) retouch.setImageSize(work.width, work.height);
    layout();
  }
  for (const pv of [preview, previewHi]) {
    if (!pv) continue;
    const x = pv.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(work, 0, 0, pv.width, pv.height);
  }
  useSource(); renderNow();
}
// Một thao tác làm đẹp mới: áp lên ảnh nền rồi làm mới bản xem trước
function addRetouch(op) {
  if (!hasImage) return;
  if (base === original || !base) {
    const c = makeCanvas(original.width, original.height); c.getContext('2d').drawImage(base || original, 0, 0);
    if (work === base) work = c;
    base = c;
  }
  applyOp(base, op);
  state.retouch.push(op);
  previewBase = null;
  replaceWork(layers(base));
  commit();
}

/* ---------- Ghép các lớp AI lên ảnh nền: dáng mặt rồi tới phông nền ---------- */
let cutSrc = null; // ảnh trước khi thay nền (dùng khi xuất PNG nền trong suốt)
function layers(b) {
  let w = b;
  if (faceOn() && faceReady()) w = applyFace(b, faceInfo.faces, state.face);
  if (makeupOn(state.makeup) && faceReady()) { const m = applyMakeup(w, faceInfo.faces, state.makeup); if (w !== b) freeCanvas(w); w = m; }
  if (cutSrc && cutSrc !== base && cutSrc !== work) freeCanvas(cutSrc);
  cutSrc = null;
  if (bgOn() && bgReady()) {
    const o = applyBg(w, curMask(), state.bg);
    if (state.bg.mode === 'fill' && state.bg.fill === 'cut') cutSrc = w; else if (w !== b) freeCanvas(w);
    w = o;
  }
  if (preOwned && preStretch && preStretch !== w && preStretch !== work) freeCanvas(preStretch);
  preStretch = w; preOwned = w !== b;
  if (bodyOn()) {
    const B = state.body;
    if (cutSrc) { const cs = stretchBand(cutSrc, B.y0, B.y1, B.k); if (cutSrc !== b) freeCanvas(cutSrc); cutSrc = cs; }
    w = stretchBand(w, B.y0, B.y1, B.k);
  }
  return w;
}
let preStretch = null, preOwned = false; // ảnh trước khi kéo chân (để kéo lại nhanh khi kéo thanh trượt)
const bodyOn = () => !!(state.body && state.body.k > 0.001);
function restretch() {
  const src = preStretch || base;
  if (!src) return;
  replaceWork(bodyOn() ? stretchBand(src, state.body.y0, state.body.y1, state.body.k) : src);
  syncLegLines();
}
// đổi toạ độ thao tác từ ảnh đang hiển thị (đã kéo chân) về ảnh nền
function unstretchOp(op) {
  if (!bodyOn()) return op;
  const B = state.body, H = (base || work).height, f = (y) => unstretchY(y, H, B.y0, B.y1, B.k);
  const o = { ...op };
  if (o.pts) o.pts = o.pts.map((v, i) => (i % 2 ? f(v) : v));
  if (o.type === 'warp') { const y2 = f(o.y + o.dy); o.y = f(o.y); o.dy = y2 - o.y; }
  else if (o.y != null) o.y = f(o.y);
  return o;
}

/* ---------- Tách người khỏi nền bằng AI ---------- */
let maskInfo = { key: null, mask: null }, maskPending = null;
const bgOn = () => !!(state.bg && state.bg.mode);
const bgReady = () => maskInfo.key === faceKey() && !!maskInfo.mask;
// mặt nạ người sau khi áp các nét sửa viền (state.bg.edits, toạ độ ảnh)
let maskCache = { src: null, key: '', c: null };
function curMask() {
  const raw = maskInfo.mask, ed = (state.bg && state.bg.edits) || [];
  if (!ed.length) return raw;
  const key = JSON.stringify(ed);
  if (maskCache.src === raw && maskCache.key === key) return maskCache.c;
  const c = maskCache.c && maskCache.c.width === raw.width && maskCache.c.height === raw.height ? maskCache.c : makeCanvas(raw.width, raw.height);
  const x = c.getContext('2d');
  x.globalCompositeOperation = 'copy'; x.drawImage(raw, 0, 0);
  const k = raw.width / (base || work).width;
  for (const e of ed) {
    x.globalCompositeOperation = e.a ? 'source-over' : 'destination-out';
    x.lineCap = x.lineJoin = 'round';
    for (const [wf, al] of [[1.0, 0.35], [0.8, 0.6], [0.6, 1]]) { // viền mềm
      x.globalAlpha = al; x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.lineWidth = Math.max(1, e.r * 2 * k * wf);
      x.beginPath();
      const p = e.pts;
      if (p.length <= 2) { x.arc(p[0] * k, p[1] * k, x.lineWidth / 2, 0, Math.PI * 2); x.fill(); continue; }
      x.moveTo(p[0] * k, p[1] * k);
      for (let i = 2; i < p.length; i += 2) x.lineTo(p[i] * k, p[i + 1] * k);
      x.stroke();
    }
  }
  x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  maskCache = { src: raw, key, c };
  return c;
}
function addMaskEdit(op) {
  if (!bgOn() || !bgReady()) return;
  state.bg.edits = [...(state.bg.edits || []), { a: op.type === 'maskAdd' ? 1 : 0, r: Math.round(op.r), pts: op.pts.map(Math.round) }];
  previewBase = null;
  applyFaceFull(); commit();
}
function ensureMask() {
  if (!hasImage) return Promise.resolve(false);
  if (bgReady()) return Promise.resolve(true);
  if (maskPending) return maskPending;
  const key = faceKey(), src = base || work;
  maskPending = (async () => {
    try {
      busy('Đang tải mô hình AI…');
      const S = await import('./segment.js');
      await S.loadSegModel((p) => busy(`Đang tải mô hình AI ${Math.round(p * 100)}%`));
      busy('Đang tách người khỏi nền…');
      await new Promise((r) => setTimeout(r, 30));
      const mask = await S.personMask(src);
      if (!mask) { toast('Không tìm thấy người trong ảnh. Xoá phông hợp nhất với ảnh chân dung.', 3500); return false; }
      maskInfo = { key, mask };
      return true;
    } catch (e) {
      console.error(e);
      toast(e && e.message ? e.message : 'Không tách được nền.', 4000);
      return false;
    } finally { busy(); maskPending = null; }
  })();
  return maskPending;
}
async function setBg(bg) {
  const prev = state.bg;
  if (bg && bg.mode && prev && prev.edits) bg.edits = prev.edits;
  if (!bg || !bg.mode) ui.maskBrush = null;
  state.bg = bg;
  if (bg && bg.mode && !(await ensureMask())) { state.bg = prev; renderPanel(); return; }
  previewBase = null;
  applyFaceFull(); commit(); renderPanel();
}

/* ---------- Chỉnh dáng mặt bằng AI (nhận diện khuôn mặt trên máy) ---------- */
let faceInfo = { key: null, faces: null }, facePending = null, previewBase = null;
const faceKey = () => (original ? original.width + 'x' + original.height : '') + JSON.stringify(state.geom);
const faceOn = () => !!(state.face && !isNeutral(state.face));
const needFaces = () => faceOn() || makeupOn(state.makeup);
const faceReady = () => faceInfo.key === faceKey() && !!faceInfo.faces;
function ensureFaces() {
  if (!hasImage) return Promise.resolve(false);
  if (faceReady()) return Promise.resolve(faceInfo.faces.length > 0);
  if (facePending) return facePending;
  const key = faceKey(), src = base || work;
  facePending = (async () => {
    try {
      busy('Đang tải mô hình AI…');
      const F = await import('./face.js');
      await F.loadFaceModel((p, label) => busy(`${label || 'Đang tải mô hình AI'} ${Math.round(p * 100)}%`));
      busy('Đang nhận diện khuôn mặt…');
      await new Promise((r) => setTimeout(r, 30));
      const faces = await F.detectFaces(src);
      faceInfo = { key, faces };
      if (!faces.length) toast('Không tìm thấy khuôn mặt nào trong ảnh.', 3000);
      return faces.length > 0;
    } catch (e) {
      console.error(e);
      toast(e && e.message ? e.message : 'Không tải được mô hình nhận diện khuôn mặt.', 4000);
      return false;
    } finally { busy(); facePending = null; }
  })();
  return facePending;
}
// xem trước nhanh trên ảnh thu nhỏ khi kéo thanh trượt
let faceRaf = 0;
function previewFace() {
  if (faceRaf) return;
  faceRaf = requestAnimationFrame(async () => {
    faceRaf = 0;
    const F = faceReady() ? await import('./face.js') : null;
    const k = preview.width / base.width;
    if (!previewBase || previewBase.width !== preview.width) {
      previewBase = makeCanvas(preview.width, preview.height);
      const x = previewBase.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(base, 0, 0, preview.width, preview.height);
    }
    let out = faceOn() && faceReady() ? applyFace(previewBase, F.scaleFaces(faceInfo.faces, k), state.face) : previewBase;
    if (makeupOn(state.makeup) && faceReady()) { const m = applyMakeup(out, F.scaleFaces(faceInfo.faces, k), state.makeup); if (out !== previewBase) freeCanvas(out); out = m; }
    if (bgOn() && bgReady()) { const o2 = applyBg(out, curMask(), state.bg); if (out !== previewBase) freeCanvas(out); out = o2; }
    if (bodyOn()) { const o3 = stretchBand(out, state.body.y0, state.body.y1, state.body.k); if (out !== previewBase) freeCanvas(out); out = o3; }
    { const px = preview.getContext('2d'); px.imageSmoothingQuality = 'high'; px.drawImage(out, 0, 0, preview.width, preview.height); }
    if (out !== previewBase) freeCanvas(out);
    hiActive = false;
    engine.setSource(preview, preview.width, preview.height); engine.setSize(preview.width, preview.height); syncLight();
    renderNow();
  });
}
function applyFaceFull() {
  busy('Đang xử lý…');
  setTimeout(() => {
    try { replaceWork(layers(base)); }
    finally { busy(); }
  }, 30);
}
async function autoBeauty() {
  if (!hasImage) return;
  if (!(await ensureFaces())) return;
  state.face = { ...AUTO_BEAUTY };
  applyFaceFull(); commit(); renderPanel();
  toast('Đã làm đẹp tự động. Chọn từng mục bên dưới để chỉnh thêm.');
}

/* ---------- Ảnh thu nhỏ màu phim ---------- */
const TH = 96;
let thumbSrc = null, thumbToken = 0;
const thumbCanvases = new Map();
function thumbFor(id) {
  if (!thumbCanvases.has(id)) thumbCanvases.set(id, makeCanvas(TH, TH));
  return thumbCanvases.get(id);
}
function drawThumb(look) {
  if (!thumbSrc) return;
  const img = new ImageData(new Uint8ClampedArray(thumbSrc.data), TH, TH);
  applyLutToImageData(img, getLookLut(look));
  thumbFor(look.id).getContext('2d').putImageData(img, 0, 0);
}
function buildThumbs() {
  const c = makeCanvas(TH, TH), ctx = c.getContext('2d');
  const s = Math.min(preview.width, preview.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(preview, (preview.width - s) / 2, (preview.height - s) / 2, s, s, 0, 0, TH, TH);
  thumbSrc = ctx.getImageData(0, 0, TH, TH);
  thumbFor('__none').getContext('2d').putImageData(thumbSrc, 0, 0);
  const token = ++thumbToken, list = allLooks();
  let i = 0;
  const step = () => {
    if (token !== thumbToken) return;
    const t0 = performance.now();
    while (i < list.length && performance.now() - t0 < 12) drawThumb(list[i++]);
    if (i < list.length) setTimeout(step, 0);
  };
  step();
}

/* ---------- Lịch sử ---------- */
function snapshot() { return JSON.stringify({ s: state, o: overlay.getState() }); }
function commit() {
  const snap = snapshot();
  if (history[hIndex] === snap) return;
  history = history.slice(0, hIndex + 1);
  history.push(snap);
  if (history.length > 40) history.shift();
  hIndex = history.length - 1;
  syncTop();
}
let commitTimer;
function commitSoon() { clearTimeout(commitTimer); commitTimer = setTimeout(commit, 350); }
function restore(snap) {
  const prevGeom = JSON.stringify([state.geom, state.retouch, state.face, state.bg, state.makeup, state.body]);
  const d = JSON.parse(snap);
  state = d.s;
  if (!state.retouch) state.retouch = [];
  if (state.face === undefined) state.face = null;
  if (state.bg === undefined) state.bg = null;
  if (state.makeup === undefined) state.makeup = null;
  if (state.body === undefined) state.body = null;
  if (JSON.stringify([state.geom, state.retouch, state.face, state.bg, state.makeup, state.body]) !== prevGeom) { previewBase = null; rebake(); }
  overlay.setState(d.o);
  overlay.setImageSize(work.width, work.height);
  if (!state.light) state.light = { id: null, amt: 0.7, x: 0.75, y: 0.25 };
  if (!state.masks) state.masks = [];
  syncMaskTex();
  syncLook(); syncCurves(); syncLight(); layout(); render();
  if (ui.tab === 'crop') openCrop();
  renderPanel(); syncTop();
}
function undo() { clearTimeout(commitTimer); if (hIndex > 0) restore(history[--hIndex]); }
function redo() { if (hIndex < history.length - 1) restore(history[++hIndex]); }
function syncTop() {
  $('#btnUndo').disabled = !(hasImage && hIndex > 0);
  $('#btnRedo').disabled = !(hasImage && hIndex < history.length - 1);
  for (const id of ['#btnSave', '#btnCompare', '#btnReset']) $(id).disabled = !hasImage;
}

/* ---------- Mở ảnh ---------- */
function fitMax(w, h) {
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}
function loadImg(url) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('decode')); im.src = url; });
}
async function openFile(file) {
  busy('Đang mở ảnh…');
  await nextFrame();
  try {
    const infoP = infoFromFile(file);
    ui.fileDate = null;
    if (file.lastModified) { const d = new Date(file.lastModified), z = (n) => String(n).padStart(2, '0'); ui.fileDate = `${d.getFullYear()}.${z(d.getMonth() + 1)}.${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; }
    const segP = import('./exif-write.js').then((m) => m.extractExifSegment(file)).catch(() => null);
    const canvas = await decodeToCanvas(file);
    const raw = lastRaw; lastRaw = null;
    startWith(canvas, await infoP);
    ui.exifSeg = await segP;
    ui.src = { file, name: file.name || 'Ảnh', raw: !!raw || /\.(dng|cr2|cr3|nef|arw|raf|orf|rw2|pef|srw|nrw|3fr|iiq|rwl|x3f|erf|kdc|dcr|mrw|srf|sr2)$/i.test(file.name || '') };
    raw16 = raw; raw16Cache = null;
    ui.rawOpts = raw ? { wb: 'camera', temp: (raw.asShot && raw.asShot.temp) || 5500, tint: (raw.asShot && raw.asShot.tint) || 0, highlight: 2 } : null;
    if (raw) { useSource(); render(); renderPanel(); }
  } catch (e) {
    console.error(e);
    toast(e && e.message && e.message !== 'decode' ? e.message : 'Không mở được file này. Hãy thử ảnh JPEG, PNG, HEIC hoặc file RAW khác.', 4500);
  } finally { busy(null); }
}
let lastRaw = null; // { data16, w, h, asShot } của lần giải mã RAW gần nhất
async function decodeToCanvas(file, rawOpts = null) {
    const { isRawFile, decodeRaw } = await import('./raw.js');
    let canvas;
    lastRaw = null;
    if (isRawFile(file)) {
      busy('Đang giải mã RAW… (có thể mất 10–30 giây)');
      await nextFrame();
      let r;
      try { r = await decodeRaw(file, { bits: 16, highlight: 2, halfSize: 'auto', maxPixels: 8e6, ...(rawOpts || {}) }); }
      catch (e) { console.warn('RAW 16-bit lỗi, thử 8-bit', e); r = await decodeRaw(file, {}); }
      if (r.data16 && r.bits === 16) lastRaw = { data16: r.data16, w: r.width, h: r.height, asShot: r.meta && r.meta.asShot };
      const full = makeCanvas(r.width, r.height);
      full.getContext('2d').putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
      const [w, h] = fitMax(r.width, r.height);
      if (w === r.width) canvas = full;
      else { canvas = makeCanvas(w, h); const c = canvas.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(full, 0, 0, w, h); freeCanvas(full); }
      if (r.source === 'embedded-jpeg') toast('Không giải mã được dữ liệu RAW, đang dùng ảnh xem trước nhúng trong file.', 4500);
    } else {
      const url = URL.createObjectURL(file);
      try {
        const im = await loadImg(url);
        const [w, h] = fitMax(im.naturalWidth, im.naturalHeight);
        canvas = makeCanvas(w, h);
        const c = canvas.getContext('2d'); c.imageSmoothingQuality = 'high';
        c.drawImage(im, 0, 0, w, h);
      } finally { URL.revokeObjectURL(url); }
    }
    return canvas;
}
async function loadForCollage(files) {
  const out = [];
  for (const f of files) {
    const url = URL.createObjectURL(f);
    try {
      const im = await loadImg(url);
      const k = Math.min(1, 2048 / Math.max(im.naturalWidth, im.naturalHeight));
      const c = makeCanvas(Math.round(im.naturalWidth * k), Math.round(im.naturalHeight * k));
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height);
      out.push(c);
    } catch (_) { toast(`Bỏ qua ${f.name}: không đọc được (file RAW hãy mở riêng).`, 3000); }
    finally { URL.revokeObjectURL(url); }
  }
  return out;
}
function collageMenu() {
  const c = dom.sheetCard; c.textContent = '';
  const a = el('<button class="big">🧧 Mẫu Tết 2027 (20 mẫu)</button>'), b = el('<button class="big">Ghép tự do (63 bố cục)</button>'), n = el('<button class="big alt">Huỷ</button>');
  a.addEventListener('click', () => { closeSheet(); startTemplates(true); });
  b.addEventListener('click', () => { closeSheet(); startCollage(true); });
  n.addEventListener('click', closeSheet);
  c.append(el('<h2>Ghép ảnh</h2>'), el(`<p>${hasImage ? 'Ảnh đang sửa sẽ được đặt vào ô đầu tiên.' : 'Chọn kiểu ghép.'}</p>`), a, b, n);
  dom.sheet.hidden = false;
}
async function currentAsCanvas() {
  const { blob } = await exportImage('jpg95', 2048);
  const bmp = await createImageBitmap(blob);
  const c = makeCanvas(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); if (bmp.close) bmp.close();
  return c;
}
async function startTemplates(withCurrent) {
  let initial = null;
  if (withCurrent && hasImage) { try { busy('Đang chuẩn bị…'); initial = [await currentAsCanvas()]; } catch (e) { console.warn(e); } finally { busy(null); } }
  const { openTemplates } = await import('./templates-ui.js');
  openTemplates({
    loadFiles: loadForCollage, toast, busy, initial,
    onDone: (canvas) => { ui.fileDate = null; startWith(canvas, {}); setTab('looks'); toast('Xong mẫu Tết. Chỉnh màu, thêm chữ rồi bấm Lưu.'); },
  });
}
async function startCollage(withCurrent) {
  const { openCollage } = await import('./collage-ui.js');
  let initial = null;
  if (withCurrent && hasImage) {
    // ảnh đang sửa (đã áp màu, chữ, khung) làm ảnh đầu tiên
    try {
      busy('Đang chuẩn bị…');
      initial = [await currentAsCanvas()];
    } catch (e) { console.warn(e); } finally { busy(null); }
  }
  openCollage({
    loadFiles: loadForCollage, toast, busy, initial,
    onDone: (canvas) => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); ui.fileDate = `${d.getFullYear()}.${z(d.getMonth() + 1)}.${z(d.getDate())}`; startWith(canvas, {}); setTab('looks'); toast('Đã ghép xong. Chỉnh màu, thêm chữ rồi bấm Lưu.'); },
  });
}
function startWith(canvas, info) {
  if (original && original !== canvas) { if (work !== original) freeCanvas(work); freeCanvas(original); work = null; }
  original = canvas;
  hasImage = true;
  state = newState();
  faceInfo = { key: null, faces: null }; previewBase = null; base = null;
  maskInfo = { key: null, mask: null }; cutSrc = null; preStretch = null; preOwned = false;
  raw16 = null; raw16Cache = null; ui.exifSeg = null; ui.src = null; ui.rawOpts = null; ui.libId = null; ui.libOrig = null;
  ui.exifFound = !!(info && (info.camera || info.shot || info.date));
  if (info) Object.assign(state.frame.info, info);
  if (!state.frame.info.camera && /iPhone/.test(navigator.userAgent)) state.frame.info.camera = 'iPhone';
  if (!state.frame.info.date && ui.fileDate) state.frame.info.date = ui.fileDate;
  overlay.setState(null);
  dom.empty.hidden = true; dom.frame.hidden = false; dom.panel.hidden = false; dom.tabs.hidden = false;
  if (ui.tab === 'crop') closeCrop(), ui.tab = 'looks';
  syncLook(); syncCurves();
  base = original;
  setWork(original);
  history = []; hIndex = -1; commit();
  setTab(ui.tab);
}
function sampleImage() {
  const w = 1800, h = 1200, c = makeCanvas(w, h), x = c.getContext('2d');
  let g = x.createLinearGradient(0, 0, 0, h * 0.62);
  g.addColorStop(0, '#2f6fc0'); g.addColorStop(0.6, '#8fc3ea'); g.addColorStop(1, '#f6d9b0');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  g = x.createRadialGradient(1330, 520, 10, 1330, 520, 420);
  g.addColorStop(0, 'rgba(255,246,214,1)'); g.addColorStop(0.12, 'rgba(255,230,160,.9)'); g.addColorStop(1, 'rgba(255,220,150,0)');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.fillStyle = 'rgba(255,255,255,.85)';
  for (const [cx, cy, r] of [[300, 240, 70], [380, 220, 90], [470, 250, 65], [900, 170, 50], [960, 160, 64], [1030, 180, 46]]) { x.beginPath(); x.ellipse(cx, cy, r * 1.5, r * 0.62, 0, 0, 7); x.fill(); }
  const ridge = (base, amp, col, seed) => {
    x.fillStyle = col; x.beginPath(); x.moveTo(0, h);
    for (let i = 0; i <= w; i += 20) x.lineTo(i, base - amp * (Math.sin(i * 0.004 + seed) * 0.6 + Math.sin(i * 0.011 + seed * 2.3) * 0.3 + Math.sin(i * 0.027 + seed) * 0.1));
    x.lineTo(w, h); x.fill();
  };
  ridge(640, 150, '#6d86a8', 1); ridge(720, 110, '#4d6f79', 2.2); ridge(800, 70, '#3f7a4e', 4);
  g = x.createLinearGradient(0, 800, 0, h); g.addColorStop(0, '#5f9a45'); g.addColorStop(1, '#2f5a26');
  x.fillStyle = g; x.fillRect(0, 840, w, h);
  ridge(880, 30, '#6aa64a', 6);
  x.fillStyle = '#c0392b'; x.fillRect(420, 800, 190, 130); x.fillStyle = '#7b241c'; x.beginPath(); x.moveTo(400, 800); x.lineTo(515, 720); x.lineTo(630, 800); x.fill();
  x.fillStyle = '#f4e3c1'; x.fillRect(490, 850, 50, 80);
  const flowers = ['#e5484d', '#f2cf3a', '#ff8fb1', '#ffffff', '#8b5cf6', '#f08c2e'];
  for (let i = 0; i < 260; i++) { const fx = (i * 733) % w, fy = 930 + ((i * 397) % 250); x.fillStyle = flowers[i % 6]; x.beginPath(); x.arc(fx, fy, 4 + (i % 5), 0, 7); x.fill(); }
  x.fillStyle = '#e8b796'; x.beginPath(); x.arc(1180, 900, 60, 0, 7); x.fill();
  x.fillStyle = '#3a2a22'; x.beginPath(); x.arc(1180, 880, 62, Math.PI, 0); x.fill();
  x.fillStyle = '#2d5fa8'; x.beginPath(); x.moveTo(1090, 1200); x.quadraticCurveTo(1180, 930, 1270, 1200); x.fill();
  return c;
}

/* ---------- Cắt xoay ---------- */
function compose(t, o) {
  if (!o) return { matrix: t.matrix.slice(), width: t.width, height: t.height };
  const [ta, tb, tc, td, te, tf] = t.matrix, [oa, ob, oc, od, oe, of] = o.matrix;
  return {
    matrix: [ta * oa + tc * ob, tb * oa + td * ob, ta * oc + tc * od, tb * oc + td * od, ta * oe + tc * of + te, tb * oe + td * of + tf],
    width: t.width, height: t.height,
  };
}
function openCrop() {
  closeCrop();
  renderNow();
  const snap = makeCanvas(engine.canvas.width, engine.canvas.height);
  snap.getContext('2d').drawImage(engine.canvas, 0, 0);
  resetView(false);
  dom.frame.hidden = true; dom.cropHost.hidden = false;
  crop = new CropTool({ onChange: (info) => { const o = $('#cropInfo'); if (o && info) o.textContent = `${info.width} × ${info.height}`;
    const a = $('#angleSl input');
    if (a && info && typeof info.angle === 'number' && Math.abs(+a.value - info.angle) > 0.26) { a.value = info.angle; $('#angleSl output').textContent = (+a.value).toFixed(1) + '°'; }
  } });
  crop.open(dom.cropHost, snap, work.width, work.height);
  ui.aspect = null;
}
function closeCrop() {
  if (crop) { crop.close(); crop = null; }
  dom.cropHost.hidden = true;
  if (hasImage) dom.frame.hidden = false;
}
function applyCrop() {
  if (!crop || crop.isIdentity()) { toast('Chưa có thay đổi nào để áp dụng.'); return; }
  const t = crop.getTransform();
  state.geom = compose(t, state.geom);
  if (state.bg && state.bg.edits) state.bg.edits = []; // nét sửa viền theo ảnh cũ
  if (state.retouch.length) state.retouch = transformOps(state.retouch, t.matrix);
  rebake();
  overlay.applyAffine(t.matrix, t.width, t.height);
  layout(); commit();
  openCrop(); renderPanel();
  toast('Đã áp dụng.');
}

/* ---------- Bảng điều khiển ---------- */
function slider({ label, min, max, value, step = 1, onInput, onChange, fmt }) {
  const node = el(`<div class="sl"><label>${esc(label)}</label><input type="range" min="${min}" max="${max}" step="${step}" value="${value}"><output></output></div>`);
  const inp = $('input', node), out = $('output', node);
  const show = () => { const v = +inp.value; out.textContent = fmt ? fmt(v) : (v > 0 && min < 0 ? '+' + v : v); };
  show();
  inp.addEventListener('input', () => { show(); onInput(+inp.value); });
  inp.addEventListener('change', () => { if (onChange) onChange(+inp.value); else commit(); });
  let lastTap = 0;
  $('label', node).addEventListener('click', () => {
    const now = Date.now();
    if (now - lastTap < 350) { inp.value = min < 0 ? 0 : min; show(); onInput(+inp.value); if (onChange) onChange(+inp.value); else commit(); }
    lastTap = now;
  });
  return node;
}
function chips(items, isOn, onPick, cls = 'scroll') {
  const row = el(`<div class="${cls}"></div>`);
  items.forEach((it, i) => {
    const b = el(`<button class="chip${isOn(it, i) ? ' on' : ''}">${esc(Array.isArray(it) ? it[0] : it)}</button>`);
    b.addEventListener('click', () => onPick(it, i));
    row.append(b);
  });
  return row;
}
function swatches(colors, current, onPick) {
  const row = el('<div class="scroll"></div>');
  for (const c of colors) {
    const b = el(`<button class="sw${c === current ? ' on' : ''}" style="background:${c}" aria-label="${c}"></button>`);
    b.addEventListener('click', () => onPick(c));
    row.append(b);
  }
  return row;
}
const gap = () => el('<div class="gap"></div>');

const panels = {
  looks(p) {
    p.append(chips([['Công thức của tôi', 'mine'], ...LOOK_GROUPS.map((g) => [g.name, g.id])], (g) => g[1] === ui.lookGroup, (g) => { ui.lookGroup = g[1]; renderPanel(); }));
    p.append(gap());
    if (ui.lookGroup === 'mine') {
      const list = el('<div class="scroll"></div>');
      const add = el(`<button class="look"><span class="none">${I.plus}</span><b>Lưu</b><i>màu hiện tại</i></button>`);
      add.addEventListener('click', savePreset);
      list.append(add);
      const presets = lsGet('mmlab-presets', []);
      for (const pr of presets) {
        const lk = pr.r.lookId && findLook(pr.r.lookId);
        const b = el('<button class="look"></button>');
        const th = makeCanvas(TH, TH); th.getContext('2d').drawImage(thumbFor(lk ? lk.id : '__none'), 0, 0);
        b.append(th, el(`<b>${esc(pr.name)}</b>`), el(`<i>${esc(lk ? lk.name : 'Chỉnh tay')}</i>`));
        b.addEventListener('click', () => { applyRecipe(pr.r); toast(`Đã áp “${pr.name}”.`); });
        let t = 0;
        b.addEventListener('pointerdown', () => { t = setTimeout(() => { if (confirm(`Xoá công thức “${pr.name}”?`)) { lsSet('mmlab-presets', lsGet('mmlab-presets', []).filter((x) => x.id !== pr.id)); renderPanel(); } }, 700); });
        for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => clearTimeout(t));
        list.append(b);
      }
      p.append(list, gap());
      const row = el('<div class="row" style="flex-wrap:wrap"></div>');
      for (const [name, fn] of [['Sao chép công thức', copyRecipe], ['Dán công thức', pasteRecipe], ['Áp cho nhiều ảnh…', batchApply]]) {
        const b = el(`<button class="chip">${name}</button>`); b.addEventListener('click', fn); row.append(b);
      }
      p.append(row, el(`<div class="note">${presets.length ? 'Giữ lâu vào một công thức để xoá. ' : ''}Công thức gồm màu phim, thông số chỉnh, đường cong, HSL, ánh sáng.</div>`));
      return;
    }
    const list = el('<div class="scroll"></div>');
    const tile = (id, name, sub, inner, on, fn) => {
      const b = el(`<button class="look${on ? ' on' : ''}"></button>`);
      b.append(inner, el(`<b>${esc(name)}</b>`), el(`<i>${esc(sub)}</i>`));
      b.addEventListener('click', fn);
      list.append(b);
    };
    if (ui.lookGroup === 'custom') {
      tile('', 'Nhập LUT', 'file .cube', el(`<span class="none">${I.plus}</span>`), false, () => dom.cube.click());
    }
    tile('', 'Gốc', 'Không màu', thumbFor('__none'), !state.lookId, () => { state.lookId = null; syncLook(); render(); commit(); renderPanel(); });
    if (ui.lookGroup === 'fuji') {
      const real = customLooks.filter((l) => l.group === 'fujiReal');
      if (!real.length) tile('', 'LUT chính hãng', 'nhập gói .zip', el(`<span class="none">${I.plus}</span>`), false, () => dom.fujiZip.click());
      for (const l of real) tile(l.id, '★ ' + l.name, l.sub, thumbFor(l.id), state.lookId === l.id, () => {
        if (state.lookId !== l.id) { state.lookId = l.id; state.lookAmt = 1; }
        syncLook(); render(); commit(); renderPanel();
      });
    }
    const src = ui.lookGroup === 'custom' ? customLooks.filter((l) => l.group === 'custom') : LOOKS.filter((l) => l.group === ui.lookGroup);
    for (const l of src) {
      tile(l.id, l.name, l.sub, thumbFor(l.id), state.lookId === l.id, () => {
        if (state.lookId !== l.id) { state.lookId = l.id; state.lookAmt = 1; }
        syncLook(); render(); commit(); renderPanel();
      });
    }
    p.append(list);
    p.append(slider({ label: 'Cường độ', min: 0, max: 100, value: Math.round(state.lookAmt * 100), onInput: (v) => { state.lookAmt = v / 100; render(); } }));
    if (ui.lookGroup === 'fuji') {
      const real = customLooks.some((l) => l.group === 'fujiReal');
      const n = el(`<div class="note">${real ? '★ = LUT chính hãng Fujifilm (bạn đã nhập, chỉ nằm trên máy này), quy đổi tương đối so với PROVIA. Các màu còn lại là công thức mô phỏng của app.' : 'Các màu dưới đây là công thức mô phỏng của app. Muốn màu chính hãng: tải gói LUT miễn phí ở fujifilm-x.com (Hỗ trợ → Tải về → 3D LUT, chọn GFX ETERNA 55) rồi bấm “LUT chính hãng” để nhập file .zip.'}</div>`);
      p.append(n);
      if (real) { const b = el('<div class="row"><button class="chip">Nhập lại gói LUT Fujifilm</button></div>'); $('button', b).addEventListener('click', () => dom.fujiZip.click()); p.append(b); }
    }
    if (ui.lookGroup === 'custom' && state.lookId && customLooks.some((l) => l.id === state.lookId)) {
      const del = el('<div class="row"><button class="chip danger">Xoá LUT đang chọn</button></div>');
      $('button', del).addEventListener('click', () => removeCustom(state.lookId));
      p.append(del);
    }
    // Giữ nguyên vị trí cuộn khi chọn màu; chỉ tự cuộn tới màu đang chọn khi mới mở nhóm và nó đang khuất.
    const keep = ui.lookScroll && ui.lookScroll.group === ui.lookGroup ? ui.lookScroll.x : null;
    list.addEventListener('scroll', () => { ui.lookScroll = { group: ui.lookGroup, x: list.scrollLeft }; }, { passive: true });
    if (keep != null) list.scrollLeft = keep;
    requestAnimationFrame(() => {
      if (keep != null) { list.scrollLeft = keep; return; }
      const on = $('.look.on', list);
      if (!on) return;
      const l = on.offsetLeft, r = l + on.offsetWidth;
      if (l < list.scrollLeft || r > list.scrollLeft + list.clientWidth) list.scrollLeft = l - (list.clientWidth - on.offsetWidth) / 2;
      ui.lookScroll = { group: ui.lookGroup, x: list.scrollLeft };
    });
  },

  light(p) {
    const L = state.light;
    const list = el('<div class="scroll"></div>');
    const tile = (id, name, inner) => {
      const b = el(`<button class="look${L.id === id ? ' on' : ''}"></button>`);
      b.append(inner, el(`<b>${esc(name)}</b>`));
      b.addEventListener('click', () => {
        const x = list.scrollLeft;
        L.id = id; syncLight(); render(); commit(); renderPanel();
        const nl = $('#panel .scroll'); if (nl) nl.scrollLeft = x;
      });
      list.append(b);
    };
    tile(null, 'Không', el(`<span class="none">${I.none}</span>`));
    for (const l of LIGHTS) tile(l.id, l.name, lightThumb(l.id, 74));
    p.append(list);
    if (L.id) {
      p.append(slider({ label: 'Cường độ', min: 0, max: 150, value: Math.round(L.amt * 100), onInput: (v) => { L.amt = v / 100; render(); } }));
      p.append(el('<div class="note">Kéo ngón tay trên ảnh để dời vị trí nguồn sáng.</div>'));
    } else p.append(el('<div class="note">Chọn một hiệu ứng: hoàng hôn, bình minh, tia nắng, lóa ống kính…</div>'));
  },

  adjust(p) {
    p.append(chips([['Cơ bản', 'basic'], ['Cục bộ', 'local'], ['Đường cong', 'curve'], ['Màu HSL', 'hsl'], ['Tách màu', 'split'], ['Chi tiết & ống kính', 'detail']], (q) => q[1] === ui.adjMode, (q) => { ui.adjMode = q[1]; syncMaskGuides(); renderPanel(); }));
    p.append(gap());
    if (ui.adjMode === 'split') {
      paramPicker(p, [['splitHiHue', 'Sắc vùng sáng', 0, 360, 1], ['splitHiSat', 'Đậm vùng sáng', 0, 100, 100], ['splitShHue', 'Sắc vùng tối', 0, 360, 1], ['splitShSat', 'Đậm vùng tối', 0, 100, 100], ['splitBalance', 'Cân bằng', -100, 100, 100]], 'splitKey');
      p.append(el('<div class="note">Nhuộm màu riêng cho vùng sáng và vùng tối, ví dụ sáng vàng cam, tối xanh ngọc kiểu điện ảnh.</div>'));
      return;
    }
    if (ui.adjMode === 'detail') {
      paramPicker(p, [['nrLuma', 'Khử nhiễu sáng', 0, 100, 100], ['nrColor', 'Khử nhiễu màu', 0, 100, 100], ['lensDistort', 'Méo ống kính', -100, 100, 100], ['lensVignette', 'Sửa tối góc', -100, 100, 100], ['lensCA', 'Lệch màu viền', -100, 100, 100], ['defringe', 'Khử viền tím', 0, 100, 100]], 'detailKey');
      return;
    }
    if (ui.adjMode === 'local') { localPanel(p); return; }
    if (ui.adjMode === 'basic') {
      if (ui.rawOpts) rawPanel(p);
      const auto = el('<div class="row"><button class="chip solid">✨ Tự động</button><span class="note" style="flex:1;padding:0">Tự đặt sáng, tương phản, màu; chỉnh tay tiếp được.</span></div>');
      $('button', auto).addEventListener('click', autoAdjust);
      p.append(auto, gap());
      const a = ADJ.find((x) => x[0] === ui.adjKey);
      p.append(slider({ label: a[1], min: a[2], max: a[3], value: Math.round((state.params[a[0]] || 0) * 100), onInput: (v) => { state.params[a[0]] = v / 100; render(); markDirty(); } }));
      const list = el('<div class="scroll" id="adjList"></div>');
      for (const [k, name] of ADJ) {
        const b = el(`<button class="tool${k === ui.adjKey ? ' on' : ''}${state.params[k] ? ' dirty' : ''}" data-k="${k}">${I[k]}<span>${name}</span></button>`);
        b.addEventListener('click', () => { const sl = list.scrollLeft; ui.adjKey = k; renderPanel(); const nl = $('#adjList'); if (nl) nl.scrollLeft = sl; });
        list.append(b);
      }
      p.append(list);
      p.append(el('<div class="note">Chạm 2 lần vào tên thông số để đưa về 0.</div>'));
    } else if (ui.adjMode === 'curve') {
      const chs = [['RGB', 'rgb'], ['Đỏ', 'r'], ['Lục', 'g'], ['Lam', 'b']];
      const row = chips(chs, (c) => c[1] === ui.curveCh, (c) => { ui.curveCh = c[1]; renderPanel(); });
      const rst = el('<button class="chip danger">Đặt lại</button>');
      rst.addEventListener('click', () => { state.curves[ui.curveCh] = idCurve(); syncCurves(); render(); commit(); renderPanel(); });
      row.append(rst);
      p.append(row, gap());
      const wrap = el('<div class="curve-wrap"><canvas id="curve"></canvas></div>');
      p.append(wrap);
      requestAnimationFrame(() => curveEditor($('#curve')));
      p.append(el('<div class="note">Chạm để thêm điểm, kéo để uốn, kéo ra ngoài khung để xoá điểm.</div>'));
    } else {
      const dots = el('<div class="dots"></div>');
      HSL_BANDS.forEach(([name, col], i) => {
        const b = el(`<button class="dot${i === ui.hslBand ? ' on' : ''}" style="background:${col}" aria-label="${name}"></button>`);
        b.addEventListener('click', () => { ui.hslBand = i; renderPanel(); });
        dots.append(b);
      });
      p.append(dots);
      const v = state.hsl[ui.hslBand];
      ['Sắc độ', 'Bão hoà', 'Độ sáng'].forEach((name, j) => {
        p.append(slider({ label: `${name}`, min: -100, max: 100, value: Math.round(v[j] * 100), onInput: (x) => { state.hsl[ui.hslBand][j] = x / 100; render(); } }));
      });
    }
  },

  crop(p) {
    const row = chips(ASPECTS, (a) => a[1] === ui.aspect, (a) => { ui.aspect = a[1]; crop && crop.setAspect(a[1]); renderPanelKeepCrop(); });
    p.append(row);
    const ang = slider({ label: 'Nắn thẳng', min: -45, max: 45, step: 0.5, value: 0, fmt: (v) => v.toFixed(1) + '°', onInput: (v) => crop && crop.setAngle(v), onChange: () => {} });
    ang.id = 'angleSl';
    p.append(ang);
    const acts = el('<div class="scroll"></div>');
    const add = (name, fn, cls = '') => { const b = el(`<button class="chip ${cls}">${name}</button>`); b.addEventListener('click', fn); acts.append(b); };
    add('⟲ Xoay trái', () => crop && crop.rotate90(-1));
    add('⟳ Xoay phải', () => crop && crop.rotate90(1));
    add('⇋ Lật ngang', () => crop && crop.flip('h'));
    add('⥮ Lật dọc', () => crop && crop.flip('v'));
    add('Đặt lại', () => { crop && crop.reset(); ui.aspect = null; renderPanelKeepCrop(); }, 'danger');
    p.append(acts, gap());
    const fin = el('<div class="row"><span class="note" id="cropInfo" style="flex:1;padding:0"></span><button class="chip solid" style="height:36px;padding:0 22px">Áp dụng</button></div>');
    $('button', fin).addEventListener('click', applyCrop);
    p.append(fin);
    if (hasImage) $('#cropInfo', fin).textContent = `${work.width} × ${work.height}`;
  },

  text(p) {
    const sel = overlay.getSelected();
    const isText = sel && sel.type === 'text';
    const st = isText ? { ...ui.textStyle, ...sel.style } : ui.textStyle;
    const row = el(`<div class="row"><input class="field" id="txt" placeholder="Nhập chữ…" value="${isText ? esc(sel.text) : ''}" enterkeyhint="done"><button class="chip solid" id="txtAdd" style="height:40px">${isText ? 'Thêm mới' : 'Thêm'}</button></div>`);
    const inp = $('#txt', row);
    inp.addEventListener('input', () => { const s = overlay.getSelected(); if (s && s.type === 'text') overlay.updateSelected({ text: inp.value || ' ' }); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    $('#txtAdd', row).addEventListener('click', () => {
      const s = overlay.getSelected();
      const txt = (!s || s.type !== 'text') && inp.value.trim() ? inp.value : 'Chữ của bạn';
      overlay.addText(txt, { ...ui.textStyle });
    });
    p.append(row, gap());
    const setStyle = (patch) => {
      Object.assign(ui.textStyle, patch);
      const s = overlay.getSelected();
      if (s && s.type === 'text') overlay.updateSelected({ style: patch });
      renderPanel();
    };
    p.append(swatches(COLORS, st.color, (c) => setStyle({ color: c })), gap());
    const opts = el('<div class="scroll"></div>');
    for (const [k, name] of FONTS) { const b = el(`<button class="chip${st.font === k ? ' on' : ''}">${name}</button>`); b.addEventListener('click', () => setStyle({ font: k })); opts.append(b); }
    p.append(opts, gap());
    const tg = el('<div class="scroll"></div>');
    const tog = (name, on, fn, cls = '') => { const b = el(`<button class="chip${on ? ' on' : ''} ${cls}">${name}</button>`); b.addEventListener('click', fn); tg.append(b); };
    const contrastOf = (c) => (c === '#111111' ? '#ffffff' : '#111111');
    tog('Đậm', st.weight >= 600, () => setStyle({ weight: st.weight >= 600 ? 400 : 700 }));
    tog('Viền', !!st.stroke, () => setStyle({ stroke: st.stroke ? null : contrastOf(st.color) }));
    tog('Nền', !!st.bg, () => setStyle({ bg: st.bg ? null : contrastOf(st.color) }));
    if (sel) tog('Xoá', false, () => overlay.deleteSelected(), 'danger');
    p.append(tg);
  },

  sticker(p) {
    p.append(chips(Object.keys(STICKERS), (c) => c === ui.stickerCat, (c) => { ui.stickerCat = c; renderPanel(); }), gap());
    const grid = el('<div class="scroll"></div>');
    for (const e of STICKERS[ui.stickerCat].split(' ')) {
      const b = el(`<button class="emoji">${e}</button>`);
      b.addEventListener('click', () => overlay.addSticker(e));
      grid.append(b);
    }
    p.append(grid);
    const sel = overlay.getSelected();
    const row = el(`<div class="row" style="margin-top:8px"><span class="note" style="flex:1;padding:0">Kéo để di chuyển, chụm 2 ngón để phóng to và xoay.</span>${sel ? '<button class="chip danger">Xoá</button>' : ''}</div>`);
    const d = $('button', row); if (d) d.addEventListener('click', () => overlay.deleteSelected());
    p.append(row);
  },

  draw(p) {
    const types = [['Bút', 'pen'], ['Dạ quang', 'marker'], ['Neon', 'neon'], ['Tẩy', 'eraser']];
    const cur = ui.brush.eraser ? 'eraser' : ui.brush.type;
    const row = chips(types, (t) => t[1] === cur, (t) => {
      if (t[1] === 'eraser') ui.brush.eraser = true; else { ui.brush.eraser = false; ui.brush.type = t[1]; }
      overlay.setBrush({ ...ui.brush }); renderPanel();
    });
    const un = el('<button class="chip">Hoàn tác nét</button>'); un.addEventListener('click', () => overlay.undoStroke());
    const cl = el('<button class="chip danger">Xoá hết</button>'); cl.addEventListener('click', () => overlay.clearDrawing());
    row.append(un, cl);
    p.append(row, gap());
    p.append(swatches(COLORS, ui.brush.color, (c) => { ui.brush.color = c; ui.brush.eraser = false; overlay.setBrush({ ...ui.brush }); renderPanel(); }));
    p.append(slider({ label: 'Cỡ nét', min: 1, max: 100, value: Math.round(ui.brush.size * 1000), onInput: (v) => { ui.brush.size = v / 1000; overlay.setBrush({ ...ui.brush }); }, onChange: () => {} }));
  },

  beauty(p) {
    const m = ui.beautyMode, br = ui.beautyBrush[m] || ui.beautyBrush.heal;
    const ai = el('<button class="ai-btn">✨ Tự động làm đẹp (AI)</button>');
    ai.addEventListener('click', autoBeauty);
    p.append(ai, gap());
    const seg = el('<div class="seg"></div>');
    seg.classList.add('seg4');
    for (const [k, name] of [['face', 'Khuôn mặt'], ['makeup', 'Trang điểm'], ['heal', 'Xoá mụn'], ['smooth', 'Làm mịn da']]) {
      const b = el(`<button class="${m === k ? 'on' : ''}">${name}</button>`);
      b.addEventListener('click', () => {
        ui.beautyMode = k;
        syncBrushTool();
        renderPanel();
      });
      seg.append(b);
    }
    p.append(seg, gap());
    if (m === 'makeup') {
      const mk = state.makeup || {};
      const looks = el('<div class="scroll"></div>');
      const none = el(`<button class="chip${makeupOn(mk) ? '' : ' on'}">Không</button>`);
      none.addEventListener('click', () => { state.makeup = null; applyFaceFull(); commit(); renderPanel(); });
      looks.append(none);
      for (const L of MAKEUP_LOOKS) {
        const b = el(`<button class="chip">✨ ${esc(L.name)}</button>`);
        b.addEventListener('click', async () => { if (!(await ensureFaces())) return; state.makeup = { ...L.mk }; applyFaceFull(); commit(); renderPanel(); });
        looks.append(b);
      }
      p.append(looks, gap());
      const part = MAKEUP_PARTS.find((q) => q.key === ui.mkPart) || MAKEUP_PARTS[0];
      p.append(chips(MAKEUP_PARTS.map((q) => [q.label + (mk[q.key] ? ` ${mk[q.key]}` : ''), q.key]), (q) => q[1] === part.key, (q) => { ui.mkPart = q[1]; renderPanel(); }));
      const ensureMk = () => { if (!state.makeup) state.makeup = Object.fromEntries(MAKEUP_PARTS.flatMap((q) => [[q.key, 0], [q.color, q.colors[0]]])); return state.makeup; };
      p.append(slider({
        label: part.label, min: 0, max: 100, value: Math.round(mk[part.key] || 0),
        onInput: (v) => { ensureMk()[part.key] = v; if (faceReady()) previewFace(); else ensureFaces().then((ok) => ok && previewFace()); },
        onChange: () => { ensureFaces().then((ok) => { if (ok) { applyFaceFull(); commit(); renderPanel(); } }); },
      }));
      p.append(swatches(part.colors, mk[part.color] || part.colors[0], (c) => {
        const o = ensureMk(); o[part.color] = c; if (!o[part.key]) o[part.key] = 50;
        ensureFaces().then((ok) => { if (ok) { applyFaceFull(); commit(); renderPanel(); } });
      }));
      return;
    }
    if (m === 'face') {
      // gọn: một thanh trượt + hàng chọn thông số (như Chỉnh màu), để ảnh luôn thấy rõ
      const f = state.face || {};
      const d = FACE_PARAMS.find((q) => q.key === ui.faceKey) || FACE_PARAMS[0];
      p.append(slider({
        label: d.label, min: d.min, max: d.max, value: Math.round(f[d.key] || 0),
        onInput: (v) => {
          if (!state.face) state.face = Object.fromEntries(FACE_PARAMS.map((q) => [q.key, 0]));
          state.face[d.key] = v;
          if (faceReady()) previewFace(); else ensureFaces().then((ok) => ok && previewFace());
        },
        onChange: () => { ensureFaces().then((ok) => { if (ok) { applyFaceFull(); commit(); renderPanel(); } }); },
      }));
      const list = el('<div class="scroll" id="faceList"></div>');
      for (const q of FACE_PARAMS) {
        const v = Math.round(f[q.key] || 0);
        const b = el(`<button class="chip${q.key === d.key ? ' on' : ''}">${esc(q.label)}${v ? ` <small>${v > 0 && q.min < 0 ? '+' : ''}${v}</small>` : ''}</button>`);
        b.addEventListener('click', () => { const sl = list.scrollLeft; ui.faceKey = q.key; renderPanel(); const nl = $('#faceList'); if (nl) nl.scrollLeft = sl; });
        list.append(b);
      }
      p.append(list, gap());
      const row = el('<div class="row"></div>');
      if (faceOn()) {
        const off = el('<button class="chip">Bỏ chỉnh mặt</button>');
        off.addEventListener('click', () => { state.face = null; replaceWork(layers(base)); commit(); renderPanel(); });
        row.append(off);
      }
      row.append(el('<span class="note" style="flex:1;padding:0">Bấm nút so sánh ở trên để xem trước / sau.</span>'));
      p.append(row);
      return;
    }
    const push = () => retouch.setBrush({ mode: m, ...br });
    p.append(slider({ label: 'Cỡ cọ', min: 1, max: 100, value: Math.round(br.size / (m === 'heal' ? 0.08 : 0.15) * 100), onInput: (v) => { br.size = Math.max(0.004, v / 100 * (m === 'heal' ? 0.08 : 0.15)); push(); }, onChange: () => {} }));
    if (m === 'smooth') p.append(slider({ label: 'Độ mạnh', min: 0, max: 100, value: Math.round(br.strength * 100), onInput: (v) => { br.strength = v / 100; push(); }, onChange: () => {} }));
    const row = el('<div class="row"></div>');
    const un = el('<button class="chip">Hoàn tác</button>');
    un.addEventListener('click', undo);
    row.append(un, el(`<span class="note" style="flex:1;padding:0">${m === 'heal' ? 'Chạm vào nốt mụn, vết thâm để xoá. Phóng to ảnh để chạm chính xác hơn.' : 'Tô lên vùng da sần, nếp nhăn. Chụm hai ngón để phóng to.'}</span>`));
    p.append(gap(), row);
  },

  body(p) {
    const seg = el('<div class="seg"></div>');
    for (const [k, name] of [['legs', 'Chân dài'], ['warp', 'Thon gọn (cọ đẩy)']]) {
      const b = el(`<button class="${ui.bodyMode === k ? 'on' : ''}">${name}</button>`);
      b.addEventListener('click', () => { ui.bodyMode = k; syncBrushTool(); syncLegLines(); renderPanel(); });
      seg.append(b);
    }
    p.append(seg, gap());
    if (ui.bodyMode === 'legs') {
      const B = state.body || { y0: 0.55, y1: 0.95, k: 0 };
      p.append(slider({
        label: 'Kéo dài', min: 0, max: 30, value: Math.round(B.k * 100),
        onInput: (v) => { state.body = { ...(state.body || B), k: v / 100 }; if (!legRaf) legRaf = requestAnimationFrame(() => { legRaf = 0; restretch(); }); },
        onChange: () => { commit(); },
      }));
      p.append(el('<div class="note">Kéo hai đường vàng trên ảnh để chọn vùng chân (từ hông tới mắt cá), rồi kéo thanh trượt. Ảnh sẽ cao hơn một chút.</div>'));
    } else {
      const br = ui.warpBrush;
      p.append(slider({ label: 'Cỡ cọ', min: 1, max: 100, value: Math.round(br.size / 0.25 * 100), onInput: (v) => { br.size = Math.max(0.01, v / 100 * 0.25); retouch.setBrush({ mode: 'warp', ...br }); }, onChange: () => {} }));
      const row = el('<div class="row"></div>');
      const un = el('<button class="chip">Hoàn tác</button>'); un.addEventListener('click', undo);
      row.append(un, el('<span class="note" style="flex:1;padding:0">Đặt cọ ở mép eo, tay, đùi rồi đẩy nhẹ vào trong. Đẩy nhiều lần ngắn cho tự nhiên.</span>'));
      p.append(gap(), row);
    }
  },

  erase(p) {
    const br = ui.eraseBrush;
    p.append(slider({ label: 'Cỡ cọ', min: 1, max: 100, value: Math.round(br.size / 0.15 * 100), onInput: (v) => { br.size = Math.max(0.006, v / 100 * 0.15); retouch.setBrush({ mode: 'remove', ...br }); }, onChange: () => {} }));
    const row = el('<div class="row"></div>');
    const un = el('<button class="chip">Hoàn tác</button>'); un.addEventListener('click', undo);
    row.append(un, el('<span class="note" style="flex:1;padding:0">Tô kín vật muốn xoá (người lạ, rác, dây điện…). Vật nhỏ trên nền đơn giản cho kết quả tốt nhất; tô nhiều lần nếu còn sót.</span>'));
    p.append(gap(), row);
  },

  blur(p) {
    const m = ui.blurMode;
    const seg = el('<div class="seg seg4"></div>');
    for (const [k, name] of [['bokeh', 'Xoá phông'], ['fill', 'Đổi nền'], ['mosaic', 'Mosaic'], ['blur', 'Làm mờ']]) {
      const b = el(`<button class="${m === k ? 'on' : ''}">${name}</button>`);
      b.addEventListener('click', () => { ui.blurMode = k; ui.maskBrush = null; syncBrushTool(); renderPanel(); });
      seg.append(b);
    }
    p.append(seg, gap());
    const bg = state.bg;
    const offRow = (txt) => {
      const wrap = el('<div></div>');
      if (bg && bg.mode) {
        // sửa chỗ AI tách sai (tóc, tay…)
        const mr = el('<div class="row" style="margin-bottom:8px"><span class="note" style="padding:0">Sửa viền:</span></div>');
        for (const [k, name] of [[null, 'Tắt'], ['maskErase', 'Xoá bớt'], ['maskAdd', 'Thêm vào']]) {
          const b = el(`<button class="chip${ui.maskBrush === k ? ' on' : ''}">${name}</button>`);
          b.addEventListener('click', () => { ui.maskBrush = k; syncBrushTool(); renderPanel(); });
          mr.append(b);
        }
        wrap.append(mr);
        if (ui.maskBrush) wrap.append(slider({ label: 'Cỡ cọ', min: 1, max: 100, value: Math.round(ui.blurBrush[ui.maskBrush].size / 0.12 * 100), onInput: (v) => { ui.blurBrush.maskAdd.size = ui.blurBrush.maskErase.size = Math.max(0.004, v / 100 * 0.12); syncBrushTool(); }, onChange: () => {} }));
      }
      const row = el('<div class="row"></div>');
      wrap.append(row);
      if (bg && bg.mode) { const off = el('<button class="chip">Bỏ</button>'); off.addEventListener('click', () => setBg(null)); row.append(off); }
      row.append(el(`<span class="note" style="flex:1;padding:0">${ui.maskBrush ? (ui.maskBrush === 'maskErase' ? 'Tô lên chỗ nền bị giữ lại nhầm để bỏ đi.' : 'Tô lên phần người bị mất (tóc, tay…) để lấy lại.') : txt}</span>`));
      return wrap;
    };
    if (m === 'bokeh') {
      const ai = el('<button class="ai-btn">✨ Xoá phông tự động (AI)</button>');
      ai.addEventListener('click', () => setBg({ mode: 'blur', amt: bg && bg.mode === 'blur' ? bg.amt : 0.6 }));
      p.append(ai, gap());
      if (bg && bg.mode === 'blur') {
        p.append(slider({
          label: 'Độ mờ phông', min: 0, max: 100, value: Math.round(bg.amt * 100),
          onInput: (v) => { bg.amt = v / 100; previewFace(); },
          onChange: () => { applyFaceFull(); commit(); },
        }));
      }
      p.append(offRow('AI tự nhận ra người trong ảnh và làm mờ phía sau như chụp máy ảnh xoá phông. Hợp nhất với ảnh chân dung.'));
      return;
    }
    if (m === 'fill') {
      const list = el('<div class="scroll bg-list"></div>');
      for (const f of BG_FILLS) {
        const on = bg && bg.mode === 'fill' && bg.fill === f.id;
        const b = el(`<button class="look${on ? ' on' : ''}"></button>`);
        const c = document.createElement('canvas'); c.width = c.height = 74;
        paintFill(c.getContext('2d'), f.id, 74, 74);
        b.append(c, el(`<b>${esc(f.name)}</b>`));
        b.addEventListener('click', () => { const x = list.scrollLeft; setBg({ mode: 'fill', fill: f.id }).then(() => { const nl = $('#panel .bg-list'); if (nl) nl.scrollLeft = x; }); });
        list.append(b);
      }
      p.append(list, gap());
      p.append(offRow(bg && bg.fill === 'cut' ? 'Nền trong suốt: khi lưu sẽ ra file PNG chỉ có người.' : 'AI tách người ra rồi thay nền phía sau. Chọn “Trong suốt” để lưu PNG không nền.'));
      return;
    }
    const br = ui.blurBrush[m];
    const push = () => retouch.setBrush({ mode: m, ...br });
    p.append(slider({ label: 'Cỡ cọ', min: 1, max: 100, value: Math.round(br.size / 0.2 * 100), onInput: (v) => { br.size = Math.max(0.006, v / 100 * 0.2); push(); }, onChange: () => {} }));
    p.append(slider({ label: m === 'mosaic' ? 'Cỡ ô' : 'Độ mờ', min: 0, max: 100, value: Math.round(br.strength * 100), onInput: (v) => { br.strength = v / 100; push(); }, onChange: () => {} }));
    const row = el('<div class="row"></div>');
    const un = el('<button class="chip">Hoàn tác</button>');
    un.addEventListener('click', undo);
    row.append(un, el('<span class="note" style="flex:1;padding:0">Tô lên chỗ cần che: mặt người lạ, biển số xe, số điện thoại… Chụm hai ngón để phóng to.</span>'));
    p.append(gap(), row);
  },

  frame(p) {
    const fr = state.frame;
    const seg = el('<div class="seg"></div>');
    for (const [k, name] of [['decor', 'Trang trí'], ['border', 'Viền'], ['info', 'Thông tin máy'], ['float', 'Chữ trên ảnh']]) {
      const b = el(`<button class="${fr.mode === k ? 'on' : ''}">${name}</button>`);
      b.addEventListener('click', () => { fr.mode = k; if (k === 'decor' && !fr.decor) fr.decor = DECORS[0].id; layout(); commit(); renderPanel(); });
      seg.append(b);
    }
    seg.classList.add('seg4');
    p.append(seg, gap());
    if (fr.mode === 'decor') {
      const grp = ui.decorGroup || (DECORS.find((d) => d.id === fr.decor) || DECORS[0]).group;
      const gs = chips(DECOR_GROUPS.map((g) => [g.name, g.id]), (g) => g[1] === grp, (g) => { ui.decorGroup = g[1]; renderPanel(); });
      const list = el('<div class="scroll"></div>');
      for (const d of DECORS.filter((x) => x.group === grp)) {
        const b = el(`<button class="look${fr.decor === d.id ? ' on' : ''}"></button>`);
        b.append(decorThumb(d.id, 74), el(`<b>${esc(d.name)}</b>`));
        b.addEventListener('click', () => { const x = list.scrollLeft; fr.decor = d.id; layout(); commit(); renderPanel(); const nl = $('#panel .scroll + div + .scroll, #panel .decor-list'); if (nl) nl.scrollLeft = x; });
        list.classList.add('decor-list');
        list.append(b);
      }
      const cap = el(`<div class="row"><input class="field" id="decorTxt" maxlength="40" placeholder="Chữ trên khung (để trống = chữ mặc định)" value="${esc(fr.decorText || '')}"></div>`);
      const inp = $('input', cap);
      inp.addEventListener('input', () => { fr.decorText = inp.value; layout(); });
      inp.addEventListener('change', commit);
      p.append(gs, el('<div style="height:8px"></div>'), list, el('<div style="height:8px"></div>'), cap);
      return;
    }
    if (fr.mode === 'info' || fr.mode === 'float') {
      const fields = [['camera', 'Máy', 'iPhone 14 Pro Max'], ['lens', 'Ống kính', '24mm f/1.78'], ['shot', 'Thông số', '24mm  f/1.8  1/125s  ISO 100'], ['date', 'Ngày giờ', '2026.12.18 09:41'], ['place', 'Địa điểm', 'Hà Nội']];
      if (!fr.info.extra) fr.info.extra = [];
      let k = ui.infoField || 'camera';
      const xi = /^x\d+$/.test(k) ? +k.slice(1) : -1;
      if (xi >= fr.info.extra.length) k = ui.infoField = 'camera';
      const row0 = chips(fields.map((f) => [f[1], f[0]]), (f) => f[1] === k, (f) => { ui.infoField = f[1]; renderPanel(); });
      fr.info.extra.forEach((x, i) => {
        const b = el(`<button class="chip${k === 'x' + i ? ' on' : ''}">${esc(x.label || 'Mục ' + (i + 1))}</button>`);
        b.addEventListener('click', () => { ui.infoField = 'x' + i; renderPanel(); });
        row0.append(b);
      });
      const addB = el('<button class="chip solid">+ Thêm mục</button>');
      addB.addEventListener('click', () => {
        fr.info.extra.push({ label: '', value: '' });
        ui.infoField = 'x' + (fr.info.extra.length - 1);
        commit(); renderPanel();
        requestAnimationFrame(() => { const i = $('#infoLabel'); if (i) i.focus(); });
      });
      row0.prepend(addB);
      p.append(row0, gap());
      if (/^x\d+$/.test(k)) {
        const i = +k.slice(1), x = fr.info.extra[i];
        const row = el(`<div class="row"><input class="field" id="infoLabel" style="flex:0 0 34%" enterkeyhint="next" placeholder="Tên mục" value="${esc(x.label)}"><input class="field" id="infoIn" enterkeyhint="done" placeholder="Nội dung, ví dụ Classic Chrome" value="${esc(x.value)}"><button class="chip danger" style="height:40px">Xoá</button></div>`);
        const [li, vi] = row.querySelectorAll('input');
        li.addEventListener('input', () => { x.label = li.value; layout(); });
        vi.addEventListener('input', () => { x.value = vi.value; layout(); });
        for (const inp of [li, vi]) { inp.addEventListener('change', () => commit()); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') (inp === li ? vi.focus() : inp.blur()); }); }
        $('button', row).addEventListener('click', () => { fr.info.extra.splice(i, 1); ui.infoField = 'camera'; layout(); commit(); renderPanel(); });
        p.append(row, gap());
      } else {
        const cur = fields.find((f) => f[0] === k);
        const row = el(`<div class="row"><input class="field" id="infoIn" enterkeyhint="done" placeholder="${esc(cur[2])}" value="${esc(fr.info[k] || '')}"></div>`);
        const inp = $('input', row);
        inp.addEventListener('input', () => { fr.info[k] = inp.value; layout(); });
        inp.addEventListener('change', () => commit());
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
        p.append(row, gap());
      }
      if (fr.mode === 'float') {
        const put = el('<div class="row"><button class="chip solid" style="height:40px;flex:1">Đặt lên ảnh / cập nhật</button></div>');
        $('button', put).addEventListener('click', placeInfoOnPhoto);
        p.append(put, gap());
      }
      const opts = el('<div class="scroll"></div>');
      const so = el(`<button class="chip${fr.shotOn ? ' on' : ''}">Shot on</button>`);
      so.addEventListener('click', () => { fr.shotOn = !fr.shotOn; layout(); commit(); renderPanel(); });
      opts.append(so);
      p.append(opts, gap());
      p.append(swatches(FRAME_COLORS, fr.color, (c) => { fr.color = c; layout(); commit(); renderPanel(); }));
      p.append(el(ui.exifFound
        ? '<div class="note">Thông tin lấy tự động từ EXIF của ảnh; chạm vào từng mục để sửa. Ảnh chọn từ thư viện Ảnh có thể đã bị iOS bỏ vị trí.</div>'
        : '<div class="note" style="color:var(--accent)">Ảnh này không có thông tin máy chụp (có thể iOS đã xoá khi chọn từ thư viện Ảnh). Gõ tay vào từng mục ở trên, hoặc mở ảnh qua app Tệp để giữ đủ thông tin.</div>'));
      return;
    }
    p.append(slider({ label: 'Độ dày', min: 0, max: 100, value: Math.round(fr.size / 0.12 * 100), onInput: (v) => { fr.size = v / 100 * 0.12; layout(); } }));
    p.append(swatches(FRAME_COLORS, fr.color, (c) => { fr.color = c; layout(); commit(); renderPanel(); }), gap());
    const row = el('<div class="scroll"></div>');
    const add = (name, on, fn) => { const b = el(`<button class="chip${on ? ' on' : ''}">${name}</button>`); b.addEventListener('click', fn); row.append(b); };
    add('Nền vuông 1:1', fr.square, () => { fr.square = !fr.square; layout(); commit(); renderPanel(); });
    add('Viền mỏng', false, () => { fr.size = 0.025; layout(); commit(); renderPanel(); });
    add('Viền dày', false, () => { fr.size = 0.07; layout(); commit(); renderPanel(); });
    add('Bỏ khung', false, () => { fr.size = 0; fr.square = false; layout(); commit(); renderPanel(); });
    p.append(row);
  },
};
// Tự động chỉnh: phân tích biểu đồ sáng và cân bằng màu của ảnh gốc (chưa chỉnh)
function autoAdjust() {
  if (!hasImage) return;
  const S = 256, k = Math.min(1, S / Math.max(preview.width, preview.height));
  const w = Math.max(1, Math.round(preview.width * k)), h = Math.max(1, Math.round(preview.height * k));
  const c = makeCanvas(w, h), x = c.getContext('2d');
  x.drawImage(preview, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const hist = new Uint32Array(256);
  let n = 0, sr = 0, sg = 0, sb = 0, mn = 0, satSum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const L = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    hist[L]++; n++;
    const mx = Math.max(r, g, b), lo = Math.min(r, g, b);
    satSum += mx ? (mx - lo) / mx : 0;
    if (L > 40 && L < 220 && (mx - lo) < 90) { sr += r; sg += g; sb += b; mn++; } // điểm trung tính để đo ám màu
  }
  const pct = (q) => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= q * n) return i / 255; } return 1; };
  const p1 = pct(0.01), p5 = pct(0.05), p50 = pct(0.5), p95 = pct(0.95), p99 = pct(0.99);
  const cl = (v, a, b) => Math.max(a, Math.min(b, v));
  const P = state.params;
  // phơi sáng: đưa trung vị về khoảng 0.46
  const medLin = Math.pow(Math.max(p50, 0.02), 2.2), tgt = Math.pow(0.46, 2.2);
  P.exposure = cl(Math.log2(tgt / medLin) / 2 * 0.6, -0.6, 0.6);
  // tương phản theo độ trải của biểu đồ
  P.contrast = cl((0.82 - (p99 - p1)) * 0.9, -0.15, 0.35);
  P.highlights = p99 > 0.96 ? cl(-(p95 - 0.8) * 1.6, -0.45, 0) : 0;
  P.shadows = p5 < 0.08 ? cl((0.12 - p5) * 3, 0, 0.4) : 0;
  P.whites = p99 < 0.9 ? cl((0.95 - p99) * 1.5 * (1 - Math.min(1, Math.abs(P.exposure) * 2)), 0, 0.3) : 0;
  if (P.exposure > 0.2) P.highlights = Math.min(P.highlights, -P.exposure * 0.5);
  P.blacks = p1 > 0.06 ? cl(-(p1 - 0.03) * 2.5, -0.3, 0) : 0;
  // cân bằng trắng nhẹ (giữ lại một phần không khí ảnh)
  if (mn > n * 0.05) {
    const r = sr / mn, g = sg / mn, b = sb / mn, m = (r + g + b) / 3;
    P.temp = cl((b - r) / m * 1.6 * 0.6, -0.35, 0.35);
    P.tint = cl((g - (r + b) / 2) / m * 2.5 * 0.6, -0.3, 0.3);
  } else { P.temp = 0; P.tint = 0; }
  const sat = satSum / n;
  P.vib = sat < 0.3 ? cl((0.3 - sat) * 1.4, 0, 0.35) : 0;
  P.sat = 0;
  for (const key of ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temp', 'tint', 'vib']) P[key] = Math.round(P[key] * 100) / 100;
  render(); commit(); renderPanel();
  toast('Đã tự chỉnh. Chạm vào từng thông số để chỉnh thêm.');
}
function markDirty() {
  const b = $(`#adjList .tool[data-k="${ui.adjKey}"]`);
  if (b) b.classList.toggle('dirty', !!state.params[ui.adjKey]);
}
function renderPanel() {
  if (!hasImage) return;
  const keepFocus = document.activeElement && (document.activeElement.id === 'txt' || document.activeElement.id === 'infoIn' || document.activeElement.id === 'infoLabel' || document.activeElement.id === 'decorTxt');
  if (keepFocus) return; // đang gõ chữ: không dựng lại để khỏi mất bàn phím
  dom.panel.textContent = '';
  const grp = groupOf(ui.tab);
  if (grp && grp[3].length > 1) {
    const bar = el('<div class="subtabs"></div>');
    for (const k of grp[3]) {
      const b = el(`<button class="${k === ui.tab ? 'on' : ''}">${SUB_NAMES[k]}</button>`);
      b.addEventListener('click', () => { if (k !== ui.tab) setTab(k); });
      bar.append(b);
    }
    dom.panel.append(bar);
  }
  panels[ui.tab](dom.panel);
}
function renderPanelKeepCrop() { renderPanel(); }

/* ---------- Một thanh trượt + hàng chọn thông số (dùng cho Tách màu, Chi tiết) ---------- */
function paramPicker(p, defs, uiKey) {
  const d = defs.find((x) => x[0] === ui[uiKey]) || defs[0];
  const sc = d[4];
  p.append(slider({ label: d[1], min: d[2], max: d[3], value: Math.round((state.params[d[0]] || 0) * sc), onInput: (v) => { state.params[d[0]] = v / sc; render(); }, onChange: () => { commit(); renderPanel(); } }));
  p.append(chips(defs.map((x) => [x[1] + (state.params[x[0]] ? ' •' : ''), x[0]]), (x) => x[1] === d[0], (x) => { ui[uiKey] = x[1]; renderPanel(); }));
}

/* ---------- Chỉnh cục bộ: vùng tròn, dải chuyển, chọn người / nền ---------- */
const MASK_ADJ = [['exposure', 'Sáng'], ['contrast', 'Tương phản'], ['highlights', 'Vùng sáng'], ['shadows', 'Vùng tối'], ['temp', 'Nhiệt độ'], ['tint', 'Tint'], ['sat', 'Bão hoà'], ['clarity', 'Độ trong']];
const MASK_NAMES = { radial: 'Tròn', linear: 'Dải', texture: 'Người' };
function liveMasks() { return (state.masks || []).filter((m) => m.type !== 'texture' || bgReady()); }
function personMaskWork() { const m = curMask(); return bodyOn() ? stretchBand(m, state.body.y0, state.body.y1, state.body.k) : m; }
function syncMaskTex() {
  if (!engine || !engine.setMaskTexture) return;
  const ms = state.masks || [];
  let pm = null;
  for (let i = 0; i < 4; i++) {
    const m = ms[i];
    if (m && m.type === 'texture' && bgReady()) { pm = pm || personMaskWork(); engine.setMaskTexture(i, pm); m.slot = i; }
    else engine.setMaskTexture(i, null);
  }
}
async function addMask(kind) {
  if (!state.masks) state.masks = [];
  if (state.masks.length >= 4) { toast('Tối đa 4 vùng chỉnh.'); return; }
  const W = work.width, H = work.height;
  let m;
  if (kind === 'radial') m = { type: 'radial', cx: 0.5, cy: 0.45, rx: 0.25, ry: 0.25 * W / H, angle: 0, feather: 0.6, invert: false, adjust: { exposure: 0.3 } };
  else if (kind === 'linear') m = { type: 'linear', x1: 0.5, y1: 0, x2: 0.5, y2: 0.45, adjust: { exposure: -0.3 } };
  else {
    if (!(await ensureMask())) return;
    m = { type: 'texture', invert: kind === 'bgsel', adjust: kind === 'bgsel' ? { exposure: -0.2, sat: -0.2 } : { exposure: 0.2 } };
  }
  state.masks.push(m);
  ui.maskSel = state.masks.length - 1; ui.maskKey = 'exposure';
  syncMaskTex(); syncMaskGuides(); render(); commit(); renderPanel();
}
function localPanel(p) {
  const ms = state.masks || [];
  const add = el('<div class="scroll"></div>');
  for (const [k, name] of [['radial', '＋ Vùng tròn'], ['linear', '＋ Dải chuyển'], ['person', '＋ Chọn người'], ['bgsel', '＋ Chọn nền']]) {
    const b = el(`<button class="chip solid">${name}</button>`); b.addEventListener('click', () => addMask(k)); add.append(b);
  }
  p.append(add, gap());
  if (!ms.length) { p.append(el('<div class="note">Chỉnh riêng một vùng: làm sáng mặt (vùng tròn), làm tối trời (dải chuyển), tách người khỏi nền bằng AI rồi chỉnh riêng.</div>')); return; }
  if (ui.maskSel >= ms.length) ui.maskSel = ms.length - 1;
  const m = ms[ui.maskSel];
  const list = chips(ms.map((x, i) => [`${i + 1}. ${x.type === 'texture' && x.invert ? 'Nền' : MASK_NAMES[x.type]}`, i]), (q) => q[1] === ui.maskSel, (q) => { ui.maskSel = q[1]; syncMaskGuides(); renderPanel(); });
  const inv = el(`<button class="chip${m.invert ? ' on' : ''}">Đảo vùng</button>`); inv.addEventListener('click', () => { m.invert = !m.invert; render(); commit(); renderPanel(); });
  const del = el('<button class="chip danger">Xoá</button>'); del.addEventListener('click', () => { ms.splice(ui.maskSel, 1); ui.maskSel = Math.max(0, ui.maskSel - 1); syncMaskTex(); syncMaskGuides(); render(); commit(); renderPanel(); });
  list.append(inv, del);
  p.append(list);
  const a = MASK_ADJ.find((x) => x[0] === ui.maskKey) || MASK_ADJ[0];
  p.append(slider({ label: a[1], min: -100, max: 100, value: Math.round(((m.adjust || {})[a[0]] || 0) * 100), onInput: (v) => { m.adjust = { ...(m.adjust || {}), [a[0]]: v / 100 }; render(); }, onChange: () => { commit(); renderPanel(); } }));
  p.append(chips(MASK_ADJ.map((x) => [x[1] + ((m.adjust || {})[x[0]] ? ' •' : ''), x[0]]), (x) => x[1] === a[0], (x) => { ui.maskKey = x[1]; renderPanel(); }));
  if (m.type === 'radial') p.append(slider({ label: 'Độ mềm viền', min: 0, max: 100, value: Math.round((m.feather ?? 0.5) * 100), onInput: (v) => { m.feather = v / 100; render(); }, onChange: commit }));
  p.append(el(`<div class="note">${m.type === 'texture' ? 'Vùng do AI tách người tự chọn.' : 'Kéo các chấm trên ảnh để dời và đổi cỡ vùng.'}</div>`));
}
// khung vẽ vùng + chấm kéo trên ảnh
const guideSvg = (() => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); e.setAttribute('class', 'mguide'); e.setAttribute('viewBox', '0 0 1 1'); e.setAttribute('preserveAspectRatio', 'none'); e.style.display = 'none'; dom.stage.append(e); return e; })();
const handles = [0, 1, 2].map(() => { const h = el('<div class="mhandle" hidden></div>'); dom.stage.append(h); return h; });
function syncMaskGuides() { drawMaskGuides(); }
function drawMaskGuides() {
  const m = hasImage && ui.tab === 'adjust' && ui.adjMode === 'local' ? (state.masks || [])[ui.maskSel] : null;
  const show = !!m && m.type !== 'texture';
  guideSvg.style.display = show ? '' : 'none';
  handles.forEach((h) => { h.hidden = true; });
  if (!show) return;
  const pos = (h, x, y) => { h.hidden = false; h.style.left = x * 100 + '%'; h.style.top = y * 100 + '%'; };
  if (m.type === 'radial') {
    guideSvg.innerHTML = `<ellipse cx="${m.cx}" cy="${m.cy}" rx="${m.rx}" ry="${m.ry}" transform="rotate(${(m.angle || 0) * 180 / Math.PI} ${m.cx} ${m.cy})"/>`;
    pos(handles[0], m.cx, m.cy); pos(handles[1], m.cx + m.rx, m.cy); pos(handles[2], m.cx, m.cy + m.ry);
  } else {
    guideSvg.innerHTML = `<line x1="${m.x1}" y1="${m.y1}" x2="${m.x2}" y2="${m.y2}"/>`;
    pos(handles[0], m.x1, m.y1); pos(handles[1], m.x2, m.y2);
  }
}
(function maskDrag() {
  let drag = null;
  handles.forEach((h, i) => h.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); drag = { i, id: e.pointerId }; }));
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const m = (state.masks || [])[ui.maskSel];
    if (!m) return;
    e.preventDefault();
    const r = dom.stage.getBoundingClientRect();
    const x = Math.min(1.2, Math.max(-0.2, (e.clientX - r.left) / r.width)), y = Math.min(1.2, Math.max(-0.2, (e.clientY - r.top) / r.height));
    if (m.type === 'radial') {
      if (drag.i === 0) { m.cx = x; m.cy = y; }
      else if (drag.i === 1) m.rx = Math.max(0.02, Math.abs(x - m.cx));
      else m.ry = Math.max(0.02, Math.abs(y - m.cy));
    } else if (drag.i === 0) { m.x1 = x; m.y1 = y; } else { m.x2 = x; m.y2 = y; }
    render();
  }, { capture: true });
  const up = (e) => { if (drag && e.pointerId === drag.id) { drag = null; commit(); } };
  window.addEventListener('pointerup', up, { capture: true }); window.addEventListener('pointercancel', up, { capture: true });
})();

let legRaf = 0;
const legEls = [0, 1].map((i) => { const e = el(`<div class="legline" hidden><span>${i ? 'Cuối chân' : 'Hông'}</span></div>`); dom.stage.append(e); return e; });
function syncLegLines() {
  const on = hasImage && ui.tab === 'body' && ui.bodyMode === 'legs';
  for (const e of legEls) e.hidden = !on;
  if (!on) return;
  const B = state.body || { y0: 0.55, y1: 0.95, k: 0 }, H = (base || work).height, a = B.y0 * H, b = B.y1 * H, add = (b - a) * B.k, Hw = work.height;
  legEls[0].style.top = (a / Hw * 100) + '%';
  legEls[1].style.top = ((b + add) / Hw * 100) + '%';
}
(function legDrag() {
  let drag = null;
  legEls.forEach((e, i) => e.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); drag = { i, id: ev.pointerId }; }));
  window.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    ev.preventDefault();
    const r = dom.stage.getBoundingClientRect();
    const yw = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) * work.height;
    const B = { ...(state.body || { y0: 0.55, y1: 0.95, k: 0 }) }, H = (base || work).height;
    const yb = Math.min(1, Math.max(0, (bodyOn() ? unstretchY(yw, H, B.y0, B.y1, B.k) : yw) / H));
    if (drag.i === 0) B.y0 = Math.min(yb, B.y1 - 0.05); else B.y1 = Math.max(yb, B.y0 + 0.05);
    state.body = B;
    if (!legRaf) legRaf = requestAnimationFrame(() => { legRaf = 0; if (bodyOn()) restretch(); else syncLegLines(); });
  }, { capture: true });
  const up = (ev) => { if (drag && ev.pointerId === drag.id) { drag = null; commit(); } };
  window.addEventListener('pointerup', up, { capture: true }); window.addEventListener('pointercancel', up, { capture: true });
})();
function syncBrushTool() {
  if (!retouch) return;
  const t = ui.tab;
  let bm = 'off', br = null;
  if (t === 'beauty' && (ui.beautyMode === 'heal' || ui.beautyMode === 'smooth')) { bm = ui.beautyMode; br = ui.beautyBrush[bm]; }
  else if (t === 'blur' && (ui.blurMode === 'mosaic' || ui.blurMode === 'blur')) { bm = ui.blurMode; br = ui.blurBrush[bm]; }
  else if (t === 'blur' && ui.maskBrush && bgOn()) { bm = ui.maskBrush; br = ui.blurBrush[bm]; }
  else if (t === 'erase') { bm = 'remove'; br = ui.eraseBrush; }
  else if (t === 'body' && ui.bodyMode === 'warp') { bm = 'warp'; br = ui.warpBrush; }
  retouch.setMode(bm);
  if (bm !== 'off') retouch.setBrush({ mode: bm, ...br });
}
function setTab(tab) {
  if (ui.tab === 'crop' && tab !== 'crop') closeCrop();
  ui.tab = tab;
  const grp = groupOf(tab);
  if (grp) ui.lastSub[grp[0]] = tab;
  for (const b of dom.tabs.children) b.classList.toggle('on', !!grp && b.dataset.tab === grp[0]);
  syncBrushTool(); syncLegLines(); drawMaskGuides();
  overlay.setMode(tab === 'draw' ? 'draw' : (tab === 'text' || tab === 'sticker') ? 'select' : 'idle');
  if (tab === 'draw') overlay.setBrush({ ...ui.brush });
  if (tab === 'crop') openCrop();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  renderPanel();
  requestAnimationFrame(layout);
}

/* ---------- Trình sửa đường cong ---------- */
function curveEditor(cv) {
  if (!cv) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const W = cv.clientWidth, H = cv.clientHeight, P = 12;
  cv.width = W * dpr; cv.height = H * dpr;
  const x = cv.getContext('2d'); x.scale(dpr, dpr);
  const col = { rgb: '#f2efe9', r: '#ff5d5d', g: '#5fd068', b: '#5b9dff' };
  const pts = () => state.curves[ui.curveCh];
  const toPx = (p) => [P + p[0] * (W - 2 * P), H - P - p[1] * (H - 2 * P)];
  const fromPx = (px, py) => [(px - P) / (W - 2 * P), (H - P - py) / (H - 2 * P)];
  let active = -1;
  const draw = () => {
    x.clearRect(0, 0, W, H);
    x.strokeStyle = '#2a2a2f'; x.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const gx = P + (W - 2 * P) * i / 4, gy = P + (H - 2 * P) * i / 4;
      x.beginPath(); x.moveTo(gx, P); x.lineTo(gx, H - P); x.moveTo(P, gy); x.lineTo(W - P, gy); x.stroke();
    }
    x.strokeStyle = '#3a3a40'; x.beginPath(); x.moveTo(P, H - P); x.lineTo(W - P, P); x.stroke();
    for (const ch of ['r', 'g', 'b', 'rgb']) {
      if (ch === ui.curveCh || isIdCurve(state.curves[ch])) continue;
      const l = curveLut(state.curves[ch]);
      x.strokeStyle = col[ch]; x.globalAlpha = 0.3; x.lineWidth = 1.2; x.beginPath();
      for (let i = 0; i < 256; i++) { const [px, py] = toPx([i / 255, l[i]]); i ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.stroke(); x.globalAlpha = 1;
    }
    const l = curveLut(pts());
    x.strokeStyle = col[ui.curveCh]; x.lineWidth = 2; x.beginPath();
    for (let i = 0; i < 256; i++) { const [px, py] = toPx([i / 255, l[i]]); i ? x.lineTo(px, py) : x.moveTo(px, py); }
    x.stroke();
    pts().forEach((p, i) => {
      const [px, py] = toPx(p);
      x.beginPath(); x.arc(px, py, i === active ? 8 : 6, 0, 7);
      x.fillStyle = i === active ? '#f5b83d' : '#111113'; x.fill();
      x.lineWidth = 2; x.strokeStyle = i === active ? '#f5b83d' : col[ui.curveCh]; x.stroke();
    });
  };
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let removeFlag = false;
  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault(); cv.setPointerCapture(e.pointerId);
    const [mx, my] = pos(e), P_ = pts();
    let best = -1, bd = 26;
    P_.forEach((p, i) => { const [px, py] = toPx(p); const d = Math.hypot(px - mx, py - my); if (d < bd) { bd = d; best = i; } });
    if (best < 0) {
      const [nx, ny] = fromPx(mx, my);
      if (nx > 0.03 && nx < 0.97 && P_.length < 10 && !P_.some((p) => Math.abs(p[0] - nx) < 0.04)) {
        P_.push([nx, Math.min(1, Math.max(0, ny))]); P_.sort((a, b) => a[0] - b[0]);
        best = P_.findIndex((p) => p[0] === nx);
      }
    }
    active = best; removeFlag = false; draw();
    if (active >= 0) { syncCurves(); render(); }
  });
  cv.addEventListener('pointermove', (e) => {
    if (active < 0 || !cv.hasPointerCapture(e.pointerId)) return;
    const [mx, my] = pos(e), P_ = pts();
    let [nx, ny] = fromPx(mx, my);
    const first = active === 0, last = active === P_.length - 1;
    removeFlag = !first && !last && (ny < -0.2 || ny > 1.2);
    if (first) nx = 0; else if (last) nx = 1;
    else nx = Math.min(P_[active + 1][0] - 0.03, Math.max(P_[active - 1][0] + 0.03, nx));
    P_[active] = [nx, Math.min(1, Math.max(0, ny))];
    draw(); syncCurves(); render();
  });
  const up = () => {
    if (active < 0) return;
    if (removeFlag) pts().splice(active, 1);
    active = -1; removeFlag = false; draw(); syncCurves(); render(); commit();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  draw();
}

/* ---------- LUT tự nhập (lưu trong IndexedDB) ---------- */
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('saclab', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('luts', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbDo(mode, fn) {
  try {
    const db = await idb();
    return await new Promise((res, rej) => { const tx = db.transaction('luts', mode); const rq = fn(tx.objectStore('luts')); tx.oncomplete = () => res(rq && rq.result); tx.onerror = () => rej(tx.error); });
  } catch (e) { console.warn('IndexedDB', e); return null; }
}
function addCustom(id, name, text, atlas) {
  if (atlas) { customLooks.push({ id, group: 'fujiReal', name, sub: 'LUT Fujifilm', lut: { data: atlas, n: 33 } }); return; }
  const lut = parseCube(text);
  customLooks.push({ id, group: 'custom', name, sub: `LUT ${lut.n}³`, lut });
}
async function importFuji(files) {
  busy('Đang đọc gói LUT Fujifilm…'); await nextFrame();
  try {
    const { importFujiLuts } = await import('./fuji-lut.js');
    const res = await importFujiLuts(files, (m) => busy(m));
    for (const l of customLooks.filter((x) => x.group === 'fujiReal')) idbDo('readwrite', (s) => s.delete(l.id));
    for (let i = customLooks.length - 1; i >= 0; i--) if (customLooks[i].group === 'fujiReal') customLooks.splice(i, 1);
    for (const r of res) {
      const id = 'fuji-' + r.key;
      addCustom(id, r.name, null, r.lut.data);
      idbDo('readwrite', (s) => s.put({ id, name: r.name, atlas: r.lut.data }));
      if (hasImage) drawThumb(customLooks[customLooks.length - 1]);
    }
    ui.lookGroup = 'fuji'; renderPanel();
    toast(`Đã thêm ${res.length} màu phim Fujifilm chính hãng.`, 3500);
  } catch (e) { console.error(e); toast(e.message || 'Không đọc được gói LUT.', 5000); } finally { busy(null); }
}
async function importCube(file) {
  try {
    const text = await file.text();
    const id = 'cube-' + Date.now();
    const name = file.name.replace(/\.cube$/i, '').slice(0, 24);
    addCustom(id, name, text);
    idbDo('readwrite', (s) => s.put({ id, name, text }));
    if (hasImage) { drawThumb(customLooks[customLooks.length - 1]); state.lookId = id; state.lookAmt = 1; syncLook(); render(); commit(); }
    ui.lookGroup = 'custom'; renderPanel();
    toast('Đã thêm LUT "' + name + '".');
  } catch (e) { toast(e.message || 'Không đọc được file .cube.', 4000); }
}
function removeCustom(id) {
  const i = customLooks.findIndex((l) => l.id === id);
  if (i < 0) return;
  customLooks.splice(i, 1);
  idbDo('readwrite', (s) => s.delete(id));
  if (state.lookId === id) { state.lookId = null; syncLook(); render(); commit(); }
  renderPanel();
}
async function loadCustom() {
  const rows = await idbDo('readonly', (s) => s.getAll());
  for (const r of rows || []) { try { addCustom(r.id, r.name, r.text, r.atlas); } catch { /* bỏ qua LUT hỏng */ } }
}

/* ---------- Xuất ảnh ---------- */
let p3On = false;
async function exportImage(fmt, maxSide) {
  const w0 = work.width, h0 = work.height, f = frameGeom(w0, h0);
  let k = 1;
  if (maxSide) k = Math.min(1, maxSide / Math.max(f.W, f.H));
  k = Math.min(k, Math.sqrt(MAX_PIXELS / (f.W * f.H)), engine.maxTextureSize / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const cut = !!(bgOn() && state.bg.mode === 'fill' && state.bg.fill === 'cut' && cutSrc && bgReady());
  if (cut) fmt = 'png';
  let src = cut ? cutSrc : work, tmp = null;
  if (k < 1) { tmp = makeCanvas(w, h); const c = tmp.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(src, 0, 0, w, h); src = tmp; }
  const out = cut ? makeCanvas(w, h) : makeCanvas(Math.max(w, Math.round(f.W * k)), Math.max(h, Math.round(f.H * k)));
  try {
    if (!(!cut && pristine() && engine.setSourceFloat(resample16(raw16, w, h), w, h))) engine.setSource(src, w, h);
    engine.setSize(w, h);
    if (state.light && state.light.id) { const fc = makeCanvas(w, h); lightTo(fc); }
    const p3 = !cut && ui.save.p3 && fmt !== 'png' && engine.supportsP3 && engine.setColorSpace('display-p3');
    p3On = !!p3;
    engine.render(state.params, { lutAmt: state.lookAmt, hsl: state.hsl, fxAmt: state.light && state.light.id ? state.light.amt : 0, masks: liveMasks(), dither: true });
    const ctx = p3 ? out.getContext('2d', { colorSpace: 'display-p3' }) : out.getContext('2d');
    if (cut) {
      ctx.drawImage(engine.canvas, 0, 0, w, h);
      ctx.globalCompositeOperation = 'destination-in'; ctx.imageSmoothingQuality = 'high';
      { const mm = bodyOn() ? stretchBand(curMask(), state.body.y0, state.body.y1, state.body.k) : curMask(); ctx.drawImage(mm, 0, 0, w, h); }
      ctx.globalCompositeOperation = 'source-over';
      if (!overlay.isEmpty()) { if (overlay.whenReady) await overlay.whenReady(); overlay.renderTo(ctx, w, h); }
    } else {
    const sx = out.width / f.W, sy = out.height / f.H;
    const ox = Math.round(f.x * sx), oy = Math.round(f.y * sy);
    const dw = (f.pw || w0) * sx, dh = (f.ph || h0) * sy;
    if (f.decor) {
      const g = f.decor, kd = out.width / g.W;
      ctx.save(); ctx.setTransform(kd, 0, 0, kd, 0, 0); drawDecorUnder(ctx, state.frame.decor, g, decorOpts()); ctx.restore();
      ctx.save(); ctx.setTransform(kd, 0, 0, kd, 0, 0); applyClip(ctx, g); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingQuality = 'high'; ctx.drawImage(engine.canvas, ox, oy, dw, dh); ctx.restore();
      paintDecorOver(ctx, g, kd, out.width, out.height);
    } else {
      ctx.fillStyle = state.frame.color; ctx.fillRect(0, 0, out.width, out.height);
      if (f.bar) drawInfoBar(ctx, 0, Math.round(f.bar.y * sy), out.width, out.height - Math.round(f.bar.y * sy));
      ctx.drawImage(engine.canvas, ox, oy);
    }
    if (!overlay.isEmpty()) { if (overlay.whenReady) await overlay.whenReady(); ctx.save(); ctx.translate(ox, oy); ctx.scale(dw / w, dh / h); overlay.renderTo(ctx, w, h); ctx.restore(); }
    }
  } finally {
    if (p3On) { engine.setColorSpace('srgb'); p3On = false; }
    useSource(); renderNow();
    freeCanvas(tmp);
  }
  const type = fmt === 'png' ? 'image/png' : 'image/jpeg';
  const q = fmt === 'jpg85' ? 0.85 : 0.95;
  let blob = await new Promise((res) => out.toBlob(res, type, q));
  const dims = [out.width, out.height];
  if (blob && type === 'image/jpeg' && ui.exifSeg && ui.keepExif !== false) {
    try { const m = await import('./exif-write.js'); blob = await m.injectExif(blob, ui.exifSeg, { width: dims[0], height: dims[1] }); } catch (e) { console.warn('EXIF', e); }
  }
  freeCanvas(out);
  if (!blob) throw new Error('Không tạo được ảnh. Hãy thử kích thước nhỏ hơn.');
  return { blob, dims, ext: fmt === 'png' ? 'png' : 'jpg' };
}
let outUrl = null;
function closeSheet() { dom.sheet.hidden = true; if (outUrl) { URL.revokeObjectURL(outUrl); outUrl = null; } }
function saveSheet() {
  const c = dom.sheetCard;
  c.textContent = '';
  c.append(el('<h2>Lưu ảnh</h2>'), el(`<p>Ảnh hiện tại: ${work.width} × ${work.height} px</p>`));
  c.append(el('<div class="lbl">Định dạng</div>'));
  const f = el('<div class="opts"></div>');
  for (const [k, name] of [['jpg95', 'JPEG đẹp nhất'], ['jpg85', 'JPEG nhẹ'], ['png', 'PNG']]) {
    const b = el(`<button class="chip${ui.save.fmt === k ? ' on' : ''}">${name}</button>`); b.addEventListener('click', () => { ui.save.fmt = k; saveSheet(); }); f.append(b);
  }
  c.append(f, el('<div class="lbl">Kích thước</div>'));
  const s = el('<div class="opts"></div>');
  for (const [k, name] of [[0, 'Đầy đủ'], [3000, '3000 px'], [2048, '2048 px'], [1080, '1080 px']]) {
    const b = el(`<button class="chip${ui.save.size === k ? ' on' : ''}">${name}</button>`); b.addEventListener('click', () => { ui.save.size = k; saveSheet(); }); s.append(b);
  }
  c.append(s);
  if (engine.supportsP3) {
    const t = el(`<div class="opts"><button class="chip${ui.save.p3 ? ' on' : ''}">${ui.save.p3 ? '✓ ' : ''}Màu dải rộng (Display P3)</button></div>`);
    $('button', t).addEventListener('click', () => { ui.save.p3 = !ui.save.p3; saveSheet(); });
    c.append(el('<div class="lbl">Màu</div>'), t);
  }
  if (ui.exifSeg) {
    const t = el(`<div class="opts"><button class="chip${ui.keepExif !== false ? ' on' : ''}">${ui.keepExif !== false ? '✓ ' : ''}Giữ thông tin máy chụp (EXIF, GPS)</button></div>`);
    $('button', t).addEventListener('click', () => { ui.keepExif = ui.keepExif === false; saveSheet(); });
    c.append(el('<div class="lbl">Thông tin ảnh</div>'), t);
  }
  const go = el('<button class="big">Xuất ảnh</button>'), no = el('<button class="big alt">Huỷ</button>');
  go.addEventListener('click', doExport); no.addEventListener('click', closeSheet);
  c.append(go, no);
  dom.sheet.hidden = false;
}
async function doExport() {
  dom.sheet.hidden = true;
  busy('Đang xuất ảnh…');
  await nextFrame();
  try {
    const { blob, dims, ext } = await exportImage(ui.save.fmt, ui.save.size);
    saveToLibrary(blob).catch((e) => { console.warn(e); toast(e.message || 'Không lưu được vào Thư viện.', 4000); });
    const name = `saclab-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}.${ext}`;
    const file = new File([blob], name, { type: blob.type });
    outUrl = URL.createObjectURL(blob);
    const c = dom.sheetCard; c.textContent = '';
    c.append(el('<h2>Ảnh đã sẵn sàng</h2>'), el(`<p>${dims[0]} × ${dims[1]} px · ${(blob.size / 1048576).toFixed(1)} MB</p>`), el(`<img class="out" alt="Ảnh đã xuất" src="${outUrl}">`));
    const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    if (canShare) {
      const sh = el('<button class="big">Lưu vào Ảnh / Chia sẻ</button>');
      sh.addEventListener('click', async () => { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast('Không mở được bảng chia sẻ. Hãy nhấn giữ vào ảnh để lưu.', 4000); } });
      c.append(sh);
    }
    const dl = el(`<a class="big${canShare ? ' alt' : ''}" style="display:grid;place-items:center;text-decoration:none" download="${name}" href="${outUrl}">Tải xuống</a>`);
    const done = el('<button class="big alt">Xong</button>'); done.addEventListener('click', closeSheet);
    c.append(dl, done, el('<p style="margin:12px 0 0;text-align:center">Trên iPhone: chọn “Lưu hình ảnh” trong bảng chia sẻ, hoặc nhấn giữ vào ảnh.</p>'));
    dom.sheet.hidden = false;
  } catch (e) { console.error(e); toast(e.message || 'Xuất ảnh thất bại.', 4000); } finally { busy(null); }
}

/* ---------- Thư viện ảnh đã sửa (IndexedDB) ---------- */
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function saveToLibrary(outBlob) {
  if (!hasImage) return;
  const L = await import('./library.js');
  let orig = ui.src && !ui.src.raw && ui.src.file && ui.src.file.size < L.MAX_ORIGINAL_BYTES ? ui.src.file : null;
  if (!orig || ui.libOrig) orig = ui.libOrig || await new Promise((r) => original.toBlob(r, 'image/jpeg', 0.95));
  const bmp = await createImageBitmap(outBlob);
  const thumb = await L.makeThumb(bmp, 360, 0.8); if (bmp.close) bmp.close();
  const extra = { exif: ui.exifSeg ? b64(ui.exifSeg) : null, fileDate: ui.fileDate };
  const id = await L.saveProject({
    id: ui.libId || undefined, original: ui.libId ? undefined : orig, thumb,
    state: { ...JSON.parse(JSON.stringify(state)), _extra: extra }, overlay: overlay.getState(),
    name: (ui.src && ui.src.name) || 'Ảnh', w: original.width, h: original.height,
  });
  if (!ui.libId) { ui.libId = id; L.requestPersistence().catch(() => {}); }
}
async function openLibrary() {
  const L = await import('./library.js');
  const c = dom.sheetCard; c.textContent = '';
  let items = [];
  try { items = await L.listProjects(); } catch (e) { toast(e.message || 'Không mở được Thư viện.', 4000); return; }
  c.append(el('<h2>Thư viện</h2>'), el(`<p>${items.length ? 'Ảnh đã lưu, chạm để mở lại và sửa tiếp. Giữ lâu để xoá.' : 'Chưa có ảnh nào. Mỗi lần bấm Lưu, ảnh và các bước chỉnh sẽ được giữ ở đây.'}</p>`));
  const grid = el('<div class="lib-grid"></div>');
  const urls = [];
  for (const it of items) {
    const u = it.thumb ? URL.createObjectURL(it.thumb) : ''; urls.push(u);
    const d = new Date(it.updatedAt), z = (n) => String(n).padStart(2, '0');
    const b = el(`<button class="lib-item"><img alt="" src="${u}"><span>${z(d.getDate())}/${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}</span></button>`);
    let t = 0, long = false;
    b.addEventListener('pointerdown', () => { long = false; t = setTimeout(async () => {
      long = true;
      if (!confirm('Xoá ảnh này khỏi Thư viện? Không khôi phục được.')) return;
      await L.deleteProject(it.id); if (ui.libId === it.id) ui.libId = null; openLibrary();
    }, 650); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => clearTimeout(t));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', () => { if (!long) { urls.forEach((x) => x && URL.revokeObjectURL(x)); closeSheet(); openFromLibrary(it.id); } });
    grid.append(b);
  }
  if (items.length) c.append(grid);
  try { const e = await L.storageEstimate(); if (e && e.quota) c.append(el(`<p style="margin-top:10px">Đã dùng ${(e.usage / 1048576).toFixed(0)} MB / ${(e.quota / 1048576).toFixed(0)} MB. Thêm app vào Màn hình chính để Safari không tự xoá dữ liệu.</p>`)); } catch (_) {}
  const n = el('<button class="big alt">Đóng</button>'); n.addEventListener('click', () => { urls.forEach((x) => x && URL.revokeObjectURL(x)); closeSheet(); });
  c.append(n);
  dom.sheet.hidden = false;
}
async function openFromLibrary(id) {
  busy('Đang mở…'); await nextFrame();
  try {
    const L = await import('./library.js');
    const p = await L.loadProject(id);
    if (!p || !p.original) throw new Error('Không tìm thấy ảnh trong Thư viện.');
    const file = new File([p.original], p.name || 'anh.jpg', { type: p.original.type || 'image/jpeg' });
    const canvas = await decodeToCanvas(file); lastRaw = null;
    const extra = (p.state && p.state._extra) || {};
    ui.fileDate = extra.fileDate || null;
    startWith(canvas, {});
    ui.libId = id; ui.libOrig = p.original; ui.src = { file, name: p.name, raw: false };
    if (extra.exif) ui.exifSeg = unb64(extra.exif);
    const st = { ...p.state }; delete st._extra;
    st.params = { ...DEFAULT_PARAMS, ...st.params };
    restore(JSON.stringify({ s: st, o: p.overlay }));
    history = []; hIndex = -1; commit();
    toast('Đã mở lại. Sửa tiếp rồi bấm Lưu để cập nhật.');
  } catch (e) { console.error(e); toast(e.message || 'Không mở được.', 4000); } finally { busy(null); }
}

/* ---------- RAW: cân bằng trắng, cứu vùng cháy (giải mã lại) ---------- */
async function redecodeRaw() {
  if (!ui.src || !ui.src.file || !ui.rawOpts) return;
  const o = ui.rawOpts;
  busy('Đang giải mã lại RAW…'); await nextFrame();
  try {
    const canvas = await decodeToCanvas(ui.src.file, { wb: o.wb === 'custom' ? { temp: o.temp, tint: o.tint } : o.wb, highlight: o.highlight });
    const raw = lastRaw; lastRaw = null;
    if (original && original !== canvas) { if (work === original) work = null; freeCanvas(original); }
    original = canvas; raw16 = raw; raw16Cache = null;
    faceInfo = { key: null, faces: null }; maskInfo = { key: null, mask: null }; previewBase = null;
    rebake(); render();
  } catch (e) { console.error(e); toast('Không giải mã lại được RAW.', 4000); } finally { busy(null); }
}
function rawPanel(p) {
  const o = ui.rawOpts;
  p.append(el(`<div class="lbl" style="margin:0 0 6px">File RAW${raw16 ? ' · 16-bit' : ''}</div>`));
  p.append(chips([['WB theo máy', 'camera'], ['WB tự động', 'auto'], ['WB tự chỉnh', 'custom']], (q) => q[1] === o.wb, (q) => { o.wb = q[1]; redecodeRaw().then(renderPanel); }));
  if (o.wb === 'custom') {
    p.append(slider({ label: 'Nhiệt độ (K)', min: 2500, max: 10000, step: 50, value: Math.round(o.temp), onInput: (v) => { o.temp = v; }, onChange: () => redecodeRaw() }));
    p.append(slider({ label: 'Tint', min: -100, max: 100, value: Math.round(o.tint), onInput: (v) => { o.tint = v; }, onChange: () => redecodeRaw() }));
  }
  p.append(chips([['Vùng cháy: cắt', 0], ['Hoà', 2], ['Dựng lại', 5]], (q) => q[1] === o.highlight, (q) => { o.highlight = q[1]; redecodeRaw().then(renderPanel); }));
  p.append(gap());
}

/* ---------- Khởi động ---------- */
function init() {
  try { engine = createEngine(dom.gl); } catch (e) { dom.empty.querySelector('p').textContent = e.message; return; }
  retouch = new RetouchTool(dom.stage, { onOp: (op0) => { const op = unstretchOp(op0); if (op.type === 'maskAdd' || op.type === 'maskErase') addMaskEdit(op); else addRetouch(op); } });
  overlay = new Overlay(dom.stage, {
    onChange: () => { commitSoon(); },
    onSelect: () => { if (ui.tab === 'text' || ui.tab === 'sticker') renderPanel(); },
  });

  $('#btnOpen').innerHTML = I.open; $('#btnUndo').innerHTML = I.undo; $('#btnRedo').innerHTML = I.redo;
  $('#btnReset').innerHTML = I.reset; $('#btnCompare').innerHTML = I.compare;
  for (const [id, name, icon, subs] of TABS) {
    const b = el(`<button data-tab="${id}">${icon}<span>${name}</span></button>`);
    b.addEventListener('click', () => { if (!subs) collageMenu(); else setTab(ui.lastSub[id] || subs[0]); });
    dom.tabs.append(b);
  }

  const pick = () => { dom.file.value = ''; dom.file.click(); };
  $('#btnOpen').addEventListener('click', () => {
    if (!hasImage) { pick(); return; }
    const c = dom.sheetCard; c.textContent = '';
    const a = el('<button class="big">Mở ảnh khác</button>'), b = el('<button class="big">Ghép nhiều ảnh / Mẫu Tết</button>'), lb = el('<button class="big">Thư viện ảnh đã sửa</button>'), n = el('<button class="big alt">Huỷ</button>');
    a.addEventListener('click', () => { closeSheet(); pick(); });
    b.addEventListener('click', () => { closeSheet(); collageMenu(); });
    n.addEventListener('click', closeSheet);
    lb.addEventListener('click', () => { closeSheet(); openLibrary(); });
    c.append(el('<h2>Mở</h2>'), a, lb, b, n);
    dom.sheet.hidden = false;
  });
  $('#btnCollage').addEventListener('click', () => startCollage(false));
  $('#btnTet') && $('#btnTet').addEventListener('click', () => startTemplates(false));
  $('#btnLib') && $('#btnLib').addEventListener('click', openLibrary);
  $('#btnPick').addEventListener('click', pick);
  $('#btnSample').addEventListener('click', () => startWith(sampleImage()));
  dom.file.addEventListener('change', () => { const f = dom.file.files[0]; if (f) openFile(f); });
  dom.cube.addEventListener('change', () => { const f = dom.cube.files[0]; dom.cube.value = ''; if (f) importCube(f); });
  dom.fujiZip = el('<input type="file" accept=".zip,.cube,application/zip" multiple hidden>'); document.body.append(dom.fujiZip);
  dom.fujiZip.addEventListener('change', () => { const fs = [...dom.fujiZip.files]; dom.fujiZip.value = ''; if (fs.length) importFuji(fs); });
  $('#btnUndo').addEventListener('click', undo);
  $('#btnRedo').addEventListener('click', redo);
  $('#btnSave').addEventListener('click', () => { if (ui.tab === 'crop') setTab('looks'); clearTimeout(commitTimer); commit(); saveSheet(); });
  dom.sheet.addEventListener('click', (e) => { if (e.target === dom.sheet) closeSheet(); });
  $('#btnReset').addEventListener('click', () => {
    if (!hasImage) return;
    if (ui.tab === 'crop') closeCrop();
    state = newState();
    ui.infoSticker = null;
    overlay.setState({ w: original.width, h: original.height, items: [], strokes: [] });
    previewBase = null;
    setSplit(null);
    rebake();               // về ảnh gốc: bỏ cắt xoay, xoá mụn, mosaic, làm đẹp, xoá phông
    resetView(true);
    syncLook(); syncCurves(); syncLight(); layout(); render(); commit();
    if (ui.tab === 'crop') openCrop();
    renderPanel();
    toast('Đã đặt lại về ảnh gốc. Bấm Hoàn tác nếu lỡ tay.', 3000);
  });

  // bấm nút trong bảng khi đang gõ: thả bàn phím trước để bảng được vẽ lại
  dom.panel.addEventListener('pointerdown', (e) => {
    const ae = document.activeElement;
    if (e.target.closest('button') && ae && ae.matches && ae.matches('input.field')) ae.blur();
  }, true);
  $('#btnCompare').addEventListener('click', () => setSplit(ui.split == null ? 0.5 : null));

  // chặn Safari tự phóng to cả trang (chụm, chạm hai lần); app tự lo phóng to ảnh
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  dom.viewport.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) (/\.cube$/i.test(f.name) ? importCube(f) : openFile(f)); });

  loadCustom();
  syncTop();
  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { scope: new URL('../', import.meta.url).pathname }).catch(() => {});
  }
}
init();
