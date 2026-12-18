// exif-write.js — giữ lại EXIF của ảnh gốc khi xuất JPEG (canvas.toBlob làm mất toàn bộ EXIF).
//
//   import { extractExifSegment, injectExif } from './exif-write.js';
//   const seg = await extractExifSegment(originalFile);          // làm một lần lúc mở ảnh
//   const out = await injectExif(jpegBlob, seg, { width, height }); // lúc xuất
//
// extractExifSegment(fileOrBlobOrArrayBuffer) -> Promise<Uint8Array|null>
//   Trả về nguyên một segment APP1 (FF E1 len 'Exif\0\0' + TIFF).
//   - JPEG / RAF (JPEG xem trước nhúng) / HEIC-HEIF / PNG eXIf / WebP EXIF: lấy nguyên khối TIFF gốc
//     (giữ cả MakerNote, ví dụ thông số Film Simulation của Fujifilm).
//   - RAW dạng TIFF (DNG/CR2/NEF/ARW/ORF/RW2/PEF...), CR3, hoặc khối gốc > 64KB: dựng một khối EXIF tối giản
//     từ các tag quan trọng: Make, Model, DateTime, LensMake, LensModel, DateTimeOriginal/Digitized,
//     ExposureTime, FNumber, ISO, FocalLength, FocalLengthIn35mmFilm, GPS (vĩ độ/kinh độ).
//   - Không có EXIF -> null.
//
// injectExif(jpegBlob, exifSegment, { width, height } = {}) -> Promise<Blob>
//   Chèn APP1 ngay sau SOI (hoặc ngay sau APP0 JFIF nếu có, đúng chuẩn JFIF/Exif), xoá APP1 Exif cũ,
//   rồi vá: Orientation = 1 (app đã xoay sẵn điểm ảnh), PixelXDimension/PixelYDimension = kích thước mới
//   (nếu có tag), Software = 'Mật Mía Lab' (UTF-8 trong kiểu ASCII), bỏ IFD1 (ảnh thumbnail nhúng là ảnh
//   CHƯA chỉnh nên luôn bỏ; nếu thumbnail nằm cuối khối thì cắt luôn byte của nó).
//   Không có width/height -> đọc từ SOF của chính jpegBlob.
//   Bất kỳ lỗi nào -> trả lại nguyên jpegBlob.

import { readExifDetailed } from './exif.js';

export const SOFTWARE_NAME = 'Mật Mía Lab';
const MAX_SEGMENT = 65535;          // độ dài tối đa của 1 segment JPEG (tính cả 2 byte độ dài)
const MAX_TIFF = MAX_SEGMENT - 2 - 6; // trừ 2 byte độ dài + 'Exif\0\0'

// ---------------------------------------------------------------- tiện ích byte
const enc = new TextEncoder();

function rd(le) {
	return {
		u16: (b, i) => (le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]),
		u32: (b, i) => (le
			? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0
			: ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0),
		w16: (b, i, v) => { if (le) { b[i] = v & 255; b[i + 1] = (v >> 8) & 255; } else { b[i] = (v >> 8) & 255; b[i + 1] = v & 255; } },
		w32: (b, i, v) => {
			if (le) { b[i] = v & 255; b[i + 1] = (v >>> 8) & 255; b[i + 2] = (v >>> 16) & 255; b[i + 3] = (v >>> 24) & 255; }
			else { b[i] = (v >>> 24) & 255; b[i + 1] = (v >>> 16) & 255; b[i + 2] = (v >>> 8) & 255; b[i + 3] = v & 255; }
		},
	};
}

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };

async function toBytes(input) {
	if (!input) return null;
	if (input instanceof Uint8Array) return input;
	if (input instanceof ArrayBuffer) return new Uint8Array(input);
	if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
	if (typeof input.arrayBuffer === 'function') return new Uint8Array(await input.arrayBuffer());
	return null;
}

function toBlob(input) {
	if (!input) return null;
	if (typeof Blob !== 'undefined' && input instanceof Blob) return input;
	if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)) return new Blob([input]);
	return null;
}

