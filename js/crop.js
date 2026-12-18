// crop.js — crop / straighten / rotate / flip tool.
// Vanilla ES module, no dependencies. Pointer Events, devicePixelRatio aware.
//
// Geometry model
//   original image px  --(orientation O: flips + 90° turns, about the centre)-->  "oriented" image (ow × oh)
//   oriented image     --(rotate by the straighten angle about its centre)-->     "view frame"
//   The crop rect is axis-aligned in the view frame, stored as centre (cx, cy) + size (w, h),
//   in real image pixels, origin at the image centre.
//   All coordinates are y-down, positive angles are clockwise on screen.

const DEG = Math.PI / 180;
const PAD = 24;            // CSS px padding around the fitted image
const MIN_FRAC = 0.05;     // minimum crop side as a fraction of the shorter image side
const HIT_OUT = 22;        // CSS px hit tolerance outside the rect
const HIT_IN = 20;         // CSS px hit tolerance inside the rect (capped at 1/3 of the side)
const EPS = 1e-4;

const mul2 = (a, b) => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
];
const toLTRB = (r) => ({ l: r.cx - r.w / 2, t: r.cy - r.h / 2, r: r.cx + r.w / 2, b: r.cy + r.h / 2 });
const fromLTRB = (q) => ({ cx: (q.l + q.r) / 2, cy: (q.t + q.b) / 2, w: q.r - q.l, h: q.b - q.t });
const lerp = (a, b, t) => a + (b - a) * t;
const nearInt = (v) => Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) : v;

export class CropTool {
  constructor({ onChange } = {}) {
    this._onChange = typeof onChange === 'function' ? onChange : null;
    this._W = 1; this._H = 1;
    this._o = [1, 0, 0, 1];          // orientation [m00, m01, m10, m11]
    this._angle = 0;                 // degrees
    this._aspect = null;             // null | 'original' | number
    this._rect = { cx: 0, cy: 0, w: 1, h: 1 };
    this._angleBase = null;
    this._container = null; this._canvas = null; this._ctx = null; this._drawable = null;
    this._ro = null; this._raf = 0; this._angleTimer = 0; this._angleActive = false;
    this._pts = new Map(); this._g = null;
    this._onDown = this._onDown.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onTouch = (e) => { if (e.cancelable) e.preventDefault(); };
    this._draw = this._draw.bind(this);
  }

  // ------------------------------------------------------------------ public API

  open(containerEl, drawable, imgW, imgH) {
    this.close();
    this._W = Math.max(1, Math.round(imgW) || 1);
    this._H = Math.max(1, Math.round(imgH) || 1);
    this._drawable = drawable || null;
    this._o = [1, 0, 0, 1]; this._angle = 0; this._aspect = null; this._angleBase = null;
    this._rect = { cx: 0, cy: 0, w: this._W, h: this._H };

    if (containerEl && typeof document !== 'undefined') {
      this._container = containerEl;
      const cv = document.createElement('canvas');
      cv.className = 'cr-canvas';
      Object.assign(cv.style, {
        position: 'absolute', left: '0', top: '0', width: '100%', height: '100%',
        display: 'block', touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none',
        webkitTouchCallout: 'none', webkitTapHighlightColor: 'transparent', cursor: 'default',
      });
      containerEl.appendChild(cv);
      this._canvas = cv;
      this._ctx = cv.getContext('2d');
      cv.addEventListener('pointerdown', this._onDown);
      cv.addEventListener('pointermove', this._onMove);
      cv.addEventListener('pointerup', this._onUp);
      cv.addEventListener('pointercancel', this._onUp);
      cv.addEventListener('touchstart', this._onTouch, { passive: false });
      cv.addEventListener('touchmove', this._onTouch, { passive: false });
      if (typeof ResizeObserver !== 'undefined') {
        this._ro = new ResizeObserver(() => this._invalidate());
        this._ro.observe(containerEl);
      }
      this._accent = '#f5b83d';
      try {
        const v = getComputedStyle(containerEl).getPropertyValue('--accent').trim();
        if (v) this._accent = v;
      } catch (_) { /* ignore */ }
    }
    this._changed();
  }

