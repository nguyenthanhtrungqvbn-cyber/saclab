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

/* ---------- 3D nhẹ: chữ kim loại dập nổi, bóng đổ, vật trang trí ---------- */
const METAL = {
  gold: ['#fff7d1', '#f5d06a', '#c4861a', '#ffe597', '#a5690f'],
  silver: ['#ffffff', '#dfe4ea', '#8f98a6', '#f1f4f7', '#77808c'],
  rose: ['#fff1ec', '#f4bfae', '#b86e5c', '#f8d2c3', '#94503f'],
};
function metalGrad(ctx, y0, y1, kind = 'gold') {
  const st = METAL[kind] || METAL.gold, gr = ctx.createLinearGradient(0, y0, 0, y1);
  [0, 0.3, 0.55, 0.78, 1].forEach((p, i) => gr.addColorStop(p, st[i]));
  return gr;
}
/** chữ dập nổi: bóng đổ mềm + khối cạnh tối + viền mảnh + mép sáng phía trên + mặt kim loại/màu. */
function emboss(ctx, str, cx, cy, size, maxW, { family = SERIF, weight = '700', style = '', metal = 'gold', fill = null, edge = '#5c3b07', depth = 0.045, glow = null, hi = 'rgba(255,255,255,0.75)', squeeze = 0.84, outline = null } = {}) {
  if (!str) return 0;
  ctx.save();
  let fs = size; const setF = () => { ctx.font = `${style} ${weight} ${fs}px ${family}`.trim(); }; setF();
  let w = ctx.measureText(str).width + (outline ? fs * outline[0] : 0);
  if (w > maxW && squeeze < 1) { const k = Math.max(squeeze, maxW / w); ctx.translate(cx, 0); ctx.scale(k, 1); ctx.translate(-cx, 0); w *= k; }
  if (w > maxW) { fs *= maxW / w; setF(); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const d = fs * depth;
  const sh = () => (glow ? shadow(ctx, fs * 0.3, 0, glow) : shadow(ctx, fs * 0.1, d * 1.3, 'rgba(0,0,0,0.32)'));
  if (outline) { sh(); ctx.lineWidth = fs * outline[0]; ctx.strokeStyle = outline[1]; ctx.strokeText(str, cx, cy + d * 0.5); noShadow(ctx); }
  ctx.fillStyle = edge;
  if (!outline) sh();
  ctx.fillText(str, cx + d * 0.3, cy + d);
  noShadow(ctx);
  ctx.fillText(str, cx + d * 0.15, cy + d * 0.5);
  ctx.lineWidth = fs * 0.035; ctx.strokeStyle = edge; ctx.strokeText(str, cx, cy);
  ctx.fillStyle = hi; ctx.fillText(str, cx - d * 0.1, cy - d * 0.45);
  let f;
  if (fill) { const c = parseColor(fill) || [255, 255, 255]; f = ctx.createLinearGradient(0, cy - fs * 0.45, 0, cy + fs * 0.45); f.addColorStop(0, sc(c, 0.3)); f.addColorStop(0.55, rgb(c)); f.addColorStop(1, sc(c, -0.18)); }
  else f = metalGrad(ctx, cy - fs * 0.48, cy + fs * 0.42, metal);
  ctx.fillStyle = f; ctx.fillText(str, cx, cy);
  ctx.restore();
  return fs;
}
/** nền thẻ quanh ô ảnh có bóng đổ mềm. */
function windowCard(ctx, g, S, e, fill = '#fff', col = 'rgba(0,0,0,0.3)', r = 0) {
  softCard(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, r ? r + e : 0, fill, S * 0.035, S * 0.014, col);
}
function withShadow(ctx, blur, dy, col, fn) { ctx.save(); shadow(ctx, blur, dy, col); fn(); ctx.restore(); }
/** biển đỏ viền vàng (nổi khối). */
function plaque(ctx, x, y, w, h, col = RED, S = h) {
  ctx.save(); shadow(ctx, S * 0.03, S * 0.012, 'rgba(50,0,0,0.45)');
  ctx.beginPath(); rrect(ctx, x, y, w, h, h * 0.22);
  const gr = ctx.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, sc(col, 0.18)); gr.addColorStop(0.5, rgb(col)); gr.addColorStop(1, sc(col, -0.32));
  ctx.fillStyle = gr; ctx.fill(); noShadow(ctx);
  ctx.lineWidth = h * 0.05; ctx.strokeStyle = metalGrad(ctx, y, y + h); ctx.stroke();
  ctx.beginPath(); rrect(ctx, x + h * 0.1, y + h * 0.1, w - h * 0.2, h - h * 0.2, h * 0.14); ctx.lineWidth = h * 0.014; ctx.strokeStyle = 'rgba(255,226,150,0.7)'; ctx.stroke();
  ctx.restore();
}
function coin(ctx, x, y, r, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  shadow(ctx, r * 0.35, r * 0.15, 'rgba(70,30,0,0.4)');
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.05);
  g.addColorStop(0, '#fff6c8'); g.addColorStop(0.55, '#e8b640'); g.addColorStop(1, '#9a6510');
  ctx.fillStyle = g; ctx.fill(); noShadow(ctx);
  ctx.lineWidth = r * 0.07; ctx.strokeStyle = 'rgba(150,95,15,0.8)'; ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, TAU); ctx.stroke();
  const q = r * 0.24;
  ctx.fillStyle = '#7a4a08'; ctx.fillRect(-q, -q, 2 * q, 2 * q);
  ctx.strokeStyle = 'rgba(255,240,190,0.85)'; ctx.lineWidth = r * 0.05; ctx.beginPath(); ctx.moveTo(-q, q); ctx.lineTo(q, q); ctx.lineTo(q, -q); ctx.stroke();
  ctx.fillStyle = 'rgba(140,85,10,0.75)';
  for (let i = 0; i < 4; i++) { const a = (i * TAU) / 4 - Math.PI / 2; ctx.fillRect(Math.cos(a) * r * 0.53 - r * 0.07, Math.sin(a) * r * 0.53 - r * 0.07, r * 0.14, r * 0.14); }
  ctx.restore();
}
/** thỏi vàng (nén bạc kiểu thuyền) — (x,y)=tâm, s=bề ngang. */
function ingot(ctx, x, y, s, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  shadow(ctx, s * 0.12, s * 0.06, 'rgba(70,30,0,0.45)');
  ctx.beginPath(); ctx.moveTo(-s * 0.56, -s * 0.24);
  ctx.quadraticCurveTo(-s * 0.42, -s * 0.03, -s * 0.28, -s * 0.03); ctx.lineTo(s * 0.28, -s * 0.03); ctx.quadraticCurveTo(s * 0.42, -s * 0.03, s * 0.56, -s * 0.24);
  ctx.quadraticCurveTo(s * 0.52, s * 0.16, s * 0.3, s * 0.24); ctx.lineTo(-s * 0.3, s * 0.24); ctx.quadraticCurveTo(-s * 0.52, s * 0.16, -s * 0.56, -s * 0.24); ctx.closePath();
  const g = ctx.createLinearGradient(0, -s * 0.24, 0, s * 0.24);
  g.addColorStop(0, '#fff3c0'); g.addColorStop(0.3, '#f2c44e'); g.addColorStop(0.7, '#c9891c'); g.addColorStop(1, '#8a560b');
  ctx.fillStyle = g; ctx.fill(); noShadow(ctx);
  ctx.strokeStyle = 'rgba(120,70,5,0.6)'; ctx.lineWidth = s * 0.012; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(0, -s * 0.03, s * 0.24, s * 0.2, 0, Math.PI, TAU); ctx.closePath();
  const d = ctx.createRadialGradient(-s * 0.08, -s * 0.15, s * 0.02, 0, -s * 0.05, s * 0.26);
  d.addColorStop(0, '#fffbe0'); d.addColorStop(0.45, '#f4cc5c'); d.addColorStop(1, '#b07812');
  ctx.fillStyle = d; ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,230,0.75)'; ctx.lineWidth = s * 0.02; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-s * 0.4, -s * 0.12); ctx.quadraticCurveTo(-s * 0.32, s * 0.02, -s * 0.12, s * 0.05); ctx.stroke();
  ctx.restore();
}
function fruitBall(ctx, x, y, rx, ry, rot, col, hl = 0.45) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  shadow(ctx, rx * 0.25, rx * 0.12, 'rgba(60,20,0,0.35)');
  ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
  const g = ctx.createRadialGradient(-rx * 0.35, -ry * 0.4, rx * 0.05, 0, 0, Math.max(rx, ry) * 1.05);
  g.addColorStop(0, sc(col, hl)); g.addColorStop(0.5, rgb(col)); g.addColorStop(1, sc(col, -0.42));
  ctx.fillStyle = g; ctx.fill(); noShadow(ctx);
  ctx.beginPath(); ctx.ellipse(-rx * 0.38, -ry * 0.45, rx * 0.17, ry * 0.08, -0.6, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fill();
  ctx.restore();
}
/** mâm ngũ quả — (x,y)=đáy chân mâm, u=bề ngang mâm. */
function fruitTray(ctx, x, y, u) {
  ctx.save(); ctx.translate(x, y); ctx.lineCap = 'round';
  // chân mâm bồng
  withShadow(ctx, u * 0.04, u * 0.02, 'rgba(40,0,0,0.45)', () => {
    ctx.beginPath(); ctx.moveTo(-u * 0.1, -u * 0.1); ctx.lineTo(u * 0.1, -u * 0.1); ctx.lineTo(u * 0.17, -u * 0.015); ctx.lineTo(-u * 0.17, -u * 0.015); ctx.closePath();
    const g = ctx.createLinearGradient(-u * 0.17, 0, u * 0.17, 0); g.addColorStop(0, '#7a4a08'); g.addColorStop(0.4, '#f7d775'); g.addColorStop(1, '#8a5a10');
    ctx.fillStyle = g; ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, -u * 0.015, u * 0.17, u * 0.025, 0, 0, TAU); ctx.fill();
  });
  // nải chuối ôm hai bên
  for (const sg of [-1, 1]) for (let k = 0; k < 3; k++) {
    const x0 = sg * u * (0.08 + k * 0.03), y0 = -u * 0.12, x1 = sg * u * (0.36 + k * 0.05), y1 = -u * (0.5 - k * 0.09);
    const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, '#5f8f2a'); g.addColorStop(0.6, '#9cc744'); g.addColorStop(1, '#c9de6a');
    withShadow(ctx, u * 0.02, u * 0.01, 'rgba(30,40,0,0.35)', () => {
      ctx.strokeStyle = g; ctx.lineWidth = u * 0.075;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(sg * u * (0.4 + k * 0.03), -u * (0.12 + k * 0.02), x1, y1); ctx.stroke();
    });
    ctx.strokeStyle = 'rgba(255,255,220,0.35)'; ctx.lineWidth = u * 0.015;
    ctx.beginPath(); ctx.moveTo(x0, y0 - u * 0.02); ctx.quadraticCurveTo(sg * u * (0.38 + k * 0.03), -u * (0.15 + k * 0.02), x1 - sg * u * 0.01, y1); ctx.stroke();
    ctx.fillStyle = '#3d2a12'; ctx.beginPath(); ctx.arc(x1, y1, u * 0.018, 0, TAU); ctx.fill();
  }
  // thanh long, xoài, bưởi, quýt
  fruitBall(ctx, -u * 0.2, -u * 0.32, u * 0.1, u * 0.13, -0.4, [226, 52, 110]);
  for (let k = 0; k < 6; k++) { const a = -0.4 + (k / 6) * TAU; leaf(ctx, -u * 0.2 + Math.cos(a) * u * 0.07, -u * 0.32 + Math.sin(a) * u * 0.09, u * 0.07, a - 0.6, [120, 176, 60], { wid: 0.35, vein: false }); }
  fruitBall(ctx, u * 0.21, -u * 0.3, u * 0.13, u * 0.085, 0.5, [246, 196, 50]);
  fruitBall(ctx, 0, -u * 0.42, u * 0.16, u * 0.15, 0, [168, 196, 70], 0.4);
  leaf(ctx, 0, -u * 0.56, u * 0.14, -0.5, [60, 130, 60], { wid: 0.4 });
  for (const [fx, fy] of [[-u * 0.12, -u * 0.17], [u * 0.12, -u * 0.17], [0, -u * 0.15]]) {
    fruitBall(ctx, fx, fy, u * 0.075, u * 0.07, 0, [244, 132, 26]);
    leaf(ctx, fx + u * 0.01, fy - u * 0.065, u * 0.05, -0.9, [70, 140, 60], { wid: 0.45, vein: false });
  }
  // mâm
  withShadow(ctx, u * 0.04, u * 0.015, 'rgba(40,0,0,0.4)', () => {
    ctx.beginPath(); ctx.moveTo(-u * 0.5, -u * 0.13); ctx.quadraticCurveTo(0, -u * 0.02, u * 0.5, -u * 0.13); ctx.quadraticCurveTo(u * 0.44, -u * 0.07, u * 0.1, -u * 0.08); ctx.lineTo(-u * 0.1, -u * 0.08); ctx.quadraticCurveTo(-u * 0.44, -u * 0.07, -u * 0.5, -u * 0.13); ctx.closePath();
    const g = ctx.createLinearGradient(0, -u * 0.13, 0, -u * 0.07); g.addColorStop(0, '#fff2b8'); g.addColorStop(0.5, '#e2a93a'); g.addColorStop(1, '#8f5a0c');
    ctx.fillStyle = g; ctx.fill();
  });
  ctx.restore();
}
function banhTet(ctx, x, y, L, r, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  // đầu lá xoắn
  ctx.fillStyle = '#4f8a3a';
  for (const sg of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sg * L * 0.46, -r * 0.5); ctx.quadraticCurveTo(sg * L * 0.56, 0, sg * L * 0.6, -r * 0.1); ctx.lineTo(sg * L * 0.58, r * 0.2); ctx.quadraticCurveTo(sg * L * 0.52, r * 0.1, sg * L * 0.46, r * 0.5); ctx.closePath(); ctx.fill(); }
  shadow(ctx, r * 0.5, r * 0.25, 'rgba(0,0,0,0.35)');
  ctx.beginPath(); rrect(ctx, -L / 2, -r, L, 2 * r, r * 0.55);
  const g = ctx.createLinearGradient(0, -r, 0, r); g.addColorStop(0, '#a8d27c'); g.addColorStop(0.35, '#5e9c44'); g.addColorStop(1, '#22481b');
  ctx.fillStyle = g; ctx.fill(); noShadow(ctx);
  ctx.save(); ctx.clip();
  ctx.strokeStyle = 'rgba(220,250,190,0.25)'; ctx.lineWidth = r * 0.04; ctx.beginPath();
  for (let k = -3; k <= 3; k++) { ctx.moveTo(-L / 2, k * r * 0.28); ctx.lineTo(L / 2, k * r * 0.28 + r * 0.1); } ctx.stroke();
  for (let k = 1; k <= 5; k++) {
    const bx = -L / 2 + (k * L) / 6, bw = r * 0.14;
    const lg = ctx.createLinearGradient(bx - bw, 0, bx + bw, 0); lg.addColorStop(0, '#a88d58'); lg.addColorStop(0.5, '#f5e8c2'); lg.addColorStop(1, '#9c8250');
    ctx.fillStyle = lg; ctx.beginPath(); ctx.ellipse(bx, 0, bw, r * 1.02, 0, 0, TAU); ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}