function wrapApp1(tiff) {
	if (!tiff || tiff.length < 8 || tiff.length > MAX_TIFF) return null;
	const len = tiff.length + 8; // 2 (độ dài) + 6 ('Exif\0\0') + tiff
	const seg = new Uint8Array(len + 2);
	seg[0] = 0xff; seg[1] = 0xe1; seg[2] = len >> 8; seg[3] = len & 255;
	seg.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4);
	seg.set(tiff, 10);
	return seg;
}

function segmentTiff(seg) {
	if (!seg || seg.length < 18 || seg[0] !== 0xff || seg[1] !== 0xe1) return null;
	if (!(seg[4] === 0x45 && seg[5] === 0x78 && seg[6] === 0x69 && seg[7] === 0x66 && seg[8] === 0 && seg[9] === 0)) return null;
	const len = (seg[2] << 8) | seg[3];
	return seg.subarray(10, Math.min(seg.length, 2 + len));
}

// ---------------------------------------------------------------- đọc IFD
function readIfd(t, off, r) {
	if (!off || off < 8 || off + 2 > t.length) throw new Error('bad ifd offset');
	const n = r.u16(t, off);
	if (n === 0 || n > 1000 || off + 2 + n * 12 + 4 > t.length) throw new Error('bad ifd size');
	const entries = [];
	for (let k = 0; k < n; k++) {
		const e = off + 2 + k * 12;
		const tag = r.u16(t, e), type = r.u16(t, e + 2), count = r.u32(t, e + 4);
		const size = (TYPE_SIZE[type] || 0) * count;
		const valueOff = size > 4 ? r.u32(t, e + 8) : -1;
		entries.push({ tag, type, count, size, entryOff: e, valueOff, raw: t.slice(e, e + 12) });
	}
	return { off, n, entries, end: off + 2 + n * 12 + 4, next: r.u32(t, off + 2 + n * 12) };
}

// Phần cuối lớn nhất mà một IFD (bảng + dữ liệu ngoài dòng) chiếm.
function ifdExtent(ifd, len) {
	let end = ifd.end;
	for (const e of ifd.entries) {
		if (e.valueOff >= 0 && e.size > 0 && e.valueOff + e.size <= len) end = Math.max(end, e.valueOff + e.size);
	}
	return end;
}

const DROP_IFD0 = new Set([
	0x0131,                         // Software (ghi lại)
	0x0111, 0x0117, 0x0144, 0x0145, // StripOffsets/ByteCounts, TileOffsets/ByteCounts — trỏ tới dữ liệu ảnh không còn
	0x0201, 0x0202,                 // JPEGInterchangeFormat(Length)
	0x0100, 0x0101, 0x0102, 0x0103, 0x0106, 0x0115, 0x0116, 0x011c, // mô tả dải ảnh TIFF, sai với JPEG mới
	0x014a,                         // SubIFDs (RAW)
]);

/**
 * Vá một khối TIFF EXIF có sẵn. Không dịch chuyển dữ liệu cũ (offset trong MakerNote vẫn đúng):
 * IFD0 mới được viết vào cuối khối, header trỏ sang nó; IFD0 cũ thành byte chết.
 * Ném lỗi nếu cấu trúc lạ — injectExif sẽ chuyển sang khối tối giản.
 */
