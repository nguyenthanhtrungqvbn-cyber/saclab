// collage.js — "Ghép ảnh" (photo collage) for Sắc Lab.
// Vanilla ES module, no dependencies. Every frame, shape and decoration is drawn procedurally.
//
// Model
//   A layout is built in a "design space" whose long side is REF (1000) units and whose aspect is the
//   collage aspect. build(W, H, o) returns { cells, back?, front?, layered?, decorate? }.
//   A cell is { cx, cy, rot, w, h, clips:[Path2D], hit?:Path2D, under?, over? }: the clip paths and
//   the photo box (w × h, centred on the origin) are in the cell's local frame (translate(cx,cy)
//   then rotate(rot)). The photo is cover-fitted into the photo box, then zoomed (1–4×) and panned
//   (panX/panY ∈ [-1, 1] of the available overflow), so it can never reveal an empty edge.
//   The editor and render() call the same paint() with a different scale k (device px per unit).

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const REF = 1000;
const MAX_PIXELS = 16_700_000;
const LONG_PRESS_MS = 450;
const TAP_SLOP = 8;              // CSS px
const PAD = 12;                  // CSS px around the fitted collage
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const DEFAULT_BACKGROUND = { type: 'color', color: '#ffffff' };

export const LAYOUT_GROUPS = [
  { id: 'hot', name: 'Nổi bật' },
  { id: 'grid', name: 'Lưới' },
  { id: 'shape', name: 'Hình dạng' },
  { id: 'fun', name: 'Vui nhộn' },
];

export const BACKGROUND_PATTERNS = [
  { id: 'dots', name: 'Chấm bi', color: '#fdf6ec', color2: '#f0b7a4' },
  { id: 'grid', name: 'Ô kẻ', color: '#fbfaf7', color2: '#bcd3ea' },
  { id: 'stripes', name: 'Sọc', color: '#fff7f0', color2: '#f6cfd4' },
  { id: 'hearts', name: 'Trái tim', color: '#fff3f5', color2: '#f08aa0' },
  { id: 'stars', name: 'Ngôi sao', color: '#1d2240', color2: '#ffd76a' },
  { id: 'paper', name: 'Giấy', color: '#f3ece0', color2: '#8a7356' },
  { id: 'tet', name: 'Tết', color: '#b3121b', color2: '#e9b949' },
  { id: 'noel', name: 'Noel', color: '#1d5236', color2: '#b3202a' },
];

const TET_BG = { type: 'pattern', id: 'tet', color: '#b3121b', color2: '#e9b949' };
const NOEL_BG = { type: 'pattern', id: 'noel', color: '#1d5236', color2: '#b3202a' };

// ───────────────────────────── helpers ─────────────────────────────

function mkCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}

function rng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function polyArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }
  return a / 2;
}

// Offset every edge of a convex polygon inwards by d and intersect consecutive offset lines.
function insetPoly(p, d) {
  if (!(d > 0)) return p.map((q) => q.slice());
  const n = p.length, sg = polyArea(p) > 0 ? 1 : -1, L = [];
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    const nx = -sg * dy / len, ny = sg * dx / len;
    L.push({ px: a[0] + nx * d, py: a[1] + ny * d, dx, dy });
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const l1 = L[(i - 1 + n) % n], l2 = L[i], cr = l1.dx * l2.dy - l1.dy * l2.dx;
    if (Math.abs(cr) < 1e-9) { out.push([l2.px, l2.py]); continue; }
    const t = ((l2.px - l1.px) * l2.dy - (l2.py - l1.py) * l2.dx) / cr;
    out.push([l1.px + t * l1.dx, l1.py + t * l1.dy]);
  }
  return out;
}

// Clip a convex polygon to xmin ≤ x ≤ xmax (Sutherland–Hodgman, two planes).
function clipPolyX(p, xmin, xmax) {
  const plane = (pts, keep, ix) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], ka = keep(a), kb = keep(b);
      if (ka) out.push(a);
      if (ka !== kb) { const t = (ix - a[0]) / (b[0] - a[0]); out.push([ix, a[1] + t * (b[1] - a[1])]); }
    }
    return out;
  };
  return plane(plane(p, (q) => q[0] >= xmin, xmin), (q) => q[0] <= xmax, xmax);
}

function roundPoly(path, pts, r) {
  const n = pts.length;
  if (!(r > 0.3)) {
    path.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < n; i++) path.lineTo(pts[i][0], pts[i][1]);
    path.closePath(); return path;
  }
  path.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
  for (let i = 0; i < n; i++) {
    const pv = pts[(i - 1 + n) % n], c = pts[i], nx = pts[(i + 1) % n];
    const v1x = pv[0] - c[0], v1y = pv[1] - c[1], v2x = nx[0] - c[0], v2y = nx[1] - c[1];
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    const ang = Math.acos(clamp((v1x * v2x + v1y * v2y) / (l1 * l2 || 1), -1, 1));
    const rr = Math.min(r, Math.min(l1, l2) / 2 * Math.tan(ang / 2));
    path.arcTo(c[0], c[1], nx[0], nx[1], Math.max(0, rr));
  }
  path.closePath();
  return path;
}

function bboxOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1 };
}
const rectPts = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const polyPath = (pts, ox, oy, r = 0) => roundPoly(new Path2D(), pts.map(([x, y]) => [x - ox, y - oy]), r);

function polyCell(pts, r = 0) {
  const b = bboxOf(pts), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  return { cx, cy, rot: 0, w: b.x1 - b.x0, h: b.y1 - b.y0, clips: [polyPath(pts, cx, cy, r)] };
}
function circleCell(x, y, r) {
  r = Math.max(0.5, r);
  const p = new Path2D(); p.arc(0, 0, r, 0, TAU);
  return { cx: x, cy: y, rot: 0, w: 2 * r, h: 2 * r, clips: [p] };
}
// Intersection of a shape (polygon points or circle) with an axis-aligned rect.
function interCell(shape, rx, ry, rw, rh) {
  const sb = shape.circle
    ? { x0: shape.x - shape.r, y0: shape.y - shape.r, x1: shape.x + shape.r, y1: shape.y + shape.r }
    : bboxOf(shape.pts);
  const x0 = Math.max(rx, sb.x0), y0 = Math.max(ry, sb.y0), x1 = Math.min(rx + rw, sb.x1), y1 = Math.min(ry + rh, sb.y1);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let sp;
  if (shape.circle) { sp = new Path2D(); sp.arc(shape.x - cx, shape.y - cy, shape.r, 0, TAU); }
  else sp = polyPath(shape.pts, cx, cy);
  const rp = new Path2D(); rp.rect(rx - cx, ry - cy, rw, rh);
  return { cx, cy, rot: 0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0), clips: [sp, rp] };
}

function makeHeart(N) {
  const raw = [];
  for (let i = 0; i < N; i++) {
    const t = i / N * TAU;
    raw.push([16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]);
  }
  const b = bboxOf(raw), w = b.x1 - b.x0, h = b.y1 - b.y0;
  return { pts: raw.map(([x, y]) => [(x - b.x0) / w, (y - b.y0) / h]), aspect: w / h };
}
const HEART = makeHeart(240);
const HEART_S = makeHeart(40);
function heartPts(cx, cy, wd, H = HEART) {
  const ht = wd / H.aspect;
  return H.pts.map(([u, v]) => [cx - wd / 2 + u * wd, cy - ht / 2 + v * ht]);
}
function starPts(cx, cy, R, ri, n = 5, a0 = -Math.PI / 2) {
  const pts = [];
  for (let i = 0; i < 2 * n; i++) { const a = a0 + i * Math.PI / n, r = i % 2 ? ri : R; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return pts;
}
function hexPts(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 6; i++) { const a = (-90 + 60 * i) * DEG; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return pts;
}
function fillPts(ctx, pts) {
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath(); ctx.fill();
}
function rrect(path, x, y, w, h, r) { return roundPoly(path, rectPts(x, y, w, h), r); }

// ───────────────────────────── backgrounds ─────────────────────────────

function drawBackground(ctx, W, H, bg) {
  bg = bg || DEFAULT_BACKGROUND;
  ctx.save();
  if (bg.type === 'gradient') {
    const cs = (bg.colors && bg.colors.length ? bg.colors : ['#ffd1dc', '#c8e7ff']);
    const g = ctx.createLinearGradient(0, 0, W, H);
    cs.forEach((c, i) => g.addColorStop(cs.length === 1 ? 0 : i / (cs.length - 1), c));
    ctx.fillStyle = g; ctx.fillRect(-2, -2, W + 4, H + 4);
  } else if (bg.type === 'pattern') {
    const def = BACKGROUND_PATTERNS.find((p) => p.id === bg.id) || BACKGROUND_PATTERNS[0];
    const c1 = bg.color || def.color, c2 = bg.color2 || def.color2;
    ctx.fillStyle = c1; ctx.fillRect(-2, -2, W + 4, H + 4);
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    drawPattern(ctx, W, H, def.id, c1, c2);
  } else {
    ctx.fillStyle = bg.color || '#ffffff'; ctx.fillRect(-2, -2, W + 4, H + 4);
  }
  ctx.restore();
}

function drawPattern(ctx, W, H, id, c1, c2) {
  ctx.fillStyle = c2; ctx.strokeStyle = c2;
  if (id === 'dots') {
    const s = 34;
    for (let y = s / 2, r = 0; y < H + s; y += s * 0.87, r++)
      for (let x = (r % 2 ? s / 2 : 0); x < W + s; x += s) { ctx.beginPath(); ctx.arc(x, y, 4.5, 0, TAU); ctx.fill(); }
  } else if (id === 'grid') {
    ctx.globalAlpha = 0.75; ctx.lineWidth = 1.6; const s = 40;
    ctx.beginPath();
    for (let x = s / 2; x < W; x += s) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = s / 2; y < H; y += s) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.globalAlpha = 0.35; ctx.lineWidth = 0.8; ctx.beginPath();
    for (let x = s; x < W; x += s) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = s; y < H; y += s) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
  } else if (id === 'stripes') {
    for (let t = -H; t < W + H; t += 40) fillPts(ctx, [[t, 0], [t + 16, 0], [t + 16 + H, H], [t + H, H]]);
  } else if (id === 'hearts') {
    const s = 64;
    for (let y = s / 2, r = 0; y < H + s; y += s * 0.8, r++)
      for (let x = (r % 2 ? s / 2 : 0); x < W + s; x += s) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(((r + Math.round(x / s)) % 2 ? -14 : 12) * DEG);
        fillPts(ctx, heartPts(0, 0, 17, HEART_S)); ctx.restore();
      }
  } else if (id === 'stars') {
    const R = rng(77), s = 70;
    for (let y = s / 2, r = 0; y < H + s; y += s * 0.8, r++)
      for (let x = (r % 2 ? s / 2 : 0); x < W + s; x += s) {
        const sz = 5 + R() * 6; ctx.globalAlpha = 0.6 + R() * 0.4;
        fillPts(ctx, starPts(x + (R() - 0.5) * 20, y + (R() - 0.5) * 20, sz, sz * 0.45, 5, -Math.PI / 2 + R()));
        ctx.beginPath(); ctx.arc(x + s * 0.4, y + s * 0.3, 1.4, 0, TAU); ctx.fill();
      }
  } else if (id === 'paper') {
    const R = rng(1234), n = Math.round(W * H / 700);
    for (let i = 0; i < n; i++) {
      ctx.globalAlpha = 0.04 + R() * 0.09; ctx.beginPath(); ctx.arc(R() * W, R() * H, 0.4 + R() * 1.1, 0, TAU); ctx.fill();
    }
    ctx.lineWidth = 0.7;
    for (let i = 0; i < W * H / 9000; i++) {
      const x = R() * W, y = R() * H, a = R() * TAU, l = 8 + R() * 22;
      ctx.globalAlpha = 0.05 + R() * 0.06; ctx.beginPath(); ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a + 0.6) * l / 2, y + Math.sin(a + 0.6) * l / 2, x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.6);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(90,60,20,0.13)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else if (id === 'tet') {
    const g = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.hypot(W, H) * 0.62);
    g.addColorStop(0, 'rgba(255,90,60,0.35)'); g.addColorStop(1, 'rgba(60,0,0,0.35)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = c2; ctx.strokeStyle = c2;
    const s = 84;
    for (let y = 0, r = 0; y < H + s; y += s / 2, r++)
      for (let x = (r % 2 ? s / 2 : 0); x < W + s; x += s) {
        // coin with a square hole + four-petal knot: a simple original lattice
        ctx.globalAlpha = 0.22; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 13, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.rect(x - 4, y - 4, 8, 8); ctx.stroke();
        ctx.globalAlpha = 0.14;
        for (let q = 0; q < 4; q++) {
          const a = q * Math.PI / 2 + Math.PI / 4;
          ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * 28, y + Math.sin(a) * 28, 9, 4, a, 0, TAU); ctx.fill();
        }
      }
    ctx.globalAlpha = 1;
  } else if (id === 'noel') {
    const s = 120;
    ctx.globalAlpha = 0.42;
    for (let x = 0; x < W + s; x += s) ctx.fillRect(x, 0, 34, H);
    for (let y = 0; y < H + s; y += s) ctx.fillRect(0, y, W, 34);
    ctx.globalAlpha = 0.16; ctx.fillStyle = '#000';
    for (let x = 60; x < W + s; x += s) ctx.fillRect(x, 0, 14, H);
    for (let y = 60; y < H + s; y += s) ctx.fillRect(0, y, W, 14);
    ctx.globalAlpha = 0.35; ctx.fillStyle = '#f1e6c8';
    for (let x = 17; x < W + s; x += s) ctx.fillRect(x - 1, 0, 2, H);
    for (let y = 17; y < H + s; y += s) ctx.fillRect(0, y - 1, W, 2);
    ctx.globalAlpha = 1;
    drawSnow(ctx, W, H, 31, 0.55, 1);
  }
  ctx.globalAlpha = 1;
}

