// library.js — "Thư viện": lưu ảnh đã chỉnh (ảnh gốc + công thức chỉnh) vào IndexedDB để mở lại chỉnh tiếp.
//
//   import * as library from './library.js';
//   const id = await library.saveProject({ id?, original, state, overlay, thumb, name, w, h });
//   const list = await library.listProjects();      // [{ id, name, thumb (Blob), w, h, createdAt, updatedAt, size }]
//   const p = await library.loadProject(id);         // { id, original (Blob), state, overlay, thumb, name, w, h, ... } | null
//   await library.deleteProject(id);
//   await library.storageEstimate();                 // { usage, quota, persisted } (byte) — số liệu ước lượng
//   await library.requestPersistence();              // true nếu trình duyệt cho lưu bền vững
//
// Cấu trúc DB 'mmlab-library' (v1):
//   'meta'      keyPath 'id', index 'updatedAt' — bản ghi nhẹ: id, name, w, h, thumb (Blob ~320px), createdAt,
//               updatedAt, size (byte ảnh gốc), originalType. listProjects() chỉ đọc store này.
//   'originals' keyPath 'id' — { id, original: Blob, state, overlay }. Chỉ đọc khi loadProject().
// Tách 2 store để mở danh sách không phải nạp ảnh gốc (vài chục MB) vào RAM.
//
// Ghi chú / giới hạn:
// - Blob được lưu trực tiếp (Safari >= 14 hỗ trợ Blob trong IDB). Ảnh gốc nên <= ~25MB: với RAW, hãy lưu
//   bản JPEG 0.95 của ảnh đã giải mã (<= 24MP) thay vì file RAW lớn — module này KHÔNG tự nén lại; nếu
//   original > MAX_ORIGINAL_BYTES (40MB) thì saveProject báo lỗi để app chủ động nén trước.
// - Safari có thể xoá dữ liệu của trang web không được dùng 7 ngày (ITP) nếu chưa thêm vào Màn hình chính
//   hoặc chưa được cấp persist(). PWA đã "Thêm vào MH chính" thì không bị luật 7 ngày.
// - state/overlay phải clone được bằng structured clone (object thường, mảng, số, chuỗi, Blob, typed array).
// - Hết dung lượng -> Error tiếng Việt (err.code = 'QUOTA').

const DB_NAME = 'mmlab-library';
const DB_VERSION = 1;
const META = 'meta';
const ORIG = 'originals';
export const MAX_ORIGINAL_BYTES = 40 * 1024 * 1024;

const ERR_NO_IDB = 'Trình duyệt này không hỗ trợ lưu thư viện ảnh (IndexedDB bị tắt, có thể do chế độ Duyệt web riêng tư).';
const ERR_QUOTA = 'Bộ nhớ của trình duyệt đã đầy, không lưu được ảnh vào Thư viện. Hãy xoá bớt ảnh cũ trong Thư viện rồi thử lại.';
const ERR_TOO_BIG = 'Ảnh gốc quá lớn để lưu vào Thư viện (tối đa 40MB). Hãy xuất ảnh nhỏ hơn rồi thử lại.';
const ERR_GENERIC = 'Không lưu được vào Thư viện. Hãy thử lại.';

let dbPromise = null;

function openDb() {
	if (dbPromise) return dbPromise;
	dbPromise = new Promise((resolve, reject) => {
		let req;
		try {
			if (typeof indexedDB === 'undefined' || !indexedDB) throw new Error('no idb');
			req = indexedDB.open(DB_NAME, DB_VERSION);
		} catch (e) {
			reject(wrapError(e, ERR_NO_IDB));
			return;
		}
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(META)) {
				const s = db.createObjectStore(META, { keyPath: 'id' });
				s.createIndex('updatedAt', 'updatedAt');
			}
			if (!db.objectStoreNames.contains(ORIG)) db.createObjectStore(ORIG, { keyPath: 'id' });
		};
		req.onsuccess = () => {
			const db = req.result;
			// Trang khác (tab mới hơn) nâng cấp DB -> đóng để không chặn nó; lần gọi sau sẽ mở lại.
			db.onversionchange = () => { try { db.close(); } catch { /* ignore */ } dbPromise = null; };
			// Safari đôi khi đóng kết nối khi app vào nền lâu
			db.onclose = () => { dbPromise = null; };
			resolve(db);
		};
		req.onerror = () => reject(wrapError(req.error, ERR_NO_IDB));
		req.onblocked = () => { /* chờ tab cũ đóng */ };
	});
	dbPromise.catch(() => { dbPromise = null; });
	return dbPromise;
}

