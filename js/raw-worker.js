// raw-worker.js — Web Worker (ES module) giải mã ảnh RAW bằng LibRaw (wasm) + tìm JPEG nhúng.
//
// Giao thức (postMessage):
//   vào : { cmd: 'decode',  buffer: ArrayBuffer, maxPixels?: number }
//         { cmd: 'preview', buffer: ArrayBuffer }
//   ra  : { type: 'progress', value: 0..1, stage: string }
//         { type: 'result',  width, height, data: ArrayBuffer (RGBA 8-bit), meta }
//         { type: 'preview', candidates: [{ jpeg: ArrayBuffer, width, height, orientation }] }
//         { type: 'error',   phase: 'init' | 'decode' | 'preview', message }
//
// File này cũng export các hàm thuần (không đụng tới wasm) để raw.js có thể dùng lại
// trên main thread khi không tạo được worker.

export const DEFAULT_MAX_PIXELS = 16_700_000;

// Tham số LibRaw (tương đương dcraw -w -o 1 -q 3, 8-bit).
export const LIBRAW_SETTINGS = {
	useCameraWb: true,      // cân bằng trắng theo máy
	useAutoWb: false,
	useCameraMatrix: 1,
	outputColor: 1,         // sRGB
	outputBps: 8,
	userQual: 3,            // AHD (X-Trans tự dùng thuật toán riêng của LibRaw)
	userFlip: -1,           // xoay theo hướng chụp ghi trong file -> ảnh ra đã đứng thẳng
	highlight: 0,           // clip vùng cháy (tránh ám hồng)
	noAutoBright: false,    // tự cân sáng...
	autoBrightThr: 0.003,   // ...nhưng chỉ cho phép 0.3% điểm ảnh bị clip (mặc định 1% hơi gắt)
	halfSize: false,
};

// ---------------------------------------------------------------------------
// LibRaw (wasm)
// ---------------------------------------------------------------------------

// Bản wasm này được build với pthread nên import một WebAssembly.Memory "shared"
// (min 4096 trang = 256MB, max 32768 trang). Nó KHÔNG tạo thread nào (pool = 0) nên
// không cần cross-origin isolation: bộ nhớ shared vẫn tạo được, chỉ không postMessage
// được sang worker khác — mà ta không làm việc đó.
// Tự tạo memory với "maximum" nhỏ hơn mặc định (2GB) để iOS không phải giữ chỗ quá lớn.
function createWasmMemory() {
	const INITIAL_PAGES = 4096;
	let lastErr;
	for (const maximum of [16384, 12288, 8192, 4096]) {
		try {
			return new WebAssembly.Memory({ initial: INITIAL_PAGES, maximum, shared: true });
		} catch (e) {
			lastErr = e;
		}
	}
	throw lastErr || new Error('Không tạo được bộ nhớ wasm');
}

let modulePromise = null;
function loadLibRaw() {
	if (!modulePromise) {
		modulePromise = (async () => {
			const wasmMemory = createWasmMemory();
			// URL tương đối so với file này -> chạy được khi app nằm trong sub-path.
			const { default: createLibRaw } = await import('../vendor/libraw/libraw.js');
			const mod = await createLibRaw({
				wasmMemory,
				print: () => {},
				printErr: () => {},
			});
			if (!mod || typeof mod.LibRaw !== 'function') throw new Error('LibRaw wasm không khởi tạo được');
			return mod;
		})();
	}
	return modulePromise;
}

function errMessage(e) {
	if (e == null) return 'unknown';
	if (typeof e === 'string') return e;
	if (typeof e === 'number') return 'wasm exception ' + e;
	if (e.message) return e.message;
	if (typeof e === 'object' && 'excPtr' in e) return 'LibRaw không giải mã được file này (định dạng/kiểu nén chưa hỗ trợ)';
	return String(e);
}

/**
 * Chuyển ảnh RGB/Gray 8-bit sang RGBA, đồng thời thu nhỏ theo hệ số nguyên (box filter)
 * nếu vượt quá maxPixels.
 */
