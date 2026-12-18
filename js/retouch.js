// retouch.js — non-AI portrait retouch: one-tap blemish heal + edge-preserving skin smoothing brush.
// Dependency-free ES module. Ops are plain JSON so they can be stored, replayed, transformed.
//
// op shapes (image px of the canvas they are applied to):
//   { type:'heal', x, y, r }
//   { type:'smooth', r, strength /*0..1*/, pts:[x0,y0,x1,y1,...] }

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function get2d(canvas) {
  return canvas.getContext('2d', { willReadFrequently: true });
}

/* =====================================================================
 * Public op helpers
 * ===================================================================== */

export function applyOp(canvas, op) {
  if (!canvas || !op) return;
  const W = canvas.width, H = canvas.height;
  if (!W || !H) return;
  const ctx = get2d(canvas);
  if (op.type === 'heal') healOp(ctx, W, H, op);
  else if (op.type === 'smooth') smoothOp(ctx, W, H, op);
  else if (op.type === 'mosaic') mosaicOp(ctx, W, H, op);
  else if (op.type === 'blur') blurOp(ctx, W, H, op);
  else if (op.type === 'remove') removeOp(ctx, W, H, op);
  else if (op.type === 'warp') warpOp(ctx, W, H, op);
}

/* Đẩy hình (liquify): nội dung quanh (x,y) dời theo (dx,dy), suy giảm mềm theo bán kính r.
 *   { type:'warp', x, y, dx, dy, r } */
function warpOp(ctx, W, H, op) {
  const r = Math.max(2, +op.r || 0), dx = +op.dx || 0, dy = +op.dy || 0;
  if (!isFinite(dx + dy) || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) return;
  // giới hạn độ dời để không xé ảnh
  const L = Math.hypot(dx, dy), lim = r * 0.6, s = L > lim ? lim / L : 1, ux = dx * s, uy = dy * s;
  const cx = op.x + ux * 0.5, cy = op.y + uy * 0.5, R = r * 1.1;
  const x0 = clamp(Math.floor(cx - R), 0, W), x1 = clamp(Math.ceil(cx + R), 0, W);
  const y0 = clamp(Math.floor(cy - R), 0, H), y1 = clamp(Math.ceil(cy + R), 0, H);
  if (x1 <= x0 || y1 <= y0) return;
  const m = Math.ceil(lim + 2);
  const rx0 = clamp(x0 - m, 0, W), ry0 = clamp(y0 - m, 0, H), rx1 = clamp(x1 + m, 0, W), ry1 = clamp(y1 + m, 0, H);
  const rw = rx1 - rx0, rh = ry1 - ry0;
  const d = ctx.getImageData(rx0, ry0, rw, rh).data;
  const out = ctx.getImageData(x0, y0, x1 - x0, y1 - y0), o = out.data, ow = x1 - x0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const q = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / R;
    if (q >= 1) continue;
    const w = (1 - q * q) * (1 - q * q);
    const sx = clamp(x + 0.5 - ux * w - rx0 - 0.5, 0, rw - 1.001), sy = clamp(y + 0.5 - uy * w - ry0 - 0.5, 0, rh - 1.001);
    const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy;
    const a = (iy * rw + ix) * 4, b = a + 4, c = a + rw * 4, e = c + 4, k = ((y - y0) * ow + (x - x0)) * 4;
    for (let ch = 0; ch < 3; ch++) o[k + ch] = (d[a + ch] * (1 - fx) + d[b + ch] * fx) * (1 - fy) + (d[c + ch] * (1 - fx) + d[e + ch] * fx) * fy;
  }
  ctx.putImageData(out, x0, y0);
}

/* Kéo dài một dải ngang [y0,y1] (tỉ lệ chiều cao) thêm k lần độ cao dải; trả canvas mới cao hơn. */
export function stretchBand(src, y0, y1, k) {
  const W = src.width, H = src.height;
  const a = Math.round(clamp(Math.min(y0, y1), 0, 1) * H), b = Math.round(clamp(Math.max(y0, y1), 0, 1) * H);
  const band = b - a, add = Math.round(band * k);
  const c = document.createElement('canvas'); c.width = W; c.height = H + add;
  if (band < 2 || add < 1) { c.height = H; c.getContext('2d').drawImage(src, 0, 0); return c; }
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, W, a, 0, 0, W, a);
  x.drawImage(src, 0, a, W, band, 0, a, W, band + add);
  if (H - b > 0) x.drawImage(src, 0, b, W, H - b, 0, b + add, W, H - b);
  return c;
}
// đổi toạ độ y từ ảnh đã kéo về ảnh gốc
export function unstretchY(y, H, y0, y1, k) {
  const a = Math.round(Math.min(y0, y1) * H), b = Math.round(Math.max(y0, y1) * H), add = Math.round((b - a) * k);
  if (y <= a) return y;
  if (y >= b + add) return y - add;
  return a + (y - a) * (b - a) / Math.max(1, b - a + add);
}

/* =====================================================================
 * Xoá vật thể: chép một vùng lân cận khớp nhất vào chỗ tô, rồi nắn màu theo
 * viền (nội suy màng "push-pull" của chênh lệch trên viền) để liền mạch.
 *   { type:'remove', r, pts }
 * ===================================================================== */
