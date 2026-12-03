// Excello arayüz yardımcıları: ikonlar, diyaloglar, açılır menüler, bildirimler
(function (G) {
'use strict';
const P = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  pin: '<path d="M12 17v5M8 3h8l-1 7 3 4H6l3-4-1-7z"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 12v6M9 15h6"/>',
  bold: '<path d="M7 4h6.5a4 4 0 0 1 0 8H7zM7 12h7.5a4 4 0 0 1 0 8H7z"/>',
  italic: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4M4 20h16"/>',
  strike: '<path d="M16 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H7M4 12h16"/>',
  alignL: '<path d="M3 6h18M3 12h12M3 18h15"/>', alignC: '<path d="M3 6h18M6 12h12M4 18h16"/>', alignR: '<path d="M3 6h18M9 12h12M6 18h15"/>',
  vTop: '<path d="M4 4h16M12 8v12M8 12l4-4 4 4"/>', vMid: '<path d="M4 12h16M12 3v5M12 16v5M9 6l3 2 3-2M9 18l3-2 3 2"/>', vBot: '<path d="M4 20h16M12 4v12M8 12l4 4 4-4"/>',
  wrap: '<path d="M3 6h18M3 12h15a3 3 0 1 1 0 6h-4M16 16l-2 2 2 2M3 18h7"/>',
  merge: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 12h8M13 9l3 3-3 3M11 9l-3 3 3 3"/>',
  fill: '<path d="m19 11-8-8-8.5 8.5a2 2 0 0 0 0 2.8l5.7 5.7a2 2 0 0 0 2.8 0z"/><path d="M5 2l5 5M2.5 13H19"/><path d="M22 20a2 2 0 1 1-4 0c0-1.6 2-3 2-4.5 0 1.5 2 2.9 2 4.5z"/>',
  color: '<path d="M7 16 12 4l5 12M9 12h6"/>',
  border: '<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M3 12h18M12 3v18" stroke-dasharray="2 2"/>',
  sigma: '<path d="M18 7V4H6l6 8-6 8h12v-3"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 16v-4M12 16V8M17 16v-7"/>',
  pie: '<path d="M21.2 15.9A10 10 0 1 1 8 2.8"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
  line: '<path d="M3 3v18h18"/><path d="m7 15 4-5 4 3 5-7"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>',
  sortA: '<path d="m3 8 4-4 4 4M7 4v16M11 12h4M11 16h7M11 20h10"/>',
  sortD: '<path d="m3 16 4 4 4-4M7 20V4M11 4h10M11 8h7M11 12h4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  rowAdd: '<rect x="3" y="4" width="18" height="6" rx="1"/><path d="M12 14v6M9 17h6"/>',
  colAdd: '<rect x="4" y="3" width="6" height="18" rx="1"/><path d="M14 12h6M17 9v6"/>',
  rowDel: '<rect x="3" y="4" width="18" height="6" rx="1"/><path d="M9 17h6"/>',
  colDel: '<rect x="4" y="3" width="6" height="18" rx="1"/><path d="M14 12h6"/>',
  freeze: '<path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M8 11h6"/>',
  rules: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 1 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 10c0-4.4-4.5-8-10-8z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
  paste: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  eraser: '<path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4l10-10a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L11 21M22 21H7M5 11l9 9"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>', check: '<path d="M20 6 9 17l-5-5"/>',
  down: '<path d="m6 9 6 6 6-6"/>', up: '<path d="m6 15 6-6 6 6"/>', left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>',
  wand: '<path d="m21.6 2.4-1.4-1.4M3 21l12-12M14 4V2M14 12v-2M8 6H6M20 6h-2M17.4 8.6 19 10.2M10.6 3.4 9 1.8M17.4 3.4 19 1.8"/><path d="m15 9-2-2"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>',
  print: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  pointer: '<path d="m4 4 7 17 2.5-7.5L21 11z"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  fillDown: '<path d="M12 3v14M6 11l6 6 6-6M5 21h14"/>',
  dots: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
  fit: '<path d="M21 3 14 10M3 21l7-7M14 3h7v7M10 21H3v-7"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M9.9 4.2A10 10 0 0 1 12 4c7 0 10 8 10 8a13 13 0 0 1-1.7 2.7M6.6 6.6A13.5 13.5 0 0 0 2 12s3 8 10 8a9.7 9.7 0 0 0 5.4-1.6M2 2l20 20M14.1 14.1a3 3 0 1 1-4.2-4.2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6v.5M12 17h.01"/>',
  calc: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h4"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><path d="M7.5 7.5h.01"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
};
function icon(n, cls) { return `<svg class="i ${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`; }

const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k]; if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Bildirim ----------
let toastT;
// toast(msg, kind?, opts?) · opts: { action: { text, onClick }, ms } — eylem düğmeli bildirim (düğmeye basınca kapanır;
// fare üstündeyken kapanmaz). Eski çağrılar (msg, kind) aynen çalışır; ikinci değişken nesne ise opts sayılır.
function toast(msg, kind, opts) {
  if (kind && typeof kind === 'object') { opts = kind; kind = opts.kind; }
  opts = opts || {};
  let t = $('#toast'); if (!t) { t = h('div', { id: 'toast' }); document.body.append(t); }
  t.className = 'show ' + (kind || ''); t.textContent = msg;
  t.onmouseenter = t.onmouseleave = null; t.style.pointerEvents = '';
  const hide = () => { clearTimeout(toastT); t.className = ''; t.style.pointerEvents = ''; };
  const ms = opts.ms || (opts.action ? 9000 : 2600);
  if (opts.action) {
    const a = opts.action;
    t.classList.add('has-act'); t.style.pointerEvents = 'auto';
    t.append(h('button', { type: 'button', class: 'toast-act', text: a.text, style: { marginLeft: '12px', padding: '5px 12px', border: '0', borderRadius: '8px', font: 'inherit', fontWeight: '650', cursor: 'pointer', background: 'var(--accent, #2563eb)', color: '#fff' },
      onclick: e => { e.stopPropagation(); hide(); a.onClick && a.onClick(); } }));
    t.onmouseenter = () => clearTimeout(toastT);
    t.onmouseleave = () => { clearTimeout(toastT); toastT = setTimeout(hide, 2500); };
  }
  clearTimeout(toastT); toastT = setTimeout(hide, ms);
}

// ---------- Diyalog ----------
const stack = [];
function dialog(opts) {
  // opts: {title, body(el|html), buttons:[{text, kind, value, onClick}], wide, onClose, cls}
  const back = h('div', { class: 'dlg-back' });
  const box = h('div', { class: 'dlg ' + (opts.wide ? 'wide ' : '') + (opts.cls || ''), role: 'dialog' });
  const head = h('div', { class: 'dlg-head' }, h('div', { class: 'dlg-title', html: opts.title || '' }), h('button', { class: 'ic ghost', 'aria-label': 'Kapat', html: icon('x'), onclick: () => close(null) }));
  const body = h('div', { class: 'dlg-body' });
  if (typeof opts.body === 'string') body.innerHTML = opts.body; else if (opts.body) body.append(opts.body);
  box.append(head, body);
  let foot = null;
  if (opts.buttons && opts.buttons.length) {
    foot = h('div', { class: 'dlg-foot' });
    // onClick sürerken (ön izleme penceresi açıkken) aynı düğmeye ikinci basış / ikinci Enter yok sayılır:
    // yoksa çift tık ya da hızlı çift Enter iki ön izleme açıp işi iki kez yapıyordu
    let busy = 0;
    for (const b of opts.buttons) foot.append(h('button', { class: 'btn ' + (b.kind || ''), text: b.text, onclick: async () => { if (b.onClick) { if (busy) return; busy = 1; let r; try { r = await b.onClick(api); } finally { busy = 0; } if (r === false) return; } if (b.value !== undefined) close(b.value); } }));
    box.append(foot);
  }
  back.append(box); document.body.append(back);
  requestAnimationFrame(() => back.classList.add('show'));
  // açılır açılmaz gelen tık (önceki penceredeki düğmeye çift tıkın ikincisi) perdeye düşüp pencereyi kapatmasın
  const born = Date.now();
  back.addEventListener('mousedown', e => { if (e.target === back && Date.now() - born > 400) close(null); });
  let resolve; const p = new Promise(r => resolve = r);
  function close(v) { if (!back.isConnected) return; back.classList.remove('show'); setTimeout(() => back.remove(), 160); stack.splice(stack.indexOf(api), 1); if (opts.onClose) opts.onClose(v); resolve(v); }
  const api = { el: box, body, back, foot, close, promise: p, hide(b) { back.classList.toggle('hidden', b); } };
  stack.push(api);
  return api;
}
function topDialog() { return stack[stack.length - 1]; }
function alert(msg, title) { return dialog({ title: title || 'Bilgi', body: h('p', { text: msg }), buttons: [{ text: 'Tamam', kind: 'primary', value: true }] }).promise; }
function confirm(msg, title, okText) { return dialog({ title: title || 'Onay', body: h('p', { text: msg }), buttons: [{ text: 'Vazgeç', value: false }, { text: okText || 'Tamam', kind: 'primary', value: true }] }).promise.then(v => !!v); }
function prompt(title, value, label) {
  const inp = h('input', { class: 'inp', value: value || '' });
  const d = dialog({ title, body: h('div', null, label ? h('label', { class: 'lbl', text: label }) : null, inp), buttons: [{ text: 'Vazgeç', value: null }, { text: 'Tamam', kind: 'primary', onClick: () => { d.close(inp.value); return false; } }] });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') d.close(inp.value); });
  setTimeout(() => { if (document.activeElement !== inp) { inp.focus(); inp.select(); } }, 50);   // kullanıcı bu arada yazmaya başladıysa (klasik: tuş kutuya yönlendirilir) yazdığını seçip ezme
  return d.promise;
}

// ---------- Öneri listesi konumu ----------
// Kayan öneri listesi (komut / def / formül tamamlama) çapanın (girdi ya da imleç satırı) altına ya da üstüne konur; açık blok
// şeridini (.xb-root.xb-float.xb-show) HİÇ örtmez: şerit alttaysa liste yukarı açılır, üstteyse aşağı; sığmazsa yüksekliği kısılır
// (liste kendi içinde kayar). İki yanda da 72 pikselden az yer kalırsa (çok alçak pencere) eski kurala döner.
// a: { left, top, bottom } (ekran pikseli) · o: { maxH, need (aşağı açmak için gereken yükseklik), gap }
function floatPlace(box, a, o) {
  o = o || {};
  const vw = innerWidth, vh = innerHeight, gap = o.gap == null ? 4 : o.gap, M = 6, maxH = o.maxH || 300;
  const w = Math.min(box.offsetWidth || 280, vw - 2 * M);
  const left = Math.max(M, Math.min(a.left, vw - w - M));
  let loA = M, hiB = vh - M;
  const top = a.top - gap, bot = a.bottom + gap;
  document.querySelectorAll('.xb-root.xb-float.xb-show').forEach(el => {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.left >= left + w || r.right <= left) return;
    if (r.top >= a.bottom - 2) hiB = Math.min(hiB, r.top - gap);          // şerit altta
    else if (r.bottom <= a.top + 2) loA = Math.max(loA, r.bottom + gap);  // şerit üstte
  });
  let down = hiB - bot, up = top - loA;
  if (Math.max(down, up) < 72) { down = vh - M - bot; up = top - M; loA = M; }
  const need = Math.min(maxH, o.need || box.scrollHeight || maxH);
  // 29.11.2026 isteği: liste HER ZAMAN yukarı açılır (tabloyu örtmesin); yukarıda 96 pikselden az yer varsa ve aşağısı daha genişse aşağı
  // hücre içi düzenleyicide (o.below) liste AŞAĞI açılır (Excel gibi): üstte okunan hücreleri ve başlığı örtmez; aşağıda yer yoksa yukarı
  const goUp = o.below ? !(down >= Math.min(need, 96) || down >= up) : (up >= Math.min(need, 96) || up >= down);
  box.style.maxHeight = Math.max(40, Math.min(maxH, goUp ? up : down)) + 'px';
  box.style.maxWidth = (vw - 2 * M) + 'px';
  // yükseklik kısılınca kaydırma çubuğu genişliği değiştirebilir: son ölçüyle sağ kenardan taşmasın (390 px)
  const bw = box.offsetWidth || w;
  box.style.left = Math.max(M, Math.min(left, vw - bw - M)) + 'px';
  if (goUp) { box.style.top = 'auto'; box.style.bottom = (vh - top) + 'px'; } else { box.style.bottom = 'auto'; box.style.top = bot + 'px'; }
  box.classList.toggle('up', goUp);
  return goUp;
}