// ───────────────────────────── decorations ─────────────────────────────

function drawSnow(ctx, W, H, seed, density = 1, scale = 1) {
  const R = rng(seed), n = Math.round(W * H / 2600 * density);
  ctx.save(); ctx.fillStyle = '#ffffff';
  for (let i = 0; i < n; i++) {
    const r = (0.8 + R() ** 3 * 3.6) * scale;
    ctx.globalAlpha = 0.35 + R() * 0.55;
    ctx.beginPath(); ctx.arc(R() * W, R() * H, r, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

function snowflake(ctx, x, y, r, alpha = 0.9) {
  ctx.save(); ctx.translate(x, y); ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(0.8, r * 0.09); ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3, c = Math.cos(a), s = Math.sin(a);
    ctx.moveTo(0, 0); ctx.lineTo(c * r, s * r);
    for (const f of [0.45, 0.7]) {
      const bx = c * r * f, by = s * r * f, l = r * (f === 0.45 ? 0.3 : 0.22);
      for (const d of [-1, 1]) {
        const b = a + d * 0.75; ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(b) * l, by + Math.sin(b) * l);
      }
    }
  }
  ctx.stroke(); ctx.restore();
}

function goldGradient(ctx, y0, y1) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#fff6c2'); g.addColorStop(0.45, '#f2c75a'); g.addColorStop(0.55, '#d9a23a'); g.addColorStop(1, '#a8741f');
  return g;
}

const SERIF_VN = '"Times New Roman", "Noto Serif", "Tinos", Times, serif';
const SCRIPT_EN = '"Snell Roundhand", "Segoe Script", "Brush Script MT", "Apple Chancery", "Times New Roman", cursive';
const HAND = '"Bradley Hand", "Segoe Print", "Noteworthy", "Comic Sans MS", cursive';

// Gold lettering, fitted to maxW. style: 'serif' (Vietnamese-safe) | 'script'.
function goldText(ctx, text, x, y, size, maxW, k, { style = 'serif', outline = '#6e0b0b', glow = true } = {}) {
  ctx.save();
  const fam = style === 'script' ? SCRIPT_EN : SERIF_VN;
  const font = (s) => (style === 'script' ? `italic 700 ${s}px ${fam}` : `700 ${s}px ${fam}`);
  ctx.font = font(size);
  const w = ctx.measureText(text).width;
  if (w > maxW) { size *= maxW / w; ctx.font = font(size); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (glow) { ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = size * 0.18 * k; ctx.shadowOffsetY = size * 0.05 * k; }
  ctx.lineJoin = 'round';
  ctx.strokeStyle = outline; ctx.lineWidth = size * 0.12; ctx.strokeText(text, x, y);
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = goldGradient(ctx, y - size * 0.55, y + size * 0.5);
  ctx.fillText(text, x, y);
  ctx.restore();
  return size;
}

// Branch with 5-petal blossoms: kind 'mai' (yellow apricot) or 'dao' (pink peach).
function blossomBranch(ctx, x, y, ang, len, kind, seed, k) {
  const R = rng(seed);
  const flowers = [];
  const twig = (x0, y0, a, l, w, depth) => {
    const segs = 5; let px = x0, py = y0;
    ctx.lineCap = 'round';
    for (let i = 0; i < segs; i++) {
      a += (R() - 0.5) * 0.5;
      const nx = px + Math.cos(a) * l / segs, ny = py + Math.sin(a) * l / segs;
      ctx.strokeStyle = i % 2 ? '#4a2d1d' : '#563522';
      ctx.lineWidth = Math.max(0.8, w * (1 - i / segs * 0.7));
      ctx.beginPath(); ctx.moveTo(px, py);
      ctx.quadraticCurveTo((px + nx) / 2 + (R() - 0.5) * l * 0.05, (py + ny) / 2 + (R() - 0.5) * l * 0.05, nx, ny); ctx.stroke();
      if (depth < 2 && i > 0 && R() < 0.75) twig(nx, ny, a + (R() < 0.5 ? -1 : 1) * (0.5 + R() * 0.5), l * (0.35 + R() * 0.2), w * 0.5, depth + 1);
      if (i > 1 || depth > 0) if (R() < 0.8) flowers.push([nx + (R() - 0.5) * l * 0.06, ny + (R() - 0.5) * l * 0.06, R()]);
      px = nx; py = ny;
    }
    flowers.push([px, py, R()]);
  };
  ctx.save();
  twig(x, y, ang, len, len * 0.045, 0);
  const pet = kind === 'mai' ? ['#ffe04a', '#f6b81c'] : ['#ffd0dc', '#f28aa8'];
  const ctr = kind === 'mai' ? '#d8761a' : '#c23a68';
  for (const [fx, fy, r0] of flowers) {
    const r = len * (0.035 + r0 * 0.022);
    if (r0 < 0.18) { // bud
      ctx.fillStyle = pet[1]; ctx.beginPath(); ctx.ellipse(fx, fy, r * 0.45, r * 0.6, r0 * 9, 0, TAU); ctx.fill();
      continue;
    }
    ctx.save(); ctx.translate(fx, fy); ctx.rotate(r0 * TAU);
    ctx.shadowColor = 'rgba(60,0,0,0.25)'; ctx.shadowBlur = r * 0.4 * k;
    for (let p = 0; p < 5; p++) {
      ctx.rotate(TAU / 5);
      const g = ctx.createRadialGradient(0, -r * 0.2, 0, 0, -r * 0.5, r * 0.7);
      g.addColorStop(0, pet[0]); g.addColorStop(1, pet[1]);
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, -r * 0.52, r * 0.4, r * 0.52, 0, 0, TAU); ctx.fill();
    }
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = ctr; ctx.beginPath(); ctx.arc(0, 0, r * 0.2, 0, TAU); ctx.fill();
    ctx.fillStyle = kind === 'mai' ? '#8a3b0c' : '#fff0a8';
    for (let s = 0; s < 7; s++) { const a = s / 7 * TAU; ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.32, Math.sin(a) * r * 0.32, r * 0.055, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  ctx.restore();
}

// Pine garland along a quadratic curve, with ornaments.
function pineGarland(ctx, x0, y0, cx, cy, x1, y1, thick, seed, k, { balls = true } = {}) {
  const R = rng(seed);
  const pt = (t) => [(1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1];
  const len = Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy);
  const n = Math.round(len / thick * 14);
  ctx.save(); ctx.lineCap = 'round';
  const greens = ['#1e5a34', '#24703f', '#2f8a4c', '#174a2b', '#3a9a58'];
  for (let i = 0; i < n; i++) {
    const t = R(), [px, py] = pt(t), a = R() * TAU, l = thick * (0.35 + R() * 0.4);
    ctx.strokeStyle = greens[(R() * greens.length) | 0]; ctx.lineWidth = Math.max(0.6, thick * 0.07);
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); ctx.stroke();
  }
  if (balls) {
    const cols = ['#d11f2f', '#f2c14e', '#e8eef2', '#c4162a', '#e0a83a'];
    const nb = Math.max(3, Math.round(len / (thick * 2.2)));
    for (let i = 0; i < nb; i++) {
      const t = (i + 0.5) / nb + (R() - 0.5) * 0.04, [px, py] = pt(clamp(t, 0, 1));
      const r = thick * (0.22 + R() * 0.12), c = cols[i % cols.length];
      const g = ctx.createRadialGradient(px - r * 0.35, py - r * 0.35, r * 0.1, px, py, r);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, c); g.addColorStop(1, shade(c, -0.35));
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = r * 0.6 * k; ctx.shadowOffsetY = r * 0.15 * k;
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py + thick * 0.15, r, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => clamp(Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt), 0, 255);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function holly(ctx, x, y, s, rot, k) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = s * 0.15 * k;
  for (const d of [-1, 1]) {
    ctx.save(); ctx.rotate(d * 0.55); ctx.fillStyle = d < 0 ? '#1f6b3a' : '#2a8048';
    ctx.beginPath(); ctx.moveTo(0, 0);
    const L = s, B = s * 0.32;
    for (let i = 1; i <= 4; i++) ctx.lineTo(d * (L * i / 4), -B * (i % 2 ? 1 : 0.55) * Math.sin(Math.PI * i / 4.4) - B * 0.15);
    for (let i = 4; i >= 1; i--) ctx.lineTo(d * (L * (i - 0.5) / 4), B * (i % 2 ? 0.55 : 1) * Math.sin(Math.PI * (i - 0.5) / 4.4) + B * 0.05);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = s * 0.02; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(d * L * 0.9, 0); ctx.stroke();
    ctx.restore();
  }
  for (const [bx, by] of [[0, -s * 0.12], [-s * 0.13, s * 0.05], [s * 0.12, s * 0.06]]) {
    const g = ctx.createRadialGradient(bx - s * 0.03, by - s * 0.03, 0, bx, by, s * 0.11);
    g.addColorStop(0, '#ff7a7a'); g.addColorStop(1, '#a50f1c');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, s * 0.1, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

function goldStar(ctx, x, y, R, k) {
  ctx.save();
  ctx.shadowColor = 'rgba(255,220,120,0.9)'; ctx.shadowBlur = R * 0.8 * k;
  ctx.fillStyle = goldGradient(ctx, y - R, y + R);
  fillPts(ctx, starPts(x, y, R, R * 0.45));
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#9a6a16'; ctx.lineWidth = R * 0.06; ctx.lineJoin = 'round';
  ctx.beginPath(); starPts(x, y, R, R * 0.45).forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath(); ctx.stroke();
  ctx.restore();
}

function lights(ctx, pts, r, k) {
  const cols = ['#ffd75e', '#ff5d5d', '#7fd6ff', '#9dff8a', '#ffa7e0'];
  ctx.save();
  pts.forEach(([x, y], i) => {
    const c = cols[i % cols.length];
    ctx.shadowColor = c; ctx.shadowBlur = r * 2.2 * k;
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, TAU); ctx.fill();
  });
  ctx.restore();
}

function goldFrame(ctx, path, lw) {
  ctx.save();
  ctx.strokeStyle = '#7a4a0c'; ctx.lineWidth = lw * 1.7; ctx.stroke(path);
  ctx.strokeStyle = '#f0c75a'; ctx.lineWidth = lw; ctx.stroke(path);
  ctx.strokeStyle = 'rgba(255,248,200,0.8)'; ctx.lineWidth = lw * 0.25; ctx.stroke(path);
  ctx.restore();
}

function drawTape(ctx, x, y, rot, len, wid, color, k, stripes) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot * DEG);
  const p = new Path2D(), z = wid * 0.12, N = 6;
  p.moveTo(-len / 2, -wid / 2); p.lineTo(len / 2, -wid / 2);
  for (let i = 1; i <= N; i++) p.lineTo(len / 2 - (i % 2 ? z : 0), -wid / 2 + i * wid / N);
  p.lineTo(-len / 2, wid / 2);
  for (let i = 1; i <= N; i++) p.lineTo(-len / 2 + (i % 2 ? z : 0), wid / 2 - i * wid / N);
  p.closePath();
  ctx.shadowColor = 'rgba(0,0,0,0.18)'; ctx.shadowBlur = wid * 0.12 * k; ctx.shadowOffsetY = wid * 0.03 * k;
  ctx.globalAlpha = 0.8; ctx.fillStyle = color; ctx.fill(p);
  ctx.shadowColor = 'transparent'; ctx.clip(p);
  ctx.globalAlpha = 0.33; ctx.fillStyle = '#ffffff';
  if (stripes) for (let t = -len; t < len; t += wid * 0.5) fillPts(ctx, [[t, -wid / 2], [t + wid * 0.16, -wid / 2], [t + wid * 0.16 + wid * 0.5, wid / 2], [t + wid * 0.5, wid / 2]]);
  else for (let t = -len / 2 + wid * 0.25; t < len / 2; t += wid * 0.33) for (const yy of [-wid * 0.2, wid * 0.2]) { ctx.beginPath(); ctx.arc(t + (yy > 0 ? wid * 0.16 : 0), yy, wid * 0.07, 0, TAU); ctx.fill(); }
  ctx.restore();
}
const TAPE_COLORS = ['#f7a9ba', '#9fd3e6', '#ffd47a', '#b5e0a8', '#cdb8ef'];

// ───────────────────────────── layout builders ─────────────────────────────

function buildGrid(items, W, H, o) {
  const g = o.gap, bw = W - g, bh = H - g;
  return { cells: items.map((poly) => polyCell(insetPoly(poly.map(([x, y]) => [g / 2 + x * bw, g / 2 + y * bh]), g / 2), o.radius)) };
}

function sq(W, H, o) {
  const m = Math.min(W, H), mg = Math.max(o.gap, m * 0.05), S = m - 2 * mg;
  return { S, x0: (W - S) / 2, y0: (H - S) / 2 };
}

function buildMosaic(rows, W, H, o, round) {
  const { S } = sq(W, H, o), R = rows.length, C = rows[0].length, p = Math.min(S / C, S / R);
  const ox = W / 2 - p * C / 2, oy = H / 2 - p * R / 2, ins = o.gap * 0.22, cells = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (rows[r][c] !== 'X') continue;
    const x = ox + c * p, y = oy + r * p;
    cells.push(round ? circleCell(x + p / 2, y + p / 2, p / 2 - ins) : polyCell(insetPoly(rectPts(x, y, p, p), ins), o.rv * p * 0.45));
  }
  return { cells };
}