function removeOp(ctx, W, H, op) {
  const r = Math.max(2, +op.r || 0);
  const M = strokeMask(op.pts || [], r, W, H, 0.92);
  if (!M) return;
  // vùng lỗ (nhị phân, nới 2px) trong hộp M
  const hole = new Uint8Array(M.w * M.h);
  for (let i = 0; i < hole.length; i++) hole[i] = M.mask[i] > 0.02 ? 1 : 0;
  dilate(hole, M.w, M.h, 2);
  const bw = M.w, bh = M.h, S = Math.max(bw, bh);
  const band = Math.max(3, Math.round(S * 0.06));
  // đọc vùng lớn để tìm nguồn
  const mg = Math.ceil(S * 1.9 + band + 4);
  const rx0 = clamp(M.x0 - mg, 0, W), ry0 = clamp(M.y0 - mg, 0, H);
  const rx1 = clamp(M.x0 + bw + mg, 0, W), ry1 = clamp(M.y0 + bh + mg, 0, H);
  const rw = rx1 - rx0, rh = ry1 - ry0;
  const d = ctx.getImageData(rx0, ry0, rw, rh).data;
  const ox0 = M.x0 - rx0, oy0 = M.y0 - ry0; // hộp lỗ trong vùng đọc
  // dải viền ngay ngoài lỗ
  const ring = [];
  const dist = new Float32Array(bw * bh).fill(1e9);
  { // khoảng cách gần đúng tới lỗ (2 lượt chamfer)
    for (let i = 0; i < hole.length; i++) if (hole[i]) dist[i] = 0;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const i = y * bw + x; let v = dist[i]; if (x) v = Math.min(v, dist[i - 1] + 1); if (y) v = Math.min(v, dist[i - bw] + 1); if (x && y) v = Math.min(v, dist[i - bw - 1] + 1.41); if (y && x < bw - 1) v = Math.min(v, dist[i - bw + 1] + 1.41); dist[i] = v; }
    for (let y = bh - 1; y >= 0; y--) for (let x = bw - 1; x >= 0; x--) { const i = y * bw + x; let v = dist[i]; if (x < bw - 1) v = Math.min(v, dist[i + 1] + 1); if (y < bh - 1) v = Math.min(v, dist[i + bw] + 1); if (x < bw - 1 && y < bh - 1) v = Math.min(v, dist[i + bw + 1] + 1.41); if (y < bh - 1 && x) v = Math.min(v, dist[i + bw - 1] + 1.41); dist[i] = v; }
    for (let i = 0; i < hole.length; i++) if (!hole[i] && dist[i] <= band) ring.push(i);
  }
  if (!ring.length) return;
  const ringS = subsample(ring, 1500);
  // tìm độ dời nguồn tốt nhất
  let best = null, bestCost = Infinity;
  const tryOff = (ox, oy) => {
    const sx0 = ox0 + ox, sy0 = oy0 + oy;
    if (sx0 < 0 || sy0 < 0 || sx0 + bw > rw || sy0 + bh > rh) return;
    // nguồn không được chồng lên lỗ
    if (Math.abs(ox) < bw && Math.abs(oy) < bh) {
      for (let i = 0; i < hole.length; i += 3) if (hole[i]) { const x = (i % bw) + ox, y = ((i / bw) | 0) + oy; if (x >= 0 && y >= 0 && x < bw && y < bh && hole[y * bw + x]) return; }
    }
    let c = 0;
    for (const i of ringS) {
      const x = i % bw, y = (i / bw) | 0;
      const a = ((oy0 + y) * rw + ox0 + x) * 4, b = ((sy0 + y) * rw + sx0 + x) * 4;
      const e0 = d[a] - d[b], e1 = d[a + 1] - d[b + 1], e2 = d[a + 2] - d[b + 2];
      c += e0 * e0 + e1 * e1 + e2 * e2;
    }
    c = c / ringS.length * (1 + 0.15 * Math.hypot(ox, oy) / S);
    if (c < bestCost) { bestCost = c; best = [ox, oy]; }
  };
  for (const k of [0.55, 0.8, 1.05, 1.35, 1.7]) for (let a = 0; a < 24; a++) {
    const ang = (a + (k * 7 % 1)) * Math.PI / 12;
    tryOff(Math.round(Math.cos(ang) * S * k), Math.round(Math.sin(ang) * S * k));
  }
  if (best) { // tinh chỉnh quanh điểm tốt nhất
    const st = Math.max(1, Math.round(S * 0.08)), [bx, by] = best;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (i || j) tryOff(bx + i * st, by + j * st);
  }
  // nguồn: vùng được chọn, hoặc (không có) dùng màu viền nội suy thuần
  const src = new Float32Array(bw * bh * 3);
  const diff = new Float32Array(bw * bh * 3), wt = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const i = y * bw + x, a = ((oy0 + y) * rw + ox0 + x) * 4;
    if (best) { const b = ((oy0 + y + best[1]) * rw + ox0 + x + best[0]) * 4; src[i * 3] = d[b]; src[i * 3 + 1] = d[b + 1]; src[i * 3 + 2] = d[b + 2]; }
    if (!hole[i] && dist[i] <= band) {
      wt[i] = 1;
      for (let c = 0; c < 3; c++) diff[i * 3 + c] = d[a + c] - src[i * 3 + c];
    }
  }
  pushPull(diff, wt, bw, bh);
  const out = ctx.getImageData(M.x0, M.y0, bw, bh), o = out.data;
  // nhiễu hạt nhẹ để vùng nội suy không bị bệt (khi không có nguồn)
  for (let i = 0; i < hole.length; i++) {
    const m = hole[i] ? Math.max(M.mask[i], dist[i] === 0 ? 1 : 0) : 0;
    const fm = hole[i] ? Math.min(1, 0.35 + M.mask[i] * 1.2) : 0;
    if (fm <= 0) continue;
    for (let c = 0; c < 3; c++) {
      const v = src[i * 3 + c] + diff[i * 3 + c];
      o[i * 4 + c] += fm * (v - o[i * 4 + c]);
    }
    void m;
  }
  ctx.putImageData(out, M.x0, M.y0);
}

function dilate(b, w, h, n) {
  for (let k = 0; k < n; k++) {
    const t = b.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (t[i]) continue;
      if ((x && t[i - 1]) || (x < w - 1 && t[i + 1]) || (y && t[i - w]) || (y < h - 1 && t[i + w])) b[i] = 1;
    }
  }
}

