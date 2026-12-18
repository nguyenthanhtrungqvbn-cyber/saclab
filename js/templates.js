// Mẫu Tết 2027 (Xuân Đinh Mùi): 20 mẫu ảnh vẽ hoàn toàn bằng Canvas 2D (không dùng ảnh ngoài).
// Toạ độ theo pixel của mẫu (W = 1080). drawTemplate tự co giãn theo kích thước canvas đích.

const SERIF = '"Times New Roman", Times, Georgia, serif';
const GEO = 'Georgia, "Times New Roman", serif';
const SANS = '-apple-system, "Helvetica Neue", "Segoe UI", Arial, sans-serif';
const TAU = Math.PI * 2;

/* ---------------- tiện ích ---------------- */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function rr(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function heartPath(ctx, x, y, w, h) {
  const cx = x + w / 2;
  ctx.moveTo(cx, y + h * 0.24);
  ctx.bezierCurveTo(cx - w * 0.06, y + h * 0.02, x + w * 0.1, y - h * 0.04, x + w * 0.02, y + h * 0.24);
  ctx.bezierCurveTo(x - w * 0.04, y + h * 0.48, x + w * 0.22, y + h * 0.7, cx, y + h);
  ctx.bezierCurveTo(x + w * 0.78, y + h * 0.7, x + w * 1.04, y + h * 0.48, x + w * 0.98, y + h * 0.24);
  ctx.bezierCurveTo(x + w * 0.9, y - h * 0.04, cx + w * 0.06, y + h * 0.02, cx, y + h * 0.24);
  ctx.closePath();
}
function archPath(ctx, x, y, w, h, r) {
  const R = w / 2;
  r = clamp(r || 0, 0, Math.min(R, h - R));
  ctx.moveTo(x, y + R);
  ctx.arc(x + R, y + R, R, Math.PI, 0);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.closePath();
}
function shapePath(ctx, s, d = 0) {
  const x = s.x - d, y = s.y - d, w = s.w + 2 * d, h = s.h + 2 * d;
  switch (s.shape) {
    case 'circle': ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, TAU); break;
    case 'round': rr(ctx, x, y, w, h, (s.r ?? 24) + d); break;
    case 'arch': archPath(ctx, x, y, w, h, (s.r || 0) + d); break;
    case 'heart': heartPath(ctx, x, y, w, h); break;
    default: if (d > 0) rr(ctx, x, y, w, h, d); else ctx.rect(x, y, w, h);
  }
}
function slotT(ctx, s) {
  if (!s.rot) return;
  const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
  ctx.translate(cx, cy); ctx.rotate(s.rot * Math.PI / 180); ctx.translate(-cx, -cy);
}
function gold(ctx, x0, y0, x1, y1) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#fff3c4'); g.addColorStop(0.28, '#f9d26a'); g.addColorStop(0.5, '#dc9f2a');
  g.addColorStop(0.72, '#ffe594'); g.addColorStop(1, '#c4861d');
  return g;
}
function shadow(ctx, blur, oy, a = 0.35, col = '0,0,0') {
  ctx.shadowColor = `rgba(${col},${a})`; ctx.shadowBlur = blur; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = oy;
}
function noShadow(ctx) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; ctx.shadowOffsetX = 0; }