function heartShape(W, H, o, scale = 1) {
  const { S } = sq(W, H, o), wd = Math.min(S, S * HEART.aspect) * scale;
  return heartPts(W / 2, H / 2, wd);
}

function buildSplit(shape, W, H, o, xs, ys) {
  // xs / ys: split positions in absolute coords; cells = shape ∩ each sub-rect (with gaps)
  const b = shape.circle ? { x0: shape.x - shape.r, y0: shape.y - shape.r, x1: shape.x + shape.r, y1: shape.y + shape.r } : bboxOf(shape.pts);
  const X = [b.x0 - 1, ...xs, b.x1 + 1], Y = [b.y0 - 1, ...ys, b.y1 + 1], g = o.gap / 2, cells = [];
  for (let j = 0; j < Y.length - 1; j++) for (let i = 0; i < X.length - 1; i++) {
    const x0 = X[i] + (i ? g : 0), x1 = X[i + 1] - (i < X.length - 2 ? g : 0);
    const y0 = Y[j] + (j ? g : 0), y1 = Y[j + 1] - (j < Y.length - 2 ? g : 0);
    cells.push(interCell(shape, x0, y0, x1 - x0, y1 - y0));
  }
  return { cells };
}

function buildPuzzle(cols, rows, W, H, o) {
  const g = o.gap, x0 = g / 2, y0 = g / 2, cw = (W - g) / cols, ch = (H - g) / rows, u = Math.min(cw, ch);
  const xs = (i) => x0 + i * cw, ys = (j) => y0 + j * ch;
  const KNOB = [[-0.13, 0], [[-0.06, 0], [-0.03, 0.05], [-0.08, 0.1]], [[-0.15, 0.2], [-0.08, 0.27], [0, 0.27]],
    [[0.08, 0.27], [0.15, 0.2], [0.08, 0.1]], [[0.03, 0.05], [0.06, 0], [0.13, 0]]];
  const edge = (P0, P1, sign) => {
    const L = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]), dx = (P1[0] - P0[0]) / L, dy = (P1[1] - P0[1]) / L;
    const nx = -dy * sign, ny = dx * sign, mx = (P0[0] + P1[0]) / 2, my = (P0[1] + P1[1]) / 2;
    const map = ([a, s]) => [mx + dx * a * u + nx * s * u, my + dy * a * u + ny * s * u];
    const segs = [{ p: map(KNOB[0]) }];
    for (let i = 1; i < KNOB.length; i++) segs.push({ c1: map(KNOB[i][0]), c2: map(KNOB[i][1]), p: map(KNOB[i][2]) });
    segs.push({ p: P1 });
    return { P0, segs };
  };
  const rev = (e) => {
    const out = [], s = e.segs;
    for (let i = s.length - 1; i >= 0; i--) {
      const end = i > 0 ? s[i - 1].p : e.P0;
      out.push(s[i].c1 ? { c1: s[i].c2, c2: s[i].c1, p: end } : { p: end });
    }
    return out;
  };
  const sH = (r, c) => ((r * 3 + c * 5) % 2 ? 1 : -1), sV = (r, c) => ((r * 5 + c * 3 + 1) % 2 ? 1 : -1);
  const cells = [], pad = 0.3 * u;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const TL = [xs(c), ys(r)], TR = [xs(c + 1), ys(r)], BR = [xs(c + 1), ys(r + 1)], BL = [xs(c), ys(r + 1)];
    let segs = [];
    segs = segs.concat(r > 0 ? edge(TL, TR, sH(r, c)).segs : [{ p: TR }]);
    segs = segs.concat(c < cols - 1 ? edge(TR, BR, sV(r, c + 1)).segs : [{ p: BR }]);
    segs = segs.concat(r < rows - 1 ? rev(edge(BL, BR, sH(r + 1, c))) : [{ p: BL }]);
    segs = segs.concat(c > 0 ? rev(edge(TL, BL, sV(r, c))) : [{ p: TL }]);
    const cx = (TL[0] + BR[0]) / 2, cy = (TL[1] + BR[1]) / 2, path = new Path2D();
    path.moveTo(TL[0] - cx, TL[1] - cy);
    for (const s of segs) {
      if (s.c1) path.bezierCurveTo(s.c1[0] - cx, s.c1[1] - cy, s.c2[0] - cx, s.c2[1] - cy, s.p[0] - cx, s.p[1] - cy);
      else path.lineTo(s.p[0] - cx, s.p[1] - cy);
    }
    path.closePath();
    cells.push({ cx, cy, rot: 0, w: cw + 2 * pad, h: ch + 2 * pad, clips: [path] });
  }
  return { cells, layered: true };
}

// ── cards (polaroid / instant / print) ──
const CARD = {
  polaroid: (w) => ({ b: w * 0.06, bt: w * 0.06, bb: w * 0.26 }),
  instant: (w) => ({ b: w * 0.075, bt: w * 0.075, bb: w * 0.25 }),
  print: (w, h) => { const b = Math.min(w, h) * 0.045; return { b, bt: b, bb: b }; },
};

function cardCorners(p) {
  const e = CARD[p.style](p.w, p.h), c = Math.cos(p.rot * DEG), s = Math.sin(p.rot * DEG);
  return [[-p.w / 2 - e.b, -p.h / 2 - e.bt], [p.w / 2 + e.b, -p.h / 2 - e.bt], [p.w / 2 + e.b, p.h / 2 + e.bb], [-p.w / 2 - e.b, p.h / 2 + e.bb]]
    .map(([x, y]) => [p.cx + x * c - y * s, p.cy + x * s + y * c]);
}

function fitPlaces(places, W, H, mFrac = 0.05) {
  const m = Math.min(W, H), M = m * mFrac;
  const b = bboxOf(places.flatMap(cardCorners));
  const f = Math.min(1, (W - 2 * M) / (b.x1 - b.x0), (H - 2 * M) / (b.y1 - b.y0));
  const bx = (b.x0 + b.x1) / 2, by = (b.y0 + b.y1) / 2;
  return places.map((p) => ({ ...p, cx: W / 2 + (p.cx - bx) * f, cy: H / 2 + (p.cy - by) * f, w: p.w * f, h: p.h * f }));
}

function cardCell(p, ti = 0) {
  const e = CARD[p.style](p.w, p.h), w = p.w, h = p.h, sz = Math.min(w, h);
  const clip = new Path2D(); clip.rect(-w / 2, -h / 2, w, h);
  const card = new Path2D(); card.rect(-w / 2 - e.b, -h / 2 - e.bt, w + 2 * e.b, h + e.bt + e.bb);
  return {
    cx: p.cx, cy: p.cy, rot: p.rot * DEG, w, h, clips: [clip], hit: card,
    under(ctx, k) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.30)'; ctx.shadowBlur = sz * 0.06 * k; ctx.shadowOffsetY = sz * 0.018 * k;
      ctx.fillStyle = p.style === 'instant' ? '#fbfaf5' : '#fdfcf9'; ctx.fill(card);
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(0,0,0,0.07)'; ctx.lineWidth = Math.max(0.6, sz * 0.003); ctx.stroke(card);
      ctx.fillStyle = 'rgba(0,0,0,0.05)'; ctx.fillRect(-w / 2 - 0.8, -h / 2 - 0.8, w + 1.6, h + 1.6);
      ctx.restore();
    },
    over(ctx, k, st) {
      if (st.caption && (p.style === 'polaroid' || p.style === 'instant') && p.caption !== false) {
        ctx.save();
        const fs = e.bb * 0.4;
        ctx.font = `${fs}px ${HAND}`; ctx.fillStyle = '#3d3a36'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(st.caption, 0, h / 2 + e.bb * 0.52, w * 0.95);
        ctx.restore();
      }
      (p.tapes || []).forEach((t, i) => {
        drawTape(ctx, t.x * w, t.y * h, t.rot, sz * (t.len || 0.42), sz * 0.13, TAPE_COLORS[(ti + i) % TAPE_COLORS.length], k, (ti + i) % 2 === 0);
      });
    },
  };
}

function buildCards(spec, W, H, style, extra = {}) {
  const m = Math.min(W, H);
  const places = spec.map((s) => ({ cx: s[0] * W, cy: s[1] * H, rot: s[2], w: s[3] * m, h: (s[4] ?? s[3]) * m, style, tapes: s[5], ...extra }));
  const fitted = fitPlaces(places, W, H);
  return { cells: fitted.map((p, i) => cardCell(p, i * 2)) };
}

function buildInstant(cols, rows, W, H, o) {
  const m = Math.min(W, H), M = Math.max(o.gap, m * 0.05), G = Math.max(o.gap, m * 0.03), pa = 0.78;
  const cwU = 1.15, chU = 1 / pa + 0.325;
  const pw = Math.min((W - 2 * M - (cols - 1) * G) / cols / cwU, (H - 2 * M - (rows - 1) * G) / rows / chU);
  const cw = pw * cwU, ch = pw * chU, tw = cols * cw + (cols - 1) * G, th = rows * ch + (rows - 1) * G;
  const x0 = (W - tw) / 2, y0 = (H - th) / 2, rots = [-1.2, 0.9, -0.5, 1.3, -0.9, 0.6, 1.1, -1.4, 0.4];
  const cells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    cells.push(cardCell({ cx: x0 + c * (cw + G) + cw / 2, cy: y0 + r * (ch + G) + pw * 0.075 + pw / pa / 2, rot: rots[i % rots.length], w: pw, h: pw / pa, style: 'instant' }));
  }
  return { cells };
}