  setAspect(r) {
    if (r === 'original') this._aspect = 'original';
    else if (typeof r === 'number' && isFinite(r) && r > 0) this._aspect = r;
    else this._aspect = null;
    this._angleBase = null;
    this._fitAspect();
    this._changed();
  }

  setAngle(deg) {
    deg = Number(deg) || 0;
    deg = Math.max(-45, Math.min(45, deg));
    if (Math.abs(deg) < 1e-9) deg = 0;
    if (!this._angleBase) this._angleBase = { ...this._rect };
    this._angle = deg;
    // Always derive from the rect at the start of the angle gesture so that sliding back restores it.
    this._rect = this._fitRect(this._angleBase);
    this._angleActive = true;
    if (typeof clearTimeout !== 'undefined') {
      clearTimeout(this._angleTimer);
      if (this._canvas) this._angleTimer = setTimeout(() => { this._angleActive = false; this._invalidate(); }, 700);
    }
    this._changed();
  }

  rotate90(dir) {
    const R = dir < 0 ? [0, 1, -1, 0] : [0, -1, 1, 0];
    this._o = mul2(R, this._o);
    const r = this._rect;
    this._rect = { cx: R[0] * r.cx + R[1] * r.cy, cy: R[2] * r.cx + R[3] * r.cy, w: r.h, h: r.w };
    this._angleBase = null;
    if (this._aspect !== null) this._fitAspect();      // locked aspect: re-fit to the lock
    else this._rect = this._fitRect(this._rect);
    this._changed();
  }

  flip(axis) {
    const v = axis === 'v';
    this._o = mul2(v ? [1, 0, 0, -1] : [-1, 0, 0, 1], this._o);
    if (v) this._rect.cy = -this._rect.cy; else this._rect.cx = -this._rect.cx;
    this._angle = this._angle === 0 ? 0 : -this._angle;   // mirror of a rotation is the opposite rotation
    this._angleBase = null;
    this._rect = this._fitRect(this._rect);
    this._changed();
  }

  reset() {
    this._o = [1, 0, 0, 1]; this._angle = 0; this._aspect = null; this._angleBase = null;
    this._rect = { cx: 0, cy: 0, w: this._W, h: this._H };
    this._changed();
  }

  isIdentity() {
    const o = this._o;
    if (o[0] !== 1 || o[1] !== 0 || o[2] !== 0 || o[3] !== 1 || this._angle !== 0) return false;
    const q = this._resultRect();
    return q.W === this._W && q.H === this._H;
  }

  getTransform() {
    const q = this._resultRect();
    const th = this._angle * DEG;
    let c = Math.cos(th), s = Math.sin(th);
    if (this._angle === 0) { c = 1; s = 0; }
    const L = mul2([c, -s, s, c], this._o);
    const hx = this._W / 2, hy = this._H / 2;
    // p' = L·(p − centre) − (left, top)   (left/top in the centred view frame)
    let e = -(L[0] * hx + L[1] * hy) - q.left;
    let f = -(L[2] * hx + L[3] * hy) - q.top;
    let m = [L[0], L[2], L[1], L[3], e, f];
    if (this._angle === 0) m = m.map(nearInt).map((v) => (Object.is(v, -0) ? 0 : v));
    return { matrix: m, width: q.W, height: q.H, srcWidth: this._W, srcHeight: this._H, angle: this._angle };
  }

