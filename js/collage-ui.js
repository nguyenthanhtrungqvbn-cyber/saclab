// Màn hình "Ghép ảnh": chọn nhiều ảnh, chọn bố cục, tỉ lệ, nền, khoảng cách; Xong → chuyển sang trình chỉnh ảnh
import { LAYOUTS, LAYOUT_GROUPS, BACKGROUND_PATTERNS, layoutThumb, CollageEditor } from './collage.js';

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ASPECTS = [['1:1', 1], ['4:5', 4 / 5], ['3:4', 3 / 4], ['9:16', 9 / 16], ['2:3', 2 / 3], ['3:2', 3 / 2], ['16:9', 16 / 9]];
const COLORS = ['#ffffff', '#f4efe6', '#111111', '#2a2a2e', '#f6d6dc', '#ffe9b0', '#cfe6d4', '#cfe0f5', '#e3d4f5', '#b3121b', '#1d5236', '#f5b83d'];
const GRADS = [['#ffd1dc', '#c7e3ff'], ['#ffe29f', '#ffa99f'], ['#a1ffce', '#faffd1'], ['#c2e9fb', '#a1c4fd'], ['#2b1055', '#d53369'], ['#0f2027', '#2c5364']];

// loadFiles(FileList) -> Promise<canvas[]> ; onDone(canvas) ; toast(msg) ; busy(msg|null)
export function openCollage({ loadFiles, onDone, toast, busy, initial }) {
  const root = el(`<div id="collage">
    <header class="topbar"><button class="cl-btn" data-a="x">Huỷ</button><div class="brand">GHÉP ẢNH</div><button class="save" data-a="ok">Xong</button></header>
    <div class="cl-stage"></div>
    <div class="cl-panel">
      <div class="cl-body"></div>
      <div class="seg cl-tabs"></div>
    </div>
    <input type="file" accept="image/*" multiple hidden>
  </div>`);
  document.body.append(root);
  const stage = root.querySelector('.cl-stage'), body = root.querySelector('.cl-body'), tabsEl = root.querySelector('.cl-tabs');
  const input = root.querySelector('input');
  let photos = [], tab = 'layout', group = 'grid', pendingCell = -1;
  const layoutScroll = {};

  const ed = new CollageEditor(stage, {
    onChange: () => {},
    onPickCell: (i) => { pendingCell = i; pickPhotos(false); },
    onSelect: () => {},
  });
  ed.setAspect(1);
  if (initial && initial.length) { photos = initial.slice(0, 20); ed.setPhotos(photos); autoLayout(); }

  function pickPhotos(single) {
    input.multiple = !single;
    input.value = '';
    input.click();
  }
  input.addEventListener('change', async () => {
    const files = [...input.files];
    if (!files.length) return;
    busy('Đang mở ảnh…');
    try {
      const add = await loadFiles(files);
      const before = photos.length;
      photos = photos.concat(add).slice(0, 20);
      if (photos.length > before + add.length) toast('Tối đa 20 ảnh.');
      ed.setPhotos(photos);
      autoLayout();
      render();
    } catch (e) { console.error(e); toast('Không mở được một số ảnh.'); }
    finally { busy(null); pendingCell = -1; }
  });

  // Tự chọn bố cục lưới vừa số ảnh. Không bao giờ tự nhảy sang bố cục chủ đề (Tết, Noel);
  // nếu người dùng đã chọn bố cục đủ ô thì giữ nguyên.
  function autoLayout() {
    const n = Math.min(9, photos.length);
    const cur = ed.getLayout();
    if (cur && cur.n >= photos.length && (cur.group !== 'grid' || cur.n === n || n < 2)) return;
    if (n < 2) return;
    let l = null;
    for (let k = n; k <= 9 && !l; k++) l = LAYOUTS.find((x) => x.group === 'grid' && x.n === k);
    if (!l) return;
    group = l.group; ed.setLayout(l.id);
  }

  const TABS = [['layout', 'Bố cục'], ['aspect', 'Tỉ lệ'], ['bg', 'Nền'], ['edge', 'Viền']];
  function render() {
    tabsEl.textContent = '';
    for (const [k, name] of TABS) {
      const b = el(`<button class="${tab === k ? 'on' : ''}">${name}</button>`);
      b.addEventListener('click', () => { tab = k; render(); });
      tabsEl.append(b);
    }
    const old = body.querySelector('.cl-layouts');
    if (old) layoutScroll[group] = old.scrollLeft;
    body.textContent = '';
    const st = ed.getState();
    if (tab === 'layout') {
      const g = el('<div class="scroll"></div>');
      for (const gr of LAYOUT_GROUPS) {
        const b = el(`<button class="chip${group === gr.id ? ' on' : ''}">${esc(gr.name)}</button>`);
        b.addEventListener('click', () => { group = gr.id; render(); });
        g.append(b);
      }
      const add = el(`<button class="chip solid">＋ Ảnh (${photos.length})</button>`);
      add.addEventListener('click', () => pickPhotos(false));
      g.prepend(add);
      const list = el('<div class="scroll cl-layouts"></div>');
      for (const l of LAYOUTS.filter((x) => x.group === group)) {
        const b = el(`<button class="look${st.layout === l.id ? ' on' : ''}"></button>`);
        b.append(layoutThumb(l.id, 74), el(`<b>${esc(l.name)}</b>`), el(`<i>${l.n} ảnh</i>`));
        b.addEventListener('click', () => { ed.setLayout(l.id); render(); });
        list.append(b);
      }
      body.append(g, el('<div style="height:8px"></div>'), list);
      list.scrollLeft = layoutScroll[group] || 0;
    } else if (tab === 'aspect') {
      const r = el('<div class="scroll"></div>');
      for (const [name, v] of ASPECTS) {
        const b = el(`<button class="chip${Math.abs(st.aspect - v) < 0.001 ? ' on' : ''}">${name}</button>`);
        b.addEventListener('click', () => { ed.setAspect(v); render(); });
        r.append(b);
      }
      body.append(r, el('<div class="note">Bố cục lưới co giãn theo tỉ lệ; hình dạng và mẫu trang trí giữ nguyên tỉ lệ.</div>'));
    } else if (tab === 'bg') {
      const bg = st.background || {};
      const c = el('<div class="scroll"></div>');
      for (const col of COLORS) {
        const b = el(`<button class="sw${bg.type === 'color' && bg.color === col ? ' on' : ''}" style="background:${col}"></button>`);
        b.addEventListener('click', () => { ed.setBackground({ type: 'color', color: col }); render(); });
        c.append(b);
      }
      for (const gc of GRADS) {
        const on = bg.type === 'gradient' && bg.colors && bg.colors[0] === gc[0];
        const b = el(`<button class="sw${on ? ' on' : ''}" style="background:linear-gradient(135deg,${gc[0]},${gc[1]})"></button>`);
        b.addEventListener('click', () => { ed.setBackground({ type: 'gradient', colors: gc }); render(); });
        c.append(b);
      }
      const pt = el('<div class="scroll"></div>');
      for (const p of BACKGROUND_PATTERNS) {
        const b = el(`<button class="chip${bg.type === 'pattern' && bg.id === p.id ? ' on' : ''}">${esc(p.name)}</button>`);
        b.addEventListener('click', () => { ed.setBackground({ type: 'pattern', id: p.id, color: p.color, color2: p.color2 }); render(); });
        pt.append(b);
      }
      body.append(c, el('<div style="height:10px"></div>'), pt);
    } else {
      body.append(rangeRow('Khoảng cách', st.spacing, (v) => ed.setSpacing(v)));
      body.append(rangeRow('Bo góc', st.radius, (v) => ed.setRadius(v)));
      const cap = el(`<div class="row"><input class="field" placeholder="Chữ ghi trên polaroid / dải ảnh" maxlength="60" value="${esc(st.caption || '')}"></div>`);
      cap.querySelector('input').addEventListener('input', (e) => ed.setCaption(e.target.value));
      body.append(el('<div style="height:6px"></div>'), cap);
    }
    if (!photos.length) body.append(el('<div class="note">Bấm “＋ Ảnh” để chọn nhiều ảnh, hoặc chạm vào ô trống.</div>'));
    else if (tab === 'layout') body.append(el('<div class="note">Kéo để dời ảnh trong ô, chụm 2 ngón để phóng to, nhấn giữ rồi kéo sang ô khác để đổi chỗ.</div>'));
  }
  function rangeRow(label, v, set) {
    const n = el(`<div class="sl"><label>${label}</label><input type="range" min="0" max="100" value="${Math.round(v * 100)}"><output>${Math.round(v * 100)}</output></div>`);
    const inp = n.querySelector('input'), out = n.querySelector('output');
    inp.addEventListener('input', () => { out.textContent = inp.value; set(+inp.value / 100); });
    return n;
  }

  function close() { ed.destroy(); root.remove(); photos = []; }
  root.querySelector('[data-a=x]').addEventListener('click', close);
  root.querySelector('[data-a=ok]').addEventListener('click', async () => {
    if (!photos.length) { toast('Chưa có ảnh nào. Bấm “＋ Ảnh” để chọn.'); return; }
    busy('Đang ghép ảnh…');
    try {
      await new Promise((r) => setTimeout(r, 30));
      const out = await ed.render(3000);
      close();
      onDone(out);
    } catch (e) { console.error(e); toast('Không ghép được ảnh.'); }
    finally { busy(null); }
  });

  render();
  pickPhotos(false);
  return { close };
}