function buildFilm(n, W, H, o) {
  const vert = H >= W * 0.9, LA = vert ? H : W, LC = vert ? W : H;
  const ratio = 1.42, sideR = 0.22;
  let fA = LA * 0.9 / (n + (n + 1) * 0.1), fC = fA * ratio;
  if (fC * (1 + 2 * sideR) > LC * 0.86) { fC = LC * 0.86 / (1 + 2 * sideR); fA = fC / ratio; }
  const gapA = fA * 0.1, side = fC * sideR, band = fC + 2 * side, total = n * fA + (n - 1) * gapA;
  const a0 = (LA - total) / 2, c0 = (LC - band) / 2;
  const P = (a, c) => (vert ? [c, a] : [a, c]);
  const R = (a, c, la, lc) => (vert ? [c, a, lc, la] : [a, c, la, lc]);
  const cells = [];
  for (let i = 0; i < n; i++) {
    const [x, y] = P(a0 + i * (fA + gapA) + fA / 2, c0 + side + fC / 2);
    const w = vert ? fC : fA, h = vert ? fA : fC, p = new Path2D();
    rrect(p, -w / 2, -h / 2, w, h, fC * 0.015 + o.rv * fC * 0.04);
    cells.push({ cx: x, cy: y, rot: 0, w, h, clips: [p] });
  }
  const back = (ctx, k) => {
    ctx.save();
    const p = new Path2D(); p.rect(...R(-2, c0, LA + 4, band));
    const hp = side * 0.62, hl = hp * 0.56, hw = side * 0.36, cnt = Math.ceil(LA / hp) + 2, start = LA / 2 - Math.floor(cnt / 2) * hp;
    for (let i = 0; i < cnt; i++) {
      const a = start + i * hp - hl / 2;
      for (const c of [c0 + side * 0.16, c0 + band - side * 0.16 - hw]) rrect(p, ...R(a, c, hl, hw), hw * 0.22);
    }
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = side * 0.4 * k; ctx.shadowOffsetY = side * 0.08 * k;
    ctx.fillStyle = '#191715'; ctx.fill(p, 'evenodd');
    ctx.shadowColor = 'transparent';
    // edge printing between the sprocket rows and the frames
    ctx.fillStyle = 'rgba(236,160,60,0.9)';
    const fs = side * 0.2;
    ctx.font = `700 ${fs}px ui-monospace, Menlo, Consolas, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const a = a0 + i * (fA + gapA) + fA / 2;
      for (const [c, txt, aa] of [[c0 + side * 0.79, `${12 + i * 2}`, a - fA * 0.3], [c0 + side * 0.79, `▸ ${12 + i * 2}A`, a + fA * 0.22], [c0 + band - side * 0.79, 'MẬT MÍA 400', a]]) {
        const [x, y] = P(aa, c);
        ctx.save(); ctx.translate(x, y); if (vert) ctx.rotate(-Math.PI / 2); ctx.fillText(txt, 0, 0); ctx.restore();
      }
    }
    ctx.restore();
  };
  return { cells, back };
}

function buildBooth(nPer, strips, W, H, o, theme) {
  const fr = 0.8, bU = 0.075, fgU = 0.05, labU = 0.42;
  const stripWU = 1 + 2 * bU, stripHU = nPer * fr + (nPer - 1) * fgU + bU + labU, sgU = stripWU * 0.22;
  const fw = Math.min(W * 0.86 / (strips * stripWU + (strips - 1) * sgU), H * 0.86 / stripHU);
  const b = fw * bU, fh = fw * fr, fg = fw * fgU, lab = fw * labU, sw = fw * stripWU, sh = fw * stripHU, sg = fw * sgU;
  const rots = strips === 1 ? [-2] : [-3.5, 3];
  const cells = [], stripsG = [];
  for (let j = 0; j < strips; j++) {
    const scx = W / 2 + (j - (strips - 1) / 2) * (sw + sg), scy = H / 2, rot = rots[j] * DEG, c = Math.cos(rot), s = Math.sin(rot);
    stripsG.push({ scx, scy, rot });
    for (let i = 0; i < nPer; i++) {
      const ox = 0, oy = -sh / 2 + b + i * (fh + fg) + fh / 2;
      const p = new Path2D(); rrect(p, -fw / 2, -fh / 2, fw, fh, o.rv * fw * 0.12);
      cells.push({ cx: scx + ox * c - oy * s, cy: scy + ox * s + oy * c, rot, w: fw, h: fh, clips: [p] });
    }
  }
  const back = (ctx, k, st) => {
    for (const g of stripsG) {
      ctx.save(); ctx.translate(g.scx, g.scy); ctx.rotate(g.rot);
      ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = fw * 0.06 * k; ctx.shadowOffsetY = fw * 0.02 * k;
      ctx.fillStyle = '#fdfbf6'; ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
      ctx.shadowColor = 'transparent';
      const ly = sh / 2 - lab / 2 - b * 0.2;
      if (st.caption) {
        ctx.font = `${lab * 0.32}px ${HAND}`; ctx.fillStyle = '#3d3a36'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(st.caption, 0, ly, fw);
      } else {
        ctx.fillStyle = '#ee7d93';
        for (const dx of [-0.22, 0, 0.22]) fillPts(ctx, heartPts(dx * fw, ly, lab * (dx ? 0.2 : 0.28), HEART_S));
      }
      ctx.restore();
    }
  };
  return { cells, back };
}

// ── themed (Nổi bật) builders ──

function buildNoelTree(W, H, o) {
  const m = Math.min(W, H), S = m * 0.94, V = Math.min(H, W * 1.45) * 0.94, y0 = (H - V) / 2;
  const top = y0 + V * 0.11, Th = V * 0.66, cx = W / 2, B = S * 0.86;
  const tiers = [[0.0, 0.34, 0, 0.46, 1], [0.34, 0.67, 0.24, 0.74, 2], [0.67, 1.0, 0.4, 1.0, 3]];
  const g = Math.max(o.gap, 3) / 2, cells = [];
  for (const [ta, tb, wa, wb, k] of tiers) {
    const ya = top + ta * Th, yb = top + tb * Th, ha = wa * B / 2, hb = wb * B / 2;
    const poly = ha > 0 ? [[cx - ha, ya], [cx + ha, ya], [cx + hb, yb], [cx - hb, yb]] : [[cx, ya], [cx + hb, yb], [cx - hb, yb]];
    for (let j = 0; j < k; j++) {
      const xa = j === 0 ? -1e4 : cx - hb + (2 * hb) * j / k, xb = j === k - 1 ? 1e4 : cx - hb + (2 * hb) * (j + 1) / k;
      cells.push(polyCell(insetPoly(clipPolyX(poly, xa, xb), g), o.rv * 30));
    }
  }
  const decorate = (ctx, W2, H2, phase, k) => {
    if (phase === 'under') {
      // soft glow behind the tree + trunk
      const gl = ctx.createRadialGradient(cx, top + Th * 0.55, 0, cx, top + Th * 0.55, S * 0.6);
      gl.addColorStop(0, 'rgba(255,240,190,0.28)'); gl.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = gl; ctx.fillRect(0, 0, W, H);
      const tw = S * 0.1, ty = top + Th - S * 0.01, th = S * 0.075;
      const tg = ctx.createLinearGradient(cx - tw / 2, 0, cx + tw / 2, 0);
      tg.addColorStop(0, '#4a2a17'); tg.addColorStop(0.5, '#7a4a2a'); tg.addColorStop(1, '#3e2213');
      ctx.fillStyle = tg; ctx.fillRect(cx - tw / 2, ty, tw, th);
      return;
    }
    // light strings along tier bottoms
    for (const [, tb, , wb] of tiers) {
      const yb = top + tb * Th, hb = wb * B / 2, pts = [];
      const nL = Math.round(wb * 9) + 3;
      for (let i = 0; i <= nL; i++) { const t = i / nL; pts.push([cx - hb * 0.96 + t * hb * 1.92, yb - S * 0.012 - Math.sin(t * Math.PI) * S * 0.025]); }
      ctx.save(); ctx.strokeStyle = 'rgba(30,50,30,0.8)'; ctx.lineWidth = S * 0.003; ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.restore();
      lights(ctx, pts, S * 0.009, k);
    }
    goldStar(ctx, cx, top - S * 0.005, S * 0.065, k);
    drawSnow(ctx, W, H, 7, 0.25, 1.1);
    const gifts = [[-0.33, '#c8202f', '#f2c14e'], [0.3, '#2c7be5', '#ffffff'], [0.4, '#e9b949', '#c8202f']];
    gifts.forEach(([dx, c1, c2], i) => {
      const s = S * (i === 2 ? 0.06 : 0.08), gx = cx + dx * S, gy = top + Th + S * 0.075 - s;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = s * 0.2 * k;
      ctx.fillStyle = c1; ctx.fillRect(gx - s / 2, gy, s, s); ctx.shadowColor = 'transparent';
      ctx.fillStyle = c2; ctx.fillRect(gx - s * 0.08, gy, s * 0.16, s); ctx.fillRect(gx - s / 2, gy + s * 0.42, s, s * 0.16);
      ctx.beginPath(); ctx.ellipse(gx - s * 0.15, gy - s * 0.06, s * 0.17, s * 0.09, -0.4, 0, TAU); ctx.ellipse(gx + s * 0.15, gy - s * 0.06, s * 0.17, s * 0.09, 0.4, 0, TAU); ctx.fill();
      ctx.restore();
    });
    goldText(ctx, 'Merry Christmas', cx, top + Th + S * 0.15, S * 0.095, W * 0.9, k, { style: 'script', outline: '#5a0d12' });
  };
  return { cells, decorate };
}

function buildNoelBalls(W, H, o) {
  const m = Math.min(W, H), cells = [], tall = H > W * 1.3;
  const geo = tall
    ? [[0.3, 0.3, 0.25], [0.7, 0.47, 0.25], [0.36, 0.65, 0.22]].map(([x, y, r]) => [x * W, y * H, r * W])
    : [[0.2, 0.47, 0.17], [0.5, 0.56, 0.21], [0.8, 0.45, 0.17]].map(([x, y, r]) => [x * W, y * H, r * m]);
  if (!tall) { const sc = Math.min(1, (W * 0.3) / (geo[0][2] + geo[1][2] + m * 0.02)); geo.forEach((g) => (g[2] *= sc)); }
  for (const [x, y, r] of geo) cells.push(circleCell(x, y, r));
  const decorate = (ctx, W2, H2, phase, k) => {
    if (phase === 'under') {
      for (const [x, y, r] of geo) {
        ctx.save(); ctx.strokeStyle = '#e9c46a'; ctx.lineWidth = m * 0.004;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, y - r); ctx.stroke(); ctx.restore();
        ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = r * 0.25 * k; ctx.shadowOffsetY = r * 0.06 * k;
        ctx.fillStyle = '#7a0f16'; ctx.beginPath(); ctx.arc(x, y, r + m * 0.012, 0, TAU); ctx.fill(); ctx.restore();
      }
      return;
    }
    for (const [x, y, r] of geo) {
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
      const hl = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, 0, x - r * 0.4, y - r * 0.45, r * 0.9);
      hl.addColorStop(0, 'rgba(255,255,255,0.45)'); hl.addColorStop(0.4, 'rgba(255,255,255,0.08)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hl; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      const sh = ctx.createRadialGradient(x, y, r * 0.7, x, y, r);
      sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.3)');
      ctx.fillStyle = sh; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      ctx.restore();
      const ring = new Path2D(); ring.arc(x, y, r + m * 0.004, 0, TAU); goldFrame(ctx, ring, m * 0.007);
      // cap
      const cw = r * 0.34, ch = r * 0.16;
      ctx.save(); ctx.fillStyle = goldGradient(ctx, y - r - ch, y - r + ch * 0.4);
      ctx.fillRect(x - cw / 2, y - r - ch * 0.75, cw, ch);
      ctx.strokeStyle = '#a8741f'; ctx.lineWidth = m * 0.003;
      for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(x - cw / 2 + cw * i / 5, y - r - ch * 0.75); ctx.lineTo(x - cw / 2 + cw * i / 5, y - r + ch * 0.25); ctx.stroke(); }
      ctx.strokeStyle = '#e9c46a'; ctx.lineWidth = m * 0.004; ctx.beginPath(); ctx.arc(x, y - r - ch * 0.95, ch * 0.35, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    pineGarland(ctx, -m * 0.05, m * 0.02, W / 2, m * 0.16, W + m * 0.05, m * 0.02, m * 0.075, 5, k);
    holly(ctx, W * 0.5, m * 0.13, m * 0.07, 0, k);
    drawSnow(ctx, W, H, 11, 0.3, 1);
    snowflake(ctx, W * 0.1, H * 0.78, m * 0.035); snowflake(ctx, W * 0.9, H * 0.74, m * 0.03); snowflake(ctx, W * 0.36, H * 0.26, m * 0.02, 0.7);
    goldText(ctx, 'Giáng Sinh An Lành', W / 2, Math.min(H - m * 0.09, Math.max(...geo.map((g) => g[1] + g[2])) + m * 0.12), m * 0.085, W * 0.9, k, { outline: '#5a0d12' });
  };
  return { cells, decorate };
}

function buildNoelFrame(W, H, o) {
  const m = Math.min(W, H), mx = m * 0.08, top = m * 0.12, bot = m * 0.17;
  const g = o.gap, ax = mx, ay = top, aw = W - 2 * mx, ah = H - top - bot;
  const items = [rectPts(0, 0, 0.5, 0.5), rectPts(0.5, 0, 0.5, 0.5), rectPts(0, 0.5, 0.5, 0.5), rectPts(0.5, 0.5, 0.5, 0.5)];
  const cells = items.map((poly) => polyCell(insetPoly(poly.map(([x, y]) => [ax + x * aw, ay + y * ah]), g / 2), o.radius));
  const decorate = (ctx, W2, H2, phase, k) => {
    if (phase === 'under') {
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = m * 0.03 * k; ctx.shadowOffsetY = m * 0.008 * k;
      ctx.fillStyle = '#fbf6ea'; ctx.fillRect(ax - m * 0.012, ay - m * 0.012, aw + m * 0.024, ah + m * 0.024); ctx.restore();
      // candy-cane border
      ctx.save(); ctx.beginPath(); ctx.rect(ax - m * 0.012, ay - m * 0.012, aw + m * 0.024, ah + m * 0.024); ctx.rect(ax, ay, aw, ah); ctx.clip('evenodd');
      ctx.fillStyle = '#c8202f';
      for (let t = -H; t < W + H; t += m * 0.03) fillPts(ctx, [[t, 0], [t + m * 0.013, 0], [t + m * 0.013 + H, H], [t + H, H]]);
      ctx.restore();
      return;
    }
    pineGarland(ctx, ax - m * 0.04, ay + m * 0.01, W / 2, ay + m * 0.08, ax + aw + m * 0.04, ay + m * 0.01, m * 0.07, 9, k);
    holly(ctx, ax + m * 0.01, ay + m * 0.01, m * 0.075, -0.5, k);
    holly(ctx, ax + aw - m * 0.01, ay + m * 0.01, m * 0.075, 0.5, k);
    drawSnow(ctx, W, H, 21, 0.22, 1);
    snowflake(ctx, ax + aw * 0.08, ay + ah + m * 0.06, m * 0.03); snowflake(ctx, ax + aw * 0.92, ay + ah + m * 0.06, m * 0.03);
    goldText(ctx, 'Merry Christmas', W / 2, ay + ah + bot * 0.55, bot * 0.62, aw * 0.78, k, { style: 'script', outline: '#5a0d12' });
  };
  return { cells, decorate };
}

// Lantern body: an ellipse (rx = w/2, ry = 0.6h) with flat chords at y = ±h/2.
function lanternPath(w, h) {
  const t = Math.asin(0.5 / 0.6), p = new Path2D();
  p.ellipse(0, 0, w / 2, h * 0.6, 0, -t, t);
  p.ellipse(0, 0, w / 2, h * 0.6, 0, Math.PI - t, Math.PI + t);
  p.closePath();
  return p;
}

function buildTetLanterns(W, H, o) {
  const m = Math.min(W, H), cells = [], geo = [], tall = H > W * 1.3;
  const spec = tall ? [[0.25, 0.27, 0.38], [0.75, 0.33, 0.38], [0.5, 0.55, 0.42]] : [[0.2, 0.42, 0.26], [0.5, 0.5, 0.3], [0.8, 0.42, 0.26]];
  const fitW = tall ? W / m : Math.min(1, W * 0.31 / (m * 0.3));
  for (const [x, y, s] of spec) {
    const w = s * m * fitW, h = w * 1.18, cx = x * W, cy = y * H;
    geo.push([cx, cy, w, h]);
    cells.push({ cx, cy, rot: 0, w, h, clips: [lanternPath(w, h)] });
  }
  const decorate = (ctx, W2, H2, phase, k) => {
    if (phase === 'under') {
      for (const [cx, cy, w, h] of geo) {
        ctx.save(); ctx.strokeStyle = '#f0c75a'; ctx.lineWidth = m * 0.004;
        ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, cy - h / 2); ctx.stroke();
        ctx.shadowColor = 'rgba(255,120,40,0.7)'; ctx.shadowBlur = w * 0.25 * k;
        ctx.translate(cx, cy); ctx.fillStyle = '#d4141f';
        ctx.fill(lanternPath(w + m * 0.02, h + m * 0.004)); ctx.restore();
      }
      blossomBranch(ctx, -m * 0.02, m * 0.02, 0.18, m * 0.34, 'mai', 3, k);
      blossomBranch(ctx, W + m * 0.02, m * 0.03, Math.PI - 0.2, m * 0.3, 'mai', 8, k);
      return;
    }
    for (const [cx, cy, w, h] of geo) {
      ctx.save(); ctx.translate(cx, cy);
      ctx.save(); ctx.clip(lanternPath(w, h));
      const sh = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      sh.addColorStop(0, 'rgba(120,0,0,0.45)'); sh.addColorStop(0.3, 'rgba(255,80,40,0.05)'); sh.addColorStop(0.7, 'rgba(255,80,40,0.05)'); sh.addColorStop(1, 'rgba(120,0,0,0.45)');
      ctx.fillStyle = sh; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = 'rgba(240,199,90,0.55)'; ctx.lineWidth = m * 0.003;
      for (const f of [-0.6, -0.3, 0.3, 0.6]) { ctx.beginPath(); ctx.ellipse(0, 0, Math.abs(f) * w / 2, h * 0.6, 0, f < 0 ? Math.PI / 2 : -Math.PI / 2, f < 0 ? Math.PI * 1.5 : Math.PI / 2); ctx.stroke(); }
      ctx.restore();
      const cap = w * 0.56, chh = h * 0.08;
      for (const s of [-1, 1]) {
        ctx.fillStyle = goldGradient(ctx, s * h / 2 - chh, s * h / 2 + chh);
        const p = new Path2D(); rrect(p, -cap / 2, s * h / 2 - chh / 2, cap, chh, chh * 0.3); ctx.fill(p);
        ctx.strokeStyle = '#8a5a12'; ctx.lineWidth = m * 0.002; ctx.stroke(p);
      }
      // tassel
      ctx.strokeStyle = '#e01b26'; ctx.lineWidth = m * 0.0035;
      for (let i = -4; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(i * w * 0.012, h / 2 + chh * 1.6); ctx.lineTo(i * w * 0.022, h / 2 + h * 0.3); ctx.stroke(); }
      ctx.fillStyle = goldGradient(ctx, h / 2, h / 2 + chh * 2); ctx.beginPath(); ctx.arc(0, h / 2 + chh * 1.4, chh * 0.6, 0, TAU); ctx.fill();
      ctx.restore();
    }
    const lo = geo.reduce((a, g) => (g[1] + g[3] / 2 > a[1] + a[3] / 2 ? g : a));
    const y1 = Math.min(H - m * 0.2, lo[1] + lo[3] / 2 + m * 0.2);
    goldText(ctx, 'Xuân Đinh Mùi', W / 2, y1, m * 0.1, W * 0.86, k);
    goldText(ctx, '2027', W / 2, y1 + m * 0.1, m * 0.075, W * 0.5, k);
  };
  return { cells, decorate };
}

function buildTetMai(W, H, o) {
  const m = Math.min(W, H), mx = m * 0.07, top = m * 0.2, bot = m * 0.07;
  const g = Math.max(o.gap, m * 0.025), ax = mx, ay = top, aw = W - 2 * mx, ah = H - top - bot;
  const items = [rectPts(0, 0, 0.6, 1), rectPts(0.6, 0, 0.4, 0.5), rectPts(0.6, 0.5, 0.4, 0.5)];
  const polys = items.map((poly) => insetPoly(poly.map(([x, y]) => [ax + x * aw, ay + y * ah]), g / 2));
  const cells = polys.map((p) => polyCell(p, o.radius));
  const decorate = (ctx, W2, H2, phase, k) => {
    if (phase === 'under') {
      for (const p of polys) {
        ctx.save(); ctx.shadowColor = 'rgba(40,0,0,0.5)'; ctx.shadowBlur = m * 0.025 * k; ctx.shadowOffsetY = m * 0.006 * k;
        ctx.fillStyle = '#7a0b10'; ctx.fill(roundPoly(new Path2D(), p, o.radius)); ctx.restore();
      }
      return;
    }
    for (const p of polys) goldFrame(ctx, roundPoly(new Path2D(), insetPoly(p, -m * 0.006), o.radius), m * 0.008);
    blossomBranch(ctx, -m * 0.02, H + m * 0.01, -0.62, m * 0.34, 'mai', 12, k);
    blossomBranch(ctx, W + m * 0.02, top * 0.12, Math.PI - 0.12, m * 0.26, 'mai', 15, k);
    goldText(ctx, 'Chúc Mừng Năm Mới', W / 2, top * 0.42, top * 0.36, W * 0.8, k);
    goldText(ctx, 'Xuân Đinh Mùi 2027', W / 2, top * 0.8, top * 0.2, W * 0.6, k, { glow: false });
  };
  return { cells, decorate };
}

function buildTetLixi(W, H, o) {
  const m = Math.min(W, H), top = m * 0.2;
  const wide = W > H * 1.3, cols = wide ? 4 : 2, rows = wide ? 1 : 2;
  const ew = Math.min(W * (wide ? 0.19 : 0.36), (H - top - m * 0.08) / rows / 1.55), eh = ew * 1.45;
  const gx = wide ? W * 0.035 : W * 0.07, gy = m * 0.045, tw = cols * ew + (cols - 1) * gx, th = rows * eh + (rows - 1) * gy;
  const x0 = (W - tw) / 2, y0 = top + (H - top - th) / 2, rots = [-4, 3, 3.5, -3];
  const env = [], cells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, ex = x0 + c * (ew + gx) + ew / 2, ey = y0 + r * (eh + gy) + eh / 2, rot = rots[i] * DEG;
    env.push([ex, ey, rot]);
    const pw = ew * 0.8, ph = eh * 0.6, oy = eh * 0.12; // photo window in the lower part
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const p = new Path2D(); rrect(p, -pw / 2, -ph / 2, pw, ph, ew * 0.03 + o.rv * ew * 0.1);
    cells.push({ cx: ex - oy * sn, cy: ey + oy * cs, rot, w: pw, h: ph, clips: [p] });
  }
  const decorate = (ctx, W2, H2, phase, k) => {
    if (phase === 'under') {
      blossomBranch(ctx, -m * 0.02, H * 0.55, -0.5, m * 0.42, 'dao', 21, k);
      blossomBranch(ctx, W + m * 0.02, H * 0.5, Math.PI + 0.55, m * 0.42, 'dao', 23, k);
      for (const [ex, ey, rot] of env) {
        ctx.save(); ctx.translate(ex, ey); ctx.rotate(rot);
        ctx.shadowColor = 'rgba(40,0,0,0.5)'; ctx.shadowBlur = ew * 0.08 * k; ctx.shadowOffsetY = ew * 0.03 * k;
        const g = ctx.createLinearGradient(0, -eh / 2, 0, eh / 2); g.addColorStop(0, '#e0222c'); g.addColorStop(1, '#a80f17');
        ctx.fillStyle = g; const p = new Path2D(); rrect(p, -ew / 2, -eh / 2, ew, eh, ew * 0.06); ctx.fill(p);
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = '#f0c75a'; ctx.lineWidth = ew * 0.012; const q = new Path2D(); rrect(q, -ew / 2 + ew * 0.04, -eh / 2 + ew * 0.04, ew * 0.92, eh - ew * 0.08, ew * 0.04); ctx.stroke(q);
        ctx.restore();
      }
      return;
    }
    for (const [ex, ey, rot] of env) {
      ctx.save(); ctx.translate(ex, ey); ctx.rotate(rot);
      const pw = ew * 0.8, ph = eh * 0.6, oy = eh * 0.12;
      const fr = new Path2D(); rrect(fr, -pw / 2, oy - ph / 2, pw, ph, ew * 0.03 + o.rv * ew * 0.1); goldFrame(ctx, fr, ew * 0.012);
      // flap with a gold coin
      const fy = -eh / 2, fd = eh * 0.2;
      ctx.fillStyle = '#c3121c'; ctx.beginPath(); ctx.moveTo(-ew / 2 + ew * 0.06, fy + ew * 0.05); ctx.quadraticCurveTo(0, fy + fd * 1.5, ew / 2 - ew * 0.06, fy + ew * 0.05); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#f0c75a'; ctx.lineWidth = ew * 0.01; ctx.stroke();
      const cr = ew * 0.12, cy = fy + fd * 0.78;
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = cr * 0.4 * k;
      ctx.fillStyle = goldGradient(ctx, cy - cr, cy + cr); ctx.beginPath(); ctx.arc(0, cy, cr, 0, TAU); ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#a0201a'; ctx.lineWidth = cr * 0.08; ctx.beginPath(); ctx.arc(0, cy, cr * 0.8, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#a0141a'; ctx.font = `700 ${cr * 0.85}px ${SERIF_VN}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Lộc', 0, cy + cr * 0.05);
      ctx.restore();
    }
    goldText(ctx, 'An Khang Thịnh Vượng', W / 2, top * 0.42, top * 0.32, W * 0.86, k);
    goldText(ctx, 'Tết Đinh Mùi 2027', W / 2, top * 0.8, top * 0.2, W * 0.6, k, { glow: false });
  };
  return { cells, decorate };
}

