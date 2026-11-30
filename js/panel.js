// Excello ortak sağ panel (G.XP) — klasik ve modern arayüzün ikisi de kullanır.
// ui.js, model.js, formula.js, cmd.js'ten sonra yüklenir. Bütün sınıflar `xp-` önekli (css/panel.css).
// host bağdaştırıcısı: { wb(), si(), ranges(), activeCell(), activate(ad), select(aralık)?, insertText(t), setCell(r,c,t),
//                        refresh(), dock, preview, theme() }
(function (G) {
'use strict';
const U = G.UI, X = G.XF, XM = G.XM;
const XC = () => G.XCMD;
const { h, icon, esc } = U;
const LS = {
  get(k, d) { try { const v = localStorage.getItem('excello.xp.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('excello.xp.' + k, JSON.stringify(v)); } catch (e) { } }
};
const lower = s => String(s == null ? '' : s).toLocaleLowerCase('tr-TR');
const NARROW = '(max-width: 900px)';
const isNarrow = () => matchMedia(NARROW).matches;

// son fare konumu (alt menüyü aynı yerde açmak için)
let lastPt = { x: 120, y: 120 };
document.addEventListener('contextmenu', e => { lastPt = { x: e.clientX, y: e.clientY }; }, true);
document.addEventListener('pointerdown', e => { lastPt = { x: e.clientX, y: e.clientY }; }, true);

// ================= Sekme kaydı =================
const tabs = [];
const panels = [];
function registerTab(t) {
  if (!t || !t.id) return;
  const i = tabs.findIndex(x => x.id === t.id);
  if (i >= 0) tabs[i] = t; else tabs.push(t);
  tabs.sort((a, b) => (a.order || 0) - (b.order || 0));
  panels.forEach(p => p._tabsChanged());
}

// ================= Geçmiş / son sonuç =================
const state = { hist: LS.get('hist', []), lastList: null, lastError: null };
function pushHist(item) {
  state.hist = state.hist.filter(x => x.line !== item.line);
  state.hist.unshift(item); if (state.hist.length > 60) state.hist.length = 60;
  LS.set('hist', state.hist);
  panels.forEach(p => p._softRefresh('hist'));
}

// ================= Panel =================
function mount(host) {
  const dock = host.dock || document.body;
  const root = h('aside', { class: 'xp-panel', 'aria-label': 'Yan panel' });
  const resizer = h('div', { class: 'xp-resize', title: 'Genişliği ayarlamak için sürükleyin' });
  const tabBar = h('div', { class: 'xp-tabs', role: 'tablist' });
  const body = h('div', { class: 'xp-body' });
  const head = h('div', { class: 'xp-head' }, tabBar,
    h('button', { class: 'xp-ib', title: 'Nasıl yazılır?', 'aria-label': 'Nasıl yazılır?', html: icon('info'), onclick: () => help() }),
    h('button', { class: 'xp-ib xp-close', title: 'Paneli kapat', 'aria-label': 'Paneli kapat', html: icon('x'), onclick: () => panel.close() }));
  root.append(resizer, h('div', { class: 'xp-inner' }, head, body));
  dock.append(root);
  const scrim = h('div', { class: 'xp-scrim', onclick: () => panel.close() });
  document.body.append(scrim);

  let cur = LS.get('tab', 'funcs'), open = false;
  const panes = new Map();   // id -> {el, rendered}
  let width = Math.max(280, Math.min(900, LS.get('w', 380)));
  const applyW = () => { root.style.setProperty('--xp-w', width + 'px'); };
  applyW();

  function buildTabs() {
    tabBar.innerHTML = '';
    for (const t of tabs) {
      tabBar.append(h('button', { class: 'xp-tab' + (t.id === cur ? ' on' : ''), role: 'tab', 'data-tab': t.id, title: t.title, onclick: () => show(t.id) },
        h('span', { class: 'xp-tab-ic', html: icon(t.icon || 'list') }), h('span', { class: 'xp-tab-t', text: t.title })));
    }
  }
  function paneOf(id) {
    let p = panes.get(id);
    if (!p) { p = { el: h('div', { class: 'xp-pane', 'data-pane': id }), rendered: false }; panes.set(id, p); body.append(p.el); }
    return p;
  }
  function show(id) {
    if (!tabs.some(t => t.id === id)) id = tabs[0] && tabs[0].id;
    if (!id) return;
    cur = id; LS.set('tab', id);
    tabBar.querySelectorAll('.xp-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === id));
    const t = tabs.find(x => x.id === id);
    for (const [k, p] of panes) p.el.classList.toggle('on', k === id);
    const p = paneOf(id); p.el.classList.add('on');
    if (!p.rendered) { p.rendered = true; try { t.render(p.el, host, panel); } catch (e) { console.error(e); p.el.textContent = 'Sekme açılamadı: ' + e.message; } }
    else if (t.update) { try { t.update(p.el, host, panel); } catch (e) { console.error(e); } }
  }
  function setOpen(v) {
    open = v; LS.set('open', v);
    root.classList.toggle('open', v); dock.classList.toggle('xp-has', v);
    scrim.classList.toggle('show', v && isNarrow());
    if (v) show(cur);
    if (host.onLayout) try { host.onLayout(); } catch (e) { }
  }
  // genişlik sürükleme
  resizer.addEventListener('pointerdown', e => {
    if (isNarrow()) return;
    e.preventDefault(); resizer.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w0 = width; root.classList.add('resizing');
    const mv = ev => { width = Math.max(280, Math.min(Math.round(innerWidth * 0.7), w0 + (x0 - ev.clientX))); applyW(); };
    const up = () => { resizer.removeEventListener('pointermove', mv); resizer.removeEventListener('pointerup', up); root.classList.remove('resizing'); LS.set('w', width); if (host.onLayout) try { host.onLayout(); } catch (e) { } };
    resizer.addEventListener('pointermove', mv); resizer.addEventListener('pointerup', up);
  });
  matchMedia(NARROW).addEventListener && matchMedia(NARROW).addEventListener('change', () => scrim.classList.toggle('show', open && isNarrow()));
  let rT = 0;
  const panel = {
    el: root, host,
    open(id) { if (id) cur = id; setOpen(true); },
    close() { setOpen(false); },
    toggle(id) { if (open && (!id || id === cur)) setOpen(false); else { if (id) cur = id; setOpen(true); } },
    isOpen() { return open; },
    current() { return cur; },
    show(id) { if (!open) this.open(id); else show(id); },
    refresh() {
      clearTimeout(rT);
      rT = setTimeout(() => {
        if (!open) { for (const p of panes.values()) p.stale = true; return; }
        const t = tabs.find(x => x.id === cur); const p = panes.get(cur);
        if (t && p && p.rendered) { if (t.update) { try { t.update(p.el, host, panel); } catch (e) { console.error(e); } } }
      }, 120);
    },
    _tabsChanged() { buildTabs(); },
    _softRefresh(id) { if (open && cur === id) panel.refresh(); }
  };
  buildTabs();
  panels.push(panel);
  infoHost = host;   // Bilgi (F1) bu arayüzün tablosuyla çalışır
  if (LS.get('open', false)) setOpen(true);
  return panel;
}

// ================= Yardım =================
function help() {
  const body = h('div', { class: 'xp-help' });
  body.innerHTML = `
  <p><b>Üç tür giriş var</b> (çubuktaki rozet hangisi olduğunu gösterir):</p>
  <ul>
    <li><b>Formül</b>: <code>=</code> ile başlar. Türkçe ya da İngilizce yazılır: <code>=TOPLA(D2:D15)</code> = <code>=SUM(D2:D15)</code>, <code>=EĞER(D2&gt;5;"Çok";"Az")</code>.</li>
    <li><b>Komut</b>: <code>=</code> olmadan yazılır, Enter ile çalışır, hücreye yazılmaz: <code>list if Adet &gt; 5</code>, <code>new Tutar() all</code>, <code>color red if Durum == "Bitti"</code>.</li>
    <li><b>Değer</b>: geri kalan her şey hücreye yazılır (<code>Ahmet</code>, <code>12,5</code>). Komuta benzeyen bir metni hücreye yazmak için başına <code>'</code> koyun: <code>'new all</code>.</li>
  </ul>
  <p><b>Tırnak kuralı:</b> metin ve tarih tırnaklı (<code>"Aktif"</code>, <code>"2026-11-28"</code> ya da <code>"28.11.2026"</code>), sayı tırnaksız (<code>Adet &gt; 5</code>, <code>Fiyat &lt;= 12,5</code>). <code>and</code> / <code>or</code> / <code>not</code> kullanılabilir.</p>
  <p><b>Sıra serbest:</b> <code>new Tutar() all</code> ile <code>all new Tutar()</code> aynıdır. Sütunlar başlık adıyla (<code>Adet</code>, boşluk yerine <code>_</code>) ya da harfle (<code>D</code>) yazılır.</p>
  <p><b>Zincir:</b> <code>-&gt;</code> adımları sırayla çalıştırır; sonraki adım öncekinin bulduğu satırlarda devam eder: <code>list if Adet &gt; 10 -&gt; color green</code>.</p>
  <p><b>Boru hattı: kaynak → süzgeç → hedef</b> (istediğiniz yere gönderin): <code>list A choose 1,3 append to E name GEREKLİ</code> = A'yı listele, 1. ve 3. öğeyi E sütununun altına «GEREKLİ» başlığıyla ekle.</p>
  <ul>
    <li><b>Kaynak</b>: <code>list A, C</code> · <code>copy A</code> · <code>A …</code> (sütun adıyla başlamak yeter) · ifade: <code>list A * 1.2</code>, <code>copy Adet * Fiyat</code>, <code>list upper(Ürün)</code> · fonksiyon: <code>Tutar() to G</code>, <code>list A apply Fonk()</code>.</li>
    <li><b>Süzgeç</b>: <code>rows 5:15</code> (sayfa satırı) · <code>if</code> / <code>choose if</code> / <code>Tarih &gt; 30.11.2026</code> · <code>unique</code> · <code>sort Tutar desc</code> · <code>top 3 Tutar</code> / <code>bottom 2 Fiyat</code> · <code>choose 1,3</code> / <code>2:5</code> / <code>first 3</code> (sonucun SIRA numarası) · yalın <code>choose</code> = işaretli seçim listesi. <code>value</code> (<code>değer</code>) = ilk kaynak sütunun değeri.</li>
    <li><b>Hedef</b>: <code>to E</code> (başlığın altından; dolu hücre varsa sorar) · <code>append to E</code> (son dolu hücrenin altına) · <code>to E5</code> · <code>to Sayfa2!E</code> · <code>to Sayfa2</code> · <code>new</code> · hedef yazmazsanız boş ve tablo dışındaki etkin hücre. <code>name Başlık</code> başlığı yazar, <code>link</code> canlı bağlantı formülü yazar, <code>color green</code> yazılan hücreleri boyar.</li>
    <li><b>Grafik:</b> <code>graph x Ürün, y Tutar to K1</code> · çoklu seri <code>y Adet, Tutar</code> ya da <code>y D y1 F</code> · tür <code>pie</code> · <code>name Başlık</code> · <code>size 8x15</code>. <b>Görsel:</b> <code>add pic to K2</code> (<code>size 300x200</code>, <code>fit</code>, <code>from clipboard</code>).</li>
    <li><b>Sıra serbest</b>; uygulama sırası hep aynıdır: kaynak → rows → koşullar → unique → sort → top/bottom → choose 1,3 → dönüşüm → hedef + name → color. Süzgeçler KAYNAK değerine bakar; dönüşmüş sonuca göre süzmek için <code>-&gt;</code> ile ikinci adım yazın. Yazım hatasında «Düzelt» düğmesi çıkar.</li>
  </ul>
  <p><b>Fonksiyon (def):</b> panelde <i>Fonksiyonlar</i> sekmesinde yazılır. Ad = hedef sütun, parametreler = girdi sütunları: <code>def Tutar(Adet, Fiyat): return Adet * Fiyat</code>. Çalıştırmak için çubuğa <code>Tutar()</code> yazın.</p>
  <p><b>Seçimden:</b> Ctrl ile hücre / sütun seçip sağ tık → <i>Seçilenlerden Formül Oluştur</i>.</p>
  <p><b>Formülü bütün sütuna uygula:</b></p>
  <ul>
    <li><b>Sütuna uygula</b>: tablo satırına <code>=D7*E7</code> yazıp Enter → çıkan bildirimde <i>Bütün sütuna uygula</i>; ya da Formüller kartında / şeritte <i>Doldur → Sütuna uygula</i> (etkin hücredeki formül tablonun tüm veri satırlarına, başlık ve özet satırı hariç).</li>
    <li><b>to</b>: <code>=D2*E2 to F</code> formülü F sütununun tüm veri satırlarına yazar; <code>to Net</code> başlık adıyla, <code>to Yeni_Ad</code> tablonun sağına yeni sütun açar, <code>to Net rows 5:15</code> · <code>rows 2, 7, 12</code> · <code>rows first 10</code> yalnız o satırlara.</li>
    <li><b>Ctrl+Enter</b>: yazdığınızı seçili bütün hücrelere (Ctrl ile seçilen parçalar dahil) yazar; formül her hücreye göre kayar.</li>
    <li><b>Doldurma tutamacına çift tık</b>: seçimi tablonun son veri satırına kadar aşağı doldurur.</li>
    <li><b>Formülü yaz → Ctrl ile seç</b>: formüllü hücreyi seçin, Ctrl ile diğer hücreleri / sütunu ekleyin, sağ tık → <i>İlk hücredeki formülü seçilenlere uygula</i>. Tek hücre kopyalayıp (Ctrl+C) çoklu seçime Ctrl+V de her parçaya yapıştırır.</li>
  </ul>
  <p>Her komut tek adımda geri alınır (Ctrl+Z).</p>`;
  U.dialog({ title: icon('info') + ' Nasıl yazılır?', body, wide: true, cls: 'xp-helpdlg', buttons: [{ text: 'Tamam', kind: 'primary', value: true }] });
}

// ================= Bilgi (?) · F1: komut sözlüğü, örnekler gerçekten çalıştırılarak =================
// Girdiler motorun sözlüğünden (XCMD.CARDS: sözlük `W(` + tarif `K(` girdileri; klasik formül kartları hariç) okunur: motora yeni
// sözcük / tarif eklenince burada kendiliğinden görünür. Her girdinin örneği minik örnek tabloda (XCMD.sample, örnek formül sütunları
// atılmış) motorla GERÇEKTEN çalıştırılır; önce → sonra tablosu (değişen hücreler işaretli) ya da liste / grafik gösterilir. Örnek
// çalışmazsa girdi gizlenmez: motorun hata iletisi görünür. "Dene" kullanıcının tablosunda ön izlemeyle çalışır (onaysız yazmaz).
let infoHost = null, infoDlg = null, infoSeq = 0;
const INFO_IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAYAAAD+Bd/7AAAAE0lEQVR42mP8z8DwnwEJMDIwAAAiNgYBVlJd8QAAAABJRU5ErkJggg==';
// örnek görsel: tanınır minik manzara (gök, güneş, tepeler); çizilemezse düz PNG
let infoImgUrl = null;
function infoImg() {
  if (infoImgUrl) return infoImgUrl;
  try {
    const cv = document.createElement('canvas'); cv.width = 80; cv.height = 60; const x = cv.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 60); g.addColorStop(0, '#38bdf8'); g.addColorStop(1, '#e0f2fe'); x.fillStyle = g; x.fillRect(0, 0, 80, 60);
    x.fillStyle = '#fbbf24'; x.beginPath(); x.arc(60, 16, 8, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#22c55e'; x.beginPath(); x.moveTo(0, 60); x.lineTo(0, 42); x.quadraticCurveTo(22, 24, 46, 44); x.quadraticCurveTo(64, 34, 80, 40); x.lineTo(80, 60); x.fill();
    x.fillStyle = '#15803d'; x.beginPath(); x.moveTo(0, 60); x.lineTo(0, 52); x.quadraticCurveTo(40, 40, 80, 54); x.lineTo(80, 60); x.fill();
    infoImgUrl = cv.toDataURL('image/png');
  } catch (e) { infoImgUrl = INFO_IMG; }
  return infoImgUrl;
}
// «Bütün yazımlar»: girdinin her geçerli yazımı + kısa sonucu (motorun kartındaki c.uses; testte hepsi gerçekten çalıştırılır)
function usesBox(c, onPick) {
  if (!c.uses || !c.uses.length) return null;
  return h('div', { class: 'xi-uses' }, h('small', { class: 'xi-uses-h', text: 'Bütün yazımlar (' + c.uses.length + ') · tıklayınca çubuğa yazılır' }),
    ...c.uses.map(u => h('div', { class: 'xi-use' },
      h('code', { class: 'xi-use-c', tabindex: '0', role: 'button', title: 'Çubuğa yaz', text: u[0], onclick: () => onPick(u[0]), onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); onPick(u[0]); } } }),
      u[1] ? h('span', { class: 'xi-use-o', text: '→ ' + u[1] }) : null)));
}
function infoCards() { return ((XC() && XC().CARDS) || []).filter(c => !(c.kind === 'formula' && !c.dict)); }
function infoGroup(c) { return c.dict ? String(c.cat || '').replace(/^Sözlük\s*·\s*/, '') : 'Tarif · ' + c.cat; }
const firstSentence = s => { s = String(s || ''); const m = /^.*?[.!?](?=\s|$)/.exec(s); return m ? m[0] : s; };
function infoBook() {
  const wb = XC().sample(), sh = wb.sheets[0];
  for (const k of [...sh.cells.keys()]) if (XM.kc(k) >= 10) sh.cells.delete(k);   // M:N örnek formül sütunları: tablo minik kalsın
  delete sh.colW[12]; delete sh.colW[13];
  wb.recalc(); wb.undoS = []; wb.redoS = []; wb.dirty = false;
  return wb;
}
const defName = t => (/^\s*def\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(t) || [])[1] || '';
// örneği örnek kitabın kopyasında çalıştırır → { ok, error, before, after, res, how }
const infoCache = new Map();
async function infoRun(c) {
  const key = c.id + '\u0001' + c.template;
  if (infoCache.has(key)) return infoCache.get(key);
  const t = String(c.template || ''), before = infoBook(); infoBlankTargets(before, t);
  const after = cloneBook(before);
  const opts = { si: 0, overwrite: true,
    choose: async b => { let r = null; try { r = b.search('Kalem'); if (!r || !(r.rows || []).length) r = b.search(''); } catch (e) { r = null; } const rows = r && r.rows ? r.rows.slice(0, 1).map(x => x.row) : []; return rows.length ? { term: 'Kalem', rows } : null; },
    pick: async i => [1, Math.min(3, Math.max(1, (i && i.total) || 3))].filter((v, k, a) => a.indexOf(v) === k),
    pickImage: async () => [{ data: infoImg(), ext: 'png', w: 80, h: 60, name: 'örnek görsel' }],
    confirm: async () => true };
  let out;
  try {
    if (c.kind === 'def' || XC().isDef(t)) {
      const n = defName(t);
      after.code = upsertDef(after.code || '', t.trim());
      const res = n ? await XC().run(after, n + '()', opts) : { ok: false, error: 'def adı okunamadı' };
      out = { ok: !!res.ok, error: res.error, res, how: 'Fonksiyon eklenip ' + n + '() çalıştırıldı' };
    } else if (t[0] === '=') {
      const plan = XC().formulaTo ? XC().formulaTo(t, after, 0) : null;
      if (plan && plan.ok) { XC().applyFormulaTo(after, 0, plan); after.recalc(); out = { ok: true, res: { messages: [plan.cells.length + ' satıra formül yazıldı (' + plan.letter + ')'] }, how: 'Formül sütuna uygulandı' }; }
      else if (plan && !plan.ok) out = { ok: false, error: plan.error };
      else { after.patchCell(0, 1, 10, { f: X.toStore(t.slice(1)), v: null }); after.recalc(); out = { ok: true, res: { messages: ['K2 = ' + after.display(0, 1, 10)] }, how: 'Formül K2 hücresine yazıldı' }; }
    } else {
      const res = await XC().run(after, t, opts);
      out = { ok: !!res.ok, error: res.error, res };
    }
  } catch (e) { out = { ok: false, error: 'Beklenmeyen hata: ' + (e && e.message || e) }; }
  out.before = before; out.after = after;
  infoCache.set(key, out);
  return out;
}
// örnek tabloda örneğin çağırdığı fonksiyonun sütunu (ör. Tutar) zaten dolu: önce → sonra boş görünmesin diye o sütun boşaltılır
function infoBlankTargets(wb, t) {
  const names = new Set(); const n = defName(t); if (n) names.add(n);
  for (const m of String(t).replace(/^\s*def\s[^\n]*/i, '').matchAll(/([\p{L}_][\p{L}\p{N}_]*)\s*\(\s*\)/gu)) names.add(m[1]);
  if (!names.size) return;
  const sh = wb.sheets[0]; let cols = []; try { cols = XC().columns(wb, 0); } catch (e) { cols = []; }
  const want = new Set([...names].map(x => fold(x)));
  for (const c of cols) {
    if (!c.header || !want.has(fold(String(c.header)))) continue;
    for (const [k, x] of [...sh.cells]) if (XM.kc(k) === c.index && XM.kr(k) > 0) { if (x.s) sh.cells.set(k, { v: null, f: null, s: x.s }); else sh.cells.delete(k); }
  }
  wb.recalc();
}
// açık zeminli hücrede (koyu temada da) okunur yazı rengi
let colorCtx = null;
function inkFor(bg) {
  try {
    colorCtx = colorCtx || document.createElement('canvas').getContext('2d');
    colorCtx.fillStyle = '#000'; colorCtx.fillStyle = String(bg);
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colorCtx.fillStyle); if (!m) return null;
    const [r, g, b] = m.slice(1).map(x => parseInt(x, 16));
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#18181b' : '#fafafa';
  } catch (e) { return null; }
}
// minik tablo: başlık satırı + verilen satırlar, verilen sütunlar; mark: 'r,c' → sınıf
function miniTbl(wb, si, rows, cols, mark, strike) {
  const tbl = h('table', { class: 'xi-tbl' });
  let hr = 0; try { const T = XC().table(wb, si); if (T && T.hr >= 0) hr = T.hr; } catch (e) { }
  tbl.append(h('thead', null, h('tr', null, h('th', { class: 'xi-rn' }), ...cols.map(c => h('th', { text: X.colName(c) })))));
  const tb = h('tbody'); let prev = null;
  // hücreye bağlı görseller: bağlı oldukları hücrede küçük resim (grafik örneklerindeki gibi gerçekten görünür)
  const pics = new Map(); ((wb.sheets[si] && wb.sheets[si].images) || []).forEach(im => { const k = im.row + ',' + im.col; if (!pics.has(k)) pics.set(k, im); });
  for (const r of [hr].concat(rows.filter(x => x !== hr))) {
    if (prev != null && r > prev + 1 && prev !== hr) tb.append(h('tr', { class: 'xi-gap' }, h('td', { colspan: cols.length + 1, text: '⋯' })));
    prev = r;
    const tr = h('tr', { class: (r === hr ? 'xi-hr' : '') + (strike && strike.has(r) ? ' xi-strike' : '') }, h('th', { class: 'xi-rn', text: String(r + 1) }));
    for (const c of cols) {
      let txt = ''; try { const v = wb.value(si, r, c); txt = v == null || v === '' ? '' : wb.display(si, r, c); } catch (e) { txt = ''; }
      const cell = wb.cell(si, r, c), st = (cell && cell.s) || {};
      const td = h('td', { text: txt.length > 22 ? txt.slice(0, 21) + '…' : txt, title: txt });
      if (st.bg) { td.style.background = st.bg; const ink = st.fc ? null : inkFor(st.bg); if (ink) td.style.color = ink; }
      if (st.fc) td.style.color = st.fc; if (st.b || r === hr) td.style.fontWeight = '700';
      let v = null; try { v = wb.value(si, r, c); } catch (e) { }
      if (typeof v === 'number') td.classList.add('n');
      const k = mark && mark.get(r + ',' + c); if (k) td.classList.add(k);
      const im = pics.get(r + ',' + c);
      if (im && im.data) {
        const nm = im.alt || 'görsel', sz = im.w > 0 && im.h > 0 ? ' · ' + im.w + ' x ' + im.h + ' piksel' : ' · hücreye sığar';
        td.classList.add('xi-pic'); td.title = 'Görsel: ' + nm + sz;
        td.prepend(h('img', { class: 'xi-img', src: im.data, alt: nm, style: im.w > 0 && im.h > 0 ? { aspectRatio: im.w + ' / ' + im.h } : null }));
      }
      tr.append(td);
    }
    tb.append(tr);
  }
  tbl.append(tb);
  return h('div', { class: 'xi-tw' }, tbl);
}
// örnek metnindeki sütunlar (başlık adı / harf / adres)
function refCols(wb, si, text) {
  const out = new Set(); let cols = []; try { cols = XC().columns(wb, si); } catch (e) { cols = []; }
  const by = new Map(cols.filter(c => c.header).map(c => [fold(String(c.header).replace(/\s+/g, '_')), c.index]));
  const s = String(text || '').replace(/"(?:[^"\\]|\\.)*"/g, ' ');
  for (const m of s.matchAll(/(?:[\p{L}_][\p{L}\p{N}_]*!)?([\p{L}_][\p{L}\p{N}_]*)/gu)) {
    if (/!/.test(m[0])) continue;   // başka sayfanın sütunu
    const w = m[1], k = by.get(fold(w));
    if (k != null) { out.add(k); continue; }
    const a = /^([A-Z]{1,2})(\d*)$/.exec(w); if (a) out.add(X.colIndex(a[1]));
  }
  return [...out].filter(c => c >= 0 && c < 30);
}
// görsel farkı (hücre farkına girmez): sayfa başına eklenen / kaldırılan / taşınan-boyutlanan görsellerin hücreleri + kısa özet
function picDiff(B, A) {
  const out = { n: 0, sheets: [], text: '' }; let add = 0, del = 0, chg = 0; const at = [];
  const key = im => [im.row, im.col, im.w || 0, im.h || 0, im.data && im.data.length, im.alt || ''].join('|');
  A.sheets.forEach((s, si) => {
    const bi = B.sheetIndex(s.name), before = bi >= 0 ? (B.sheets[bi].images || []) : [], after = s.images || [];
    const bk = new Map(before.map(im => [key(im), im])), ak = new Set(after.map(key)), cells = [];
    after.forEach(im => { if (bk.has(key(im))) return; const was = before.find(x => x.data === im.data && x.alt === im.alt && !ak.has(key(x))); if (was) chg++; else { add++; at.push(X.addr(im.row, im.col)); } cells.push([im.row, im.col]); });
    before.forEach(im => { if (ak.has(key(im)) || after.some(x => x.data === im.data && x.alt === im.alt && !bk.has(key(x)))) return; del++; cells.push([im.row, im.col]); });
    if (cells.length) out.sheets.push({ si, cells });
  });
  out.n = add + del + chg;
  out.text = [add ? add + ' görsel eklendi' + (at.length ? ' (' + at.slice(0, 3).join(', ') + ')' : '') : '', chg ? chg + ' görsel taşındı / boyutlandı' : '', del ? del + ' görsel kaldırıldı' : ''].filter(Boolean).join(', ');
  return out;
}
function infoView(c, o) {
  const box = h('div', { class: 'xi-run' });
  if (!o.ok) { box.append(h('div', { class: 'xi-err', role: 'alert' }, h('b', { text: 'Örnek bu tabloda çalışmadı: ' }), String(o.error || 'bilinmeyen hata'))); return box; }
  const res = o.res || {}, msgs = (res.messages || []).filter(Boolean);
  if (o.how || msgs.length) box.append(h('div', { class: 'xi-msg' }, o.how ? h('b', { text: o.how + (msgs.length ? ': ' : '') }) : null, msgs.join(' ')));
  const B = o.before, A = o.after;
  if (res.list) {
    const L = res.list, heads = L.headers || [], rows = (L.rows || []).slice(0, 6);
    const tbl = h('table', { class: 'xi-tbl' }, h('thead', null, h('tr', null, h('th', { class: 'xi-rn', text: '#' }), ...heads.map(x => h('th', { text: String(x) })))),
      h('tbody', null, ...rows.map((r, i) => h('tr', null, h('th', { class: 'xi-rn', text: String((L.rowNumbers && L.rowNumbers[i]) || i + 1) }), ...r.map(v => { const s = v == null ? '' : typeof v === 'number' ? X.formatValue(v, Number.isInteger(v) ? '#,##0' : '#,##0.##') : String(v && v.text != null ? v.text : v); return h('td', { class: typeof v === 'number' ? 'n' : '', text: s.length > 22 ? s.slice(0, 21) + '…' : s }); })))));
    const n = (L.rows || []).length;
    box.append(h('div', { class: 'xi-ba xi-one' }, h('div', { class: 'xi-side' }, h('small', { class: 'xi-cap', text: 'Sonuç listesi (' + n + ' satır' + (n > 6 ? ', ilk 6' : '') + ') · tablo değişmez' }), h('div', { class: 'xi-tw' }, tbl))));
    return box;
  }
  const d = diffBooks(B, A), pd = picDiff(B, A);
  const charts = (res.charts || []).map(ch => { const k = A.sheetIndex(ch.sheet); const spec = k < 0 ? null : (A.sheets[k].charts || []).find(q => q.id === ch.id); let data = null; try { data = spec && G.XC ? G.XC.extract(A, k, spec) : null; } catch (e) { data = null; } return data ? { spec, data } : null; }).filter(Boolean);
  if (!d.total && !pd.n && !charts.length) {
    // yine de örneğin baktığı sütunlar görünsün (neden değişmediği anlaşılsın)
    let cols = refCols(A, 0, c.template); if (cols.length && cols[0] !== 0) cols.unshift(0); cols = cols.slice(0, 7);
    box.append(h('div', { class: 'xi-side' }, h('small', { class: 'xi-cap', text: 'Tabloda değişen hücre yok' + (cols.length ? ' · örnek tablonun ilgili sütunları' : '') }), cols.length ? miniTbl(A, 0, [1, 2, 3, 4], cols) : null));
    return box;
  }
  if (d.total || pd.n) {
    const ps0 = pd.sheets[0];
    const s = d.sheets.find(x => x.si === A.active) || d.sheets[0] || (ps0 ? { name: A.sheets[ps0.si].name, si: ps0.si, isNew: false, ranges: [] } : null);
    if (s) {
      const asi = s.si, bsi = s.isNew ? -1 : B.sheetIndex(s.name);
      const ch = new Set(); const chRows = new Set(), chCols = new Set();
      for (const g of s.ranges) for (let r = g.r1; r <= g.r2 && ch.size < 4000; r++) for (let cc = g.c1; cc <= g.c2 && ch.size < 4000; cc++) { ch.add(r + ',' + cc); chRows.add(r); chCols.add(cc); }
      const ps = pd.sheets.find(x => x.si === asi);   // eklenen / taşınan / boyutlanan görseller: hücreleri değişmiş sayılır
      if (ps) ps.cells.forEach(([r, cc]) => { ch.add(r + ',' + cc); chRows.add(r); chCols.add(cc); });
      const stepRows = new Set(); (res.steps || []).forEach(x => (x.rows || []).forEach(r => { if (typeof r === 'number') stepRows.add(r - 1); }));
      let cols = s.isNew ? [] : [...new Set([...chCols].concat(refCols(B, bsi >= 0 ? bsi : 0, c.template)))].sort((a, b) => a - b);
      if (s.isNew) { const dm = A.dims(asi); for (let k = 0; k < Math.min(6, dm.cols); k++) cols.push(k); }
      if (!cols.length) cols = [0, 1, 2, 3];
      if (cols[0] !== 0 && cols.length < 7) cols.unshift(0);
      const keep = [...chCols].filter(x => cols.includes(x)); while (cols.length > 7) { const i = cols.findIndex(x => !keep.includes(x) && x !== 0); cols.splice(i >= 0 ? i : cols.length - 1, 1); }
      let rows = [...chRows].filter(r => r > 0).sort((a, b) => a - b);
      if (!rows.length) rows = [...stepRows].filter(r => r > 0).sort((a, b) => a - b);
      if (!rows.length) rows = [1, 2, 3, 4];
      const more = rows.length > 6 ? rows.length - 6 : 0; rows = rows.slice(0, 6);
      const isDel = (res.steps || []).some(x => x.kind === 'del' || x.kind === 'move');
      const mk = new Map(); ch.forEach(k => mk.set(k, 'xi-ch'));
      const bmk = new Map(); ch.forEach(k => bmk.set(k, 'xi-will'));
      const strike = isDel ? new Set([...stepRows]) : null;
      const left = bsi >= 0 ? miniTbl(B, bsi, rows, cols, bmk, strike) : h('div', { class: 'xi-tw xi-none', text: '«' + s.name + '» sayfası henüz yok' });
      const right = miniTbl(A, asi, rows, cols, mk);
      box.append(h('div', { class: 'xi-ba' },
        h('div', { class: 'xi-side' }, h('small', { class: 'xi-cap', text: 'Önce · ' + (bsi >= 0 ? B.sheets[bsi].name : s.name) }), left),
        h('div', { class: 'xi-arrow', 'aria-hidden': 'true', text: '→' }),
        h('div', { class: 'xi-side' }, h('small', { class: 'xi-cap', text: 'Sonra · ' + s.name + (s.isNew ? ' (yeni sayfa)' : '') + ' · ' + [d.cells || d.newRows || d.newCols || d.newSheets.length || d.removed.length || !pd.n ? diffSummary(d) : '', pd.text].filter(Boolean).join(', ') + (more ? ' · ' + more + ' satır daha' : '') }), right)));
    }
  }
  for (const cht of charts.slice(0, 1)) {
    const round = /pie|doughnut/.test(cht.spec.type || ''), w = 320, hh = round ? 240 : 190, cv = h('canvas', { class: 'xi-chart', role: 'img', 'aria-label': 'Grafik', style: { width: w + 'px', height: hh + 'px' } });
    box.append(h('div', { class: 'xi-side' }, h('small', { class: 'xi-cap', text: 'Grafik (' + (cht.spec.type || 'column') + ')' }), cv));
    const dark = document.documentElement.classList.contains('dark');
    setTimeout(() => { try { G.XC.draw(cv, Object.assign({}, cht.spec, { w, h: hh }), cht.data, dark ? { bg: '#18181b', fg: '#e4e4e7', muted: '#a1a1aa', grid: '#3f3f46' } : null); } catch (e) { console.warn(e); } }, 0);
  }
  return box;
}
// "Dene": kullanıcının tablosunda, ön izlemeyle (klasikte de); def / formül→sütun kopyada denenir, onaylanınca yazılır
async function infoTry(host, c) {
  const t = String(c.template || '');
  if (c.kind === 'def' || XC().isDef(t)) {
    const n = defName(t), wb = host.wb();
    const copy = cloneBook(wb); copy.code = upsertDef(copy.code || '', t.trim());
    const r = n ? await XC().run(copy, n + '()', { si: host.si() }) : { ok: false, error: 'def adı okunamadı' };
    if (!r.ok) { showError(r.error || 'Çalışmadı', n + '()'); return r; }
    if (!(await confirmPreview({ title: n + '() — fonksiyon eklenip çalıştırılsın mı?', before: wb, after: copy, note: (r.messages || []).join(' ') }))) { U.toast('Vazgeçildi; tabloya bir şey yazılmadı'); return null; }
    wb.code = upsertDef(wb.code || '', t.trim()); wb.dirty = true;
    const r2 = await XC().run(wb, n + '()', { si: host.si(), overwrite: true });
    report(host, n + '()', r2, false, {}); panels.forEach(p => p.refresh()); return r2;
  }
  if (t[0] === '=') {
    const wb = host.wb(), plan = XC().formulaTo ? XC().formulaTo(t, wb, host.si()) : null;
    if (!plan) { host.insertText(t); U.toast('Formül çubuğa yazıldı: hücreyi seçip Enter'); return null; }
    if (!plan.ok) { showError(plan.error, t); return null; }
    const copy = cloneBook(wb); XC().applyFormulaTo(copy, host.si(), XC().formulaTo(t, copy, host.si())); copy.recalc();
    if (!(await confirmPreview({ title: t, before: wb, after: copy }))) { U.toast('Vazgeçildi; tabloya bir şey yazılmadı'); return null; }
    XC().applyFormulaTo(wb, host.si(), plan); try { host.refresh(); } catch (e) { } return { ok: true };
  }
  const ph = Object.assign(Object.create(host), { preview: true });
  return runCommand(ph, t);
}
// imleçteki sözcüğün girdisi (F1 bağlamı): çubuk / hücre düzenleyicisi
function infoContext() {
  const a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA)$/.test(a.nodeName) || a.selectionStart == null) return null;
  const v = a.value, p = a.selectionStart, L = v.slice(0, p), R = v.slice(p);
  if (!XC() || !XC().wordInfo) return null;
  // imleçteki sözcük; sözlükte yoksa (sütun adı, sayı, boşluk) soldaki en yakın sözlük sözcüğü (ör. "Adet" → if)
  const words = [...(L + ((/^[\p{L}\p{N}_]*/u.exec(R) || [''])[0])).replace(/"(?:[^"\\]|\\.)*"?/g, ' ').matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)].map(m => m[0]);
  for (let i = words.length - 1; i >= 0; i--) {
    let c = null; try { c = XC().wordInfo(words[i]); } catch (e) { c = null; }
    if (c) return c.id;
  }
  return null;
}
function info(host, o) {
  host = host || infoHost; o = o || {};
  if (!host) return null;
  if (infoDlg && infoDlg.back.isConnected) { const q = infoDlg.body.querySelector('.xi-q'); if (o.focus) infoDlg.focusId(o.focus); else if (q) q.focus(); return infoDlg; }
  hideFloating();
  const back = document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.nodeName) ? document.activeElement : null;   // kapanınca yazmaya buradan devam
  const cards = infoCards();
  const root = h('div', { class: 'xi-root' });
  const q = h('input', { class: 'inp xi-q', type: 'search', placeholder: 'Ara: list, renk, lookup, sonra, sil…', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Bilgide ara', value: o.query || '' });
  const cnt = h('small', { class: 'xi-cnt' });
  const chips = h('div', { class: 'xi-chips', role: 'tablist', 'aria-label': 'Gruplar' });
  const listId = 'xi-list-' + (++infoSeq);
  const list = h('div', { class: 'xi-list', id: listId, role: 'tabpanel', 'aria-label': 'Girdiler' });
  if (o.mine && G.XFIX) root.append(mineSec(host, o.mine, () => d));
  root.append(h('div', { class: 'xi-top' }, h('span', { class: 'xi-qi', html: icon('search') }), q, cnt), chips,
    h('p', { class: 'xi-lead', html: 'Her örnek aşağıdaki minik örnek tabloda <b>gerçekten çalıştırıldı</b>: soldaki tablo önce, sağdaki sonra. <b>Dene</b> sizin tablonuzda ön izlemeyle çalışır (onaylamadan yazmaz). F1: imleçteki sözcüğün girdisi · Enter: ilk sonuca geç.' }), list);
  const groups = [...new Set(cards.map(infoGroup))];
  let grp = 'Tümü';
  // grup çipleri tek Tab durağı (roving tabindex): ←/→ · Home/End gezer, Enter / Boşluk seçer; Tab doğrudan girdilere geçer
  const chipEls = () => [...chips.querySelectorAll('.xi-chip')];
  const setGrp = g => { grp = g; chipEls().forEach(b => { const on = b.dataset.g === g; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; }); };
  ['Tümü'].concat(groups).forEach(g => chips.append(h('button', { class: 'xi-chip' + (g === grp ? ' on' : ''), type: 'button', role: 'tab', 'aria-controls': listId, 'aria-selected': g === grp ? 'true' : 'false', tabindex: g === grp ? '0' : '-1', 'data-g': g, text: g,
    onclick: e => { setGrp(g); draw(); e.currentTarget.focus(); } })));
  chips.addEventListener('keydown', e => {
    const all = chipEls(), i = all.indexOf(document.activeElement); if (i < 0) return;
    const k = e.key, n = all.length;
    const j = k === 'ArrowRight' ? (i + 1) % n : k === 'ArrowLeft' ? (i - 1 + n) % n : k === 'Home' ? 0 : k === 'End' ? n - 1 : -1;
    if (j < 0) return;
    e.preventDefault(); e.stopPropagation();
    all.forEach((b, x) => { b.tabIndex = x === j ? 0 : -1; }); all[j].focus(); all[j].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  // gruptan çıkınca Tab durağı yeniden seçili çipte (geri dönünce seçili gruptan başlanır)
  chips.addEventListener('focusout', e => { if (!chips.contains(e.relatedTarget)) chipEls().forEach(b => { b.tabIndex = b.dataset.g === grp ? 0 : -1; }); });
  const io = G.IntersectionObserver ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); fill(e.target); } }), { root: null, rootMargin: '300px' }) : null;
  const byId = new Map(cards.map(c => [c.id, c]));
  function fill(el) {
    if (el._filled) return; el._filled = true;
    const c = byId.get(el.dataset.id), slot = el.querySelector('.xi-slot'); if (!c || !slot) return;
    slot.classList.add('xi-busy'); slot.textContent = 'Örnek çalıştırılıyor…';
    infoRun(c).then(o2 => { slot.classList.remove('xi-busy'); slot.textContent = ''; slot.append(infoView(c, o2)); el.classList.toggle('xi-bad', !o2.ok); el.dataset.ok = o2.ok ? '1' : '0'; })
      .catch(e => { slot.classList.remove('xi-busy'); slot.textContent = 'Örnek çalıştırılamadı: ' + (e && e.message || e); el.dataset.ok = '0'; el.classList.add('xi-bad'); });
  }
  function entry(c) {
    const syn = c.syn ? h('em', { class: 'xi-syn', text: c.syn }) : null;
    const ex = String(c.template || ''), multi = /\n/.test(ex);
    const code = c.kind === 'def' ? h('pre', { class: 'xi-code', html: ex.split('\n').map(hlPyLine).join('\n') })
      : ex[0] === '=' ? h('pre', { class: 'xi-code', text: ex }) : h('pre', { class: 'xi-code' + (multi ? ' ml' : ''), html: hlCommand(ex).html });
    const rest = String(c.desc || '').slice(firstSentence(c.desc).length).trim();
    const more = rest || c.ex2 ? h('details', { class: 'xi-more' }, h('summary', { text: 'Ayrıntı' }), rest ? h('p', { text: rest }) : null, c.ex2 ? h('p', null, h('small', { text: 'Ayrıca: ' }), h('code', { text: c.ex2 })) : null) : null;
    const uses = usesBox(c, ex2 => { if (XC().isDef(ex2)) { copyText(ex2); U.toast('✓ Kopyalandı (Fonksiyonlar sekmesine yapıştırın)'); } else { d.close(null); host.insertText(ex2); } });
    const acts = h('div', { class: 'xi-acts' },
      h('button', { class: 'xp-btn sm primary', type: 'button', 'data-act': 'try', title: 'Tablonuzda ön izlemeyle dener; onaylamadan yazmaz', onclick: async () => { d.hide(true); let r = null; try { r = await infoTry(host, c); } catch (e) { console.error(e); } if (!d.back.isConnected) return; if (r && (r.ok || !r.cancelled)) d.close(null); else d.hide(false); } }, h('span', { html: icon('eye') }), 'Dene'),
      c.kind !== 'def' ? h('button', { class: 'xp-btn sm', type: 'button', 'data-act': 'bar', onclick: () => { d.close(null); host.insertText(ex); } }, h('span', { html: icon('plus') }), 'Çubuğa yaz') : null,
      h('button', { class: 'xp-btn sm', type: 'button', 'data-act': 'copy', onclick: () => { copyText(ex); U.toast('✓ Kopyalandı'); } }, h('span', { html: icon('copy') }), 'Kopyala'));
    const el = h('article', { class: 'xi-e', 'data-id': c.id },
      h('div', { class: 'xi-h' }, h('span', { class: 'xi-k k-' + (c.kind || 'command'), text: c.kind === 'def' ? 'def' : ex[0] === '=' ? 'fx' : '›_' }), h('b', { class: 'xi-t', text: c.title }), syn),
      h('p', { class: 'xi-s', text: firstSentence(c.desc) }), code, uses, more, h('div', { class: 'xi-slot' }), acts);
    if (io) io.observe(el); else setTimeout(() => fill(el), 0);
    return el;
  }
  function draw() {
    list.innerHTML = '';
    const ql = q.value.trim();
    let vis = cards.filter(c => (grp === 'Tümü' || infoGroup(c) === grp) && cardScore(c, ql) < 9);
    if (ql) vis = vis.slice().sort((a, b) => cardScore(a, ql) - cardScore(b, ql));
    cnt.textContent = vis.length + ' girdi';
    if (!vis.length) { list.append(h('p', { class: 'xi-muted', text: '«' + ql + '» için girdi yok. Başka bir sözcük deneyin (Türkçe de olur: renk, sil, getir…).' })); return; }
    if (ql) { vis.forEach(c => list.append(entry(c))); return; }
    // «sizin yazdığınız» açıkken ilgili girdi listenin başında (genel anlatım + örnek)
    const pin = o.mine && o.focus && grp === 'Tümü' ? vis.find(c => c.id === o.focus) : null;
    if (pin) { list.append(h('h3', { class: 'xi-g', text: 'İlgili girdi · ' + pin.title })); const el = entry(pin); el.classList.add('xi-focus'); list.append(el); vis = vis.filter(c => c !== pin); }
    for (const g of [...new Set(vis.map(infoGroup))]) { list.append(h('h3', { class: 'xi-g', text: g })); vis.filter(c => infoGroup(c) === g).forEach(c => list.append(entry(c))); }
  }
  q.addEventListener('input', draw);
  q.addEventListener('keydown', e => { e.stopPropagation();
    if (e.key === 'Enter' || (e.key === 'ArrowDown' && q.selectionStart === q.value.length)) {   // ilk sonucun "Dene" düğmesine geç (Tab ile öbürleri)
      const b = list.querySelector('.xi-e.xi-focus [data-act=try]') || list.querySelector('.xi-e [data-act=try]'); if (b) { e.preventDefault(); b.focus(); b.closest('.xi-e').scrollIntoView({ block: 'nearest' }); } return;
    }
    if (e.key === 'Escape') { e.preventDefault(); if (q.value) { q.value = ''; draw(); } else d.close(null); } });
  const d = U.dialog({ title: icon('info') + ' Bilgi · komutlar ve örnekler', body: root, wide: true, cls: 'xi-dlg', onClose: () => { if (io) io.disconnect(); document.removeEventListener('keydown', onKey, true); if (infoDlg === d) infoDlg = null; if (back && back.isConnected && !U.topDialog()) setTimeout(() => { const ae = document.activeElement; if (!U.topDialog() && (!ae || ae === document.body || !ae.isConnected || d.back.contains(ae))) back.focus(); }, 0); } });
  const onKey = e => { if (U.topDialog() !== d) return; if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); d.close(null); } };
  document.addEventListener('keydown', onKey, true);
  d.focusId = id => {
    const c = byId.get(id); if (!c) return;
    if (q.value) { q.value = ''; } if (grp !== 'Tümü') setGrp('Tümü');
    draw();
    const el = list.querySelector('.xi-e[data-id="' + CSS.escape(id) + '"]'); if (!el) return;
    el.classList.add('xi-focus'); fill(el);
    setTimeout(() => { el.scrollIntoView({ block: 'start' }); try { q.focus({ preventScroll: true }); } catch (e) { } }, 30);
  };
  infoDlg = d;
  draw();
  if (o.mine) setTimeout(() => { const b = root.querySelector('.xi-mine .xf-fix') || q; try { b.focus({ preventScroll: true }); } catch (e) { } }, 40);
  else if (o.focus) d.focusId(o.focus); else setTimeout(() => q.focus(), 40);
  return d;
}
// F1: Bilgi (imleçteki sözcüğün girdisiyle); tarayıcının yardım sekmesi açılmaz
document.addEventListener('keydown', e => {
  if (e.key !== 'F1' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!infoHost) return;
  e.preventDefault(); e.stopPropagation();
  const id = infoContext();
  // odaktaki girdide hata / şüpheli sonuç varsa Bilgi en üstte kullanıcının kendi yazdığını (yanlış → doğru) gösterir
  const xf = G.XFIX && G.XFIX.mine ? G.XFIX.mine(document.activeElement) : null;
  if (xf && !(infoDlg && infoDlg.back.isConnected)) { xf.help(id ? { focus: id } : {}); return; }
  info(infoHost, id ? { focus: id } : {});
}, true);
// «Sizin yazdığınız»: kullanıcının metnini (ya da düzeltilmiş halini) KENDİ tablosunun kopyasında çalıştırır → infoView için { ok, before, after, res }
async function mineRun(host, text, m) {
  const wb = host.wb(), si = host.si ? host.si() : wb.active, rep = m.rep;
  const before = cloneBook(wb), after = cloneBook(wb); let out;
  try {
    if (rep.kind === 'def') {
      const upto = text.slice(0, rep.span ? Math.max(rep.span[0], 0) + 1 : text.length), names = [...upto.matchAll(/^def\s+([\p{L}_][\p{L}\p{N}_]*)/gmu)].map(x => x[1]);
      const n = names.pop() || defName(text); after.code = text;
      const res = n ? await XC().runDef(after, n, { si, overwrite: true, confirm: async () => true }) : { ok: false, error: 'def adı okunamadı' };
      out = { ok: !!res.ok, error: res.error, res, how: n + '() çalıştırıldı' };
    } else if (text.trim()[0] === '=') {
      const plan = XC().formulaTo ? XC().formulaTo(text, after, si) : null;
      if (plan && plan.ok) { XC().applyFormulaTo(after, si, plan); after.recalc(); out = { ok: true, res: { messages: [plan.cells.length + ' satıra formül yazıldı (' + plan.letter + ')'] } }; }
      else if (plan) out = { ok: false, error: plan.error };
      else {
        let a = m.cell; if (!a) { try { a = host.activeCell(); } catch (e) { a = null; } }
        const r = a && a.r != null ? a.r : 0, c = a && a.c != null ? a.c : 0;
        after.patchCell(si, r, c, { f: X.toStore(text.trim().slice(1)), v: null }); after.recalc();
        out = { ok: true, res: { messages: [X.addr(r, c) + ' = ' + after.display(si, r, c)] } };
      }
    } else {
      const res = await XC().run(after, text, { si, overwrite: true, choose: async () => null, pick: async () => null, confirm: async () => true, pickImage: async () => [{ data: infoImg(), ext: 'png', w: 80, h: 60, name: 'örnek görsel' }] });
      out = { ok: !!(res.ok || res.cancelled), error: res.cancelled ? 'Çalıştırınca bir değer sorulacak; ön izleme yapılamadı' : res.error, res };
    }
  } catch (e) { out = { ok: false, error: 'Beklenmeyen hata: ' + (e && e.message || e) }; }
  out.before = before; out.after = after;
  return out;
}
function mineSec(host, m, getD) {
  const rep = m.rep, sel = Math.min(m.sel || 0, Math.max(0, rep.cands.length - 1)), c = rep.cands[sel];
  const sec = h('section', { class: 'xi-mine', 'aria-label': 'Sizin yazdığınız' });
  sec.append(h('h3', { class: 'xi-g', text: rep.level === 'warn' ? 'Sizin yazdığınız · çalışıyor ama sonuç şüpheli' : 'Sizin yazdığınız · ' + (c ? 'yanlış → doğru' : 'anlaşılmadı') }));
  const go = cc => { getD().close(null); setTimeout(() => m.apply(cc), 0); };
  sec.append(G.XFIX.card(rep, { sel, fixLabel: 'Düzelt ve çubuğa yaz', onFix: go, onPick: i => go(rep.cands[i]) }));
  if (c && rep.kind !== 'def') {
    const tryB = h('button', { class: 'xp-btn sm', type: 'button', 'data-act': 'try-mine', title: 'Düzeltilmiş hali tablonuzda ön izlemeyle dener; onaylamadan yazmaz',
      onclick: async () => { const d = getD(); d.hide(true); let r = null; try { r = await infoTry(host, { template: c.fixed, kind: 'command' }); } catch (e) { console.error(e); } if (!d.back.isConnected) return; if (r && (r.ok || !r.cancelled)) d.close(null); else d.hide(false); } }, h('span', { html: icon('eye') }), 'Dene');
    const acts = sec.querySelector('.xf-acts'); if (acts) acts.insertBefore(tryB, acts.children[1] || null);
  }
  const slot = h('div', { class: 'xi-slot xi-busy', text: 'Tablonuzda çalıştırılıyor…' }); sec.append(slot);
  (async () => {
    const pv = [];
    if (rep.level === 'warn' || !c) pv.push([c ? 'Şimdiki sonuç' : 'Yazdığınız · tablonuzda', rep.text]);
    if (c) pv.push([rep.level === 'warn' ? 'Önerilen sonuç' : 'Düzeltilmiş hal · tablonuzda (önce → sonra)', c.fixed]);
    const wrap = h('div', { class: pv.length > 1 ? 'xi-two' : 'xi-one1' });
    for (const [cap, text] of pv) { const o2 = await mineRun(host, text, m); wrap.append(h('div', { class: 'xi-side' }, h('small', { class: 'xi-cap xi-capm', text: cap }), infoView({ template: text }, o2))); }
    slot.classList.remove('xi-busy'); slot.textContent = ''; slot.append(wrap);
  })().catch(e => { slot.classList.remove('xi-busy'); slot.textContent = 'Ön izleme hazırlanamadı: ' + (e && e.message || e); });
  return sec;
}