/* ---------------- hoạ tiết ---------------- */
const PAL = {
  mai: { a: '#ee7d00', b: '#ffc21a', c: '#ffe766', edge: 'rgba(190,110,0,.55)', stamen: '#c2410c', dot: '#b4161b', center: '#d9620a', bud: '#ffcf33', sep: '#6b8e23' },
  dao: { a: '#d6336c', b: '#ff8db0', c: '#ffe6ee', edge: 'rgba(205,60,110,.4)', stamen: '#b0185a', dot: '#ffe066', center: '#b8245a', bud: '#ff7aa2', sep: '#7a3b2e' },
};
function petal(ctx, L, W, notch) {
  ctx.moveTo(0, 0);
  if (notch) {
    ctx.bezierCurveTo(L * 0.25, -W * 1.05, L * 1.0, -W * 1.0, L * 0.98, -W * 0.3);
    ctx.quadraticCurveTo(L * 0.92, -W * 0.04, L * 0.86, 0);
    ctx.quadraticCurveTo(L * 0.92, W * 0.04, L * 0.98, W * 0.3);
    ctx.bezierCurveTo(L * 1.0, W * 1.0, L * 0.25, W * 1.05, 0, 0);
  } else {
    ctx.bezierCurveTo(L * 0.22, -W * 1.05, L * 1.06, -W * 0.95, L, 0);
    ctx.bezierCurveTo(L * 1.06, W * 0.95, L * 0.22, W * 1.05, 0, 0);
  }
}
function flower(ctx, x, y, r, kind, rot, sh = true) {
  const p = PAL[kind], notch = kind === 'dao';
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const g = ctx.createRadialGradient(0, 0, r * 0.05, 0, 0, r);
  g.addColorStop(0, p.a); g.addColorStop(0.38, p.b); g.addColorStop(1, p.c);
  ctx.fillStyle = g; ctx.strokeStyle = p.edge; ctx.lineWidth = r * 0.035;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = i * TAU / 5, c = Math.cos(a), s = Math.sin(a);
    ctx.save(); ctx.transform(c, s, -s, c, 0, 0); petal(ctx, r, r * (notch ? 0.52 : 0.47), notch); ctx.restore();
  }
  if (sh) shadow(ctx, r * 0.35, r * 0.12, 0.28);
  ctx.fill(); noShadow(ctx); ctx.stroke();
  ctx.strokeStyle = p.stamen; ctx.lineWidth = r * 0.028; ctx.fillStyle = p.dot;
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12 + 0.2, l = r * (0.36 + 0.07 * (i % 3));
    ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * l, Math.sin(a) * l);
  }
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12 + 0.2, l = r * (0.36 + 0.07 * (i % 3));
    ctx.moveTo(Math.cos(a) * l + r * 0.05, Math.sin(a) * l); ctx.arc(Math.cos(a) * l, Math.sin(a) * l, r * 0.05, 0, TAU);
  }
  ctx.fill();
  ctx.fillStyle = p.center; ctx.beginPath(); ctx.arc(0, 0, r * 0.11, 0, TAU); ctx.fill();
  ctx.restore();
}
function bud(ctx, x, y, r, ang, kind) {
  const p = PAL[kind];
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  const g = ctx.createLinearGradient(0, -r, 0, r); g.addColorStop(0, p.c); g.addColorStop(1, p.bud);
  ctx.fillStyle = g; ctx.strokeStyle = p.edge; ctx.lineWidth = r * 0.06;
  ctx.beginPath(); ctx.ellipse(r * 0.6, 0, r * 0.62, r * 0.46, 0, 0, TAU);
  shadow(ctx, r * 0.4, r * 0.15, 0.22); ctx.fill(); noShadow(ctx); ctx.stroke();
  ctx.fillStyle = p.sep;
  ctx.beginPath(); ctx.moveTo(-r * 0.15, 0);
  ctx.quadraticCurveTo(r * 0.2, -r * 0.55, r * 0.5, -r * 0.22); ctx.quadraticCurveTo(r * 0.28, 0, r * 0.5, r * 0.22);
  ctx.quadraticCurveTo(r * 0.2, r * 0.55, -r * 0.15, 0); ctx.fill();
  ctx.restore();
}
function leaf(ctx, x, y, l, ang, col = '#6f9e2c') {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(l * 0.5, -l * 0.34, l, 0); ctx.quadraticCurveTo(l * 0.5, l * 0.34, 0, 0); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,220,.45)'; ctx.lineWidth = l * 0.03;
  ctx.beginPath(); ctx.moveTo(l * 0.05, 0); ctx.lineTo(l * 0.85, 0); ctx.stroke();
  ctx.restore();
}
// Cành mai/đào. Gốc cành (x,y) phải nằm ngoài khung hoặc sau ảnh.
function branch(ctx, seed, o) {
  const rnd = rng(seed), fl = [], segs = [];
  const fr = o.fr;
  grow(o.x, o.y, o.ang, o.len, o.w, o.depth ?? 2, true);
  function grow(x, y, a, len, w, depth, main) {
    const n = Math.max(4, Math.round(len / 22)), step = len / n;
    const bend = (o.bend ?? 0.7) * (main && o.curl ? o.curl : (rnd() - 0.5) * 2);
    let px = x, py = y, side = rnd() < 0.5 ? 1 : -1;
    for (let i = 1; i <= n; i++) {
      a += bend / n + (rnd() - 0.5) * 0.16;
      const nx = px + Math.cos(a) * step, ny = py + Math.sin(a) * step;
      const lw = Math.max(w * 0.12, w * (1 - 0.82 * i / n));
      segs.push([px, py, nx, ny, lw]);
      if (depth > 0 && i > 1 && i < n - 1 && rnd() < (o.fork ?? 0.32)) {
        grow(nx, ny, a + side * (0.45 + rnd() * 0.5), len * (0.28 + rnd() * 0.32), lw * 0.9, depth - 1, false);
        side = -side;
      }
      if (i > n * (o.bare ?? 0.3) && rnd() < (o.density ?? 0.6)) {
        const pa = a + side * Math.PI / 2, d = lw * 0.4 + rnd() * fr * 0.45;
        fl.push({ x: nx + Math.cos(pa) * d, y: ny + Math.sin(pa) * d, r: fr * (0.65 + rnd() * 0.5), a: rnd() * TAU, t: rnd(), ba: pa });
        side = -side;
      }
      px = nx; py = ny;
    }
    fl.push({ x: px, y: py, r: fr * 0.55, a, t: 0, ba: a, tip: true });
  }
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // bóng đổ của cành
  shadow(ctx, o.w * 0.8, o.w * 0.35, 0.3);
  ctx.strokeStyle = o.color || '#3b2316';
  for (const [x0, y0, x1, y1, lw] of segs) { ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  noShadow(ctx);
  ctx.strokeStyle = 'rgba(255,230,200,.18)';
  for (const [x0, y0, x1, y1, lw] of segs) { if (lw < 3) continue; ctx.lineWidth = lw * 0.28; ctx.beginPath(); ctx.moveTo(x0 - lw * 0.2, y0 - lw * 0.2); ctx.lineTo(x1 - lw * 0.2, y1 - lw * 0.2); ctx.stroke(); }
  for (const f of fl) {
    if (f.tip || f.t < 0.18) bud(ctx, f.x, f.y, f.r * 0.48, f.ba, o.kind);
    else if (f.t < 0.3 && o.leaves !== false) leaf(ctx, f.x, f.y, f.r * 1.15, f.ba, o.kind === 'mai' ? '#78a22f' : '#8aa83a');
  }
  for (const f of fl) if (!f.tip && f.t >= 0.3) flower(ctx, f.x, f.y, f.r, o.kind, f.a);
  ctx.restore();
}
function lantern(ctx, x, top, y, s, o = {}) {
  const rx = s / 2, ry = s * 0.43, col = o.color || '#d9241b';
  ctx.save();
  ctx.strokeStyle = o.string || '#e9b53c'; ctx.lineWidth = s * 0.025;
  ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, y - ry - s * 0.08); ctx.stroke();
  if (o.glow) {
    const gg = ctx.createRadialGradient(x, y, s * 0.2, x, y, s * 1.3);
    gg.addColorStop(0, 'rgba(255,140,60,.45)'); gg.addColorStop(1, 'rgba(255,100,40,0)');
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(x, y, s * 1.3, 0, TAU); ctx.fill();
  }
  const gl = gold(ctx, x - s * 0.25, 0, x + s * 0.25, 0);
  ctx.fillStyle = gl;
  ctx.beginPath(); rr(ctx, x - s * 0.23, y - ry - s * 0.11, s * 0.46, s * 0.14, s * 0.03); ctx.fill();
  const g = ctx.createRadialGradient(x - rx * 0.35, y - ry * 0.35, s * 0.04, x, y, rx * 1.1);
  g.addColorStop(0, '#ff7a4a'); g.addColorStop(0.45, col); g.addColorStop(1, '#7d0a09');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  shadow(ctx, s * 0.25, s * 0.1, 0.4); ctx.fill(); noShadow(ctx);
  ctx.strokeStyle = 'rgba(110,8,6,.5)'; ctx.lineWidth = s * 0.016;
  for (const k of [0.28, 0.6, 0.86]) { ctx.beginPath(); ctx.ellipse(x, y, rx * k, ry, 0, 0, TAU); ctx.stroke(); }
  ctx.fillStyle = gl;
  ctx.beginPath(); rr(ctx, x - s * 0.23, y + ry - s * 0.03, s * 0.46, s * 0.12, s * 0.03); ctx.fill();
  if (o.label) {
    ctx.fillStyle = gold(ctx, 0, y - s * 0.2, 0, y + s * 0.2);
    ctx.font = `700 ${s * 0.3}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(o.label, x, y + s * 0.02);
  }
  const ty = y + ry + s * 0.09;
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, ty + s * 0.04, s * 0.05, 0, TAU); ctx.fill();
  ctx.fillStyle = o.tassel || '#c81d1d';
  ctx.beginPath(); ctx.moveTo(x - s * 0.04, ty + s * 0.08); ctx.lineTo(x + s * 0.04, ty + s * 0.08);
  ctx.lineTo(x + s * 0.1, ty + s * 0.55); ctx.lineTo(x - s * 0.1, ty + s * 0.55); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,120,.7)'; ctx.lineWidth = s * 0.012;
  for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x + i * s * 0.012, ty + s * 0.1); ctx.lineTo(x + i * s * 0.035, ty + s * 0.54); ctx.stroke(); }
  ctx.restore();
}
function lixi(ctx, x, y, w, h, rot, label = 'Lộc') {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  g.addColorStop(0, '#ec3b2e'); g.addColorStop(1, '#a50f18');
  ctx.fillStyle = g; ctx.beginPath(); rr(ctx, -w / 2, -h / 2, w, h, w * 0.06);
  shadow(ctx, w * 0.12, w * 0.05, 0.35); ctx.fill(); noShadow(ctx);
  const gl = gold(ctx, -w / 2, -h / 2, w / 2, h / 2);
  ctx.strokeStyle = gl; ctx.lineWidth = w * 0.02;
  ctx.beginPath(); rr(ctx, -w / 2 + w * 0.07, -h / 2 + w * 0.07, w - w * 0.14, h - w * 0.14, w * 0.03); ctx.stroke();
  const fy = -h / 2 + h * 0.34;
  ctx.fillStyle = '#c0161d';
  ctx.beginPath(); ctx.moveTo(-w / 2 + w * 0.02, -h / 2 + w * 0.04); ctx.quadraticCurveTo(0, fy + h * 0.06, w / 2 - w * 0.02, -h / 2 + w * 0.04);
  ctx.lineTo(w / 2 - w * 0.02, -h / 2 + w * 0.02); ctx.lineTo(-w / 2 + w * 0.02, -h / 2 + w * 0.02); ctx.closePath();
  shadow(ctx, w * 0.06, w * 0.02, 0.3); ctx.fill(); noShadow(ctx);
  ctx.strokeStyle = gl; ctx.lineWidth = w * 0.018;
  ctx.beginPath(); ctx.moveTo(-w / 2 + w * 0.04, -h / 2 + w * 0.05); ctx.quadraticCurveTo(0, fy + h * 0.06, w / 2 - w * 0.04, -h / 2 + w * 0.05); ctx.stroke();
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0, fy + h * 0.02, w * 0.17, 0, TAU);
  shadow(ctx, w * 0.05, w * 0.02, 0.3); ctx.fill(); noShadow(ctx);
  ctx.fillStyle = '#b3121b'; ctx.font = `700 ${w * 0.15}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, fy + h * 0.025);
  ctx.globalAlpha = 0.5; ctx.fillStyle = gl;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc((i - 1) * w * 0.2, h * 0.3, w * 0.045, 0, TAU); ctx.fill(); }
  ctx.restore();
}
function coin(ctx, x, y, r) {
  ctx.save();
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  g.addColorStop(0, '#fff2b0'); g.addColorStop(0.5, '#f3c443'); g.addColorStop(1, '#b97f14');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  shadow(ctx, r * 0.4, r * 0.15, 0.35); ctx.fill(); noShadow(ctx);
  ctx.strokeStyle = 'rgba(140,90,10,.75)'; ctx.lineWidth = r * 0.08;
  ctx.beginPath(); ctx.arc(x, y, r * 0.78, 0, TAU); ctx.stroke();
  ctx.fillStyle = '#8a5a0c'; ctx.fillRect(x - r * 0.24, y - r * 0.24, r * 0.48, r * 0.48);
  ctx.fillStyle = 'rgba(255,240,180,.6)'; ctx.fillRect(x - r * 0.24, y + r * 0.2, r * 0.48, r * 0.05);
  ctx.restore();
}
function banhChung(ctx, x, y, s, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
  g.addColorStop(0, '#7cc95a'); g.addColorStop(0.5, '#3f9a3a'); g.addColorStop(1, '#22652a');
  ctx.fillStyle = g; ctx.beginPath(); rr(ctx, -s / 2, -s / 2, s, s, s * 0.07);
  shadow(ctx, s * 0.14, s * 0.06, 0.4); ctx.fill(); noShadow(ctx);
  ctx.save(); ctx.beginPath(); rr(ctx, -s / 2, -s / 2, s, s, s * 0.07); ctx.clip();
  ctx.strokeStyle = 'rgba(220,255,200,.18)'; ctx.lineWidth = s * 0.012;
  for (let i = -6; i <= 6; i++) { ctx.beginPath(); ctx.moveTo(i * s * 0.12 - s, -s); ctx.lineTo(i * s * 0.12 + s, s); ctx.stroke(); }
  ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(-s / 2, -s / 2, s, s * 0.08);
  ctx.restore();
  ctx.strokeStyle = '#1b4d20'; ctx.lineWidth = s * 0.02; ctx.beginPath(); rr(ctx, -s / 2, -s / 2, s, s, s * 0.07); ctx.stroke();
  ctx.strokeStyle = '#f1e3b3'; ctx.lineWidth = s * 0.035;
  for (const k of [-0.18, 0.18]) {
    ctx.beginPath(); ctx.moveTo(k * s, -s / 2); ctx.lineTo(k * s, s / 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-s / 2, k * s); ctx.lineTo(s / 2, k * s); ctx.stroke();
  }
  ctx.save(); ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#d0201f'; ctx.beginPath(); rr(ctx, -s * 0.15, -s * 0.15, s * 0.3, s * 0.3, s * 0.02);
  shadow(ctx, s * 0.05, s * 0.02, 0.35); ctx.fill(); noShadow(ctx);
  ctx.strokeStyle = '#f5c94e'; ctx.lineWidth = s * 0.01; ctx.beginPath(); rr(ctx, -s * 0.12, -s * 0.12, s * 0.24, s * 0.24, 0); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#f9d65c'; ctx.font = `700 ${s * 0.13}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('Tết', 0, s * 0.01);
  ctx.restore();
}
function firework(ctx, x, y, r, col, seed, col2 = '#ffffff') {
  const rnd = rng(seed);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  const n = 44;
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + rnd() * 0.06, l = r * (0.72 + rnd() * 0.28), r0 = r * (0.12 + rnd() * 0.15);
    const x0 = x + Math.cos(a) * r0, y0 = y + Math.sin(a) * r0, x1 = x + Math.cos(a) * l, y1 = y + Math.sin(a) * l;
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, col);
    ctx.strokeStyle = g; ctx.lineWidth = r * 0.014; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x1, y1, r * 0.018, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = col2; ctx.globalAlpha = 0.8;
  for (let i = 0; i < 26; i++) {
    const a = rnd() * TAU, d = r * (0.3 + rnd() * 0.35);
    ctx.beginPath(); ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.01, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const gg = ctx.createRadialGradient(x, y, 0, x, y, r * 0.5);
  gg.addColorStop(0, 'rgba(255,255,255,.35)'); gg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0, TAU); ctx.fill();
  ctx.restore();
}
function cloud(ctx, x, y, s, fill, stroke, flip) {
  const C = [[0, 0, 0.4], [0.42, 0.08, 0.3], [-0.42, 0.1, 0.28], [0.16, -0.26, 0.28], [-0.2, -0.2, 0.24], [0.72, 0.16, 0.18], [-0.7, 0.18, 0.16]];
  const lw = s * 0.035;
  ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1);
  ctx.fillStyle = stroke; ctx.beginPath();
  for (const [cx, cy, r] of C) { ctx.moveTo(cx * s + r * s + lw, cy * s); ctx.arc(cx * s, cy * s, r * s + lw, 0, TAU); }
  shadow(ctx, s * 0.12, s * 0.05, 0.3); ctx.fill(); noShadow(ctx);
  ctx.fillStyle = fill; ctx.beginPath();
  for (const [cx, cy, r] of C) { ctx.moveTo(cx * s + r * s, cy * s); ctx.arc(cx * s, cy * s, r * s, 0, TAU); }
  ctx.fill();
  ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.lineCap = 'round';
  for (const k of [0, 1, 3]) {
    const [cx, cy, r] = C[k];
    ctx.beginPath();
    for (let t = 0; t <= 1.001; t += 0.04) {
      const rad = r * s * 0.62 * (1 - t * 0.75), a = Math.PI * 0.9 + t * TAU * 1.15;
      const px = cx * s + Math.cos(a) * rad, py = cy * s + Math.sin(a) * rad;
      t === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}
function rays(ctx, cx, cy, R, n, col) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
  g.addColorStop(0, col); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.save(); ctx.fillStyle = g; ctx.beginPath();
  for (let i = 0; i < n; i++) { const a0 = i / n * TAU; ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a0 + TAU / n / 2); ctx.closePath(); }
  ctx.fill(); ctx.restore();
}
function sparkle(ctx, x, y, r, col) {
  ctx.fillStyle = col; ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill();
}
function petalBit(ctx, x, y, r, a, col) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = col; ctx.beginPath(); petal(ctx, r, r * 0.5, true); ctx.fill(); ctx.restore();
}
function lattice(ctx, W, H, step, col) {
  ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath();
  for (let x = -H; x < W + H; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x + H, H); ctx.moveTo(x, 0); ctx.lineTo(x - H, H); }
  ctx.stroke();
  ctx.fillStyle = col;
  for (let y = 0; y < H + step; y += step) for (let x = 0; x < W + step; x += step) {
    ctx.beginPath(); ctx.arc(x, y + step / 2, 3, 0, TAU); ctx.fill();
  }
  ctx.restore();
}
function goat(ctx, x, y, s, o = {}) {
  const ink = '#5b3a29', cream = '#fffaf0', L = 0.022;
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = ink; ctx.lineWidth = L;
  if (o.body) {
    ctx.fillStyle = cream;
    ctx.beginPath(); ctx.ellipse(0, 0.72, 0.44, 0.36, 0, 0, TAU);
    shadow(ctx, 0.08, 0.04, 0.3); ctx.fill(); noShadow(ctx); ctx.stroke();
    for (const sx of [-0.2, 0.2]) {
      ctx.fillStyle = cream; ctx.beginPath(); rr(ctx, sx - 0.08, 0.82, 0.16, 0.22, 0.07); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7a5440'; ctx.beginPath(); rr(ctx, sx - 0.08, 0.98, 0.16, 0.07, 0.03); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#d62828'; ctx.beginPath(); rr(ctx, -0.34, 0.33, 0.68, 0.11, 0.055); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0.12, 0.4); ctx.lineTo(0.3, 0.66); ctx.lineTo(0.18, 0.68); ctx.lineTo(0.04, 0.42); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd34d';
    for (const dx of [-0.22, -0.07, 0.08, 0.23]) { ctx.beginPath(); ctx.arc(dx, 0.385, 0.018, 0, TAU); ctx.fill(); }
    if (o.coin) coin(ctx, -0.28, 0.8, 0.13);
  }
  for (const sd of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(sd * 0.16, -0.28);
    ctx.bezierCurveTo(sd * 0.26, -0.62, sd * 0.72, -0.62, sd * 0.64, -0.32);
    ctx.quadraticCurveTo(sd * 0.58, -0.18, sd * 0.47, -0.27);
    ctx.lineWidth = 0.15; ctx.strokeStyle = ink; ctx.stroke();
    ctx.lineWidth = 0.11; ctx.strokeStyle = '#d9a66a'; ctx.stroke();
    ctx.lineWidth = 0.012; ctx.strokeStyle = 'rgba(120,70,30,.6)';
    for (const t of [0.3, 0.45, 0.6]) {
      const px = sd * (0.16 + t * 0.6), py = -0.28 - Math.sin(t * Math.PI) * 0.3;
      ctx.beginPath(); ctx.moveTo(px - 0.03 * sd, py - 0.04); ctx.lineTo(px + 0.03 * sd, py + 0.04); ctx.stroke();
    }
  }
  ctx.lineWidth = L; ctx.strokeStyle = ink;
  for (const sd of [-1, 1]) {
    ctx.save(); ctx.translate(sd * 0.44, -0.02); ctx.rotate(sd * 0.4);
    ctx.fillStyle = cream; ctx.beginPath(); ctx.ellipse(sd * 0.12, 0, 0.2, 0.085, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffb3c1'; ctx.beginPath(); ctx.ellipse(sd * 0.13, 0, 0.12, 0.04, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  const hg = ctx.createRadialGradient(-0.12, -0.15, 0.05, 0, 0, 0.5);
  hg.addColorStop(0, '#ffffff'); hg.addColorStop(1, '#f3e6cf');
  ctx.fillStyle = hg; ctx.beginPath(); ctx.ellipse(0, 0, 0.46, 0.4, 0, 0, TAU);
  shadow(ctx, 0.06, 0.03, 0.25); ctx.fill(); noShadow(ctx); ctx.stroke();
  ctx.fillStyle = cream;
  for (const [cx, cy, r] of [[-0.13, -0.35, 0.11], [0, -0.41, 0.13], [0.13, -0.35, 0.11]]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill(); ctx.stroke(); }
  ctx.fillStyle = '#fefaf2'; ctx.beginPath(); ctx.ellipse(0, -0.31, 0.2, 0.09, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#2b1d16';
  for (const sd of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sd * 0.17, 0.03, 0.055, 0.07, 0, 0, TAU); ctx.fill(); }
  ctx.fillStyle = '#fff';
  for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(sd * 0.17 + 0.018, 0.005, 0.021, 0, TAU); ctx.fill(); }
  ctx.fillStyle = 'rgba(255,128,150,.6)';
  for (const sd of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sd * 0.29, 0.16, 0.075, 0.045, 0, 0, TAU); ctx.fill(); }
  ctx.fillStyle = '#e07a8a'; ctx.beginPath(); ctx.ellipse(0, 0.13, 0.04, 0.025, 0, 0, TAU); ctx.fill();
  ctx.lineWidth = 0.018; ctx.beginPath(); ctx.arc(-0.035, 0.165, 0.035, 0.1, Math.PI - 0.1); ctx.arc(0.035, 0.165, 0.035, 0.1, Math.PI - 0.1); ctx.stroke();
  if (!o.body) {
    ctx.fillStyle = cream; ctx.lineWidth = L;
    ctx.beginPath(); ctx.moveTo(-0.06, 0.38); ctx.quadraticCurveTo(0, 0.56, 0.06, 0.38); ctx.fill(); ctx.stroke();
  }
  flower(ctx, 0.3, -0.3, 0.11, 'mai', 0.3);
  ctx.restore();
}
function seal(ctx, x, y, s, text) {
  ctx.save();
  ctx.fillStyle = '#b3201c'; ctx.beginPath(); rr(ctx, x - s / 2, y - s / 2, s, s, s * 0.1);
  shadow(ctx, s * 0.1, s * 0.04, 0.25); ctx.fill(); noShadow(ctx);
  ctx.strokeStyle = '#fbe9d6'; ctx.lineWidth = s * 0.03; ctx.beginPath(); rr(ctx, x - s * 0.4, y - s * 0.4, s * 0.8, s * 0.8, s * 0.05); ctx.stroke();
  ctx.fillStyle = '#fbe9d6'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${s * 0.34}px ${SERIF}`;
  const parts = text.split(' ');
  parts.forEach((p, i) => ctx.fillText(p, x, y + (i - (parts.length - 1) / 2) * s * 0.34));
  ctx.restore();
}
function scroll(ctx, x, y, w, h, words, size) {
  ctx.save();
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, '#a3111a'); g.addColorStop(0.5, '#d42a24'); g.addColorStop(1, '#a3111a');
  ctx.fillStyle = g; shadow(ctx, 22, 10, 0.4); ctx.fillRect(x, y, w, h); noShadow(ctx);
  ctx.strokeStyle = gold(ctx, x, y, x + w, y + h); ctx.lineWidth = 5; ctx.strokeRect(x + 10, y + 10, w - 20, h - 20);
  ctx.lineWidth = 1.5; ctx.strokeRect(x + 18, y + 18, w - 36, h - 36);
  for (const yy of [y - 12, y + h - 10]) {
    const rg = ctx.createLinearGradient(0, yy, 0, yy + 22);
    rg.addColorStop(0, '#7a4a2a'); rg.addColorStop(0.5, '#4a2a17'); rg.addColorStop(1, '#2c180c');
    ctx.fillStyle = rg; shadow(ctx, 10, 5, 0.35); ctx.beginPath(); rr(ctx, x - 14, yy, w + 28, 22, 11); ctx.fill(); noShadow(ctx);
    ctx.fillStyle = gold(ctx, 0, yy, 0, yy + 22);
    ctx.beginPath(); ctx.arc(x - 14, yy + 11, 13, 0, TAU); ctx.arc(x + w + 14, yy + 11, 13, 0, TAU); ctx.fill();
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let fs = size;
  ctx.font = `700 ${fs}px ${SERIF}`;
  const maxw = Math.max(...words.map((wd) => ctx.measureText(wd).width));
  if (maxw > w - 44) fs *= (w - 44) / maxw;
  ctx.font = `700 ${fs}px ${SERIF}`;
  const stepY = (h - 60) / words.length;
  words.forEach((wd, i) => {
    const cy = y + 30 + stepY * (i + 0.5);
    embossFill(ctx, wd, x + w / 2, cy, fs, 'center');
  });
  ctx.restore();
}
// chữ vàng nổi (gradient vàng + viền mảnh + bóng lệch + ánh sáng trên)
function embossFill(ctx, s, x, y, size, align, spacing = 0) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(60,15,0,.55)';
  drawLine(ctx, s, x, y + size * 0.045, align, spacing, 'fill');
  ctx.shadowColor = 'rgba(40,0,0,.45)'; ctx.shadowBlur = size * 0.12; ctx.shadowOffsetY = size * 0.05;
  ctx.strokeStyle = '#8a5a10'; ctx.lineWidth = Math.max(1, size * 0.035);
  drawLine(ctx, s, x, y, align, spacing, 'stroke');
  noShadow(ctx);
  ctx.fillStyle = gold(ctx, 0, y - size * 0.5, 0, y + size * 0.45);
  drawLine(ctx, s, x, y, align, spacing, 'fill');
  const hl = ctx.createLinearGradient(0, y - size * 0.5, 0, y);
  hl.addColorStop(0, 'rgba(255,255,255,.55)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  drawLine(ctx, s, x, y - size * 0.012, align, spacing, 'fill');
  ctx.restore();
}
function drawLine(ctx, s, x, y, align, sp, mode) {
  if (!sp) {
    ctx.textAlign = align;
    mode === 'fill' ? ctx.fillText(s, x, y) : ctx.strokeText(s, x, y);
    return;
  }
  const chars = [...s];
  const ws = chars.map((c) => ctx.measureText(c).width);
  const total = ws.reduce((a, b) => a + b, 0) + sp * (chars.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  ctx.textAlign = 'left';
  chars.forEach((c, i) => { mode === 'fill' ? ctx.fillText(c, cx, y) : ctx.strokeText(c, cx, y); cx += ws[i] + sp; });
}
function lineWidthOf(ctx, s, sp) {
  if (!sp) return ctx.measureText(s).width;
  const chars = [...s];
  return chars.reduce((a, c) => a + ctx.measureText(c).width, 0) + sp * (chars.length - 1);
}
function drawText(ctx, t, value) {
  let str = String(value ?? t.default ?? '').normalize('NFC');
  if (!str.trim()) return;
  if (t.upper) str = str.toLocaleUpperCase('vi');
  const fnt = (sz) => `${t.italic ? 'italic ' : ''}${t.weight || 700} ${sz}px ${t.font || SERIF}`;
  let size = t.size;
  ctx.save();
  ctx.font = fnt(size);
  const spF = t.spacing || 0;
  let lines = [str];
  if (t.wrap && t.maxW && lineWidthOf(ctx, str, spF * size) > t.maxW) {
    const words = str.split(/\s+/);
    if (words.length > 1) {
      let best = null;
      for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
        const m = Math.max(lineWidthOf(ctx, a, spF * size), lineWidthOf(ctx, b, spF * size));
        if (!best || m < best.m) best = { m, l: [a, b] };
      }
      lines = best.l;
    }
  }
  if (t.maxW) {
    const wid = Math.max(...lines.map((l) => lineWidthOf(ctx, l, spF * size)));
    if (wid > t.maxW) { size *= t.maxW / wid; ctx.font = fnt(size); }
  }
  ctx.textBaseline = 'middle';
  if (t.rot) { ctx.translate(t.x, t.y); ctx.rotate(t.rot * Math.PI / 180); ctx.translate(-t.x, -t.y); }
  const lh = size * (t.lineH || 1.15);
  const y0 = t.y - (lines.length - 1) * lh / 2;
  const align = t.align || 'center', sp = spF * size;
  lines.forEach((l, i) => {
    const y = y0 + i * lh;
    if (t.fill === 'gold') { embossFill(ctx, l, t.x, y, size, align, sp); return; }
    if (t.glow) { ctx.shadowColor = t.glow; ctx.shadowBlur = size * 0.4; }
    else if (t.shadow) { ctx.shadowColor = t.shadow; ctx.shadowBlur = size * 0.1; ctx.shadowOffsetY = size * 0.05; }
    if (t.stroke) {
      ctx.strokeStyle = t.stroke; ctx.lineWidth = size * (t.strokeW || 0.12); ctx.lineJoin = 'round';
      drawLine(ctx, l, t.x, y, align, sp, 'stroke'); noShadow(ctx);
    }
    ctx.fillStyle = t.fill || '#fff';
    drawLine(ctx, l, t.x, y, align, sp, 'fill');
    noShadow(ctx);
  });
  ctx.restore();
}
function slotShadow(ctx, s, blur = 30, oy = 12, a = 0.35, fill = '#000') {
  ctx.save(); slotT(ctx, s);
  ctx.fillStyle = fill; shadow(ctx, blur, oy, a);
  ctx.beginPath(); shapePath(ctx, s, 0); ctx.fill();
  ctx.restore();
}
function slotFrame(ctx, s, d, lw, style) {
  ctx.save(); slotT(ctx, s);
  ctx.strokeStyle = style; ctx.lineWidth = lw; ctx.beginPath(); shapePath(ctx, s, d); ctx.stroke();
  ctx.restore();
}
function goldFrame(ctx, s, d, lw) {
  ctx.save(); slotT(ctx, s);
  ctx.strokeStyle = 'rgba(70,30,0,.35)'; ctx.lineWidth = lw + 3; ctx.beginPath(); shapePath(ctx, s, d); ctx.stroke();
  ctx.strokeStyle = gold(ctx, s.x, s.y, s.x + s.w, s.y + s.h); ctx.lineWidth = lw; ctx.stroke();
  ctx.restore();
}

function ingot(ctx, x, y, s, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s);
  const g = gold(ctx, -0.5, -0.4, 0.5, 0.3);
  ctx.fillStyle = g; ctx.strokeStyle = '#9a6410'; ctx.lineWidth = 0.025;
  // thân thuyền
  ctx.beginPath(); ctx.moveTo(-0.5, -0.12);
  ctx.quadraticCurveTo(-0.45, 0.3, 0, 0.3); ctx.quadraticCurveTo(0.45, 0.3, 0.5, -0.12);
  ctx.quadraticCurveTo(0, 0.02, -0.5, -0.12); ctx.closePath();
  shadow(ctx, 0.12, 0.05, 0.4); ctx.fill(); noShadow(ctx); ctx.stroke();
  // hai mép vểnh
  for (const sd of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(sd * 0.36, -0.13, 0.17, 0.08, sd * 0.35, 0, TAU); ctx.fill(); ctx.stroke();
  }
  // gù giữa
  const g2 = ctx.createRadialGradient(-0.06, -0.2, 0.02, 0, -0.12, 0.22);
  g2.addColorStop(0, '#fff6c8'); g2.addColorStop(0.6, '#f3c443'); g2.addColorStop(1, '#c28a1c');
  ctx.fillStyle = g2; ctx.beginPath(); ctx.ellipse(0, -0.13, 0.2, 0.15, 0, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.ellipse(-0.07, -0.2, 0.06, 0.03, -0.4, 0, TAU); ctx.fill();
  ctx.restore();
}
function fruit(ctx, kind, x, y, r) {
  ctx.save(); ctx.translate(x, y);
  const rg = (a, b, c) => { const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r * 1.05); g.addColorStop(0, a); g.addColorStop(0.55, b); g.addColorStop(1, c); return g; };
  shadow(ctx, r * 0.3, r * 0.12, 0.35);
  if (kind === 'cau') { // mãng cầu: tròn, vảy
    ctx.fillStyle = rg('#c9e89a', '#7fb848', '#3f7a25'); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); noShadow(ctx);
    ctx.strokeStyle = 'rgba(40,80,20,.45)'; ctx.lineWidth = r * 0.04;
    for (let yy = -0.7; yy <= 0.7; yy += 0.35) for (let xx = -0.7; xx <= 0.7; xx += 0.35) {
      if (xx * xx + yy * yy > 0.7) continue;
      ctx.beginPath(); ctx.arc(xx * r + (Math.round(yy / 0.35) % 2 ? r * 0.17 : 0), yy * r, r * 0.15, 0, Math.PI); ctx.stroke();
    }
  } else if (kind === 'dua') { // dừa xanh
    ctx.fillStyle = rg('#a6d46a', '#4f9a33', '#2c5e1d'); ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.92, 0, 0, TAU); ctx.fill(); noShadow(ctx);
    ctx.fillStyle = '#6b4a2b'; ctx.beginPath(); ctx.ellipse(0, -r * 0.8, r * 0.16, r * 0.1, 0, 0, TAU); ctx.fill();
  } else if (kind === 'du') { // đu đủ
    ctx.rotate(-0.5);
    ctx.fillStyle = rg('#ffd08a', '#f7922f', '#c25a12'); ctx.beginPath(); ctx.ellipse(0, 0, r * 1.25, r * 0.78, 0, 0, TAU); ctx.fill(); noShadow(ctx);
    ctx.fillStyle = '#7da23a'; ctx.beginPath(); ctx.ellipse(-r * 1.2, 0, r * 0.12, r * 0.18, 0, 0, TAU); ctx.fill();
  } else if (kind === 'xoai') { // xoài
    ctx.rotate(0.4);
    ctx.fillStyle = rg('#fff3a0', '#ffd23a', '#d99a10'); ctx.beginPath();
    ctx.moveTo(0, -r); ctx.bezierCurveTo(r * 0.95, -r * 0.95, r * 1.0, r * 0.7, 0, r * 0.98); ctx.bezierCurveTo(-r * 0.9, r * 0.9, -r * 0.7, -r * 0.6, 0, -r);
    ctx.fill(); noShadow(ctx);
  } else { // quýt
    ctx.fillStyle = rg('#ffc46b', '#ff8a1f', '#c9530b'); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); noShadow(ctx);
    leaf(ctx, 0, -r * 0.9, r * 0.8, -0.6, '#4f8a2a');
  }
  noShadow(ctx);
  ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.4, r * 0.25, r * 0.14, -0.6, 0, TAU); ctx.fill();
  ctx.restore();
}
function garland(ctx, x0, x1, y, sag, n, s) {
  ctx.save();
  ctx.strokeStyle = '#e9b53c'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.quadraticCurveTo((x0 + x1) / 2, y + sag * 2, x1, y); ctx.stroke();
  ctx.restore();
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1), px = x0 + (x1 - x0) * t, py = y + sag * 2 * 2 * t * (1 - t);
    lantern(ctx, px, py, py + s * 0.85, s * (i % 2 ? 1 : 0.85), { label: i % 2 ? 'Tết' : '' });
  }
}
function perforate(ctx, x, y, w, h, r, col) {
  ctx.save(); ctx.fillStyle = col; ctx.beginPath();
  const step = r * 3;
  for (let px = x + step / 2; px < x + w; px += step) { ctx.moveTo(px + r, y); ctx.arc(px, y, r, 0, TAU); ctx.moveTo(px + r, y + h); ctx.arc(px, y + h, r, 0, TAU); }
  for (let py = y + step / 2; py < y + h; py += step) { ctx.moveTo(x + r, py); ctx.arc(x, py, r, 0, TAU); ctx.moveTo(x + w + r, py); ctx.arc(x + w, py, r, 0, TAU); }
  ctx.fill(); ctx.restore();
}
function postmark(ctx, x, y, r, top, mid, col) {
  ctx.save(); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.globalAlpha = 0.75; ctx.lineWidth = r * 0.05;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.66, 0, TAU); ctx.stroke();
  ctx.font = `700 ${r * 0.2}px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const chars = [...top], span = Math.PI * 0.75;
  chars.forEach((c, i) => { const a = -Math.PI / 2 - span / 2 + span * (i + 0.5) / chars.length; ctx.save(); ctx.translate(x + Math.cos(a) * r * 0.83, y + Math.sin(a) * r * 0.83); ctx.rotate(a + Math.PI / 2); ctx.fillText(c, 0, 0); ctx.restore(); });
  ctx.font = `700 ${r * 0.3}px ${SERIF}`; ctx.fillText(mid, x, y);
  ctx.lineWidth = r * 0.04;
  for (let k = 0; k < 4; k++) { ctx.beginPath(); const yy = y - r * 0.45 + k * r * 0.3; ctx.moveTo(x + r * 1.1, yy); for (let t = 0; t <= 1; t += 0.1) ctx.lineTo(x + r * 1.1 + t * r * 2.2, yy + Math.sin(t * TAU * 1.5) * r * 0.06); ctx.stroke(); }
  ctx.restore();
}
function chrys(ctx, x, y, r, col) { // cúc vạn thọ
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = col; shadow(ctx, r * 0.3, r * 0.1, 0.25);
  ctx.beginPath(); for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; ctx.moveTo(0, 0); ctx.ellipse(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.45, r * 0.16, a, 0, TAU); } ctx.fill(); noShadow(ctx);
  ctx.fillStyle = 'rgba(160,60,0,.25)'; ctx.beginPath(); ctx.arc(0, 0, r * 0.35, 0, TAU); ctx.fill();
  ctx.fillStyle = col; ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + 0.3; ctx.moveTo(0, 0); ctx.ellipse(Math.cos(a) * r * 0.22, Math.sin(a) * r * 0.22, r * 0.22, r * 0.1, a, 0, TAU); } ctx.fill();
  ctx.restore();
}
function bush(ctx, seed, x, y, w, h) { // giỏ hoa chợ Tết
  const rnd = rng(seed);
  ctx.save();
  const bg = ctx.createLinearGradient(0, y, 0, y + h);
  bg.addColorStop(0, '#b77a3e'); bg.addColorStop(1, '#7a4a22');
  ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(x - w * 0.42, y); ctx.lineTo(x + w * 0.42, y); ctx.lineTo(x + w * 0.32, y + h); ctx.lineTo(x - w * 0.32, y + h); ctx.closePath();
  shadow(ctx, 20, 8, 0.35); ctx.fill(); noShadow(ctx);
  ctx.strokeStyle = 'rgba(60,30,10,.35)'; ctx.lineWidth = 3;
  for (let k = 1; k < 5; k++) { const yy = y + h * k / 5; ctx.beginPath(); ctx.moveTo(x - w * 0.42 + w * 0.1 * k / 5, yy); ctx.lineTo(x + w * 0.42 - w * 0.1 * k / 5, yy); ctx.stroke(); }
  ctx.fillStyle = '#d62828'; ctx.fillRect(x - w * 0.44, y - 6, w * 0.88, 16);
  const items = [];
  for (let i = 0; i < 26; i++) { const a = Math.PI + rnd() * Math.PI, d = Math.sqrt(rnd()); items.push([x + Math.cos(a) * w * 0.42 * d, y + Math.sin(a) * w * 0.32 * d, rnd()]); }
  items.sort((a, b) => a[1] - b[1]);
  for (const [px, py, t] of items) {
    if (t < 0.25) leaf(ctx, px, py, 30, rnd() * TAU, '#4f8a2a');
    else if (t < 0.6) chrys(ctx, px, py, 26 + rnd() * 8, t < 0.42 ? '#ffb020' : '#ff7a1a');
    else flower(ctx, px, py, 20 + rnd() * 6, t < 0.8 ? 'dao' : 'mai', rnd() * TAU);
  }
  ctx.restore();
}

