// raw.js — giải mã ảnh RAW hoàn toàn phía client (không cần mạng lúc chạy).
//
//   import { RAW_EXTENSIONS, isRawFile, decodeRaw } from './raw.js';
//   const { width, height, data, source } = await decodeRaw(file, { onProgress });
//
// Thứ tự thử:
//   1. LibRaw wasm (vendor/libraw/libraw.js, bản libraw-wasm 1.6.0) trong Web Worker js/raw-worker.js
//   2. Nếu engine (1) không KHỞI TẠO được trên trình duyệt này: bản LibRaw cũ không dùng
//      shared memory (vendor/libraw/legacy/, libraw-wasm 1.1.0)
//   3. JPEG xem trước nhúng trong file RAW (source: 'embedded-jpeg')
//
// onProgress(fraction, stage): fraction 0..1, stage là chuỗi ngắn tiếng Việt.
//
// Tuỳ chọn nâng cao (chỉ engine (1) dùng; engine (2)/(3) luôn trả 8-bit, bits: 8):
//   decodeRaw(file, {
//     onProgress,
//     bits: 16,                 // thêm data16: Uint16Array RGBA (alpha 65535), CÙNG đường cong tông với `data`
//                               // (mặc định LibRaw ~ BT.709 gamma 0.45/4.5, như bản 8-bit cũ — không phải tuyến tính)
//     wb: 'camera'              // mặc định: cân bằng trắng của máy
//       | 'auto'                // LibRaw tự cân (trung bình xám toàn ảnh)
//       | [r, g, b, g2]         // hệ số nhân kênh cảm biến (g = 1)
//       | { temp, tint },       // Kelvin + tint (+ = hồng), quy đổi qua ma trận màu cam_xyz của đời máy
//     highlight: 0..9,          // 0 clip (mặc định), 1 unclip, 2 blend, 3..9 rebuild (chậm hơn)
//     gamma: 'default' | 'srgb' | 'linear',
//     maxPixels,                // mặc định 16.7MP (8-bit) / 12MP (16-bit) — xem chú thích MAX_PIXELS_16
//     halfSize: 'auto' | true | false,
//   })
//   -> { width, height, data, data16?, bits, source, meta }
//   meta.wb = cân bằng trắng đã áp dụng; meta.asShot = {temp, tint} ước lượng từ WB của máy (cho thanh trượt);
//   meta.camMul = hệ số WB máy ghi trong file.

export const RAW_EXTENSIONS = [
	'raf',                      // Fujifilm
	'cr2', 'cr3', 'crw',        // Canon
	'nef', 'nrw',               // Nikon
	'arw', 'sr2', 'srf',        // Sony
	'dng',                      // Adobe / Leica / Ricoh / điện thoại
	'orf',                      // Olympus / OM System
	'rw2', 'raw', 'rwl',        // Panasonic / Leica
	'pef',                      // Pentax
	'srw',                      // Samsung
	'3fr', 'fff',               // Hasselblad
	'iiq',                      // Phase One
	'erf', 'mef', 'mos', 'mrw', 'kdc', 'dcr',
];

const MAX_PIXELS = 16_700_000;   // giới hạn canvas của iOS Safari
// 16-bit: mỗi điểm ảnh tốn 8B (data16) + 4B (data) = 12B ở JS, chưa kể heap wasm (~ cảm biến x 14B khi
// giải mã đầy đủ). 12MP -> ~144MB phía JS; 16.7MP sẽ là ~200MB, dễ bị iOS giết tab nên mặc định thấp hơn.
const MAX_PIXELS_16 = 12_000_000;
const DECODE_TIMEOUT_MS = 120_000;
const PREVIEW_TIMEOUT_MS = 30_000;

const ERR_UNSUPPORTED = 'Không đọc được ảnh RAW này. Định dạng hoặc kiểu nén của máy ảnh chưa được hỗ trợ — hãy thử xuất sang JPEG hoặc DNG rồi mở lại.';
const ERR_READ = 'Không đọc được file ảnh. Hãy thử chọn lại file.';

const STAGE_LABELS = {
	read: 'Đang đọc file…',
	init: 'Đang khởi động bộ giải mã RAW…',
	open: 'Đang mở file RAW…',
	process: 'Đang xử lý ảnh RAW…',
	convert: 'Đang hoàn tất…',
	preview: 'Đang lấy ảnh xem trước nhúng…',
	done: 'Xong',
};