function buildTetDao(W, H, o) {
  const m = Math.min(W, H), r = m * 0.34, cx = W / 2, cy = H / 2 - m * 0.04;
  const cells = [circleCell(cx, cy, r)];
  const decorate = (ctx, W2, H2, phase, k) => {
    if (phase === 'under') {
      ctx.save();
      ctx.shadowColor = 'rgba(40,0,0,0.6)'; ctx.shadowBlur = r * 0.15 * k; ctx.shadowOffsetY = r * 0.03 * k;
      ctx.fillStyle = '#7a0b10'; ctx.beginPath(); ctx.arc(cx, cy, r + m * 0.03, 0, TAU); ctx.fill();
      ctx.shadowColor = 'transparent';
      // sun-ray petals around the medallion
      ctx.fillStyle = 'rgba(240,199,90,0.35)';
      for (let i = 0; i < 24; i++) {
        const a = i / 24 * TAU, a2 = a + TAU / 48;
        fillPts(ctx, [[cx + Math.cos(a) * (r + m * 0.03), cy + Math.sin(a) * (r + m * 0.03)], [cx + Math.cos((a + a2) / 2 + 0.03) * (r + m * 0.09), cy + Math.sin((a + a2) / 2 + 0.03) * (r + m * 0.09)], [cx + Math.cos(a2 + 0.05) * (r + m * 0.03), cy + Math.sin(a2 + 0.05) * (r + m * 0.03)]]);
      }
      ctx.restore();
      return;
    }
    const ring = new Path2D(); ring.arc(cx, cy, r + m * 0.012, 0, TAU); goldFrame(ctx, ring, m * 0.014);
    const ring2 = new Path2D(); ring2.arc(cx, cy, r + m * 0.034, 0, TAU); goldFrame(ctx, ring2, m * 0.004);
    blossomBranch(ctx, -m * 0.02, m * 0.02, 0.55, m * 0.36, 'dao', 31, k);
    blossomBranch(ctx, W + m * 0.02, H - m * 0.2, Math.PI + 0.35, m * 0.3, 'dao', 37, k);
    const ty = Math.min(H - m * 0.07, cy + r + m * 0.1);
    goldText(ctx, 'Xuân Đinh Mùi 2027', W / 2, ty, m * 0.085, W * 0.86, k);
  };
  return { cells, decorate };
}

// ───────────────────────────── layout table ─────────────────────────────

const R4 = rectPts;
const G = (id, name, items) => ({ id, name, n: items.length, group: 'grid', build: (W, H, o) => buildGrid(items, W, H, o) });
const cols = (n) => Array.from({ length: n }, (_, i) => R4(i / n, 0, 1 / n, 1));
const rowsOf = (n) => Array.from({ length: n }, (_, i) => R4(0, i / n, 1, 1 / n));
const gridOf = (c, r) => { const a = []; for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) a.push(R4(i / c, j / r, 1 / c, 1 / r)); return a; };
const t3 = 1 / 3;

const HEART7 = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
const HEART5 = ['XX.XX', 'XXXXX', '.XXX.', '..X..'];
const HEART9 = ['.XX...XX.', 'XXXX.XXXX', 'XXXXXXXXX', 'XXXXXXXXX', '.XXXXXXX.', '..XXXXX..', '...XXX...', '....X....'];