/** lát bánh tét (đĩa nhìn nghiêng). */
function tetSlice(ctx, x, y, r) {
  ctx.save(); ctx.translate(x, y);
  withShadow(ctx, r * 0.4, r * 0.2, 'rgba(0,0,0,0.35)', () => { ctx.beginPath(); ctx.ellipse(0, r * 0.18, r, r * 0.68, 0, 0, TAU); ctx.fillStyle = '#e8e0cc'; ctx.fill(); });
  ctx.scale(1, 0.68);
  for (const [rr, col] of [[1, '#3f7d32'], [0.9, '#f8f5ea'], [0.55, '#f1c33f'], [0.3, '#c97862']]) { ctx.beginPath(); ctx.arc(0, 0, r * rr, 0, TAU); ctx.fillStyle = col; ctx.fill(); }
  ctx.fillStyle = '#fff3ea'; ctx.beginPath(); ctx.ellipse(-r * 0.05, -r * 0.04, r * 0.18, r * 0.06, 0.5, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(120,100,60,0.18)'; ctx.beginPath();
  for (let i = 0; i < 26; i++) { const a = i * 2.4, d = r * (0.6 + (i % 4) * 0.07); ctx.moveTo(Math.cos(a) * d + r * 0.02, Math.sin(a) * d); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.02, 0, TAU); }
  ctx.fill();
  ctx.restore();
}
/** dây pháo treo dọc. */
function phaoString(ctx, x, top, len, s) {
  ctx.strokeStyle = '#7a1a12'; ctx.lineWidth = s * 0.06;
  ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + len); ctx.stroke();
  const n = Math.max(3, Math.floor((len - s * 0.6) / (s * 0.42)));
  for (let i = 0; i < n; i++) {
    const yy = top + s * 0.6 + i * s * 0.42, sg = i % 2 ? 1 : -1;
    withShadow(ctx, s * 0.12, s * 0.06, 'rgba(40,0,0,0.4)', () => firecracker(ctx, x, yy, s, Math.PI / 2 + sg * 1.05));
  }
  // nút thắt + tua
  const ky = top + s * 0.3;
  withShadow(ctx, s * 0.1, s * 0.05, 'rgba(40,0,0,0.4)', () => {
    ctx.fillStyle = metalGrad(ctx, ky - s * 0.2, ky + s * 0.2);
    ctx.beginPath(); ctx.moveTo(x, ky - s * 0.22); ctx.lineTo(x + s * 0.22, ky); ctx.lineTo(x, ky + s * 0.22); ctx.lineTo(x - s * 0.22, ky); ctx.closePath(); ctx.fill();
  });
  ctx.fillStyle = '#c8161d'; ctx.beginPath(); ctx.arc(x, ky, s * 0.08, 0, TAU); ctx.fill();
  const ty = top + len;
  ctx.strokeStyle = '#d8232a'; ctx.lineWidth = s * 0.03; ctx.lineCap = 'round'; ctx.beginPath();
  for (let k = -3; k <= 3; k++) { ctx.moveTo(x, ty); ctx.lineTo(x + k * s * 0.04, ty + s * 0.5); } ctx.stroke();
  ctx.fillStyle = metalGrad(ctx, ty - s * 0.06, ty + s * 0.08); ctx.beginPath(); rrect(ctx, x - s * 0.08, ty - s * 0.05, s * 0.16, s * 0.12, s * 0.03); ctx.fill();
}
/** áo dài treo móc — (x,top)=đỉnh móc, H=chiều cao. */
function aoDai(ctx, x, top, H, col = RED) {
  const u = H;
  ctx.save(); ctx.translate(x, top); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = '#8f8270'; ctx.lineWidth = u * 0.012;
  ctx.beginPath(); ctx.arc(0, u * 0.03, u * 0.024, Math.PI * 1.05, Math.PI * 2.45); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, u * 0.055); ctx.lineTo(-u * 0.21, u * 0.115); ctx.lineTo(u * 0.21, u * 0.115); ctx.closePath(); ctx.stroke();
  const P = () => {
    ctx.beginPath(); ctx.moveTo(-u * 0.04, u * 0.09);
    ctx.quadraticCurveTo(-u * 0.12, u * 0.095, -u * 0.18, u * 0.115); ctx.lineTo(-u * 0.28, u * 0.44); ctx.lineTo(-u * 0.21, u * 0.46); ctx.lineTo(-u * 0.15, u * 0.22);
    ctx.quadraticCurveTo(-u * 0.1, u * 0.31, -u * 0.105, u * 0.38); ctx.quadraticCurveTo(-u * 0.13, u * 0.45, -u * 0.14, u * 0.5);
    ctx.lineTo(-u * 0.16, u * 0.98); ctx.quadraticCurveTo(0, u * 1.0, u * 0.16, u * 0.98); ctx.lineTo(u * 0.14, u * 0.5);
    ctx.quadraticCurveTo(u * 0.13, u * 0.45, u * 0.105, u * 0.38); ctx.quadraticCurveTo(u * 0.1, u * 0.31, u * 0.15, u * 0.22);
    ctx.lineTo(u * 0.21, u * 0.46); ctx.lineTo(u * 0.28, u * 0.44); ctx.lineTo(u * 0.18, u * 0.115); ctx.quadraticCurveTo(u * 0.12, u * 0.095, u * 0.04, u * 0.09); ctx.closePath();
  };
  withShadow(ctx, u * 0.05, u * 0.025, 'rgba(90,0,0,0.3)', () => {
    P(); const g = ctx.createLinearGradient(-u * 0.28, 0, u * 0.28, 0);
    g.addColorStop(0, sc(col, -0.3)); g.addColorStop(0.38, sc(col, 0.18)); g.addColorStop(0.62, rgb(col)); g.addColorStop(1, sc(col, -0.35));
    ctx.fillStyle = g; ctx.fill();
  });
  ctx.save(); P(); ctx.clip();
  ctx.strokeStyle = sc(col, -0.35, 0.5); ctx.lineWidth = u * 0.006;
  ctx.beginPath(); ctx.moveTo(-u * 0.14, u * 0.5); ctx.lineTo(-u * 0.155, u * 0.98); ctx.moveTo(u * 0.14, u * 0.5); ctx.lineTo(u * 0.155, u * 0.98);
  ctx.moveTo(-u * 0.05, u * 0.6); ctx.quadraticCurveTo(-u * 0.06, u * 0.8, -u * 0.07, u * 0.97); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = u * 0.012;
  ctx.beginPath(); ctx.moveTo(u * 0.03, u * 0.55); ctx.quadraticCurveTo(u * 0.05, u * 0.78, u * 0.06, u * 0.96); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(240,196,80,0.9)'; ctx.lineWidth = u * 0.007;
  ctx.beginPath(); ctx.moveTo(u * 0.035, u * 0.1); ctx.quadraticCurveTo(u * 0.12, u * 0.14, u * 0.15, u * 0.22); ctx.stroke();
  ctx.beginPath(); rrect(ctx, -u * 0.042, u * 0.062, u * 0.084, u * 0.04, u * 0.012); ctx.fillStyle = sc(col, -0.12); ctx.fill(); ctx.stroke();
  for (const [bx, by, br] of [[-u * 0.06, u * 0.2, 0.03], [-u * 0.03, u * 0.27, 0.02], [u * 0.07, u * 0.8, 0.032], [u * 0.03, u * 0.88, 0.022], [-u * 0.08, u * 0.9, 0.02]]) blossom(ctx, bx, by, u * br, 0.4, [250, 214, 120], [200, 120, 30], { stamen: false, round: 0.62, edge: 0.15 });
  ctx.restore();
}
/** goat ló đầu từ sau thẻ ảnh (thân bị thẻ che). */
function goatPeek(ctx, g, card, x, s) {
  ctx.save();
  ctx.beginPath(); ctx.rect(-g.W, -g.H, g.W * 3, g.H * 3); rrect(ctx, card.x, card.y, card.w, card.h, card.r); ctx.clip('evenodd');
  goat(ctx, x, card.y - s * 0.3, s);
  ctx.restore();
  for (const sg of [-1, 1]) {
    const hx = x + sg * s * 0.22, hy = card.y;
    withShadow(ctx, s * 0.05, s * 0.03, 'rgba(80,40,0,0.3)', () => {
      ctx.beginPath(); ctx.ellipse(hx, hy + s * 0.02, s * 0.085, s * 0.07, 0, 0, TAU);
      const fg = ctx.createRadialGradient(hx - s * 0.03, hy - s * 0.02, s * 0.01, hx, hy, s * 0.1); fg.addColorStop(0, '#ffffff'); fg.addColorStop(1, '#eadbc4');
      ctx.fillStyle = fg; ctx.fill();
    });
    ctx.strokeStyle = '#5b4334'; ctx.lineWidth = s * 0.018; ctx.beginPath(); ctx.ellipse(hx, hy + s * 0.02, s * 0.085, s * 0.07, 0, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx, hy + s * 0.04); ctx.lineTo(hx, hy + s * 0.09); ctx.stroke();
  }
}
function skyline(ctx, rnd, W, base, hMax, S) {
  ctx.fillStyle = '#120a26'; ctx.beginPath();
  const wins = [];
  for (let x = -S * 0.02; x < W;) {
    const w = S * (0.035 + rnd() * 0.06), h = hMax * (0.3 + rnd() * 0.7);
    ctx.rect(x, base - h, w, h + S);
    for (let wy = base - h + S * 0.012; wy < base - S * 0.01; wy += S * 0.016) for (let wx = x + S * 0.007; wx < x + w - S * 0.01; wx += S * 0.013) if (rnd() < 0.35) wins.push([wx, wy]);
    x += w + S * 0.003;
  }
  ctx.fill();
  ctx.fillStyle = 'rgba(255,214,120,0.85)'; ctx.beginPath();
  for (const [wx, wy] of wins) ctx.rect(wx, wy, S * 0.005, S * 0.007);
  ctx.fill();
}

