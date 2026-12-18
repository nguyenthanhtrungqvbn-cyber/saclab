// fuji-lut.js — dùng LUT màu phim chính hãng Fujifilm (F-Log / F-Log2 → BT.709) cho ảnh thường.
// Người dùng tự tải gói LUT từ trang Fujifilm rồi nhập vào app; dữ liệu chỉ nằm trên máy họ.
//
// Ý tưởng: gói LUT có sẵn bản chuyển "trung tính" N = FLog2_to_FLog2-709. Ảnh thường được coi như
// đầu ra trung tính đó: tìm giá trị log p sao cho N(p) = màu ảnh, rồi trả về Sim(p).
// Kết quả là một LUT 33³ áp thẳng lên ảnh sRGB: L = Sim ∘ N⁻¹.

/* ---------- đọc .zip (chỉ cần stored / deflate) ---------- */
async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Trình duyệt chưa hỗ trợ giải nén .zip. Hãy giải nén gói LUT trong app Tệp rồi chọn các file .cube.');
  const ds = new DecompressionStream('deflate-raw');
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(buf);
}
export async function readZip(file, want = () => true) {
  const u8 = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(u8.buffer);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('File .zip hỏng.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map(), dec = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/') || !want(name)) continue;
    const ds = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const raw = u8.subarray(ds, ds + csize);
    if (method === 0) out.set(name, raw.slice());
    else if (method === 8) out.set(name, await inflateRaw(raw));
  }
  return out;
}

/* ---------- .cube dạng số thực ---------- */
export function parseCubeF(text) {
  let n = 0;
  const vals = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    if (/^LUT_3D_SIZE/i.test(line)) { n = parseInt(line.split(/\s+/)[1], 10); continue; }
    if (/^[A-Z_]/i.test(line)) continue;
    const q = line.split(/\s+/);
    if (q.length >= 3) vals.push(+q[0], +q[1], +q[2]);
  }
  if (!n || vals.length < n * n * n * 3) throw new Error('File .cube không hợp lệ.');
  return { n, v: Float32Array.from(vals) }; // thứ tự .cube: r chạy nhanh nhất
}
function sample(L, r, g, b, o) {
  const n = L.n, v = L.v, m = n - 1;
  const x = Math.min(m, Math.max(0, r * m)), y = Math.min(m, Math.max(0, g * m)), z = Math.min(m, Math.max(0, b * m));
  const x0 = Math.min(m - 1, x | 0), y0 = Math.min(m - 1, y | 0), z0 = Math.min(m - 1, z | 0);
  const tx = x - x0, ty = y - y0, tz = z - z0;
  const i000 = ((z0 * n + y0) * n + x0) * 3, dx = 3, dy = n * 3, dz = n * n * 3;
  for (let c = 0; c < 3; c++) {
    const a = i000 + c;
    const c00 = v[a] + (v[a + dx] - v[a]) * tx, c10 = v[a + dy] + (v[a + dy + dx] - v[a + dy]) * tx;
    const c01 = v[a + dz] + (v[a + dz + dx] - v[a + dz]) * tx, c11 = v[a + dz + dy] + (v[a + dz + dy + dx] - v[a + dz + dy]) * tx;
    const c0 = c00 + (c10 - c00) * ty, c1 = c01 + (c11 - c01) * ty;
    o[c] = c0 + (c1 - c0) * tz;
  }
  return o;
}