const LAYOUT_DEFS = [
  // ── Nổi bật (theme) ──
  { id: 'noel_tree', name: 'Cây thông Noel', n: 6, group: 'hot', bg: NOEL_BG, build: buildNoelTree },
  { id: 'noel_balls', name: 'Quả châu Noel', n: 3, group: 'hot', bg: NOEL_BG, build: buildNoelBalls },
  { id: 'noel_frame', name: 'Khung Giáng Sinh', n: 4, group: 'hot', bg: { type: 'gradient', colors: ['#1c4a33', '#0f2a1d'] }, build: buildNoelFrame },
  { id: 'tet_lantern', name: 'Đèn lồng Tết', n: 3, group: 'hot', bg: TET_BG, build: buildTetLanterns },
  { id: 'tet_mai', name: 'Hoa mai Tết', n: 3, group: 'hot', bg: TET_BG, build: buildTetMai },
  { id: 'tet_lixi', name: 'Lì xì 2027', n: 4, group: 'hot', bg: TET_BG, build: buildTetLixi },
  { id: 'tet_dao', name: 'Hoa đào Xuân', n: 1, group: 'hot', bg: { type: 'gradient', colors: ['#c8161f', '#7d0a10'] }, build: buildTetDao },

  // ── Lưới ──
  G('g2v', '2 dọc', cols(2)),
  G('g2h', '2 ngang', rowsOf(2)),
  G('g2a', 'Lệch đôi', [R4(0, 0, 0.62, 1), R4(0.62, 0, 0.38, 1)]),
  G('g2d', 'Chéo đôi', [[[0, 0], [0.62, 0], [0.38, 1], [0, 1]], [[0.62, 0], [1, 0], [1, 1], [0.38, 1]]]),
  G('g2dh', 'Chéo ngang', [[[0, 0], [1, 0], [1, 0.38], [0, 0.62]], [[0, 0.62], [1, 0.38], [1, 1], [0, 1]]]),
  G('g3v', '3 dọc', cols(3)),
  G('g3h', '3 ngang', rowsOf(3)),
  G('g3l', '1 lớn 2 nhỏ', [R4(0, 0, 0.6, 1), R4(0.6, 0, 0.4, 0.5), R4(0.6, 0.5, 0.4, 0.5)]),
  G('g3t', '1 trên 2 dưới', [R4(0, 0, 1, 0.6), R4(0, 0.6, 0.5, 0.4), R4(0.5, 0.6, 0.5, 0.4)]),
  G('g3d', 'Chéo ba', [[[0, 0], [0.42, 0], [0.25, 1], [0, 1]], [[0.42, 0], [0.75, 0], [0.58, 1], [0.25, 1]], [[0.75, 0], [1, 0], [1, 1], [0.58, 1]]]),
  G('g3m', 'Tạp chí 3', [R4(0, 0, 0.58, 0.64), R4(0.58, 0, 0.42, 1), R4(0, 0.64, 0.58, 0.36)]),
  G('g4', '4 ô', gridOf(2, 2)),
  G('g4b', '1 lớn 3 nhỏ', [R4(0, 0, 1, 0.64), R4(0, 0.64, t3, 0.36), R4(t3, 0.64, t3, 0.36), R4(2 * t3, 0.64, t3, 0.36)]),
  G('g4s', '1 lớn 3 bên', [R4(0, 0, 0.66, 1), R4(0.66, 0, 0.34, t3), R4(0.66, t3, 0.34, t3), R4(0.66, 2 * t3, 0.34, t3)]),
  G('g4m', 'Tạp chí 4', [R4(0, 0, 0.6, 0.55), R4(0.6, 0, 0.4, 0.35), R4(0.6, 0.35, 0.4, 0.65), R4(0, 0.55, 0.6, 0.45)]),
  G('g4x', 'Chữ X', [[[0, 0], [1, 0], [0.5, 0.5]], [[1, 0], [1, 1], [0.5, 0.5]], [[1, 1], [0, 1], [0.5, 0.5]], [[0, 1], [0, 0], [0.5, 0.5]]]),
  G('g4v', '4 dọc', cols(4)),
  G('g5a', '2 trên 3 dưới', [R4(0, 0, 0.5, 0.5), R4(0.5, 0, 0.5, 0.5), R4(0, 0.5, t3, 0.5), R4(t3, 0.5, t3, 0.5), R4(2 * t3, 0.5, t3, 0.5)]),
  G('g5b', '1 lớn 4 nhỏ', [R4(0, 0, 0.6, 0.6), R4(0.6, 0, 0.4, 0.3), R4(0.6, 0.3, 0.4, 0.3), R4(0, 0.6, 0.5, 0.4), R4(0.5, 0.6, 0.5, 0.4)]),
  G('g5p', 'Chong chóng', [R4(0, 0, 0.7, 0.3), R4(0.7, 0, 0.3, 0.7), R4(0.3, 0.7, 0.7, 0.3), R4(0, 0.3, 0.3, 0.7), R4(0.3, 0.3, 0.4, 0.4)]),
  G('g6a', '6 ô dọc', gridOf(2, 3)),
  G('g6b', '6 ô ngang', gridOf(3, 2)),
  G('g6c', '1 lớn 5 nhỏ', [R4(0, 0, 2 * t3, 2 * t3), R4(2 * t3, 0, t3, t3), R4(2 * t3, t3, t3, t3), R4(0, 2 * t3, t3, t3), R4(t3, 2 * t3, t3, t3), R4(2 * t3, 2 * t3, t3, t3)]),
  G('g7', '7 ảnh', [R4(0, 0, t3, 0.3), R4(t3, 0, t3, 0.3), R4(2 * t3, 0, t3, 0.3), R4(0, 0.3, 1, 0.4), R4(0, 0.7, t3, 0.3), R4(t3, 0.7, t3, 0.3), R4(2 * t3, 0.7, t3, 0.3)]),
  G('g8', '8 ảnh', [R4(0, 0, 0.75, 0.75), R4(0.75, 0, 0.25, 0.25), R4(0.75, 0.25, 0.25, 0.25), R4(0.75, 0.5, 0.25, 0.25), R4(0, 0.75, 0.25, 0.25), R4(0.25, 0.75, 0.25, 0.25), R4(0.5, 0.75, 0.25, 0.25), R4(0.75, 0.75, 0.25, 0.25)]),
  G('g9', '9 ô', gridOf(3, 3)),
  G('g9m', 'Tạp chí 9', [R4(0, 0, 0.5, 0.5), R4(0.5, 0, 0.25, 0.25), R4(0.75, 0, 0.25, 0.25), R4(0.5, 0.25, 0.5, 0.25), R4(0, 0.5, 0.25, 0.5), R4(0.25, 0.5, 0.25, 0.5), R4(0.5, 0.5, 0.5, 0.25), R4(0.5, 0.75, 0.25, 0.25), R4(0.75, 0.75, 0.25, 0.25)]),

  // ── Hình dạng ──
  { id: 'heart_tiles', name: 'Tim ghép ô', n: 9, group: 'shape', build: (W, H, o) => buildMosaic(HEART7, W, H, o, false) },
  { id: 'heart_small', name: 'Tim 13 ô', n: 9, group: 'shape', build: (W, H, o) => buildMosaic(HEART5, W, H, o, false) },
  { id: 'heart_dots', name: 'Tim chấm bi', n: 9, group: 'shape', build: (W, H, o) => buildMosaic(HEART9, W, H, o, true) },
  { id: 'heart1', name: 'Trái tim', n: 1, group: 'shape', build: (W, H, o) => ({ cells: [polyCell(heartShape(W, H, o))] }) },
  { id: 'heart2', name: 'Tim chia đôi', n: 2, group: 'shape', build: (W, H, o) => buildSplit({ pts: heartShape(W, H, o) }, W, H, o, [W / 2], []) },
  { id: 'heart4', name: 'Tim 4 ảnh', n: 4, group: 'shape', build: (W, H, o) => { const pts = heartShape(W, H, o), b = bboxOf(pts); return buildSplit({ pts }, W, H, o, [W / 2], [b.y0 + (b.y1 - b.y0) * 0.46]); } },
  { id: 'circle1', name: 'Hình tròn', n: 1, group: 'shape', build: (W, H, o) => ({ cells: [circleCell(W / 2, H / 2, sq(W, H, o).S / 2)] }) },
  { id: 'pie4', name: 'Tròn 4 phần', n: 4, group: 'shape', build: (W, H, o) => buildSplit({ circle: true, x: W / 2, y: H / 2, r: sq(W, H, o).S / 2 }, W, H, o, [W / 2], [H / 2]) },
  { id: 'bubbles', name: 'Bong bóng', n: 5, group: 'shape', build: (W, H, o) => { const { S, x0, y0 } = sq(W, H, o); return { cells: [[0.5, 0.5, 0.24], [0.19, 0.19, 0.17], [0.81, 0.19, 0.17], [0.19, 0.81, 0.17], [0.81, 0.81, 0.17]].map(([x, y, r]) => circleCell(x0 + x * S, y0 + y * S, r * S - o.gap * 0.3)) }; } },
  { id: 'flower', name: 'Bông hoa', n: 7, group: 'shape', build: (W, H, o) => { const { S } = sq(W, H, o), cs = [circleCell(W / 2, H / 2, S * 0.17 - o.gap * 0.3)]; for (let i = 0; i < 6; i++) { const a = (-90 + i * 60) * DEG; cs.push(circleCell(W / 2 + Math.cos(a) * S * 0.335, H / 2 + Math.sin(a) * S * 0.335, S * 0.15 - o.gap * 0.3)); } return { cells: cs }; } },
  { id: 'honey', name: 'Tổ ong', n: 7, group: 'shape', build: (W, H, o) => { const { S } = sq(W, H, o), r = S / 5.25, cs = [[0, 0]]; for (let i = 0; i < 6; i++) { const a = i * 60 * DEG; cs.push([Math.cos(a) * Math.sqrt(3) * r, Math.sin(a) * Math.sqrt(3) * r]); } return { cells: cs.map(([x, y]) => polyCell(insetPoly(hexPts(W / 2 + x, H / 2 + y, r), o.gap / 2), o.rv * r * 0.4)) }; } },
  { id: 'puzzle4', name: 'Ghép hình 4', n: 4, group: 'shape', build: (W, H, o) => buildPuzzle(2, 2, W, H, o) },
  { id: 'puzzle6', name: 'Ghép hình 6', n: 6, group: 'shape', build: (W, H, o) => (W >= H ? buildPuzzle(3, 2, W, H, o) : buildPuzzle(2, 3, W, H, o)) },
  { id: 'puzzle9', name: 'Ghép hình 9', n: 9, group: 'shape', build: (W, H, o) => buildPuzzle(3, 3, W, H, o) },
  { id: 'star1', name: 'Ngôi sao', n: 1, group: 'shape', build: (W, H, o) => { const { S } = sq(W, H, o), R = S / 1.902; return { cells: [polyCell(starPts(W / 2, H / 2 + R * 0.0955, R, R * 0.45), o.rv * R * 0.15)] }; } },
  { id: 'star5', name: 'Sao 5 cánh', n: 5, group: 'shape', build: (W, H, o) => {
    const { S } = sq(W, H, o), R = S / 1.902, cx = W / 2, cy = H / 2 + R * 0.0955, pts = starPts(cx, cy, R, R * 0.45), cells = [];
    for (let i = 0; i < 5; i++) cells.push(polyCell(insetPoly([[cx, cy], pts[(2 * i + 9) % 10], pts[2 * i], pts[2 * i + 1]], o.gap / 2), o.rv * R * 0.1));
    return { cells };
  } },

  // ── Vui nhộn ──
  { id: 'pol1', name: 'Polaroid', n: 1, group: 'fun', build: (W, H) => buildCards([[0.5, 0.5, -3, 0.68]], W, H, 'polaroid') },
  { id: 'pol3', name: 'Polaroid 3', n: 3, group: 'fun', build: (W, H) => buildCards([[0.3, 0.3, -8, 0.42], [0.7, 0.38, 7, 0.42], [0.44, 0.72, -3, 0.42]], W, H, 'polaroid') },
  { id: 'pol4', name: 'Polaroid 4', n: 4, group: 'fun', build: (W, H) => buildCards([[0.28, 0.27, -7, 0.38], [0.72, 0.29, 6, 0.38], [0.29, 0.73, 5, 0.38], [0.71, 0.72, -6, 0.38]], W, H, 'polaroid') },
  { id: 'inst4', name: 'Ảnh lấy liền 4', n: 4, group: 'fun', build: (W, H, o) => buildInstant(2, 2, W, H, o) },
  { id: 'inst6', name: 'Ảnh lấy liền 6', n: 6, group: 'fun', build: (W, H, o) => (W >= H ? buildInstant(3, 2, W, H, o) : buildInstant(2, 3, W, H, o)) },
  { id: 'film3', name: 'Cuộn phim 3', n: 3, group: 'fun', build: (W, H, o) => buildFilm(3, W, H, o) },
  { id: 'film4', name: 'Cuộn phim 4', n: 4, group: 'fun', build: (W, H, o) => buildFilm(4, W, H, o) },
  { id: 'booth4', name: 'Photobooth', n: 4, group: 'fun', build: (W, H, o) => buildBooth(4, 1, W, H, o) },
  { id: 'booth6', name: 'Photobooth đôi', n: 6, group: 'fun', build: (W, H, o) => buildBooth(3, 2, W, H, o) },
  { id: 'scrap3', name: 'Sổ tay 3', n: 3, group: 'fun', build: (W, H) => buildCards([
    [0.34, 0.29, -6, 0.54, 0.4, [{ x: 0, y: -0.5, rot: 3 }]],
    [0.67, 0.53, 5, 0.42, 0.54, [{ x: -0.5, y: -0.5, rot: -42, len: 0.36 }, { x: 0.5, y: 0.5, rot: -42, len: 0.36 }]],
    [0.36, 0.77, -3, 0.52, 0.36, [{ x: -0.5, y: -0.5, rot: -38, len: 0.36 }, { x: 0.5, y: -0.5, rot: 38, len: 0.36 }]],
  ], W, H, 'print') },
  { id: 'scrap4', name: 'Sổ tay 4', n: 4, group: 'fun', build: (W, H) => buildCards([
    [0.3, 0.27, -5, 0.46, 0.36, [{ x: 0, y: -0.5, rot: -4 }]],
    [0.72, 0.31, 6, 0.38, 0.46, [{ x: 0, y: -0.5, rot: 5 }]],
    [0.29, 0.71, 4, 0.4, 0.5, [{ x: -0.5, y: -0.5, rot: -40, len: 0.34 }, { x: 0.5, y: -0.5, rot: 40, len: 0.34 }]],
    [0.71, 0.74, -4, 0.46, 0.34, [{ x: 0, y: -0.5, rot: 2 }]],
  ], W, H, 'print') },
  { id: 'stack3', name: 'Xếp chồng', n: 3, group: 'fun', build: (W, H) => buildCards([[0.5, 0.5, -11, 0.56, 0.7], [0.5, 0.5, 8, 0.56, 0.7], [0.5, 0.5, -1.5, 0.56, 0.7]], W, H, 'print') },
  { id: 'fan5', name: 'Xoè quạt', n: 5, group: 'fun', build: (W, H) => {
    const m = Math.min(W, H), Rr = 0.55 * m, spec = [];
    [-30, -15, 0, 15, 30].forEach((a) => spec.push([(W / 2 + Math.sin(a * DEG) * Rr) / W, (H / 2 + Rr - Math.cos(a * DEG) * Rr) / H, a, 0.46, 0.6]));
    return buildCards(spec, W, H, 'print');
  } },
];

