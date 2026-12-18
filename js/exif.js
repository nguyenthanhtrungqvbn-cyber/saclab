// exif.js — dependency-free EXIF reader for the FilmLab PWA.
// Supports JPEG, HEIC/HEIF/AVIF, PNG (eXIf), WebP (EXIF chunk), TIFF-based RAW
// (DNG, CR2, NEF, ARW, ORF, RW2, PEF, SRW), Fujifilm RAF and Canon CR3.
// Only the bytes that are needed are read, via Blob.slice().arrayBuffer().

const BLOCK = 65536;
const MAX_IFD_ENTRIES = 512;
const MAX_VALUE_BYTES = 65536;
const MAX_BOXES = 4096;

// ---------------------------------------------------------------- byte source
function makeSrc(blob) {
  const size = blob.size;
  const cache = new Map();
  function block(i) {
    let p = cache.get(i);
    if (!p) {
      if (cache.size >= 48) cache.clear();
      p = blob.slice(i * BLOCK, Math.min(size, (i + 1) * BLOCK)).arrayBuffer().then((b) => new Uint8Array(b));
      cache.set(i, p);
    }
    return p;
  }
  return {
    size,
    // Resolves a Uint8Array of exactly `len` bytes, or null if out of range.
    async bytes(off, len) {
      if (!Number.isSafeInteger(off) || !Number.isSafeInteger(len) || off < 0 || len < 0 || off + len > size) return null;
      if (len === 0) return new Uint8Array(0);
      const b0 = Math.floor(off / BLOCK);
      const b1 = Math.floor((off + len - 1) / BLOCK);
      if (b0 === b1) {
        const b = await block(b0);
        const s = off - b0 * BLOCK;
        return b.length >= s + len ? b.subarray(s, s + len) : null;
      }
      if (b1 - b0 <= 3) {
        const out = new Uint8Array(len);
        let w = 0;
        for (let i = b0; i <= b1; i++) {
          const b = await block(i);
          const s = Math.max(off, i * BLOCK) - i * BLOCK;
          const e = Math.min(off + len, (i + 1) * BLOCK) - i * BLOCK;
          if (b.length < e) return null;
          out.set(b.subarray(s, e), w);
          w += e - s;
        }
        return out;
      }
      const ab = await blob.slice(off, off + len).arrayBuffer();
      return ab.byteLength === len ? new Uint8Array(ab) : null;
    },
  };
}

const u16 = (b, i, le) => (le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]);
const u32 = (b, i, le) =>
  le
    ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0
    : ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const fourcc = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
const ascii = (b, i, n) => {
  let s = '';
  for (let k = 0; k < n && i + k < b.length; k++) s += String.fromCharCode(b[i + k]);
  return s;
};

let _td = null;
function decodeStr(b) {
  let end = b.indexOf(0);
  if (end < 0) end = b.length;
  const sub = b.subarray(0, end);
  let s;
  try {
    _td = _td || new TextDecoder('utf-8');
    s = _td.decode(sub);
  } catch (e) {
    s = ascii(sub, 0, sub.length);
  }
  s = s.replace(/[\u0000-\u001f�]/g, ' ').replace(/\s+/g, ' ').trim();
  return s || null;
}

// ---------------------------------------------------------------- TIFF / IFD
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };

// Tags kept from IFD0 / Exif IFD (merged into one "main" dictionary).
const T = {
  Make: 0x010f, Model: 0x0110, Software: 0x0131, DateTime: 0x0132,
  ExifIFD: 0x8769, GPSIFD: 0x8825,
  ExposureTime: 0x829a, FNumber: 0x829d, ISO: 0x8827, REI: 0x8832, ISOSpeed: 0x8833,
  DateTimeOriginal: 0x9003, DateTimeDigitized: 0x9004,
  ShutterSpeedValue: 0x9201, ApertureValue: 0x9202, FocalLength: 0x920a,
  FocalLength35: 0xa405, LensMake: 0xa433, LensModel: 0xa434,
  UniqueCameraModel: 0xc614, RW2ISO: 0x0017,
};
const MAIN_TAGS = new Set(Object.values(T));
const GPS_TAGS = new Set([1, 2, 3, 4]);
const STRING_TAGS = new Set([
  T.Make, T.Model, T.Software, T.DateTime, T.DateTimeOriginal, T.DateTimeDigitized,
  T.LensMake, T.LensModel, T.UniqueCameraModel,
]);
const GPS_STRING_TAGS = new Set([1, 3]);