export function toRGBA(src, width, height, colors, maxPixels = DEFAULT_MAX_PIXELS) {
	const px = width * height;
	let f = 1;
	if (px > maxPixels) f = Math.ceil(Math.sqrt(px / maxPixels));
	if (colors !== 1 && colors !== 3 && colors !== 4) throw new Error('Số kênh màu không hỗ trợ: ' + colors);

	if (f === 1) {
		const out = new Uint8ClampedArray(px * 4);
		if (colors === 3) {
			for (let i = 0, j = 0; i < px * 3; i += 3, j += 4) {
				out[j] = src[i]; out[j + 1] = src[i + 1]; out[j + 2] = src[i + 2]; out[j + 3] = 255;
			}
		} else if (colors === 1) {
			for (let i = 0, j = 0; i < px; i++, j += 4) {
				const v = src[i];
				out[j] = v; out[j + 1] = v; out[j + 2] = v; out[j + 3] = 255;
			}
		} else {
			for (let i = 0, j = 0; i < px * 4; i += 4, j += 4) {
				out[j] = src[i]; out[j + 1] = src[i + 1]; out[j + 2] = src[i + 2]; out[j + 3] = 255;
			}
		}
		return { width, height, data: out };
	}

	// Thu nhỏ theo tỉ lệ lẻ (lấy trung bình vùng) để ra sát giới hạn điểm ảnh, không mất nửa độ phân giải.
	const s = Math.sqrt(maxPixels / px);
	const ow = Math.max(1, Math.floor(width * s)), oh = Math.max(1, Math.floor(height * s));
	const out = new Uint8ClampedArray(ow * oh * 4);
	const step = colors;
	const mono = colors === 1;
	const xs = new Int32Array(ow + 1), ys = new Int32Array(oh + 1);
	for (let x = 0; x <= ow; x++) xs[x] = Math.min(width, Math.round(x * width / ow));
	for (let y = 0; y <= oh; y++) ys[y] = Math.min(height, Math.round(y * height / oh));
	for (let y = 0; y < oh; y++) {
		const y0 = ys[y], y1 = Math.max(ys[y + 1], y0 + 1);
		for (let x = 0; x < ow; x++) {
			const x0 = xs[x], x1 = Math.max(xs[x + 1], x0 + 1);
			let r = 0, g = 0, b = 0;
			for (let yy = y0; yy < y1; yy++) {
				let i = (yy * width + x0) * step;
				for (let xx = x0; xx < x1; xx++, i += step) {
					r += src[i];
					if (!mono) { g += src[i + 1]; b += src[i + 2]; }
				}
			}
			const n = (y1 - y0) * (x1 - x0);
			const j = (y * ow + x) * 4;
			if (mono) {
				const v = (r / n + 0.5) | 0;
				out[j] = v; out[j + 1] = v; out[j + 2] = v;
			} else {
				out[j] = (r / n + 0.5) | 0; out[j + 1] = (g / n + 0.5) | 0; out[j + 2] = (b / n + 0.5) | 0;
			}
			out[j + 3] = 255;
		}
	}
	return { width: ow, height: oh, data: out };
}

function pickMeta(m) {
	if (!m) return null;
	return {
		make: String(m.camera_make || '').trim(),
		model: String(m.camera_model || '').trim(),
		iso: m.iso_speed || 0,
		shutter: m.shutter || 0,
		aperture: m.aperture || 0,
		focalLength: m.focal_len || 0,
		timestamp: typeof m.timestamp === 'number' ? m.timestamp : 0,
		sensorWidth: m.width || 0,
		sensorHeight: m.height || 0,
		flip: m.flip || 0,
	};
}

