// reshape.js — landmark-driven face beautify: liquify-style reshaping + masked skin smoothing,
// skin brighten and eye brighten. Dependency-free ES module, pure canvas/typed-array code.
//
//   applyFace(canvas, faces, params) -> NEW canvas (same size); input is never mutated.
//   faces: [{ pts: Float32Array(478*2) image px }]  (from face.js)
//
// Warp: per face, a displacement field is the sum of compactly supported kernels
// w = (1 - q²)² (q = normalised anisotropic distance; may use different radii on each side of the
// centre, still C¹). Kernels are anchored to landmarks and expressed in face units S (≈ inter-ocular
// distance) on the face axes (eye line / eye→chin), so they follow size and roll. The forward field is
// inverted by fixed-point iteration on a coarse grid (backward mapping), and the whole field is scaled
// down if the backward map's Jacobian determinant gets small anywhere (never folds). Every kernel's
// support lies inside the processed region, so the field is exactly 0 at the region edge (no seams).

export const FACE_PARAMS = [
  { key: 'slim', label: 'Thon mặt', min: 0, max: 100 },
  { key: 'chin', label: 'Cằm', min: -100, max: 100 },
  { key: 'jaw', label: 'Gọt hàm', min: 0, max: 100 },
  { key: 'eyes', label: 'Mắt to', min: 0, max: 100 },
  { key: 'forehead', label: 'Trán', min: -100, max: 100 },
  { key: 'noseLen', label: 'Mũi cao/thấp', min: -100, max: 100 },
  { key: 'noseWidth', label: 'Mũi thon', min: 0, max: 100 },
  { key: 'mouth', label: 'Miệng', min: -100, max: 100 },
  { key: 'smile', label: 'Khoé miệng', min: 0, max: 100 },
  { key: 'smooth', label: 'Mịn da', min: 0, max: 100 },
  { key: 'brighten', label: 'Sáng da', min: 0, max: 100 },
  { key: 'eyeBright', label: 'Mắt sáng', min: 0, max: 100 },
];

export const AUTO_BEAUTY = { slim: 25, chin: 0, jaw: 15, eyes: 20, forehead: 0, noseLen: 0, noseWidth: 15, mouth: 0, smile: 10, smooth: 55, brighten: 25, eyeBright: 20 };

