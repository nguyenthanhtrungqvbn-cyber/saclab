// decor.js — Khung ảnh trang trí (vẽ hoàn toàn bằng Canvas 2D, không ảnh ngoài).
// Vanilla ES module, không phụ thuộc. Mọi kích thước tính theo tỉ lệ min(W,H) nên
// preview 600 px và xuất 5000 px trông giống hệt nhau; ngẫu nhiên có seed cố định.
//
// Cách dùng (host):
//   const g = decorGeom(id, photoW, photoH);          // kích thước khung ra + vị trí ảnh
//   canvas.width = g.W; canvas.height = g.H;
//   drawDecorUnder(ctx, id, g, opts);
//   ctx.save(); applyClip(ctx, g); ctx.drawImage(photo, g.x, g.y, g.w, g.h); ctx.restore();
//   drawDecorOver(ctx, id, g, opts);
// Hoặc gọn hơn: composeDecor(id, photo, opts) -> HTMLCanvasElement.

const TAU = Math.PI * 2;
export const DECOR_MAX_PIXELS = 16_000_000; // trần diện tích (giới hạn canvas iOS ~16.7 MP)

export const DECOR_GROUPS = [
  { id: 'hot', name: 'Nổi bật' },
  { id: 'classic', name: 'Cổ điển' },
  { id: 'shape', name: 'Hình dạng' },
  { id: 'nature', name: 'Hoa lá' },
  { id: 'event', name: 'Sự kiện' },
  { id: 'cute', name: 'Dễ thương' },
];