/* ----- Tết 2027: bộ mở rộng ----- */
def('tet27-maicheo', 'Mai vàng góc chéo', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.12, 0.1, 0.25, 0.1),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#9e1018');
    redBg(ctx, g, S, c);
    cloudField(ctx, g, S, S * 0.14, 'rgba(255,214,110,0.12)', S * 0.003);
    const m = S * 0.026;
    ctx.strokeStyle = metalGrad(ctx, 0, g.H); ctx.lineWidth = S * 0.006; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    ctx.lineWidth = S * 0.0022; ctx.strokeRect(m * 1.45, m * 1.45, g.W - 2.9 * m, g.H - 2.9 * m);
    windowCard(ctx, g, S, S * 0.011, '#f3cf6b', 'rgba(30,0,0,0.6)');
    ctx.strokeStyle = 'rgba(110,60,0,0.6)'; ctx.lineWidth = S * 0.002; ctx.strokeRect(g.x - S * 0.004, g.y - S * 0.004, g.w + S * 0.008, g.h + S * 0.008);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('maicheo'), b = bandBottom(g);
    innerShade(ctx, g, S, 0.22);
    flowerBranch(ctx, rnd, S, g.W + S * 0.04, -S * 0.04, Math.PI * 0.64, S * 0.36, MAI, MAI_C, 0, 0.024, 0.34);
    flowerBranch(ctx, rnd, S, -S * 0.04, g.y + g.h + S * 0.06, -Math.PI / 2 + 0.32, S * 0.36, MAI, MAI_C, 0, 0.022, 0.36);
    emboss(ctx, userText(o) || 'Vạn Sự Như Ý', g.W / 2, b.top + b.h * 0.42, b.h * 0.36, g.w * 0.72, { edge: '#3d0606' });
    emboss(ctx, 'Xuân Đinh Mùi 2027', g.W / 2, b.top + b.h * 0.78, b.h * 0.14, g.w * 0.55, { style: 'italic', weight: '400', edge: '#3d0606', depth: 0.03 });
  },
});
def('tet27-daoru', 'Cành đào rủ', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.17, 0.09, 0.24, 0.09, 0.02),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#ffe3ea'), rnd = rng('daorubg');
    const gr = ctx.createLinearGradient(0, 0, g.W * 0.3, g.H); gr.addColorStop(0, sc(c, 0.55)); gr.addColorStop(1, rgb(c));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 22; i++) blossom(ctx, rnd() * g.W, rnd() * g.H, S * (0.008 + rnd() * 0.01), rnd() * TAU, DAO, DAO_C, { stamen: false, round: 0.6, edge: 0.05, notch: 0.08 });
    ctx.fillStyle = sc(c, 0.6, 0.55); ctx.fillRect(0, 0, g.W, g.H);
    windowCard(ctx, g, S, S * 0.016, '#fff', 'rgba(170,40,80,0.3)', g.clip.r);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('daoru'), b = bandBottom(g);
    flowerBranch(ctx, rnd, S, -S * 0.05, S * 0.03, 0.04, S * 0.34, DAO, DAO_C, 0.08, 0.024, 0.38);
    flowerBranch(ctx, rnd, S, g.W + S * 0.05, S * 0.09, Math.PI - 0.3, S * 0.3, DAO, DAO_C, 0.08, 0.018, 0.5);
    ctx.save();
    for (let i = 0; i < 12; i++) {
      const side = i % 2, x = side ? g.x + g.w + rnd() * g.x * 0.8 : rnd() * g.x * 0.9, y = g.y + g.h * (0.3 + rnd() * 0.7);
      ctx.save(); ctx.translate(x, y); ctx.rotate(rnd() * TAU);
      ctx.beginPath(); ctx.ellipse(0, 0, S * 0.011, S * 0.007, 0, 0, TAU); ctx.fillStyle = sc(DAO, rnd() * 0.3, 0.9); ctx.fill(); ctx.restore();
    }
    ctx.restore();
    emboss(ctx, userText(o) || 'Chúc Mừng Năm Mới', g.W / 2, b.top + b.h * 0.42, b.h * 0.33, g.w * 0.86, { fill: '#d42a55', edge: '#6a0a26' });
    emboss(ctx, 'Xuân Đinh Mùi 2027', g.W / 2, b.top + b.h * 0.77, b.h * 0.15, g.w * 0.6, { style: 'italic', edge: '#7a4706', depth: 0.03 });
  },
});
def('tet27-denlong', 'Đèn lồng treo hàng', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.25, 0.09, 0.24, 0.09),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#4a0b0e');
    const gr = ctx.createRadialGradient(g.W / 2, g.H * 0.5, S * 0.1, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.75);
    gr.addColorStop(0, sc(c, 0.2)); gr.addColorStop(1, sc(c, -0.45));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    cloudField(ctx, g, S, S * 0.12, 'rgba(255,200,110,0.1)', S * 0.003);
    windowCard(ctx, g, S, S * 0.01, '#f3cf6b', 'rgba(0,0,0,0.6)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g);
    const y0 = S * 0.03, sag = S * 0.035, ry = (x) => { const t = x / g.W; return y0 + 4 * sag * t * (1 - t); };
    ctx.strokeStyle = '#d9a640'; ctx.lineWidth = S * 0.004;
    ctx.beginPath(); ctx.moveTo(0, y0); ctx.quadraticCurveTo(g.W / 2, y0 + 2 * sag, g.W, y0); ctx.stroke();
    const n = Math.max(4, Math.round(g.W / (S * 0.18)));
    for (let i = 0; i < n; i++) {
      const x = (g.W * (i + 0.5)) / n, s = S * (i % 2 ? 0.085 : 0.1), str = S * (i % 2 ? 0.045 : 0.012), top = ry(x);
      const gold = i % 3 === 1, col = gold ? [236, 128, 28] : [214, 32, 38];
      const cy = top + str + s * 0.53;
      const gl = ctx.createRadialGradient(x, cy, 0, x, cy, s * 1.3); gl.addColorStop(0, 'rgba(255,170,70,0.45)'); gl.addColorStop(1, 'rgba(255,170,70,0)');
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, cy, s * 1.3, 0, TAU); ctx.fill();
      lantern(ctx, x, top, str, s, col);
    }
    const pw = Math.min(g.w * 0.9, S * 0.95), ph = b.h * 0.5;
    plaque(ctx, g.W / 2 - pw / 2, b.top + b.h * 0.14, pw, ph, RED, S);
    emboss(ctx, userText(o) || 'An Khang Thịnh Vượng', g.W / 2, b.top + b.h * 0.14 + ph * 0.52, ph * 0.52, pw * 0.84, { edge: '#3d0606' });
    emboss(ctx, 'Xuân Đinh Mùi 2027', g.W / 2, b.top + b.h * 0.82, b.h * 0.14, g.w * 0.55, { style: 'italic', weight: '400', edge: '#2a0505', depth: 0.03 });
  },
});
def('tet27-lixibay', 'Lì xì bay', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.15, 0.14, 0.26, 0.14, 0.025),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fff1d6');
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    const cx = g.W / 2, cy = g.y + g.h / 2, R = Math.hypot(g.W, g.H);
    ctx.fillStyle = sc(c, -0.06, 0.8); ctx.beginPath();
    for (let i = 0; i < 36; i += 2) { const a0 = (i / 36) * TAU, a1 = ((i + 1) / 36) * TAU; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R); ctx.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R); ctx.closePath(); }
    ctx.fill();
    const m = S * 0.022; ctx.strokeStyle = 'rgba(200,22,29,0.8)'; ctx.lineWidth = S * 0.005; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    windowCard(ctx, g, S, S * 0.014, '#fff', 'rgba(140,40,0,0.32)', g.clip.r);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), rnd = rng('lxbay'), b = bandBottom(g);
    const wd = Math.min(g.x, g.y) * 0.5;
    const pts = perimPts(g.x * 0.5, g.y * 0.5, g.W - g.x, g.H - g.y * 0.5 - b.h * 0.5, wd * 2.4);
    pts.forEach(([x, y], i) => {
      if (y > g.y + g.h && Math.abs(x - g.W / 2) < g.w * 0.42) return;
      x += (rnd() - 0.5) * wd * 0.5; y += (rnd() - 0.5) * wd * 0.5;
      if (i % 3 === 2) coin(ctx, x, y, wd * 0.34, rnd() * TAU);
      else lixi(ctx, x, y, wd * (0.85 + rnd() * 0.3), (rnd() - 0.5) * 1.1, i % 5 === 0 ? C('#e0301e') : RED);
    });
    emboss(ctx, userText(o) || 'Phát Tài Phát Lộc', g.W / 2, b.top + b.h * 0.42, b.h * 0.34, g.w * 0.8, { fill: '#cf1820', edge: '#5a060a' });
    emboss(ctx, 'Xuân Đinh Mùi 2027', g.W / 2, b.top + b.h * 0.77, b.h * 0.14, g.w * 0.55, { style: 'italic', edge: '#7a4706', depth: 0.03 });
  },
});
def('tet27-banhtet', 'Bánh chưng bánh tét', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.18, 0.09, 0.27, 0.09),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#ecd6a6'), st = S * 0.03;
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = sc(c, -0.1); ctx.beginPath();
    for (let j = 0; j * st < g.H; j++) for (let i = 0; i * st < g.W; i++) if ((i + j) % 2) ctx.rect(i * st, j * st, st, st);
    ctx.fill();
    ctx.strokeStyle = sc(c, -0.25, 0.35); ctx.lineWidth = S * 0.0015; ctx.beginPath();
    for (let y = 0; y < g.H; y += st / 3) { ctx.moveTo(0, y); ctx.lineTo(g.W, y); } ctx.stroke();
    const v = ctx.createRadialGradient(g.W / 2, g.H / 2, S * 0.3, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.75); v.addColorStop(0, 'rgba(90,50,0,0)'); v.addColorStop(1, 'rgba(90,50,0,0.35)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, g.W, g.H);
    const m = S * 0.02; ctx.strokeStyle = '#b3141b'; ctx.lineWidth = S * 0.008; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    windowCard(ctx, g, S, S * 0.012, '#fffaf0', 'rgba(60,30,0,0.4)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), by = g.y + g.h;
    emboss(ctx, userText(o) || 'Tết Sum Vầy', g.W / 2, g.y * 0.5, g.y * 0.5, g.w * 0.8, { fill: '#c0161d', edge: '#4d0508' });
    const s = Math.min(b.h * 0.7, S * 0.22), L = Math.min(S * 0.3, g.w * 0.32), r = L * 0.2;
    banhChung(ctx, g.x + s * 0.55, by + b.h * 0.45, s, -0.08);
    banhTet(ctx, g.x + g.w - L * 0.55, by + b.h * 0.36, L, r, 0.05);
    tetSlice(ctx, g.x + g.w - L * 0.75, by + b.h * 0.7, r * 1.15);
    const x0 = g.x + s * 1.15, x1 = g.x + g.w - L * 1.2;
    emboss(ctx, 'Xuân Đinh Mùi 2027', (x0 + x1) / 2, by + b.h * 0.5, b.h * 0.17, Math.max(x1 - x0, g.w * 0.3), { fill: '#a0161c', edge: '#3d0406', style: 'italic', depth: 0.03 });
  },
});
def('tet27-nguqua', 'Mâm ngũ quả', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.2, 0.1, 0.3, 0.1),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#a3121a');
    redBg(ctx, g, S, c); cloudField(ctx, g, S, S * 0.12, 'rgba(255,214,110,0.14)', S * 0.003);
    goldFrameLines(ctx, g, S, 0.02);
    windowCard(ctx, g, S, S * 0.004, '#f3cf6b', 'rgba(0,0,0,0.5)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('nguqua');
    emboss(ctx, userText(o) || 'Chúc Mừng Năm Mới', g.W / 2, g.y * 0.36, g.y * 0.4, g.w * 0.86, { edge: '#3d0606' });
    emboss(ctx, 'Xuân Đinh Mùi 2027', g.W / 2, g.y * 0.64, g.y * 0.15, g.w * 0.55, { style: 'italic', weight: '400', edge: '#3d0606', depth: 0.03 });
    const u = Math.min(g.w * 0.5, b.h * 1.75);
    fruitTray(ctx, g.W / 2, g.H - b.h * 0.1, u);
    for (const sg of [-1, 1]) for (let k = 0; k < 4; k++) blossom(ctx, g.W / 2 + sg * (u * 0.62 + rnd() * S * 0.08), g.H - b.h * (0.2 + rnd() * 0.45), S * (0.018 + rnd() * 0.008), rnd() * TAU, MAI, MAI_C, { round: 0.62, edge: 0.15 });
  },
});
def('tet27-phuc', 'Chữ Phúc & dây pháo', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.27, 0.14, 0.19, 0.14),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#b0121b');
    redBg(ctx, g, S, c); cloudField(ctx, g, S, S * 0.12, 'rgba(255,214,110,0.13)', S * 0.003);
    const m = S * 0.02; ctx.strokeStyle = metalGrad(ctx, 0, g.H); ctx.lineWidth = S * 0.005; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    windowCard(ctx, g, S, S * 0.01, '#f3cf6b', 'rgba(0,0,0,0.55)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g);
    const cx = g.W / 2, cy = g.y * 0.5, R = g.y * 0.4;
    withShadow(ctx, R * 0.2, R * 0.08, 'rgba(40,0,0,0.5)', () => { ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fillStyle = metalGrad(ctx, cy - R, cy + R); ctx.fill(); });
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.86, 0, TAU);
    const rg = ctx.createRadialGradient(cx - R * 0.2, cy - R * 0.25, R * 0.1, cx, cy, R); rg.addColorStop(0, '#e8343a'); rg.addColorStop(1, '#8a0a10');
    ctx.fillStyle = rg; ctx.fill();
    ctx.setLineDash([R * 0.04, R * 0.06]); ctx.strokeStyle = 'rgba(255,220,130,0.8)'; ctx.lineWidth = R * 0.025;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.78, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    emboss(ctx, 'Phúc', cx, cy + R * 0.04, R * 0.78, R * 1.4, { style: 'italic', edge: '#3d0505' });
    const dx = Math.min(g.w * 0.34, R * 2.7), ds = R * 0.6;
    if (dx > R * 1.9) for (const [sg, word] of [[-1, 'Lộc'], [1, 'Thọ']]) {
      const x = cx + sg * dx;
      withShadow(ctx, ds * 0.2, ds * 0.08, 'rgba(40,0,0,0.5)', () => {
        ctx.beginPath(); ctx.moveTo(x, cy - ds); ctx.lineTo(x + ds, cy); ctx.lineTo(x, cy + ds); ctx.lineTo(x - ds, cy); ctx.closePath();
        const gg = ctx.createLinearGradient(x - ds, cy - ds, x + ds, cy + ds); gg.addColorStop(0, '#e2242c'); gg.addColorStop(1, '#8e0b11'); ctx.fillStyle = gg; ctx.fill();
      });
      ctx.strokeStyle = metalGrad(ctx, cy - ds, cy + ds); ctx.lineWidth = ds * 0.06;
      ctx.beginPath(); ctx.moveTo(x, cy - ds * 0.86); ctx.lineTo(x + ds * 0.86, cy); ctx.lineTo(x, cy + ds * 0.86); ctx.lineTo(x - ds * 0.86, cy); ctx.closePath(); ctx.stroke();
      emboss(ctx, word, x, cy + ds * 0.04, ds * 0.5, ds * 1.1, { edge: '#3d0505' });
    }
    const s = g.x * 0.38, len = g.y + g.h * 0.55;
    phaoString(ctx, g.x * 0.5, 0, len, s);
    phaoString(ctx, g.W - g.x * 0.5, 0, len * 0.9, s);
    emboss(ctx, userText(o) || 'An Khang Thịnh Vượng', g.W / 2, b.top + b.h * 0.5, b.h * 0.42, g.w * 0.86, { edge: '#3d0606' });
  },
});
def('tet27-khungmay', 'Khung vàng hoạ tiết mây', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.13, 0.13, 0.26, 0.13),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#a5121a'), F = Math.min(g.x, g.y) * 0.4;
    redBg(ctx, g, S, c); cloudField(ctx, g, S, S * 0.1, 'rgba(255,214,110,0.12)', S * 0.003);
    ctx.save(); shadow(ctx, S * 0.03, S * 0.01, 'rgba(0,0,0,0.6)');
    ctx.strokeStyle = '#000'; ctx.lineWidth = S * 0.004; ctx.strokeRect(F, F, g.W - 2 * F, g.H - 2 * F); ctx.restore();
    mitreSides(ctx, g.W, g.H, F, (i, L, T) => {
      const lg = ctx.createLinearGradient(0, 0, 0, T);
      lg.addColorStop(0, '#7a4f0a'); lg.addColorStop(0.18, '#ffe9a6'); lg.addColorStop(0.45, '#d39a2a'); lg.addColorStop(0.7, '#fff1c0'); lg.addColorStop(1, '#8a5a10');
      ctx.fillStyle = lg; ctx.fillRect(0, 0, L, T); lightSide(ctx, i, L, T);
      ctx.fillStyle = 'rgba(255,248,210,0.7)'; ctx.beginPath();
      for (let x = T; x < L - T; x += T * 0.55) { ctx.moveTo(x + T * 0.08, T * 0.5); ctx.arc(x, T * 0.5, T * 0.08, 0, TAU); }
      ctx.fill();
    });
    const E = S * 0.014;
    softCard(ctx, g.x - E, g.y - E, g.w + 2 * E, g.h + 2 * E, 0, '#d9a640', S * 0.03, S * 0.012, 'rgba(0,0,0,0.55)');
    mitreSidesRect(ctx, g.x - E, g.y - E, g.w + 2 * E, g.h + 2 * E, E, (i, L, T) => {
      const lg = ctx.createLinearGradient(0, 0, 0, T); lg.addColorStop(0, '#fff1c0'); lg.addColorStop(0.5, '#d39a2a'); lg.addColorStop(1, '#7a4f0a');
      ctx.fillStyle = lg; ctx.fillRect(0, 0, L, T); lightSide(ctx, i, L, T);
    });
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), F = Math.min(g.x, g.y) * 0.4;
    const cs = Math.min(g.x, g.y) - F - S * 0.014, s = cs * 0.62;
    const orn = (x, y, flip, rot) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(60,20,0,0.55)'; ctx.lineWidth = S * 0.008; cloudScroll(ctx, s * 0.04, s * 0.08, s, flip);
      ctx.strokeStyle = metalGrad(ctx, -s * 0.5, s * 0.6); ctx.lineWidth = S * 0.006; cloudScroll(ctx, 0, 0, s, flip);
      ctx.restore();
    };
    const a = F + cs * 0.5;
    orn(a, a, 1, 0); orn(g.W - a, a, -1, 0);
    orn(a, g.H - a, 1, 0); orn(g.W - a, g.H - a, -1, 0);
    const bh = b.h - F;
    emboss(ctx, userText(o) || 'Chúc Mừng Năm Mới', g.W / 2, b.top + bh * 0.42, bh * 0.4, g.w * 0.74, { edge: '#3d0606' });
    emboss(ctx, 'Xuân Đinh Mùi 2027', g.W / 2, b.top + bh * 0.8, bh * 0.16, g.w * 0.55, { style: 'italic', weight: '400', edge: '#3d0606', depth: 0.03 });
  },
});
def('tet27-giaothua', 'Giao thừa pháo hoa', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.2, 0.1, 0.32, 0.1, 0.015),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#1b0f45'), rnd = rng('gthua');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, -0.45)); gr.addColorStop(0.55, rgb(c)); gr.addColorStop(1, '#6a1640');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath();
    for (let i = 0; i < 90; i++) { const x = rnd() * g.W, y = rnd() * g.H * 0.8, r = S * (0.001 + rnd() * 0.002); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    const bursts = [[S * 0.13, g.y * 0.5, S * 0.13, '#ffd34d'], [g.W - S * 0.13, g.y * 0.45, S * 0.12, '#ff5a8a'], [g.W * 0.5, g.y * 0.3, S * 0.07, '#7de3ff'], [S * 0.05, g.y + g.h * 0.45, S * 0.07, '#c58bff'], [g.W - S * 0.05, g.y + g.h * 0.6, S * 0.07, '#ffb347']];
    ctx.save(); ctx.lineCap = 'round';
    for (const [x, y, r] of bursts.slice(0, 2)) {
      const tg = ctx.createLinearGradient(x, g.H, x, y + r * 0.2); tg.addColorStop(0, 'rgba(255,220,160,0)'); tg.addColorStop(1, 'rgba(255,230,180,0.6)');
      ctx.strokeStyle = tg; ctx.lineWidth = S * 0.003; ctx.beginPath(); ctx.moveTo(x + S * 0.03, g.H); ctx.quadraticCurveTo(x + S * 0.02, (g.H + y) / 2, x, y + r * 0.2); ctx.stroke();
    }
    ctx.restore();
    for (const [x, y, r, col] of bursts) firework(ctx, x, y, r, C(col), rnd, r > S * 0.1 ? 40 : 26);
    ctx.save(); shadow(ctx, S * 0.05, 0, 'rgba(255,190,120,0.55)');
    const e = S * 0.008; ctx.beginPath(); rrect(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.clip.r + e); ctx.fillStyle = '#fff3d6'; ctx.fill(); ctx.restore();
    const b = bandBottom(g);
    skyline(ctx, rnd, g.W, g.H, b.h * 0.34, S);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g);
    emboss(ctx, userText(o) || 'Chúc Mừng Năm Mới', g.W / 2, b.top + b.h * 0.27, b.h * 0.26, g.w * 0.86, { edge: '#3a1a00', glow: 'rgba(255,190,90,0.55)' });
    emboss(ctx, 'Giao thừa · Xuân Đinh Mùi 2027', g.W / 2, b.top + b.h * 0.52, b.h * 0.1, g.w * 0.7, { fill: '#fff1f6', edge: '#3a1030', style: 'italic', weight: '400', depth: 0.03 });
  },
});
def('tet27-dechibi', 'Dê con chibi', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.25, 0.1, 0.23, 0.1, 0.035),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fff1c2'), st = S * 0.06;
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, 0.4)); gr.addColorStop(1, rgb(c));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(232,80,70,0.16)'; ctx.beginPath();
    for (let j = 0, y = st * 0.5; y < g.H; y += st, j++) for (let x = (j % 2 ? st / 2 : 0) + st * 0.25; x < g.W; x += st) { ctx.moveTo(x + S * 0.008, y); ctx.arc(x, y, S * 0.008, 0, TAU); }
    ctx.fill();
    cloud(ctx, S * 0.08, g.H - S * 0.02, S * 0.12, [255, 255, 255], [250, 220, 170]);
    cloud(ctx, g.W - S * 0.07, g.H - S * 0.03, S * 0.1, [255, 255, 255], [250, 220, 170]);
    windowCard(ctx, g, S, S * 0.018, '#fff', 'rgba(150,90,30,0.32)', g.clip.r);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('dechibi'), e = S * 0.018;
    const card = { x: g.x - e, y: g.y - e, w: g.w + 2 * e, h: g.h + 2 * e, r: g.clip.r + e };
    const s = card.y * 0.98, gx = g.x + g.w * 0.7;
    goatPeek(ctx, g, card, gx, s);
    for (let i = 0; i < 5; i++) doodle(ctx, 'spark', gx + (rnd() - 0.5) * s * 2.2, card.y * (0.15 + rnd() * 0.6), S * (0.008 + rnd() * 0.008), 0, '#f2b632', 0);
    const R = Math.min(card.y * 0.32, g.w * 0.13), sx = g.x + R * 1.3, sy = card.y * 0.52;
    withShadow(ctx, R * 0.3, R * 0.12, 'rgba(120,20,0,0.35)', () => { ctx.beginPath(); ctx.arc(sx, sy, R, 0, TAU); ctx.fillStyle = '#d9232c'; ctx.fill(); });
    ctx.strokeStyle = 'rgba(255,230,160,0.9)'; ctx.lineWidth = R * 0.06; ctx.beginPath(); ctx.arc(sx, sy, R * 0.84, 0, TAU); ctx.stroke();
    emboss(ctx, '2027', sx, sy + R * 0.04, R * 0.6, R * 1.4, { edge: '#5a0505', depth: 0.035 });
    emboss(ctx, userText(o) || 'Tết Sum Vầy', g.W / 2, b.top + b.h * 0.42, b.h * 0.38, g.w * 0.8, { fill: '#e0473f', edge: '#6e1510' });
    emboss(ctx, 'Xuân Đinh Mùi 2027', g.W / 2, b.top + b.h * 0.78, b.h * 0.14, g.w * 0.55, { fill: '#c0821c', edge: '#5a3304', style: 'italic', depth: 0.03 });
  },
});
def('tet27-thoivang', 'Thỏi vàng phát lộc', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.12, 0.11, 0.28, 0.11),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#8f0d14'), rnd = rng('tvbg');
    redBg(ctx, g, S, c);
    const cx = g.W / 2, cy = g.H, R = Math.hypot(g.W, g.H);
    ctx.fillStyle = 'rgba(255,210,110,0.06)'; ctx.beginPath();
    for (let i = 0; i < 40; i += 2) { const a0 = Math.PI + (i / 40) * Math.PI, a1 = Math.PI + ((i + 1) / 40) * Math.PI; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R); ctx.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R); ctx.closePath(); }
    ctx.fill();
    ctx.fillStyle = 'rgba(255,220,130,0.55)'; ctx.beginPath();
    for (let i = 0; i < 120; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.001 + rnd() * 0.0025); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    goldFrameLines(ctx, g, S, 0.02);
    windowCard(ctx, g, S, S * 0.004, '#f3cf6b', 'rgba(0,0,0,0.5)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('thoivang'), by = g.y + g.h;
    const pile = (x, sg) => {
      const s = S * 0.13;
      coin(ctx, x - sg * s * 0.75, by + b.h * 0.62, s * 0.2, 0.3);
      ingot(ctx, x - sg * s * 0.25, by + b.h * 0.3, s * 0.9, sg * 0.12);
      ingot(ctx, x + sg * s * 0.45, by + b.h * 0.38, s * 0.85, -sg * 0.1);
      ingot(ctx, x + sg * s * 0.05, by + b.h * 0.58, s, 0);
      coin(ctx, x + sg * s * 0.8, by + b.h * 0.7, s * 0.22, 1.2);
      coin(ctx, x - sg * s * 0.35, by + b.h * 0.78, s * 0.18, 0.7);
    };
    pile(g.x + S * 0.05, 1); pile(g.x + g.w - S * 0.05, -1);
    for (const [x, y] of [[g.x * 0.5, g.y * 0.6], [g.x + g.w + g.x * 0.5, g.y * 0.55], [g.x * 0.45, g.y + g.h * 0.3], [g.W - g.x * 0.45, g.y + g.h * 0.25]]) coin(ctx, x, y, Math.min(g.x, g.y) * 0.24, rnd() * TAU);
    const mw = Math.max(g.w - S * 0.42, g.w * 0.45);
    emboss(ctx, userText(o) || 'Phát Tài Phát Lộc', g.W / 2, b.top + b.h * 0.4, b.h * 0.32, mw, { edge: '#3d0606' });
    emboss(ctx, 'Xuân Đinh Mùi 2027', g.W / 2, b.top + b.h * 0.76, b.h * 0.14, mw * 0.85, { style: 'italic', weight: '400', edge: '#3d0606', depth: 0.03 });
  },
});
def('tet27-aodai', 'Áo dài đỏ trắng', 'hot', {
  geom: (w, h) => rectGeom(w, h, 0.09, 0.09, 0.3, 0.09),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fbf8f3'), rnd = rng('aodaibg');
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = sc(c, -0.05, 0.6); ctx.beginPath();
    for (let i = 0; i < 200; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.0008 + rnd() * 0.0015); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    const m = S * 0.028; ctx.strokeStyle = '#c4161c'; ctx.lineWidth = S * 0.004; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    windowCard(ctx, g, S, 0, '#fff', 'rgba(60,20,10,0.3)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('aodai');
    const H = b.h * 0.86, ax = g.x + H * 0.3;
    aoDai(ctx, ax, b.top + b.h * 0.07, H, C('#c4161c'));
    flowerBranch(ctx, rnd, S, g.W + S * 0.04, -S * 0.03, Math.PI * 0.72, S * 0.24, MAI, MAI_C, 0, 0.016, 0.4);
    const x0 = ax + H * 0.34, x1 = g.x + g.w, cx = (x0 + x1) / 2;
    emboss(ctx, userText(o) || 'Tết Sum Vầy', cx, b.top + b.h * 0.42, b.h * 0.34, x1 - x0, { fill: '#c4161c', edge: '#5a0508', depth: 0.035 });
    text(ctx, 'XUÂN ĐINH MÙI · 2027', cx, b.top + b.h * 0.72, b.h * 0.085, (x1 - x0) * 0.9, SANS, '#8a7f74', { weight: '600', letter: 0.18 });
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

/* ============================== bộ khung mở rộng: lễ, mùa, retro, cute ============================== */
function starLantern(ctx, x, y, R, rot, col = [230, 40, 40]) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const gl = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.9); gl.addColorStop(0, 'rgba(255,200,90,0.42)'); gl.addColorStop(1, 'rgba(255,200,90,0)');
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0, 0, R * 1.9, 0, TAU); ctx.fill();
  const P = (i, rr) => { const a = -Math.PI / 2 + (i * Math.PI) / 5; return [Math.cos(a) * rr, Math.sin(a) * rr]; };
  // tua giấy ở 2 cánh dưới
  for (const i of [3, 7]) {
    const [px, py] = P(i, R);
    ctx.save(); ctx.translate(px, py);
    const cols = ['#ffd34d', '#ff6a3d', '#7ad3ff'];
    for (let k = 0; k < 3; k++) { ctx.fillStyle = cols[k]; ctx.beginPath(); ctx.moveTo((k - 1) * R * 0.06, 0); ctx.lineTo((k - 1) * R * 0.09 - R * 0.03, R * (0.55 + k * 0.1)); ctx.lineTo((k - 1) * R * 0.09 + R * 0.03, R * (0.55 + k * 0.1)); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }
  ctx.save(); shadow(ctx, R * 0.25, R * 0.1, 'rgba(0,0,0,0.4)');
  ctx.beginPath(); starPath(ctx, 0, 0, R, R * 0.46);
  const g = ctx.createRadialGradient(0, -R * 0.05, R * 0.05, 0, 0, R);
  g.addColorStop(0, '#fff5c0'); g.addColorStop(0.35, sc(col, 0.35)); g.addColorStop(1, sc(col, -0.3));
  ctx.fillStyle = g; ctx.fill(); ctx.restore();
  // mặt vát 3D
  for (let i = 0; i < 10; i++) {
    const [ax, ay] = P(i, i % 2 ? R * 0.46 : R), [bx, by] = P(i + 1, (i + 1) % 2 ? R * 0.46 : R);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ax, ay); ctx.lineTo(bx, by); ctx.closePath();
    ctx.fillStyle = i % 2 ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.13)'; ctx.fill();
  }
  ctx.strokeStyle = '#7b4a1f'; ctx.lineWidth = R * 0.045; ctx.lineJoin = 'round';
  ctx.beginPath(); starPath(ctx, 0, 0, R, R * 0.46); ctx.stroke();
  ctx.lineWidth = R * 0.02; ctx.beginPath();
  for (let i = 0; i < 10; i += 2) { const [ax, ay] = P(i, R); ctx.moveTo(0, 0); ctx.lineTo(ax, ay); } ctx.stroke();
  ctx.restore();
}
function mooncake(ctx, x, y, r, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const scal = (dy) => { ctx.beginPath(); for (let i = 0; i <= 96; i++) { const a = (i / 96) * TAU, k = r * (1 + 0.055 * Math.cos(a * 12)); ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * k, Math.sin(a) * k * 0.62 + dy); } ctx.closePath(); };
  withShadow(ctx, r * 0.3, r * 0.15, 'rgba(50,20,0,0.45)', () => { scal(r * 0.3); ctx.fillStyle = '#7a3e10'; ctx.fill(); });
  for (let k = 5; k >= 1; k--) { scal(r * 0.3 * (k / 6)); ctx.fillStyle = rgb(mix([122, 62, 16], [196, 116, 44], 1 - k / 6)); ctx.fill(); }
  scal(0);
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.25, r * 0.1, 0, 0, r * 1.05); g.addColorStop(0, '#f7c77a'); g.addColorStop(0.6, '#dd9440'); g.addColorStop(1, '#a8601e');
  ctx.fillStyle = g; ctx.fill();
  ctx.save(); ctx.scale(1, 0.62);
  ctx.lineCap = 'round';
  const ring = (rr, lw, col) => { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke(); };
  ring(r * 0.72, r * 0.05, 'rgba(120,60,10,0.55)'); ring(r * 0.7, r * 0.02, 'rgba(255,230,170,0.55)');
  ctx.strokeStyle = 'rgba(120,60,10,0.55)'; ctx.lineWidth = r * 0.045;
  for (let i = 0; i < 4; i++) { ctx.save(); ctx.rotate((i * TAU) / 4 + Math.PI / 4); ctx.beginPath(); ctx.ellipse(0, -r * 0.3, r * 0.12, r * 0.24, 0, 0, TAU); ctx.stroke(); ctx.restore(); }
  ctx.beginPath(); ctx.arc(0, 0, r * 0.1, 0, TAU); ctx.fillStyle = 'rgba(120,60,10,0.55)'; ctx.fill();
  ctx.restore();
  ctx.restore();
}
function teacup(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y);
  withShadow(ctx, s * 0.12, s * 0.06, 'rgba(40,10,0,0.45)', () => { ctx.beginPath(); ctx.ellipse(0, 0, s * 0.62, s * 0.13, 0, 0, TAU); ctx.fillStyle = '#e9eef2'; ctx.fill(); });
  ctx.beginPath(); ctx.ellipse(0, -s * 0.02, s * 0.5, s * 0.09, 0, 0, TAU); ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.beginPath(); ctx.moveTo(-s * 0.4, -s * 0.5); ctx.quadraticCurveTo(-s * 0.4, -s * 0.03, 0, -s * 0.03); ctx.quadraticCurveTo(s * 0.4, -s * 0.03, s * 0.4, -s * 0.5); ctx.closePath();
  const g = ctx.createLinearGradient(-s * 0.4, 0, s * 0.4, 0); g.addColorStop(0, '#c9d3dc'); g.addColorStop(0.35, '#ffffff'); g.addColorStop(1, '#aab6c2');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = '#3a6fb0'; ctx.lineWidth = s * 0.025; ctx.beginPath(); ctx.moveTo(-s * 0.38, -s * 0.38); ctx.quadraticCurveTo(0, -s * 0.33, s * 0.38, -s * 0.38); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(0, -s * 0.5, s * 0.4, s * 0.075, 0, 0, TAU); ctx.fillStyle = '#f4f6f8'; ctx.fill();
  ctx.beginPath(); ctx.ellipse(0, -s * 0.49, s * 0.35, s * 0.058, 0, 0, TAU); ctx.fillStyle = '#b97a2a'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = s * 0.03; ctx.lineCap = 'round';
  for (const dx of [-0.1, 0.1]) { ctx.beginPath(); ctx.moveTo(dx * s, -s * 0.6); ctx.bezierCurveTo(dx * s - s * 0.1, -s * 0.75, dx * s + s * 0.1, -s * 0.85, dx * s, -s * 1.0); ctx.stroke(); }
  ctx.restore();
}
function lotus(ctx, x, y, s, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const petal = (a, len, wid, light) => {
    ctx.save(); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(wid, -len * 0.25, wid * 0.85, -len * 0.75, 0, -len); ctx.bezierCurveTo(-wid * 0.85, -len * 0.75, -wid, -len * 0.25, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, -len); g.addColorStop(0, `rgb(255,${236 + light * 10},${240})`); g.addColorStop(0.55, `rgb(${248},${150 + light * 30},${185 + light * 20})`); g.addColorStop(1, '#d8467e');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(190,50,110,0.35)'; ctx.lineWidth = s * 0.01; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -len * 0.1); ctx.quadraticCurveTo(wid * 0.1, -len * 0.5, 0, -len * 0.92); ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.stroke();
    ctx.restore();
  };
  withShadow(ctx, s * 0.12, s * 0.06, 'rgba(90,20,50,0.35)', () => { ctx.beginPath(); ctx.ellipse(0, -s * 0.25, s * 0.4, s * 0.3, 0, 0, TAU); ctx.fillStyle = 'rgba(240,160,190,0.9)'; ctx.fill(); });
  for (const a of [-1.25, 1.25, -0.75, 0.75]) petal(a, s * 0.62, s * 0.26, 0);
  for (const a of [-0.38, 0.38, 0]) petal(a, s * 0.78, s * 0.24, 0.5);
  for (const a of [-0.95, 0.95]) petal(a, s * 0.48, s * 0.22, 1);
  for (const a of [-0.55, 0.55]) petal(a, s * 0.55, s * 0.2, 1);
  ctx.restore();
}
function lotusLeaf(ctx, x, y, rx, rot = 0) {
  const ry = rx * 0.42;
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  withShadow(ctx, rx * 0.1, rx * 0.05, 'rgba(20,50,20,0.35)', () => {
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, -Math.PI / 2 + 0.12, Math.PI * 1.5 - 0.12); ctx.lineTo(0, 0); ctx.closePath();
    const g = ctx.createRadialGradient(-rx * 0.2, -ry * 0.3, rx * 0.05, 0, 0, rx); g.addColorStop(0, '#9fcf6e'); g.addColorStop(0.6, '#4f9a45'); g.addColorStop(1, '#2c6a33');
    ctx.fillStyle = g; ctx.fill();
  });
  ctx.strokeStyle = 'rgba(220,250,190,0.4)'; ctx.lineWidth = rx * 0.012; ctx.beginPath();
  for (let i = 0; i < 12; i++) { const a = -Math.PI / 2 + 0.3 + (i / 11) * (TAU - 0.6); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * rx * 0.92, Math.sin(a) * ry * 0.92); } ctx.stroke();
  ctx.restore();
}
function tulip(ctx, x, y, s, rot, col) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const gr = (c, k) => { const g = ctx.createLinearGradient(0, -s, 0, s * 0.1); g.addColorStop(0, sc(c, 0.35 + k)); g.addColorStop(0.6, sc(c, k)); g.addColorStop(1, sc(c, -0.35)); return g; };
  for (const sg of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(0, s * 0.05); ctx.bezierCurveTo(sg * s * 0.45, 0, sg * s * 0.5, -s * 0.5, sg * s * 0.3, -s * 0.86); ctx.bezierCurveTo(sg * s * 0.14, -s * 0.62, 0, -s * 0.52, 0, -s * 0.3); ctx.closePath();
    ctx.fillStyle = gr(col, -0.1); ctx.fill();
  }
  ctx.beginPath(); ctx.moveTo(0, s * 0.08); ctx.bezierCurveTo(-s * 0.34, s * 0.02, -s * 0.34, -s * 0.55, 0, -s * 0.82); ctx.bezierCurveTo(s * 0.34, -s * 0.55, s * 0.34, s * 0.02, 0, s * 0.08);
  ctx.fillStyle = gr(col, 0.06); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = s * 0.025; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-s * 0.06, -s * 0.1); ctx.quadraticCurveTo(-s * 0.14, -s * 0.4, -s * 0.04, -s * 0.66); ctx.stroke();
  ctx.restore();
}
function cake(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y);
  withShadow(ctx, s * 0.08, s * 0.04, 'rgba(90,40,60,0.35)', () => { ctx.beginPath(); ctx.ellipse(0, 0, s * 0.62, s * 0.1, 0, 0, TAU); ctx.fillStyle = '#f4f4f6'; ctx.fill(); });
  const tier = (w, h, top, col) => {
    const ry = w * 0.13;
    withShadow(ctx, s * 0.05, s * 0.02, 'rgba(120,50,70,0.25)', () => {
      ctx.beginPath(); ctx.moveTo(-w / 2, top); ctx.lineTo(-w / 2, top + h); ctx.ellipse(0, top + h, w / 2, ry, 0, Math.PI, 0, true); ctx.lineTo(w / 2, top); ctx.closePath();
      const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0); g.addColorStop(0, sc(col, -0.12)); g.addColorStop(0.32, sc(col, 0.3)); g.addColorStop(1, sc(col, -0.28));
      ctx.fillStyle = g; ctx.fill();
    });
    ctx.beginPath(); ctx.ellipse(0, top, w / 2, ry, 0, 0, TAU);
    for (let i = 0; i < 7; i++) { const xx = -w / 2 + (w * (i + 0.5)) / 7, yy = top + ry * Math.sqrt(Math.max(0, 1 - (xx / (w / 2)) ** 2)), L = h * (0.16 + ((i * 5) % 4) * 0.08), dw = w * 0.045; ctx.rect(xx - dw, yy - ry * 0.4, dw * 2, L + ry * 0.4); ctx.moveTo(xx + dw, yy + L); ctx.arc(xx, yy + L, dw, 0, TAU); }
    ctx.fillStyle = '#fffaf4'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(-w * 0.08, top - ry * 0.15, w * 0.3, ry * 0.5, 0, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fill();
  };
  tier(s, s * 0.32, -s * 0.34, [255, 160, 190]);
  tier(s * 0.66, s * 0.24, -s * 0.6, [150, 214, 200]);
  const spr = ['#ff5f8f', '#ffd34d', '#5ec8f2', '#8ad66a'];
  spr.forEach((c, k) => { ctx.fillStyle = c; ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = (i * 1.7 + k) % TAU; ctx.rect(Math.cos(a) * s * 0.26 - s * 0.012, -s * 0.6 + Math.sin(a) * s * 0.04 - s * 0.004, s * 0.024, s * 0.009); } ctx.fill(); });
  for (const [cx, hh] of [[-s * 0.16, 0.2], [0, 0.24], [s * 0.16, 0.2]]) {
    const top = -s * 0.6 - s * hh, w = s * 0.045;
    ctx.fillStyle = '#fff'; ctx.fillRect(cx - w / 2, top, w, s * hh);
    ctx.save(); ctx.beginPath(); ctx.rect(cx - w / 2, top, w, s * hh); ctx.clip();
    ctx.strokeStyle = '#ff6f9c'; ctx.lineWidth = w * 0.45; ctx.beginPath(); for (let k = 0; k < 6; k++) { ctx.moveTo(cx - w, top + k * w * 1.4); ctx.lineTo(cx + w, top + k * w * 1.4 + w); } ctx.stroke(); ctx.restore();
    const fy = top - s * 0.05;
    const gl = ctx.createRadialGradient(cx, fy, 0, cx, fy, s * 0.12); gl.addColorStop(0, 'rgba(255,210,100,0.6)'); gl.addColorStop(1, 'rgba(255,210,100,0)');
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(cx, fy, s * 0.12, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx, fy - s * 0.06); ctx.quadraticCurveTo(cx + s * 0.03, fy, cx, fy + s * 0.03); ctx.quadraticCurveTo(cx - s * 0.03, fy, cx, fy - s * 0.06);
    const fg = ctx.createLinearGradient(0, fy - s * 0.06, 0, fy + s * 0.03); fg.addColorStop(0, '#ffef9a'); fg.addColorStop(1, '#ff8a1e'); ctx.fillStyle = fg; ctx.fill();
  }
  ctx.restore();
}
function ring(ctx, x, y, r, rot, gem) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  withShadow(ctx, r * 0.25, r * 0.12, 'rgba(60,30,0,0.4)', () => { ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.92, 0, 0, TAU); ctx.lineWidth = r * 0.2; ctx.strokeStyle = metalGrad(ctx, -r, r); ctx.stroke(); });
  ctx.beginPath(); ctx.ellipse(0, 0, r * 0.93, r * 0.85, 0, Math.PI * 1.1, Math.PI * 1.6); ctx.lineWidth = r * 0.05; ctx.strokeStyle = 'rgba(255,255,240,0.85)'; ctx.stroke();
  if (gem) {
    const gy = -r * 1.05, gs = r * 0.3;
    ctx.beginPath(); ctx.moveTo(-gs, gy); ctx.lineTo(-gs * 0.55, gy - gs * 0.55); ctx.lineTo(gs * 0.55, gy - gs * 0.55); ctx.lineTo(gs, gy); ctx.lineTo(0, gy + gs * 0.8); ctx.closePath();
    const g = ctx.createLinearGradient(-gs, gy - gs, gs, gy + gs); g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#cfe9ff'); g.addColorStop(1, '#8fb4d8');
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(90,120,160,0.6)'; ctx.lineWidth = r * 0.02; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-gs, gy); ctx.lineTo(gs, gy); ctx.moveTo(-gs * 0.3, gy - gs * 0.55); ctx.lineTo(0, gy + gs * 0.8); ctx.lineTo(gs * 0.3, gy - gs * 0.55); ctx.stroke();
  }
  ctx.restore();
}
const MAPLE_R = [[0, -1], [0.14, -0.68], [0.34, -0.78], [0.3, -0.45], [0.72, -0.56], [0.62, -0.3], [0.94, -0.12], [0.56, 0.06], [0.62, 0.3], [0.3, 0.2], [0.12, 0.42], [0.035, 0.46]];
function mapleLeaf(ctx, x, y, s, rot, col) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.lineJoin = 'round';
  ctx.beginPath();
  MAPLE_R.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](px * s, py * s));
  for (let i = MAPLE_R.length - 1; i > 0; i--) ctx.lineTo(-MAPLE_R[i][0] * s, MAPLE_R[i][1] * s);
  ctx.closePath();
  const g = ctx.createRadialGradient(-s * 0.2, -s * 0.3, s * 0.05, 0, 0, s); g.addColorStop(0, sc(col, 0.35)); g.addColorStop(0.6, rgb(col)); g.addColorStop(1, sc(col, -0.3));
  withShadow(ctx, s * 0.15, s * 0.07, 'rgba(90,40,0,0.35)', () => { ctx.fillStyle = g; ctx.fill(); });
  ctx.strokeStyle = sc(col, -0.35, 0.6); ctx.lineWidth = s * 0.03; ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [px, py] of [[0, -0.9], [0.62, -0.5], [-0.62, -0.5], [0.85, -0.12], [-0.85, -0.12], [0.5, 0.24], [-0.5, 0.24]]) { ctx.moveTo(0, s * 0.42); ctx.lineTo(px * s, py * s); }
  ctx.moveTo(0, s * 0.44); ctx.quadraticCurveTo(s * 0.02, s * 0.7, s * 0.08, s * 0.85);
  ctx.stroke();
  ctx.restore();
}
/** lá cọ (gốc nên đặt ngoài mép ảnh khung). */
function frond(ctx, x, y, ang, len, curl, col) {
  const N = 20, pts = []; let px = x, py = y, a = ang;
  for (let i = 0; i <= N; i++) { pts.push([px, py, a]); px += (Math.cos(a) * len) / N; py += (Math.sin(a) * len) / N; a += curl / N; }
  for (let i = 2; i <= N; i++) {
    const [qx, qy, qa] = pts[i], t = i / N, L = len * (0.1 + 0.3 * Math.sin(t * Math.PI * 0.9 + 0.15)) * (1 - 0.35 * t);
    for (const sd of [-1, 1]) leaf(ctx, qx, qy, L, qa + sd * (0.85 - 0.35 * t), shade(col, ((i * 7 + (sd + 1) * 3) % 5 - 2) * 0.06), { wid: 0.17 });
  }
  ctx.strokeStyle = sc(col, -0.3); ctx.lineCap = 'round';
  for (let i = 1; i <= N; i++) { ctx.lineWidth = len * 0.018 * (1 - (i / N) * 0.8); ctx.beginPath(); ctx.moveTo(pts[i - 1][0], pts[i - 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke(); }
}
function hibiscus(ctx, x, y, r, rot, col = [232, 58, 82]) {
  withShadow(ctx, r * 0.2, r * 0.1, 'rgba(90,0,20,0.35)', () => { ctx.beginPath(); ctx.arc(x, y, r * 0.75, 0, TAU); ctx.fillStyle = rgb(col); ctx.fill(); });
  blossom(ctx, x, y, r, rot, col, [255, 220, 90], { n: 5, round: 0.78, edge: 0.4, stamen: false });
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot + 0.7);
  ctx.strokeStyle = '#f5d14a'; ctx.lineWidth = r * 0.05; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r * 0.75, 0); ctx.stroke();
  ctx.fillStyle = '#ffde59'; ctx.beginPath(); for (let k = 0; k < 5; k++) { const px = r * (0.6 + k * 0.05), py = (k - 2) * r * 0.05; ctx.moveTo(px + r * 0.04, py); ctx.arc(px, py, r * 0.04, 0, TAU); } ctx.fill();
  ctx.restore();
}
/** cành bạch đàn (gốc đặt ngoài khung). */
function euca(ctx, x, y, ang, len, S) {
  const N = 12; let px = x, py = y, a = ang; const pts = [];
  for (let i = 0; i <= N; i++) { pts.push([px, py, a]); px += (Math.cos(a) * len) / N; py += (Math.sin(a) * len) / N; a += 0.03; }
  ctx.strokeStyle = '#7c8b6e'; ctx.lineWidth = S * 0.005; ctx.lineCap = 'round';
  ctx.beginPath(); pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1])); ctx.stroke();
  for (let i = 1; i <= N; i++) {
    const [qx, qy, qa] = pts[i], t = i / N, r = S * (0.03 - 0.014 * t);
    for (const sd of [-1, 1]) {
      if ((i + (sd > 0 ? 1 : 0)) % 2) continue;
      const ex = qx + Math.cos(qa + sd * 1.2) * r * 0.9, ey = qy + Math.sin(qa + sd * 1.2) * r * 0.9;
      ctx.beginPath(); ctx.ellipse(ex, ey, r, r * 0.78, qa, 0, TAU);
      const g = ctx.createLinearGradient(ex - r, ey - r, ex + r, ey + r); g.addColorStop(0, '#b9cbb2'); g.addColorStop(1, '#6f8f79');
      ctx.fillStyle = g; ctx.fill();
    }
  }
}
function knitBand(ctx, x0, y0, w, h, base, motif) {
  ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip();
  ctx.fillStyle = sc(base, -0.25); ctx.fillRect(x0, y0, w, h);
  const st = h / 9, cols = Math.ceil(w / st) + 1;
  const isM = (r, c) => { const m = ((c % 6) + 6) % 6; if (r === 0 || r === 8) return true; if (r === 1 || r === 7) return false; const d = Math.abs(r - 4); return m === d || m === 6 - d || (d === 2 && m === 0); };
  for (const [want, col] of [[false, base], [true, motif]]) {
    ctx.beginPath();
    for (let r = 0; r < 9; r++) for (let c = 0; c < cols; c++) {
      if (isM(r, c) !== want) continue;
      const cx = x0 + c * st + st / 2, cy = y0 + r * st + st / 2;
      ctx.moveTo(cx, cy + st * 0.45); ctx.ellipse(cx - st * 0.22, cy, st * 0.24, st * 0.5, -0.45, Math.PI / 2, Math.PI / 2 + TAU);
      ctx.moveTo(cx, cy + st * 0.45); ctx.ellipse(cx + st * 0.22, cy, st * 0.24, st * 0.5, 0.45, Math.PI / 2, Math.PI / 2 + TAU);
    }
    ctx.fillStyle = rgb(col); ctx.fill();
  }
  const sh = ctx.createLinearGradient(0, y0, 0, y0 + h); sh.addColorStop(0, 'rgba(255,255,255,0.12)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = sh; ctx.fillRect(x0, y0, w, h);
  ctx.restore();
}
function deckleRect(ctx, x, y, w, h, a) {
  const edge = (x0, y0, x1, y1) => {
    const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(4, Math.round(L / (a * 2.2))), nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
    for (let i = 1; i <= n; i++) { const tm = (i - 0.5) / n, t = i / n; ctx.quadraticCurveTo(lerp(x0, x1, tm) - nx * a, lerp(y0, y1, tm) - ny * a, lerp(x0, x1, t), lerp(y0, y1, t)); }
  };
  ctx.moveTo(x, y); edge(x, y, x + w, y); edge(x + w, y, x + w, y + h); edge(x + w, y + h, x, y + h); edge(x, y + h, x, y); ctx.closePath();
}
function clothespin(ctx, x, y, s, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  shadow(ctx, s * 0.1, s * 0.06, 'rgba(0,0,0,0.4)');
  for (const sx of [-0.13, 0.01]) {
    ctx.beginPath(); rrect(ctx, sx * s, -s / 2, s * 0.12, s, s * 0.035);
    const g = ctx.createLinearGradient(sx * s, 0, (sx + 0.12) * s, 0); g.addColorStop(0, '#f1d3a0'); g.addColorStop(0.5, '#dcb27a'); g.addColorStop(1, '#a87a46');
    ctx.fillStyle = g; ctx.fill();
  }
  noShadow(ctx);
  ctx.strokeStyle = 'rgba(120,80,40,0.35)'; ctx.lineWidth = s * 0.008; ctx.beginPath(); ctx.moveTo(-s * 0.07, -s * 0.4); ctx.lineTo(-s * 0.07, s * 0.4); ctx.moveTo(s * 0.07, -s * 0.4); ctx.lineTo(s * 0.07, s * 0.4); ctx.stroke();
  ctx.beginPath(); rrect(ctx, -s * 0.17, -s * 0.1, s * 0.34, s * 0.08, s * 0.03);
  const m = ctx.createLinearGradient(0, -s * 0.1, 0, -s * 0.02); m.addColorStop(0, '#f4f6f8'); m.addColorStop(0.5, '#9aa3ad'); m.addColorStop(1, '#5d656e');
  ctx.fillStyle = m; ctx.fill();
  ctx.restore();
}
function strawberry(ctx, x, y, s, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.beginPath(); ctx.moveTo(0, s * 0.55); ctx.bezierCurveTo(-s * 0.48, s * 0.25, -s * 0.52, -s * 0.36, 0, -s * 0.32); ctx.bezierCurveTo(s * 0.52, -s * 0.36, s * 0.48, s * 0.25, 0, s * 0.55);
  const g = ctx.createRadialGradient(-s * 0.15, -s * 0.12, s * 0.05, 0, 0, s * 0.62); g.addColorStop(0, '#ff9a9a'); g.addColorStop(0.5, '#ec2c45'); g.addColorStop(1, '#a3112a');
  withShadow(ctx, s * 0.15, s * 0.07, 'rgba(120,20,40,0.3)', () => { ctx.fillStyle = g; ctx.fill(); });
  ctx.fillStyle = '#ffe48a'; ctx.beginPath();
  for (let j = 0; j < 4; j++) for (let i = -2; i <= 2; i++) { const px = (i + (j % 2) * 0.5) * s * 0.14, py = -s * 0.15 + j * s * 0.15; if (Math.abs(px) > s * (0.36 - j * 0.06)) continue; ctx.moveTo(px + s * 0.018, py); ctx.ellipse(px, py, s * 0.018, s * 0.028, 0, 0, TAU); }
  ctx.fill();
  for (let k = 0; k < 5; k++) leaf(ctx, 0, -s * 0.33, s * 0.24, -Math.PI / 2 + (k - 2) * 0.55, [70, 160, 70], { wid: 0.4, vein: false });
  ctx.restore();
}
/** sticker viền trắng dày + bóng đổ. kind: heart|star|cloud|bear|flower|smile */
function sticker(ctx, x, y, s, rot, kind, col) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.lineJoin = 'round';
  const path = () => {
    ctx.beginPath();
    if (kind === 'heart') heartPath(ctx, 0, 0, s);
    else if (kind === 'star') starPath(ctx, 0, 0, s * 0.55, s * 0.27);
    else if (kind === 'cloud') { for (const [bx, by, br] of [[-0.25, 0.05, 0.22], [0, -0.1, 0.28], [0.25, 0.03, 0.22], [0, 0.1, 0.22]]) { ctx.moveTo(bx * s + br * s, by * s); ctx.arc(bx * s, by * s, br * s, 0, TAU); } }
    else if (kind === 'bear') { for (const [bx, by, br] of [[-0.3, -0.3, 0.16], [0.3, -0.3, 0.16], [0, 0, 0.42]]) { ctx.moveTo(bx * s + br * s, by * s); ctx.arc(bx * s, by * s, br * s, 0, TAU); } }
    else if (kind === 'flower') { for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; ctx.moveTo(Math.cos(a) * s * 0.26 + s * 0.2, Math.sin(a) * s * 0.26); ctx.arc(Math.cos(a) * s * 0.26, Math.sin(a) * s * 0.26, s * 0.2, 0, TAU); } }
    else ctx.arc(0, 0, s * 0.42, 0, TAU);
  };
  ctx.save(); shadow(ctx, s * 0.12, s * 0.06, 'rgba(60,40,90,0.3)');
  path(); ctx.strokeStyle = '#fff'; ctx.lineWidth = s * 0.16; ctx.stroke(); ctx.fillStyle = '#fff'; ctx.fill('nonzero'); ctx.restore();
  path();
  const g = ctx.createRadialGradient(-s * 0.15, -s * 0.2, s * 0.03, 0, 0, s * 0.55); g.addColorStop(0, sc(col, 0.4)); g.addColorStop(0.6, rgb(col)); g.addColorStop(1, sc(col, -0.18));
  ctx.fillStyle = g; ctx.fill('nonzero');
  const face = (dy, eye = s * 0.035) => {
    ctx.fillStyle = '#3b2b2b';
    for (const sg of [-1, 1]) { ctx.beginPath(); ctx.arc(sg * s * 0.12, dy, eye, 0, TAU); ctx.fill(); }
    ctx.strokeStyle = '#3b2b2b'; ctx.lineWidth = s * 0.025; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, dy + s * 0.03, s * 0.05, 0.2, Math.PI - 0.2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,120,150,0.5)'; for (const sg of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sg * s * 0.21, dy + s * 0.05, s * 0.05, s * 0.03, 0, 0, TAU); ctx.fill(); }
  };
  if (kind === 'bear') {
    ctx.fillStyle = sc(col, 0.45); for (const sg of [-1, 1]) { ctx.beginPath(); ctx.arc(sg * s * 0.3, -s * 0.3, s * 0.08, 0, TAU); ctx.fill(); }
    ctx.beginPath(); ctx.ellipse(0, s * 0.1, s * 0.16, s * 0.12, 0, 0, TAU); ctx.fillStyle = '#fbe9d6'; ctx.fill();
    ctx.fillStyle = '#3b2b2b'; ctx.beginPath(); ctx.ellipse(0, s * 0.05, s * 0.05, s * 0.035, 0, 0, TAU); ctx.fill();
    for (const sg of [-1, 1]) { ctx.beginPath(); ctx.arc(sg * s * 0.15, -s * 0.06, s * 0.04, 0, TAU); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,120,150,0.45)'; for (const sg of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sg * s * 0.26, s * 0.08, s * 0.06, s * 0.035, 0, 0, TAU); ctx.fill(); }
  } else if (kind === 'cloud' || kind === 'smile') face(0);
  else if (kind === 'flower') { ctx.beginPath(); ctx.arc(0, 0, s * 0.17, 0, TAU); ctx.fillStyle = '#ffe07a'; ctx.fill(); face(-s * 0.02, s * 0.025); }
  else { ctx.beginPath(); ctx.ellipse(-s * 0.16, -s * 0.12, s * 0.06, s * 0.1, 0.6, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fill(); }
  ctx.restore();
}
function starfish(ctx, x, y, s, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.lineJoin = 'round';
  ctx.beginPath(); starPath(ctx, 0, 0, s * 0.5, s * 0.22);
  const g = ctx.createRadialGradient(-s * 0.1, -s * 0.1, s * 0.02, 0, 0, s * 0.5); g.addColorStop(0, '#ffc48a'); g.addColorStop(1, '#e8642c');
  withShadow(ctx, s * 0.12, s * 0.06, 'rgba(90,50,0,0.35)', () => { ctx.fillStyle = g; ctx.strokeStyle = g; ctx.lineWidth = s * 0.12; ctx.stroke(); ctx.fill(); });
  ctx.fillStyle = 'rgba(255,240,210,0.85)'; ctx.beginPath();
  for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * TAU) / 5; for (const f of [0.15, 0.27, 0.38]) { const px = Math.cos(a) * s * f, py = Math.sin(a) * s * f; ctx.moveTo(px + s * 0.018, py); ctx.arc(px, py, s * 0.018, 0, TAU); } }
  ctx.fill(); ctx.restore();
}
function shell(ctx, x, y, s, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const n = 7;
  ctx.beginPath(); ctx.moveTo(0, s * 0.3);
  for (let i = 0; i <= n; i++) { const a = Math.PI * (1.12 + (i / n) * 0.76), px = Math.cos(a) * s * 0.5, py = Math.sin(a) * s * 0.5; if (!i) ctx.lineTo(px, py); else { const am = Math.PI * (1.12 + ((i - 0.5) / n) * 0.76); ctx.quadraticCurveTo(Math.cos(am) * s * 0.6, Math.sin(am) * s * 0.6, px, py); } }
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -s * 0.5, 0, s * 0.3); g.addColorStop(0, '#fff1ea'); g.addColorStop(1, '#f2a99a');
  withShadow(ctx, s * 0.12, s * 0.05, 'rgba(90,50,30,0.35)', () => { ctx.fillStyle = g; ctx.fill(); });
  ctx.strokeStyle = 'rgba(200,110,95,0.6)'; ctx.lineWidth = s * 0.025; ctx.beginPath();
  for (let i = 0; i <= n; i++) { const a = Math.PI * (1.12 + (i / n) * 0.76); ctx.moveTo(0, s * 0.28); ctx.lineTo(Math.cos(a) * s * 0.48, Math.sin(a) * s * 0.48); } ctx.stroke();
  ctx.beginPath(); ctx.ellipse(0, s * 0.3, s * 0.14, s * 0.07, 0, 0, TAU); ctx.fillStyle = '#f0b2a2'; ctx.fill();
  ctx.restore();
}