// ---------- Açılır menü ----------
let openPop = null;
function closePop() { if (openPop) { openPop.remove(); openPop = null; } }
function popover(anchor, content, opts) {
  closePop();
  const pop = h('div', { class: 'pop ' + ((opts && opts.cls) || '') });
  if (typeof content === 'string') pop.innerHTML = content; else pop.append(content);
  document.body.append(pop); openPop = pop;
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
  const pw = pop.offsetWidth, ph = pop.offsetHeight, vw = innerWidth, vh = innerHeight;
  let x = r.left, y = r.bottom + 6;
  if (x + pw > vw - 8) x = Math.max(8, vw - pw - 8);
  if (y + ph > vh - 8) y = Math.max(8, r.top - ph - 6);
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  // Esc açılır menüyü kapatır (alttaki pencereyi / seçimi değil); menü kapanınca dinleyici kalkar
  const onEsc = e => { if (!pop.isConnected || openPop !== pop) { document.removeEventListener('keydown', onEsc, true); return; } if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); document.removeEventListener('keydown', onEsc, true); closePop(); } };
  document.addEventListener('keydown', onEsc, true);
  function outside(e) { if (!pop.contains(e.target)) { document.removeEventListener('pointerdown', outside, true); if (openPop === pop) closePop(); } }
  return pop;
}
function menu(anchor, items) {
  // items: [{text, icon, onClick, kbd, sep, danger, disabled}]
  const m = h('div', { class: 'menu' });
  for (const it of items) {
    if (it.sep) { m.append(h('div', { class: 'sep' })); continue; }
    if (it.head) { m.append(h('div', { class: 'mhead', text: it.head })); continue; }
    m.append(h('button', { class: 'mi' + (it.danger ? ' danger' : '') + (it.on ? ' on' : ''), disabled: it.disabled, onclick: () => { closePop(); it.onClick && it.onClick(); } },
      h('span', { class: 'mi-ic', html: it.icon ? icon(it.icon) : (it.swatch ? `<i class="sw" style="background:${it.swatch}"></i>` : '') }), h('span', { class: 'mi-t', text: it.text }), it.kbd ? h('span', { class: 'kbd', text: it.kbd }) : null));
  }
  return popover(anchor, m);
}

// ---------- Otomatik süzgeç kutusu (Excel AutoFilter, Ctrl+Shift+L → ▾) ----------
// İki görünüm de kullanır (modern: başlıktaki ▾ düğmesi, klasik: tuvaldeki ▾). Sütunun ALTINA hizalı açılır; sağa / aşağı sığmazsa
// sola / yukarı kayar; dar ekranda (≤ 480 px) alttan açılan tam genişlik sayfa olur. İçerik: eylemler (sırala, süzgeci kaldır,
// koşulla süz, yeniden uygula) · renge göre süz (sütunda birden çok renk varsa) · arama (Türkçe harf duyarsız) · üç durumlu
// "(Tümünü seç)" · değer listesi (adetli, "(Boş)" en sonda; tarih sütununda yıl › ay › gün ağacı) · arama varken "Geçerli seçimi
// süzgece ekle" · Tamam / Vazgeç. Tuşlar: Enter = Tamam, Esc = kapat, ↑ ↓ gez, → aç, ← kapat, Boşluk işaretle; dışarı tık kapatır.
// anchor: öğe | {left, top, bottom, right} | bunları veren işlev (kaydırınca yeniden konumlanır; çapa ekrandan çıkarsa kutu kapanır).
// o: { key (aynı kutuya ikinci basış kapatır), title, items: [{ k, t?, n, v?, d? (tarih seri no → ağaç) }], sel: Set | null (null = hepsi),
//      dateTree (true: d'si geçerli öğeler yıl › ay › gün ağacında), actions: [{ text, icon, onClick, disabled, on }],
//      colors: { fill: [{ val, n }], font: [{ val, n }], cur: { kind, val } | null } (val null = dolgu yok / otomatik), onColor(kind, val | undefined),
//      onApply(vals | null, info)  (null = hepsi işaretli → süzgeç yok; info.label: tarih seçiminin kısa adı, ör. "Kasım 2026"), onClose }
const AF_LIMIT = 500;
const AF_MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
let afOpen = null, afGone = null;   // afGone: dışarı tıkla az önce kapanan kutu (aynı ▾'ye basış yeniden açmasın, kapatsın)
function closeAutoFilter() { if (afOpen) afOpen.close(); }
// değer listesi sırası (Excel): sayılar / tarihler (sayı sırası) · metin (Türkçe abc) · DOĞRU/YANLIŞ · hatalar · (Boş)
function afSort(items) {
  const rank = it => it.k === '' ? 4 : typeof it.v === 'number' ? 0 : typeof it.v === 'boolean' ? 2 : it.v && typeof it.v === 'object' ? 3 : 1;
  return items.sort((a, b) => { const ra = rank(a), rb = rank(b); if (ra !== rb) return ra - rb; if (ra === 0) return a.v - b.v || a.k.localeCompare(b.k, 'tr'); return a.k.localeCompare(b.k, 'tr', { numeric: true }); });
}
// tarih seri no → yıl / ay / gün (formül motoruyla aynı hesap: 25569 = 1.1.1970); 1'den küçük (yalnız saat, 1900 öncesi) ve 31.12.9999
// sonrası tarih sayılmaz → düz listede kalır. Saatli değer güne toplanır.
function afYMD(s) {
  if (typeof s !== 'number' || !isFinite(s) || s < 1 || s >= 2958466) return null;
  const d = new Date(Math.round((Math.floor(s) - 25569) * 864e5));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}