/* ============================== tiện ích ============================== */
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = (typeof seed === 'string' ? hashStr(seed) : seed) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lerp = (a, b, t) => a + (b - a) * t;
function parseColor(c) {
  if (!c) return null;
  if (Array.isArray(c)) return c.slice(0, 3);
  c = String(c).trim();
  if (c[0] === '#') {
    let h = c.slice(1);
    if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split('').map((x) => x + x).join('');
    if (h.length >= 6) { const n = parseInt(h.slice(0, 6), 16); if (!Number.isNaN(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    return null;
  }
  const m = c.match(/rgba?\(([^)]+)\)/i);
  if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); if (p.length >= 3 && p.every((v) => !Number.isNaN(v))) return p.slice(0, 3); }
  return null;
}
const rgb = (a, al = 1) => {
  const r = Math.round(a[0]), g = Math.round(a[1]), b = Math.round(a[2]);
  return al >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${al})`;
};
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const shade = (c, t) => (t >= 0 ? mix(c, [255, 255, 255], t) : mix(c, [0, 0, 0], -t));
const C = (hex) => parseColor(hex);
const tintOf = (o, def) => parseColor(o && o.color) || parseColor(def);
const sc = (c, t, al) => rgb(shade(c, t), al);

/** shadow theo hệ toạ độ hiện tại (shadowBlur/offset không bị transform scale). */
function shadow(ctx, blur, dy, color, dx = 0) {
  const t = ctx.getTransform ? ctx.getTransform() : { a: 1, b: 0 };
  const s = Math.hypot(t.a, t.b) || 1;
  ctx.shadowColor = color; ctx.shadowBlur = blur * s; ctx.shadowOffsetX = dx * s; ctx.shadowOffsetY = dy * s;
}
function noShadow(ctx) { ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }

const SERIF = '"Times New Roman", "Noto Serif", Times, serif'; // đủ dấu tiếng Việt trên Windows/iOS/Android
const HAND = '"Segoe Print", "Bradley Hand", "Noteworthy", "Comic Sans MS", cursive';
const SANS = '-apple-system, "SF Pro Text", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const MONO = '"Courier New", Menlo, ui-monospace, monospace';

/** chữ căn giữa, tự thu nhỏ cho vừa maxW. */
function text(ctx, str, cx, cy, size, maxW, family, fill, { weight = '', style = '', stroke = null, strokeW = 0, sh = null, letter = 0 } = {}) {
  if (!str) return;
  ctx.save();
  let fs = size;
  const setF = () => { ctx.font = `${style} ${weight} ${fs}px ${family}`.trim(); };
  setF();
  const measure = () => ctx.measureText(str).width + letter * fs * (str.length - 1);
  let mw = measure();
  if (mw > maxW) { fs *= maxW / mw; setF(); mw = measure(); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (sh) shadow(ctx, sh[0], sh[1], sh[2]);
  const paint = (fn) => {
    if (!letter) { fn(str, cx, cy); return; }
    let xx = cx - mw / 2; ctx.textAlign = 'left';
    for (const ch of str) { fn(ch, xx, cy); xx += ctx.measureText(ch).width + letter * fs; }
  };
  if (stroke) { ctx.lineJoin = 'round'; ctx.strokeStyle = stroke; ctx.lineWidth = strokeW; paint((s, a, b) => ctx.strokeText(s, a, b)); noShadow(ctx); }
  ctx.fillStyle = typeof fill === 'function' ? fill(fs) : fill;
  paint((s, a, b) => ctx.fillText(s, a, b));
  ctx.restore();
}

/* ============================== đường path ============================== */
function rrect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
const HEART = (() => {
  const N = 240, pts = []; let lo = 1e9, hi = -1e9;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * TAU;
    const x = 16 * Math.sin(t) ** 3;
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    pts.push([x, y]); lo = Math.min(lo, y); hi = Math.max(hi, y);
  }
  const mid = (lo + hi) / 2;
  return pts.map(([x, y]) => [x / 32, (y - mid) / 32]); // rộng 1, cao ~0.9, tâm hộp = 0
})();
function heartPath(ctx, cx, cy, s) {
  for (let i = 0; i < HEART.length; i++) { const p = HEART[i]; ctx[i ? 'lineTo' : 'moveTo'](cx + p[0] * s, cy + p[1] * s); }
  ctx.closePath();
}
function starPath(ctx, cx, cy, R, r, n = 5, rot = -Math.PI / 2) {
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n, rr = i % 2 ? r : R;
    ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
}
function hexPath(ctx, cx, cy, R) {
  for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i * TAU) / 6; ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * R, cy + Math.sin(a) * R); }
  ctx.closePath();
}
function archPath(ctx, x, y, w, h) {
  const r = w / 2;
  ctx.moveTo(x, y + h); ctx.lineTo(x, y + r); ctx.arc(x + r, y + r, r, Math.PI, 0); ctx.lineTo(x + w, y + h); ctx.closePath();
}
function clipShapePath(ctx, c) {
  switch (c.type) {
    case 'circle': ctx.arc(c.cx, c.cy, c.r, 0, TAU); break;
    case 'heart': heartPath(ctx, c.cx, c.cy, c.s); break;
    case 'hex': hexPath(ctx, c.cx, c.cy, c.r); break;
    case 'arch': archPath(ctx, c.x, c.y, c.w, c.h); break;
    case 'roundrect': rrect(ctx, c.x, c.y, c.w, c.h, c.r); break;
    default: break;
  }
}

/* ============================== hoạ tiết ============================== */
function leaf(ctx, x, y, len, ang, col, { wid = 0.42, vein = true } = {}) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  const w = len * wid;
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.25, -w * 0.95, len * 0.72, -w * 0.72, len, 0);
  ctx.bezierCurveTo(len * 0.72, w * 0.72, len * 0.25, w * 0.95, 0, 0);
  const gr = ctx.createLinearGradient(0, -w / 2, 0, w / 2);
  gr.addColorStop(0, sc(col, 0.18)); gr.addColorStop(0.5, rgb(col)); gr.addColorStop(1, sc(col, -0.22));
  ctx.fillStyle = gr; ctx.fill();
  if (vein) {
    ctx.beginPath(); ctx.moveTo(len * 0.04, 0); ctx.quadraticCurveTo(len * 0.5, -w * 0.06, len * 0.9, 0);
    ctx.strokeStyle = sc(col, 0.4, 0.7); ctx.lineWidth = len * 0.028; ctx.lineCap = 'round'; ctx.stroke();
  }
  ctx.restore();
}
function blossom(ctx, x, y, r, rot, petal, center, { notch = 0, n = 5, stamen = true, round = 0.55, edge = 0.22 } = {}) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const gr = ctx.createRadialGradient(0, 0, r * 0.05, 0, 0, r);
  gr.addColorStop(0, sc(petal, -edge)); gr.addColorStop(0.45, rgb(petal)); gr.addColorStop(1, sc(petal, 0.35));
  ctx.fillStyle = gr; ctx.strokeStyle = sc(petal, -0.25, 0.55); ctx.lineWidth = r * 0.025;
  for (let i = 0; i < n; i++) {
    ctx.save(); ctx.rotate((i / n) * TAU);
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.bezierCurveTo(r * 0.3, -r * round, r * 0.98, -r * round, r * 0.98, -r * 0.1);
    if (notch) { ctx.lineTo(r * (1 - notch), 0); ctx.lineTo(r * 0.98, r * 0.1); } else ctx.quadraticCurveTo(r * 1.04, 0, r * 0.98, r * 0.1);
    ctx.bezierCurveTo(r * 0.98, r * round, r * 0.3, r * round, 0, 0);
    ctx.fill(); ctx.stroke(); ctx.restore();
  }
  if (stamen) {
    ctx.strokeStyle = sc(center, -0.1, 0.9); ctx.lineWidth = r * 0.03; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU + 0.3; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 0.38, Math.sin(a) * r * 0.38); }
    ctx.stroke();
    ctx.fillStyle = sc(center, 0.25);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU + 0.3; ctx.moveTo(Math.cos(a) * r * 0.38 + r * 0.045, Math.sin(a) * r * 0.38); ctx.arc(Math.cos(a) * r * 0.38, Math.sin(a) * r * 0.38, r * 0.045, 0, TAU); }
    ctx.fill();
  }
  ctx.beginPath(); ctx.arc(0, 0, r * 0.14, 0, TAU); ctx.fillStyle = rgb(center); ctx.fill();
  ctx.restore();
}
function bud(ctx, x, y, r, ang, col, sepal = [92, 140, 80]) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.beginPath(); ctx.ellipse(r * 0.55, 0, r * 0.6, r * 0.42, 0, 0, TAU);
  const gr = ctx.createLinearGradient(0, -r * 0.4, 0, r * 0.4);
  gr.addColorStop(0, sc(col, 0.3)); gr.addColorStop(1, sc(col, -0.2));
  ctx.fillStyle = gr; ctx.fill();
  ctx.fillStyle = rgb(sepal);
  ctx.beginPath(); ctx.moveTo(-r * 0.1, 0); ctx.quadraticCurveTo(r * 0.25, -r * 0.45, r * 0.5, -r * 0.18); ctx.quadraticCurveTo(r * 0.2, -r * 0.05, r * 0.5, r * 0.18); ctx.quadraticCurveTo(r * 0.25, r * 0.45, -r * 0.1, 0); ctx.fill();
  ctx.restore();
}
function rose(ctx, x, y, r, col, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const dark = shade(col, -0.42);
  // lớp cánh ngoài
  const g1 = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
  g1.addColorStop(0, sc(col, -0.3)); g1.addColorStop(0.65, rgb(col)); g1.addColorStop(1, sc(col, 0.32));
  ctx.fillStyle = g1; ctx.strokeStyle = rgb(dark, 0.45); ctx.lineWidth = r * 0.03;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    ctx.beginPath(); ctx.ellipse(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.5, r * 0.44, a, 0, TAU); ctx.fill(); ctx.stroke();
  }
  // lớp giữa
  const g2 = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 0.75);
  g2.addColorStop(0, sc(col, -0.35)); g2.addColorStop(0.7, rgb(col)); g2.addColorStop(1, sc(col, 0.25));
  ctx.fillStyle = g2;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.5;
    ctx.beginPath(); ctx.ellipse(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3, r * 0.38, r * 0.32, a, 0, TAU); ctx.fill(); ctx.stroke();
  }
  // lõi xoáy
  ctx.beginPath(); ctx.arc(0, 0, r * 0.4, 0, TAU); ctx.fillStyle = sc(col, -0.2); ctx.fill();
  ctx.lineCap = 'round';
  for (let k = 0; k < 5; k++) {
    const rr = r * (0.08 + k * 0.075), st = k * 2.1;
    ctx.beginPath(); ctx.arc((k % 2 ? 1 : -1) * r * 0.025, 0, rr, st, st + Math.PI * 1.25);
    ctx.strokeStyle = sc(col, 0.3, 0.9); ctx.lineWidth = r * 0.05; ctx.stroke();
    ctx.beginPath(); ctx.arc((k % 2 ? 1 : -1) * r * 0.025, 0, rr - r * 0.03, st + 0.2, st + Math.PI * 1.15);
    ctx.strokeStyle = rgb(dark, 0.8); ctx.lineWidth = r * 0.03; ctx.stroke();
  }
  ctx.restore();
}
function daisy(ctx, x, y, r, rot, petal = [255, 255, 255], center = [247, 190, 40]) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const n = 16;
  ctx.fillStyle = rgb(petal); ctx.strokeStyle = sc(petal, -0.22); ctx.lineWidth = r * 0.02;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    ctx.beginPath(); ctx.ellipse(Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58, r * 0.42, r * 0.1, a, 0, TAU); ctx.fill(); ctx.stroke();
  }
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU;
    ctx.beginPath(); ctx.ellipse(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.36, r * 0.085, a, 0, TAU);
    ctx.fillStyle = sc(petal, -0.06); ctx.fill(); ctx.stroke();
  }
  const gr = ctx.createRadialGradient(-r * 0.06, -r * 0.06, r * 0.02, 0, 0, r * 0.26);
  gr.addColorStop(0, sc(center, 0.35)); gr.addColorStop(0.7, rgb(center)); gr.addColorStop(1, sc(center, -0.3));
  ctx.beginPath(); ctx.arc(0, 0, r * 0.24, 0, TAU); ctx.fillStyle = gr; ctx.fill();
  ctx.fillStyle = sc(center, -0.4, 0.6);
  ctx.beginPath();
  for (let i = 0; i < 14; i++) { const a = i * 2.4, d = r * 0.2 * Math.sqrt((i + 0.5) / 14); ctx.moveTo(Math.cos(a) * d + r * 0.02, Math.sin(a) * d); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.02, 0, TAU); }
  ctx.fill();
  ctx.restore();
}
/** cành cây ngoằn ngoèo; trả về segs/nodes/tips để đặt hoa. */
function grow(rnd, x, y, ang, len, wid, depth, out, spread = 0.55) {
  const n = 3; let cx = x, cy = y, a = ang;
  for (let i = 0; i < n; i++) {
    a += (rnd() - 0.5) * 0.45;
    const l = len / n, nx = cx + Math.cos(a) * l, ny = cy + Math.sin(a) * l;
    const w0 = wid * (1 - (i / n) * 0.45), w1 = wid * (1 - ((i + 1) / n) * 0.45);
    out.segs.push([cx, cy, nx, ny, w0, w1]);
    cx = nx; cy = ny;
    out.nodes.push([cx, cy, a]);
    if (depth > 0 && i < n - 1 && rnd() < 0.6) grow(rnd, cx, cy, a + (rnd() < 0.5 ? -1 : 1) * (spread + rnd() * 0.35), len * 0.45, w1 * 0.6, depth - 1, out, spread);
  }
  if (depth > 0) {
    grow(rnd, cx, cy, a + spread * 0.7, len * 0.55, wid * 0.5, depth - 1, out, spread);
    grow(rnd, cx, cy, a - spread * 0.7, len * 0.5, wid * 0.45, depth - 1, out, spread);
  } else out.tips.push([cx, cy, a]);
  return out;
}
let curG = null; // khung đang vẽ (để giấu gốc cành)
// kéo dài gốc cành ra tới mép ảnh khung, phần đi qua ảnh bị giấu sau ảnh: không lộ đoạn cụt
function branchRoot(ctx, br, col) {
  const g = curG, s0 = br.segs[0];
  if (!g || !s0) return;
  const [x0, y0, x1, y1, w0] = s0;
  const L = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x0 - x1) / L, uy = (y0 - y1) / L;
  const far = Math.hypot(g.W, g.H) * 1.5, ex = x0 + ux * far, ey = y0 + uy * far;
  const nx = -uy, ny = ux, wf = w0 * 1.25;
  ctx.save();
  ctx.beginPath(); ctx.rect(-far, -far, g.W + 2 * far, g.H + 2 * far);
  if (g.clip) { if (typeof g.clip === 'function') g.clip(ctx); else clipShapePath(ctx, g.clip); }
  else ctx.rect(g.x, g.y, g.w, g.h);
  ctx.clip('evenodd');
  ctx.fillStyle = rgb(col);
  ctx.beginPath();
  ctx.moveTo(x0 + nx * w0 / 2, y0 + ny * w0 / 2); ctx.lineTo(ex + nx * wf / 2, ey + ny * wf / 2);
  ctx.lineTo(ex - nx * wf / 2, ey - ny * wf / 2); ctx.lineTo(x0 - nx * w0 / 2, y0 - ny * w0 / 2); ctx.closePath();
  ctx.fill();
  ctx.restore();
}
function drawBranch(ctx, br, col) {
  branchRoot(ctx, br, col);
  ctx.fillStyle = rgb(col);
  ctx.beginPath();
  for (const [x0, y0, x1, y1, w0, w1] of br.segs) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    ctx.moveTo(x0 + nx * w0 / 2, y0 + ny * w0 / 2); ctx.lineTo(x1 + nx * w1 / 2, y1 + ny * w1 / 2);
    ctx.lineTo(x1 - nx * w1 / 2, y1 - ny * w1 / 2); ctx.lineTo(x0 - nx * w0 / 2, y0 - ny * w0 / 2); ctx.closePath();
    ctx.moveTo(x1 + w1 / 2, y1); ctx.arc(x1, y1, w1 / 2, 0, TAU);
  }
  ctx.fill();
  ctx.strokeStyle = sc(col, 0.35, 0.55); ctx.lineCap = 'round';
  for (const [x0, y0, x1, y1, w0, w1] of br.segs) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    ctx.lineWidth = Math.max(w1 * 0.22, 0.0001);
    ctx.beginPath(); ctx.moveTo(x0 + nx * w0 * 0.22, y0 + ny * w0 * 0.22); ctx.lineTo(x1 + nx * w1 * 0.22, y1 + ny * w1 * 0.22); ctx.stroke();
  }
}
function lantern(ctx, x, top, strLen, s, col = [214, 32, 38], gold = [236, 186, 72]) {
  const bw = s, bh = s * 0.82, cy = top + strLen + s * 0.12 + bh / 2;
  // dây
  ctx.strokeStyle = sc(gold, -0.35); ctx.lineWidth = s * 0.025;
  ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, cy - bh / 2); ctx.stroke();
  const capW = bw * 0.46, capH = s * 0.1;
  const goldGrad = (y0, y1) => {
    const g = ctx.createLinearGradient(x - capW / 2, 0, x + capW / 2, 0);
    g.addColorStop(0, sc(gold, -0.45)); g.addColorStop(0.35, sc(gold, 0.45)); g.addColorStop(0.6, rgb(gold)); g.addColorStop(1, sc(gold, -0.5));
    return g;
  };
  // thân
  ctx.save();
  shadow(ctx, s * 0.12, s * 0.04, 'rgba(60,0,0,0.35)');
  ctx.beginPath(); ctx.ellipse(x, cy, bw / 2, bh / 2, 0, 0, TAU);
  const body = ctx.createRadialGradient(x - bw * 0.15, cy - bh * 0.18, s * 0.05, x, cy, bw * 0.58);
  body.addColorStop(0, sc(col, 0.35)); body.addColorStop(0.45, rgb(col)); body.addColorStop(1, sc(col, -0.5));
  ctx.fillStyle = body; ctx.fill();
  ctx.restore();
  // gân dọc
  ctx.save();
  ctx.beginPath(); ctx.ellipse(x, cy, bw / 2, bh / 2, 0, 0, TAU); ctx.clip();
  ctx.strokeStyle = sc(col, -0.45, 0.75); ctx.lineWidth = s * 0.018;
  for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.ellipse(x, cy, (bw / 2) * (i / 3.6), bh / 2, 0, 0, TAU); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(x, cy - bh / 2); ctx.lineTo(x, cy + bh / 2); ctx.stroke();
  // dải vàng
  ctx.strokeStyle = rgb(gold, 0.85); ctx.lineWidth = s * 0.03;
  ctx.beginPath(); ctx.ellipse(x, cy - bh * 0.3, bw / 2, bh * 0.06, 0, 0, Math.PI); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(x, cy + bh * 0.3, bw / 2, bh * 0.06, 0, 0, Math.PI); ctx.stroke();
  ctx.restore();
  // nắp trên/dưới
  ctx.fillStyle = goldGrad();
  ctx.beginPath(); rrect(ctx, x - capW / 2, cy - bh / 2 - capH * 0.6, capW, capH, capH * 0.25); ctx.fill();
  ctx.beginPath(); rrect(ctx, x - capW / 2, cy + bh / 2 - capH * 0.4, capW, capH, capH * 0.25); ctx.fill();
  // tua
  const ty = cy + bh / 2 + capH * 0.6;
  ctx.beginPath(); ctx.arc(x, ty + s * 0.04, s * 0.04, 0, TAU); ctx.fillStyle = rgb(gold); ctx.fill();
  const tl = s * 0.42, tw = s * 0.14;
  const tg = ctx.createLinearGradient(0, ty + s * 0.08, 0, ty + s * 0.08 + tl);
  tg.addColorStop(0, sc(col, -0.1)); tg.addColorStop(1, sc(col, 0.15));
  ctx.strokeStyle = tg; ctx.lineWidth = s * 0.014; ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i <= 9; i++) {
    const f = i / 9 - 0.5;
    ctx.moveTo(x + f * tw * 0.35, ty + s * 0.08); ctx.lineTo(x + f * tw, ty + s * 0.08 + tl * (0.92 + 0.08 * Math.cos(f * 6)));
  }
  ctx.stroke();
  ctx.fillStyle = goldGrad(); ctx.beginPath(); rrect(ctx, x - tw * 0.22, ty + s * 0.075, tw * 0.44, s * 0.06, s * 0.02); ctx.fill();
}
function firecracker(ctx, x, y, len, ang, col = [210, 30, 35], gold = [240, 196, 80]) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  const w = len * 0.3;
  const g = ctx.createLinearGradient(0, -w / 2, 0, w / 2);
  g.addColorStop(0, sc(col, -0.35)); g.addColorStop(0.35, sc(col, 0.3)); g.addColorStop(1, sc(col, -0.45));
  ctx.fillStyle = g; ctx.beginPath(); rrect(ctx, 0, -w / 2, len, w, w * 0.15); ctx.fill();
  ctx.fillStyle = rgb(gold);
  ctx.fillRect(len * 0.1, -w / 2, len * 0.08, w); ctx.fillRect(len * 0.82, -w / 2, len * 0.08, w);
  ctx.strokeStyle = 'rgba(70,50,30,0.9)'; ctx.lineWidth = w * 0.12; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(len, 0); ctx.quadraticCurveTo(len * 1.15, -w * 0.3, len * 1.28, w * 0.1); ctx.stroke();
  ctx.restore();
}
function balloon(ctx, x, y, r, col, str) {
  // dây
  if (str) {
    ctx.strokeStyle = 'rgba(90,90,90,0.75)'; ctx.lineWidth = r * 0.035;
    ctx.beginPath(); ctx.moveTo(x, y + r * 1.18);
    ctx.bezierCurveTo(x + r * 0.3, y + r * 1.18 + str * 0.3, x - r * 0.35, y + r * 1.18 + str * 0.6, str.x ?? x, y + r * 1.18 + str);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(x, y - r * 1.15);
  ctx.bezierCurveTo(x + r * 1.32, y - r * 1.15, x + r * 0.95, y + r * 0.85, x, y + r * 1.08);
  ctx.bezierCurveTo(x - r * 0.95, y + r * 0.85, x - r * 1.32, y - r * 1.15, x, y - r * 1.15);
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.05, x, y, r * 1.25);
  g.addColorStop(0, sc(col, 0.5)); g.addColorStop(0.45, rgb(col)); g.addColorStop(1, sc(col, -0.4));
  ctx.fillStyle = g; ctx.fill();
  // nút
  ctx.beginPath(); ctx.moveTo(x, y + r * 1.04); ctx.lineTo(x - r * 0.1, y + r * 1.2); ctx.lineTo(x + r * 0.1, y + r * 1.2); ctx.closePath();
  ctx.fillStyle = sc(col, -0.25); ctx.fill();
  // bóng sáng
  ctx.beginPath(); ctx.ellipse(x - r * 0.38, y - r * 0.45, r * 0.13, r * 0.26, 0.5, 0, TAU);
  ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill();
}
function bunting(ctx, x0, y0, x1, y1, sag, n, colors, fh) {
  const P = (t) => {
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2 + sag * 2;
    return [(1 - t) ** 2 * x0 + 2 * t * (1 - t) * mx + t * t * x1, (1 - t) ** 2 * y0 + 2 * t * (1 - t) * my + t * t * y1];
  };
  ctx.save();
  shadow(ctx, fh * 0.15, fh * 0.06, 'rgba(0,0,0,0.25)');
  for (let i = 0; i < n; i++) {
    const ta = (i + 0.12) / n, tb = (i + 0.88) / n;
    const a = P(ta), b = P(tb), dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    const nx = -dy / L, ny = dx / L, sgn = ny < 0 ? -1 : 1;
    const apex = [(a[0] + b[0]) / 2 + nx * sgn * fh, (a[1] + b[1]) / 2 + ny * sgn * fh];
    const col = colors[i % colors.length];
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(apex[0], apex[1]); ctx.closePath();
    const g = ctx.createLinearGradient(a[0], a[1], apex[0], apex[1]);
    g.addColorStop(0, sc(col, 0.15)); g.addColorStop(1, sc(col, -0.15));
    ctx.fillStyle = g; ctx.fill();
    if (i % 2 === 0) {
      noShadow(ctx);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      for (const [u, v] of [[0.3, 0.25], [0.7, 0.25], [0.5, 0.55]]) {
        const px = lerp(lerp(a[0], b[0], u), apex[0], v), py = lerp(lerp(a[1], b[1], u), apex[1], v);
        ctx.moveTo(px + fh * 0.05, py); ctx.arc(px, py, fh * 0.05, 0, TAU);
      }
      ctx.fill();
      shadow(ctx, fh * 0.15, fh * 0.06, 'rgba(0,0,0,0.25)');
    }
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(120,90,70,0.9)'; ctx.lineWidth = fh * 0.04;
  ctx.beginPath();
  for (let i = 0; i <= 40; i++) { const p = P(i / 40); ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1]); }
  ctx.stroke();
}
function confetti(ctx, rnd, x0, y0, x1, y1, n, colors, s, avoid) {
  for (let i = 0; i < n; i++) {
    const x = lerp(x0, x1, rnd()), y = lerp(y0, y1, rnd());
    if (avoid && x > avoid.x && x < avoid.x + avoid.w && y > avoid.y && y < avoid.y + avoid.h) continue;
    const col = colors[Math.floor(rnd() * colors.length)], k = rnd(), a = rnd() * TAU, z = s * (0.6 + rnd() * 0.7);
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = rgb(col); ctx.strokeStyle = rgb(col);
    ctx.beginPath();
    if (k < 0.4) ctx.rect(-z / 2, -z / 4, z, z / 2);
    else if (k < 0.65) ctx.arc(0, 0, z * 0.32, 0, TAU);
    else if (k < 0.8) { ctx.moveTo(0, -z * 0.4); ctx.lineTo(z * 0.38, z * 0.3); ctx.lineTo(-z * 0.38, z * 0.3); ctx.closePath(); }
    else { ctx.lineWidth = z * 0.16; ctx.lineCap = 'round'; ctx.moveTo(-z * 0.5, 0); ctx.bezierCurveTo(-z * 0.2, -z * 0.4, z * 0.2, z * 0.4, z * 0.5, 0); ctx.stroke(); ctx.restore(); continue; }
    ctx.fill(); ctx.restore();
  }
}
function bow(ctx, x, y, s, col) {
  const dark = shade(col, -0.35), light = shade(col, 0.35);
  ctx.save(); ctx.translate(x, y);
  shadow(ctx, s * 0.08, s * 0.03, 'rgba(0,0,0,0.25)');
  // đuôi
  for (const sg of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(sg * s * 0.04, 0);
    ctx.quadraticCurveTo(sg * s * 0.2, s * 0.35, sg * s * 0.34, s * 0.72);
    ctx.lineTo(sg * s * 0.22, s * 0.66); ctx.lineTo(sg * s * 0.16, s * 0.78);
    ctx.quadraticCurveTo(sg * s * 0.06, s * 0.4, -sg * s * 0.04, 0);
    const g = ctx.createLinearGradient(0, 0, sg * s * 0.3, s * 0.7); g.addColorStop(0, rgb(dark)); g.addColorStop(0.5, rgb(col)); g.addColorStop(1, rgb(light));
    ctx.fillStyle = g; ctx.fill();
  }
  // nơ
  for (const sg of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.bezierCurveTo(sg * s * 0.18, -s * 0.38, sg * s * 0.62, -s * 0.34, sg * s * 0.55, -s * 0.02);
    ctx.bezierCurveTo(sg * s * 0.5, s * 0.22, sg * s * 0.2, s * 0.18, 0, 0);
    const g = ctx.createRadialGradient(sg * s * 0.35, -s * 0.12, s * 0.02, sg * s * 0.3, -s * 0.08, s * 0.38);
    g.addColorStop(0, rgb(light)); g.addColorStop(0.6, rgb(col)); g.addColorStop(1, rgb(dark));
    ctx.fillStyle = g; ctx.fill();
    noShadow(ctx);
    ctx.strokeStyle = rgb(dark, 0.6); ctx.lineWidth = s * 0.012;
    ctx.beginPath(); ctx.moveTo(sg * s * 0.06, -s * 0.03); ctx.quadraticCurveTo(sg * s * 0.25, -s * 0.12, sg * s * 0.42, -s * 0.1); ctx.stroke();
    shadow(ctx, s * 0.08, s * 0.03, 'rgba(0,0,0,0.25)');
  }
  ctx.beginPath(); rrect(ctx, -s * 0.08, -s * 0.1, s * 0.16, s * 0.18, s * 0.05);
  const g = ctx.createLinearGradient(-s * 0.08, 0, s * 0.08, 0); g.addColorStop(0, rgb(dark)); g.addColorStop(0.5, rgb(light)); g.addColorStop(1, rgb(dark));
  ctx.fillStyle = g; ctx.fill();
  ctx.restore();
}
function heartShape(ctx, x, y, s, col, rot = 0, gloss = true) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.beginPath(); heartPath(ctx, 0, 0, s);
  if (gloss) {
    const g = ctx.createRadialGradient(-s * 0.18, -s * 0.15, s * 0.02, 0, 0, s * 0.62);
    g.addColorStop(0, sc(col, 0.45)); g.addColorStop(0.5, rgb(col)); g.addColorStop(1, sc(col, -0.3));
    ctx.fillStyle = g;
  } else ctx.fillStyle = rgb(col);
  ctx.fill();
  if (gloss) { ctx.beginPath(); ctx.ellipse(-s * 0.22, -s * 0.16, s * 0.07, s * 0.11, 0.7, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill(); }
  ctx.restore();
}
function pine(ctx, rnd, x, y, ang, len, nl, bend = 0.15) {
  const steps = Math.max(8, Math.round(len / (nl * 0.13)));
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, a = ang + Math.sin(t * 2.2) * bend;
    const p = i ? pts[i - 1] : [x, y];
    pts.push(i ? [p[0] + Math.cos(a) * len / steps, p[1] + Math.sin(a) * len / steps, a] : [x, y, ang]);
  }
  ctx.strokeStyle = '#5b3a24'; ctx.lineWidth = nl * 0.1; ctx.lineCap = 'round';
  ctx.beginPath(); pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1])); ctx.stroke();
  const shades = ['#143d24', '#1f5a33', '#2e7343', '#4a9259'];
  for (let pass = 0; pass < shades.length; pass++) {
    ctx.strokeStyle = shades[pass]; ctx.lineWidth = nl * 0.075;
    ctx.beginPath();
    for (let i = 1; i <= steps; i++) {
      const [px, py, a] = pts[i], t = i / steps, nlen = nl * (1 - 0.55 * t ** 1.6);
      for (const side of [-1, 1]) {
        if (rnd() < 0.35) continue;
        const aa = a + side * (0.5 + rnd() * 0.5) + (pass - 1.5) * 0.08 * side;
        const ll = nlen * (0.75 + rnd() * 0.35) * (1 - pass * 0.06);
        ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(aa) * ll, py + Math.sin(aa) * ll);
      }
    }
    ctx.stroke();
  }
  return pts;
}
function bauble(ctx, x, y, r, col, hang) {
  ctx.strokeStyle = 'rgba(230,200,120,0.9)'; ctx.lineWidth = r * 0.06;
  ctx.beginPath(); ctx.moveTo(x, y - r - hang); ctx.lineTo(x, y - r); ctx.stroke();
  ctx.save();
  shadow(ctx, r * 0.4, r * 0.15, 'rgba(0,0,0,0.35)');
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.05, x, y, r);
  g.addColorStop(0, sc(col, 0.6)); g.addColorStop(0.35, rgb(col)); g.addColorStop(1, sc(col, -0.55));
  ctx.fillStyle = g; ctx.fill();
  ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
  ctx.strokeStyle = 'rgba(255,240,200,0.75)'; ctx.lineWidth = r * 0.12;
  ctx.beginPath(); ctx.ellipse(x, y + r * 0.05, r, r * 0.25, 0, 0, Math.PI); ctx.stroke();
  ctx.restore();
  const cw = r * 0.42, ch = r * 0.28;
  const cg = ctx.createLinearGradient(x - cw / 2, 0, x + cw / 2, 0);
  cg.addColorStop(0, '#8a6a2a'); cg.addColorStop(0.45, '#f6e3a1'); cg.addColorStop(1, '#7d5c20');
  ctx.fillStyle = cg; ctx.beginPath(); rrect(ctx, x - cw / 2, y - r - ch * 0.6, cw, ch, ch * 0.2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x - r * 0.35, y - r * 0.38, r * 0.14, r * 0.22, 0.7, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fill();
}
function snowflake(ctx, x, y, r, rot, col = 'rgba(255,255,255,0.92)') {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.strokeStyle = col; ctx.lineWidth = r * 0.1; ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6, c = Math.cos(a), s = Math.sin(a);
    ctx.moveTo(0, 0); ctx.lineTo(c * r, s * r);
    for (const f of [0.45, 0.7]) {
      const bx = c * r * f, by = s * r * f, bl = r * (f === 0.45 ? 0.32 : 0.22);
      for (const sg of [-1, 1]) { const b = a + sg * 0.75; ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(b) * bl, by + Math.sin(b) * bl); }
    }
  }
  ctx.stroke(); ctx.restore();
}
function holly(ctx, x, y, s, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  for (const a of [-0.5, 0.55]) {
    ctx.save(); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(0, 0);
    const L = s, w = s * 0.32;
    // lá nhựa ruồi có răng cưa
    const n = 4;
    for (let i = 1; i <= n; i++) { const t = i / n; ctx.quadraticCurveTo(L * (t - 0.12), -w * Math.sin(t * Math.PI) * 0.6, L * t, -w * Math.sin(t * Math.PI) * (i < n ? 1 : 0)); }
    for (let i = n - 1; i >= 0; i--) { const t = i / n; ctx.quadraticCurveTo(L * (t + 0.12), w * Math.sin((t + 0.25) * Math.PI) * 0.6, L * t, w * Math.sin(t * Math.PI)); }
    const g = ctx.createLinearGradient(0, -w, 0, w); g.addColorStop(0, '#3f9a55'); g.addColorStop(1, '#17532a');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(200,240,200,0.5)'; ctx.lineWidth = s * 0.03; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(L * 0.9, 0); ctx.stroke();
    ctx.restore();
  }
  for (const [bx, by] of [[0, -s * 0.06], [s * 0.12, s * 0.06], [-s * 0.1, s * 0.08]]) {
    const r = s * 0.11, g = ctx.createRadialGradient(bx - r * 0.3, by - r * 0.3, r * 0.1, bx, by, r);
    g.addColorStop(0, '#ff8a8a'); g.addColorStop(0.5, '#d61f2c'); g.addColorStop(1, '#7c0d16');
    ctx.beginPath(); ctx.arc(bx, by, r, 0, TAU); ctx.fillStyle = g; ctx.fill();
  }
  ctx.restore();
}
function gradCap(ctx, x, y, s, rot, col = [30, 32, 44], tassel = [240, 196, 80]) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  shadow(ctx, s * 0.12, s * 0.05, 'rgba(0,0,0,0.45)');
  // mũ dưới
  ctx.beginPath(); ctx.moveTo(-s * 0.3, s * 0.02); ctx.lineTo(-s * 0.3, s * 0.3); ctx.quadraticCurveTo(0, s * 0.45, s * 0.3, s * 0.3); ctx.lineTo(s * 0.3, s * 0.02); ctx.closePath();
  const g0 = ctx.createLinearGradient(-s * 0.3, 0, s * 0.3, 0); g0.addColorStop(0, sc(col, -0.3)); g0.addColorStop(0.5, sc(col, 0.2)); g0.addColorStop(1, sc(col, -0.4));
  ctx.fillStyle = g0; ctx.fill();
  // mặt bảng
  ctx.beginPath(); ctx.moveTo(0, -s * 0.28); ctx.lineTo(s * 0.62, 0); ctx.lineTo(0, s * 0.22); ctx.lineTo(-s * 0.62, 0); ctx.closePath();
  const g1 = ctx.createLinearGradient(0, -s * 0.28, 0, s * 0.22); g1.addColorStop(0, sc(col, 0.28)); g1.addColorStop(1, sc(col, -0.15));
  ctx.fillStyle = g1; ctx.fill();
  noShadow(ctx);
  ctx.strokeStyle = sc(col, 0.4, 0.6); ctx.lineWidth = s * 0.015; ctx.stroke();
  // tua
  ctx.strokeStyle = rgb(tassel); ctx.lineWidth = s * 0.025; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -s * 0.03); ctx.quadraticCurveTo(s * 0.35, -s * 0.02, s * 0.45, s * 0.05); ctx.lineTo(s * 0.45, s * 0.3); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -s * 0.03, s * 0.035, 0, TAU); ctx.fillStyle = rgb(tassel); ctx.fill();
  ctx.beginPath(); ctx.moveTo(s * 0.45, s * 0.28); ctx.lineTo(s * 0.4, s * 0.48); ctx.lineTo(s * 0.5, s * 0.48); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function diploma(ctx, x, y, len, rot) {
  const r = len * 0.11;
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  shadow(ctx, len * 0.06, len * 0.03, 'rgba(0,0,0,0.4)');
  ctx.beginPath(); rrect(ctx, -len / 2, -r, len, r * 2, r * 0.3);
  const g = ctx.createLinearGradient(0, -r, 0, r); g.addColorStop(0, '#fffaf0'); g.addColorStop(0.45, '#f4ead2'); g.addColorStop(1, '#bfae86');
  ctx.fillStyle = g; ctx.fill(); noShadow(ctx);
  ctx.beginPath(); ctx.ellipse(len / 2, 0, r * 0.35, r, 0, 0, TAU); ctx.fillStyle = '#e8dcbc'; ctx.fill();
  ctx.beginPath(); ctx.ellipse(len / 2, 0, r * 0.15, r * 0.5, 0, 0, TAU); ctx.fillStyle = '#b9a67a'; ctx.fill();
  ctx.restore();
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = '#b3202c'; ctx.fillRect(-r * 0.5, -r * 1.02, r, r * 2.04);
  ctx.restore();
  bow(ctx, x, y, len * 0.32, [190, 32, 44]);
}
function washi(ctx, cx, cy, len, wid, ang, col, kind, rnd) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang);
  const zig = (sx) => { const n = 7; for (let i = 0; i <= n; i++) ctx.lineTo(sx + (i % 2 ? -1 : 1) * wid * 0.06 * Math.sign(sx), -wid / 2 + (i / n) * wid); };
  ctx.beginPath(); ctx.moveTo(-len / 2, -wid / 2); ctx.lineTo(len / 2, -wid / 2); zig(len / 2);
  ctx.lineTo(-len / 2, wid / 2);
  for (let i = 7; i >= 0; i--) ctx.lineTo(-len / 2 + (i % 2 ? 1 : -1) * wid * 0.06, -wid / 2 + (i / 7) * wid);
  ctx.closePath();
  ctx.save();
  shadow(ctx, wid * 0.15, wid * 0.06, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = rgb(col, 0.82); ctx.fill();
  ctx.restore();
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  if (kind === 'stripe') {
    for (let s = -len; s < len; s += wid * 0.35) { ctx.moveTo(s, -wid); ctx.lineTo(s + wid * 0.15, -wid); ctx.lineTo(s + wid * 0.15 + wid * 2, wid); ctx.lineTo(s + wid * 2, wid); ctx.closePath(); }
  } else if (kind === 'dot') {
    for (let i = -len / 2; i < len / 2; i += wid * 0.3) for (let j = -1; j <= 1; j++) { const xx = i + (j % 2 ? wid * 0.15 : 0); ctx.moveTo(xx + wid * 0.06, j * wid * 0.3); ctx.arc(xx, j * wid * 0.3, wid * 0.06, 0, TAU); }
  } else {
    for (let i = -len / 2; i < len / 2; i += wid * 0.5) { const sx = i + wid * 0.25, sy = (rnd() - 0.5) * wid * 0.4; starPath(ctx, sx, sy, wid * 0.14, wid * 0.06); }
  }
  ctx.fill();
  ctx.restore();
}
function doodle(ctx, kind, x, y, s, rot, col, lw) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  if (kind === 'star') { starPath(ctx, 0, 0, s, s * 0.45); ctx.stroke(); }
  else if (kind === 'heart') { heartPath(ctx, 0, 0, s * 1.6); ctx.stroke(); }
  else if (kind === 'spark') { ctx.moveTo(0, -s); ctx.quadraticCurveTo(0, 0, s, 0); ctx.quadraticCurveTo(0, 0, 0, s); ctx.quadraticCurveTo(0, 0, -s, 0); ctx.quadraticCurveTo(0, 0, 0, -s); ctx.fill(); }
  else if (kind === 'swirl') { for (let i = 0; i <= 40; i++) { const t = i / 40, a = t * TAU * 1.6, r = s * t; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } ctx.stroke(); }
  else if (kind === 'wave') { ctx.moveTo(-s, 0); for (let i = 1; i <= 4; i++) ctx.quadraticCurveTo(-s + (i - 0.5) * s / 2, (i % 2 ? -1 : 1) * s * 0.35, -s + i * s / 2, 0); ctx.stroke(); }
  else if (kind === 'dot') { ctx.arc(0, 0, s * 0.3, 0, TAU); ctx.fill(); }
  else if (kind === 'flower') { for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; ctx.moveTo(Math.cos(a) * s * 0.55 + s * 0.4, Math.sin(a) * s * 0.55); ctx.arc(Math.cos(a) * s * 0.55, Math.sin(a) * s * 0.55, s * 0.4, 0, TAU); } ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, s * 0.2, 0, TAU); ctx.fill(); }
  ctx.restore();
}
function cloud(ctx, x, y, s, col = [255, 255, 255], shadowCol = [180, 205, 235]) {
  const blobs = [[-0.55, 0.05, 0.32], [-0.2, -0.18, 0.42], [0.22, -0.1, 0.36], [0.52, 0.08, 0.28], [0, 0.1, 0.35]];
  const path = (dy) => { ctx.beginPath(); for (const [bx, by, br] of blobs) { ctx.moveTo(x + bx * s + br * s, y + by * s + dy); ctx.arc(x + bx * s, y + by * s + dy, br * s, 0, TAU); } ctx.rect(x - 0.55 * s, y, 1.1 * s, 0.3 * s + dy); };
  ctx.save(); ctx.beginPath(); ctx.rect(x - s * 1.2, y - s, s * 2.4, s * 1.36); ctx.clip();
  path(s * 0.06); ctx.fillStyle = rgb(shadowCol); ctx.fill('nonzero');
  path(0); const g = ctx.createLinearGradient(0, y - s * 0.6, 0, y + s * 0.3); g.addColorStop(0, rgb(col)); g.addColorStop(1, sc(col, -0.06)); ctx.fillStyle = g; ctx.fill('nonzero');
  ctx.restore();
}
function bubble(ctx, x, y, r) {
  const g = ctx.createRadialGradient(x, y, r * 0.55, x, y, r);
  g.addColorStop(0, 'rgba(255,255,255,0.04)'); g.addColorStop(0.8, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0.65)');
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = r * 0.05;
  ctx.strokeStyle = 'rgba(255,170,220,0.55)'; ctx.beginPath(); ctx.arc(x, y, r * 0.93, 0.3, 1.6); ctx.stroke();
  ctx.strokeStyle = 'rgba(140,220,255,0.6)'; ctx.beginPath(); ctx.arc(x, y, r * 0.93, 3.4, 4.5); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.ellipse(x - r * 0.42, y - r * 0.42, r * 0.2, r * 0.09, -Math.PI / 4, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(x + r * 0.45, y + r * 0.45, r * 0.06, 0, TAU); ctx.fill();
}
/** bóng mềm cho hình chữ nhật (dùng shadowBlur theo transform). */
function softCard(ctx, x, y, w, h, r, fill, blur, dy, col) {
  ctx.save(); shadow(ctx, blur, dy, col);
  ctx.beginPath(); rrect(ctx, x, y, w, h, r); ctx.fillStyle = fill; ctx.fill(); ctx.restore();
}
function innerShade(ctx, g, S, a = 0.35) {
  const d = S * 0.014;
  ctx.save(); ctx.beginPath(); ctx.rect(g.x, g.y, g.w, g.h); ctx.clip();
  let gr = ctx.createLinearGradient(0, g.y, 0, g.y + d); gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gr; ctx.fillRect(g.x, g.y, g.w, d);
  gr = ctx.createLinearGradient(g.x, 0, g.x + d, 0); gr.addColorStop(0, `rgba(0,0,0,${a * 0.8})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gr; ctx.fillRect(g.x, g.y, d, g.h);
  ctx.restore();
}
/** vẽ 4 cạnh khung vát góc 45°: fn(i, L, T) trong toạ độ cục bộ, y=0 ở mép ngoài. */
function mitreSides(ctx, W, H, T, fn) {
  const tf = [[0, 0, 0, W], [W, 0, Math.PI / 2, H], [W, H, Math.PI, W], [0, H, -Math.PI / 2, H]];
  tf.forEach(([tx, ty, a, L], i) => {
    ctx.save(); ctx.translate(tx, ty); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(L, 0); ctx.lineTo(L - T, T); ctx.lineTo(T, T); ctx.closePath();
    ctx.save(); ctx.clip(); fn(i, L, T); ctx.restore();
    ctx.restore();
  });
}
function mitreSidesRect(ctx, x, y, W, H, T, fn) { ctx.save(); ctx.translate(x, y); mitreSides(ctx, W, H, T, fn); ctx.restore(); }
const sideLight = [0.1, -0.06, -0.16, 0.04]; // trên, phải, dưới, trái
function lightSide(ctx, i, L, T) {
  const v = sideLight[i];
  ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
  ctx.fillRect(0, 0, L, T);
}
/** đường xoắn ốc vuốt nhọn (dùng cho hoa văn khung vàng). */
function scrollPts(x0, y0, x1, y1, r0, turns, dir) {
  const pts = [];
  const N1 = 14;
  for (let i = 0; i <= N1; i++) { const t = i / N1; pts.push([lerp(x0, x1, t), lerp(y0, y1, t) - Math.sin(t * Math.PI) * r0 * 0.6 * dir]); }
  const a0 = Math.atan2(y1 - y0, x1 - x0);
  const cx = x1 + Math.cos(a0 + dir * Math.PI / 2) * r0, cy = y1 + Math.sin(a0 + dir * Math.PI / 2) * r0;
  const st = Math.atan2(y1 - cy, x1 - cx), N2 = 30;
  for (let i = 1; i <= N2; i++) { const t = i / N2, a = st + dir * t * turns * TAU, r = r0 * (1 - 0.78 * t); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return pts;
}
function taperStroke(ctx, pts, w0, w1, style) {
  ctx.strokeStyle = style; ctx.lineCap = 'round';
  for (let i = 1; i < pts.length; i++) {
    ctx.lineWidth = lerp(w0, w1, i / pts.length);
    ctx.beginPath(); ctx.moveTo(pts[i - 1][0], pts[i - 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke();
  }
}
function rectPerimeterPoints(x, y, w, h, step) {
  const P = 2 * (w + h), n = Math.max(4, Math.round(P / step)), out = [];
  for (let i = 0; i < n; i++) {
    let d = (i / n) * P;
    if (d < w) out.push([x + d, y]);
    else if ((d -= w) < h) out.push([x + w, y + d]);
    else if ((d -= h) < w) out.push([x + w - d, y + h]);
    else { d -= w; out.push([x, y + h - d]); }
  }
  return out;
}
function placeholder(ctx, x, y, w, h) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#8fb8de'); g.addColorStop(0.55, '#f2d1b3'); g.addColorStop(1, '#e9a98b');
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  ctx.beginPath(); ctx.arc(x + w * 0.66, y + h * 0.42, Math.min(w, h) * 0.12, 0, TAU); ctx.fillStyle = '#fff3d6'; ctx.fill();
  ctx.fillStyle = '#7d8fa8';
  ctx.beginPath(); ctx.moveTo(x, y + h * 0.7); ctx.lineTo(x + w * 0.3, y + h * 0.48); ctx.lineTo(x + w * 0.58, y + h * 0.68); ctx.lineTo(x + w * 0.8, y + h * 0.55); ctx.lineTo(x + w, y + h * 0.66); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.fill();
  ctx.fillStyle = '#4f617a';
  ctx.beginPath(); ctx.moveTo(x, y + h * 0.82); ctx.quadraticCurveTo(x + w * 0.4, y + h * 0.7, x + w, y + h * 0.84); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.fill();
}

/* ============================== hình học ============================== */
function rectGeom(w, h, t, r, b, l, clipR) {
  const m = Math.min(w, h);
  const T = Math.round(t * m), R = Math.round(r * m), B = Math.round(b * m), L = Math.round(l * m);
  const g = { W: w + L + R, H: h + T + B, x: L, y: T, w, h, clip: null };
  if (clipR) g.clip = { type: 'roundrect', x: L, y: T, w, h, r: clipR * m };
  return g;
}
function squareGeom(w, h, pad, type, extra = 1) {
  const D = Math.min(w, h), p = Math.round(pad * D);
  const W = D + 2 * p, H = W;
  const g = { W, H, x: (W - w) / 2, y: (H - h) / 2, w, h, clip: null };
  if (type === 'circle') g.clip = { type, cx: W / 2, cy: H / 2, r: (D / 2) * extra };
  else if (type === 'heart') g.clip = { type, cx: W / 2, cy: H / 2, s: D * extra };
  return g;
}
const bandBottom = (g) => ({ top: g.y + g.h, h: g.H - g.y - g.h });
function caption(ctx, g, o, def, { family = SERIF, fill = '#333', weight = '700', style = '', size = 0.42, stroke = null, strokeW = 0, sh = null, letter = 0 } = {}) {
  const str = o && typeof o.text === 'string' && o.text.trim() ? o.text.trim() : def;
  if (!str) return;
  const b = bandBottom(g);
  text(ctx, str, g.W / 2, b.top + b.h * 0.53, b.h * size, g.w * 0.92, family, fill, { weight, style, stroke, strokeW, sh, letter });
}
const goldText = (ctx, y0, y1) => () => {
  const gr = ctx.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, '#fff2b8'); gr.addColorStop(0.45, '#f1c65a'); gr.addColorStop(0.55, '#c8901f'); gr.addColorStop(1, '#f7d778');
  return gr;
};

/* ============================== danh mục khung ============================== */
const DEFS = [];
const def = (id, name, group, spec) => DEFS.push({ id, name, group, ...spec });

/* ----- CỔ ĐIỂN ----- */
def('polaroid', 'Polaroid', 'classic', {
  geom: (w, h) => rectGeom(w, h, 0.06, 0.06, 0.27, 0.06),
  under(ctx, g, o) {
    const c = tintOf(o, '#fbfaf6');
    const gr = ctx.createLinearGradient(0, 0, g.W * 0.3, g.H);
    gr.addColorStop(0, sc(c, 0.4)); gr.addColorStop(1, sc(c, -0.04));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = '#1b1b1b'; ctx.fillRect(g.x, g.y, g.w, g.h);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H);
    ctx.strokeStyle = 'rgba(0,0,0,0.16)'; ctx.lineWidth = S * 0.003; ctx.strokeRect(g.x, g.y, g.w, g.h);
    innerShade(ctx, g, S, 0.18);
    caption(ctx, g, o, '', { family: HAND, fill: '#2d2d34', weight: '400', size: 0.34 });
  },
});
def('instant', 'Instant pastel', 'classic', {
  geom: (w, h) => rectGeom(w, h, 0.075, 0.075, 0.22, 0.075, 0.018),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), tc = parseColor(o && o.color);
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H);
    const stops = tc ? [shade(tc, 0.7), shade(tc, 0.45), shade(tc, 0.62)] : [C('#f9c6d3'), C('#fde2c4'), C('#cdeee0'), C('#c9dcf8'), C('#e0cdf5')];
    stops.forEach((s, i) => gr.addColorStop(i / (stops.length - 1), rgb(s)));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = S * 0.008;
    ctx.beginPath();
    for (let s = -g.H; s < g.W; s += S * 0.035) { ctx.moveTo(s, 0); ctx.lineTo(s + g.H, g.H); }
    ctx.stroke();
    const rnd = rng('instant');
    for (let i = 0; i < 14; i++) {
      const px = rnd() * g.W, py = rnd() * g.H;
      if (px > g.x - S * 0.02 && px < g.x + g.w + S * 0.02 && py > g.y - S * 0.02 && py < g.y + g.h + S * 0.02) continue;
      doodle(ctx, 'spark', px, py, S * (0.008 + rnd() * 0.012), 0, 'rgba(255,255,255,0.9)', 0);
    }
    const e = S * 0.008;
    ctx.beginPath(); rrect(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.clip.r + e); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
    ctx.beginPath(); rrect(ctx, g.x, g.y, g.w, g.h, g.clip.r); ctx.fillStyle = '#222'; ctx.fill();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g);
    if (o && o.text) caption(ctx, g, o, '', { family: HAND, fill: '#4b3b52', weight: '400', size: 0.34 });
    else {
      const hs = b.h * 0.2;
      [[-1.1, '#ff7fa3'], [0, '#ffb26b'], [1.1, '#7fb8ff']].forEach(([k, c]) => heartShape(ctx, g.W / 2 + k * hs * 1.25, b.top + b.h * 0.5, hs, C(c), 0, true));
    }
  },
});
def('mat', 'Khung tranh', 'classic', {
  geom: (w, h) => rectGeom(w, h, 0.2, 0.2, 0.22, 0.2),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), F = S * 0.045, c = tintOf(o, '#f3efe6');
    // khung đen
    const fg = ctx.createLinearGradient(0, 0, g.W, g.H); fg.addColorStop(0, '#3a3a3c'); fg.addColorStop(1, '#0c0c0d');
    ctx.fillStyle = fg; ctx.fillRect(0, 0, g.W, g.H);
    mitreSides(ctx, g.W, g.H, F, (i, L, T) => {
      const gr = ctx.createLinearGradient(0, 0, 0, T);
      gr.addColorStop(0, '#1a1a1b'); gr.addColorStop(0.18, '#4a4a4d'); gr.addColorStop(0.5, '#232325'); gr.addColorStop(0.85, '#121213'); gr.addColorStop(1, '#3a3a3c');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, L, T); lightSide(ctx, i, L, T);
    });
    // passe-partout
    ctx.fillStyle = rgb(c); ctx.fillRect(F, F, g.W - 2 * F, g.H - 2 * F);
    const sd = S * 0.018;
    let gr = ctx.createLinearGradient(0, F, 0, F + sd); gr.addColorStop(0, 'rgba(0,0,0,0.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr; ctx.fillRect(F, F, g.W - 2 * F, sd);
    gr = ctx.createLinearGradient(F, 0, F + sd, 0); gr.addColorStop(0, 'rgba(0,0,0,0.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr; ctx.fillRect(F, F, sd, g.H - 2 * F);
    // vát lõi trắng
    const b = S * 0.011, x0 = g.x - b, y0 = g.y - b, x1 = g.x + g.w + b, y1 = g.y + g.h + b;
    const quad = (pts, col) => { ctx.beginPath(); pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1])); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); };
    quad([[x0, y0], [x1, y0], [x1 - b, y0 + b], [x0 + b, y0 + b]], sc(c, 0.6));
    quad([[x0, y0], [x0 + b, y0 + b], [x0 + b, y1 - b], [x0, y1]], sc(c, 0.45));
    quad([[x1, y0], [x1, y1], [x1 - b, y1 - b], [x1 - b, y0 + b]], sc(c, -0.1));
    quad([[x0, y1], [x0 + b, y1 - b], [x1 - b, y1 - b], [x1, y1]], sc(c, -0.06));
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H);
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = S * 0.0015; ctx.strokeRect(g.x, g.y, g.w, g.h);
  },
});
def('wood', 'Khung gỗ', 'classic', {
  geom: (w, h) => rectGeom(w, h, 0.11, 0.11, 0.11, 0.11),
  under(ctx, g, o) {
    const c = tintOf(o, '#8a5a33'), T = g.x;
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    mitreSides(ctx, g.W, g.H, T, (i, L, T) => {
      const rnd = rng('wood' + i);
      const gr = ctx.createLinearGradient(0, 0, 0, T);
      gr.addColorStop(0, sc(c, -0.45)); gr.addColorStop(0.07, sc(c, 0.12)); gr.addColorStop(0.3, rgb(c)); gr.addColorStop(0.62, sc(c, -0.12));
      gr.addColorStop(0.8, sc(c, 0.18)); gr.addColorStop(0.9, sc(c, -0.1)); gr.addColorStop(1, sc(c, -0.55));
      ctx.fillStyle = gr; ctx.fillRect(0, 0, L, T);
      for (let k = 0; k < 34; k++) {
        const y0 = rnd() * T, amp = T * (0.01 + rnd() * 0.05), fq = 1 + rnd() * 3, ph = rnd() * TAU;
        ctx.strokeStyle = rnd() < 0.7 ? sc(c, -0.5, 0.12 + rnd() * 0.22) : sc(c, 0.4, 0.12);
        ctx.lineWidth = T * (0.006 + rnd() * 0.025);
        ctx.beginPath();
        for (let s = 0; s <= 48; s++) { const xx = (s / 48) * L; ctx[s ? 'lineTo' : 'moveTo'](xx, y0 + Math.sin((xx / L) * fq * TAU + ph) * amp + Math.sin((xx / L) * 23 + ph) * amp * 0.2); }
        ctx.stroke();
      }
      // mắt gỗ
      const kx = L * (0.25 + rnd() * 0.5), ky = T * (0.35 + rnd() * 0.3);
      for (let r = 1; r <= 5; r++) { ctx.beginPath(); ctx.ellipse(kx, ky, T * 0.07 * r, T * 0.025 * r, 0, 0, TAU); ctx.strokeStyle = sc(c, -0.55, 0.25 - r * 0.03); ctx.lineWidth = T * 0.012; ctx.stroke(); }
      lightSide(ctx, i, L, T);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = T * 0.02;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(T, T); ctx.moveTo(L, 0); ctx.lineTo(L - T, T); ctx.stroke();
    });
  },
  over(ctx, g) { innerShade(ctx, g, Math.min(g.W, g.H), 0.45); },
});
def('gold', 'Khung vàng', 'classic', {
  geom: (w, h) => rectGeom(w, h, 0.14, 0.14, 0.14, 0.14),
  under(ctx, g, o) {
    const c = tintOf(o, '#c99a3c'), T = g.x;
    const stops = [[0, -0.6], [0.05, 0.25], [0.12, 0.65], [0.22, 0.05], [0.34, -0.45], [0.44, 0.2], [0.53, 0.7], [0.63, 0.1], [0.74, -0.4], [0.84, 0.45], [0.92, -0.1], [1, -0.65]];
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    mitreSides(ctx, g.W, g.H, T, (i, L, T) => {
      const gr = ctx.createLinearGradient(0, 0, 0, T);
      stops.forEach(([p, v]) => gr.addColorStop(p, sc(c, v)));
      ctx.fillStyle = gr; ctx.fillRect(0, 0, L, T);
      // hạt cườm
      const by = T * 0.785, br = T * 0.034, step = T * 0.085;
      const n = Math.floor((L - 2 * by) / step);
      const off = (L - n * step) / 2;
      for (let k = 0; k <= n; k++) {
        const bx = off + k * step;
        const bg = ctx.createRadialGradient(bx - br * 0.35, by - br * 0.35, br * 0.1, bx, by, br);
        bg.addColorStop(0, sc(c, 0.8)); bg.addColorStop(0.5, rgb(c)); bg.addColorStop(1, sc(c, -0.6));
        ctx.beginPath(); ctx.arc(bx, by, br, 0, TAU); ctx.fillStyle = bg; ctx.fill();
      }
      // đường kẻ chạm trổ ở gờ ngoài
      ctx.strokeStyle = sc(c, -0.5, 0.45); ctx.lineWidth = T * 0.01;
      ctx.beginPath();
      for (let s = T * 0.3; s < L - T * 0.3; s += T * 0.06) { ctx.moveTo(s, T * 0.3); ctx.lineTo(s + T * 0.04, T * 0.4); }
      ctx.stroke();
      lightSide(ctx, i, L, T);
      ctx.strokeStyle = sc(c, -0.6, 0.6); ctx.lineWidth = T * 0.012;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(T, T); ctx.moveTo(L, 0); ctx.lineTo(L - T, T); ctx.stroke();
    });
  },
  over(ctx, g, o) {
    const c = tintOf(o, '#c99a3c'), T = g.x, S = Math.min(g.W, g.H);
    innerShade(ctx, g, S, 0.5);
    const corners = [[0, 0, 0], [g.W, 0, Math.PI / 2], [g.W, g.H, Math.PI], [0, g.H, -Math.PI / 2]];
    for (const [cx, cy, a] of corners) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      const gr = ctx.createLinearGradient(0, 0, T * 1.6, T * 1.6);
      gr.addColorStop(0, sc(c, 0.75)); gr.addColorStop(0.4, rgb(c)); gr.addColorStop(0.7, sc(c, 0.5)); gr.addColorStop(1, sc(c, -0.3));
      const P = T * 0.5;
      const sA = scrollPts(P, P, P + T * 1.25, T * 0.42, T * 0.15, 1.1, 1);
      const sB = sA.map(([x, y]) => [y, x]);
      shadow(ctx, T * 0.06, T * 0.03, 'rgba(40,20,0,0.55)');
      for (const pts of [sA, sB]) taperStroke(ctx, pts, T * 0.17, T * 0.06, sc(c, -0.55));
      noShadow(ctx);
      for (const pts of [sA, sB]) taperStroke(ctx, pts, T * 0.12, T * 0.035, gr);
      for (const pts of [sA, sB]) taperStroke(ctx, pts.map(([x, y]) => [x - T * 0.015, y - T * 0.015]), T * 0.03, T * 0.008, sc(c, 0.85, 0.85));
      // vỏ sò giữa góc
      ctx.save(); ctx.translate(P * 1.2, P * 1.2); ctx.rotate(Math.PI * 1.25); ctx.scale(1.25, 1.25);
      shadow(ctx, T * 0.06, T * 0.03, 'rgba(40,20,0,0.5)');
      for (let k = -3; k <= 3; k++) {
        const aa = k * 0.3, len = T * (0.42 - Math.abs(k) * 0.04);
        ctx.save(); ctx.rotate(aa);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.5, -T * 0.09, len, 0); ctx.quadraticCurveTo(len * 0.5, T * 0.09, 0, 0);
        const lg = ctx.createLinearGradient(0, -T * 0.08, 0, T * 0.08); lg.addColorStop(0, sc(c, 0.7)); lg.addColorStop(1, sc(c, -0.4));
        ctx.fillStyle = lg; ctx.fill(); ctx.strokeStyle = sc(c, -0.55, 0.7); ctx.lineWidth = T * 0.01; ctx.stroke();
        ctx.restore();
      }
      noShadow(ctx);
      const bg = ctx.createRadialGradient(-T * 0.03, -T * 0.03, T * 0.01, 0, 0, T * 0.1);
      bg.addColorStop(0, sc(c, 0.85)); bg.addColorStop(1, sc(c, -0.45));
      ctx.beginPath(); ctx.arc(0, 0, T * 0.09, 0, TAU); ctx.fillStyle = bg; ctx.fill();
      ctx.restore();
      ctx.restore();
    }
  },
});
def('film', 'Phim âm bản', 'classic', {
  geom: (w, h) => (w >= h ? rectGeom(w, h, 0.16, 0.05, 0.16, 0.05) : rectGeom(w, h, 0.05, 0.16, 0.05, 0.16)),
  under(ctx, g, o) {
    const c = tintOf(o, '#17120e'), land = g.w >= g.h;
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    const B = land ? g.y : g.x, L = land ? g.W : g.H;
    const tfs = land ? [[0, 0, 0], [g.W, g.H, Math.PI]] : [[0, g.H, -Math.PI / 2], [g.W, 0, Math.PI / 2]];
    const hl = B * 0.25, hp = B * 0.34, pitch = B * 0.6, n = Math.floor(L / pitch), off = (L - (n - 1) * pitch) / 2;
    tfs.forEach(([tx, ty, a], side) => {
      ctx.save(); ctx.translate(tx, ty); ctx.rotate(a);
      const gr = ctx.createLinearGradient(0, 0, 0, B); gr.addColorStop(0, sc(c, 0.08)); gr.addColorStop(1, sc(c, -0.3));
      ctx.fillStyle = gr; ctx.fillRect(0, 0, L, B);
      const hg = ctx.createLinearGradient(0, B * 0.24, 0, B * 0.24 + hp); hg.addColorStop(0, '#fbf6ea'); hg.addColorStop(1, '#d9d2c2');
      ctx.fillStyle = hg; ctx.beginPath();
      for (let k = 0; k < n; k++) rrect(ctx, off + k * pitch - hl / 2, B * 0.22, hl, hp, hl * 0.22);
      ctx.fill();
      // chữ cạnh phim
      ctx.fillStyle = 'rgba(255,148,48,0.88)';
      ctx.font = `700 ${B * 0.14}px ${MONO}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const ty2 = B * 0.76, labels = side === 0 ? ['MẬT MÍA 400', '▸ 14', '14A', '▸ 15'] : ['15A', '▸ 15', 'MẬT MÍA 400', '▸ 16'];
      labels.forEach((t, k) => ctx.fillText(t, L * (0.06 + k * 0.24), ty2));
      ctx.restore();
    });
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = S * 0.004; ctx.strokeRect(g.x, g.y, g.w, g.h);
  },
});
def('card', 'Thẻ bo góc', 'classic', {
  geom: (w, h) => rectGeom(w, h, 0.11, 0.11, 0.11, 0.11, 0.03),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#e9edf3');
    const gr = ctx.createRadialGradient(g.W / 2, g.H * 0.4, 0, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.75);
    gr.addColorStop(0, sc(c, 0.5)); gr.addColorStop(1, sc(c, -0.06));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    const e = S * 0.035;
    softCard(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.clip.r + e, '#ffffff', S * 0.05, S * 0.016, 'rgba(30,40,70,0.28)');
  },
  over() {},
});
def('stamp', 'Tem thư', 'classic', {
  geom: (w, h) => rectGeom(w, h, 0.15, 0.15, 0.25, 0.15),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), bg = tintOf(o, '#e7dac3'), rnd = rng('stamp');
    ctx.fillStyle = rgb(bg); ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = sc(bg, -0.25, 0.25);
    ctx.beginPath();
    for (let i = 0; i < 260; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.0008 + rnd() * 0.0016); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); }
    ctx.fill();
    const M = S * 0.055, px = M, py = M, pw = g.W - 2 * M, ph = g.H - 2 * M;
    softCard(ctx, px, py, pw, ph, 0, '#fffdf7', S * 0.02, S * 0.008, 'rgba(60,40,10,0.35)');
    // răng cưa
    const hr = S * 0.011, step = S * 0.034;
    ctx.fillStyle = rgb(bg); ctx.beginPath();
    const edge = (x0, y0, x1, y1) => {
      const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.round(L / step));
      for (let k = 0; k <= n; k++) { const t = k / n, x = lerp(x0, x1, t), y = lerp(y0, y1, t); ctx.moveTo(x + hr, y); ctx.arc(x, y, hr, 0, TAU); }
    };
    edge(px, py, px + pw, py); edge(px + pw, py, px + pw, py + ph); edge(px, py + ph, px + pw, py + ph); edge(px, py, px, py + ph);
    ctx.fill();
    // viền màu trong
    const ink = [176, 58, 46], e = S * 0.022;
    ctx.strokeStyle = rgb(ink); ctx.lineWidth = S * 0.005;
    ctx.strokeRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e);
    const b = bandBottom(g);
    ctx.save(); ctx.font = `700 ${b.h * 0.3}px ${SERIF}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = rgb(ink);
    ctx.fillText('4000đ', g.x + g.w + e, b.top + b.h * 0.42); ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), ink = [176, 58, 46];
    const str = o && o.text && o.text.trim() ? o.text.trim() : 'VIỆT NAM';
    ctx.save(); ctx.font = `700 ${b.h * 0.24}px ${SERIF}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = rgb(ink);
    let fs = b.h * 0.24; const mw = g.w * 0.6; const w0 = ctx.measureText(str).width; if (w0 > mw) { fs *= mw / w0; ctx.font = `700 ${fs}px ${SERIF}`; }
    ctx.fillText(str, g.x - S * 0.022, b.top + b.h * 0.42); ctx.restore();
    // khuôn dấu bưu điện
    const cx = g.x + g.w * 0.92, cy = g.y + g.h * 0.08, R = S * 0.09;
    ctx.save(); ctx.globalAlpha = 0.5; ctx.strokeStyle = '#26263a'; ctx.fillStyle = '#26263a'; ctx.lineWidth = S * 0.004;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.8, 0, TAU); ctx.stroke();
    ctx.font = `700 ${R * 0.28}px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('MẬT MÍA', cx, cy - R * 0.18); ctx.font = `${R * 0.22}px ${SANS}`; ctx.fillText('★ ★ ★', cx, cy + R * 0.2);
    ctx.lineWidth = S * 0.005;
    for (let k = 0; k < 4; k++) {
      const yy = cy - R * 0.45 + k * R * 0.3; ctx.beginPath();
      for (let s = 0; s <= 24; s++) { const xx = cx - R * 1.15 - (s / 24) * R * 2.6; ctx[s ? 'lineTo' : 'moveTo'](xx, yy + Math.sin(s * 0.9) * R * 0.07); }
      ctx.stroke();
    }
    ctx.restore();
  },
});

/* ----- HÌNH DẠNG ----- */
def('circle', 'Tròn', 'shape', {
  geom: (w, h) => squareGeom(w, h, 0.1, 'circle'),
  under(ctx, g, o) {
    const c = tintOf(o, '#e7a3b3'), S = g.W, cl = g.clip;
    const gr = ctx.createRadialGradient(cl.cx, cl.cy, cl.r * 0.8, cl.cx, cl.cy, S * 0.75);
    gr.addColorStop(0, sc(c, 0.6)); gr.addColorStop(1, sc(c, 0.25));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath();
    const st = S * 0.05;
    for (let y = st / 2, j = 0; y < g.H; y += st, j++) for (let x = (j % 2 ? st / 2 : 0) + st / 4; x < g.W; x += st) { ctx.moveTo(x + S * 0.005, y); ctx.arc(x, y, S * 0.005, 0, TAU); }
    ctx.fill();
    ctx.save(); shadow(ctx, S * 0.04, S * 0.012, sc(c, -0.5, 0.45));
    ctx.beginPath(); ctx.arc(cl.cx, cl.cy, cl.r + S * 0.022, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
  },
  over(ctx, g, o) {
    const c = tintOf(o, '#e7a3b3'), S = g.W, cl = g.clip;
    ctx.beginPath(); ctx.arc(cl.cx, cl.cy, cl.r + S * 0.011, 0, TAU); ctx.strokeStyle = '#fff'; ctx.lineWidth = S * 0.024; ctx.stroke();
    ctx.beginPath(); ctx.arc(cl.cx, cl.cy, cl.r + S * 0.03, 0, TAU); ctx.strokeStyle = sc(c, -0.25); ctx.lineWidth = S * 0.005; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath();
    const n = 72, rr = cl.r + S * 0.048;
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU, x = cl.cx + Math.cos(a) * rr, y = cl.cy + Math.sin(a) * rr; ctx.moveTo(x + S * 0.004, y); ctx.arc(x, y, S * 0.004, 0, TAU); }
    ctx.fill();
  },
});
def('heart', 'Trái tim', 'shape', {
  geom: (w, h) => squareGeom(w, h, 0.1, 'heart', 1),
  under(ctx, g, o) {
    const c = tintOf(o, '#f06e8c'), S = g.W, cl = g.clip, rnd = rng('heartbg');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.72)); gr.addColorStop(1, sc(c, 0.45));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 46; i++) heartShape(ctx, rnd() * g.W, rnd() * g.H, S * (0.02 + rnd() * 0.035), shade(c, 0.2 + rnd() * 0.5), (rnd() - 0.5) * 0.8, false);
    ctx.save(); shadow(ctx, S * 0.04, S * 0.015, sc(c, -0.5, 0.5));
    ctx.beginPath(); heartPath(ctx, cl.cx, cl.cy, cl.s); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
  },
  over(ctx, g, o) {
    const c = tintOf(o, '#f06e8c'), S = g.W, cl = g.clip;
    ctx.lineJoin = 'round';
    ctx.beginPath(); heartPath(ctx, cl.cx, cl.cy, cl.s);
    ctx.strokeStyle = sc(c, -0.15); ctx.lineWidth = S * 0.05; ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = S * 0.03; ctx.stroke();
  },
});
def('arch', 'Cửa vòm', 'shape', {
  geom(w, h) {
    const aw = Math.min(w, Math.round(h * 0.8)), p = Math.round(0.11 * Math.min(aw, h));
    const W = aw + 2 * p, H = h + Math.round(p * 2.3);
    return { W, H, x: (W - w) / 2, y: p, w, h, clip: { type: 'arch', x: p, y: p, w: aw, h } };
  },
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#c4734f'), cl = g.clip, b = S * 0.04;
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, '#f3e9dc'); gr.addColorStop(1, '#e6d6c2');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.save(); shadow(ctx, S * 0.04, S * 0.015, 'rgba(90,50,20,0.35)');
    ctx.beginPath(); archPath(ctx, cl.x - b, cl.y - b, cl.w + 2 * b, cl.h + 2 * b);
    const ag = ctx.createLinearGradient(cl.x - b, 0, cl.x + cl.w + b, 0); ag.addColorStop(0, sc(c, 0.15)); ag.addColorStop(0.5, sc(c, 0.3)); ag.addColorStop(1, sc(c, -0.12));
    ctx.fillStyle = ag; ctx.fill(); ctx.restore();
    // bậu cửa
    const sy = cl.y + cl.h + b * 0.6, sh = S * 0.045;
    ctx.save(); shadow(ctx, S * 0.03, S * 0.012, 'rgba(90,50,20,0.35)');
    ctx.beginPath(); rrect(ctx, cl.x - b * 2, sy, cl.w + b * 4, sh, sh * 0.25);
    const lg = ctx.createLinearGradient(0, sy, 0, sy + sh); lg.addColorStop(0, sc(c, 0.4)); lg.addColorStop(1, sc(c, -0.15));
    ctx.fillStyle = lg; ctx.fill(); ctx.restore();
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H), cl = g.clip;
    ctx.beginPath(); archPath(ctx, cl.x, cl.y, cl.w, cl.h);
    ctx.strokeStyle = 'rgba(255,240,225,0.85)'; ctx.lineWidth = S * 0.008; ctx.stroke();
  },
});
def('hex', 'Lục giác', 'shape', {
  geom(w, h) {
    const D = Math.min(w, h), p = Math.round(0.1 * D), R = D / 2;
    const W = Math.round(R * Math.sqrt(3) + 2 * p), H = D + 2 * p;
    return { W, H, x: (W - w) / 2, y: (H - h) / 2, w, h, clip: { type: 'hex', cx: W / 2, cy: H / 2, r: R } };
  },
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#3f9c8c'), cl = g.clip;
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.8)); gr.addColorStop(1, sc(c, 0.55));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = S * 0.003;
    const hr = S * 0.045, dx = hr * Math.sqrt(3);
    ctx.beginPath();
    for (let j = 0, y = 0; y < g.H + hr; y += hr * 1.5, j++) for (let x = j % 2 ? dx / 2 : 0; x < g.W + dx; x += dx) hexPath(ctx, x, y, hr);
    ctx.stroke();
    ctx.save(); shadow(ctx, S * 0.04, S * 0.015, sc(c, -0.6, 0.45));
    ctx.beginPath(); hexPath(ctx, cl.cx, cl.cy, cl.r + S * 0.045); ctx.fillStyle = rgb(c); ctx.fill(); ctx.restore();
    ctx.beginPath(); hexPath(ctx, cl.cx, cl.cy, cl.r + S * 0.022); ctx.strokeStyle = '#f2d27a'; ctx.lineWidth = S * 0.006; ctx.stroke();
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H), cl = g.clip;
    ctx.lineJoin = 'round'; ctx.beginPath(); hexPath(ctx, cl.cx, cl.cy, cl.r); ctx.strokeStyle = '#fff'; ctx.lineWidth = S * 0.01; ctx.stroke();
  },
});