/* ----- Valentine ----- */
def('val-ribbon', 'Valentine ruy băng', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.13, 0.13, 0.26, 0.11, 0.02),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#ffc2d1'), rnd = rng('valrbg');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.5)); gr.addColorStop(1, sc(c, -0.05));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 26; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.02 + rnd() * 0.05); const b = ctx.createRadialGradient(x, y, 0, x, y, r); b.addColorStop(0, 'rgba(255,255,255,0.35)'); b.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = b; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
    for (let i = 0; i < 30; i++) doodle(ctx, 'heart', rnd() * g.W, rnd() * g.H, S * (0.006 + rnd() * 0.008), (rnd() - 0.5) * 0.6, 'rgba(210,40,90,0.22)', S * 0.002);
    windowCard(ctx, g, S, S * 0.016, '#fff', 'rgba(150,20,60,0.35)', g.clip.r);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('valr'), rc = C('#d6123f');
    const rw = S * 0.045, rx = g.x + g.w, ry = g.y;
    const band = (vert) => withShadow(ctx, S * 0.015, S * 0.006, 'rgba(90,0,30,0.35)', () => {
      const lg = vert ? ctx.createLinearGradient(rx - rw / 2, 0, rx + rw / 2, 0) : ctx.createLinearGradient(0, ry - rw / 2, 0, ry + rw / 2);
      lg.addColorStop(0, sc(rc, -0.3)); lg.addColorStop(0.35, sc(rc, 0.35)); lg.addColorStop(0.6, rgb(rc)); lg.addColorStop(1, sc(rc, -0.4));
      ctx.fillStyle = lg;
      if (vert) ctx.fillRect(rx - rw / 2, 0, rw, ry + rw); else ctx.fillRect(rx - rw, ry - rw / 2, g.W - rx + rw, rw);
    });
    band(true); band(false);
    bow(ctx, g.x + g.w, g.y, S * 0.2, rc);
    for (let i = 0; i < 7; i++) {
      const x = g.x + g.w + g.x * (0.25 + rnd() * 0.5), y = g.y + g.h * (0.35 + i * 0.09);
      withShadow(ctx, S * 0.01, S * 0.005, 'rgba(120,0,40,0.3)', () => heartShape(ctx, x, y, S * (0.025 + rnd() * 0.02), i % 2 ? C('#ff5c8a') : C('#e8174a'), (rnd() - 0.5) * 0.6));
    }
    for (let i = 0; i < 5; i++) withShadow(ctx, S * 0.01, S * 0.005, 'rgba(120,0,40,0.3)', () => heartShape(ctx, g.x * (0.3 + rnd() * 0.4), g.y + g.h * (0.1 + i * 0.12), S * (0.02 + rnd() * 0.015), C('#ff7aa0'), (rnd() - 0.5) * 0.6));
    emboss(ctx, userText(o) || 'Happy Valentine', g.W / 2, b.top + b.h * 0.42, b.h * 0.38, g.w * 0.86, { fill: '#fff4f7', edge: '#a3103a', style: 'italic' });
    emboss(ctx, '14 · 02 · 2027', g.W / 2, b.top + b.h * 0.78, b.h * 0.14, g.w * 0.5, { fill: '#c0143f', edge: '#5a0a1e', depth: 0.03 });
  },
});
def('val-letter', 'Thư tình', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.11, 0.12, 0.36, 0.12),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#f7e2dc'), rnd = rng('vlbg');
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 40; i++) doodle(ctx, 'heart', rnd() * g.W, rnd() * g.H, S * (0.006 + rnd() * 0.008), (rnd() - 0.5) * 0.6, 'rgba(200,60,80,0.2)', S * 0.002);
    const E = S * 0.035, ex = g.x - E, ew = g.w + 2 * E, top = g.y + g.h * 0.5, bot = g.H - S * 0.035;
    softCard(ctx, ex, top, ew, bot - top, S * 0.012, '#b8323f', S * 0.03, S * 0.012, 'rgba(90,10,20,0.35)');
    ctx.save(); ctx.beginPath(); ctx.rect(ex + S * 0.01, top + S * 0.01, ew - S * 0.02, bot - top); ctx.clip();
    ctx.fillStyle = '#f6c9cf'; ctx.fillRect(ex, top, ew, bot - top);
    ctx.fillStyle = 'rgba(214,60,80,0.25)'; ctx.beginPath();
    for (let y = top; y < bot; y += S * 0.025) for (let x = ex + ((y / (S * 0.025)) % 2) * S * 0.0125; x < ex + ew; x += S * 0.025) { ctx.moveTo(x + S * 0.003, y); ctx.arc(x, y, S * 0.003, 0, TAU); }
    ctx.fill(); ctx.restore();
    softCard(ctx, g.x - S * 0.01, g.y - S * 0.01, g.w + S * 0.02, g.h + S * 0.02, 0, '#fffdf8', S * 0.02, S * 0.008, 'rgba(60,10,20,0.3)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), E = S * 0.035, ex = g.x - E, ew = g.w + 2 * E, top = g.y + g.h - S * 0.06, bot = g.H - S * 0.035, col = C('#d64550');
    const H2 = bot - top, ax = g.W / 2, ay = top + H2 * 0.42;
    withShadow(ctx, S * 0.025, -S * 0.006, 'rgba(80,0,10,0.35)', () => {
      ctx.beginPath(); rrect(ctx, ex, top, ew, H2, S * 0.012);
      const gr = ctx.createLinearGradient(0, top, 0, bot); gr.addColorStop(0, sc(col, 0.1)); gr.addColorStop(1, sc(col, -0.15)); ctx.fillStyle = gr; ctx.fill();
    });
    for (const sg of [-1, 1]) {
      const sx = sg < 0 ? ex : ex + ew;
      ctx.beginPath(); ctx.moveTo(sx, top + S * 0.004); ctx.lineTo(ax + sg * ew * 0.05, ay + H2 * 0.08); ctx.lineTo(sx, bot); ctx.closePath();
      ctx.fillStyle = sc(col, sg < 0 ? 0.08 : -0.05); ctx.fill();
    }
    withShadow(ctx, S * 0.02, -S * 0.006, 'rgba(80,0,10,0.3)', () => {
      ctx.beginPath(); ctx.moveTo(ex, bot); ctx.lineTo(ax, ay); ctx.lineTo(ex + ew, bot); ctx.closePath();
      const gr = ctx.createLinearGradient(0, ay, 0, bot); gr.addColorStop(0, sc(col, 0.22)); gr.addColorStop(1, sc(col, 0.02)); ctx.fillStyle = gr; ctx.fill();
    });
    const R = Math.min(H2 * 0.13, S * 0.05);
    withShadow(ctx, R * 0.3, R * 0.15, 'rgba(60,0,0,0.45)', () => {
      ctx.beginPath(); for (let i = 0; i <= 40; i++) { const a = (i / 40) * TAU, rr = R * (1 + 0.06 * Math.sin(a * 7)); ctx[i ? 'lineTo' : 'moveTo'](ax + Math.cos(a) * rr, ay + Math.sin(a) * rr); }
      const sg = ctx.createRadialGradient(ax - R * 0.3, ay - R * 0.3, R * 0.1, ax, ay, R); sg.addColorStop(0, '#d93a48'); sg.addColorStop(1, '#7a0c18'); ctx.fillStyle = sg; ctx.fill();
    });
    heartShape(ctx, ax, ay, R * 1.0, C('#a3111f'), 0, true);
    emboss(ctx, userText(o) || 'Gửi người thương', g.W / 2, ay + H2 * 0.34, H2 * 0.15, ew * 0.6, { fill: '#fff6f6', edge: '#6e101c', style: 'italic', depth: 0.035 });
    const rnd = rng('vltop');
    for (let i = 0; i < 3; i++) withShadow(ctx, S * 0.01, S * 0.005, 'rgba(120,0,40,0.3)', () => heartShape(ctx, g.W / 2 + (i - 1) * S * 0.05, g.y * 0.5 + (i === 1 ? -S * 0.008 : 0), S * (i === 1 ? 0.04 : 0.028), C(i === 1 ? '#e0294f' : '#ff7a9c'), (rnd() - 0.5) * 0.3));
  },
});