// ================= Komut sözdizimi renklendirme =================
function hlCommand(text) {
  let P; try { P = XC().parse(text); } catch (e) { return { html: esc(text), errors: [] }; }
  const spans = [];
  for (const st of P.steps) for (const s of (st.spans || [])) spans.push(s);
  spans.sort((a, b) => a.s - b.s);
  const errs = P.errors || [];
  let out = '', pos = 0;
  const clean = String(text).replace(/→/g, '->');
  const errAt = i => errs.some(e => e.s != null && e.e != null && i >= e.s && i < Math.max(e.e, e.s + 1));
  const piece = (a, b, cls) => { if (b <= a) return; const t = clean.slice(a, b); out += `<span class="${cls || ''}${errAt(a) ? ' xp-t-err' : ''}">${esc(t)}</span>`; };
  for (const s of spans) { if (s.s < pos) continue; piece(pos, s.s, ''); piece(s.s, s.e, 'xp-t-' + s.type); pos = s.e; }
  piece(pos, clean.length, '');
  return { html: out, errors: errs };
}
const PYKW = new Set(['def', 'return', 'if', 'elif', 'else', 'and', 'or', 'not', 'in', 'is', 'pass', 've', 'veya', 'değil', 'for', 'while']);
const PYCONST = new Set(['True', 'False', 'None', 'true', 'false', 'DOĞRU', 'YANLIŞ']);
function hlPyLine(ln) {
  const re = /(#.*$)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(\d+(?:[.,]\d+)?)|([\p{L}_][\p{L}\p{N}_]*)|(\S)/gu;
  let out = '', last = 0, m, prevDef = false;
  while ((m = re.exec(ln))) {
    out += esc(ln.slice(last, m.index)); last = re.lastIndex;
    const t = m[0];
    if (m[1]) out += `<span class="xp-t-cmt">${esc(t)}</span>`;
    else if (m[2]) out += `<span class="xp-t-str">${esc(t)}</span>`;
    else if (m[3]) out += `<span class="xp-t-num">${esc(t)}</span>`;
    else if (m[4]) {
      if (prevDef) out += `<span class="xp-t-def">${esc(t)}</span>`;
      else if (PYKW.has(t) || PYKW.has(t.toLowerCase()) && t === t.toUpperCase()) out += `<span class="xp-t-kw">${esc(t)}</span>`;
      else if (PYCONST.has(t)) out += `<span class="xp-t-num">${esc(t)}</span>`;
      else if (/^\s*\(/.test(ln.slice(last))) out +=`<span class="xp-t-fn">${esc(t)}</span>`;
      else out += `<span class="xp-t-col">${esc(t)}</span>`;
      prevDef = t === 'def'; continue;
    } else out += `<span class="xp-t-op">${esc(t)}</span>`;
    prevDef = false;
  }
  return out + esc(ln.slice(last));
}

// ================= Hata kutusu =================
let errBox = null;
function hideError() { if (errBox) { errBox.remove(); errBox = null; } }
function showError(msg, line, fx) {
  hideError();
  const host = (fx && fx.host) || infoHost;
  const useX = !!(G.XFIX && line && host && host.wb);
  // yazım hatası önerisi: tek tıkla düzelt (sessizce kendiliğinden düzeltilmez). Düzeltme motoru varsa öneri kartı: Düzelt metni çubuğa yazar, Enter uygular
  const fixBtns = !useX && fx && fx.fixes ? fx.fixes.map(f => h('button', { class: 'xp-btn sm primary xp-fix', title: f.line, text: f.word === '*' ? 'Hepsini düzelt' : 'Düzelt: ' + f.fix, onclick: () => { hideError(); fx.run(f.line); } })) : [];
  const slot = useX ? h('div', { class: 'xp-eb-fix' }) : null;
  const toBar = c => { hideError(); try { host.insertText(c.fixed); } catch (e) { console.error(e); } };
  const mineHelp = rep => { hideError(); info(host, { focus: rep.entry, mine: { rep, sel: 0, apply: toBar, host } }); };
  errBox = h('div', { class: 'xp-errbox', role: 'alert' },
    h('div', { class: 'xp-eb-head' }, h('span', { html: icon('info') }), h('b', { text: 'Komut çalışmadı' }), h('button', { class: 'xp-ib', 'aria-label': 'Kapat', html: icon('x'), onclick: hideError })),
    line ? h('code', { class: 'xp-eb-line', html: hlCommand(line).html }) : null,
    h('div', { class: 'xp-eb-msg', text: msg }), slot,
    h('div', { class: 'xp-eb-foot' }, ...fixBtns, h('button', { class: 'xp-link', text: 'Nasıl yazılır?', onclick: () => { if (slot && slot._rep) mineHelp(slot._rep); else { hideError(); help(); } } })));
  document.body.append(errBox);
  const me = errBox; let keep = false; setTimeout(function tm() { if (errBox !== me) return; if (keep || me.matches(':hover') || me.contains(document.activeElement)) { keep = false; setTimeout(tm, 6000); return; } hideError(); }, 14000);
  if (useX) {
    let a = null; try { a = host.activeCell ? host.activeCell() : null; } catch (e) { a = null; }
    G.XFIX.check(line, { wb: host.wb(), si: host.si ? host.si() : host.wb().active, active: a && a.r != null ? { r: a.r, c: a.c } : null }).then(rep => {
      if (errBox !== me || !rep) return;
      slot._rep = rep; keep = true;
      slot.append(G.XFIX.card(rep, { onFix: toBar, onHelp: () => mineHelp(rep), noHead: true }));
      me.classList.add('xf-has');
      const old = me.querySelector('.xp-eb-foot .xp-link'); if (old) old.remove();
    });
  }
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && errBox) hideError();
  // Ctrl+. : hata kutusundaki öneriyi çubuğa yaz
  if (errBox && (e.ctrlKey || e.metaKey) && (e.key === '.' || e.code === 'Period')) { const b = errBox.querySelector('.xf-fix'); if (b && !(document.activeElement && document.activeElement._xf && document.activeElement._xf.has())) { e.preventDefault(); e.stopImmediatePropagation(); b.click(); } }
}, true);

