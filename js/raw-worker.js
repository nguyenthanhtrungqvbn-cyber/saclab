// raw-worker.js — Web Worker (ES module) giải mã ảnh RAW bằng LibRaw (wasm) + tìm JPEG nhúng.
//
// Giao thức (postMessage):
//   vào : { cmd: 'decode',  buffer: ArrayBuffer, maxPixels?: number,
//           bits?: 8|16, wb?: 'camera'|'auto'|[r,g,b,g2]|{temp,tint}, highlight?: 0..9,
//           gamma?: 'default'|'srgb'|'linear', halfSize?: 'auto'|true|false }
//         { cmd: 'preview', buffer: ArrayBuffer }
//   ra  : { type: 'progress', value: 0..1, stage: string }
//         { type: 'result',  width, height, data: ArrayBuffer (RGBA 8-bit),
//           data16?: ArrayBuffer (RGBA 16-bit, chỉ khi bits=16), bits, meta }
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

/**
 * Như toRGBA nhưng nguồn là 16-bit (Uint16Array RGB/Gray/4 kênh). Trả về CẢ HAI bản RGBA:
 * data16 (Uint16Array, alpha = 65535) và data (Uint8ClampedArray, làm tròn v*255/65535)
 * trong cùng một vòng lặp, để không phải giải mã RAW hai lần.
 */
export function toRGBA16(src, width, height, colors, maxPixels = DEFAULT_MAX_PIXELS) {
	if (colors !== 1 && colors !== 3 && colors !== 4) throw new Error('Số kênh màu không hỗ trợ: ' + colors);
	const px = width * height;
	const mono = colors === 1;
	const step = colors;
	const to8 = (v) => (v * 255 + 32767) / 65535 | 0;
	if (px <= maxPixels) {
		const d16 = new Uint16Array(px * 4);
		const d8 = new Uint8ClampedArray(px * 4);
		for (let i = 0, j = 0; j < px * 4; i += step, j += 4) {
			const r = src[i], g = mono ? r : src[i + 1], b = mono ? r : src[i + 2];
			d16[j] = r; d16[j + 1] = g; d16[j + 2] = b; d16[j + 3] = 65535;
			d8[j] = to8(r); d8[j + 1] = to8(g); d8[j + 2] = to8(b); d8[j + 3] = 255;
		}
		return { width, height, data16: d16, data: d8 };
	}
	const s = Math.sqrt(maxPixels / px);
	const ow = Math.max(1, Math.floor(width * s)), oh = Math.max(1, Math.floor(height * s));
	const d16 = new Uint16Array(ow * oh * 4);
	const d8 = new Uint8ClampedArray(ow * oh * 4);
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
			const R = (r / n + 0.5) | 0;
			const G = mono ? R : (g / n + 0.5) | 0;
			const B = mono ? R : (b / n + 0.5) | 0;
			d16[j] = R; d16[j + 1] = G; d16[j + 2] = B; d16[j + 3] = 65535;
			d8[j] = to8(R); d8[j + 1] = to8(G); d8[j + 2] = to8(B); d8[j + 3] = 255;
		}
	}
	return { width: ow, height: oh, data16: d16, data: d8 };
}

// ---------------------------------------------------------------------------
// Cân bằng trắng theo nhiệt độ màu (K) + tint -> hệ số nhân kênh của cảm biến (userMul)
// ---------------------------------------------------------------------------

// XYZ (D65) -> sRGB tuyến tính
const XYZ_TO_SRGB = [
	[3.2404542, -1.5371385, -0.4985314],
	[-0.9692660, 1.8760108, 0.0415560],
	[0.0556434, -0.2040259, 1.0572252],
];