/* ----- Phụ nữ 8/3 & 20/10 ----- */
def('women-83', 'Mừng 8/3', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.1, 0.1, 0.27, 0.1, 0.025),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#efe0f7'), rnd = rng('w83bg');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.4)); gr.addColorStop(1, rgb(mix(c, [255, 214, 228], 0.6)));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 40; i++) doodle(ctx, 'flower', rnd() * g.W, rnd() * g.H, S * (0.007 + rnd() * 0.007), rnd(), 'rgba(170,90,170,0.18)', S * 0.0018);
    windowCard(ctx, g, S, S * 0.014, '#fff', 'rgba(90,40,110,0.3)', g.clip.r);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g);
    const mx = g.x + S * 0.1, my = g.H - b.h * 0.42, mw = S * 0.2;
    const fl = [[-0.07, -0.2, -0.35, '#e8334f'], [0.06, -0.24, 0.25, '#ff6f9c'], [-0.11, -0.08, -0.7, '#b46fd6'], [0.11, -0.1, 0.6, '#ffc84a'], [0, -0.13, 0.05, '#ffd0dc']];
    for (const [dx, dy, a] of fl) {
      const fx = mx + dx * S + Math.sin(a) * S * 0.04, fy = my + dy * S;
      ctx.strokeStyle = '#4f8f3a'; ctx.lineWidth = S * 0.007; ctx.beginPath(); ctx.moveTo(fx, fy); ctx.quadraticCurveTo(mx + dx * S * 0.4, my - S * 0.05, mx + dx * S * 0.2, my + S * 0.02); ctx.stroke();
    }
    for (const a of [-0.9, 0.85, -0.4]) leaf(ctx, mx, my - S * 0.01, S * 0.16, -Math.PI / 2 + a, [86, 150, 70], { wid: 0.3 });
    for (const [dx, dy, a, c] of fl) withShadow(ctx, S * 0.012, S * 0.006, 'rgba(80,20,60,0.3)', () => tulip(ctx, mx + dx * S + Math.sin(a) * S * 0.04, my + dy * S, S * 0.075, a * 0.5, C(c)));
    withShadow(ctx, S * 0.02, S * 0.008, 'rgba(60,30,10,0.35)', () => {
      ctx.beginPath(); ctx.moveTo(mx - mw * 0.62, my - S * 0.04); ctx.lineTo(mx + mw * 0.6, my - S * 0.02); ctx.lineTo(mx + S * 0.02, g.H + S * 0.1); ctx.closePath();
      const kg = ctx.createLinearGradient(mx - mw / 2, 0, mx + mw / 2, 0); kg.addColorStop(0, '#c99a6a'); kg.addColorStop(0.45, '#ecd1aa'); kg.addColorStop(1, '#b58353');
      ctx.fillStyle = kg; ctx.fill();
    });
    ctx.beginPath(); ctx.moveTo(mx - mw * 0.62, my - S * 0.04); ctx.lineTo(mx - mw * 0.1, my + S * 0.02); ctx.lineTo(mx + S * 0.02, g.H + S * 0.1); ctx.closePath(); ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fill();
    bow(ctx, mx + S * 0.012, my + S * 0.08, S * 0.11, C('#ff6f9c'));
    const x0 = mx + mw * 0.7, x1 = g.x + g.w, cx = (x0 + x1) / 2;
    emboss(ctx, userText(o) || 'Chúc Mừng 8/3', cx, b.top + b.h * 0.42, b.h * 0.34, x1 - x0, { fill: '#c2185b', edge: '#5a0a2a' });
    emboss(ctx, 'Ngày Quốc tế Phụ nữ', cx, b.top + b.h * 0.76, b.h * 0.14, (x1 - x0) * 0.9, { fill: '#8a4b78', edge: '#3a1530', style: 'italic', depth: 0.03 });
  },
});
def('women-2010', 'Mừng 20/10', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.1, 0.1, 0.28, 0.1),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fbf3e6');
    const gr = ctx.createRadialGradient(g.W / 2, g.H * 0.4, S * 0.1, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.75); gr.addColorStop(0, sc(c, 0.5)); gr.addColorStop(1, sc(c, -0.06));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    cloudField(ctx, g, S, S * 0.13, 'rgba(200,150,70,0.16)', S * 0.003);
    goldFrameLines(ctx, g, S, 0.022);
    windowCard(ctx, g, S, S * 0.006, '#fff', 'rgba(90,60,20,0.35)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g);
    lotusLeaf(ctx, g.x - S * 0.02, g.H - S * 0.035, S * 0.16, 0.12);
    lotusLeaf(ctx, g.x + g.w + S * 0.03, g.H - S * 0.03, S * 0.14, -0.1);
    lotus(ctx, g.x + S * 0.05, g.H - S * 0.07, S * 0.16, -0.12);
    lotus(ctx, g.x + g.w - S * 0.03, g.H - S * 0.06, S * 0.12, 0.15);
    const mw = Math.max(g.w - S * 0.38, g.w * 0.5);
    emboss(ctx, userText(o) || 'Chúc Mừng 20/10', g.W / 2, b.top + b.h * 0.4, b.h * 0.34, mw, { edge: '#5e3a02' });
    emboss(ctx, 'Ngày Phụ nữ Việt Nam', g.W / 2, b.top + b.h * 0.74, b.h * 0.14, mw * 0.9, { fill: '#b0466a', edge: '#4f1428', style: 'italic', depth: 0.03 });
  },
});