/* ----- HOA LÁ ----- */
const GREENS = [C('#4f8a3c'), C('#6aa84f'), C('#3d6e34'), C('#86b960')];
def('wreath', 'Vòng hoa', 'nature', {
  geom: (w, h) => squareGeom(w, h, 0.17, 'circle', 0.98),
  under(ctx, g, o) {
    const S = g.W, cl = g.clip;
    const gr = ctx.createRadialGradient(cl.cx, cl.cy, cl.r * 0.9, cl.cx, cl.cy, S * 0.72);
    gr.addColorStop(0, '#fbf6ee'); gr.addColorStop(1, '#efe4d4');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.save(); shadow(ctx, S * 0.05, S * 0.02, 'rgba(80,60,30,0.35)');
    ctx.beginPath(); ctx.arc(cl.cx, cl.cy, cl.r, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
  },
  over(ctx, g, o) {
    const S = g.W, cl = g.clip, rnd = rng('wreath'), rc = tintOf(o, '#e7809a');
    const R = cl.r + S * 0.005;
    const at = (a, d = 0) => [cl.cx + Math.cos(a) * (R + d), cl.cy + Math.sin(a) * (R + d)];
    // cành
    ctx.lineWidth = S * 0.004; ctx.strokeStyle = 'rgba(100,80,50,0.85)';
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      for (let i = 0; i <= 180; i++) { const a = (i / 180) * TAU, d = Math.sin(a * 9 + k * 2.2) * S * 0.008; const p = at(a, d); ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1]); }
      ctx.stroke();
    }
    // lá
    const N = 54;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU + (rnd() - 0.5) * 0.06, p = at(a, (rnd() - 0.5) * S * 0.02);
      const dir = a + Math.PI / 2 + (i % 2 ? 0.75 : -0.75) + (rnd() - 0.5) * 0.3;
      leaf(ctx, p[0], p[1], S * (0.06 + rnd() * 0.03), dir, GREENS[i % 4], { wid: 0.4 });
    }
    // cụm hoa
    const roseCols = [rc, shade(rc, 0.45), C('#f6d2c4')];
    const cluster = (a0, big) => {
      for (const [da, dd, sz] of [[-0.45, 0.01, 0.06], [0.45, 0, 0.055], [-0.62, -0.03, 0.05], [0.64, 0.03, 0.045]]) { const p = at(a0 + da, S * dd); leaf(ctx, p[0], p[1], S * sz * 1.6, a0 + da * 2 + Math.PI / 2 * Math.sign(da), GREENS[2], { wid: 0.45 }); }
      for (const [da, dd, k] of [[-0.25, 0.01, 1], [0.24, -0.005, 2], [0.02, -0.015, 3]]) { const p = at(a0 + da * (big ? 1 : 0.8), S * dd); bud(ctx, p[0], p[1], S * 0.022, a0 + da * 6, roseCols[k % 2]); }
      for (const [da, dd, r, k] of [[-0.14, 0.02, 0.05, 1], [0.15, 0.015, 0.045, 2], [0, 0, 0.065, 0]]) { const p = at(a0 + da * (big ? 1 : 0.85), S * dd); rose(ctx, p[0], p[1], S * r * (big ? 1 : 0.8), roseCols[k], rnd() * TAU); }
      for (const [da, dd] of [[-0.3, -0.025], [0.3, 0.03], [-0.22, 0.05], [0.28, -0.04]]) { const p = at(a0 + da, S * dd); blossom(ctx, p[0], p[1], S * 0.022, rnd() * TAU, C('#fffaf2'), C('#f2c14e'), { stamen: false, round: 0.6, edge: 0.1 }); }
    };
    // hoa nhỏ rải rác
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + 0.2;
      const d1 = Math.abs(((a - Math.PI * 0.75 + TAU * 3) % TAU)), d2 = Math.abs(((a + Math.PI * 0.25 + TAU * 3) % TAU));
      if (Math.min(d1, TAU - d1) < 0.85 || Math.min(d2, TAU - d2) < 0.7) continue;
      const p = at(a, (rnd() - 0.5) * S * 0.02);
      if (i % 3 === 0) bud(ctx, p[0], p[1], S * 0.018, a + 1.4, roseCols[1]);
      else blossom(ctx, p[0], p[1], S * 0.018, rnd() * TAU, i % 2 ? C('#fffaf2') : shade(rc, 0.55), C('#f2c14e'), { stamen: false, round: 0.6, edge: 0.1 });
    }
    // quả mọng
    ctx.fillStyle = '#c44a5c';
    ctx.beginPath();
    for (let i = 0; i < 14; i++) { const p = at(rnd() * TAU, (rnd() - 0.5) * S * 0.05); ctx.moveTo(p[0] + S * 0.006, p[1]); ctx.arc(p[0], p[1], S * 0.006, 0, TAU); }
    ctx.fill();
    cluster(Math.PI * 0.75, true);
    cluster(-Math.PI * 0.25, false);
  },
});
def('vine', 'Dây leo', 'nature', {
  geom: (w, h) => rectGeom(w, h, 0.1, 0.1, 0.1, 0.1),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#f5f2e8');
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    const e = S * 0.03;
    ctx.strokeStyle = 'rgba(90,120,70,0.5)'; ctx.lineWidth = S * 0.002; ctx.strokeRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e);
    ctx.save(); shadow(ctx, S * 0.02, S * 0.006, 'rgba(0,0,0,0.25)'); ctx.fillStyle = '#fff'; ctx.fillRect(g.x, g.y, g.w, g.h); ctx.restore();
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H), rnd = rng('vine');
    const run = (x0, y0, dx, dy, len, side) => {
      const n = Math.round(len / (S * 0.012)), pts = [];
      for (let i = 0; i <= n; i++) { const t = i / n, w = Math.sin(t * Math.PI * 3.2) * S * 0.018; pts.push([x0 + dx * len * t + -dy * w, y0 + dy * len * t + dx * w, t]); }
      ctx.strokeStyle = '#5c7a3a'; ctx.lineCap = 'round';
      for (let i = 1; i < pts.length; i++) { ctx.lineWidth = S * 0.008 * (1 - pts[i][2] * 0.7); ctx.beginPath(); ctx.moveTo(pts[i - 1][0], pts[i - 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke(); }
      const ang = Math.atan2(dy, dx);
      for (let i = 2, k = 0; i < pts.length - 1; i += 3, k++) {
        const [px, py, t] = pts[i], sg = k % 2 ? 1 : -1;
        leaf(ctx, px, py, S * (0.065 - t * 0.035) * (0.85 + rnd() * 0.3), ang + sg * (0.9 + rnd() * 0.4), GREENS[k % 4], { wid: 0.5 });
        if (k % 5 === 3) { // tua cuốn
          ctx.strokeStyle = '#6d8f45'; ctx.lineWidth = S * 0.0025; ctx.beginPath();
          for (let s = 0; s <= 24; s++) { const u = s / 24, a = ang - sg * (1.2 + u * 9), r = S * 0.02 * (1 - u * 0.8); ctx[s ? 'lineTo' : 'moveTo'](px + Math.cos(ang - sg * 1.2) * S * 0.02 * u * 1.4 + Math.cos(a) * r * u, py + Math.sin(ang - sg * 1.2) * S * 0.02 * u * 1.4 + Math.sin(a) * r * u); }
          ctx.stroke();
        }
        if (k % 4 === 1) blossom(ctx, px - sg * dy * S * 0.02, py + sg * dx * S * 0.02, S * 0.014, rnd() * TAU, C('#ffffff'), C('#f5c542'), { stamen: false, round: 0.6, edge: 0.08 });
      }
    };
    const ins = S * 0.0;
    run(g.x + ins, g.y + ins, 1, 0, g.w * 0.62, 1);
    run(g.x + ins, g.y + ins, 0, 1, g.h * 0.55, -1);
    run(g.x + g.w - ins, g.y + g.h - ins, -1, 0, g.w * 0.62, 1);
    run(g.x + g.w - ins, g.y + g.h - ins, 0, -1, g.h * 0.55, -1);
    for (const [cx, cy] of [[g.x, g.y], [g.x + g.w, g.y + g.h]]) {
      for (let k = 0; k < 5; k++) leaf(ctx, cx, cy, S * 0.07, (k / 5) * TAU + 0.3, GREENS[k % 4], { wid: 0.5 });
      rose(ctx, cx, cy, S * 0.035, C('#f3f0e6'), 0.4);
    }
  },
});
def('sakura', 'Hoa anh đào', 'nature', {
  geom: (w, h) => rectGeom(w, h, 0.08, 0.08, 0.08, 0.08),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fdeef2');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, 0.4)); gr.addColorStop(1, rgb(c));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H), rnd = rng('sakura');
    const pink = C('#ffc2d1'), deep = C('#d9456a');
    const doBranch = (x, y, a, len, wid) => {
      const br = grow(rnd, x, y, a, len, wid, 2, { segs: [], nodes: [], tips: [] }, 0.42);
      drawBranch(ctx, br, C('#4a3029'));
      const spots = [...br.tips.map((t) => [...t, 1]), ...br.nodes.filter((_, i) => i % 2 === 0).map((t) => [...t, 0.8])];
      for (const [px, py, aa, k] of spots) {
        for (let j = 0; j < 2; j++) {
          const r = S * (0.022 + rnd() * 0.012) * k, ox = (rnd() - 0.5) * S * 0.05, oy = (rnd() - 0.5) * S * 0.05;
          blossom(ctx, px + ox, py + oy, r, rnd() * TAU, shade(pink, rnd() * 0.3), deep, { notch: 0.16, round: 0.6, edge: 0.18 });
        }
        if (rnd() < 0.6) bud(ctx, px + Math.cos(aa) * S * 0.03, py + Math.sin(aa) * S * 0.03, S * 0.012, aa, C('#f28aa6'));
      }
    };
    doBranch(g.W + S * 0.02, S * 0.035, Math.PI * 0.96, S * 0.4, S * 0.03);
    doBranch(-S * 0.02, g.H - S * 0.035, -0.2, S * 0.22, S * 0.02);
    // cánh rơi
    for (let i = 0; i < 16; i++) {
      const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.008 + rnd() * 0.008);
      ctx.save(); ctx.translate(x, y); ctx.rotate(rnd() * TAU);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(r, -r, r * 2, -r * 0.4, r * 2, 0); ctx.lineTo(r * 1.7, r * 0.15); ctx.lineTo(r * 2, r * 0.35); ctx.bezierCurveTo(r * 1.6, r * 1, r * 0.6, r * 0.8, 0, 0);
      ctx.fillStyle = rgb(shade(pink, rnd() * 0.3), 0.9); ctx.fill(); ctx.restore();
    }
  },
});
def('daisy', 'Viền cúc', 'nature', {
  geom: (w, h) => rectGeom(w, h, 0.13, 0.13, 0.13, 0.13),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#bcd8b0'), rnd = rng('daisybg');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.25)); gr.addColorStop(1, sc(c, -0.05));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath();
    for (let i = 0; i < 120; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * 0.003; ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); }
    ctx.fill();
    const e = S * 0.012;
    ctx.fillStyle = '#fff'; ctx.fillRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e);
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H), rnd = rng('daisy'), m = g.x * 0.55;
    const pts = rectPerimeterPoints(m, m, g.W - 2 * m, g.H - 2 * m, S * 0.13);
    for (const [px, py] of pts) for (let k = 0; k < 2; k++) leaf(ctx, px, py, S * 0.07, rnd() * TAU, GREENS[(k + 1) % 4], { wid: 0.35 });
    const cols = [C('#ffffff'), C('#ffffff'), C('#fff4f8')];
    pts.forEach(([px, py], i) => daisy(ctx, px + (rnd() - 0.5) * S * 0.015, py + (rnd() - 0.5) * S * 0.015, S * (0.048 + rnd() * 0.014), rnd() * TAU, cols[i % 3]));
    for (const [cx, cy] of [[m, m], [g.W - m, m], [g.W - m, g.H - m], [m, g.H - m]]) daisy(ctx, cx, cy, S * 0.07, rnd() * TAU);
  },
});
def('roses', 'Hồng góc', 'nature', {
  geom: (w, h) => rectGeom(w, h, 0.09, 0.09, 0.09, 0.09),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H);
    ctx.fillStyle = '#f8f1ea'; ctx.fillRect(0, 0, g.W, g.H);
    const e = S * 0.03;
    ctx.strokeStyle = '#c9a45c'; ctx.lineWidth = S * 0.003; ctx.strokeRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e);
    ctx.strokeRect(g.x - e * 1.4, g.y - e * 1.4, g.w + 2.8 * e, g.h + 2.8 * e);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('roses'), rc = tintOf(o, '#d9506d');
    const cols = [rc, shade(rc, 0.45), C('#f7dccf')];
    const bouquet = (cx, cy, rot) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
      for (let k = 0; k < 9; k++) { const a = -0.5 + (k / 8) * (Math.PI * 0.5 + 1); leaf(ctx, S * 0.02, S * 0.02, S * (0.1 + rnd() * 0.05), a, GREENS[k % 4], { wid: 0.42 }); }
      ctx.fillStyle = '#ffffff';
      for (let k = 0; k < 26; k++) { const a = -0.3 + rnd() * 2.2, d = S * (0.1 + rnd() * 0.1); blossom(ctx, Math.cos(a) * d, Math.sin(a) * d, S * 0.009, rnd() * TAU, C('#ffffff'), C('#f1d58a'), { stamen: false, edge: 0.05 }); }
      for (const [a, d] of [[1.35, 0.16], [0.05, 0.17]]) bud(ctx, Math.cos(a) * S * d, Math.sin(a) * S * d, S * 0.025, a, cols[1]);
      rose(ctx, S * 0.13, S * 0.03, S * 0.05, cols[1], 1);
      rose(ctx, S * 0.03, S * 0.13, S * 0.048, cols[2], 2);
      rose(ctx, S * 0.065, S * 0.065, S * 0.065, cols[0], 0.3);
      ctx.restore();
    };
    ctx.save(); ctx.translate(g.x - S * 0.03, g.y - S * 0.03); ctx.scale(1.5, 1.5); bouquet(0, 0, 0); ctx.restore();
    ctx.save(); ctx.translate(g.x + g.w + S * 0.03, g.y + g.h + S * 0.03); ctx.scale(1.35, 1.35); bouquet(0, 0, Math.PI); ctx.restore();
  },
});