async function decodeWithLibRaw(buffer, maxPixels, progress) {
	let mod;
	try {
		mod = await loadLibRaw();
	} catch (e) {
		const err = new Error(errMessage(e));
		err.phase = 'init';
		throw err;
	}
	progress(0.15, 'open');

	let bytes = new Uint8Array(buffer);
	let lr = new mod.LibRaw();
	try {
		lr.open(bytes, { ...LIBRAW_SETTINGS });
		const meta = lr.metadata(false) || {};
		const sensorPixels = (meta.width || 0) * (meta.height || 0);
		if (!sensorPixels) throw new Error('LibRaw không nhận ra file RAW này');

		// Cảm biến lớn -> dùng half_size (mỗi ô 2x2 thành 1 điểm ảnh): nhanh và tốn ít RAM hơn nhiều.
		// Cảm biến tới ~33MP (24/26/33MP) giải mã đầy đủ rồi thu về 16.7MP để giữ chi tiết;
		// nếu thiếu bộ nhớ thì thử lại bằng half_size.
		let half = sensorPixels > maxPixels * 2;
		const reopenHalf = () => {
			try { lr.delete && lr.delete(); } catch { /* ignore */ }
			lr = new mod.LibRaw();
			lr.open(bytes, { ...LIBRAW_SETTINGS, halfSize: true });
			half = true;
		};
		if (half) reopenHalf();
		progress(0.3, 'process');

		let img;
		try {
			img = lr.imageData();
		} catch (e) {
			if (half) throw e;
			reopenHalf();
			img = lr.imageData();
		}
		bytes = null;
		if (!img || !img.data || !img.width || !img.height) throw new Error('LibRaw không trả về dữ liệu ảnh');
		if (img.bits && img.bits !== 8) throw new Error('Độ sâu màu không mong đợi: ' + img.bits);
		progress(0.85, 'convert');

		const out = toRGBA(img.data, img.width, img.height, img.colors || 3, maxPixels);
		return { ...out, meta: { ...pickMeta(meta), halfSize: half } };
	} finally {
		try { lr.delete && lr.delete(); } catch { /* ignore */ }
	}
}

// ---------------------------------------------------------------------------
// JPEG nhúng (preview) — phương án dự phòng
// ---------------------------------------------------------------------------

const be16 = (u8, p) => (u8[p] << 8) | u8[p + 1];

/** Đọc tag Orientation (0x0112) trong IFD0 của một khối TIFF. Trả về {value, offset} hoặc null. */
export function readTiffOrientation(u8, base, limit = u8.length) {
	if (base < 0 || base + 8 > limit) return null;
	const b0 = u8[base], b1 = u8[base + 1];
	let le;
	if (b0 === 0x49 && b1 === 0x49) le = true;
	else if (b0 === 0x4d && b1 === 0x4d) le = false;
	else return null;
	const r16 = (p) => (le ? u8[p] | (u8[p + 1] << 8) : (u8[p] << 8) | u8[p + 1]);
	const r32 = (p) => (le
		? (u8[p] | (u8[p + 1] << 8) | (u8[p + 2] << 16) | (u8[p + 3] << 24)) >>> 0
		: ((u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]) >>> 0);
	const ifd = base + r32(base + 4);
	if (ifd + 2 > limit) return null;
	const n = r16(ifd);
	if (n > 512) return null;
	for (let i = 0; i < n; i++) {
		const e = ifd + 2 + i * 12;
		if (e + 12 > limit) return null;
		if (r16(e) === 0x0112) {
			const v = r16(e + 8);
			if (v >= 1 && v <= 8) return { value: v, offset: e + 8, le };
			return null;
		}
	}
	return null;
}

/** Hướng ảnh ghi trong chính file RAW (TIFF-based, hoặc CR3 qua box CMT1). 1 nếu không rõ. */
export function readContainerOrientation(u8) {
	const t = readTiffOrientation(u8, 0); // CR2/NEF/ARW/DNG/PEF/SRW/ORF/RW2 đều mở đầu bằng II hoặc MM
	if (t) return t.value;
	// CR3 (ISO-BMFF): box 'CMT1' chứa một khối TIFF (IFD0)
	if (u8.length > 12 && u8[4] === 0x66 && u8[5] === 0x74 && u8[6] === 0x79 && u8[7] === 0x70) {
		const lim = Math.min(u8.length - 16, 262144);
		for (let i = 8; i < lim; i++) {
			if (u8[i] === 0x43 && u8[i + 1] === 0x4d && u8[i + 2] === 0x54 && u8[i + 3] === 0x31) {
				const c = readTiffOrientation(u8, i + 4);
				if (c) return c.value;
			}
		}
	}
	return 1;
}

/**
 * Thử phân tích một JPEG bắt đầu tại `start` (FF D8). Trả về null nếu không phải JPEG
 * baseline/progressive 8-bit hợp lệ (JPEG lossless chứa dữ liệu RAW bị loại).
 */