export function isNeutral(params) {
  if (!params) return true;
  for (const p of FACE_PARAMS) {
    const v = +params[p.key];
    if (isFinite(v) && Math.abs(v) > 0.001) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ landmarks */

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const EYE_A = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const EYE_B = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const BROW_A = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
const BROW_B = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const EYE_CHIN_RATIO = 2.0; // ≈ upper range of (eye-line → chin) / inter-ocular distance for a frontal face

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function frameOf(pts) {
  const c = (idx) => {
    let x = 0, y = 0;
    for (const i of idx) { x += pts[2 * i]; y += pts[2 * i + 1]; }
    return [x / idx.length, y / idx.length];
  };
  const eA = c([33, 133, 159, 145]), eB = c([263, 362, 386, 374]);
  let rx = eB[0] - eA[0], ry = eB[1] - eA[1];
  const iod = Math.hypot(rx, ry) || 1;
  rx /= iod; ry /= iod;
  const E = [(eA[0] + eB[0]) / 2, (eA[1] + eB[1]) / 2];
  let dx = -ry, dy = rx;
  const ch = [pts[304], pts[305]]; // 152
  if ((ch[0] - E[0]) * dx + (ch[1] - E[1]) * dy < 0) { dx = -dx; dy = -dy; }
  const eyeChin = Math.abs((ch[0] - E[0]) * dx + (ch[1] - E[1]) * dy);
  // yaw shrinks the eye distance but not the face height
  const S = Math.max(iod, eyeChin / EYE_CHIN_RATIO);
  return { eA, eB, E, rx, ry, dx, dy, S, iod };
}

/* ------------------------------------------------------------------ kernels */
// kernel record (flat array, 12 numbers): cx, cy, ax, ay, r1n, r1p, r2n, r2p, type(0 translate, 1 scale), vx|k, vy, rmax
const KS = 12;

function buildKernels(pts, F, p) {
  const K = [];
  const { rx, ry, dx, dy, S, E } = F;
  const P = (i) => [pts[2 * i], pts[2 * i + 1]];
  const sOf = (q) => (q[0] - E[0]) * rx + (q[1] - E[1]) * ry;
  const tOf = (q) => (q[0] - E[0]) * dx + (q[1] - E[1]) * dy;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const push = (c, r1n, r1p, r2n, r2p, type, v0, v1) => {
    K.push(c[0], c[1], rx, ry, r1n, r1p, r2n, r2p, type, v0, v1, Math.max(r1n, r1p, r2n, r2p));
  };
  // translate kernel on one side of the face: radii given as inward/outward (along eye line) and up/down
  const side = (c, rIn, rOut, rUp, rDown, vIn, vUp) => {
    const sg = sOf(c) >= 0 ? 1 : -1;            // +1: right side of the image-space face axis
    const ix = -sg * rx, iy = -sg * ry;           // inward unit vector
    const vx = vIn * ix - vUp * dx, vy = vIn * iy - vUp * dy;
    if (Math.abs(vx) + Math.abs(vy) < 1e-3) return;
    if (sg > 0) push(c, rIn, rOut, rUp, rDown, 0, vx, vy);
    else push(c, rOut, rIn, rUp, rDown, 0, vx, vy);
  };
  const along = (c, rL, rR, rUp, rDown, vDown) => { // translate along the face axis (down = +)
    if (Math.abs(vDown) < 1e-3) return;
    push(c, rL, rR, rUp, rDown, 0, vDown * dx, vDown * dy);
  };

  const a = (k) => clamp((+p[k] || 0) / 100, -1, 1);

  // --- face slim: lower cheeks pulled toward the face axis
  const slim = clamp(a('slim'), 0, 1);
  if (slim > 0) {
    for (const i of [58, 288]) side(P(i), 0.75 * S, 0.5 * S, 0.95 * S, 0.75 * S, 0.11 * S * slim, 0);
    for (const i of [93, 323]) side(P(i), 0.55 * S, 0.4 * S, 0.5 * S, 0.5 * S, 0.035 * S * slim, 0);
  }
  // --- jaw: jaw angle narrowed and lifted slightly
  const jaw = clamp(a('jaw'), 0, 1);
  if (jaw > 0) {
    for (const i of [172, 397]) side(P(i), 0.5 * S, 0.38 * S, 0.45 * S, 0.45 * S, 0.075 * S * jaw, 0.025 * S * jaw);
    for (const i of [150, 379]) side(P(i), 0.4 * S, 0.32 * S, 0.35 * S, 0.35 * S, 0.04 * S * jaw, 0.015 * S * jaw);
  }
  // --- chin: + longer, − shorter
  const chin = a('chin');
  if (chin) {
    const c = P(152);
    const up = clamp(dist(c, P(17)) * 1.05, 0.35 * S, 0.7 * S);
    along(c, 0.6 * S, 0.6 * S, up, 0.42 * S, 0.11 * S * chin);
  }
  // --- eyes bigger: isotropic magnification at each eye centre
  const eyes = clamp(a('eyes'), 0, 1);
  if (eyes > 0) {
    for (const c of [F.eA, F.eB]) push(c, 0.52 * S, 0.52 * S, 0.42 * S, 0.42 * S, 1, 0.2 * eyes, 0);
  }
  // --- forehead: + higher (hairline up), − lower; brows stay put
  const fh = a('forehead');
  if (fh) {
    const c = P(10);
    const browT = (tOf(P(105)) + tOf(P(334))) / 2;
    const down = clamp((browT - tOf(c)) * 0.9, 0.25 * S, 0.9 * S);
    along(c, 1.15 * S, 1.15 * S, 0.65 * S, down, -0.13 * S * fh);
  }
  // --- nose length: + longer (tip/base down), − shorter
  const nl = a('noseLen');
  if (nl) {
    const tip = P(1), base = P(2);
    const c = [(tip[0] + base[0]) / 2, (tip[1] + base[1]) / 2];
    const down = clamp((tOf(P(0)) - tOf(c)) * 0.9, 0.12 * S, 0.35 * S);
    const up = clamp((tOf(c) - tOf(P(6))) * 0.9, 0.25 * S, 0.7 * S);
    along(c, 0.32 * S, 0.32 * S, up, down, 0.07 * S * nl);
  }
  // --- nose width: alar wings toward the nose axis
  const nw = clamp(a('noseWidth'), 0, 1);
  if (nw > 0) {
    for (const i of [129, 358]) side(P(i), 0.2 * S, 0.17 * S, 0.22 * S, 0.17 * S, 0.04 * S * nw, 0);
    for (const i of [48, 278]) side(P(i), 0.15 * S, 0.14 * S, 0.18 * S, 0.18 * S, 0.015 * S * nw, 0);
  }
  // --- mouth size: magnification about the mouth centre
  const mo = a('mouth');
  if (mo) {
    const c = [(pts[26] + pts[28]) / 2, (pts[27] + pts[29]) / 2]; // 13, 14
    const halfW = Math.abs(sOf(P(291)) - sOf(P(61))) / 2;
    const rs = clamp(halfW * 1.7, 0.4 * S, 0.8 * S);
    const rUp = clamp((tOf(c) - tOf(P(2))) * 0.95, 0.18 * S, 0.45 * S);
    push(c, rs, rs, rUp, 0.36 * S, 1, 0.16 * mo, 0);
  }
  // --- smile: lift mouth corners
  const sm = clamp(a('smile'), 0, 1);
  if (sm > 0) {
    for (const i of [61, 291]) side(P(i), 0.17 * S, 0.2 * S, 0.2 * S, 0.2 * S, -0.008 * S * sm, 0.05 * S * sm);
  }
  return new Float64Array(K);
}

// forward displacement at (x, y) (image px), accumulated into out[0], out[1]
function evalField(K, n, x, y, lam, out) {
  let fx = 0, fy = 0;
  for (let o = 0; o < n; o += KS) {
    const ddx = x - K[o], ddy = y - K[o + 1];
    const rm = K[o + 11];
    if (ddx > rm || ddx < -rm || ddy > rm || ddy < -rm) continue;
    const ax = K[o + 2], ay = K[o + 3];
    const u = ddx * ax + ddy * ay;          // along eye line
    const v = -ddx * ay + ddy * ax;         // along face axis (dx,dy = (-ay, ax))
    const qa = u / (u < 0 ? K[o + 4] : K[o + 5]);
    const qb = v / (v < 0 ? K[o + 6] : K[o + 7]);
    const q2 = qa * qa + qb * qb;
    if (q2 >= 1) continue;
    const w = (1 - q2) * (1 - q2);
    if (K[o + 8] === 0) { fx += w * K[o + 9]; fy += w * K[o + 10]; }
    else { const k = w * K[o + 9]; fx += k * ddx; fy += k * ddy; }
  }
  out[0] = fx * lam; out[1] = fy * lam;
}

function kernelBounds(K, n) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let o = 0; o < n; o += KS) {
    const r = K[o + 11];
    x0 = Math.min(x0, K[o] - r); x1 = Math.max(x1, K[o] + r);
    y0 = Math.min(y0, K[o + 1] - r); y1 = Math.max(y1, K[o + 1] + r);
  }
  return [x0, y0, x1, y1];
}

