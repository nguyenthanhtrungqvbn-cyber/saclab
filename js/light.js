// Hiệu ứng ánh sáng: vẽ thủ tục bằng Canvas 2D trên nền đen, app hoà vào ảnh bằng chế độ "screen".
// tint: [r, g, b, độ mạnh] — phủ màu nhẹ toàn ảnh bằng soft-light.

export const LIGHTS = [
  { id: 'sunset', name: 'Hoàng hôn', tint: [1.0, 0.48, 0.24, 0.42] },
  { id: 'sunrise', name: 'Bình minh', tint: [1.0, 0.72, 0.62, 0.3] },
  { id: 'golden', name: 'Giờ vàng', tint: [1.0, 0.72, 0.3, 0.36] },
  { id: 'bluehour', name: 'Giờ xanh', tint: [0.32, 0.42, 1.0, 0.36] },
  { id: 'rays', name: 'Tia nắng', tint: [1.0, 0.85, 0.6, 0.15] },
  { id: 'flare', name: 'Lóa ống kính', tint: [1.0, 0.85, 0.7, 0.1] },
  { id: 'leak', name: 'Rò sáng phim', tint: [1.0, 0.6, 0.4, 0.15] },
  { id: 'burn', name: 'Cháy phim', tint: [1.0, 0.55, 0.25, 0.2] },
  { id: 'bokeh', name: 'Bokeh', tint: [1.0, 0.8, 0.6, 0.08] },
  { id: 'rainbow', name: 'Cầu vồng', tint: [0, 0, 0, 0] },
  { id: 'neon', name: 'Neon', tint: [0.8, 0.3, 1.0, 0.25] },
  { id: 'sparkle', name: 'Lấp lánh', tint: [0, 0, 0, 0] },
  { id: 'window', name: 'Nắng qua rèm', tint: [1.0, 0.8, 0.55, 0.18] },
  { id: 'moon', name: 'Ánh trăng', tint: [0.55, 0.65, 1.0, 0.3] },
];

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}
function glow(x, cx, cy, r, stops) {
  const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
  for (const [o, c] of stops) g.addColorStop(o, c);
  x.fillStyle = g;
  x.fillRect(cx - r, cy - r, r * 2, r * 2);
}