const p2 = n => (n < 10 ? '0' : '') + n;
function autoFilter(anchor, o) {
  if (afOpen && o.key != null && afOpen.key === o.key) { afOpen.close(); return null; }
  // dışarı tıkla az önce kapanan kutunun kendi ▾'sine basıldıysa (klasik tuval: tık çapanın içinde) yeniden açma: ikinci basış kapatır
  if (afGone && o.key != null && afGone.key === o.key && Date.now() - afGone.t < 450) {
    const a0 = typeof anchor === 'function' ? anchor() : anchor, r0 = a0 && (a0.getBoundingClientRect ? a0.getBoundingClientRect() : a0);
    const g = afGone; afGone = null;
    if (r0 && g.x >= r0.left && g.x <= (r0.right != null ? r0.right : r0.left + 1e4) && g.y >= r0.top && g.y <= r0.bottom) return null;
  }
  closeAutoFilter(); closePop();
  const lcT = s => String(s).toLocaleLowerCase('tr-TR');
  const items = o.items.map(it => Object.assign({}, it, { t: it.t != null ? it.t : it.k === '' ? '(Boş)' : String(it.k) }));
  items.forEach(it => { it.lt = lcT(it.t); });
  const keys = items.map(it => it.k);
  const base = new Set(o.sel ? keys.filter(k => o.sel.has(k)) : keys);
  const base0 = new Set(base);
  // --- tarih ağacı: yıl (yeni üstte) › ay (Ocak…Aralık) › gün; ağaçta olmayanlar (metin, hata, yalnız saat, (Boş)) altta düz liste
  const nodes = new Map(); let years = [], plain = items;
  if (o.dateTree) {
    const ym = new Map(), dated = new Set();
    for (const it of items) {
      const t = it.k === '' ? null : afYMD(it.d); if (!t) continue; dated.add(it);
      let Y = ym.get(t.y); if (!Y) ym.set(t.y, Y = { id: 'y' + t.y, lv: 0, label: String(t.y), s: String(t.y), keys: [], n: 0, km: new Map(), y: t.y });
      let Mo = Y.km.get(t.m); if (!Mo) Y.km.set(t.m, Mo = { id: Y.id + 'm' + t.m, pid: Y.id, lv: 1, label: AF_MONTHS[t.m - 1], s: lcT(AF_MONTHS[t.m - 1]), keys: [], n: 0, km: new Map(), y: t.y, m: t.m });
      let D = Mo.km.get(t.d); if (!D) Mo.km.set(t.d, D = { id: Mo.id + 'd' + t.d, pid: Mo.id, lv: 2, label: String(t.d), s: p2(t.d) + '.' + p2(t.m) + '.' + t.y, keys: [], n: 0, first: it.t });
      for (const x of [Y, Mo, D]) { x.keys.push(it.k); x.n += it.n || 0; }
      D.s += ' ' + it.lt;
    }
    if (dated.size) {
      years = [...ym.values()].sort((a, b) => b.y - a.y);
      for (const Y of years) {
        Y.kids = [...Y.km.keys()].sort((a, b) => a - b).map(m => Y.km.get(m)); nodes.set(Y.id, Y);
        for (const Mo of Y.kids) { Mo.kids = [...Mo.km.keys()].sort((a, b) => a - b).map(d => Mo.km.get(d)); nodes.set(Mo.id, Mo); for (const D of Mo.kids) nodes.set(D.id, D); }
      }
      plain = items.filter(it => !dated.has(it));
    }
  }
  const datedKeys = new Set(); years.forEach(Y => Y.keys.forEach(k => datedKeys.add(k)));
  let q = '', sres = new Set(), addSel = false, mkeys = keys;
  const expN = new Set(); let expQ = new Set();
  const exp = () => q ? expQ : expN;
  const sheet = innerWidth <= 480;
  const prevFocus = document.activeElement;
  const box = h('div', { class: 'af' + (sheet ? ' af-sheet' : ''), role: 'dialog', 'aria-label': (o.title || 'Süzgeç') + ' süzgeci', tabindex: '-1' });
  const scrim = sheet ? h('div', { class: 'af-scrim' }) : null;
  const head = h('div', { class: 'af-head' }, h('span', { class: 'af-ic', html: icon('filter') }), h('b', { class: 'af-title', text: o.title || '', title: o.title || '' }),
    sheet ? h('button', { type: 'button', class: 'af-x', 'aria-label': 'Kapat', html: icon('x'), onclick: () => close() }) : null);
  const acts = h('div', { class: 'af-acts' });
  for (const a of o.actions || []) acts.append(h('button', { type: 'button', class: 'af-act' + (a.on ? ' on' : ''), disabled: a.disabled, onclick: () => { close(); a.onClick && a.onClick(); } },
    h('span', { class: 'af-aic', html: a.icon ? icon(a.icon) : '' }), h('span', { text: a.text })));
  // --- renge göre süz: yalnız sütunda birden çok renk geçen tür (dolgu / yazı) gösterilir; seçili renge yeniden basmak kaldırır
  let colorsEl = null;
  if (o.colors) {
    const cur0 = o.colors.cur;
    const rowOf = (kind, lst, title) => {
      if (!lst || lst.length < 2) return null;
      return h('div', { class: 'af-crow' }, h('span', { class: 'af-clab', text: title }), h('div', { class: 'af-sws' }, ...lst.map(x => {
        const on = !!(cur0 && cur0.kind === kind && (cur0.val || null) === (x.val || null));
        const nm = x.val ? x.val : kind === 'fill' ? 'Dolgu yok' : 'Otomatik';
        return h('button', { type: 'button', class: 'af-sw' + (on ? ' on' : '') + (x.val ? '' : ' none'), 'data-kind': kind, 'data-val': x.val || '', 'aria-pressed': on ? 'true' : 'false',
          title: (kind === 'fill' ? 'Hücre rengi: ' : 'Yazı rengi: ') + nm + ' · ' + x.n + ' hücre' + (on ? ' (seçili: yeniden basınca kalkar)' : ''), 'aria-label': (kind === 'fill' ? 'Hücre rengi ' : 'Yazı rengi ') + nm + ', ' + x.n + ' hücre',
          onclick: () => { close(); o.onColor && o.onColor(kind, on ? undefined : (x.val || null)); } },
          kind === 'fill' ? h('i', { class: 'af-chip', style: x.val ? { background: x.val } : null }) : h('i', { class: 'af-chip af-font', text: 'A', style: x.val ? { color: x.val } : null }),
          h('small', { text: String(x.n) }));
      })));
    };
    const rf = rowOf('fill', o.colors.fill, 'Hücre rengi'), rt = rowOf('font', o.colors.font, 'Yazı rengi');
    if (rf || rt) colorsEl = h('div', { class: 'af-colors' }, h('div', { class: 'af-csub', text: 'Renge göre süz' }), rf, rt);
  }
  const qi = h('input', { class: 'af-q', type: 'search', placeholder: years.length ? 'Ara (ör. 2026, kasım, 28.11)' : 'Ara', 'aria-label': 'Değerlerde ara', autocomplete: 'off', spellcheck: 'false' });
  const search = h('label', { class: 'af-search' }, h('span', { html: icon('search') }), qi);
  const allCb = h('input', { type: 'checkbox' }); const allTx = h('span', { class: 'af-t' });
  const allRow = h('label', { class: 'af-row af-all' }, allCb, allTx);
  const addCb = h('input', { type: 'checkbox' });
  const addRow = h('label', { class: 'af-row af-add', title: 'İşaretlerseniz arama sonuçları var olan süzgece eklenir (önceki seçim korunur)' }, addCb, h('span', { class: 'af-t', text: 'Geçerli seçimi süzgece ekle' }));
  const rowsEl = h('div', { class: 'af-rows' + (years.length ? ' af-tree' : '') });
  const note = h('div', { class: 'af-note' });
  const list = h('div', { class: 'af-list', role: years.length ? 'tree' : 'group', 'aria-label': 'Değerler' }, allRow, addRow, rowsEl, note);
  const okB = h('button', { type: 'button', class: 'btn primary af-ok', text: 'Tamam', onclick: () => apply() });
  const foot = h('div', { class: 'af-foot' }, h('button', { type: 'button', class: 'btn af-cancel', text: 'Vazgeç', onclick: () => close() }), okB);
  box.append(head, acts, ...(colorsEl ? [colorsEl] : []), search, list, foot);
  const cur = () => q ? sres : base;
  const result = () => { if (!q) return base; if (!addSel) return sres; const u = new Set(base); sres.forEach(k => u.add(k)); return u; };
  let shown = [];   // çizilen satırlar: { cb, ks } (ks: satırın kapsadığı değerler; düğümde altındakilerin hepsi)
  const stOf = ks => { const c = cur(); let on = 0; for (const k of ks) if (c.has(k)) on++; return on; };
  const refresh = () => {
    for (const x of shown) { const on = stOf(x.ks); x.cb.checked = on > 0 && on === x.ks.length; x.cb.indeterminate = on > 0 && on < x.ks.length; }
    const on = stOf(mkeys);
    allCb.checked = mkeys.length > 0 && on === mkeys.length; allCb.indeterminate = on > 0 && on < mkeys.length;
    allCb.disabled = !mkeys.length;
    okB.disabled = result().size === 0;
  };
  // aramada ağaç: yıl eşleşirse yılın hepsi (kapalı), ay eşleşirse ayın hepsi (yıl açık), gün eşleşirse gün (yıl + ay açık)
  const searchTree = ql => {
    const auto = new Set(), hit = new Set();
    for (const Y of years) {
      Y.qk = []; for (const Mo of Y.kids) { Mo.qk = []; for (const D of Mo.kids) D.qk = []; }
      if (Y.s.includes(ql)) { Y.qk = Y.keys; Y.kids.forEach(Mo => { Mo.qk = Mo.keys; Mo.kids.forEach(D => { D.qk = D.keys; }); }); }
      else for (const Mo of Y.kids) {
        if (Mo.s.includes(ql)) { Mo.qk = Mo.keys; Mo.kids.forEach(D => { D.qk = D.keys; }); auto.add(Y.id); }
        else for (const D of Mo.kids) if (D.s.includes(ql)) { D.qk = D.keys; Mo.qk = Mo.qk.concat(D.keys); auto.add(Y.id); auto.add(Mo.id); }
        if (Mo.qk.length) Y.qk = Y.qk.concat(Mo.qk);
      }
      Y.qk.forEach(k => hit.add(k));
    }
    return { auto, hit };
  };
  const draw = focusId => {
    const ql = q ? lcT(q) : '';
    const plainM = q ? plain.filter(it => it.lt.includes(ql)) : plain;
    const tm = q && years.length ? searchTree(ql) : null;
    mkeys = q ? [...(tm ? tm.hit : []), ...plainM.map(it => it.k)] : keys;
    allTx.textContent = q ? '(Arama sonuçlarının tümünü seç)' : '(Tümünü seç)';
    addRow.style.display = q ? '' : 'none';
    const out = [];
    const walk = N => { const ks = q ? N.qk : N.keys; if (!ks || !ks.length) return; out.push({ N, ks }); if (N.kids && exp().has(N.id)) for (const K of N.kids) walk(K); };
    years.forEach(walk);
    plainM.forEach(it => out.push({ it, ks: [it.k] }));
    const frag = document.createDocumentFragment(); shown = [];
    for (const x of out.slice(0, AF_LIMIT)) {
      const cb = h('input', { type: 'checkbox' });
      const ks = x.ks;
      cb.addEventListener('change', () => { const s = cur(); const add = cb.checked; for (const k of ks) { if (add) s.add(k); else s.delete(k); } refresh(); });
      if (x.N) {
        const N = x.N, open = exp().has(N.id), n = ks.length === N.keys.length ? N.n : null;
        const tw = N.kids ? h('button', { type: 'button', class: 'af-tw' + (open ? ' open' : ''), tabindex: '-1', 'aria-label': (open ? 'Kapat: ' : 'Aç: ') + N.label, html: icon(open ? 'down' : 'right'), onclick: e => { e.preventDefault(); toggle(N.id); } }) : h('span', { class: 'af-tw sp' });
        frag.append(h('div', { class: 'af-row af-node lv' + N.lv, 'data-id': N.id, role: 'treeitem', 'aria-level': N.lv + 1, 'aria-expanded': N.kids ? String(open) : null, style: { paddingLeft: (N.lv * 20) + 'px' } },
          tw, h('label', { class: 'af-lab', title: N.lv === 2 ? N.first : N.label + (N.lv === 1 ? ' ' + N.y : '') }, cb, h('span', { class: 'af-t', text: N.label }), h('small', { class: 'af-n', text: n == null ? '' : String(n) }))));
      } else {
        const it = x.it;
        frag.append(h('label', { class: 'af-row' + (it.k === '' ? ' af-blank' : '') + (years.length ? ' af-plain' : ''), title: it.t }, cb, h('span', { class: 'af-t', text: it.t }), h('small', { class: 'af-n', text: String(it.n) })));
      }
      shown.push({ cb, ks });
    }
    rowsEl.innerHTML = ''; rowsEl.append(frag);
    const more = out.length - AF_LIMIT;
    note.textContent = !items.length ? 'Bu sütunda değer yok' : !out.length ? 'Eşleşen değer yok' : more > 0 ? more + ' değer daha: aramayı daraltın' : '';
    note.style.display = note.textContent ? '' : 'none';
    refresh();
    if (focusId) { const f = rowsEl.querySelector('[data-id="' + focusId + '"] input'); if (f) { f.focus(); f.closest('.af-row').scrollIntoView({ block: 'nearest' }); } }
  };
  const toggle = (id, want) => { const E = exp(); const open = E.has(id); if (want === open) return false; if (open) E.delete(id); else E.add(id); draw(id); return true; };
  allCb.addEventListener('change', () => { const s = cur(); for (const k of mkeys) { if (allCb.checked) s.add(k); else s.delete(k); } refresh(); });
  addCb.addEventListener('change', () => { addSel = addCb.checked; refresh(); });
  qi.addEventListener('input', () => {
    q = qi.value.trim(); sres = new Set();
    if (q) { const ql = lcT(q); if (years.length) { const tm = searchTree(ql); tm.hit.forEach(k => sres.add(k)); expQ = tm.auto; } for (const it of plain) if (it.lt.includes(ql)) sres.add(it.k); }
    list.scrollTop = 0; draw();
  });
  // tarih seçiminin kısa adı (yonga için): bütün yıllar → "2025, 2026" · tek ay → "Kasım 2026" · birkaç tam ay → "3 ay" · tek gün → o tarih · "12 gün"
  const dateLabel = r => {
    if (!years.length || ![...r].every(k => datedKeys.has(k))) return null;
    const full = N => N.keys.every(k => r.has(k)), any = N => N.keys.some(k => r.has(k));
    const fy = years.filter(full);
    if (fy.length && fy.length <= 3 && fy.reduce((a, Y) => a + Y.keys.length, 0) === r.size) return fy.map(Y => Y.label).sort().join(', ');
    const months = []; years.forEach(Y => Y.kids.forEach(Mo => { if (any(Mo)) months.push(Mo); }));
    if (months.every(full) && months.reduce((a, Mo) => a + Mo.keys.length, 0) === r.size) return months.length === 1 ? months[0].label + ' ' + months[0].y : months.length + ' ay';
    const days = []; months.forEach(Mo => Mo.kids.forEach(D => { if (any(D)) days.push(D); }));
    return days.length === 1 ? days[0].first : days.length + ' gün';
  };
  function apply() {
    const r = result(); if (!r.size) return;
    const same = !q && r.size === base0.size && [...r].every(k => base0.has(k));
    close();
    if (same) return;   // değişiklik yok: var olan süzgece (koşullu olabilir) dokunma
    const all = r.size === keys.length;
    o.onApply && o.onApply(all ? null : keys.filter(k => r.has(k)), { label: all ? null : dateLabel(r) });
  }
  // --- tuşlar: kutunun içindeki her tuş burada kalır (tablo / sayfa kısayolları çalışmasın)
  box.addEventListener('keydown', e => {
    e.stopPropagation(); if (e.isComposing) return;
    const t = e.target;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Enter') { if (t.tagName === 'BUTTON') return; e.preventDefault(); apply(); return; }
    const row = t.closest && t.closest('.af-node'), N = row ? nodes.get(row.dataset.id) : null;
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && N && t.type === 'checkbox') {
      e.preventDefault();
      if (e.key === 'ArrowRight') { if (N.kids && !toggle(N.id, true)) { const f = row.nextElementSibling && row.nextElementSibling.querySelector('input'); f && f.focus(); } }
      else if (!(N.kids && toggle(N.id, false)) && N.pid) { const f = rowsEl.querySelector('[data-id="' + N.pid + '"] input'); if (f) { f.focus(); f.closest('.af-row').scrollIntoView({ block: 'nearest' }); } }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const cbs = [...list.querySelectorAll('input[type=checkbox]')].filter(x => x.offsetParent && !x.disabled);
      const i = cbs.indexOf(t);
      if (t === qi || t === box) { if (e.key === 'ArrowDown' && cbs[0]) { e.preventDefault(); cbs[0].focus(); } return; }
      if (i < 0) return;
      e.preventDefault();
      const n = e.key === 'ArrowDown' ? cbs[i + 1] : cbs[i - 1];
      if (n) { n.focus(); n.closest('.af-row').scrollIntoView({ block: 'nearest' }); } else if (e.key === 'ArrowUp') qi.focus();
    }
  });
  box.addEventListener('keyup', e => e.stopPropagation());
  // --- konum
  const rectOf = () => { const a = typeof anchor === 'function' ? anchor() : anchor; if (!a) return null; return a.getBoundingClientRect ? (a.isConnected === false ? null : a.getBoundingClientRect()) : a; };
  const place = () => {
    const vw = innerWidth, vh = innerHeight, M = 6;
    if (box.classList.contains('af-sheet')) { box.style.maxHeight = Math.round(vh * 0.86) + 'px'; return true; }
    const r = rectOf(); if (!r) return false;
    if (r.bottom < 0 || r.top > vh) return false;
    const w = Math.min(box.offsetWidth || 300, vw - 2 * M);
    box.style.left = Math.max(M, Math.min(r.left, vw - w - M)) + 'px';
    const below = vh - r.bottom - M - 2, above = r.top - M - 2, need = Math.min(box.scrollHeight || 420, 420);
    if (below >= need || below >= above) { box.style.top = (r.bottom + 2) + 'px'; box.style.bottom = 'auto'; box.style.maxHeight = Math.max(160, below) + 'px'; box.classList.remove('up'); }
    else { box.style.top = 'auto'; box.style.bottom = (vh - r.top + 2) + 'px'; box.style.maxHeight = Math.max(160, above) + 'px'; box.classList.add('up'); }
    return true;
  };
  const onScroll = e => { if (e.target && e.target.nodeType === 1 && box.contains(e.target)) return; if (!place()) close(); };
  const onResize = () => { if (!place()) close(); };
  const onDown = e => { if (box.contains(e.target)) return; if (o.toggleEl && o.toggleEl.contains && o.toggleEl.contains(e.target)) return; afGone = { key: o.key, t: Date.now(), x: e.clientX, y: e.clientY }; close(); };
  function close() {
    if (!box.isConnected) return;
    box.remove(); scrim && scrim.remove();
    document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('scroll', onScroll, true); removeEventListener('resize', onResize);
    if (afOpen === api) afOpen = null;
    if (prevFocus && prevFocus.isConnected && prevFocus !== document.body && box.contains(document.activeElement) === false) { try { prevFocus.focus({ preventScroll: true }); } catch (e) { } }
    o.onClose && o.onClose();
  }
  draw();
  if (scrim) document.body.append(scrim);
  document.body.append(box);
  if (!place()) { box.remove(); scrim && scrim.remove(); return null; }
  setTimeout(() => { if (!box.isConnected) return; document.addEventListener('pointerdown', onDown, true); }, 0);
  document.addEventListener('scroll', onScroll, true); addEventListener('resize', onResize);
  // dokunmatikte klavye kendiliğinden açılmasın: odak kutunun kendisinde (Enter / Esc yine çalışır)
  const coarse = matchMedia('(pointer: coarse)').matches;
  try { (coarse ? box : qi).focus({ preventScroll: true }); } catch (e) { }
  const api = { el: box, key: o.key, close, apply };
  afOpen = api;
  return api;
}