/* ----- SỰ KIỆN ----- */
def('tet', 'Tết', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.13, 0.12, 0.19, 0.12),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#c0161f');
    const gr = ctx.createRadialGradient(g.W / 2, g.H * 0.45, S * 0.2, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.75);
    gr.addColorStop(0, sc(c, 0.12)); gr.addColorStop(1, sc(c, -0.35));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    // hoa văn mây/caro vàng mờ
    ctx.strokeStyle = 'rgba(255,205,90,0.16)'; ctx.lineWidth = S * 0.003;
    const st = S * 0.07; ctx.beginPath();
    for (let y = 0, j = 0; y < g.H + st; y += st, j++) for (let x = j % 2 ? st / 2 : 0; x < g.W + st; x += st) {
      ctx.moveTo(x + st * 0.22, y); ctx.arc(x, y, st * 0.22, 0, Math.PI, true); ctx.moveTo(x + st * 0.12, y); ctx.arc(x, y, st * 0.12, 0, Math.PI, true);
    }
    ctx.stroke();
    const e = S * 0.022, gold = '#f0c75e';
    ctx.strokeStyle = gold; ctx.lineWidth = S * 0.006; ctx.strokeRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e);
    ctx.lineWidth = S * 0.0025; ctx.strokeRect(g.x - e * 1.6, g.y - e * 1.6, g.w + 3.2 * e, g.h + 3.2 * e);
    const m = S * 0.025; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    const b = bandBottom(g);
    caption(ctx, g, o, 'Chúc Mừng Năm Mới', { family: SERIF, weight: '700', size: 0.36, fill: goldText(ctx, b.top + b.h * 0.3, b.top + b.h * 0.75), sh: [S * 0.01, S * 0.004, 'rgba(60,0,0,0.6)'] });
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H);
    // cành mai (trái) & đào (phải), chạy dọc viền
    flowerBranch(ctx, rng('tet27x'), S, S * 0.03, g.y + g.h * 0.8, -Math.PI / 2 + 0.15, S * 0.42, C('#ffd23a'), C('#e0661b'), 0);
    flowerBranch(ctx, rng('tet-dao'), S, g.W - S * 0.03, g.y + g.h * 0.8, -Math.PI / 2 - 0.15, S * 0.4, C('#ff9fb8'), C('#c2185b'), 0.08);
    // đèn lồng
    lantern(ctx, g.x + S * 0.01, 0, S * 0.03, S * 0.13);
    lantern(ctx, g.x + S * 0.13, 0, S * 0.0, S * 0.085);
    lantern(ctx, g.x + g.w - S * 0.01, 0, S * 0.05, S * 0.11);
    // dây pháo
    const fx = g.x + g.w - S * 0.14, fy = 0;
    ctx.strokeStyle = '#7a4b1f'; ctx.lineWidth = S * 0.004; ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy + S * 0.2); ctx.stroke();
    for (let k = 0; k < 6; k++) { const yy = fy + S * 0.04 + k * S * 0.028, sg = k % 2 ? 1 : -1; firecracker(ctx, fx, yy, S * 0.05, Math.PI / 2 + sg * 1.05); }
  },
});
def('birthday', 'Sinh nhật', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.14, 0.12, 0.19, 0.12),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fff0dc'), rnd = rng('bday');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, 0.4)); gr.addColorStop(1, sc(c, -0.04));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    const cols = ['#ff6b8b', '#ffc93c', '#4fc1e9', '#8cd790', '#b48ef0', '#ff9f5a'].map(C);
    confetti(ctx, rnd, 0, 0, g.W, g.H, 160, cols, S * 0.022, { x: g.x, y: g.y, w: g.w, h: g.h });
    ctx.save(); shadow(ctx, S * 0.03, S * 0.01, 'rgba(120,70,20,0.3)'); ctx.fillStyle = '#fff';
    const e = S * 0.014; ctx.fillRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e); ctx.restore();
    const b = bandBottom(g);
    caption(ctx, g, o, 'Chúc Mừng Sinh Nhật', { family: SERIF, weight: '700', style: 'italic', size: 0.36, fill: '#e2456b', stroke: '#fff', strokeW: S * 0.012, sh: [S * 0.01, S * 0.004, 'rgba(120,40,60,0.35)'] });
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H);
    const cols = ['#ff6b8b', '#ffc93c', '#4fc1e9', '#8cd790', '#b48ef0', '#ff9f5a'].map(C);
    const n = Math.max(7, Math.round(g.W / (S * 0.11)));
    bunting(ctx, -S * 0.02, S * 0.025, g.W + S * 0.02, S * 0.025, S * 0.06, n, cols, S * 0.08);
    // bóng bay
    const bx = g.x - S * 0.01, by = g.y + g.h;
    balloon(ctx, bx + S * 0.12, by - S * 0.2, S * 0.065, cols[2], S * 0.22);
    balloon(ctx, bx - S * 0.0, by - S * 0.28, S * 0.075, cols[0], S * 0.3);
    balloon(ctx, bx + S * 0.06, by - S * 0.08, S * 0.055, cols[1], S * 0.12);
    const rx = g.x + g.w + S * 0.01, ry = g.y + g.h * 0.35;
    balloon(ctx, rx - S * 0.02, ry, S * 0.07, cols[4], S * 0.25);
    balloon(ctx, rx + S * 0.05, ry + S * 0.11, S * 0.055, cols[3], S * 0.2);
  },
});
def('wedding', 'Tình yêu', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.12, 0.11, 0.18, 0.11),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#f6dfe0'), rnd = rng('wed');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.5)); gr.addColorStop(1, rgb(c));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 40; i++) { const x = rnd() * g.W, y = rnd() * g.H; doodle(ctx, 'heart', x, y, S * (0.008 + rnd() * 0.01), (rnd() - 0.5) * 0.6, 'rgba(220,120,140,0.35)', S * 0.002); }
    const e = S * 0.022, gold = '#c9a25a';
    ctx.strokeStyle = gold; ctx.lineWidth = S * 0.004; ctx.strokeRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e);
    ctx.lineWidth = S * 0.0018; ctx.strokeRect(g.x - e * 1.5, g.y - e * 1.5, g.w + 3 * e, g.h + 3 * e);
    const b = bandBottom(g);
    caption(ctx, g, o, 'Mãi Bên Nhau', { family: SERIF, weight: '400', style: 'italic', size: 0.4, fill: '#b2475e', letter: 0.04 });
    // nhẫn cưới nhỏ cạnh chữ
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('wed2'), rc = tintOf(o, '#e04a6a');
    bow(ctx, g.W / 2, g.y + S * 0.005, S * 0.16, shade(rc, 0.25));
    const cl = (cx, cy, flip) => {
      const list = [[0, 0, 0.09, 0], [0.07, -0.05, 0.06, 0.4], [-0.02, 0.08, 0.055, -0.3], [0.09, 0.05, 0.04, 0.2], [0.02, -0.09, 0.035, -0.2], [-0.07, 0.01, 0.035, 0.3]];
      for (const [dx, dy, s, r] of list) heartShape(ctx, cx + dx * S * flip, cy + dy * S * flip, S * s, shade(rc, rnd() * 0.45), r * flip, true);
    };
    ctx.save(); ctx.translate(g.x + g.w, g.y + g.h - S * 0.01); ctx.scale(1.5, 1.5); cl(0, 0, 1); ctx.restore();
    ctx.save(); ctx.translate(g.x + S * 0.05, g.y + S * 0.05); ctx.scale(1.4, 1.4); cl(0, 0, -1); ctx.restore();
  },
});
def('xmas', 'Giáng sinh', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.14, 0.12, 0.19, 0.12),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#1d4a36'), rnd = rng('xmasbg');
    const gr = ctx.createRadialGradient(g.W / 2, g.H * 0.45, S * 0.2, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.75);
    gr.addColorStop(0, sc(c, 0.12)); gr.addColorStop(1, sc(c, -0.35));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath();
    for (let i = 0; i < 220; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.002 + rnd() * 0.004); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); }
    ctx.fill();
    for (let i = 0; i < 16; i++) snowflake(ctx, rnd() * g.W, rnd() * g.H, S * (0.012 + rnd() * 0.016), rnd(), 'rgba(255,255,255,0.55)');
    const e = S * 0.02;
    ctx.save(); ctx.setLineDash([S * 0.02, S * 0.02]); ctx.strokeStyle = '#d6303a'; ctx.lineWidth = S * 0.01;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e);
    ctx.strokeRect(g.x - e / 2, g.y - e / 2, g.w + e, g.h + e); ctx.restore();
    caption(ctx, g, o, 'Merry Christmas', { family: SERIF, weight: '700', style: 'italic', size: 0.4, fill: '#ffffff', sh: [S * 0.012, S * 0.004, 'rgba(0,0,0,0.5)'] });
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H), rnd = rng('xmas');
    const tl = [[-S * 0.03, S * 0.02, 0.1, 0.48], [S * 0.02, -S * 0.03, 0.75, 0.36], [-S * 0.03, S * 0.03, 0.42, 0.42]];
    for (const [x, y, a, l] of tl) pine(ctx, rnd, x, y, a, S * l, S * 0.07);
    const tr = [[g.W + S * 0.03, S * 0.02, Math.PI - 0.1, 0.48], [g.W - S * 0.02, -S * 0.03, Math.PI - 0.75, 0.36], [g.W + S * 0.03, S * 0.03, Math.PI - 0.42, 0.42]];
    for (const [x, y, a, l] of tr) pine(ctx, rnd, x, y, a, S * l, S * 0.07);
    const red = C('#d0202e'), gold = C('#e9b949'), blue = C('#3f7fd8');
    bauble(ctx, S * 0.3, S * 0.13, S * 0.035, red, S * 0.06);
    bauble(ctx, S * 0.16, S * 0.2, S * 0.028, gold, S * 0.05);
    bauble(ctx, g.W - S * 0.3, S * 0.15, S * 0.035, gold, S * 0.07);
    bauble(ctx, g.W - S * 0.17, S * 0.21, S * 0.03, red, S * 0.06);
    bauble(ctx, g.W - S * 0.42, S * 0.08, S * 0.024, blue, S * 0.03);
    holly(ctx, g.x + g.w - S * 0.02, g.y + g.h, S * 0.09, -0.3);
    holly(ctx, g.x + S * 0.03, g.y + g.h, S * 0.08, Math.PI + 0.3);
  },
});
def('grad', 'Tốt nghiệp', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.13, 0.12, 0.19, 0.12),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#1d2b55'), rnd = rng('gradbg');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.15)); gr.addColorStop(1, sc(c, -0.35));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 60; i++) {
      const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.005 + rnd() * 0.012);
      ctx.beginPath(); if (rnd() < 0.5) starPath(ctx, x, y, r, r * 0.45); else doodle(ctx, 'spark', x, y, r, 0, 'rgba(255,220,140,0.8)', 0);
      ctx.fillStyle = `rgba(245,205,110,${0.35 + rnd() * 0.5})`; ctx.fill();
    }
    const e = S * 0.02;
    ctx.strokeStyle = '#e8c36a'; ctx.lineWidth = S * 0.006; ctx.strokeRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e);
    const b = bandBottom(g);
    caption(ctx, g, o, 'Chúc Mừng Tốt Nghiệp', { family: SERIF, weight: '700', size: 0.34, fill: goldText(ctx, b.top + b.h * 0.3, b.top + b.h * 0.75), letter: 0.02 });
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H), rnd = rng('grad');
    gradCap(ctx, g.x + S * 0.03, g.y - S * 0.0, S * 0.22, -0.3);
    diploma(ctx, g.x + g.w - S * 0.05, g.y + g.h - S * 0.02, S * 0.26, -0.5);
    for (let i = 0; i < 10; i++) {
      const x = g.W * 0.65 + rnd() * g.W * 0.35, y = rnd() * g.y * 1.6, r = S * (0.01 + rnd() * 0.015);
      ctx.beginPath(); starPath(ctx, x, y, r, r * 0.45, 5, rnd()); ctx.fillStyle = '#f3cf6b'; ctx.fill();
    }
  },
});