// nội suy màng: lấp giá trị ở chỗ wt=0 từ các điểm wt>0 (kim tự tháp đẩy-kéo)
function pushPull(v, wt, w, h) {
  if (w <= 1 && h <= 1) return;
  const w2 = Math.max(1, (w + 1) >> 1), h2 = Math.max(1, (h + 1) >> 1);
  const v2 = new Float32Array(w2 * h2 * 3), t2 = new Float32Array(w2 * h2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = (y >> 1) * w2 + (x >> 1), a = wt[i];
    if (!a) continue;
    t2[j] += a; v2[j * 3] += v[i * 3] * a; v2[j * 3 + 1] += v[i * 3 + 1] * a; v2[j * 3 + 2] += v[i * 3 + 2] * a;
  }
  let missing = false;
  for (let j = 0; j < t2.length; j++) { if (t2[j] > 0) { v2[j * 3] /= t2[j]; v2[j * 3 + 1] /= t2[j]; v2[j * 3 + 2] /= t2[j]; t2[j] = Math.min(1, t2[j]); } else missing = true; }
  if (missing && (w2 > 1 || h2 > 1)) pushPull(v2, t2, w2, h2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (wt[i] >= 1) continue;
    // nội suy song tuyến từ tầng thô
    const fx = Math.min(w2 - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(h2 - 1, Math.max(0, (y - 0.5) / 2));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w2 - 1, x0 + 1), y1 = Math.min(h2 - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
    const a = wt[i];
    for (let c = 0; c < 3; c++) {
      const q = (v2[(y0 * w2 + x0) * 3 + c] * (1 - tx) + v2[(y0 * w2 + x1) * 3 + c] * tx) * (1 - ty) + (v2[(y1 * w2 + x0) * 3 + c] * (1 - tx) + v2[(y1 * w2 + x1) * 3 + c] * tx) * ty;
      v[i * 3 + c] = a * v[i * 3 + c] + (1 - a) * q;
    }
  }
}

/* =====================================================================
 * Mosaic / blur brushes (che mặt, biển số…)
 *   { type:'mosaic', r, cell, pts }   { type:'blur', r, amt, pts }
 * ===================================================================== */

// soft capsule mask along the stroke; returns null if nothing is covered
function strokeMask(pts, r, W, H, innerFrac) {
  const np = pts.length >> 1;
  if (!np) return null;
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (let k = 0; k < np; k++) {
    const x = pts[2 * k], y = pts[2 * k + 1];
    if (x < minx) minx = x; if (x > maxx) maxx = x;
    if (y < miny) miny = y; if (y > maxy) maxy = y;
  }
  if (!isFinite(minx + miny + maxx + maxy)) return null;
  const x0 = clamp(Math.floor(minx - r - 1), 0, W), x1 = clamp(Math.ceil(maxx + r + 1), 0, W);
  const y0 = clamp(Math.floor(miny - r - 1), 0, H), y1 = clamp(Math.ceil(maxy + r + 1), 0, H);
  if (x1 <= x0 || y1 <= y0) return null;
  const w = x1 - x0, h = y1 - y0, mask = new Float32Array(w * h), inner = r * innerFrac;
  let any = false;
  const segs = Math.max(1, np - 1);
  for (let s = 0; s < segs; s++) {
    const ax = pts[2 * s], ay = pts[2 * s + 1];
    const bx = np > 1 ? pts[2 * s + 2] : ax, by = np > 1 ? pts[2 * s + 3] : ay;
    const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
    const sx0 = clamp(Math.floor(Math.min(ax, bx) - r), x0, x1), sx1 = clamp(Math.ceil(Math.max(ax, bx) + r), x0, x1);
    const sy0 = clamp(Math.floor(Math.min(ay, by) - r), y0, y1), sy1 = clamp(Math.ceil(Math.max(ay, by) + r), y0, y1);
    for (let y = sy0; y < sy1; y++) {
      const py = y + 0.5;
      for (let x = sx0; x < sx1; x++) {
        const px = x + 0.5;
        let t = L2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / L2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - (ax + t * vx), ey = py - (ay + t * vy), d2 = ex * ex + ey * ey;
        if (d2 >= r * r) continue;
        const m = 1 - smoothstep(inner, r, Math.sqrt(d2));
        const o = (y - y0) * w + (x - x0);
        if (m > mask[o]) { mask[o] = m; any = true; }
      }
    }
  }
  return any ? { mask, x0, y0, w, h } : null;
}

function mosaicOp(ctx, W, H, op) {
  const r = Math.max(1, +op.r || 0), cell = Math.max(2, Math.round(+op.cell || 0));
  const M = strokeMask(op.pts || [], r, W, H, 0.85);
  if (!M) return;
  // read the box grown to whole cells of a global grid (cells stay aligned across strokes)
  const gx0 = Math.floor(M.x0 / cell) * cell, gy0 = Math.floor(M.y0 / cell) * cell;
  const gx1 = Math.min(W, Math.ceil((M.x0 + M.w) / cell) * cell), gy1 = Math.min(H, Math.ceil((M.y0 + M.h) / cell) * cell);
  const rw = gx1 - gx0, rh = gy1 - gy0;
  const src = ctx.getImageData(gx0, gy0, rw, rh), d = src.data;
  const out = ctx.getImageData(M.x0, M.y0, M.w, M.h), o = out.data;
  for (let cy = 0; cy < rh; cy += cell) {
    const ch = Math.min(cell, rh - cy);
    for (let cx = 0; cx < rw; cx += cell) {
      const cw = Math.min(cell, rw - cx);
      let s0 = 0, s1 = 0, s2 = 0;
      for (let y = cy; y < cy + ch; y++) for (let x = cx, k = (y * rw + cx) * 4; x < cx + cw; x++, k += 4) { s0 += d[k]; s1 += d[k + 1]; s2 += d[k + 2]; }
      const n = cw * ch, a0 = s0 / n, a1 = s1 / n, a2 = s2 / n;
      for (let y = cy; y < cy + ch; y++) {
        const my = y + gy0 - M.y0;
        if (my < 0 || my >= M.h) continue;
        for (let x = cx; x < cx + cw; x++) {
          const mx = x + gx0 - M.x0;
          if (mx < 0 || mx >= M.w) continue;
          const m = M.mask[my * M.w + mx];
          if (m <= 0) continue;
          const k = (my * M.w + mx) * 4;
          o[k] += m * (a0 - o[k]); o[k + 1] += m * (a1 - o[k + 1]); o[k + 2] += m * (a2 - o[k + 2]);
        }
      }
    }
  }
  ctx.putImageData(out, M.x0, M.y0);
}

function blurOp(ctx, W, H, op) {
  const r = Math.max(1, +op.r || 0), br = Math.max(1, Math.round(+op.amt || 0));
  const M = strokeMask(op.pts || [], r, W, H, 0.55);
  if (!M) return;
  const mg = br * 3;
  const rx0 = clamp(M.x0 - mg, 0, W), ry0 = clamp(M.y0 - mg, 0, H);
  const rx1 = clamp(M.x0 + M.w + mg, 0, W), ry1 = clamp(M.y0 + M.h + mg, 0, H);
  const rw = rx1 - rx0, rh = ry1 - ry0, N = rw * rh;
  const d = ctx.getImageData(rx0, ry0, rw, rh).data;
  const out = ctx.getImageData(M.x0, M.y0, M.w, M.h), o = out.data;
  const a = new Float32Array(N), b = new Float32Array(N), tmp = new Float32Array(N), col = new Float64Array(rw);
  for (let c = 0; c < 3; c++) {
    for (let i = 0, k = c; i < N; i++, k += 4) a[i] = d[k];
    boxFilter(a, b, tmp, col, rw, rh, br);   // 3 box passes ≈ gaussian
    boxFilter(b, a, tmp, col, rw, rh, br);
    boxFilter(a, b, tmp, col, rw, rh, br);
    for (let y = 0; y < M.h; y++) {
      const ry = y + M.y0 - ry0;
      for (let x = 0; x < M.w; x++) {
        const m = M.mask[y * M.w + x];
        if (m <= 0) continue;
        const k = (y * M.w + x) * 4 + c;
        o[k] += m * (b[ry * rw + x + M.x0 - rx0] - o[k]);
      }
    }
  }
  ctx.putImageData(out, M.x0, M.y0);
}

export function applyOps(canvas, ops) {
  if (!ops) return;
  for (const op of ops) applyOp(canvas, op);
}

export function transformOps(ops, m) {
  const [a, b, c, d, e, f] = m;
  const s = Math.hypot(a, b);
  return (ops || []).map((op) => {
    if (op.type === 'heal') {
      return { ...op, x: a * op.x + c * op.y + e, y: b * op.x + d * op.y + f, r: op.r * s };
    }
    if (op.type === 'warp') {
      return { ...op, x: a * op.x + c * op.y + e, y: b * op.x + d * op.y + f, dx: a * op.dx + c * op.dy, dy: b * op.dx + d * op.dy, r: op.r * s };
    }
    if (op.pts) {
      const p = op.pts || [], q = new Array(p.length);
      for (let i = 0; i + 1 < p.length; i += 2) {
        q[i] = a * p[i] + c * p[i + 1] + e;
        q[i + 1] = b * p[i] + d * p[i + 1] + f;
      }
      const o = { ...op, r: op.r * s, pts: q };
      if (op.cell != null) o.cell = op.cell * s;
      if (op.amt != null) o.amt = op.amt * s;
      return o;
    }
    return { ...op };
  });
}

export function scaleOps(ops, k) {
  return transformOps(ops, [k, 0, 0, k, 0, 0]);
}

/* =====================================================================
 * Heal: patch search in a ring + harmonic (Poisson-kernel) boundary
 * correction + smoothstep feather.
 * ===================================================================== */

const HEAL_OUTER = 1.4;              // feather/boundary radius as multiple of r
const HEAL_DISTS = [2.4, 2.8, 3.2];  // candidate distances (×r): source disc never overlaps target disc
const HEAL_ANGLES = 24;

function healOp(ctx, W, H, op) {
  const cx = +op.x, cy = +op.y;
  const r = Math.max(1, +op.r || 0);
  if (!isFinite(cx) || !isFinite(cy) || !isFinite(r)) return;
  const Rb = r * HEAL_OUTER;
  const Rmax = Rb + 2; // includes boundary sampling band

  // write box (clipped)
  const wx0 = clamp(Math.floor(cx - Rmax), 0, W), wx1 = clamp(Math.ceil(cx + Rmax), 0, W);
  const wy0 = clamp(Math.floor(cy - Rmax), 0, H), wy1 = clamp(Math.ceil(cy + Rmax), 0, H);
  if (wx1 <= wx0 || wy1 <= wy0) return;

  // read box (search margin)
  const M = Math.ceil(HEAL_DISTS[HEAL_DISTS.length - 1] * r + Rmax + 1);
  const rx0 = clamp(Math.floor(cx - M), 0, W), rx1 = clamp(Math.ceil(cx + M), 0, W);
  const ry0 = clamp(Math.floor(cy - M), 0, H), ry1 = clamp(Math.ceil(cy + M), 0, H);
  const rw = rx1 - rx0, rh = ry1 - ry0;
  const img = ctx.getImageData(rx0, ry0, rw, rh);
  const src = img.data;

  // ----- classify target pixels -----
  const ringIdx = [], intIdx = [], bndIdx = [], bndAng = [];
  for (let y = wy0; y < wy1; y++) {
    const dy = y + 0.5 - cy;
    for (let x = wx0; x < wx1; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.hypot(dx, dy);
      const li = ((y - ry0) * rw + (x - rx0)) * 4;
      if (d < r) intIdx.push(li);
      else if (d <= Rb + 1.5) ringIdx.push(li);
      if (d >= Rb - 1.5 - r * 0.06 && d <= Rb + 1.5 + r * 0.06) { bndIdx.push(li); bndAng.push(Math.atan2(dy, dx)); }
    }
  }
  const ringS = subsample(ringIdx, 900);
  const intS = subsample(intIdx, 600);

  // target ring stats
  let tvarL = 0;
  {
    let m = 0;
    for (const i of ringS) m += lum(src, i);
    m /= Math.max(1, ringS.length);
    for (const i of ringS) { const v = lum(src, i) - m; tvarL += v * v; }
    tvarL /= Math.max(1, ringS.length);
  }

  // ----- candidate search -----
  let best = null, bestCost = Infinity, bestOx = 0, bestOy = 0;
  if (ringS.length) {
    for (let di = 0; di < HEAL_DISTS.length; di++) {
      const dist = HEAL_DISTS[di] * r;
      for (let k = 0; k < HEAL_ANGLES; k++) {
        const ang = (k + (di % 2) * 0.5) * (2 * Math.PI / HEAL_ANGLES);
        const ox = Math.round(Math.cos(ang) * dist), oy = Math.round(Math.sin(ang) * dist);
        if (wx0 + ox < rx0 || wx1 + ox > rx1 || wy0 + oy < ry0 || wy1 + oy > ry1) continue;
        const off = (oy * rw + ox) * 4;
        // ring SSD with mean offset removed
        let s0 = 0, s1 = 0, s2 = 0, q0 = 0, q1 = 0, q2 = 0;
        for (const i of ringS) {
          const j = i + off;
          const d0 = src[i] - src[j], d1 = src[i + 1] - src[j + 1], d2 = src[i + 2] - src[j + 2];
          s0 += d0; s1 += d1; s2 += d2; q0 += d0 * d0; q1 += d1 * d1; q2 += d2 * d2;
        }
        const n = ringS.length;
        const m0 = s0 / n, m1 = s1 / n, m2 = s2 / n;
        const ssd = (q0 / n - m0 * m0) + (q1 / n - m1 * m1) + (q2 / n - m2 * m2);
        const offPen = 0.15 * (m0 * m0 + m1 * m1 + m2 * m2);
        // source ring luminance mean/var, interior deviation from it (detects blemishes/edges in source)
        let sm = 0, sv = 0;
        for (const i of ringS) sm += lum(src, i + off);
        sm /= n;
        for (const i of ringS) { const v = lum(src, i + off) - sm; sv += v * v; }
        sv /= n;
        let idev = 0;
        for (const i of intS) { const v = lum(src, i + off) - sm; idev += v * v; }
        idev /= Math.max(1, intS.length);
        const intPen = 2.0 * Math.max(0, idev - 1.3 * Math.max(sv, tvarL) - 2);
        const texPen = 0.5 * Math.abs(sv - tvarL);
        const cost = (ssd + offPen + intPen + texPen) * (1 + 0.04 * di);
        if (cost < bestCost) { bestCost = cost; best = off; bestOx = ox; bestOy = oy; }
      }
    }
  }

  // ----- boundary difference (target - source) per angular bin -----
  const K = clamp(Math.round(2 * Math.PI * Rb / 2.5), 16, 128);
  const bs = new Float64Array(K * 3), bc = new Float64Array(K);
  const soff = best == null ? null : best;
  for (let n = 0; n < bndIdx.length; n++) {
    const i = bndIdx[n];
    let k = Math.floor(((bndAng[n] + Math.PI) / (2 * Math.PI)) * K);
    if (k >= K) k = K - 1;
    if (soff == null) {
      bs[k * 3] += src[i]; bs[k * 3 + 1] += src[i + 1]; bs[k * 3 + 2] += src[i + 2];
    } else {
      const j = i + soff;
      bs[k * 3] += src[i] - src[j]; bs[k * 3 + 1] += src[i + 1] - src[j + 1]; bs[k * 3 + 2] += src[i + 2] - src[j + 2];
    }
    bc[k]++;
  }
  const f = fillBins(bs, bc, K);
  if (!f) return;
  // circular smoothing of the boundary function (suppress pixel noise imprinting)
  for (let pass = 0; pass < 2; pass++) {
    const t = f.slice();
    for (let k = 0; k < K; k++) {
      const a = (k + K - 1) % K, b = (k + 1) % K;
      for (let c = 0; c < 3; c++) f[k * 3 + c] = (t[a * 3 + c] + 2 * t[k * 3 + c] + t[b * 3 + c]) * 0.25;
    }
  }
  const cosK = new Float64Array(K), sinK = new Float64Array(K);
  for (let k = 0; k < K; k++) {
    const th = -Math.PI + (k + 0.5) * (2 * Math.PI / K);
    cosK[k] = Math.cos(th); sinK[k] = Math.sin(th);
  }

  // ----- composite into the write box -----
  // low band (3x3 binomial) blends linearly; the high band (grain) blends with variance
  // normalisation so the feather zone keeps the same texture energy (no smooth "halo" ring).
  const ww = wx1 - wx0, wh = wy1 - wy0;
  const res = ctx.createImageData(ww, wh);
  const rd = res.data;
  const R2 = Rb * Rb;
  const low = (lx, ly, c) => {   // 3x3 binomial at region coords, clamped
    let acc = 0;
    for (let j = -1; j <= 1; j++) {
      const yy = clamp(ly + j, 0, rh - 1), wy = j ? 1 : 2;
      for (let i = -1; i <= 1; i++) {
        const xx = clamp(lx + i, 0, rw - 1);
        acc += src[(yy * rw + xx) * 4 + c] * wy * (i ? 1 : 2);
      }
    }
    return acc / 16;
  };
  for (let y = wy0; y < wy1; y++) {
    const dy = y + 0.5 - cy;
    for (let x = wx0; x < wx1; x++) {
      const dx = x + 0.5 - cx;
      const d = Math.hypot(dx, dy);
      const o = ((y - wy0) * ww + (x - wx0)) * 4;
      const i = ((y - ry0) * rw + (x - rx0)) * 4;
      rd[o + 3] = src[i + 3];
      const w = 1 - smoothstep(r, Rb, d);
      if (w <= 0) { rd[o] = src[i]; rd[o + 1] = src[i + 1]; rd[o + 2] = src[i + 2]; continue; }
      // Poisson-kernel harmonic extension of the boundary difference f at (rho, phi)
      const rho = Math.min(d, Rb * 0.985);
      const ux = d > 1e-9 ? dx / d : 1, uy = d > 1e-9 ? dy / d : 0;
      const num = R2 - rho * rho, rr = R2 + rho * rho, tR = 2 * Rb * rho;
      let c0 = 0, c1 = 0, c2 = 0, ws = 0;
      for (let k = 0; k < K; k++) {
        const kk = num / (rr - tR * (cosK[k] * ux + sinK[k] * uy));
        c0 += kk * f[k * 3]; c1 += kk * f[k * 3 + 1]; c2 += kk * f[k * 3 + 2]; ws += kk;
      }
      const corr = [c0 / ws, c1 / ws, c2 / ws];
      const lx = x - rx0, ly = y - ry0;
      const norm = 1 / Math.sqrt(w * w + (1 - w) * (1 - w));
      for (let c = 0; c < 3; c++) {
        const tv = src[i + c];
        if (soff == null) { rd[o + c] = tv + w * (corr[c] - tv); continue; }
        const sv = src[i + soff + c];
        const tl = low(lx, ly, c), sl = low(lx + bestOx, ly + bestOy, c);
        const lo = tl + w * (sl + corr[c] - tl);
        const hi = ((1 - w) * (tv - tl) + w * (sv - sl)) * norm;
        rd[o + c] = lo + hi;
      }
    }
  }
  ctx.putImageData(res, wx0, wy0);
}

function lum(d, i) { return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; }

function subsample(arr, max) {
  if (arr.length <= max) return arr;
  const step = arr.length / max, out = new Array(max);
  for (let k = 0; k < max; k++) out[k] = arr[Math.floor(k * step)];
  return out;
}

// average bins; fill empty bins by circular linear interpolation. Returns Float64Array(K*3) or null.
function fillBins(bs, bc, K) {
  const f = new Float64Array(K * 3);
  const have = [];
  for (let k = 0; k < K; k++) if (bc[k] > 0) {
    have.push(k);
    for (let c = 0; c < 3; c++) f[k * 3 + c] = bs[k * 3 + c] / bc[k];
  }
  if (!have.length) return null;
  if (have.length === K) return f;
  for (let h = 0; h < have.length; h++) {
    const a = have[h], b = have[(h + 1) % have.length];
    const gap = ((b - a + K) % K) || K;
    for (let s = 1; s < gap; s++) {
      const k = (a + s) % K, t = s / gap;
      for (let c = 0; c < 3; c++) f[k * 3 + c] = f[a * 3 + c] * (1 - t) + f[b * 3 + c] * t;
    }
  }
  return f;
}

/* =====================================================================
 * Smooth: soft capsule-stroke mask × guided filter (self-guided, per channel)
 * + 25 % fine high-pass add-back.
 * ===================================================================== */

const SMOOTH_SIGMA_R = 18;  // range sigma in 0..255 levels → eps = sigma²
const TEXTURE_KEEP = 0.25;

function smoothOp(ctx, W, H, op) {
  const r = Math.max(1, +op.r || 0);
  const strength = clamp(+op.strength || 0, 0, 1);
  const pts = op.pts || [];
  const np = pts.length >> 1;
  if (!np || strength <= 0 || !isFinite(r)) return;

  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (let k = 0; k < np; k++) {
    const x = pts[2 * k], y = pts[2 * k + 1];
    if (x < minx) minx = x; if (x > maxx) maxx = x;
    if (y < miny) miny = y; if (y > maxy) maxy = y;
  }
  if (!isFinite(minx + miny + maxx + maxy)) return;
  const wx0 = clamp(Math.floor(minx - r - 1), 0, W), wx1 = clamp(Math.ceil(maxx + r + 1), 0, W);
  const wy0 = clamp(Math.floor(miny - r - 1), 0, H), wy1 = clamp(Math.ceil(maxy + r + 1), 0, H);
  if (wx1 <= wx0 || wy1 <= wy0) return;
  const ww = wx1 - wx0, wh = wy1 - wy0;

  // ----- soft stroke mask -----
  const mask = new Float32Array(ww * wh);
  const inner = r * 0.5;
  let any = false;
  const segs = Math.max(1, np - 1);
  for (let s = 0; s < segs; s++) {
    const ax = pts[2 * s], ay = pts[2 * s + 1];
    const bx = np > 1 ? pts[2 * s + 2] : ax, by = np > 1 ? pts[2 * s + 3] : ay;
    const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
    const x0 = clamp(Math.floor(Math.min(ax, bx) - r), wx0, wx1), x1 = clamp(Math.ceil(Math.max(ax, bx) + r), wx0, wx1);
    const y0 = clamp(Math.floor(Math.min(ay, by) - r), wy0, wy1), y1 = clamp(Math.ceil(Math.max(ay, by) + r), wy0, wy1);
    for (let y = y0; y < y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x < x1; x++) {
        const px = x + 0.5;
        let t = L2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / L2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - (ax + t * vx), ey = py - (ay + t * vy);
        const d2 = ex * ex + ey * ey;
        if (d2 >= r * r) continue;
        const m = 1 - smoothstep(inner, r, Math.sqrt(d2));
        const o = (y - wy0) * ww + (x - wx0);
        if (m > mask[o]) { mask[o] = m; any = true; }
      }
    }
  }
  if (!any) return;

  // ----- tile the write box; filter only tiles the mask touches (diagonal strokes) -----
  const s = Math.max(2, Math.round(r * 0.22));     // guided filter radius
  const t = Math.max(1, Math.round(r / 80));       // fine-texture high-pass radius
  const mg = s * 2 + t + 2;
  const T = Math.max(256, mg * 4);
  const res = ctx.createImageData(ww, wh);
  const rd = res.data;
  for (let ty = 0; ty < wh; ty += T) {
    for (let tx = 0; tx < ww; tx += T) {
      const ex = Math.min(ww, tx + T), ey = Math.min(wh, ty + T);
      // tight mask extent inside the tile
      let mx0 = ex, mx1 = tx, my0 = ey, my1 = ty;
      for (let y = ty; y < ey; y++) {
        const row = y * ww;
        for (let x = tx; x < ex; x++) if (mask[row + x] > 0) {
          if (x < mx0) mx0 = x; if (x >= mx1) mx1 = x + 1;
          if (y < my0) my0 = y; if (y >= my1) my1 = y + 1;
        }
      }
      smoothRect(ctx, W, H, wx0 + tx, wy0 + ty, wx0 + ex, wy0 + ey, mx1 > mx0 ? [wx0 + mx0, wy0 + my0, wx0 + mx1, wy0 + my1] : null,
        mask, wx0, wy0, ww, rd, s, t, mg, strength);
    }
  }
  ctx.putImageData(res, wx0, wy0);
}