const floating = [];
function hideFloating() { floating.forEach(f => { try { f(); } catch (e) { } }); }

// ================= Kitap kopyası / fark =================
function cloneBook(wb) {
  const c = XM.Workbook.fromJSON(wb.toJSON());
  c.active = wb.active; c.format = wb.format; c.code = wb.code || '';
  // fromJSON(toJSON()) sayfa dizilerini asıl kitapla paylaşıyor: ön izlemede çalışan `rule` / `color … live` asıl kitabın kurallarını değiştiriyordu
  for (const s of c.sheets) { for (const k of ['cf', 'dv', 'charts', 'merges', 'lives']) if (Array.isArray(s[k])) { try { s[k] = JSON.parse(JSON.stringify(s[k])); } catch (e) { s[k] = s[k].slice(); } } if (Array.isArray(s.images)) s.images = s.images.map(im => Object.assign({}, im)); s.colW = Object.assign({}, s.colW); s.rowH = Object.assign({}, s.rowH); if (s.filter && typeof s.filter === 'object') s.filter = JSON.parse(JSON.stringify(s.filter)); }
  return c;
}
function sameStyle(a, b) { if (a === b) return true; if (!a || !b) return !a && !b; return JSON.stringify(a) === JSON.stringify(b); }
function sameCell(a, b) {
  if (!a || !b) { const ea = !a || (a.v == null && a.f == null && !a.s), eb = !b || (b.v == null && b.f == null && !b.s); return ea && eb; }
  if ((a.f || null) !== (b.f || null)) return false;
  if (a.f == null && a.v !== b.v) return false;
  return sameStyle(a.s, b.s);
}
// before → after: değişen/yeni sayfalar, değişen hücreler, yeni satır/sütun sayıları
function diffBooks(before, after) {
  const out = { sheets: [], newSheets: [], removed: [], cells: 0, newRows: 0, newCols: 0, total: 0 };
  const bIdx = new Map(before.sheets.map((s, i) => [lower(s.name), i]));
  after.sheets.forEach((s, si) => {
    const bi = bIdx.get(lower(s.name));
    if (bi == null) {
      const d = after.dims(si);
      out.newSheets.push(s.name);
      out.sheets.push({ name: s.name, si, isNew: true, ranges: d.rows && d.cols ? [{ r1: 0, c1: 0, r2: d.rows - 1, c2: d.cols - 1 }] : [], cells: s.cells.size, newRows: 0, newCols: 0 });
      out.total++;
      return;
    }
    const bs = before.sheets[bi], keys = new Set();
    for (const [k, c] of s.cells) if (!sameCell(c, bs.cells.get(k))) keys.add(k);
    for (const [k, c] of bs.cells) if (!s.cells.has(k) && !sameCell(c, null)) keys.add(k);
    const geo = JSON.stringify([s.colW, s.rowH, s.merges, s.cf]) !== JSON.stringify([bs.colW, bs.rowH, bs.merges, bs.cf]);
    if (!keys.size && !geo) return;
    const db = before.dims(bi), da = after.dims(si);
    const newRows = Math.max(0, da.rows - db.rows), newCols = Math.max(0, da.cols - db.cols);
    // değişen hücreleri satır içi bitişik parçalara çevir
    const rows = new Map();
    for (const k of keys) { const r = XM.kr(k), c = XM.kc(k); if (!rows.has(r)) rows.set(r, []); rows.get(r).push(c); }
    const ranges = [];
    for (const [r, cs] of [...rows].sort((a, b) => a[0] - b[0])) {
      cs.sort((a, b) => a - b);
      for (let i = 0; i < cs.length;) { let j = i; while (j + 1 < cs.length && cs[j + 1] === cs[j] + 1) j++; ranges.push({ r1: r, r2: r, c1: cs[i], c2: cs[j] }); i = j + 1; if (ranges.length > 6000) break; }
    }
    out.sheets.push({ name: s.name, si, isNew: false, ranges, cells: keys.size, newRows, newCols });
    out.cells += keys.size; out.newRows += newRows; out.newCols += newCols; out.total++;
  });
  for (const s of before.sheets) if (!after.sheets.some(x => lower(x.name) === lower(s.name))) { out.removed.push(s.name); out.total++; }
  return out;
}
function diffSummary(d) {
  const p = [];
  if (d.newRows) p.push(`${d.newRows} yeni satır`);
  if (d.newCols) p.push(`${d.newCols} yeni sütun`);
  if (d.newSheets.length) p.push(`${d.newSheets.length} yeni sayfa (${d.newSheets.join(', ')})`);
  if (d.removed.length) p.push(`${d.removed.length} sayfa silinecek`);
  if (d.cells) p.push(`${d.cells} hücre değişecek`);
  return p.length ? p.join(', ') : 'Değişiklik yok';
}