  close() {
    if (typeof cancelAnimationFrame !== 'undefined' && this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    if (typeof clearTimeout !== 'undefined') clearTimeout(this._angleTimer);
    this._angleActive = false;
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    const cv = this._canvas;
    if (cv) {
      cv.removeEventListener('pointerdown', this._onDown);
      cv.removeEventListener('pointermove', this._onMove);
      cv.removeEventListener('pointerup', this._onUp);
      cv.removeEventListener('pointercancel', this._onUp);
      cv.removeEventListener('touchstart', this._onTouch);
      cv.removeEventListener('touchmove', this._onTouch);
      if (cv.parentNode) cv.parentNode.removeChild(cv);
    }
    this._canvas = null; this._ctx = null; this._container = null; this._drawable = null;
    this._pts.clear(); this._g = null;
  }

  // ---- extras (not part of the required contract, handy for hosts/tests)

  /** Crop rect in the displayed (oriented + straightened) frame, px, origin at the oriented image's top-left. */
  getRect() {
    const { ow, oh } = this._osize();
    const q = this._resultRect();
    return { x: q.left + ow / 2, y: q.top + oh / 2, width: q.W, height: q.H };
  }

  /** Set the crop rect in the same frame as getRect(). It is shrunk/shifted to stay inside the image. */
  setRect(x, y, w, h) {
    const { ow, oh } = this._osize();
    const min = this._minSide();
    w = Math.max(min, +w || 0); h = Math.max(min, +h || 0);
    this._angleBase = null;
    this._rect = this._fitRect({ cx: x + w / 2 - ow / 2, cy: y + h / 2 - oh / 2, w, h });
    this._changed();
  }

  // ------------------------------------------------------------------ geometry

  _osize() {
    const o = this._o;
    return { ow: Math.abs(o[0]) * this._W + Math.abs(o[1]) * this._H, oh: Math.abs(o[2]) * this._W + Math.abs(o[3]) * this._H };
  }

  _minSide() {
    return Math.max(1, MIN_FRAC * Math.min(this._W, this._H));
  }

  _aspectValue() {
    if (this._aspect === null) return null;
    if (this._aspect === 'original') { const { ow, oh } = this._osize(); return ow / oh; }
    return this._aspect;
  }

  _trig() {
    const th = this._angle * DEG;
    return { c: Math.cos(th), s: Math.sin(th) };
  }

  // Half extents of the rect's bounding box in the (un-straightened) oriented image frame.
  _ext(w, h) {
    const { c, s } = this._trig();
    const ac = Math.abs(c), as = Math.abs(s);
    return { hx: (w * ac + h * as) / 2, hy: (w * as + h * ac) / 2 };
  }

  _valid(r) {
    const { ow, oh } = this._osize();
    const { c, s } = this._trig();
    const { hx, hy } = this._ext(r.w, r.h);
    const px = c * r.cx + s * r.cy, py = -s * r.cx + c * r.cy;   // centre rotated by −angle
    return Math.abs(px) + hx <= ow / 2 + EPS && Math.abs(py) + hy <= oh / 2 + EPS;
  }

  _clampCentre(r) {
    const { ow, oh } = this._osize();
    const { c, s } = this._trig();
    const { hx, hy } = this._ext(r.w, r.h);
    const mx = Math.max(0, ow / 2 - hx), my = Math.max(0, oh / 2 - hy);
    let px = c * r.cx + s * r.cy, py = -s * r.cx + c * r.cy;
    px = Math.max(-mx, Math.min(mx, px)); py = Math.max(-my, Math.min(my, py));
    return { cx: c * px - s * py, cy: s * px + c * py, w: r.w, h: r.h };
  }

  // Shrink (keeping aspect) + shift so the rect lies inside the rotated image.
  _fitRect(r) {
    const { ow, oh } = this._osize();
    const { hx, hy } = this._ext(r.w, r.h);
    const k = Math.min(1, (ow / 2) / hx, (oh / 2) / hy);
    return this._clampCentre({ cx: r.cx, cy: r.cy, w: r.w * k, h: r.h * k });
  }

  // Largest centred rect of the locked aspect.
  _fitAspect() {
    const R = this._aspectValue();
    if (R === null) { this._rect = this._fitRect(this._rect); return; }
    const { ow, oh } = this._osize();
    const { c, s } = this._trig();
    const ac = Math.abs(c), as = Math.abs(s);
    const h = Math.min(ow / (R * ac + as), oh / (R * as + ac));
    this._rect = { cx: 0, cy: 0, w: h * R, h };
  }

  // Furthest valid rect on the straight line from a valid rect `a` towards candidate `b`.
  _limit(a, b) {
    if (this._valid(b)) return b;
    const A = toLTRB(a), B = toLTRB(b);
    const at = (t) => fromLTRB({ l: lerp(A.l, B.l, t), t: lerp(A.t, B.t, t), r: lerp(A.r, B.r, t), b: lerp(A.b, B.b, t) });
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (this._valid(at(mid))) lo = mid; else hi = mid;
    }
    return lo === 0 ? a : at(lo);
  }