function decodeValue(type, count, d, le, asString) {
  if (type === 2 || (type === 7 && asString) || (type === 1 && asString)) return decodeStr(d);
  const out = [];
  const n = Math.min(count, 64);
  for (let k = 0; k < n; k++) {
    let v;
    switch (type) {
      case 1: case 7: v = d[k]; break;
      case 6: v = (d[k] << 24) >> 24; break;
      case 3: v = u16(d, k * 2, le); break;
      case 8: v = (u16(d, k * 2, le) << 16) >> 16; break;
      case 4: case 13: v = u32(d, k * 4, le); break;
      case 9: v = u32(d, k * 4, le) | 0; break;
      case 5: { const nu = u32(d, k * 8, le), de = u32(d, k * 8 + 4, le); v = de ? nu / de : null; break; }
      case 10: { const nu = u32(d, k * 8, le) | 0, de = u32(d, k * 8 + 4, le) | 0; v = de ? nu / de : null; break; }
      case 11: v = new DataView(d.buffer, d.byteOffset + k * 4, 4).getFloat32(0, le); break;
      case 12: v = new DataView(d.buffer, d.byteOffset + k * 8, 8).getFloat64(0, le); break;
      default: v = null;
    }
    out.push(v);
  }
  return out;
}

async function tiffHeader(src, base) {
  const h = await src.bytes(base, 8);
  if (!h) return null;
  let le;
  if (h[0] === 0x49 && h[1] === 0x49) le = true;
  else if (h[0] === 0x4d && h[1] === 0x4d) le = false;
  else return null;
  // Accept standard 42 plus RAW variants: ORF 'RO'/'RS', RW2 0x55, etc.
  const magic = u16(h, 2, le);
  if (!(magic === 42 || magic === 0x4f52 || magic === 0x5352 || magic === 0x55 || magic === 0x524f || magic === 0x5253)) return null;
  return { le, ifd: u32(h, 4, le) };
}

// Reads one IFD (relative offset `off` from TIFF `base`), returns {tag: value} for wanted tags.
async function readIfd(src, base, le, off, wanted, strTags, seen) {
  if (!off || off < 8 || seen.has(off)) return null;
  seen.add(off);
  const cb = await src.bytes(base + off, 2);
  if (!cb) return null;
  let n = u16(cb, 0, le);
  if (n === 0 || n > 4096) return null;
  n = Math.min(n, MAX_IFD_ENTRIES);
  let ents = await src.bytes(base + off + 2, n * 12);
  if (!ents) {
    // Truncated: take as many whole entries as exist.
    const avail = Math.floor((src.size - (base + off + 2)) / 12);
    if (avail <= 0) return null;
    n = avail;
    ents = await src.bytes(base + off + 2, n * 12);
    if (!ents) return null;
  }
  const res = {};
  for (let k = 0; k < n; k++) {
    const e = k * 12;
    const tag = u16(ents, e, le);
    if (!wanted.has(tag)) continue;
    try {
      const type = u16(ents, e + 2, le);
      const count = u32(ents, e + 4, le);
      const sz = TYPE_SIZE[type];
      if (!sz || count === 0) continue;
      const bytes = sz * count;
      if (bytes > MAX_VALUE_BYTES) continue;
      let d;
      if (bytes <= 4) d = ents.subarray(e + 8, e + 8 + bytes);
      else {
        const vo = u32(ents, e + 8, le);
        d = await src.bytes(base + vo, bytes);
        if (!d) continue;
      }
      const v = decodeValue(type, count, d, le, strTags.has(tag));
      if (v != null) res[tag] = v;
    } catch (err) { /* skip bad entry */ }
  }
  return res;
}

function merge(dst, src) {
  if (!src) return;
  for (const k in src) if (src[k] != null) dst[k] = src[k];
}