// ================= Klasik görünümlü ön izleme ızgarası =================
function previewGrid(wb, si, opts) {
  opts = Object.assign({ highlight: [], maxRows: 200, maxCols: 30, sheetTabs: false }, opts || {});
  const wrap = h('div', { class: 'xp-pgw' });
  const draw = idx => {
    wrap.innerHTML = '';
    wrap.append(gridTable(wb, idx, opts));
    if (opts.sheetTabs && wb.sheets.length > 1) {
      wrap.append(h('div', { class: 'xp-pg-tabs' }, ...wb.sheets.map((s, i) => h('button', { class: 'xp-pg-tab' + (i === idx ? ' on' : ''), text: s.name, onclick: () => draw(i) }))));
    }
  };
  draw(si == null ? wb.active : si);
  return wrap;
}
function gridTable(wb, si, opts) {
  const sh = wb.sheets[si]; const d = wb.dims(si);
  const hl = new Set(); let hlCount = 0;
  const hlRows = [];
  for (const g of (opts.highlight || [])) {
    hlRows.push(g);
    for (let r = g.r1; r <= g.r2 && hlCount < 60000; r++) for (let c = g.c1; c <= g.c2 && hlCount < 60000; c++) { hl.add(r * 20000 + c); hlCount++; }
  }
  const isHl = (r, c) => hl.has(r * 20000 + c);
  // gösterilecek satırlar: sığarsa hepsi; sığmazsa üst kısım + vurgulu satırların çevresi
  const nR = Math.max(1, d.rows), nC = Math.max(1, d.cols);
  let rowList;
  if (nR <= opts.maxRows) rowList = Array.from({ length: nR }, (_, i) => i);
  else {
    const set = new Set(); const top = Math.min(10, opts.maxRows);
    for (let i = 0; i < top; i++) set.add(i);
    for (const g of hlRows) for (let r = Math.max(0, g.r1 - 2); r <= Math.min(nR - 1, g.r2 + 2) && set.size < opts.maxRows; r++) set.add(r);
    for (let i = 0; set.size < opts.maxRows && i < nR; i++) set.add(i);
    rowList = [...set].sort((a, b) => a - b);
  }
  let c0 = 0; const maxHlC = hlRows.reduce((m, g) => Math.max(m, g.c2), -1);
  if (maxHlC >= opts.maxCols) c0 = Math.max(0, maxHlC - opts.maxCols + 3);
  const cEnd = Math.min(nC, c0 + opts.maxCols);
  const cols = []; for (let c = c0; c < cEnd; c++) if (!sh.hiddenC.has(c)) cols.push(c);
  const tbl = h('table', { class: 'xp-pg' });
  const cg = h('colgroup', null, h('col', { style: { width: '38px' } }), ...cols.map(c => h('col', { style: { width: Math.max(36, Math.min(320, Math.round((sh.colW[c] || 88) * 0.92))) + 'px' } })));
  tbl.append(cg);
  const thead = h('thead', null, h('tr', null, h('th', { class: 'xp-pg-corner' }), ...cols.map(c => h('th', { class: hlRows.some(g => c >= g.c1 && c <= g.c2) ? 'on' : '', text: X.colName(c) }))));
  tbl.append(thead);
  const tb = h('tbody');
  const covered = new Set();
  let prev = -1;
  for (const r of rowList) {
    if (prev >= 0 && r > prev + 1) tb.append(h('tr', { class: 'xp-pg-gap' }, h('th', { text: '⋮' }), h('td', { colspan: cols.length, text: `… ${r - prev - 1} satır` })));
    prev = r;
    if (wb.isRowHidden(si, r)) continue;
    const tr = h('tr', null, h('th', { class: hlRows.some(g => r >= g.r1 && r <= g.r2) ? 'on' : '', text: String(r + 1) }));
    for (const c of cols) {
      const k = r * 20000 + c; if (covered.has(k)) continue;
      const td = h('td');
      const m = wb.mergeAt(si, r, c);
      if (m && m.r1 === r && m.c1 === c) {
        const cs = cols.filter(x => x >= m.c1 && x <= m.c2).length, rs = rowList.filter(x => x >= m.r1 && x <= m.r2).length;
        if (cs > 1) td.colSpan = cs; if (rs > 1) td.rowSpan = rs;
        for (let i = m.r1; i <= m.r2; i++) for (let j = m.c1; j <= m.c2; j++) if (i !== r || j !== c) covered.add(i * 20000 + j);
      }
      const cell = wb.cell(si, r, c); const st = (cell && cell.s) || {};
      let v; try { v = wb.value(si, r, c); } catch (e) { v = null; }
      const txt = v == null || v === '' ? '' : wb.display(si, r, c);
      td.textContent = txt;
      const cf = wb.cfStyle ? (() => { try { return wb.cfStyle(si, r, c); } catch (e) { return null; } })() : null;
      const bg = (cf && cf.bg) || st.bg, fc = (cf && cf.fc) || st.fc;
      if (bg) td.style.background = bg;
      if (fc) td.style.color = fc;
      if (st.b || (cf && cf.b)) td.style.fontWeight = '700';
      if (st.i) td.style.fontStyle = 'italic';
      if (st.u) td.style.textDecoration = 'underline';
      const num = typeof v === 'number' || X.isErr(v) || typeof v === 'boolean';
      td.style.textAlign = st.ha || (typeof v === 'number' ? 'right' : typeof v === 'boolean' || X.isErr(v) ? 'center' : 'left');
      if (num) td.classList.add('n');
      if (isHl(r, c)) {
        td.classList.add('xp-hl');
        if (!isHl(r - 1, c)) td.classList.add('hl-t'); if (!isHl(r + 1, c)) td.classList.add('hl-b');
        if (!isHl(r, c - 1)) td.classList.add('hl-l'); if (!isHl(r, c + 1)) td.classList.add('hl-r');
      }
      tr.append(td);
    }
    tb.append(tr);
  }
  tbl.append(tb);
  const box = h('div', { class: 'xp-pg-scroll' }, tbl);
  const more = [];
  if (nR > rowList.length) more.push(`… ${nR - rowList.length} satır daha`);
  if (nC > cEnd || c0 > 0) more.push(`… ${nC - cols.length} sütun daha`);
  const frag = h('div', { class: 'xp-pg-box' }, box);
  if (more.length) frag.append(h('div', { class: 'xp-pg-more', text: more.join(' · ') }));
  return frag;
}

// ================= Ön izleme onayı =================
function confirmPreview(o) {
  const before = o.before, after = o.after;
  const d = diffBooks(before, after);
  let list = d.sheets;
  if (o.sheets && o.sheets.length) list = list.filter(s => o.sheets.some(n => lower(n) === lower(s.name)));
  if (!list.length && after.sheets.length) list = [{ name: after.sheets[after.active].name, si: after.active, ranges: [], isNew: false }];
  const body = h('div', { class: 'xp-prev' });
  body.append(h('div', { class: 'xp-prev-sum' }, h('span', { html: icon('eye') }), h('b', { text: diffSummary(d) })));
  if (o.note) body.append(h('p', { class: 'xp-prev-note', text: o.note }));
  if (d.removed.length) body.append(h('p', { class: 'xp-prev-note', text: 'Silinecek sayfa: ' + d.removed.join(', ') }));
  const tabsEl = h('div', { class: 'xp-prev-tabs' }); const gridBox = h('div', { class: 'xp-prev-grid' });
  const pick = i => {
    tabsEl.querySelectorAll('button').forEach((b, j) => b.classList.toggle('on', i === j));
    gridBox.innerHTML = ''; const s = list[i];
    gridBox.append(previewGrid(after, s.si, { highlight: s.ranges, maxRows: 120, maxCols: 26 }));
  };
  list.forEach((s, i) => tabsEl.append(h('button', { class: 'xp-prev-tab', onclick: () => pick(i) }, h('span', { text: s.name }), h('small', { text: s.isNew ? 'yeni' : (s.newRows ? `+${s.newRows} satır` : `${s.cells || 0} hücre`) }))));
  body.append(tabsEl, gridBox);
  pick(0);
  const dlg = U.dialog({ title: icon('eye') + ' ' + esc(o.title || 'Ön izleme — onaylıyor musunuz?'), body, wide: true, cls: 'xp-prevdlg',
    buttons: [{ text: 'Vazgeç', value: false }, { text: 'Onayla', kind: 'primary', value: true }] });
  const onKey = e => {
    if (U.topDialog() !== dlg || e.isComposing) return;
    if (e.key === 'Enter' && !(e.target && e.target.closest && e.target.closest('button, textarea, input'))) { e.preventDefault(); e.stopImmediatePropagation(); dlg.close(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); dlg.close(false); }
  };
  document.addEventListener('keydown', onKey, true);
  hideFloating();
  return dlg.promise.then(v => { document.removeEventListener('keydown', onKey, true); return v === true; });
}

// fn önce kitabın kopyasında çalışır; bir şey değiştiyse ön izleme + onay; onaylanırsa gerçek kitapta
async function withPreview(host, title, fn) {
  const wb = host.wb();
  if (!host.preview) { const r = await fn(wb); try { host.refresh(); } catch (e) { } return r; }
  const copy = cloneBook(wb);
  let r0;
  try { r0 = await fn(copy); } catch (e) { console.error(e); U.toast('Ön izleme hazırlanamadı: ' + (e.message || e), 'warn'); return null; }
  const d = diffBooks(wb, copy);
  if (d.total) {
    const ok = await confirmPreview({ title: title || 'Ön izleme', before: wb, after: copy });
    if (!ok) { U.toast('Vazgeçildi; tabloya bir şey yazılmadı'); return null; }
  }
  const r = await fn(wb);
  try { host.refresh(); } catch (e) { }
  return r === undefined ? r0 : r;
}

