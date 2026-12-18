// overlay.js — annotation layer (text, stickers, freehand brush) for the photo editor.
// Vanilla ES module, no dependencies. All geometry is stored in image pixels.

const REF = 100; // reference font size: every glyph is laid out at 100px and scaled by transform
const TAU = Math.PI * 2;
const ACCENT_FALLBACK = '#f5b83d';
const HANDLE_R = 11;      // visible handle radius, CSS px
const HANDLE_HIT = 20;    // handle hit radius, CSS px (40px target)
const BOX_PAD = 6;        // selection box padding, CSS px
const BOX_MIN_HALF = 20;  // min half size of selection box, CSS px
const MAX_BACKING = 4096; // max backing-store side for on-screen canvases
const MAX_EXPORT_AREA = 16e6; // iOS canvas area limit safeguard for the export stroke layer

const FONTS = {
  sans: 'system-ui, -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif',
  serif: 'ui-serif, "New York", Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, Menlo, "SF Mono", Consolas, "Courier New", monospace',
  hand: '"Bradley Hand", "Noteworthy", "Chalkboard SE", "Segoe Print", "Comic Sans MS", cursive',
  display: '"Futura", "Avenir Next Condensed", Impact, "Arial Black", sans-serif',
};
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", system-ui, sans-serif';

const DEFAULT_STYLE = { color: '#ffffff', font: 'sans', weight: 700, stroke: null, bg: null, align: 'center' };
const DEFAULT_BRUSH = { color: '#ff3b30', size: 0.01, opacity: 1, type: 'pen', eraser: false };

const LINE_H = REF * 1.22;
const PAD_X = REF * 0.28;
const PAD_Y = REF * 0.12;

let measureCtx = null;
function mctx() {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  return measureCtx;
}

const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
function normAngle(a) {
  a = a % TAU;
  if (a > Math.PI) a -= TAU;
  else if (a <= -Math.PI) a += TAU;
  return a;
}
function snapAngle(a) {
  const step = Math.PI / 4;
  const s = Math.round(a / step) * step;
  return Math.abs(a - s) < 0.045 ? s : a;
}