/* ------------------------------------------------------------------ helpers */

function makeCanvas(w, h) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

// separable box mean, clipped windows (exact normalisation at borders)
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

function blurInPlace(a, w, h, rad, passes) {
  if (rad < 1) return;
  const tmp = new Float32Array(w * h), col = new Float64Array(w);
  for (let i = 0; i < passes; i++) boxFilter(a, a, tmp, col, w, h, rad);
}

function polyPath(ctx, pts, idx) {
  ctx.beginPath();
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k];
    if (k) ctx.lineTo(pts[2 * i], pts[2 * i + 1]); else ctx.moveTo(pts[2 * i], pts[2 * i + 1]);
  }
  ctx.closePath();
}

// rasterise a soft mask (0..1) of size w×h whose pixel (i,j) covers image px [ox+i*f, ox+(i+1)*f)
function rasterMask(w, h, ox, oy, f, draw) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(1 / f, 0, 0, 1 / f, -ox / f, -oy / f);
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff';
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  draw(ctx);
  const d = ctx.getImageData(0, 0, w, h).data;
  const m = new Float32Array(w * h);
  for (let i = 0, j = 3; i < m.length; i++, j += 4) m[i] = d[j] / 255;
  c.width = c.height = 0;
  return m;
}

/* ------------------------------------------------------------------ main */