/* ---------- đảo LUT trung tính: với mỗi màu đích x tìm p sao cho N(p) ≈ x ---------- */
export function invertNeutral(N, n = 33) {
  // đoán ban đầu theo trục xám
  const T = 256, gray = new Float32Array(T), o = [0, 0, 0];
  for (let i = 0; i < T; i++) { sample(N, i / (T - 1), i / (T - 1), i / (T - 1), o); gray[i] = (o[0] + o[1] + o[2]) / 3; }
  const inv1 = (y) => { // gray tăng dần
    if (y <= gray[0]) return 0;
    for (let i = 1; i < T; i++) if (gray[i] >= y) { const t = (y - gray[i - 1]) / Math.max(1e-9, gray[i] - gray[i - 1]); return (i - 1 + t) / (T - 1); }
    return 1;
  };
  void inv1;
  const S = splatInverse(N, n);
  const P = new Float32Array(n * n * n * 3);
  const f = [0, 0, 0], fx = [0, 0, 0], h = 0.5 / 64, J = new Float64Array(9);
  for (let bi = 0; bi < n; bi++) for (let gi = 0; gi < n; gi++) for (let ri = 0; ri < n; ri++) {
    const x = [ri / (n - 1), gi / (n - 1), bi / (n - 1)];
    const w0 = ((bi * n + gi) * n + ri) * 3;
    const p0 = [S[w0], S[w0 + 1], S[w0 + 2]];
    const p = p0.slice();
    sample(N, p[0], p[1], p[2], f);
    const err0 = Math.abs(f[0] - x[0]) + Math.abs(f[1] - x[1]) + Math.abs(f[2] - x[2]);
    for (let it = 0; it < 8; it++) {
      sample(N, p[0], p[1], p[2], f);
      const e0 = f[0] - x[0], e1 = f[1] - x[1], e2 = f[2] - x[2];
      if (Math.abs(e0) + Math.abs(e1) + Math.abs(e2) < 2e-4) break;
      for (let k = 0; k < 3; k++) {
        const q = [p[0], p[1], p[2]], s = q[k] + h <= 1 ? h : -h; q[k] += s;
        sample(N, q[0], q[1], q[2], fx);
        for (let c = 0; c < 3; c++) J[c * 3 + k] = (fx[c] - f[c]) / s;
      }
      // giải J·d = e (Cramer), lùi bước nếu suy biến
      const [a, b, c, d, e, g, hh, i2, j] = J;
      const det = a * (e * j - g * i2) - b * (d * j - g * hh) + c * (d * i2 - e * hh);
      let d0, d1, d2;
      if (Math.abs(det) < 1e-8) { d0 = e0; d1 = e1; d2 = e2; } else {
        d0 = (e0 * (e * j - g * i2) - b * (e1 * j - g * e2) + c * (e1 * i2 - e * e2)) / det;
        d1 = (a * (e1 * j - g * e2) - e0 * (d * j - g * hh) + c * (d * e2 - e1 * hh)) / det;
        d2 = (a * (e * e2 - e1 * i2) - b * (d * e2 - e1 * hh) + e0 * (d * i2 - e * hh)) / det;
      }
      const lim = 0.15, L = Math.max(Math.abs(d0), Math.abs(d1), Math.abs(d2)), k = L > lim ? lim / L : 1;
      p[0] = Math.min(1, Math.max(0, p[0] - d0 * k)); p[1] = Math.min(1, Math.max(0, p[1] - d1 * k)); p[2] = Math.min(1, Math.max(0, p[2] - d2 * k));
    }
    // chỉ nhận kết quả tinh chỉnh nếu khớp hơn và không nhảy xa (tránh loang màu)
    sample(N, p[0], p[1], p[2], f);
    const err1 = Math.abs(f[0] - x[0]) + Math.abs(f[1] - x[1]) + Math.abs(f[2] - x[2]);
    const jump = Math.max(Math.abs(p[0] - p0[0]), Math.abs(p[1] - p0[1]), Math.abs(p[2] - p0[2]));
    const ok = err1 < err0 && jump < 0.06;
    P[w0] = ok ? p[0] : p0[0]; P[w0 + 1] = ok ? p[1] : p0[1]; P[w0 + 2] = ok ? p[2] : p0[2];
  }
  return { n, P };
}
// Đảo bằng cách rải: lấy mẫu dày p, tính N(p), cộng p vào ô đích quanh N(p);
// ô không ai tới (màu N không tạo ra được) được lấp bằng khuếch tán cho mượt.
function splatInverse(N, n) {
  const n3 = n * n * n, acc = new Float64Array(n3 * 3), wt = new Float64Array(n3), o = [0, 0, 0];
  const M = 81, m = n - 1;
  for (let k = 0; k < M; k++) for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const pr = i / (M - 1), pg = j / (M - 1), pb = k / (M - 1);
    sample(N, pr, pg, pb, o);
    const x = Math.min(m, Math.max(0, o[0] * m)), y = Math.min(m, Math.max(0, o[1] * m)), z = Math.min(m, Math.max(0, o[2] * m));
    const x0 = Math.min(m - 1, x | 0), y0 = Math.min(m - 1, y | 0), z0 = Math.min(m - 1, z | 0), tx = x - x0, ty = y - y0, tz = z - z0;
    for (let c = 0; c < 8; c++) {
      const dx = c & 1, dy = (c >> 1) & 1, dz = c >> 2;
      const w = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
      if (w < 1e-6) continue;
      const q = ((z0 + dz) * n + (y0 + dy)) * n + (x0 + dx);
      wt[q] += w; acc[q * 3] += w * pr; acc[q * 3 + 1] += w * pg; acc[q * 3 + 2] += w * pb;
    }
  }
  const P = new Float32Array(n3 * 3), known = new Uint8Array(n3);
  for (let q = 0; q < n3; q++) if (wt[q] > 0.02) { known[q] = 1; for (let c = 0; c < 3; c++) P[q * 3 + c] = acc[q * 3 + c] / wt[q]; }
  // khởi tạo ô trống theo ô biết gần nhất dọc trục xám rồi khuếch tán
  for (let q = 0; q < n3; q++) if (!known[q]) { const r = q % n, g = ((q / n) | 0) % n, b = (q / (n * n)) | 0, t = (r + g + b) / 3 / m; P[q * 3] = P[q * 3 + 1] = P[q * 3 + 2] = t; }
  const nb = [1, -1, n, -n, n * n, -n * n];
  for (let it = 0; it < 120; it++) {
    for (let q = 0; q < n3; q++) {
      if (known[q]) continue;
      const r = q % n, g = ((q / n) | 0) % n, b = (q / (n * n)) | 0;
      let s0 = 0, s1 = 0, s2 = 0, c = 0;
      for (let d = 0; d < 6; d++) {
        if ((d === 0 && r === m) || (d === 1 && r === 0) || (d === 2 && g === m) || (d === 3 && g === 0) || (d === 4 && b === m) || (d === 5 && b === 0)) continue;
        const u = (q + nb[d]) * 3; s0 += P[u]; s1 += P[u + 1]; s2 += P[u + 2]; c++;
      }
      P[q * 3] = s0 / c; P[q * 3 + 1] = s1 / c; P[q * 3 + 2] = s2 / c;
    }
  }
  return P;
}