function inv3(m) {
	const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
	const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
	const det = a * A + b * B + c * C;
	if (!det || !isFinite(det)) return null;
	return [
		[A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
		[B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
		[C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
	];
}
const mul3 = (m, n) => m.map((row) => [0, 1, 2].map((j) => row[0] * n[0][j] + row[1] * n[1][j] + row[2] * n[2][j]));

/**
 * Ma trận cảm biến <- XYZ (3x3, theo thứ tự kênh R,G,B của LibRaw) lấy từ metadata(true).color_data.
 * Ưu tiên cam_xyz (ma trận Adobe của từng đời máy); DNG thường để trống -> suy ra từ rgb_cam + pre_mul.
 */
export function cameraFromXyz(cd) {
	if (!cd) return null;
	const cx = cd.cam_xyz;
	if (Array.isArray(cx) && cx.length >= 3 && cx.slice(0, 3).some((r) => r && r.some((v) => Math.abs(v) > 1e-6))) {
		return cx.slice(0, 3).map((r) => [r[0], r[1], r[2]]);
	}
	const rc = cd.rgb_cam, pm = cd.pre_mul;
	if (!Array.isArray(rc) || rc.length < 3 || !Array.isArray(pm) || !(pm[0] > 0 && pm[1] > 0 && pm[2] > 0)) return null;
	const camRgbNorm = inv3(rc.slice(0, 3).map((r) => [r[0], r[1], r[2]]));
	if (!camRgbNorm) return null;
	const camRgb = camRgbNorm.map((row, i) => row.map((v) => v / pm[i]));
	return mul3(camRgb, XYZ_TO_SRGB);
}

// Quỹ tích Planck trong không gian uv (CIE 1960), xấp xỉ Krystek 1985 (1000..15000K).
function planckUv(T) {
	const u = (0.860117757 + 1.54118254e-4 * T + 1.28641212e-7 * T * T) / (1 + 8.42420235e-4 * T + 7.08145163e-7 * T * T);
	const v = (0.317398726 + 4.22806245e-5 * T + 4.20481691e-8 * T * T) / (1 - 2.89741816e-5 * T + 1.61456053e-7 * T * T);
	return [u, v];
}

/** Điểm trắng XYZ (Y=1) cho nhiệt độ màu T (K) và tint (đơn vị kiểu Adobe: +tint = hồng/magenta). */
export function whiteXyz(temp, tint = 0) {
	const T = Math.max(1500, Math.min(15000, +temp || 5500));
	let [u, v] = planckUv(T);
	// pháp tuyến của quỹ tích (hướng xanh lá <-> hồng); Adobe DNG SDK: tint = Δ(uv) * -3000
	const [u1, v1] = planckUv(T - 10), [u2, v2] = planckUv(T + 10);
	let du = u2 - u1, dv = v2 - v1;
	const len = Math.hypot(du, dv) || 1;
	du /= len; dv /= len;
	// (dv, -du) trỏ lên trên quỹ tích (phía xanh lá). Tint dương = ảnh hồng hơn, tức coi nguồn sáng
	// là xanh lá hơn rồi trung hoà nó -> dịch điểm trắng về phía xanh lá. Thang 3000 như Adobe DNG SDK.
	const off = (+tint || 0) / 3000;
	u += dv * off; v += -du * off;
	const den = 2 * u - 8 * v + 4;
	const x = 3 * u / den, y = 2 * v / den;
	return [x / y, 1, (1 - x - y) / y];
}

/** Hệ số nhân [r, g, b, g2] (g = 1) để điểm trắng ở temp/tint thành trung tính. null nếu không tính được. */
export function wbMultipliers(colorData, temp, tint = 0) {
	const M = cameraFromXyz(colorData);
	if (!M) return null;
	const W = whiteXyz(temp, tint);
	const cam = M.map((r) => r[0] * W[0] + r[1] * W[1] + r[2] * W[2]);
	if (!(cam[0] > 0 && cam[1] > 0 && cam[2] > 0)) return null;
	const g = 1 / cam[1];
	return [(1 / cam[0]) / g, 1, (1 / cam[2]) / g, 1];
}

/** Ước lượng nhiệt độ màu / tint "as shot" từ cam_mul của máy (để làm giá trị mặc định cho thanh trượt). */
export function estimateTempTint(colorData) {
	const cm = colorData && colorData.cam_mul;
	if (!Array.isArray(cm) || !(cm[0] > 0 && cm[1] > 0 && cm[2] > 0) || !cameraFromXyz(colorData)) return null;
	const tr = Math.log(cm[0] / cm[1]), tb = Math.log(cm[2] / cm[1]);
	const err = (T, t) => {
		const m = wbMultipliers(colorData, T, t);
		if (!m) return Infinity;
		const a = Math.log(m[0]) - tr, b = Math.log(m[2]) - tb;
		return a * a + b * b;
	};
	let best = { T: 5500, t: 0, e: Infinity };
	for (let mired = 50; mired <= 500; mired += 10) {
		for (let t = -150; t <= 150; t += 10) {
			const e = err(1e6 / mired, t);
			if (e < best.e) best = { T: 1e6 / mired, t, e };
		}
	}
	// tinh chỉnh quanh điểm tốt nhất
	let stepM = 5, stepT = 5;
	for (let k = 0; k < 40; k++) {
		let improved = false;
		const m0 = 1e6 / best.T;
		for (const [dm, dt] of [[stepM, 0], [-stepM, 0], [0, stepT], [0, -stepT]]) {
			const T = 1e6 / Math.max(20, m0 + dm), t = best.t + dt;
			const e = err(T, t);
			if (e < best.e) { best = { T, t, e }; improved = true; }
		}
		if (!improved) { stepM /= 2; stepT /= 2; if (stepM < 0.05) break; }
	}
	return { temp: Math.round(best.T), tint: Math.round(best.t), error: best.e };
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

// Đường cong tông (LibRaw gamm[0] = 1/power, gamm[1] = toe slope; phải đủ 6 phần tử, 4 phần tử sau LibRaw tự tính).
const GAMMA_CURVES = {
	default: null,                       // mặc định LibRaw = BT.709 (0.45, 4.5) — giống hệt đường 8-bit cũ
	bt709: [0.45, 4.5, 0, 0, 0, 0],
	srgb: [1 / 2.4, 12.92, 0, 0, 0, 0],  // đường cong sRGB chuẩn
	linear: [1, 1, 0, 0, 0, 0],          // tuyến tính (nên kèm noAutoBright nếu cần đo sáng chính xác)
};

/**
 * Tuỳ chọn người dùng -> settings LibRaw. colorData (metadata(true).color_data) chỉ cần khi wb = {temp, tint}.
 * Trả về { settings, wbApplied } — wbApplied mô tả cân bằng trắng thực sự dùng (để báo lại cho UI).
 */
export function buildSettings(opts = {}, colorData = null) {
	const s = { ...LIBRAW_SETTINGS };
	if (opts.bits === 16) s.outputBps = 16;
	if (opts.highlight != null && isFinite(opts.highlight)) s.highlight = Math.max(0, Math.min(9, Math.round(+opts.highlight)));
	const g = GAMMA_CURVES[opts.gamma] || null;
	if (g) s.gamm = g.slice();
	if (opts.noAutoBright != null) s.noAutoBright = !!opts.noAutoBright;
	let wbApplied = { mode: 'camera' };
	const wb = opts.wb;
	if (wb === 'auto') {
		s.useCameraWb = false; s.useAutoWb = true;
		wbApplied = { mode: 'auto' };
	} else if (Array.isArray(wb) && wb.length >= 3 && wb.slice(0, 3).every((v) => v > 0 && isFinite(v))) {
		// LibRaw dùng userMul CHỈ khi tắt useCameraWb (nếu không cam_mul sẽ ghi đè).
		const mul = [+wb[0], +wb[1], +wb[2], wb[3] > 0 ? +wb[3] : +wb[1]];
		s.useCameraWb = false; s.useAutoWb = false; s.userMul = mul;
		wbApplied = { mode: 'multipliers', multipliers: mul };
	} else if (wb && typeof wb === 'object' && (wb.temp != null || wb.tint != null)) {
		const temp = wb.temp != null ? +wb.temp : 5500, tint = wb.tint != null ? +wb.tint : 0;
		const mul = colorData ? wbMultipliers(colorData, temp, tint) : null;
		if (mul) {
			s.useCameraWb = false; s.useAutoWb = false; s.userMul = mul;
			wbApplied = { mode: 'temp', temp, tint, multipliers: mul };
		} else {
			wbApplied = { mode: 'camera', fallback: 'Không tính được hệ số từ nhiệt độ màu cho máy này' };
		}
	}
	return { settings: s, wbApplied };
}

/**
 * Giải mã RAW. opts: { bits: 8|16, wb, highlight, gamma, halfSize: 'auto'|true|false, noAutoBright }.
 * Trả về { width, height, data: Uint8ClampedArray RGBA, data16?: Uint16Array RGBA, bits, meta }.
 */
export async function decodeWithLibRaw(buffer, maxPixels, progress, opts = {}) {
	let mod;
	try {
		mod = await loadLibRaw();
	} catch (e) {
		const err = new Error(errMessage(e));
		err.phase = 'init';
		throw err;
	}
	progress(0.15, 'open');

	const bits = opts.bits === 16 ? 16 : 8;
	const needColor = opts.wb && typeof opts.wb === 'object' && !Array.isArray(opts.wb);
	let bytes = new Uint8Array(buffer);
	let lr = new mod.LibRaw();
	try {
		// Lần mở đầu với tuỳ chọn không cần metadata (đa số trường hợp không phải mở lại).
		let { settings, wbApplied } = buildSettings({ ...opts, wb: needColor ? undefined : opts.wb });
		lr.open(bytes, { ...settings });
		const metaFull = lr.metadata(true) || {};
		const sensorPixels = (metaFull.width || 0) * (metaFull.height || 0);
		if (!sensorPixels) throw new Error('LibRaw không nhận ra file RAW này');
		const colorData = metaFull.color_data || null;
		let asShot = null;
		try { asShot = estimateTempTint(colorData); } catch { /* ignore */ }

		let reopenNeeded = false;
		if (needColor) {
			({ settings, wbApplied } = buildSettings(opts, colorData));
			reopenNeeded = !!settings.userMul;
		}

		// Cảm biến lớn -> dùng half_size (mỗi ô 2x2 thành 1 điểm ảnh): nhanh và tốn ít RAM hơn nhiều.
		// Cảm biến tới ~33MP (24/26/33MP) giải mã đầy đủ rồi thu về maxPixels để giữ chi tiết;
		// nếu thiếu bộ nhớ thì thử lại bằng half_size.
		let half = opts.halfSize === true ? true : opts.halfSize === false ? false : sensorPixels > maxPixels * 2;
		const reopen = (h) => {
			try { lr.delete && lr.delete(); } catch { /* ignore */ }
			lr = new mod.LibRaw();
			lr.open(bytes, { ...settings, halfSize: h });
			half = h;
		};
		if (half || reopenNeeded) reopen(half);
		progress(0.3, 'process');

		let img;
		try {
			img = lr.imageData();
		} catch (e) {
			if (half) throw e;
			reopen(true);
			img = lr.imageData();
		}
		bytes = null;
		if (!img || !img.data || !img.width || !img.height) throw new Error('LibRaw không trả về dữ liệu ảnh');
		const gotBits = img.bits || (img.data instanceof Uint16Array ? 16 : 8);
		if (gotBits !== bits) throw new Error('Độ sâu màu không mong đợi: ' + gotBits);
		progress(0.85, 'convert');

		const meta = {
			...pickMeta(metaFull), halfSize: half, bits, wb: wbApplied, asShot,
			camMul: colorData && Array.isArray(colorData.cam_mul) ? colorData.cam_mul.slice(0, 4) : null,
			highlight: settings.highlight, gamma: opts.gamma || 'default',
		};
		if (bits === 16) {
			const src = img.data instanceof Uint16Array ? img.data : new Uint16Array(img.data.buffer, img.data.byteOffset, img.data.byteLength >> 1);
			const out = toRGBA16(src, img.width, img.height, img.colors || 3, maxPixels);
			return { ...out, bits, meta };
		}
		const out = toRGBA(img.data, img.width, img.height, img.colors || 3, maxPixels);
		return { ...out, bits, meta };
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
				const opts = { bits: msg.bits, wb: msg.wb, highlight: msg.highlight, gamma: msg.gamma, halfSize: msg.halfSize, noAutoBright: msg.noAutoBright };
				const r = await decodeWithLibRaw(msg.buffer, msg.maxPixels || DEFAULT_MAX_PIXELS, progress, opts);
				const out = { type: 'result', width: r.width, height: r.height, data: r.data.buffer, bits: r.bits, meta: r.meta };
				const transfer = [r.data.buffer];
				if (r.data16) { out.data16 = r.data16.buffer; transfer.push(r.data16.buffer); }
				self.postMessage(out, transfer);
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