export function isRawFile(file) {
	const name = (file && typeof file === 'object' ? file.name : file) || '';
	const m = /\.([a-z0-9]+)$/i.exec(String(name));
	return !!m && RAW_EXTENSIONS.includes(m[1].toLowerCase());
}

// Mỗi lần chỉ giải mã một file để không nhân đôi bộ nhớ wasm trên iPhone.
let queue = Promise.resolve();

export function decodeRaw(file, options = {}) {
	const { onProgress, ...opts } = options || {};
	const run = () => decodeRawNow(file, onProgress, opts);
	const p = queue.then(run, run);
	queue = p.then(() => {}, () => {});
	return p;
}

function normalizeOptions(o = {}) {
	const bits = o.bits === 16 ? 16 : 8;
	const out = { bits, maxPixels: Math.max(1e5, Math.min(MAX_PIXELS, +o.maxPixels || (bits === 16 ? MAX_PIXELS_16 : MAX_PIXELS))) };
	if (o.wb === 'auto' || o.wb === 'camera') out.wb = o.wb;
	else if (Array.isArray(o.wb)) out.wb = o.wb.map(Number);
	else if (o.wb && typeof o.wb === 'object') out.wb = { temp: o.wb.temp != null ? +o.wb.temp : undefined, tint: o.wb.tint != null ? +o.wb.tint : undefined };
	if (o.highlight != null) out.highlight = +o.highlight;
	if (o.gamma) out.gamma = String(o.gamma);
	if (o.halfSize === true || o.halfSize === false) out.halfSize = o.halfSize;
	if (o.noAutoBright != null) out.noAutoBright = !!o.noAutoBright;
	return out;
}

async function decodeRawNow(file, onProgress, rawOpts = {}) {
	const opts = normalizeOptions(rawOpts);
	const progress = (value, stage) => {
		if (typeof onProgress !== 'function') return;
		try { onProgress(Math.max(0, Math.min(1, value)), STAGE_LABELS[stage] || stage || ''); } catch { /* ignore */ }
	};
	if (!file || typeof file.arrayBuffer !== 'function') throw new Error(ERR_READ);

	const readBuffer = async () => {
		try { return await file.arrayBuffer(); } catch { throw new Error(ERR_READ); }
	};

	progress(0.02, 'read');
	let rawError = null;

	// 1) LibRaw (bản mới)
	try {
		const buffer = await readBuffer();
		progress(0.08, 'init');
		const r = await runLibRawWorker(buffer, progress, opts);
		progress(1, 'done');
		const res = { width: r.width, height: r.height, data: r.data, bits: r.data16 ? 16 : 8, source: 'raw', meta: r.meta || null };
		if (r.data16) res.data16 = r.data16;
		return res;
	} catch (e) {
		if (e && e.message === ERR_READ) throw e;
		rawError = e;
	}

	// 2) LibRaw bản cũ — chỉ khi engine mới không khởi tạo được (không phải do file)
	if (rawError && rawError.phase === 'init') {
		try {
			progress(0.08, 'init');
			const r = await runLegacyWorker(readBuffer, progress);
			progress(1, 'done');
			return { width: r.width, height: r.height, data: r.data, bits: 8, source: 'raw', meta: r.meta || null };
		} catch (e) {
			if (e && e.message === ERR_READ) throw e;
			rawError = e;
		}
	}

	// 3) JPEG nhúng
	try {
		progress(0.6, 'preview');
		const r = await decodeEmbeddedJpeg(await readBuffer());
		progress(1, 'done');
		return { width: r.width, height: r.height, data: r.data, bits: 8, source: 'embedded-jpeg', meta: null };
	} catch (e) {
		if (e && e.message === ERR_READ) throw e;
		const err = new Error(ERR_UNSUPPORTED);
		err.cause = rawError || e;
		err.details = { raw: rawError && rawError.message, preview: e && e.message };
		throw err;
	}
}

// ---------------------------------------------------------------------------
// Worker helpers
// ---------------------------------------------------------------------------

function phaseError(message, phase) {
	const e = new Error(message);
	e.phase = phase;
	return e;
}

/**
 * Chạy một lệnh trên raw-worker.js mới tạo; worker luôn bị terminate khi xong
 * (heap wasm không tự co lại, nên bỏ cả worker là cách giải phóng RAM chắc chắn nhất).
 */