const PALETTE = ['#000000', '#3f3f46', '#71717a', '#a1a1aa', '#d4d4d8', '#f4f4f5', '#ffffff',
  '#dc2626', '#ea580c', '#d97706', '#ca8a04', '#16a34a', '#0d9488', '#0284c7', '#2563eb', '#7c3aed', '#c026d3', '#db2777',
  '#fecaca', '#fed7aa', '#fde68a', '#fef08a', '#bbf7d0', '#99f6e4', '#bae6fd', '#bfdbfe', '#ddd6fe', '#f5d0fe', '#fbcfe8',
  '#7f1d1d', '#7c2d12', '#78350f', '#713f12', '#14532d', '#134e4a', '#0c4a6e', '#1e3a8a', '#4c1d95', '#701a75', '#831843'];
function colorPicker(anchor, onPick, noneText) {
  const wrap = h('div', { class: 'cpick' });
  wrap.append(h('button', { class: 'cp-none', text: noneText || 'Renk yok', onclick: () => { closePop(); onPick(null); } }));
  const grid = h('div', { class: 'cp-grid' });
  for (const c of PALETTE) grid.append(h('button', { class: 'cp-sw', style: { background: c }, title: c, onclick: () => { closePop(); onPick(c); } }));
  wrap.append(grid);
  const custom = h('input', { type: 'color', class: 'cp-custom', oninput: e => onPick(e.target.value), onchange: () => closePop() });
  wrap.append(h('label', { class: 'cp-more' }, custom, h('span', { text: 'Özel renk…' })));
  return popover(anchor, wrap);
}