// Full chain: IFD0 -> ExifIFD -> GPS IFD.
async function parseTiffFull(src, base, raw) {
  const h = await tiffHeader(src, base);
  if (!h) return false;
  const seen = new Set();
  const i0 = await readIfd(src, base, h.le, h.ifd, MAIN_TAGS, STRING_TAGS, seen);
  if (!i0) return false;
  const first = (v) => (Array.isArray(v) ? v[0] : null);
  const exifOff = first(i0[T.ExifIFD]);
  const gpsOff0 = first(i0[T.GPSIFD]);
  delete i0[T.ExifIFD];
  delete i0[T.GPSIFD];
  merge(raw.main, i0);
  raw.found = true;
  let gpsOff = gpsOff0;
  if (exifOff) {
    const ex = await readIfd(src, base, h.le, exifOff, MAIN_TAGS, STRING_TAGS, seen);
    if (ex) {
      if (!gpsOff && ex[T.GPSIFD]) gpsOff = first(ex[T.GPSIFD]);
      delete ex[T.ExifIFD];
      delete ex[T.GPSIFD];
      merge(raw.main, ex);
    }
  }
  if (gpsOff) {
    const g = await readIfd(src, base, h.le, gpsOff, GPS_TAGS, GPS_STRING_TAGS, seen);
    merge(raw.gps, g);
  }
  return true;
}

// Only the first IFD of a standalone TIFF (CR3 CMTx boxes).
async function parseTiffFirst(src, base, wanted, strTags, dst, raw) {
  const h = await tiffHeader(src, base);
  if (!h) return false;
  const d = await readIfd(src, base, h.le, h.ifd, wanted, strTags, new Set());
  if (!d) return false;
  delete d[T.ExifIFD];
  delete d[T.GPSIFD];
  merge(dst, d);
  raw.found = true;
  return true;
}

function isTiffHeader(b, i) {
  if (!b || i + 4 > b.length) return false;
  return (b[i] === 0x49 && b[i + 1] === 0x49) || (b[i] === 0x4d && b[i + 1] === 0x4d && b[i + 2] === 0);
}

// Finds the TIFF header inside an Exif payload (optionally prefixed by 'Exif\0\0').
async function tiffInPayload(src, start, len, heif) {
  const n = Math.min(len, 256);
  const b = await src.bytes(start, n);
  if (!b) return -1;
  if (heif && n >= 8) {
    const o = u32(b, 0, false);
    if (4 + o + 4 <= n && isTiffHeader(b, 4 + o)) return start + 4 + o;
  }
  if (isTiffHeader(b, 0) && (b[0] === b[1])) return start;
  if (ascii(b, 0, 4) === 'Exif' && isTiffHeader(b, 6)) return start + 6;
  for (let i = 0; i + 4 <= n; i++) {
    if (ascii(b, i, 6) === 'Exif\0\0' && isTiffHeader(b, i + 6)) return start + i + 6;
  }
  for (let i = 0; i + 4 <= n; i++) {
    if ((b[i] === 0x49 && b[i + 1] === 0x49 && b[i + 2] === 0x2a && b[i + 3] === 0) ||
        (b[i] === 0x4d && b[i + 1] === 0x4d && b[i + 2] === 0 && b[i + 3] === 0x2a)) return start + i;
  }
  return -1;
}

// ---------------------------------------------------------------- containers
async function parseJpeg(src, start, end, raw) {
  end = Math.min(end, src.size);
  let p = start + 2;
  for (let iter = 0; iter < 512 && p + 4 <= end; iter++) {
    const h = await src.bytes(p, 4);
    if (!h) return false;
    if (h[0] !== 0xff) return false;
    const m = h[1];
    if (m === 0xff) { p++; continue; }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
    if (m === 0xda || m === 0xd9) return false;
    const len = (h[2] << 8) | h[3];
    if (len < 2) return false;
    if (m === 0xe1 && len >= 14) {
      const s = await src.bytes(p + 4, 6);
      if (s && ascii(s, 0, 4) === 'Exif') {
        if (await parseTiffFull(src, p + 10, raw)) {
          // Remember the self-contained TIFF payload (used by exif-write.js to carry EXIF over on export).
          if (!raw.payload) raw.payload = { src, start: p + 10, len: len - 8 };
          return true;
        }
      }
    }
    p += 2 + len;
  }
  return false;
}

async function parsePng(src, raw) {
  let p = 8;
  for (let iter = 0; iter < 4096 && p + 12 <= src.size; iter++) {
    const h = await src.bytes(p, 8);
    if (!h) return false;
    const len = u32(h, 0, false);
    const type = fourcc(h, 4);
    if (type === 'eXIf') {
      const t = await tiffInPayload(src, p + 8, len, false);
      return t >= 0 && parseTiffFull(src, t, raw);
    }
    if (type === 'IEND') return false;
    p += 12 + len;
  }
  return false;
}