function isQuotaError(e) {
	if (!e) return false;
	const n = e.name || '';
	return n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 ||
		/quota|exceed|space/i.test(e.message || '');
}

function wrapError(e, fallbackMsg) {
	if (e && e.code === 'QUOTA') return e;
	// Lỗi do chính module ném (Error thường, đã có thông báo tiếng Việt) -> giữ nguyên
	if (e instanceof Error && e.name === 'Error' && !(typeof DOMException !== 'undefined' && e instanceof DOMException) && e.message && !isQuotaError(e)) return e;
	const quota = isQuotaError(e);
	const err = new Error(quota ? ERR_QUOTA : fallbackMsg);
	err.code = quota ? 'QUOTA' : 'IDB';
	err.cause = e;
	return err;
}

/** Chạy fn(stores) trong 1 transaction; resolve khi transaction COMMIT (không phải khi request xong). */
async function tx(storeNames, mode, fn, errMsg = ERR_GENERIC) {
	let db = await openDb();
	const run = (database) => new Promise((resolve, reject) => {
		let t;
		try {
			t = database.transaction(storeNames, mode);
		} catch (e) {
			reject(e);
			return;
		}
		let result;
		const stores = storeNames.map((n) => t.objectStore(n));
		t.oncomplete = () => resolve(result);
		t.onabort = () => reject(t.error || new Error('aborted'));
		t.onerror = (ev) => { /* onabort sẽ chạy sau */ ev && ev.preventDefault && ev.preventDefault(); reject(t.error || (ev && ev.target && ev.target.error)); };
		try {
			Promise.resolve(fn(...stores)).then((v) => { result = v; }, (e) => { try { t.abort(); } catch { /* ignore */ } reject(e); });
		} catch (e) {
			try { t.abort(); } catch { /* ignore */ }
			reject(e);
		}
	});
	try {
		return await run(db);
	} catch (e) {
		// Kết nối đã bị đóng (InvalidStateError) -> mở lại một lần
		if (e && e.name === 'InvalidStateError') {
			dbPromise = null;
			db = await openDb();
			try { return await run(db); } catch (e2) { throw wrapError(e2, errMsg); }
		}
		throw wrapError(e, errMsg);
	}
}

const reqP = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