// Process tile [x0,x1)×[y0,y1) (canvas px) into rd (write-box RGBA). act = mask extent (or null: copy).
function smoothRect(ctx, W, H, x0, y0, x1, y1, act, mask, wx0, wy0, ww, rd, s, t, mg, strength) {
  const cw = x1 - x0, ch = y1 - y0;
  // read original pixels for the whole tile (needed for untouched pixels) + margin around active part
  const ax0 = act ? act[0] : x0, ay0 = act ? act[1] : y0, ax1 = act ? act[2] : x0, ay1 = act ? act[3] : y0;
  const m2 = act ? mg : 0;
  const rx0 = clamp(Math.min(x0, ax0 - m2), 0, W), rx1 = clamp(Math.max(x1, ax1 + m2), 0, W);
  const ry0 = clamp(Math.min(y0, ay0 - m2), 0, H), ry1 = clamp(Math.max(y1, ay1 + m2), 0, H);
  const rw = rx1 - rx0, rh = ry1 - ry0;
  const d = ctx.getImageData(rx0, ry0, rw, rh).data;
  // copy tile as-is
  for (let y = 0; y < ch; y++) {
    let k = ((y + y0 - ry0) * rw + (x0 - rx0)) * 4, o = ((y + y0 - wy0) * ww + (x0 - wx0)) * 4;
    for (let x = 0; x < cw * 4; x++) rd[o + x] = d[k + x];
  }
  if (!act) return;
  // filter sub-region = active extent + margin (clipped to what we read)
  const fx0 = clamp(ax0 - mg, rx0, rx1), fx1 = clamp(ax1 + mg, rx0, rx1);
  const fy0 = clamp(ay0 - mg, ry0, ry1), fy1 = clamp(ay1 + mg, ry0, ry1);
  const fw = fx1 - fx0, fh = fy1 - fy0, N = fw * fh;
  const eps = SMOOTH_SIGMA_R * SMOOTH_SIGMA_R;
  const I = new Float32Array(N), II = new Float32Array(N);
  const mI = new Float32Array(N), mII = new Float32Array(N);
  const tmp = new Float32Array(N);
  const col = new Float64Array(fw);
  for (let c = 0; c < 3; c++) {
    for (let y = 0; y < fh; y++) {
      let k = ((y + fy0 - ry0) * rw + (fx0 - rx0)) * 4 + c, o = y * fw;
      for (let x = 0; x < fw; x++, k += 4, o++) { const v = d[k]; I[o] = v; II[o] = v * v; }
    }
    boxFilter(I, mI, tmp, col, fw, fh, s);
    boxFilter(II, mII, tmp, col, fw, fh, s);
    for (let k = 0; k < N; k++) {          // a -> II, b -> mI
      const m = mI[k], v = Math.max(0, mII[k] - m * m);
      const a = v / (v + eps);
      II[k] = a; mI[k] = m - a * m;
    }
    boxFilter(II, mII, tmp, col, fw, fh, s); // mean a
    boxFilter(mI, II, tmp, col, fw, fh, s);  // mean b
    boxFilter(I, mI, tmp, col, fw, fh, t);   // fine low-pass for texture high-pass
    for (let y = ay0; y < ay1; y++) {
      let k = (y - fy0) * fw + (ax0 - fx0);
      let mo = (y - wy0) * ww + (ax0 - wx0);
      for (let x = ax0; x < ax1; x++, k++, mo++) {
        const m = mask[mo];
        if (m <= 0) continue;
        const v = I[k];
        const target = mII[k] * v + II[k] + TEXTURE_KEEP * (v - mI[k]);
        rd[mo * 4 + c] = v + m * strength * (target - v);
      }
    }
  }
}