  _resize(start, handle, dx, dy) {
    const S = toLTRB(start);
    const min = this._minSide();
    const R = this._aspectValue();
    const W = handle.includes('w'), E = handle.includes('e'), N = handle.includes('n'), So = handle.includes('s');

    if (R === null) {
      const q1 = { ...S };
      if (W) q1.l = Math.min(S.l + dx, S.r - min);
      if (E) q1.r = Math.max(S.r + dx, S.l + min);
      const r1 = toLTRB(this._limit(start, fromLTRB(q1)));
      const q2 = { ...r1 };
      if (N) q2.t = Math.min(S.t + dy, S.b - min);
      if (So) q2.b = Math.max(S.b + dy, S.t + min);
      return this._limit(fromLTRB(r1), fromLTRB(q2));
    }

    const minW = Math.max(min, min * R), minH = minW / R;
    let q;
    if ((W || E) && (N || So)) {
      const sx = E ? 1 : -1, sy = So ? 1 : -1;
      const ax = E ? S.l : S.r, ay = So ? S.t : S.b;
      const rawW = start.w + sx * dx, rawH = start.h + sy * dy;
      const w = Math.max(rawW, rawH * R, minW), h = w / R;
      q = { l: Math.min(ax, ax + sx * w), r: Math.max(ax, ax + sx * w), t: Math.min(ay, ay + sy * h), b: Math.max(ay, ay + sy * h) };
    } else if (W || E) {
      const w = Math.max(start.w + (E ? dx : -dx), minW), h = w / R;
      q = { l: E ? S.l : S.r - w, r: E ? S.l + w : S.r, t: start.cy - h / 2, b: start.cy + h / 2 };
    } else {
      const h = Math.max(start.h + (So ? dy : -dy), minH), w = h * R;
      q = { t: So ? S.t : S.b - h, b: So ? S.t + h : S.b, l: start.cx - w / 2, r: start.cx + w / 2 };
    }
    return this._limit(start, fromLTRB(q));
  }

  // Integer result size + top-left (centred view frame) actually used for output.
  _resultRect() {
    const { ow, oh } = this._osize();
    const r = this._rect;
    if (this._angle === 0) {
      const W = Math.max(1, Math.min(ow, Math.round(r.w)));
      const H = Math.max(1, Math.min(oh, Math.round(r.h)));
      const x = Math.max(0, Math.min(ow - W, Math.round(r.cx - r.w / 2 + ow / 2)));
      const y = Math.max(0, Math.min(oh - H, Math.round(r.cy - r.h / 2 + oh / 2)));
      return { left: x - ow / 2, top: y - oh / 2, W, H };
    }
    // Rotated: floor so the integer rect never pokes outside the valid area.
    const W = Math.max(1, Math.floor(r.w + 1e-6)), H = Math.max(1, Math.floor(r.h + 1e-6));
    return { left: r.cx - W / 2, top: r.cy - H / 2, W, H };
  }

  _changed() {
    this._invalidate();
    if (this._onChange) {
      const q = this._resultRect();
      try { this._onChange({ width: q.W, height: q.H, angle: this._angle, aspect: this._aspect }); }
      catch (err) { if (typeof console !== 'undefined') console.error(err); }
    }
  }

  // ------------------------------------------------------------------ view

  _view() {
    const cv = this._canvas;
    const cw = cv.clientWidth || 1, ch = cv.clientHeight || 1;
    const { ow, oh } = this._osize();
    const pad = Math.min(PAD, cw / 6, ch / 6);
    const s = Math.max(1e-6, Math.min((cw - 2 * pad) / ow, (ch - 2 * pad) / oh));
    return { cw, ch, s, ox: cw / 2, oy: ch / 2 };
  }