// ---------- Formül yardımcısı: tamamlama listesi + argüman ipucu ----------
// `=` ile başlayan metinde her uygun konumda kendiliğinden açılır (= ( ; , + - * / ^ & < > sonrası, harf yazınca, imleç taşınınca,
// F2 / çift tık / çubuğa odaklanınca). Listede: işlevler (Türkçe + İngilizce adla, i/ı/ğ/ü/ş/ö/ç duyarsız), etkin tablonun
// sütun başlıkları YERİYLE (F sütunu · F2:F15 · 14 değer), öteki sayfalar (Sayfa2! → o sayfanın başlıkları), tanımlı adlar.
// İşlev parantezi içindeyken üstte imza (şu anki argüman kalın). Tırnak içinde liste açılmaz.
// Tuşlar: ↑↓ gez · Tab seçer (Excel gibi) · Enter yalnız ↑↓ ile gezildiyse ya da yarım bir ad yazılıysa seçer (yoksa hücreyi onaylar)
// · Esc kapatır (bir sonraki yazışta yeniden açılır; ikinci Esc düzenlemeden çıkar) · Ctrl+Boşluk elle açar.
const TRF = { 'ı': 'i', 'İ': 'i', 'ğ': 'g', 'Ğ': 'g', 'ü': 'u', 'Ü': 'u', 'ş': 's', 'Ş': 's', 'ö': 'o', 'Ö': 'o', 'ç': 'c', 'Ç': 'c' };
const foldTr = s => String(s == null ? '' : s).replace(/[ıİğĞüÜşŞöÖçÇ]/g, ch => TRF[ch]).toLowerCase();
const REF_LIKE = /^\$?[A-Za-z]{1,3}\$?\d+$/;
const PREV_OK = '=(;,+-*/^&<>{';
const POPULAR = ['SUM', 'IF', 'VLOOKUP', 'XLOOKUP', 'COUNTIF', 'SUMIF', 'AVERAGE', 'IFERROR', 'SUMIFS', 'COUNTIFS', 'ROUND', 'MAX', 'MIN', 'COUNTA'];
const AC_KIND = { fn: ['ƒx', 'İşlev'], col: ['▥', 'Sütun'], sheet: ['▦', 'Sayfa'], name: ['#', 'Tanımlı ad'], val: ['≡', 'Değer'] };
let fnIdx = null;
function fnIndex() {
  const FN = G.XF.FN, n = Object.keys(FN).length;
  if (fnIdx && fnIdx.n === n) return fnIdx.list;
  const list = Object.values(FN).map(fn => ({ fn, t: foldTr(fn.tr), e: foldTr(fn.en) }));
  const rank = x => { const i = POPULAR.indexOf(x.fn.en); return i >= 0 ? i : (x.fn.pop ? 50 : 100); };
  list.sort((a, b) => rank(a) - rank(b) || (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  fnIdx = { n, list }; return list;
}
const argLabel = a => String((a && a.n) || 'değer').toLocaleLowerCase('tr-TR').replace(/\s+/g, '_');
// imza: DÜŞEYARA(aranan_değer; tablo; sütun_no; [eşleşme]) — cur: şu anki argüman (kalın)
function fnSignature(fn, cur) {
  const args = fn.args || [];
  let k = cur == null ? -1 : cur;
  if (args.length && k >= args.length && args[args.length - 1].many) k = args.length - 1;
  const parts = args.map((a, i) => ({ t: a.o ? '[' + argLabel(a) + ']' : argLabel(a), on: i === k, many: !!a.many }));
  const text = fn.tr + '(' + parts.map(p => p.t + (p.many ? '; …' : '')).join('; ') + ')';
  const html = '<b class="fxac-fn">' + esc(fn.tr) + '</b>(' + parts.map(p => (p.on ? '<b class="fxac-on">' + esc(p.t) + '</b>' : esc(p.t)) + (p.many ? '; …' : '')).join('; ') + ')';
  return { text, html, arg: k >= 0 && k < args.length ? args[k] : null };
}
function prevCh(s, i, lead) { let j = i - 1; while (j > lead && /\s/.test(s[j])) j--; return j >= lead ? s[j] : ''; }
// imlecin formüldeki yeri: tırnak içi mi, hangi işlevin kaçıncı argümanı, yazılan ad (token) ve ondan önceki işaret
function fxContext(text, cursor) {
  const s = text.slice(0, cursor), lead = s.search(/\S/);
  if (lead < 0 || s[lead] !== '=') return null;
  const stack = []; let inStr = false, q = -1, lastDelim = lead;
  for (let i = lead + 1; i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (ch === '"') { if (s[i + 1] === '"') i++; else inStr = false; } continue; }
    if (q >= 0) { if (ch === "'") { if (s[i + 1] === "'") i++; else q = -1; } continue; }
    if (ch === '"') inStr = true;
    else if (ch === "'") q = i;
    else if (ch === '(') { const m = /([\p{L}_][\p{L}\p{N}_.]*)\s*$/u.exec(s.slice(lead + 1, i)); stack.push({ name: m ? m[1] : '', arg: 0 }); lastDelim = i; }
    else if (ch === ')') stack.pop();
    else if (ch === ';' || (ch === ',' && !(/\d/.test(s[i - 1] || '') && /\d/.test(s[i + 1] || '')))) { if (stack.length) stack[stack.length - 1].arg++; lastDelim = i; }
    else if ('=+-*/^&<>:{'.includes(ch)) lastDelim = i;
  }
  const top = stack.length ? stack[stack.length - 1] : null;
  let def = null;
  if (top && top.name) { try { const en = G.XF.lookupFn(top.name); def = en ? G.XF.FN[en] : null; } catch (e) { def = null; } }
  const out = { call: top && top.name ? { name: top.name, arg: top.arg, def } : null, depth: stack.length };
  if (inStr) return Object.assign(out, { mode: 'str' });
  if (q >= 0) return Object.assign(out, { mode: 'qsheet', query: s.slice(q + 1).replace(/''/g, "'"), start: q, prev: prevCh(s, q, lead) });
  const sm = /(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{N}_.]*))!([\p{L}\p{N}_.$]*)$/u.exec(s);
  if (sm && sm.index > lead) return Object.assign(out, { mode: 'sheetcol', sheet: sm[1] != null ? sm[1].replace(/''/g, "'") : sm[2], query: sm[3], start: sm.index, prev: prevCh(s, sm.index, lead) });
  const token = /[\p{L}\p{N}_.$]*$/u.exec(s)[0], start = cursor - token.length;
  // çok sözcüklü başlık ("Birim Fi"): son ayraçtan imlece kadarki metin
  let phrase = null;
  const raw = s.slice(lastDelim + 1), lt = raw.length - raw.trimStart().length, pq = raw.trim();
  if (/\s/.test(pq) && !/["'!]/.test(pq)) phrase = { query: pq, start: lastDelim + 1 + lt };
  return Object.assign(out, { mode: 'tok', token, start, prev: prevCh(s, start, lead), phrase });
}
// etkin tablonun başlıkları + veri aralıkları (wb.ver değişene kadar önbellekte: 20 000 satırda tuş başına yeniden hesap yok)
const TBL = new WeakMap();
function tableInfo(wb, si) {
  let m = TBL.get(wb);
  if (!m || m.ver !== wb.ver) { m = { ver: wb.ver, by: new Map() }; TBL.set(wb, m); }
  if (m.by.has(si)) return m.by.get(si);
  const info = { si, hr: -1, start: 0, last: -1, cols: [] };
  if (wb.sheets[si]) {
    let T = null; try { T = G.XCMD && G.XCMD.table ? G.XCMD.table(wb, si) : null; } catch (e) { T = null; }
    if (T && T.hr >= 0) {
      info.hr = T.hr; info.start = T.start; info.last = Math.max(T.dataLast, T.start - 1);
      for (const c of T.cols) {
        if (!c.header) continue;
        let n = 0; for (const r of T.rows) { const x = wb.cell(si, r, c.index); if (x && (x.f != null || (x.v != null && x.v !== ''))) n++; }
        info.cols.push({ c: c.index, letter: c.letter, name: c.header, n });
      }
    } else if (!T) {   // yedek: ilk 12 satırdan en dolu satır başlık sayılır
      const dim = wb.dims(si), width = Math.min(dim.cols, 2048); let best = 0, hr = -1;
      for (let r = 0; r < Math.min(dim.rows, 12); r++) { let f = 0; for (let c = 0; c < width; c++) { const v = wb.value(si, r, c); if (typeof v === 'string' && v.trim()) f++; } if (f > best) { best = f; hr = r; } }
      if (hr >= 0) {
        info.hr = hr; info.start = hr + 1; info.last = Math.max(hr, dim.rows - 1);
        for (let c = 0; c < width; c++) { const v = wb.value(si, hr, c); if (typeof v === 'string' && v.trim()) info.cols.push({ c, letter: G.XF.colName(c), name: v.trim(), n: info.last - hr }); }
      }
    }
  }
  m.by.set(si, info); return info;
}
const colRange = (info, col) => info.last >= info.start ? col.letter + (info.start + 1) + ':' + col.letter + (info.last + 1) : col.letter + (info.start + 1);
const scoreOf = (f, q) => !q ? 0 : f.startsWith(q) ? 0 : (q.length >= 2 && f.includes(q)) ? 2 : -1;

// wb: çalışma kitabı ya da onu döndüren işlev (kitap sonradan değişiyorsa işlev verin)
// opts: { formulaOnly: true → `=` ile başlamayan metinde öneri yok (komut çubuğu); preview(g|null) → seçili sütunun aralığını tabloda göster }
function formulaAutocomplete(input, wbArg, getTarget, opts) {
  opts = opts || {};
  if (input._fxac) return input._fxac;
  const valueCache = new Map();
  let wb = typeof wbArg === 'function' ? wbArg() : wbArg;
  const curWb = () => { if (typeof wbArg === 'function') { const w = wbArg(); if (w !== wb) { wb = w; valueCache.clear(); } } return wb; };
  // ---- öneriler
  const valueItems = (w, target, text, cursor) => {
    if (!target || target.si < 0 || !w.sheets[target.si] || !text || cursor === 0) return null;
    const query = text.slice(0, cursor); if (!query.trim()) return null;
    const key = w.ver + ':' + target.si + ':' + target.c; let vals = valueCache.get(key);
    if (!vals) {
      const info = tableInfo(w, target.si), dim = w.dims(target.si), seen = new Map();
      const from = info.hr >= 0 ? info.hr + 1 : 0;
      for (let r = from; r < Math.min(dim.rows, from + 10000); r++) {
        if (r === target.r) continue;
        const v = w.value(target.si, r, target.c);
        if (typeof v !== 'string' || !v.trim()) continue;
        const k = v.toLocaleLowerCase('tr-TR'); if (!seen.has(k)) seen.set(k, v);
        if (seen.size >= 500) break;
      }
      vals = [...seen.values()]; valueCache.set(key, vals);
      if (valueCache.size > 24) valueCache.delete(valueCache.keys().next().value);
    }
    const ql = query.toLocaleLowerCase('tr-TR');
    const items = vals.filter(v => v.toLocaleLowerCase('tr-TR').startsWith(ql) && v !== query).slice(0, 8)
      .map(v => ({ kind: 'val', label: v, detail: 'Bu sütunda kullanılmış', insert: v, start: 0, end: text.length }));
    return items.length ? { items, sig: null, strong: true, formula: false } : null;
  };
  const formulaItems = (w, target, ctx, text, cursor, forced) => {
    const res = { items: [], sig: null, strong: false, formula: true };
    if (ctx.call && ctx.call.def) res.sig = fnSignature(ctx.call.def, ctx.call.arg);
    if (ctx.mode === 'str') return res;   // tırnak içinde liste yok (imza kalır)
    const X = G.XF, tsi = target && target.si >= 0 && w.sheets[target.si] ? target.si : w.active;
    const argT = res.sig && res.sig.arg ? res.sig.arg.t : null;
    const wantRange = !!ctx.call && (argT === 'range' || !ctx.call.def);
    const tokEnd = cursor + /^[\p{L}\p{N}_.]*/u.exec(text.slice(cursor))[0].length;
    const sheetItem = (sh, i, start, end) => {
      const d = w.dims(i), inf = tableInfo(w, i);
      return { kind: 'sheet', label: sh.name, insert: X.quoteSheet(sh.name) + '!', start, end,
        detail: 'Sayfa · ' + (d.rows && d.cols ? 'A1:' + X.addr(d.rows - 1, d.cols - 1) : 'boş') + (inf.cols.length ? ' · ' + inf.cols.length + ' başlık' : ''), reopen: true };
    };
    const colItem = (info, col, start, end, prefix) => {
      const rng = colRange(info, col);
      const inRow = !prefix && target && target.si === info.si && target.r >= info.start && target.r <= info.last;
      const ref = inRow && !wantRange ? col.letter + (target.r + 1) : rng;
      return { kind: 'col', label: col.name, insert: (prefix || '') + ref, start, end,
        detail: (prefix ? w.sheets[info.si].name + ' · ' : '') + col.letter + ' sütunu · ' + rng + ' · ' + col.n + ' değer',
        tag: '→ ' + (prefix || '') + ref + (ref !== rng ? ' (bu satır)' : ''),
        mark: { si: info.si, r1: info.start, r2: Math.max(info.start, info.last), c1: col.c, c2: col.c, label: col.name + ' · ' + rng } };
    };
    if (ctx.mode === 'qsheet') {   // 'Satış 20…  → tırnaklı sayfa adı
      const qf = foldTr(ctx.query);
      w.sheets.forEach((sh, i) => { if (i !== tsi && scoreOf(foldTr(sh.name), qf) >= 0) res.items.push(sheetItem(sh, i, ctx.start, cursor)); });
      res.strong = true; return res;
    }
    if (ctx.mode === 'sheetcol') {   // Sayfa2!Tu… → o sayfanın başlıkları, kendi aralığıyla
      const si2 = w.sheetIndex(ctx.sheet); if (si2 < 0) return res;
      const info = tableInfo(w, si2), qf = foldTr(ctx.query), pre = X.quoteSheet(w.sheets[si2].name) + '!';
      const sc = [[], [], []];
      for (const col of info.cols) { const k = scoreOf(foldTr(col.name), qf); if (k >= 0) sc[k].push(colItem(info, col, ctx.start, tokEnd, pre)); }
      res.items = sc[0].concat(sc[2]); res.strong = true; return res;
    }
    // sıradan ad
    const tok = ctx.token, prevOk = PREV_OK.includes(ctx.prev);
    if (!forced && !prevOk) return res;
    if (tok && /^[\d.$]/.test(tok) && !forced) return res;
    if (tok && REF_LIKE.test(tok) && !forced) return res;   // A1, $B$2: başvuru yazılıyor
    const qf = foldTr(/^[\d.$]/.test(tok) ? '' : tok);
    const start = qf ? ctx.start : cursor, end = qf ? tokEnd : cursor;
    const B = { fn: [[], [], [], []], col: [[], [], [], []], sheet: [[], [], [], []], name: [[], [], [], []] };
    // işlevler
    let nf = 0;
    for (const x of fnIndex()) {
      const k = !qf ? 0 : x.t.startsWith(qf) ? 0 : x.e.startsWith(qf) ? 1 : (qf.length >= 2 && x.t.includes(qf)) ? 3 : -1;
      if (k < 0) continue;
      const fn = x.fn, sg = fnSignature(fn);
      B.fn[k].push({ kind: 'fn', label: fn.tr, en: fn.en !== fn.tr ? fn.en : '', detail: sg.text, desc: fn.desc, insert: fn.tr + ((fn.args || []).length ? '(' : '()'), start, end });
      if (++nf >= (qf ? 40 : 8)) break;
    }
    // etkin tablonun sütunları (tek sözcük ya da "Birim Fi" gibi çok sözcüklü)
    const info = tableInfo(w, tsi), pf = ctx.phrase ? foldTr(ctx.phrase.query) : '';
    let phraseHit = false;
    for (const col of info.cols) {
      const f = foldTr(col.name);
      if (pf && f.startsWith(pf)) { B.col[0].push(colItem(info, col, ctx.phrase.start, tokEnd)); phraseHit = true; continue; }
      const k = scoreOf(f, qf); if (k >= 0) B.col[k].push(colItem(info, col, start, end));
    }
    // öteki sayfalar
    w.sheets.forEach((sh, i) => { if (i === tsi) return; const k = scoreOf(foldTr(sh.name), qf); if (k >= 0) B.sheet[k].push(sheetItem(sh, i, start, end)); });
    // tanımlı adlar (model destekliyorsa: wb.names = { Ad: 'Sayfa1!A1:B5' } ya da [{ name, ref }])
    const names = w.names || w.definedNames;
    if (names) for (const [nm, ref] of (Array.isArray(names) ? names.map(x => [x.name, x.ref]) : Object.entries(names))) {
      const k = scoreOf(foldTr(nm), qf); if (k >= 0) B.name[k].push({ kind: 'name', label: nm, insert: nm, start, end, detail: 'Tanımlı ad · ' + ref });
    }
    // sıra: boş sorguda işlev dışında (=, +) önce sık işlevler, parantez içinde önce sütunlar; harf yazılınca kullanıcının kendi
    // başlıkları / sayfaları işlevlerden önce (sayıca az ve tabloya özgüdür)
    const order = !qf && !ctx.call ? ['fn', 'col', 'name', 'sheet'] : ['col', 'name', 'sheet', 'fn'];
    for (let k = 0; k < 4; k++) for (const kind of order) res.items.push(...B[kind][k]);
    if (!qf && ctx.call) { const fns = res.items.filter(x => x.kind === 'fn'); if (fns.length > 6) res.items = res.items.filter(x => x.kind !== 'fn' || fns.indexOf(x) < 6); }
    res.items = res.items.slice(0, 80);
    res.strong = (!!qf && /^[\p{L}_]/u.test(tok)) || phraseHit;
    // Ctrl+Boşluk ile açıldı ama yazılan ada uyan yok (ör. =A1): imlece eklenecek genel liste
    if (forced && qf && !res.items.length) return formulaItems(w, target, Object.assign({}, ctx, { token: '', start: cursor, phrase: null }), text, cursor, true);
    return res;
  };
  const compute = forced => {
    const w = curWb(); if (!w) return null;
    const text = input.value, cursor = input.selectionStart == null ? text.length : input.selectionStart;
    if (input.selectionEnd != null && input.selectionEnd !== cursor) return null;   // metin seçiliyken öneri yok
    const target = getTarget ? getTarget() : null;
    const ctx = fxContext(text, cursor);
    if (!ctx) return opts.formulaOnly ? null : valueItems(w, target, text, cursor);
    return formulaItems(w, target, ctx, text, cursor, forced);
  };
  // ---- görünüm
  const box = h('div', { class: 'fxac', role: 'listbox', 'aria-label': 'Formül yardımcısı' });
  box.addEventListener('mousedown', e => e.preventDefault());   // odak girdide kalsın (klasik: hücre düzenlemesi bitmesin)
  let res = null, active = 0, moved = false, dismissed = false, shown = false, lastKey = '', raf = 0, pvKey = '';
  const stateKey = () => input.value + '\u0001' + input.selectionStart + '\u0001' + input.selectionEnd;
  const setPreview = it => {
    if (!opts.preview) return;
    const m = it && it.mark ? it.mark : null, k = m ? [m.si, m.r1, m.c1, m.r2, m.c2].join(',') : '';
    if (k === pvKey) return; pvKey = k;
    try { opts.preview(m); } catch (e) { /* önizleme isteğe bağlı */ }
  };
  const hide = () => { if (shown) { box.remove(); shown = false; } res = null; setPreview(null); };
  const place = () => {
    if (!shown) return;
    const r = input.getBoundingClientRect();
    box.style.width = Math.min(480, innerWidth - 16) + 'px';
    floatPlace(box, r, { maxH: 440, need: 200, below: !!(opts && opts.below) });   // açık blok şeridini örtmez
  };
  addEventListener('xbplace', () => { if (shown) place(); });
  const scrollActive = () => { const el = box.querySelector('.fxac-i.on'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); };
  const setActive = (i, byKey) => {
    active = i; if (byKey) moved = true;
    box.querySelectorAll('.fxac-i').forEach((el, j) => { el.classList.toggle('on', j === i); el.setAttribute('aria-selected', j === i ? 'true' : 'false'); });
    if (byKey) scrollActive();
    setPreview(res && res.items[i]);
  };
  const paint = () => {
    box.innerHTML = '';
    if (res.sig) box.append(h('div', { class: 'fxac-sig' }, h('code', { html: res.sig.html }),
      res.sig.arg ? h('small', { text: argLabel(res.sig.arg) + (res.sig.arg.d ? ': ' + res.sig.arg.d : '') + (res.sig.arg.o ? ' (isteğe bağlı)' : '') }) : null));
    if (res.items.length) {
      const list = h('div', { class: 'fxac-list' });
      res.items.forEach((it, i) => {
        const K = AC_KIND[it.kind] || AC_KIND.val;
        list.append(h('button', { type: 'button', class: 'fxac-i k-' + it.kind + (i === active ? ' on' : ''), role: 'option', 'aria-selected': i === active ? 'true' : 'false',
          onclick: () => choose(it), onmousemove: () => { if (active !== i) setActive(i, false); } },
        h('span', { class: 'fxac-k', title: K[1], text: K[0] }),
        h('span', { class: 'fxac-t' },
          h('span', { class: 'fxac-l' }, h('b', { text: it.label }), it.en ? h('i', { text: it.en }) : null, h('span', { class: 'fxac-kn', text: K[1] }), it.tag ? h('em', { text: it.tag }) : null),
          it.detail ? h('small', { class: 'fxac-d', text: it.detail }) : null,
          it.desc ? h('small', { class: 'fxac-desc', text: it.desc }) : null)));
      });
      box.append(list, h('div', { class: 'fxac-foot', text: res.formula ? 'Tab: seç · ↑↓: gez' + (res.strong || moved ? ' · Enter: seç' : ' · Enter: hücreye yaz') + ' · Esc: kapat · Ctrl+Boşluk: aç' : 'Tab / Enter: seç · Esc: kapat' }));
    }
    if (!shown) { document.body.append(box); shown = true; }
    place(); scrollActive(); setPreview(res.items[active]);
  };
  const render = forced => {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (!input.isConnected || document.activeElement !== input || (dismissed && !forced)) { hide(); lastKey = stateKey(); return; }
    const key = stateKey() + (forced ? '\u0001!' : '');
    if (key === lastKey && !forced) return;
    lastKey = key;
    let r = null; try { r = compute(!!forced); } catch (e) { console.warn('formül yardımcısı', e); r = null; }
    if (!r || (!r.items.length && !r.sig)) { hide(); return; }
    res = r; active = 0; moved = false; paint();
  };
  const later = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(false); }); };
  const choose = it => {
    if (!it) return;
    const v = input.value; let ins = it.insert, caret = null;
    if (it.kind === 'fn' && ins.endsWith('(') && v[it.end] === '(') { ins = ins.slice(0, -1); caret = it.start + ins.length + 1; }
    input.setRangeText(ins, it.start, it.end, 'end');
    if (caret != null) input.setSelectionRange(caret, caret);
    dismissed = false; lastKey = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (document.activeElement !== input) input.focus();
    render(false);
  };
  // ---- olaylar (keydown yakalama evresinde: çubuğun / hücrenin kendi Enter / Tab / Esc işleyicilerinden önce)
  input.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === ' ' || e.code === 'Space')) { e.preventDefault(); e.stopImmediatePropagation(); dismissed = false; render(true); return; }
    if (!shown) return;
    if (stateKey() !== lastKey.replace(/\u0001!$/, '')) render(false);   // imleç başka yerdeyse önce listeyi tazele
    if (!shown || !res) return;
    const n = res.items.length;
    if (e.key === 'Escape') { if (n) { e.preventDefault(); e.stopImmediatePropagation(); } dismissed = true; hide(); return; }
    if (!n) return;
    const mods = e.ctrlKey || e.metaKey || e.altKey || e.shiftKey;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !mods) { e.preventDefault(); e.stopImmediatePropagation(); setActive((active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n, true); return; }
    if ((e.key === 'PageDown' || e.key === 'PageUp') && !mods) { e.preventDefault(); e.stopImmediatePropagation(); setActive(Math.max(0, Math.min(n - 1, active + (e.key === 'PageDown' ? 8 : -8))), true); return; }
    // sütunda kullanılmış değer önerisi (Excel'in Otomatik Tamamlaması gibi): Enter / Tab değeri alır VE girişi bitirir
    // (tuş alanın kendi işleyicisine geçer). Önce yalnız seçiyordu; hızlı yazan kullanıcının sonraki yazdığı aynı hücreye ekleniyordu.
    if ((e.key === 'Tab' || e.key === 'Enter') && !mods && res.items[active] && res.items[active].kind === 'val') { choose(res.items[active]); dismissed = true; hide(); return; }
    if ((e.key === 'Tab' && !mods) || (e.key === 'Enter' && !mods && (moved || res.strong))) { e.preventDefault(); e.stopImmediatePropagation(); choose(res.items[active]); return; }
    if (e.key === 'Enter' || e.key === 'Tab') hide();
  }, true);
  input.addEventListener('input', () => { dismissed = false; render(false); });
  input.addEventListener('focus', () => { dismissed = false; lastKey = ''; setTimeout(() => render(false), 0); });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) { hide(); lastKey = ''; } }, 150));
  input.addEventListener('keyup', e => { if (/^(Arrow|Home|End|Page)/.test(e.key)) later(); });
  input.addEventListener('mouseup', later);
  input.addEventListener('bargrow', place);
  const onDoc = () => { if (!input.isConnected) { off(); return; } if (document.activeElement === input) later(); };
  const onScroll = e => { if (!input.isConnected) { off(); return; } if (shown && !box.contains(e.target)) place(); };
  const onDown = e => { if (shown && e.target !== input && !box.contains(e.target)) { hide(); lastKey = ''; } };
  function off() { document.removeEventListener('selectionchange', onDoc); document.removeEventListener('scroll', onScroll, true); removeEventListener('resize', onScroll); document.removeEventListener('pointerdown', onDown, true); hide(); }
  document.addEventListener('selectionchange', onDoc);
  document.addEventListener('scroll', onScroll, true);
  addEventListener('resize', onScroll);
  document.addEventListener('pointerdown', onDown, true);
  const api = { refresh: () => { lastKey = ''; render(false); }, open: () => { dismissed = false; render(true); }, close: () => { dismissed = true; hide(); }, isOpen: () => shown, el: box, detach: off };
  input._fxac = api;
  return api;
}
function seriesDialog(onPick) {
  const mode = h('select', { class: 'inp' }, h('option', { value: 'add', text: 'Sabit artış (+ / −)' }), h('option', { value: 'multiply', text: 'Katlayarak artır (×)' }));
  const amount = h('input', { class: 'inp', value: '1', inputmode: 'decimal' });
  mode.onchange = () => { amount.value = mode.value === 'multiply' ? '2' : '1'; };
  dialog({ title: 'Sayı serisi seçenekleri', body: h('div', { class: 'form' },
    h('p', { class: 'hint', text: 'Örnek: başlangıç 5, artış 2 → 5, 7, 9; katlama ×2 → 5, 10, 20.' }),
    h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'İşlem' }), mode),
    h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Artış / çarpan' }), amount)),
  buttons: [{ text: 'Vazgeç', value: 0 }, { text: 'Uygula', kind: 'primary', onClick: () => {
    const value = G.XF.parseNumLoose(amount.value);
    if (value == null || mode.value === 'multiply' && value <= 0) { toast(mode.value === 'multiply' ? 'Çarpan sıfırdan büyük olmalı' : 'Geçerli bir sayı girin', 'warn'); return false; }
    onPick(mode.value, value); return true;
  } }] });
}