function isImageSrc(src) {
  return /^(data:image\/|blob:|https?:\/\/|\/|\.\.?\/)/i.test(src) ||
    /\.(svg|png|jpe?g|webp|gif|avif)([?#].*)?$/i.test(src);
}

function fontString(style) {
  const stack = FONTS[style.font] || FONTS.sans;
  const weight = style.weight >= 600 ? 700 : 400;
  return `${weight} ${REF}px ${stack}`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- stroke rendering (shared by screen and export) ----------

function tracePath(ctx, pts, sx, sy) {
  const n = pts.length >> 1;
  ctx.beginPath();
  ctx.moveTo(pts[0] * sx, pts[1] * sy);
  if (n === 2) {
    ctx.lineTo(pts[2] * sx, pts[3] * sy);
    return;
  }
  for (let i = 1; i < n - 1; i++) {
    const x = pts[i * 2] * sx, y = pts[i * 2 + 1] * sy;
    const nx = pts[i * 2 + 2] * sx, ny = pts[i * 2 + 3] * sy;
    ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  ctx.lineTo(pts[(n - 1) * 2] * sx, pts[(n - 1) * 2 + 1] * sy);
}

function drawStroke(ctx, st, sx, sy) {
  const pts = st.points;
  const n = pts.length >> 1;
  if (!n) return;
  const s = (sx + sy) / 2;
  const type = st.eraser ? 'pen' : (st.type || 'pen');
  let w = Math.max(st.size * s, 0.5);
  if (type === 'marker') w *= 2.4;
  const dot = n === 1;
  const x0 = pts[0] * sx, y0 = pts[1] * sy;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = type === 'marker' ? 'butt' : 'round';
  if (st.eraser) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1;
    ctx.strokeStyle = ctx.fillStyle = '#000';
  } else {
    const op = st.opacity == null ? 1 : st.opacity;
    ctx.globalAlpha = clamp(type === 'marker' ? op * 0.5 : op, 0, 1);
    ctx.strokeStyle = ctx.fillStyle = st.color || '#fff';
  }

  const paint = (width) => {
    if (dot) {
      if (type === 'marker') {
        ctx.fillRect(x0 - width / 2, y0 - width / 2, width, width);
      } else {
        ctx.beginPath();
        ctx.arc(x0, y0, width / 2, 0, TAU);
        ctx.fill();
      }
    } else {
      ctx.lineWidth = width;
      tracePath(ctx, pts, sx, sy);
      ctx.stroke();
    }
  };

  if (type === 'neon') {
    // shadowBlur ignores the canvas transform, so it is scaled explicitly here.
    ctx.shadowColor = st.color || '#fff';
    ctx.shadowBlur = w * 1.4;
    paint(w);
    ctx.shadowBlur = w * 0.5;
    ctx.strokeStyle = ctx.fillStyle = '#ffffff';
    paint(w * 0.45);
  } else {
    paint(w);
  }
  ctx.restore();
}

// ---------- the class ----------

export class Overlay {
  constructor(stageEl, { onChange, onSelect, onEdit } = {}) {
    this.stage = stageEl;
    this._onChange = typeof onChange === 'function' ? onChange : null;
    this._onSelect = typeof onSelect === 'function' ? onSelect : null;
    this._onEdit = typeof onEdit === 'function' ? onEdit : null; // optional: double-tap on a text item

    this._w = 0;
    this._h = 0;
    this._mode = 'idle';
    this._items = [];
    this._strokes = [];
    this._selId = null;
    this._brush = { ...DEFAULT_BRUSH };
    this._seq = 0;

    this._boxCache = new Map();  // id -> {key, box}
    this._images = new Map();    // src -> {img, ok, promise}
    this._ptrs = new Map();      // pointerId -> point
    this._g = null;              // current select-mode gesture
    this._live = null;           // {pid, stroke} current stroke being drawn
    this._lastTap = null;
    this._dirty = true;          // stroke base layer needs rebuild
    this._base = null;           // committed strokes (offscreen)
    this._comp = null;           // committed + live stroke (offscreen)
    this._raf = 0;
    this._resScale = 1;

    const cv = document.createElement('canvas');
    cv.className = 'ov-canvas';
    const st = cv.style;
    st.position = 'absolute';
    st.left = '0';
    st.top = '0';
    st.width = '100%';
    st.height = '100%';
    st.display = 'block';
    st.touchAction = 'none';
    st.userSelect = 'none';
    st.webkitUserSelect = 'none';
    st.webkitTouchCallout = 'none';
    st.webkitTapHighlightColor = 'transparent';
    st.pointerEvents = 'none';
    st.outline = 'none';
    this.canvas = cv;
    this._ctx = cv.getContext('2d');
    stageEl.appendChild(cv);

    this._hDown = (e) => this._down(e);
    this._hMove = (e) => this._move(e);
    this._hUp = (e) => this._up(e, false);
    this._hCancel = (e) => this._up(e, true);
    this._hTouch = (e) => { if (this._mode !== 'idle' && e.cancelable) e.preventDefault(); };
    this._hCtx = (e) => e.preventDefault();
    cv.addEventListener('pointerdown', this._hDown);
    cv.addEventListener('pointermove', this._hMove);
    cv.addEventListener('pointerup', this._hUp);
    cv.addEventListener('pointercancel', this._hCancel);
    cv.addEventListener('touchstart', this._hTouch, { passive: false });
    cv.addEventListener('contextmenu', this._hCtx);

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._requestDraw());
      this._ro.observe(stageEl);
    }
    this._requestDraw();
  }

  // ---------- public API ----------

  setImageSize(w, h) {
    this._w = Math.max(0, +w || 0);
    this._h = Math.max(0, +h || 0);
    this._dirty = true;
    this._requestDraw();
  }

  setMode(mode) {
    if (mode !== 'select' && mode !== 'draw') mode = 'idle';
    if (mode === this._mode) return;
    this._finishGestures();
    this._mode = mode;
    this.canvas.style.pointerEvents = mode === 'idle' ? 'none' : 'auto';
    this.canvas.style.cursor = mode === 'draw' ? 'crosshair' : 'default';
    this._requestDraw();
  }

  getMode() { return this._mode; }

  addText(text, style) {
    const short = Math.min(this._w, this._h) || 1000;
    const it = {
      id: this._newId(),
      type: 'text',
      text: String(text == null ? '' : text),
      style: { ...DEFAULT_STYLE, ...(style || {}) },
      x: (this._w || 1000) / 2,
      y: (this._h || 1000) / 2,
      rot: 0,
      scale: 1,
      size: short * 0.08,
      flip: false,
    };
    this._addItem(it);
    return this._copy(it);
  }

  addSticker(src) {
    src = String(src == null ? '' : src);
    if (/^\s*<svg[\s>]/i.test(src)) src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src.trim());
    const short = Math.min(this._w, this._h) || 1000;
    const image = isImageSrc(src);
    const it = {
      id: this._newId(),
      type: 'sticker',
      kind: image ? 'image' : 'glyph',
      text: image ? '' : src,
      src,
      style: {},
      x: (this._w || 1000) / 2,
      y: (this._h || 1000) / 2,
      rot: 0,
      scale: 1,
      size: short * 0.25,
      flip: false,
    };
    if (image) this._image(src);
    this._addItem(it);
    return this._copy(it);
  }

  updateSelected(patch) {
    const it = this._sel();
    if (!it || !patch) return;
    if (patch.text != null && !(it.type === 'sticker' && it.kind === 'image')) {
      it.text = String(patch.text);
      if (it.type === 'sticker') it.src = it.text;
    }
    if (patch.style) it.style = { ...it.style, ...patch.style };
    for (const k of ['x', 'y', 'rot', 'scale', 'size']) {
      if (typeof patch[k] === 'number' && isFinite(patch[k])) it[k] = patch[k];
    }
    this._boxCache.delete(it.id);
    this.redraw();
    this._changed();
  }

  deleteSelected() {
    const it = this._sel();
    if (!it) return;
    this._items.splice(this._items.indexOf(it), 1);
    this._boxCache.delete(it.id);
    this._selId = null;
    this._g = null;
    this.redraw();
    this._emitSelect();
    this._changed();
  }

  getSelected() {
    const it = this._sel();
    return it ? this._copy(it) : null;
  }

  deselect() {
    if (this._selId == null) return;
    this._selId = null;
    this._requestDraw();
    this._emitSelect();
  }

  setBrush(b) {
    if (!b) return;
    const br = this._brush;
    if (b.color != null) br.color = b.color;
    if (typeof b.size === 'number' && b.size > 0) br.size = b.size;
    if (typeof b.opacity === 'number') br.opacity = clamp(b.opacity, 0, 1);
    if (b.type === 'pen' || b.type === 'marker' || b.type === 'neon') br.type = b.type;
    if (b.eraser != null) br.eraser = !!b.eraser;
  }

  getBrush() { return { ...this._brush }; }

  undoStroke() {
    if (this._live) { this._live = null; this._requestDraw(); return; }
    if (!this._strokes.length) return;
    this._strokes.pop();
    this._dirty = true;
    this.redraw();
    this._changed();
  }

  clearDrawing() {
    this._live = null;
    if (!this._strokes.length) { this._requestDraw(); return; }
    this._strokes = [];
    this._dirty = true;
    this.redraw();
    this._changed();
  }

  isEmpty() {
    return this._items.length === 0 && this._strokes.length === 0;
  }

  getState() {
    return {
      v: 1,
      w: this._w,
      h: this._h,
      items: this._items.map((it) => this._copy(it)),
      strokes: this._strokes.map((s) => ({
        color: s.color, size: s.size, opacity: s.opacity, type: s.type, eraser: !!s.eraser,
        points: s.points.slice(),
      })),
    };
  }

  setState(state) {
    this._g = null;
    this._live = null;
    this._ptrs.clear();
    const hadSel = this._selId != null;
    state = state || {};
    if (state.w > 0 && state.h > 0) { this._w = state.w; this._h = state.h; }
    this._items = (Array.isArray(state.items) ? state.items : []).map((src) => {
      const it = this._copy(src);
      if (it.id == null) it.id = this._newId();
      it.style = it.type === 'text' ? { ...DEFAULT_STYLE, ...it.style } : { ...it.style };
      if (it.type === 'sticker') {
        if (!it.kind) it.kind = isImageSrc(it.src || '') ? 'image' : 'glyph';
        if (it.kind === 'image') this._image(it.src);
      }
      return it;
    });
    this._strokes = (Array.isArray(state.strokes) ? state.strokes : []).map((s) => ({
      color: s.color, size: +s.size || 1, opacity: s.opacity == null ? 1 : s.opacity,
      type: s.type || 'pen', eraser: !!s.eraser,
      points: Array.isArray(s.points) ? s.points.slice() : [],
    }));
    this._boxCache.clear();
    this._dirty = true;
    if (this._selId != null && !this._items.some((it) => it.id === this._selId)) this._selId = null;
    this.redraw();
    if (hadSel || this._selId != null) this._emitSelect();
  }

  applyAffine(m, newW, newH) {
    const [a, b, c, d, e, f] = m;
    const det = a * d - b * c;
    const s = Math.hypot(a, b) || 1;
    const phi = Math.atan2(b, a);
    this._finishGestures();
    for (const it of this._items) {
      const x = it.x, y = it.y;
      it.x = a * x + c * y + e;
      it.y = b * x + d * y + f;
      if (det >= 0) {
        it.rot = normAngle(it.rot + phi);
      } else {
        // Mirrored map: exact result is rotation (phi - rot + PI) with a horizontal flip of the content.
        const exact = normAngle(phi - it.rot + Math.PI);
        if (it.type === 'text') {
          // Text is kept readable (never mirrored); pick the more upright of the two candidates.
          const alt = normAngle(phi - it.rot);
          it.rot = Math.abs(alt) < Math.abs(exact) ? alt : exact;
        } else {
          it.rot = exact;
          it.flip = !it.flip;
        }
      }
      it.scale *= s;
    }
    for (const st of this._strokes) {
      const p = st.points;
      for (let i = 0; i < p.length; i += 2) {
        const x = p[i], y = p[i + 1];
        p[i] = r1(a * x + c * y + e);
        p[i + 1] = r1(b * x + d * y + f);
      }
      st.size *= s;
    }
    this.setImageSize(newW, newH);
    this.redraw();
  }

  renderTo(ctx, w, h) {
    if (!this._w || !this._h || !w || !h) return;
    const sx = w / this._w, sy = h / this._h;
    ctx.save();
    if (this._strokes.length) {
      if (this._strokes.some((s) => s.eraser)) {
        // Compose strokes on their own layer so the eraser only removes strokes.
        const f = Math.min(1, Math.sqrt(MAX_EXPORT_AREA / (w * h)));
        const lw = Math.max(1, Math.round(w * f)), lh = Math.max(1, Math.round(h * f));
        const layer = document.createElement('canvas');
        layer.width = lw;
        layer.height = lh;
        const lctx = layer.getContext('2d');
        for (const st of this._strokes) drawStroke(lctx, st, lw / this._w, lh / this._h);
        ctx.drawImage(layer, 0, 0, lw, lh, 0, 0, w, h);
        layer.width = layer.height = 0;
      } else {
        for (const st of this._strokes) drawStroke(ctx, st, sx, sy);
      }
    }
    ctx.scale(sx, sy);
    for (const it of this._items) this._drawItem(ctx, it);
    ctx.restore();
  }

  redraw() {
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    this._draw();
  }

  // ---- extras (not required by the host) ----

  /** Resolves when every image sticker has finished loading (call before renderTo for exports). */
  whenReady() {
    const ps = [];
    for (const it of this._items) {
      if (it.type === 'sticker' && it.kind === 'image') ps.push(this._image(it.src).promise);
    }
    return Promise.all(ps).then(() => undefined);
  }

  /** Abort any gesture/stroke in progress without committing it (host takes over the touch, e.g. view zoom). */
  cancelGesture() {
    for (const id of this._ptrs.keys()) { try { this.canvas.releasePointerCapture(id); } catch (_) { /* ignore */ } }
    this._ptrs.clear();
    this._live = null;
    if (this._g && this._g.item0 && this._g.changed) {
      const sel = this._sel();
      if (sel) Object.assign(sel, this._g.item0);
    }
    this._g = null;
    this._requestDraw();
  }

  /** Optional hint: multiply the backing resolution when an ancestor zooms the stage via CSS transform. */
  setResolutionScale(z) {
    this._resScale = clamp(+z || 1, 0.25, 4);
    this._requestDraw();
  }

  destroy() {
    const cv = this.canvas;
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._ro) this._ro.disconnect();
    cv.removeEventListener('pointerdown', this._hDown);
    cv.removeEventListener('pointermove', this._hMove);
    cv.removeEventListener('pointerup', this._hUp);
    cv.removeEventListener('pointercancel', this._hCancel);
    cv.removeEventListener('touchstart', this._hTouch);
    cv.removeEventListener('contextmenu', this._hCtx);
    if (cv.parentNode) cv.parentNode.removeChild(cv);
    for (const c of [cv, this._base, this._comp]) if (c) c.width = c.height = 0;
    this._base = this._comp = null;
  }

  // ---------- internals: model ----------

  _newId() {
    this._seq += 1;
    return 'ov' + this._seq.toString(36) + Math.random().toString(36).slice(2, 6);
  }

  _copy(it) {
    const o = {
      id: it.id,
      type: it.type === 'sticker' ? 'sticker' : 'text',
      text: it.text == null ? '' : String(it.text),
      style: { ...(it.style || {}) },
      x: +it.x || 0,
      y: +it.y || 0,
      rot: +it.rot || 0,
      scale: +it.scale || 1,
      size: +it.size || 1,
      flip: !!it.flip,
    };
    if (o.type === 'sticker') {
      o.kind = it.kind;
      o.src = it.src;
    }
    return o;
  }

  _sel() {
    if (this._selId == null) return null;
    return this._items.find((it) => it.id === this._selId) || null;
  }

  _addItem(it) {
    this._finishGestures();
    this._items.push(it);
    this._selId = it.id;
    if (this._mode !== 'select') {
      this._mode = 'select';
      this.canvas.style.pointerEvents = 'auto';
      this.canvas.style.cursor = 'default';
    }
    this.redraw();
    this._emitSelect();
    this._changed();
  }

  _changed() {
    if (this._onChange) {
      try { this._onChange(); } catch (err) { console.error(err); }
    }
  }

  _emitSelect() {
    if (this._onSelect) {
      try { this._onSelect(this.getSelected()); } catch (err) { console.error(err); }
    }
  }

  _image(src) {
    let rec = this._images.get(src);
    if (rec) return rec;
    const img = new Image();
    rec = { img, ok: false, promise: null };
    try {
      if (/^https?:\/\//i.test(src) && new URL(src).origin !== location.origin) img.crossOrigin = 'anonymous';
    } catch (_) { /* ignore */ }
    rec.promise = new Promise((resolve) => {
      img.onload = () => {
        rec.ok = true;
        this._boxCache.clear();
        this._requestDraw();
        resolve(true);
      };
      img.onerror = () => resolve(false);
    });
    img.decoding = 'async';
    img.src = src;
    this._images.set(src, rec);
    return rec;
  }

  // Local (unrotated) box of an item in REF units.
  _box(it) {
    let key;
    if (it.type === 'text') key = 't|' + it.text + '|' + fontString(it.style);
    else if (it.kind === 'image') { const rec = this._image(it.src); key = 'i|' + it.src + '|' + rec.ok; }
    else key = 'g|' + it.text;
    const hit = this._boxCache.get(it.id);
    if (hit && hit.key === key) return hit.box;

    let box;
    const c = mctx();
    if (it.type === 'text') {
      c.font = fontString(it.style);
      const lines = (it.text || ' ').split('\n');
      const widths = lines.map((l) => c.measureText(l).width);
      const maxW = Math.max(REF * 0.3, ...widths);
      box = { w: maxW + PAD_X * 2, h: lines.length * LINE_H + PAD_Y * 2, lines, widths, maxW };
    } else if (it.kind === 'image') {
      const rec = this._image(it.src);
      const nw = (rec.ok && rec.img.naturalWidth) || 100;
      const nh = (rec.ok && rec.img.naturalHeight) || 100;
      const m = Math.max(nw, nh);
      box = { w: REF * nw / m, h: REF * nh / m };
    } else {
      c.font = `${REF}px ${EMOJI_FONT}`;
      const tw = c.measureText(it.text || ' ').width;
      box = { w: Math.max(tw, REF * 0.4), h: REF * 1.18 };
    }
    this._boxCache.set(it.id, { key, box });
    return box;
  }

  _k(it) { return (it.size / REF) * it.scale; }

  // ---------- internals: rendering ----------

  // ctx must already be transformed so that 1 unit = 1 image pixel.
  _drawItem(ctx, it) {
    const box = this._box(it);
    const k = this._k(it);
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.rotate(it.rot);
    ctx.scale(it.flip ? -k : k, k);
    const op = it.style && typeof it.style.opacity === 'number' ? clamp(it.style.opacity, 0, 1) : 1;
    ctx.globalAlpha *= op;

    if (it.type === 'text') {
      const st = it.style;
      if (st.bg) {
        ctx.fillStyle = st.bg;
        roundRectPath(ctx, -box.w / 2, -box.h / 2, box.w, box.h, REF * 0.18);
        ctx.fill();
      }
      ctx.font = fontString(st);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      const align = st.align || 'center';
      const top = -box.h / 2 + PAD_Y;
      for (let pass = 0; pass < 2; pass++) {
        if (pass === 0 && !st.stroke) continue;
        if (pass === 0) {
          ctx.strokeStyle = st.stroke;
          ctx.lineWidth = REF * 0.16;
        } else {
          ctx.fillStyle = st.color || '#fff';
        }
        for (let i = 0; i < box.lines.length; i++) {
          const lw = box.widths[i];
          let x = -lw / 2;
          if (align === 'left') x = -box.maxW / 2;
          else if (align === 'right') x = box.maxW / 2 - lw;
          const y = top + LINE_H * (i + 0.5);
          if (pass === 0) ctx.strokeText(box.lines[i], x, y);
          else ctx.fillText(box.lines[i], x, y);
        }
      }
    } else if (it.kind === 'image') {
      const rec = this._image(it.src);
      if (rec.ok) {
        try { ctx.drawImage(rec.img, -box.w / 2, -box.h / 2, box.w, box.h); } catch (_) { /* broken image */ }
      }
    } else {
      ctx.font = `${REF}px ${EMOJI_FONT}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(it.text, 0, REF * 0.04);
    }
    ctx.restore();
  }

  _requestDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); });
  }

  _syncSize() {
    const cw = this.stage.clientWidth, ch = this.stage.clientHeight;
    if (!cw || !ch) return false;
    let f = (window.devicePixelRatio || 1) * this._resScale;
    f = Math.min(f, MAX_BACKING / Math.max(cw, ch));
    const bw = Math.max(1, Math.round(cw * f)), bh = Math.max(1, Math.round(ch * f));
    const cv = this.canvas;
    if (cv.width !== bw || cv.height !== bh) {
      cv.width = bw;
      cv.height = bh;
      this._dirty = true;
    }
    return true;
  }

  _layer(name) {
    let c = this[name];
    if (!c) c = this[name] = document.createElement('canvas');
    const cv = this.canvas;
    if (c.width !== cv.width || c.height !== cv.height) {
      c.width = cv.width;
      c.height = cv.height;
      if (name === '_base') this._dirty = true;
    }
    return c;
  }

  _strokeLayer(sx, sy) {
    const base = this._layer('_base');
    const bctx = base.getContext('2d');
    if (this._dirty) {
      bctx.clearRect(0, 0, base.width, base.height);
      for (const st of this._strokes) drawStroke(bctx, st, sx, sy);
      this._dirty = false;
    }
    if (!this._live) return base;
    const comp = this._layer('_comp');
    const cctx = comp.getContext('2d');
    cctx.clearRect(0, 0, comp.width, comp.height);
    cctx.drawImage(base, 0, 0);
    drawStroke(cctx, this._live.stroke, sx, sy);
    return comp;
  }

  _draw() {
    if (!this._syncSize()) return;
    const cv = this.canvas, ctx = this._ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!this._w || !this._h) return;
    const sx = cv.width / this._w, sy = cv.height / this._h;
    if (this._strokes.length || this._live) {
      ctx.drawImage(this._strokeLayer(sx, sy), 0, 0);
    } else {
      this._dirty = true; // nothing cached
    }
    ctx.save();
    ctx.scale(sx, sy);
    for (const it of this._items) this._drawItem(ctx, it);
    ctx.restore();
    if (this._mode === 'select') {
      const sel = this._sel();
      if (sel) this._drawChrome(ctx, sel, sx, sy);
    }
  }

  // Geometry of the selection box in an arbitrary pixel space:
  // ppx/ppy = target px per image px, u = target px per on-screen CSS px.
  _geom(it, ppx, ppy, u) {
    const box = this._box(it);
    const k = this._k(it);
    const pp = (ppx + ppy) / 2;
    const hw = Math.max(box.w * k * pp / 2 + BOX_PAD * u, BOX_MIN_HALF * u);
    const hh = Math.max(box.h * k * pp / 2 + BOX_PAD * u, BOX_MIN_HALF * u);
    const cx = it.x * ppx, cy = it.y * ppy;
    const cos = Math.cos(it.rot), sin = Math.sin(it.rot);
    const pt = (lx, ly) => ({ x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos });
    return { cx, cy, hw, hh, cos, sin, del: pt(-hw, -hh), grip: pt(hw, hh) };
  }

  _accent() {
    let c = '';
    try { c = getComputedStyle(this.stage).getPropertyValue('--accent').trim(); } catch (_) { /* ignore */ }
    return c || ACCENT_FALLBACK;
  }

  _drawChrome(ctx, it, sx, sy) {
    const cv = this.canvas;
    const rect = cv.getBoundingClientRect();
    const u = rect.width > 0 ? cv.width / rect.width : (window.devicePixelRatio || 1);
    const g = this._geom(it, sx, sy, u);
    const accent = this._accent();

    ctx.save();
    ctx.translate(g.cx, g.cy);
    ctx.rotate(it.rot);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 3 * u;
    ctx.strokeRect(-g.hw, -g.hh, g.hw * 2, g.hh * 2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5 * u;
    ctx.setLineDash([6 * u, 4 * u]);
    ctx.strokeRect(-g.hw, -g.hh, g.hw * 2, g.hh * 2);
    ctx.restore();

    const r = HANDLE_R * u;
    const disc = (p, fill, border) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fillStyle = fill;
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 4 * u;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 1.5 * u;
      ctx.strokeStyle = border;
      ctx.stroke();
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // delete handle (top-left): ✕
    disc(g.del, 'rgba(24,24,26,0.92)', accent);
    const a = r * 0.38;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8 * u;
    ctx.beginPath();
    ctx.moveTo(g.del.x - a, g.del.y - a); ctx.lineTo(g.del.x + a, g.del.y + a);
    ctx.moveTo(g.del.x + a, g.del.y - a); ctx.lineTo(g.del.x - a, g.del.y + a);
    ctx.stroke();
    // scale/rotate handle (bottom-right): diagonal double arrow
    disc(g.grip, accent, 'rgba(24,24,26,0.9)');
    ctx.translate(g.grip.x, g.grip.y);
    ctx.rotate(it.rot);
    const b = r * 0.42, h = r * 0.34;
    ctx.strokeStyle = '#18181a';
    ctx.lineWidth = 1.8 * u;
    ctx.beginPath();
    ctx.moveTo(-b, -b); ctx.lineTo(b, b);
    ctx.moveTo(-b + h, -b); ctx.lineTo(-b, -b); ctx.lineTo(-b, -b + h);
    ctx.moveTo(b - h, b); ctx.lineTo(b, b); ctx.lineTo(b, b - h);
    ctx.stroke();
    ctx.restore();
  }

  // ---------- internals: pointers ----------

  _pt(e) {
    const rect = this.canvas.getBoundingClientRect();
    const zx = rect.width / (this._w || 1) || 1;
    const zy = rect.height / (this._h || 1) || 1;
    const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    return { sx, sy, x: sx / zx, y: sy / zy, zx, zy };
  }

  _hitHandle(it, p) {
    const g = this._geom(it, p.zx, p.zy, 1);
    const dd = Math.hypot(p.sx - g.del.x, p.sy - g.del.y);
    const dg = Math.hypot(p.sx - g.grip.x, p.sy - g.grip.y);
    if (dg <= HANDLE_HIT && dg <= dd) return 'scale';
    if (dd <= HANDLE_HIT) return 'delete';
    return null;
  }

  _hitItem(p) {
    for (let i = this._items.length - 1; i >= 0; i--) {
      const it = this._items[i];
      const g = this._geom(it, p.zx, p.zy, 1);
      const dx = p.sx - g.cx, dy = p.sy - g.cy;
      const lx = dx * g.cos + dy * g.sin, ly = -dx * g.sin + dy * g.cos;
      if (Math.abs(lx) <= g.hw && Math.abs(ly) <= g.hh) return it;
    }
    return null;
  }

  _select(it) {
    const id = it ? it.id : null;
    if (id === this._selId) return;
    this._selId = id;
    this._emitSelect();
  }

  _snap(it) { return { x: it.x, y: it.y, rot: it.rot, scale: it.scale }; }

  _down(e) {
    if (this._mode === 'idle') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.cancelable) e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
    const p = this._pt(e);
    this._ptrs.set(e.pointerId, p);

    if (this._mode === 'draw') {
      if (!this._live && this._ptrs.size === 1) this._startStroke(e.pointerId, p);
      return;
    }

    if (this._ptrs.size === 1) {
      let sel = this._sel();
      let kind = sel ? this._hitHandle(sel, p) : null;
      if (!kind) {
        const hit = this._hitItem(p);
        if (hit) {
          this._select(hit);
          sel = hit;
          kind = 'move';
        } else {
          kind = 'empty';
        }
      }
      this._g = {
        kind, pid: e.pointerId, start: p, moved: false, changed: false,
        item0: sel ? this._snap(sel) : null, touch: e.pointerType !== 'mouse',
      };
      this._requestDraw();
    } else if (this._ptrs.size === 2) {
      let sel = this._sel();
      if (!sel) {
        for (const q of this._ptrs.values()) {
          const hit = this._hitItem(q);
          if (hit) { this._select(hit); sel = hit; break; }
        }
      }
      if (sel) {
        const [p1, p2] = [...this._ptrs.values()];
        this._g = {
          kind: 'pinch', moved: true, changed: !!(this._g && this._g.changed),
          item0: this._snap(sel),
          d0: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1,
          a0: Math.atan2(p2.y - p1.y, p2.x - p1.x),
          mx0: (p1.x + p2.x) / 2, my0: (p1.y + p2.y) / 2,
        };
      } else if (this._g) {
        this._g.moved = true; // two-finger tap on empty space is not a deselect tap
      }
      this._requestDraw();
    }
  }

  _move(e) {
    if (!this._ptrs.has(e.pointerId)) return;
    if (e.cancelable) e.preventDefault();

    if (this._live) {
      if (this._live.pid !== e.pointerId) return;
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
      if (evs && evs.length > 1) for (const ce of evs) this._extendStroke(this._pt(ce));
      else this._extendStroke(this._pt(e));
      return;
    }

    const p = this._pt(e);
    this._ptrs.set(e.pointerId, p);
    const g = this._g;
    if (!g || this._mode !== 'select') return;
    const sel = this._sel();

    if (g.kind === 'pinch') {
      if (!sel || this._ptrs.size < 2) return;
      const [p1, p2] = [...this._ptrs.values()];
      const d = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
      const i0 = g.item0;
      const scale = this._clampScale(sel, i0.scale * d / g.d0);
      const ratio = scale / i0.scale;
      const rot = snapAngle(normAngle(i0.rot + ang - g.a0));
      const dr = rot - i0.rot;
      const cos = Math.cos(dr), sin = Math.sin(dr);
      const ox = (i0.x - g.mx0) * ratio, oy = (i0.y - g.my0) * ratio;
      sel.x = mx + ox * cos - oy * sin;
      sel.y = my + ox * sin + oy * cos;
      sel.scale = scale;
      sel.rot = rot;
      g.changed = true;
      this._requestDraw();
      return;
    }

    if (g.pid !== e.pointerId) return;
    if (!g.moved) {
      const thr = g.touch ? 6 : 3;
      if (Math.hypot(p.sx - g.start.sx, p.sy - g.start.sy) < thr) return;
      g.moved = true;
    }
    if (!sel || !g.item0) return;

    if (g.kind === 'move') {
      sel.x = g.item0.x + (p.x - g.start.x);
      sel.y = g.item0.y + (p.y - g.start.y);
      g.changed = true;
    } else if (g.kind === 'scale') {
      const i0 = g.item0;
      const v0x = g.start.x - i0.x, v0y = g.start.y - i0.y;
      const vx = p.x - i0.x, vy = p.y - i0.y;
      const l0 = Math.hypot(v0x, v0y), l = Math.hypot(vx, vy);
      if (l0 > 0 && l > 0) {
        sel.scale = this._clampScale(sel, i0.scale * l / l0);
        sel.rot = snapAngle(normAngle(i0.rot + Math.atan2(vy, vx) - Math.atan2(v0y, v0x)));
        g.changed = true;
      }
    }
    this._requestDraw();
  }

  _clampScale(it, s) {
    const short = Math.min(this._w, this._h) || 1000;
    const lo = (short * 0.01) / it.size, hi = (short * 6) / it.size;
    return clamp(s, lo, hi);
  }

  _up(e, cancelled) {
    if (!this._ptrs.has(e.pointerId)) return;
    const p = cancelled ? this._ptrs.get(e.pointerId) : this._pt(e);
    this._ptrs.delete(e.pointerId);
    try { this.canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }

    if (this._live) {
      if (this._live.pid === e.pointerId) {
        if (!cancelled) this._extendStroke(p);
        this._commitStroke();
      }
      return;
    }

    const g = this._g;
    if (!g) return;

    if (g.kind === 'pinch') {
      const sel = this._sel();
      if (this._ptrs.size >= 1 && sel) {
        // one finger left: continue as a move with the remaining pointer
        const [pid, q] = [...this._ptrs.entries()][0];
        this._g = { kind: 'move', pid, start: q, moved: true, changed: g.changed, item0: this._snap(sel), touch: true };
        return;
      }
      this._g = null;
      if (g.changed) this._changed();
      this._requestDraw();
      return;
    }

    if (g.pid !== e.pointerId) return;
    this._g = null;
    const sel = this._sel();

    if (!g.moved && !cancelled) {
      if (g.kind === 'empty') {
        this._lastTap = null;
        if (this._selId != null) { this._selId = null; this._emitSelect(); }
      } else if (g.kind === 'delete') {
        this.deleteSelected();
        return;
      } else if (g.kind === 'move' && sel) {
        const now = Date.now();
        const lt = this._lastTap;
        if (lt && lt.id === sel.id && now - lt.t < 350) {
          this._lastTap = null;
          if (this._onEdit) {
            try { this._onEdit(this._copy(sel)); } catch (err) { console.error(err); }
          }
        } else {
          this._lastTap = { id: sel.id, t: now };
        }
      }
    }
    if (g.changed) this._changed();
    this._requestDraw();
  }

  _finishGestures() {
    const g = this._g;
    this._g = null;
    this._ptrs.clear();
    if (this._live) this._commitStroke();
    else if (g && g.changed) this._changed();
  }

  // ---------- internals: drawing ----------

  _startStroke(pid, p) {
    const short = Math.min(this._w, this._h) || 1000;
    const br = this._brush;
    this._live = {
      pid,
      z: (p.zx + p.zy) / 2,
      stroke: {
        color: br.color, size: Math.max(0.5, r1(br.size * short)), opacity: br.opacity,
        type: br.type, eraser: !!br.eraser, points: [r1(p.x), r1(p.y)],
      },
    };
    this._requestDraw();
  }

  _extendStroke(p) {
    const live = this._live;
    if (!live) return;
    const pts = live.stroke.points;
    const n = pts.length;
    const minD = 1.5 / (live.z || 1); // 1.5 CSS px on screen
    if (Math.hypot(p.x - pts[n - 2], p.y - pts[n - 1]) < minD) return;
    pts.push(r1(p.x), r1(p.y));
    this._requestDraw();
  }

  _commitStroke() {
    const live = this._live;
    this._live = null;
    if (!live) return;
    this._strokes.push(live.stroke);
    const cv = this.canvas;
    if (!this._dirty && this._base && this._w && this._h &&
        this._base.width === cv.width && this._base.height === cv.height) {
      drawStroke(this._base.getContext('2d'), live.stroke, cv.width / this._w, cv.height / this._h);
    } else {
      this._dirty = true;
    }
    this.redraw();
    this._changed();
  }
}

export default Overlay;