// LUT kết quả theo định dạng atlas của app: o = (gi*n*n + bi*n + ri)*4
export function composeLut(Sim, inv) {
  const n = inv.n, P = inv.P, data = new Uint8Array(n * n * n * 4), o = [0, 0, 0];
  for (let bi = 0; bi < n; bi++) for (let gi = 0; gi < n; gi++) for (let ri = 0; ri < n; ri++) {
    const w = ((bi * n + gi) * n + ri) * 3;
    sample(Sim, P[w], P[w + 1], P[w + 2], o);
    const a = (gi * n * n + bi * n + ri) * 4;
    for (let c = 0; c < 3; c++) data[a + c] = Math.round(Math.min(1, Math.max(0, o[c])) * 255);
    data[a + 3] = 255;
  }
  return { data, n };
}

const NAMES = { PROVIA: 'PROVIA', Velvia: 'Velvia', ASTIA: 'ASTIA', 'CLASSIC-CHROME': 'Classic Chrome', 'CLASSIC-Neg.': 'Classic Neg.', 'PRO-Neg.Std': 'PRO Neg. Std', 'REALA-ACE': 'REALA ACE', ETERNA: 'ETERNA', 'ETERNA-BB': 'ETERNA Bleach Bypass', ACROS: 'ACROS' };

/* Nhận một file .zip hoặc nhiều file .cube; trả [{ key, name, lut }] */
export async function importFujiLuts(files, onProgress = () => {}) {
  const texts = new Map(); // tên file -> text
  const dec = new TextDecoder();
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || f.type === 'application/zip') {
      const m = await readZip(f, (nm) => /\.cube$/i.test(nm) && /FLog2?_to_/i.test(nm));
      for (const [k, v] of m) texts.set(k, dec.decode(v));
    } else if (/\.cube$/i.test(f.name)) texts.set(f.name, await f.text());
  }
  // chọn họ gamma có bản trung tính: ưu tiên F-Log2, lưới 33
  const pick = (re) => [...texts.keys()].filter((k) => re.test(k.split('/').pop()));
  let fam = null;
  for (const [tag, neutralRe] of [['FLog2_to_', /^FLog2_to_FLog2-709/i], ['FLog_to_', /^FLog_to_FLog-709/i]]) {
    const ns = pick(neutralRe).sort((a, b) => (/33grid/i.test(a) ? -1 : 1) - (/33grid/i.test(b) ? -1 : 1));
    if (ns.length) { fam = { tag, neutral: ns[0] }; break; }
  }
  if (!fam) throw new Error('Không thấy LUT màu phim F-Log2/F-Log. Hãy chọn nguyên gói .zip tải từ trang Fujifilm.');
  const grid = /65grid/i.test(fam.neutral) ? '65grid' : '33grid';
  // Mốc: PROVIA (chế độ Standard của Fuji, tương phản gần ảnh điện thoại). Không có thì dùng bản trung tính.
  const prov = pick(new RegExp('^' + fam.tag + 'PROVIA_' + grid, 'i'))[0];
  const N = parseCubeF(texts.get(prov || fam.neutral));
  onProgress('Đang dựng bảng chuyển…');
  await new Promise((r) => setTimeout(r, 0));
  const inv = invertNeutral(N, 33);
  const out = [];
  for (const k of texts.keys()) {
    const base = k.split('/').pop();
    if (!base.startsWith(fam.tag) || !base.includes(grid)) continue;
    const m = base.slice(fam.tag.length).match(/^(.+?)_\d+grid/i);
    if (!m) continue;
    const key = m[1];
    if (/709$/i.test(key)) continue; // bỏ bản trung tính / WDR
    if (out.some((x) => x.key === key)) continue;
    onProgress(`Đang chuyển ${NAMES[key] || key}…`);
    await new Promise((r) => setTimeout(r, 0));
    out.push({ key, name: NAMES[key] || key.replace(/-/g, ' '), lut: composeLut(parseCubeF(texts.get(k)), inv) });
  }
  if (!out.length) throw new Error('Gói này không có LUT màu phim nào.');
  const order = Object.keys(NAMES);
  out.sort((a, b) => (order.indexOf(a.key) + 1 || 99) - (order.indexOf(b.key) + 1 || 99));
  return out;
}