// ================= Komut çalıştırma =================
// `add pic`: görsel seçici. source: 'file' (dosya penceresi, çoklu) · 'clipboard' (panodaki görsel) · 'url'
// Döner: [{ data (veri URL'si), ext, w, h, name, from? }] ya da null (vazgeçildi).
// Bellek / kayıt boyutu: uzun kenarı PIC_MAX pikselden büyük görsel küçültülür (JPEG, JPEG kalır; ötekiler PNG olur) ve `from` özgün
// boyutu taşır (kullanıcıya iletide söylenir). PNG / JPG / GIF dışı biçimler (webp, bmp, svg…) PNG'ye çevrilir (xlsx yalnız bunları saklar).
const PIC_MAX = 1600, PIC_MAX_BYTES = 8 * 1024 * 1024;
function normImage(data, type, name) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => {
      let d = data, ext = /jpe?g/i.test(type) ? 'jpeg' : /gif/i.test(type) ? 'gif' : 'png', w = im.naturalWidth || 300, hh = im.naturalHeight || 200, from = null;
      if (!/^image\/(png|jpeg|gif)$/i.test(type || '') || w > PIC_MAX || hh > PIC_MAX) {
        const k = Math.min(1, PIC_MAX / Math.max(w, hh)); const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(hh * k));
        const cx = cv.getContext('2d'); const jpg = ext === 'jpeg';
        if (jpg) { cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); }
        cx.imageSmoothingQuality = 'high'; cx.drawImage(im, 0, 0, cv.width, cv.height);
        d = jpg ? cv.toDataURL('image/jpeg', 0.9) : cv.toDataURL('image/png'); ext = jpg ? 'jpeg' : 'png';
        if (k < 1) from = { w, h: hh };
        w = cv.width; hh = cv.height;
      }
      const o = { data: d, ext, w, h: hh, name: name || '' }; if (from) o.from = from; res(o);
    };
    im.onerror = () => rej(new Error('Görsel okunamadı' + (name ? ' (' + name + ')' : '')));
    im.src = data;
  });
}
function readImageBlob(blob, name) {
  if (blob.size > PIC_MAX_BYTES) return Promise.reject(new Error('Görsel en fazla 8 MB olabilir' + (name ? ': ' + name : '')));
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error || new Error('Görsel okunamadı')); fr.readAsDataURL(blob); }).then(d => normImage(d, blob.type || (/\.jpe?g$/i.test(name || '') ? 'image/jpeg' : /\.png$/i.test(name || '') ? 'image/png' : /\.gif$/i.test(name || '') ? 'image/gif' : ''), name));
}
const isImageFile = f => !!f && (/^image\//i.test(f.type || '') || /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(f.name || ''));
// Pano / sürükle-bırak / dosya: görselleri okuyup motorun `add pic` yolundan ekler (ikinci bir ekleme yolu yok).
// at: { r, c } (verilmezse etkin hücre). Birden çok dosya alt alta yerleşir. Döner: runCommand sonucu ya da null.
// opts.offerAi: eklendikten sonra bildirimde "Asistana gönder" düğmesi (görseli hücreden kaldırıp asistana ekler)
async function addImages(host, files, at, opts) {
  opts = opts || {};
  const list = Array.from(files || []).filter(isImageFile);
  if (!list.length) { U.toast('Görsel dosyası bulunamadı (PNG, JPG, GIF, WebP…)', 'warn'); return null; }
  let imgs = [];
  try { for (const f of list) imgs.push(await readImageBlob(f, f.name || 'pano')); }
  catch (e) { U.toast(e.message || String(e), 'warn'); return null; }
  let a = at; if (!a || a.r == null) { try { a = host.activeCell(); } catch (e) { a = null; } }
  if (!a || a.r == null) a = { r: 0, c: 0 };
  const wb = host.wb(), si = host.si(), old = new Set(wb.sheets[si].images || []);
  const res = await runCommand(host, 'add pic to ' + X.addr(a.r, a.c), { images: imgs, active: { r: a.r, c: a.c } });
  if (res && res.ok) {
    const added = (wb.sheets[si].images || []).filter(x => !old.has(x)); res.added = added;
    if (opts.offerAi && G.XAI && G.XAI.addFiles && added.length) {
      U.toast('✓ ' + (res.messages || []).join(' · '), { action: { text: 'Asistana gönder', onClick: () => {
        const sh = wb.sheets[si]; const rm = added.filter(x => (sh.images || []).includes(x));
        if (rm.length) { wb.begin(); wb.snapSheet(si); sh.images = sh.images.filter(x => !rm.includes(x)); wb.end(); try { host.refresh(); } catch (e) { } }
        try { G.XAI.open(); setTimeout(() => G.XAI.addFiles(list), 60); } catch (e) { console.error(e); }
      } } });
    }
  }
  return res;
}
// ----- Yapıştırılan / bırakılan görsel nereye gider? -----
// Asistan sekmesi açık ve görünürken (ya da olay asistanın içindeyken) görsel asistana gider: onu ai.js kendi işler.
// Asistan açık DEĞİLKEN tabloya gider: etkin / bırakılan hücreye görsel nesnesi olarak eklenir (G.XP.imageSink = { paste(files), drop(files, e) },
// uygulama kurar). Bu dosya ai.js'ten önce yüklendiği için pencere düzeyindeki bu dinleyiciler ondan önce çalışır.
const aiOpen = () => panels.some(p => p.isOpen() && p.current() === 'ai');
const inAiEl = t => !!(t && t.closest && t.closest('.xai-root'));
const inFieldEl = t => !!(t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]'));
const imgDrag = e => { const dt = e.dataTransfer; if (!dt || !Array.from(dt.types || []).includes('Files')) return false; const it = Array.from(dt.items || []); return it.length > 0 && it.every(x => x.kind === 'file' && /^image\//i.test(x.type)); };
const sinkFor = (e, kind) => { const s = G.XP && G.XP.imageSink; return s && s[kind] && !aiOpen() && !inAiEl(e.target) && !U.topDialog() && !document.querySelector('.xp-cb-back') ? s : null; };
addEventListener('paste', e => {
  const cd = e.clipboardData; if (!cd) return;
  const files = Array.from(cd.files || []).filter(f => /^image\//i.test(f.type)); if (!files.length) return;
  const s = sinkFor(e, 'paste'); if (!s || inFieldEl(e.target) || inFieldEl(document.activeElement)) return;
  const text = cd.getData('text/plain'); if (text && text.trim()) return;   // hücre kopyası (metin + resim): metin yapıştırılır
  e.preventDefault(); e.stopImmediatePropagation(); s.paste(files, e);
}, true);
addEventListener('dragover', e => { if (!imgDrag(e) || !sinkFor(e, 'drop')) return; e.preventDefault(); e.stopImmediatePropagation(); e.dataTransfer.dropEffect = 'copy'; }, true);
addEventListener('drop', e => {
  if (!imgDrag(e)) return; const s = sinkFor(e, 'drop'); if (!s) return;
  const files = Array.from(e.dataTransfer.files || []); if (!files.length) return;
  e.preventDefault(); e.stopImmediatePropagation(); s.drop(files, e);
}, true);
// modern görünüm: "eklemeden önce ön izleme" (görsel hücre değiştirmez; ızgara yerine görselin kendisi gösterilir)
function confirmImages(pics, steps) {
  const imgs = [].concat(...pics.filter(Boolean)); if (!imgs.length) return Promise.resolve(true);
  const cells = [].concat(...(steps || []).filter(x => x.kind === 'pic').map(x => (x.cells || [x.anchor]).map(c => (x.sheet ? x.sheet + '!' : '') + c)));
  const body = h('div', { class: 'xp-picprev' },
    h('p', { class: 'xp-prev-note', text: (imgs.length > 1 ? imgs.length + ' görsel' : 'Görsel') + (cells.length ? ' şu hücreye bağlanacak: ' + cells.join(', ') : ' eklenecek') + '. Tablodaki veriler değişmez; Geri al ile kaldırılabilir.' }),
    h('div', { class: 'xp-picprev-list' }, ...imgs.map((im, i) => h('figure', { class: 'xp-picprev-i' }, h('img', { src: im.data, alt: im.name || 'Görsel' }),
      h('figcaption', null, h('b', { text: (cells[i] ? cells[i] + ' · ' : '') + (im.name || 'Görsel') }), h('small', { text: im.w + ' × ' + im.h + ' px' + (im.from ? ' (küçültüldü: ' + im.from.w + ' × ' + im.from.h + ' idi)' : '') }))))));
  const d = U.dialog({ title: icon('image') + ' Görsel eklensin mi?', body, cls: 'xp-prevdlg xp-picdlg', buttons: [{ text: 'Vazgeç', value: false }, { text: 'Ekle', kind: 'primary', value: true }] });
  setTimeout(() => { const b = d.foot && d.foot.querySelector('.btn.primary'); if (b) b.focus(); }, 60);
  return d.promise.then(v => !!v);
}
function pickImages(info) {
  const fromBlob = readImageBlob;
  const normImg = normImage;
  if (info && info.source === 'clipboard') return (async () => {
    if (!(navigator.clipboard && navigator.clipboard.read)) throw new Error('Bu tarayıcı panodaki görseli okumaya izin vermiyor; hücreyi seçip Ctrl+V ile yapıştırın');
    const items = await navigator.clipboard.read(); const out = [];
    for (const it of items) { const ty = it.types.find(t => /^image\//.test(t)); if (ty) out.push(await fromBlob(await it.getType(ty), 'pano')); }
    if (!out.length) throw new Error('Panoda görsel yok');
    return out;
  })();
  if (info && info.source === 'url') return (async () => {
    const u = String(info.url || '');
    if (/^data:image\//.test(u)) return [await normImg(u, (/^data:(image\/[a-z+.-]+)/i.exec(u) || [])[1] || 'image/png', '')];
    let r; try { r = await fetch(u); } catch (e) { throw new Error('Görsel indirilemedi (adres erişilemiyor ya da site izin vermiyor): ' + u); }
    if (!r.ok) throw new Error('Görsel indirilemedi (' + r.status + '): ' + u);
    const b = await r.blob(); if (!/^image\//.test(b.type)) throw new Error('Adres bir görsel değil: ' + u);
    return [await fromBlob(b, u.split('/').pop())];
  })();
  return new Promise((resolve, reject) => {
    const inp = h('input', { type: 'file', accept: 'image/*', multiple: 'multiple', class: 'xp-picfile', style: 'position:fixed;left:-9999px;top:0;opacity:0' });
    let done = false; const fin = v => { if (done) return; done = true; inp.remove(); v instanceof Error ? reject(v) : resolve(v); };
    inp.addEventListener('change', async () => { const fs = Array.from(inp.files || []); if (!fs.length) return fin(null); try { const out = []; for (const f of fs) out.push(await fromBlob(f, f.name)); fin(out); } catch (e) { fin(e); } });
    inp.addEventListener('cancel', () => fin(null));
    document.body.append(inp); inp.click();
  });
}
async function runCommand(host, line, opts) {
  opts = Object.assign({}, opts || {});
  line = String(line == null ? '' : line).trim();
  if (!line) return null;
  hideError();
  const wb = host.wb(); const si = opts.si != null ? opts.si : host.si();
  const silent = !!opts.silent; delete opts.silent;
  const answers = [], picks = [], pics = [];
  let rewrote = null;
  // opts.images: önceden okunmuş görseller (pano / sürükle-bırak); yoksa dosya penceresi / pano / adres
  const given = opts.images || null; delete opts.images;
  const pickImage = async info => { const v = given || await pickImages(info); pics.push(v); return v; };
  const ask = async bilgi => { const a = await chooseBox(bilgi, host); answers.push(a); return a; };
  // yalın `choose`: işaret kutulu seçim listesi; "Koda yaz" seçimi metne yazar (çalıştırmaz)
  const pick = async info => {
    const a = await pickBox(info);
    if (a && a.code) { rewrote = XC().fillChoose(line, info.step, a.nums); picks.push(null); return null; }
    const v = a ? a.nums : null; picks.push(v); return v;
  };
  // dolu hücrelerin üzerine yazma: klasikte onay kutusu; ön izlemede uyarı notu (onay ön izleme penceresinde verilir)
  const notes = [];
  const confirmW = info => U.confirm(info.message + ' Devam edilsin mi?', 'Üzerine yazılsın mı?', 'Üzerine yaz');
  let res;
  try {
    if (host.preview) {
      const copy = cloneBook(wb);
      const r1 = await XC().run(copy, line, Object.assign({}, opts, { si, choose: ask, pick, pickImage, confirm: async info => { notes.push('⚠ ' + info.message); return true; } }));
      const replay = () => { let i = 0, j = 0, k = 0; return XC().run(wb, line, Object.assign({}, opts, { si, overwrite: true, choose: async () => answers[i++] || null, pick: async () => picks[j++] || null, pickImage: async () => pics[k++] || null })); };
      if (!r1.ok) res = r1;
      else {
        const d = diffBooks(wb, copy);
        const extra = (r1.steps || []).some(x => x.kind === 'graph' || x.kind === 'pic');
        // görsel hücre içeriğini değiştirmez, yalnız (gerekirse) satır / sütunu büyütür: ızgara ön izlemesi yerine görselin kendisi gösterilir
        const onlyGeo = !d.cells && !d.newSheets.length && !d.removed.length;
        if (extra && (!d.total || (onlyGeo && pics.some(Boolean)))) {
          // yalnız grafik / görsel: hücre değişmedi. Grafik doğrudan eklenir; görsel önce gösterilir (modern: eklemeden önce ön izleme)
          if (pics.some(Boolean) && !(await confirmImages(pics, r1.steps))) res = { ok: false, cancelled: true, error: 'Vazgeçildi', messages: [], steps: [] };
          else res = await replay();
        }
        else if (!d.total) res = r1;
        else {
          const ok = await confirmPreview({ title: line, before: wb, after: copy, note: notes.concat(r1.messages || []).join(' ') });
          if (!ok) res = { ok: false, cancelled: true, error: 'Vazgeçildi', messages: [], steps: [] };
          else res = await replay();
        }
      }
    } else res = await XC().run(wb, line, Object.assign({}, opts, { si, choose: ask, pick, pickImage, confirm: confirmW }));
  } catch (e) { console.error(e); res = { ok: false, error: 'Beklenmeyen hata: ' + (e.message || e), messages: [], steps: [] }; }
  if (res && res.ok) {
    const shr = [].concat(...pics.filter(Boolean)).filter(x => x && x.from);
    if (shr.length) { res.messages = (res.messages || []).concat(['Büyük görsel küçültüldü: ' + shr.map(x => x.from.w + '×' + x.from.h + ' → ' + x.w + '×' + x.h).join(', ') + ' (uzun kenar en çok ' + PIC_MAX + ' px; dosya boyutu şişmesin diye).']); }
  }
  if (rewrote && res && !res.ok) {
    // "Koda yaz ve devam et": seçim metne yazıldı, çalıştırılmadı; odak çubukta
    try { host.insertText(rewrote); } catch (e) { console.error(e); }
    if (!silent) U.toast('✓ Seçim koda yazıldı: ' + rewrote);
    return Object.assign({}, res, { rewritten: rewrote });
  }
  report(host, line, res, silent, opts);
  return res;
}
function report(host, line, res, silent, opts) {
  if (!res) return;
  pushHist({ line, ok: !!res.ok, t: Date.now(), msg: res.ok ? (res.messages || []).join(' ') : res.error || '' });
  if (!res.ok) {
    if (res.cancelled) { if (!silent) U.toast('İptal edildi'); }
    else { state.lastError = { line, msg: res.error, t: Date.now() }; if (!silent) showError(res.error || 'Bilinmeyen hata', line, Object.assign({ host }, res.fixes && res.fixes.length ? { fixes: res.fixes, run: fx => runCommand(host, fx, Object.assign({}, opts || {})) } : {})); }
    panels.forEach(p => p._softRefresh('hist'));
    return;
  }
  state.lastError = null;
  if (res.activate) { try { host.activate(res.activate); } catch (e) { console.error(e); } }
  try { host.refresh(); } catch (e) { console.error(e); }
  if (res.list) { state.lastList = res.list; if (!silent) listView(res.list, host); }
  if (!silent) {
    const msg = (res.messages || []).join(' · ');
    if (res.warnings && res.warnings.length) U.toast((msg ? msg + ' — ' : '') + 'Uyarı: ' + res.warnings[0], 'warn');
    else if (msg && !res.list) U.toast('✓ ' + msg);
    else if (!res.list) U.toast('✓ Komut çalıştı');
  }
  panels.forEach(p => p._softRefresh('hist'));
}

// ================= choose: canlı arama kutusu =================
function chooseBox(bilgi, host) {
  hideFloating();
  return new Promise(resolve => {
    const back = h('div', { class: 'xp-cb-back' });
    const inp = h('input', { class: 'xp-cb-inp', placeholder: 'Aranacak değeri yazın…', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Arama' });
    const meta = h('div', { class: 'xp-cb-meta' });
    const table = h('table', { class: 'xp-cb-tbl' });
    const list = h('div', { class: 'xp-cb-list' }, table);
    const btnPick = h('button', { class: 'xp-btn primary', text: 'Seçileni al' });
    const btnAll = h('button', { class: 'xp-btn', text: 'Hepsini al' });
    const btnNo = h('button', { class: 'xp-btn', text: 'Vazgeç' });
    const box = h('div', { class: 'xp-cb', role: 'dialog', 'aria-label': bilgi.title || 'Ara' },
      h('div', { class: 'xp-cb-head' }, h('span', { html: icon('search') }), h('b', { text: bilgi.title || 'Ara' }), bilgi.sheetName ? h('small', { text: '«' + bilgi.sheetName + '»' + (bilgi.columns && bilgi.columns.length ? ' · ' + bilgi.columns.join(', ') : '') }) : null),
      inp, meta, list,
      h('div', { class: 'xp-cb-foot' }, h('small', { class: 'xp-cb-keys', text: '↑↓ gez · Enter seç · tık: işaretle · Esc vazgeç' }), btnNo, btnAll, btnPick));
    back.append(box); document.body.append(back);
    let rows = [], active = 0, checked = new Set(), term = '', res = null, T = 0;
    const done = v => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const hlTxt = (s) => {
      s = String(s == null ? '' : s); const q = term.trim(); if (!q) return esc(s);
      const i = lower(s).indexOf(lower(q)); if (i < 0) return esc(s);
      return esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + q.length)) + '</mark>' + esc(s.slice(i + q.length));
    };
    const paint = () => {
      table.innerHTML = '';
      const heads = (res && res.headers) || bilgi.columns || [];
      table.append(h('thead', null, h('tr', null, h('th', { class: 'ck' }), h('th', { class: 'rn', text: '#' }), ...heads.map(x => h('th', { text: x })))));
      const tb = h('tbody');
      rows.slice(0, 300).forEach((r, i) => {
        const tr = h('tr', { class: (i === active ? 'act ' : '') + (checked.has(r.row) ? 'chk' : ''), 'data-i': i });
        tr.append(h('td', { class: 'ck', html: checked.has(r.row) ? icon('check') : '' }), h('td', { class: 'rn', text: String(r.row) }));
        for (const c of r.cells) tr.append(h('td', { html: hlTxt(c) }));
        tr.addEventListener('mousedown', e => e.preventDefault());
        tr.addEventListener('click', () => { active = i; if (checked.has(r.row)) checked.delete(r.row); else checked.add(r.row); paint(); });
        tr.addEventListener('dblclick', () => done({ term, rows: [r.row] }));
        tb.append(tr);
      });
      table.append(tb);
      const total = res && res.total != null ? res.total : rows.length;
      meta.textContent = rows.length ? `${total} sonuç${total > rows.length ? ' (ilk ' + rows.length + ' gösteriliyor)' : ''}${res && res.exact && term.trim() ? ' · tam eşleşme' : ''}` : (term.trim() ? `«${term}» bulunamadı` : 'Kayıt yok');
      btnPick.textContent = checked.size ? `Seçilenleri al (${checked.size})` : 'Seçileni al';
      btnPick.disabled = !rows.length; btnAll.disabled = !rows.length;
      btnAll.textContent = rows.length ? `Hepsini al (${total})` : 'Hepsini al';
      const a = table.querySelector('tr.act'); if (a) a.scrollIntoView({ block: 'nearest' });
    };
    const search = () => {
      term = inp.value;
      try { res = bilgi.search(term) || { rows: [] }; } catch (e) { console.error(e); res = { rows: [] }; }
      rows = res.rows || []; active = 0; checked = new Set([...checked].filter(n => rows.some(r => r.row === n)));
      paint();
    };
    const pickNow = () => {
      if (!rows.length) return;
      if (checked.size) done({ term, rows: [...checked] });
      else done({ term, rows: [rows[active].row] });
    };
    const takeAll = () => { if (!rows.length) return; done(term.trim() ? { term } : { term, rows: rows.map(r => r.row) }); };
    function onKey(e) {
      if (!back.isConnected) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); return; }
      if (e.target !== inp) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(rows.length - 1, active + 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) takeAll(); else pickNow(); }
      else if (e.key === ' ' && e.ctrlKey) { e.preventDefault(); const r = rows[active]; if (r) { if (checked.has(r.row)) checked.delete(r.row); else checked.add(r.row); paint(); } }
    }
    document.addEventListener('keydown', onKey, true);
    inp.addEventListener('input', () => { clearTimeout(T); T = setTimeout(search, 70); });
    btnPick.onclick = pickNow; btnAll.onclick = takeAll; btnNo.onclick = () => done(null);
    back.addEventListener('mousedown', e => { if (e.target === back) done(null); });
    search();
    setTimeout(() => inp.focus(), 20);
  });
}

// ================= Liste sonucu =================
// ================= yalın choose: işaret kutulu seçim listesi =================
// info: { title, headers, rows:[{n,row,cells}], total, hasTarget, step, line } → { nums, code } | null
function pickBox(info) {
  hideFloating();
  const sel = new Set(); let last = null, q = '';
  const inp = h('input', { class: 'xp-pk-q', type: 'search', placeholder: 'Süz (yazdıkça)…', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Süz' });
  const cnt = h('small', { class: 'xp-pk-cnt' });
  const tbl = h('table', { class: 'xp-cb-tbl xp-pk-tbl' });
  const vis = () => info.rows.filter(r => !q || r.cells.some(c => lower(c).includes(lower(q))) || String(r.n) === q);
  const paint = () => {
    tbl.innerHTML = '';
    tbl.append(h('thead', null, h('tr', null, h('th', { class: 'ck' }), h('th', { class: 'rn', text: 'Sıra' }), h('th', { class: 'rn', text: 'Satır' }), ...(info.headers || []).map(x => h('th', { text: x })))));
    const tb = h('tbody');
    for (const r of vis().slice(0, 1000)) {
      const cb = h('input', { type: 'checkbox', 'aria-label': r.n + '. öğe' }); cb.checked = sel.has(r.n);
      const tr = h('tr', { class: sel.has(r.n) ? 'chk' : '', 'data-n': r.n }, h('td', { class: 'ck' }, cb), h('td', { class: 'rn', text: String(r.n) }), h('td', { class: 'rn', text: String(r.row) }), ...r.cells.map(c => h('td', { text: c })));
      tr.addEventListener('click', e => {
        const on = !sel.has(r.n);
        if (e.shiftKey && last != null) { const ns = vis().map(x => x.n), a = ns.indexOf(last), b = ns.indexOf(r.n); for (let k = Math.min(a, b); k <= Math.max(a, b); k++) on ? sel.add(ns[k]) : sel.delete(ns[k]); }
        else on ? sel.add(r.n) : sel.delete(r.n);
        last = r.n; paint();
      });
      tb.append(tr);
    }
    tbl.append(tb);
    cnt.textContent = `${sel.size} seçili / ${info.total} · ` + (sel.size ? 'choose ' + XC().pickText([...sel]) : 'satırlara tıklayın (Shift: aralık)');
  };
  inp.addEventListener('input', () => { q = inp.value.trim(); paint(); });
  const bar = h('div', { class: 'xp-pk-bar' }, inp,
    h('button', { class: 'xp-btn sm', text: 'Tümünü seç', onclick: () => { vis().forEach(r => sel.add(r.n)); paint(); } }),
    h('button', { class: 'xp-btn sm', text: 'Hiçbiri', onclick: () => { sel.clear(); paint(); } }), cnt);
  const body = h('div', { class: 'xp-pk' }, bar, h('div', { class: 'xp-cb-list xp-pk-list' }, tbl));
  paint();
  const buttons = [{ text: 'Vazgeç', value: 0 }, { text: 'Koda yaz ve devam et', value: 'code', kind: info.hasTarget ? '' : 'primary' }];
  if (info.hasTarget) buttons.push({ text: 'Çalıştır', value: 'run', kind: 'primary' });
  const d = U.dialog({ title: icon('check') + ' ' + esc(info.title || 'Seçin'), body, wide: true, cls: 'xp-pickdlg', buttons });
  setTimeout(() => { try { inp.focus(); } catch (e) { } }, 30);
  return d.promise.then(v => {
    if (!v) return null;
    if (!sel.size) { U.toast('Hiçbir satır seçilmedi', 'warn'); return null; }
    return { nums: [...sel].sort((a, b) => a - b), code: v === 'code' };
  });
}
function listView(list, host) {
  if (!list) return null;
  const wb = host.wb(); const si = wb.sheetIndex(list.sheet || '');
  const colIdx = (list.columns || []).map(l => { const p = X.parseAddr ? X.parseAddr(l + '1') : null; return p ? p.c : -1; });
  const tbl = h('table', { class: 'xp-lv' });
  tbl.append(h('thead', null, h('tr', null, h('th', { class: 'rn', text: '#' }), ...list.headers.map((x, i) => h('th', null, h('span', { text: x }), list.columns && list.columns[i] ? h('small', { text: ' ' + list.columns[i] }) : null)))));
  const tb = h('tbody');
  const MAX = 2000;
  list.rows.slice(0, MAX).forEach((row, i) => {
    const rn = list.rowNumbers ? list.rowNumbers[i] : i + 1;
    const tr = h('tr', { title: 'Tabloda göster', onclick: () => { d.close(); goRow(host, list.sheet, rn - 1, colIdx); } }, h('td', { class: 'rn', text: String(rn) }));
    row.forEach((v, j) => { const n = si >= 0 && colIdx[j] >= 0 && typeof wb.value(si, rn - 1, colIdx[j]) === 'number'; tr.append(h('td', { class: n ? 'n' : '', text: v == null ? '' : String(v) })); });
    tb.append(tr);
  });
  tbl.append(tb);
  // sayısal sütunlarda toplam (tarih biçimli sütunlar hariç)
  if (si >= 0 && list.rowNumbers && list.rows.length > 1) {
    const sums = colIdx.map(c => {
      if (c < 0) return null; let s = 0, n = 0, bad = false;
      for (const rn of list.rowNumbers) { const v = wb.value(si, rn - 1, c); if (v == null || v === '') continue; if (typeof v !== 'number' || X.isDateFormat(wb.numFmt(si, rn - 1, c))) { bad = true; break; } s += v; n++; }
      return !bad && n ? { s, nf: wb.numFmt(si, list.rowNumbers[0] - 1, c) } : null;
    });
    if (sums.some(Boolean)) tbl.append(h('tfoot', null, h('tr', null, h('td', { class: 'rn', text: 'Σ' }), ...sums.map(x => h('td', { class: 'n', text: x ? X.formatValue(+x.s.toPrecision(15), x.nf) : '' })))));
  }
  const tsv = () => [list.headers.join('\t'), ...list.rows.map(r => r.map(v => { const t = v == null ? '' : String(v); return /[\t\n"]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }).join('\t'))].join('\n');
  const body = h('div', { class: 'xp-lvw' },
    h('div', { class: 'xp-lv-meta' }, h('b', { text: `${list.rows.length} kayıt` }), h('small', { text: list.sheet ? ` · «${list.sheet}» sayfası · satıra tıklayınca tabloda gösterilir` : '' })),
    h('div', { class: 'xp-lv-scroll' }, tbl),
    list.rows.length > MAX ? h('p', { class: 'xp-prev-note', text: `… ${list.rows.length - MAX} kayıt daha (Kopyala ya da Yeni sayfaya aktar ile hepsi alınır)` }) : null);
  hideFloating();
  const d = U.dialog({ title: icon('list') + ' ' + esc(list.title || 'Sonuç'), body, wide: true, cls: 'xp-listdlg', buttons: [
    { text: 'Kopyala', onClick: () => { copyText(tsv()); U.toast('✓ Kopyalandı (Excel\'e yapıştırılabilir)'); return false; } },
    { text: 'Yeni sayfaya aktar', onClick: () => { listToSheet(host, list); } , value: 1 },
    { text: 'Kapat', kind: 'primary', value: 0 }] });
  return d;
}
function goRow(host, sheet, r, colIdx) {
  const wb = host.wb();
  if (sheet && wb.sheets[wb.active].name !== sheet) { try { host.activate(sheet); } catch (e) { } }
  const cs = colIdx.filter(c => c >= 0); const c1 = cs.length ? Math.min(...cs) : 0, c2 = cs.length ? Math.max(...cs) : 0;
  if (host.select) host.select({ r1: r, c1, r2: r, c2 });
}
function copyText(t) {
  try { if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).catch(() => fallbackCopy(t)); } catch (e) { }
  fallbackCopy(t);
}
function fallbackCopy(t) { const ta = h('textarea', { style: { position: 'fixed', left: '-9999px' } }); ta.value = t; document.body.append(ta); ta.select(); try { document.execCommand('copy'); } catch (e) { } ta.remove(); }
async function listToSheet(host, list) {
  const IO = G.XIO;
  await withPreview(host, 'Sonucu yeni sayfaya aktar', wb => {
    let base = 'Liste', name = base, i = 2; while (wb.sheetIndex(name) >= 0) name = base + ' ' + i++;
    wb.begin(); wb.snapList();
    const s = new XM.Sheet(name); wb.sheets.push(s); const si = wb.sheets.length - 1;
    list.headers.forEach((t, c) => s.cells.set(XM.key(0, c), { v: t, f: null, s: { b: 1, bg: '#e2efda' } }));
    list.rows.forEach((row, r) => row.forEach((t, c) => { if (t == null || t === '') return; const pi = IO ? IO.parseInput(String(t)) : { v: t }; s.cells.set(XM.key(r + 1, c), { v: pi.v, f: null, s: pi.nf ? { nf: pi.nf } : null }); }));
    list.headers.forEach((t, c) => { s.colW[c] = Math.max(70, Math.min(260, 12 + 8 * Math.max(String(t).length, ...list.rows.slice(0, 200).map(r => String(r[c] == null ? '' : r[c]).length)))); });
    s.freezeR = 1; wb.active = si; wb.ver++;
    wb.end();
    return name;
  }).then(name => { if (name) { try { host.activate(name); } catch (e) { } U.toast('✓ «' + name + '» sayfasına aktarıldı'); } });
}

// ================= Seçimden formül =================
function selectionMenu(host) {
  const item = { text: 'Seçilenlerden Formül Oluştur ▸', icon: 'wand', onClick: () => { const pt = { left: lastPt.x, top: lastPt.y, bottom: lastPt.y }; setTimeout(() => U.menu(pt, sub), 0); } };
  const sub = selectionItems(host);
  item.sub = sub;
  return [item];
}
const KIND_ICON = { sum: 'sigma', avg: 'calc', min: 'sortA', max: 'sortD', count: 'hash', product: 'x', concat: 'italic', def: 'tag', new: 'file' };
function selectionItems(host) {
  let opts = [];
  try { opts = XC().options(host.wb(), host.si(), host.ranges()) || []; } catch (e) { console.error(e); }
  if (!opts.length) return [{ head: 'Seçilenlerden Formül Oluştur' }, { text: 'Önce hücre ya da sütun seçin', disabled: true }];
  const items = [{ head: 'Seçilenlerden Formül Oluştur' }];
  const cls = opts.filter(o => o.suggestion && o.suggestion.formula), cus = opts.filter(o => !(o.suggestion && o.suggestion.formula));
  const add = o => items.push({ text: o.label, icon: KIND_ICON[o.kind] || 'calc', kbd: short(o.preview, 46), onClick: () => applyDialog(host, o.kind, o) });
  cls.forEach(add);
  if (cls.length && cus.length) items.push({ sep: 1 });
  cus.forEach(add);
  return items;
}
const short = (s, n) => { s = String(s || '').replace(/\s+/g, ' '); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
function upsertDef(code, defText) {
  const m = /^\s*def\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(defText); if (!m) return code;
  const name = m[1], lines = String(code || '').split('\n');
  const key = n => XC().norm(n);
  let start = -1;
  for (let i = 0; i < lines.length; i++) { const mm = /^def\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(lines[i]); if (mm && key(mm[1]) === key(name)) start = i; }
  if (start < 0) { const base = String(code || '').replace(/\s+$/, ''); return (base ? base + '\n\n' : '') + defText + '\n'; }
  let end = start + 1; while (end < lines.length && (/^\s+\S/.test(lines[end]) || (!lines[end].trim() && end + 1 < lines.length && /^\s+\S/.test(lines[end + 1])))) end++;
  lines.splice(start, end - start, ...defText.split('\n'));
  return lines.join('\n');
}
function renameDef(s, newName) {
  newName = String(newName || '').trim().replace(/\s+/g, '_');
  if (!newName || !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(newName)) return null;
  const old = /^\s*def\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(s.def)[1];
  return Object.assign({}, s, { def: s.def.replace(/^(\s*def\s+)[\p{L}_][\p{L}\p{N}_]*/u, '$1' + newName), command: s.command.replace(old, newName), name: newName });
}
// seçimden gelen öneriyi uygular; o.suggestion yoksa yeniden üretir
async function formulaFromSelection(host, kind, o) {
  let s = o && o.suggestion;
  if (!s) { try { s = XC().fromSelection(host.wb(), host.si(), host.ranges(), kind); } catch (e) { s = null; } }
  if (!s) { U.toast('Bu seçimden öneri çıkarılamadı', 'warn'); return null; }
  return applySuggestion(host, s, {});
}
async function applySuggestion(host, s, o) {
  const si = host.si();
  if (s.formula) {
    const t = o.target || s.target;
    if (o.barOnly) { host.select && host.select({ r1: t.r, c1: t.c, r2: t.r, c2: t.c }); host.insertText('=' + X.toDisplay(s.formula)); return { ok: true }; }
    const r = await withPreview(host, 'Formül: =' + X.toDisplay(s.formula), wb => { wb.begin(); wb.patchCell(si, t.r, t.c, { f: s.formula, v: null }); wb.end(); return true; });
    if (r) { host.select && host.select({ r1: t.r, c1: t.c, r2: t.r, c2: t.c }); U.toast('✓ ' + X.addr(t.r, t.c) + ' hücresine yazıldı: =' + X.toDisplay(s.formula)); }
    return r ? { ok: true } : null;
  }
  if (s.def) {
    const wb = host.wb(); const newCode = upsertDef(wb.code || '', s.def);
    if (o.barOnly) { wb.code = newCode; wb.dirty = true; wb.emit && wb.emit(); panels.forEach(p => p.show('funcs')); U.toast('Fonksiyon eklendi; çalıştırmak için “Çalıştır”a basın'); return { ok: true }; }
    const res = await runCommand(host, s.command, { code: newCode });
    if (res && res.ok) { const w = host.wb(); w.code = newCode; w.dirty = true; w.emit && w.emit(); panels.forEach(p => p.refresh()); }
    return res;
  }
  if (s.command) {
    if (o.barOnly) { host.insertText(s.command); return { ok: true }; }
    return runCommand(host, s.command);
  }
  return null;
}
// küçük onay: hedef + üretilen metin, hedef değiştirilebilir, "Yalnız çubuğa yaz"
function applyDialog(host, kind, o) {
  let s = o.suggestion; if (!s) return;
  const body = h('div', { class: 'xp-apply' });
  let tgtInp = null;
  if (s.formula) {
    tgtInp = h('input', { class: 'xp-inp', value: s.target.addr, spellcheck: 'false', 'aria-label': 'Hedef hücre' });
    body.append(h('label', { class: 'xp-lbl', text: 'Hedef hücre' }), tgtInp, h('label', { class: 'xp-lbl', text: 'Yazılacak formül' }), h('code', { class: 'xp-apply-code', text: '=' + X.toDisplay(s.formula) }), h('small', { class: 'xp-muted', text: 'Excel\'e kaydedilirken: =' + s.formula }));
  } else if (s.def) {
    tgtInp = h('input', { class: 'xp-inp', value: s.target ? s.target.header || s.target.col : '', spellcheck: 'false', 'aria-label': 'Hedef sütun' });
    const pre = h('code', { class: 'xp-apply-code', html: hlPyLine(s.def) });
    tgtInp.addEventListener('input', () => { const n = renameDef(s, tgtInp.value); if (n) pre.innerHTML = hlPyLine(n.def); });
    body.append(h('label', { class: 'xp-lbl', text: 'Hedef sütun (başlık adı ya da harf)' }), tgtInp, h('label', { class: 'xp-lbl', text: 'Fonksiyon (Fonksiyonlar sekmesine eklenir ve her satıra uygulanır)' }), pre);
  } else {
    body.append(h('label', { class: 'xp-lbl', text: 'Çalışacak komut' }), h('code', { class: 'xp-apply-code', html: hlCommand(s.command).html }));
  }
  if (o.preview) body.append(h('div', { class: 'xp-apply-pv' }, h('small', { text: 'Ön izleme: ' }), h('span', { text: short(o.preview, 140) })));
  const resolve = () => {
    let s2 = s, target = null;
    if (s.formula) {
      const g = G.XIO && G.XIO.refToRange ? G.XIO.refToRange(tgtInp.value.trim().toUpperCase()) : null;
      if (!g) { U.toast('Geçersiz hücre adresi', 'warn'); return null; }
      target = { r: g.r1, c: g.c1 };
    } else if (s.def) { const n = renameDef(s, tgtInp.value); if (!n) { U.toast('Geçersiz sütun adı', 'warn'); return null; } s2 = n; }
    return { s2, target };
  };
  const d = U.dialog({ title: icon('wand') + ' ' + esc(o.label || 'Seçilenlerden formül'), body, cls: 'xp-applydlg', buttons: [
    { text: 'Vazgeç', value: 0 },
    { text: s.def ? 'Yalnız ekle' : 'Yalnız çubuğa yaz', onClick: () => { const x = resolve(); if (!x) return false; d.close(1); applySuggestion(host, x.s2, { target: x.target, barOnly: true }); return false; } },
    { text: 'Uygula', kind: 'primary', onClick: () => { const x = resolve(); if (!x) return false; d.close(1); applySuggestion(host, x.s2, { target: x.target }); return false; } }] });
  if (tgtInp) { setTimeout(() => { tgtInp.focus(); tgtInp.select(); }, 40); tgtInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); d.foot.querySelector('.btn.primary').click(); } }); }
  return d;
}

// ================= Komut çubuğu davranışı =================
// Anahtar kelimeler motordan üretilir (elle tutulan liste yok): sözlük girdilerinin adları + Türkçe karşılıkları (XCMD.CARDS, dict),
// ayrıştırıcının sözcükleri (XCMD.KEYWORDS) ve grafik türleri. Motor yeni sözcük kazanınca (lookup, rule, then, live…) kendiliğinden girer.
// Konum / yön sözcükleri sözlükte ayrı girdi olmadığı için küçük sabit ekle tamamlanır.
const KW_EXTRA = ['first', 'last', 'none', 'end', 'start', 'up', 'down', 'left', 'right', 'son', 'baş', 'yukarı', 'aşağı', 'sol', 'sağ', 'asc', 'desc', 'column', 'sheet', 'cell', 'in', 'and', 'or', 'not'];
let kwCache = null;
function engineWords() {
  const C = (XC() && XC().CARDS) || [], KW = (XC() && XC().KEYWORDS) || {};
  const key = C.length + ':' + Object.keys(KW).length;
  if (kwCache && kwCache.key === key) return kwCache;
  const words = new Map(), starts = new Set();
  const add = (w, card) => {
    w = String(w || '').trim(); if (w.length < 2 || !/^[\p{L}][\p{L} ]*$/u.test(w) || w.length > 18 || /^[A-ZÇĞİÖŞÜ]/.test(w)) return;
    const k = lower(w); if (!words.has(k)) words.set(k, { w, card: card || null });
  };
  for (const c of C) {
    if (!c.dict) continue;
    const t = String(c.title || ''), first = t.split(/[\s·(]/)[0];
    if (!/^[a-z]+$/.test(first)) continue;   // «Satır içi hesap», «Shift+Enter», «Sayfa2!Fiyat»: sözcük değil, açıklama girdisi
    add(first, c);
    if (/^[a-z]+ [a-z]+$/.test(t)) add(t, c);                    // iki sözcüklü sözcük: same row · with list · copy all
    else { const m = /^([a-z]+ [a-z]+)\b/.exec(t); if (m && /^(same row|with list|copy all|add to|append to)$/.test(m[1])) add(m[1], c); }
    String(c.syn || '').split(',').forEach(s => add(s.trim(), c));
  }
  // komut başı olabilen sözcükler: sözlük / tarif örneklerinin ilk sözcüğü (list, lookup, graph, rule…) + ayrıştırıcının ana komutları
  for (const c of C) { const m = /^\s*([\p{L}]+)(?=[\s]|$)/u.exec(String(c.example || '')); if (m && (words.has(lower(m[1])) || KW[fold(m[1])])) starts.add(lower(m[1])); }
  for (const k of Object.keys(KW)) { const v = KW[k]; if (['list', 'new', 'del', 'move', 'color', 'append', 'copy', 'duplicate', 'rows', 'choose', 'sum', 'avg', 'count', 'min', 'max', 'to', 'unique', 'sort', 'top', 'bottom', 'random', 'shuffle'].includes(v)) starts.add(k); }
  for (const k of Object.keys(KW)) add(KW[k]);
  try { Object.keys(XC().GTYPES || {}).forEach(g => { if (/^[a-z]+$/.test(g)) add(g); }); } catch (e) { }
  KW_EXTRA.forEach(w => add(w));
  kwCache = { key, list: [...words.values()], starts };
  return kwCache;
}
const fold = s => (XC() && XC().fold ? XC().fold(s) : lower(s));
// metin komut sözcüğüyle mi başlıyor (rozet / ipucu için)
function cmdStart(text) { const m = /^\s*([\p{L}]+)/u.exec(String(text || '')); return !!m && engineWords().starts.has(lower(m[1])); }
function classify(text, wb, enter) {
  const t = String(text || '');
  if (!t.trim()) return null;
  if (t[0] === '=') return 'formula';
  if (t[0] === "'") return 'value';
  if (XC().isDef(t)) return 'def';
  let isC = false; try { isC = XC().isCommand(t, wb); } catch (e) { isC = false; }
  // yazım hatası düzeltilince komut oluyorsa komut sayılır: çalıştırınca «`color` mı?» + Düzelt düğmesi çıkar (hücreye yazılmaz)
  if (!isC) { try { isC = !!(XC().typoLine && XC().typoLine(t, wb)); } catch (e) { isC = false; } }
  // Enter'da: düzeltme motoru komuta çevirebiliyorsa (list Fiat → list Fiyat) yine komut: hücreye metin yazılmaz, hata + öneri çıkar
  if (!isC && enter && G.XFIX && G.XFIX.quickFix) { try { isC = !!G.XFIX.quickFix(t, wb); } catch (e) { isC = false; } }
  // komut sözcüğüyle başlayıp karşılaştırma (> < == !=) içeren ama motorun anlamadığı satır da komuttur: Enter'da hücreye metin
  // olarak YAZILMAZ, hata kutusu + düzeltme önerisi çıkar (29.11.2026: «rule live if F > 2000 …» hücrede yazı olarak kalıyordu)
  if (!isC && enter && cmdStart(t) && /\s/.test(t.trim()) && /[<>]|[=!]=/.test(t)) isC = true;
  return isC ? 'command' : 'value';
}
const BADGE = { formula: ['Formül', 'f'], command: ['Komut', 'c'], value: ['Değer', 'v'], def: ['def', 'd'] };
function completions(text, cursor, host) {
  const before = text.slice(0, cursor);
  const m = /([\p{L}_][\p{L}\p{N}_]*)$/u.exec(before);
  const prefix = m ? m[1] : '';
  if (text.trim().startsWith('=') || text.startsWith("'")) return [];
  // boşluktan sonra (henüz harf yok) yalnız bağlam listesi: `color ` → renkler · `to ` / `in ` → sayfalar · `in Sayfa2 ` → o sayfanın başlıkları
  const bare = !prefix;
  if (bare && !/\S\s$/.test(before)) return [];
  const pre = before.slice(0, before.length - prefix.length);
  const prevWord = (/([\p{L}_][\p{L}\p{N}_]*)\s*$/u.exec(pre) || [])[1] || '';
  const EW = engineWords(), KW = XC().KEYWORDS || {};
  const looksCmd = /\s/.test(before) || cmdStart(text) || /\(/.test(text);
  const wb = host.wb(), si = host.si();
  const lp = lower(prefix), fp = fold(prefix), out = [], seen = new Set();
  const add = (label, insert, detail, kind) => { const k = lower(insert); if (seen.has(k) || !(lower(label).startsWith(lp) || fold(label).startsWith(fp)) || lower(insert) === lp) return; seen.add(k); out.push({ label, insert, detail, kind }); };
  const pw = lower(prevWord), pwk = KW[fold(prevWord)] || pw;
  // `to K` / `append AB`: büyük harfle yazılmış sütun harfi tam bir hedeftir; öneri listesi blok şeridini örtmesin
  if (['to', 'append'].includes(pwk) && /^[A-Z]{1,3}$/.test(prefix)) return [];
  const sheetIns = n => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(n) ? n : '"' + n + '"';
  // bağlama göre: renk sözcüğünden sonra renkler · to / append / in / from / move … to sonrası sayfalar
  if (pwk === 'color') {
    // boşluktan hemen sonra her renk bir kez (İngilizce ad, Türkçesi açıklamada); harf yazılınca Türkçe adlar da eşleşir
    const CO = XC().COLORS || {}, byHex = new Map();
    Object.keys(CO).forEach(c => { if (/^[a-z]+$/.test(c)) { const k = String(CO[c]); if (!byHex.has(k)) byHex.set(k, []); byHex.get(k).push(c); } });
    for (const [hex, names] of byHex) {
      const det = hex === 'null' ? 'Rengi kaldırır' : 'Renk' + (names.length > 1 ? ' · ' + names.slice(1).join(', ') : '');
      (bare ? names.slice(0, 1) : names).forEach(c => { const n0 = out.length; add(c, c, det, 'color'); if (out.length > n0 && hex !== 'null') out[out.length - 1].sw = hex; });
    }
    if (out.length) return out.slice(0, 9).map(x => Object.assign(x, { start: cursor - prefix.length, end: cursor }));   // renk yerinde yalnız renkler
  }
  if (['to', 'append', 'in', 'from', 'on'].includes(pwk) || /\b(move|copy\s+all)\s+to\s*$/i.test(pre)) wb.sheets.forEach((s, i) => { if (i !== si || pwk === 'to') add(s.name, sheetIns(s.name), 'Sayfa', 'sheet'); });
  let defs = {}; try { defs = XC().parseDefs(wb.code || '').defs; } catch (e) { }
  const colsOf = k => { try { return XC().columns(wb, k); } catch (e) { return []; } };
  if (bare) {
    if (!out.length) {   // `in Sayfa2 ` hemen sonrası: o sayfanın başlıkları
      const sm = /\b(?:in|from)\s+("([^"]+)"|[\p{L}_][\p{L}\p{N}_]*)\s+$/iu.exec(pre), osi = sm ? wb.sheetIndex(sm[2] || sm[1]) : -1;
      if (osi >= 0 && osi !== si) colsOf(osi).forEach(c => { if (c.header) add(c.header, String(c.header).replace(/\s+/g, '_'), wb.sheets[osi].name + ' · sütun ' + c.letter, 'col'); });
    }
    return out.slice(0, 9).map(x => Object.assign(x, { start: cursor, end: cursor }));
  }
  // `lookup … in Sayfa2 get | by …` · `from Sayfa2`: o sayfanın başlıkları önce (fonksiyonlardan da önce)
  const sm = looksCmd ? /\b(?:in|from)\s+("([^"]+)"|[\p{L}_][\p{L}\p{N}_]*)/iu.exec(before) : null, osi = sm ? wb.sheetIndex(sm[2] || sm[1]) : -1;
  if (osi >= 0 && osi !== si) colsOf(osi).forEach(c => { if (c.header) add(c.header, String(c.header).replace(/\s+/g, '_'), wb.sheets[osi].name + ' · sütun ' + c.letter, 'col'); });
  Object.keys(defs).forEach(n => add(n + '()', n + '()', 'Fonksiyon (def)', 'def'));
  if (looksCmd) colsOf(si).forEach(c => { if (c.header) add(c.header, String(c.header).replace(/\s+/g, '_'), 'Sütun ' + c.letter, 'col'); });
  const kwDetail = x => { const d = x.card ? String(x.card.desc || '').split(/(?<=[.!?])\s/)[0] : ''; return d ? (d.length > 70 ? d.slice(0, 68) + '…' : d) : 'Anahtar kelime'; };
  if (looksCmd || !pre.trim()) EW.list.forEach(x => add(x.w, x.w, kwDetail(x), 'kw'));
  if (!looksCmd && !Object.keys(defs).some(n => lower(n).startsWith(lp)) && !EW.list.some(x => lower(x.w).startsWith(lp))) return [];
  return out.slice(0, 9).map(x => Object.assign(x, { start: cursor - prefix.length, end: cursor }));
}
// "Sıra" satırı: komutun parçaları (✓ yazıldı · ✎ şimdi · → sıradaki · soluk: isteğe bağlı); eksik parçaya tıklayınca sözcüğü sona ekler
function stepsView(st, input) {
  const row = h('div', { class: 'xp-steps', 'aria-label': 'Komutun parçaları' }, h('span', { class: 'xp-st-t', text: st.title }));
  const chips = h('div', { class: 'xp-st-row' });
  st.slots.forEach((o, i) => {
    const mark = o.state === 'done' ? '✓ ' : o.state === 'now' ? '✎ ' : o.state === 'next' ? '→ ' : '';
    const canAdd = (o.state === 'todo' || o.state === 'next') && i > 0;
    const el = h(canAdd ? 'button' : 'span', { class: 'xp-st xp-st-' + o.state + (o.req ? ' req' : ' opt'), type: canAdd ? 'button' : null,
      title: o.say + (o.req ? '' : ' (isteğe bağlı)') + (canAdd ? ' — tıklayın: «' + o.kw + '» sona eklenir' : ''),
      onmousedown: canAdd ? e => e.preventDefault() : null,
      onclick: canAdd ? () => { const v = input.value, add = (/\s$/.test(v) || !v ? '' : ' ') + o.kw + (o.kw === 'with list' || o.kw === 'live' ? '' : ' '); input.value = v + add; const L = input.value.length; input.setSelectionRange(L, L); input.focus(); input.dispatchEvent(new Event('input', { bubbles: true })); } : null },
      mark, h('b', { text: o.kw }), ' ', o.val ? h('span', { class: 'xp-st-v', text: o.val }) : h('i', { text: o.kw === 'with list' || o.kw === 'live' ? '' : '‹' + o.lab + '›' }));
    chips.append(el);
  });
  row.append(chips);
  const n = st.next;
  if (n) row.append(h('small', { class: 'xp-st-next' }, h('b', { text: 'Sıradaki: ' + n.kw + ' ' }), '— ' + n.lab + ': ' + n.say + ' · ör. ', h('code', { text: (n.kw === 'with list' || n.kw === 'live' ? '' : n.kw + ' ') + n.ex })));
  else if (st.ready) { const opt = st.slots.filter(o => !o.req && o.state === 'todo').map(o => o.kw); row.append(h('small', { class: 'xp-st-next ok' }, h('b', { text: 'Hazır ✓ ' }), 'Enter ile çalışır' + (opt.length ? ' · isteğe bağlı: ' + opt.join(', ') : ''))); }
  return row;
}
// var olan bir <input>'a rozet, tamamlama, geçmiş ve komut algılama ekler.
// opts: { badgeParent?, enter: true|false (Enter'ı çubuk mu işlesin; klasikte false: uygulamanın kendi kaydetme yolu işler), onRun? }
function attachBar(input, host, opts) {
  opts = Object.assign({ enter: false }, opts || {});
  const badge = h('span', { class: 'xp-badge', title: 'Yazdığınızın türü' });
  if (opts.badgeParent) opts.badgeParent.append(badge); else input.insertAdjacentElement('afterend', badge);
  const hint = h('div', { class: 'xp-hint' }); document.body.append(hint);
  const ac = h('div', { class: 'xp-ac', role: 'listbox' }); document.body.append(ac);
  let items = [], act = 0, hIdx = -1, draft = '', T = 0, moved = false, quiet = false, hintUp = false;
  floating.push(() => { clearTimeout(T); closeAc(); hint.classList.remove('show'); });
  const place = el => {
    const r = input.getBoundingClientRect(); const off = el === ac && hint.classList.contains('show') ? hint.offsetHeight + 4 : 0;
    el.style.minWidth = Math.min(r.width, 520, innerWidth - 12) + 'px';
    // öneri listesi açık blok şeridini örtmez (şerit alttaysa yukarı açılır); ipucu kutusu şerit açıkken zaten gizli
    if (el === ac && U.floatPlace) { U.floatPlace(ac, { left: r.left, top: r.top - (hintUp ? off : 0), bottom: r.bottom + (hintUp ? 0 : off) }); return; }
    // ipucu kutusu girdinin ÜSTÜNE açılır (yer varsa): alttaki tablo başlığını (sütun adlarını) örtmez
    if (el === hint) { const hh = hint.offsetHeight || 0; hintUp = hh > 0 && r.top - hh - 6 >= 4; el.style.left = Math.max(6, Math.min(r.left, innerWidth - 300)) + 'px'; el.style.top = (hintUp ? r.top - hh - 4 : r.bottom + 4) + 'px'; return; }
    el.style.left = Math.max(6, Math.min(r.left, innerWidth - 300)) + 'px'; el.style.top = (r.bottom + 4 + off) + 'px';
  };
  const closeAc = () => { items = []; ac.classList.remove('show'); };
  const paintAc = () => {
    ac.innerHTML = '';
    if (!items.length) { ac.classList.remove('show'); return; }
    items.forEach((it, i) => ac.append(h('button', { class: 'xp-ac-i' + (i === act ? ' on' : ''), type: 'button', onmousedown: e => e.preventDefault(), onclick: () => choose(it) },
      h('span', { class: 'xp-ac-k xp-k-' + it.kind, text: it.kind === 'kw' ? 'K' : it.kind === 'col' ? 'S' : it.kind === 'def' ? 'ƒ' : it.kind === 'sheet' ? '▦' : '●', style: it.sw ? { color: it.sw, background: it.sw, boxShadow: 'inset 0 0 0 1px rgba(0,0,0,.18)' } : null }), h('b', { text: it.label }), h('small', { text: it.detail }))));
    ac.classList.add('show'); place(ac);   // önce görünür: konum hesabı listenin ölçüsünü kullanır
    const on = ac.querySelector('.xp-ac-i.on'); if (on && on.scrollIntoView && (ac.scrollHeight > ac.clientHeight)) on.scrollIntoView({ block: 'nearest' });
  };
  const choose = it => {
    input.setRangeText(it.insert, it.start, it.end, 'end');
    closeAc(); input.dispatchEvent(new Event('input', { bubbles: true })); input.focus();
  };
  const update = () => {
    const t = input.value;
    const active = opts.active ? opts.active() : document.activeElement === input;
    const blocked = quiet || !!U.topDialog() || !!document.querySelector('.xp-cb-back');
    if (blocked) { hint.classList.remove('show'); ac.classList.remove('show'); }
    if (!active) { hint.classList.remove('show'); const f = t.startsWith('=') && t.length > 1; badge.className = 'xp-badge' + (f ? ' show xp-b-f' : ''); badge.textContent = f ? 'Formül' : ''; return; }
    const k = classify(t, host.wb());
    if (input._xf && document.activeElement !== input) input._xf.schedule();   // klasik: hücre içinde yazılırken çubuk olay almaz
    if (!k) { badge.className = 'xp-badge'; badge.textContent = ''; } else { badge.className = 'xp-badge show xp-b-' + BADGE[k][1]; badge.textContent = BADGE[k][0]; }
    // `=D2*E2 to F [rows …]`: formül sütuna yazılacak; ne olacağını önceden söyle
    if (k === 'formula' && /\sto\s/i.test(t) && XC() && XC().formulaTo) {
      const wb = host.wb(); let p = null; try { p = XC().formulaTo(t, wb, host.si ? host.si() : wb.active); } catch (e) { p = null; }
      if (p) {
        badge.textContent = 'Formül → sütun';
        hint.innerHTML = '';
        hint.append(h('div', { class: 'xp-hint-code', text: t }));
        if (p.ok) hint.append(h('small', { class: 'xp-hint-ok', text: '↵ Enter: ' + p.letter + (p.header ? ' (' + p.header + ')' : '') + (p.newHeader ? ' yeni' : '') + ' sütununda ' + p.cells.length + ' satıra yazılır' + (p.overwrite ? ' · ' + p.overwrite + ' dolu hücrenin üzerine' : '') + (p.skipped ? ' · ' + p.skipped + ' satır atlanır' : '') }));
        else hint.append(h('small', { class: 'xp-hint-bad', text: p.error }));
        if (!blocked) { hint.classList.add('show'); place(hint); }
        return;
      }
    }
    // komut ipucu şeridi
    let st = null; try { st = XC() && XC().cmdSteps && (k === 'command' || (cmdStart(t) && /\s/.test(t))) ? XC().cmdSteps(t, host.wb(), host.si ? host.si() : undefined) : null; } catch (e) { st = null; }
    if (k === 'command' || (k === 'value' && cmdStart(t) && /\s/.test(t.trim())) || st) {
      const r = hlCommand(t);
      hint.innerHTML = '';
      hint.append(h('div', { class: 'xp-hint-code', html: r.html }));
      if (st) hint.append(stepsView(st, input));
      try {
        const pos = input.selectionStart == null ? t.length : input.selectionStart; const L = t.slice(0, pos), Rr = t.slice(pos);
        const w = ((/[\p{L}_][\p{L}\p{N}_]*$/u.exec(L) || [''])[0]) + ((/^[\p{L}\p{N}_]*/u.exec(Rr) || [''])[0]) || (/([\p{L}_][\p{L}\p{N}_]*)\s*$/u.exec(L) || [])[1] || '';
        const wi = w && XC().wordInfo ? XC().wordInfo(w) : null;
        if (wi) hint.append(h('small', { class: 'xp-hint-word' }, h('b', { text: wi.title + (wi.syn ? ' (' + wi.syn + ')' : '') + ': ' }), wi.desc));
      } catch (e) { /* ipucu isteğe bağlı */ }
      if (k === 'command') hint.append(h('small', { class: 'xp-hint-ok', text: '↵ Enter: komut olarak çalışır (hücreye yazılmaz)' }));
      else if (st && !st.ready && st.next) hint.append(h('small', { class: 'xp-hint-bad', text: 'Henüz eksik: ' + st.next.kw + ' (' + st.next.lab + ') — şimdi Enter hücreye metin yazar' }));
      else hint.append(h('small', { class: 'xp-hint-bad', text: (r.errors[0] ? r.errors[0].msg + ' — ' : 'Komut tanınmadı (sütun / sayfa adı yanlış olabilir) — ') + 'Enter hücreye metin yazar' }));
      if (!blocked) { hint.classList.add('show'); place(hint); }
    } else hint.classList.remove('show');
  };
  const sched = () => { clearTimeout(T); T = setTimeout(update, 140); };
  input.addEventListener('input', () => {
    hIdx = -1; quiet = false; sched();
    const cur = input.selectionStart == null ? input.value.length : input.selectionStart;
    items = completions(input.value, cur, host); act = 0; moved = false; paintAc();
  });
  input.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (items.length && ac.classList.contains('show')) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); act = (act + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; moved = true; paintAc(); return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && moved && !e.ctrlKey)) { e.preventDefault(); e.stopImmediatePropagation(); choose(items[act]); return; }
      if (e.key === 'Enter') closeAc();
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeAc(); return; }
    }
    // ↑↓ komut geçmişi (çubuk boşken ya da geçmişte gezinirken)
    // çok satırlı metinde yalnız imleç ilk (↑) / son (↓) satırdayken; yoksa ok tuşu satırlar arasında gezer
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && (hIdx >= 0 || !input.value.trim()) && !input.value.startsWith('=') && (!U.growField || U.growField.atEdge(input, e.key === 'ArrowUp'))) {
      const H = state.hist; if (!H.length) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (hIdx < 0) draft = input.value;
      hIdx = e.key === 'ArrowUp' ? Math.min(H.length - 1, hIdx + 1) : hIdx - 1;
      input.value = hIdx < 0 ? draft : H[hIdx].line;
      const L = input.value.length; input.setSelectionRange(L, L);
      if (opts.onHistory) opts.onHistory(input.value);
      update(); return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { clearTimeout(T); quiet = true; closeAc(); hint.classList.remove('show'); }
    // Shift+Enter / Alt+Enter: yeni satır (motor satır sonunu boşluk sayar; `->` satır başında yazılabilir)
    if (e.key === 'Enter' && opts.enter && (e.shiftKey || e.altKey) && !e.ctrlKey && !e.metaKey && input._grow) { e.preventDefault(); e.stopImmediatePropagation(); U.growField.newline(input); return; }
    if (e.key === 'Enter' && opts.enter && !e.shiftKey && !e.altKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      const t = input.value; closeAc(); hint.classList.remove('show');
      if (opts.onEnter) opts.onEnter(t); else submit(host, t);
    }
    if (e.key === 'Escape') { closeAc(); hint.classList.remove('show'); }
  }, true);
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) { clearTimeout(T); closeAc(); hint.classList.remove('show'); } }, 150));
  input.addEventListener('focus', () => { quiet = false; });
  input.addEventListener('bargrow', () => { if (hint.classList.contains('show')) place(hint); if (ac.classList.contains('show')) place(ac); });
  addEventListener('resize', () => { if (ac.classList.contains('show')) place(ac); if (hint.classList.contains('show')) place(hint); });
  addEventListener('xbplace', () => { if (ac.classList.contains('show')) place(ac); });   // blok şeridi açıldı / yer değiştirdi
  // hata düzeltme şeridi (duzelt.js): tamamlama listesinden SONRA, blok alanından ÖNCE bağlanır → Esc sırası: liste → şerit → blok / pencere
  const xf = G.XFIX && G.XFIX.attach && opts.fix !== false ? G.XFIX.attach(input, host, { active: opts.active }) : null;
  const blok =G.XBLOK && opts.blok !== false ? G.XBLOK.attach(input, host, {}) : null;
  return { update, refresh: sched, close() { closeAc(); hint.classList.remove('show'); }, badge, blok, xf, detach() { badge.remove(); hint.remove(); ac.remove(); if (blok) blok.detach(); if (xf) xf.detach(); } };
}
// çubuktan gelen metni işler: formül / değer → host.setCell, komut → runCommand
function submit(host, text) {
  const k = classify(text, host.wb(), true);
  let a = null; try { a = host.activeCell(); } catch (e) { a = null; }
  // etkin hücre motorun "yeri göstermiş oluyoruz" kuralı için verilir (boş ve tablo dışındaysa sonuç oraya yazılır)
  if (k === 'command') return runCommand(host, text, a && a.r != null ? { active: { r: a.r, c: a.c } } : {});
  if (k === 'def') { const wb = host.wb(); wb.code = upsertDef(wb.code || '', text.trim()); wb.dirty = true; wb.emit && wb.emit(); U.toast('✓ Fonksiyon eklendi (Fonksiyonlar sekmesi)'); panels.forEach(p => p.refresh()); return null; }
  if (!a || a.r == null || a.c == null) { U.toast('Önce yazılacak hücreyi seçin', 'warn'); return null; }
  return host.setCell(a.r, a.c, text);
}
// formül + komut çubuğu bileşeni (modern görünüm için)
function commandBar(host, opts) {
  opts = opts || {};
  const name = h('button', { class: 'xp-namebox', title: 'Hücreye git' });
  const ov = h('div', { class: 'xp-cov', 'aria-hidden': 'true' });
  const inp = h('textarea', { class: 'xp-cinp', rows: '1', wrap: 'soft', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'go', 'aria-label': 'Formül ve komut çubuğu', title: 'Enter: çalıştır / yaz · Shift+Enter ya da Alt+Enter: yeni satır', placeholder: opts.placeholder || 'Değer, =formül ya da komut yazın (ör. list if Adet > 5)' });
  const wrap = h('div', { class: 'xp-cin' }, ov, inp);
  const run = h('button', { class: 'xp-ib xp-run', title: 'Çalıştır / yaz (Enter)', html: icon('check') });
  const badgeBox = h('span', { class: 'xp-badgebox' });
  const el = h('div', { class: 'xp-cbar' }, name, badgeBox, wrap, run);
  let orig = '';
  // çok satırlı, kendiliğinden büyüyen çubuk: odaktayken ya da kaydedilmemiş taslak varken büyür
  if (U.growField) U.growField(inp, { max: 6, active: () => document.activeElement === inp || inp.value !== orig });
  const syncScroll = () => { ov.scrollLeft = inp.scrollLeft; ov.scrollTop = inp.scrollTop; };
  const paintOv = () => {
    const t = inp.value; const k = classify(t, host.wb());
    // renkli katman girdiyle aynı yerden satır sarar; sondaki boş satır da yer tutsun diye görünmez bir karakter eklenir
    if (k === 'command') { ov.innerHTML = hlCommand(t).html + '\u200b'; wrap.classList.add('hl'); } else { ov.textContent = ''; wrap.classList.remove('hl'); }
    syncScroll();
  };
  const doSubmit = async t => {
    if (t === orig && classify(t, host.wb()) !== 'command') { inp.blur(); return; }
    const r = await submit(host, t);
    if (classify(t, host.wb()) === 'command' || (r && r.ok !== undefined)) { inp.value = ''; }
    el.update();
  };
  // formül yardımcısı (yalnız `=` ile başlayan metinde; komutlar kendi tamamlamasıyla): attachBar'dan ÖNCE bağlanır ki
  // liste açıkken Tab / Enter / Esc listeye gitsin, çubuğun "çalıştır"ına değil
  if (U.formulaAutocomplete) U.formulaAutocomplete(inp, () => host.wb(), () => { let a = null; try { a = host.activeCell(); } catch (e) { a = null; } return { si: host.si ? host.si() : host.wb().active, r: a && a.r != null ? a.r : -1, c: a && a.c != null ? a.c : 0 }; },
    { formulaOnly: true, preview: m => { if (host.marks) host.marks('fx', m ? [Object.assign({ color: '#f59e0b' }, m)] : null); } });
  const bar = attachBar(inp, host, { enter: true, badgeParent: badgeBox, onEnter: t => doSubmit(t), onHistory: paintOv });
  inp.addEventListener('input', paintOv);
  inp.addEventListener('scroll', syncScroll);
  inp.addEventListener('keyup', syncScroll);
  inp.addEventListener('bargrow', syncScroll);
  inp.addEventListener('focus', () => { orig = inp.value; });
  inp.addEventListener('keydown', e => { if (e.key === 'Escape') { inp.value = orig; paintOv(); bar.update(); inp.blur(); } });
  run.onclick = () => doSubmit(inp.value);
  name.onclick = async () => {
    const v = await U.prompt('Git', name.textContent, 'Hücre ya da alan (ör: B5 veya A1:D20)'); if (!v) return;
    const g = G.XIO && G.XIO.refToRange ? G.XIO.refToRange(v.trim().toUpperCase()) : null;
    if (g && host.select) host.select(g); else U.toast('Geçersiz adres', 'warn');
  };
  el.update = () => {
    const a = host.activeCell(); const wb = host.wb();
    if (!a || a.r == null) { name.textContent = '—'; return; }
    name.textContent = X.addr(a.r, a.c);
    // kutu görünümü kullanılırken (kutu odakta, tablodan seçiliyor) çubuktaki komut etkin hücrenin metniyle değiştirilmez
    if (document.activeElement !== inp && !(inp._xb && inp._xb.busy && inp._xb.busy())) { inp.value = wb.editText(host.si(), a.r, a.c); orig = inp.value; paintOv(); bar.update(); }
  };
  el.input = inp; el.bar = bar;
  setTimeout(() => el.update(), 0);
  return el;
}