/* ----- Trung thu ----- */
def('tt-ongsao', 'Đèn ông sao', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.22, 0.1, 0.26, 0.1, 0.02),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#16205a'), rnd = rng('ttosbg');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, -0.4)); gr.addColorStop(0.6, rgb(c)); gr.addColorStop(1, '#3a2350');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(255,250,220,0.8)'; ctx.beginPath();
    for (let i = 0; i < 90; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.001 + rnd() * 0.002); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    const mr = g.y * 0.36, mx = g.W - g.x - mr * 1.3, my = g.y * 0.5;
    const halo = ctx.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 2.6); halo.addColorStop(0, 'rgba(255,236,170,0.45)'); halo.addColorStop(1, 'rgba(255,236,170,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(mx, my, mr * 2.6, 0, TAU); ctx.fill();
    const mg = ctx.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, mr * 0.1, mx, my, mr); mg.addColorStop(0, '#fffbe6'); mg.addColorStop(1, '#f3d27a');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(200,160,80,0.25)'; for (const [dx, dy, rr] of [[-0.3, 0.1, 0.18], [0.25, -0.2, 0.12], [0.15, 0.35, 0.1]]) { ctx.beginPath(); ctx.arc(mx + dx * mr, my + dy * mr, rr * mr, 0, TAU); ctx.fill(); }
    ctx.save(); shadow(ctx, S * 0.04, 0, 'rgba(255,210,120,0.5)');
    const e = S * 0.008; ctx.beginPath(); rrect(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.clip.r + e); ctx.fillStyle = '#ffe6a8'; ctx.fill(); ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g);
    const hang = (x, y, R, rot, col) => {
      ctx.strokeStyle = 'rgba(240,220,170,0.75)'; ctx.lineWidth = S * 0.0025; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + Math.sin(rot) * R, y - Math.cos(rot) * R); ctx.stroke();
      starLantern(ctx, x, y, R, rot, col);
    };
    const R = Math.min(g.y * 0.36, S * 0.11);
    hang(g.x + R * 0.9, g.y * 0.55, R, 0.12, [230, 40, 40]);
    hang(g.x + R * 3.2, g.y * 0.42, R * 0.72, -0.1, [250, 180, 30]);
    hang(g.W - g.x * 0.5, g.y + g.h * 0.3, Math.min(g.x * 0.36, R * 0.8), 0.15, [236, 80, 150]);
    emboss(ctx, userText(o) || 'Trung Thu Đoàn Viên', g.W / 2, b.top + b.h * 0.42, b.h * 0.34, g.w * 0.86, { edge: '#2a1600', glow: 'rgba(255,200,100,0.45)' });
    emboss(ctx, 'Rằm tháng Tám', g.W / 2, b.top + b.h * 0.76, b.h * 0.14, g.w * 0.5, { fill: '#fdf0cf', edge: '#2a1a40', style: 'italic', weight: '400', depth: 0.03 });
  },
});
def('tt-banh', 'Bánh trung thu', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.12, 0.1, 0.3, 0.1, 0.02),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#8a3414');
    const gr = ctx.createRadialGradient(g.W / 2, g.H * 0.4, S * 0.1, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.8); gr.addColorStop(0, sc(c, 0.25)); gr.addColorStop(1, sc(c, -0.45));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    cloudField(ctx, g, S, S * 0.12, 'rgba(255,214,140,0.12)', S * 0.003);
    const mx = g.x + g.w, my = g.y, mr = S * 0.2;
    const halo = ctx.createRadialGradient(mx, my, mr * 0.9, mx, my, mr * 1.8); halo.addColorStop(0, 'rgba(255,226,150,0.4)'); halo.addColorStop(1, 'rgba(255,226,150,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(mx, my, mr * 1.8, 0, TAU); ctx.fill();
    const mg = ctx.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, mr * 0.1, mx, my, mr); mg.addColorStop(0, '#fff6d8'); mg.addColorStop(1, '#f0c86a');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fill();
    const m = S * 0.022; ctx.strokeStyle = 'rgba(243,207,107,0.7)'; ctx.lineWidth = S * 0.004; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    windowCard(ctx, g, S, S * 0.012, '#fbefd6', 'rgba(30,10,0,0.5)', g.clip.r);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), by = g.y + g.h;
    const r = Math.min(S * 0.1, b.h * 0.34);
    mooncake(ctx, g.x + g.w - r * 0.7, by + b.h * 0.42, r, 0);
    mooncake(ctx, g.x + g.w - r * 2.0, by + b.h * 0.66, r * 0.85, 0);
    teacup(ctx, g.x + r * 0.6, by + b.h * 0.72, r * 1.05);
    const x0 = g.x + r * 1.9, x1 = g.x + g.w - r * 2.9, mw = Math.max(x1 - x0, g.w * 0.4);
    emboss(ctx, userText(o) || 'Tết Trung Thu', g.W / 2, b.top + b.h * 0.36, b.h * 0.32, mw, { edge: '#3a1200' });
    emboss(ctx, 'Trăng tròn · Đoàn viên', g.W / 2, b.top + b.h * 0.68, b.h * 0.13, mw, { fill: '#ffe7bf', edge: '#3a1200', style: 'italic', weight: '400', depth: 0.03 });
  },
});