/* ----- DỄ THƯƠNG ----- */
const PASTEL = ['#ff9ab5', '#ffd166', '#8fd3f4', '#a7e3a1', '#c9a7f5', '#ffb38a'].map(C);
def('scrapbook', 'Sổ dán', 'cute', {
  geom: (w, h) => rectGeom(w, h, 0.12, 0.11, 0.12, 0.11),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fdf0e2'), rnd = rng('scrap');
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = sc(c, -0.2, 0.6); ctx.beginPath();
    const st = S * 0.03;
    for (let y = st / 2; y < g.H; y += st) for (let x = st / 2; x < g.W; x += st) { ctx.moveTo(x + S * 0.0018, y); ctx.arc(x, y, S * 0.0018, 0, TAU); }
    ctx.fill();
    const kinds = ['star', 'heart', 'spark', 'swirl', 'wave', 'flower', 'dot'];
    const pos = rectPerimeterPoints(g.x * 0.5, g.y * 0.5, g.W - g.x, g.H - g.y, S * 0.085);
    pos.forEach(([x, y], i) => {
      const col = PASTEL[i % PASTEL.length], k = kinds[Math.floor(rnd() * kinds.length)];
      doodle(ctx, k, x + (rnd() - 0.5) * S * 0.03, y + (rnd() - 0.5) * S * 0.03, S * (0.016 + rnd() * 0.01), (rnd() - 0.5) * 0.8, sc(col, -0.15), S * 0.004);
    });
    const e = S * 0.022;
    ctx.save(); ctx.translate(g.x + g.w / 2, g.y + g.h / 2); ctx.rotate(-0.012);
    softCard(ctx, -g.w / 2 - e, -g.h / 2 - e, g.w + 2 * e, g.h + 2 * e, 0, '#fff', S * 0.02, S * 0.008, 'rgba(80,50,20,0.25)');
    ctx.restore();
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H), rnd = rng('scrap2');
    washi(ctx, g.x + S * 0.02, g.y + S * 0.02, S * 0.24, S * 0.06, -Math.PI / 4, PASTEL[0], 'stripe', rnd);
    washi(ctx, g.x + g.w - S * 0.02, g.y + S * 0.02, S * 0.24, S * 0.06, Math.PI / 4, PASTEL[2], 'dot', rnd);
    washi(ctx, g.x + g.w / 2, g.y + g.h + S * 0.005, S * 0.22, S * 0.06, 0.06, PASTEL[1], 'star', rnd);
    doodle(ctx, 'heart', g.x + g.w - S * 0.05, g.y + g.h - S * 0.05, S * 0.03, 0.2, '#ff6f91', S * 0.006);
    doodle(ctx, 'spark', g.x + g.w - S * 0.1, g.y + g.h - S * 0.03, S * 0.018, 0, '#ffd166', 0);
  },
});
def('cloud', 'Mây cầu vồng', 'cute', {
  geom: (w, h) => rectGeom(w, h, 0.15, 0.13, 0.15, 0.13, 0.03),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#bfe3fb'), rnd = rng('cloudbg');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, rgb(c)); gr.addColorStop(1, '#fde3ef');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    // cầu vồng
    const cx = g.x + g.w, cy = g.y + S * 0.02, R = S * 0.24, band = S * 0.022;
    ['#ff8fa3', '#ffbd73', '#ffe57a', '#9be39b', '#8fd0ff', '#c4a3ff'].forEach((col, i) => {
      ctx.beginPath(); ctx.arc(cx, cy, R - i * band, Math.PI, TAU); ctx.strokeStyle = col; ctx.lineWidth = band * 1.02; ctx.stroke();
    });
    for (let i = 0; i < 16; i++) doodle(ctx, 'spark', rnd() * g.W, rnd() * g.H, S * (0.008 + rnd() * 0.012), 0, 'rgba(255,255,255,0.95)', 0);
    const e = S * 0.016;
    ctx.save(); shadow(ctx, S * 0.03, S * 0.01, 'rgba(70,110,170,0.3)');
    ctx.beginPath(); rrect(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.clip.r + e); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H);
    const cx = g.x + g.w, cy = g.y + S * 0.02, R = S * 0.24;
    cloud(ctx, cx - R + S * 0.06, cy + S * 0.03, S * 0.13);
    cloud(ctx, cx + R - S * 0.06, cy + S * 0.03, S * 0.11);
    cloud(ctx, g.x + S * 0.04, g.y + g.h + S * 0.03, S * 0.2);
    cloud(ctx, g.x + S * 0.24, g.y + g.h + S * 0.06, S * 0.13);
    cloud(ctx, g.x + g.w - S * 0.02, g.y + g.h * 0.62, S * 0.1);
    cloud(ctx, g.x - S * 0.02, g.y + S * 0.08, S * 0.1);
  },
});
def('bubbles', 'Bong bóng', 'cute', {
  geom: (w, h) => rectGeom(w, h, 0.1, 0.1, 0.1, 0.1, 0.03),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#9fdcf2');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, rgb(c)); gr.addColorStop(1, '#d9c4f5');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    const e = S * 0.012;
    ctx.beginPath(); rrect(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.clip.r + e); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
  },
  over(ctx, g) {
    const S = Math.min(g.W, g.H), rnd = rng('bubbles');
    const pts = rectPerimeterPoints(g.x * 0.5, g.y * 0.5, g.W - g.x, g.H - g.y, S * 0.1);
    pts.forEach(([x, y], i) => { if (rnd() < 0.3) return; bubble(ctx, x + (rnd() - 0.5) * S * 0.05, y + (rnd() - 0.5) * S * 0.05, S * (0.015 + rnd() * 0.035)); });
    bubble(ctx, g.x + S * 0.02, g.y + g.h - S * 0.04, S * 0.09);
    bubble(ctx, g.x + S * 0.12, g.y + g.h + S * 0.01, S * 0.05);
    bubble(ctx, g.x + g.w - S * 0.03, g.y + S * 0.05, S * 0.075);
    bubble(ctx, g.x + g.w - S * 0.12, g.y - S * 0.01, S * 0.04);
  },
});
def('notebook', 'Sổ tay', 'cute', {
  geom: (w, h) => rectGeom(w, h, 0.17, 0.08, 0.13, 0.13),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fffdf5'), Y0 = S * 0.05;
    const bg = ctx.createLinearGradient(0, 0, 0, Y0); bg.addColorStop(0, '#cfd6df'); bg.addColorStop(1, '#b9c2ce');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, g.W, Y0 + 2);
    ctx.save(); shadow(ctx, S * 0.012, S * 0.004, 'rgba(0,0,0,0.3)');
    ctx.fillStyle = rgb(c); ctx.fillRect(0, Y0, g.W, g.H - Y0); ctx.restore();
    ctx.strokeStyle = 'rgba(90,150,220,0.35)'; ctx.lineWidth = S * 0.002;
    ctx.beginPath(); for (let y = S * 0.16; y < g.H; y += S * 0.042) { ctx.moveTo(0, y); ctx.lineTo(g.W, y); } ctx.stroke();
    ctx.strokeStyle = 'rgba(230,80,90,0.55)'; ctx.lineWidth = S * 0.0025;
    const mx = g.x * 0.62; ctx.beginPath(); ctx.moveTo(mx, Y0); ctx.lineTo(mx, g.H); ctx.stroke();
    const n = Math.max(6, Math.round(g.W / (S * 0.06))), step = g.W / n;
    ctx.fillStyle = '#4a4d57';
    ctx.beginPath(); for (let i = 0; i < n; i++) { const x = (i + 0.5) * step, y = S * 0.095; ctx.moveTo(x + S * 0.01, y); ctx.arc(x, y, S * 0.01, 0, TAU); } ctx.fill();
    const e = S * 0.012;
    softCard(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, 0, '#fff', S * 0.018, S * 0.006, 'rgba(0,0,0,0.25)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H);
    const n = Math.max(6, Math.round(g.W / (S * 0.06))), step = g.W / n, hy = S * 0.095;
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * step;
      const gr = ctx.createLinearGradient(x - S * 0.02, 0, x + S * 0.02, 0);
      gr.addColorStop(0, '#5d616b'); gr.addColorStop(0.5, '#f5f6f8'); gr.addColorStop(1, '#7a7f8a');
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = S * 0.011;
      const path = () => { ctx.beginPath(); ctx.moveTo(x, hy); ctx.bezierCurveTo(x + S * 0.004, hy - S * 0.07, x - S * 0.022, hy - S * 0.085, x - S * 0.02, S * 0.045); };
      path(); ctx.stroke();
      ctx.strokeStyle = gr; ctx.lineWidth = S * 0.0075; path(); ctx.stroke();
    }
    // kẹp giấy
    const px = g.x + g.w - S * 0.08, py = g.y - S * 0.035, L = S * 0.13, W2 = S * 0.03;
    ctx.save(); ctx.translate(px, py); ctx.rotate(0.12);
    ctx.strokeStyle = '#9aa0aa'; ctx.lineWidth = S * 0.006; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(W2 * 0.3, L * 0.75); ctx.lineTo(W2 * 0.3, W2 * 0.5); ctx.arc(0, W2 * 0.5, W2 * 0.3, 0, Math.PI, true); ctx.lineTo(-W2 * 0.3, L * 0.85);
    ctx.arc(W2 * 0.05, L * 0.85, W2 * 0.35, Math.PI, 0, true); ctx.lineTo(W2 * 0.4, W2 * 0.4); ctx.stroke();
    ctx.restore();
    if (o && o.text) caption(ctx, g, o, '', { family: HAND, fill: '#2f4f8f', weight: '400', size: 0.42 });
  },
});
def('sticky', 'Giấy nhớ', 'cute', {
  geom: (w, h) => rectGeom(w, h, 0.15, 0.12, 0.22, 0.12),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#ffe37a');
    const bg = ctx.createLinearGradient(0, 0, g.W, g.H); bg.addColorStop(0, '#e4e8ee'); bg.addColorStop(1, '#c9d0da');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, g.W, g.H);
    const M = S * 0.045, x0 = M, y0 = M, w = g.W - 2 * M, h = g.H - 2 * M, curl = S * 0.09;
    ctx.save(); shadow(ctx, S * 0.03, S * 0.014, 'rgba(40,40,60,0.35)', S * 0.006);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + w, y0); ctx.lineTo(x0 + w, y0 + h - curl); ctx.quadraticCurveTo(x0 + w - curl * 0.2, y0 + h - curl * 0.2, x0 + w - curl, y0 + h); ctx.lineTo(x0, y0 + h); ctx.closePath();
    const ng = ctx.createLinearGradient(0, y0, 0, y0 + h); ng.addColorStop(0, sc(c, 0.25)); ng.addColorStop(1, sc(c, -0.04));
    ctx.fillStyle = ng; ctx.fill(); ctx.restore();
    // mép quăn
    ctx.beginPath(); ctx.moveTo(x0 + w, y0 + h - curl); ctx.quadraticCurveTo(x0 + w - curl * 0.75, y0 + h - curl * 0.6, x0 + w - curl, y0 + h); ctx.quadraticCurveTo(x0 + w - curl * 0.2, y0 + h - curl * 0.2, x0 + w, y0 + h - curl);
    const cg = ctx.createLinearGradient(x0 + w - curl, y0 + h - curl, x0 + w, y0 + h); cg.addColorStop(0, sc(c, 0.4)); cg.addColorStop(1, sc(c, -0.2));
    ctx.fillStyle = cg; ctx.fill();
    // dải keo trên cùng
    ctx.fillStyle = sc(c, -0.06, 0.6); ctx.fillRect(x0, y0, w, S * 0.05);
    const e = S * 0.012; ctx.save(); shadow(ctx, S * 0.012, S * 0.004, 'rgba(0,0,0,0.2)'); ctx.fillStyle = '#fff'; ctx.fillRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e); ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('sticky');
    washi(ctx, g.x + g.w / 2, g.y - S * 0.005, S * 0.2, S * 0.055, -0.05, C('#f4f1ea'), 'plain', rnd);
    caption(ctx, g, o, '', { family: HAND, fill: '#3a3a3a', weight: '400', size: 0.36 });
    if (!(o && o.text)) {
      const b = bandBottom(g);
      doodle(ctx, 'heart', g.W / 2, b.top + b.h * 0.42, b.h * 0.14, 0, '#e2456b', S * 0.006);
    }
  },
});