// Vẽ hiệu ứng vào ctx kích thước W×H. p = { x, y } (0..1) vị trí nguồn sáng, seed.
export function drawLight(ctx, id, W, H, p = {}) {
  const px = (p.x ?? 0.75) * W, py = (p.y ?? 0.25) * H;
  const M = Math.max(W, H), m = Math.min(W, H);
  const R = rng((p.seed || 7) * 9973 + id.length * 131);
  const x = ctx;
  x.save();
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'lighter';
  switch (id) {
    case 'sunset': {
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(255,90,40,0.55)'); g.addColorStop(0.45, 'rgba(255,120,40,0.25)'); g.addColorStop(1, 'rgba(120,20,60,0.0)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      glow(x, px, py, M * 0.75, [[0, 'rgba(255,200,120,0.95)'], [0.08, 'rgba(255,150,60,0.7)'], [0.35, 'rgba(255,90,30,0.3)'], [1, 'rgba(255,60,20,0)']]);
      glow(x, px, py, m * 0.07, [[0, 'rgba(255,250,220,1)'], [1, 'rgba(255,220,150,0)']]);
      break;
    }
    case 'sunrise': {
      const g = x.createLinearGradient(0, H, 0, 0);
      g.addColorStop(0, 'rgba(255,150,170,0.35)'); g.addColorStop(0.5, 'rgba(255,200,150,0.2)'); g.addColorStop(1, 'rgba(150,180,255,0.1)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      glow(x, px, py, M * 0.7, [[0, 'rgba(255,235,200,0.9)'], [0.12, 'rgba(255,190,170,0.55)'], [0.45, 'rgba(255,160,180,0.18)'], [1, 'rgba(255,150,180,0)']]);
      drawRays(x, px, py, M * 1.2, 18, 'rgba(255,225,190,0.10)', R);
      break;
    }
    case 'golden': {
      const g = x.createLinearGradient(px, py, W - px, H - py);
      g.addColorStop(0, 'rgba(255,190,80,0.65)'); g.addColorStop(0.5, 'rgba(255,160,60,0.18)'); g.addColorStop(1, 'rgba(255,140,40,0)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      glow(x, px, py, M * 0.55, [[0, 'rgba(255,230,160,0.8)'], [0.3, 'rgba(255,190,90,0.3)'], [1, 'rgba(255,160,60,0)']]);
      break;
    }
    case 'bluehour': {
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(60,90,255,0.45)'); g.addColorStop(0.6, 'rgba(120,80,220,0.18)'); g.addColorStop(1, 'rgba(255,120,140,0.12)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      glow(x, px, py, M * 0.45, [[0, 'rgba(180,200,255,0.5)'], [1, 'rgba(120,140,255,0)']]);
      break;
    }
    case 'rays': {
      glow(x, px, py, M * 0.5, [[0, 'rgba(255,245,215,0.9)'], [0.2, 'rgba(255,220,160,0.35)'], [1, 'rgba(255,200,120,0)']]);
      drawRays(x, px, py, M * 1.6, 26, 'rgba(255,235,190,0.16)', R);
      break;
    }
    case 'flare': {
      glow(x, px, py, M * 0.45, [[0, 'rgba(255,255,240,1)'], [0.05, 'rgba(255,230,180,0.8)'], [0.3, 'rgba(255,170,90,0.2)'], [1, 'rgba(255,140,60,0)']]);
      // vệt ngang
      x.save(); x.translate(px, py); x.scale(1, 0.025);
      glow(x, 0, 0, M * 0.6, [[0, 'rgba(200,230,255,0.8)'], [1, 'rgba(120,180,255,0)']]);
      x.restore();
      // bóng ma dọc theo đường qua tâm ảnh
      const cx = W / 2, cy = H / 2;
      const ghosts = [[0.4, 0.05, 'rgba(120,255,180,0.22)'], [0.7, 0.03, 'rgba(255,140,220,0.25)'], [1.25, 0.08, 'rgba(120,170,255,0.16)'], [1.6, 0.025, 'rgba(255,220,120,0.3)'], [1.9, 0.12, 'rgba(160,120,255,0.1)']];
      for (const [t, r, c] of ghosts) {
        const gx = px + (cx - px) * t, gy = py + (cy - py) * t;
        glow(x, gx, gy, m * r, [[0, c], [0.7, c], [1, 'rgba(0,0,0,0)']]);
      }
      x.save(); x.strokeStyle = 'rgba(255,200,150,0.18)'; x.lineWidth = m * 0.006;
      x.beginPath(); x.arc(px + (cx - px) * 1.4, py + (cy - py) * 1.4, m * 0.16, 0, Math.PI * 2); x.stroke(); x.restore();
      break;
    }
    case 'leak': {
      const spots = [[px, py, 0.55, 'rgba(255,80,30,0.75)'], [px + (R() - 0.5) * W * 0.5, py + (R() - 0.2) * H * 0.4, 0.4, 'rgba(255,170,50,0.6)'], [W * (px / W > 0.5 ? 0.02 : 0.98), H * 0.85, 0.45, 'rgba(255,40,90,0.45)']];
      for (const [sx, sy, r, c] of spots) glow(x, sx, sy, M * r, [[0, c], [1, 'rgba(0,0,0,0)']]);
      break;
    }
    case 'burn': {
      const edgeX = px > W / 2 ? W : 0;
      const g = x.createLinearGradient(edgeX, 0, W - edgeX, 0);
      g.addColorStop(0, 'rgba(255,230,160,1)'); g.addColorStop(0.08, 'rgba(255,140,40,0.85)'); g.addColorStop(0.3, 'rgba(230,50,20,0.35)'); g.addColorStop(0.6, 'rgba(120,0,0,0)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      for (let i = 0; i < 6; i++) glow(x, edgeX + (edgeX ? -1 : 1) * R() * W * 0.25, R() * H, M * (0.15 + R() * 0.2), [[0, 'rgba(255,170,60,0.45)'], [1, 'rgba(255,80,0,0)']]);
      break;
    }
    case 'bokeh': {
      const cols = ['255,210,140', '255,170,200', '170,210,255', '255,240,200', '200,170,255'];
      for (let i = 0; i < 70; i++) {
        const r = m * (0.015 + R() * 0.06);
        const bx = R() * W, by = R() * H;
        const near = Math.exp(-(((bx - px) / W) ** 2 + ((by - py) / H) ** 2) * 6);
        const a = (0.08 + R() * 0.22) * (0.35 + near);
        const c = cols[(R() * cols.length) | 0];
        glow(x, bx, by, r, [[0, `rgba(${c},${a})`], [0.75, `rgba(${c},${a * 0.9})`], [0.92, `rgba(${c},${a * 1.3})`], [1, `rgba(${c},0)`]]);
      }
      break;
    }
    case 'rainbow': {
      const r0 = M * 0.55, band = m * 0.12;
      const cols = ['255,60,60', '255,150,40', '255,230,60', '80,220,90', '60,170,255', '90,90,255', '170,80,255'];
      x.save(); x.lineWidth = band / cols.length * 1.6; x.filter = `blur(${Math.max(1, m * 0.012)}px)`;
      cols.forEach((c, i) => {
        x.strokeStyle = `rgba(${c},0.32)`;
        x.beginPath(); x.arc(px, py + r0, r0 - i * band / cols.length, Math.PI * 1.05, Math.PI * 1.95); x.stroke();
      });
      x.restore();
      break;
    }
    case 'neon': {
      let g = x.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, 'rgba(255,40,200,0.55)'); g.addColorStop(0.45, 'rgba(255,40,200,0)'); g.addColorStop(0.55, 'rgba(40,200,255,0)'); g.addColorStop(1, 'rgba(40,200,255,0.55)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      glow(x, px, py, M * 0.4, [[0, 'rgba(200,120,255,0.45)'], [1, 'rgba(120,60,255,0)']]);
      break;
    }
    case 'sparkle': {
      for (let i = 0; i < 90; i++) {
        const sx = px + (R() - 0.5) * W * 0.9, sy = py + (R() - 0.5) * H * 0.9;
        const s = m * (0.004 + R() ** 3 * 0.03), a = 0.35 + R() * 0.65;
        glow(x, sx, sy, s * 2.5, [[0, `rgba(255,250,230,${a})`], [1, 'rgba(255,240,200,0)']]);
        x.save(); x.translate(sx, sy); x.rotate(R() * 0.6);
        for (let k = 0; k < 2; k++) { x.rotate(Math.PI / 2 * k); x.scale(1, 0.06); glow(x, 0, 0, s * 6, [[0, `rgba(255,255,255,${a * 0.9})`], [1, 'rgba(255,255,255,0)']]); x.scale(1, 1 / 0.06); }
        x.restore();
      }
      break;
    }
    case 'window': {
      // các vệt nắng chéo như ánh sáng qua rèm
      x.save(); x.translate(px, py); x.rotate(Math.PI * 0.22);
      x.filter = `blur(${Math.max(1, m * 0.02)}px)`;
      for (let i = -6; i <= 6; i++) {
        const w = m * (0.03 + R() * 0.05);
        x.fillStyle = `rgba(255,220,160,${0.18 + R() * 0.2})`;
        x.fillRect(i * m * 0.13, -M * 1.5, w, M * 3);
      }
      x.restore();
      glow(x, px, py, M * 0.5, [[0, 'rgba(255,220,160,0.35)'], [1, 'rgba(255,200,120,0)']]);
      break;
    }
    case 'moon': {
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(60,80,180,0.35)'); g.addColorStop(1, 'rgba(10,20,60,0.1)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      glow(x, px, py, M * 0.45, [[0, 'rgba(220,235,255,0.75)'], [0.06, 'rgba(190,210,255,0.5)'], [0.3, 'rgba(130,160,255,0.15)'], [1, 'rgba(100,130,255,0)']]);
      glow(x, px, py, m * 0.05, [[0, 'rgba(255,255,255,1)'], [0.85, 'rgba(240,245,255,0.95)'], [1, 'rgba(200,220,255,0)']]);
      break;
    }
  }
  x.restore();
}

function drawRays(x, px, py, L, n, color, R) {
  x.save();
  x.translate(px, py);
  x.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + R() * 0.2, w = 0.02 + R() * 0.05;
    const len = L * (0.6 + R() * 0.4);
    const g = x.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
    g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.beginPath(); x.moveTo(0, 0);
    x.lineTo(Math.cos(a - w) * len, Math.sin(a - w) * len);
    x.lineTo(Math.cos(a + w) * len, Math.sin(a + w) * len);
    x.closePath(); x.fill();
  }
  x.restore();
}

export function lightThumb(id, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  drawLight(x, id, size, size, { x: 0.7, y: 0.3, seed: 3 });
  return c;
}
