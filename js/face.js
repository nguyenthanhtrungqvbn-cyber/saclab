// face.js — face landmark detection via Google MediaPipe Face Landmarker (vendored, offline-capable).
// Static ES module; every runtime URL is resolved relative to this file (works from a sub-path).
//
//   loadFaceModel(onProgress)  -> Promise<void>   idempotent; onProgress(0..1, label)
//   detectFaces(canvas)        -> Promise<[{ pts: Float32Array(478*2), box:{x,y,w,h} }]>  (image px, largest first)
//   scaleFaces(faces, k) / transformFaces(faces, m)

const VENDOR = new URL('../vendor/mediapipe/', import.meta.url);
const URLS = {
  bundle: new URL('vision_bundle.mjs', VENDOR).href,
  loader: new URL('vision_wasm_internal.js', VENDOR).href,
  wasm: new URL('vision_wasm_internal.wasm', VENDOR).href,
  model: new URL('face_landmarker.task', VENDOR).href,
};
// uncompressed sizes, used for progress when Content-Length is missing or gzip-encoded
const SIZE_WASM = 14754812, SIZE_MODEL = 3758596;
const DETECT_MAX_SIDE = 1280;
const NUM_FACES = 5;

let landmarker = null;       // FaceLandmarker instance
let delegate = '';           // 'GPU' | 'CPU'
let loading = null;          // in-flight promise
let vision = null;           // { FaceLandmarker }
let fileset = null;          // { wasmLoaderPath, wasmBinaryPath }
let modelBuf = null;         // Uint8Array of the .task file
let gpuVerified = false;     // GPU produced a real detection at least once

const err = (msg, cause) => { const e = new Error(msg); if (cause) e.cause = cause; return e; };

function simdSupported() {
  try {
    // (module (func (result v128) i32.const 0 i8x16.splat i8x16.popcnt))
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch (_) { return false; }
}

async function fetchWithProgress(url, expected, onBytes) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw err(`HTTP ${res.status} ${url}`);
  if (!res.body || !res.body.getReader) {
    const b = new Uint8Array(await res.arrayBuffer());
    onBytes(b.length);
    return b;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onBytes(got);
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

async function createLandmarker(dlg) {
  return vision.FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: modelBuf, delegate: dlg },
    runningMode: 'IMAGE',
    numFaces: NUM_FACES,
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: false,
  });
}

async function switchToCPU() {
  try { landmarker && landmarker.close(); } catch (_) { /* ignore */ }
  landmarker = null;
  landmarker = await createLandmarker('CPU');
  delegate = 'CPU';
}

export function loadFaceModel(onProgress) {
  const prog = typeof onProgress === 'function' ? onProgress : () => {};
  if (landmarker) { prog(1, 'Sẵn sàng'); return Promise.resolve(); }
  if (loading) return loading;
  loading = (async () => {
    if (typeof WebAssembly !== 'object') throw err('Trình duyệt không hỗ trợ WebAssembly nên không thể nhận diện khuôn mặt.');
    if (!simdSupported()) throw err('Thiết bị/trình duyệt quá cũ để nhận diện khuôn mặt (cần iOS 16.4 / Safari 16.4 trở lên).');
    prog(0, 'Đang tải mô hình AI…');
    let wasmBlobUrl = null;
    try {
      let gw = 0, gm = 0;
      const tick = () => prog(Math.min(0.92, 0.92 * (Math.min(gw, SIZE_WASM) + Math.min(gm, SIZE_MODEL)) / (SIZE_WASM + SIZE_MODEL)), 'Đang tải mô hình AI…');
      const [mod, wasmBytes, model] = await Promise.all([
        import(URLS.bundle),
        fetchWithProgress(URLS.wasm, SIZE_WASM, (n) => { gw = n; tick(); }),
        fetchWithProgress(URLS.model, SIZE_MODEL, (n) => { gm = n; tick(); }),
      ]);
      vision = mod;
      modelBuf = model;
      wasmBlobUrl = URL.createObjectURL(new Blob([wasmBytes], { type: 'application/wasm' }));
      fileset = { wasmLoaderPath: URLS.loader, wasmBinaryPath: wasmBlobUrl };
    } catch (e) {
      if (wasmBlobUrl) URL.revokeObjectURL(wasmBlobUrl);
      throw err('Không tải được mô hình nhận diện khuôn mặt. Kiểm tra kết nối mạng rồi thử lại.', e);
    }
    prog(0.94, 'Đang khởi động AI…');
    try {
      try {
        landmarker = await createLandmarker('GPU');
        delegate = 'GPU';
      } catch (e) {
        console.warn('[face] GPU delegate failed, using CPU', e);
        await switchToCPU();
      }
    } catch (e) {
      landmarker = null;
      throw err('Không khởi động được bộ nhận diện khuôn mặt trên thiết bị này.', e);
    } finally {
      // the wasm is instantiated now; the loader keeps no reference to the blob URL
      if (wasmBlobUrl) URL.revokeObjectURL(wasmBlobUrl);
      fileset = { wasmLoaderPath: URLS.loader, wasmBinaryPath: URLS.wasm };
    }
    prog(1, 'Sẵn sàng');
  })();
  loading.catch(() => {}).finally(() => { loading = null; });
  return loading;
}

