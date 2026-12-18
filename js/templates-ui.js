// Màn hình "Mẫu Tết 2027": chọn mẫu, chạm ô để chọn ảnh, kéo/chụm để chỉnh ảnh trong ô, sửa lời chúc; Xong → canvas hoàn chỉnh
import { TEMPLATES, drawTemplate, templateThumb, clampOffset, hitSlot, toSlotLocal } from './templates.js';

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MAX_SLOTS = Math.max(...TEMPLATES.map((t) => t.slots.length));
const thumbs = new Map();

function injectCss() {
  if (document.getElementById('tpl-css')) return;
  const l = document.createElement('link');
  l.id = 'tpl-css'; l.rel = 'stylesheet'; l.href = new URL('../css/templates.css', import.meta.url).href;
  document.head.append(l);
}

// loadFiles(FileList|File[]) -> Promise<canvas[]> ; onDone(canvas) ; toast(msg) ; busy(msg|null) ; initial?: canvas[]
export function openTemplates({ loadFiles, onDone, toast, busy, initial }) {
  injectCss();
  const root = el(`<div id="tpl">
    <header class="topbar"><button class="cl-btn" data-a="x">Huỷ</button><div class="brand">MẪU TẾT<span>2027</span></div><button class="save" data-a="ok">Xong</button></header>
    <div class="tpl-stage"><canvas></canvas></div>
    <div class="tpl-panel">
      <div class="scroll tpl-chips"></div>
      <div class="scroll tpl-list"></div>
      <div class="tpl-fields"></div>
      <div class="note tpl-note"></div>
    </div>
    <input type="file" accept="image/*" multiple hidden>
  </div>`);
  document.body.append(root);
  const stage = root.querySelector('.tpl-stage'), cv = stage.querySelector('canvas'), ctx = cv.getContext('2d');
  const chips = root.querySelector('.tpl-chips'), list = root.querySelector('.tpl-list'), fields = root.querySelector('.tpl-fields'), note = root.querySelector('.tpl-note');
  const input = root.querySelector('input[type=file]');

  let tpl = TEMPLATES[0];
  const photos = new Array(MAX_SLOTS).fill(null);
  const offsets = {}; // tplId -> [{x,y,s}]
  const texts = {};   // tplId -> {id: string}
  let pendingSlot = -1, raf = 0, closed = false;
  if (initial && initial.length) initial.slice(0, MAX_SLOTS).forEach((c, i) => { photos[i] = c; });

  const offs = () => (offsets[tpl.id] ||= tpl.slots.map(() => ({ x: 0, y: 0, s: 1 })));
  const txts = () => (texts[tpl.id] ||= {});

  /* ----- bố trí và vẽ ----- */
  function layout() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const pad = 14, aw = r.width - pad * 2, ah = r.height - pad * 2;
    const k = Math.min(aw / tpl.W, ah / tpl.H);
    const w = Math.floor(tpl.W * k), h = Math.floor(tpl.H * k);
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const f = Math.min(dpr, 1080 / Math.max(w, h));
    const pw = Math.round(w * f), ph = Math.round(h * f);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    draw();
  }
  function draw() {
    raf = 0;
    if (closed) return;
    drawTemplate(ctx, tpl.id, { photos: tpl.slots.map((_, i) => photos[i]), offsets: offs(), texts: txts(), placeholder: true });
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(draw); };
  const ro = new ResizeObserver(layout); ro.observe(stage);

  /* ----- bảng dưới ----- */
  const groupOf = (t) => (t.H / t.W > 1.7 ? 'story' : t.slots.length > 1 ? 'family' : 'single');
  const GROUPS = [['all', 'Tất cả'], ['single', 'Cá nhân'], ['family', 'Gia đình'], ['story', 'Story']];
  let group = 'all', thumbJob = 0;
  function renderChips() {
    chips.textContent = '';
    for (const [k, name] of GROUPS) {
      const n = k === 'all' ? TEMPLATES.length : TEMPLATES.filter((t) => groupOf(t) === k).length;
      const b = el(`<button class="chip${group === k ? ' on' : ''}">${name} · ${n}</button>`);
      b.addEventListener('click', () => { if (group === k) return; group = k; renderChips(); renderList(); list.scrollLeft = 0; });
      chips.append(b);
    }
  }
  function renderList() {
    list.textContent = '';
    const pending = [];
    for (const t of TEMPLATES.filter((x) => group === 'all' || groupOf(x) === group)) {
      const b = el(`<button class="tpl-look${t.id === tpl.id ? ' on' : ''}"><div class="tpl-thumb"></div><b>${esc(t.name)}</b><i>${t.slots.length} ảnh · ${t.aspect}</i></button>`);
      const box = b.querySelector('.tpl-thumb');
      if (thumbs.has(t.id)) box.append(copyThumb(thumbs.get(t.id))); else pending.push([t.id, box]);
      b.addEventListener('click', () => { if (t.id === tpl.id) return; const sl = list.scrollLeft; tpl = t; renderList(); list.scrollLeft = sl; renderFields(); layout(); });
      list.append(b);
    }
    // vẽ ảnh thu nhỏ dần dần để không chặn giao diện
    const job = ++thumbJob;
    const step = () => {
      if (closed || job !== thumbJob || !pending.length) return;
      const [id, box] = pending.shift();
      if (!thumbs.has(id)) thumbs.set(id, templateThumb(id, Math.round(72 * Math.min(window.devicePixelRatio || 1, 2.5))));
      box.append(copyThumb(thumbs.get(id)));
      setTimeout(step, 0);
    };
    setTimeout(step, 0);
  }
  function copyThumb(th) {
    const c = document.createElement('canvas'); c.width = th.width; c.height = th.height; c.getContext('2d').drawImage(th, 0, 0);
    return c;
  }
  function renderFields() {
    fields.textContent = '';
    for (const t of tpl.texts.filter((x) => x.editable).slice(0, 2)) {
      const row = el(`<label class="tpl-field"><span>${esc(t.label || 'Chữ')}</span><input class="field" maxlength="40" enterkeyhint="done" value="${esc(txts()[t.id] ?? t.default)}"></label>`);
      const inp = row.querySelector('input');
      inp.addEventListener('input', () => { txts()[t.id] = inp.value; schedule(); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
      fields.append(row);
    }
    updateNote();
  }
  function updateNote() {
    const empty = tpl.slots.filter((_, i) => !photos[i]).length;
    note.textContent = empty
      ? `Chạm vào ô trống để chọn ảnh (còn ${empty} ô).`
      : 'Kéo để dời ảnh, chụm 2 ngón để phóng to. Chạm nhanh vào ảnh để đổi ảnh khác.';
  }

  /* ----- chọn ảnh ----- */
  function pick(slot) {
    pendingSlot = slot;
    input.value = '';
    input.click();
  }
  input.addEventListener('change', async () => {
    const files = [...input.files];
    if (!files.length) return;
    busy('Đang mở ảnh…');
    try {
      const add = await loadFiles(files);
      const order = [];
      if (pendingSlot >= 0) order.push(pendingSlot);
      for (let i = 0; i < tpl.slots.length; i++) if (!photos[i] && !order.includes(i)) order.push(i);
      for (let i = tpl.slots.length; i < MAX_SLOTS; i++) if (!photos[i]) order.push(i);
      add.slice(0, order.length).forEach((c, k) => {
        const i = order[k]; photos[i] = c;
        for (const id in offsets) if (offsets[id][i]) offsets[id][i] = { x: 0, y: 0, s: 1 };
      });
      updateNote(); schedule();
    } catch (e) { console.error(e); toast('Không mở được một số ảnh.'); }
    finally { busy(null); pendingSlot = -1; }
  });

  /* ----- cử chỉ: chạm / kéo / chụm ----- */
  const ptrs = new Map();
  let g = null;
  const toTpl = (cx, cy) => {
    const r = cv.getBoundingClientRect();
    return { x: (cx - r.left) / r.width * tpl.W, y: (cy - r.top) / r.height * tpl.H };
  };
  const scaleCss = () => tpl.W / cv.getBoundingClientRect().width;
  function startOne(id, moved) {
    const p = ptrs.get(id);
    const tp = toTpl(p.x, p.y);
    const slot = g && g.slot >= 0 && moved ? g.slot : hitSlot(tpl.id, tp.x, tp.y);
    g = { type: 'one', id, slot, sx: p.x, sy: p.y, moved, t: performance.now(), o0: slot >= 0 ? { ...offs()[slot] } : null };
  }
  function startPinch() {
    const [a, b] = [...ptrs.values()];
    const mid = toTpl((a.x + b.x) / 2, (a.y + b.y) / 2);
    let slot = g && g.slot >= 0 ? g.slot : hitSlot(tpl.id, mid.x, mid.y);
    if (slot < 0 || !photos[slot]) { g = { type: 'none' }; return; }
    const s = tpl.slots[slot], o = offs()[slot];
    const lm = toSlotLocal(s, mid.x, mid.y);
    g = {
      type: 'pinch', slot, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: o.s || 1,
      m0: lm, pc0: { x: s.x + s.w / 2 + o.x * s.w, y: s.y + s.h / 2 + o.y * s.h },
    };
  }
  function onDown(e) {
    if (e.isPrimary) { ptrs.clear(); g = null; }
    e.preventDefault();
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) startOne(e.pointerId, false);
    else if (ptrs.size === 2) startPinch();
  }
  function onMove(e) {
    if (!ptrs.has(e.pointerId) || !g) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.type === 'one' && e.pointerId === g.id) {
      const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
      if (!g.moved && Math.hypot(dx, dy) > 8) g.moved = true;
      if (!g.moved || g.slot < 0 || !photos[g.slot]) return;
      const s = tpl.slots[g.slot], k = scaleCss();
      const a = -(s.rot || 0) * Math.PI / 180;
      const lx = (dx * Math.cos(a) - dy * Math.sin(a)) * k, ly = (dx * Math.sin(a) + dy * Math.cos(a)) * k;
      offs()[g.slot] = clampOffset(s, photos[g.slot], { x: g.o0.x + lx / s.w, y: g.o0.y + ly / s.h, s: g.o0.s });
      schedule();
    } else if (g.type === 'pinch') {
      const [a, b] = [...ptrs.values()];
      const s = tpl.slots[g.slot];
      const sc = Math.max(1, Math.min(4, g.s0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
      const r = sc / g.s0;
      const mid = toTpl((a.x + b.x) / 2, (a.y + b.y) / 2);
      const m = toSlotLocal(s, mid.x, mid.y);
      // giữ điểm ảnh dưới tâm 2 ngón cố định (phóng tại chỗ chụm)
      const pcx = m.x + (g.pc0.x - g.m0.x) * r, pcy = m.y + (g.pc0.y - g.m0.y) * r;
      const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
      offs()[g.slot] = clampOffset(s, photos[g.slot], { x: (pcx - cx) / s.w, y: (pcy - cy) / s.h, s: sc });
      schedule();
    }
  }
  function onUp(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (!g) return;
    if (g.type === 'one' && e.pointerId === g.id) {
      const tap = !g.moved && e.type === 'pointerup' && performance.now() - g.t < 600;
      const slot = g.slot;
      g = null;
      if (tap && slot >= 0) pick(slot);
    } else if (g.type === 'pinch' || g.type === 'none') {
      if (ptrs.size === 1) startOne([...ptrs.keys()][0], true);
      else if (!ptrs.size) g = null;
    }
  }
  cv.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);

  /* ----- đóng / xong ----- */
  function close() {
    if (closed) return;
    closed = true;
    ro.disconnect();
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
    if (raf) cancelAnimationFrame(raf);
    root.remove();
  }
  root.querySelector('[data-a=x]').addEventListener('click', close);
  root.querySelector('[data-a=ok]').addEventListener('click', async () => {
    if (tpl.slots.some((_, i) => !photos[i])) { toast('Hãy chọn đủ ảnh cho mẫu này.'); return; }
    busy('Đang tạo ảnh…');
    try {
      await new Promise((r) => setTimeout(r, 30));
      const out = document.createElement('canvas');
      out.width = tpl.W; out.height = tpl.H;
      drawTemplate(out.getContext('2d'), tpl.id, { photos: tpl.slots.map((_, i) => photos[i]), offsets: offs(), texts: txts(), placeholder: false, cache: false });
      close();
      onDone(out);
    } catch (e) { console.error(e); toast('Không tạo được ảnh.'); }
    finally { busy(null); }
  });

  renderChips(); renderList(); renderFields(); layout();
  return { close };
}