/* ----- Sinh nhật ----- */
def('bday-cake', 'Bánh kem sinh nhật', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.16, 0.1, 0.28, 0.1, 0.03),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#dcf4ee'), rnd = rng('bdcbg');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, 0.3)); gr.addColorStop(1, '#ffe1ea');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    confetti(ctx, rnd, 0, 0, g.W, g.H, 70, ['#ff8fb1', '#ffd34d', '#7fd3f4', '#9be08a', '#c9a7f5'].map(C), S * 0.016, { x: g.x - S * 0.03, y: g.y - S * 0.03, w: g.w + S * 0.06, h: g.h + S * 0.06 });
    windowCard(ctx, g, S, S * 0.016, '#fff', 'rgba(60,90,90,0.3)', g.clip.r);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g);
    const y0 = S * 0.025, sag = S * 0.04;
    ctx.strokeStyle = 'rgba(120,100,110,0.8)'; ctx.lineWidth = S * 0.0025;
    ctx.beginPath(); ctx.moveTo(-S * 0.01, y0); ctx.quadraticCurveTo(g.W / 2, y0 + 2 * sag, g.W + S * 0.01, y0); ctx.stroke();
    const n = Math.max(6, Math.round(g.W / (S * 0.09))), cols = ['#ff7aa2', '#ffcf3f', '#5ec8f2', '#8ad66a', '#b98cf2'].map(C);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = t * g.W, y = y0 + 4 * sag * t * (1 - t), L = S * (i % 2 ? 0.035 : 0.06), r = S * 0.024;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + L); ctx.stroke();
      withShadow(ctx, S * 0.01, S * 0.006, 'rgba(0,0,0,0.25)', () => { ctx.beginPath(); starPath(ctx, x, y + L + r * 0.9, r, r * 0.45, 5, -Math.PI / 2 + (i % 3 - 1) * 0.2); const sg = ctx.createRadialGradient(x - r * 0.3, y + L + r * 0.5, r * 0.1, x, y + L + r, r); sg.addColorStop(0, sc(cols[i % 5], 0.5)); sg.addColorStop(1, rgb(cols[i % 5])); ctx.fillStyle = sg; ctx.fill(); });
    }
    const cs = Math.min(S * 0.22, b.h * 0.8);
    cake(ctx, g.x + cs * 0.55, g.H - b.h * 0.1, cs);
    const x0 = g.x + cs * 1.15, x1 = g.x + g.w, cx = (x0 + x1) / 2;
    emboss(ctx, userText(o) || 'Happy Birthday', cx, b.top + b.h * 0.42, b.h * 0.36, x1 - x0, { fill: '#ff5f8f', edge: '#7a1838', style: 'italic' });
    emboss(ctx, 'Chúc mừng sinh nhật', cx, b.top + b.h * 0.76, b.h * 0.14, (x1 - x0) * 0.85, { fill: '#2f9d84', edge: '#123f35', depth: 0.03 });
  },
});
def('bday-gold', 'Sinh nhật vàng đen', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.2, 0.11, 0.27, 0.11),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#1c1c1e'), rnd = rng('bdgbg');
    const gr = ctx.createRadialGradient(g.W / 2, g.H * 0.45, S * 0.1, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.75); gr.addColorStop(0, sc(c, 0.12)); gr.addColorStop(1, sc(c, -0.6));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 70; i++) {
      const x = rnd() * g.W, y = rnd() * g.H;
      if (x > g.x - S * 0.02 && x < g.x + g.w + S * 0.02 && y > g.y - S * 0.02 && y < g.y + g.h + S * 0.02) continue;
      const z = S * (0.006 + rnd() * 0.01);
      ctx.save(); ctx.translate(x, y); ctx.rotate(rnd() * TAU); ctx.fillStyle = metalGrad(ctx, -z, z);
      ctx.beginPath(); if (rnd() < 0.5) ctx.rect(-z, -z * 0.4, 2 * z, z * 0.8); else ctx.arc(0, 0, z * 0.6, 0, TAU); ctx.fill(); ctx.restore();
    }
    goldFrameLines(ctx, g, S, 0.022);
    ctx.strokeStyle = 'rgba(230,200,140,0.7)'; ctx.lineWidth = S * 0.0025;
    const bl = this.balloons(g, S);
    for (const [x, y, r] of bl) { ctx.beginPath(); ctx.moveTo(x, y + r * 1.2); ctx.bezierCurveTo(x + r * 0.4, y + r * 2, x - r * 0.4, y + r * 2.8, g.x + g.w / 2 + (x - g.W / 2) * 0.3, g.y + g.h * 0.3); ctx.stroke(); }
    windowCard(ctx, g, S, S * 0.006, '#d9b25a', 'rgba(0,0,0,0.6)');
  },
  balloons(g, S) {
    const r = Math.min(g.y * 0.34, S * 0.075), out = [];
    for (const sg of [-1, 1]) {
      const cx = sg < 0 ? g.x + r * 0.6 : g.x + g.w - r * 0.6;
      out.push([cx, g.y * 0.45, r], [cx + sg * r * 1.55, g.y * 0.6, r * 0.85], [cx - sg * r * 1.3, g.y * 0.72, r * 0.75]);
    }
    return out;
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('bdg');
    const cols = [[214, 170, 70], [40, 40, 44], [236, 214, 170]];
    this.balloons(g, S).forEach(([x, y, r], i) => withShadow(ctx, r * 0.3, r * 0.15, 'rgba(0,0,0,0.5)', () => balloon(ctx, x, y, r, cols[i % 3], 0)));
    emboss(ctx, userText(o) || 'Happy Birthday', g.W / 2, b.top + b.h * 0.42, b.h * 0.38, g.w * 0.86, { edge: '#2a1a00', style: 'italic' });
    text(ctx, 'CHEERS TO YOU', g.W / 2, b.top + b.h * 0.78, b.h * 0.09, g.w * 0.6, SANS, '#d9b25a', { weight: '600', letter: 0.3 });
    for (let i = 0; i < 6; i++) doodle(ctx, 'spark', g.W / 2 + (rnd() - 0.5) * g.w * 0.9, b.top + b.h * (0.1 + rnd() * 0.8), S * (0.006 + rnd() * 0.008), 0, 'rgba(255,230,160,0.9)', 0);
  },
});

/* ----- Cưới ----- */
def('wed-floral', 'Hoa cưới trắng', 'event', {
  geom: (w, h) => rectGeom(w, h, 0.12, 0.1, 0.26, 0.1),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#f2efe7');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.4)); gr.addColorStop(1, rgb(mix(c, [214, 224, 206], 0.5)));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    const m = S * 0.03; ctx.strokeStyle = metalGrad(ctx, 0, g.H); ctx.lineWidth = S * 0.003; ctx.strokeRect(m, m, g.W - 2 * m, g.H - 2 * m);
    windowCard(ctx, g, S, S * 0.012, '#fff', 'rgba(60,70,50,0.28)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('wedf');
    const corner = (x, y, sg) => {
      euca(ctx, x - sg * S * 0.12, y + sg * S * 0.02, sg > 0 ? 0.15 : Math.PI + 0.15, S * 0.34, S);
      euca(ctx, x + sg * S * 0.02, y - sg * S * 0.12, sg > 0 ? 1.35 : Math.PI + 1.35, S * 0.3, S);
      euca(ctx, x - sg * S * 0.1, y - sg * S * 0.08, sg > 0 ? 0.75 : Math.PI + 0.75, S * 0.28, S);
      const roses = [[0.0, 0.0, 0.058, [250, 244, 236]], [0.07, -0.035, 0.04, [242, 208, 200]], [-0.035, 0.07, 0.042, [252, 248, 240]]];
      for (const [dx, dy, r, col] of roses) {
        const rx = x + sg * (dx + 0.06) * S, ry = y + sg * (dy + 0.06) * S;
        withShadow(ctx, S * r * 0.5, S * r * 0.2, 'rgba(60,50,30,0.35)', () => { ctx.beginPath(); ctx.arc(rx, ry, S * r * 0.92, 0, TAU); ctx.fillStyle = rgb(col); ctx.fill(); });
        rose(ctx, rx, ry, S * r, col, rnd() * TAU);
      }
      ctx.fillStyle = '#ffffff'; ctx.beginPath();
      for (let i = 0; i < 18; i++) { const px = x + sg * (0.13 + rnd() * 0.06) * S * (rnd() < 0.5 ? 1 : 0.3), py = y + sg * (0.02 + rnd() * 0.12) * S, r = S * 0.005; ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, TAU); }
      ctx.fill();
    };
    corner(g.x - S * 0.06, g.y - S * 0.06, 1);
    corner(g.x + g.w + S * 0.06, g.y + g.h + S * 0.06, -1);
    emboss(ctx, userText(o) || 'Hạnh Phúc Trăm Năm', g.W / 2, b.top + b.h * 0.4, b.h * 0.32, g.w * 0.7, { edge: '#4f3c0c', style: 'italic' });
    emboss(ctx, 'Just Married', g.W / 2, b.top + b.h * 0.74, b.h * 0.14, g.w * 0.5, { fill: '#7d8b70', edge: '#2f3a26', style: 'italic', weight: '400', depth: 0.03 });
  },
});
function archR(ctx, x, y, w, h, r) {
  ctx.moveTo(x, y + h); ctx.lineTo(x, y + r); ctx.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5); ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, Math.PI * 1.5, TAU); ctx.lineTo(x + w, y + h); ctx.closePath();
}
def('wed-arch', 'Vòm cưới', 'event', {
  geom(w, h) {
    const g = rectGeom(w, h, 0.12, 0.12, 0.3, 0.12), r = Math.min(w / 2, h * 0.5), x = g.x, y = g.y;
    g.clip = (ctx) => archR(ctx, x, y, w, h, r); g.archR = r;
    return g;
  },
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#f6e3df'), rnd = rng('warchbg');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, 0.45)); gr.addColorStop(1, rgb(c));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 16; i++) leaf(ctx, rnd() * g.W, rnd() * g.H, S * (0.03 + rnd() * 0.03), rnd() * TAU, [214, 180, 170], { wid: 0.35, vein: false });
    ctx.fillStyle = sc(c, 0.3, 0.5); ctx.fillRect(0, 0, g.W, g.H);
    const e = S * 0.016;
    ctx.save(); shadow(ctx, S * 0.035, S * 0.014, 'rgba(110,50,50,0.3)');
    ctx.beginPath(); archR(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.archR + e); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('warch'), e = S * 0.03;
    ctx.strokeStyle = metalGrad(ctx, g.y - e, g.y + g.h); ctx.lineWidth = S * 0.005;
    withShadow(ctx, S * 0.01, S * 0.004, 'rgba(90,50,0,0.35)', () => { ctx.beginPath(); archR(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + e * 1.6, g.archR + e); ctx.stroke(); });
    ctx.lineWidth = S * 0.002; ctx.beginPath(); archR(ctx, g.x - e * 1.4, g.y - e * 1.4, g.w + 2.8 * e, g.h + e * 2.2, g.archR + e * 1.4); ctx.stroke();
    for (const sg of [-1, 1]) {
      const cx = sg < 0 ? g.x + g.archR * 0.3 - e * 0.7 : g.x + g.w - g.archR * 0.3 + e * 0.7, cy = g.y + g.archR * 0.3 - e * 0.7;
      for (let k = 0; k < 5; k++) leaf(ctx, cx, cy, S * 0.07, -Math.PI / 2 + sg * (0.3 + k * 0.4) + (sg < 0 ? 0 : 0), [132, 160, 120], { wid: 0.35 });
      for (const [dx, dy, r, col] of [[0, 0, 0.035, [250, 238, 230]], [sg * 0.04, 0.03, 0.026, [240, 196, 190]], [-sg * 0.02, -0.04, 0.022, [248, 226, 220]]]) {
        withShadow(ctx, S * r * 0.5, S * r * 0.2, 'rgba(90,50,40,0.3)', () => { ctx.beginPath(); ctx.arc(cx + dx * S, cy + dy * S, S * r * 0.9, 0, TAU); ctx.fillStyle = rgb(col); ctx.fill(); });
        rose(ctx, cx + dx * S, cy + dy * S, S * r, col, rnd() * TAU);
      }
    }
    const rr = b.h * 0.1, ry = b.top + b.h * 0.24;
    ring(ctx, g.W / 2 - rr * 0.55, ry + rr * 0.1, rr, -0.2, false);
    ring(ctx, g.W / 2 + rr * 0.55, ry, rr, 0.2, true);
    emboss(ctx, userText(o) || 'Mr & Mrs', g.W / 2, b.top + b.h * 0.58, b.h * 0.28, g.w * 0.7, { fill: '#b98232', edge: '#3d2604', style: 'italic' });
    emboss(ctx, 'Trăm Năm Hạnh Phúc', g.W / 2, b.top + b.h * 0.84, b.h * 0.12, g.w * 0.6, { fill: '#a2566a', edge: '#3d1522', style: 'italic', weight: '400', depth: 0.03 });
  },
});

/* ----- Mùa ----- */
def('sum-beach', 'Biển mùa hè', 'nature', {
  geom: (w, h) => rectGeom(w, h, 0.12, 0.09, 0.3, 0.09, 0.02),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#79cff5');
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, -0.05)); gr.addColorStop(0.7, sc(c, 0.6)); gr.addColorStop(1, sc(c, 0.7));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    const sx = g.W - S * 0.09, sy = S * 0.07, sr = S * 0.065;
    const halo = ctx.createRadialGradient(sx, sy, sr * 0.8, sx, sy, sr * 2.6); halo.addColorStop(0, 'rgba(255,245,190,0.7)'); halo.addColorStop(1, 'rgba(255,245,190,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(sx, sy, sr * 2.6, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff2a8'; ctx.beginPath(); ctx.arc(sx, sy, sr, 0, TAU); ctx.fill();
    cloud(ctx, S * 0.12, S * 0.09, S * 0.1, [255, 255, 255], [200, 230, 245]);
    ctx.strokeStyle = 'rgba(40,60,80,0.6)'; ctx.lineWidth = S * 0.003; ctx.lineCap = 'round';
    for (const [x, y, s] of [[g.W * 0.42, S * 0.05, 0.018], [g.W * 0.5, S * 0.08, 0.013], [g.W * 0.58, S * 0.045, 0.011]]) { ctx.beginPath(); ctx.moveTo(x - s * S, y); ctx.quadraticCurveTo(x - s * S * 0.5, y - s * S * 0.6, x, y); ctx.quadraticCurveTo(x + s * S * 0.5, y - s * S * 0.6, x + s * S, y); ctx.stroke(); }
    windowCard(ctx, g, S, S * 0.014, '#fff', 'rgba(20,70,110,0.3)', g.clip.r);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('beach');
    const wave = (y, amp, per, col0, col1, foam) => {
      ctx.beginPath(); ctx.moveTo(0, g.H); ctx.lineTo(0, y);
      for (let x = 0; x <= g.W + per; x += per / 2) ctx.quadraticCurveTo(x + per / 4, y + ((x / (per / 2)) % 2 ? amp : -amp), x + per / 2, y);
      ctx.lineTo(g.W, g.H); ctx.closePath();
      const gr = ctx.createLinearGradient(0, y - amp, 0, g.H); gr.addColorStop(0, col0); gr.addColorStop(1, col1);
      withShadow(ctx, S * 0.015, -S * 0.004, 'rgba(0,40,70,0.25)', () => { ctx.fillStyle = gr; ctx.fill(); });
      if (foam) { ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = S * 0.004; ctx.beginPath(); ctx.moveTo(0, y); for (let x = 0; x <= g.W + per; x += per / 2) ctx.quadraticCurveTo(x + per / 4, y + ((x / (per / 2)) % 2 ? amp : -amp), x + per / 2, y); ctx.stroke(); }
    };
    wave(b.top - S * 0.004, S * 0.01, S * 0.16, '#5fd0e0', '#1f8fb8', true);
    wave(b.top + b.h * 0.6, S * 0.008, S * 0.12, 'rgba(120,225,235,0.95)', '#36a7c9', true);
    const sy = b.top + b.h * 0.78;
    ctx.beginPath(); ctx.moveTo(0, g.H); ctx.lineTo(0, sy);
    for (let x = 0; x <= g.W; x += S * 0.1) ctx.quadraticCurveTo(x + S * 0.05, sy + ((x / (S * 0.1)) % 2 ? S * 0.008 : -S * 0.006), x + S * 0.1, sy);
    ctx.lineTo(g.W, g.H); ctx.closePath();
    const sg = ctx.createLinearGradient(0, sy, 0, g.H); sg.addColorStop(0, '#f8e5be'); sg.addColorStop(1, '#e6c48c'); ctx.fillStyle = sg; ctx.fill();
    ctx.fillStyle = 'rgba(170,130,80,0.35)'; ctx.beginPath();
    for (let i = 0; i < 60; i++) { const x = rnd() * g.W, y = sy + rnd() * (g.H - sy), r = S * 0.0018; ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    const it = Math.min(S * 0.07, b.h * 0.3);
    starfish(ctx, g.x + it * 0.5, g.H - (g.H - sy) * 0.45, it, 0.3);
    shell(ctx, g.x + g.w - it * 0.4, g.H - (g.H - sy) * 0.5, it * 0.8, -0.3);
    shell(ctx, g.x + g.w - it * 1.2, g.H - (g.H - sy) * 0.35, it * 0.55, 0.4);
    emboss(ctx, userText(o) || 'Hello Summer', g.W / 2, b.top + b.h * 0.3, b.h * 0.3, g.w * 0.8, { fill: '#ffffff', edge: '#0b5f86', style: 'italic' });
    emboss(ctx, 'Mùa hè rực rỡ', g.W / 2, b.top + b.h * 0.56, b.h * 0.12, g.w * 0.5, { fill: '#fff6d6', edge: '#0b4f70', style: 'italic', weight: '400', depth: 0.03 });
  },
});
def('sum-tropic', 'Lá nhiệt đới', 'nature', {
  geom: (w, h) => rectGeom(w, h, 0.12, 0.11, 0.26, 0.11, 0.02),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#fff1dd'), rnd = rng('tropbg');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.4)); gr.addColorStop(1, rgb(mix(c, [255, 206, 170], 0.5)));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(240,140,90,0.14)'; ctx.beginPath();
    for (let i = 0; i < 60; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.004 + rnd() * 0.006); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    windowCard(ctx, g, S, S * 0.014, '#fff', 'rgba(110,60,20,0.3)', g.clip.r);
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g);
    const G1 = C('#2e8b57'), G2 = C('#3f9e4a'), G3 = C('#1f6e45');
    withShadow(ctx, S * 0.02, S * 0.01, 'rgba(0,40,20,0.3)', () => {
      frond(ctx, g.W + S * 0.03, -S * 0.04, Math.PI * 0.8, S * 0.42, -0.5, G1);
      frond(ctx, g.W + S * 0.05, S * 0.12, Math.PI * 0.95, S * 0.32, -0.4, G2);
      frond(ctx, g.W - S * 0.12, -S * 0.05, Math.PI * 0.6, S * 0.3, 0.4, G3);
      frond(ctx, -S * 0.04, g.y + g.h + S * 0.04, -Math.PI * 0.4, S * 0.38, 0.4, G2);
      frond(ctx, -S * 0.05, g.y + g.h * 0.75, -Math.PI * 0.18, S * 0.28, -0.4, G1);
    });
    hibiscus(ctx, g.x + g.w - S * 0.02, g.y + S * 0.03, S * 0.055, 0.3);
    hibiscus(ctx, g.x + g.w - S * 0.1, g.y - S * 0.02, S * 0.04, 1.3, [255, 128, 90]);
    hibiscus(ctx, g.x + S * 0.02, g.y + g.h - S * 0.02, S * 0.05, -0.4, [255, 170, 60]);
    emboss(ctx, userText(o) || 'Hello Summer', g.W / 2, b.top + b.h * 0.42, b.h * 0.36, g.w * 0.7, { fill: '#1f7a4c', edge: '#0b3320', style: 'italic' });
    emboss(ctx, 'Mùa hè rực rỡ', g.W / 2, b.top + b.h * 0.76, b.h * 0.14, g.w * 0.5, { fill: '#e8693a', edge: '#5a2008', style: 'italic', weight: '400', depth: 0.03 });
  },
});
def('autumn', 'Lá vàng mùa thu', 'nature', {
  geom: (w, h) => rectGeom(w, h, 0.11, 0.1, 0.26, 0.1),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#f6e7d0'), rnd = rng('autbg');
    const gr = ctx.createLinearGradient(0, 0, g.W, g.H); gr.addColorStop(0, sc(c, 0.4)); gr.addColorStop(1, rgb(mix(c, [236, 196, 150], 0.5)));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(140,90,40,0.08)'; ctx.beginPath();
    for (let i = 0; i < 200; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.001 + rnd() * 0.002); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    windowCard(ctx, g, S, S * 0.012, '#fffaf2', 'rgba(90,50,10,0.32)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('autumn');
    const cols = ['#d9481c', '#f08a24', '#f5b82e', '#b5301a', '#c7761c'].map(C);
    const cluster = (x, y, sg) => {
      for (let i = 0; i < 7; i++) mapleLeaf(ctx, x + sg * (rnd() * 0.16 - 0.02) * S, y + sg * (rnd() * 0.16 - 0.02) * S, S * (0.04 + rnd() * 0.025), rnd() * TAU, cols[i % cols.length]);
    };
    cluster(g.x - S * 0.02, g.y - S * 0.02, 1);
    cluster(g.x + g.w + S * 0.02, g.y + g.h + S * 0.02, -1);
    for (let i = 0; i < 6; i++) {
      const side = i % 2, x = side ? g.x + g.w + g.x * (0.3 + rnd() * 0.4) : g.x * (0.3 + rnd() * 0.4), y = g.y + g.h * (0.3 + rnd() * 0.5);
      mapleLeaf(ctx, x, y, S * (0.018 + rnd() * 0.012), rnd() * TAU, cols[(i + 2) % cols.length]);
    }
    const mw = Math.max(g.w - S * 0.3, g.w * 0.55);
    emboss(ctx, userText(o) || 'Mùa Thu Dịu Dàng', g.W / 2, b.top + b.h * 0.42, b.h * 0.34, mw, { fill: '#b5501c', edge: '#4a1d06', style: 'italic' });
    emboss(ctx, 'Autumn Memories', g.W / 2, b.top + b.h * 0.76, b.h * 0.14, mw * 0.8, { fill: '#8b5a2b', edge: '#3a2008', style: 'italic', weight: '400', depth: 0.03 });
  },
});
def('winter', 'Mùa đông ấm áp', 'nature', {
  geom: (w, h) => rectGeom(w, h, 0.16, 0.1, 0.3, 0.1),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#e6f0fa'), rnd = rng('wntbg'), b = bandBottom(g);
    const gr = ctx.createLinearGradient(0, 0, 0, g.H); gr.addColorStop(0, sc(c, 0.4)); gr.addColorStop(1, sc(c, -0.06));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    for (let i = 0; i < 30; i++) snowflake(ctx, rnd() * g.W, rnd() * g.H, S * (0.01 + rnd() * 0.016), rnd(), 'rgba(120,160,210,0.3)');
    const th = g.y * 0.55, bh = b.h * 0.28, red = C('#c8283a'), white = C('#f7f3ea');
    knitBand(ctx, 0, 0, g.W, th, red, white);
    knitBand(ctx, 0, g.H - bh, g.W, bh, red, white);
    for (const [y0, dir] of [[th, 1], [g.H - bh, -1]]) { const sh = ctx.createLinearGradient(0, y0, 0, y0 + dir * S * 0.02); sh.addColorStop(0, 'rgba(40,20,30,0.3)'); sh.addColorStop(1, 'rgba(40,20,30,0)'); ctx.fillStyle = sh; ctx.fillRect(0, Math.min(y0, y0 + dir * S * 0.02), g.W, S * 0.02); }
    windowCard(ctx, g, S, S * 0.014, '#fff', 'rgba(30,60,100,0.3)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), rnd = rng('winter');
    for (let i = 0; i < 8; i++) {
      const side = i % 2, x = side ? g.x + g.w + g.x * (0.25 + rnd() * 0.5) : g.x * (0.25 + rnd() * 0.5), y = g.y + g.h * (0.08 + (i / 8) * 0.9);
      snowflake(ctx, x, y, Math.min(g.x * 0.3, S * 0.025) * (0.6 + rnd() * 0.5), rnd(), 'rgba(110,150,200,0.85)');
    }
    const area = b.h * 0.72;
    emboss(ctx, userText(o) || 'Mùa Đông Ấm Áp', g.W / 2, b.top + area * 0.42, area * 0.4, g.w * 0.84, { fill: '#c8283a', edge: '#4d0a12' });
    emboss(ctx, 'Winter Warmth', g.W / 2, b.top + area * 0.8, area * 0.17, g.w * 0.5, { fill: '#5d7ea3', edge: '#1d3350', style: 'italic', weight: '400', depth: 0.03 });
  },
});