// separable box mean with clipped windows (exact normalization at borders)
// Horizontal: running sum per row. Vertical: row-major running column sums (cache friendly).
function boxFilter(src, dst, tmp, col, w, h, rad) {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s = 0;
    const e0 = rad < w ? rad : w - 1;
    for (let x = 0; x <= e0; x++) s += src[row + x];
    for (let x = 0; x < w; x++) {
      const a = x - rad < 0 ? 0 : x - rad, b = x + rad + 1 > w ? w : x + rad + 1;
      tmp[row + x] = s / (b - a);
      const add = x + rad + 1, sub = x - rad;
      if (add < w) s += src[row + add];
      if (sub >= 0) s -= src[row + sub];
    }
  }
  col.fill(0);
  const e1 = rad < h ? rad : h - 1;
  for (let y = 0; y <= e1; y++) { const row = y * w; for (let x = 0; x < w; x++) col[x] += tmp[row + x]; }
  for (let y = 0; y < h; y++) {
    const a = y - rad < 0 ? 0 : y - rad, b = y + rad + 1 > h ? h : y + rad + 1;
    const inv = 1 / (b - a), row = y * w;
    for (let x = 0; x < w; x++) dst[row + x] = col[x] * inv;
    const add = y + rad + 1, sub = y - rad;
    if (add < h) { const r2 = add * w; for (let x = 0; x < w; x++) col[x] += tmp[r2 + x]; }
    if (sub >= 0) { const r2 = sub * w; for (let x = 0; x < w; x++) col[x] -= tmp[r2 + x]; }
  }
}