export const LAYOUTS = LAYOUT_DEFS.map(({ id, name, n, group }) => ({ id, name, n, group }));
const LAYOUT_BY_ID = new Map(LAYOUT_DEFS.map((l) => [l.id, l]));

function opts(spacing, radius) {
  return { gap: clamp(spacing, 0, 1) * 48, rv: clamp(radius, 0, 1), radius: clamp(radius, 0, 1) * 80 };
}

function buildGeo(layoutId, aspect, spacing, radius) {
  const def = LAYOUT_BY_ID.get(layoutId) || LAYOUT_DEFS[0];
  const A = aspect > 0 ? aspect : 1;
  const W = A >= 1 ? REF : REF * A, H = A >= 1 ? REF / A : REF;
  const g = def.build(W, H, opts(spacing, radius));
  return { def, W, H, ...g, decorate: g.decorate || (def.decorate ? (ctx, w, h, ph, k) => def.decorate(ctx, w, h, ph, k) : null) };
}

// ───────────────────────────── painting ─────────────────────────────

function drawCover(ctx, img, iw, ih, w, h, cs) {
  const s0 = Math.max(w / iw, h / ih), sc = s0 * (cs.zoom || 1), dw = iw * sc, dh = ih * sc;
  const ox = clamp(cs.panX || 0, -1, 1) * (dw - w) / 2, oy = clamp(cs.panY || 0, -1, 1) * (dh - h) / 2;
  ctx.drawImage(img, -dw / 2 + ox, -dh / 2 + oy, dw, dh);
}

function cellTransform(ctx, c) { ctx.translate(c.cx, c.cy); if (c.rot) ctx.rotate(c.rot); }

function paint(ctx, k, geo, st, opt = {}) {
  const { W, H } = geo;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (opt.bgImage) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(opt.bgImage, 0, 0); ctx.setTransform(k, 0, 0, k, 0, 0); }
  else drawBackground(ctx, W, H, st.background);
  if (geo.decorate) { ctx.save(); geo.decorate(ctx, W, H, 'under', k); ctx.restore(); }
  if (geo.back) { ctx.save(); geo.back(ctx, k, st); ctx.restore(); }

  let tctx = ctx, layer = null;
  if (geo.layered) {
    layer = opt.layer && opt.layer.width === ctx.canvas.width && opt.layer.height === ctx.canvas.height ? opt.layer : mkCanvas(ctx.canvas.width, ctx.canvas.height);
    tctx = layer.getContext('2d');
    tctx.setTransform(1, 0, 0, 1, 0, 0); tctx.clearRect(0, 0, layer.width, layer.height);
    tctx.setTransform(k, 0, 0, k, 0, 0); tctx.imageSmoothingEnabled = true; tctx.imageSmoothingQuality = 'high';
  }
  const cells = geo.cells;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i], cs = st.cells[i] || {}, p = cs.photo ?? -1;
    const img = p >= 0 && opt.img ? opt.img(p) : null;
    tctx.save(); cellTransform(tctx, c);
    if (c.under) { tctx.save(); c.under(tctx, k, st); tctx.restore(); }
    tctx.save();
    for (const cp of c.clips) tctx.clip(cp);
    if (img) { const d = opt.dims(p); drawCover(tctx, img, d[0], d[1], c.w, c.h, cs); }
    else {
      tctx.fillStyle = opt.emptyFill || 'rgba(128,128,140,0.24)';
      tctx.fillRect(-c.w / 2 - 2, -c.h / 2 - 2, c.w + 4, c.h + 4);
      if (opt.editor) {
        const px = opt.px, arm = Math.min(10 * px, Math.min(c.w, c.h) * 0.2);
        tctx.fillStyle = 'rgba(255,255,255,0.72)'; tctx.beginPath(); tctx.arc(0, 0, arm * 1.7, 0, TAU); tctx.fill();
        tctx.strokeStyle = 'rgba(90,90,100,0.9)'; tctx.lineWidth = 2 * px; tctx.lineCap = 'round';
        tctx.beginPath(); tctx.moveTo(-arm, 0); tctx.lineTo(arm, 0); tctx.moveTo(0, -arm); tctx.lineTo(0, arm); tctx.stroke();
      }
    }
    tctx.restore();
    if (c.over) { tctx.save(); c.over(tctx, k, st); tctx.restore(); }
    tctx.restore();
  }
  if (layer) {
    const gap = (st._gap || 0);
    for (const c of cells) {
      tctx.save(); cellTransform(tctx, c); tctx.clip(c.clips[0]);
      if (gap >= 1.5) { tctx.globalCompositeOperation = 'destination-out'; tctx.lineWidth = gap; tctx.strokeStyle = '#000'; }
      else { tctx.lineWidth = 1.6; tctx.strokeStyle = 'rgba(255,255,255,0.75)'; }
      tctx.stroke(c.clips[0]); tctx.restore();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(layer, 0, 0); ctx.setTransform(k, 0, 0, k, 0, 0);
  }
  if (geo.front) { ctx.save(); geo.front(ctx, k, st); ctx.restore(); }
  if (geo.decorate) { ctx.save(); geo.decorate(ctx, W, H, 'over', k); ctx.restore(); }

  if (opt.editor) {
    const px = opt.px;
    const outline = (i, color, lw, fill) => {
      const c = cells[i]; if (!c) return;
      ctx.save(); cellTransform(ctx, c);
      for (const cp of c.clips) ctx.clip(cp);
      if (fill) { ctx.fillStyle = fill; ctx.fillRect(-c.w / 2 - 2, -c.h / 2 - 2, c.w + 4, c.h + 4); }
      ctx.strokeStyle = color; ctx.lineWidth = lw * 2;
      for (const cp of c.clips) ctx.stroke(cp);
      ctx.restore();
    };
    if (opt.swapFrom >= 0) outline(opt.swapFrom, 'rgba(255,255,255,0.9)', 2 * px, 'rgba(0,0,0,0.35)');
    if (opt.swapTo >= 0) outline(opt.swapTo, opt.accent, 3 * px, 'rgba(245,184,61,0.25)');
    if (opt.sel >= 0 && opt.sel !== opt.swapTo) outline(opt.sel, opt.accent, 2.5 * px);
  }
}

// ───────────────────────────── thumbnails ─────────────────────────────

export function layoutThumb(id, size = 64) {
  const dpr = Math.min((typeof devicePixelRatio === 'number' && devicePixelRatio) || 1, 3);
  const cv = mkCanvas(size * dpr, size * dpr);
  cv.style.width = cv.style.height = size + 'px';
  const geo = buildGeo(id, 1, 0.3, 0.1);
  const st = { background: geo.def.bg || DEFAULT_BACKGROUND, cells: geo.cells.map(() => ({ photo: -1 })), caption: '', _gap: opts(0.3, 0).gap };
  paint(cv.getContext('2d'), cv.width / geo.W, geo, st, { emptyFill: geo.def.bg ? 'rgba(235,235,240,0.9)' : '#c7c7cd' });
  return cv;
}

// ───────────────────────────── editor ─────────────────────────────

const newCell = () => ({ photo: -1, panX: 0, panY: 0, zoom: 1, auto: false });