export function patchTiff(tiff, { width = 0, height = 0, software = SOFTWARE_NAME } = {}) {
	const le = tiff[0] === 0x49 && tiff[1] === 0x49;
	if (!le && !(tiff[0] === 0x4d && tiff[1] === 0x4d)) throw new Error('not tiff');
	const r = rd(le);
	if (r.u16(tiff, 2) !== 42) throw new Error('bad magic');
	const t = new Uint8Array(tiff); // bản sao để vá
	const ifd0 = readIfd(t, r.u32(t, 4), r);

	let maxUsed = Math.max(8, ifdExtent(ifd0, t.length));
	const subOff = (ifd, tag) => {
		const e = ifd.entries.find((x) => x.tag === tag);
		return e && (e.type === 4 || e.type === 13) && e.count === 1 ? r.u32(t, e.entryOff + 8) : 0;
	};
	// Exif IFD: vá PixelX/YDimension tại chỗ (giá trị nằm gọn trong 4 byte -> đổi sang LONG)
	const exifOff = subOff(ifd0, 0x8769);
	if (exifOff) {
		const ex = readIfd(t, exifOff, r);
		maxUsed = Math.max(maxUsed, ifdExtent(ex, t.length));
		for (const e of ex.entries) {
			if ((e.tag === 0xa002 && width > 0) || (e.tag === 0xa003 && height > 0)) {
				r.w16(t, e.entryOff + 2, 4); r.w32(t, e.entryOff + 4, 1);
				r.w32(t, e.entryOff + 8, e.tag === 0xa002 ? width : height);
			}
		}
		const interOff = subOff(ex, 0xa005);
		if (interOff) { try { maxUsed = Math.max(maxUsed, ifdExtent(readIfd(t, interOff, r), t.length)); } catch { /* bỏ qua */ } }
	}
	const gpsOff = subOff(ifd0, 0x8825);
	if (gpsOff) maxUsed = Math.max(maxUsed, ifdExtent(readIfd(t, gpsOff, r), t.length));

	// IFD1 (thumbnail của ảnh gốc chưa chỉnh): luôn bỏ liên kết; cắt byte nếu nó nằm sau mọi thứ khác.
	let keepLen = t.length;
	if (ifd0.next) {
		try {
			const i1 = readIfd(t, ifd0.next, r);
			let start = i1.off;
			for (const e of i1.entries) if (e.valueOff >= 0) start = Math.min(start, e.valueOff);
			const jf = i1.entries.find((e) => e.tag === 0x0201);
			if (jf) start = Math.min(start, r.u32(t, jf.entryOff + 8));
			if (start >= maxUsed) keepLen = start;
		} catch { /* IFD1 hỏng: vẫn bỏ liên kết */ }
	}
	keepLen = Math.max(keepLen, maxUsed);

	// Dựng IFD0 mới
	const swBytes = enc.encode(software + '\0');
	const entries = [];
	let hasOrientation = false;
	for (const e of ifd0.entries) {
		if (DROP_IFD0.has(e.tag)) continue;
		const raw = e.raw.slice();
		if (e.tag === 0x0112) {
			hasOrientation = true;
			r.w16(raw, 2, 3); r.w32(raw, 4, 1); raw.fill(0, 8, 12); r.w16(raw, 8, 1);
		}
		entries.push({ tag: e.tag, raw });
	}
	const mk = (tag, type, count, inline) => {
		const raw = new Uint8Array(12);
		r.w16(raw, 0, tag); r.w16(raw, 2, type); r.w32(raw, 4, count);
		if (inline) inline(raw);
		return { tag, raw };
	};
	if (!hasOrientation) entries.push(mk(0x0112, 3, 1, (raw) => r.w16(raw, 8, 1)));
	const swEntry = mk(0x0131, 2, swBytes.length, null);
	entries.push(swEntry);
	entries.sort((a, b) => a.tag - b.tag);

	const base = keepLen + (keepLen & 1);
	const tableLen = 2 + entries.length * 12 + 4;
	const swOff = base + tableLen;
	const total = swOff + (swBytes.length > 4 ? swBytes.length : 0);
	if (total > MAX_TIFF) throw new Error('too big');
	if (swBytes.length > 4) r.w32(swEntry.raw, 8, swOff);
	else swEntry.raw.set(swBytes, 8);

	const out = new Uint8Array(total);
	out.set(t.subarray(0, keepLen));
	r.w32(out, 4, base);
	r.w16(out, base, entries.length);
	entries.forEach((e, k) => out.set(e.raw, base + 2 + k * 12));
	r.w32(out, base + 2 + entries.length * 12, 0); // không còn IFD1
	if (swBytes.length > 4) out.set(swBytes, swOff);
	return out;
}

// ---------------------------------------------------------------- dựng khối EXIF tối giản (big-endian)
function rational(x) {
	if (!(typeof x === 'number' && isFinite(x)) || x <= 0) return [0, 1];
	if (x < 1) {
		const n = Math.round(1 / x);
		if (n > 0 && Math.abs(1 / n - x) <= x * 1e-3) return [1, n];
	}
	for (const d of [1, 10, 100, 1000, 10000, 100000]) {
		const nu = Math.round(x * d);
		if (nu > 0xffffffff) return [0xffffffff, Math.max(1, Math.round(0xffffffff / x))];
		if (Math.abs(nu / d - x) <= Math.max(1e-6, x * 1e-6)) return [nu, d];
	}
	return [Math.round(x * 100000), 100000];
}