async function parseWebp(src, raw) {
  let p = 12;
  for (let iter = 0; iter < 1024 && p + 8 <= src.size; iter++) {
    const h = await src.bytes(p, 8);
    if (!h) return false;
    const type = fourcc(h, 0);
    const len = u32(h, 4, true);
    if (type === 'EXIF') {
      const t = await tiffInPayload(src, p + 8, len, false);
      return t >= 0 && parseTiffFull(src, t, raw);
    }
    p += 8 + len + (len & 1);
  }
  return false;
}

async function parseRaf(src, raw) {
  const h = await src.bytes(0, 92);
  if (!h) return false;
  const off = u32(h, 84, false);
  const len = u32(h, 88, false);
  let ok = false;
  if (off > 0 && len > 4 && off + len <= src.size) {
    const s = await src.bytes(off, 2);
    if (s && s[0] === 0xff && s[1] === 0xd8) ok = await parseJpeg(src, off, off + len, raw);
  }
  if (!raw.main[T.Model]) {
    const m = decodeStr(h.subarray(28, 60));
    if (m) {
      raw.main[T.Model] = m;
      if (!raw.main[T.Make]) raw.main[T.Make] = 'FUJIFILM';
      raw.found = true;
    }
  }
  return ok;
}

// ISOBMFF box iteration: returns array of {type, start, data, end, uuid}.
async function listBoxes(src, start, end) {
  const out = [];
  let p = start;
  end = Math.min(end, src.size);
  for (let i = 0; i < MAX_BOXES && p + 8 <= end; i++) {
    const h = await src.bytes(p, Math.min(32, end - p));
    if (!h || h.length < 8) break;
    let size = u32(h, 0, false);
    const type = fourcc(h, 4);
    let data = p + 8;
    if (size === 1) {
      if (h.length < 16) break;
      size = u32(h, 8, false) * 4294967296 + u32(h, 12, false);
      data = p + 16;
    } else if (size === 0) {
      size = end - p;
    }
    if (size < data - p) break;
    let uuid = null;
    if (type === 'uuid') {
      if (h.length < data - p + 16) break;
      uuid = '';
      for (let k = 0; k < 16; k++) uuid += h[data - p + k].toString(16).padStart(2, '0');
      data += 16;
    }
    const bEnd = Math.min(p + size, end);
    out.push({ type, start: p, data, end: bEnd, uuid });
    if (p + size >= end) break;
    p += size;
  }
  return out;
}

function readUintN(b, i, n) {
  if (n === 0) return 0;
  if (n === 4) return u32(b, i, false);
  if (n === 8) return u32(b, i, false) * 4294967296 + u32(b, i + 4, false);
  if (n === 2) return u16(b, i, false);
  if (n === 1) return b[i];
  throw new Error('bad int size');
}

function findExifItemId(b) {
  // b = full iinf box content (after the box header)
  const ver = b[0];
  let p = ver === 0 ? 6 : 8;
  for (let i = 0; i < 4096 && p + 8 <= b.length; i++) {
    let size = u32(b, p, false);
    const type = fourcc(b, p + 4);
    if (size < 8 || p + size > b.length) size = b.length - p;
    if (type === 'infe') {
      const v = b[p + 8];
      let q = p + 12;
      if (v >= 2) {
        let id;
        if (v === 2) { id = u16(b, q, false); q += 2; } else { id = u32(b, q, false); q += 4; }
        q += 2; // protection index
        if (q + 4 <= p + size && fourcc(b, q) === 'Exif') return id;
      }
    }
    p += size;
  }
  return null;
}