function callRawWorker(message, transfer, { timeout, onProgress, finalType }) {
	return new Promise((resolve, reject) => {
		let worker;
		let gotMessage = false;
		let timer = 0;
		const finish = (fn, v) => {
			clearTimeout(timer);
			try { worker && worker.terminate(); } catch { /* ignore */ }
			fn(v);
		};
		try {
			worker = new Worker(new URL('./raw-worker.js', import.meta.url), { type: 'module' });
		} catch (e) {
			reject(phaseError('worker: ' + (e && e.message), 'init'));
			return;
		}
		const arm = () => {
			clearTimeout(timer);
			timer = setTimeout(() => finish(reject, phaseError('timeout', gotMessage ? 'decode' : 'init')), timeout);
		};
		worker.onmessage = ({ data: m }) => {
			if (!m) return;
			gotMessage = true;
			if (m.type === 'progress') {
				arm();
				onProgress && onProgress(m.value, m.stage);
			} else if (m.type === finalType) {
				finish(resolve, m);
			} else if (m.type === 'error') {
				finish(reject, phaseError(m.message || 'error', m.phase || 'decode'));
			}
		};
		// Lỗi tải module / worker chết trước khi gửi gì -> coi là lỗi khởi tạo.
		worker.onerror = (ev) => {
			try { ev.preventDefault && ev.preventDefault(); } catch { /* ignore */ }
			finish(reject, phaseError('worker error: ' + ((ev && ev.message) || 'unknown'), gotMessage ? 'decode' : 'init'));
		};
		worker.onmessageerror = () => finish(reject, phaseError('messageerror', 'decode'));
		arm();
		worker.postMessage(message, transfer);
	});
}

async function runLibRawWorker(buffer, progress, opts = {}) {
	const { maxPixels = MAX_PIXELS, ...rest } = opts;
	const m = await callRawWorker(
		{ cmd: 'decode', buffer, maxPixels, ...rest },
		[buffer],
		{ timeout: DECODE_TIMEOUT_MS, finalType: 'result', onProgress: progress },
	);
	const out = { width: m.width, height: m.height, data: new Uint8ClampedArray(m.data), meta: m.meta };
	if (m.data16) out.data16 = new Uint16Array(m.data16);
	return out;
}

// --- Engine dự phòng: worker gốc của libraw-wasm 1.1.0 (giao thức {fn,args} -> {out}|{error}) ---
async function runLegacyWorker(readBuffer, progress) {
	const { LIBRAW_SETTINGS, toRGBA } = await import('./raw-worker.js');
	let worker;
	try {
		worker = new Worker(new URL('../vendor/libraw/legacy/worker.js', import.meta.url), { type: 'module' });
	} catch (e) {
		throw phaseError('legacy worker: ' + (e && e.message), 'init');
	}
	let pending = null;
	worker.onmessage = ({ data }) => {
		const p = pending; pending = null;
		if (!p) return;
		clearTimeout(p.timer);
		if (data && data.error) p.reject(phaseError(String(data.error), 'decode'));
		else p.resolve(data ? data.out : undefined);
	};
	worker.onerror = (ev) => {
		try { ev.preventDefault && ev.preventDefault(); } catch { /* ignore */ }
		const p = pending; pending = null;
		if (p) { clearTimeout(p.timer); p.reject(phaseError('legacy worker error', 'init')); }
	};
	const call = (fn, args, transfer = []) => new Promise((resolve, reject) => {
		const timer = setTimeout(() => { pending = null; reject(phaseError('timeout', 'decode')); }, DECODE_TIMEOUT_MS);
		pending = { resolve, reject, timer };
		worker.postMessage({ fn, args }, transfer);
	});
	try {
		// Bản cũ copy buffer vào wasm rất chậm (~0.4s/MB) nên chỉ mở MỘT lần: file lớn (>20MB,
		// thường là cảm biến >16MP) thì dùng half_size luôn; toRGBA sẽ thu nhỏ tiếp nếu vẫn quá lớn.
		const buf = await readBuffer();
		const half = buf.byteLength > 20 * 1024 * 1024;
		await call('open', [new Uint8Array(buf), { ...LIBRAW_SETTINGS, halfSize: half }], [buf]);
		progress(0.2, 'open');
		const meta = (await call('metadata', [false])) || {};
		progress(0.3, 'process');
		const img = await call('imageData', []);
		if (!img || !img.data || !img.width || !img.height) throw phaseError('no image', 'decode');
		progress(0.85, 'convert');
		const out = toRGBA(img.data, img.width, img.height, img.colors || 3, MAX_PIXELS);
		return {
			...out,
			meta: {
				make: String(meta.camera_make || '').trim(),
				model: String(meta.camera_model || '').trim(),
				iso: meta.iso_speed || 0,
				halfSize: half,
				legacy: true,
			},
		};
	} finally {
		try { worker.terminate(); } catch { /* ignore */ }
	}
}