const E = {
	ascii: (tag, s) => { const b = enc.encode(String(s) + '\0'); return { tag, type: 2, count: b.length, data: b }; },
	short: (tag, ...v) => { const b = new Uint8Array(v.length * 2); v.forEach((x, i) => { b[i * 2] = (x >> 8) & 255; b[i * 2 + 1] = x & 255; }); return { tag, type: 3, count: v.length, data: b }; },
	long: (tag, ...v) => { const b = new Uint8Array(v.length * 4); const w = rd(false).w32; v.forEach((x, i) => w(b, i * 4, x >>> 0)); return { tag, type: 4, count: v.length, data: b }; },
	rational: (tag, ...v) => { const b = new Uint8Array(v.length * 8); const w = rd(false).w32; v.forEach((x, i) => { const [n, d] = rational(x); w(b, i * 8, n); w(b, i * 8 + 4, d); }); return { tag, type: 5, count: v.length, data: b }; },
	undef: (tag, bytes) => ({ tag, type: 7, count: bytes.length, data: Uint8Array.from(bytes) }),
	byte: (tag, ...v) => ({ tag, type: 1, count: v.length, data: Uint8Array.from(v) }),
};

/** Ghi TIFF big-endian từ danh sách IFD: ifds = [{ entries, link?: {tag, to: index} }] (IFD0 = ifds[0]). */
function writeTiff(ifds) {
	const w = rd(false);
	// gán offset
	let p = 8;
	const layout = ifds.map((ifd) => {
		ifd.entries.sort((a, b) => a.tag - b.tag);
		const off = p;
		p += 2 + ifd.entries.length * 12 + 4;
		const valOffs = ifd.entries.map((e) => {
			if (e.data.length <= 4) return -1;
			p += p & 1;
			const o = p;
			p += e.data.length;
			return o;
		});
		p += p & 1;
		return { off, valOffs };
	});
	const out = new Uint8Array(p);
	out[0] = 0x4d; out[1] = 0x4d; w.w16(out, 2, 42); w.w32(out, 4, 8);
	ifds.forEach((ifd, k) => {
		const { off, valOffs } = layout[k];
		w.w16(out, off, ifd.entries.length);
		ifd.entries.forEach((e, i) => {
			const q = off + 2 + i * 12;
			w.w16(out, q, e.tag); w.w16(out, q + 2, e.type); w.w32(out, q + 4, e.count);
			if (e.linkTo != null) w.w32(out, q + 8, layout[e.linkTo].off);
			else if (valOffs[i] >= 0) { w.w32(out, q + 8, valOffs[i]); out.set(e.data, valOffs[i]); }
			else out.set(e.data, q + 8);
		});
		w.w32(out, off + 2 + ifd.entries.length * 12, 0);
	});
	return out;
}