/* =====================================================================
 * RetouchTool — pointer UI overlay
 * ===================================================================== */

const HL = 'rgba(245,184,61,.35)';
const MODES = ['heal', 'smooth', 'mosaic', 'blur', 'remove', 'maskAdd', 'maskErase', 'warp'];
const STROKE = ['smooth', 'mosaic', 'blur', 'remove', 'maskAdd', 'maskErase'];
const ACCENT = '#f5b83d';

export class RetouchTool {
  constructor(stageEl, { onOp } = {}) {
    this.stage = stageEl;
    this.onOp = onOp || (() => {});
    this.mode = 'off';
    this.imgW = 0; this.imgH = 0;
    this.brush = { heal: { size: 0.02, strength: 1 }, smooth: { size: 0.05, strength: 0.6 }, mosaic: { size: 0.05, strength: 0.5 }, blur: { size: 0.06, strength: 0.5 }, remove: { size: 0.04, strength: 1 }, maskAdd: { size: 0.04, strength: 1 }, maskErase: { size: 0.04, strength: 1 }, warp: { size: 0.08, strength: 1 } };
    this.g = null;          // active gesture
    this.cursor = null;     // {x,y} image px for outline
    this.flashUntil = 0;
    this.rings = [];
    this.touchIds = new Set();
    this.raf = 0;

    const cv = (this.canvas = document.createElement('canvas'));
    cv.className = 'rt-overlay';
    Object.assign(cv.style, {
      position: 'absolute', left: '0', top: '0', width: '100%', height: '100%',
      pointerEvents: 'none', visibility: 'hidden', touchAction: 'auto', zIndex: '5',
      userSelect: 'none', webkitUserSelect: 'none', webkitTouchCallout: 'none',
    });
    stageEl.appendChild(cv);
    this.ctx = cv.getContext('2d');

    this._resize = () => this._sizeCanvas();
    this.ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(this._resize) : null;
    if (this.ro) this.ro.observe(stageEl);
    else window.addEventListener('resize', this._resize);
    this._sizeCanvas();

    this._down = (e) => this._onDown(e);
    this._move = (e) => this._onMove(e);
    this._up = (e) => this._onUp(e);
    this._cancel = (e) => this._onCancel(e);
    this._leave = (e) => { if (e.pointerType === 'mouse' && !this.g) { this.cursor = null; this._draw(); } };
    cv.addEventListener('pointerdown', this._down);
    cv.addEventListener('pointermove', this._move);
    cv.addEventListener('pointerup', this._up);
    cv.addEventListener('pointercancel', this._cancel);
    cv.addEventListener('lostpointercapture', this._cancel);
    cv.addEventListener('pointerleave', this._leave);
    cv.addEventListener('contextmenu', (this._ctxmenu = (e) => { if (this.mode !== 'off') e.preventDefault(); }));

    // Global capture-phase pointer bookkeeping: runs before any host listener can swallow a 2nd finger.
    this._gDown = (e) => {
      if (e.pointerType === 'mouse') return;
      if (e.isPrimary) this.touchIds.clear();
      this.touchIds.add(e.pointerId);
      if (this.g && this.touchIds.size > 1) this._abort();
    };
    this._gUp = (e) => { this.touchIds.delete(e.pointerId); };
    this._gTouch = (e) => { if (this.g && e.touches && e.touches.length > 1) this._abort(); };
    window.addEventListener('pointerdown', this._gDown, true);
    window.addEventListener('pointerup', this._gUp, true);
    window.addEventListener('pointercancel', this._gUp, true);
    window.addEventListener('touchstart', this._gTouch, { capture: true, passive: true });
  }