// ================= Hazır sekmeler =================
// 1) Fonksiyonlar (def editörü)
// ================= def kod kutusunda tamamlama =================
// Yazarken: Python sözcükleri (if / elif / else / return / and / or / not / in / True / False / None / def), sütun başlıkları (harfiyle),
// tanımlı def adları (Ad()), hazır işlevler (round( …; motorun BUILTINS listesinden), noktadan sonra metin yöntemleri (.upper() …; METHODS).
// `def ` sonrası ve parametre parantezinde yalnız sütunlar (ad = hedef sütun, parametre = girdi sütunu). Dize / yorum içinde açılmaz.
// Tuşlar: ↑↓ gez · Tab seçer · Enter yalnız ↑↓ ile gezildiyse seçer (yoksa yeni satır) · Esc kapatır · Ctrl+Boşluk elle açar.
const PY_WORDS = [['if', 'if ', 'koşul'], ['elif', 'elif ', 'başka koşul'], ['else', 'else:', 'hiçbiri değilse'], ['return', 'return ', 'sonucu döndür'], ['and', 'and ', 've'], ['or', 'or ', 'veya'],
  ['not', 'not ', 'değil'], ['in', 'in ', 'içinde (ör. Durum in ("A", "B"))'], ['True', 'True', 'doğru'], ['False', 'False', 'yanlış'], ['None', 'None', 'boş'], ['def', 'def ', 'yeni fonksiyon']];