const first = (v) => (Array.isArray(v) ? v[0] : v);
const strOf = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const exifDate = (s) => {
	s = strOf(s);
	if (!s) return null;
	const m = /^(\d{4})[:\-/](\d{2})[:\-/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
	return m ? `${m[1]}:${m[2]}:${m[3]} ${m[4]}:${m[5]}:${m[6] || '00'}` : null;
};

/**
 * Dựng TIFF EXIF tối giản từ { tags: {main, gps}, info } của exif.js. Trả về Uint8Array hoặc null.
 */
export function buildMinimalTiff({ tags = { main: {}, gps: {} }, info = null } = {}, { width = 0, height = 0, software = SOFTWARE_NAME } = {}) {
	const t = tags.main || {}, g = tags.gps || {};
	const i = info || {};
	const ifd0 = [], exif = [], gps = [];
	const make = strOf(t[0x010f]) || strOf(i.make);
	const model = strOf(t[0x0110]) || strOf(i.model);
	if (make) ifd0.push(E.ascii(0x010f, make));
	if (model) ifd0.push(E.ascii(0x0110, model));
	ifd0.push(E.short(0x0112, 1));
	ifd0.push(E.ascii(0x0131, software));
	const dt = exifDate(t[0x0132]);
	if (dt) ifd0.push(E.ascii(0x0132, dt));

	exif.push(E.undef(0x9000, [0x30, 0x32, 0x33, 0x32])); // ExifVersion 0232
	exif.push(E.short(0xa001, 1));                         // ColorSpace sRGB
	const exposure = first(t[0x829a]) > 0 ? first(t[0x829a]) : i.exposure;
	if (exposure > 0) exif.push(E.rational(0x829a, exposure));
	const fn = first(t[0x829d]) > 0 ? first(t[0x829d]) : i.fnumber;
	if (fn > 0) exif.push(E.rational(0x829d, fn));
	const iso = i.iso > 0 ? i.iso : first(t[0x8827]);
	if (iso > 0) exif.push(E.short(0x8827, Math.min(65535, Math.round(iso))));
	const dto = exifDate(t[0x9003]) || (i.date ? exifDate(i.date) : null);
	if (dto) exif.push(E.ascii(0x9003, dto));
	const dtd = exifDate(t[0x9004]);
	if (dtd) exif.push(E.ascii(0x9004, dtd));
	const fl = first(t[0x920a]) > 0 ? first(t[0x920a]) : i.focal;
	if (fl > 0) exif.push(E.rational(0x920a, fl));
	const f35 = first(t[0xa405]) > 0 ? first(t[0xa405]) : i.focal35;
	if (f35 > 0) exif.push(E.short(0xa405, Math.min(65535, Math.round(f35))));
	const lensMake = strOf(t[0xa433]) || strOf(i.lensMake);
	if (lensMake) exif.push(E.ascii(0xa433, lensMake));
	const lens = strOf(t[0xa434]) || strOf(i.lens);
	if (lens) exif.push(E.ascii(0xa434, lens));
	if (width > 0) exif.push(E.long(0xa002, width));
	if (height > 0) exif.push(E.long(0xa003, height));

	const lat = g[2], lon = g[4];
	const okDms = (v) => Array.isArray(v) && v.length >= 1 && v.slice(0, 3).every((x) => typeof x === 'number' && isFinite(x) && x >= 0);
	if (okDms(lat) && okDms(lon) && (lat[0] || lat[1] || lat[2] || lon[0] || lon[1] || lon[2])) {
		gps.push(E.byte(0x0000, 2, 3, 0, 0)); // GPSVersionID 2.3.0.0
		gps.push(E.ascii(0x0001, (strOf(g[1]) || 'N')[0].toUpperCase() === 'S' ? 'S' : 'N'));
		gps.push(E.rational(0x0002, lat[0] || 0, lat[1] || 0, lat[2] || 0));
		gps.push(E.ascii(0x0003, (strOf(g[3]) || 'E')[0].toUpperCase() === 'W' ? 'W' : 'E'));
		gps.push(E.rational(0x0004, lon[0] || 0, lon[1] || 0, lon[2] || 0));
	} else if (i.gps && isFinite(i.gps.lat) && isFinite(i.gps.lon)) {
		const dms = (x) => { x = Math.abs(x); const d = Math.floor(x); const m = Math.floor((x - d) * 60); return [d, m, Math.round(((x - d) * 60 - m) * 60 * 10000) / 10000]; };
		gps.push(E.byte(0x0000, 2, 3, 0, 0));
		gps.push(E.ascii(0x0001, i.gps.lat < 0 ? 'S' : 'N'));
		gps.push(E.rational(0x0002, ...dms(i.gps.lat)));
		gps.push(E.ascii(0x0003, i.gps.lon < 0 ? 'W' : 'E'));
		gps.push(E.rational(0x0004, ...dms(i.gps.lon)));
	}

	const hasData = make || model || exposure > 0 || fn > 0 || iso > 0 || dto || fl > 0 || lens || gps.length;
	if (!hasData) return null;
	const ifds = [{ entries: ifd0 }, { entries: exif }];
	ifd0.push({ tag: 0x8769, type: 4, count: 1, data: new Uint8Array(4), linkTo: 1 });
	if (gps.length) {
		ifds.push({ entries: gps });
		ifd0.push({ tag: 0x8825, type: 4, count: 1, data: new Uint8Array(4), linkTo: 2 });
	}
	const out = writeTiff(ifds);
	return out.length <= MAX_TIFF ? out : null;
}

// ---------------------------------------------------------------- API
export async function extractExifSegment(input) {
	try {
		const blob = toBlob(input);
		if (!blob) return null;
		const det = await readExifDetailed(blob);
		if (det.tiff) {
			const seg = wrapApp1(det.tiff);
			if (seg) {
				// đảm bảo khối gốc vá được; nếu không thì dùng khối tối giản
				try { patchTiff(det.tiff); return seg; } catch { /* rơi xuống */ }
			}
		}
		const tiff = buildMinimalTiff(det);
		return tiff ? wrapApp1(tiff) : null;
	} catch (e) {
		return null;
	}
}

/** Duyệt các segment trước SOS. Trả về { segs: [{marker, start, end}], tail, sof: {width,height} } hoặc null. */
function walkJpeg(u8) {
	if (u8.length < 4 || u8[0] !== 0xff || u8[1] !== 0xd8) return null;
	const segs = [];
	let p = 2, sof = null;
	for (let iter = 0; iter < 1000; iter++) {
		if (p + 4 > u8.length || u8[p] !== 0xff) return null;
		const m = u8[p + 1];
		if (m === 0xff) { p++; continue; }
		if (m === 0xda || m === 0xd9) return { segs, tail: p, sof };
		if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { segs.push({ marker: m, start: p, end: p + 2 }); p += 2; continue; }
		const len = (u8[p + 2] << 8) | u8[p + 3];
		if (len < 2 || p + 2 + len > u8.length) return null;
		if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc && len >= 7) {
			sof = { height: (u8[p + 5] << 8) | u8[p + 6], width: (u8[p + 7] << 8) | u8[p + 8] };
		}
		segs.push({ marker: m, start: p, end: p + 2 + len });
		p += 2 + len;
	}
	return null;
}