  _screenRect(v) {
    const r = this._rect;
    return { x0: v.ox + (r.cx - r.w / 2) * v.s, y0: v.oy + (r.cy - r.h / 2) * v.s, x1: v.ox + (r.cx + r.w / 2) * v.s, y1: v.oy + (r.cy + r.h / 2) * v.s };
  }

  _invalidate() {
    if (!this._canvas || this._raf) return;
    this._raf = requestAnimationFrame(this._draw);
  }

  _draw() {
    this._raf = 0;
    const cv = this._canvas, ctx = this._ctx;
    if (!cv || !ctx) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const v = this._view();
    const pw = Math.max(1, Math.round(v.cw * dpr)), ph = Math.max(1, Math.round(v.ch * dpr));
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, v.cw, v.ch);

    // image
    const o = this._o, s = v.s;
    if (this._drawable) {
      ctx.save();
      ctx.translate(v.ox, v.oy);
      ctx.rotate(this._angle * DEG);
      ctx.transform(o[0] * s, o[2] * s, o[1] * s, o[3] * s, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      try { ctx.drawImage(this._drawable, -this._W / 2, -this._H / 2, this._W, this._H); } catch (_) { /* detached bitmap */ }
      ctx.restore();
    }

    const q = this._screenRect(v);
    const x = q.x0, y = q.y0, w = q.x1 - q.x0, h = q.y1 - q.y0;
    const active = !!this._g;

    // dim outside
    ctx.fillStyle = active ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.rect(0, 0, v.cw, v.ch);
    ctx.rect(x, y, w, h);
    ctx.fill('evenodd');

    // grid
    const lines = (n, style) => {
      ctx.strokeStyle = style; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < n; i++) {
        const gx = Math.round(x + (w * i) / n) + 0.5, gy = Math.round(y + (h * i) / n) + 0.5;
        ctx.moveTo(gx, y); ctx.lineTo(gx, y + h);
        ctx.moveTo(x, gy); ctx.lineTo(x + w, gy);
      }
      ctx.stroke();
    };
    if (this._angleActive) { lines(9, 'rgba(255,255,255,0.28)'); lines(3, 'rgba(255,255,255,0.6)'); }
    else if (active) lines(3, 'rgba(255,255,255,0.6)');