function findIlocExtents(b, wantId) {
  const ver = b[0];
  let p = 4;
  const offSz = b[p] >> 4, lenSz = b[p] & 15, baseSz = b[p + 1] >> 4;
  const idxSz = ver === 1 || ver === 2 ? b[p + 1] & 15 : 0;
  p += 2;
  let count;
  if (ver < 2) { count = u16(b, p, false); p += 2; } else { count = u32(b, p, false); p += 4; }
  count = Math.min(count, 65535);
  for (let i = 0; i < count && p < b.length; i++) {
    let id;
    if (ver < 2) { id = u16(b, p, false); p += 2; } else { id = u32(b, p, false); p += 4; }
    let method = 0;
    if (ver === 1 || ver === 2) { method = u16(b, p, false) & 15; p += 2; }
    p += 2; // data_reference_index
    const baseOff = readUintN(b, p, baseSz); p += baseSz;
    const ec = u16(b, p, false); p += 2;
    const extents = [];
    for (let k = 0; k < ec; k++) {
      if (idxSz) p += idxSz;
      const eo = readUintN(b, p, offSz); p += offSz;
      const el = readUintN(b, p, lenSz); p += lenSz;
      extents.push({ off: baseOff + eo, len: el });
    }
    if (p > b.length) return null;
    if (id === wantId) return { method, extents };
  }
  return null;
}

async function parseHeif(src, raw) {
  const top = await listBoxes(src, 0, src.size);
  const meta = top.find((b) => b.type === 'meta');
  if (!meta) return false;
  const kids = await listBoxes(src, meta.data + 4, meta.end);
  const iinf = kids.find((b) => b.type === 'iinf');
  const iloc = kids.find((b) => b.type === 'iloc');
  if (!iinf || !iloc) return false;
  const cap = 4 << 20;
  const ib = await src.bytes(iinf.data, Math.min(iinf.end - iinf.data, cap));
  const lb = await src.bytes(iloc.data, Math.min(iloc.end - iloc.data, cap));
  if (!ib || !lb) return false;
  const id = findExifItemId(ib);
  if (id == null) return false;
  const loc = findIlocExtents(lb, id);
  if (!loc || !loc.extents.length) return false;
  let base = 0;
  if (loc.method === 1) {
    const idat = kids.find((b) => b.type === 'idat');
    if (!idat) return false;
    base = idat.data;
  } else if (loc.method !== 0) return false;
  let psrc = src, pstart, plen;
  if (loc.extents.length === 1) {
    pstart = base + loc.extents[0].off;
    plen = loc.extents[0].len || (src.size - pstart);
  } else {
    const parts = [];
    let total = 0;
    for (const e of loc.extents) {
      if (!e.len || total + e.len > (16 << 20)) return false;
      const d = await src.bytes(base + e.off, e.len);
      if (!d) return false;
      parts.push(d.slice());
      total += e.len;
    }
    psrc = makeSrc(new Blob(parts));
    pstart = 0;
    plen = total;
  }
  if (pstart < 0 || pstart >= psrc.size) return false;
  plen = Math.min(plen, psrc.size - pstart);
  const t = await tiffInPayload(psrc, pstart, plen, true);
  if (t < 0) return false;
  const ok = await parseTiffFull(psrc, t, raw);
  if (ok && !raw.payload) raw.payload = { src: psrc, start: t, len: pstart + plen - t };
  return ok;
}

const CANON_UUID = '85c0b687820f11e08111f4ce462b6a48';

async function parseCr3(src, raw) {
  const top = await listBoxes(src, 0, src.size);
  const moov = top.find((b) => b.type === 'moov');
  if (!moov) return false;
  const kids = await listBoxes(src, moov.data, moov.end);
  const cu = kids.find((b) => b.type === 'uuid' && b.uuid === CANON_UUID);
  if (!cu) return false;
  const inner = await listBoxes(src, cu.data, cu.end);
  let ok = false;
  const ifd0 = {}, exif = {};
  for (const b of inner) {
    if (b.type === 'CMT1') ok = (await parseTiffFirst(src, b.data, MAIN_TAGS, STRING_TAGS, ifd0, raw)) || ok;
    else if (b.type === 'CMT2') ok = (await parseTiffFirst(src, b.data, MAIN_TAGS, STRING_TAGS, exif, raw)) || ok;
    else if (b.type === 'CMT4') ok = (await parseTiffFirst(src, b.data, GPS_TAGS, GPS_STRING_TAGS, raw.gps, raw)) || ok;
  }
  merge(raw.main, ifd0);
  merge(raw.main, exif);
  return ok;
}

// ---------------------------------------------------------------- result
const num = (v) => {
  const x = Array.isArray(v) ? v[0] : v;
  return typeof x === 'number' && isFinite(x) ? x : null;
};
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function fmtDate(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4})[:\-/](\d{2})[:\-/](\d{2})[ T](\d{2}):(\d{2})/.exec(s.trim());
  if (!m || m[1] === '0000' || m[2] === '00') return null;
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
}