/* ---------------- 20 mẫu ---------------- */
const gT = (o) => ({ fill: 'gold', font: SERIF, weight: 700, ...o });

export const TEMPLATES = [
  {
    id: 'do-vang', name: 'Đỏ Vàng', aspect: '4:5', W: 1080, H: 1350,
    phBase: '#8c1416', ph: 'rgba(255,226,170,.16)', phInk: '#ffe1a0',
    slots: [{ x: 200, y: 330, w: 680, h: 820, shape: 'arch', r: 22 }],
    texts: [
      gT({ id: 'title', label: 'Lời chúc', default: 'Chúc Mừng Năm Mới', editable: true, x: 540, y: 178, size: 94, maxW: 700 }),
      gT({ id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 540, y: 1252, size: 52, maxW: 520, italic: true }),
    ],
    bg(ctx) {
      const g = ctx.createRadialGradient(540, 660, 60, 540, 660, 920);
      g.addColorStop(0, '#da3a26'); g.addColorStop(0.55, '#b0151a'); g.addColorStop(1, '#690708');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1350);
      lattice(ctx, 1080, 1350, 72, 'rgba(255,205,110,.06)');
      rays(ctx, 540, 740, 900, 40, 'rgba(255,214,120,.2)');
      cloud(ctx, 120, 1250, 110, '#b3161a', '#f2c14e');
      cloud(ctx, 960, 1255, 110, '#b3161a', '#f2c14e', true);
      ctx.strokeStyle = gold(ctx, 0, 0, 1080, 1350); ctx.lineWidth = 6; ctx.strokeRect(28, 28, 1024, 1294);
      ctx.lineWidth = 2; ctx.strokeRect(42, 42, 996, 1266);
      slotShadow(ctx, this.slots[0], 40, 16, 0.5, '#5a0505');
    },
    fg(ctx) {
      const s = this.slots[0];
      goldFrame(ctx, s, 6, 10); goldFrame(ctx, s, 22, 2.5);
      branch(ctx, 11, { x: -40, y: 560, ang: -0.42, len: 400, w: 18, fr: 26, kind: 'mai', curl: 0.3, depth: 2, density: 0.5 });
      branch(ctx, 12, { x: 1120, y: 1130, ang: Math.PI + 0.42, len: 400, w: 18, fr: 28, kind: 'mai', curl: -0.3 });
      lantern(ctx, 112, 0, 228, 118, { label: 'Phúc' });
      lantern(ctx, 968, 0, 262, 126, { label: 'Lộc' });
      coin(ctx, 262, 1254, 22); coin(ctx, 818, 1254, 22);
    },
  },
  {
    id: 'dao-hong', name: 'Đào Hồng', aspect: '1:1', W: 1080, H: 1080,
    ph: 'rgba(255,255,255,.55)', phInk: '#d6336c',
    slots: [{ x: 295, y: 150, w: 490, h: 490, shape: 'circle' }],
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Tết Sum Vầy', editable: true, x: 540, y: 800, size: 124, font: SERIF, italic: true, weight: 700, fill: '#d81b60', stroke: '#ffffff', strokeW: 0.1, shadow: 'rgba(160,20,70,.35)', maxW: 860 },
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 540, y: 915, size: 40, font: SANS, weight: 600, fill: '#ad1457', spacing: 0.18, upper: true, maxW: 820 },
    ],
    bg(ctx) {
      const g = ctx.createLinearGradient(0, 0, 1080, 1080);
      g.addColorStop(0, '#fff6f8'); g.addColorStop(1, '#ffcfdc');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1080);
      const rnd = rng(21);
      for (let i = 0; i < 16; i++) {
        ctx.fillStyle = `rgba(255,255,255,${0.25 + rnd() * 0.3})`;
        ctx.beginPath(); ctx.arc(rnd() * 1080, rnd() * 1080, 30 + rnd() * 90, 0, TAU); ctx.fill();
      }
      for (let i = 0; i < 34; i++) petalBit(ctx, rnd() * 1080, rnd() * 1080, 10 + rnd() * 14, rnd() * TAU, `rgba(244,114,160,${0.3 + rnd() * 0.4})`);
      ctx.fillStyle = 'rgba(255,170,200,.35)'; ctx.beginPath(); ctx.arc(540, 395, 300, 0, TAU); ctx.fill();
      slotShadow(ctx, this.slots[0], 40, 16, 0.3, '#fff');
    },
    fg(ctx) {
      const s = this.slots[0];
      slotFrame(ctx, s, 8, 16, '#ffffff'); slotFrame(ctx, s, 26, 3, '#f48fb1');
      branch(ctx, 23, { x: 1130, y: 40, ang: Math.PI - 0.55, len: 460, w: 18, fr: 32, kind: 'dao', curl: -0.4 });
      branch(ctx, 24, { x: -50, y: 700, ang: -0.75, len: 380, w: 16, fr: 30, kind: 'dao', curl: 0.4 });
      const rnd = rng(25);
      for (let i = 0; i < 10; i++) sparkle(ctx, 80 + rnd() * 920, 680 + rnd() * 360, 8 + rnd() * 10, 'rgba(255,255,255,.9)');
    },
  },
  {
    id: 'phao-hoa', name: 'Pháo Hoa', aspect: '9:16', W: 1080, H: 1920,
    phBase: '#1c2160', ph: 'rgba(255,255,255,.1)', phInk: '#ffe08a',
    slots: [{ x: 130, y: 480, w: 820, h: 1000, shape: 'round', r: 44 }],
    texts: [
      gT({ id: 'title', label: 'Lời chúc', default: 'Chúc Mừng Năm Mới', editable: true, x: 540, y: 270, size: 108, maxW: 800 }),
      gT({ id: 'sub', label: 'Dòng phụ', default: 'An Khang Thịnh Vượng', editable: true, x: 540, y: 1655, size: 80, italic: true, maxW: 860 }),
      { id: 'year', default: 'Xuân Đinh Mùi · 2027', x: 540, y: 385, size: 40, font: SANS, weight: 600, fill: '#ffe8a8', spacing: 0.2, upper: true, maxW: 800 },
    ],
    bg(ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, 1920);
      g.addColorStop(0, '#050926'); g.addColorStop(0.5, '#141a55'); g.addColorStop(1, '#3a1d5c');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1920);
      const rnd = rng(31);
      for (let i = 0; i < 220; i++) { ctx.fillStyle = `rgba(255,255,255,${0.2 + rnd() * 0.6})`; ctx.beginPath(); ctx.arc(rnd() * 1080, rnd() * 1920, 0.8 + rnd() * 2, 0, TAU); ctx.fill(); }
      firework(ctx, 210, 150, 230, '#ffd166', 1); firework(ctx, 900, 130, 200, '#ff6b9a', 2);
      firework(ctx, 540, 60, 150, '#b39dfb', 3); firework(ctx, 140, 1560, 200, '#ff8a5b', 4);
      firework(ctx, 960, 1580, 190, '#7bdff2', 5); firework(ctx, 540, 1830, 170, '#ffd166', 6);
      cloud(ctx, 120, 1850, 140, '#232466', '#e9b949'); cloud(ctx, 960, 1860, 140, '#232466', '#e9b949', true);
      slotShadow(ctx, this.slots[0], 60, 20, 0.6);
    },
    fg(ctx) {
      const s = this.slots[0];
      goldFrame(ctx, s, 14, 5);
      lantern(ctx, 70, 0, 520, 104, { label: 'Tết', glow: true });
      lantern(ctx, 1010, 0, 600, 110, { label: 'Xuân', glow: true });
      const rnd = rng(33);
      for (let i = 0; i < 14; i++) sparkle(ctx, 60 + rnd() * 960, 1500 + rnd() * 80, 6 + rnd() * 12, 'rgba(255,236,170,.9)');
      sparkle(ctx, s.x + 8, s.y + 8, 30, '#fff1c1'); sparkle(ctx, s.x + s.w - 8, s.y + s.h - 8, 30, '#fff1c1');
    },
  },
  {
    id: 'polaroid', name: 'Polaroid', aspect: '4:5', W: 1080, H: 1350,
    ph: 'rgba(196,40,40,.08)', phInk: '#b8322a',
    slots: [
      { x: 90, y: 360, w: 480, h: 520, shape: 'rect', rot: -6 },
      { x: 520, y: 600, w: 460, h: 500, shape: 'rect', rot: 5 },
    ],
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Tết Sum Vầy', editable: true, x: 540, y: 165, size: 128, font: SERIF, italic: true, weight: 700, fill: '#c62828', shadow: 'rgba(120,20,20,.3)', maxW: 860 },
      { id: 'cap', label: 'Chú thích', default: 'Xuân Đinh Mùi 2027', editable: true, x: 724, y: 1162, size: 44, font: SERIF, italic: true, weight: 400, fill: '#5d4037', maxW: 420, rot: 5 },
      { id: 'sub', default: 'An Khang · Thịnh Vượng', x: 540, y: 262, size: 32, font: SANS, weight: 600, fill: '#9a6b2f', spacing: 0.22, upper: true, maxW: 760 },
    ],
    bg(ctx) {
      ctx.fillStyle = '#fbf3e4'; ctx.fillRect(0, 0, 1080, 1350);
      const rnd = rng(41);
      for (let i = 0; i < 2600; i++) { ctx.fillStyle = `rgba(120,90,50,${rnd() * 0.08})`; ctx.fillRect(rnd() * 1080, rnd() * 1350, 2, 2); }
      ctx.fillStyle = 'rgba(230,80,60,.1)'; ctx.beginPath(); ctx.arc(540, 190, 190, 0, TAU); ctx.fill();
      for (let i = 0; i < 16; i++) flower(ctx, rnd() * 1080, 300 + rnd() * 1050, 10 + rnd() * 8, 'mai', rnd() * TAU, false);
    },
    under(ctx, i) {
      const s = this.slots[i];
      ctx.save(); slotT(ctx, s);
      ctx.fillStyle = '#fffdf8'; shadow(ctx, 28, 12, 0.32);
      ctx.fillRect(s.x - 24, s.y - 24, s.w + 48, s.h + 130); noShadow(ctx);
      ctx.restore();
    },
    fg(ctx) {
      const tape = (x, y, w, a) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(a);
        ctx.fillStyle = 'rgba(230,70,60,.55)'; shadow(ctx, 6, 2, 0.15); ctx.fillRect(-w / 2, -20, w, 40); noShadow(ctx);
        ctx.fillStyle = 'rgba(255,215,90,.7)'; for (let k = -w / 2 + 8; k < w / 2; k += 22) { ctx.beginPath(); ctx.arc(k, 0, 4, 0, TAU); ctx.fill(); }
        ctx.restore();
      };
      tape(330, 345, 170, -0.15); tape(760, 588, 150, 0.12);
      branch(ctx, 43, { x: 1130, y: 470, ang: Math.PI - 0.05, len: 300, w: 16, fr: 26, kind: 'mai', curl: -0.5 });
      lixi(ctx, 150, 1180, 130, 190, -0.28); lixi(ctx, 290, 1215, 120, 175, 0.12, 'Phúc');
      coin(ctx, 400, 1275, 24); coin(ctx, 60, 1060, 20);
    },
  },
  {
    id: 'luoi-4', name: 'Bốn Khung', aspect: '4:5', W: 1080, H: 1350,
    ph: 'rgba(255,226,170,.14)', phInk: '#ffe1a0',
    slots: [
      { x: 70, y: 290, w: 460, h: 470, shape: 'round', r: 20 }, { x: 550, y: 290, w: 460, h: 470, shape: 'round', r: 20 },
      { x: 70, y: 780, w: 460, h: 470, shape: 'round', r: 20 }, { x: 550, y: 780, w: 460, h: 470, shape: 'round', r: 20 },
    ],
    texts: [
      gT({ id: 'title', label: 'Lời chúc', default: 'Vạn Sự Như Ý', editable: true, x: 540, y: 140, size: 100, maxW: 640 }),
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 540, y: 228, size: 36, font: SANS, weight: 600, fill: '#ffe3a3', spacing: 0.2, upper: true, maxW: 640 },
      { id: 'foot', default: 'An Khang Thịnh Vượng', x: 540, y: 1300, size: 32, font: SERIF, italic: true, weight: 700, fill: '#ffd98a', maxW: 700 },
    ],
    bg(ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, 1350);
      g.addColorStop(0, '#b8161d'); g.addColorStop(1, '#7c0a0f');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1350);
      lattice(ctx, 1080, 1350, 60, 'rgba(255,205,110,.08)');
      for (const s of this.slots) slotShadow(ctx, s, 26, 10, 0.5, '#4a0303');
    },
    fg(ctx) {
      for (const s of this.slots) goldFrame(ctx, s, 3, 5);
      lantern(ctx, 90, 0, 120, 92, { label: 'Phúc' }); lantern(ctx, 990, 0, 120, 92, { label: 'Lộc' });
      ctx.save();
      const mg = ctx.createRadialGradient(530, 750, 10, 540, 770, 104);
      mg.addColorStop(0, '#e2352a'); mg.addColorStop(1, '#8e0c10');
      ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(540, 770, 104, 0, TAU);
      shadow(ctx, 30, 10, 0.5); ctx.fill(); noShadow(ctx);
      ctx.strokeStyle = gold(ctx, 440, 670, 640, 870); ctx.lineWidth = 10; ctx.stroke();
      ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(540, 770, 88, 0, TAU); ctx.stroke();
      ctx.restore();
      goat(ctx, 540, 790, 118);
      for (const [x, y, a] of [[70, 290, 0.4], [1010, 290, 2.6], [70, 1250, -0.7], [1010, 1250, -2.4]]) flower(ctx, x, y, 26, 'mai', a);
    },
  },
  {
    id: 'de-vang', name: 'Dê Vàng', aspect: '4:5', W: 1080, H: 1350,
    ph: 'rgba(255,255,255,.55)', phInk: '#c1121f',
    slots: [{ x: 110, y: 280, w: 860, h: 780, shape: 'round', r: 56 }],
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Phát Tài Phát Lộc', editable: true, x: 540, y: 160, size: 98, font: SERIF, weight: 700, fill: '#c1121f', stroke: '#fff6d8', strokeW: 0.16, shadow: 'rgba(120,40,0,.4)', maxW: 900 },
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 650, y: 1165, size: 54, font: SERIF, italic: true, weight: 700, fill: '#a4161a', maxW: 540 },
      { id: 'tag', default: 'Năm con Dê · 2027', x: 650, y: 1243, size: 30, font: SANS, weight: 600, fill: '#8a4b08', spacing: 0.16, upper: true, maxW: 520 },
    ],
    bg(ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, 1350);
      g.addColorStop(0, '#fff0c2'); g.addColorStop(1, '#ffc24d');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1350);
      rays(ctx, 540, 640, 1100, 44, 'rgba(255,255,255,.4)');
      cloud(ctx, 980, 1290, 120, '#ffe08a', '#d9851a', true);
      const rnd = rng(61);
      for (let i = 0; i < 18; i++) sparkle(ctx, rnd() * 1080, rnd() * 1350, 6 + rnd() * 12, 'rgba(255,255,255,.8)');
      slotShadow(ctx, this.slots[0], 40, 16, 0.35, '#fff');
    },
    fg(ctx) {
      const s = this.slots[0];
      slotFrame(ctx, s, 8, 16, '#ffffff'); slotFrame(ctx, s, 18, 4, '#d62828');
      branch(ctx, 62, { x: 1120, y: 200, ang: Math.PI - 0.25, len: 360, w: 16, fr: 30, kind: 'mai', curl: -0.5 });
      coin(ctx, 1010, 1300, 26); coin(ctx, 60, 230, 24);
      lixi(ctx, 1000, 1010, 100, 150, 0.25);
      goat(ctx, 190, 1075, 230, { body: true, coin: true });
    },
  },
  {
    id: 'banh-chung', name: 'Bánh Chưng', aspect: '1:1', W: 1080, H: 1080,
    phBase: '#1f5a30', ph: 'rgba(240,255,230,.1)', phInk: '#f6e7b0',
    slots: [
      { x: 60, y: 190, w: 560, h: 740, shape: 'round', r: 30 },
      { x: 650, y: 190, w: 370, h: 360, shape: 'round', r: 30 },
      { x: 650, y: 570, w: 370, h: 360, shape: 'round', r: 30 },
    ],
    texts: [
      gT({ id: 'title', label: 'Lời chúc', default: 'Tết Sum Vầy', editable: true, x: 540, y: 105, size: 96, maxW: 720 }),
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 360, y: 1008, size: 46, font: SERIF, italic: true, weight: 700, fill: '#f6e7b0', maxW: 560 },
    ],
    bg(ctx) {
      const g = ctx.createRadialGradient(540, 500, 80, 540, 540, 800);
      g.addColorStop(0, '#2f7a43'); g.addColorStop(1, '#123a1f');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1080);
      const bigLeaf = (x, y, l, a) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(a);
        ctx.fillStyle = 'rgba(120,190,100,.18)'; ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(l * 0.5, -l * 0.3, l, 0); ctx.quadraticCurveTo(l * 0.5, l * 0.3, 0, 0); ctx.fill();
        ctx.strokeStyle = 'rgba(200,240,180,.16)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(l, 0); ctx.stroke();
        ctx.lineWidth = 1.5;
        for (let k = 0.1; k < 0.9; k += 0.06) { ctx.beginPath(); ctx.moveTo(l * k, 0); ctx.lineTo(l * (k + 0.08), -l * 0.12 * Math.sin(k * Math.PI)); ctx.moveTo(l * k, 0); ctx.lineTo(l * (k + 0.08), l * 0.12 * Math.sin(k * Math.PI)); ctx.stroke(); }
        ctx.restore();
      };
      bigLeaf(-60, -40, 620, 0.6); bigLeaf(1140, 1120, 640, Math.PI + 0.6); bigLeaf(1140, -60, 520, Math.PI - 0.7); bigLeaf(-80, 1140, 480, -0.7);
      ctx.strokeStyle = 'rgba(246,231,176,.5)'; ctx.lineWidth = 2; ctx.strokeRect(24, 24, 1032, 1032);
      for (const s of this.slots) slotShadow(ctx, s, 26, 10, 0.5);
    },
    fg(ctx) {
      for (const s of this.slots) slotFrame(ctx, s, 6, 8, '#f6edd3');
      banhChung(ctx, 910, 960, 190, -0.12);
      branch(ctx, 72, { x: -40, y: 1100, ang: -1.1, len: 260, w: 14, fr: 26, kind: 'dao', curl: 0.4, depth: 1 });
      for (const [x, y] of [[90, 80], [990, 80]]) { flower(ctx, x, y, 30, 'mai', x / 100); }
    },
  },
  {
    id: 'cau-doi', name: 'Câu Đối', aspect: '4:5', W: 1080, H: 1350,
    ph: 'rgba(255,226,170,.14)', phInk: '#ffe1a0',
    slots: [{ x: 255, y: 250, w: 570, h: 850, shape: 'round', r: 14 }],
    texts: [
      gT({ id: 'banner', label: 'Hoành phi', default: 'Xuân Đinh Mùi', editable: true, x: 540, y: 135, size: 70, maxW: 540 }),
      gT({ id: 'title', label: 'Lời chúc', default: 'Chúc Mừng Năm Mới', editable: true, x: 540, y: 1205, size: 64, maxW: 600, italic: true }),
    ],
    bg(ctx) {
      const g = ctx.createRadialGradient(540, 600, 80, 540, 675, 900);
      g.addColorStop(0, '#9d1015'); g.addColorStop(1, '#4a0507');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1350);
      const rnd = rng(81);
      ctx.globalAlpha = 0.14;
      for (let i = 0; i < 7; i++) cloud(ctx, 100 + rnd() * 880, 200 + rnd() * 1000, 70 + rnd() * 40, '#7a0a0e', '#f2c14e', rnd() < 0.5);
      ctx.globalAlpha = 1;
      slotShadow(ctx, this.slots[0], 40, 16, 0.6);
      ctx.save();
      ctx.fillStyle = '#b3141c'; shadow(ctx, 20, 8, 0.45);
      ctx.beginPath(); rr(ctx, 230, 70, 620, 130, 12); ctx.fill(); noShadow(ctx);
      ctx.strokeStyle = gold(ctx, 230, 70, 850, 200); ctx.lineWidth = 5; ctx.beginPath(); rr(ctx, 240, 80, 600, 110, 8); ctx.stroke();
      ctx.restore();
    },
    fg(ctx) {
      goldFrame(ctx, this.slots[0], 6, 8);
      scroll(ctx, 28, 255, 190, 870, ['An', 'Khang', 'Thịnh', 'Vượng'], 64);
      scroll(ctx, 862, 255, 190, 870, ['Vạn', 'Sự', 'Như', 'Ý'], 64);
      lantern(ctx, 120, 0, 120, 96, { label: 'Phúc' }); lantern(ctx, 960, 0, 120, 96, { label: 'Lộc' });
      branch(ctx, 82, { x: 1120, y: 1390, ang: -Math.PI + 0.45, len: 240, w: 14, fr: 24, kind: 'mai', curl: 0.3, depth: 1 });
      branch(ctx, 83, { x: -40, y: 1390, ang: -0.45, len: 240, w: 14, fr: 24, kind: 'dao', curl: -0.3, depth: 1 });
    },
  },
  {
    id: 'kem', name: 'Tối Giản', aspect: '4:5', W: 1080, H: 1350,
    phBase: '#ece3d2', ph: 'rgba(160,120,60,.06)', phInk: '#9c2b23',
    slots: [{ x: 90, y: 90, w: 900, h: 960, shape: 'rect' }],
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Xuân 2027', editable: true, x: 90, y: 1215, size: 116, font: SERIF, italic: true, weight: 400, fill: '#9c2b23', align: 'left', maxW: 560 },
      { id: 'sub', label: 'Dòng phụ', default: 'An Khang Thịnh Vượng', editable: true, x: 880, y: 1215, size: 30, font: SANS, weight: 600, fill: '#6b5a45', align: 'right', spacing: 0.2, upper: true, wrap: true, lineH: 1.5, maxW: 300 },
    ],
    bg(ctx) {
      ctx.fillStyle = '#f6f0e4'; ctx.fillRect(0, 0, 1080, 1350);
      const rnd = rng(91);
      for (let i = 0; i < 1800; i++) { ctx.fillStyle = `rgba(110,90,60,${rnd() * 0.06})`; ctx.fillRect(rnd() * 1080, rnd() * 1350, 2, 2); }
      slotShadow(ctx, this.slots[0], 30, 12, 0.22);
    },
    fg(ctx) {
      slotFrame(ctx, this.slots[0], 18, 1.5, '#b8924a');
      ctx.fillStyle = '#b8924a'; ctx.fillRect(90, 1110, 900, 1.5);
      seal(ctx, 950, 1215, 76, 'Tết');
      branch(ctx, 92, { x: 1130, y: 30, ang: Math.PI - 0.6, len: 280, w: 12, fr: 24, kind: 'mai', curl: -0.4, depth: 1, density: 0.5 });
    },
  },
  {
    id: 'tim-hong', name: 'Trái Tim', aspect: '1:1', W: 1080, H: 1080,
    ph: 'rgba(255,255,255,.4)', phInk: '#c2185b',
    slots: [{ x: 250, y: 140, w: 580, h: 560, shape: 'heart' }],
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Năm Mới Hạnh Phúc', editable: true, x: 540, y: 830, size: 88, font: SERIF, italic: true, weight: 700, fill: '#ffffff', shadow: 'rgba(120,0,40,.55)', maxW: 860 },
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 540, y: 930, size: 38, font: SANS, weight: 600, fill: '#fff0f4', spacing: 0.2, upper: true, maxW: 760 },
    ],
    bg(ctx) {
      const g = ctx.createLinearGradient(0, 0, 1080, 1080);
      g.addColorStop(0, '#ff9fb4'); g.addColorStop(0.55, '#ef476f'); g.addColorStop(1, '#b5174a');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1080);
      const rnd = rng(101);
      for (let i = 0; i < 18; i++) {
        const s = 30 + rnd() * 60;
        ctx.fillStyle = `rgba(255,255,255,${0.08 + rnd() * 0.12})`;
        ctx.beginPath(); heartPath(ctx, rnd() * 1080 - s / 2, rnd() * 1080 - s / 2, s, s); ctx.fill();
      }
      for (let i = 0; i < 26; i++) petalBit(ctx, rnd() * 1080, rnd() * 1080, 10 + rnd() * 12, rnd() * TAU, `rgba(255,220,232,${0.4 + rnd() * 0.4})`);
      slotShadow(ctx, this.slots[0], 40, 18, 0.4, '#fff');
    },
    fg(ctx) {
      const s = this.slots[0];
      slotFrame(ctx, s, 0, 14, '#ffffff');
      branch(ctx, 103, { x: -50, y: 560, ang: -0.45, len: 330, w: 16, fr: 30, kind: 'dao', curl: 0.5 });
      branch(ctx, 104, { x: 1130, y: 120, ang: Math.PI - 0.15, len: 300, w: 15, fr: 28, kind: 'mai', curl: -0.55 });
      lixi(ctx, 940, 760, 120, 175, 0.22); lixi(ctx, 130, 1000, 100, 145, -0.3, 'Phúc');
      const rnd = rng(105);
      for (let i = 0; i < 10; i++) sparkle(ctx, 60 + rnd() * 960, 60 + rnd() * 960, 6 + rnd() * 10, 'rgba(255,255,255,.85)');
    },
  },
  {
    id: 'gia-dinh', name: 'Đoàn Viên', aspect: '4:5', W: 1080, H: 1350,
    phBase: '#8c1416', ph: 'rgba(255,226,170,.16)', phInk: '#ffe1a0',
    slots: [
      { x: 70, y: 300, w: 940, h: 560, shape: 'round', r: 36 },
      { x: 75, y: 935, w: 210, h: 210, shape: 'circle' }, { x: 315, y: 935, w: 210, h: 210, shape: 'circle' },
      { x: 555, y: 935, w: 210, h: 210, shape: 'circle' }, { x: 795, y: 935, w: 210, h: 210, shape: 'circle' },
    ],
    texts: [
      gT({ id: 'title', label: 'Lời chúc', default: 'Tết Đoàn Viên', editable: true, x: 540, y: 205, size: 96, maxW: 760 }),
      gT({ id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 540, y: 1250, size: 50, italic: true, maxW: 600 }),
    ],
    bg(ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, 1350);
      g.addColorStop(0, '#cf2a1f'); g.addColorStop(1, '#7d0b10');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1350);
      rays(ctx, 540, 600, 1000, 48, 'rgba(255,210,120,.14)');
      cloud(ctx, 110, 1260, 100, '#a3121a', '#f2c14e'); cloud(ctx, 970, 1260, 100, '#a3121a', '#f2c14e', true);
      for (const s of this.slots) slotShadow(ctx, s, 26, 10, 0.5, '#4a0303');
    },
    fg(ctx) {
      for (const s of this.slots) goldFrame(ctx, s, 5, 6);
      garland(ctx, -30, 1110, -6, 34, 6, 62);
      branch(ctx, 111, { x: 1120, y: 360, ang: Math.PI - 0.35, len: 260, w: 14, fr: 24, kind: 'mai', curl: -0.4, depth: 1 });
    },
  },
  {
    id: 'du-xuan', name: 'Du Xuân', aspect: '9:16', W: 1080, H: 1920,
    ph: 'rgba(255,220,230,.9)', phInk: '#c2185b',
    slots: [
      { x: 80, y: 430, w: 620, h: 700, shape: 'round', r: 24, rot: -4 },
      { x: 380, y: 1120, w: 620, h: 600, shape: 'round', r: 24, rot: 4 },
    ],
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Du Xuân', editable: true, x: 540, y: 220, size: 180, font: SERIF, italic: true, weight: 700, fill: '#c2185b', stroke: '#fff', strokeW: 0.07, shadow: 'rgba(150,20,70,.35)', maxW: 900 },
      { id: 'sub', label: 'Dòng phụ', default: 'Vui Xuân Đón Tết', editable: true, x: 300, y: 1820, size: 62, font: SERIF, italic: true, weight: 700, fill: '#ad1457', maxW: 520 },
      { id: 'year', default: 'Xuân Đinh Mùi · 2027', x: 540, y: 345, size: 38, font: SANS, weight: 600, fill: '#b0436a', spacing: 0.2, upper: true, maxW: 820 },
    ],
    bg(ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, 1920);
      g.addColorStop(0, '#fff1e6'); g.addColorStop(0.5, '#ffd9e2'); g.addColorStop(1, '#ffb7c9');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1920);
      ctx.fillStyle = 'rgba(255,170,120,.35)'; ctx.beginPath(); ctx.arc(860, 300, 150, 0, TAU); ctx.fill();
      const rnd = rng(121);
      cloud(ctx, 150, 120, 130, '#ffffff', '#ffc2d1'); cloud(ctx, 940, 1000, 110, '#ffffff', '#ffc2d1', true);
      cloud(ctx, 120, 1400, 90, '#ffffff', '#ffc2d1');
      for (let i = 0; i < 40; i++) petalBit(ctx, rnd() * 1080, rnd() * 1920, 10 + rnd() * 14, rnd() * TAU, `rgba(240,98,146,${0.3 + rnd() * 0.4})`);
    },
    under(ctx, i) {
      const s = this.slots[i];
      ctx.save(); slotT(ctx, s);
      ctx.fillStyle = '#fff'; shadow(ctx, 30, 14, 0.25);
      ctx.beginPath(); shapePath(ctx, s, 16); ctx.fill();
      ctx.restore();
    },
    fg(ctx) {
      branch(ctx, 122, { x: 1130, y: 560, ang: Math.PI - 0.2, len: 330, w: 16, fr: 30, kind: 'dao', curl: -0.4 });
      branch(ctx, 123, { x: -50, y: 1500, ang: -0.35, len: 330, w: 16, fr: 30, kind: 'mai', curl: 0.4 });
      lixi(ctx, 860, 1800, 110, 160, 0.2); coin(ctx, 960, 1860, 26); coin(ctx, 720, 1860, 22);
      const rnd = rng(124);
      for (let i = 0; i < 12; i++) { const x = 40 + rnd() * 1000, y = 60 + rnd() * 1800; if (hitSlot('du-xuan', x, y) < 0) sparkle(ctx, x, y, 8 + rnd() * 10, 'rgba(255,255,255,.95)'); }
    },
  },
  {
    id: 'cho-hoa', name: 'Chợ Hoa', aspect: '1:1', W: 1080, H: 1080,
    ph: 'rgba(255,255,255,.7)', phInk: '#2e7d32',
    slots: [{ x: 290, y: 130, w: 500, h: 600, shape: 'arch', r: 20 }],
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Chợ Hoa Ngày Tết', editable: true, x: 540, y: 830, size: 76, font: SERIF, weight: 700, fill: '#c0392b', stroke: '#fff', strokeW: 0.1, shadow: 'rgba(120,30,20,.3)', maxW: 520 },
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 540, y: 920, size: 32, font: SANS, weight: 600, fill: '#2e7d32', spacing: 0.18, upper: true, maxW: 500 },
    ],
    bg(ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, 1080);
      g.addColorStop(0, '#e3f4e8'); g.addColorStop(1, '#fff1cf');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1080);
      ctx.fillStyle = 'rgba(46,125,50,.08)';
      for (let y = 20; y < 1080; y += 40) for (let x = (y / 40 % 2) * 20; x < 1080; x += 40) { ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); ctx.fill(); }
      slotShadow(ctx, this.slots[0], 30, 12, 0.25, '#fff');
    },
    fg(ctx) {
      slotFrame(ctx, this.slots[0], 8, 14, '#ffffff'); slotFrame(ctx, this.slots[0], 20, 3, '#e57373');
      ctx.save();
      ctx.strokeStyle = '#8d6e63'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-10, 10); ctx.quadraticCurveTo(540, 110, 1090, 10); ctx.stroke();
      const cols = ['#e53935', '#fbc02d', '#43a047', '#fb8c00', '#ec407a'];
      for (let i = 0; i < 15; i++) {
        const t = (i + 0.5) / 15, x = -10 + 1100 * t, y = 10 + 200 * t * (1 - t) * 1;
        ctx.fillStyle = cols[i % 5]; shadow(ctx, 6, 3, 0.2);
        ctx.beginPath(); ctx.moveTo(x - 26, y); ctx.lineTo(x + 26, y); ctx.lineTo(x, y + 52); ctx.closePath(); ctx.fill(); noShadow(ctx);
      }
      ctx.restore();
      bush(ctx, 131, 150, 890, 280, 190); bush(ctx, 132, 930, 890, 280, 190);
    },
  },
  {
    id: 'ao-dai', name: 'Áo Dài', aspect: '2:3', W: 1080, H: 1620,
    phBase: '#ece6dc', ph: 'rgba(183,28,28,.05)', phInk: '#b71c1c',
    slots: [{ x: 0, y: 0, w: 1080, h: 1240, shape: 'rect' }],
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Tết', editable: true, x: 130, y: 1420, size: 210, font: SERIF, italic: true, weight: 400, fill: '#b71c1c', align: 'left', maxW: 560 },
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 1000, y: 1420, size: 34, font: SANS, weight: 600, fill: '#5d4a3a', align: 'right', spacing: 0.18, upper: true, maxW: 500 },
    ],
    bg(ctx) {
      ctx.fillStyle = '#fbf8f3'; ctx.fillRect(0, 0, 1080, 1620);
      ctx.fillStyle = '#b71c1c'; ctx.fillRect(80, 1300, 10, 240);
      ctx.fillStyle = 'rgba(183,28,28,.06)';
      for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(1080, 1620, 120 + i * 60, Math.PI, Math.PI * 1.5); ctx.lineTo(1080, 1620); ctx.fill(); }
    },
    fg(ctx) {
      ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.fillRect(0, 1240, 1080, 6); ctx.restore();
      ctx.save();
      ctx.fillStyle = '#c62828'; ctx.beginPath(); ctx.arc(930, 1240, 92, 0, TAU); shadow(ctx, 24, 8, 0.35); ctx.fill(); noShadow(ctx);
      ctx.strokeStyle = '#fbe9d6'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(930, 1240, 78, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#fbe9d6'; ctx.font = `italic 700 56px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Xuân', 930, 1232); ctx.font = `600 20px ${SANS}`; ctx.fillText('2 0 2 7', 930, 1280);
      ctx.restore();
      branch(ctx, 141, { x: -40, y: 1660, ang: -0.5, len: 230, w: 12, fr: 22, kind: 'mai', curl: 0.4, depth: 1, density: 0.5 });
    },
  },
  {
    id: 'ngu-qua', name: 'Mâm Ngũ Quả', aspect: '1:1', W: 1080, H: 1080,
    phBase: '#8c1416', ph: 'rgba(255,226,170,.16)', phInk: '#ffe1a0',
    slots: [{ x: 330, y: 95, w: 420, h: 420, shape: 'circle' }],
    texts: [
      gT({ id: 'title', label: 'Lời chúc', default: 'Cầu Vừa Đủ Xài', editable: true, x: 540, y: 945, size: 80, maxW: 760 }),
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 540, y: 1030, size: 32, font: SANS, weight: 600, fill: '#ffe3a3', spacing: 0.2, upper: true, maxW: 700 },
    ],
    bg(ctx) {
      const g = ctx.createRadialGradient(540, 420, 60, 540, 540, 800);
      g.addColorStop(0, '#d8352a'); g.addColorStop(1, '#6e0809');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1080);
      rays(ctx, 540, 305, 800, 40, 'rgba(255,214,120,.22)');
      lattice(ctx, 1080, 1080, 72, 'rgba(255,205,110,.05)');
      slotShadow(ctx, this.slots[0], 36, 14, 0.5, '#4a0303');
    },
    fg(ctx) {
      goldFrame(ctx, this.slots[0], 6, 10); goldFrame(ctx, this.slots[0], 20, 2.5);
      lantern(ctx, 120, 0, 150, 100, { label: 'Phúc' }); lantern(ctx, 960, 0, 150, 100, { label: 'Lộc' });
      ctx.save();
      const tg = gold(ctx, 200, 760, 880, 860);
      ctx.fillStyle = tg; shadow(ctx, 30, 12, 0.5);
      ctx.beginPath(); ctx.moveTo(430, 800); ctx.lineTo(650, 800); ctx.lineTo(610, 850); ctx.lineTo(470, 850); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(540, 805, 330, 56, 0, 0, TAU); ctx.fill(); noShadow(ctx);
      ctx.strokeStyle = '#9a6410'; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = 'rgba(120,60,0,.25)'; ctx.beginPath(); ctx.ellipse(540, 798, 290, 38, 0, 0, TAU); ctx.fill();
      ctx.restore();
      fruit(ctx, 'dua', 540, 625, 96);
      fruit(ctx, 'cau', 385, 685, 80); fruit(ctx, 'du', 700, 690, 76);
      fruit(ctx, 'xoai', 470, 752, 60); fruit(ctx, 'xoai', 625, 757, 58);
      fruit(ctx, 'quyt', 290, 770, 44); fruit(ctx, 'quyt', 795, 770, 44);
      leaf(ctx, 560, 535, 64, -1.2, '#3f7a25'); leaf(ctx, 530, 535, 56, -2.0, '#4f8a2a');
      branch(ctx, 151, { x: -40, y: 1120, ang: -0.9, len: 230, w: 13, fr: 24, kind: 'mai', curl: 0.3, depth: 1 });
      branch(ctx, 152, { x: 1120, y: 1120, ang: -Math.PI + 0.9, len: 230, w: 13, fr: 24, kind: 'dao', curl: -0.3, depth: 1 });
    },
  },
  {
    id: 'giao-thua', name: 'Giao Thừa', aspect: '9:16', W: 1080, H: 1920,
    phBase: '#141838', ph: 'rgba(255,255,255,.06)', phInk: '#ffe08a',
    slots: [{ x: 150, y: 620, w: 780, h: 960, shape: 'arch', r: 30 }],
    texts: [
      gT({ id: 'clock', default: '00:00', x: 540, y: 300, size: 250, font: SANS, weight: 300, maxW: 800 }),
      { id: 'sub', label: 'Dòng phụ', default: 'Giao Thừa · Chào 2027', editable: true, x: 540, y: 480, size: 44, font: SANS, weight: 600, fill: '#ffe8a8', spacing: 0.2, upper: true, maxW: 880 },
      gT({ id: 'title', label: 'Lời chúc', default: 'Năm Mới Bình An', editable: true, x: 540, y: 1740, size: 92, italic: true, maxW: 880 }),
    ],
    bg(ctx) {
      const g = ctx.createRadialGradient(540, 300, 50, 540, 900, 1300);
      g.addColorStop(0, '#2a1f5c'); g.addColorStop(0.5, '#0c0f2e'); g.addColorStop(1, '#03040f');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1920);
      const rnd = rng(161);
      for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.6})`; ctx.beginPath(); ctx.arc(rnd() * 1080, rnd() * 1920, 0.8 + rnd() * 1.8, 0, TAU); ctx.fill(); }
      const cols = ['#ffd166', '#ff6b9a', '#7bdff2', '#b39dfb', '#ff8a5b', '#a5f28b'];
      const spots = [[160, 140, 200], [930, 170, 220], [130, 700, 150], [960, 820, 170], [110, 1300, 160], [980, 1450, 180], [200, 1880, 180], [880, 1880, 200], [540, 40, 120]];
      spots.forEach(([x, y, r], i) => firework(ctx, x, y, r, cols[i % 6], 170 + i));
      const gg = ctx.createRadialGradient(540, 300, 20, 540, 300, 420);
      gg.addColorStop(0, 'rgba(255,200,90,.25)'); gg.addColorStop(1, 'rgba(255,200,90,0)');
      ctx.fillStyle = gg; ctx.fillRect(0, 0, 1080, 760);
      slotShadow(ctx, this.slots[0], 60, 20, 0.7);
    },
    fg(ctx) {
      goldFrame(ctx, this.slots[0], 8, 6); goldFrame(ctx, this.slots[0], 24, 2);
      ctx.save(); ctx.strokeStyle = 'rgba(255,220,140,.6)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(240, 405); ctx.lineTo(840, 405); ctx.stroke(); ctx.restore();
      for (const [x, y] of [[150, 620 + 390], [930, 620 + 390]]) sparkle(ctx, x, y, 34, '#fff1c1');
      const rnd = rng(162);
      for (let i = 0; i < 16; i++) sparkle(ctx, 60 + rnd() * 960, 1610 + rnd() * 50, 6 + rnd() * 10, 'rgba(255,236,170,.9)');
    },
  },
  {
    id: 'de-chibi', name: 'Dê Chibi', aspect: '1:1', W: 1080, H: 1080,
    ph: 'rgba(255,255,255,.75)', phInk: '#e53935',
    slots: [{ x: 100, y: 210, w: 400, h: 400, shape: 'circle' }, { x: 580, y: 210, w: 400, h: 400, shape: 'circle' }],
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Vui Như Tết', editable: true, x: 540, y: 115, size: 100, font: SERIF, weight: 700, fill: '#e53935', stroke: '#fff', strokeW: 0.14, shadow: 'rgba(150,30,30,.35)', maxW: 860 },
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 540, y: 1035, size: 34, font: SANS, weight: 700, fill: '#2f7a5a', spacing: 0.2, upper: true, maxW: 760 },
    ],
    bg(ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, 1080);
      g.addColorStop(0, '#dff4ea'); g.addColorStop(1, '#fff3d6');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1080);
      const rnd = rng(171);
      for (let i = 0; i < 40; i++) { ctx.fillStyle = ['rgba(255,183,77,.35)', 'rgba(239,83,80,.25)', 'rgba(255,255,255,.8)'][i % 3]; ctx.beginPath(); ctx.arc(rnd() * 1080, rnd() * 1080, 6 + rnd() * 14, 0, TAU); ctx.fill(); }
      ctx.fillStyle = '#bfe3c9'; ctx.beginPath(); ctx.ellipse(540, 1080, 700, 170, 0, 0, TAU); ctx.fill();
      for (const s of this.slots) slotShadow(ctx, s, 30, 12, 0.25, '#fff');
    },
    fg(ctx) {
      for (const s of this.slots) { slotFrame(ctx, s, 8, 14, '#ffffff'); slotFrame(ctx, s, 20, 4, '#ffb74d'); }
      goat(ctx, 540, 720, 190, { body: true });
      goat(ctx, 170, 845, 140, { body: true, coin: true });
      goat(ctx, 910, 845, 140, { body: true });
      lixi(ctx, 330, 900, 80, 115, -0.25); lixi(ctx, 750, 905, 80, 115, 0.25, 'Phúc');
      flower(ctx, 540, 300, 34, 'mai', 0.3); flower(ctx, 540, 520, 26, 'dao', 1.1);
    },
  },
  {
    id: 'tien-vang', name: 'Tiền Vàng', aspect: '4:5', W: 1080, H: 1350,
    phBase: '#3a0708', ph: 'rgba(255,226,170,.12)', phInk: '#ffe1a0',
    slots: [{ x: 210, y: 210, w: 660, h: 660, shape: 'circle' }],
    texts: [
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 540, y: 105, size: 38, font: SANS, weight: 600, fill: '#ffd98a', spacing: 0.24, upper: true, maxW: 760 },
      gT({ id: 'title', label: 'Lời chúc', default: 'Tiền Vào Như Nước', editable: true, x: 540, y: 1235, size: 88, maxW: 900 }),
    ],
    bg(ctx) {
      const g = ctx.createRadialGradient(540, 540, 50, 540, 640, 900);
      g.addColorStop(0, '#8e1317'); g.addColorStop(0.6, '#4a0709'); g.addColorStop(1, '#1a0203');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1350);
      rays(ctx, 540, 540, 900, 60, 'rgba(255,200,90,.25)');
      const rnd = rng(181);
      for (let i = 0; i < 40; i++) sparkle(ctx, rnd() * 1080, rnd() * 1350, 4 + rnd() * 10, `rgba(255,220,140,${0.3 + rnd() * 0.6})`);
      slotShadow(ctx, this.slots[0], 50, 18, 0.7);
    },
    fg(ctx) {
      goldFrame(ctx, this.slots[0], 8, 14); goldFrame(ctx, this.slots[0], 30, 3);
      ctx.save(); ctx.strokeStyle = 'rgba(255,214,120,.5)'; ctx.setLineDash([2, 14]); ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(540, 540, 372, 0, TAU); ctx.stroke(); ctx.restore();
      for (const [x, y, r] of [[120, 1080, 34], [960, 1080, 34], [200, 1150, 26], [880, 1150, 26], [90, 300, 22], [990, 330, 26]]) coin(ctx, x, y, r);
      ingot(ctx, 330, 1010, 230, -0.12); ingot(ctx, 750, 1010, 230, 0.12); ingot(ctx, 540, 1060, 270, 0);
      branch(ctx, 182, { x: -40, y: 150, ang: 0.35, len: 260, w: 14, fr: 26, kind: 'mai', curl: 0.3, depth: 1 });
      branch(ctx, 183, { x: 1120, y: 150, ang: Math.PI - 0.35, len: 260, w: 14, fr: 26, kind: 'mai', curl: -0.3, depth: 1 });
    },
  },
  {
    id: 'cau-doi-doi', name: 'Câu Đối Đôi', aspect: '4:5', W: 1080, H: 1350,
    phBase: '#efe3cc', ph: 'rgba(178,34,34,.05)', phInk: '#b22222',
    slots: [{ x: 60, y: 260, w: 380, h: 860, shape: 'arch', r: 16 }, { x: 640, y: 260, w: 380, h: 860, shape: 'arch', r: 16 }],
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Phúc Lộc Đầy Nhà', editable: true, x: 540, y: 150, size: 88, font: SERIF, weight: 700, fill: '#b22222', shadow: 'rgba(120,20,20,.25)', maxW: 800 },
      { id: 'sub', label: 'Dòng phụ', default: 'Xuân Đinh Mùi 2027', editable: true, x: 540, y: 1225, size: 46, font: SERIF, italic: true, weight: 700, fill: '#8a5a1a', maxW: 640 },
    ],
    bg(ctx) {
      ctx.fillStyle = '#fbf1de'; ctx.fillRect(0, 0, 1080, 1350);
      const rnd = rng(191);
      for (let i = 0; i < 1600; i++) { ctx.fillStyle = `rgba(150,100,40,${rnd() * 0.06})`; ctx.fillRect(rnd() * 1080, rnd() * 1350, 2, 2); }
      ctx.strokeStyle = '#b22222'; ctx.lineWidth = 8; ctx.strokeRect(24, 24, 1032, 1302);
      ctx.strokeStyle = '#d4a63a'; ctx.lineWidth = 2; ctx.strokeRect(38, 38, 1004, 1274);
      for (const s of this.slots) slotShadow(ctx, s, 28, 12, 0.3);
    },
    fg(ctx) {
      for (const s of this.slots) { slotFrame(ctx, s, 6, 8, '#b22222'); slotFrame(ctx, s, 16, 2, '#d4a63a'); }
      scroll(ctx, 462, 300, 156, 800, ['Tết', 'Đến', 'Xuân', 'Về'], 70);
      branch(ctx, 192, { x: -40, y: 300, ang: 0.15, len: 240, w: 13, fr: 24, kind: 'dao', curl: 0.3, depth: 1 });
      branch(ctx, 193, { x: 1120, y: 300, ang: Math.PI - 0.15, len: 240, w: 13, fr: 24, kind: 'mai', curl: -0.3, depth: 1 });
      coin(ctx, 300, 1228, 20); coin(ctx, 780, 1228, 20);
    },
  },
  {
    id: 'tem-tet', name: 'Tem Tết', aspect: '4:5', W: 1080, H: 1350,
    ph: 'rgba(214,196,160,.55)', phInk: '#7b2d26',
    slots: [0, 1, 2, 3, 4, 5].map((i) => ({ x: 97 + (i % 3) * 315, y: 272 + Math.floor(i / 3) * 440, w: 256, h: 300, shape: 'rect', rot: [-2, 1.5, -1, 2, -1.5, 1][i] })),
    texts: [
      { id: 'title', label: 'Lời chúc', default: 'Tết Đinh Mùi', editable: true, x: 540, y: 140, size: 96, font: SERIF, weight: 700, fill: '#7b2d26', shadow: 'rgba(90,40,20,.25)', maxW: 780 },
      { id: 'sub', label: 'Dòng phụ', default: 'Lưu giữ khoảnh khắc Xuân 2027', editable: true, x: 540, y: 1260, size: 42, font: SERIF, italic: true, weight: 400, fill: '#5d4037', maxW: 760 },
    ],
    bg(ctx) {
      ctx.fillStyle = '#e6d5b3'; ctx.fillRect(0, 0, 1080, 1350);
      const rnd = rng(201);
      for (let i = 0; i < 3000; i++) { ctx.fillStyle = `rgba(${rnd() < 0.5 ? '90,60,30' : '255,250,235'},${rnd() * 0.1})`; ctx.fillRect(rnd() * 1080, rnd() * 1350, 2, 2); }
      ctx.strokeStyle = 'rgba(123,45,38,.5)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(240, 205); ctx.lineTo(840, 205); ctx.stroke();
    },
    under(ctx, i) {
      const s = this.slots[i], x = s.x - 22, y = s.y - 22, w = s.w + 44, h = s.h + 86;
      ctx.save(); slotT(ctx, s);
      ctx.fillStyle = '#fffaf0'; shadow(ctx, 14, 6, 0.3); ctx.fillRect(x, y, w, h); noShadow(ctx);
      perforate(ctx, x, y, w, h, 7, '#e6d5b3');
      ctx.strokeStyle = 'rgba(123,45,38,.35)'; ctx.lineWidth = 1.5; ctx.strokeRect(s.x - 6, s.y - 6, s.w + 12, s.h + 12);
      ctx.fillStyle = '#7b2d26'; ctx.textBaseline = 'middle';
      ctx.font = `700 22px ${SANS}`; ctx.textAlign = 'left'; ctx.fillText('TẾT 2027', s.x, s.y + s.h + 34);
      ctx.font = `italic 700 26px ${SERIF}`; ctx.textAlign = 'right'; ctx.fillText(['Phúc', 'Lộc', 'Thọ', 'An', 'Khang', 'Vượng'][i], s.x + s.w, s.y + s.h + 34);
      ctx.restore();
    },
    fg(ctx) {
      postmark(ctx, 830, 1135, 80, 'XUÂN ĐINH MÙI', '2027', '#5b2a86');
      branch(ctx, 202, { x: 1120, y: 60, ang: Math.PI - 0.5, len: 200, w: 12, fr: 22, kind: 'mai', curl: -0.3, depth: 1 });
      branch(ctx, 203, { x: -40, y: 60, ang: 0.5, len: 200, w: 12, fr: 22, kind: 'dao', curl: 0.3, depth: 1 });
    },
  },
];

const byId = (id) => TEMPLATES.find((t) => t.id === id) || TEMPLATES[0];

/* ---------------- ảnh trong ô ---------------- */
// Thông tin phủ kín ô: trả về kích thước ảnh đã scale và giới hạn dời (pixel mẫu)
export function coverInfo(slot, img, off) {
  const iw = img.width, ih = img.height;
  const s = clamp(off?.s || 1, 1, 4);
  const k = Math.max(slot.w / iw, slot.h / ih) * s;
  const dw = iw * k, dh = ih * k;
  const mx = Math.max(0, (dw - slot.w) / 2), my = Math.max(0, (dh - slot.h) / 2);
  return { dw, dh, mx, my, s };
}
// Ép offset trong giới hạn để ảnh luôn phủ kín ô
export function clampOffset(slot, img, off) {
  const { mx, my, s } = coverInfo(slot, img, off);
  return {
    x: clamp((off?.x || 0) * slot.w, -mx, mx) / slot.w,
    y: clamp((off?.y || 0) * slot.h, -my, my) / slot.h,
    s,
  };
}
function drawPhoto(ctx, slot, img, off) {
  const { dw, dh } = coverInfo(slot, img, off);
  const o = clampOffset(slot, img, off);
  const cx = slot.x + slot.w / 2 + o.x * slot.w, cy = slot.y + slot.h / 2 + o.y * slot.h;
  ctx.save(); slotT(ctx, slot);
  ctx.beginPath(); shapePath(ctx, slot, 0); ctx.clip();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
  ctx.restore();
}
function drawPlaceholder(ctx, T, slot, withText) {
  ctx.save(); slotT(ctx, slot);
  ctx.beginPath(); shapePath(ctx, slot, 0); ctx.clip();
  if (T.phBase) { ctx.fillStyle = T.phBase; ctx.fillRect(slot.x, slot.y, slot.w, slot.h); }
  ctx.fillStyle = T.ph || 'rgba(255,255,255,.4)'; ctx.fillRect(slot.x, slot.y, slot.w, slot.h);
  const cx = slot.x + slot.w / 2, cy = slot.y + slot.h / 2 + (slot.shape === 'heart' ? slot.h * 0.06 : 0);
  const m = Math.min(slot.w, slot.h);
  const ink = T.phInk || '#fff';
  ctx.strokeStyle = ink; ctx.globalAlpha = 0.5; ctx.lineWidth = Math.max(2, m * 0.006); ctx.setLineDash([m * 0.03, m * 0.025]);
  ctx.beginPath(); shapePath(ctx, slot, -m * 0.04); ctx.stroke(); ctx.setLineDash([]);
  ctx.globalAlpha = 0.9;
  const r = m * 0.09;
  ctx.lineWidth = r * 0.1; ctx.beginPath(); ctx.arc(cx, cy - (withText ? r * 0.4 : 0), r, 0, TAU); ctx.stroke();
  ctx.lineWidth = r * 0.12; ctx.lineCap = 'round';
  const py = cy - (withText ? r * 0.4 : 0);
  ctx.beginPath(); ctx.moveTo(cx - r * 0.45, py); ctx.lineTo(cx + r * 0.45, py); ctx.moveTo(cx, py - r * 0.45); ctx.lineTo(cx, py + r * 0.45); ctx.stroke();
  if (withText) {
    const fs = clamp(m * 0.058, 20, 42);
    ctx.fillStyle = ink; ctx.font = `600 ${fs}px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('Chạm để chọn ảnh', cx, py + r + fs * 1.1);
  }
  ctx.restore();
}