// ---------------------------------------------------------------------------
// JPEG nhúng
// ---------------------------------------------------------------------------

async function decodeEmbeddedJpeg(buffer) {
	let candidates;
	try {
		const m = await callRawWorker({ cmd: 'preview', buffer }, [buffer], { timeout: PREVIEW_TIMEOUT_MS, finalType: 'preview' });
		candidates = m.candidates;
	} catch (e) {
		// Không tạo được worker: quét ngay trên main thread (chậm hơn một chút nhưng vẫn chạy).
		if (buffer.byteLength === 0) throw e; // buffer đã bị chuyển sang worker
		const { findEmbeddedJpegs } = await import('./raw-worker.js');
		candidates = findEmbeddedJpegs(buffer, 3);
	}
	if (!candidates || !candidates.length) throw new Error('no embedded jpeg');
	let lastErr;
	for (const c of candidates) {
		try {
			return await rasterizeJpeg(c.jpeg, c.orientation);
		} catch (e) {
			lastErr = e;
		}
	}
	throw lastErr || new Error('embedded jpeg decode failed');
}

async function loadBitmap(blob) {
	if (typeof createImageBitmap === 'function') {
		try { return await createImageBitmap(blob); } catch { /* thử <img> */ }
	}
	const url = URL.createObjectURL(blob);
	try {
		const img = new Image();
		img.decoding = 'async';
		await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('jpeg decode failed')); img.src = url; });
		return img;
	} finally {
		URL.revokeObjectURL(url);
	}
}

async function rasterizeJpeg(jpegBuffer, orientation) {
	const bmp = await loadBitmap(new Blob([jpegBuffer], { type: 'image/jpeg' }));
	try {
		const sw0 = bmp.naturalWidth || bmp.width;
		const sh0 = bmp.naturalHeight || bmp.height;
		if (!sw0 || !sh0) throw new Error('empty jpeg');
		const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (sw0 * sh0)));
		const w = Math.max(1, Math.floor(sw0 * scale));
		const h = Math.max(1, Math.floor(sh0 * scale));
		const o = orientation >= 1 && orientation <= 8 ? orientation : 1;
		const swap = o >= 5;
		const cw = swap ? h : w, ch = swap ? w : h;

		let canvas;
		if (typeof document !== 'undefined') {
			canvas = document.createElement('canvas');
			canvas.width = cw; canvas.height = ch;
		} else {
			canvas = new OffscreenCanvas(cw, ch);
		}
		const ctx = canvas.getContext('2d', { willReadFrequently: true });
		if (!ctx) throw new Error('no 2d context');
		// EXIF orientation -> ma trận biến đổi (orientation trong JPEG đã bị đặt về 1 nên trình duyệt không tự xoay)
		switch (o) {
			case 2: ctx.transform(-1, 0, 0, 1, w, 0); break;
			case 3: ctx.transform(-1, 0, 0, -1, w, h); break;
			case 4: ctx.transform(1, 0, 0, -1, 0, h); break;
			case 5: ctx.transform(0, 1, 1, 0, 0, 0); break;
			case 6: ctx.transform(0, 1, -1, 0, h, 0); break;
			case 7: ctx.transform(0, -1, -1, 0, h, w); break;
			case 8: ctx.transform(0, -1, 1, 0, 0, w); break;
			default: break;
		}
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(bmp, 0, 0, w, h);
		const id = ctx.getImageData(0, 0, cw, ch);
		canvas.width = canvas.height = 0; // trả bộ nhớ canvas cho iOS
		return { width: cw, height: ch, data: id.data };
	} finally {
		try { bmp.close && bmp.close(); } catch { /* ignore */ }
	}
}