/* ----- Retro ----- */
def('retro-deckle', 'Ảnh cũ răng cưa', 'classic', {
  geom: (w, h) => rectGeom(w, h, 0.13, 0.13, 0.26, 0.13),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#2c2620'), rnd = rng('decklebg');
    const gr = ctx.createRadialGradient(g.W / 2, g.H / 2, S * 0.2, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.75); gr.addColorStop(0, sc(c, 0.12)); gr.addColorStop(1, sc(c, -0.4));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = 'rgba(255,240,210,0.05)'; ctx.beginPath();
    for (let i = 0; i < 300; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.0008 + rnd() * 0.0015); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    const E = S * 0.04, Eb = bandBottom(g).h * 0.62, a = S * 0.006;
    ctx.save(); shadow(ctx, S * 0.03, S * 0.012, 'rgba(0,0,0,0.6)');
    ctx.beginPath(); deckleRect(ctx, g.x - E, g.y - E, g.w + 2 * E, g.h + E + Eb, a);
    const pg = ctx.createLinearGradient(0, g.y - E, g.W * 0.3, g.H); pg.addColorStop(0, '#f6eedc'); pg.addColorStop(1, '#e2d3b3'); ctx.fillStyle = pg; ctx.fill(); ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), E = S * 0.04, Eb = bandBottom(g).h * 0.62;
    ctx.save(); ctx.beginPath(); ctx.rect(g.x, g.y, g.w, g.h); ctx.clip();
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgba(255,222,176,0.35)'; ctx.fillRect(g.x, g.y, g.w, g.h);
    ctx.globalCompositeOperation = 'source-over';
    const v = ctx.createRadialGradient(g.x + g.w / 2, g.y + g.h / 2, Math.min(g.w, g.h) * 0.35, g.x + g.w / 2, g.y + g.h / 2, Math.hypot(g.w, g.h) * 0.6); v.addColorStop(0, 'rgba(40,20,0,0)'); v.addColorStop(1, 'rgba(40,20,0,0.35)');
    ctx.fillStyle = v; ctx.fillRect(g.x, g.y, g.w, g.h); ctx.restore();
    ctx.strokeStyle = 'rgba(80,60,30,0.35)'; ctx.lineWidth = S * 0.002; ctx.strokeRect(g.x, g.y, g.w, g.h);
    const fs = S * 0.034;
    ctx.save(); ctx.font = `700 ${fs}px ${MONO}`; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    shadow(ctx, fs * 0.4, 0, 'rgba(255,120,30,0.9)'); ctx.fillStyle = '#ffa040';
    ctx.fillText("'27 02 06", g.x + g.w - fs * 0.6, g.y + g.h - fs * 0.6); ctx.restore();
    const cx0 = g.x - E, cy0 = g.y - E, cw = g.w + 2 * E, ch = g.h + E + Eb, k = S * 0.06;
    for (const [x, y, sx, sy] of [[cx0, cy0, 1, 1], [cx0 + cw, cy0, -1, 1], [cx0 + cw, cy0 + ch, -1, -1], [cx0, cy0 + ch, 1, -1]]) {
      withShadow(ctx, S * 0.01, S * 0.005, 'rgba(0,0,0,0.5)', () => {
        ctx.beginPath(); ctx.moveTo(x - sx * k * 0.15, y - sy * k * 0.15); ctx.lineTo(x + sx * k, y - sy * k * 0.15); ctx.lineTo(x - sx * k * 0.15, y + sy * k); ctx.closePath();
        const mg = ctx.createLinearGradient(x, y, x + sx * k, y + sy * k); mg.addColorStop(0, '#3a3430'); mg.addColorStop(1, '#141210'); ctx.fillStyle = mg; ctx.fill();
      });
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = S * 0.002; ctx.beginPath(); ctx.moveTo(x + sx * k, y - sy * k * 0.15); ctx.lineTo(x - sx * k * 0.15, y + sy * k); ctx.stroke();
    }
    text(ctx, userText(o) || 'Kỷ niệm', g.W / 2, g.y + g.h + Eb * 0.5, Eb * 0.42, g.w * 0.8, HAND, '#3a3226', { weight: '400' });
  },
});
def('retro-pinned', 'Ảnh kẹp dây', 'classic', {
  geom: (w, h) => rectGeom(w, h, 0.2, 0.12, 0.33, 0.12),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#c79a63'), rnd = rng('pinbg'), b = bandBottom(g);
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    for (const [col, n] of [[sc(c, -0.25, 0.5), 500], [sc(c, 0.25, 0.45), 350]]) {
      ctx.fillStyle = col; ctx.beginPath();
      for (let i = 0; i < n; i++) { const x = rnd() * g.W, y = rnd() * g.H, r = S * (0.0015 + rnd() * 0.003); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.fill();
    }
    const v = ctx.createRadialGradient(g.W / 2, g.H / 2, S * 0.3, g.W / 2, g.H / 2, Math.max(g.W, g.H) * 0.75); v.addColorStop(0, 'rgba(60,30,0,0)'); v.addColorStop(1, 'rgba(60,30,0,0.35)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, g.W, g.H);
    const y0 = g.y * 0.42;
    ctx.strokeStyle = '#8a6a44'; ctx.lineWidth = S * 0.005; ctx.beginPath(); ctx.moveTo(0, y0); ctx.quadraticCurveTo(g.W / 2, y0 + S * 0.05, g.W, y0); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,210,0.4)'; ctx.lineWidth = S * 0.0015; ctx.setLineDash([S * 0.006, S * 0.006]); ctx.stroke(); ctx.setLineDash([]);
    const E = S * 0.035, Eb = b.h * 0.55;
    ctx.save(); ctx.translate(g.W / 2, g.y); ctx.rotate(-0.008); ctx.translate(-g.W / 2, -g.y);
    softCard(ctx, g.x - E, g.y - E, g.w + 2 * E, g.h + E + Eb, S * 0.004, '#fbf9f4', S * 0.045, S * 0.022, 'rgba(40,20,0,0.5)');
    ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), E = S * 0.035, Eb = b.h * 0.55, y0 = g.y * 0.42;
    innerShade(ctx, g, S, 0.15);
    const ps = Math.min(g.y * 0.75, S * 0.12);
    for (const t of [0.18, 0.82]) {
      const x = g.x + g.w * t, ty = y0 + S * 0.05 * 4 * (x / g.W) * (1 - x / g.W) * 0.5;
      clothespin(ctx, x, (ty + g.y - E) / 2 + ps * 0.12, ps, t < 0.5 ? -0.05 : 0.06);
    }
    text(ctx, userText(o) || 'Những ngày đẹp', g.W / 2, g.y + g.h + Eb * 0.5, Eb * 0.4, g.w * 0.8, HAND, '#2c2c34', { weight: '400' });
  },
});

/* ----- Cute ----- */
def('cute-sticker', 'Sticker dễ thương', 'cute', {
  geom: (w, h) => rectGeom(w, h, 0.15, 0.13, 0.25, 0.13, 0.05),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#e9e3ff'), st = S * 0.045;
    ctx.fillStyle = rgb(c); ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = sc(c, -0.12); ctx.beginPath();
    for (let y = st / 2; y < g.H; y += st) for (let x = st / 2; x < g.W; x += st) { ctx.moveTo(x + S * 0.003, y); ctx.arc(x, y, S * 0.003, 0, TAU); }
    ctx.fill();
    const e = S * 0.022;
    softCard(ctx, g.x - e, g.y - e, g.w + 2 * e, g.h + 2 * e, g.clip.r + e, '#fff', S * 0.03, S * 0.014, 'rgba(70,50,120,0.3)');
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), k = Math.min(Math.max(g.x, g.y) * 0.95, S * 0.14);
    sticker(ctx, g.x + k * 0.15, g.y + k * 0.1, k * 1.15, -0.2, 'bear', C('#c98b5a'));
    sticker(ctx, g.x + g.w - k * 0.1, g.y - k * 0.05, k * 0.95, 0.25, 'star', C('#ffd34d'));
    sticker(ctx, g.x + g.w + g.x * 0.45, g.y + g.h * 0.42, k * 0.62, 0.2, 'heart', C('#ff6f9c'));
    sticker(ctx, g.x * 0.5, g.y + g.h * 0.6, k * 0.62, -0.15, 'flower', C('#ff9e6b'));
    sticker(ctx, g.x + k * 0.1, g.y + g.h + k * 0.05, k * 1.05, 0.1, 'cloud', C('#8fd3f4'));
    sticker(ctx, g.x + g.w + k * 0.05, g.y + g.h - k * 0.05, k * 0.8, -0.2, 'smile', C('#ffe066'));
    emboss(ctx, userText(o) || 'Ngày xinh xắn', g.W / 2, b.top + b.h * 0.5, b.h * 0.34, g.w * 0.62, { family: SANS, weight: '800', fill: '#ff6fa3', edge: '#8a2552', outline: [0.24, '#ffffff'], depth: 0.04 });
  },
});
def('cute-checker', 'Caro pastel', 'cute', {
  geom: (w, h) => rectGeom(w, h, 0.16, 0.12, 0.26, 0.12),
  under(ctx, g, o) {
    const S = Math.min(g.W, g.H), c = tintOf(o, '#ff9fbd'), st = S * 0.06;
    ctx.fillStyle = '#fff8fa'; ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = rgb(c, 0.28); ctx.beginPath();
    for (let x = 0; x < g.W; x += st) ctx.rect(x, 0, st / 2, g.H);
    for (let y = 0; y < g.H; y += st) ctx.rect(0, y, g.W, st / 2);
    ctx.fill();
    const E = S * 0.032, a = S * 0.016;
    ctx.save(); shadow(ctx, S * 0.03, S * 0.012, 'rgba(150,50,90,0.3)');
    ctx.beginPath(); const pts = rectPerimeterPoints(g.x - E, g.y - E, g.w + 2 * E, g.h + 2 * E, a * 1.6);
    for (const [px, py] of pts) { ctx.moveTo(px + a, py); ctx.arc(px, py, a, 0, TAU); }
    ctx.rect(g.x - E, g.y - E, g.w + 2 * E, g.h + 2 * E); ctx.fillStyle = '#fff'; ctx.fill('nonzero'); ctx.restore();
    ctx.save(); ctx.setLineDash([S * 0.01, S * 0.007]); ctx.strokeStyle = sc(c, -0.1); ctx.lineWidth = S * 0.0035;
    ctx.strokeRect(g.x - E * 0.5, g.y - E * 0.5, g.w + E, g.h + E); ctx.restore();
  },
  over(ctx, g, o) {
    const S = Math.min(g.W, g.H), b = bandBottom(g), c = tintOf(o, '#ff9fbd');
    bow(ctx, g.W / 2, g.y - S * 0.035, Math.min(S * 0.2, g.y * 1.1), mix(c, [255, 80, 130], 0.5));
    const k = Math.min(S * 0.085, b.h * 0.36);
    strawberry(ctx, g.x - S * 0.01, g.y + g.h + k * 0.2, k, -0.3);
    strawberry(ctx, g.x + k * 0.7, g.y + g.h + k * 0.55, k * 0.8, 0.25);
    strawberry(ctx, g.x + g.w + S * 0.01, g.y + g.h + k * 0.25, k * 0.9, 0.35);
    for (const [x, y, s] of [[g.x * 0.5, g.y * 0.6, 0.03], [g.W - g.x * 0.5, g.y * 0.5, 0.025], [g.W - g.x * 0.5, g.y + g.h * 0.4, 0.02]]) withShadow(ctx, S * 0.008, S * 0.004, 'rgba(150,40,80,0.3)', () => heartShape(ctx, x, y, S * s, C('#ff7aa2'), 0.2));
    const lw = Math.min(g.w * 0.66, S * 0.75), lh = b.h * 0.5, lx = g.W / 2 - lw / 2, ly = b.top + b.h * 0.3;
    withShadow(ctx, S * 0.02, S * 0.008, 'rgba(150,40,80,0.3)', () => {
      ctx.beginPath(); rrect(ctx, lx, ly, lw, lh, lh / 2);
      const lg = ctx.createLinearGradient(0, ly, 0, ly + lh); lg.addColorStop(0, sc(c, 0.25)); lg.addColorStop(1, sc(c, -0.12)); ctx.fillStyle = lg; ctx.fill();
    });
    ctx.save(); ctx.setLineDash([S * 0.008, S * 0.006]); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = S * 0.003;
    ctx.beginPath(); rrect(ctx, lx + lh * 0.12, ly + lh * 0.12, lw - lh * 0.24, lh * 0.76, lh * 0.38); ctx.stroke(); ctx.restore();
    emboss(ctx, userText(o) || 'Ngọt ngào', g.W / 2, ly + lh * 0.52, lh * 0.55, lw * 0.8, { family: SANS, weight: '800', fill: '#ffffff', edge: '#b03a64', depth: 0.04 });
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