// ---------- Çok satırlı, kendiliğinden büyüyen çubuk ----------
// Bir <textarea>'yı "tek satırlık girdi gibi davranan ama uzayınca satır saran" çubuğa çevirir:
//   · içerik kadar büyür (en çok opts.max satır, sonra dikey kaydırma), kısalınca küçülür
//   · etkin değilken (opts.active() false) tek satıra iner: hücreler arasında gezerken ızgara zıplamasın
//   · .value ataması da (olay doğurmaz) yüksekliği günceller
//   · yalın Enter asla satır eklemez (çalıştırma / onay çağıranın işi); satır sonunu çağıran `growField.newline(ta)` ile ekler
//   · yükseklik değişince öğede 'bargrow' olayı + (konumu çubuğa bağlı kayan kutular için) 'scroll' olayı doğar
// blok.js tek satır / çok satır (def editörü) ayrımını tagName ile yaptığı için öğe kendini INPUT olarak tanıtır.
function growField(ta, opts) {
  opts = opts || {}; const maxLines = opts.max || 6;
  if (ta._grow) return ta._grow;
  ta.rows = 1; ta.setAttribute('wrap', 'soft');
  try { Object.defineProperty(ta, 'tagName', { value: 'INPUT', configurable: true }); } catch (e) { }
  const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  let lastKey = null, lastH = -1, enterAt = 0;
  const isActive = () => opts.active ? !!opts.active() : document.activeElement === ta;
  const fit = force => {
    if (!ta.isConnected) return;
    const v = desc.get.call(ta), act = isActive(), w = ta.clientWidth;
    const key = (act ? 1 : 0) + '|' + w + '|' + v;
    if (!force && key === lastKey) return;
    lastKey = key;
    const cs = getComputedStyle(ta); const lh = parseFloat(cs.lineHeight) || 20;
    const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0), bor = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const one = Math.round(lh + pad + bor), maxH = Math.round(lh * maxLines + pad + bor);
    let hgt = one, over = false;
    if (act && v) {
      ta.style.height = one + 'px';
      const need = ta.scrollHeight + bor;
      hgt = Math.max(one, Math.min(maxH, need)); over = need > maxH + 1;
    }
    ta.style.height = hgt + 'px'; ta.style.overflowY = over ? 'auto' : 'hidden';
    ta.classList.toggle('multi', hgt > one + 1);
    if (!act && ta.scrollTop) ta.scrollTop = 0;
    if (hgt !== lastH) {
      const first = lastH < 0; lastH = hgt;
      if (!first) {
        try { ta.dispatchEvent(new CustomEvent('bargrow', { detail: { height: hgt } })); ta.dispatchEvent(new Event('scroll')); } catch (e) { }
        if (opts.onResize) opts.onResize(hgt);
      }
    }
  };
  try { Object.defineProperty(ta, 'value', { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v == null ? '' : String(v)); fit(); } }); } catch (e) { }
  ta.addEventListener('input', () => fit());
  ta.addEventListener('focus', () => fit());
  ta.addEventListener('blur', () => setTimeout(fit, 200));
  // güvenlik ağı: tuş olayı Enter'ı işlemediyse (bazı ekran klavyeleri) doğal satır sonu yerine Enter tuşu gibi davran
  ta.addEventListener('keydown', e => { if (e.key === 'Enter') enterAt = Date.now(); }, true);
  ta.addEventListener('beforeinput', e => {
    if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return;
    e.preventDefault();
    if (Date.now() - enterAt > 80) ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  });
  if (G.ResizeObserver) new ResizeObserver(() => fit()).observe(ta);
  requestAnimationFrame(() => fit(true));
  return ta._grow = { fit: () => fit(true), lines: () => desc.get.call(ta).split('\n').length };
}
// imlecin olduğu yere satır sonu ekler (Shift+Enter / Alt+Enter); 'input' olayını doğurur
growField.newline = function (ta) {
  const a = ta.selectionStart == null ? ta.value.length : ta.selectionStart, b = ta.selectionEnd == null ? a : ta.selectionEnd;
  ta.setRangeText('\n', a, b, 'end');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  // imleç görünür kalsın
  if (ta.selectionStart >= ta.value.length - 1) ta.scrollTop = ta.scrollHeight;
};
// imleç ilk / son satırda mı (↑ / ↓ ile geçmişte gezinme yalnız o zaman)
growField.atEdge = function (ta, up) {
  const p = ta.selectionStart == null ? 0 : ta.selectionStart, v = ta.value;
  if (ta.selectionEnd != null && ta.selectionEnd !== p) return false;
  return up ? v.lastIndexOf('\n', p - 1) < 0 : v.indexOf('\n', p) < 0;
};