export class CollageEditor {
  constructor(containerEl, { onChange, onPickCell, onSelect } = {}) {
    this.el = containerEl;
    this.onChange = typeof onChange === 'function' ? onChange : () => {};
    this.onPickCell = typeof onPickCell === 'function' ? onPickCell : () => {};
    this.onSelect = typeof onSelect === 'function' ? onSelect : () => {};
    this.photos = []; this._dims = []; this._cache = new WeakMap();
    this.state = { layout: 'g4', aspect: 1, spacing: 0.25, radius: 0, background: { ...DEFAULT_BACKGROUND }, caption: '', cells: [] };
    this.sel = -1; this._g = null; this._ptrs = new Map(); this._raf = 0; this._lp = 0;
    this._bg = null; this._bgKey = ''; this._layer = null;
    this._hctx = mkCanvas(1, 1).getContext('2d');

    const cv = this.canvas = document.createElement('canvas');
    Object.assign(cv.style, { position: 'absolute', touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', webkitTouchCallout: 'none', display: 'block' });
    cv.setAttribute('aria-label', 'Ghép ảnh');
    this.ctx = cv.getContext('2d');
    containerEl.appendChild(cv);

    this._onDown = this._onDown.bind(this); this._onMove = this._onMove.bind(this); this._onUp = this._onUp.bind(this);
    this._prevent = (e) => e.preventDefault();
    cv.addEventListener('pointerdown', this._onDown);
    cv.addEventListener('pointermove', this._onMove);
    cv.addEventListener('pointerup', this._onUp);
    cv.addEventListener('pointercancel', this._onUp);
    cv.addEventListener('contextmenu', this._prevent);
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) cv.addEventListener(ev, this._prevent);
    cv.addEventListener('touchstart', this._prevent, { passive: false });
    cv.addEventListener('touchmove', this._prevent, { passive: false });

    this._rebuild(); this._syncCells(); this._assign();
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(containerEl);
    this._resize();
  }

  // ── public API ──
  setPhotos(list) {
    const old = this.photos, next = Array.from(list || []);
    for (const cs of this.state.cells) {
      if (cs.photo < 0) continue;
      const ni = next.indexOf(old[cs.photo]);
      if (ni < 0) Object.assign(cs, newCell()); else cs.photo = ni;
    }
    this.photos = next;
    this._dims = next.map((p) => [p.naturalWidth || p.width || 1, p.naturalHeight || p.height || 1]);
    this._assign(); this._req(); this.onChange();
  }
  getPhotoCount() { return this.photos.length; }
  setCellPhoto(i, photoIndex) {
    const cs = this.state.cells[i]; if (!cs) return;
    Object.assign(cs, newCell(), { photo: photoIndex >= 0 && photoIndex < this.photos.length ? photoIndex : -1 });
    this._assign(); this._req(); this.onChange();
  }
  setLayout(id) {
    if (!LAYOUT_BY_ID.has(id)) return;
    const seq = [], seen = new Set();
    for (const cs of this.state.cells) if (cs.photo >= 0 && !cs.auto && !seen.has(cs.photo)) { seq.push(cs.photo); seen.add(cs.photo); }
    for (let i = 0; i < this.photos.length; i++) if (!seen.has(i)) seq.push(i);
    const def = LAYOUT_BY_ID.get(id), prevDef = LAYOUT_BY_ID.get(this.state.layout);
    this.state.layout = id;
    if (def.bg) this.state.background = JSON.parse(JSON.stringify(def.bg));
    else if (prevDef && prevDef.bg && JSON.stringify(this.state.background) === JSON.stringify(prevDef.bg)) this.state.background = { ...DEFAULT_BACKGROUND };
    this._rebuild();
    this.state.cells = this.geo.cells.map((_, i) => ({ ...newCell(), photo: i < seq.length ? seq[i] : -1 }));
    if (this.sel >= this.state.cells.length) this.sel = -1;
    this._assign(); this._req(); this.onChange();
  }
  setAspect(r) { r = Number(r); if (!(r > 0.1 && r < 10)) return; this.state.aspect = r; this._rebuild(); this._resize(); this.onChange(); }
  setSpacing(v) { this.state.spacing = clamp(+v || 0, 0, 1); this._rebuild(); this._req(); this.onChange(); }
  setRadius(v) { this.state.radius = clamp(+v || 0, 0, 1); this._rebuild(); this._req(); this.onChange(); }
  setBackground(bg) { if (!bg || !bg.type) return; this.state.background = JSON.parse(JSON.stringify(bg)); this._req(); this.onChange(); }
  setCaption(text) { this.state.caption = String(text || '').slice(0, 60); this._req(); this.onChange(); }
  getState() { return JSON.parse(JSON.stringify(this.state)); }
  setState(s) {
    if (!s) return;
    const st = this.state;
    if (LAYOUT_BY_ID.has(s.layout)) st.layout = s.layout;
    if (s.aspect > 0) st.aspect = s.aspect;
    if (typeof s.spacing === 'number') st.spacing = clamp(s.spacing, 0, 1);
    if (typeof s.radius === 'number') st.radius = clamp(s.radius, 0, 1);
    if (s.background && s.background.type) st.background = JSON.parse(JSON.stringify(s.background));
    st.caption = typeof s.caption === 'string' ? s.caption : '';
    this._rebuild();
    st.cells = this.geo.cells.map((_, i) => {
      const c = (s.cells || [])[i] || {};
      return { photo: Number.isInteger(c.photo) && c.photo >= 0 && c.photo < this.photos.length ? c.photo : -1,
        panX: clamp(+c.panX || 0, -1, 1), panY: clamp(+c.panY || 0, -1, 1), zoom: clamp(+c.zoom || 1, 1, 4), auto: !!c.auto };
    });
    if (this.sel >= st.cells.length) this.sel = -1;
    this._assign(); this._resize();
  }
  selectCell(i) { i = Number.isInteger(i) && i >= 0 && i < this.geo.cells.length ? i : -1; if (i !== this.sel) { this.sel = i; this.onSelect(i); } this._req(); }
  getSelectedCell() { return this.sel; }
  getLayout() { return LAYOUT_BY_ID.get(this.state.layout); }

  async render(maxSide = 3000) {
    const { W, H } = this.geo;
    let w, h;
    if (W >= H) { w = maxSide; h = Math.round(maxSide * H / W); } else { h = maxSide; w = Math.round(maxSide * W / H); }
    if (w * h > MAX_PIXELS) { const f = Math.sqrt(MAX_PIXELS / (w * h)); w = Math.floor(w * f); h = Math.floor(h * f); }
    const cv = mkCanvas(w, h);
    paint(cv.getContext('2d'), w / W, this.geo, this._paintState(), { img: (i) => this.photos[i], dims: (i) => this._dims[i] });
    return cv;
  }

  destroy() {
    cancelAnimationFrame(this._raf); clearTimeout(this._lp);
    this._ro && this._ro.disconnect();
    const cv = this.canvas;
    cv.removeEventListener('pointerdown', this._onDown); cv.removeEventListener('pointermove', this._onMove);
    cv.removeEventListener('pointerup', this._onUp); cv.removeEventListener('pointercancel', this._onUp);
    cv.removeEventListener('contextmenu', this._prevent);
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'touchstart', 'touchmove']) cv.removeEventListener(ev, this._prevent);
    this._removeFloat(); cv.remove();
    this.photos = []; this._cache = new WeakMap(); this._bg = this._layer = null;
  }

  // ── internals ──
  _paintState() { return { ...this.state, _gap: opts(this.state.spacing, 0).gap }; }
  _rebuild() { const s = this.state; this.geo = buildGeo(s.layout, s.aspect, s.spacing, s.radius); this._syncCells(); }
  _syncCells() {
    const n = this.geo.cells.length, cs = this.state.cells;
    while (cs.length < n) cs.push(newCell());
    cs.length = n;
  }
  _assign() {
    const cells = this.state.cells, n = this.photos.length, def = this.geo.def;
    for (const cs of cells) if (cs.auto || cs.photo >= n) Object.assign(cs, newCell());
    const used = new Set(cells.filter((c) => c.photo >= 0).map((c) => c.photo));
    const unused = []; for (let i = 0; i < n; i++) if (!used.has(i)) unused.push(i);
    const order = cells.map((_, i) => i).filter((i) => cells[i].photo < 0);
    if (this.sel >= 0 && cells[this.sel] && cells[this.sel].photo < 0) { order.splice(order.indexOf(this.sel), 1); order.unshift(this.sel); }
    for (const i of order) { if (!unused.length) break; cells[i].photo = unused.shift(); }
    if (n > 0 && cells.length > def.n) {
      for (let i = 0; i < cells.length; i++) if (cells[i].photo < 0) Object.assign(cells[i], newCell(), { photo: i % n, auto: true });
    }
  }
  _resize() {
    const r = this.el.getBoundingClientRect();
    const aw = Math.max(10, r.width - 2 * PAD), ah = Math.max(10, r.height - 2 * PAD), A = this.geo.W / this.geo.H;
    let w, h; if (aw / ah > A) { h = ah; w = h * A; } else { w = aw; h = w / A; }
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cv = this.canvas;
    Object.assign(cv.style, { left: `${(r.width - w) / 2}px`, top: `${(r.height - h) / 2}px`, width: `${w}px`, height: `${h}px` });
    const pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    this._cssW = w; this._dpr = dpr;
    this._draw();
  }
  _req() { if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); }); }
  _accent() { return (getComputedStyle(this.el).getPropertyValue('--accent') || '').trim() || '#f5b83d'; }
  _cached(i) {
    const src = this.photos[i]; if (!src) return null;
    const [iw, ih] = this._dims[i], long = Math.max(iw, ih);
    const T = clamp(Math.round(Math.max(this.canvas.width, this.canvas.height) * 1.25), 256, 2048);
    if (long <= T * 1.15) return src;
    let e = this._cache.get(src);
    if (!e || Math.abs(e.T - T) / T > 0.3) {
      const f = T / long, c = mkCanvas(iw * f, ih * f), x = c.getContext('2d');
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
      e = { T, c }; this._cache.set(src, e);
    }
    return e.c;
  }
  _draw() {
    const cv = this.canvas, ctx = this.ctx; if (!cv.width) return;
    const k = cv.width / this.geo.W, st = this._paintState();
    const key = JSON.stringify(st.background) + cv.width + 'x' + cv.height + '/' + this.geo.W.toFixed(2);
    if (key !== this._bgKey) {
      this._bg = this._bg && this._bg.width === cv.width && this._bg.height === cv.height ? this._bg : mkCanvas(cv.width, cv.height);
      const b = this._bg.getContext('2d'); b.setTransform(k, 0, 0, k, 0, 0); drawBackground(b, this.geo.W, this.geo.H, st.background);
      this._bgKey = key;
    }
    if (this.geo.layered && (!this._layer || this._layer.width !== cv.width || this._layer.height !== cv.height)) this._layer = mkCanvas(cv.width, cv.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    const g = this._g;
    paint(ctx, k, this.geo, st, {
      editor: true, img: (i) => this._cached(i), dims: (i) => this._dims[i], bgImage: this._bg, layer: this._layer,
      px: this.geo.W / this._cssW, accent: this._accent(), sel: this.sel,
      swapFrom: g && g.type === 'swap' ? g.cell : -1, swapTo: g && g.type === 'swap' ? g.target : -1,
    });
  }
  _pt(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * this.geo.W, y: (e.clientY - r.top) / r.height * this.geo.H };
  }
  _local(c, x, y) {
    const dx = x - c.cx, dy = y - c.cy, co = Math.cos(c.rot || 0), si = Math.sin(c.rot || 0);
    return { x: dx * co + dy * si, y: -dx * si + dy * co };
  }
  _hit(x, y) {
    const cells = this.geo.cells, h = this._hctx;
    for (let i = cells.length - 1; i >= 0; i--) {
      const c = cells[i], p = this._local(c, x, y);
      if (c.hit ? h.isPointInPath(c.hit, p.x, p.y) : c.clips.every((cp) => h.isPointInPath(cp, p.x, p.y))) return i;
    }
    return -1;
  }
  _has(i) { const cs = this.state.cells[i]; return !!cs && cs.photo >= 0; }
  _maxOff(i, zoom) {
    const c = this.geo.cells[i], cs = this.state.cells[i], [iw, ih] = this._dims[cs.photo];
    const sc = Math.max(c.w / iw, c.h / ih) * (zoom ?? cs.zoom);
    return [(iw * sc - c.w) / 2, (ih * sc - c.h) / 2];
  }
  _getOff(i) { const cs = this.state.cells[i], [mx, my] = this._maxOff(i); return [cs.panX * mx, cs.panY * my]; }
  _setOff(i, ox, oy, zoom) {
    const cs = this.state.cells[i];
    if (zoom != null) cs.zoom = zoom;
    const [mx, my] = this._maxOff(i);
    cs.panX = mx > 1e-6 ? clamp(ox / mx, -1, 1) : 0; cs.panY = my > 1e-6 ? clamp(oy / my, -1, 1) : 0;
    cs.auto = false;
  }

  _onDown(e) {
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const p = this._pt(e);
    this._ptrs.set(e.pointerId, { ...p, cx: e.clientX, cy: e.clientY });
    if (this._ptrs.size === 1) {
      const i = this._hit(p.x, p.y);
      this._g = { type: 'pending', cell: i, sx: e.clientX, sy: e.clientY, last: p, id: e.pointerId };
      clearTimeout(this._lp);
      if (i >= 0 && this._has(i)) this._lp = setTimeout(() => this._startSwap(), LONG_PRESS_MS);
    } else if (this._ptrs.size === 2) {
      clearTimeout(this._lp);
      const g = this._g;
      if (!g || g.type === 'swap' || g.type === 'done') return;
      const [a, b] = [...this._ptrs.values()];
      const i = g.cell >= 0 ? g.cell : this._hit((a.x + b.x) / 2, (a.y + b.y) / 2);
      if (i >= 0 && this._has(i)) this._startPinch(i, g.changed); else this._g = { type: 'done', changed: g.changed };
    }
  }
  _startPinch(i, changed) {
    const [a, b] = [...this._ptrs.values()], c = this.geo.cells[i];
    const m = this._local(c, (a.x + b.x) / 2, (a.y + b.y) / 2);
    this._g = { type: 'pinch', cell: i, d0: Math.max(1e-3, Math.hypot(a.x - b.x, a.y - b.y)), z0: this.state.cells[i].zoom, m0: m, o0: this._getOff(i), changed };
    this.selectCell(i);
  }
  _onMove(e) {
    const pt = this._ptrs.get(e.pointerId); if (!pt) return;
    const p = this._pt(e); Object.assign(pt, p, { cx: e.clientX, cy: e.clientY });
    const g = this._g; if (!g) return;
    if (g.type === 'pending') {
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < TAP_SLOP) return;
      clearTimeout(this._lp);
      if (g.cell >= 0 && this._has(g.cell)) { g.type = 'pan'; if (this.sel !== g.cell) this.selectCell(g.cell); }
      else { g.type = 'done'; return; }
    }
    if (g.type === 'pan' && e.pointerId === g.id) {
      const c = this.geo.cells[g.cell], co = Math.cos(c.rot || 0), si = Math.sin(c.rot || 0);
      const dx = p.x - g.last.x, dy = p.y - g.last.y, lx = dx * co + dy * si, ly = -dx * si + dy * co;
      const [ox, oy] = this._getOff(g.cell);
      this._setOff(g.cell, ox + lx, oy + ly);
      g.last = p; g.changed = true; this._req();
    } else if (g.type === 'pinch' && this._ptrs.size >= 2) {
      const [a, b] = [...this._ptrs.values()], c = this.geo.cells[g.cell];
      const d = Math.hypot(a.x - b.x, a.y - b.y), m = this._local(c, (a.x + b.x) / 2, (a.y + b.y) / 2);
      const z = clamp(g.z0 * d / g.d0, 1, 4), r = z / g.z0;
      this._setOff(g.cell, m.x - (g.m0.x - g.o0[0]) * r, m.y - (g.m0.y - g.o0[1]) * r, z);
      g.changed = true; this._req();
    } else if (g.type === 'swap') {
      this._moveFloat(e.clientX, e.clientY);
      const t = this._hit(p.x, p.y), tt = t === g.cell ? -1 : t;
      if (tt !== g.target) { g.target = tt; this._req(); }
    }
  }
  _onUp(e) {
    if (!this._ptrs.has(e.pointerId)) return;
    this._ptrs.delete(e.pointerId);
    clearTimeout(this._lp);
    const g = this._g;
    if (g) {
      if (g.type === 'pending') {
        if (e.type === 'pointerup') {
          this.selectCell(g.cell);
          if (g.cell >= 0 && !this._has(g.cell)) this.onPickCell(g.cell);
        }
      } else if (g.type === 'swap') {
        this._removeFloat();
        if (e.type === 'pointerup' && g.target >= 0) {
          const cs = this.state.cells, A = cs[g.cell], B = cs[g.target];
          cs[g.cell] = { ...B, auto: false }; cs[g.target] = { ...A, auto: false };
          this.sel = g.target; this.onSelect(g.target);
          g.type = 'done'; this._req(); this.onChange();
        }
        g.type = 'done'; this._req();
      } else if ((g.type === 'pan' || g.type === 'pinch') && g.changed) {
        g.changed = false; this.onChange();
      } else if (g.type === 'done' && g.changed) { g.changed = false; this.onChange(); }
      if (g.type !== 'done') this._g = { type: 'done' };
    }
    if (this._ptrs.size === 0) { this._g = null; this._req(); }
  }
  _startSwap() {
    const g = this._g; if (!g || g.type !== 'pending' || !this._has(g.cell)) return;
    g.type = 'swap'; g.target = -1;
    if (navigator.vibrate) try { navigator.vibrate(12); } catch (_) { /* ignore */ }
    const S = 76, dpr = this._dpr || 1, f = mkCanvas(S * dpr, S * dpr), x = f.getContext('2d');
    const img = this._cached(this.state.cells[g.cell].photo), [iw, ih] = this._dims[this.state.cells[g.cell].photo];
    const s = Math.max(f.width / iw, f.height / ih);
    x.imageSmoothingQuality = 'high'; x.drawImage(img, (f.width - iw * s) / 2, (f.height - ih * s) / 2, iw * s, ih * s);
    Object.assign(f.style, { position: 'absolute', width: S + 'px', height: S + 'px', borderRadius: '14px', pointerEvents: 'none', zIndex: 5,
      boxShadow: '0 8px 24px rgba(0,0,0,.45)', border: `2px solid ${this._accent()}`, opacity: '0.95', transform: 'scale(1.08)', transition: 'transform .12s' });
    this._float = f; this.el.appendChild(f);
    const pt = this._ptrs.get(g.id); if (pt) this._moveFloat(pt.cx, pt.cy);
    this._req();
  }
  _moveFloat(cx, cy) {
    if (!this._float) return;
    const r = this.el.getBoundingClientRect();
    this._float.style.left = `${cx - r.left - 38}px`; this._float.style.top = `${cy - r.top - 38 - 44}px`;
  }
  _removeFloat() { if (this._float) { this._float.remove(); this._float = null; } }
}