  setImageSize(w, h) {
    this.imgW = Math.max(0, +w || 0);
    this.imgH = Math.max(0, +h || 0);
    this._draw();
  }

  setMode(mode) {
    const m = MODES.includes(mode) ? mode : 'off';
    if (this.g) this._abort();
    this.mode = m;
    const on = m !== 'off';
    Object.assign(this.canvas.style, {
      pointerEvents: on ? 'auto' : 'none',
      visibility: on ? 'visible' : 'hidden',
      touchAction: on ? 'none' : 'auto',
      cursor: on ? 'crosshair' : '',
    });
    if (!on) { this.cursor = null; this.rings = []; this.flashUntil = 0; }
    this._draw();
  }

  // { size, strength, mode? } — applies to `mode` if given, else to the current mode
  // (or to 'smooth' while off if size not specified for heal).
  setBrush({ size, strength, mode } = {}) {
    const key = MODES.includes(mode) ? mode : MODES.includes(this.mode) ? this.mode : null;
    const targets = key ? [key] : ['smooth'];
    let sizeChanged = false;
    for (const k of targets) {
      const b = this.brush[k];
      if (size != null && isFinite(size) && size > 0 && size !== b.size) { b.size = +size; sizeChanged = true; }
      if (strength != null && isFinite(strength)) b.strength = clamp(+strength, 0, 1);
    }
    if (sizeChanged && this.mode !== 'off' && !this.g) {
      this.flashUntil = performance.now() + 800;
      this.flashPos = this._visibleCenter();
      this._loop();
    }
  }