// Formül balonu (klasik + modern): formüllü hücre seçilince formül Türkçe yazımıyla, başvurular renkli,
// kullanılan işlevlerin kısa açıklaması ve tabloda çizilecek renkli çerçeveler (marks) hazırlanır.
const FX_COLORS = ['#2563eb', '#dc2626', '#7c3aed', '#16a34a', '#ea580c', '#0891b2', '#db2777'];
function fxInfo(wb, si, f) {
  const X = G.XF; let disp;
  try { disp = X.toDisplay(f); } catch (e) { disp = String(f); }
  const marks = [], seen = new Map(); let html = '', i = 0;
  const L = '[A-Za-zÇĞİÖŞÜçğıöşü0-9_]';
  const re = /^((?:'(?:[^']|'')+'|[A-Za-zÇĞİÖŞÜçğıöşü0-9_.]+)!)?(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}|\$?\d+:\$?\d+)/;
  const dims = k => { try { return wb.dims(k); } catch (e) { return { rows: 1, cols: 1 }; } };
  while (i < disp.length) {
    const ch = disp[i];
    if (ch === '"') { let j = i + 1; while (j < disp.length) { if (disp[j] === '"') { if (disp[j + 1] === '"') { j += 2; continue; } break; } j++; } html += '<span class="fxs">' + esc(disp.slice(i, j + 1)) + '</span>'; i = j + 1; continue; }
    const prev = i ? disp[i - 1] : '';
    const m = !new RegExp(L).test(prev) ? re.exec(disp.slice(i)) : null;
    if (m) {
      const nx = disp[i + m[0].length] || '';
      if (!new RegExp(L).test(nx) && nx !== '(' && nx !== '!') {
        const sheet = m[1] ? m[1].slice(0, -1).replace(/^'(.*)'$/, '$1').replace(/''/g, "'") : null;
        const tsi = sheet ? wb.sheetIndex(sheet) : si;
        const body = m[2].replace(/\$/g, ''); let g = null;
        if (/^[A-Z]{1,3}\d+/.test(body)) { const [a, b] = body.split(':'); const p = X.parseAddr(a), q = b ? X.parseAddr(b) : p; if (p && q) g = { r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) }; }
        else if (/^[A-Z]/.test(body)) { const [a, b] = body.split(':').map(X.colIndex); const d = dims(tsi < 0 ? si : tsi); g = { r1: 0, r2: Math.max(0, d.rows - 1), c1: Math.min(a, b), c2: Math.max(a, b) }; }
        else { const [a, b] = body.split(':').map(n => +n - 1); const d = dims(tsi < 0 ? si : tsi); g = { r1: Math.min(a, b), r2: Math.max(a, b), c1: 0, c2: Math.max(0, d.cols - 1) }; }
        const k = (sheet || '') + '!' + body; let color = seen.get(k);
        if (!color) { color = FX_COLORS[seen.size % FX_COLORS.length]; seen.set(k, color); if (g && tsi >= 0) marks.push(Object.assign(g, { si: tsi, color })); }
        html += '<span class="fxr" style="color:' + color + '">' + esc(m[0]) + '</span>'; i += m[0].length; continue;
      }
    }
    html += esc(ch); i++;
  }
  // kullanılan işlevler (en çok 3): Türkçe adı + kısa açıklama
  const fns = []; try { for (const t of X.tokenize(f)) if (t.t === 'func' && X.FN[t.v] && !fns.includes(t.v)) fns.push(t.v); } catch (e) { /* yok */ }
  const cut = s => { s = String(s || ''); return s.length > 90 ? s.slice(0, 88).replace(/\s+\S*$/, '') + '…' : s; };
  let desc = fns.slice(0, 3).map(n => '<b>' + esc(X.FN[n].tr || n) + '</b>: ' + esc(cut(X.FN[n].desc))).join('<br>');
  if (fns.length > 3) desc += '<br>… ve ' + (fns.length - 3) + ' işlev daha';
  if (!desc) { let d = ''; try { d = X.describeFormula(f); } catch (e) { /* yok */ } if (d && !/^Formül: /.test(d)) desc = esc(d); }
  return { disp, html: '=' + html, desc, marks };
}
const fxTipOn = () => { try { return localStorage.getItem('excello-fxtip') !== '0'; } catch (e) { return true; } };
const fxTipSet = on => { try { localStorage.setItem('excello-fxtip', on ? '1' : '0'); } catch (e) { /* yok */ } };