/** Which delegate is in use ('GPU' | 'CPU' | '' before load). Diagnostic only. */
export function faceDelegate() { return delegate; }

function makeCanvas(w, h) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

function runDetect(input) {
  const r = landmarker.detect(input);
  return (r && r.faceLandmarks) || [];
}

// Detect on the sub-rectangle [sx, sy, sw, sh] of `canvas` (downscaled to ≤ DETECT_MAX_SIDE),
// returning faces in full-image px plus an `edge` score (distance of the box to the inner tile border,
// in face widths; Infinity for borders that coincide with the image border).
async function detectRect(canvas, sx, sy, sw, sh) {
  const W = canvas.width, H = canvas.height;
  const k = Math.min(1, DETECT_MAX_SIDE / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * k)), dh = Math.max(1, Math.round(sh * k));
  const small = makeCanvas(dw, dh);
  const sctx = small.getContext('2d');
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, dw, dh);

  let lms;
  try {
    lms = runDetect(small);
  } catch (e) {
    if (delegate !== 'GPU') throw err('Nhận diện khuôn mặt thất bại.', e);
    console.warn('[face] GPU detect failed, switching to CPU', e);
    try { await switchToCPU(); lms = runDetect(small); } catch (e2) { throw err('Nhận diện khuôn mặt thất bại.', e2); }
  }
  small.width = small.height = 0;

  const faces = [];
  for (const lm of lms) {
    const n = lm.length;
    if (n < 468) continue;
    const pts = new Float32Array(478 * 2);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < 478; i++) {
      let u, v;
      if (i < n) { u = lm[i].x; v = lm[i].y; }
      else { // 468-point output (no iris): use the eye-corner midpoint
        const a = lm[i < 473 ? 33 : 263], b = lm[i < 473 ? 133 : 362];
        u = (a.x + b.x) * 0.5; v = (a.y + b.y) * 0.5;
      }
      const x = sx + u * sw, y = sy + v * sh;
      pts[2 * i] = x; pts[2 * i + 1] = y;
      if (i < 468) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (!isFinite(x0 + y0 + x1 + y1)) continue;
    const fw = Math.max(1, x1 - x0);
    const gaps = [
      sx > 0.5 ? x0 - sx : Infinity, sx + sw < W - 0.5 ? sx + sw - x1 : Infinity,
      sy > 0.5 ? y0 - sy : Infinity, sy + sh < H - 0.5 ? sy + sh - y1 : Infinity,
    ];
    faces.push({ pts, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, edge: Math.min(...gaps) / fw, res: k });
  }
  return faces;
}

function iou(a, b) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return i / Math.max(1e-6, a.w * a.h + b.w * b.h - i);
}

export async function detectFaces(canvas) {
  if (!canvas || !canvas.width || !canvas.height) return [];
  await loadFaceModel();
  const W = canvas.width, H = canvas.height;

  // pass 1: whole image
  let cand = await detectRect(canvas, 0, 0, W, H);
  // iOS WebGL quirk guard: a GPU graph can silently return nothing. Until GPU has proven itself once,
  // re-check an empty result on CPU and keep CPU if it finds faces.
  if (!cand.length && delegate === 'GPU' && !gpuVerified) {
    try {
      await switchToCPU();
      cand = await detectRect(canvas, 0, 0, W, H);
    } catch (e) { console.warn('[face] CPU re-check failed', e); cand = []; }
  } else if (cand.length && delegate === 'GPU') gpuVerified = true;

  // pass 2: 2×2 overlapping tiles — the face detector is short-range and misses faces smaller than
  // ~10 % of the frame (group photos). Skip when the faces already found are large.
  const largest = cand.reduce((m, f) => Math.max(m, f.box.w / Math.max(W, H)), 0);
  if (cand.length < NUM_FACES && !(cand.length && largest > 0.3) && Math.min(W, H) >= 320) {
    const tw = Math.round(W * 0.6), th = Math.round(H * 0.6);
    for (const [tx, ty] of [[0, 0], [W - tw, 0], [0, H - th], [W - tw, H - th]]) {
      cand = cand.concat(await detectRect(canvas, tx, ty, tw, th));
    }
  }

  // merge duplicates: prefer detections well inside their tile, then the higher input resolution
  const score = (f) => (f.edge > 0.25 ? 10 : f.edge * 40) + f.res;
  cand.sort((a, b) => score(b) - score(a));
  const faces = [];
  for (const f of cand) {
    if (f.edge < 0.02) continue; // cut by an inner tile border
    if (faces.some((g) => iou(g.box, f.box) > 0.3)) continue;
    faces.push({ pts: f.pts, box: f.box });
    if (faces.length >= NUM_FACES * 2) break;
  }
  faces.sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h);
  return faces.slice(0, NUM_FACES);
}

export function transformFaces(faces, m) {
  const [a, b, c, d, e, f] = m;
  return (faces || []).map((fc) => {
    const p = fc.pts, q = new Float32Array(p.length);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i + 1 < p.length; i += 2) {
      const x = a * p[i] + c * p[i + 1] + e, y = b * p[i] + d * p[i + 1] + f;
      q[i] = x; q[i + 1] = y;
      if (i < 936) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    return { ...fc, pts: q, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
  });
}

export function scaleFaces(faces, k) {
  return transformFaces(faces, [k, 0, 0, k, 0, 0]);
}
