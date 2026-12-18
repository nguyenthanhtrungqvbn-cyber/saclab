// makeup.js — trang điểm theo 478 điểm mốc khuôn mặt (MediaPipe Face Landmarker).
//   applyMakeup(canvas, faces, mk) -> canvas mới (không sửa canvas vào)
//   mk = { lip, lipColor, blush, blushColor, brow, browColor, shadow, shadowColor }  (độ mạnh 0..100)

export const MAKEUP_PARTS = [
  { key: 'lip', label: 'Son môi', color: 'lipColor', colors: ['#c2185b', '#d32f2f', '#e8505b', '#f06292', '#c56a5a', '#a0303a', '#ff7f6e', '#8e2445'] },
  { key: 'blush', label: 'Má hồng', color: 'blushColor', colors: ['#ff8a9a', '#ff6f61', '#f48fb1', '#e57373', '#ffab91', '#d81b60'] },
  { key: 'shadow', label: 'Phấn mắt', color: 'shadowColor', colors: ['#a1665e', '#c27c6b', '#8d6e63', '#d4a373', '#b56576', '#6d597a', '#e09f3e'] },
  { key: 'brow', label: 'Kẻ mày', color: 'browColor', colors: ['#3e2723', '#4e342e', '#5d4037', '#212121', '#795548'] },
];
export const MAKEUP_LOOKS = [
  { id: 'natural', name: 'Tự nhiên', mk: { lip: 35, lipColor: '#c56a5a', blush: 25, blushColor: '#ffab91', shadow: 20, shadowColor: '#c27c6b', brow: 25, browColor: '#4e342e' } },
  { id: 'sweet', name: 'Ngọt ngào', mk: { lip: 50, lipColor: '#f06292', blush: 40, blushColor: '#f48fb1', shadow: 30, shadowColor: '#b56576', brow: 25, browColor: '#5d4037' } },
  { id: 'tet', name: 'Đỏ Tết', mk: { lip: 65, lipColor: '#d32f2f', blush: 35, blushColor: '#ff6f61', shadow: 35, shadowColor: '#e09f3e', brow: 35, browColor: '#3e2723' } },
  { id: 'party', name: 'Dự tiệc', mk: { lip: 70, lipColor: '#8e2445', blush: 30, blushColor: '#d81b60', shadow: 55, shadowColor: '#6d597a', brow: 45, browColor: '#212121' } },
];
export const makeupOn = (mk) => !!mk && MAKEUP_PARTS.some((p) => (mk[p.key] || 0) > 0);

const LIP_OUT = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
const LIP_IN = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
const BROW_L = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
const BROW_R = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
const EYE_UP_L = [33, 246, 161, 160, 159, 158, 157, 173, 133];
const EYE_UP_R = [263, 466, 388, 387, 386, 385, 384, 398, 362];
const BROW_LOW_L = [46, 53, 52, 65, 55]; // dưới mày, từ ngoài vào trong
const BROW_LOW_R = [276, 283, 282, 295, 285];

const mk2d = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const P = (f, i) => [f.pts[i * 2], f.pts[i * 2 + 1]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function poly(ctx, f, idx) { idx.forEach((i, k) => { const [x, y] = P(f, i); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); }
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

// vẽ một lớp màu (mặt nạ vẽ trong fn) rồi hoà lên ảnh bằng chế độ blend, có làm mềm
function layer(out, W, H, box, soft, blend, alpha, fn) {
  const pad = Math.ceil(soft * 3 + 2);
  const x0 = Math.max(0, Math.floor(box[0] - pad)), y0 = Math.max(0, Math.floor(box[1] - pad));
  const x1 = Math.min(W, Math.ceil(box[2] + pad)), y1 = Math.min(H, Math.ceil(box[3] + pad));
  if (x1 <= x0 || y1 <= y0) return;
  const c = mk2d(x1 - x0, y1 - y0), x = c.getContext('2d');
  x.translate(-x0, -y0);
  fn(x);
  const o = out.getContext('2d');
  o.save();
  o.globalCompositeOperation = blend; o.globalAlpha = alpha;
  if ('filter' in o && soft > 0.5) { o.filter = `blur(${soft.toFixed(1)}px)`; o.drawImage(c, x0, y0); o.filter = 'none'; }
  else { softDraw(o, c, x0, y0, soft); }
  o.restore();
}
// làm mềm không cần ctx.filter (Safari cũ): thu nhỏ rồi phóng lại
function softDraw(o, c, x, y, soft) {
  const k = Math.max(1, soft / 1.5);
  const w = Math.max(1, Math.round(c.width / k)), h = Math.max(1, Math.round(c.height / k));
  const s = mk2d(w, h), sx = s.getContext('2d'); sx.imageSmoothingQuality = 'high'; sx.drawImage(c, 0, 0, w, h);
  o.imageSmoothingQuality = 'high'; o.drawImage(s, x, y, c.width, c.height);
}
function bbox(f, idx, grow = 0) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const i of idx) { const [x, y] = P(f, i); a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a - grow, b - grow, c + grow, d + grow];
}