function dms(v) {
  if (!Array.isArray(v) || v.length === 0) return null;
  const [d, m = 0, s = 0] = v;
  if (![d, m, s].every((x) => typeof x === 'number' && isFinite(x))) return null;
  return d + m / 60 + s / 3600;
}

function buildGps(g) {
  let lat = dms(g[2]), lon = dms(g[4]);
  if (lat == null || lon == null) return null;
  const lr = (str(g[1]) || 'N').toUpperCase(), or = (str(g[3]) || 'E').toUpperCase();
  if (lr[0] === 'S') lat = -lat;
  if (or[0] === 'W') lon = -lon;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (lat === 0 && lon === 0) return null;
  return { lat, lon };
}

function build(raw) {
  const t = raw.main;
  let fnumber = num(t[T.FNumber]);
  if (!(fnumber > 0)) {
    const av = num(t[T.ApertureValue]);
    fnumber = av != null && av >= 0 && av < 32 ? Math.round(Math.pow(2, av / 2) * 10) / 10 : null;
  }
  let exposure = num(t[T.ExposureTime]);
  if (!(exposure > 0)) {
    const tv = num(t[T.ShutterSpeedValue]);
    exposure = tv != null && Math.abs(tv) < 30 ? Math.pow(2, -tv) : null;
  }
  let iso = num(t[T.ISO]);
  if (!(iso > 0) || iso === 65535) iso = num(t[T.REI]) || num(t[T.ISOSpeed]) || (iso > 0 ? iso : null) || num(t[T.RW2ISO]);
  let focal = num(t[T.FocalLength]);
  if (!(focal > 0)) focal = null;
  let focal35 = num(t[T.FocalLength35]);
  if (!(focal35 > 0)) focal35 = null;
  let lens = str(t[T.LensModel]);
  if (lens && /^[-\s0.,]*$|^unknown/i.test(lens)) lens = null;
  const info = {
    make: str(t[T.Make]),
    model: str(t[T.Model]) || str(t[T.UniqueCameraModel]),
    lens,
    lensMake: str(t[T.LensMake]),
    focal,
    focal35,
    fnumber: fnumber > 0 ? fnumber : null,
    exposure: exposure > 0 ? exposure : null,
    iso: iso > 0 ? iso : null,
    date: fmtDate(t[T.DateTimeOriginal]) || fmtDate(t[T.DateTimeDigitized]) || fmtDate(t[T.DateTime]),
    gps: buildGps(raw.gps),
    software: str(t[T.Software]),
  };
  const any = Object.keys(info).some((k) => info[k] != null);
  return any ? info : null;
}

export async function readExif(file) {
  const raw = await collect(file);
  try {
    return raw && raw.found ? build(raw) : null;
  } catch (e) {
    return null;
  }
}

/**
 * Detailed read for exif-write.js:
 *   { info,            // same object readExif() returns (or null)
 *     tags: {main, gps},   // raw decoded tag values keyed by numeric tag id (rationals as numbers)
 *     container,       // 'jpeg' | 'raf' | 'png' | 'webp' | 'heif' | 'cr3' | 'tiff' | null
 *     tiff }           // Uint8Array copy of a self-contained EXIF TIFF block (JPEG APP1 / RAF preview
 *                      // JPEG / HEIF / PNG / WebP), or null (TIFF-based RAW, CR3, or > maxTiffBytes)
 */
export async function readExifDetailed(file, { maxTiffBytes = 65527 } = {}) {
  const raw = await collect(file);
  if (!raw) return { info: null, tags: { main: {}, gps: {} }, container: null, tiff: null };
  let info = null;
  try { info = raw.found ? build(raw) : null; } catch (e) { info = null; }
  let tiff = null;
  try {
    const p = raw.payload;
    if (p && p.len > 8 && p.len <= maxTiffBytes) {
      const b = await p.src.bytes(p.start, p.len);
      if (b) tiff = b.slice();
    }
  } catch (e) { tiff = null; }
  return { info, tags: { main: raw.main, gps: raw.gps }, container: raw.container || null, tiff };
}