function newId() {
	if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
	return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/**
 * Lưu/ghi đè một dự án. original bắt buộc khi tạo mới; khi cập nhật (có id) có thể bỏ original để giữ bản cũ.
 * Trả về id.
 */
export async function saveProject({ id, original, state, overlay, thumb = null, name = '', w = 0, h = 0 } = {}) {
	if (original != null && !(original instanceof Blob)) throw new Error('original phải là Blob');
	if (thumb != null && !(thumb instanceof Blob)) throw new Error('thumb phải là Blob');
	if (original && original.size > MAX_ORIGINAL_BYTES) {
		const e = new Error(ERR_TOO_BIG); e.code = 'TOO_BIG'; throw e;
	}
	const now = Date.now();
	const key = id || newId();
	// Safari cũ (iOS < 14) làm hỏng Blob lấy từ File của <input> khi lưu thẳng: đọc thành Blob mới trong RAM.
	const orig = original ? await materialize(original) : null;
	const th = thumb ? await materialize(thumb) : null;
	await tx([META, ORIG], 'readwrite', async (meta, origs) => {
		const prev = id ? await reqP(meta.get(key)) : null;
		const prevOrig = id && (!orig || state === undefined || overlay === undefined) ? await reqP(origs.get(key)) : null;
		if (!orig && !prevOrig) throw new Error('Thiếu ảnh gốc để lưu dự án');
		const rec = {
			id: key,
			name: String(name || (prev && prev.name) || 'Ảnh'),
			w: w || (prev && prev.w) || 0,
			h: h || (prev && prev.h) || 0,
			thumb: th || (prev && prev.thumb) || null,
			createdAt: (prev && prev.createdAt) || now,
			updatedAt: now,
			size: orig ? orig.size : (prev && prev.size) || 0,
			originalType: orig ? orig.type : (prev && prev.originalType) || '',
		};
		meta.put(rec);
		origs.put({
			id: key,
			original: orig || prevOrig.original,
			// undefined = giữ giá trị cũ (khi cập nhật); null = xoá
			state: state !== undefined ? state : (prevOrig ? prevOrig.state : null),
			overlay: overlay !== undefined ? overlay : (prevOrig ? prevOrig.overlay : null),
		});
	});
	return key;
}

async function materialize(blob) {
	// File -> Blob thuần (không giữ tham chiếu tới file trên đĩa có thể bị thu hồi quyền đọc).
	if (typeof File !== 'undefined' && blob instanceof File) {
		const buf = await blob.arrayBuffer();
		return new Blob([buf], { type: blob.type || 'application/octet-stream' });
	}
	return blob;
}

/** Danh sách dự án, mới sửa nhất trước. Không nạp ảnh gốc. */
export async function listProjects() {
	return tx([META], 'readonly', async (meta) => {
		const all = await reqP(meta.index('updatedAt').getAll());
		return all.reverse().map((r) => ({
			id: r.id, name: r.name, thumb: r.thumb || null, w: r.w, h: r.h,
			createdAt: r.createdAt, updatedAt: r.updatedAt, size: r.size || 0,
		}));
	}, 'Không đọc được Thư viện.');
}

/** Nạp đầy đủ một dự án, hoặc null nếu không có. */
export async function loadProject(id) {
	if (!id) return null;
	return tx([META, ORIG], 'readonly', async (meta, origs) => {
		const [m, o] = await Promise.all([reqP(meta.get(id)), reqP(origs.get(id))]);
		if (!m || !o) return null;
		return { ...m, original: o.original, state: o.state, overlay: o.overlay };
	}, 'Không mở được ảnh trong Thư viện.');
}

export async function deleteProject(id) {
	if (!id) return;
	await tx([META, ORIG], 'readwrite', (meta, origs) => { meta.delete(id); origs.delete(id); }, 'Không xoá được ảnh trong Thư viện.');
}

/** { usage, quota, persisted } — byte. Trên Safari đây là con số ước lượng (có thể làm tròn/đệm). */
export async function storageEstimate() {
	const out = { usage: 0, quota: 0, persisted: false };
	try {
		if (navigator.storage && navigator.storage.estimate) {
			const e = await navigator.storage.estimate();
			out.usage = e.usage || 0;
			out.quota = e.quota || 0;
		}
		if (navigator.storage && navigator.storage.persisted) out.persisted = await navigator.storage.persisted();
	} catch { /* ignore */ }
	return out;
}

/** Xin lưu bền vững (không bị trình duyệt tự xoá khi thiếu chỗ). true nếu được. */
export async function requestPersistence() {
	try {
		if (navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()) return true;
		if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
	} catch { /* ignore */ }
	return false;
}

/** Tạo thumbnail JPEG (cạnh dài `size` px) từ canvas/ImageBitmap/HTMLImageElement. Tiện ích cho app. */
export async function makeThumb(source, size = 320, quality = 0.8) {
	const sw = source.naturalWidth || source.videoWidth || source.width;
	const sh = source.naturalHeight || source.videoHeight || source.height;
	if (!sw || !sh) throw new Error('Ảnh rỗng');
	const s = Math.min(1, size / Math.max(sw, sh));
	const w = Math.max(1, Math.round(sw * s)), h = Math.max(1, Math.round(sh * s));
	const c = document.createElement('canvas');
	c.width = w; c.height = h;
	const ctx = c.getContext('2d');
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(source, 0, 0, w, h);
	const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
	c.width = c.height = 0;
	if (!blob) throw new Error('Không tạo được ảnh thu nhỏ');
	return blob;
}

/** Đóng kết nối (dùng trong test). */
export async function _close() {
	if (!dbPromise) return;
	try { (await dbPromise).close(); } catch { /* ignore */ }
	dbPromise = null;
}