export function applyFace(canvas, faces, params) {
  const W = canvas.width, H = canvas.height;
  const out = makeCanvas(W, H);
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0);
  if (!faces || !faces.length || isNeutral(params)) return out;
  for (const f of faces) {
    if (!f || !f.pts || f.pts.length < 468 * 2) continue;
    try { processFace(ctx, W, H, f.pts, params); } catch (e) { console.warn('[reshape] face skipped', e); }
  }
  return out;
}

function processFace(ctx, W, H, pts0, params) {
  const F = frameOf(pts0);
  const S = F.S;
  if (!(S > 4) || !isFinite(S)) return;
  const K = buildKernels(pts0, F, params);
  const nK = K.length;

  const smooth = clamp((+params.smooth || 0) / 100, 0, 1);
  const bright = clamp((+params.brighten || 0) / 100, 0, 1);
  const eyeB = clamp((+params.eyeBright || 0) / 100, 0, 1);

  // ---- region: kernel supports ∪ face oval (+ margin for the warped oval), clipped to the image
  let ox0 = Infinity, oy0 = Infinity, ox1 = -Infinity, oy1 = -Infinity;
  for (const i of OVAL) {
    const x = pts0[2 * i], y = pts0[2 * i + 1];
    if (x < ox0) ox0 = x; if (x > ox1) ox1 = x;
    if (y < oy0) oy0 = y; if (y > oy1) oy1 = y;
  }
  const pad = 0.7 * S; // covers the forehead extension + mask feather
  let bx0 = ox0 - pad, by0 = oy0 - pad, bx1 = ox1 + pad, by1 = oy1 + pad;
  if (nK) {
    const kb = kernelBounds(K, nK);
    bx0 = Math.min(bx0, kb[0] - 2); by0 = Math.min(by0, kb[1] - 2);
    bx1 = Math.max(bx1, kb[2] + 2); by1 = Math.max(by1, kb[3] + 2);
  }
  const rx0 = clamp(Math.floor(bx0), 0, W), ry0 = clamp(Math.floor(by0), 0, H);
  const rx1 = clamp(Math.ceil(bx1), 0, W), ry1 = clamp(Math.ceil(by1), 0, H);
  const rw = rx1 - rx0, rh = ry1 - ry0;
  if (rw < 2 || rh < 2) return;

  const img = ctx.getImageData(rx0, ry0, rw, rh);
  let data = img.data;
  let pts = pts0;

  // ================= warp =================
  if (nK) {
    const g = Math.max(2, Math.round(S * 0.025));
    const gw = Math.ceil((rw - 1) / g) + 1, gh = Math.ceil((rh - 1) / g) + 1;
    const BX = new Float32Array(gw * gh), BY = new Float32Array(gw * gh);
    const tmp = [0, 0];
    let lam = 1;
    for (let attempt = 0; attempt < 8; attempt++) {
      for (let j = 0; j < gh; j++) {
        const py = ry0 + j * g + 0.5;
        for (let i = 0; i < gw; i++) {
          const px = rx0 + i * g + 0.5;
          let qx = px, qy = py;
          for (let it = 0; it < 5; it++) {
            evalField(K, nK, qx, qy, lam, tmp);
            qx = px - tmp[0]; qy = py - tmp[1];
          }
          BX[j * gw + i] = qx - px; BY[j * gw + i] = qy - py;
        }
      }
      // min Jacobian determinant of the backward map p -> p + B(p)
      let minDet = Infinity;
      for (let j = 0; j + 1 < gh; j++) {
        for (let i = 0; i + 1 < gw; i++) {
          const o = j * gw + i;
          const a11 = 1 + (BX[o + 1] - BX[o]) / g, a12 = (BX[o + gw] - BX[o]) / g;
          const a21 = (BY[o + 1] - BY[o]) / g, a22 = 1 + (BY[o + gw] - BY[o]) / g;
          const det = a11 * a22 - a12 * a21;
          if (det < minDet) minDet = det;
        }
      }
      if (minDet >= 0.4) break;
      lam *= 0.75;
    }

    const src = data;
    const dst = new Uint8ClampedArray(src);
    const rowStride = rw * 4;
    for (let cj = 0; cj + 1 < gh; cj++) {
      const y0 = cj * g, y1 = Math.min(rh, y0 + g);
      for (let ci = 0; ci + 1 < gw; ci++) {
        const o = cj * gw + ci;
        const x00 = BX[o], x10 = BX[o + 1], x01 = BX[o + gw], x11 = BX[o + gw + 1];
        const y00 = BY[o], y10 = BY[o + 1], y01 = BY[o + gw], y11 = BY[o + gw + 1];
        if (Math.max(Math.abs(x00), Math.abs(x10), Math.abs(x01), Math.abs(x11),
          Math.abs(y00), Math.abs(y10), Math.abs(y01), Math.abs(y11)) < 0.02) continue;
        const x0 = ci * g, x1 = Math.min(rw, x0 + g);
        for (let y = y0; y < y1; y++) {
          const ty = (y - y0) / g;
          const lx0 = x00 + (x01 - x00) * ty, lx1 = x10 + (x11 - x10) * ty;
          const ly0 = y00 + (y01 - y00) * ty, ly1 = y10 + (y11 - y10) * ty;
          let di = (y * rw + x0) * 4;
          for (let x = x0; x < x1; x++, di += 4) {
            const tx = (x - x0) / g;
            let sx = x + lx0 + (lx1 - lx0) * tx;
            let sy = y + ly0 + (ly1 - ly0) * tx;
            if (sx < 0) sx = 0; else if (sx > rw - 1) sx = rw - 1;
            if (sy < 0) sy = 0; else if (sy > rh - 1) sy = rh - 1;
            const ix = sx | 0, iy = sy | 0;
            const fx = sx - ix, fy = sy - iy;
            const i00 = (iy * rw + ix) * 4;
            const i10 = ix < rw - 1 ? i00 + 4 : i00;
            const i01 = iy < rh - 1 ? i00 + rowStride : i00;
            const i11 = ix < rw - 1 ? i01 + 4 : i01;
            const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
            dst[di] = src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11;
            dst[di + 1] = src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11;
            dst[di + 2] = src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11;
            dst[di + 3] = src[i00 + 3] * w00 + src[i10 + 3] * w10 + src[i01 + 3] * w01 + src[i11 + 3] * w11;
          }
        }
      }
    }
    data = dst;
    // landmarks after the warp (forward field)
    pts = new Float32Array(pts0.length);
    for (let i = 0; i + 1 < pts0.length; i += 2) {
      evalField(K, nK, pts0[i], pts0[i + 1], lam, tmp);
      pts[i] = pts0[i] + tmp[0]; pts[i + 1] = pts0[i + 1] + tmp[1];
    }
  }

  // ================= skin smoothing + brighten =================
  if (smooth > 0 || bright > 0) skinPass(data, rx0, ry0, rw, rh, pts, S, smooth, bright);
  // ================= eyes =================
  if (eyeB > 0) for (const ring of [EYE_A, EYE_B]) eyePass(data, rx0, ry0, rw, rh, pts, ring, S, eyeB);

  if (data !== img.data) img.data.set(data);
  ctx.putImageData(img, rx0, ry0);
}