async function collect(file) {
  const raw = { main: {}, gps: {}, found: false, payload: null, container: null };
  try {
    if (!file || typeof file.slice !== 'function' || !(file.size > 8)) return null;
    const src = makeSrc(file);
    const h = await src.bytes(0, Math.min(64, src.size));
    if (!h) return null;
    const s4 = ascii(h, 0, 4);
    raw.container = h[0] === 0xff && h[1] === 0xd8 ? 'jpeg'
      : ascii(h, 0, 15) === 'FUJIFILMCCD-RAW' ? 'raf'
      : s4 === '\x89PNG' ? 'png'
      : s4 === 'RIFF' ? 'webp'
      : ascii(h, 4, 4) === 'ftyp' ? (ascii(h, 8, 4) === 'crx ' ? 'cr3' : 'heif')
      : (h[0] === 0x49 && h[1] === 0x49) || (h[0] === 0x4d && h[1] === 0x4d) ? 'tiff' : null;
    if (h[0] === 0xff && h[1] === 0xd8) {
      await parseJpeg(src, 0, src.size, raw);
    } else if (ascii(h, 0, 15) === 'FUJIFILMCCD-RAW') {
      await parseRaf(src, raw);
    } else if (h[0] === 0x89 && s4 === '\x89PNG') {
      await parsePng(src, raw);
    } else if (s4 === 'RIFF' && ascii(h, 8, 4) === 'WEBP') {
      await parseWebp(src, raw);
    } else if (ascii(h, 4, 4) === 'ftyp') {
      const brand = ascii(h, 8, 4);
      if (brand === 'crx ') {
        if (!(await parseCr3(src, raw))) await parseHeif(src, raw);
      } else if (!(await parseHeif(src, raw))) {
        await parseCr3(src, raw);
      }
    } else if ((h[0] === 0x49 && h[1] === 0x49) || (h[0] === 0x4d && h[1] === 0x4d)) {
      await parseTiffFull(src, 0, raw);
    }
  } catch (e) {
    /* fall through with whatever was collected */
  }
  return raw;
}

// ---------------------------------------------------------------- formatting
const trimNum = (x, d) => {
  const s = x.toFixed(d);
  return d > 0 ? s.replace(/\.?0+$/, '') : s;
};

export function formatExposure(sec) {
  if (typeof sec !== 'number' || !isFinite(sec) || sec <= 0) return null;
  if (sec >= 10) return `${Math.round(sec)}s`;
  if (sec >= 0.3) return `${trimNum(sec, 1)}s`;
  return `1/${Math.round(1 / sec)}`;
}

const BRANDS = [
  [/^nikon/i, 'Nikon', ['NIKON CORPORATION', 'NIKON']],
  [/^canon/i, 'Canon', ['CANON']],
  [/^fuji/i, 'Fujifilm', ['FUJIFILM', 'FUJI']],
  [/^sony/i, 'Sony', ['SONY']],
  [/^apple/i, '', ['APPLE']],
  [/^om digital/i, 'OM System', ['OM DIGITAL SOLUTIONS', 'OM SYSTEM']],
  [/^olympus/i, 'Olympus', ['OLYMPUS']],
  [/^panasonic/i, 'Panasonic', ['PANASONIC']],
  [/^leica/i, 'Leica', ['LEICA CAMERA AG', 'LEICA']],
  [/^pentax/i, 'Pentax', ['PENTAX']],
  [/^ricoh/i, 'Ricoh', ['RICOH IMAGING COMPANY, LTD.', 'RICOH']],
  [/^google/i, 'Google', ['GOOGLE']],
  [/^samsung/i, 'Samsung', ['SAMSUNG']],
  [/^hasselblad/i, 'Hasselblad', ['HASSELBLAD']],
  [/^dji/i, 'DJI', ['DJI']],
  [/^sigma/i, 'Sigma', ['SIGMA']],
  [/^xiaomi/i, 'Xiaomi', ['XIAOMI']],
  [/^huawei/i, 'Huawei', ['HUAWEI']],
  [/^honor/i, 'Honor', ['HONOR']],
  [/^oneplus/i, 'OnePlus', ['ONEPLUS']],
  [/^oppo/i, 'OPPO', ['OPPO']],
  [/^vivo/i, 'vivo', ['VIVO']],
  [/^motorola/i, 'Motorola', ['MOTOROLA']],
  [/^gopro/i, 'GoPro', ['GOPRO']],
  [/^(eastman )?kodak/i, 'Kodak', ['EASTMAN KODAK COMPANY', 'KODAK']],
  [/^(konica|minolta)/i, 'Konica Minolta', ['KONICA MINOLTA', 'MINOLTA']],
  [/^phase one/i, 'Phase One', ['PHASE ONE']],
  [/^lg/i, 'LG', ['LG ELECTRONICS', 'LG']],
  [/^nothing/i, 'Nothing', ['NOTHING']],
];
// Brand words that may appear at the start of a model even when Make differs.
const MODEL_BRANDS = [
  [/^pentax\b/i, 'Pentax'], [/^ricoh\b/i, 'Ricoh'], [/^leica\b/i, 'Leica'],
  [/^canon\b/i, 'Canon'], [/^nikon\b/i, 'Nikon'], [/^olympus\b/i, 'Olympus'],
  [/^hasselblad\b/i, 'Hasselblad'], [/^kodak\b/i, 'Kodak'],
];