/* ============================== NỔI BẬT: Tết 2027 & Noel ============================== */
const RED = C('#c8161d'), GOLD = C('#e9b949');
function goldGrad(ctx, y0, y1) {
  const gr = ctx.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, '#fff7cf'); gr.addColorStop(0.32, '#f7d570'); gr.addColorStop(0.55, '#c8891b'); gr.addColorStop(0.78, '#ffe597'); gr.addColorStop(1, '#b67812');
  return gr;
}
/** chữ lớn kiểu poster: nhiều lớp viền + tô vàng/màu + glow. */
function fancy(ctx, str, cx, cy, size, maxW, { family = SERIF, weight = '700', style = '', fill = 'gold', outline = [[0.2, '#fff1b8'], [0.12, '#8f0f14']], glow = null, drop = null, squeeze = 0 } = {}) {
  if (!str) return 0;
  ctx.save();
  let fs = size; const setF = () => { ctx.font = `${style} ${weight} ${fs}px ${family}`.trim(); }; setF();
  let w = ctx.measureText(str).width;
  if (w > maxW && squeeze) { const k = Math.max(squeeze, maxW / w); ctx.translate(cx, 0); ctx.scale(k, 1); ctx.translate(-cx, 0); w *= k; }
  if (w > maxW) { fs *= maxW / w; setF(); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  if (glow) shadow(ctx, fs * 0.35, 0, glow);
  else if (drop) shadow(ctx, fs * 0.08, fs * 0.06, drop);
  for (const [lw, col] of outline) { ctx.lineWidth = fs * lw; ctx.strokeStyle = col; ctx.strokeText(str, cx, cy); noShadow(ctx); }
  ctx.fillStyle = fill === 'gold' ? goldGrad(ctx, cy - fs * 0.45, cy + fs * 0.4) : fill;
  ctx.fillText(str, cx, cy);
  ctx.restore();
  return fs;
}
function perimPts(x, y, w, h, step) {
  const P = 2 * (w + h), n = Math.max(8, Math.round(P / step)), out = [];
  for (let i = 0; i < n; i++) {
    let d = (i / n) * P;
    if (d < w) out.push([x + d, y, 0]);
    else if ((d -= w) < h) out.push([x + w, y + d, Math.PI / 2]);
    else if ((d -= h) < w) out.push([x + w - d, y + h, Math.PI]);
    else { d -= w; out.push([x, y + h - d, -Math.PI / 2]); }
  }
  return out;
}
/** hoạ tiết mây cát tường (2 vòng xoắn nối nhau), chỉ nét. */
function cloudScroll(ctx, x, y, s, flip = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(flip, 1);
  ctx.beginPath();
  const spiral = (cx, cy, R, a0, turns, dir, move) => {
    for (let i = 0; i <= 28; i++) { const t = i / 28, a = a0 + dir * t * turns * TAU, r = R * (1 - 0.72 * t); ctx[move && !i ? 'moveTo' : 'lineTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  };
  spiral(0, 0, s * 0.5, Math.PI / 2, 1.05, -1, true);
  ctx.moveTo(0, s * 0.5);
  ctx.quadraticCurveTo(s * 0.55, s * 0.55, s * 0.85, s * 0.28);
  spiral(s * 0.85, s * 0.06, s * 0.22, Math.PI / 2, 1.0, -1, false);
  ctx.moveTo(0, s * 0.5); ctx.quadraticCurveTo(-s * 0.6, s * 0.56, -s * 0.95, s * 0.42);
  ctx.stroke();
  ctx.restore();
}
function firework(ctx, x, y, r, col, rnd, rays = 34) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const gl = ctx.createRadialGradient(x, y, 0, x, y, r * 1.1);
  gl.addColorStop(0, rgb(col, 0.4)); gl.addColorStop(0.5, rgb(col, 0.12)); gl.addColorStop(1, rgb(col, 0));
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, r * 1.1, 0, TAU); ctx.fill();
  ctx.lineCap = 'round';
  const tip = shade(col, 0.55);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * TAU + (rnd() - 0.5) * 0.08, r0 = r * 0.12, r1 = r * (0.78 + rnd() * 0.25), c = Math.cos(a), s = Math.sin(a);
    const gr = ctx.createLinearGradient(x + c * r0, y + s * r0, x + c * r1, y + s * r1);
    gr.addColorStop(0, rgb(col, 0)); gr.addColorStop(1, rgb(tip, 0.95));
    ctx.strokeStyle = gr; ctx.lineWidth = r * 0.022;
    ctx.beginPath(); ctx.moveTo(x + c * r0, y + s * r0); ctx.quadraticCurveTo(x + c * r1 * 0.7, y + s * r1 * 0.7 + r * 0.03, x + c * r1, y + s * r1 + r * 0.06); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,240,0.95)'; ctx.beginPath(); ctx.arc(x + c * r1, y + s * r1 + r * 0.06, r * 0.025, 0, TAU); ctx.fill();
    if (i % 2) { ctx.fillStyle = rgb(tip, 0.8); ctx.beginPath(); ctx.arc(x + c * r1 * 0.55, y + s * r1 * 0.55 + r * 0.02, r * 0.014, 0, TAU); ctx.fill(); }
  }
  ctx.restore();
}
function lixi(ctx, x, y, w, rot, col = RED) {
  const h = w * 1.55;
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  shadow(ctx, w * 0.12, w * 0.05, 'rgba(60,0,0,0.4)');
  ctx.beginPath(); rrect(ctx, -w / 2, -h / 2, w, h, w * 0.06);
  const gr = ctx.createLinearGradient(-w / 2, 0, w / 2, 0); gr.addColorStop(0, sc(col, -0.2)); gr.addColorStop(0.45, sc(col, 0.12)); gr.addColorStop(1, sc(col, -0.25));
  ctx.fillStyle = gr; ctx.fill(); noShadow(ctx);
  ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2 + h * 0.16); ctx.lineTo(0, -h / 2 + h * 0.33); ctx.lineTo(w / 2, -h / 2 + h * 0.16); ctx.lineTo(w / 2, -h / 2 + w * 0.06); ctx.lineTo(-w / 2, -h / 2 + w * 0.06); ctx.closePath();
  ctx.fillStyle = sc(col, -0.25, 0.55); ctx.fill();
  ctx.strokeStyle = rgb(GOLD); ctx.lineWidth = w * 0.022;
  ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2 + h * 0.16); ctx.lineTo(0, -h / 2 + h * 0.33); ctx.lineTo(w / 2, -h / 2 + h * 0.16); ctx.stroke();
  ctx.beginPath(); rrect(ctx, -w / 2 + w * 0.07, -h / 2 + w * 0.07, w - w * 0.14, h - w * 0.14, w * 0.04); ctx.lineWidth = w * 0.014; ctx.stroke();
  const cy = h * 0.1, R = w * 0.27;
  const cg = ctx.createRadialGradient(-R * 0.3, cy - R * 0.3, R * 0.1, 0, cy, R);
  cg.addColorStop(0, '#fff4c2'); cg.addColorStop(0.6, '#eec15a'); cg.addColorStop(1, '#b98318');
  ctx.beginPath(); ctx.arc(0, cy, R, 0, TAU); ctx.fillStyle = cg; ctx.fill();
  ctx.font = `700 ${R * 0.85}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = sc(col, -0.15);
  ctx.fillText('Lộc', 0, cy + R * 0.06);
  ctx.restore();
}
function banhChung(ctx, x, y, s, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  shadow(ctx, s * 0.12, s * 0.05, 'rgba(0,0,0,0.35)');
  ctx.beginPath(); rrect(ctx, -s / 2, -s / 2, s, s, s * 0.08);
  const gr = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2); gr.addColorStop(0, '#6aa84f'); gr.addColorStop(0.5, '#3f7d32'); gr.addColorStop(1, '#2a5a24');
  ctx.fillStyle = gr; ctx.fill(); noShadow(ctx);
  ctx.save(); ctx.clip();
  ctx.strokeStyle = 'rgba(200,240,170,0.28)'; ctx.lineWidth = s * 0.012;
  ctx.beginPath(); for (let k = -6; k <= 6; k++) { ctx.moveTo(-s, k * s * 0.09 - s * 0.5); ctx.lineTo(s, k * s * 0.09 + s * 0.3); } ctx.stroke();
  ctx.restore();
  const band = (vert, p) => {
    const bw = s * 0.055;
    const lg = vert ? ctx.createLinearGradient(p - bw / 2, 0, p + bw / 2, 0) : ctx.createLinearGradient(0, p - bw / 2, 0, p + bw / 2);
    lg.addColorStop(0, '#b49a66'); lg.addColorStop(0.5, '#f3e6bf'); lg.addColorStop(1, '#a98d58');
    ctx.fillStyle = lg;
    if (vert) ctx.fillRect(p - bw / 2, -s / 2, bw, s); else ctx.fillRect(-s / 2, p - bw / 2, s, bw);
  };
  band(true, -s / 6); band(true, s / 6); band(false, -s / 6); band(false, s / 6);
  ctx.strokeStyle = 'rgba(20,50,15,0.6)'; ctx.lineWidth = s * 0.015; ctx.beginPath(); rrect(ctx, -s / 2, -s / 2, s, s, s * 0.08); ctx.stroke();
  ctx.restore();
}
/** chú dê con (linh vật năm Mùi) — (x,y)=tâm đầu, s=bề ngang đầu. */
function goat(ctx, x, y, s, scarf = RED) {
  ctx.save(); ctx.translate(x, y); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const ink = '#5b4334', lw = s * 0.022;
  const fur = (cx, cy, r) => { const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 1.1); g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#fbf3e6'); g.addColorStop(1, '#e8d8c0'); return g; };
  const fs = (fill) => { ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke(); };
  ctx.save(); shadow(ctx, s * 0.1, s * 0.04, 'rgba(60,20,0,0.3)');
  ctx.beginPath(); ctx.ellipse(0, s * 0.66, s * 0.4, s * 0.33, 0, 0, TAU); ctx.fillStyle = fur(0, s * 0.66, s * 0.4); ctx.fill(); ctx.restore();
  ctx.beginPath(); ctx.ellipse(0, s * 0.66, s * 0.4, s * 0.33, 0, 0, TAU); ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke();
  for (const sg of [-1, 1]) {
    ctx.beginPath(); rrect(ctx, sg * s * 0.17 - s * 0.075, s * 0.8, s * 0.15, s * 0.17, s * 0.06); fs(fur(sg * s * 0.17, s * 0.88, s * 0.1));
    ctx.beginPath(); rrect(ctx, sg * s * 0.17 - s * 0.075, s * 0.92, s * 0.15, s * 0.05, s * 0.025); ctx.fillStyle = '#7b5a45'; ctx.fill();
  }
  ctx.beginPath(); ctx.moveTo(-s * 0.3, s * 0.3); ctx.quadraticCurveTo(0, s * 0.5, s * 0.3, s * 0.3); ctx.lineTo(s * 0.32, s * 0.42); ctx.quadraticCurveTo(0, s * 0.62, -s * 0.32, s * 0.42); ctx.closePath();
  ctx.fillStyle = rgb(scarf); ctx.fill(); ctx.strokeStyle = sc(scarf, -0.4); ctx.lineWidth = lw * 0.7; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(s * 0.18, s * 0.47); ctx.lineTo(s * 0.3, s * 0.72); ctx.lineTo(s * 0.4, s * 0.66); ctx.lineTo(s * 0.27, s * 0.44); ctx.closePath(); ctx.fillStyle = sc(scarf, -0.1); ctx.fill(); ctx.stroke();
  ctx.fillStyle = rgb(GOLD); ctx.beginPath();
  for (let k = -2; k <= 2; k++) { const px = k * s * 0.11, py = s * 0.44 + (1 - (k / 2.6) ** 2) * s * 0.06 - s * 0.03; ctx.moveTo(px + s * 0.02, py); ctx.arc(px, py, s * 0.02, 0, TAU); }
  ctx.fill();
  for (const sg of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(sg * s * 0.1, -s * 0.28);
    ctx.bezierCurveTo(sg * s * 0.14, -s * 0.66, sg * s * 0.52, -s * 0.66, sg * s * 0.52, -s * 0.4);
    ctx.bezierCurveTo(sg * s * 0.46, -s * 0.52, sg * s * 0.32, -s * 0.48, sg * s * 0.27, -s * 0.26); ctx.closePath();
    const hg = ctx.createLinearGradient(0, -s * 0.62, 0, -s * 0.26); hg.addColorStop(0, '#f2d7a8'); hg.addColorStop(1, '#b8875a');
    fs(hg);
    ctx.strokeStyle = 'rgba(120,80,50,0.6)'; ctx.lineWidth = lw * 0.6; ctx.beginPath();
    for (const t of [0.3, 0.5, 0.7]) { ctx.moveTo(sg * s * (0.12 + t * 0.2), -s * (0.36 + t * 0.15)); ctx.lineTo(sg * s * (0.2 + t * 0.2), -s * (0.3 + t * 0.12)); }
    ctx.stroke();
  }
  for (const sg of [-1, 1]) {
    ctx.save(); ctx.translate(sg * s * 0.46, -s * 0.04); ctx.rotate(sg * 0.38);
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.2, s * 0.085, 0, 0, TAU); fs(fur(0, 0, s * 0.2));
    ctx.beginPath(); ctx.ellipse(sg * s * 0.02, 0, s * 0.13, s * 0.045, 0, 0, TAU); ctx.fillStyle = '#f6b3b8'; ctx.fill();
    ctx.restore();
  }
  ctx.beginPath(); for (const [tx, ty, tr] of [[-0.1, -0.33, 0.09], [0.02, -0.38, 0.1], [0.12, -0.32, 0.085]]) { ctx.moveTo(tx * s + tr * s, ty * s); ctx.arc(tx * s, ty * s, tr * s, 0, TAU); }
  fs(fur(0, -s * 0.34, s * 0.15));
  ctx.beginPath(); ctx.ellipse(0, 0, s * 0.42, s * 0.37, 0, 0, TAU); fs(fur(0, 0, s * 0.42));
  for (const sg of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(sg * s * 0.17, s * 0.0, s * 0.052, s * 0.062, 0, 0, TAU); ctx.fillStyle = '#2c211b'; ctx.fill();
    ctx.beginPath(); ctx.arc(sg * s * 0.17 - s * 0.016, -s * 0.022, s * 0.019, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(sg * s * 0.28, s * 0.13, s * 0.075, s * 0.045, 0, 0, TAU); ctx.fillStyle = 'rgba(248,140,150,0.55)'; ctx.fill();
  }
  ctx.beginPath(); ctx.ellipse(0, s * 0.11, s * 0.04, s * 0.026, 0, 0, TAU); ctx.fillStyle = '#d9848a'; ctx.fill();
  ctx.strokeStyle = ink; ctx.lineWidth = lw * 0.8; ctx.beginPath();
  ctx.arc(-s * 0.033, s * 0.15, s * 0.033, 0.2, Math.PI - 0.2); ctx.moveTo(s * 0.066 * Math.cos(0.2) + s * 0.0, s * 0.15 + s * 0.033 * Math.sin(0.2)); ctx.arc(s * 0.033, s * 0.15, s * 0.033, 0.2, Math.PI - 0.2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-s * 0.07, s * 0.33); ctx.quadraticCurveTo(-s * 0.04, s * 0.5, 0, s * 0.52); ctx.quadraticCurveTo(s * 0.04, s * 0.5, s * 0.07, s * 0.33); fs(fur(0, s * 0.4, s * 0.1));
  ctx.restore();
}
function banner(ctx, x, y, w, h, words, vertical, col = RED) {
  ctx.save();
  shadow(ctx, Math.min(w, h) * 0.12, Math.min(w, h) * 0.05, 'rgba(60,0,0,0.45)');
  ctx.beginPath(); ctx.rect(x, y, w, h);
  const gr = vertical ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, sc(col, -0.2)); gr.addColorStop(0.5, sc(col, 0.12)); gr.addColorStop(1, sc(col, -0.25));
  ctx.fillStyle = gr; ctx.fill(); noShadow(ctx);
  const t = Math.min(w, h);
  ctx.strokeStyle = rgb(GOLD); ctx.lineWidth = t * 0.025; ctx.strokeRect(x + t * 0.07, y + t * 0.07, w - t * 0.14, h - t * 0.14);
  ctx.lineWidth = t * 0.01; ctx.strokeRect(x + t * 0.11, y + t * 0.11, w - t * 0.22, h - t * 0.22);
  const rod = (rx, ry, rw, rh) => {
    const lg = vertical ? ctx.createLinearGradient(0, ry, 0, ry + rh) : ctx.createLinearGradient(rx, 0, rx + rw, 0);
    lg.addColorStop(0, '#5a2e12'); lg.addColorStop(0.5, '#a8683a'); lg.addColorStop(1, '#4a250e');
    ctx.fillStyle = lg; ctx.beginPath(); rrect(ctx, rx, ry, rw, rh, Math.min(rw, rh) * 0.4); ctx.fill();
  };
  if (vertical) { rod(x - t * 0.12, y - t * 0.1, w + t * 0.24, t * 0.14); rod(x - t * 0.12, y + h - t * 0.04, w + t * 0.24, t * 0.14); }
  else { rod(x - t * 0.1, y - t * 0.12, t * 0.14, h + t * 0.24); rod(x + w - t * 0.04, y - t * 0.12, t * 0.14, h + t * 0.24); }
  if (vertical) {
    const n = words.length, cell = (h - t * 0.4) / n;
    let fs = Math.min(cell * 0.5, w * 0.62);
    ctx.font = `700 ${fs}px ${SERIF}`;
    const mw = Math.max(...words.map((s) => ctx.measureText(s).width)) * 0.62;
    if (mw > w * 0.78) fs *= (w * 0.78) / mw;
    words.forEach((s, i) => fancy(ctx, s, x + w / 2, y + t * 0.2 + cell * (i + 0.5), fs, w * 0.78, { outline: [[0.1, '#7a0c10']], drop: 'rgba(0,0,0,0.35)', squeeze: 0.62 }));
  } else fancy(ctx, words.join(' '), x + w / 2, y + h / 2 + h * 0.03, h * 0.5, w * 0.86, { outline: [[0.1, '#7a0c10']], drop: 'rgba(0,0,0,0.35)' });
  ctx.restore();
}
function santaHat(ctx, x, y, s, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  shadow(ctx, s * 0.1, s * 0.05, 'rgba(0,0,0,0.4)');
  ctx.beginPath(); ctx.moveTo(-s * 0.46, 0);
  ctx.bezierCurveTo(-s * 0.4, -s * 0.55, -s * 0.05, -s * 0.85, s * 0.42, -s * 0.72);
  ctx.bezierCurveTo(s * 0.6, -s * 0.66, s * 0.66, -s * 0.48, s * 0.7, -s * 0.3);
  ctx.bezierCurveTo(s * 0.55, -s * 0.5, s * 0.4, -s * 0.5, s * 0.3, -s * 0.48);
  ctx.bezierCurveTo(s * 0.38, -s * 0.3, s * 0.44, -s * 0.15, s * 0.46, 0); ctx.closePath();
  const gr = ctx.createLinearGradient(-s * 0.4, -s * 0.7, s * 0.4, 0); gr.addColorStop(0, '#ff4b4b'); gr.addColorStop(0.55, '#d0141f'); gr.addColorStop(1, '#8c0a12');
  ctx.fillStyle = gr; ctx.fill(); noShadow(ctx);
  ctx.strokeStyle = 'rgba(255,170,170,0.5)'; ctx.lineWidth = s * 0.02; ctx.beginPath(); ctx.moveTo(-s * 0.3, -s * 0.2); ctx.quadraticCurveTo(-s * 0.18, -s * 0.55, s * 0.2, -s * 0.66); ctx.stroke();
  const fluff = (cx, cy, r, n) => {
    const fg = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r * 1.2); fg.addColorStop(0, '#ffffff'); fg.addColorStop(1, '#d9e1ea');
    ctx.fillStyle = fg; ctx.beginPath();
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; ctx.moveTo(cx + Math.cos(a) * r * 0.55 + r * 0.55, cy + Math.sin(a) * r * 0.55); ctx.arc(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.55, 0, TAU); }
    ctx.moveTo(cx + r * 0.7, cy); ctx.arc(cx, cy, r * 0.7, 0, TAU); ctx.fill();
  };
  fluff(s * 0.7, -s * 0.28, s * 0.13, 7);
  shadow(ctx, s * 0.06, s * 0.03, 'rgba(0,0,0,0.3)');
  const bg = ctx.createLinearGradient(0, -s * 0.12, 0, s * 0.14); bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, '#d5dde7');
  ctx.fillStyle = bg; ctx.beginPath();
  for (let i = 0; i <= 10; i++) { const px = -s * 0.52 + (i / 10) * s * 1.04, py = (i % 2 ? 0.015 : -0.01) * s; ctx.moveTo(px + s * 0.075, py); ctx.arc(px, py, s * 0.075, 0, TAU); }
  rrect(ctx, -s * 0.54, -s * 0.09, s * 1.08, s * 0.18, s * 0.09); ctx.fill();
  ctx.restore();
}
function gift(ctx, x, y, w, h, col, rib) {
  const lid = h * 0.22;
  ctx.save();
  shadow(ctx, w * 0.12, w * 0.05, 'rgba(0,0,0,0.35)');
  const body = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0); body.addColorStop(0, sc(col, 0.15)); body.addColorStop(0.6, rgb(col)); body.addColorStop(1, sc(col, -0.3));
  ctx.fillStyle = body; ctx.fillRect(x - w / 2, y - h + lid, w, h - lid); noShadow(ctx);
  ctx.fillStyle = sc(col, -0.25, 0.5); ctx.fillRect(x - w / 2, y - h + lid, w, h * 0.05);
  const lg = ctx.createLinearGradient(x - w * 0.55, 0, x + w * 0.55, 0); lg.addColorStop(0, sc(col, 0.3)); lg.addColorStop(0.6, sc(col, 0.08)); lg.addColorStop(1, sc(col, -0.2));
  ctx.fillStyle = lg; ctx.beginPath(); rrect(ctx, x - w * 0.54, y - h, w * 1.08, lid, lid * 0.12); ctx.fill();
  const rw = w * 0.14;
  const rg = ctx.createLinearGradient(x - rw / 2, 0, x + rw / 2, 0); rg.addColorStop(0, sc(rib, -0.25)); rg.addColorStop(0.5, sc(rib, 0.35)); rg.addColorStop(1, sc(rib, -0.25));
  ctx.fillStyle = rg; ctx.fillRect(x - rw / 2, y - h, rw, h);
  ctx.restore();
  bow(ctx, x, y - h + lid * 0.1, w * 0.5, rib);
}
function candyCane(ctx, x, y, L, w, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const r = w * 1.6;
  const path = () => { ctx.beginPath(); ctx.moveTo(0, L); ctx.lineTo(0, 0); ctx.arc(-r, 0, r, 0, Math.PI, true); ctx.lineTo(-2 * r, r * 0.35); };
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  shadow(ctx, w * 0.6, w * 0.3, 'rgba(0,0,0,0.3)');
  path(); ctx.strokeStyle = '#fbfbfb'; ctx.lineWidth = w; ctx.stroke(); noShadow(ctx);
  ctx.setLineDash([w * 0.55, w * 0.65]); ctx.lineCap = 'butt';
  path(); ctx.strokeStyle = '#d8202c'; ctx.lineWidth = w * 0.98; ctx.stroke();
  ctx.setLineDash([]); ctx.lineCap = 'round';
  ctx.save(); ctx.translate(-w * 0.18, 0); path(); ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = w * 0.18; ctx.stroke(); ctx.restore();
  ctx.restore();
}
const LIGHT_COLS = ['#ff4d5e', '#ffd34d', '#4de1ff', '#7dff7a', '#ff8cf2', '#ffa64d'].map(C);
function stringLights(ctx, pts, sag, perSeg, b, glow = true) {
  ctx.strokeStyle = '#1d2a1d'; ctx.lineWidth = b * 0.12; ctx.beginPath();
  const bulbs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], mx = (x0 + x1) / 2, my = (y0 + y1) / 2 + sag;
    if (!i) ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(mx, my, x1, y1);
    for (let k = 0; k < perSeg; k++) {
      const t = (k + 0.5) / perSeg, px = (1 - t) ** 2 * x0 + 2 * t * (1 - t) * mx + t * t * x1, py = (1 - t) ** 2 * y0 + 2 * t * (1 - t) * my + t * t * y1;
      bulbs.push([px, py, (k % 2 ? 0.35 : -0.35)]);
    }
  }
  ctx.stroke();
  bulbs.forEach(([px, py, a], i) => {
    const col = LIGHT_COLS[i % LIGHT_COLS.length];
    const bx = px + Math.sin(-a) * b * 0.9, by = py + Math.cos(a) * b * 0.9;
    if (glow) {
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, b * 3.2); g.addColorStop(0, rgb(col, 0.55)); g.addColorStop(1, rgb(col, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, b * 3.2, 0, TAU); ctx.fill();
    }
    ctx.save(); ctx.translate(px, py); ctx.rotate(a);
    ctx.fillStyle = '#2f3b2f'; ctx.fillRect(-b * 0.3, 0, b * 0.6, b * 0.45);
    const bg = ctx.createRadialGradient(-b * 0.15, b * 0.8, b * 0.05, 0, b * 0.95, b * 0.6); bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.35, sc(col, 0.4)); bg.addColorStop(1, rgb(col));
    ctx.fillStyle = bg; ctx.beginPath(); ctx.ellipse(0, b * 0.95, b * 0.42, b * 0.6, 0, 0, TAU); ctx.fill();
    ctx.restore();
  });
}
function snowPile(ctx, x0, x1, y, h, rnd) {
  const n = Math.max(3, Math.round((x1 - x0) / (h * 2.2)));
  ctx.beginPath(); ctx.moveTo(x0, y + h * 0.15);
  ctx.quadraticCurveTo(x0, y - h * 0.5, x0 + h * 0.4, y - h * 0.6);
  for (let i = 0; i < n; i++) { const xa = lerp(x0 + h * 0.4, x1 - h * 0.4, (i + 0.5) / n), xb = lerp(x0 + h * 0.4, x1 - h * 0.4, (i + 1) / n); ctx.quadraticCurveTo(xa, y - h * (0.85 + rnd() * 0.4), xb, y - h * (0.5 + rnd() * 0.2)); }
  ctx.quadraticCurveTo(x1, y - h * 0.5, x1, y + h * 0.15);
  for (let i = n; i >= 0; i--) { const xx = lerp(x0, x1, i / n); ctx.lineTo(xx, y + h * (0.1 + (i % 2) * rnd() * 0.25)); }
  ctx.closePath();
  const g = ctx.createLinearGradient(0, y - h, 0, y + h * 0.3); g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#eef4fb'); g.addColorStop(1, '#c9d8ea');
  ctx.save(); shadow(ctx, h * 0.3, h * 0.12, 'rgba(20,40,80,0.3)'); ctx.fillStyle = g; ctx.fill(); ctx.restore();
}
function icicles(ctx, x0, x1, y, len, rnd) {
  const n = Math.round((x1 - x0) / (len * 0.45));
  for (let i = 0; i < n; i++) {
    if (rnd() < 0.25) continue;
    const x = lerp(x0, x1, (i + 0.5) / n) + (rnd() - 0.5) * len * 0.1, l = len * (0.3 + rnd() * 0.7), w = len * (0.08 + rnd() * 0.06);
    const g = ctx.createLinearGradient(x - w, 0, x + w, 0); g.addColorStop(0, 'rgba(200,225,255,0.85)'); g.addColorStop(0.4, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(160,200,240,0.8)');
    ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x - w * 0.3, y + l * 0.6, x, y + l); ctx.quadraticCurveTo(x + w * 0.3, y + l * 0.6, x + w, y); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
  }
}
function pineTree(ctx, x, by, h, col = [24, 78, 52], snow = true) {
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const t0 = i / tiers, ty = by - h * (0.12 + t0 * 0.72), tw = h * (0.42 - t0 * 0.08), th = h * 0.42;
    ctx.beginPath(); ctx.moveTo(x, ty - th); ctx.quadraticCurveTo(x - tw * 0.3, ty - th * 0.4, x - tw / 2, ty); ctx.quadraticCurveTo(x, ty - th * 0.12, x + tw / 2, ty); ctx.quadraticCurveTo(x + tw * 0.3, ty - th * 0.4, x, ty - th); ctx.closePath();
    const g = ctx.createLinearGradient(x - tw / 2, 0, x + tw / 2, 0); g.addColorStop(0, sc(col, 0.15)); g.addColorStop(1, sc(col, -0.35));
    ctx.fillStyle = g; ctx.fill();
    if (snow) {
      ctx.beginPath(); ctx.moveTo(x, ty - th); ctx.quadraticCurveTo(x - tw * 0.18, ty - th * 0.62, x - tw * 0.28, ty - th * 0.38); ctx.quadraticCurveTo(x - tw * 0.1, ty - th * 0.5, x, ty - th * 0.45); ctx.quadraticCurveTo(x + tw * 0.12, ty - th * 0.52, x + tw * 0.26, ty - th * 0.36); ctx.quadraticCurveTo(x + tw * 0.15, ty - th * 0.62, x, ty - th); ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
    }
  }
  ctx.fillStyle = '#4a2e1c'; ctx.fillRect(x - h * 0.04, by - h * 0.12, h * 0.08, h * 0.12);
}
function glowStar(ctx, x, y, r, rot = 0) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.6); g.addColorStop(0, 'rgba(255,240,170,0.75)'); g.addColorStop(0.4, 'rgba(255,220,120,0.25)'); g.addColorStop(1, 'rgba(255,220,120,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, TAU); ctx.fill();
  ctx.beginPath(); starPath(ctx, x, y, r, r * 0.45, 5, -Math.PI / 2 + rot);
  const sg = ctx.createLinearGradient(x, y - r, x, y + r); sg.addColorStop(0, '#fff8d0'); sg.addColorStop(0.5, '#f5c542'); sg.addColorStop(1, '#c98a12');
  ctx.fillStyle = sg; ctx.fill(); ctx.strokeStyle = 'rgba(140,90,10,0.6)'; ctx.lineWidth = r * 0.04; ctx.stroke();
}
function snowfall(ctx, rnd, W, H, n, S, alpha = 0.85) {
  ctx.fillStyle = `rgba(255,255,255,${alpha})`; ctx.beginPath();
  for (let i = 0; i < n; i++) { const x = rnd() * W, y = rnd() * H, r = S * (0.002 + rnd() ** 2 * 0.007); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); }
  ctx.fill();
}
function redBg(ctx, g, S, c) {
  const gr = ctx.createRadialGradient(g.W / 2, g.H * 0.45, S * 0.2, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.78);
  gr.addColorStop(0, sc(c, 0.12)); gr.addColorStop(1, sc(c, -0.42));
  ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
}
function cloudField(ctx, g, S, st, col, lw) {
  ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round';
  for (let j = 0, y = st * 0.3; y < g.H + st; y += st * 0.8, j++) for (let x = (j % 2 ? st / 2 : 0) + st * 0.2; x < g.W + st; x += st) cloudScroll(ctx, x, y, st * 0.32, j % 2 ? -1 : 1);
  ctx.restore();
}
function goldFrameLines(ctx, g, S, e = 0.022) {
  const E = S * e;
  ctx.strokeStyle = goldGrad(ctx, 0, g.H); ctx.lineWidth = S * 0.007; ctx.strokeRect(g.x - E, g.y - E, g.w + 2 * E, g.h + 2 * E);
  ctx.lineWidth = S * 0.0025; ctx.strokeRect(g.x - E * 1.55, g.y - E * 1.55, g.w + 3.1 * E, g.h + 3.1 * E);
  ctx.fillStyle = '#f3cf6b';
  for (const [cx, cy] of [[g.x - E * 1.3, g.y - E * 1.3], [g.x + g.w + E * 1.3, g.y - E * 1.3], [g.x + g.w + E * 1.3, g.y + g.h + E * 1.3], [g.x - E * 1.3, g.y + g.h + E * 1.3]]) {
    ctx.beginPath(); ctx.moveTo(cx, cy - E * 0.9); ctx.lineTo(cx + E * 0.9, cy); ctx.lineTo(cx, cy + E * 0.9); ctx.lineTo(cx - E * 0.9, cy); ctx.closePath(); ctx.fill();
  }
}
function flowerBranch(ctx, rnd, S, x, y, a, len, petal, center, notch, wid = 0.024, spread = 0.4) {
  const br = grow(rnd, x, y, a, len, S * wid, 2, { segs: [], nodes: [], tips: [] }, spread);
  drawBranch(ctx, br, C('#3b2620'));
  const spots = [...br.tips, ...br.nodes.filter((_, i) => i % 2 === 1)];
  for (const [px, py, aa] of spots) {
    for (let j = 0; j < 2; j++) blossom(ctx, px + (rnd() - 0.5) * S * 0.05, py + (rnd() - 0.5) * S * 0.05, S * (0.022 + rnd() * 0.01), rnd() * TAU, shade(petal, rnd() * 0.2), center, { notch, round: 0.62, edge: 0.15 });
    if (rnd() < 0.7) bud(ctx, px + Math.cos(aa) * S * 0.03, py + Math.sin(aa) * S * 0.03, S * 0.012, aa, shade(petal, -0.1), [110, 80, 40]);
  }
}
const MAI = C('#ffd23a'), MAI_C = C('#e0661b'), DAO = C('#ff9fb8'), DAO_C = C('#c2185b');
const userText = (o) => (o && typeof o.text === 'string' && o.text.trim()) || '';

def('tet27-xuan', 'Xuân Đinh Mùi 2027', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.13, 0.12, 0.32, 0.12),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#b8141c');
    redBg(ctx, g, S, c); cloudField(ctx, g, S, S * 0.12, 'rgba(255,214,110,0.2)', S * 0.004);
    const m = S * 0.022; ctx.strokeStyle = 'rgba(243,207,107,0.85)'; ctx.lineWidth = S * 0.004; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    goldFrameLines(ctx, g, S);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('tet27x'), b = bandBottom(g);
    flowerBranch(ctx, rnd, S, S * 0.03, g.y + g.h * 0.75, -Math.PI / 2 + 0.15, S * 0.42, MAI, MAI_C, 0);
    flowerBranch(ctx, rnd, S, g.W - S * 0.03, g.y + g.h * 0.75, -Math.PI / 2 - 0.15, S * 0.4, DAO, DAO_C, 0.08);
    lantern(ctx, g.x + S * 0.05, 0, S * 0.02, S * 0.13);
    lantern(ctx, g.x + g.w - S * 0.05, 0, S * 0.02, S * 0.13);
    fancy(ctx, userText(o) || 'CHÚC MỪNG NĂM MỚI', g.W / 2, b.top + b.h * 0.27, b.h * 0.17, g.w * 0.62, { outline: [[0.12, '#6d0a0e']], drop: 'rgba(0,0,0,0.4)' });
    fancy(ctx, '2027', g.W / 2, b.top + b.h * 0.62, b.h * 0.46, g.w * 0.5, { outline: [[0.16, '#fff0b0'], [0.09, '#7a0c10']], glow: 'rgba(255,200,80,0.55)' });
    fancy(ctx, 'Xuân Đinh Mùi', g.W / 2, b.top + b.h * 0.88, b.h * 0.12, g.w * 0.5, { fill: '#ffe7a3', outline: [], style: 'italic', weight: '400' });
    goat(ctx, g.x + S * 0.1, b.top + b.h * 0.36, b.h * 0.5);
    lixi(ctx, g.x + g.w - S * 0.13, b.top + b.h * 0.5, b.h * 0.3, 0.25);
    lixi(ctx, g.x + g.w - S * 0.05, b.top + b.h * 0.55, b.h * 0.3, -0.15);
  },
});
def('tet27-caudoi', 'Câu đối Tết', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.22, 0.22, 0.1, 0.22),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#a8121a');
    redBg(ctx, g, S, c); cloudField(ctx, g, S, S * 0.12, 'rgba(255,214,110,0.16)', S * 0.004);
    goldFrameLines(ctx, g, S, 0.018);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('caudoi');
    const bw = g.x * 0.7, by = g.y * 0.72, bh = g.H - by - S * 0.06;
    banner(ctx, (g.x - bw) / 2, by, bw, bh, ['An', 'Khang', 'Thịnh', 'Vượng'], true);
    banner(ctx, g.W - (g.W - g.x - g.w + bw) / 2, by, bw, bh, ['Vạn', 'Sự', 'Như', 'Ý'], true);
    const tw = Math.min(g.w * 0.8, S * 0.9), th = g.y * 0.48;
    banner(ctx, g.W / 2 - tw / 2, g.y * 0.2, tw, th, [userText(o) || 'Xuân Đinh Mùi 2027'], false);
    lantern(ctx, g.x + S * 0.02, 0, S * 0.0, S * 0.1);
    lantern(ctx, g.x + g.w - S * 0.02, 0, S * 0.0, S * 0.1);
    for (const [x, y, p, cc] of [[g.x, g.y + g.h, MAI, MAI_C], [g.x + g.w, g.y + g.h, DAO, DAO_C]]) {
      for (let k = 0; k < 5; k++) blossom(ctx, x + (rnd() - 0.5) * S * 0.1, y + (rnd() - 0.7) * S * 0.08, S * (0.022 + rnd() * 0.01), rnd() * TAU, p, cc, { round: 0.62, edge: 0.15 });
    }
  },
});
def('tet27-phaohoa', 'Pháo hoa 2027', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.22, 0.1, 0.25, 0.1, 0.02),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#170f3a'), rnd = rng('fw');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, -0.3)); gr.addColorStop(0.6, rgb(c)); gr.addColorStop(1, '#4a0f3a');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath();
    for (let i = 0; i < 120; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.001 + rnd() * 0.0025); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    const cols = ['#ff5a6e', '#ffd34d', '#5ee0ff', '#c58bff', '#7dff9a'].map(C);
    const n = Math.max(3, Math.round(g.W / (S * 0.3)));
    for (let i = 0; i < n; i++) firework(ctx, g.W * (i + 0.5) / n + (rnd() - 0.5) * S * 0.08, g.y * (0.35 + rnd() * 0.3), S * (0.1 + rnd() * 0.05), cols[i % cols.length], rnd);
    firework(ctx, S * 0.06, g.H * 0.55, S * 0.08, cols[3], rnd); firework(ctx, g.W - S * 0.06, g.H * 0.45, S * 0.08, cols[1], rnd);
    ctx.save(); shadow(ctx, S * 0.05, 0, 'rgba(255,200,120,0.5)');
    const e = S * 0.01; ctx.beginPath(); rrect(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.clip.r + e); ctx.fillStyle = '#f3cf6b'; ctx.fill(); ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('fw2');
    fancy(ctx, userText(o) || 'Chúc Mừng Năm Mới', g.W / 2, b.top + b.h * 0.3, b.h * 0.2, g.w * 0.8, { fill: '#ffffff', outline: [], glow: 'rgba(255,160,220,0.9)', style: 'italic' });
    fancy(ctx, '2027', g.W / 2, b.top + b.h * 0.66, b.h * 0.48, g.w * 0.6, { outline: [[0.08, '#5a2a00']], glow: 'rgba(255,200,90,0.8)' });
    for (let i = 0; i < 14; i++) doodle(ctx, 'spark', rnd() * g.W, b.top + rnd() * b.h, S * (0.006 + rnd() * 0.01), 0, 'rgba(255,240,200,0.95)', 0);
  },
});
def('tet27-de', 'Dê con đón Tết', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.1, 0.1, 0.28, 0.1, 0.03),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#ffe1d6'), rnd = rng('debg');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, 0.4)); gr.addColorStop(1, rgb(c));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    cloudField(ctx, g, S, S * 0.11, sc(c, -0.12, 0.6), S * 0.003);
    for (let i = 0; i < 18; i++) blossom(ctx, rnd() * g.W, rnd() * g.H, S * (0.01 + rnd() * 0.01), rnd() * TAU, i % 2 ? DAO : MAI, i % 2 ? DAO_C : MAI_C, { stamen: false, round: 0.62, edge: 0.1 });
    const e = S * 0.016;
    ctx.save(); shadow(ctx, S * 0.03, S * 0.012, 'rgba(160,60,40,0.3)');
    ctx.beginPath(); rrect(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.clip.r + e); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('de');
    flowerBranch(ctx, rnd, S, g.W + S * 0.02, S * 0.03, Math.PI * 0.95, S * 0.42, DAO, DAO_C, 0.08, 0.022);
    goat(ctx, g.x + S * 0.14, b.top + b.h * 0.18, S * 0.22);
    lixi(ctx, g.x + S * 0.33, b.top + b.h * 0.62, S * 0.065, 0.2);
    const tx = g.x + g.w * 0.62;
    fancy(ctx, userText(o) || 'Đinh Mùi 2027', tx, b.top + b.h * 0.45, b.h * 0.3, g.w * 0.55, { fill: '#d81e2c', outline: [[0.16, '#ffffff']], drop: 'rgba(150,30,30,0.35)' });
    fancy(ctx, 'An khang • Thịnh vượng', tx, b.top + b.h * 0.76, b.h * 0.13, g.w * 0.5, { fill: '#b06a10', outline: [], style: 'italic', weight: '400' });
  },
});
def('tet27-lixi', 'Lì xì & bánh chưng', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.22, 0.1, 0.12, 0.1),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fff4e0');
    const gr = ctx.createRadialGradient(g.W / 2, g.H / 2, S * 0.2, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.7); gr.addColorStop(0, sc(c, 0.5)); gr.addColorStop(1, sc(c, -0.06));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    cloudField(ctx, g, S, S * 0.12, 'rgba(214,160,60,0.35)', S * 0.003);
    ctx.strokeStyle = 'rgba(200,22,29,0.85)'; ctx.lineWidth = S * 0.006; const m = S * 0.025; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    const e = S * 0.014;
    softCard(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, 0, '#fff', S * 0.03, S * 0.012, 'rgba(120,60,0,0.3)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('lixi');
    fancy(ctx, userText(o) || 'Chúc Mừng Năm Mới', g.W / 2, g.y * 0.4, g.y * 0.34, g.w * 0.8, { fill: '#d0141f', outline: [[0.14, '#ffe08a']], drop: 'rgba(120,0,0,0.35)' });
    fancy(ctx, '— 2027 —', g.W / 2, g.y * 0.76, g.y * 0.2, g.w * 0.5, { outline: [[0.12, '#8f0f14']] });
    const bx = g.x + g.w, by = g.y + g.h;
    flowerBranch(ctx, rnd, S, bx + S * 0.05, by - S * 0.06, -Math.PI / 2 - 0.25, S * 0.32, MAI, MAI_C, 0, 0.018, 0.35);
    lixi(ctx, bx - S * 0.12, by - S * 0.03, S * 0.1, -0.35);
    lixi(ctx, bx - S * 0.04, by - S * 0.06, S * 0.11, 0.18);
    banhChung(ctx, g.x + S * 0.05, by - S * 0.03, S * 0.17, -0.12);
    flowerBranch(ctx, rnd, S, g.x - S * 0.05, g.y + g.h * 0.55, -Math.PI / 2 + 0.25, S * 0.3, DAO, DAO_C, 0.08, 0.016, 0.35);
    lantern(ctx, g.x + S * 0.02, 0, g.y * 0.12, S * 0.09);
    lantern(ctx, g.x + g.w - S * 0.02, 0, g.y * 0.12, S * 0.09);
  },
});
def('tet27-mai', 'Mai vàng phú quý', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.1, 0.1, 0.24, 0.1),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fbf1dc');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.5)); gr.addColorStop(1, sc(c, -0.05));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    cloudField(ctx, g, S, S * 0.13, 'rgba(210,160,60,0.25)', S * 0.003);
    const m = S * 0.03;
    ctx.strokeStyle = goldGrad(ctx, 0, g.H); ctx.lineWidth = S * 0.008; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    ctx.lineWidth = S * 0.003; ctx.strokeRect(m * 1.5, m * 1.5, g.W - 3 * m, g.H - 3 * m);
    const e = S * 0.012;
    softCard(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, 0, '#fff', S * 0.025, S * 0.01, 'rgba(120,80,0,0.3)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('maiv'), b = bandBottom(g);
    flowerBranch(ctx, rnd, S, -S * 0.02, S * 0.045, 0.06, S * 0.45, MAI, MAI_C, 0, 0.028, 0.32);
    flowerBranch(ctx, rnd, S, g.x + g.w + S * 0.03, g.y + g.h + S * 0.02, -Math.PI / 2 - 0.08, S * 0.38, MAI, MAI_C, 0, 0.024, 0.32);
    fancy(ctx, userText(o) || 'An Khang Thịnh Vượng', g.W / 2, b.top + b.h * 0.42, b.h * 0.3, g.w * 0.8, { fill: '#c0141d', outline: [[0.1, '#fff4d0']], drop: 'rgba(120,40,0,0.3)' });
    fancy(ctx, 'Xuân Đinh Mùi · 2027', g.W / 2, b.top + b.h * 0.76, b.h * 0.15, g.w * 0.6, { fill: '#a8740c', outline: [], style: 'italic' });
  },
});

def('noel-garland', 'Vòng thông Noel', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.15, 0.15, 0.27, 0.15),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#a3161f'), rnd = rng('ngbg');
    redBg(ctx, g, S, c);
    for (let i = 0; i < 26; i++) snowflake(ctx, rnd() * g.W, rnd() * g.H, S * (0.012 + rnd() * 0.02), rnd(), 'rgba(255,255,255,0.35)');
    snowfall(ctx, rnd, g.W, g.H, 200, S, 0.6);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('ng'), b = bandBottom(g);
    const pts = perimPts(g.x, g.y, g.w, g.h, S * 0.075);
    for (const [px, py, a] of pts) pine(ctx, rnd, px - Math.cos(a) * S * 0.04, py - Math.sin(a) * S * 0.04, a + (rnd() - 0.5) * 0.5, S * 0.13, S * 0.05, 0.1);
    for (const [px, py, a] of pts) if (rnd() < 0.5) pine(ctx, rnd, px, py, a + Math.PI + (rnd() - 0.5) * 0.6, S * 0.08, S * 0.045, 0.1);
    const lp = perimPts(g.x, g.y, g.w, g.h, S * 0.16); lp.push(lp[0]);
    stringLights(ctx, lp.map(([x, y]) => [x, y]), S * 0.02, 2, S * 0.012);
    const cols = [C('#e8b84a'), C('#d81f2c'), C('#f4f4f4'), C('#3b7bd8')];
    pts.forEach(([px, py, a], i) => { if (i % 3 === 1) bauble(ctx, px + Math.sin(a) * S * 0.035, py + Math.cos(a) * S * 0.02 + S * 0.02, S * (0.022 + rnd() * 0.01), cols[i % 4], S * 0.012); });
    for (const [cx, cy] of [[g.x, g.y], [g.x + g.w, g.y]]) bow(ctx, cx, cy - S * 0.02, S * 0.13, C('#d61f2c'));
    fancy(ctx, userText(o) || 'Merry Christmas', g.W / 2, b.top + b.h * 0.55, b.h * 0.4, g.w * 0.86, { style: 'italic', outline: [[0.14, '#5a0a0e']], glow: 'rgba(255,215,120,0.55)' });
  },
});
def('noel-plaid', 'Caro Giáng Sinh', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.14, 0.13, 0.25, 0.13),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#b3141d');
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    const st = S * 0.1;
    const bands = (vert) => {
      for (let p = -st; p < (vert ? g.W : g.H) + st; p += st) {
        const R = (a, w, col) => { ctx.fillStyle = col; if (vert) ctx.fillRect(p + a, 0, w, g.H); else ctx.fillRect(0, p + a, g.W, w); };
        R(0, st * 0.36, 'rgba(14,60,36,0.55)');
        R(st * 0.06, st * 0.04, 'rgba(0,0,0,0.25)');
        R(st * 0.26, st * 0.04, 'rgba(0,0,0,0.25)');
        R(st * 0.62, st * 0.035, 'rgba(255,220,120,0.55)');
        R(st * 0.8, st * 0.02, 'rgba(255,255,255,0.45)');
      }
    };
    bands(true); bands(false);
    const e = S * 0.03;
    ctx.save(); shadow(ctx, S * 0.03, S * 0.01, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = '#fbf7ef'; ctx.fillRect(g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e); ctx.restore();
    ctx.strokeStyle = goldGrad(ctx, 0, g.H); ctx.lineWidth = S * 0.005; ctx.strokeRect(g.x - e * 0.5, g.y - e * 0.5, g.w + e, g.h + e);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g);
    santaHat(ctx, g.x + S * 0.1, g.y + S * 0.03, S * 0.22, -0.32);
    holly(ctx, g.x + g.w - S * 0.01, g.y + g.h - S * 0.005, S * 0.1, -0.3);
    const rw = Math.min(g.w * 0.86, S * 1.1), rh = b.h * 0.5, rx = g.W / 2 - rw / 2, ry = b.top + b.h * 0.25;
    ctx.save(); shadow(ctx, S * 0.02, S * 0.008, 'rgba(0,0,0,0.4)');
    for (const sg of [-1, 1]) {
      const ex = sg < 0 ? rx : rx + rw;
      ctx.beginPath(); ctx.moveTo(ex - sg * rh * 0.2, ry + rh * 0.25); ctx.lineTo(ex + sg * rh * 0.9, ry + rh * 0.25); ctx.lineTo(ex + sg * rh * 0.6, ry + rh * 0.72); ctx.lineTo(ex + sg * rh * 0.9, ry + rh * 1.2); ctx.lineTo(ex - sg * rh * 0.2, ry + rh * 1.2); ctx.closePath();
      ctx.fillStyle = '#d9cdb3'; ctx.fill();
    }
    ctx.fillStyle = '#f7f0e0'; ctx.fillRect(rx, ry, rw, rh); ctx.restore();
    ctx.strokeStyle = '#c99a3c'; ctx.lineWidth = S * 0.003; ctx.strokeRect(rx + rh * 0.08, ry + rh * 0.1, rw - rh * 0.16, rh * 0.8);
    fancy(ctx, userText(o) || 'Giáng Sinh An Lành', g.W / 2, ry + rh * 0.53, rh * 0.62, rw * 0.88, { fill: '#b3141d', outline: [], style: 'italic' });
  },
});
def('noel-window', 'Cửa sổ tuyết', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.15, 0.13, 0.2, 0.13),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#1c2f5e'), rnd = rng('nwbg');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, -0.35)); gr.addColorStop(1, sc(c, 0.2));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    snowfall(ctx, rnd, g.W, g.H, 260, S, 0.75);
    const F = S * 0.06, x0 = g.x - F, y0 = g.y - F;
    ctx.save(); shadow(ctx, S * 0.04, S * 0.015, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = '#f3efe8'; ctx.fillRect(x0, y0, g.w + 2 * F, g.h + 2 * F); ctx.restore();
    mitreSidesRect(ctx, x0, y0, g.w + 2 * F, g.h + 2 * F, F, (i, L, T) => {
      const lg = ctx.createLinearGradient(0, 0, 0, T); lg.addColorStop(0, '#d7d0c4'); lg.addColorStop(0.2, '#ffffff'); lg.addColorStop(0.7, '#ece6db'); lg.addColorStop(1, '#bdb4a6');
      ctx.fillStyle = lg; ctx.fillRect(0, 0, L, T); lightSide(ctx, i, L, T);
    });
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('nw'), F = S * 0.06;
    icicles(ctx, g.x, g.x + g.w, g.y, S * 0.09, rnd);
    snowPile(ctx, g.x - F * 1.3, g.x + g.w + F * 1.3, g.y - F * 0.95, S * 0.05, rnd);
    const sx0 = g.x - F * 1.5, sx1 = g.x + g.w + F * 1.5, sy = g.y + g.h + F;
    ctx.save(); shadow(ctx, S * 0.02, S * 0.01, 'rgba(0,0,0,0.4)');
    const sg = ctx.createLinearGradient(0, sy, 0, sy + S * 0.04); sg.addColorStop(0, '#fffdf8'); sg.addColorStop(1, '#c9c0b2');
    ctx.fillStyle = sg; ctx.fillRect(sx0, sy - S * 0.01, sx1 - sx0, S * 0.04); ctx.restore();
    snowPile(ctx, sx0, sx1, sy - S * 0.005, S * 0.035, rnd);
    snowPile(ctx, g.x, g.x + g.w * 0.3, g.y + g.h, S * 0.03, rnd);
    snowPile(ctx, g.x + g.w * 0.72, g.x + g.w, g.y + g.h, S * 0.025, rnd);
    stringLights(ctx, [[0, S * 0.03], [g.W * 0.25, S * 0.035], [g.W * 0.5, S * 0.03], [g.W * 0.75, S * 0.035], [g.W, S * 0.03]], S * 0.05, 4, S * 0.013);
    fancy(ctx, userText(o) || 'Giáng Sinh An Lành', g.W / 2, sy + (g.H - sy) * 0.6, (g.H - sy) * 0.4, g.w * 0.8, { fill: '#ffffff', style: 'italic', outline: [], glow: 'rgba(160,200,255,0.9)' });
  },
});
def('noel-gifts', 'Quà Giáng Sinh', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.12, 0.11, 0.22, 0.11),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#f7efe3'), rnd = rng('ngfbg');
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 40; i++) snowflake(ctx, rnd() * g.W, rnd() * g.H, S * (0.01 + rnd() * 0.012), rnd(), i % 3 ? 'rgba(190,40,50,0.25)' : 'rgba(30,110,70,0.3)');
    const e = S * 0.015;
    softCard(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, 0, '#fff', S * 0.03, S * 0.012, 'rgba(90,40,20,0.28)');
    ctx.save(); ctx.setLineDash([S * 0.025, S * 0.015]); ctx.strokeStyle = '#c3202b'; ctx.lineWidth = S * 0.006;
    const m = S * 0.03; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m); ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('ngf');
    const bx = g.x + g.w, by = g.y + g.h + S * 0.04;
    gift(ctx, bx - S * 0.2, by, S * 0.16, S * 0.15, C('#2f7d4a'), C('#e8c04a'));
    gift(ctx, bx - S * 0.05, by, S * 0.15, S * 0.2, C('#d0202e'), C('#f4f4f4'));
    gift(ctx, bx - S * 0.13, by - S * 0.17, S * 0.11, S * 0.1, C('#3b6fd0'), C('#ffd34d'));
    candyCane(ctx, g.x + S * 0.03, g.y + g.h - S * 0.1, S * 0.2, S * 0.025, -0.25);
    candyCane(ctx, g.x + S * 0.09, g.y + g.h - S * 0.08, S * 0.18, S * 0.022, 0.3);
    holly(ctx, g.x + S * 0.07, g.y + g.h + S * 0.04, S * 0.09, 0.1);
    glowStar(ctx, g.x + g.w - S * 0.02, g.y + S * 0.0, S * 0.06, 0.1);
    for (let i = 0; i < 6; i++) glowStar(ctx, g.x + g.w * (0.75 + rnd() * 0.25), rnd() * g.y * 0.9, S * (0.008 + rnd() * 0.008), rnd());
    fancy(ctx, userText(o) || 'Merry Christmas', g.W / 2, b.top + b.h * 0.55, b.h * 0.38, g.w * 0.55, { fill: '#c3202b', style: 'italic', outline: [[0.1, '#ffffff']], drop: 'rgba(80,0,0,0.3)' });
  },
});
def('noel-night', 'Đêm Thánh', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.15, 0.1, 0.3, 0.1, 0.02),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#0f1c3f'), rnd = rng('nnbg');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, -0.4)); gr.addColorStop(0.7, rgb(c)); gr.addColorStop(1, sc(c, 0.25));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(255,250,220,0.85)'; ctx.beginPath();
    for (let i = 0; i < 160; i++) { const x = rnd() * g.W, y = rnd() * g.H * 0.8, r = S * (0.0012 + rnd() * 0.003); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    ctx.save(); shadow(ctx, S * 0.05, 0, 'rgba(255,220,140,0.55)');
    const e = S * 0.008; ctx.beginPath(); rrect(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.clip.r + e); ctx.fillStyle = '#f3dc9a'; ctx.fill(); ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('nn'), b = bandBottom(g);
    glowStar(ctx, g.W / 2, g.y - S * 0.005, S * 0.06);
    const gy = g.H - b.h * 0.22;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.quadraticCurveTo(g.W * 0.25, gy - b.h * 0.16, g.W * 0.5, gy - b.h * 0.04); ctx.quadraticCurveTo(g.W * 0.75, gy + b.h * 0.06, g.W, gy - b.h * 0.12); ctx.lineTo(g.W, g.H); ctx.lineTo(0, g.H); ctx.closePath();
    const sg = ctx.createLinearGradient(0, gy - b.h * 0.15, 0, g.H); sg.addColorStop(0, '#ffffff'); sg.addColorStop(1, '#b9cbe6'); ctx.fillStyle = sg; ctx.fill();
    const trees = [[0.04, 0.85], [0.11, 0.62], [0.17, 0.45], [0.83, 0.5], [0.89, 0.7], [0.96, 0.9]];
    for (const [fx, fh] of trees) pineTree(ctx, g.W * fx, gy + b.h * 0.05, b.h * fh * 1.1, [24, 78, 52]);
    fancy(ctx, userText(o) || 'Giáng Sinh An Lành', g.W / 2, b.top + b.h * 0.34, b.h * 0.3, g.w * 0.62, { fill: 'gold', outline: [[0.1, '#3a2a05']], glow: 'rgba(255,210,120,0.6)', style: 'italic' });
    fancy(ctx, 'Merry Christmas', g.W / 2, b.top + b.h * 0.6, b.h * 0.14, g.w * 0.5, { fill: '#e8eefc', outline: [], weight: '400', style: 'italic' });
    snowfall(ctx, rnd, g.W, g.H, 120, S, 0.8);
  },
});

/* ============================== API ============================== */
const MAP = Object.fromEntries(DEFS.map((d) => [d.id, d]));
const GROUP_ORDER = DECOR_GROUPS.map((g) => g.id);
export const DECORS = DEFS.map(({ id, name, group }) => ({ id, name, group }))
  .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group)); // sort ổn định: giữ thứ tự trong nhóm

export function decorGeom(id, w, h) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  const d = MAP[id];
  if (!d) return { W: w, H: h, x: 0, y: 0, w, h, clip: null, scale: 1, id };
  let g = d.geom(w, h), k = 1;
  if (g.W * g.H > DECOR_MAX_PIXELS) {
    k = Math.sqrt(DECOR_MAX_PIXELS / (g.W * g.H)) * 0.995;
    g = d.geom(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  }
  g.W = Math.round(g.W); g.H = Math.round(g.H);
  g.scale = g.w / w; g.id = id;
  return g;
}
function safe(ctx, fn) { ctx.save(); try { fn(); } finally { ctx.restore(); } }
export function drawDecorUnder(ctx, id, g, opts = {}) { const d = MAP[id]; if (d && d.under) safe(ctx, () => d.under(ctx, g, opts || {})); }
export function drawDecorOver(ctx, id, g, opts = {}) { const d = MAP[id]; if (d && d.over) { curG = g; try { safe(ctx, () => d.over(ctx, g, opts || {})); } finally { curG = null; } } }
export function applyClip(ctx, g) {
  if (!g || !g.clip) return;
  ctx.beginPath();
  if (typeof g.clip === 'function') g.clip(ctx); else clipShapePath(ctx, g.clip);
  ctx.clip();
}
/** Tiện ích: ghép ảnh + khung thành canvas mới (source: Image/Canvas/ImageBitmap). */
export function composeDecor(id, source, opts = {}, canvas) {
  const sw = source.naturalWidth || source.videoWidth || source.width, sh = source.naturalHeight || source.videoHeight || source.height;
  const g = decorGeom(id, sw, sh);
  const cv = canvas || document.createElement('canvas');
  cv.width = g.W; cv.height = g.H;
  const ctx = cv.getContext('2d');
  drawDecorUnder(ctx, id, g, opts);
  ctx.save(); applyClip(ctx, g); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(source, g.x, g.y, g.w, g.h); ctx.restore();
  drawDecorOver(ctx, id, g, opts);
  return cv;
}
const THUMB_CACHE = new Map();
export function decorThumb(id, size = 72) {
  const dpr = Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1);
  const key = id + '|' + size + '|' + dpr;
  const px = Math.round(size * dpr);
  const cv = document.createElement('canvas');
  cv.width = px; cv.height = px; cv.style.width = cv.style.height = size + 'px';
  const ctx = cv.getContext('2d');
  if (THUMB_CACHE.has(key)) { ctx.drawImage(THUMB_CACHE.get(key), 0, 0); return cv; }
  const g = decorGeom(id, 400, 500);
  const s = px / Math.max(g.W, g.H);
  ctx.save();
  ctx.translate((px - g.W * s) / 2, (px - g.H * s) / 2); ctx.scale(s, s);
  drawDecorUnder(ctx, id, g, {});
  ctx.save(); applyClip(ctx, g); placeholder(ctx, g.x, g.y, g.w, g.h); ctx.restore();
  drawDecorOver(ctx, id, g, {});
  ctx.restore();
  const copy = document.createElement('canvas'); copy.width = px; copy.height = px; copy.getContext('2d').drawImage(cv, 0, 0);
  THUMB_CACHE.set(key, copy);
  return cv;
}