// Face oval with the forehead part raised toward the hairline (MediaPipe's oval top sits mid-forehead),
// optionally with the chin part lowered (soft blend into the neck for the brighten mask).
function extendedOval(pts, S, liftTop, dropBottom) {
  const F = frameOf(pts);
  const tTop = (pts[21] - F.E[0]) * F.dx + (pts[22] - F.E[1]) * F.dy;  // landmark 10 (negative)
  const tBot = (pts[304] - F.E[0]) * F.dx + (pts[305] - F.E[1]) * F.dy; // landmark 152 (positive)
  const out = new Float32Array(OVAL.length * 2);
  OVAL.forEach((i, k) => {
    const x = pts[2 * i], y = pts[2 * i + 1];
    const t = (x - F.E[0]) * F.dx + (y - F.E[1]) * F.dy;
    const u = tTop < 0 ? clamp(t / tTop, 0, 1) : 0;
    const v = tBot > 0 ? clamp((t / tBot - 0.4) / 0.6, 0, 1) : 0;
    const off = -liftTop * S * u * u + dropBottom * S * v * v;
    out[2 * k] = x + F.dx * off; out[2 * k + 1] = y + F.dy * off;
  });
  return out;
}
const SEQ = OVAL.map((_, k) => k);

function skinPass(data, rx0, ry0, rw, rh, pts, S, smooth, bright) {
  const ov = extendedOval(pts, S, 0.28, 0);
  const ovB = extendedOval(pts, S, 0.28, 0.3);
  // bbox of the (warped, extended) oval, in region coords
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < ovB.length; k += 2) {
    const x = ovB[k] - rx0, y = ovB[k + 1] - ry0;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const m = 0.25 * S;
  const sx0 = clamp(Math.floor(x0 - m), 0, rw), sy0 = clamp(Math.floor(y0 - m), 0, rh);
  const sx1 = clamp(Math.ceil(x1 + m), 0, rw), sy1 = clamp(Math.ceil(y1 + m), 0, rh);
  const bw = sx1 - sx0, bh = sy1 - sy0;
  if (bw < 4 || bh < 4) return;

  // low-resolution working grid: ~80 px per face unit
  const f = Math.max(1, Math.round(S / 80));
  const lw = Math.ceil(bw / f), lh = Math.ceil(bh / f), N = lw * lh;

  // ---- soft skin mask (image px → low-res), oval eroded, minus eyes/brows/lips/nostrils
  const ox = rx0 + sx0, oy = ry0 + sy0;
  const mask = rasterMask(lw, lh, ox, oy, f, (c) => {
    polyPath(c, ov, SEQ); c.fill();
    c.globalCompositeOperation = 'destination-out';
    c.lineWidth = 0.1 * S; polyPath(c, ov, SEQ); c.stroke();
    c.lineWidth = 0.07 * S;
    for (const r of [EYE_A, EYE_B]) { polyPath(c, pts, r); c.fill(); c.stroke(); }
    c.lineWidth = 0.05 * S;
    for (const r of [BROW_A, BROW_B]) { polyPath(c, pts, r); c.fill(); c.stroke(); }
    c.lineWidth = 0.035 * S;
    polyPath(c, pts, LIPS); c.fill(); c.stroke();
    for (const i of [79, 309, 64, 294]) {
      c.beginPath(); c.arc(pts[2 * i], pts[2 * i + 1], 0.05 * S, 0, Math.PI * 2); c.fill();
    }
  });
  blurInPlace(mask, lw, lh, Math.max(1, Math.round(0.035 * S / f)), 2);
  // brighten mask: whole (extended) face minus lips, very soft edge
  let bmask = mask;
  if (bright > 0) {
    bmask = rasterMask(lw, lh, ox, oy, f, (c) => {
      polyPath(c, ovB, SEQ); c.fill();
      c.globalCompositeOperation = 'destination-out';
      c.lineWidth = 0.04 * S; polyPath(c, ovB, SEQ); c.stroke();
      c.lineWidth = 0.03 * S; polyPath(c, pts, LIPS); c.fill(); c.stroke();
    });
    blurInPlace(bmask, lw, lh, Math.max(1, Math.round(0.08 * S / f)), 3);
  }

  // ---- low-res downsample of the region (box average)
  const L = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
  // per low-res row: column range where the skin mask (dilated by the filter support) is non-zero
  const gr = Math.max(1, Math.round(0.045 * S / f));      // guided-filter radius (low-res px)
  const rowLo = new Int32Array(lh).fill(lw), rowHi = new Int32Array(lh).fill(-1);
  if (smooth > 0) {
    const dl = 2 * gr + 1;
    for (let y = 0; y < lh; y++) {
      let lo = lw, hi = -1;
      for (let x = 0; x < lw; x++) if (mask[y * lw + x] > 0.002) { if (x < lo) lo = x; hi = x; }
      if (hi < 0) continue;
      lo = Math.max(0, lo - dl); hi = Math.min(lw - 1, hi + dl);
      for (let yy = Math.max(0, y - dl); yy <= Math.min(lh - 1, y + dl); yy++) {
        if (lo < rowLo[yy]) rowLo[yy] = lo;
        if (hi > rowHi[yy]) rowHi[yy] = hi;
      }
    }
    const L0 = L[0], L1 = L[1], L2 = L[2];
    for (let ly = 0; ly < lh; ly++) {
      const lo = rowLo[ly], hi = rowHi[ly];
      if (hi < lo) continue;
      const ya = ly * f, yb = Math.min(bh, ya + f);
      const xa0 = lo * f, xb0 = Math.min(bw, (hi + 1) * f);
      for (let y = ya; y < yb; y++) {
        let si = ((sy0 + y) * rw + sx0 + xa0) * 4;
        let li = ly * lw + lo, k = 0;
        for (let x = xa0; x < xb0; x++, si += 4) {
          L0[li] += data[si]; L1[li] += data[si + 1]; L2[li] += data[si + 2];
          if (++k === f) { k = 0; li++; }
        }
      }
      const fy = yb - ya;
      for (let lx = lo; lx <= hi; lx++) {
        const n = fy * (Math.min(bw, (lx + 1) * f) - lx * f), i = ly * lw + lx, inv = 1 / n;
        L0[i] *= inv; L1[i] *= inv; L2[i] *= inv;
      }
    }
  }

  // ---- guided filter (self-guided, per channel) → delta = (smoothed − original) · strength · mask
  // packed low-res planes, 5 per node: skin mask, brighten mask, dR, dG, dB
  const P5 = new Float32Array(N * 5);
  for (let k = 0; k < N; k++) { P5[k * 5] = mask[k]; P5[k * 5 + 1] = bright > 0 ? bmask[k] : 0; }
  if (smooth > 0) {
    const r = gr;
    const sig = 9 + 13 * smooth;
    const eps = sig * sig;
    const st = Math.min(1, smooth * 1.15);
    const mI = new Float32Array(N), mII = new Float32Array(N), II = new Float32Array(N);
    const tmp = new Float32Array(N), col = new Float64Array(lw);
    for (let c = 0; c < 3; c++) {
      const I = L[c];
      for (let k = 0; k < N; k++) II[k] = I[k] * I[k];
      boxFilter(I, mI, tmp, col, lw, lh, r);
      boxFilter(II, mII, tmp, col, lw, lh, r);
      for (let k = 0; k < N; k++) {
        const mm = mI[k], v = Math.max(0, mII[k] - mm * mm);
        const a = v / (v + eps);
        II[k] = a; mI[k] = mm - a * mm;
      }
      boxFilter(II, mII, tmp, col, lw, lh, r);   // mean a
      boxFilter(mI, II, tmp, col, lw, lh, r);    // mean b
      for (let k = 0; k < N; k++) P5[k * 5 + 2 + c] = (mII[k] * I[k] + II[k] - I[k]) * st * mask[k];
    }
  }

  // ---- full-res composite: bilinear upsample (rows interpolated once per row, then along x)
  const colI = new Int32Array(bw), colF = new Float32Array(bw);
  for (let x = 0; x < bw; x++) {
    let lx = (x + 0.5) / f - 0.5;
    if (lx < 0) lx = 0; else if (lx > lw - 1) lx = lw - 1;
    let i = Math.min(lw - 2, lx | 0); if (i < 0) i = 0;
    colI[x] = i; colF[x] = lw > 1 ? lx - i : 0;
  }
  const xs = lw > 1 ? 5 : 0;
  const br = bright * 0.35;
  const row = new Float32Array(lw * 5);
  const act = new Uint8Array(lw);
  for (let y = 0; y < bh; y++) {
    let ly = (y + 0.5) / f - 0.5;
    if (ly < 0) ly = 0; else if (ly > lh - 1) ly = lh - 1;
    let iy = Math.min(lh - 2, ly | 0); if (iy < 0) iy = 0;
    const fy = lh > 1 ? ly - iy : 0;
    const r0 = iy * lw * 5, r1 = lh > 1 ? r0 + lw * 5 : r0;
    let any = false;
    for (let k = 0; k < lw * 5; k++) row[k] = P5[r0 + k] + (P5[r1 + k] - P5[r0 + k]) * fy;
    for (let i = 0; i < lw; i++) {
      const j = Math.min(lw - 1, i + 1);
      act[i] = row[i * 5] > 0.004 || row[i * 5 + 1] > 0.004 || row[j * 5] > 0.004 || row[j * 5 + 1] > 0.004 ? 1 : 0;
      if (act[i]) any = true;
    }
    if (!any) continue;
    let di = ((sy0 + y) * rw + sx0) * 4;
    for (let x = 0; x < bw; x++, di += 4) {
      const ix = colI[x];
      if (!act[ix]) continue;
      const fx = colF[x], o = ix * 5, o2 = o + xs;
      const bm = row[o + 1] + (row[o2 + 1] - row[o + 1]) * fx;
      let R = data[di] + row[o + 2] + (row[o2 + 2] - row[o + 2]) * fx;
      let G = data[di + 1] + row[o + 3] + (row[o2 + 3] - row[o + 3]) * fx;
      let B = data[di + 2] + row[o + 4] + (row[o2 + 4] - row[o + 4]) * fx;
      if (br > 0 && bm > 0.002) {
        const k = br * bm;
        // midtone lift (x + k·x·(1−x)) with a touch of warmth
        R += k * R * (255 - R) / 255 + k * 4;
        G += k * G * (255 - G) / 255 * 0.95 + k * 1.5;
        B += k * B * (255 - B) / 255 * 0.85;
      }
      data[di] = R; data[di + 1] = G; data[di + 2] = B;
    }
  }
}