function stripPrefix(s, prefix) {
  if (!prefix) return s;
  if (s.toLowerCase().startsWith(prefix.toLowerCase())) {
    const rest = s.slice(prefix.length);
    if (rest === '' || /^[\s\-_,.]/.test(rest)) return rest.replace(/^[\s\-_,.]+/, '');
  }
  return s;
}

function titleCase(s) {
  return s.replace(/[A-Za-z][A-Za-z']*/g, (w) =>
    w.length > 3 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w);
}

export function cameraLabel(info) {
  if (!info) return null;
  const make = (str(info.make) || '').replace(/\s+/g, ' ');
  let model = (str(info.model) || '').replace(/\s+/g, ' ');
  if (!make && !model) return null;
  let brand = null, aliases = [];
  for (const [re, name, al] of BRANDS) {
    if (re.test(make)) { brand = name; aliases = al; break; }
  }
  if (brand === null) {
    // Unknown maker: tidy shouty names, drop the first word if the model repeats it.
    brand = make ? titleCase(make.replace(/\b(corporation|corp\.?|co\.,? ?ltd\.?|ltd\.?|inc\.?|company)\b/gi, '').trim()) : '';
    aliases = make ? [make, make.split(' ')[0]] : [];
  }
  for (const a of aliases) model = stripPrefix(model, a);
  for (const [re, name] of MODEL_BRANDS) {
    if (re.test(model)) { brand = name; model = model.replace(re, '').trim(); break; }
  }
  if (brand) model = stripPrefix(model, brand);
  if (!model) return brand || null;
  return brand ? `${brand} ${model}` : model;
}

export function lensLabel(info) {
  if (!info) return null;
  let lens = str(info.lens);
  if (!lens) return null;
  lens = lens.replace(/\s+/g, ' ');
  const model = str(info.model);
  if (model) {
    const stripped = stripPrefix(lens, model.replace(/\s+/g, ' '));
    if (stripped) lens = stripped;
  }
  if (/^[-\s0.,]*$|^unknown|^n\/a$/i.test(lens)) return null;
  return lens || null;
}

const PHONE_MAKE = /^(apple|google|samsung|xiaomi|huawei|honor|oneplus|oppo|vivo|motorola|nothing|realme|lg)/i;
const PHONE_MODEL = /iphone|ipad|pixel|galaxy|^sm-/i;

function isPhone(info) {
  const make = str(info.make) || '', model = str(info.model) || '';
  if (PHONE_MAKE.test(make) || PHONE_MODEL.test(model)) return true;
  return !!(info.focal && info.focal35 && info.focal35 / info.focal >= 3);
}

export function shotSummary(info) {
  if (!info) return '';
  const parts = [];
  const f35 = info.focal35 > 0 ? info.focal35 : null;
  const f = info.focal > 0 ? info.focal : null;
  const fl = (f35 && (isPhone(info) || !f)) ? f35 : f;
  if (fl) parts.push(`${fl >= 10 ? Math.round(fl) : trimNum(fl, 1)}mm`);
  if (info.fnumber > 0) parts.push(`f/${trimNum(info.fnumber, 1)}`);
  const ex = formatExposure(info.exposure);
  if (ex) parts.push(ex.endsWith('s') ? ex : `${ex}s`);
  if (info.iso > 0) parts.push(`ISO ${Math.round(info.iso)}`);
  return parts.join('  ');
}