    // border
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1);

    // handles
    const T = 3, CL = Math.max(6, Math.min(20, w / 3, h / 3)), EL = Math.min(24, w / 4, h / 4);
    ctx.fillStyle = this._accent || '#f5b83d';
    const x1 = x + w, y1 = y + h, mx = x + w / 2, my = y + h / 2;
    // corners (L shapes, sitting just outside the border)
    ctx.fillRect(x - T, y - T, CL + T, T); ctx.fillRect(x - T, y - T, T, CL + T);
    ctx.fillRect(x1 - CL, y - T, CL + T, T); ctx.fillRect(x1, y - T, T, CL + T);
    ctx.fillRect(x - T, y1, CL + T, T); ctx.fillRect(x - T, y1 - CL, T, CL + T);
    ctx.fillRect(x1 - CL, y1, CL + T, T); ctx.fillRect(x1, y1 - CL, T, CL + T);
    // edges
    if (EL >= 6) {
      ctx.fillRect(mx - EL / 2, y - T, EL, T); ctx.fillRect(mx - EL / 2, y1, EL, T);
      ctx.fillRect(x - T, my - EL / 2, T, EL); ctx.fillRect(x1, my - EL / 2, T, EL);
    }
  }

  // ------------------------------------------------------------------ pointer handling

  _pos(e) {
    const b = this._canvas.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }

  _hit(px, py) {
    const q = this._screenRect(this._view());
    const w = q.x1 - q.x0, h = q.y1 - q.y0;
    if (px < q.x0 - HIT_OUT || px > q.x1 + HIT_OUT || py < q.y0 - HIT_OUT || py > q.y1 + HIT_OUT) return null;
    const ix = Math.min(HIT_IN, w / 3), iy = Math.min(HIT_IN, h / 3);
    const L = px <= q.x0 + ix, Rr = px >= q.x1 - ix, T = py <= q.y0 + iy, B = py >= q.y1 - iy;
    if (T && L) return 'nw'; if (T && Rr) return 'ne'; if (B && L) return 'sw'; if (B && Rr) return 'se';
    if (T) return 'n'; if (B) return 's'; if (L) return 'w'; if (Rr) return 'e';
    return 'move';
  }

  _onDown(e) {
    if (!this._canvas) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.cancelable) e.preventDefault();
    try { this._canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const p = this._pos(e);
    this._pts.set(e.pointerId, p);
    this._angleBase = null;
    if (this._pts.size === 1) {
      const handle = this._hit(p.x, p.y);
      this._g = handle ? { type: 'drag', handle, id: e.pointerId, sx: p.x, sy: p.y, start: { ...this._rect } } : null;
    } else if (this._pts.size === 2) {
      const [a, b] = [...this._pts.values()];
      const d0 = Math.hypot(a.x - b.x, a.y - b.y);
      this._g = d0 > 4 ? { type: 'pinch', d0, start: { ...this._rect } } : null;
    } else {
      this._g = null;
    }
    this._invalidate();
  }

  _onMove(e) {
    if (!this._canvas || !this._pts.has(e.pointerId)) {
      if (this._canvas && e.pointerType === 'mouse') this._hoverCursor(e);
      return;
    }
    const p = this._pos(e);
    this._pts.set(e.pointerId, p);
    const g = this._g;
    if (!g) return;
    if (e.cancelable) e.preventDefault();
    const s = this._view().s;
    if (g.type === 'drag') {
      if (e.pointerId !== g.id) return;
      const dx = (p.x - g.sx) / s, dy = (p.y - g.sy) / s;
      if (g.handle === 'move') this._rect = this._clampCentre({ ...g.start, cx: g.start.cx + dx, cy: g.start.cy + dy });
      else this._rect = this._resize(g.start, g.handle, dx, dy);
    } else if (g.type === 'pinch') {
      if (this._pts.size < 2) return;
      const [a, b] = [...this._pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const min = this._minSide();
      const k = Math.max(d / g.d0, min / g.start.w, min / g.start.h);
      this._rect = this._limit(g.start, { cx: g.start.cx, cy: g.start.cy, w: g.start.w * k, h: g.start.h * k });
    }
    this._changed();
  }

  _onUp(e) {
    if (!this._canvas) return;
    if (!this._pts.has(e.pointerId)) return;
    this._pts.delete(e.pointerId);
    try { this._canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const g = this._g;
    if (g && (g.type === 'pinch' || g.id === e.pointerId)) this._g = null;
    this._invalidate();
  }

  _hoverCursor(e) {
    const p = this._pos(e);
    const h = this._hit(p.x, p.y);
    const map = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', move: 'move' };
    this._canvas.style.cursor = h ? map[h] : 'default';
  }
}

/**
 * Draw `source` (canvas/ImageBitmap sized originalSize × scale) through transform `t`
 * (from CropTool#getTransform) into a new canvas of round(t.width*scale) × round(t.height*scale).
 */
export function bakeTransform(source, t, scale = 1) {
  const w = Math.max(1, Math.round(t.width * scale));
  const h = Math.max(1, Math.round(t.height * scale));
  let canvas;
  if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
  } else {
    canvas = new OffscreenCanvas(w, h);
  }
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const [a, b, c, d, e, f] = t.matrix;
  // kx/ky absorb the rounding of the output size so the result rect fills the canvas exactly.
  const kx = w / (t.width * scale), ky = h / (t.height * scale);
  ctx.setTransform(a * kx, b * ky, c * kx, d * ky, e * scale * kx, f * scale * ky);
  if (t.srcWidth && t.srcHeight) ctx.drawImage(source, 0, 0, t.srcWidth * scale, t.srcHeight * scale);
  else ctx.drawImage(source, 0, 0);
  return canvas;
}