export function applyMakeup(src, faces, mk) {
  const W = src.width, H = src.height;
  const out = mk2d(W, H);
  out.getContext('2d').drawImage(src, 0, 0);
  if (!makeupOn(mk) || !faces || !faces.length) return out;
  for (const f of faces) {
    const fw = dist(P(f, 234), P(f, 454)); // bề ngang mặt
    if (!(fw > 8)) continue;
    // phấn mắt: dải giữa mí trên và dưới mày, đậm sát mí
    if (mk.shadow > 0) {
      for (const [up, bl] of [[EYE_UP_L, BROW_LOW_L], [EYE_UP_R, BROW_LOW_R]]) {
        const idx = [...up, ...bl];
        const box = bbox(f, idx);
        layer(out, W, H, box, fw * 0.025, 'multiply', 0.55 * mk.shadow / 100, (x) => {
          const top = up.map((i) => P(f, i)), br = bl.map((i) => P(f, i));
          x.beginPath();
          top.forEach(([a, b], k) => (k ? x.lineTo(a, b) : x.moveTo(a, b)));
          // nửa đường tới mày (không phủ hết)
          const n = br.length;
          for (let k = n - 1; k >= 0; k--) {
            const t = br[k], e = top[Math.round((n - 1 - k) / (n - 1) * (top.length - 1))] || top[0];
            x.lineTo(e[0] + (t[0] - e[0]) * 0.55, e[1] + (t[1] - e[1]) * 0.55);
          }
          x.closePath(); x.fillStyle = mk.shadowColor || '#a1665e'; x.fill();
        });
      }
    }
    // kẻ mày
    if (mk.brow > 0) {
      for (const idx of [BROW_L, BROW_R]) {
        layer(out, W, H, bbox(f, idx), fw * 0.008, 'multiply', 0.6 * mk.brow / 100, (x) => {
          x.beginPath(); poly(x, f, idx); x.fillStyle = mk.browColor || '#3e2723'; x.fill();
        });
      }
    }
    // má hồng: vệt tròn mềm trên gò má
    if (mk.blush > 0) {
      for (const [ci, oi] of [[50, 234], [280, 454]]) {
        const c = P(f, ci), o = P(f, oi);
        const cx = c[0] + (o[0] - c[0]) * 0.15, cy = c[1] + (o[1] - c[1]) * 0.15 - fw * 0.01, r = fw * 0.13;
        layer(out, W, H, [cx - r, cy - r, cx + r, cy + r], 0, 'soft-light', 1, (x) => {
          const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
          g.addColorStop(0, hexA(mk.blushColor || '#ff8a9a', 0.85 * mk.blush / 100)); g.addColorStop(1, hexA(mk.blushColor || '#ff8a9a', 0));
          x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy, r, r * 0.75, 0, 0, Math.PI * 2); x.fill();
        });
        layer(out, W, H, [cx - r, cy - r, cx + r, cy + r], 0, 'multiply', 0.25 * mk.blush / 100, (x) => {
          const g = x.createRadialGradient(cx, cy, 0, cx, cy, r * 0.9);
          g.addColorStop(0, mk.blushColor || '#ff8a9a'); g.addColorStop(1, hexA(mk.blushColor || '#ff8a9a', 0));
          x.fillStyle = g; x.fillRect(cx - r, cy - r, 2 * r, 2 * r);
        });
      }
    }
    // son môi: môi ngoài trừ khe miệng; nhân màu + phủ nhẹ để giữ vân môi
    if (mk.lip > 0) {
      const box = bbox(f, LIP_OUT);
      const draw = (x) => { x.beginPath(); poly(x, f, LIP_OUT); poly(x, f, LIP_IN); x.fillStyle = mk.lipColor || '#c2185b'; x.fill('evenodd'); };
      const a = mk.lip / 100;
      layer(out, W, H, box, fw * 0.006, 'multiply', 0.55 * a, draw);
      layer(out, W, H, box, fw * 0.006, 'color', 0.5 * a, draw);
      layer(out, W, H, box, fw * 0.006, 'soft-light', 0.35 * a, draw);
    }
  }
  return out;
}