function caretXY(ta) {
  const cs = getComputedStyle(ta), m = document.createElement('div');
  ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'tabSize', 'paddingTop', 'paddingLeft', 'paddingRight', 'borderTopWidth', 'borderLeftWidth', 'boxSizing', 'textIndent'].forEach(p => { m.style[p] = cs[p]; });
  Object.assign(m.style, { position: 'fixed', left: '-9999px', top: '0', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', wordBreak: cs.wordBreak, width: ta.clientWidth + 'px' });
  m.textContent = ta.value.slice(0, ta.selectionStart);
  const sp = document.createElement('span'); sp.textContent = '​'; m.append(sp); document.body.append(m);
  const r = ta.getBoundingClientRect(), x = r.left + sp.offsetLeft - ta.scrollLeft, y = r.top + sp.offsetTop - ta.scrollTop, lh = sp.offsetHeight || parseFloat(cs.lineHeight) || 18;
  m.remove();
  return { x, y, bottom: y + lh };
}
function defCompletions(text, cursor, host, forced) {
  const ls = text.lastIndexOf('\n', cursor - 1) + 1, line = text.slice(ls, cursor);
  // dize / yorum içinde değil mi
  let q = null; for (let i = 0; i < line.length; i++) { const ch = line[i]; if (q) { if (ch === '\\') i++; else if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '#') return null; }
  if (q) return null;
  const tm = /[\p{L}_][\p{L}\p{N}_]*$/u.exec(line), tok = tm ? tm[0] : '';
  const before = line.slice(0, line.length - tok.length), method = /\.\s*$/.test(before) && /[\p{L}\p{N}_)"\]]\.\s*$/u.test(before);
  if (!tok && !method && !forced) return null;
  if (tok && /^\d/.test(tok)) return null;
  const fp = fold(tok), out = [], seen = new Set();
  const add = (label, insert, detail, kind) => { const k = label; if (seen.has(k) || (fp && !fold(label).startsWith(fp)) || (tok && label === tok && insert === tok)) return; seen.add(k); out.push({ label, insert, detail, kind, start: cursor - tok.length, end: cursor }); };
  if (method) { ((XC() && XC().METHODS) || []).forEach(n => add(n, n + '()', 'Metin yöntemi', 'fn')); return out.slice(0, 12); }
  const wb = host.wb(), si = host.si ? host.si() : wb.active;
  let cols = []; try { cols = XC().columns(wb, si).filter(c => c.header); } catch (e) { cols = []; }
  const colItems = () => cols.forEach(c => { const n = String(c.header).replace(/\s+/g, '_'); add(n, n, 'Sütun ' + c.letter, 'col'); });
  const defHead = /^\s*def\s+[\p{L}\p{N}_]*$/u.test(line) || (/^\s*def\s+[\p{L}_][\p{L}\p{N}_]*\s*\([^)]*$/u.test(line));
  if (defHead) { colItems(); if (/^\s*def\s+[\p{L}\p{N}_]*$/u.test(line)) cols.forEach(c => { const L = c.letter; if (!fp || L.toLowerCase().startsWith(fp)) add(L, L, 'Sütun harfi · ' + c.header, 'col'); }); return out.slice(0, 12); }
  let defs = {}; try { defs = XC().parseDefs(text).defs; } catch (e) { defs = {}; }
  const lineStart = !before.trim();
  PY_WORDS.forEach(([w, ins, d]) => { if (lineStart || !['elif', 'else', 'def'].includes(w)) add(w, ins, 'Python · ' + d, 'kw'); });
  Object.keys(defs).forEach(n => add(n + '()', n + '()', 'Fonksiyon (def)', 'def'));
  colItems();
  ((XC() && XC().BUILTINS) || []).forEach(n => add(n + '()', n + '(', 'Hazır işlev', 'fn'));
  return out.slice(0, 12);
}
function attachDefAc(ta, host) {
  const ac = h('div', { class: 'xp-ac xp-defac', role: 'listbox', 'aria-label': 'Kod tamamlama' }); document.body.append(ac);
  let items = [], act = 0, moved = false;
  const close = () => { items = []; ac.classList.remove('show'); };
  const choose = it => {
    if (!it) return;
    ta.setRangeText(it.insert, it.start, it.end, 'end');
    // argümanlı yöntemde imleç parantez içine (replace(…)); upper() / strip() gibi argümansızlarda sonda kalır
    if (/\(\)$/.test(it.insert) && it.kind === 'fn' && !/^(upper|lower|strip|lstrip|rstrip|title)\(\)$/.test(it.insert)) { const p = ta.selectionStart - 1; ta.setSelectionRange(p, p); }
    close(); ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus();
  };
  const paint = () => {
    ac.innerHTML = '';
    if (!items.length) { ac.classList.remove('show'); return; }
    items.forEach((it, i) => ac.append(h('button', { class: 'xp-ac-i' + (i === act ? ' on' : ''), type: 'button', onmousedown: e => e.preventDefault(), onclick: () => choose(it) },
      h('span', { class: 'xp-ac-k xp-k-' + it.kind, text: it.kind === 'kw' ? 'K' : it.kind === 'col' ? 'S' : it.kind === 'def' ? 'ƒ' : '()' }), h('b', { text: it.label }), h('small', { text: it.detail }))));
    ac.classList.add('show'); place();
    const on = ac.querySelector('.xp-ac-i.on'); if (on && on.scrollIntoView && ac.scrollHeight > ac.clientHeight) on.scrollIntoView({ block: 'nearest' });
  };
  // imleç satırının altı / üstü; açık def blok şeridini örtmez (U.floatPlace)
  const place = () => { if (!ac.classList.contains('show') || !ta.isConnected) return; const p = caretXY(ta); U.floatPlace(ac, { left: p.x, top: p.y, bottom: p.bottom }); };
  addEventListener('xbplace', place);
  const update = forced => {
    if (document.activeElement !== ta || ta.selectionStart !== ta.selectionEnd) { close(); return; }
    let r = null; try { r = defCompletions(ta.value, ta.selectionStart, host, forced); } catch (e) { r = null; }
    items = r || []; act = 0; moved = false; paint();
  };
  ta.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === ' ' || e.code === 'Space')) { e.preventDefault(); e.stopImmediatePropagation(); update(true); return; }
    if (!items.length || !ac.classList.contains('show')) return;
    const mods = e.ctrlKey || e.metaKey || e.altKey || e.shiftKey;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !mods) { e.preventDefault(); e.stopImmediatePropagation(); act = (act + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; moved = true; paint(); return; }
    if ((e.key === 'Tab' && !mods) || (e.key === 'Enter' && moved && !mods)) { e.preventDefault(); e.stopImmediatePropagation(); choose(items[act]); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    if (e.key === 'Enter' || /^(Arrow|Home|End|Page)/.test(e.key)) close();
  }, true);
  ta.addEventListener('input', () => update(false));
  ta.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== ta) close(); }, 150));
  ta.addEventListener('mousedown', close);
  floating.push(close);
  return { close, isOpen: () => ac.classList.contains('show'), el: ac };
}