export function parseJpegAt(u8, start) {
	const n = u8.length;
	let p = start + 2;
	let width = 0, height = 0, sawSOS = false, exif = null;
	for (;;) {
		if (p + 4 > n || u8[p] !== 0xff) return null;
		let m = u8[p + 1];
		while (m === 0xff) { // byte đệm
			p++;
			if (p + 4 > n) return null;
			m = u8[p + 1];
		}
		if (m === 0xd9) {
			if (!width || !sawSOS) return null;
			return { start, end: p + 2, width, height, exif };
		}
		if (m === 0x00 || m === 0xd8) return null;
		if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
		const len = be16(u8, p + 2);
		if (len < 2 || p + 2 + len > n) return null;
		if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
			if (len < 11) return null;
			const precision = u8[p + 4];
			const comps = u8[p + 9];
			if (precision !== 8 || (comps !== 1 && comps !== 3)) return null;
			height = be16(u8, p + 5);
			width = be16(u8, p + 7);
			if (!width || !height) return null;
		} else if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
			return null; // lossless / arithmetic: không phải ảnh xem trước
		} else if (m === 0xe1 && !exif && len >= 16 &&
			u8[p + 4] === 0x45 && u8[p + 5] === 0x78 && u8[p + 6] === 0x69 && u8[p + 7] === 0x66 &&
			u8[p + 8] === 0 && u8[p + 9] === 0) {
			exif = readTiffOrientation(u8, p + 10, p + 2 + len);
		}
		if (m === 0xda) {
			if (!width) return null;
			sawSOS = true;
			p += 2 + len;
			// dữ liệu entropy: chạy tới marker thật kế tiếp
			for (;;) {
				p = u8.indexOf(0xff, p);
				if (p < 0 || p + 1 >= n) return null;
				const x = u8[p + 1];
				if (x === 0x00 || (x >= 0xd0 && x <= 0xd7)) { p += 2; continue; }
				if (x === 0xff) { p += 1; continue; }
				break;
			}
			continue;
		}
		p += 2 + len;
	}
}

/**
 * Quét toàn bộ file tìm các JPEG nhúng, trả về tối đa `limit` ứng viên lớn nhất
 * (đã copy ra buffer riêng, orientation EXIF bên trong được đặt về 1 để trình duyệt không tự xoay).
 */
export function findEmbeddedJpegs(buffer, limit = 3) {
	const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
	const n = u8.length;
	const found = [];
	let i = 0;
	while (i < n - 3) {
		i = u8.indexOf(0xff, i);
		if (i < 0 || i >= n - 3) break;
		if (u8[i + 1] === 0xd8 && u8[i + 2] === 0xff) {
			const j = parseJpegAt(u8, i);
			if (j && j.width >= 160 && j.height >= 120) {
				found.push(j);
				i = j.end;
				continue;
			}
		}
		i++;
	}
	found.sort((a, b) => (b.width * b.height - a.width * a.height) || ((b.end - b.start) - (a.end - a.start)));
	const containerOrientation = found.length ? readContainerOrientation(u8) : 1;
	return found.slice(0, limit).map((j) => {
		const jpeg = u8.slice(j.start, j.end);
		let orientation = containerOrientation;
		if (j.exif) {
			orientation = j.exif.value;
			const o = j.exif.offset - j.start;
			if (j.exif.le) { jpeg[o] = 1; jpeg[o + 1] = 0; } else { jpeg[o] = 0; jpeg[o + 1] = 1; }
		}
		return { jpeg: jpeg.buffer, width: j.width, height: j.height, orientation };
	});
}

// ---------------------------------------------------------------------------
// Worker entry
// ---------------------------------------------------------------------------

const inWorker = typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope;

if (inWorker) {
	self.onmessage = async (ev) => {
		const msg = ev.data || {};
		if (msg.cmd === 'decode') {
			const progress = (value, stage) => self.postMessage({ type: 'progress', value, stage });
			try {
				const r = await decodeWithLibRaw(msg.buffer, msg.maxPixels || DEFAULT_MAX_PIXELS, progress);
				self.postMessage({ type: 'result', width: r.width, height: r.height, data: r.data.buffer, meta: r.meta }, [r.data.buffer]);
			} catch (e) {
				self.postMessage({ type: 'error', phase: e && e.phase === 'init' ? 'init' : 'decode', message: errMessage(e) });
			}
		} else if (msg.cmd === 'preview') {
			try {
				const candidates = findEmbeddedJpegs(msg.buffer, 3);
				self.postMessage({ type: 'preview', candidates }, candidates.map((c) => c.jpeg));
			} catch (e) {
				self.postMessage({ type: 'error', phase: 'preview', message: errMessage(e) });
			}
		}
	};
}