function eyePass(data, rx0, ry0, rw, rh, pts, ring, S, amt) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of ring) {
    const x = pts[2 * i] - rx0, y = pts[2 * i + 1] - ry0;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const m = 0.06 * S;
  const ex0 = clamp(Math.floor(x0 - m), 0, rw), ey0 = clamp(Math.floor(y0 - m), 0, rh);
  const ex1 = clamp(Math.ceil(x1 + m), 0, rw), ey1 = clamp(Math.ceil(y1 + m), 0, rh);
  const w = ex1 - ex0, h = ey1 - ey0, N = w * h;
  if (w < 3 || h < 3) return;
  const mask = rasterMask(w, h, rx0 + ex0, ry0 + ey0, 1, (c) => {
    c.lineWidth = 0.012 * S; polyPath(c, pts, ring); c.fill(); c.stroke();
  });
  blurInPlace(mask, w, h, Math.max(1, Math.round(0.012 * S)), 2);
  const rb = Math.max(1, Math.round(0.01 * S));
  const ch = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
  for (let y = 0; y < h; y++) {
    let si = ((ey0 + y) * rw + ex0) * 4;
    for (let x = 0; x < w; x++, si += 4) {
      const k = y * w + x;
      ch[0][k] = data[si]; ch[1][k] = data[si + 1]; ch[2][k] = data[si + 2];
    }
  }
  const bl = ch.map((a) => { const b = new Float32Array(a); blurInPlace(b, w, h, rb, 2); return b; });
  for (let y = 0; y < h; y++) {
    let di = ((ey0 + y) * rw + ex0) * 4;
    for (let x = 0; x < w; x++, di += 4) {
      const k = y * w + x;
      const mm = mask[k] * amt;
      if (mm < 0.004) continue;
      for (let c = 0; c < 3; c++) {
        const v = ch[c][k];
        const sharp = (v - bl[c][k]) * 1.1;
        const lift = 0.28 * v * (255 - v) / 255;
        data[di + c] = v + mm * (sharp + lift);
      }
    }
  }
}