// ---------- adlı tablonun ▾ süzgeci (make filter to table X; Excel'deki gerçek tablolar gibi her tablonun kendi süzgeci) ----------
// İki görünüm de kullanır (klasik: tuvaldeki ▾, modern: başlık hücresindeki ▾). Liste yalnız o tablonun satırlarından (ötekinin değil);
// seçim yalnız o tablonun satırlarını gizler (gizlenen sayfa satırıdır: sayfa süzgeci YA DA herhangi bir tablo süzgeci gizliyorsa gizli).
// t.filter = { crit: { sütun sırası: [görünen metinler] }, colors: { sütun sırası: { kind, val } } }; gizli satırlar t.fr (model.js applyTblFilter).
function tblOf(wb, si, name) { const sh = wb.sheets[si]; return sh && (sh.tables || []).find(q => q.name === name) || null; }
// tablonun satırlarını bir sütuna göre sıralar (yalnız tablonun sütunları taşınır; boşlar sona; formüller satırla kayar)
function tblSort(wb, si, name, c, asc) {
  const t = tblOf(wb, si, name); if (!t) return;
  const X = G.XF, M = G.XM, g = M.tblSpan(wb.sheets[si], t), r0 = t.r + 1, r2 = g.r2; if (r2 <= r0) return;
  const rows = []; for (let r = r0; r <= r2; r++) { const cells = []; for (let k = t.c; k < t.c + t.w; k++) { const x = wb.cell(si, r, k); cells.push(x ? { v: x.v, f: x.f, s: x.s } : null); } rows.push({ r, cells, key: wb.value(si, r, c) }); }
  const pf = M.tblPaintFlags(t);
  rows.sort((a, b) => { const x = a.key, y = b.key, ex = x == null || x === '', ey = y == null || y === ''; if (ex || ey) return ex && ey ? a.r - b.r : ex ? 1 : -1; const k = X.cmp(x, y); return (asc ? k : -k) || a.r - b.r; });
  wb.begin(); wb.snapSheet(si);
  rows.forEach((row, i) => { const r = r0 + i; row.cells.forEach((x, j) => wb.setCell(si, r, t.c + j, x ? { v: x.v, f: x.f != null ? X.shiftFormula(x.f, r - row.r, 0) : null, s: x.s } : null)); });
  wb.recalc(); M.tblPaint(wb, si, t, pf); if (t.filter) wb.applyTblFilter(si, t);
  wb.end(); toast('Sıralandı');
}
function tblFilter(anchor, wb, si, name, c, o) {
  o = o || {};
  const t = tblOf(wb, si, name); if (!t || !t.filter || c < t.c || c >= t.c + t.w) return null;
  const X = G.XF, f = t.filter, off = c - t.c, g = G.XM.tblSpan(wb.sheets[si], t);
  const others = Object.keys(f.crit || {}).filter(k => +k !== off && f.crit[k]).map(k => [t.c + +k, new Set(f.crit[k])]);
  const ocol = Object.keys(f.colors || {}).filter(k => +k !== off && f.colors[k]).map(k => [t.c + +k, f.colors[k]]);
  const map = new Map(), fill = new Map(), font = new Map(); let nb = 0, nd = 0;
  for (let r = t.r + 1; r <= g.r2; r++) {
    if (others.some(([k, set]) => !set.has(wb.display(si, r, k)))) continue;
    if (ocol.some(([k, x]) => wb.shownColor(si, r, k, x.kind) !== (x.val || null))) continue;
    const tx = wb.display(si, r, c), v = wb.value(si, r, c);
    const dt = typeof v === 'number' && X.isDateFormat(wb.numFmt(si, r, c) || '') ? v : undefined;
    if (tx !== '') { nb++; if (dt != null && afYMD(dt)) nd++; }
    let it = map.get(tx); if (!it) map.set(tx, it = { k: tx, n: 0, v, d: dt }); it.n++;
    const cf = wb.shownColor(si, r, c, 'fill'), ct = wb.shownColor(si, r, c, 'font');
    fill.set(cf, (fill.get(cf) || 0) + 1); font.set(ct, (font.get(ct) || 0) + 1);
  }
  const clist = m => [...m].map(([val, n]) => ({ val, n })).sort((a, b) => (a.val == null) - (b.val == null) || b.n - a.n);
  const curC = f.colors && f.colors[off] ? { kind: f.colors[off].kind, val: f.colors[off].val || null } : null;
  const cur = f.crit && f.crit[off] ? new Set(f.crit[off]) : null;
  const has = !!(cur || curC), any = Object.keys(f.crit || {}).length + Object.keys(f.colors || {}).length > 0;
  const head = wb.display(si, t.r, c) || 'Sütun ' + X.colName(c);
  const commit = (fn, msg) => { wb.begin(); wb.snapSheet(si); const tt = tblOf(wb, si, name); if (tt && tt.filter) { fn(tt.filter, tt); wb.applyTblFilter(si, tt); } wb.end(); if (msg) toast(msg); o.after && o.after(); };
  const setCrit = vals => commit(F => { F.crit = F.crit || {}; if (vals) F.crit[off] = vals; else delete F.crit[off]; if (F.colors) delete F.colors[off]; });
  return autoFilter(anchor, { key: 't' + si + ':' + name + ':' + c, title: head + ' · ' + name, items: afSort([...map.values()]), sel: cur,
    dateTree: nd > 0 && nd * 4 >= nb * 3,
    colors: { fill: clist(fill), font: clist(font), cur: curC },
    actions: [
      { text: 'A → Z / Küçükten büyüğe sırala', icon: 'sortA', onClick: () => { tblSort(wb, si, name, c, true); o.after && o.after(); } },
      { text: 'Z → A / Büyükten küçüğe sırala', icon: 'sortD', onClick: () => { tblSort(wb, si, name, c, false); o.after && o.after(); } },
      { text: '“' + head + '” süzgecini kaldır', icon: 'eraser', disabled: !has, onClick: () => setCrit(null) },
      { text: 'Yeniden uygula', icon: 'undo', disabled: !any, onClick: () => commit(() => { }, 'Süzgeç yeniden uygulandı') },
      { text: '«' + name + '» tablosunun süzgecini kaldır', icon: 'x', onClick: () => { wb.begin(); wb.snapSheet(si); const tt = tblOf(wb, si, name); if (tt) { delete tt.filter; delete tt.fr; } wb.end(); toast('«' + name + '» tablosunun süzgeci kaldırıldı'); o.after && o.after(); } }
    ],
    onApply: vals => setCrit(vals),
    onColor: (kind, val) => commit(F => { F.colors = F.colors || {}; if (F.crit) delete F.crit[off]; if (val === undefined) delete F.colors[off]; else F.colors[off] = { kind, val: val || null }; }) });
}
// ---------- Sütunlar penceresi: hangi sütunlar görünsün (gizle / göster) ----------
// Görünümden bağımsız (klasik kullanır; modern de kullanabilir): sütun listesini ve gizli kümeyi kitaptan okur, her değişikliği
// o.apply(yeniGizliKüme) ile ANINDA bildirir (false dönerse reddedildi: ör. hepsi gizlenemez). o: { wb, si, apply(Set) → bool, onClose? }
// Liste: sayfadaki dolu sütunlar + gizli sütunlar; her satırda harf + başlık satırındaki ad (tablo başlığı / ilk metin hücresi).
function colList(wb, si) {
  const sh = wb.sheets[si], d = wb.dims(si), filled = new Set(), names = new Map();
  for (const [k, c] of sh.cells) if (c.f != null || (c.v != null && c.v !== '')) filled.add(k % G.XF.MAXC);
  try { for (const x of tableInfo(wb, si).cols) names.set(x.c, x.name); } catch (e) { }
  let last = d.cols - 1; for (const c of sh.hiddenC) last = Math.max(last, c);
  const out = [];
  for (let c = 0; c <= last; c++) {
    if (!filled.has(c) && !sh.hiddenC.has(c)) continue;
    let name = names.get(c) || '';
    if (!name) for (let r = 0; r < Math.min(d.rows, 60); r++) { const v = wb.value(si, r, c); if (typeof v === 'string' && v.trim()) { name = v.trim(); break; } }
    out.push({ c, letter: G.XF.colName(c), name: name.replace(/\s+/g, ' ').slice(0, 80) });
  }
  return out;
}
function colChooser(o) {
  const wb = o.wb, si = o.si, cols = colList(wb, si);
  const hid = () => wb.sheets[si].hiddenC;
  const q = h('input', { class: 'inp cc-q', type: 'search', placeholder: 'Ara: sütun adı ya da harfi', 'aria-label': 'Sütun ara', autocomplete: 'off', spellcheck: 'false' });
  const info = h('div', { class: 'cc-info' });
  const bAll = h('button', { class: 'btn sm', type: 'button', text: 'Hepsini göster' });
  const bInv = h('button', { class: 'btn sm', type: 'button', text: 'Ters çevir' });
  const bOnly = h('button', { class: 'btn sm primary', type: 'button', text: 'Yalnız bulunanlar', title: 'Aramayla bulunan sütunlar görünsün, ötekiler gizlensin' });
  const list = h('div', { class: 'cc-list', role: 'group', 'aria-label': 'Sütunlar' });
  const rows = cols.map(x => {
    const cb = h('input', { type: 'checkbox' });
    const row = h('label', { class: 'cc-row', title: x.letter + (x.name ? ' · ' + x.name : '') }, cb, h('b', { class: 'cc-l', text: x.letter }), h('span', { class: 'cc-n', text: x.name || '' }));
    cb.addEventListener('change', () => { const next = new Set(hid()); if (cb.checked) next.delete(x.c); else next.add(x.c); apply(next); });
    list.append(row);
    return { x, cb, row, f: foldTr(x.letter + ' ' + x.name) };
  });
  const listed = cols.map(x => x.c);
  const matches = () => { const t = foldTr(q.value.trim()); if (!t) return null; return rows.filter(R => R.f.includes(t) || foldTr(R.x.letter) === t); };
  const sync = () => {
    const H = hid(), m = matches(), ms = m ? new Set(m) : null; let vis = 0;
    for (const R of rows) { R.cb.checked = !H.has(R.x.c); if (R.cb.checked) vis++; R.row.style.display = !ms || ms.has(R) ? '' : 'none'; R.row.classList.toggle('off', !R.cb.checked); }
    info.textContent = cols.length ? cols.length + ' sütundan ' + vis + ' tanesi görünüyor' + (m ? ' · ' + m.length + ' bulundu' : '') : 'Bu sayfada dolu sütun yok.';
    bOnly.style.display = m && m.length ? '' : 'none'; bAll.disabled = !H.size;
  };
  const apply = next => { o.apply(next); sync(); };
  bAll.onclick = () => apply(new Set([...hid()].filter(c => !listed.includes(c))));
  bInv.onclick = () => { const H = hid(), next = new Set(H); for (const c of listed) { if (H.has(c)) next.delete(c); else next.add(c); } apply(next); };
  bOnly.onclick = () => { const m = matches(); if (!m || !m.length) return; const keep = new Set(m.map(R => R.x.c)), next = new Set(hid()); for (const c of listed) { if (keep.has(c)) next.delete(c); else next.add(c); } apply(next); };
  q.addEventListener('input', sync);
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (bOnly.style.display !== 'none') bOnly.click(); } });
  const body = h('div', { class: 'cc' }, q, h('div', { class: 'cc-acts' }, bAll, bInv, bOnly), info, list,
    h('p', { class: 'hint cc-hint', text: 'İşaretli sütunlar görünür; değişiklik hemen uygulanır. Hepsi tek adımda geri alınır (Ctrl+Z). Gizli sütunun yerinde başlıkta ‹› işareti olur: tıklayınca geri gelir.' }));
  sync();
  const d = dialog({ title: icon('columns') + ' Sütunlar', body, cls: 'colchooser', buttons: [{ text: 'Tamam', kind: 'primary', value: true }], onClose: o.onClose });
  setTimeout(() => { if (!matchMedia('(pointer: coarse)').matches) q.focus(); }, 40);
  return d;
}
// sayfanın ▾ başlıkları: { r, c1, c2, name (tablo adı; sayfa süzgecinde null), on(c): o sütunda ölçüt var mı }
function filterHeads(sh) {
  const out = [];
  if (sh.filter) { const f = sh.filter; out.push({ r: f.r1, c1: f.c1, c2: f.c2, name: null, on: c => !!((f.crit && f.crit[c]) || (f.colors && f.colors[c])) }); }
  for (const t of sh.tables || []) if (t.filter) { const F = t.filter; out.push({ r: t.r, c1: t.c, c2: t.c + t.w - 1, name: t.name, on: c => !!((F.crit && F.crit[c - t.c]) || (F.colors && F.colors[c - t.c])) }); }
  return out;
}
G.UI = { icon, $, $$, h, esc, toast, dialog, topDialog, alert, confirm, prompt, popover, closePop, menu, colorPicker, colChooser, colList, autoFilter, closeAutoFilter, afSort, afYMD, tblFilter, tblSort, filterHeads, PALETTE, formulaAutocomplete, floatPlace, fxContext, fxTableInfo: tableInfo, foldTr, seriesDialog, growField, fxInfo, fxTipOn, fxTipSet };
})(window);