const isExifApp1 = (u8, s) => s.marker === 0xe1 && s.end - s.start >= 10 &&
	u8[s.start + 4] === 0x45 && u8[s.start + 5] === 0x78 && u8[s.start + 6] === 0x69 && u8[s.start + 7] === 0x66 &&
	u8[s.start + 8] === 0 && u8[s.start + 9] === 0;
const isJfifApp0 = (u8, s) => s.marker === 0xe0 && s.end - s.start >= 9 &&
	u8[s.start + 4] === 0x4a && u8[s.start + 5] === 0x46 && u8[s.start + 6] === 0x49 && u8[s.start + 7] === 0x46;

export async function injectExif(jpegBlob, exifSegment, { width, height } = {}) {
	try {
		if (!jpegBlob || !exifSegment) return jpegBlob;
		const u8 = await toBytes(jpegBlob);
		const walk = u8 && walkJpeg(u8);
		if (!walk) return jpegBlob;
		const W = width > 0 ? Math.round(width) : (walk.sof ? walk.sof.width : 0);
		const H = height > 0 ? Math.round(height) : (walk.sof ? walk.sof.height : 0);

		const srcTiff = segmentTiff(exifSegment instanceof Uint8Array ? exifSegment : await toBytes(exifSegment));
		if (!srcTiff) return jpegBlob;
		let tiff = null;
		try {
			tiff = patchTiff(srcTiff, { width: W, height: H });
		} catch {
			try {
				const det = await readExifDetailed(new Blob([srcTiff]));
				tiff = buildMinimalTiff(det, { width: W, height: H });
			} catch { tiff = null; }
		}
		const app1 = tiff && wrapApp1(tiff);
		if (!app1) return jpegBlob;

		const parts = [u8.subarray(0, 2)];
		let i = 0;
		const segs = walk.segs;
		if (segs.length && isJfifApp0(u8, segs[0])) { parts.push(u8.subarray(segs[0].start, segs[0].end)); i = 1; }
		parts.push(app1);
		for (; i < segs.length; i++) {
			const s = segs[i];
			if (isExifApp1(u8, s)) continue;
			parts.push(u8.subarray(s.start, s.end));
		}
		parts.push(u8.subarray(walk.tail));
		return new Blob(parts, { type: 'image/jpeg' });
	} catch (e) {
		return jpegBlob;
	}
}