  destroy() {
    this._abort();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.ro) this.ro.disconnect(); else window.removeEventListener('resize', this._resize);
    window.removeEventListener('pointerdown', this._gDown, true);
    window.removeEventListener('pointerup', this._gUp, true);
    window.removeEventListener('pointercancel', this._gUp, true);
    window.removeEventListener('touchstart', this._gTouch, { capture: true });
    const cv = this.canvas;
    cv.removeEventListener('pointerdown', this._down);
    cv.removeEventListener('pointermove', this._move);
    cv.removeEventListener('pointerup', this._up);
    cv.removeEventListener('pointercancel', this._cancel);
    cv.removeEventListener('lostpointercapture', this._cancel);
    cv.removeEventListener('pointerleave', this._leave);
    cv.removeEventListener('contextmenu', this._ctxmenu);
    cv.remove();
    this.onOp = () => {};
  }

  /* ---------- internals ---------- */

  _radiusPx() {
    const b = this.brush[this.mode] || this.brush.smooth;
    return b.size * Math.min(this.imgW, this.imgH);
  }

  _sizeCanvas() {
    const cv = this.canvas;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.min(4096, Math.round(cv.clientWidth * dpr)));
    const h = Math.max(1, Math.min(4096, Math.round(cv.clientHeight * dpr)));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    this._draw();
  }

  _toImage(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * this.imgW,
      y: ((e.clientY - rect.top) / rect.height) * this.imgH,
    };
  }

  _visibleCenter() {
    const rect = this.canvas.getBoundingClientRect();
    const vw = window.innerWidth || rect.right, vh = window.innerHeight || rect.bottom;
    const l = Math.max(rect.left, 0), r = Math.min(rect.right, vw);
    const t = Math.max(rect.top, 0), b = Math.min(rect.bottom, vh);
    const cx = r > l ? (l + r) / 2 : rect.left + rect.width / 2;
    const cy = b > t ? (t + b) / 2 : rect.top + rect.height / 2;
    return this._toImage({ clientX: cx, clientY: cy });
  }

  _onDown(e) {
    if (this.mode === 'off' || !this.imgW || !this.imgH) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.g) { this._abort(); return; }                 // second pointer on our canvas
    if (e.pointerType !== 'mouse' && this.touchIds.size > 1) return;
    e.preventDefault();
    const p = this._toImage(e);
    if (!p) return;
    try { this.canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const r = this._radiusPx();
    this.g = {
      id: e.pointerId, mode: this.mode, r,
      strength: (this.brush[this.mode] || this.brush.smooth).strength,
      sx: e.clientX, sy: e.clientY, moved: 0,
      start: p, pts: [p.x, p.y], last: p,
    };
    this.cursor = p;
    this.flashUntil = 0;
    this._draw();
  }

  _onMove(e) {
    const g = this.g;
    if (!g) {
      if (e.pointerType === 'mouse' && this.mode !== 'off' && this.imgW) { this.cursor = this._toImage(e); this._draw(); }
      return;
    }
    if (e.pointerId !== g.id) return;
    const p = this._toImage(e);
    if (!p) return;
    g.moved = Math.max(g.moved, Math.hypot(e.clientX - g.sx, e.clientY - g.sy));
    this.cursor = p;
    g.last = p;
    if (STROKE.includes(g.mode)) {
      const n = g.pts.length;
      if (Math.hypot(p.x - g.pts[n - 2], p.y - g.pts[n - 1]) >= g.r * 0.25) g.pts.push(p.x, p.y);
    }
    this._draw();
  }

  _onUp(e) {
    const g = this.g;
    if (!g || e.pointerId !== g.id) return;
    this.g = null;
    try { this.canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    if (e.pointerType !== 'mouse') this.cursor = null;
    if (g.mode === 'warp') {
      const l = g.last || g.start;
      if (Math.hypot(l.x - g.start.x, l.y - g.start.y) > 1) this.onOp({ type: 'warp', x: g.start.x, y: g.start.y, dx: l.x - g.start.x, dy: l.y - g.start.y, r: g.r });
    } else if (g.mode === 'heal') {
      if (g.moved < 10) {
        const op = { type: 'heal', x: g.start.x, y: g.start.y, r: g.r };
        this.rings.push({ x: op.x, y: op.y, r: op.r, t0: performance.now() });
        this._loop();
        this.onOp(op);
      }
    } else if (STROKE.includes(g.mode)) {
      const pts = g.pts.slice();
      const n = pts.length, l = g.last;
      if (l && (l.x !== pts[n - 2] || l.y !== pts[n - 1]) && Math.hypot(l.x - pts[n - 2], l.y - pts[n - 1]) > 0.5) pts.push(l.x, l.y);
      const side = Math.min(this.imgW, this.imgH);
      if (g.mode === 'smooth') this.onOp({ type: 'smooth', r: g.r, strength: g.strength, pts });
      else if (g.mode === 'mosaic') this.onOp({ type: 'mosaic', r: g.r, cell: Math.max(3, (0.008 + g.strength * 0.035) * side), pts });
      else if (g.mode === 'blur') this.onOp({ type: 'blur', r: g.r, amt: Math.max(2, (0.004 + g.strength * 0.03) * side), pts });
      else this.onOp({ type: g.mode, r: g.r, pts });
    }
    this._draw();
  }

  _onCancel(e) {
    if (this.g && e.pointerId === this.g.id) this._abort();
  }

  _abort() {
    const g = this.g;
    if (!g) return;
    this.g = null;
    try { if (this.canvas.hasPointerCapture(g.id)) this.canvas.releasePointerCapture(g.id); } catch (_) { /* ignore */ }
    this.cursor = null;
    this._draw();
  }

  _loop() {
    if (this.raf) return;
    const tick = () => {
      this.raf = 0;
      const now = performance.now();
      this.rings = this.rings.filter((k) => now - k.t0 < 500);
      this._paint(now);
      if (this.rings.length || now < this.flashUntil) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  _draw() {
    if (this._pending) return;
    this._pending = true;
    requestAnimationFrame(() => { this._pending = false; this._paint(performance.now()); });
  }

  _paint(now) {
    const cv = this.canvas, ctx = this.ctx;
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (this.mode === 'off' || !this.imgW || !this.imgH) return;
    const sx = cv.width / this.imgW, sy = cv.height / this.imgH;
    const rect = cv.getBoundingClientRect();
    const vis = cv.clientWidth ? rect.width / cv.clientWidth : 1;   // ancestor CSS zoom
    const px = (cv.width / Math.max(1, cv.clientWidth)) / Math.max(1e-3, vis); // canvas px per screen px

    const g = this.g;
    if (g && STROKE.includes(g.mode)) {
      ctx.save();
      ctx.scale(sx, sy);
      ctx.strokeStyle = HL; ctx.fillStyle = HL;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.lineWidth = g.r * 2;
      const p = g.pts;
      ctx.beginPath();
      if (p.length === 2 && (!g.last || (g.last.x === p[0] && g.last.y === p[1]))) {
        ctx.arc(p[0], p[1], g.r, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.moveTo(p[0], p[1]);
        for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
        if (g.last) ctx.lineTo(g.last.x, g.last.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    const outline = (x, y, r, alpha) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.ellipse(x * sx, y * sy, Math.max(1, r * sx), Math.max(1, r * sy), 0, 0, Math.PI * 2);
      ctx.lineWidth = 3 * px; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.stroke();
      ctx.lineWidth = 1.5 * px; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.stroke();
      ctx.restore();
    };

    if (g && g.mode === 'warp' && g.last) { // mũi tên hướng đẩy
      ctx.save(); ctx.lineWidth = 2.5 * px; ctx.strokeStyle = ACCENT; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(g.start.x * sx, g.start.y * sy); ctx.lineTo(g.last.x * sx, g.last.y * sy); ctx.stroke(); ctx.restore();
    }
    const r = g ? g.r : this._radiusPx();
    if (this.cursor && (g || this.cursor)) outline(this.cursor.x, this.cursor.y, r, 1);
    else if (now < this.flashUntil && this.flashPos) outline(this.flashPos.x, this.flashPos.y, r, clamp((this.flashUntil - now) / 300, 0, 1));

    for (const k of this.rings) {
      const t = clamp((now - k.t0) / 500, 0, 1);
      const e = 1 - (1 - t) * (1 - t);
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.beginPath();
      ctx.ellipse(k.x * sx, k.y * sy, Math.max(1, k.r * (0.6 + 0.9 * e) * sx), Math.max(1, k.r * (0.6 + 0.9 * e) * sy), 0, 0, Math.PI * 2);
      ctx.lineWidth = 2.5 * px; ctx.strokeStyle = ACCENT; ctx.stroke();
      ctx.restore();
    }
  }
}