/* ---------------- vẽ mẫu ---------------- */
const layerCache = new Map();
function layer(T, kind, w, h) {
  const key = `${T.id}|${kind}|${w}x${h}`;
  let c = layerCache.get(key);
  if (c) { layerCache.delete(key); layerCache.set(key, c); return c; }
  c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.setTransform(w / T.W, 0, 0, h / T.H, 0, 0);
  T[kind](x);
  layerCache.set(key, c);
  while (layerCache.size > 6) layerCache.delete(layerCache.keys().next().value);
  return c;
}

// opts: { photos:[canvas|null], offsets:[{x,y,s}], texts:{id:string}, placeholder:boolean, cache?:boolean, phText?:boolean }
export function drawTemplate(ctx, id, opts = {}) {
  const T = byId(id);
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  const photos = opts.photos || [], offsets = opts.offsets || [], texts = opts.texts || {};
  const cache = opts.cache !== false;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (cache) ctx.drawImage(layer(T, 'bg', cw, ch), 0, 0);
  ctx.setTransform(cw / T.W, 0, 0, ch / T.H, 0, 0);
  if (!cache) { ctx.save(); T.bg(ctx); ctx.restore(); }
  T.slots.forEach((s, i) => {
    if (T.under) { ctx.save(); T.under(ctx, i); ctx.restore(); }
    const img = photos[i];
    if (img) drawPhoto(ctx, s, img, offsets[i]);
    else if (opts.placeholder) drawPlaceholder(ctx, T, s, opts.phText !== false);
  });
  if (cache) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(layer(T, 'fg', cw, ch), 0, 0); ctx.setTransform(cw / T.W, 0, 0, ch / T.H, 0, 0); }
  else { ctx.save(); T.fg(ctx); ctx.restore(); }
  for (const t of T.texts) drawText(ctx, t, texts[t.id] ?? t.default);
  ctx.restore();
}

export function templateThumb(id, size) {
  const T = byId(id);
  const k = size / Math.max(T.W, T.H);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(T.W * k)); c.height = Math.max(1, Math.round(T.H * k));
  drawTemplate(c.getContext('2d'), id, { placeholder: true, phText: false, cache: false });
  return c;
}

// Toạ độ điểm (px mẫu) -> hệ toạ độ không xoay của ô
export function toSlotLocal(slot, x, y) {
  if (!slot.rot) return { x, y };
  const cx = slot.x + slot.w / 2, cy = slot.y + slot.h / 2, a = -slot.rot * Math.PI / 180;
  const dx = x - cx, dy = y - cy;
  return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) };
}
// Ô nằm trên cùng tại điểm (px mẫu), -1 nếu không có
let hitCtx = null;
export function hitSlot(id, x, y) {
  const T = byId(id);
  if (!hitCtx) hitCtx = document.createElement('canvas').getContext('2d');
  for (let i = T.slots.length - 1; i >= 0; i--) {
    const s = T.slots[i], p = toSlotLocal(s, x, y);
    hitCtx.beginPath(); shapePath(hitCtx, s, 0);
    if (hitCtx.isPointInPath(p.x, p.y)) return i;
  }
  return -1;
}