function renderFuncs(el, host, panel) {
  el.innerHTML = '';
  const gutter = h('div', { class: 'xp-gutter' });
  const hl = h('pre', { class: 'xp-hlc', 'aria-hidden': 'true' });
  const ta = h('textarea', { class: 'xp-ta', spellcheck: 'false', wrap: 'soft', autocapitalize: 'off', autocomplete: 'off', 'aria-label': 'Fonksiyon kodu (def)' });
  const code = h('div', { class: 'xp-code' }, gutter, h('div', { class: 'xp-edw' }, hl, ta));
  const errs = h('div', { class: 'xp-errs' });
  const list = h('div', { class: 'xp-fnlist' });
  const saved = h('small', { class: 'xp-saved', text: '' });
  el.append(
    h('div', { class: 'xp-bar' },
      h('button', { class: 'xp-btn primary', onclick: () => newFn() }, h('span', { html: icon('plus') }), 'Yeni fonksiyon'),
      h('button', { class: 'xp-btn', title: 'Örnek fonksiyonlar', onclick: () => panel.show('cards') }, 'Örnekler'),
      h('span', { class: 'xp-grow' }), saved),
    h('p', { class: 'xp-muted xp-tip', html: 'Ad = hedef sütun, parametreler = girdi sütunları (başlık adı ya da harf). <code>def Tutar(Adet, Fiyat): return Adet * Fiyat</code>' }),
    code, errs,
    h('div', { class: 'xp-sub' }, 'Tanımlı fonksiyonlar'), list);
  const defAc = attachDefAc(ta, host);   // blok alanından önce: liste açıkken Esc / Tab önce listeye gider
  // def kodunda hata / şüpheli sonuç önerisi: hata listesinin altında (liste → şerit → blok Esc sırası)
  const fixSlot = h('div', { class: 'xp-fixslot' });
  if (G.XFIX && G.XFIX.attach) { errs.insertAdjacentElement('afterend', fixSlot); G.XFIX.attach(ta, host, { mode: 'def', mount: fixSlot }); }
  if (G.XBLOK) G.XBLOK.attach(ta, host, { mode: 'def' });
  const st ={ wb: host.wb(), code: host.wb().code || '' };
  el._xp = st;
  ta.value = st.code;
  let T = 0;
  const lineH = () => parseFloat(getComputedStyle(ta).lineHeight) || 19;
  function paint() {
    const text = ta.value;
    let P; try { P = XC().parseDefs(text); } catch (e) { P = { defs: {}, errors: [{ line: 1, msg: e.message }], failed: {} }; }
    st.P = P;
    const eLines = new Set(P.errors.map(e => e.line));
    const lines = text.split('\n');
    hl.innerHTML = lines.map((ln, i) => { const x = hlPyLine(ln); return '<div class="xp-ln">' + (eLines.has(i + 1) ? `<span class="xp-eline">${x || ' '}</span>` : x) + '</div>'; }).join('');
    gutter.innerHTML = lines.map((_, i) => `<div class="${eLines.has(i + 1) ? 'err' : ''}">${i + 1}</div>`).join('');
    syncGutter();
    errs.innerHTML = '';
    if (P.errors.length) {
      errs.append(h('div', { class: 'xp-errs-h' }, h('span', { html: icon('info') }), `${P.errors.length} hata`));
      P.errors.slice(0, 20).forEach(e => errs.append(h('button', { class: 'xp-err', title: 'Satıra git', onclick: () => gotoLine(e.line) }, h('b', { text: 'Satır ' + e.line }), h('span', { text: e.msg }))));
    }
  }
  // sarılan satırlarda numara, satırın ilk görsel satırında kalsın: numara kutusu yüksekliği = satır bloğu yüksekliği
  function syncGutter() {
    const L = hl.children, G = gutter.children;
    for (let i = 0; i < G.length; i++) { const hh = L[i] ? L[i].offsetHeight : 0; G[i].style.height = hh > 0 ? hh + 'px' : ''; }
  }
  if (G.ResizeObserver) new ResizeObserver(() => syncGutter()).observe(hl);
  function gotoLine(n) {
    const lines = ta.value.split('\n'); let pos = 0; for (let i = 0; i < n - 1 && i < lines.length; i++) pos += lines[i].length + 1;
    ta.focus(); ta.setSelectionRange(pos, pos + (lines[n - 1] || '').length);
    const ln = hl.children[n - 1];
    code.scrollTop = Math.max(0, (ln ? ln.offsetTop : (n - 1) * lineH()) - 2 * lineH());
  }
  function save() {
    const wb = host.wb();
    if (wb.code !== ta.value) { wb.code = ta.value; wb.dirty = true; st.code = ta.value; saved.textContent = 'Kaydedildi'; try { wb.emit(); } catch (e) { } if (host.save) try { host.save(); } catch (e) { } renderList(); }
  }
  function setCode(t) { ta.value = t; paint(); clearTimeout(T); save(); }
  function newFn() {
    const wb = host.wb(); let s = null;
    try { const rg = host.ranges(); s = rg && rg.length ? XC().fromSelection(wb, host.si(), rg, 'def') : null; } catch (e) { s = null; }
    const t = s && s.def ? s.def : 'def Yeni(Adet, Fiyat): return Adet * Fiyat';
    const base = ta.value.replace(/\s+$/, '');
    setCode((base ? base + '\n\n' : '') + '# Yeni fonksiyon\n' + t + '\n');
    gotoLine(ta.value.split('\n').length - 1);
  }
  ta.addEventListener('input', () => { paint(); saved.textContent = 'Yazılıyor…'; clearTimeout(T); T = setTimeout(save, 450); });
  ta.addEventListener('blur', () => { clearTimeout(T); save(); });
  // kutu içeriğe göre boyutlandığı için kendi içinde kaymamalı (renkli katmanla hizası bozulur)
  ta.addEventListener('scroll', () => { if (ta.scrollTop || ta.scrollLeft) { ta.scrollTop = 0; ta.scrollLeft = 0; } });
  ta.addEventListener('keydown', e => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const a = ta.selectionStart, b = ta.selectionEnd, v = ta.value;
      if (a === b && !e.shiftKey) { ta.setRangeText('    ', a, b, 'end'); }
      else {
        const ls = v.lastIndexOf('\n', a - 1) + 1; const seg = v.slice(ls, b);
        const out = e.shiftKey ? seg.replace(/^ {1,4}/gm, '') : seg.replace(/^/gm, '    ');
        ta.setRangeText(out, ls, b, 'select');
      }
      ta.dispatchEvent(new Event('input'));
    } else if (e.key === 'Enter' && !e.ctrlKey) {
      e.preventDefault();
      const a = ta.selectionStart, v = ta.value; const ls = v.lastIndexOf('\n', a - 1) + 1; const line = v.slice(ls, a);
      let ind = (/^\s*/.exec(line) || [''])[0]; if (/:\s*(#.*)?$/.test(line)) ind += '    ';
      ta.setRangeText('\n' + ind, a, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input'));
    } else if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); clearTimeout(T); save(); }
    // Esc sırası: önce tamamlama listesi, sonra blok şeridi (ikisi de kendi yakalayıcısında), sonra kod kutusundan çık (kaydeder)
    else if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); ta.blur(); }
    e.stopPropagation();
  });
  function renderList() {
    list.innerHTML = '';
    const wb = host.wb(), si = host.si(); const P = st.P || XC().parseDefs(ta.value);
    const names = Object.keys(P.defs);
    if (!names.length && !Object.keys(P.failed || {}).length) { list.append(h('p', { class: 'xp-muted', text: 'Henüz fonksiyon yok. “Yeni fonksiyon” ile başlayın.' })); return; }
    for (const n of names) {
      const d = P.defs[n];
      const tgt = safe(() => XC().resolveColumn(wb, si, n));
      const missing = d.params.filter(p => !safe(() => XC().resolveColumn(wb, si, p)));
      let fx = null; try { fx = XC().defToFormula(n, { wb, si, code: ta.value }); } catch (e) { fx = null; }
      const row = h('div', { class: 'xp-fn' },
        h('div', { class: 'xp-fn-h' }, h('b', { class: 'xp-fn-n', text: n }), h('span', { class: 'xp-muted', text: '(' + d.params.join(', ') + ')' }), h('button', { class: 'xp-link', text: 'satır ' + d.line, onclick: () => gotoLine(d.line) })),
        h('div', { class: 'xp-fn-meta' },
          h('span', { class: 'xp-tag', text: tgt ? `→ ${tgt.letter} sütunu${tgt.header && tgt.header !== n ? ' «' + tgt.header + '»' : ''}` : '→ yeni sütun açılır' }),
          missing.length ? h('span', { class: 'xp-tag warn', text: 'Bulunamayan sütun: ' + missing.join(', ') }) : null,
          h('span', { class: 'xp-tag ' + (fx ? 'ok' : 'val'), title: fx ? '=' + fx : 'Bu fonksiyonun Excel karşılığı yok; sonuç değer olarak yazılır', text: fx ? 'Excel formülü olarak kaydedilir' : 'Değer olarak kaydedilir' })),
        h('div', { class: 'xp-fn-act', onmousedown: e => { if (e.target.closest('button')) e.preventDefault(); } },
          h('button', { class: 'xp-btn sm primary', onclick: () => { clearTimeout(T); save(); runCommand(host, n + '()'); } }, h('span', { html: icon('check') }), 'Çalıştır'),
          h('button', { class: 'xp-btn sm', onclick: () => { clearTimeout(T); save(); runCommand(host, 'new ' + n + '()'); } }, 'Yeni sayfaya'),
          h('button', { class: 'xp-btn sm', title: 'Komutu çubuğa yaz', onclick: () => host.insertText(n + '()') }, 'Çubuğa')));
      list.append(row);
    }
    for (const k of Object.keys(P.failed || {})) {
      const f = P.failed[k];
      list.append(h('div', { class: 'xp-fn bad' }, h('div', { class: 'xp-fn-h' }, h('b', { class: 'xp-fn-n', text: k }), h('span', { class: 'xp-tag warn', text: 'hatalı' }), h('button', { class: 'xp-link', text: 'satır ' + f.line, onclick: () => gotoLine(f.line) })), h('small', { class: 'xp-muted', text: f.msg })));
    }
  }
  st.paint = paint; st.renderList = renderList; st.ta = ta; st.ac = defAc;
  paint(); renderList();
}
function updateFuncs(el, host) {
  const st = el._xp; if (!st) return;
  const wb = host.wb();
  if (wb !== st.wb || ((wb.code || '') !== st.code && document.activeElement !== st.ta)) { st.wb = wb; st.code = wb.code || ''; st.ta.value = st.code; st.paint(); }
  st.renderList();
}
const safe = f => { try { return f(); } catch (e) { return null; } };
// Formülde satırı göreli tek hücre / tek satırlık aralık başvurusu var mı (D2, $D2, Sayfa2!A2, D2:F2; D$2, D2:D15 sayılmaz)
function rowRelative(text) {
  let toks; try { toks = X.tokenize(X.toStore(String(text || '').replace(/^\s*=/, ''))); } catch (e) { return false; }
  for (let i = 0; i < toks.length; i++) {
    const a = toks[i]; if (a.t !== 'ref') continue;
    const b = toks[i + 1] && toks[i + 1].t === ':' && toks[i + 2] && toks[i + 2].t === 'ref' ? toks[i + 2] : null;
    if (b) { i += 2; if (!a.ar && !b.ar && a.r === b.r) return true; continue; }
    if (!a.ar) return true;
  }
  return false;
}

// sözlük / kart araması: 0 ad tam · 1 ad başı · 2 Türkçe karşılık · 3 ad içinde · 5 açıklama / örnek · 9 uymuyor (Türkçe harf duyarsız)
const ff = s => (U.foldTr ? U.foldTr(s) : lower(s));
function cardScore(c, q) {
  if (!q) return 0;
  const f = ff(q), t = ff(c.title), w = t.split(/[\s·(,/]+/).filter(Boolean);
  if (t === f || w[0] === f) return 0;
  if (w.some(x => x.startsWith(f))) return 1;
  if (String(c.syn || '').split(',').some(s => ff(s.trim()).startsWith(f))) return 2;
  if (t.includes(f)) return 3;
  return ff(c.title + ' ' + (c.syn || '') + ' ' + c.desc + ' ' + c.example + ' ' + (c.ex2 || '') + ' ' + (c.en || '') + ' ' + c.cat + ' ' + (c.uses || []).map(u => u.join(' ')).join(' ')).includes(f) ? 5 : 9;
}

// 2) Formül kartları
function renderCards(el, host, panel) {
  el.innerHTML = '';
  const q = h('input', { class: 'xp-inp xp-search', placeholder: 'Sözlükte ara: list, seç, renk, graph, lookup, topla…', spellcheck: 'false', 'aria-label': 'Sözlükte ara' });
  const chips = h('div', { class: 'xp-chips' });
  const listEl = h('div', { class: 'xp-cards' });
  // "Nasıl okunur": kaynak → süzgeç → hedef; kullanıcının örneği sözcük sözcük açıklanmış
  const how = h('details', { class: 'xp-how' });
  how.innerHTML = `<summary><b>Nasıl okunur?</b> kaynak → süzgeç → hedef</summary>
    <p>Komut konuşur gibi yazılır: <b>neyi</b> (kaynak) · <b>hangilerini</b> (süzgeç) · <b>nereye</b> (hedef). Parçaların sırası serbesttir; virgül ve <code>and</code> dolgudur.</p>
    <div class="xp-how-ex"><span><code>list A</code><small>A sütununu al</small></span><span><code>choose 1,3</code><small>1. ve 3. öğeyi seç</small></span><span><code>append to E</code><small>E'nin altına ekle</small></span><span><code>name GEREKLİ</code><small>başlığı GEREKLİ yap</small></span></div>
    <div class="xp-how-ex"><span><code>copy A</code><small>A'yı kopyala</small></span><span><code>to G</code><small>G sütununa</small></span><span><code>name Dikkatli OL</code><small>başlığı bu olsun</small></span><span><code>color yellow</code><small>yazılanı sarıya boya</small></span></div>
    <div class="xp-how-ex"><span><code>graph</code><small>grafik ekle</small></span><span><code>x Ürün</code><small>yatay eksen</small></span><span><code>y Tutar</code><small>değerler</small></span><span><code>to K1</code><small>K1'e koy</small></span></div>
    <p class="xp-muted">Uygulama sırası hep aynıdır: kaynak → rows → koşul → unique → sort → top → choose 1,3 → hesap → hedef + name → color. Adımlar <code>-&gt;</code> ile zincirlenir. Aşağıda her sözcüğün anlamı ve örneği var.</p>`;
  if (!LS.get('howSeen', false)) { how.open = true; LS.set('howSeen', true); }
  el.append(h('div', { class: 'xp-srow' }, h('span', { html: icon('search') }), q), how, chips,
    h('p', { class: 'xp-muted xp-tip', html: 'İpucu: <code>=D2*E2 to F</code> formülü F sütununun bütün satırlarına yazar (<code>to Net rows 5:15</code> yalnız o satırlara). Ctrl+Enter seçili hücrelerin hepsine yazar.' }), listEl);
  const cards = XC().CARDS || [];
  const cats = ['Tümü', ...new Set(cards.map(c => c.cat))];
  let cat = 'Tümü', openId = null;
  cats.forEach(c => chips.append(h('button', { class: 'xp-chip' + (c === cat ? ' on' : ''), text: c, onclick: () => { cat = c; chips.querySelectorAll('.xp-chip').forEach(b => b.classList.toggle('on', b.textContent === c)); draw(); } })));
  const touch = id => { const r = LS.get('recent', []).filter(x => x !== id); r.unshift(id); LS.set('recent', r.slice(0, 6)); };
  const card = c => {
    const isOpen = openId === c.id;
    const el2 = h('div', { class: 'xp-card' + (isOpen ? ' open' : ''), 'data-id': c.id });
    const head = h('button', { class: 'xp-card-h', onclick: () => { openId = isOpen ? null : c.id; draw(); } },
      h('span', { class: 'xp-card-k k-' + (c.kind || 'command'), text: c.kind === 'formula' ? 'fx' : c.kind === 'def' ? 'def' : '›_' }),
      h('span', { class: 'xp-card-t' }, h('b', { text: c.title }), c.syn ? h('em', { class: 'xp-card-syn', text: ' ' + c.syn }) : null, h('small', { text: c.desc })));
    el2.append(head);
    if (isOpen) {
      const det = h('div', { class: 'xp-card-d' });
      det.append(h('p', { text: c.desc }));
      if (c.kind === 'formula') {
        det.append(h('div', { class: 'xp-ex' }, h('small', { text: 'Türkçe' }), h('code', { text: c.template })), h('div', { class: 'xp-ex' }, h('small', { text: 'English' }), h('code', { text: c.en || c.template })));
        if (c.ex2) det.append(h('div', { class: 'xp-ex' }, h('small', { text: 'Ayrıca' }), h('code', { text: c.ex2 })));
      } else if (c.dict && c.kind !== 'def') {
        if (c.syn) det.append(h('div', { class: 'xp-ex' }, h('small', { text: 'Türkçesi' }), h('code', { text: c.syn })));
        det.append(h('div', { class: 'xp-ex' }, h('small', { text: 'Örnek' }), h('code', { html: c.template[0] === '=' ? c.template.replace(/</g, '&lt;') : hlCommand(c.template).html })));
        if (c.ex2) det.append(h('div', { class: 'xp-ex' }, h('small', { text: 'Ayrıca' }), h('code', { text: c.ex2 })));
        if (c.need) det.append(h('p', { class: 'xp-muted', text: c.need === 'file' ? 'Çalıştırınca dosya penceresi açılır.' : 'Çalıştırınca seçim / arama kutusu açılır.' }));
      } else if (c.kind === 'def') det.append(h('pre', { class: 'xp-ex-pre', html: c.template.split('\n').map(hlPyLine).join('\n') }));
      else det.append(h('div', { class: 'xp-ex' }, h('small', { text: 'Örnek' }), h('code', { html: hlCommand(c.template).html })));
      const ub = usesBox(c, ex2 => { touch(c.id); if (XC().isDef(ex2)) { copyText(ex2); U.toast('✓ Kopyalandı'); } else host.insertText(ex2); });
      if (ub) det.append(ub);
      const acts = h('div', { class: 'xp-card-a' });
      if (c.kind === 'def') {
        acts.append(h('button', { class: 'xp-btn sm primary', onclick: () => { touch(c.id); const wb = host.wb(); wb.code = upsertDef(wb.code || '', c.template); wb.dirty = true; try { wb.emit(); } catch (e) { } panel.show('funcs'); panels.forEach(p => p.refresh()); U.toast('✓ Fonksiyonlara eklendi'); } }, h('span', { html: icon('plus') }), 'Fonksiyonlara ekle'));
      } else if (c.dict && c.kind !== 'formula') {
        acts.append(h('button', { class: 'xp-btn sm primary', 'data-act': 'bar', onclick: () => { touch(c.id); host.insertText(c.template); } }, h('span', { html: icon('plus') }), 'Çubuğa koy'));
        if (c.safe) acts.append(h('button', { class: 'xp-btn sm', 'data-act': 'try', title: 'Sayfayı değiştirmez; sonucu pencerede gösterir', onclick: () => { touch(c.id); runCommand(host, c.template); } }, 'Dene'));
      } else {
        acts.append(h('button', { class: 'xp-btn sm primary', onclick: () => { touch(c.id); host.insertText(c.template); } }, h('span', { html: icon('plus') }), 'Ekle'));
        if (c.kind === 'formula') acts.append(h('button', { class: 'xp-btn sm', onclick: () => { touch(c.id); const a = host.activeCell(); if (!a || a.r == null) { U.toast('Önce bir hücre seçin', 'warn'); return; } host.setCell(a.r, a.c, c.template); U.toast('✓ ' + X.addr(a.r, a.c) + ' hücresine yazıldı'); } }, 'Hücreye yaz'));
        // satıra göre değişen formül (ör. =EĞER(D2>50;…)): etkin hücrenin sütununda tablonun bütün veri satırlarına
        if (c.kind === 'formula' && host.applyColumn && rowRelative(c.template)) acts.append(h('button', { class: 'xp-btn sm', 'data-act': 'column', title: 'Etkin hücrenin sütununda tablonun bütün veri satırlarına yazar (başlık ve özet satırı hariç)', onclick: () => { touch(c.id); const a = host.activeCell(); if (!a || a.r == null) { U.toast('Önce bir hücre seçin', 'warn'); return; } Promise.resolve(host.applyColumn(a.r, a.c, c.template)).catch(e => U.toast(String(e && e.message || e), 'warn')); } }, h('span', { html: icon('fillDown') }), 'Sütuna uygula'));
        else acts.append(h('button', { class: 'xp-btn sm', onclick: () => { touch(c.id); runCommand(host, c.template); } }, 'Örneği çalıştır'));
      }
      acts.append(h('button', { class: 'xp-btn sm', onclick: () => { touch(c.id); copyText(c.kind === 'formula' ? c.template : c.template); U.toast('✓ Kopyalandı'); } }, h('span', { html: icon('copy') }), 'Kopyala'));
      det.append(acts); el2.append(det);
    }
    return el2;
  };
  function draw() {
    listEl.innerHTML = '';
    const ql = lower(q.value.trim());
    // aramada önce adı / Türkçe karşılığı uyanlar (renk → color), sonra açıklamasında geçenler; gruplar en iyi eşleşmesine göre sıralanır
    const vis = cards.filter(c => (cat === 'Tümü' || c.cat === cat) && cardScore(c, ql) < 9);
    if (ql) vis.sort((a, b) => cardScore(a, ql) - cardScore(b, ql));
    if (!vis.length) { listEl.append(h('p', { class: 'xp-muted', text: 'Eşleşen kart yok.' })); return; }
    if (!ql && cat === 'Tümü') {
      const rec = LS.get('recent', []).map(id => cards.find(c => c.id === id)).filter(Boolean);
      if (rec.length) { listEl.append(h('div', { class: 'xp-sub', text: 'Son kullanılanlar' })); rec.forEach(c => listEl.append(card(c))); }
    }
    const groups = [...new Set(vis.map(c => c.cat))];
    for (const g of groups) { listEl.append(h('div', { class: 'xp-sub', text: g })); vis.filter(c => c.cat === g).forEach(c => listEl.append(card(c))); }
  }
  q.addEventListener('input', draw);
  q.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { const first = listEl.querySelector('.xp-card-h'); first && first.click(); } });
  draw();
}

// 3) Geçmiş / Sonuç
function renderHist(el, host) {
  el.innerHTML = '';
  if (state.lastError) el.append(h('div', { class: 'xp-lasterr' }, h('div', { class: 'xp-sub', text: 'Son hata' }), h('code', { class: 'xp-eb-line', html: hlCommand(state.lastError.line).html }), h('p', { text: state.lastError.msg })));
  if (state.lastList) {
    const L = state.lastList;
    const t = h('table', { class: 'xp-mini' }, h('thead', null, h('tr', null, h('th', { text: '#' }), ...L.headers.slice(0, 5).map(x => h('th', { text: x })))),
      h('tbody', null, ...L.rows.slice(0, 6).map((r, i) => h('tr', null, h('td', { text: String(L.rowNumbers ? L.rowNumbers[i] : i + 1) }), ...r.slice(0, 5).map(v => h('td', { text: v == null ? '' : String(v) }))))));
    el.append(h('div', { class: 'xp-sub' }, 'Son sonuç'), h('div', { class: 'xp-lastlist' }, h('small', { text: L.title }), h('div', { class: 'xp-mini-w' }, t), h('button', { class: 'xp-btn sm', onclick: () => listView(L, host) }, 'Tümünü göster')));
  }
  el.append(h('div', { class: 'xp-sub' }, 'Komut geçmişi'));
  if (!state.hist.length) {
    el.append(h('p', { class: 'xp-muted', text: 'Çalıştırdığınız komutlar burada görünür. Denemek için birine tıklayın:' }));
    ['list if Adet > 10', 'Tutar() sum', 'color green if Durum == "Ödendi"'].forEach(x => el.append(h('button', { class: 'xp-hrow', onclick: () => host.insertText(x) }, h('code', { html: hlCommand(x).html }))));
    return;
  }
  for (const it of state.hist) {
    el.append(h('div', { class: 'xp-hitem' + (it.ok ? '' : ' bad') },
      h('span', { class: 'xp-dot', title: it.ok ? 'Çalıştı' : 'Hata' }),
      h('div', { class: 'xp-hmain' }, h('code', { html: hlCommand(it.line).html }), it.msg ? h('small', { text: short(it.msg, 140) }) : null),
      h('button', { class: 'xp-ib', title: 'Yeniden çalıştır', 'aria-label': 'Yeniden çalıştır', html: icon('redo'), onclick: () => runCommand(host, it.line) }),
      h('button', { class: 'xp-ib', title: 'Çubuğa koy', 'aria-label': 'Çubuğa koy', html: icon('pointer'), onclick: () => host.insertText(it.line) })));
  }
  el.append(h('button', { class: 'xp-link', text: 'Geçmişi temizle', onclick: () => { state.hist = []; LS.set('hist', []); renderHist(el, host); } }));
}

registerTab({ id: 'funcs', title: 'Fonksiyonlar', icon: 'calc', order: 10, render: renderFuncs, update: updateFuncs });
registerTab({ id: 'cards', title: 'Formüller', icon: 'list', order: 20, render: renderCards });
registerTab({ id: 'hist', title: 'Geçmiş', icon: 'clock', order: 30, render: renderHist, update: renderHist });

G.XP = {
  mount, registerTab, runCommand, chooseBox, pickBox, listView, previewGrid, confirmPreview, withPreview, selectionMenu, formulaFromSelection, commandBar, attachBar, addImages, readImageBlob, isImageFile, pickImages, PIC_MAX,
  // ek yardımcılar (AI sekmesi ve testler için)
  stepsView, info, infoRun, infoCards, engineWords, defCompletions, completions,
  tabs, help, classify, submit, diffBooks, cloneBook, upsertDef, hlCommand, showError, state, panels
};
})(window);
