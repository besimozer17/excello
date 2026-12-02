// Excello — modern görünüm: aynı hesap motoru ve dosya biçimleri, Excel'e benzemeyen arayüz
(function (G) {
'use strict';
const X = G.XF, M = G.XM, U = G.UI, IO = G.XIO, C = G.XC;
const { h, icon, $, $$ } = U;
const LS = { get(k, d) { try { const v = localStorage.getItem('excello.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('excello.' + k, JSON.stringify(v)); } catch (e) { } } };
const isMobile = () => matchMedia('(pointer: coarse)').matches;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// klasik görünümle aynı yerel kayıt: iki görünüm aynı çalışmayı açar
const DB = {
  db: null,
  open() { if (this.db) return Promise.resolve(this.db); return new Promise((res, rej) => { let r; try { r = indexedDB.open('excello', 1); } catch (e) { return rej(e); } r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' }); r.onsuccess = () => res(this.db = r.result); r.onerror = () => rej(r.error); }); },
  async tx(mode, fn) { const work = (async () => { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('docs', mode); const st = t.objectStore('docs'); const rq = fn(st); t.oncomplete = () => res(rq && rq.result); t.onerror = () => rej(t.error); }); })(); return Promise.race([work, new Promise((_, rej) => setTimeout(() => rej(new Error('zaman aşımı')), 3000))]); },
  // yedek yol (localStorage) yalnız küçük çalışmalar için: büyük metni tekrar üretmek tableti kilitliyor
  put(d) { return this.tx('readwrite', s => s.put(d)).catch(e => { const j = JSON.stringify(d); if (j.length > 1500000) throw e; try { localStorage.setItem('excello.doc.' + d.id, j); } catch (e2) { throw e; } }); },
  get(id) { return this.tx('readonly', s => s.get(id)).then(r => r || JSON.parse(localStorage.getItem('excello.doc.' + id) || 'null')).catch(() => JSON.parse(localStorage.getItem('excello.doc.' + id) || 'null')); },
  all() { return this.tx('readonly', s => s.getAll()); },
  del(id) { try { localStorage.removeItem('excello.doc.' + id); } catch (e) { } return this.tx('readwrite', s => s.delete(id)); }
};

// sütun türleri
const KINDS = [['text', 'Metin', 'Aa'], ['num', 'Sayı', '#'], ['money', 'Para', '₺'], ['pct', 'Yüzde', '%'], ['date', 'Tarih', '◷']];
const KIND_NF = { text: null, num: '#,##0.##', money: '#,##0.00 ₺', pct: '0%', date: 'dd.mm.yyyy' };
const AGGS = [['sum', 'Toplam'], ['avg', 'Ortalama'], ['max', 'En büyük'], ['min', 'En küçük'], ['count', 'Sayı'], ['distinct', 'Farklı']];
const OPS = [['=', 'eşittir'], ['<>', 'eşit değil'], ['>', 'büyüktür'], ['<', 'küçüktür'], ['>=', 'en az'], ['<=', 'en çok'], ['contains', 'içerir'], ['empty', 'boş'], ['filled', 'dolu']];
const TONES = [['Yeşil', '#dcfce7', '#15803d'], ['Kırmızı', '#fee2e2', '#b91c1c'], ['Turuncu', '#ffedd5', '#c2410c'], ['Sarı', '#fef9c3', '#a16207'], ['Mavi', '#dbeafe', '#1d4ed8'], ['Mor', '#ede9fe', '#6d28d9'], ['Pembe', '#fce7f3', '#be185d'], ['Turkuaz', '#ccfbf1', '#0f766e'], ['Gri', '#f4f4f5', '#3f3f46']];
const CF_OPS = [['gt', 'büyükse'], ['lt', 'küçükse'], ['ge', 'en az'], ['le', 'en çok'], ['between', 'arasındaysa'], ['eq', 'eşitse'], ['contains', 'içeriyorsa'], ['above', 'ortalamanın üstündeyse'], ['below', 'ortalamanın altındaysa'], ['top', 'en büyük N içindeyse'], ['bottom', 'en küçük N içindeyse'], ['dup', 'tekrar ediyorsa'], ['blank', 'boşsa'], ['formula', 'formüle göre']];
function stockWorkbook(withExample) {
  const wb = new M.Workbook(); wb.name = withExample ? 'Planlama ve Stok Örneği' : 'Stok ve İşleme Planı';
  const plan = wb.sheets[0]; plan.name = 'Plan';
  const operations = new M.Sheet('İşlemler'); wb.sheets.push(operations);
  const summary = new M.Sheet('Özet'); wb.sheets.push(summary);
  const headers = { b: 1, bg: '#166534', fc: '#ffffff', ha: 'center' };
  const put = (si, r, c, v, f, s) => wb.setCell(si, r, c, { v: v == null ? null : v, f: f || null, s: s || null });
  const initSheet = (si, names, widths) => {
    names.forEach((v, c) => { put(si, 0, c, v, null, headers); });
    wb.sheets[si].colW = widths; wb.sheets[si].freezeR = 1;
  };
  initSheet(0, ['Tarih', 'Ürün', 'Planlanan adet'], { 0: 115, 1: 150, 2: 130 });
  initSheet(1, ['Tarih', 'Ürün', 'İşlenen adet'], { 0: 115, 1: 150, 2: 130 });
  initSheet(2, ['Tarih', 'Ürün', 'Planlanan', 'İşlenen', 'Kalan (<200 kırmızı)'], { 0: 115, 1: 150, 2: 125, 3: 115, 4: 190 });
  const today = Math.floor(X.nowSerial());
  if (withExample) {
    [[today, 'KLP-L15-2', 100], [today, 'KLP-L20-4', 800]].forEach((row, i) => row.forEach((v, c) => put(0, i + 1, c, v, null, c === 0 ? { nf: 'dd.mm.yyyy' } : c === 2 ? { nf: '#,##0' } : null)));
    [[today, 'KLP-L15-2', 30], [today, 'KLP-L15-2', 20], [today, 'KLP-L20-4', 60], [today, 'KLP-L20-4', 40]].forEach((row, i) => row.forEach((v, c) => put(1, i + 1, c, v, null, c === 0 ? { nf: 'dd.mm.yyyy' } : c === 2 ? { nf: '#,##0' } : null)));
  }
  for (let r = 1; r <= 100; r++) {
    const n = r + 1;
    put(2, r, 0, null, `IF(Plan!B${n}="","",Plan!A${n})`, { nf: 'dd.mm.yyyy' });
    put(2, r, 1, null, `IF(Plan!B${n}="","",Plan!B${n})`);
    put(2, r, 2, null, `IF(Plan!B${n}="","",SUMIFS(Plan!$C$2:$C$101,Plan!$A$2:$A$101,A${n},Plan!$B$2:$B$101,B${n}))`, { nf: '#,##0' });
    put(2, r, 3, null, `IF(Plan!B${n}="","",SUMIFS('İşlemler'!$C$2:$C$101,'İşlemler'!$A$2:$A$101,A${n},'İşlemler'!$B$2:$B$101,B${n}))`, { nf: '#,##0' });
    put(2, r, 4, null, `IF(B${n}="","",MAX(0,C${n}-D${n}))`, { nf: '#,##0' });
  }
  summary.cf.push({ type: 'lt', a: 200, range: { r1: 1, c1: 4, r2: 100, c2: 4 }, style: { bg: '#fee2e2', fc: '#b91c1c', b: 1 } });
  wb.active = withExample ? 2 : 0; wb.recalc();
  return wb;
}
function clearTemplateInputs(source) {
  const data = JSON.parse(JSON.stringify(source));
  for (const sheet of data.sheets || []) {
    const anchors = new Set((sheet.merges || []).map(m => M.key(m.r1, m.c1)));
    const rows = new Map();
    for (const cell of sheet.cells || []) {
      const r = M.kr(cell[0]);
      if (cell[2] == null && cell[1] != null && cell[1] !== '') {
        if (!rows.has(r)) rows.set(r, []);
        rows.get(r).push(cell);
      }
    }
    const keepRows = new Set([0]);
    for (const [r, cells] of rows) {
      if (cells.every(cell => cell[3] && (cell[3].b || cell[3].bg))) keepRows.add(r);
    }
    sheet.cells = (sheet.cells || []).filter(cell => {
      const r = M.kr(cell[0]);
      if (cell[2] != null || keepRows.has(r) || anchors.has(cell[0])) return true;
      cell[1] = null;
      return !!cell[3];
    });
  }
  return data;
}
const isTotalText = v => typeof v === 'string' && /^(genel\s+)?(toplam|total|ara toplam)/i.test(v.trim());
const lc = s => String(s == null ? '' : s).toLocaleLowerCase('tr-TR');
// değer listesi süzgecinin ({c, op: 'in', vals}) hızlı arama kümesi (vals değişince yenilenir)
const IN_SETS = new WeakMap();
const inSet = f => { let s = IN_SETS.get(f); if (!s || s.src !== f.vals) { s = new Set(f.vals || []); s.src = f.vals; IN_SETS.set(f, s); } return s; };
// kaydırılmış formülde yeni #REF! çıktı mı (başvuru sayfanın üstüne / soluna taştı)
const nRef = s => (String(s == null ? '' : s).match(/#REF!/g) || []).length;
// formül kendi satırına göreli başvuru içeriyor mu: =D7*E7, =$D7, =Sayfa2!A7, =F6+D7, =SUM($D$2:D7) evet;
// =$D$7, =D$2, =SUM(D2:D15) (yalnız aralık) hayır. Satır, formülün yazıldığı sayfa satırı (0 tabanlı)
function rowRelative(f, row) {
  let toks; try { toks = X.tokenize(f); } catch (e) { return false; }
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k]; if (t.t !== 'ref') continue;
    const n1 = toks[k + 1], n2 = toks[k + 2];
    if (n1 && n1.t === ':' && n2 && n2.t === 'ref') {
      // yalnız bir ucu sabit, öbür ucu bu satırda olan aralık (yürüyen toplam) sayılır
      if ((t.ar && !n2.ar && n2.r === row) || (n2.ar && !t.ar && t.r === row)) return true;
      k += 2; continue;
    }
    if (!t.ar && Math.abs(t.r - row) <= 1) return true;
  }
  return false;
}

class Modern {
  constructor() {
    this.wb = new M.Workbook();
    this.sel = { r: 0, c: 0, r1: 0, c1: 0, r2: 0, c2: 0 };
    this.view = LS.get('m.view', 'list');
    this.vs = {}; // sayfa başına görünüm durumu (arama, filtre, sıralama, toplam türleri)
    this.savedViews = {};
    this.clip = null;       // uygulama içi pano (formüller + biçimler; tüm sayfa ya da alan)
    this.multiMode = false; // dokunmatik "Çoklu seç": Ctrl basılıymış gibi
    this.applyTheme(LS.get('theme', 'auto'));
    this.wiz = new G.XW.Wizards(this);
    this.host = this.makeHost();
    this.build();
    this.attach(this.wb);
    this.mountPanel();
    this.boot();
  }
  async boot() {
    try {
      // son açılış bu çalışmayı yüklerken çöktüyse aynı döngüye girme: boş çalışmayla başla
      const id = LS.get('cur', null); const crashed = id && LS.get('booting', null) === id;
      const doc = id && !crashed && await DB.get(id);
      if (doc) { this.docId = id; const wb = M.Workbook.fromJSON(doc.data); wb.format = doc.format || 'xlsx'; this.docId = id; this.attach(wb); }
      else if (crashed) { const wb = new M.Workbook(); wb.name = 'Yeni Çalışma'; wb.sheets[0].name = 'Tablo 1'; this.docId = this.newId(); LS.set('cur', this.docId); this.attach(wb); }
      else { await this.sample({ boot: true }); }
      if (crashed) setTimeout(() => U.alert('Son çalışma geçen sefer açılırken uygulama kapandı, bu yüzden boş bir çalışmayla başladım. O çalışma silinmedi: Menü → Son çalışmalar’dan açabilirsiniz.', 'Güvenli açılış'), 300);
    } catch (e) { this.docId = this.newId(); }
    const openUrl = new URLSearchParams(location.search).get('open'); if (openUrl) this.openFromUrl(openUrl);
    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol) && location.hostname !== 'localhost') { const had = !!navigator.serviceWorker.controller; navigator.serviceWorker.register('sw.js').catch(() => { }); navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !this._reloaded) { this._reloaded = true; this.saveLocal().then(() => location.reload()); } }); }
    addEventListener('beforeunload', () => this.saveLocal());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.saveLocal(); });
    const pageUrl = new URL(location.href);
    if (pageUrl.searchParams.get('templates') === '1') {
      pageUrl.searchParams.delete('templates'); history.replaceState(null, '', pageUrl.href);
      setTimeout(() => this.showTemplates(), 250);
    }
  }
  newId() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  applyTheme(t) {
    this.theme = t; LS.set('theme', t);
    const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    if (this.T) this.render();
  }
  attach(wb) {
    // çizim bitmeden uygulama kapanırsa bir sonraki açılış bunu bilsin (bkz. boot)
    if (this.docId) { LS.set('booting', this.docId); clearTimeout(this._bootT); this._bootT = setTimeout(() => LS.set('booting', null), 1500); }
    this.wb = wb; this.savedViews = this.docId ? LS.get('m.views.' + this.docId, {}) : {}; wb.listeners = []; wb.on(() => this.onChange());
    wb.onCols = (si, fn) => this.remapCols(si, fn);
    // "yeniden uygula" bekleyen satırlar: satır kayınca taşınır, geri al / yinele ile birlikte döner
    this._realWb = wb; this._pins = {};
    wb.onRows = (si, fn, at, n) => this.remapRows(si, fn, at, n);
    wb.pinState = { get: () => JSON.parse(JSON.stringify(this._pins || {})), set: v => { this._pins = v || {}; } };
    wb.viewState = { get: () => JSON.parse(JSON.stringify(this.vs)), set: v => { this.vs = v || {}; U.closeAutoFilter(); } };
    U.closeAutoFilter();
    if (wb.active >= wb.sheets.length) wb.active = 0;
    this.render();
  }
  onChange() { this.render(); this.scheduleSave(); }
  get vsCur() { const k = this.wb.active; return this.vs[k] || (this.vs[k] = { q: '', filters: [], sort: null, agg: {} }); }

  // ---------- iskelet ----------
  build() {
    const root = $('#m');
    this.side = h('aside', { class: 'm-side' });
    this.head = h('header', { class: 'm-head' });
    this.tools = h('div', { class: 'm-tools' });
    this.body = h('div', { class: 'm-body' });
    this.cmd = h('div', { class: 'm-cmd' });
    this.stabs = h('nav', { class: 'm-stabs', 'aria-label': 'Sayfalar' });
    this.main = h('main', { class: 'm-main' }, this.head, this.tools, this.cmd, this.body, this.stabs);
    this.dock = h('div', { class: 'm-dock' });
    this.scrim = h('div', { class: 'm-scrim', onclick: () => root.classList.remove('side-open') });
    root.append(this.side, this.scrim, this.main, this.dock);
    if (LS.get('m.sidePin', false) === true) root.classList.add('side-pin');
    // Esc: açık çekmeceyi kapatır (pencere / açılır menü yokken)
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && root.classList.contains('side-open') && !U.topDialog() && !document.querySelector('body > .pop')) { e.preventDefault(); root.classList.remove('side-open'); } });
    this.body.addEventListener('scroll', () => this._more && this._more(), { passive: true });
    addEventListener('keydown', e => {
      if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a' && this.view === 'list' && !U.topDialog() && this._vr) { e.preventDefault(); this.selectAll(); return; }
      // Ctrl+Shift+L (Excel'deki süzgeç kısayolu): süzgeç kipini açar (her başlıkta ▾) / kapatır (bütün süzgeçler kalkar)
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l' && !U.topDialog() && this.T && this.T.cols.length) {
        e.preventDefault(); this.toggleFilterMode(); return;
      }
      // Alt+↓ (Excel): seçili sütunun süzgeç kutusunu açar (süzgeç kipi kapalıysa açar)
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowDown' && this.view === 'list' && !U.topDialog() && this._vT && this.msel && this.msel.a && this._vc && this._vc[this.msel.a.ci]) {
        e.preventDefault(); const c = this._vc[this.msel.a.ci].c;
        if (!this.fOn()) { this.vsCur.fmode = true; this.renderNow(); }
        this.openColFilterC(c); return;
      }
      const g = this.view === 'list' && !U.topDialog() ? this.selRect() : null;
      if (g) {
        const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
        if (mv) { e.preventDefault(); const k = e.shiftKey ? 'b' : 'a'; const p = this.msel[k]; const n = { ri: Math.max(0, Math.min(this._vr.length - 1, p.ri + mv[0])), ci: Math.max(0, Math.min(this._vc.length - 1, p.ci + mv[1])) }; if (e.shiftKey) { this.msel.b = n; this.msel.all = false; this.msel.col = false; } else this.msel = { si: this.msel.si, a: n, b: { ...n } }; this.paintSel(); const td = this.body.querySelector(`.m-t td[data-ri="${n.ri}"][data-ci="${n.ci}"]`); td && td.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return; }
        if (e.key === 'Escape') { this.msel = null; this.paintSel(); return; }
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.selClear(); return; }
        if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); this.editAt(this.msel.a); return; }
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); this.editAt(this.msel.a, e.key); return; }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); this.wb.undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); this.wb.redo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.saveAs('xlsx'); }
    });
    // Esc açık pencereyi kapatır (klasikteki gibi); ön izleme penceresi kendi Esc'ini aşağıda işler, açık açılır liste / tamamlama önce kapanır
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
      const d = U.topDialog(); if (!d || !d.el || d.el.classList.contains('xp-prevdlg')) return;
      if (document.querySelector('body > .pop')) return;
      e.preventDefault(); d.close(null);
    });
    // ön izleme penceresinde Enter = Onayla, Esc = Vazgeç (tek tuşla geçilebilsin)
    document.addEventListener('keydown', e => {
      const d = U.topDialog(); if (!d || !d.el || !d.el.classList.contains('xp-prevdlg') || e.isComposing) return;
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !(e.target.closest && e.target.closest('textarea:not(.xp-cinp)'))) { e.preventDefault(); e.stopPropagation(); d.close(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d.close(false); }
    }, true);
    // dosyayı sayfaya sürükle-bırak: görsel → bırakılan (yoksa etkin) hücreye eklenir; başka dosya → açılır (ikisi de ön izlemeli)
    addEventListener('dragover', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    addEventListener('drop', e => {
      const fs = Array.from((e.dataTransfer && e.dataTransfer.files) || []); if (!fs.length) return;
      e.preventDefault(); if (U.topDialog()) return;
      const XP = G.XP, imgs = XP && XP.isImageFile ? fs.filter(XP.isImageFile) : [];
      if (imgs.length) XP.addImages(this.host, imgs, this.dropCell(e), { offerAi: true });
      else this.openFileObj(fs[0]);
    });
    const inField = e => e.target.closest && e.target.closest('input,textarea,[contenteditable="true"]');
    document.addEventListener('copy', e => {
      if (inField(e) || U.topDialog() || this.view !== 'list' || !this.msel) return;
      const clip = this.msel.all ? this.makeSheetClip(this.wb.active) : this.selRect() ? this.makeRangeClip() : null;
      if (!clip) return;
      this.clip = clip; e.preventDefault(); e.clipboardData.setData('text/plain', clip.tsv);
      U.toast(clip.kind === 'sheet' ? '✓ Sayfa kopyalandı: başka bir sayfada Ctrl+V' : '✓ Kopyalandı');
    });
    document.addEventListener('paste', e => {
      if (inField(e) || U.topDialog()) return;
      const text = e.clipboardData.getData('text/plain'); const own = this.ownClip(text);
      // panoda yalnız resim varsa (ekran görüntüsü, kopyalanan görsel): etkin hücreye görsel olarak eklenir (önce gösterilir)
      const pics = Array.from(e.clipboardData.items || []).filter(x => x.kind === 'file' && /^image\//i.test(x.type)).map(x => x.getAsFile()).filter(Boolean);
      if (pics.length && !(text && text.trim()) && G.XP && G.XP.addImages) { e.preventDefault(); G.XP.addImages(this.host, pics, this.hostActive(), { offerAi: true }); return; }
      if (own && own.kind === 'sheet') { e.preventDefault(); this.pasteSheet(this.wb.active); return; }
      if (this.view !== 'list') return;
      if (this.selRect()) { e.preventDefault(); this.selPaste(text, own); return; }
      // boş sayfa (seçilecek hücre yok): A1'den başlayarak yapıştır
      if (this.T && !this.T.cols.length && (own || text)) { e.preventDefault(); this.pasteAt(0, 0, text, own); }
    });
  }

  // ---------- tablo bilgisi ----------
  table(si) {
    const wb = this.wb; si = si == null ? wb.active : si; const d = wb.dims(si);
    const T = { si, hr: -1, r0: 0, r2: -1, cols: [], totals: [] };
    if (!d.rows) return T;
    let head = true, any = false;
    for (let c = 0; c < d.cols; c++) { const v = wb.value(si, 0, c); if (v == null || v === '') continue; any = true; if (typeof v !== 'string') head = false; }
    head = head && any;
    T.hr = head ? 0 : -1; T.r0 = head ? 1 : 0;
    // en alttaki "Toplam" satırları veri değil
    const rowTotal = r => { for (let c = 0; c < d.cols; c++) { const v = wb.value(si, r, c), cl = wb.cell(si, r, c); if (isTotalText(v)) return true; if (cl && cl.f && /^(SUM|SUBTOTAL)\(/.test(cl.f)) { const m = /\(\$?[A-Z]+\$?(\d+):\$?[A-Z]+\$?(\d+)\)/.exec(cl.f); if (m && +m[2] - 1 < r) return true; } } return false; };
    const rowEmpty = r => { for (let c = 0; c < d.cols; c++) { const v = wb.value(si, r, c); if (v != null && v !== '') return false; } return true; };
    let r2 = d.rows - 1;
    while (r2 >= T.r0 && (rowEmpty(r2) || rowTotal(r2))) { if (!rowEmpty(r2)) T.totals.unshift(r2); r2--; }
    T.r2 = r2;
    for (let c = 0; c < d.cols; c++) {
      let filled = 0, f = 0, num = 0, txt = 0;
      for (let r = T.r0; r <= T.r2; r++) { const v = wb.value(si, r, c); if (v == null || v === '') continue; filled++; if (typeof v === 'number') num++; else txt++; const cl = wb.cell(si, r, c); if (cl && cl.f != null) f++; else if (!cl && wb.spillAt(si, r, c)) f++; }
      const name = head ? wb.display(si, 0, c) : '';
      if (!filled && !name) continue;
      const nf = wb.numFmt(si, T.r0, c) || '';
      const kind = X.isDateFormat(nf) ? 'date' : /%/.test(nf) ? 'pct' : /[₺$€]/.test(nf) ? 'money' : num > txt || (!filled && /[0#]/.test(nf)) ? 'num' : 'text';
      T.cols.push({ c, name: name || 'Sütun ' + X.colName(c), kind, nf, computed: filled > 0 && f >= filled / 2, filled });
    }
    return T;
  }
  rowsOf(T) {
    // arama + filtre + sıralama sonrası görünen satırlar
    const wb = this.wb, vs = this.vs[T.si] || { q: '', filters: [], sort: null };
    // adlı tabloların kendi süzgeci (make filter to table X) sayfa satırını gizler: listede de görünmez
    const TH = wb.tblHidden ? wb.tblHidden(T.si) : null;
    let rows = []; for (let r = T.r0; r <= T.r2; r++) if (!TH || !TH.has(r)) rows.push(r);
    const q = lc(vs.q).trim(), fs = vs.filters || [];
    const pass = r => (!q || T.cols.some(c => lc(wb.display(T.si, r, c.c)).includes(q))) && fs.every(f => this.test(T.si, r, f));
    if (!q && !fs.length) { if (this._pins && wb === this._realWb) delete this._pins[T.si]; }
    else if (wb !== this._realWb) rows = rows.filter(pass);   // ön izleme kopyası: durum tutulmaz
    else {
      // Excel "yeniden uygula" davranışı: süzgeç / arama / sıralama değişmeden önce görünen satır (düzenlendi, formül sonucu değişti) ya da yeni
      // eklenen satır süzgece artık uymasa da görünür kalır; süzgeç / arama / sıralama değişince, sayfa değişince ya da "Yeniden uygula"yla kalkar
      const sig = JSON.stringify([vs.q || '', fs, vs.sort || null]);
      const pins = this._pins || (this._pins = {}); let P = pins[T.si];
      if (!P || P.sig !== sig) P = pins[T.si] = { sig, vis: null, r2: T.r2, pin: [] };
      const pinS = new Set(P.pin), visS = P.vis ? new Set(P.vis) : null, out = [];
      for (const r of rows) {
        if (pass(r)) { out.push(r); continue; }
        if (pinS.has(r) || (visS && (visS.has(r) || r > P.r2))) { pinS.add(r); out.push(r); }
      }
      rows = out; P.pin = [...pinS].filter(r => r >= T.r0 && r <= T.r2).sort((a, b) => a - b); P.vis = rows.slice(); P.r2 = T.r2;
    }
    if (vs.sort) { const { c, dir } = vs.sort; rows.sort((a, b) => { const x = wb.value(T.si, a, c), y = wb.value(T.si, b, c); if (x == null || x === '') return 1; if (y == null || y === '') return -1; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'tr')) * dir; }); }
    return rows;
  }
  // süzgece uymadığı hâlde "yeniden uygula"ya kadar görünür tutulan satırlar
  pendingRows(T) {
    if (this.wb !== this._realWb) return [];
    const vs = this.vs[T.si] || {}; if (!lc(vs.q).trim() && !(vs.filters || []).length) return [];
    this.rowsOf(T);   // önce güncelle (bu çizimdeki düzenleme de sayılsın)
    const P = this._pins && this._pins[T.si]; if (!P || !P.pin.length) return [];
    return P.pin.filter(r => !this.rowPass(T, r));
  }
  rowPass(T, r) {
    const vs = this.vs[T.si] || {}, q = lc(vs.q).trim(), fs = vs.filters || [];
    return (!q || T.cols.some(c => lc(this.wb.display(T.si, r, c.c)).includes(q))) && fs.every(f => this.test(T.si, r, f));
  }
  reapplyFilters(si) {
    if (this._pins) delete this._pins[si];
    U.closeAutoFilter(); this.msel = null; this._shown = null; this.render(); U.toast('Süzgeç yeniden uygulandı');
  }
  // satır eklenince / silinince (model kancası) görünür tutulan satır numaraları kayar; eklenen satırlar görünür tutulur
  remapRows(si, fn, at, n) {
    const P = this._pins && this._pins[si]; if (!P) return;
    const mv = a => (a || []).map(fn).filter(x => x != null);
    P.pin = mv(P.pin); P.vis = P.vis ? mv(P.vis) : null;
    if (n > 0) for (let i = 0; i < n; i++) P.pin.push(at + i);
    if (P.r2 != null) { const r2 = fn(P.r2); P.r2 = r2 != null ? r2 : Math.max(-1, P.r2 + n); }
  }
  test(si, r, f) {
    // değer listesi süzgeci (▾ kutusu): hücrenin ekranda görünen metni seçilen değerlerden biri mi ('' = (Boş))
    if (f.op === 'in') return inSet(f).has(this.wb.display(si, r, f.c));
    // renge göre süz: ekranda görünen dolgu / yazı rengi (renk kuralı + hücre biçimi; null = dolgu yok / otomatik)
    if (f.op === 'color') return this.wb.shownColor(si, r, f.c, f.kind) === (f.val || null);
    const v = this.wb.value(si, r, f.c), d = this.wb.display(si, r, f.c);
    if (f.op === 'empty') return v == null || v === ''; if (f.op === 'filled') return !(v == null || v === '');
    const n = X.parseNumLoose(String(f.val)); const dt = X.parseDateLoose(String(f.val));
    const cmp = typeof v === 'number' ? (n != null ? n : dt ? dt.v : null) : null;
    if (f.op === 'contains') return lc(d).includes(lc(f.val));
    if (cmp != null) { if (f.op === '=') return v === cmp; if (f.op === '<>') return v !== cmp; if (f.op === '>') return v > cmp; if (f.op === '<') return v < cmp; if (f.op === '>=') return v >= cmp; if (f.op === '<=') return v <= cmp; }
    const a = lc(d), b = lc(f.val);
    if (f.op === '=') return a === b; if (f.op === '<>') return a !== b;
    const k = a.localeCompare(b, 'tr'); return f.op === '>' ? k > 0 : f.op === '<' ? k < 0 : f.op === '>=' ? k >= 0 : k <= 0;
  }
  agg(T, col, rows, kind) {
    const wb = this.wb; const vals = rows.map(r => wb.value(T.si, r, col.c)).filter(v => v != null && v !== '');
    const nums = vals.filter(v => typeof v === 'number');
    switch (kind) {
      case 'sum': return nums.reduce((a, b) => a + b, 0);
      case 'avg': return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
      case 'max': return nums.length ? Math.max(...nums) : null;
      case 'min': return nums.length ? Math.min(...nums) : null;
      case 'count': return vals.length;
      case 'distinct': return new Set(vals.map(v => lc(v))).size;
    }
  }

  // ---------- çizim ----------
  render() {
    if (this._rq) return; this._rq = requestAnimationFrame(() => { this._rq = 0; this.renderNow(); });
  }
  renderNow() {
    if (this._afSi != null && this.wb && this._afSi !== this.wb.active) { this._afSi = null; U.closeAutoFilter(); }   // sayfa değişti: açık süzgeç kutusu kapanır
    if (this.wb && this._pinAct !== this.wb.active) { if (this._pinAct != null) this._pins = {}; this._pinAct = this.wb.active; }   // sayfa değişince süzgeç yeniden uygulanır
    const T = this.T = this.table();
    if (this.msel && (this.msel.si !== this.wb.active || this.view !== 'list')) this.msel = null;
    if (this._offer && (this._offer.si !== this.wb.active || this._offer.wb !== this.wb || this.view !== 'list')) this.closeOffer();
    this.renderSide(); this.renderHead(T); this.renderTools(T); this.renderSheetTabs();
    const sc = this.body.scrollTop;
    this.body.innerHTML = ''; this._more = null;
    if (!T.cols.length) this.body.append(this.emptyState());
    else if (this.view === 'cards') this.body.append(this.viewCards(T));
    else if (this.view === 'summary') this.body.append(this.viewSummary(T));
    else if (this.view === 'chart') this.body.append(this.viewChart(T));
    else this.body.append(this.viewList(T));
    if (this.view === 'list' || !T.cols.length) { const pics = this.viewPics(T.si); if (pics) this.body.append(pics); }
    this.body.scrollTop = sc;
    if (this.view !== 'list' || !T.cols.length) this.syncBar();
    if (this.panel && this.panel.isOpen && this.panel.isOpen() && this.panel.refresh) { try { this.panel.refresh(); } catch (e) { console.warn(e); } }
  }
  // Excel gibi alt sekme şeridi: sayfalar + yeni sayfa
  renderSheetTabs() {
    const wb = this.wb, el = this.stabs; el.innerHTML = '';
    wb.sheets.forEach((sh, i) => el.append(h('button', { class: 'm-stab' + (i === wb.active ? ' on' : ''), 'data-si': i, title: sh.name, text: sh.name,
      onclick: () => { if (wb.active !== i) { wb.active = i; this.render(); } },
      ondblclick: async () => { const v = await U.prompt('Sayfa adı', sh.name); if (v && v.trim() && v.trim() !== sh.name) { if (wb.sheetIndex(v.trim()) >= 0) U.toast('Bu adda bir sayfa var'); else wb.renameSheet(i, v.trim()); } },
      oncontextmenu: e => { e.preventDefault(); this.sheetMenu(e.currentTarget, i); } })));
    el.append(h('button', { class: 'm-stab add', html: icon('plus'), title: 'Yeni sayfa', 'aria-label': 'Yeni sayfa', onclick: () => this.newTable() }));
    const on = el.querySelector('.m-stab.on'); if (on && this._tabSi !== wb.active) { this._tabSi = wb.active; requestAnimationFrame(() => { const a = on.getBoundingClientRect(), b = el.getBoundingClientRect(); if (a.left < b.left || a.right > b.right) el.scrollLeft += a.left - b.left - (b.width - a.width) / 2; }); }
  }
  renderSide() {
    const wb = this.wb, s = this.side; s.innerHTML = '';
    const pin = $('#m').classList.contains('side-pin');
    s.append(h('div', { class: 'm-brand' }, h('span', { class: 'logo' , text: 'E' }), h('div', null, h('b', { text: 'Excello' }), h('small', { text: 'Tablolarım' })),
      h('button', { class: 'ic m-pin' + (pin ? ' on' : ''), html: icon(pin ? 'x' : 'pin'), title: pin ? 'Paneli kapat (☰ ile yeniden açılır)' : 'Paneli sabitle (hep açık kalsın)', 'aria-label': pin ? 'Paneli kapat' : 'Paneli sabitle', onclick: () => this.pinSide(!pin) })));
    s.append(h('input', { class: 'm-docname', value: wb.name || 'Yeni Çalışma', title: 'Çalışmanın adı', onchange: e => { wb.name = e.target.value.trim() || 'Çalışma'; this.scheduleSave(); } }));
    const tl = h('nav', { class: 'm-tables' }, h('div', { class: 'm-sec', text: 'Tablolar' }));
    wb.sheets.forEach((sh, i) => {
      const T = i === wb.active ? this.T : null; const n = T ? Math.max(0, T.r2 - T.r0 + 1) : null;
      tl.append(h('button', { class: 'm-tab' + (i === wb.active ? ' on' : ''), onclick: () => { wb.active = i; $('#m').classList.remove('side-open'); this.render(); }, oncontextmenu: e => { e.preventDefault(); this.sheetMenu(e.currentTarget, i); } },
        h('span', { class: 'm-tab-ic', html: icon('table') }), h('span', { class: 'm-tab-t', text: sh.name }), n != null ? h('small', { text: String(n) }) : null,
        h('span', { class: 'm-tab-more', html: icon('dots'), onclick: e => { e.stopPropagation(); this.sheetMenu(e.currentTarget, i); } })));
    });
    tl.append(h('button', { class: 'm-tab add', onclick: () => this.newTable() }, h('span', { class: 'm-tab-ic', html: icon('plus') }), h('span', { class: 'm-tab-t', text: 'Yeni tablo' })));
    s.append(tl);
    const act = (ic, t, fn) => h('button', { class: 'm-act', onclick: () => { $('#m').classList.remove('side-open'); fn(); } }, h('span', { html: icon(ic) }), h('span', { text: t }));
    s.append(h('div', { class: 'm-sec', text: 'Dosya' }),
      act('file', 'Yeni çalışma', () => this.newDoc()),
      act('folder', 'Dosya aç (Excel, PDF, CSV…)', () => this.openFile()),
      act('save', 'Excel olarak kaydet', () => this.saveAs('xlsx')),
      act('table', 'Bölümlü Excel şablonu', async () => { await this.saveLocal(); LS.set('ui', 'klasik'); location.href = 'klasik.html?template=1'; }),
      act('share', 'Başka biçimde kaydet', () => this.saveMenu()),
      act('layers', 'Şablonlar', () => this.showTemplates()),
      act('layers', 'Son çalışmalar', () => this.recent()),
      act('table', 'Örnek tabloyu aç', () => this.sample()),
      act('calendar', 'Planlama örneği', () => this.stockSample()));
    s.append(h('div', { class: 'spacer' }),
      h('div', { class: 'm-foot' },
        h('button', { class: 'm-act', onclick: () => this.toggleTheme() }, h('span', { html: icon('moon') }), h('span', { text: 'Koyu / açık' })),
        h('button', { class: 'm-act', onclick: () => this.goKlasik() }, h('span', { html: icon('grid') }), h('span', { text: 'Klasik (Excel) görünüm' }))));
  }
  async goKlasik() { await this.saveLocal(); LS.set('ui', 'klasik'); location.href = 'klasik.html'; }
  // sol panel: geniş ekranda sabitliyse ☰ kapatır (sabitlemeyi kaldırır), değilse çekmece olarak açar / kapatır
  toggleSide() { const m = $('#m'); if (m.classList.contains('side-pin') && matchMedia('(min-width: 861px)').matches) { this.pinSide(false); return; } m.classList.toggle('side-open'); }
  pinSide(on) { const m = $('#m'); m.classList.toggle('side-pin', on); m.classList.remove('side-open'); LS.set('m.sidePin', !!on); this.renderSide(); }
  toggleTheme() { this.applyTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark'); }
  renderHead(T) {
    const wb = this.wb, sh = wb.sheet; const hd = this.head; hd.innerHTML = '';
    const n = Math.max(0, T.r2 - T.r0 + 1);
    hd.append(h('button', { class: 'ic m-burger', html: icon('menu'), 'aria-label': 'Menü', title: 'Dosya ve tablolar paneli (aç / kapat)', onclick: () => this.toggleSide() }),
      h('div', { class: 'm-titlebox' },
        h('input', { class: 'm-title', value: sh.name, 'aria-label': 'Tablo adı', onchange: e => { const v = e.target.value.trim(); if (v && v !== sh.name) { if (wb.sheetIndex(v) >= 0) { U.toast('Bu adda bir tablo var'); e.target.value = sh.name; return; } wb.renameSheet(wb.active, v); } } }),
        h('small', { class: 'm-sub', text: n + ' kayıt · ' + T.cols.length + ' sütun' + (this._saved ? ' · ' + this._saved : '') })),
      h('button', { class: 'ic m-tmore', html: icon('dots'), title: 'Tablo işlemleri', 'aria-label': 'Tablo işlemleri', onclick: e => this.sheetMenu(e.currentTarget, wb.active) }),
      h('div', { class: 'spacer' }),
      h('button', { class: 'ic', html: icon('undo'), title: 'Geri al', disabled: !wb.undoS.length, onclick: () => wb.undo() }),
      h('button', { class: 'ic', html: icon('redo'), title: 'Yinele', disabled: !wb.redoS.length, onclick: () => wb.redo() }),
      h('div', { class: 'm-uisw', role: 'group', 'aria-label': 'Görünüm' },
        h('button', { class: 'm-uisw-b', 'data-ui': 'klasik', title: 'Klasik (Excel) görünüme geç', onclick: () => this.goKlasik() }, h('span', { html: icon('grid') }), h('span', { text: 'Klasik' })),
        h('button', { class: 'm-uisw-b on', 'data-ui': 'modern', 'aria-pressed': 'true', title: 'Modern görünüm (açık)' }, h('span', { html: icon('layers') }), h('span', { text: 'Modern' }))),
      h('button', { class: 'ic m-infobtn', html: icon('help'), title: 'Bilgi: komutlar ve örnekleri (F1)', 'aria-label': 'Bilgi (F1)', onclick: () => { if (G.XP && G.XP.info) G.XP.info(this.xpHost || null); } }),
      h('button', { class: 'ic m-themebtn', html: icon('moon'), title: 'Koyu / açık tema', 'aria-label': 'Koyu / açık tema', onclick: () => this.toggleTheme() }),
      h('div', { class: 'm-panelgrp' },
        h('button', { class: 'btn m-panelbtn' + (this.panelOpen() ? ' on' : ''), html: icon('rules') + '<span>Panel</span>', title: 'Sağ paneli aç / kapat (fonksiyonlar, formül ve komut kartları)', onclick: () => this.togglePanel() }),
        h('button', { class: 'ic m-panelmore', html: icon('down'), title: 'Panel kısayolları', 'aria-label': 'Panel kısayolları', onclick: e => this.panelMenu(e.currentTarget) })),
      h('button', { class: 'btn m-import', html: icon('folder') + '<span>İçe aktar</span>', title: 'Excel (.xlsx), PDF, JSON ya da CSV dosyası aç', onclick: () => this.openFile() }),
      h('button', { class: 'btn m-export', html: icon('share') + '<span>Dışa aktar</span>', title: 'Excel (.xlsx), PDF, JSON ya da CSV olarak indir', onclick: e => this.exportMenu(e.currentTarget) }),
      h('button', { class: 'btn primary m-save', html: icon('save') + '<span>Excel olarak kaydet</span>', title: 'Excel olarak kaydet (Ctrl+S)', 'aria-label': 'Excel olarak kaydet', onclick: () => this.saveAs('xlsx') }));
  }
  exportMenu(anchor) {
    const F = IO.FORMATS;
    U.menu(anchor || this.head, [
      { head: 'Dışa aktar' },
      { text: 'Excel (.xlsx)', icon: 'file', onClick: () => this.saveAs('xlsx') },
      { text: 'JSON (.json): tüm sayfalar, formüller, def', icon: 'file', onClick: () => this.saveAs('json') },
      { text: 'CSV (.csv): etkin sayfa', icon: 'file', onClick: () => this.saveAs('csv') },
      { sep: 1 },
      ...['xltx', 'xls', 'ods'].filter(k => F[k]).map(k => ({ text: F[k].name, icon: 'file', onClick: () => this.saveAs(k) })),
      { sep: 1 },
      ...this.pdfItems()
    ]);
  }
  renderTools(T) {
    const t = this.tools; t.innerHTML = ''; const vs = this.vsCur;
    const views = [['list', 'Liste', 'list'], ['cards', 'Kartlar', 'layers'], ['summary', 'Özet', 'sigma'], ['chart', 'Grafik', 'chart']];
    t.append(h('div', { class: 'm-views' }, ...views.map(([k, tx, ic]) => h('button', { class: 'm-view' + (this.view === k ? ' on' : ''), onclick: () => { this.view = k; LS.set('m.view', k); this.render(); } }, h('span', { html: icon(ic) }), h('span', { text: tx })))));
    const q = h('input', { class: 'm-search', placeholder: 'Ara…', value: vs.q, oninput: () => { vs.q = q.value; clearTimeout(this._qt); this._qt = setTimeout(() => { this.render(); setTimeout(() => { const el = $('.m-search'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 20); }, 250); } });
    const chips = h('div', { class: 'm-chips' });
    vs.filters.forEach((f, i) => {
      const isIn = f.op === 'in', isCol = f.op === 'color', box = isIn || isCol;
      const vt = isIn ? f.vals.slice(0, 12).map(v => v === '' ? '(Boş)' : v).join(', ') + (f.vals.length > 12 ? ' …' : '') : isCol ? (f.val || (f.kind === 'font' ? 'otomatik' : 'dolgu yok')) : '';
      const sw = isCol ? (f.kind === 'font' ? h('i', { class: 'af-chip af-font', text: 'A', style: f.val ? { color: f.val } : null }) : h('i', { class: 'af-chip', style: f.val ? { background: f.val } : null })) : null;
      chips.append(h('span', { class: 'm-chip' + (isIn ? ' m-chip-in' : '') + (isCol ? ' m-chip-color' : ''), title: box ? vt : null },
        h('span', { class: box ? 'm-chip-t' : null, role: box ? 'button' : null, onclick: box && this.view === 'list' ? () => this.openColFilterC(f.c) : null }, sw, this.filterLabel(f, T)),
        h('button', { html: icon('x'), 'aria-label': 'Kaldır', onclick: () => { vs.filters.splice(i, 1); this.render(); } })));
    });
    // süzgece artık uymayan ama "yeniden uygula"ya kadar görünür tutulan satırlar (düzenlenen / yeni eklenen)
    const pend = this.pendingRows(T).length;
    if (pend) chips.append(h('button', { type: 'button', class: 'm-reapply', title: 'Düzenlenen / eklenen ' + pend + ' satır süzgece uymuyor ama görünür tutuluyor: yeniden süz', onclick: () => this.reapplyFilters(T.si) }, h('span', { html: icon('undo') }), h('span', { text: 'Yeniden uygula (' + pend + ' satır)' })));
    if (vs.sort) { const col = T.cols.find(c => c.c === vs.sort.c); chips.append(h('span', { class: 'm-chip sort' }, h('span', { text: (col ? col.name : '?') + (vs.sort.dir > 0 ? ' ↑' : ' ↓') }), h('button', { html: icon('x'), onclick: () => { vs.sort = null; this.render(); } }))); }
    t.append(h('div', { class: 'm-searchbox' }, h('span', { html: icon('search') }), q),
      h('div', { class: 'm-actions' },
        h('button', { class: 'btn m-calc', html: icon('wand') + '<span>Hesapla</span>', onclick: () => { this.focusCol(T, T.cols[0] && T.cols[0].c); this.wiz.openRecipes(); } }),
        this.view === 'list' ? h('button', { class: 'btn m-multi' + (this.multiMode ? ' on' : ''), 'aria-pressed': this.multiMode ? 'true' : 'false', html: icon('pointer') + '<span>Çoklu seç</span>', title: 'Açıkken her dokunuş seçime ekler / çıkarır (Ctrl basılıymış gibi)', onclick: e => { this.multiMode = !this.multiMode; e.currentTarget.classList.toggle('on', this.multiMode); e.currentTarget.setAttribute('aria-pressed', String(this.multiMode)); U.toast(this.multiMode ? 'Çoklu seçim açık: dokunduğunuz hücre ve sütunlar seçime eklenir' : 'Çoklu seçim kapandı'); } }) : null,
        h('button', { class: 'btn', html: icon('pointer') + '<span>Bul ve getir</span>', onclick: () => this.lookupTool() }),
        h('button', { class: 'btn', html: icon('plus') + '<span>Sütun</span>', onclick: () => this.addColumn(T) }),
        h('button', { class: 'btn m-fillbtn', html: icon('fillDown') + '<span>Doldur</span>', onclick: () => this.pickFillCol(T) }),
        h('button', { class: 'btn', html: icon('merge') + '<span>Birleştir</span>', onclick: () => this.mergeSelected() }),
        h('button', { class: 'btn', html: icon('fill') + '<span>Biçim boyası</span>', onclick: e => this.formatPainterFromToolbar(e.currentTarget) }),
        h('button', { class: 'btn m-filterbtn' + (this.fOn(vs) ? ' on' : ''), 'aria-pressed': this.fOn(vs) ? 'true' : 'false', html: icon('filter') + '<span>Filtre</span>', title: 'Süzgeç aç / kapat (Ctrl+Shift+L): her sütun başlığında ▾ ile değer seç, ara, sırala', onclick: () => this.toggleFilterMode() }),
        h('button', { class: 'btn', html: icon('table') + '<span>Sonuç sayfası</span>', title: 'Geçerli görünümü formülle yeni sayfaya bağla', onclick: () => this.createLiveView(T) }),
        h('button', { class: 'btn', html: icon('layers') + '<span>Görünümler</span>', onclick: e => this.viewMenu(T, e.currentTarget) }),
        h('button', { class: 'btn', html: icon('check') + '<span>Veri kontrolü</span>', onclick: () => this.qualityScan(T) }),
        h('button', { class: 'btn', html: icon('fill') + '<span>Renk</span>', onclick: () => this.colorDialog(T) }),
        h('button', { class: 'btn m-picbtn', html: icon('image') + '<span>Görsel</span>', title: 'Etkin hücreye görsel ekle (panodan Ctrl+V ya da dosyayı sürükleyip bırakmak da olur)', onclick: () => this.addPic() })),
      chips);
  }
  emptyState() {
    const clip = this.clip && this.clip.kind === 'sheet' ? this.clip : null;
    return h('div', { class: 'm-empty' }, h('div', { class: 'm-empty-ic', html: icon('table') }), h('h2', { text: 'Bu tablo boş' }), h('p', { text: 'Sütunları ekleyerek başlayın, bir Excel dosyası açın ya da kopyaladığınız bir sayfayı Ctrl+V ile yapıştırın.' }),
      h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', html: icon('plus') + '<span>Sütun ekle</span>', onclick: () => this.addColumn(this.T) }), h('button', { class: 'btn', html: icon('folder') + '<span>Dosya aç</span>', onclick: () => this.openFile() }),
        clip ? h('button', { class: 'btn', html: icon('paste') + '<span>“' + U.esc(clip.name) + '” sayfasını yapıştır</span>', onclick: () => this.pasteSheet(this.wb.active) }) : null));
  }
  badge(col) { const k = KINDS.find(x => x[0] === col.kind); return h('span', { class: 'm-badge k-' + col.kind + (col.computed ? ' m-fx' : ''), text: col.computed ? 'ƒ' : k[2], title: col.computed ? 'Hesaplanan sütun' : k[1] }); }

  // ---------- Liste ----------
  viewList(T) {
    const wb = this.wb, si = T.si, vs = this.vsCur; const rows = this.rowsOf(T); const fon = this.fOn(vs);
    const tbl = h('table', { class: 'm-t' + (fon ? ' m-fmode' : '') });
    // sol üst köşe: tüm sayfayı seç (Ctrl+A); başlık satırının sayfa numarası küçük etiketle
    const hr = h('tr', null, h('th', { class: 'm-rn m-corner', title: 'Tüm sayfayı seç (Ctrl+A)', 'aria-label': 'Tüm sayfayı seç', onclick: e => { e.stopPropagation(); this.selectAll(); } }, h('span', { class: 'm-corner-ic' }), T.hr >= 0 ? h('small', { class: 'm-rno', text: String(T.hr + 1) }) : null));
    const mw = this.mwStyle(si);
    T.cols.forEach((col, ci) => hr.append(h('th', { class: 'k-' + col.kind + (col.computed ? ' m-fx' : ''), 'data-col': col.c, 'data-ci': ci, style: mw(col.c), title: 'Sürükleyerek sütunu taşıyın · harfe dokunun: sütunu seç · Ctrl+tık: seçime ekle',
      onclick: e => { if (Date.now() < (this._suppressColMenuUntil || 0)) return; if (e.ctrlKey || e.metaKey || this.multiMode) { this.selectColumn(ci, true); return; } this.selectColumn(ci, false); this.colMenu(e.currentTarget, T, col); },
      onpointerdown: e => this.startColumnDrag(e, T, col),
      oncontextmenu: e => { e.preventDefault(); if (!this.colInSel(ci)) this.selectColumn(ci, false); this.colMenu(e.currentTarget, T, col); } },
      h('div', { class: 'm-th' }, h('span', { class: 'm-colL', text: X.colName(col.c), title: 'Sütun ' + X.colName(col.c) + ': seçmek için dokunun (Ctrl ile seçime ekler)', onclick: e => { e.stopPropagation(); this.selectColumn(ci, e.ctrlKey || e.metaKey || this.multiMode); } }), this.badge(col), h('span', { class: 'm-th-t', text: col.name }), vs.sort && vs.sort.c === col.c ? h('span', { class: 'm-sortm', text: vs.sort.dir > 0 ? '↑' : '↓' }) : null, fon ? this.filterBtn(T, col, vs) : h('span', { class: 'm-th-dd', html: icon('down') })), this.colResizer(T, col, ci))));
    const tb = h('tbody');
    this._vr = rows; this._vc = T.cols; this._vT = T;
    // adlı tablonun başlık hücreleri: süzgeci varsa ▾ (her tablonun kendi süzgeci; ui.js tblFilter, klasikle ortak)
    const TF = new Map(); for (const f of U.filterHeads(wb.sheets[si])) if (f.name) for (let c = f.c1; c <= f.c2; c++) TF.set(f.r + ':' + c, f);
    // çok satırlı tabloda hepsini birden çizme: kaydırdıkça parça parça ekle
    const shown = this.shownFor(si, rows.length); let done = 0;
    const more = h('button', { class: 'm-more', onclick: () => grow(300) });
    const grow = (n, first) => {
      const to = Math.min(rows.length, done + n); const frag = document.createDocumentFragment();
      for (let i = done; i < to; i++) {
        const r = rows[i];
        const tr = h('tr', null, h('td', { class: 'm-rn', 'data-rn': i, title: 'Sayfa satırı ' + (r + 1) + ' · dokunun: kaydı aç · Ctrl+tık: satırı seçime ekle', onclick: e => { if (e.ctrlKey || e.metaKey || this.multiMode) { this.selectRow(i, true); return; } this.rowForm(T, r); }, oncontextmenu: e => { e.preventDefault(); if (!this.rowInSel(i)) this.selectRow(i, false); this.rowMenu(e); } }, h('small', { class: 'm-rno', text: String(r + 1) })));
        for (let ci = 0; ci < T.cols.length; ci++) {
          const col = T.cols[ci];
          const merge = wb.mergeAt(si, r, col.c);
          if (merge && (r !== merge.r1 || col.c !== merge.c1)) continue;
          const v = wb.value(si, r, col.c); const st = wb.cfStyle ? wb.cfStyle(si, r, col.c) : null;
          const td = h('td', { class: 'k-' + col.kind + (col.computed ? ' m-fx' : '') + (X.isErr(v) ? ' err' : '') + (typeof v === 'number' ? ' num' : ''), text: wb.display(si, r, col.c), 'data-r': r, 'data-c': col.c, 'data-ri': i, 'data-ci': ci, style: merge ? null : mw(col.c) });
          if (merge) {
            let cSpan = 1;
            for (let j = ci + 1; j < T.cols.length; j++) {
              if (T.cols[j].c <= merge.c2) cSpan++;
            }
            if (cSpan > 1) td.colSpan = cSpan;
            const rowMap = new Map(rows.map((rr, index) => [rr, index]));
            const rSpan = merge.r2 >= merge.r1 ? merge.r2 - merge.r1 + 1 : 1;
            let validRows = rSpan === 1;
            if (rSpan > 1) {
              validRows = true;
              for (let rr = merge.r1; rr <= merge.r2; rr++) if (!rowMap.has(rr)) validRows = false;
            }
            if (validRows && rSpan > 1) td.rowSpan = rSpan;
          }
          this.paintCell(td, si, r, col.c, st);
          const tf = TF.size ? TF.get(r + ':' + col.c) : null;
          if (tf) { const on = tf.on(col.c), nm = tf.name, cc = col.c; td.classList.add('m-tfh'); td.append(h('button', { type: 'button', class: 'm-fbtn m-tfbtn' + (on ? ' on' : ''), 'data-tbl': nm, 'data-fc': cc, 'aria-haspopup': 'dialog', 'aria-label': td.textContent + ' süzgeci (' + nm + ' tablosu)' + (on ? ' (uygulanmış)' : ''), title: '«' + nm + '» tablosunun süzgeci' + (on ? ': uygulanmış' : ''), html: icon(on ? 'filter' : 'down'), onpointerdown: e => e.stopPropagation(), ondblclick: e => e.stopPropagation(), onclick: e => { e.stopPropagation(); U.tblFilter(e.currentTarget, this.wb, si, nm, cc, { after: () => this.render() }); } })); }
          tr.append(td);
        }
        frag.append(tr);
      }
      tb.append(frag); done = to; this._shown = { si, n: done };
      more.style.display = done < rows.length ? '' : 'none'; more.textContent = 'Daha fazla göster (' + (rows.length - done) + ' kayıt kaldı)';
      if (!first) this.paintSel();
    };
    this._more = () => { const b = this.body; if (done < rows.length && b.scrollTop + b.clientHeight > b.scrollHeight - 800) grow(100); };
    grow(shown, true);
    this.bindSel(tb, T);
    const tf = h('tr', null, h('td', { class: 'm-rn' }));
    for (const col of T.cols) {
      const kind = vs.agg[col.c] || (col.kind === 'text' ? 'count' : col.kind === 'date' ? 'count' : col.kind === 'pct' ? 'avg' : 'sum');
      const v = this.agg(T, col, rows, kind); const nm = AGGS.find(a => a[0] === kind)[1];
      const txt = v == null ? '—' : kind === 'count' || kind === 'distinct' ? String(v) : X.formatValue(v, col.nf || null);
      tf.append(h('td', { class: 'm-agg', style: mw(col.c), title: 'Dokunarak hesap türünü değiştirin', onclick: e => U.menu(e.currentTarget, AGGS.map(([k, t]) => ({ text: t, on: k === kind, onClick: () => { vs.agg[col.c] = k; this.render(); } }))) }, h('small', { text: nm }), h('b', { text: txt })));
    }
    tbl.append(h('thead', null, hr), tb, h('tfoot', null, tf));
    const wrap = h('div', { class: 'm-card m-listwrap' }, h('div', { class: 'm-scrollx' }, tbl));
    if (!rows.length) wrap.append(h('div', { class: 'm-none', text: vs.q || vs.filters.length ? 'Aramaya / filtreye uyan kayıt yok' : 'Henüz kayıt yok' }));
    wrap.append(more, h('button', { class: 'm-addrow', html: icon('plus') + '<span>Yeni kayıt</span>', onclick: () => this.rowForm(T, null) }));
    requestAnimationFrame(() => this.paintSel());
    return wrap;
  }
  // yeniden çizimde, kullanıcının o ana kadar açtığı kadar satırı koru
  shownFor(si, total, base = 60) { const k = this._shown; const n = k && k.si === si ? Math.max(base, k.n) : base; return Math.min(total, n); }
  // ---------- sütun genişliği (Excel gibi: başlık kenarını sürükle = genişlik, çift tık / çift dokunma = içeriğe sığdır) ----------
  // sh.mW: modern görünümün sütun genişlikleri (px). Verilmemiş sütun içerik kadar genişler (en çok 280, sonrası …).
  mwStyle(si) { const m = this.wb.sheets[si].mW || {}; return c => { const w = m[c]; return w > 0 ? `width:${w}px;min-width:${w}px;max-width:${w}px` : null; }; }
  colResizer(T, col, ci) {
    const el = h('span', { class: 'm-colrsz', title: 'Sürükle: sütun genişliği · çift tık: içeriğe sığdır', 'aria-hidden': 'true', onclick: e => e.stopPropagation(), ondblclick: e => e.stopPropagation() });
    el.addEventListener('pointerdown', e => {
      if (e.button != null && e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      const th = el.closest('th'), tbl = th.closest('.m-t'), x0 = e.clientX, w0 = th.getBoundingClientRect().width, id = e.pointerId;
      let moved = false, w = w0, list = null;
      const move = ev => {
        if (ev.pointerId !== id) return;
        if (!moved && Math.abs(ev.clientX - x0) < 4) return;
        if (!moved) { moved = true; tbl.classList.add('m-resizing'); list = [th, ...tbl.querySelectorAll(`tbody td[data-ci="${ci}"]:not([colspan]), tfoot td:nth-child(${ci + 2})`)]; }
        ev.preventDefault(); w = Math.round(Math.max(48, Math.min(1600, w0 + ev.clientX - x0)));
        for (const c of list) c.style.width = c.style.minWidth = c.style.maxWidth = w + 'px';
      };
      const end = ev => {
        if (ev.pointerId !== id) return;
        removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
        tbl.classList.remove('m-resizing'); this._suppressColMenuUntil = Date.now() + 400;
        if (ev.type === 'pointercancel') { if (moved) this.render(); return; }
        if (moved) { this._rszTap = null; this.setColWidth(T.si, [col.c], () => w); return; }
        // tıklama (sürüklemeden): kısa aralıkla ikinci kez = çift tık (fare) / çift dokunma (iPad'de dblclick gelmeyebilir)
        const now = Date.now(), L = this._rszTap;
        if (L && L.c === col.c && now - L.t < 450) { this._rszTap = null; this.fitColumns(T, this.colInSel(ci) ? this.selColCis() : [ci]); }
        else this._rszTap = { c: col.c, t: now };
      };
      addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', end); addEventListener('pointercancel', end);
    });
    return el;
  }
  // başlıktan seçilmiş bütün sütunlar: Excel'de birkaç sütun seçiliyken birinin kenarına çift tık hepsini sığdırır
  selColCis() { const out = new Set(); for (const g of this.selRects()) if (g.col || g.all) for (let j = g.c1; j <= g.c2; j++) out.add(j); return [...out].sort((a, b) => a - b); }
  // genişliği yaz (geri alınabilir); klasik görünüm ve Excel'e kaydedilen dosya da aynı genişliği alır (colW). fn(c) <= 0: otomatiğe dön
  setColWidth(si, cs, fn, label) {
    const wb = this.wb, sh = wb.sheets[si]; wb.begin(); wb.snapSheet(si);
    if (!sh.mW) sh.mW = {};
    for (const c of cs) { const w = fn(c); if (w > 0) { sh.mW[c] = w; sh.colW[c] = Math.round(Math.max(40, Math.min(480, w))); } else delete sh.mW[c]; }
    wb.end(); if (label) U.toast(label);
  }
  // içeriğe sığdır: başlık + bütün kayıtlar (henüz çizilmemiş olanlar da, ilk 5000) + alt toplam; çok satırlı metinde en uzun satır
  fitColumns(T, cis) {
    const tbl = this.body.querySelector('.m-t'); if (!tbl || !cis.length) return;
    const wb = this.wb, si = T.si, rows = this.rowsOf(T), cv = this._fitCv || (this._fitCv = document.createElement('canvas')), ctx = cv.getContext('2d');
    const ws = {};
    for (const ci of cis) {
      const col = T.cols[ci]; if (!col) continue;
      const th = tbl.querySelector(`thead th[data-ci="${ci}"]`), nm = th && th.querySelector('.m-th-t');
      let w = 0;
      if (th && nm) { const cs = getComputedStyle(nm); ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; w = th.getBoundingClientRect().width - nm.getBoundingClientRect().width + ctx.measureText(nm.textContent || '').width + 4; }
      const td = tbl.querySelector(`tbody td[data-ci="${ci}"]`) || th; if (!td) continue;
      const tcs = getComputedStyle(td), fam = tcs.fontFamily, fs0 = parseFloat(tcs.fontSize) || 14, pad = (parseFloat(tcs.paddingLeft) || 0) + (parseFloat(tcs.paddingRight) || 0) + 2;
      const lim = Math.min(rows.length, 5000);
      for (let i = 0; i < lim; i++) {
        const r = rows[i], m = wb.mergeAt(si, r, col.c); if (m && m.c1 !== m.c2) continue;
        const t = wb.display(si, r, col.c); if (!t) continue;
        const cell = wb.cell(si, r, col.c), st = (cell && cell.s) || {};
        ctx.font = `${st.i ? 'italic ' : ''}${st.b ? 700 : 400} ${fs0}px ${fam}`;
        w = Math.max(w, ctx.measureText(String(t).replace(/\s+/g, ' ')).width + pad);   // listede satır sonları tek boşluk görünür (nowrap)
      }
      const ft = tbl.querySelector(`tfoot td:nth-child(${ci + 2}) b`);
      if (ft) { const fcs = getComputedStyle(ft); ctx.font = `${fcs.fontWeight} ${fcs.fontSize} ${fam}`; w = Math.max(w, ctx.measureText(ft.textContent).width + pad); }
      ws[col.c] = Math.round(Math.max(48, Math.min(1600, Math.ceil(w))));
    }
    const cs = Object.keys(ws).map(Number); if (!cs.length) return;
    this.setColWidth(si, cs, c => ws[c], cs.length > 1 ? '✓ ' + cs.length + ' sütun içeriğe sığdırıldı' : null);
  }
  fitAllColumns(T) { this.fitColumns(T, T.cols.map((_, i) => i)); }
  startColumnDrag(e, T, col) {
    if (e.button != null && e.button !== 0) return;
    const state = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, from: col.c, to: col.c, table: e.currentTarget.closest('.m-t'), target: null, dragging: false };
    const clearTarget = () => { if (state.target) { state.target.style.outline = ''; state.target.style.outlineOffset = ''; state.target = null; } };
    const move = ev => {
      if (ev.pointerId !== state.pointerId) return;
      if (!state.dragging && Math.hypot(ev.clientX - state.x, ev.clientY - state.y) < 8) return;
      state.dragging = true; ev.preventDefault();
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const target = el && el.closest && el.closest('th[data-col]');
      if (!target || target.closest('.m-t') !== state.table) { clearTarget(); state.to = null; return; }
      if (state.target !== target) { clearTarget(); state.target = target; target.style.outline = '2px solid #16a34a'; target.style.outlineOffset = '-2px'; }
      state.to = +target.dataset.col;
    };
    const finish = (ev, cancelled) => {
      if (ev.pointerId !== state.pointerId) return;
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel);
      clearTarget();
      if (state.dragging) {
        ev.preventDefault(); this._suppressColMenuUntil = Date.now() + 350;
        if (!cancelled && state.to != null) this.moveColumn(T, state.from, state.to);
      }
    };
    const up = ev => finish(ev, false), cancel = ev => finish(ev, true);
    addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
  }
  moveColumn(T, from, to) {
    if (from === to) return;
    // süzgeç / sıralama / özet sütunları model kancasıyla (remapCols) taşınır
    if (!this.wb.moveColumn(T.si, from, to)) { U.toast('Sütun taşınamadı; birleştirilmiş alanı veya formülleri kontrol edin.', 'warn'); return; }
    this.msel = null; this._shown = null; this.render(); U.toast('✓ Sütun taşındı');
  }
  // sütun taşınınca / eklenince / silinince (komutla da) sayfa görünüm durumundaki sütun numaraları: fn(c) → yeni numara | null (silindi)
  remapCols(si, fn) {
    const vs = this.vs[si]; if (!vs) return;
    vs.filters = (vs.filters || []).filter(f => { const c = fn(f.c); if (c == null) return false; f.c = c; return true; });
    if (vs.sort) { const c = fn(vs.sort.c); vs.sort = c == null ? null : { ...vs.sort, c }; }
    if (vs.sumG != null) { const c = fn(vs.sumG); vs.sumG = c == null ? null : c; }
    if (vs.agg) { const agg = {}; Object.keys(vs.agg).forEach(k => { const c = fn(+k); if (c != null) agg[c] = vs.agg[k]; }); vs.agg = agg; }
  }
  // hücre rengi: önce hücrenin kendi biçimi, sonra renk kuralları
  paintCell(el, si, r, c, st) {
    const own = (this.wb.cell(si, r, c) || {}).s || {};
    const bg = (st && st.bg) || own.bg, fc = (st && st.fc) || own.fc;
    if (bg) { el.style.background = bg; el.style.color = fc || '#18181b'; } else if (fc) el.style.color = fc;
    if (own.b || (st && st.b)) el.style.fontWeight = '700';
    // veri çubuğu: Excel gibi soldan sağa solar (bar blue); `solid` yazıldıysa düz dolgu
    if (st && st.bar != null) { const p = (st.bar * 100).toFixed(1), c = /^#[0-9a-f]{6}$/i.test(st.barColor || '') ? st.barColor : '#4f8ef7'; el.style.backgroundImage = st.barSolid ? `linear-gradient(90deg, ${c}99 ${p}%, transparent ${p}%)` : `linear-gradient(90deg, ${c}e6 0%, ${c}2e ${p}%, transparent ${p}%)`; }
    if (st && st.icon) el.prepend(h('span', { class: 'm-ico ' + st.icon, text: st.icon === 'up' ? '▲ ' : st.icon === 'mid' ? '● ' : '▼ ' }));
  }
  // ---------- seçim: fareyle sürükle, dokunmatikte nokta-kutu ----------
  // etkin dikdörtgen (görünür indeks); çoklu seçimde diğer parçalar msel.parts içinde
  normRect(a, b) { const n = this._vr.length - 1, k = this._vc.length - 1; if (n < 0 || k < 0) return null; const cl = (v, hi) => Math.max(0, Math.min(hi, v)); return { r1: cl(Math.min(a.ri, b.ri), n), r2: cl(Math.max(a.ri, b.ri), n), c1: cl(Math.min(a.ci, b.ci), k), c2: cl(Math.max(a.ci, b.ci), k) }; }
  selRect() { const m = this.msel; if (!m || m.si !== this.wb.active || !this._vr) return null; if (m.all) return this.normRect({ ri: 0, ci: 0 }, { ri: this._vr.length - 1, ci: this._vc.length - 1 }); return this.normRect(m.a, m.b); }
  // bütün parçalar (Ctrl ile eklenenler + etkin olan)
  selRects() {
    const m = this.msel; if (!m || m.si !== this.wb.active || !this._vr) return [];
    if (m.all) { const g = this.selRect(); return g ? [Object.assign(g, { all: true })] : []; }
    const out = []; for (const p of (m.parts || []).concat([{ a: m.a, b: m.b, col: m.col, row: m.row }])) { const g = this.normRect(p.a, p.b); if (g) { g.col = !!p.col; g.row = !!p.row; out.push(g); } }
    return out;
  }
  selCells() {
    const rs = this.selRects(); if (!rs.length) return [];
    if (rs.length === 1) { const g = rs[0], out = []; for (let i = g.r1; i <= g.r2; i++) for (let j = g.c1; j <= g.c2; j++) out.push({ ri: i, ci: j, r: this._vr[i], col: this._vc[j] }); return out; }
    const seen = new Set(), out = [];
    for (const g of rs) for (let i = g.r1; i <= g.r2; i++) for (let j = g.c1; j <= g.c2; j++) { const k = i * 100000 + j; if (seen.has(k)) continue; seen.add(k); out.push({ ri: i, ci: j, r: this._vr[i], col: this._vc[j] }); }
    return out;
  }
  inRects(at) { return this.selRects().some(g => at.ri >= g.r1 && at.ri <= g.r2 && at.ci >= g.c1 && at.ci <= g.c2); }
  colInSel(ci) { return this.selRects().some(g => (g.col || g.all) && ci >= g.c1 && ci <= g.c2); }
  rowInSel(ri) { return this.selRects().some(g => (g.row || g.all) && ri >= g.r1 && ri <= g.r2); }
  // Ctrl / Çoklu seç: yeni parça ekle; seçili parçaya dokunulursa o parçayı çıkar. true: eklendi
  addPart(at, extra) {
    const m = this.msel, si = this.wb.active;
    if (!m || m.si !== si || m.all) { this.msel = Object.assign({ si, a: at, b: extra && extra.b || { ...at } }, extra || {}); return true; }
    const parts = (m.parts || []).concat([{ a: m.a, b: m.b, col: m.col, row: m.row }]);
    const hit = parts.findIndex(p => { const g = this.normRect(p.a, p.b); if (!g) return false; if (extra && extra.col) return p.col && g.c1 <= at.ci && at.ci <= g.c2 && g.c1 === g.c2; if (extra && extra.row) return p.row && g.r1 <= at.ri && at.ri <= g.r2 && g.r1 === g.r2; return at.ri >= g.r1 && at.ri <= g.r2 && at.ci >= g.c1 && at.ci <= g.c2; });
    if (hit >= 0) {
      parts.splice(hit, 1);
      if (!parts.length) { this.msel = null; return false; }
      const last = parts.pop(); this.msel = { si, a: last.a, b: last.b, col: last.col, row: last.row, parts }; return false;
    }
    this.msel = Object.assign({ si, a: at, b: extra && extra.b || { ...at }, parts }, extra || {}); return true;
  }
  selectAll() {
    if (this.view !== 'list') { this.view = 'list'; LS.set('m.view', 'list'); this.render(); requestAnimationFrame(() => requestAnimationFrame(() => this.selectAll())); return; }
    if (!this._vr) return;
    this.msel = { si: this.wb.active, a: { ri: 0, ci: 0 }, b: { ri: Math.max(0, this._vr.length - 1), ci: Math.max(0, this._vc.length - 1) }, all: true };
    this.paintSel(); U.toast('Tüm sayfa seçildi: Ctrl+C ile kopyalayıp başka sayfada Ctrl+V');
  }
  selectColumn(ci, additive) {
    if (!this._vr || !this._vr.length) { U.toast('Bu sütunda kayıt yok'); return; }
    const ext = { col: true, b: { ri: this._vr.length - 1, ci } };
    if (additive) this.addPart({ ri: 0, ci }, ext); else this.msel = { si: this.wb.active, a: { ri: 0, ci }, b: ext.b, col: true };
    this.paintSel();
  }
  selectRow(ri, additive) {
    if (!this._vc || !this._vc.length) return;
    const ext = { row: true, b: { ri, ci: this._vc.length - 1 } };
    if (additive) this.addPart({ ri, ci: 0 }, ext); else this.msel = { si: this.wb.active, a: { ri, ci: 0 }, b: ext.b, row: true };
    this.paintSel();
  }
  paintSel() {
    const tb = this.body.querySelector('.m-t tbody'); if (!tb) { this.selBar(); this.syncBar(); return; }
    const tbl = tb.closest('.m-t'); const rs = this.selRects(); const m = this.msel;
    U.$$('td.sel', tb).forEach(td => { td.classList.remove('sel', 'sel-a'); td.style.removeProperty('--st'); td.style.removeProperty('--sb'); td.style.removeProperty('--sl'); td.style.removeProperty('--sr'); });
    U.$$('thead th.csel, td.m-rn.rsel', tbl).forEach(x => x.classList.remove('csel', 'rsel'));
    tbl.classList.toggle('m-allsel', !!(m && m.all));
    if (!this._hdrag) U.$$('.m-handle', tb).forEach(x => x.remove());
    if (rs.length) {
      const big = rs.length === 1 ? rs[0] : null; const last = rs[rs.length - 1];
      // yalnız çizili hücrelerde dolaş: sınıf değiştir, DOM'u yeniden kurma
      const tds = big && (big.r2 - big.r1 + 1) * (big.c2 - big.c1 + 1) <= 400 ? null : U.$$('td[data-ri]', tb);
      const mark = (td, i, j) => {
        let on = false, st = 0, sb = 0, sl = 0, sr = 0;
        for (const g of rs) if (i >= g.r1 && i <= g.r2 && j >= g.c1 && j <= g.c2) { on = true; if (i === g.r1) st = 1; if (i === g.r2) sb = 1; if (j === g.c1) sl = 1; if (j === g.c2) sr = 1; }
        if (!on) return;
        td.classList.add('sel'); if (m && i === m.a.ri && j === m.a.ci && !m.all) td.classList.add('sel-a');
        td.style.setProperty('--st', st); td.style.setProperty('--sb', sb); td.style.setProperty('--sl', sl); td.style.setProperty('--sr', sr);
        if (!m.all && i === last.r2 && j === last.c2 && !this._hdrag && !(m.parts && m.parts.length)) { const hd = h('span', { class: 'm-handle', title: 'Sürükleyerek seçimi genişletin' }); td.append(hd); this.bindHandle(hd); }
      };
      if (tds) tds.forEach(td => mark(td, +td.dataset.ri, +td.dataset.ci));
      else for (let i = big.r1; i <= big.r2; i++) for (let j = big.c1; j <= big.c2; j++) { const td = tb.querySelector(`td[data-ri="${i}"][data-ci="${j}"]`); if (td) mark(td, i, j); }
      for (const g of rs) {
        if (g.col || g.all) for (let j = g.c1; j <= g.c2; j++) { const th = tbl.querySelector(`thead th[data-ci="${j}"]`); th && th.classList.add('csel'); }
        if (g.row) for (let i = g.r1; i <= g.r2; i++) { const td = tb.querySelector(`td.m-rn[data-rn="${i}"]`); td && td.classList.add('rsel'); }
      }
    }
    this.selBar(); this.syncBar();
    this.updateFxTip();
    this.paintMarks();
  }
  // geçici tablo vurgusu (formül yardımcısı 'fx', blok şeridi 'xb'): [{ si, r1, c1, r2, c2, color, head? }] — boş liste kaldırır
  setMarks(owner, list) {
    if (!this._marks) this._marks = {};
    if (list && list.length) this._marks[owner] = list; else if (this._marks[owner]) delete this._marks[owner]; else return;
    this.paintMarks();
  }
  paintMarks() {
    const root = this.body; if (!root) return;
    U.$$('.m-mk', root).forEach(x => { x.classList.remove('m-mk'); x.style.removeProperty('--mk'); x.style.removeProperty('--mkbg'); });
    const M = this._marks; if (!M) return;
    const si = this.wb.active, list = [].concat(...Object.values(M)).filter(m => m && m.si === si);
    if (!list.length || this.view !== 'list') return;
    const paint = (el, m) => { el.classList.add('m-mk'); el.style.setProperty('--mk', m.color || '#f59e0b'); el.style.setProperty('--mkbg', (m.color || '#f59e0b') + '26'); };
    for (const td of root.querySelectorAll('.m-t tbody td[data-r][data-c]')) {
      const r = +td.dataset.r, c = +td.dataset.c;
      for (const m of list) if (r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) { paint(td, m); break; }
    }
    if (this._vc) for (const m of list) { if (m.head === false) continue; this._vc.forEach((col, ci) => { if (col.c >= m.c1 && col.c <= m.c2) { const th = root.querySelector(`.m-t thead th[data-ci="${ci}"]`); if (th) paint(th, m); } }); }
  }
  // formül balonu (klasikteki gibi): formüllü tek hücre seçilince formül (Türkçe, başvurular renkli) + işlev açıklaması
  fxTipWanted() {
    const m = this.msel; if (!m || m.all || (m.parts && m.parts.length) || this.view !== 'list' || !this._vr || !this._vc || !U.fxTipOn() || U.topDialog()) return null;
    const rs = this.selRects(); if (rs.length !== 1) return null; const g = rs[0];
    if (g.r1 !== g.r2 || g.c1 !== g.c2 || g.col || g.row) return null;
    const r = this._vr[g.r1], col = this._vc[g.c1], si = this.wb.active; if (r == null || !col) return null;
    const cell = this.wb.cell(si, r, col.c); if (!cell || cell.f == null) return null;
    const key = si + ':' + r + ':' + col.c + ':' + cell.f;
    return this._fxOff === key ? null : { key, si, r, c: col.c, cell, ri: g.r1, ci: g.c1 };
  }
  updateFxTip() {
    const w = this.fxTipWanted();
    if (!w) { if (this.fxTip) this.fxTip.style.display = 'none'; this._fxKey = null; return; }
    if (!this.fxTip) {
      this.fxTip = h('div', { class: 'fxtip m-fxtip', role: 'tooltip' }); document.body.appendChild(this.fxTip);
      document.addEventListener('scroll', () => this.placeFxTip(), { capture: true, passive: true });
      addEventListener('resize', () => this.placeFxTip());
    }
    if (this._fxKey !== w.key) {
      const info = U.fxInfo(this.wb, w.si, w.cell.f); this.fxTip.innerHTML = '';
      const more = h('button', { class: 'fxtip-more', type: 'button', text: 'Açıkla', onclick: () => this.explainFormula(w.si, w.r, w.c) });
      const x = h('button', { class: 'fxtip-x', type: 'button', title: 'Bu hücrede gizle', 'aria-label': 'Gizle', text: '×', onclick: () => { this._fxOff = w.key; this.updateFxTip(); } });
      this.fxTip.append(h('div', { class: 'fxtip-top' }, h('span', { class: 'fxtip-fx', text: 'ƒx' }), h('code', { class: 'fxtip-f', html: info.html }), more, x));
      if (info.desc) this.fxTip.append(h('div', { class: 'fxtip-d', html: info.desc }));
      this._fxKey = w.key;
    }
    this.fxTip.style.display = 'block'; this.placeFxTip();
  }
  placeFxTip() {
    const t = this.fxTip; if (!t || t.style.display === 'none') return;
    const w = this.fxTipWanted(); if (!w || w.key !== this._fxKey) { this.updateFxTip(); return; }
    const td = this.body.querySelector(`.m-t td[data-ri="${w.ri}"][data-ci="${w.ci}"]`), br = this.body.getBoundingClientRect();
    const q = td && td.getBoundingClientRect();
    if (!q || q.bottom < br.top || q.top > br.bottom) { t.style.visibility = 'hidden'; return; }
    t.style.visibility = 'visible';
    const tw = t.offsetWidth, th = t.offsetHeight;
    let top = q.top - th - 6; if (top < Math.max(4, br.top)) top = q.bottom + 6;
    t.style.left = Math.max(8, Math.min(q.left, innerWidth - tw - 8)) + 'px'; t.style.top = Math.max(4, Math.min(top, innerHeight - th - 4)) + 'px';
  }
  cellAt(x, y) { const el = document.elementFromPoint(x, y); const td = el && el.closest && el.closest('td[data-ri]'); return td ? { ri: +td.dataset.ri, ci: +td.dataset.ci, td } : null; }
  autoScroll(y, x) { const sc = this.body, rb = sc.getBoundingClientRect(); if (y > rb.bottom - 40) sc.scrollTop += 18; else if (y < rb.top + 60) sc.scrollTop -= 18; const sx = this.body.querySelector('.m-scrollx'); if (sx) { const rx = sx.getBoundingClientRect(); if (x > rx.right - 30) sx.scrollLeft += 18; else if (x < rx.left + 50) sx.scrollLeft -= 18; } }
  bindHandle(hd) {
    // nokta: parmakla / fareyle sürükleyince seçim büyür
    hd.addEventListener('pointerdown', e => {
      // çift tık / çift dokunma: son satıra kadar aşağı doldur
      const now = Date.now(), L = this._hTap;
      if (L && now - L.t < 500 && Math.abs(e.clientX - L.x) < 24 && Math.abs(e.clientY - L.y) < 24) { e.preventDefault(); e.stopPropagation(); this._hTap = null; this._noDbl = now + 800; this.fillToEnd(); return; }
      this._hTap = { t: now, x: e.clientX, y: e.clientY };
      e.preventDefault(); e.stopPropagation(); this._hdrag = true; this._handleSrc = this.selRect() ? { ...this.selRect() } : null; hd.style.visibility = 'hidden';
      let moved = false;
      const move = ev => { ev.preventDefault(); const c = this.cellAt(ev.clientX, ev.clientY); if (c && (c.ri !== this.msel.b.ri || c.ci !== this.msel.b.ci)) { this.msel.b = { ri: c.ri, ci: c.ci }; this.paintSel(); } this.autoScroll(ev.clientY, ev.clientX); };
      const up = ev => {
        const g = this.selRect();
        const s0 = this._handleSrc;
        moved = !!g && (g.r1 !== g.r2 || g.c1 !== g.c2) && !(s0 && s0.r1 === g.r1 && s0.r2 === g.r2 && s0.c1 === g.c1 && s0.c2 === g.c2);
        if (moved) this._hTap = null;
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); this._hdrag = false; this.paintSel();
        if (moved) this.fillHandleMenu(ev && ev.clientX != null ? ev.clientX : innerWidth / 2, ev && ev.clientY != null ? ev.clientY : innerHeight / 2);
      };
      addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    });
  }
  bindSel(tb, T) {
    const si = T.si;
    tb.addEventListener('pointerdown', e => {
      const td = e.target.closest('td[data-ri]'); if (!td || td.classList.contains('editing') || e.target.closest('.m-handle')) return;
      const at = { ri: +td.dataset.ri, ci: +td.dataset.ci };
      if (e.pointerType === 'mouse') {
        if (e.button !== 0) return;
        const g = this.selRect(); const wasOnly = g && g.r1 === g.r2 && g.c1 === g.c2 && g.r1 === at.ri && g.c1 === at.ci && !(this.msel.parts && this.msel.parts.length) && !this.msel.all;
        if (e.shiftKey && this.msel && !this.msel.all) { this.msel.b = at; this.msel.col = this.msel.row = false; this.paintSel(); return; }
        if (e.ctrlKey || e.metaKey || this.multiMode) {
          // Ctrl+tık / Ctrl+sürükle: yeni parça; seçili parçaya Ctrl+tık: o parçayı çıkar
          e.preventDefault();
          const added = this.addPart(at); this.paintSel(); if (!added) return;
          let moved2 = false;
          const move2 = ev => { const c = this.cellAt(ev.clientX, ev.clientY); if (c && this.msel && (c.ri !== this.msel.b.ri || c.ci !== this.msel.b.ci)) { moved2 = true; this.msel.b = { ri: c.ri, ci: c.ci }; this.paintSel(); } if (ev.buttons) this.autoScroll(ev.clientY, ev.clientX); };
          const up2 = () => { removeEventListener('pointermove', move2); removeEventListener('pointerup', up2); };
          addEventListener('pointermove', move2); addEventListener('pointerup', up2);
          return;
        }
        this.msel = { si, a: at, b: { ...at } }; this.paintSel(); let moved = false;
        const move = ev => { const c = this.cellAt(ev.clientX, ev.clientY); if (c && (c.ri !== this.msel.b.ri || c.ci !== this.msel.b.ci)) { moved = true; this.msel.b = { ri: c.ri, ci: c.ci }; this.paintSel(); } if (ev.buttons) this.autoScroll(ev.clientY, ev.clientX); };
        const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); if (!moved && wasOnly) this.editAt(at); };
        addEventListener('pointermove', move); addEventListener('pointerup', up);
        return;
      }
      // dokunmatik: dokun = seç (seçiliyse düzenle); basılı tut + kaydır = alan seç; basılı tutup bırak = menü; hızlı kaydırma = sayfa kayar
      this._touchAt = Date.now();
      const x0 = e.clientX, y0 = e.clientY; let gone = false, held = false, moved = false;
      const lp = setTimeout(() => { held = true; this._tdrag = true; if (!this.inSel(at)) { this.msel = { si, a: at, b: { ...at } }; this.paintSel(); } navigator.vibrate && navigator.vibrate(15); }, 380);
      const move = ev => {
        if (held) { const c = this.cellAt(ev.clientX, ev.clientY); if (c && (!moved || c.ri !== this.msel.b.ri || c.ci !== this.msel.b.ci)) { if (!moved) this.msel = { si, a: at, b: { ...at } }; moved = true; this.msel.b = { ri: c.ri, ci: c.ci }; this.paintSel(); } this.autoScroll(ev.clientY, ev.clientX); return; }
        if (Math.abs(ev.clientX - x0) > 8 || Math.abs(ev.clientY - y0) > 8) { gone = true; clearTimeout(lp); end(); }
      };
      const up = () => {
        clearTimeout(lp); end();
        if (held) { if (!moved) this.selMenu({ clientX: x0, clientY: y0 }); return; }
        if (gone) return; if (this.multiMode) { this.addPart(at); this.paintSel(); return; }
        const g = this.selRect(); const wasOnly = g && g.r1 === g.r2 && g.c1 === g.c2 && g.r1 === at.ri && g.c1 === at.ci; if (wasOnly) this.editAt(at); else { this.msel = { si, a: at, b: { ...at } }; this.paintSel(); }
      };
      const end = () => { this._tdrag = false; removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', end); };
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', end);
    });
    // basılı tutarak seçerken sayfa kaymasın
    tb.addEventListener('touchmove', e => { if (this._tdrag) e.preventDefault(); }, { passive: false });
    tb.addEventListener('dblclick', e => { if (e.target.closest('.m-handle') || Date.now() < (this._noDbl || 0)) return; const td = e.target.closest('td[data-ri]'); if (td) this.editAt({ ri: +td.dataset.ri, ci: +td.dataset.ci }); });
    tb.addEventListener('contextmenu', e => { const td = e.target.closest('td[data-ri]'); if (!td) return; e.preventDefault(); if (this._touchAt && Date.now() - this._touchAt < 1500) return; const at = { ri: +td.dataset.ri, ci: +td.dataset.ci }; if (!this.inSel(at)) { this.msel = { si, a: at, b: { ...at } }; this.paintSel(); } this.selMenu(e); });
  }
  // sağ tık / uzun basış çoklu seçimin herhangi bir parçasındaysa seçim bozulmaz
  inSel(at) { return this.inRects(at); }
  editAt(at, text) {
    // bekleyen çizim varsa önce şimdi çiz: yoksa Enter'dan hemen sonra yazılan ilk tuşun açtığı düzenleyici bir sonraki karede
    // tablo yeniden çizilince siliniyor, harf / sayı kayboluyordu (hızlı yazışta "Ali" → "li", "8" → yok)
    if (this._rq) { cancelAnimationFrame(this._rq); this._rq = 0; this.renderNow(); }
    const td =this.body.querySelector(`.m-t td[data-ri="${at.ri}"][data-ci="${at.ci}"]`); if (td) this.editCell(td, this._vT, this._vr[at.ri], this._vc[at.ci], text); }
  fillHandleMenu(x, y) {
    const g = this.selRect(); if (!g) return;
    const anchor = { left: x, top: y, bottom: y };
    U.menu(anchor, [
      { text: 'Hücreleri kopyala', icon: 'copy', onClick: () => this.fillHandle('copy') },
      { text: 'Seri doldur', icon: 'fillDown', onClick: () => this.fillHandle('series') },
      { text: 'Artış / katlama seç…', icon: 'calc', onClick: () => U.seriesDialog((type, amount) => this.fillHandle('series', { type, amount })) },
      { text: 'Yalnız biçimleri doldur', icon: 'fill', onClick: () => this.fillHandle('formats') }
    ]);
  }
  fillHandle(mode, series) {
    const g = this.selRect(); if (!g || !this._vr || !this._vc) return;
    const src = this._handleSrc || g;
    const wb = this.wb, si = wb.active;
    const vertical = g.r1 !== src.r1 || g.r2 !== src.r2;
    const sourceR = this._vr.slice(src.r1, src.r2 + 1);
    const sourceC = this._vc.slice(src.c1, src.c2 + 1);
    if (mode === 'series' && series) {
      const groups = vertical ? this._vc.slice(src.c1, src.c2 + 1).map(col => sourceR.map(r => wb.cell(si, r, col.c))) :
        this._vr.slice(src.r1, src.r2 + 1).map(r => sourceC.map(col => wb.cell(si, r, col.c)));
      const targets = vertical ? this._vr.slice(g.r1, g.r2 + 1).map((_, i) => g.r1 + i) : this._vc.slice(g.c1, g.c2 + 1).map((_, i) => g.c1 + i);
      for (const cells of groups) {
        if (cells.some(cell => !cell || cell.f != null || typeof cell.v !== 'number')) { U.toast('Özel sayı serisi için başlangıç hücreleri sayı olmalı', 'warn'); return; }
        const base = cells[0].v, start = vertical ? src.r1 : src.c1;
        if (targets.some(p => { const i = p - start, v = series.type === 'multiply' ? base * Math.pow(series.amount, i) : base + series.amount * i; return !Number.isFinite(v); })) { U.toast('Bu artış seçimi çok büyük bir sayı oluşturuyor', 'warn'); return; }
      }
    }
    wb.begin();
    if (vertical) {
      for (let ci = g.c1; ci <= g.c2; ci++) {
        const col = this._vc[ci]; if (!col) continue;
        const sourceVals = sourceR.map(r => wb.value(si, r, col.c));
        const sourceCells = sourceR.map(r => wb.cell(si, r, col.c));
        // hesaplanan sütuna yalnız formül kaynağı doldurulur (formül aşağı kaydırılır)
        if (col.computed && (mode === 'formats' || !sourceCells.some(cell => cell && cell.f != null))) continue;
        const sourceNums = sourceVals.every(v => typeof v === 'number');
        const nums = sourceVals.map(v => typeof v === 'number' ? v : null);
        const step = sourceNums && sourceVals.length > 1 ? (nums[nums.length - 1] - nums[0]) / (nums.length - 1) : 1;
        const formulaSource = sourceCells.some(cell => cell && cell.f != null);
        const firstText = sourceVals.map(v => typeof v === 'string' ? v : null);
        const textMatch = firstText.every(v => v != null) ? firstText.map(v => /^(.*?)(\d+)(\D*)$/.exec(v)) : [];
        const textStep = textMatch.every(m => m) ? textMatch.map(m => +m[2]) : null;
        const textDelta = textStep && textStep.length > 1 ? (textStep[textStep.length - 1] - textStep[0]) / (textStep.length - 1) : 1;
        for (let ri = g.r1; ri <= g.r2; ri++) {
          if (ri >= src.r1 && ri <= src.r2) continue;
          const sr = sourceR[((ri - src.r1) % sourceR.length + sourceR.length) % sourceR.length];
          const r = this._vr[ri]; const sc = wb.cell(si, sr, col.c);
          if (!sc) continue;
          if (mode === 'formats') wb.patchCell(si, r, col.c, { s: sc.s ? { ...sc.s } : null });
          else if (mode === 'series') {
            const sourceIndex = ri - src.r1;
            let value = sc.v;
              if (formulaSource) {
                if (sc.f != null) wb.patchCell(si, r, col.c, { v: null, f: X.shiftFormula(sc.f, r - sr, 0), s: sc.s || null });
                else wb.patchCell(si, r, col.c, { v: sc.v, f: null, s: sc.s || null });
                continue;
              }
              if (sourceNums) value = series ? series.type === 'multiply' ? nums[0] * Math.pow(series.amount, sourceIndex) : nums[0] + sourceIndex * series.amount : nums[0] + sourceIndex * step;
            else if (textMatch.every(m => m) && textMatch.every(m => m[1] === textMatch[0][1] && m[3] === textMatch[0][3])) {
              const n = +textMatch[0][2] + sourceIndex * textDelta;
              value = textMatch[0][1] + String(Math.round(n)).padStart(textMatch[0][2].startsWith('0') ? textMatch[0][2].length : 0, '0') + textMatch[0][3];
            } else value = sourceVals[((ri - src.r1) % sourceVals.length + sourceVals.length) % sourceVals.length];
            wb.patchCell(si, r, col.c, { v: value, f: null, s: sc.s || null });
          } else wb.patchCell(si, r, col.c, { v: sc.v, f: sc.f != null ? X.shiftFormula(sc.f, r - sr, 0) : null, s: sc.s ? { ...sc.s } : null });
        }
      }
    } else {
      for (let ri = g.r1; ri <= g.r2; ri++) {
        const r = this._vr[ri];
        for (let ci = g.c1; ci <= g.c2; ci++) {
          if (ci >= src.c1 && ci <= src.c2) continue;
          const col = this._vc[ci]; if (!col) continue;
          const scIndex = ((ci - src.c1) % sourceC.length + sourceC.length) % sourceC.length;
          const scCol = sourceC[scIndex];
          const sc = wb.cell(si, r, scCol.c);
          if (!sc) continue;
          if (col.computed && (mode === 'formats' || sc.f == null)) continue;
          if (mode === 'formats') wb.patchCell(si, r, col.c, { s: sc.s ? { ...sc.s } : null });
          else if (mode === 'series') {
            const vals = sourceC.map(c => wb.value(si, r, c.c));
            const cells = sourceC.map(c => wb.cell(si, r, c.c));
            if (cells.some(cell => cell && cell.f != null)) {
              wb.patchCell(si, r, col.c, sc.f != null ? { v: null, f: X.shiftFormula(sc.f, 0, col.c - scCol.c), s: sc.s ? { ...sc.s } : null } : { v: sc.v, f: null, s: sc.s ? { ...sc.s } : null });
            } else if (vals.every(v => typeof v === 'number')) {
              const step = vals.length > 1 ? (vals[vals.length - 1] - vals[0]) / (vals.length - 1) : 1;
              const i = ci - src.c1;
              const value = series ? series.type === 'multiply' ? vals[0] * Math.pow(series.amount, i) : vals[0] + i * series.amount : vals[0] + i * step;
              wb.patchCell(si, r, col.c, { v: value, f: null, s: sc.s ? { ...sc.s } : null });
            } else wb.patchCell(si, r, col.c, { v: sc.v, f: null, s: sc.s ? { ...sc.s } : null });
          } else wb.patchCell(si, r, col.c, { v: sc.v, f: sc.f != null ? X.shiftFormula(sc.f, 0, col.c - scCol.c) : null, s: sc.s ? { ...sc.s } : null });
        }
      }
    }
    wb.end();
    U.toast(mode === 'formats' ? '✓ Biçimler dolduruldu' : mode === 'series' ? '✓ Seri dolduruldu' : '✓ Hücreler kopyalandı');
  }
  async mergeSelected() {
    const g = this.selRect(); if (!g) return;
    const wb = this.wb, si = wb.active, sh = wb.sheet;
    const r1 = this._vr[g.r1], r2 = this._vr[g.r2];
    const c1 = this._vc[g.c1].c, c2 = this._vc[g.c2].c;
    const actual = { r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: Math.min(c1, c2), c2: Math.max(c1, c2) };
    const inter = sh.merges.filter(m => !(m.r2 < actual.r1 || m.r1 > actual.r2 || m.c2 < actual.c1 || m.c1 > actual.c2));
    if (inter.length) {
      wb.begin(); wb.snapSheet(si); sh.merges = sh.merges.filter(m => !inter.includes(m)); wb.end();
      U.toast('✓ Birleşim kaldırıldı'); return;
    }
    if (actual.r1 === actual.r2 && actual.c1 === actual.c2) { U.toast('Birleştirmek için birden fazla hücre seçin'); return; }
    let filled = 0;
    for (let r = actual.r1; r <= actual.r2; r++) for (let c = actual.c1; c <= actual.c2; c++) if (wb.value(si, r, c) != null) filled++;
    if (filled > 1 && !(await U.confirm('Birleştirince yalnızca sol üstteki değer kalır. Devam edilsin mi?', 'Hücreleri birleştir', 'Birleştir'))) return;
    wb.begin(); wb.snapSheet(si);
    for (let r = actual.r1; r <= actual.r2; r++) for (let c = actual.c1; c <= actual.c2; c++) {
      if (r !== actual.r1 || c !== actual.c1) wb.patchCell(si, r, c, { v: null, f: null });
    }
    sh.merges.push({ ...actual });
    wb.setStyle(si, actual.r1, actual.c1, { ha: 'center', va: 'middle' });
    wb.end();
    U.toast('✓ Hücreler birleştirildi');
  }
  formatPainterFromToolbar(button) {
    if (!this.msel) { U.toast('Önce biçim alınacak hücreyi veya alanı seçin'); return; }
    const cells = this.selCells();
    if (!cells.length) return;
    const wb = this.wb, si = wb.active;
    if (this._formatPainter) {
      const style = this._formatPainter;
      wb.begin();
      cells.forEach(c => { if (!c.col.computed) wb.patchCell(si, c.r, c.col.c, { s: Object.keys(style).length ? { ...style } : null }); });
      wb.end();
      this._formatPainter = null;
      button.classList.remove('on');
      U.toast('✓ Biçim uygulandı');
      return;
    }
    const c0 = cells[0];
    const source = wb.cell(si, c0.r, c0.col.c);
    this._formatPainter = source && source.s ? { ...source.s } : {};
    button.classList.add('on');
    U.toast('Biçim alındı — hedef alanı seçip tekrar “Biçim boyası”na basın');
  }
  // alt çubuk: seçimin toplamı, ortalaması… (Excel'in durum çubuğu gibi)
  selBar() {
    let bar = $('#m-selbar'); const cells = this.view === 'list' ? this.selCells() : [];
    if (!cells.length) { if (bar) bar.remove(); return; }
    if (!bar) { bar = h('div', { id: 'm-selbar' }); document.body.append(bar); }
    const wb = this.wb, si = this.wb.active;
    const nums = cells.filter(c => {
      const nf = wb.numFmt(si, c.r, c.col.c);
      return typeof wb.value(si, c.r, c.col.c) === 'number' && !X.isDateFormat(nf);
    }).map(c => wb.value(si, c.r, c.col.c));
    const nf = (cells.find(c => nums.includes(wb.value(si, c.r, c.col.c)) && typeof wb.value(si, c.r, c.col.c) === 'number') || {}).col;
    const f = v => X.formatValue(v, (nf && nf.nf) || '#,##0.##');
    const sum = nums.reduce((a, b) => a + b, 0);
    const parts = [h('span', { class: 'm-sb-n', text: cells.length > 1 ? cells.length + ' hücre' : (cells[0].col.name) })];
    if (nums.length) { parts.push(h('span', null, h('small', { text: 'Toplam' }), h('b', { text: f(sum) }))); if (nums.length > 1) parts.push(h('span', null, h('small', { text: 'Ortalama' }), h('b', { text: f(sum / nums.length) })), h('span', { class: 'm-sb-x' }, h('small', { text: 'En küçük' }), h('b', { text: f(Math.min(...nums)) })), h('span', { class: 'm-sb-x' }, h('small', { text: 'En büyük' }), h('b', { text: f(Math.max(...nums)) }))); }
    else parts.push(h('span', null, h('small', { text: 'Dolu' }), h('b', { text: String(cells.filter(c => { const v = wb.value(si, c.r, c.col.c); return v != null && v !== ''; }).length) })));
    bar.innerHTML = ''; bar.append(...parts, h('button', { class: 'm-sb-btn', html: icon('dots'), title: 'Seçenekler', 'aria-label': 'Seçenekler', onclick: e => this.selMenu(e.currentTarget) }), h('button', { class: 'm-sb-btn', html: icon('x'), title: 'Seçimi bırak', 'aria-label': 'Seçimi bırak', onclick: () => { this.msel = null; this.paintSel(); } }));
  }
  selTSV() { const g = this.selRect(); if (!g) return ''; const wb = this.wb, si = wb.active; const lines = []; for (let i = g.r1; i <= g.r2; i++) { const row = []; for (let j = g.c1; j <= g.c2; j++) row.push(wb.display(si, this._vr[i], this._vc[j].c)); lines.push(row.join('\t')); } return lines.join('\n'); }
  async selCopy() {
    const clip = this.msel && this.msel.all ? this.makeSheetClip(this.wb.active) : this.makeRangeClip(); if (!clip) return;
    this.clip = clip;
    try { await navigator.clipboard.writeText(clip.tsv); } catch (e) { /* uygulama içi pano yine dolu */ }
    U.toast(clip.kind === 'sheet' ? '✓ Sayfa kopyalandı' : '✓ Kopyalandı');
  }
  async menuPaste() {
    let text = ''; try { text = await navigator.clipboard.readText(); } catch (e) { text = ''; }
    const own = this.ownClip(text);
    if (!text && !own) { U.toast('Yapıştırmak için Ctrl+V kullanın'); return; }
    if (own && own.kind === 'sheet') return this.pasteSheet(this.wb.active);
    if (this.selRect()) return this.selPaste(text, own);
    if (this.T && !this.T.cols.length) return this.pasteAt(0, 0, text, own);
  }
  // ---------- uygulama içi pano: formüller, biçimler; tüm sayfa birebir ----------
  clipText(s) { return String(s == null ? '' : s).replace(/\r/g, '').replace(/\n+$/, ''); }
  // pano metni bizim kopyaladığımızla aynıysa (ya da sistem panosu okunamadıysa) iç panoyu kullan
  ownClip(text) { const c = this.clip; if (!c) return null; if (!text) return c; return this.clipText(text) === this.clipText(c.tsv) ? c : null; }
  sheetTSV(si) { const wb = this.wb, d = wb.dims(si), lines = []; for (let r = 0; r < d.rows; r++) { const row = []; for (let c = 0; c < d.cols; c++) row.push(wb.display(si, r, c)); lines.push(row.join('\t')); } return lines.join('\n'); }
  makeSheetClip(si) { const sh = this.wb.sheets[si]; return { kind: 'sheet', name: sh.name, sheet: M.cloneSheet(sh), tsv: this.sheetTSV(si) }; }
  makeRangeClip() {
    const g = this.selRect(); if (!g) return null; const wb = this.wb, si = wb.active;
    const rows = this._vr.slice(g.r1, g.r2 + 1), cols = this._vc.slice(g.c1, g.c2 + 1);
    const cells = rows.map(r => cols.map(col => { const c = wb.cell(si, r, col.c); return { r, c: col.c, v: c ? c.v : null, f: c ? c.f : null, s: c && c.s ? { ...c.s } : null, cv: wb.value(si, r, col.c) }; }));
    return { kind: 'range', si, cells, tsv: this.selTSV() };
  }
  copySheet(si) { this.clip = this.makeSheetClip(si); try { navigator.clipboard.writeText(this.clip.tsv).catch(() => { }); } catch (e) { } U.toast('✓ “' + this.clip.name + '” sayfası kopyalandı: hedef sayfada “Sayfayı Yapıştır” ya da Ctrl+V'); }
  sheetClipItems(si) {
    const has = this.clip && this.clip.kind === 'sheet';
    return [
      { text: 'Sayfayı Kopyala', icon: 'copy', onClick: () => this.copySheet(si) },
      { text: has ? 'Sayfayı Yapıştır (“' + this.clip.name + '”)' : 'Sayfayı Yapıştır', icon: 'paste', disabled: !has, onClick: () => this.pasteSheet(si) }
    ];
  }
  // kopyalanan sayfayı hedef sayfaya birebir yaz: başlıklar, değerler, formüller, stiller, genişlikler, birleşimler…
  async pasteSheet(ti) {
    const clip = this.clip; if (!clip || clip.kind !== 'sheet') { U.toast('Önce bir sayfayı kopyalayın (köşe kutusu ya da Ctrl+A, sonra Ctrl+C)'); return false; }
    const wb = this.wb; const target = wb.sheets[ti]; if (!target) return false;
    const same = M.cloneSheet(clip.sheet); same.name = target.name;
    const filled = target.cells.size > 0;
    if (filled && JSON.stringify([...target.cells]) === JSON.stringify([...same.cells])) { U.toast('Bu sayfa kopyalanan sayfayla zaten aynı; başka bir sayfaya geçip yapıştırın'); return false; }
    const title = filled ? '“' + target.name + '” sayfasının üzerine “' + clip.name + '” yazılsın mı? (mevcut veriler değişir)' : '“' + clip.name + '” sayfası “' + target.name + '” sayfasına yapıştırılsın mı?';
    const ok = await this.previewed(title, () => {
      const w = this.wb, sh = w.sheets[ti]; const n = M.cloneSheet(clip.sheet); n.name = sh.name;
      w.begin(); w.snapSheet(ti);
      Object.assign(sh, n); sh._dimVer = -1; sh._spill = null; sh._spillVer = -1; sh._cfCache = null;
      w.active = ti; w.end(); return true;
    });
    if (ok) { this.msel = null; this._shown = null; this.render(); U.toast('✓ Sayfa birebir yapıştırıldı (formüller, biçimler, genişlikler)'); }
    return ok;
  }
  // formül kayınca boş hücrelere bakacağı için değer olarak yapıştırılanlar: bilgi + tek tıkla "formül olarak yapıştır"
  keptToast(si) {
    const kept = this._kept; this._kept = null; if (!kept || !kept.length) return false;
    U.toast('✓ Değerler yapıştırıldı (' + kept.length + ' formül burada boş hücrelere bakıp 0 verecekti)', { action: { text: 'Formül olarak yapıştır', onClick: () => { const wb = this.wb; wb.begin(); for (const k of kept) wb.patchCell(si, k.r, k.c, { f: k.f, v: null }); wb.end(); this._shown = null; this.render(); } } });
    return true;
  }
  // hedef sayfa satırı/sütunu üzerine (görünürden bağımsız) metin ya da iç pano yapıştır
  pasteAt(r0, c0, text, own) {
    const grid = own && own.kind === 'range' ? own.cells : this.clipText(text).split('\n').map(l => l.split('\t'));
    if (!grid.length) return;
    const title = 'Yapıştır: ' + grid.length + ' satır × ' + Math.max(...grid.map(r => r.length)) + ' sütun';
    return this.previewed(title, () => {
      const wb = this.wb, si = wb.active; const pasted = []; wb.begin();
      grid.forEach((row, i) => row.forEach((v, j) => {
        const r = r0 + i, c = c0 + j;
        if (v && typeof v === 'object') { wb.setCell(si, r, c, { v: v.v, f: v.f != null ? X.shiftFormula(v.f, r - v.r, c - v.c) : null, s: v.s ? { ...v.s } : null }); if (v.f != null) pasted.push({ r, c, cv: v.cv }); }
        else if (v !== '') this.commitInput(si, r, c, v);
      }));
      this._kept = wb.keepPastedValues(si, pasted); wb.end(); return true;
    }).then(ok => { if (ok && !this.keptToast(si)) U.toast('✓ Yapıştırıldı'); return ok; });
  }
  // seçili hücreden başlayarak yapıştır. İç panodan gelirse formül kaydırılır ve biçim taşınır;
  // dışarıdan gelen metinde "=" ile başlayan formül sayılır. Görünür satırlar biterse (süzgeç/sıralama yoksa)
  // tablonun altına yeni kayıt eklenir: bu durumda önce klasik ön izleme gösterilir.
  async selPaste(text, own) {
    const g = this.selRect(); if (!g || (!text && !own)) return; const T = this._vT, si = this.wb.active;
    const grid = own && own.kind === 'range' ? own.cells : this.clipText(text).split('\n').map(l => l.split('\t'));
    // tek hücre → çoklu seçimin bütün hücrelerine; blok → katı olan seçime yinelenerek (Excel gibi; formül her hücreye göre kayar)
    const gh = grid.length, gw = gh ? grid[0].length : 0, rects = this.selRects(), sel = this.selCells();
    const one = gh === 1 && gw === 1 && sel.length > 1;
    const rh = g.r2 - g.r1 + 1, rw = g.c2 - g.c1 + 1;
    const block = !one && gh && gw && rects.length === 1 && grid.every(r => r.length === gw) && rh % gh === 0 && rw % gw === 0 && (rh > gh || rw > gw);
    if (one || block) {
      const wb = this.wb; let skippedT = 0;
      if (one && typeof grid[0][0] === 'string' && grid[0][0] !== '' && grid[0][0][0] !== '=') {
        const memo = new Map();
        for (const x of sel) { if (x.r == null || !x.col || x.col.computed) continue; const bad = this.inputProblem(si, x.r, x.col.c, grid[0][0], memo); if (bad) { if (bad.toast) U.toast(bad.msg, 'warn'); else U.alert(X.addr(x.r, x.col.c) + ': ' + bad.msg, 'Kural'); return false; } }
      }
      const pasted = []; wb.begin();
      for (const x of sel) {
        if (x.r == null || !x.col) continue;
        const m = wb.mergeAt(si, x.r, x.col.c); if (m && (m.r1 !== x.r || m.c1 !== x.col.c)) continue;
        const v = one ? grid[0][0] : grid[(x.ri - g.r1) % gh][(x.ci - g.c1) % gw];
        if (x.col.computed && !(v && typeof v === 'object' && v.f != null)) { skippedT++; continue; }
        if (v && typeof v === 'object') { wb.setCell(si, x.r, x.col.c, { v: v.v, f: v.f != null ? X.shiftFormula(v.f, x.r - v.r, x.col.c - v.c) : null, s: v.s ? { ...v.s } : null }); if (v.f != null && !x.col.computed) pasted.push({ r: x.r, c: x.col.c, cv: v.cv }); }
        else if (v !== '' || one) this.commitInput(si, x.r, x.col.c, v);
      }
      this._kept = wb.keepPastedValues(si, pasted); wb.end();
      if (!this.keptToast(si)) U.toast('✓ ' + sel.length + ' hücreye yapıştırıldı' + (skippedT ? ' · ' + skippedT + ' hesaplanan hücre atlandı' : ''));
      return true;
    }
    const vr = this._vr.slice(), vc = this._vc.slice(); const vs = this.vs[si] || {};
    const free = !(vs.q || '').trim() && !(vs.filters || []).length && !vs.sort;
    const extra = Math.max(0, g.r1 + grid.length - vr.length); const canAdd = extra > 0 && free;
    let skipped = 0, lost = 0;
    const apply = () => {
      const wb = this.wb; skipped = 0; lost = 0; const pasted = []; wb.begin();
      let rows = vr.slice();
      if (canAdd) { const at = this.insertRow(this.table(si), extra); for (let k = 0; k < extra; k++) rows.push(at + k); }
      grid.forEach((row, i) => row.forEach((v, j) => {
        const ri = g.r1 + i, ci = g.c1 + j;
        if (ri >= rows.length || ci >= vc.length) { lost++; return; }
        const col = vc[ci], r = rows[ri];
        if (col.computed && !(v && typeof v === 'object' && v.f != null)) { skipped++; return; }
        if (v && typeof v === 'object') { wb.setCell(si, r, col.c, { v: v.v, f: v.f != null ? X.shiftFormula(v.f, r - v.r, col.c - v.c) : null, s: v.s ? { ...v.s } : null }); if (v.f != null && !col.computed) pasted.push({ r, c: col.c, cv: v.cv }); }
        else this.commitInput(si, r, col.c, v);
      }));
      this._kept = wb.keepPastedValues(si, pasted); wb.end(); return true;
    };
    const ok = canAdd ? await this.previewed('Yapıştır: ' + extra + ' yeni kayıt eklenecek', apply) : apply();
    if (!ok) return false;
    if (this.keptToast(si)) return true;
    U.toast('✓ Yapıştırıldı' + (canAdd ? ' (' + extra + ' yeni kayıt)' : '') + (skipped ? ' · ' + skipped + ' hesaplanan hücre atlandı' : '') + (lost ? ' · ' + lost + ' hücre tablonun dışında kaldı' + (extra && !free ? ' (süzgeç / sıralama açıkken satır eklenmez)' : '') : ''));
    return true;
  }
  // Delete / "İçini temizle": içerik + görünüm (renk, kalın, kenarlık…) gider, hücre normal boş hücre olur; sayı biçimi sütunun türüdür
  // (para, tarih…), kalır; sütunun renk kuralı sütun özelliğidir, kalır. Tüm sayfa seçiliyse (Ctrl+A, arama / süzgeç yokken) sayfa
  // tamamen normale döner: başlık, toplam, hesaplanan sütun, renk kuralı, açılır liste, süzgeç, birleşim dahil. Ortak iş: wb.clearArea.
  async selClear() {
    const wb = this.wb, si = wb.active, m = this.msel, vs = this.vs[si] || {};
    if (m && m.all && !(vs.q || '').trim() && !(vs.filters || []).length) {
      if (!await U.confirm('Sayfadaki bütün hücreler (başlıklar, renkler ve kurallar dahil) silinsin mi? Geri al ile geri getirebilirsiniz.', 'Tümünü sil', 'Sil')) return;
      wb.clearArea(si, [{ r1: 0, c1: 0, r2: X.MAXR - 1, c2: X.MAXC - 1 }], { mode: 'all', images: true });
      this.msel = null; this.render(); return;
    }
    const cells = this.selCells().filter(c => !c.col.computed); if (!cells.length) { U.toast('Hesaplanan hücreler silinmez'); return; }
    if (cells.length > 20 && !await U.confirm(cells.length + ' hücrenin içi temizlensin mi?', 'Temizle', 'Temizle')) return;
    // sütun sütun ardışık satır parçaları (süzülmüş / sıralı görünümde satırlar sayfada dağınık olabilir)
    const byCol = new Map(); cells.forEach(c => { if (!byCol.has(c.col.c)) byCol.set(c.col.c, []); byCol.get(c.col.c).push(c.r); });
    const ranges = [];
    for (const [c, rs] of byCol) { rs.sort((a, b) => a - b); let a = rs[0], b = rs[0]; for (let i = 1; i <= rs.length; i++) { if (i < rs.length && rs[i] === b + 1) { b = rs[i]; continue; } ranges.push({ r1: a, c1: c, r2: b, c2: c }); if (i < rs.length) a = b = rs[i]; } }
    wb.clearArea(si, ranges, { mode: 'all', keep: ['nf'], rules: false });
  }
  // satır numarasına sağ tık: satır ekle / sil (seçili satırlar kadar); öbür işlemler seçim menüsünde
  rowMenu(e) {
    const cells = this.selCells(); if (!cells.length) return; const wb = this.wb, si = wb.active;
    const anchor = { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY };
    const rows = [...new Set(cells.map(c => c.r))].sort((a, b) => a - b), n = rows.length, lo = rows[0], hi = rows[n - 1];
    const add = at => { wb.begin(); wb.shift(si, 'r', at, n); wb.end(); this.msel = null; this.render(); U.toast('✓ ' + (n > 1 ? n + ' satır' : 'Satır') + ' eklendi'); };
    U.menu(anchor, [
      { head: n > 1 ? n + ' satır seçili' : (lo + 1) + '. satır' },
      { text: n > 1 ? 'Üste ' + n + ' satır ekle' : 'Üste satır ekle', icon: 'rowAdd', onClick: () => add(lo) },
      { text: n > 1 ? 'Alta ' + n + ' satır ekle' : 'Alta satır ekle', icon: 'rowAdd', onClick: () => add(hi + 1) },
      { text: n > 1 ? n + ' satırı sil' : 'Satırı sil', icon: 'trash', danger: 1, onClick: async () => { if (!await U.confirm(n + ' kayıt (satır) silinsin mi? Geri al ile geri getirebilirsiniz.', 'Satır sil', 'Sil')) return; wb.begin(); rows.slice().sort((a, b) => b - a).forEach(r => wb.shift(si, 'r', r, -1)); wb.end(); this.msel = null; this.render(); } },
      { sep: 1 },
      { text: 'Diğer işlemler…', icon: 'rules', onClick: () => setTimeout(() => this.selMenu(e), 10) }
    ]);
  }
  selMenu(at) {
    const cells = this.selCells(); if (!cells.length) return; const wb = this.wb, si = wb.active, T = this._vT, vs = this.vsCur;
    const anchor = at && at.getBoundingClientRect ? at : { left: at.clientX, right: at.clientX, top: at.clientY, bottom: at.clientY };
    const g = this.selRect(); const one = cells.length === 1; const c0 = cells[0]; const rowsSel = [...new Set(cells.map(c => c.r))]; const colsSel = [...new Set(cells.map(c => c.col))];
    const nums = cells.map(c => wb.value(si, c.r, c.col.c)).filter(v => typeof v === 'number'); const sum = nums.reduce((a, b) => a + b, 0);
    const setAll = patch => { wb.begin(); cells.forEach(c => wb.setStyle(si, c.r, c.col.c, patch)); wb.end(); };
    const sub = items => setTimeout(() => U.menu(anchor, items), 10);
    const disp = wb.display(si, c0.r, c0.col.c);
    U.menu(anchor, [
      { head: one ? c0.col.name + ': ' + (disp || 'boş') : cells.length + ' hücre seçili' + (nums.length ? ' · Toplam ' + X.formatValue(sum, (colsSel.find(c => c.kind !== 'text') || {}).nf || '#,##0.##') : '') },
      ...(one && !c0.col.computed ? [{ text: 'Düzenle', icon: 'rules', onClick: () => this.editAt({ ri: g.r1, ci: g.c1 }) }] : []),
      ...(one && (wb.cell(si, c0.r, c0.col.c) || {}).f ? [{ text: 'Formülü açıkla', icon: 'calc', onClick: () => this.explainFormula(si, c0.r, c0.col.c) },
        { text: 'Formülü bütün sütuna uygula', icon: 'fillDown', onClick: () => this.applyColumnFormula(si, c0.r, c0.col.c, wb.cell(si, c0.r, c0.col.c).f) }] : []),
      ...(!one && this.firstSelFormula() ? [{ text: 'İlk hücredeki formülü seçilenlere uygula', icon: 'fillDown', onClick: () => this.applyFirstToSel() }] : []),
      { text: 'Kopyala', icon: 'copy', kbd: 'Ctrl+C', onClick: () => this.selCopy() },
      { text: 'Yapıştır', icon: 'paste', kbd: 'Ctrl+V', onClick: () => this.menuPaste() },
      ...(nums.length > 1 ? [{ text: 'Toplamı kopyala (' + X.formatValue(sum, '#,##0.##') + ')', icon: 'sigma', onClick: async () => { try { await navigator.clipboard.writeText(X.formatValue(sum, '0.##')); U.toast('✓ Toplam kopyalandı'); } catch (e) { } } }] : []),
      { text: 'İçini temizle', icon: 'eraser', kbd: 'Delete', onClick: () => this.selClear() },
      ...(c0.col.computed ? [] : [{ text: 'Doldur (sıra no, tarih, rastgele)…', icon: 'fillDown', onClick: () => { const rs = this._vr.slice(g.r1, g.r2 + 1); this.msel = null; this.paintSel(); this.fillDialog(T, c0.col, rs); } }]),
      { sep: 1 },
      { text: 'Hücreleri birleştir / birleşimi kaldır', icon: 'merge', onClick: () => this.mergeSelected() },
      { text: this._formatPainter ? 'Biçimi uygula' : 'Biçim boyası', icon: 'fill', onClick: () => {
        if (this._formatPainter) {
          const style = this._formatPainter;
          wb.begin();
          cells.forEach(c => { if (!c.col.computed) wb.patchCell(si, c.r, c.col.c, { s: Object.keys(style).length ? { ...style } : null }); });
          wb.end();
          this._formatPainter = null;
          U.toast('✓ Biçim uygulandı');
        } else {
          const source = wb.cell(si, c0.r, c0.col.c);
          this._formatPainter = source && source.s ? { ...source.s } : {};
          U.toast('Biçim alındı — hedef hücreleri seçip “Biçimi uygula”ya basın');
        }
      } },
      { text: 'Biçim ▸', icon: 'hash', onClick: () => sub(KINDS.map(([k, t, b]) => ({ text: b + '  ' + t, onClick: () => setAll({ nf: KIND_NF[k] }) }))) },
      { text: 'Renk ▸', icon: 'fill', onClick: () => sub([...TONES.map(t => ({ text: t[0], swatch: t[1], onClick: () => setAll({ bg: t[1], fc: t[2] }) })), { sep: 1 }, { text: 'Rengi kaldır', icon: 'eraser', onClick: () => setAll({ bg: null, fc: null }) }]) },
      { text: 'Kalın', icon: 'bold', onClick: () => { const b = !((wb.cell(si, c0.r, c0.col.c) || {}).s || {}).b; setAll({ b: b ? 1 : null }); } },
      { sep: 1 },
      ...(one && disp ? [{ text: 'Sadece “' + disp + '” olanları göster', icon: 'filter', onClick: () => { vs.filters.push({ c: c0.col.c, op: '=', val: disp }); this.msel = null; this.render(); } }, { text: '“' + disp + '” olmayanları göster', icon: 'eyeOff', onClick: () => { vs.filters.push({ c: c0.col.c, op: '<>', val: disp }); this.msel = null; this.render(); } }] : []),
      { text: 'Küçükten büyüğe sırala', icon: 'sortA', onClick: () => { vs.sort = { c: c0.col.c, dir: 1 }; this.msel = null; this.render(); } },
      { text: 'Büyükten küçüğe sırala', icon: 'sortD', onClick: () => { vs.sort = { c: c0.col.c, dir: -1 }; this.msel = null; this.render(); } },
      { sep: 1 },
      ...this.formulaFromSelItems(sub),
      { text: 'Seçimle formül kur ▸', icon: 'calc', onClick: () => sub(this.selFormulaItems()) },
      { text: 'Seçimden grafik yap', icon: 'chart', onClick: () => { const lab = colsSel.find(c => c.kind === 'text' || c.kind === 'date') || T.cols.find(c => c.kind === 'text') || T.cols[0]; const vals = colsSel.filter(c => c.kind !== 'text' && c.kind !== 'date').map(c => ({ c: c.c, op: 'sum' })); this.chartWizard(T, null, { lab: lab.c, labMode: lab.kind === 'date' ? 'month' : 'value', vals: vals.length ? vals : [{ c: -1, op: 'count' }], conds: rowsSel.length < this._vr.length && rowsSel.length > 1 ? [] : [] }); } },
      { text: 'Bu sütunla hesapla…', icon: 'wand', onClick: () => { this.focusCol(T, c0.col.c); this.wiz.openRecipes(); } },
      { text: 'Renk kuralı…', icon: 'rules', onClick: () => this.colorDialog(T, c0.col) },
      { sep: 1 },
      ...this.sheetClipItems(si),
      { sep: 1 },
      ...(rowsSel.length === 1 ? [{ text: 'Kaydı aç', icon: 'file', onClick: () => this.rowForm(T, c0.r) }] : []),
      { text: rowsSel.length > 1 ? rowsSel.length + ' kaydı sil' : 'Kaydı sil', icon: 'trash', danger: 1, onClick: async () => { if (!await U.confirm(rowsSel.length + ' kayıt (satır) silinsin mi? Geri al ile geri getirebilirsiniz.', 'Kayıt sil', 'Sil')) return; wb.begin(); rowsSel.slice().sort((a, b) => b - a).forEach(r => wb.shift(si, 'r', r, -1)); wb.end(); this.msel = null; this.render(); } },
      { text: 'Yeni kayıt ekle', icon: 'plus', onClick: () => this.rowForm(T, null) }
    ]);
  }
  // ---------- seçimle formül: sonuçlar "Hesaplar" tablosuna, formülüyle ----------
  selRefs() {
    const g = this.selRect(); if (!g) return null; const T = this._vT; const sh = X.quoteSheet(this.wb.sheets[T.si].name) + '!';
    const rows = this._vr.slice(g.r1, g.r2 + 1).slice().sort((a, b) => a - b); const cols = this._vc.slice(g.c1, g.c2 + 1);
    const contig = rows.every((r, i) => !i || r === rows[i - 1] + 1) && cols.every((c, i) => !i || c.c === cols[i - 1].c + 1);
    const abs = (r, c) => '$' + X.colName(c) + '$' + (r + 1);
    const block = contig ? sh + abs(rows[0], cols[0].c) + (rows.length > 1 || cols.length > 1 ? ':' + abs(rows[rows.length - 1], cols[cols.length - 1].c) : '') : null;
    const list = []; rows.forEach(r => cols.forEach(c => list.push(sh + abs(r, c.c))));
    return { rows, cols, contig, block, any: block || list.join(','), sheetRows: { r1: rows[0], r2: rows[rows.length - 1] } };
  }
  calcSheet() {
    const wb = this.wb; let i = wb.sheetIndex('Hesaplar');
    if (i < 0) { const cur = wb.active; wb.begin(); const s = wb.addSheet('Hesaplar'); i = wb.sheets.indexOf(s); const hs = { b: 1, bg: '#16a34a', fc: '#ffffff', ha: 'center' }; wb.patchCell(i, 0, 0, { v: 'Hesap', f: null }); wb.setStyle(i, 0, 0, hs); wb.patchCell(i, 0, 1, { v: 'Sonuç', f: null }); wb.setStyle(i, 0, 1, hs); s.colW = { 0: 220, 1: 160 }; wb.active = cur; wb.end(); }
    const d = wb.dims(i); let r = 1; while (r < d.rows && (wb.value(i, r, 0) != null || wb.value(i, r, 1) != null)) r++;
    return { si: i, r };
  }
  async addCalc(name, f, nf) {
    let t = null;
    const ok = await this.previewed('“Hesaplar” sayfasına eklensin mi: ' + name, () => {
      const wb = this.wb; t = this.calcSheet();
      wb.begin(); wb.patchCell(t.si, t.r, 0, { v: name, f: null }); wb.patchCell(t.si, t.r, 1, { f: X.toStore(f), v: null }); if (nf) wb.setStyle(t.si, t.r, 1, { nf }); wb.end();
      return true;
    });
    if (!ok || !t) return null;
    const v = this.wb.display(t.si, t.r, 1);
    U.toast('✓ ' + name + ' = ' + v + ' (Hesaplar tablosuna eklendi)');
    return t;
  }
  selFormulaItems() {
    const S = this.selRefs(); if (!S) return []; const wb = this.wb, T = this._vT;
    const numCols = S.cols.filter(c => c.kind !== 'text' && c.kind !== 'date'); const nf = (numCols[0] || {}).nf || null;
    const what = (S.cols.length === 1 ? S.cols[0].name : S.cols.map(c => c.name).join(' + ')) + (S.rows.length < this._vr.length ? ' (' + S.rows.length + ' kayıt)' : '');
    const agg = (fn, tr, nm, keepNf) => ({ text: nm + ' (' + tr + ')', onClick: () => this.addCalc(nm + ' ' + what, fn + '(' + S.any + ')', keepNf ? nf : null) });
    const items = [{ head: 'Seçim: ' + what }];
    if (numCols.length) items.push(agg('SUM', 'TOPLA', 'Toplam', 1), agg('AVERAGE', 'ORTALAMA', 'Ortalama', 1), agg('MAX', 'MAK', 'En büyük', 1), agg('MIN', 'MİN', 'En küçük', 1));
    items.push(agg('COUNTA', 'BAĞ_DEĞ_DOLU_SAY', 'Dolu hücre sayısı', 0));
    if (S.cols.length === 1 && S.cols[0].kind === 'text' && S.contig) items.push({ text: 'Farklı değer sayısı', onClick: () => this.addCalc('Farklı ' + what, 'COUNTA(UNIQUE(' + S.block + '))') });
    items.push({ sep: 1 });
    items.push({ text: 'DÜŞEYARA ile bul (Bul ve getir)…', icon: 'pointer', onClick: () => { const key = S.cols[0]; const vals = []; S.rows.forEach(r => { const d = wb.display(T.si, r, key.c); if (d && !vals.includes(d)) vals.push(d); }); this.lookupTool({ si: T.si, key: key.c, rets: S.cols.slice(1).map(c => c.c), picks: vals }); } });
    if (numCols.length === 1 && S.contig && S.rows.length > 1) items.push({ text: 'Sonraki değeri tahmin et (TAHMİN)', icon: 'line', onClick: () => { const y = S.block; this.addCalc('Tahmin: sonraki ' + numCols[0].name, 'FORECAST.LINEAR(ROWS(' + y + ')+1,' + y + ',SEQUENCE(ROWS(' + y + ')))', nf); } });
    items.push(S.contig ? { text: 'Başka işlev (234 işlev)…', icon: 'calc', onClick: () => this.selFunction(S) } : { text: 'Başka işlev: sıralama/filtre varken seçim parçalı', icon: 'calc', disabled: true });
    return items;
  }
  selFunction(S) {
    // seçilen alan işlevin ilk alan kutusuna yazılır, sonuç Hesaplar tablosuna
    const wb = this.wb, T = this._vT; const t = this.calcSheet();
    const g = { r1: S.rows[0], r2: S.rows[S.rows.length - 1], c1: S.cols[0].c, c2: S.cols[S.cols.length - 1].c };
    this.sel = { r: g.r1, c: g.c1, r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2 };
    this.fnTarget = () => ({ si: t.si, r: t.r, c: 1 });
    this._calcName = (S.cols.length === 1 ? S.cols[0].name : 'Hesap');
    this.wiz.openFunctions();
    // pencere kapanınca hedefi bırak
    const off = () => { if (!U.topDialog()) { this.fnTarget = null; this._calcName = null; } else setTimeout(off, 400); }; setTimeout(off, 400);
  }
  editCell(td, T, r, col, startText) {
    const wb = this.wb, si = T.si; const cell = wb.cell(si, r, col.c);
    if (X.isErr(wb.value(si, r, col.c)) && this.errHint(si, r, col.c)) return;
    if (col.computed || (cell && cell.f != null) || (!cell && wb.spillAt(si, r, col.c))) {
      // formüllü hücre: formül çubuğunda düzenlenir (çubukta =… Türkçe yazımıyla görünür)
      if (!cell && wb.spillAt(si, r, col.c)) { U.toast('Bu değer bir listenin parçası; listeyi üreten hücreyi düzenleyin'); return; }
      if (this.focusBar(startText)) return;
      const f = cell && cell.f != null ? cell.f : null;
      U.toast(f ? 'Bu değer hesaplanıyor: =' + X.toDisplay(f) : 'Bu değer bir hesabın sonucu'); return;
    }
    if (td.querySelector('input')) return;
    const old = wb.editText(si, r, col.c);
    const inp = h('input', { class: 'm-cellinp', value: startText != null ? startText : old });
    U.formulaAutocomplete(inp, wb, () => ({ si, r, c: col.c }), { below: true, preview: m => this.setMarks('fx', m ? [Object.assign({ color: '#f59e0b' }, m)] : null) });
    td.textContent = ''; td.classList.add('editing'); td.append(inp); inp.focus();
    if (startText == null) inp.select(); else inp.setSelectionRange(inp.value.length, inp.value.length);
    let done = false;
    // çubuktakiyle AYNI kod yolu: düzeltme şeridi (XFIX.attach: susma süreleri, Düzelt Ctrl+., Ctrl+Z, Alt+↑↓, Esc sırası, "Bu sefer sorma")
    // ve blok paneli (XBLOK.attach). Sıra: formül listesi → şerit → blok → hücrenin kendi Enter / Esc'i (Esc: liste → şerit → blok → düzenleme)
    const XP = G.XP, cellAt = () => ({ r, c: col.c });
    const xf = G.XFIX && G.XFIX.attach ? G.XFIX.attach(inp, this.host, { cell: cellAt }) : null;
    const xb = G.XBLOK && G.XBLOK.attach ? G.XBLOK.attach(inp, this.host, { toggle: false }) : null;
    // şeride / blok paneline dokunmak (iPad: relatedTarget boş gelebilir) ya da şeridin "Nasıl yazılır?" penceresi düzenlemeyi bitirmez
    let keepT = 0;
    const onPd = e => { if (e.target && e.target.closest && e.target.closest('.xf-strip, .xb-root')) keepT = Date.now(); };
    document.addEventListener('pointerdown', onPd, true);
    const inBlok = a => !!(a && a.closest && a.closest('.xb-root'));
    const cleanup = () => { clearInterval(watch); document.removeEventListener('pointerdown', onPd, true); try { if (xf) xf.detach(); } catch (e) { } try { if (xb) xb.detach(); } catch (e) { } };
    // tablo düzenleme sürerken yeniden çizilirse (girdi DOM'dan düştü) ya da odak pencereden sonra başka yere gittiyse bağlar bırakılır
    const watch = setInterval(() => {
      if (done) return cleanup();
      if (!inp.isConnected) { done = true; cleanup(); return; }
      const a = document.activeElement;
      if (a !== inp && !U.topDialog() && !inBlok(a) && !(a && a.closest && a.closest('.xf-strip')) && Date.now() - keepT > 800) finish(true);
    }, 600);
    // bitince odağı hemen bırak: tablo bir sonraki karede yeniden çizilene kadar bu (artık ölü) alanda kalan odak,
    // Enter'dan hemen sonra yazılan tuşları yutuyordu
    const finish = ok => {
      if (done) return; done = true; cleanup();
      if (document.activeElement === inp) inp.blur();
      if (ok && inp.value !== old) {
        const t = inp.value;
        // komut / tek satır def: hücreye metin olarak yazılmaz, çubuktaki gibi çalışır (klasik hücre ve çubukla aynı karar: XP.classify(…, enter));
        // hatalı komutta çubuğun hata kutusu + düzeltme kartı çıkar
        const k = XP && XP.classify && XP.submit && t[0] !== '=' && t[0] !== "'" ? XP.classify(t, this.wb, true) : null;
        // komutun yazıldığı hücre etkin hücredir (boş ve tablo dışındaysa sonuç oraya yazılır; klasikteki gibi)
        if (k === 'command') { this.render(); const at = si === this.wb.active ? { active: { r, c: col.c } } : {}; setTimeout(() => { try { XP.runCommand(this.host, t, at); } catch (e) { console.error(e); } }, 0); return; }
        if (k === 'def' && /:\s*\S/.test(t)) { this.render(); setTimeout(() => { try { XP.submit(this.host, t); } catch (e) { console.error(e); } }, 0); return; }
        if (!this.commitInput(si, r, col.c, t, true)) this.render(); else this.afterFormula(si, r, col.c, t);
      } else this.render();
    };
    // Ctrl+Enter: girdiyi seçili bütün hücrelere yaz (tek hücre seçiliyse normal Enter)
    inp.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.isComposing || this.selCells().length < 2) return;
      e.preventDefault(); e.stopImmediatePropagation(); if (done) return; done = true;
      const t = inp.value; if (t.startsWith('=') && this.ftPlan(si, t)) { done = false; finish(true); return; }
      this.fillSelection(si, r, col.c, t);
    }, true);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); finish(true); if (this.msel) { const a = this.msel.a; const n = e.key === 'Tab' ? { ri: a.ri, ci: Math.min(this._vc.length - 1, a.ci + 1) } : { ri: Math.min(this._vr.length - 1, a.ri + 1), ci: a.ci }; this.msel = { si: this.msel.si, a: n, b: { ...n } }; } } else if (e.key === 'Escape') finish(false); });
    inp.addEventListener('blur', e => {
      if (done) return;
      const rt = e.relatedTarget, top = U.topDialog();
      // şerit düğmesi / blok paneli (dokunmada odak boş kalabilir) ya da şeridin açtığı pencere: düzenleme sürer, odak hücreye döner
      if ((rt && rt.closest && rt.closest('.xf-strip')) || (!rt && Date.now() - keepT < 600) || (top && rt && top.back && top.back.contains(rt))) {
        if (!top) setTimeout(() => { if (!done && inp.isConnected && !inBlok(document.activeElement) && !U.topDialog()) try { inp.focus({ preventScroll: true }); } catch (er) { } }, 0);
        return;
      }
      finish(true);
    });
  }
  errHint(si, r, c) {
    const wb = this.wb, v = wb.value(si, r, c), cell = wb.cell(si, r, c);
    if (v.code === '#TAŞMA!' && cell && cell._blk) {
      const b = cell._blk, blockers = [];
      for (let i = b.r1; i <= b.r2; i++) for (let j = b.c1; j <= b.c2; j++) { if (i === r && j === c) continue; const o = wb.cell(si, i, j); if (o && ((o.v != null && o.v !== '') || o.f != null)) blockers.push(X.addr(i, j)); }
      U.confirm('Bu hesabın sonucu birden çok satıra yazılan bir liste, ama yazılacağı yerde ' + (blockers.length ? blockers.length + ' dolu hücre var.' : 'başka bir liste var.') + (blockers.length ? ' Engel olan hücreleri temizleyeyim mi?' : ''), 'Sonuç için yer yok', blockers.length ? 'Temizle' : 'Tamam').then(ok => {
        if (!ok || !blockers.length) return;
        wb.begin(); for (let i = b.r1; i <= b.r2; i++) for (let j = b.c1; j <= b.c2; j++) { if (i === r && j === c) continue; const o = wb.cell(si, i, j); if (o && ((o.v != null && o.v !== '') || o.f != null)) wb.patchCell(si, i, j, { v: null, f: null }); } wb.end(); U.toast('✓ Alan temizlendi');
      });
      return true;
    }
    const msg = { '#DIV/0!': 'Sıfıra bölme var: bölen boş ya da 0.', '#VALUE!': 'Sayı beklenen yerde metin var.', '#N/A': 'Aranan değer bulunamadı.', '#NAME?': 'Tanınmayan işlev ya da ad.', '#REF!': 'Kullanılan hücre silinmiş.', '#NUM!': 'Hesaplanamayan sayı.', '#DÖNGÜ!': 'Hesap kendi sonucunu kullanıyor.', '#HESAP!': 'Sonuç boş liste.', '#TAŞMA!': 'Sonuç listesi için yer yok.' }[v.code];
    if (msg) { U.toast(wb.display(si, r, c) + ' → ' + msg); return true; }
    return false;
  }
  // açılır liste kuralı (DÜŞEYARA arama tablosu gibi) varsa onun değerleri, yoksa sütundaki metinler
  choices(T, col) {
    const d = this.wb.dvAt(T.si, T.r0, col.c);
    if (d && d.type === 'list') { const m = new Map(); for (const x of this.wb.dvItems(T.si, d)) if (!m.has(lc(x))) m.set(lc(x), x); return [...m.values()]; }
    return col.kind === 'text' ? this.distinct(T, col) : [];
  }
  distinct(T, col) { const s = new Map(); for (let r = T.r0; r <= T.r2; r++) { const d = this.wb.display(T.si, r, col.c); if (d !== '' && !s.has(lc(d))) s.set(lc(d), d); } return [...s.values()]; }
  // interactive: hücre editöründen gelen giriş (`=D2*E2 to F` biçimi burada sütuna yönlendirilir)
  commitInput(si, r, c, text, interactive) {
    { const bc = X.bareCalc && X.bareCalc(text); if (bc) text = bc; }   // I16*J16 → =I16*J16
    const wb = this.wb; const cell = wb.cell(si, r, c); const st = cell && cell.s;
    if (text.startsWith('=') && text.length > 1) {
      if (interactive) {
        const plan = this.ftPlan(si, text);
        if (plan) { if (!plan.ok) { U.toast(plan.error, 'warn'); return false; } this.render(); this.runFormulaTo(si, plan); return true; }
      }
      let f; try { f = X.toStore(text.slice(1)); X.parse(f); } catch (e) { U.toast('Formülde hata var: ' + e.message, 'warn'); return false; }
      wb.begin(); wb.patchCell(si, r, c, { f, v: null }); wb.end(); return true;
    }
    const pi = IO.parseInput(text);
    const bad = this.inputProblem(si, r, c, text);
    if (bad) { if (bad.toast) U.toast(bad.msg, 'warn'); else U.alert(bad.msg, 'Kural'); return false; }
    wb.begin(); wb.patchCell(si, r, c, { v: pi.v, f: null });
    if (pi.nf && !(st && st.nf && (X.isDateFormat(st.nf) === X.isDateFormat(pi.nf)))) wb.setStyle(si, r, c, { nf: pi.nf });
    wb.end(); return true;
  }
  // değer girişi bu hücreye yazılabilir mi (tarih sütunu, veri doğrulama kuralı). memo: sütun başına tarih bilgisi (çok hücrede bir kez)
  inputProblem(si, r, c, text, memo) {
    const wb = this.wb; const cell = wb.cell(si, r, c); const st = cell && cell.s; const pi = IO.parseInput(text);
    const colDate = () => {
      if (memo && memo.has(c)) return memo.get(c);
      const v = [...wb.sheets[si].cells].some(([k, cl]) => M.kc(k) === c && cl.s && X.isDateFormat(cl.s.nf));
      if (memo) memo.set(c, v); return v;
    };
    if (pi.nf == null && X.parseNumLoose(text) != null && ((st && X.isDateFormat(st.nf)) || colDate())) return { msg: 'Tarih alanına tam tarih girin (GG.AA.YYYY).', toast: true };
    const bad = wb.dvCheck(si, r, c, pi.v);
    return bad ? { msg: bad } : null;
  }

  // ---------- klasik formülü bütün sütuna / seçime uygula ----------
  // `=D2*E2 to F [rows …]` planı (cmd.js). null: metin bu biçimde değil
  ftPlan(si, text) {
    const XC = G.XCMD; if (!XC || typeof XC.formulaTo !== 'function' || typeof text !== 'string' || text[0] !== '=') return null;
    try { return XC.formulaTo(text, this.wb, si); } catch (e) { console.error(e); return null; }
  }
  async runFormulaTo(si, plan) {
    if (!plan || !plan.ok) { if (plan && plan.error) U.toast(plan.error, 'warn'); return false; }
    const n = plan.cells.length;
    const title = plan.letter + (plan.header ? ' (' + plan.header + ')' : '') + ' sütununda ' + n + ' satıra formül' + (plan.newHeader ? ' · yeni sütun' : '') +
      (plan.overwrite ? ' · ' + plan.overwrite + ' dolu hücrenin üzerine yazılır' : '') + (plan.skipped ? ' · ' + plan.skipped + ' satır atlanır (başvuru sayfanın dışına çıkıyor)' : '');
    const ok = await this.previewed(title, () => { G.XCMD.applyFormulaTo(this.wb, si, plan); return true; });
    if (!ok) return false;
    this._lastF = { si, r: plan.cells[0].r, c: plan.col };
    U.toast('✓ ' + plan.letter + (plan.header ? ' (' + plan.header + ')' : '') + ' sütununda ' + n + ' satıra formül yazıldı' + (plan.skipped ? ' · ' + plan.skipped + ' satır atlandı' : ''));
    return true;
  }
  // (r, c)'deki f formülünü tablonun o sütunundaki bütün veri satırlarına (süzgeçle gizli / sıralanmış dahil, SAYFA satırı) kaydırarak yazma planı
  colPlan(si, r, c, f) {
    const wb = this.wb, T = this.table(si);
    if (T.r2 < T.r0 && r !== T.r0) return { error: 'Tabloda veri satırı yok' };
    if (r < T.r0 || r === T.hr || T.totals.includes(r)) return { error: 'Formül tablonun bir veri satırında olmalı (başlık ve Toplam satırı sayılmaz)' };
    if (r > T.r2 + 1) return { error: 'Formül tablonun veri satırlarında olmalı' };
    const r2 = Math.max(T.r2, r), base = nRef(f), src = wb.cell(si, r, c), srcNf = src && src.s && src.s.nf || null;
    const plan = { si, r, c, f, T, r0: T.r0, r2, writes: [], same: 0, over: 0, broken: 0, merged: 0, hidden: 0, srcNf };
    for (let rr = T.r0; rr <= r2; rr++) {
      const m = wb.mergeAt(si, rr, c); if (m && (m.r1 !== rr || m.c1 !== c)) { plan.merged++; continue; }
      const g = rr === r ? f : X.shiftFormula(f, rr - r, 0);
      if (nRef(g) > base) { plan.broken++; continue; }
      const cl = wb.cell(si, rr, c);
      if (cl && cl.f === g) { plan.same++; continue; }
      if (cl && (cl.f != null || (cl.v != null && cl.v !== ''))) plan.over++;
      plan.writes.push([rr, g]);
    }
    if (this.view === 'list' && this._vT && this._vT.si === si && this._vr) { const vis = new Set(this._vr); plan.hidden = plan.writes.filter(([rr]) => rr !== r && !vis.has(rr)).length; }
    return plan;
  }
  async applyColumnFormula(si, r, c, f) {
    const plan = this.colPlan(si, r, c, f);
    if (plan.error) { U.toast(plan.error, 'warn'); return false; }
    if (!plan.writes.length) { U.toast(plan.broken ? 'Formül hiçbir satıra uygulanamadı: başvurular tablonun üstüne çıkıyor' : 'Sütun zaten bu formülle dolu'); return !plan.broken; }
    const col = plan.T.cols.find(x => x.c === c); const name = X.colName(c) + (col && col.name && col.name !== 'Sütun ' + X.colName(c) ? ' (' + col.name + ')' : '');
    const n = plan.writes.length;
    const title = name + ' sütununda ' + n + ' satıra formül: =' + X.toDisplay(f) + ' (her satır kendi satırıyla)' +
      (plan.over ? ' · ' + plan.over + ' dolu hücrenin üzerine yazılır' : '') + (plan.hidden ? ' · ' + plan.hidden + ' gizli / süzülmüş satır dahil' : '') +
      (plan.broken ? ' · ' + plan.broken + ' satır atlanır (başvuru 1. satırın üstüne çıkıyor)' : '');
    const ok = await this.previewed(title, () => {
      const w = this.wb;
      for (const [rr, g] of plan.writes) { w.patchCell(si, rr, c, { f: g, v: null }); if (plan.srcNf) { const cl = w.cell(si, rr, c); if (!(cl && cl.s && cl.s.nf)) w.setStyle(si, rr, c, { nf: plan.srcNf }); } }
      return true;
    });
    if (!ok) return false;
    this._lastF = { si, r, c };
    U.toast('✓ Formül ' + n + ' satıra uygulandı' + (plan.broken ? ' · ' + plan.broken + ' satır atlandı (başvuru 1. satırın üstüne çıkıyor)' : '') + (plan.merged ? ' · ' + plan.merged + ' birleşik hücre atlandı' : ''));
    return true;
  }
  // f formülünü (sr, sc)'ye göre kaydırarak cells [{r, c}] hücrelerine yaz (ön izlemeli, tek geri alma adımı)
  async writeFormulaCells(si, sr, sc, f, cells, label) {
    const wb = this.wb, base = nRef(f), writes = []; let broken = 0, over = 0;
    for (const x of cells) {
      const m = wb.mergeAt(si, x.r, x.c); if (m && (m.r1 !== x.r || m.c1 !== x.c)) continue;
      const g = x.r === sr && x.c === sc ? f : X.shiftFormula(f, x.r - sr, x.c - sc);
      if (nRef(g) > base) { broken++; continue; }
      const cl = wb.cell(si, x.r, x.c); if (cl && cl.f === g) continue;
      if (cl && (cl.f != null || (cl.v != null && cl.v !== ''))) over++;
      writes.push([x.r, x.c, g]);
    }
    if (!writes.length) { U.toast(broken ? 'Formül hiçbir hücreye uygulanamadı: başvurular sayfanın dışına çıkıyor' : 'Seçili hücreler zaten bu formülü içeriyor'); return false; }
    const title = label + ': ' + writes.length + ' hücreye =' + X.toDisplay(f) + ' (her hücreye göre kaydırılır)' + (over ? ' · ' + over + ' dolu hücrenin üzerine yazılır' : '') + (broken ? ' · ' + broken + ' hücre atlanır (başvuru sayfanın dışına çıkıyor)' : '');
    const ok = await this.previewed(title, () => { const w = this.wb; for (const [r, c, g] of writes) w.patchCell(si, r, c, { f: g, v: null }); return true; });
    if (ok) U.toast('✓ ' + writes.length + ' hücreye formül yazıldı' + (broken ? ' · ' + broken + ' hücre atlandı' : ''));
    return !!ok;
  }
  // Ctrl+Enter: girdiyi seçili bütün hücrelere yaz (formül etkin hücreye göre kaydırılır, değer aynen)
  async fillSelection(si, ar, ac, text) {
    if (this.view !== 'list') return false;
    const wb = this.wb;
    const cells = this.selCells().map(x => ({ r: x.r, c: x.col.c, col: x.col })).filter(x => x.r != null);
    if (cells.length < 2) return false;
    if (text.startsWith('=') && text.length > 1) {
      let f; try { f = X.toStore(text.slice(1)); X.parse(f); } catch (e) { U.toast('Formülde hata var: ' + e.message, 'warn'); this.render(); return false; }
      const ok = await this.writeFormulaCells(si, ar, ac, f, cells, 'Ctrl+Enter');
      if (!ok) this.render();
      return ok;
    }
    const memo = new Map(), writes = []; let skipped = 0, over = 0;
    for (const x of cells) {
      const m = wb.mergeAt(si, x.r, x.c); if (m && (m.r1 !== x.r || m.c1 !== x.c)) continue;
      const cl = wb.cell(si, x.r, x.c);
      if (x.col.computed && !(x.r === ar && x.c === ac)) { skipped++; continue; }
      if (text !== '') { const bad = this.inputProblem(si, x.r, x.c, text, memo); if (bad) { this.render(); if (bad.toast) U.toast(bad.msg, 'warn'); else U.alert(X.addr(x.r, x.c) + ': ' + bad.msg, 'Kural'); return false; } }
      if (cl && (cl.f != null || (cl.v != null && cl.v !== ''))) over++;
      writes.push(x);
    }
    if (!writes.length) { this.render(); U.toast('Hesaplanan hücrelere değer yazılmaz'); return false; }
    const title = 'Ctrl+Enter: ' + writes.length + ' hücreye ' + (text === '' ? 'boş' : '“' + text + '”') + ' yazılsın mı?' + (over ? ' · ' + over + ' dolu hücrenin üzerine yazılır' : '') + (skipped ? ' · ' + skipped + ' hesaplanan hücre atlanır' : '');
    const ok = await this.previewed(title, () => { const w = this.wb; for (const x of writes) { if (text === '') w.patchCell(si, x.r, x.c, { v: null, f: null }); else this.commitInput(si, x.r, x.c, text); } return true; });
    if (!ok) { this.render(); return false; }
    U.toast('✓ ' + writes.length + ' hücreye yazıldı' + (skipped ? ' · ' + skipped + ' hesaplanan hücre atlandı' : ''));
    return true;
  }
  // çoklu seçimin ilk hücresi (ilk tıklanan, yoksa sol üst) formüllüyse o
  firstSelFormula() {
    const m = this.msel; if (!m || m.all || !this._vr || this.view !== 'list') return null;
    const g = this.selRects()[0]; const cand = [(m.parts && m.parts.length ? m.parts[0].a : m.a), g ? { ri: g.r1, ci: g.c1 } : null];
    for (const a of cand) { if (!a) continue; const r = this._vr[a.ri], col = this._vc[a.ci]; if (r == null || !col) continue; const cl = this.wb.cell(this.wb.active, r, col.c); if (cl && cl.f != null) return { r, c: col.c, f: cl.f }; }
    return null;
  }
  applyFirstToSel() {
    const s = this.firstSelFormula(); if (!s) { U.toast('Seçimin ilk hücresinde formül yok'); return Promise.resolve(false); }
    const cells = this.selCells().map(x => ({ r: x.r, c: x.col.c })).filter(x => x.r != null && !(x.r === s.r && x.c === s.c));
    return this.writeFormulaCells(this.wb.active, s.r, s.c, s.f, cells, 'İlk hücredeki formül seçilenlere');
  }
  // sütun menüsü için kaynak formül: son yazılan formül bu sütundaysa o, yoksa sütunun ilk formüllü veri satırı
  colFormulaSrc(T, col) {
    const wb = this.wb, si = T.si, L = this._lastF;
    if (L && L.si === si && L.c === col.c && L.r >= T.r0 && L.r <= T.r2) { const cl = wb.cell(si, L.r, L.c); if (cl && cl.f != null) return { r: L.r, f: cl.f }; }
    for (let r = T.r0; r <= T.r2; r++) { const cl = wb.cell(si, r, col.c); if (cl && cl.f != null) return { r, f: cl.f }; }
    return null;
  }
  // hücreye = formülü yazıldıktan sonra: kendi satırına göreli başvuru varsa "Bütün sütuna uygula" teklifi
  afterFormula(si, r, c, text) {
    if (typeof text !== 'string' || !text.startsWith('=')) return;
    let f; try { f = X.toStore(text.slice(1)); } catch (e) { return; }
    const cl = this.wb.cell(si, r, c); if (!cl || cl.f !== f) return;
    this._lastF = { si, r, c };
    this.offerColumn(si, r, c);
  }
  offerColumn(si, r, c) {
    const wb = this.wb; if (this.view !== 'list' || si !== wb.active) return;
    const cl = wb.cell(si, r, c); if (!cl || cl.f == null) return; const f = cl.f;
    if (!rowRelative(f, r)) return;
    const plan = this.colPlan(si, r, c, f); if (plan.error || plan.r2 - plan.r0 < 1) return;
    if (!plan.writes.some(([rr]) => rr !== r)) return;
    const n = plan.r2 - plan.r0 + 1;
    this.offer({ si, msg: X.addr(r, c) + ': =' + X.toDisplay(f), btn: 'Bütün sütuna uygula (' + n + ' satır)', run: () => {
      const now = this.wb.cell(si, r, c);
      if (this.wb !== wb || this.wb.active !== si || !now || now.f !== f) { U.toast('Formül değişti; teklif geçersiz'); return; }
      this.applyColumnFormula(si, r, c, f);
    } });
  }
  // eylem düğmeli bildirim (toast görünümünde): ~8 sn sonra kapanır; Alt+Enter = uygula, Esc (odaktayken) = kapat
  offer(o) {
    this.closeOffer();
    const go = () => { this.closeOffer(); o.run(); };
    const btn = h('button', { class: 'm-offer-b', type: 'button', text: o.btn, title: o.btn + ' (Alt+Enter)', onclick: go });
    const el = h('div', { class: 'm-offer', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'm-offer-t', text: o.msg, title: o.msg }), btn,
      h('button', { class: 'm-offer-x', type: 'button', html: icon('x'), title: 'Kapat', 'aria-label': 'Kapat', onclick: () => this.closeOffer() }));
    const key = e => {
      if (U.topDialog() || e.isComposing) return;
      const inField = e.target && e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"]');
      if (e.key === 'Enter' && e.altKey && !e.ctrlKey && !e.metaKey && !inField) { e.preventDefault(); e.stopPropagation(); go(); }
      else if (e.key === 'Escape' && el.contains(document.activeElement)) { e.preventDefault(); e.stopPropagation(); this.closeOffer(); }
    };
    let t = 0, hold = false; const arm = () => { clearTimeout(t); t = setTimeout(() => { if (!hold) this.closeOffer(); }, 8000); };
    el.addEventListener('pointerenter', () => { hold = true; }); el.addEventListener('pointerleave', () => { hold = false; arm(); });
    el.addEventListener('focusin', () => { hold = true; }); el.addEventListener('focusout', () => { hold = false; arm(); });
    document.addEventListener('keydown', key, true);
    document.body.append(el); requestAnimationFrame(() => el.classList.add('show')); arm();
    this._offer = { el, key, si: o.si, wb: this.wb, stop: () => clearTimeout(t) };
  }
  closeOffer() { const o = this._offer; if (!o) return; this._offer = null; o.stop(); document.removeEventListener('keydown', o.key, true); o.el.remove(); }
  // panel sözleşmesi: host.applyColumn(r, c, '=…') → formülü (r, c)'ye göre o sütunun bütün veri satırlarına uygular
  hostApplyColumn(r, c, text) {
    const si = this.wb.active; text = String(text == null ? '' : text).trim();
    if (!/^=./.test(text)) { U.toast('Sütuna uygulamak için = ile başlayan bir formül yazın', 'warn'); return Promise.resolve(false); }
    const plan = this.ftPlan(si, text); if (plan) return this.runFormulaTo(si, plan);
    let f; try { f = X.toStore(text.slice(1)); X.parse(f); } catch (e) { U.toast('Formülde hata var: ' + e.message, 'warn'); return Promise.resolve(false); }
    if (r == null || c == null || r < 0 || c < 0) { U.toast('Önce bir hücre seçin', 'warn'); return Promise.resolve(false); }
    return this.applyColumnFormula(si, r, c, f);
  }
  // doldurma tutamacına çift tık / çift dokunma: seçimi görünür son satıra kadar aşağı kopyala (formül kaydırılır)
  async fillToEnd() {
    if (this.view !== 'list') return false;
    const g = this.selRect(), m = this.msel; if (!g || !m || m.all || !this._vr) return false;
    const last = this._vr.length - 1;
    if (g.r2 >= last) { U.toast('Seçim zaten tablonun son satırında'); return false; }
    const keep = { si: m.si, a: { ...m.a }, b: { ...m.b }, parts: m.parts };
    this._handleSrc = { ...g }; this.msel = { si: m.si, a: { ri: g.r1, ci: g.c1 }, b: { ri: last, ci: g.c2 } }; this.paintSel();
    const ok = await this.previewed('Aşağı doldur: ' + (last - g.r2) + ' satır, tablonun son satırına kadar', () => { this.fillHandle('copy'); return true; });
    this._handleSrc = null;
    if (!ok) { this.msel = keep; this.paintSel(); }
    return !!ok;
  }

  // ---------- ortak panel (G.XP) bağdaştırıcısı ----------
  makeHost() {
    const app = this;
    return {
      wb: () => app.wb,
      si: () => app.wb.active,
      ranges: () => app.hostRanges(),
      activeCell: () => app.hostActive(),
      activate: name => app.activateSheet(name),
      select: range => app.hostSelect(range),
      insertText: text => app.insertBarText(text),
      setCell: (r, c, text) => app.hostSetCell(r, c, text),
      // '=…' formülünü (r, c)'ye göre o sütunun bütün veri satırlarına uygular (ön izlemeli); Promise<boolean>
      applyColumn: (r, c, text) => app.hostApplyColumn(r, c, text),
      refresh: () => app.render(),
      onLayout: () => app.render(),
      save: () => app.scheduleSave(),
      get dock() { return app.dock; },
      preview: true,
      marks: (owner, list) => app.setMarks(owner, list),
      view: 'modern',
      theme: () => document.documentElement.classList.contains('dark') ? 'dark' : 'light'
    };
  }
  // görünür (süzülmüş / sıralanmış) seçimi SAYFA koordinatına çevir: bitişik olmayan satır / sütunlar ayrı aralık
  hostRanges() {
    const m = this.msel, wb = this.wb, si = wb.active;
    if (!m || m.si !== si || this.view !== 'list' || !this._vr || !this._vc) return [];
    const d = wb.dims(si), lastR = Math.max(0, d.rows - 1), lastC = Math.max(0, d.cols - 1);
    if (m.all) return [{ r1: 0, c1: 0, r2: lastR, c2: lastC, all: true }];
    const runs = list => { const s = [...new Set(list)].sort((a, b) => a - b), out = []; for (const v of s) { const L = out[out.length - 1]; if (L && v === L[1] + 1) L[1] = v; else out.push([v, v]); } return out; };
    const out = [], seen = new Set();
    const push = g => { const k = g.r1 + ',' + g.c1 + ',' + g.r2 + ',' + g.c2; if (!seen.has(k)) { seen.add(k); out.push(g); } };
    for (const g of this.selRects()) {
      const cols = runs(this._vc.slice(g.c1, g.c2 + 1).map(c => c.c));
      if (g.col) { cols.forEach(([c1, c2]) => push({ r1: 0, c1, r2: lastR, c2, col: true })); continue; }
      const rows = runs(this._vr.slice(g.r1, g.r2 + 1));
      for (const [r1, r2] of rows) for (const [c1, c2] of cols) push({ r1, c1, r2, c2 });
    }
    return out;
  }
  // etkin hücre (sayfa koordinatı). Seçim yoksa Excel gibi yine bir etkin hücre vardır: son seçilen ya da A1
  hostActive() {
    const m = this.msel, si = this.wb.active; let a = null;
    if (m && m.si === si && this.view === 'list' && this._vr && this._vr.length) {
      if (m.all) a = { r: 0, c: 0 };
      else { const r = this._vr[Math.min(m.a.ri, this._vr.length - 1)], col = this._vc[Math.min(m.a.ci, this._vc.length - 1)]; if (r != null && col) a = { r, c: col.c }; }
    }
    if (a) { this._lastActive = { si, r: a.r, c: a.c }; return a; }
    const L = this._lastActive; if (L && L.si === si) return { r: L.r, c: L.c };
    return { r: 0, c: 0 };
  }
  activateSheet(name) {
    const wb = this.wb; const i = typeof name === 'number' ? name : wb.sheetIndex(String(name || '')); if (i < 0 || i >= wb.sheets.length) return false;
    if (wb.active !== i) { wb.active = i; this.msel = null; this.render(); }
    return true;
  }
  hostSelect(g) {
    if (!g) return;
    const go = () => {
      if (!this._vr) return;
      const rs = [], cs = []; this._vr.forEach((r, i) => { if (r >= g.r1 && r <= (g.r2 == null ? g.r1 : g.r2)) rs.push(i); }); this._vc.forEach((c, j) => { if (c.c >= g.c1 && c.c <= (g.c2 == null ? g.c1 : g.c2)) cs.push(j); });
      if (!rs.length || !cs.length) return;
      this.msel = { si: this.wb.active, a: { ri: rs[0], ci: cs[0] }, b: { ri: rs[rs.length - 1], ci: cs[cs.length - 1] } };
      this.paintSel(); const td = this.body.querySelector(`.m-t td[data-ri="${rs[0]}"][data-ci="${cs[0]}"]`); td && td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    if (this.view !== 'list') { this.view = 'list'; LS.set('m.view', 'list'); this.render(); }
    if (this._rq) requestAnimationFrame(() => requestAnimationFrame(go)); else go();
  }
  // çubuktan hücreye giriş (=formül dahil). Başarılıysa Excel gibi bir alt satıra geçilir, odak tabloya döner
  hostSetCell(r, c, text) {
    const wb = this.wb, si = wb.active; text = text == null ? '' : String(text);
    // `=D2*E2 to F [rows …]`: hedefi metin belirler, etkin hücreye yazılmaz (hücre seçili olmasa da çalışır)
    const plan = text[0] === '=' ? this.ftPlan(si, text) : null;
    if (plan) {
      if (!plan.ok) { U.toast(plan.error, 'warn'); return false; }
      const bi = this.barInput(); if (bi && document.activeElement === bi) bi.blur();
      return this.runFormulaTo(si, plan).then(done => { requestAnimationFrame(() => this.syncBar()); return done ? { ok: true } : false; });
    }
    let ok;
    if (text === '') { const cl = wb.cell(si, r, c); if (cl && (cl.v != null || cl.f != null)) { wb.begin(); wb.patchCell(si, r, c, { v: null, f: null }); wb.end(); } ok = true; }
    else ok = this.commitInput(si, r, c, text);
    if (ok) {
      const inp = this.barInput(); if (inp && document.activeElement === inp) inp.blur();
      const m = this.msel;
      if (m && !m.all && this._vr && this.view === 'list') { const ri = Math.min(this._vr.length - 1, m.a.ri + 1); this.msel = { si, a: { ri, ci: m.a.ci }, b: { ri, ci: m.a.ci } }; }
      requestAnimationFrame(() => requestAnimationFrame(() => this.syncBar()));
      if (text.startsWith('=')) this.afterFormula(si, r, c, text);
    }
    return ok;
  }
  barInput() { const b = this.bar; if (!b) return null; if (b.input && b.input.nodeType) return b.input; return b.querySelector && (b.querySelector('.xp-cb-in, input.xp-input, textarea, input:not([type]), input[type="text"]')); }
  insertBarText(text) {
    const b = this.bar; if (b && typeof b.setText === 'function') { b.setText(text); return; }
    const inp = this.barInput(); if (!inp) return;
    inp.value = text; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); const k = text.indexOf('()'); const p = k >= 0 ? k + 1 : text.length; try { inp.setSelectionRange(p, p); } catch (e) { }
  }
  syncBar() {
    const b = this.bar; if (!b) return;
    const fn = b.sync || b.refresh || b.update; if (typeof fn === 'function') { try { fn.call(b); } catch (e) { console.warn(e); } }
  }
  // formüllü hücreyi çubukta düzenle: odak çubuğa geçer (yazmaya başlanan harf çubuğa gider)
  focusBar(startText) {
    const inp = this.barInput(); if (!inp) return false;
    this.syncBar();
    // önce odak (çubuk "eski metin"i odakta alır), sonra yazılan harf: yoksa tek harf + Enter "değişmedi" sayılıyordu
    inp.focus();
    if (startText != null) { inp.value = startText; inp.dispatchEvent(new Event('input', { bubbles: true })); }
    const n = inp.value.length; try { inp.setSelectionRange(n, n); } catch (e) { }
    return true;
  }
  mountPanel() {
    const XP = G.XP; if (!XP) return;
    try { if (XP.commandBar) { this.bar = XP.commandBar(this.host, { placeholder: 'Formül (=TOPLA(D2:D15)) ya da komut (new Sonuç() wot A)…' }); if (this.bar && this.bar.nodeType) this.cmd.append(this.bar); } } catch (e) { console.error(e); }
    // çubukta Ctrl+Enter: çoklu seçimde girdi seçili bütün hücrelere (çubuğun kendi Enter'ından önce yakalanır)
    this.cmd.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.isComposing) return;
      const inp = this.barInput(); if (!inp || e.target !== inp || this.view !== 'list' || U.topDialog() || this.selCells().length < 2) return;
      const t = inp.value; const k = XP.classify ? XP.classify(t, this.wb) : (t[0] === '=' ? 'formula' : 'value');
      if (k === 'command' || k === 'def' || (t[0] === '=' && this.ftPlan(this.wb.active, t))) return;
      e.preventDefault(); e.stopImmediatePropagation();
      try { this.bar.bar && this.bar.bar.close && this.bar.bar.close(); } catch (er) { }
      inp.blur();
      const a = this.hostActive(); this.fillSelection(this.wb.active, a.r, a.c, t).then(() => requestAnimationFrame(() => this.syncBar()));
    }, true);
    try { if (XP.mount) this.panel = XP.mount(this.host); } catch (e) { console.error(e); }
    // panodan yapıştırılan / sayfaya bırakılan görsel (asistan sekmesi açık değilken): etkin / bırakılan hücreye, önce gösterilerek
    XP.imageSink = { paste: files => XP.addImages(this.host, files, this.hostActive(), { offerAi: true }), drop: (files, e) => XP.addImages(this.host, files, this.dropCell(e), { offerAi: true }) };
  }
  panelOpen() { return !!(this.panel && this.panel.isOpen && this.panel.isOpen()); }
  togglePanel(tab) { if (!this.panel) { U.toast('Panel yüklenemedi'); return; } this.panel.toggle(tab); this.render(); }
  panelMenu(anchor) {
    if (!this.panel) { U.toast('Panel yüklenemedi'); return; }
    const tabs = (G.XP && G.XP.tabs) || [];
    const items = [{ head: 'Sağ panel' }, ...tabs.map(t => ({ text: t.title || t.label || t.id, icon: t.icon && U.icon && /^[a-zA-Z]+$/.test(t.icon) ? t.icon : 'rules', onClick: () => { this.panel.open(t.id); this.render(); } }))];
    if (this.panelOpen()) items.push({ sep: 1 }, { text: 'Paneli kapat', icon: 'x', onClick: () => { this.panel.close(); this.render(); } });
    U.menu(anchor, items);
  }
  // XP.selectionMenu öğeleri (alt menüler dahil) U.menu biçimine
  menuItems(list, sub) {
    return (list || []).map(it => {
      if (!it || it.sep || it.head) return it;
      const kids = it.items || it.children || it.sub;
      if (Array.isArray(kids)) return Object.assign({}, it, { text: /▸$/.test(it.text) ? it.text : it.text + ' ▸', onClick: () => sub(this.menuItems(kids, sub)) });
      return it;
    }).filter(Boolean);
  }
  // "Seçilenlerden Formül Oluştur ▸" (XP.selectionMenu: klasik formüller + def + new); alt menü aynı yerde açılır
  formulaFromSelItems(sub) {
    const XP = G.XP; if (!XP || !XP.selectionMenu) return [];
    let items = []; try { items = XP.selectionMenu(this.host) || []; } catch (e) { console.error(e); return []; }
    return this.menuItems(items, sub);
  }
  // ---------- her yeni eklemede klasik görünümlü ön izleme ----------
  // run(): this.wb üzerinde çalışan eşzamanlı işlem. Önce kitabın kopyasında çalışır, klasik ızgara gösterilir,
  // "Onayla" ile gerçek kitapta tek geri-al adımı olarak yinelenir. Vazgeç: hiçbir şey yazılmaz (false döner).
  async previewed(title, run) {
    const XP = G.XP;
    if (!XP || typeof XP.withPreview !== 'function') return this.runOn(this.wb, run);
    let res; try { res = await XP.withPreview(this.host, title, wb => this.runOn(wb, run)); } catch (e) { console.error(e); U.alert('İşlem yapılamadı: ' + (e.message || e), 'Hata'); return false; }
    return res == null || res === false ? false : res;
  }
  runOn(wb, run) {
    const real = this.wb, copy = wb !== real, t = U.toast, a = U.alert;
    if (copy) { this.wb = wb; U.toast = () => { }; U.alert = () => Promise.resolve(); }
    try { wb.begin(); try { const r = run(); return r == null ? true : r; } finally { wb.end(); } }
    finally { if (copy) { this.wb = real; U.toast = t; U.alert = a; } }
  }
  // açılacak / yüklenecek kitabın klasik ön izlemesi: her sayfa bir sekme (hepsi "yeni")
  async confirmWorkbook(wb, title) {
    const XP = G.XP; if (!XP || !XP.confirmPreview) return true;
    const empty = new M.Workbook(); empty.sheets = [];
    const n = wb.sheets.length;
    try { return !!(await XP.confirmPreview({ title, before: empty, after: wb, note: n + ' sayfa: ' + wb.sheets.map(s => s.name).join(', ') + '. Onaylayınca ayrı bir çalışma olarak açılır; açık çalışmanız silinmez (Menü → Son çalışmalar).' })); }
    catch (e) { console.error(e); return true; }
  }
  // yazıldıktan sonra haber verilen akış (Hazır Hesap çoklu sonucu): son adımın öncesi/sonrası gösterilir, onaylanmazsa geri alınır
  async confirmAfter(title) {
    const XP = G.XP; if (!XP || !XP.confirmPreview) return true;
    const w = this.wb; if (!w.undoS.length) return true;
    w.undo(); const before = M.Workbook.fromJSON(w.toJSON()); before.active = w.active; w.redo();
    const after = M.Workbook.fromJSON(w.toJSON()); after.active = w.active;
    const ok = !!(await XP.confirmPreview({ title, before, after, note: 'Vazgeç derseniz eklenenler geri alınır.' }));
    if (!ok && this.wb === w) { w.undo(); w.redoS.pop(); this.render(); U.toast('Vazgeçildi; eklenenler geri alındı'); }
    return ok;
  }

  // ---------- Kartlar ----------
  viewCards(T) {
    const wb = this.wb, si = T.si; const rows = this.rowsOf(T);
    const titleCol = T.cols.find(c => c.kind === 'text' && !c.computed) || T.cols[0];
    const grid = h('div', { class: 'm-cards' });
    const lim = this.shownFor(si, rows.length, 60);
    for (const r of rows.slice(0, lim)) {
      const card = h('button', { class: 'm-rcard', onclick: () => this.rowForm(T, r) }, h('div', { class: 'm-rcard-t', text: wb.display(si, r, titleCol.c) || '(adsız)' }));
      const dl = h('dl');
      for (const col of T.cols) { if (col === titleCol) continue; const dd = h('dd', { class: (col.computed ? 'm-fx ' : '') + (X.isErr(wb.value(si, r, col.c)) ? 'err' : '') }); const pill = h('span', { class: 'm-pill', text: wb.display(si, r, col.c) || '—' }); this.paintCell(pill, si, r, col.c, wb.cfStyle(si, r, col.c)); dd.append(pill); dl.append(h('dt', null, this.badge(col), h('span', { text: col.name })), dd); }
      card.append(dl); grid.append(card);
    }
    if (lim < rows.length) grid.append(h('button', { class: 'm-rcard add', onclick: () => { this._shown = { si, n: lim + 120 }; this.render(); } }, h('span', { html: icon('down') }), h('span', { text: 'Daha fazla göster (' + (rows.length - lim) + ' kayıt kaldı)' })));
    this._shown = { si, n: lim };
    grid.append(h('button', { class: 'm-rcard add', onclick: () => this.rowForm(T, null) }, h('span', { html: icon('plus') }), h('span', { text: 'Yeni kayıt' })));
    return grid;
  }

  // ---------- kayıt formu (ekle / düzenle) ----------
  rowForm(T, r) {
    const wb = this.wb, si = T.si; const isNew = r == null;
    const body = h('div', { class: 'form m-form' }); const ins = [];
    for (const col of T.cols) {
      const row = h('div', { class: 'frow' }, h('label', { class: 'lbl' }, this.badge(col), h('span', { text: ' ' + col.name })));
      if (col.computed) { row.append(h('div', { class: 'm-ro', text: isNew ? 'Kaydedince hesaplanır' : wb.display(si, r, col.c) || '—' })); body.append(row); continue; }
      const inp = h('input', { class: 'inp', value: isNew ? '' : wb.editText(si, r, col.c), placeholder: col.kind === 'date' ? 'Ör: 30.10.2026' : col.kind === 'money' ? 'Ör: 1250' : col.kind === 'pct' ? 'Ör: %18' : '', inputmode: col.kind === 'text' || col.kind === 'date' ? 'text' : 'decimal' });
      U.formulaAutocomplete(inp, wb, () => ({ si, r: isNew ? T.r2 + 1 : r, c: col.c }));
      row.append(inp);
      const list = this.choices(T, col);
      if (list.length && list.length <= 30) { const ch = h('div', { class: 'vchips' }, ...list.map(v => h('button', { class: 'chip sm', type: 'button', text: v, onclick: () => { inp.value = v; U.$$('.chip', ch).forEach(x => x.classList.toggle('on', x.textContent === v)); } }))); row.append(ch); }
      ins.push({ col, inp }); body.append(row);
    }
    let rowTone;
    const toneRow = h('div', { class: 'm-tones' }, h('button', { class: 'm-tone none', type: 'button', title: 'Renk yok', text: '✕', onclick: e => pickTone(e.currentTarget, null) }), ...TONES.map(t => h('button', { class: 'm-tone', type: 'button', title: t[0], style: { background: t[1], borderColor: t[2] }, onclick: e => pickTone(e.currentTarget, t) })));
    const pickTone = (b, t) => { rowTone = t || 0; U.$$('.m-tone', toneRow).forEach(x => x.classList.toggle('on', x === b)); };
    body.append(h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Kaydın rengi (isteğe bağlı)' }), toneRow));
    const btns = [];
    if (!isNew) btns.push({ text: 'Sil', kind: 'danger', onClick: async () => { if (await U.confirm('Bu kayıt silinsin mi?', 'Kaydı sil', 'Sil')) { wb.shift(si, 'r', r, -1); d.close(); } return false; } });
    btns.push({ text: 'Vazgeç', value: null }, { text: isNew ? 'Ekle' : 'Kaydet', kind: 'primary', onClick: async () => {
      const vals = ins.map(({ col, inp }) => [col, inp.value]); const tone = rowTone;
      let added = null;
      const apply = () => {
        const w = this.wb; const rr = isNew ? this.insertRow(this.table(si)) : r; added = rr;
        for (const [col, v] of vals) { const old = w.editText(si, rr, col.c); if (v !== old) this.commitInput(si, rr, col.c, v); }
        if (tone !== undefined) for (const col of T.cols) w.setStyle(si, rr, col.c, tone ? { bg: tone[1], fc: tone[2] } : { bg: null, fc: null });
        return true;
      };
      // yeni kayıt = ekleme: önce klasik ön izleme; düzenleme doğrudan
      if (isNew) { if (!await this.previewed('Yeni kayıt eklensin mi?', apply)) return false; }
      else this.runOn(this.wb, apply);
      // süzgeç / arama açıkken eklenen ya da değiştirilen kayıt ona uymuyorsa listede görünmez: söyle (kayıt kaybolmuş sanılmasın)
      // süzgeç / arama açıkken kayıt ona uymuyorsa "Yeniden uygula"ya kadar listede görünür tutulur (Excel gibi): söyle
      const vsx = this.vs[si], Tn = this.table(si);
      const off = added != null && vsx && ((vsx.filters || []).length || (vsx.q || '').trim()) && (this.rowsOf(Tn), !this.rowPass(Tn, added));
      U.toast((isNew ? '✓ Kayıt eklendi' : '✓ Kaydedildi') + (off ? ': süzgece uymuyor, “Yeniden uygula”ya basana kadar listede görünür' : '')); return true;
    }, value: 1 });
    const d = U.dialog({ title: icon(isNew ? 'plus' : 'file') + (isNew ? ' Yeni kayıt' : ' Kayıt'), body, buttons: btns });
    // alanda Enter = Ekle / Kaydet (öneri listesi açıksa Enter'ı o alır)
    ins.forEach(({ inp }) => inp.addEventListener('keydown', e => { if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); e.stopPropagation(); setTimeout(() => { const b = d.foot && d.foot.querySelector('.btn.primary'); b && b.click(); }, 0); }));
    setTimeout(() => { const f = ins[0] && ins[0].inp; if (f && !isMobile()) f.focus(); }, 60);
  }
  // tablonun sonuna (Toplam satırının üstüne) boş satır ekler; hesaplanan sütunların formülünü üstteki satırdan kopyalar
  insertRow(T, k = 1) {
    const wb = this.wb, si = T.si; const at = T.r2 + 1; const last = T.r2 >= T.r0 ? T.r2 : null;
    wb.begin();
    if (T.totals.length) {
      wb.shift(si, 'r', at, k);
      // Toplam formüllerinin alanını yeni satırları kapsayacak şekilde genişlet
      for (const tr of T.totals) { const rr = tr + k; const d = wb.dims(si); for (let c = 0; c < d.cols; c++) { const cl = wb.cell(si, rr, c); if (cl && cl.f) { const nf = cl.f.replace(/(:\$?[A-Z]+\$?)(\d+)/g, (m, a, n) => +n === at ? a + (at + k) : m); if (nf !== cl.f) wb.patchCell(si, rr, c, { f: nf, v: null }); } } }
    }
    if (last != null) for (let i = 0; i < k; i++) for (const col of T.cols) {
      const src = wb.cell(si, last, col.c);
      if (src && src.f != null && col.computed) wb.patchCell(si, at + i, col.c, { f: X.shiftFormula(src.f, at + i - last, 0), v: null });
      if (src && src.s) wb.setStyle(si, at + i, col.c, Object.assign({}, src.s));
    }
    wb.end(); return at;
  }

  // araç çubuğundan: önce hangi sütun
  pickFillCol(T) {
    const cols = T.cols.filter(c => !c.computed); if (!cols.length) { U.toast('Önce bir sütun ekleyin'); this.addColumn(T); return; }
    if (cols.length === 1) return this.fillDialog(T, cols[0]);
    const btn = $('.m-actions .m-fillbtn') || this.tools;
    U.menu(btn, [{ head: 'Hangi sütun doldurulsun?' }, ...cols.map(c => ({ text: c.name, icon: c.kind === 'date' ? 'calendar' : 'hash', onClick: () => this.fillDialog(T, c) }))]);
  }
  // ---------- doldur: sıra numarası, tarih sırası, rastgele sayı / tarih / listeden ----------
  // rows verilirse (seçim) yalnız o hücrelere yazılır; verilmezse ilk kayıttan başlar, gerekirse yeni kayıt eklenir
  fillDialog(T, col, rows) {
    const wb = this.wb, si = T.si; col = col || T.cols.find(c => !c.computed);
    if (!col) { U.toast('Önce bir sütun ekleyin'); return; }
    if (col.computed) { U.toast('“' + col.name + '” hesaplanan bir sütun; içine yazılmaz'); return; }
    const MAX = 50000, nRec = Math.max(0, T.r2 - T.r0 + 1), fixed = rows && rows.length > 1 ? rows : null;
    const fmtD = v => X.formatValue(v, 'dd.mm.yyyy');
    const today = (() => { const d = new Date(); return Math.round(X.dateToSerial(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())))); })();
    const pd = t => { const d = X.parseDateLoose(String(t || '').trim()); return d ? Math.floor(d.v) : null; };
    const pn = t => X.parseNumLoose(String(t || '').trim());
    let mode = col.kind === 'date' ? 'date' : 'seq';
    const inp = (v, ph, im) => h('input', { class: 'inp', value: v, placeholder: ph || '', inputmode: im || 'decimal' });
    const defN = String(fixed ? fixed.length : nRec || 10);
    const F = {
      a: inp('1', 'Ör: 1'), b: inp(defN, 'Ör: 100'), step: inp('1', '1'),
      da: inp(fmtD(today), 'Ör: 01.11.2026', 'text'), db: inp('', 'Boş bırakılabilir', 'text'), dn: inp('1', '1'),
      unit: h('select', { class: 'inp' }, ...[['d', 'gün'], ['w', 'hafta'], ['m', 'ay'], ['y', 'yıl']].map(([v, t]) => h('option', { value: v, text: t }))),
      min: inp('1', 'Ör: 1'), max: inp('100', 'Ör: 100'), dec: inp('0', '0'),
      ra: inp(fmtD(today - 365), 'Ör: 01.01.2026', 'text'), rb: inp(fmtD(today), 'Ör: 31.12.2026', 'text'),
      list: h('textarea', { class: 'inp', rows: 3, placeholder: 'Virgülle ya da alt alta yazın. Ör: Ankara, İzmir, İstanbul' }),
      n: inp(defN, 'Ör: 50')
    };
    if (col.kind === 'text') F.list.value = this.distinct(T, col).slice(0, 30).join(', ');
    const chk = t => { const c = h('input', { type: 'checkbox' }); return { c, el: h('label', { class: 'chk' }, c, h('span', { text: t })) }; };
    const sortC = chk('Küçükten büyüğe sırala'), uniqC = chk('Aynı değer iki kez çıkmasın'), workC = chk('Hafta sonlarını atla (yalnız iş günleri)');
    const row = (t, el) => h('div', { class: 'frow' }, h('label', { class: 'lbl', text: t }), el);
    const pair = (...els) => h('div', { class: 'm-fillpair' }, ...els.filter(Boolean));
    const body = h('div', { class: 'form m-fill' }); const hint = h('p', { class: 'hint m-fillhint' });
    const MODES = [['seq', '1, 2, 3… sıra'], ['date', 'Tarih sırası'], ['rnd', 'Rastgele sayı'], ['rdate', 'Rastgele tarih'], ['pick', 'Listeden rastgele']];
    const addUnit = (s, k, u) => {
      if (u === 'd') return s + k; if (u === 'w') return s + 7 * k;
      const d = X.serialToDate(s); const y = d.getUTCFullYear(), m = u === 'm' ? d.getUTCMonth() + k : d.getUTCMonth() + 12 * k, dd = d.getUTCDate();
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return Math.round(X.dateToSerial(new Date(Date.UTC(y, m, Math.min(dd, last)))));
    };
    const weekend = s => { const w = X.serialToDate(s).getUTCDay(); return w === 0 || w === 6; };
    // değerleri üret; sorun varsa açıklama metni döndür
    const make = () => {
      const want = fixed ? fixed.length : null; const cnt = () => { const n = Math.floor(pn(F.n.value)); return n > 0 ? n : null; };
      if (mode === 'seq') {
        const a = pn(F.a.value); let st = pn(F.step.value) || 1; if (a == null) return 'Başlangıç sayısını yazın';
        let n = want; if (!n) { const b = pn(F.b.value); if (b == null) return 'Bitiş sayısını yazın'; if (b < a && st > 0) st = -st; n = Math.floor((b - a) / st + 1e-9) + 1; }
        if (!(n > 0)) return 'Bu artışla bitiş sayısına ulaşılamıyor'; if (n > MAX) return 'En fazla ' + MAX + ' değer';
        const dp = Math.max(...[a, st].map(x => (String(x).split('.')[1] || '').length));
        return { vals: Array.from({ length: n }, (_, i) => +(a + i * st).toFixed(dp)) };
      }
      if (mode === 'date') {
        const a = pd(F.da.value); if (a == null) return 'Başlangıç tarihini yazın (Ör: 01.11.2026)';
        const k = Math.max(1, Math.floor(pn(F.dn.value) || 1)), u = F.unit.value, work = workC.c.checked;
        const b = !fixed && F.db.value.trim() ? pd(F.db.value) : null; if (!fixed && F.db.value.trim() && b == null) return 'Bitiş tarihi okunamadı';
        const n = want || (b == null ? cnt() : null); if (b == null && !n) return 'Bitiş tarihini ya da kaç tane olacağını yazın';
        if (b != null && b < a) return 'Bitiş tarihi başlangıçtan önce';
        const vals = [];
        for (let i = 0; vals.length < (n || Infinity); i++) {
          const s = addUnit(a, i * k, u); if (b != null && s > b) break;
          if (!(work && weekend(s))) vals.push(s);
          if (vals.length > MAX || i > MAX * 3) return 'En fazla ' + MAX + ' değer';
        }
        return vals.length ? { vals, date: 1 } : 'Bu aralıkta tarih yok';
      }
      const n = want || cnt(); if (!n) return 'Kaç tane olacağını yazın'; if (n > MAX) return 'En fazla ' + MAX + ' değer';
      const uniq = uniqC.c.checked; let vals = [];
      if (mode === 'rnd' || mode === 'rdate') {
        const date = mode === 'rdate'; let lo = date ? pd(F.ra.value) : pn(F.min.value), hi = date ? pd(F.rb.value) : pn(F.max.value);
        if (lo == null || hi == null) return date ? 'İki tarihi de yazın' : 'En küçük ve en büyük sayıyı yazın'; if (hi < lo) [lo, hi] = [hi, lo];
        const dec = date ? 0 : Math.max(0, Math.min(6, Math.floor(pn(F.dec.value) || 0))); const f = 10 ** dec;
        const span = Math.floor((hi - lo) * f + 1e-9) + 1; if (uniq && span < n) return 'Bu aralıkta yalnız ' + span + ' farklı değer var';
        const one = x => +(lo + x / f).toFixed(dec);
        if (uniq) { const seen = new Set(); while (vals.length < n) { const x = Math.floor(Math.random() * span); if (!seen.has(x)) { seen.add(x); vals.push(one(x)); } } }
        else vals = Array.from({ length: n }, () => one(Math.floor(Math.random() * span)));
        if (sortC.c.checked) vals.sort((x, y) => x - y);
        return { vals, date };
      }
      const items = F.list.value.split(/[,;\n]/).map(x => x.trim()).filter(Boolean); if (!items.length) return 'Seçilecek değerleri yazın';
      if (uniq && items.length < n) return 'Listede yalnız ' + items.length + ' değer var';
      const pool = items.slice(); for (let i = 0; i < n; i++) { const j = Math.floor(Math.random() * pool.length); vals.push(uniq ? pool.splice(j, 1)[0] : pool[j]); }
      if (sortC.c.checked) vals.sort((x, y) => String(x).localeCompare(String(y), 'tr'));
      return { vals };
    };
    const preview = () => {
      const r = make(); hint.classList.toggle('warn', typeof r === 'string'); if (typeof r === 'string') { hint.textContent = r; return; }
      const v = r.vals; const show = x => r.date ? fmtD(x) : typeof x === 'number' ? X.formatValue(x, '0.######') : x;
      const add = fixed ? 0 : Math.max(0, v.length - nRec);
      hint.textContent = v.length + ' değer: ' + (v.length > 6 ? v.slice(0, 4).map(show).join(', ') + ' … ' + show(v[v.length - 1]) : v.map(show).join(', ')) + (add ? ' · ' + add + ' yeni kayıt eklenecek' : '');
    };
    const draw = () => {
      body.innerHTML = '';
      body.append(h('div', { class: 'segs m-modes' }, ...MODES.map(([k, t]) => h('button', { class: 'seg' + (mode === k ? ' on' : ''), type: 'button', text: t, onclick: () => { mode = k; draw(); } }))));
      body.append(h('p', { class: 'hint', text: 'Sütun: ' + col.name + (fixed ? ' · seçili ' + fixed.length + ' hücreye yazılır' : ' · ilk kayıttan başlayıp aşağı doğru') }));
      if (mode === 'seq') body.append(pair(row('Başlangıç', F.a), fixed ? null : row('Bitiş (kaça kadar)', F.b), row('Artış', F.step)));
      if (mode === 'date') body.append(pair(row('Başlangıç tarihi', F.da), fixed ? null : row('Bitiş tarihi', F.db)), pair(row('Her', F.dn), row('Aralık', F.unit), fixed ? null : row('Bitiş yoksa kaç tane', F.n)), workC.el);
      if (mode === 'rnd') body.append(pair(row('En küçük', F.min), row('En büyük', F.max), row('Ondalık basamak', F.dec)));
      if (mode === 'rdate') body.append(pair(row('Şu tarihten', F.ra), row('Şu tarihe', F.rb)));
      if (mode === 'pick') body.append(row('Değerler', F.list));
      if (mode !== 'seq' && mode !== 'date') body.append(fixed ? null : row('Kaç tane', F.n), sortC.el, uniqC.el);
      body.append(hint); preview();
    };
    body.addEventListener('input', preview); body.addEventListener('change', preview);
    draw();
    U.dialog({ title: icon('fillDown') + ' Doldur', body, buttons: [{ text: 'Vazgeç', value: null }, { text: 'Doldur', kind: 'primary', onClick: async () => {
      const r = make(); if (typeof r === 'string') { U.toast(r); return false; }
      const v = r.vals; let n = 0;
      // değerler bir kez üretilir (rastgele olanlar dahil): ön izlemede görülen, onaylanınca yazılanla aynı
      const apply = () => {
        const w = this.wb; let target = fixed;
        if (!target) {
          const add = v.length - nRec; const at = nRec ? T.r0 : T.r2 + 1;
          if (add > 0) this.insertRow(this.table(si), add);
          target = Array.from({ length: v.length }, (_, i) => at + i);
        }
        const dateNf = X.isDateFormat(col.nf || '');
        target.forEach((rr, i) => { if (i >= v.length) return; w.patchCell(si, rr, col.c, { v: v[i], f: null }); if (r.date && !dateNf) w.setStyle(si, rr, col.c, { nf: 'dd.mm.yyyy' }); });
        n = Math.min(v.length, target.length); return true;
      };
      if (!await this.previewed('Doldur: “' + col.name + '” sütununa ' + v.length + ' değer', apply)) return false;
      U.toast('✓ ' + n + ' hücre dolduruldu (Geri al ile geri alınır)'); return true;
    }, value: 1 }] });
  }

  // ---------- sütunlar ----------
  colMenu(anchor, T, col) {
    const vs = this.vsCur; const wb = this.wb, si = T.si;
    const items = [
      { head: col.name },
      { text: 'Küçükten büyüğe sırala', icon: 'sortA', onClick: () => { vs.sort = { c: col.c, dir: 1 }; this.render(); } },
      { text: 'Büyükten küçüğe sırala', icon: 'sortD', onClick: () => { vs.sort = { c: col.c, dir: -1 }; this.render(); } },
      { text: 'Bu sütunu süz (değer seç, ara)…', icon: 'filter', onClick: () => { if (this.view === 'list') { if (!this.fOn()) this.vsCur.fmode = true; this.renderNow(); this.openColFilterC(col.c); } else this.filterDialog(T, col); } },
      { text: 'Koşulla süz…', icon: 'filter', onClick: () => this.filterDialog(T, col) },
      ...(col.computed ? [] : [{ text: 'Doldur (sıra no, tarih, rastgele)…', icon: 'fillDown', onClick: () => this.fillDialog(T, col) }]),
      ...(() => { const s = this.colFormulaSrc(T, col); return s ? [{ text: 'Formülü bütün sütuna uygula', icon: 'fillDown', title: X.addr(s.r, col.c) + ': =' + X.toDisplay(s.f), onClick: () => this.applyColumnFormula(si, s.r, col.c, s.f) }] : []; })(),
      { sep: 1 },
      { text: 'Genişliği içeriğe sığdır', icon: 'fit', title: 'Başlığın sağ kenarına çift tık da aynısını yapar', onClick: () => { const ci = T.cols.indexOf(col); this.fitColumns(T, this.colInSel(ci) ? this.selColCis() : [ci]); } },
      { text: 'Bütün sütunları sığdır', icon: 'fit', onClick: () => this.fitAllColumns(T) },
      ...(wb.sheets[si].mW && Object.keys(wb.sheets[si].mW).length ? [{ text: 'Genişlikleri otomatiğe döndür', icon: 'undo', onClick: () => { const sh = wb.sheets[si]; this.setColWidth(si, Object.keys(sh.mW).map(Number), () => 0, '✓ Sütun genişlikleri otomatik'); } }] : []),
      { sep: 1 },
      { text: 'Bu sütunla hesapla…', icon: 'wand', onClick: () => { this.focusCol(T, col.c); this.wiz.openRecipes(); } },
      { text: 'Renk ver…', icon: 'fill', onClick: () => this.colorDialog(T, col) },
      { text: 'Bu sütuna göre özet', icon: 'sigma', onClick: () => { this.vsCur.sumG = col.c; this.view = 'summary'; this.render(); } },
      { sep: 1 },
      { text: 'Adını değiştir', icon: 'tag', disabled: T.hr < 0, onClick: async () => { const v = await U.prompt('Sütun adı', col.name); if (v && v.trim()) { wb.begin(); wb.patchCell(si, T.hr, col.c, { v: v.trim(), f: null }); wb.end(); } } },
      ...(col.computed ? [{ text: 'Formülü açıkla', icon: 'calc', onClick: () => { const cl = wb.cell(si, T.r0, col.c); if (cl && cl.f) this.explainFormula(si, T.r0, col.c); else U.alert('Bu sütun başka bir hesabın sonucunu gösteriyor.', col.name); } }] : []),
      { text: 'Türü: ' + KINDS.find(k => k[0] === col.kind)[1] + ' ▸', icon: 'hash', onClick: () => setTimeout(() => this.kindMenu(anchor, T, col), 10) },
      { text: 'Sütunu sil', icon: 'trash', danger: 1, onClick: async () => { if (await U.confirm('“' + col.name + '” sütunu ve içindeki bütün değerler silinsin mi?', 'Sütunu sil', 'Sil')) wb.shift(si, 'c', col.c, -1); } },
      { sep: 1 },
      ...this.formulaFromSelItems(items2 => setTimeout(() => U.menu(anchor, items2), 10)),
      ...this.sheetClipItems(si)
    ];
    U.menu(anchor, items);
  }
  colorDialog(T, col) {
    const wb = this.wb, si = T.si, sh = wb.sheets[si];
    col = col || T.cols.find(c => c.kind !== 'text') || T.cols[0]; if (!col) return;
    const body = h('div', { class: 'form m-colors' });
    const rangeOf = c => ({ r1: T.r0, c1: c.c, r2: Math.max(T.r2, T.r0) + 500, c2: c.c });
    const rulesOf = c => sh.cf.filter(x => x.range.c1 === c.c && x.range.c2 === c.c);
    const tones = (cur, fn) => h('div', { class: 'm-tones' }, ...TONES.map(t => h('button', { class: 'm-tone' + (cur && cur.bg === t[1] ? ' on' : ''), type: 'button', title: t[0], style: { background: t[1], borderColor: t[2] }, onclick: () => fn(t) })));
    const addRule = rule => { wb.begin(); wb.snapSheet(si); sh.cf.push(rule); sh._cfCache = null; wb.end(); draw(); };
    const describe = x => {
      const v = x.a == null ? '' : typeof x.a === 'number' ? X.formatValue(x.a, col.nf || null) : '“' + x.a + '”';
      const op = (CF_OPS.find(o => o[0] === x.type) || [0, ''])[1];
      if (x.type === 'scale') return 'Renk ölçeği (küçük kırmızı → büyük yeşil)'; if (x.type === 'bar') return 'Veri çubuğu'; if (x.type === 'icons') return 'Ok simgeleri'; if (x.type === 'formula') return '=' + X.toDisplay(x.formula);
      if (x.type === 'between') return X.formatValue(x.a, col.nf || null) + ' ile ' + X.formatValue(x.b, col.nf || null) + ' arasındaysa';
      if (x.type === 'eq') return v + ' ise'; if (x.type === 'top' || x.type === 'bottom') return op.replace('N', x.a);
      return (v ? v + ' ' : '') + op;
    };
    let mode = col.kind === 'text' ? 'values' : 'cond';
    const draw = () => {
      body.innerHTML = '';
      const cs = h('select', { class: 'inp' }, ...T.cols.map(c => h('option', { value: c.c, text: c.name }))); cs.value = col.c;
      cs.onchange = () => { col = T.cols.find(c => c.c === +cs.value); mode = col.kind === 'text' ? 'values' : 'cond'; draw(); };
      body.append(h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Hangi sütun?' }), cs));
      const modes = [['values', 'Değere göre'], ['cond', 'Koşula göre'], ...(col.kind !== 'text' ? [['scale', 'Ölçek / çubuk']] : []), ['fill', 'Tümünü boya']];
      body.append(h('div', { class: 'segs m-modes' }, ...modes.map(([k, t]) => h('button', { class: 'seg' + (mode === k ? ' on' : ''), type: 'button', text: t, onclick: () => { mode = k; draw(); } }))));
      const box = h('div', { class: 'm-cbox' }); body.append(box);
      if (mode === 'values') {
        box.append(h('p', { class: 'hint', text: 'Her değere bir renk seçin. Ör: “Geçti” yeşil, “Kaldı” kırmızı.' }));
        const vals = new Map(); for (let r = T.r0; r <= T.r2; r++) { const v = wb.value(si, r, col.c); if (v == null || v === '' || X.isErr(v)) continue; const k = lc(typeof v === 'number' ? X.fmtGeneral(v) : v); if (!vals.has(k)) vals.set(k, { v, d: wb.display(si, r, col.c) }); }
        if (!vals.size) box.append(h('p', { class: 'hint', text: 'Bu sütunda henüz değer yok.' }));
        [...vals.values()].slice(0, 30).forEach(({ v, d }) => {
          const cur = rulesOf(col).find(x => x.type === 'eq' && lc(typeof x.a === 'number' ? X.fmtGeneral(x.a) : x.a) === lc(typeof v === 'number' ? X.fmtGeneral(v) : v));
          const pill = h('span', { class: 'm-pill', text: d }); if (cur) { pill.style.background = cur.style.bg; pill.style.color = cur.style.fc; }
          box.append(h('div', { class: 'm-vrow' }, pill, tones(cur && cur.style, t => { wb.begin(); wb.snapSheet(si); if (cur) sh.cf.splice(sh.cf.indexOf(cur), 1); sh.cf.push({ type: 'eq', a: v, range: rangeOf(col), style: { bg: t[1], fc: t[2] } }); sh._cfCache = null; wb.end(); draw(); }),
            cur ? h('button', { class: 'ic ghost', type: 'button', html: icon('x'), title: 'Rengi kaldır', onclick: () => { wb.begin(); wb.snapSheet(si); sh.cf.splice(sh.cf.indexOf(cur), 1); wb.end(); draw(); } }) : h('span', { class: 'm-vsp' })));
        });
      } else if (mode === 'cond') {
        const op = h('select', { class: 'inp' }, ...CF_OPS.map(([k, t]) => h('option', { value: k, text: t })));
        op.value = col.kind === 'text' ? 'contains' : 'gt';
        const a = h('input', { class: 'inp', placeholder: col.kind === 'text' ? 'Metin' : 'Değer', inputmode: col.kind === 'text' ? 'text' : 'decimal' });
        const b = h('input', { class: 'inp', placeholder: 'İkinci değer', inputmode: 'decimal' });
        const formulaHelp = h('p', { class: 'hint', text: 'Formül DOĞRU olduğunda bu sütun renklendirilir. Başvurular, sütunun ilk veri satırına göre kayar; ör. =$B2="Gecikti".' });
        const sync = () => { const k = op.value; a.style.display = /^(above|below|dup|blank)$/.test(k) ? 'none' : ''; a.placeholder = k === 'formula' ? 'Ör: =$B2="Gecikti" veya =EĞER($B2<10;DOĞRU;YANLIŞ)' : /^(top|bottom)$/.test(k) ? 'Kaç tane? Ör: 3' : col.kind === 'text' ? 'Metin' : 'Değer'; b.style.display = k === 'between' ? '' : 'none'; formulaHelp.style.display = k === 'formula' ? '' : 'none'; };
        op.onchange = sync; sync();
        let tone = TONES[0];
        const tn = tones({ bg: tone[1] }, t => { tone = t; U.$$('.m-tone', tn).forEach(x => x.classList.toggle('on', x.title === t[0])); });
        box.append(h('div', { class: 'm-cond' }, h('span', { class: 'm-cond-l', text: col.name }), a, op, b), formulaHelp, h('label', { class: 'lbl', text: 'Hangi renk?' }), tn,
          h('button', { class: 'btn primary m-addrule', type: 'button', html: icon('plus') + '<span>Kuralı ekle</span>', onclick: () => {
            const k = op.value; const num = t => { const n = X.parseNumLoose(String(t)); if (n != null) return n; const d = X.parseDateLoose(String(t)); return d ? d.v : null; };
            let av = null, bv = null;
            if (k === 'formula') {
              const source = a.value.trim().replace(/^=/, '');
              if (!source) { U.toast('Formül yazın'); a.focus(); return; }
              try { const formula = X.toStore(source); X.parse(formula); addRule({ type: 'formula', formula, range: rangeOf(col), style: { bg: tone[1], fc: tone[2] } }); U.toast('✓ Formül kuralı eklendi'); }
              catch (e) { U.toast('Formülü kontrol edin: ' + e.message, 'warn'); }
              return;
            }
            if (!/^(above|below|dup|blank)$/.test(k)) { if (!a.value.trim()) { U.toast('Bir değer yazın'); a.focus(); return; } av = k === 'contains' || (k === 'eq' && num(a.value) == null) ? a.value.trim() : num(a.value); if (av == null) { U.toast('Sayı yazın'); return; } }
            if (k === 'between') { bv = num(b.value); if (bv == null) { U.toast('İkinci değeri yazın'); return; } }
            addRule({ type: k, a: av, b: bv, range: rangeOf(col), style: { bg: tone[1], fc: tone[2] } }); U.toast('✓ Kural eklendi');
          } }));
        U.formulaAutocomplete(a, wb, () => ({ si, r: T.r0, c: col.c }));
      } else if (mode === 'scale') {
        const opt = (t, d, rule, prev) => h('button', { class: 'm-opt', type: 'button', onclick: () => { addRule(Object.assign({ range: rangeOf(col), style: {} }, rule)); U.toast('✓ Eklendi'); } }, h('span', { class: 'm-opt-ic', style: prev }), h('span', null, h('b', { text: t }), h('small', { text: d })));
        box.append(opt('Renk ölçeği', 'Küçük değerler kırmızı, ortalar sarı, büyükler yeşil', { type: 'scale' }, { background: 'linear-gradient(90deg,#f8696b,#ffeb84,#63be7b)' }),
          opt('Ters renk ölçeği', 'Küçük değerler yeşil, büyükler kırmızı (ör. giderler)', { type: 'scale', c1: '#63be7b', c3: '#f8696b' }, { background: 'linear-gradient(90deg,#63be7b,#ffeb84,#f8696b)' }),
          opt('Mavi ölçek', 'Sayı büyüdükçe mavi koyulaşır (küçükler beyaz)', { type: 'scale', c1: '#ffffff', c2: null, c3: '#5a8ac6' }, { background: 'linear-gradient(90deg,#ffffff,#5a8ac6)' }),
          opt('Yeşil ölçek', 'Sayı büyüdükçe yeşil koyulaşır (küçükler beyaz)', { type: 'scale', c1: '#ffffff', c2: null, c3: '#63be7b' }, { background: 'linear-gradient(90deg,#ffffff,#63be7b)' }),
          opt('Veri çubuğu (mavi)', 'Her hücrede değeri kadar uzayan, sağa doğru solan çubuk', { type: 'bar', color: '#4f8ef7' }, { background: 'linear-gradient(90deg,#4f8ef7 0%,#dbeafe 60%,transparent 60%)' }),
          opt('Veri çubuğu (yeşil)', 'Aynısı yeşil', { type: 'bar', color: '#63c384' }, { background: 'linear-gradient(90deg,#63c384 0%,#dcfce7 60%,transparent 60%)' }),
          opt('Veri çubuğu (turuncu)', 'Aynısı turuncu', { type: 'bar', color: '#ffb628' }, { background: 'linear-gradient(90deg,#ffb628 0%,#ffedd5 60%,transparent 60%)' }),
          opt('Ok simgeleri', 'Büyükler ▲ yeşil, ortalar ●, küçükler ▼ kırmızı', { type: 'icons' }, { background: 'var(--accent-soft)' }));
      } else {
        box.append(h('p', { class: 'hint', text: 'Bu sütundaki bütün değerleri aynı renge boyar.' }));
        const tn = tones(null, t => { wb.begin(); for (let r = T.r0; r <= T.r2; r++) wb.setStyle(si, r, col.c, { bg: t[1], fc: t[2] }); wb.end(); U.toast('✓ Boyandı'); draw(); });
        box.append(tn, h('button', { class: 'btn', type: 'button', html: icon('eraser') + '<span>Boyamayı kaldır</span>', onclick: () => { wb.begin(); for (let r = T.r0; r <= T.r2; r++) wb.setStyle(si, r, col.c, { bg: null, fc: null }); wb.end(); draw(); } }));
      }
      // bu sütunun kuralları
      const rs = rulesOf(col);
      if (rs.length) {
        const ul = h('div', { class: 'm-rules' }, h('div', { class: 'm-sec2', text: 'Bu sütundaki renk kuralları' }));
        rs.forEach(x => { const sw = h('span', { class: 'm-rsw' }); if (x.style && x.style.bg) sw.style.background = x.style.bg; else if (x.type === 'scale') sw.style.background = 'linear-gradient(90deg,' + (x.c1 || '#f8696b') + ',#ffeb84,' + (x.c3 || '#63be7b') + ')'; else if (x.type === 'bar') sw.style.background = '#4f8ef7';
          ul.append(h('div', { class: 'm-rule' }, sw, h('span', { text: describe(x) }), h('button', { class: 'ic ghost', type: 'button', html: icon('trash'), title: 'Kuralı sil', onclick: () => { wb.begin(); wb.snapSheet(si); sh.cf.splice(sh.cf.indexOf(x), 1); sh._cfCache = null; wb.end(); draw(); } }))); });
        body.append(ul);
      }
    };
    draw();
    U.dialog({ title: icon('fill') + ' Renkler', body, wide: true, buttons: [{ text: 'Tamam', kind: 'primary', value: 1 }] });
  }
  // Bul ve getir: bir değer yazınca (Ör: Ankara) seçilen bilgileri getiren arama tablosu (DÜŞEYARA)
  lookupTool(preset) {
    const wb = this.wb;
    let si = preset ? preset.si : wb.active; let S = this.table(si);
    if (!S.cols.length) { const k = wb.sheets.findIndex((_, i) => this.table(i).cols.length); if (k < 0) { U.toast('Önce verisi olan bir tablo gerekir'); return; } si = k; S = this.table(k); }
    let key = (S.cols.find(c => c.kind === 'text' && !c.computed) || S.cols[0]).c;
    let rets = S.cols.filter(c => c.c !== key).map(c => c.c);
    let mode = 'first'; let picks = [];
    if (preset) { key = preset.key; rets = preset.rets && preset.rets.length ? preset.rets : S.cols.filter(c => c.c !== key).map(c => c.c); picks = preset.picks || []; }
    const body = h('div', { class: 'form m-look' });
    const name = h('input', { class: 'inp' });
    const draw = () => {
      body.innerHTML = '';
      const keyCol = S.cols.find(c => c.c === key);
      const sel = h('select', { class: 'inp' }, ...wb.sheets.map((sh, i) => h('option', { value: i, text: sh.name }))); sel.value = si;
      sel.onchange = () => { si = +sel.value; S = this.table(si); key = (S.cols.find(c => c.kind === 'text') || S.cols[0] || {}).c; rets = S.cols.filter(c => c.c !== key).map(c => c.c); picks = []; draw(); };
      const chip = (t, on, fn) => h('button', { class: 'chip sm' + (on ? ' on' : ''), type: 'button', text: t, onclick: fn });
      body.append(
        h('div', { class: 'm-step' }, h('b', { text: '1' }), h('span', { text: 'Hangi tabloda aransın?' })), sel,
        h('div', { class: 'm-step' }, h('b', { text: '2' }), h('span', { text: 'Hangi sütuna yazacağınız değer aransın?' })),
        h('div', { class: 'vchips' }, ...S.cols.map(c => chip(c.name, c.c === key, () => { key = c.c; rets = S.cols.filter(x => x.c !== key).map(x => x.c); picks = []; draw(); }))),
        h('div', { class: 'm-step' }, h('b', { text: '3' }), h('span', { text: 'Hangi bilgiler gelsin?' })),
        h('div', { class: 'vchips' }, ...S.cols.filter(c => c.c !== key).map(c => chip(c.name, rets.includes(c.c), () => { const i = rets.indexOf(c.c); if (i >= 0) rets.splice(i, 1); else rets.push(c.c); rets.sort((a, b) => a - b); draw(); }))),
        h('div', { class: 'm-step' }, h('b', { text: '4' }), h('span', { text: (keyCol ? keyCol.name : 'Değer') + ' birden çok satırda geçiyorsa' })),
        h('div', { class: 'segs m-modes' }, ...[['first', 'İlk bulunanı getir'], ['sum', 'Sayıların toplamını al'], ['count', 'Kaç tane olduğunu say']].map(([k, t]) => h('button', { class: 'seg' + (mode === k ? ' on' : ''), type: 'button', text: t, onclick: () => { mode = k; draw(); } }))),
        h('div', { class: 'm-step' }, h('b', { text: '5' }), h('span', { text: 'Şimdilik neleri arayalım? (sonra istediğinizi yazarsınız)' })));
      const vals = keyCol ? this.distinct(S, keyCol) : [];
      body.append(h('div', { class: 'vchips' }, chip('Hepsi', vals.length && picks.length === vals.length, () => { picks = picks.length === vals.length ? [] : vals.slice(); draw(); }), ...vals.slice(0, 40).map(v => chip(v, picks.includes(v), () => { const i = picks.indexOf(v); if (i >= 0) picks.splice(i, 1); else picks.push(v); draw(); }))));
      // önizleme
      const cols = this.lookCols(S, key, rets, mode);
      const sample = picks[0] || vals[0];
      if (sample != null && cols.length) {
        const tbl = h('table', { class: 'm-t m-prev' }, h('thead', null, h('tr', null, h('th', { text: keyCol.name }), ...cols.map(c => h('th', { text: c.name })))));
        const tb = h('tbody'); (picks.length ? picks : [sample]).slice(0, 4).forEach(v => { const tr = h('tr', null, h('td', { text: v })); cols.forEach(c => { let x; try { const n = X.parseNumLoose(String(v)); x = X.evaluate(X.parse(c.f(n != null ? String(n) : '"' + String(v).replace(/"/g, '""') + '"')), { model: wb, si, r: 0, c: 0 }); } catch (e) { x = '?'; } tr.append(h('td', { text: X.formatValue(X.isRng(x) ? x.get(0, 0) : x, c.nf || null) })); }); tb.append(tr); });
        tbl.append(tb);
        body.append(h('div', { class: 'm-step' }, h('b', { text: '✓' }), h('span', { text: 'Önizleme' })), h('div', { class: 'm-scrollx m-card' }, tbl));
      }
      if (!name.value || name.dataset.auto) { let nm = 'Arama - ' + (keyCol ? keyCol.name : ''), i = 2; const b = nm; while (wb.sheetIndex(nm) >= 0) nm = b + ' ' + i++; name.value = nm; name.dataset.auto = 1; }
      body.append(h('label', { class: 'lbl', text: 'Yeni tablonun adı' }), name);
    };
    name.oninput = () => { delete name.dataset.auto; };
    draw();
    U.dialog({ title: icon('search') + ' Bul ve getir', body, wide: true, buttons: [{ text: 'Vazgeç', value: null }, { text: 'Oluştur', kind: 'primary', onClick: async () => {
      const cols = this.lookCols(S, key, rets, mode); if (!cols.length) { U.toast('Gelecek bilgileri seçin'); return false; }
      const keyCol = S.cols.find(c => c.c === key); let nm = name.value.trim() || 'Arama'; if (wb.sheetIndex(nm) >= 0) { U.toast('Bu adda bir tablo var'); return false; }
      const ok = await this.previewed('Yeni arama tablosu: “' + nm + '”', () => {
      const wb = this.wb;
      wb.begin(); const sh = wb.addSheet(nm); const ti = wb.sheets.indexOf(sh);
      const hs = { b: 1, bg: '#16a34a', fc: '#ffffff', ha: 'center' };
      wb.patchCell(ti, 0, 0, { v: keyCol.name, f: null }); wb.setStyle(ti, 0, 0, hs);
      cols.forEach((c, j) => { wb.patchCell(ti, 0, j + 1, { v: c.name, f: null }); wb.setStyle(ti, 0, j + 1, hs); });
      const n = Math.max(1, picks.length);
      for (let i = 0; i < n; i++) {
        const R = i + 1; if (picks[i] != null) { const pi = IO.parseInput(String(picks[i])); wb.patchCell(ti, R, 0, { v: pi.v, f: null }); }
        cols.forEach((c, j) => { wb.patchCell(ti, R, j + 1, { f: c.f('$A' + (R + 1)), v: null }); if (c.nf) wb.setStyle(ti, R, j + 1, { nf: c.nf }); });
      }
      // aranacak sütunda açılır liste: kaynak tablodaki değerler
      sh.dv.push({ type: 'list', range: { r1: 1, c1: 0, r2: 500, c2: 0 }, src: '=' + X.quoteSheet(wb.sheets[si].name) + '!$' + X.colName(key) + '$' + (S.r0 + 1) + ':$' + X.colName(key) + '$' + (S.r2 + 500), msg: 'Bu değer “' + wb.sheets[si].name + '” tablosunda yok.' });
      sh.colW = { 0: 140 }; cols.forEach((_, j) => sh.colW[j + 1] = 130); sh.freezeR = 1;
      wb.active = ti; wb.end(); return true;
      });
      if (!ok) return false;
      this.view = 'list'; this.render();
      U.toast('✓ Arama tablosu hazır: ilk sütuna yazdığınız değerin bilgileri gelir');
      return true;
    }, value: 1 }] });
  }
  // her getirilecek bilgi için formül üreticisi (anahtar hücresini alır)
  lookCols(S, key, rets, mode) {
    const sh = X.quoteSheet(this.wb.sheets[S.si].name) + '!'; const r1 = S.r0 + 1, r2 = 1048576;
    const rg = c => sh + '$' + X.colName(c) + '$' + r1 + ':$' + X.colName(c) + '$' + r2;
    if (mode === 'count') return [{ name: 'Kaç tane', nf: null, f: k => `COUNTIF(${rg(key)},${k})` }];
    return rets.map(c => S.cols.find(x => x.c === c)).filter(Boolean).filter(c => mode !== 'sum' || c.kind !== 'text' && c.kind !== 'date').map(col => ({
      name: (mode === 'sum' ? 'Toplam ' : '') + col.name, nf: col.nf || null,
      f: k => mode === 'sum' ? `SUMIF(${rg(key)},${k},${rg(col.c)})`
        : col.c > key ? `IFERROR(VLOOKUP(${k},${sh}$${X.colName(key)}$${r1}:$${X.colName(col.c)}$${r2},${col.c - key + 1},FALSE),"Bulunamadı")`
        : `IFERROR(INDEX(${rg(col.c)},MATCH(${k},${rg(key)},0)),"Bulunamadı")`
    }));
  }
  kindMenu(anchor, T, col) {
    U.menu(anchor, KINDS.map(([k, t, b]) => ({ text: b + '  ' + t, on: k === col.kind, onClick: () => {
      const wb = this.wb; wb.begin(); for (let r = T.r0; r <= Math.max(T.r2, T.r0); r++) wb.setStyle(T.si, r, col.c, { nf: KIND_NF[k] }); wb.end();
    } })));
  }
  focusCol(T, c) { if (c == null) c = 0; const r = T.r0 <= T.r2 ? T.r0 : 0; this.sel = { r, c, r1: r, c1: c, r2: r, c2: c }; }
  addColumn(T) {
    // tek "Sütun ekle" penceresi: yeni çalışmada kendiliğinden açılan pencereyle kullanıcının düğmesi üst üste açılmasın
    // (ikisi de aynı boş sütunu hedefleyip ikinci "Ekle" ilk sütunun üstüne yazıyordu)
    if (this._colDlg && this._colDlg.back.isConnected) { const f = this._colDlg.el.querySelector('input.inp'); if (f) f.focus(); return; }
    const wb = this.wb, si = T.si;
    const nextC = T.cols.length ? Math.max(...T.cols.map(c => c.c)) + 1 : 0;
    const name = h('input', { class: 'inp', placeholder: 'Ör: Telefon, Fiyat, Teslim tarihi' });
    let kind = 'text';
    const kinds = h('div', { class: 'segs m-kinds' }, ...KINDS.map(([k, t, b]) => h('button', { class: 'seg' + (k === kind ? ' on' : ''), type: 'button', 'data-k': k, onclick: () => { kind = k; U.$$('.seg', kinds).forEach(x => x.classList.toggle('on', x.dataset.k === k)); } }, h('b', { text: b }), h('span', { text: ' ' + t }))));
    const calcBtn = (ic, t, d, fn) => h('button', { class: 'm-opt', type: 'button', onclick: () => { dl.close(); fn(); } }, h('span', { class: 'm-opt-ic', html: icon(ic) }), h('span', null, h('b', { text: t }), h('small', { text: d })));
    const body = h('div', { class: 'form' },
      h('div', { class: 'm-sec2', text: 'Boş sütun (değerleri kendiniz yazarsınız)' }),
      h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Sütun adı' }), name),
      h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Türü' }), kinds),
      h('div', { class: 'm-sec2', text: 'ya da hesaplanan sütun' }),
      calcBtn('wand', 'Hazır hesapla', 'KDV, yüzde, EĞER, tablodan değer getir (DÜŞEYARA)… — her satır için kendiliğinden', () => { this.focusCol(T, T.cols[0] ? T.cols[0].c : 0); this.wiz.openRecipes(); }),
      calcBtn('calc', 'İşlevlerle kendim kurayım', '232 işlev, kutuları doldurarak — her satıra uygulanır', () => { this._colMode = { c: nextC }; const r = T.r0 <= T.r2 ? T.r0 : 1; this.sel = { r, c: nextC, r1: r, c1: nextC, r2: r, c2: nextC }; this.wiz.openFunctions(); }));
    name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); setTimeout(() => { const b = dl.foot && dl.foot.querySelector('.btn.primary'); b && b.click(); }, 0); } });
    const dl = U.dialog({ title: icon('plus') + ' Sütun ekle', body, buttons: [{ text: 'Vazgeç', value: null }, { text: 'Ekle', kind: 'primary', onClick: async () => {
      const nm = name.value.trim(); if (!nm) { U.toast('Sütuna bir ad verin'); name.focus(); return false; }
      // pencere açıkken tablo değişmiş olabilir (geri al, başka pencere): sütun yeri Ekle anındaki tablodan
      T = this.table(si); const nextC = T.cols.length ? Math.max(...T.cols.map(c => c.c)) + 1 : 0;
      const ok = await this.previewed('Yeni sütun: “' + nm + '” (' + X.colName(nextC) + ')', () => {
      const wb = this.wb;
      wb.begin(); const hr = T.hr >= 0 ? T.hr : 0;
      if (T.hr < 0 && T.cols.length) { wb.shift(si, 'r', 0, 1); }
      const hs = T.cols.length ? (wb.cell(si, hr, T.cols[0].c) || {}).s : { b: 1 };
      wb.patchCell(si, hr, nextC, { v: nm, f: null }); if (hs) wb.setStyle(si, hr, nextC, Object.assign({}, hs, { nf: null }));
      if (KIND_NF[kind]) for (let r = hr + 1; r <= Math.max(T.r2 + (T.hr < 0 && T.cols.length ? 1 : 0), hr + 1); r++) wb.setStyle(si, r, nextC, { nf: KIND_NF[kind] });
      wb.end(); return true;
      });
      if (!ok) return false;
      U.toast('✓ “' + nm + '” sütunu eklendi'); return true;
    }, value: 1 }] });
    this._colDlg = dl;
    setTimeout(() => !isMobile() && name.focus(), 60);
  }
  // ---------- süzgeç (Excel Otomatik Süzgeç: Ctrl+Shift+L → başlıklarda ▾) ----------
  // süzgeç kipi açık mı: Ctrl+Shift+L / Filtre düğmesiyle açıldıysa ya da herhangi bir süzgeç uygulanmışsa
  fOn(vs) { vs = vs || this.vsCur; return !!(vs.fmode || (vs.filters && vs.filters.length)); }
  toggleFilterMode() {
    const vs = this.vsCur; U.closeAutoFilter();
    if (this.fOn(vs)) {
      const n = vs.filters.length; vs.fmode = false; vs.filters = []; this.msel = null; this.render();
      U.toast(n ? 'Süzgeç kapatıldı: ' + n + ' süzgeç kaldırıldı' : 'Süzgeç kapatıldı');
    } else {
      vs.fmode = true; if (this.view !== 'list') { this.view = 'list'; LS.set('m.view', 'list'); }
      this.render(); U.toast('Süzgeç açık: sütun başlıklarındaki ▾ düğmesine dokunun');
    }
  }
  filterLabel(f, T) {
    const col = T.cols.find(c => c.c === f.c), nm = col ? col.name : '?';
    if (f.op === 'in') { const v = f.vals || []; return nm + ': ' + (f.lbl || (v.length === 1 ? (v[0] === '' ? '(Boş)' : v[0]) : v.length + ' değer')); }
    if (f.op === 'color') return nm + ': ' + (f.kind === 'font' ? (f.val ? 'yazı rengi' : 'otomatik yazı rengi') : (f.val ? 'hücre rengi' : 'dolgu yok'));
    const o = OPS.find(x => x[0] === f.op);
    return nm + ' ' + (o ? o[1] : f.op) + (f.op === 'empty' || f.op === 'filled' ? '' : ' ' + f.val);
  }
  filterBtn(T, col, vs) {
    const act = vs.filters.some(f => f.c === col.c);
    return h('button', { type: 'button', class: 'm-fbtn' + (act ? ' on' : ''), 'data-fc': col.c, 'aria-haspopup': 'dialog',
      'aria-label': col.name + ' süzgeci' + (act ? ' (uygulanmış)' : ''), title: act ? 'Süzgeç uygulanmış: değiştirmek için dokunun (Alt+↓)' : 'Süzgeç: değer seç, ara, sırala (Alt+↓)', html: icon(act ? 'filter' : 'down'),
      onpointerdown: e => e.stopPropagation(), onclick: e => { e.stopPropagation(); this.openColFilter(T, col); } });
  }
  // bir sütunun ▾ listesi: yalnız arama + ÖTEKİ sütunların süzgeçlerinden geçen satırların değerleri (Excel gibi); işaretliler = bu
  // sütunun süzgeç(ler)inden geçenler (süzgeç yoksa hepsi)
  filterValues(T, col) {
    const wb = this.wb, si = T.si, vs = this.vs[si] || { q: '', filters: [] };
    const q = lc(vs.q).trim(), fs = vs.filters || [];
    const others = fs.filter(f => f.c !== col.c), own = fs.filter(f => f.c === col.c);
    const map = new Map(), fill = new Map(), font = new Map(); let nb = 0, nd = 0;
    for (let r = T.r0; r <= T.r2; r++) {
      if (q && !T.cols.some(c => lc(wb.display(si, r, c.c)).includes(q))) continue;
      if (!others.every(f => this.test(si, r, f))) continue;
      const k = wb.display(si, r, col.c), v = wb.value(si, r, col.c);
      // tarih: sayı + tarih biçimli hücre (seri no ağaçta yıl › ay › gün olur)
      const d = typeof v === 'number' && X.isDateFormat(wb.numFmt(si, r, col.c) || '') ? v : undefined;
      if (k !== '') { nb++; if (d != null && U.afYMD(d)) nd++; }
      let it = map.get(k); if (!it) map.set(k, it = { k, n: 0, v, d, on: false });
      it.n++; if (!it.on && own.length && own.every(f => this.test(si, r, f))) it.on = true;
      const cf = wb.shownColor(si, r, col.c, 'fill'), ct = wb.shownColor(si, r, col.c, 'font');
      fill.set(cf, (fill.get(cf) || 0) + 1); font.set(ct, (font.get(ct) || 0) + 1);
    }
    const items = U.afSort([...map.values()]);
    // renkler: çoktan aza, "dolgu yok" / "otomatik" en sonda
    const clist = m => [...m].map(([val, n]) => ({ val, n })).sort((a, b) => (a.val == null) - (b.val == null) || b.n - a.n);
    const oc = own.find(f => f.op === 'color');
    return { items, sel: own.length ? new Set(items.filter(it => it.on).map(it => it.k)) : null,
      // ağaç yalnız sütun gerçekten tarih sütunuysa: türü tarih ya da dolu hücrelerin en az yarısı tarih (tek tük tarihte düz liste)
      dateTree: nd > 0 && (col.kind === 'date' ? nd * 2 >= nb : nd * 4 >= nb * 3),
      colors: { fill: clist(fill), font: clist(font), cur: oc ? { kind: oc.kind, val: oc.val || null } : null } };
  }
  openColFilterC(c) {
    const T = this._vT; if (!T) return; const col = T.cols.find(x => x.c === c); if (col) this.openColFilter(T, col);
  }
  openColFilter(T, col) {
    const vs = this.vsCur, si = T.si; const fv = this.filterValues(T, col); this._afSi = si;
    const W = col.kind === 'date' ? ['Eskiden yeniye sırala', 'Yeniden eskiye sırala', 'Tarih süzgeçleri (koşulla)…'] : col.kind === 'text' ? ['A → Z sırala', 'Z → A sırala', 'Metin süzgeçleri (koşulla)…'] : ['Küçükten büyüğe sırala', 'Büyükten küçüğe sırala', 'Sayı süzgeçleri (koşulla)…'];
    const has = vs.filters.some(f => f.c === col.c);
    const thOf = () => this.body.querySelector('.m-t thead th[data-col="' + col.c + '"]');
    const done = () => { this.msel = null; this.render(); };
    const th0 = thOf();
    U.autoFilter(() => thOf(), {
      key: 'm' + si + ':' + col.c, title: col.name, items: fv.items, sel: fv.sel, dateTree: fv.dateTree, colors: fv.colors,
      toggleEl: th0 ? th0.querySelector('.m-fbtn') : null,
      actions: [
        { text: W[0], icon: 'sortA', on: !!(vs.sort && vs.sort.c === col.c && vs.sort.dir > 0), onClick: () => { vs.sort = { c: col.c, dir: 1 }; done(); } },
        { text: W[1], icon: 'sortD', on: !!(vs.sort && vs.sort.c === col.c && vs.sort.dir < 0), onClick: () => { vs.sort = { c: col.c, dir: -1 }; done(); } },
        { text: '“' + col.name + '” süzgecini kaldır', icon: 'eraser', disabled: !has, onClick: () => { vs.filters = vs.filters.filter(f => f.c !== col.c); done(); U.toast('“' + col.name + '” süzgeci kaldırıldı'); } },
        { text: W[2], icon: 'filter', onClick: () => this.filterDialog(T, col) },
        ...(this.pendingRows(T).length ? [{ text: 'Yeniden uygula (' + this.pendingRows(T).length + ' satır bekliyor)', icon: 'undo', onClick: () => this.reapplyFilters(si) }] : [])
      ],
      onApply: (vals, info) => {
        // sütun başına tek süzgeç (Excel): bu sütunun eski süzgeçleri (koşullu / renk dahil) değer listesiyle değişir; hepsi seçiliyse kalkar
        vs.filters = vs.filters.filter(f => f.c !== col.c);
        if (vals) vs.filters.push(info && info.label ? { c: col.c, op: 'in', vals, lbl: info.label } : { c: col.c, op: 'in', vals });
        vs.fmode = true; this._shown = null; done();
      },
      onColor: (kind, val) => {
        // renk süzgeci de sütun başına tek: değer listesinin yerine geçer; seçili renge yeniden basmak (val undefined) kaldırır
        vs.filters = vs.filters.filter(f => f.c !== col.c);
        if (val !== undefined) vs.filters.push({ c: col.c, op: 'color', kind, val: val || null });
        vs.fmode = true; this._shown = null; done();
      }
    });
  }
  filterDialog(T, col) {
    col = col || T.cols[0]; if (!col) return; const vs = this.vsCur;
    const cs = h('select', { class: 'inp' }, ...T.cols.map(c => h('option', { value: c.c, text: c.name })));
    cs.value = col.c;
    const op = h('select', { class: 'inp' }, ...OPS.map(([v, t]) => h('option', { value: v, text: t })));
    const val = h('input', { class: 'inp', placeholder: 'Değer' });
    const chips = h('div', { class: 'vchips' });
    const fill = () => { chips.innerHTML = ''; const c = T.cols.find(x => x.c === +cs.value); const list = this.distinct(T, c); if (c.kind === 'text') list.slice(0, 14).forEach(v => chips.append(h('button', { class: 'chip sm', type: 'button', text: v, onclick: () => { val.value = v; U.$$('.chip', chips).forEach(x => x.classList.toggle('on', x.textContent === v)); } }))); val.style.display = op.value === 'empty' || op.value === 'filled' ? 'none' : ''; };
    cs.onchange = fill; op.onchange = fill; fill();
    U.dialog({ title: icon('filter') + ' Filtre', body: h('div', { class: 'form' }, h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Hangi sütun?' }), cs), h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Koşul' }), op), h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Değer' }), val, chips)),
      buttons: [{ text: 'Vazgeç', value: null }, { text: 'Uygula', kind: 'primary', value: 1, onClick: () => { vs.filters.push({ c: +cs.value, op: op.value, val: val.value }); this.render(); } }] });
  }

  explainFormula(si, r, c) {
    const cell = this.wb.cell(si, r, c);
    if (!cell || !cell.f) { U.toast('Seçili hücrede formül yok', 'warn'); return; }
    const formula = X.toDisplay(cell.f);
    U.alert(X.addr(r, c) + ' hücresindeki formül:\n=' + formula + '\n\n' + X.describeFormula(cell.f) + '\n\nGeçerli sonuç: ' + this.wb.display(si, r, c), 'Formül açıklaması');
  }

  async qualityScan(T) {
    const wb = this.wb, si = T.si, count = Math.max(0, T.r2 - T.r0 + 1);
    if (!T.cols.length || !count) { U.toast('Kontrol edilecek kayıt yok', 'warn'); return; }
    const busy = U.dialog({ title: icon('check') + ' Veri kontrolü', body: h('p', { text: 'Eksik alanlar, yinelenen kayıtlar, formül hataları ve tutarsız sütun türleri taranıyor…' }), buttons: [{ text: 'Kapat', value: null }] });
    const blankCounts = new Map(T.cols.map(col => [col.c, 0])), types = new Map(T.cols.map(col => [col.c, new Set()]));
    const seenRows = new Map(); let duplicates = 0, formulaErrors = 0, dataRows = 0;
    for (let start = T.r0; start <= T.r2; start += 1000) {
      const end = Math.min(T.r2, start + 999);
      for (let r = start; r <= end; r++) {
        const values = T.cols.map(col => wb.value(si, r, col.c));
        if (values.every(v => v == null || v === '')) continue;
        dataRows++;
        const key = JSON.stringify(values.map(v => v == null ? null : typeof v === 'number' ? ['n', v] : ['s', String(v)]));
        if (seenRows.has(key)) duplicates++; else seenRows.set(key, r);
        for (let i = 0; i < T.cols.length; i++) {
          const v = values[i], col = T.cols[i];
          if (X.isErr(v)) formulaErrors++;
          if (v == null || v === '') blankCounts.set(col.c, blankCounts.get(col.c) + 1);
          else types.get(col.c).add(typeof v === 'number' ? 'number' : 'text');
        }
      }
      if (end < T.r2) await new Promise(resolve => setTimeout(resolve, 0));
    }
    const missing = [], mixed = [];
    for (const col of T.cols) {
      const blanks = blankCounts.get(col.c);
      if (blanks) missing.push(col.name + ': ' + (blanks === dataRows ? 'tüm kayıtlar boş' : blanks + ' boş hücre'));
      if (types.get(col.c).size > 1) mixed.push(col.name);
    }
    busy.close();
    const findings = [
      'Eksik alanlar: ' + (missing.length ? missing.join(' · ') : 'yok'),
      'Yinelenen kayıt: ' + duplicates,
      'Formül hatası: ' + formulaErrors,
      'Sayı/metin türü karışan sütunlar: ' + (mixed.length ? mixed.join(', ') : 'yok')
    ];
    U.dialog({ title: icon('check') + ' Veri kontrolü tamamlandı', body: h('div', { class: 'form' }, ...findings.map(text => h('p', { class: 'hint', text }))), buttons: [{ text: 'Tamam', kind: 'primary', value: 1 }] });
  }

  viewMenu(T, anchor) {
    const name = this.wb.sheets[T.si].name, views = this.savedViews[name] || [];
    U.menu(anchor, [
      { text: 'Geçerli görünümü kaydet…', icon: 'save', onClick: () => this.saveView(T) },
      ...(views.length ? [{ text: 'Kayıtlı görünümleri aç…', icon: 'layers', onClick: () => this.manageViews(T) }] : [{ text: 'Henüz kayıtlı görünüm yok', disabled: true }])
    ]);
  }
  async saveView(T) {
    const name = (await U.prompt('Görünüm adı', 'Yeni görünüm', 'Arama, filtre ve sıralama bu çalışma için saklanır'))?.trim();
    if (!name) return;
    const sheet = this.wb.sheets[T.si].name, vs = this.vs[T.si] || { q: '', filters: [], sort: null };
    const saved = { name, q: vs.q || '', fmode: !!(vs.fmode || vs.filters.length), filters: vs.filters.map(f => ({ ...f, vals: f.vals ? f.vals.slice() : undefined, columnName: (T.cols.find(c => c.c === f.c) || {}).name || '' })), sort: vs.sort ? { ...vs.sort, columnName: (T.cols.find(c => c.c === vs.sort.c) || {}).name || '' } : null };
    const list = this.savedViews[sheet] || (this.savedViews[sheet] = []);
    const existing = list.findIndex(v => v.name.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'));
    const previous = existing >= 0 ? list[existing] : null;
    if (existing >= 0) list[existing] = saved; else list.push(saved);
    try { localStorage.setItem('excello.m.views.' + this.docId, JSON.stringify(this.savedViews)); }
    catch (e) { if (existing >= 0) list[existing] = previous; else list.pop(); U.alert('Görünüm kaydedilemedi: ' + (e.message || e), 'Yerel kayıt hatası'); return; }
    U.toast(existing >= 0 ? '✓ Görünüm güncellendi' : '✓ Görünüm kaydedildi');
  }
  manageViews(T) {
    const sheet = this.wb.sheets[T.si].name, views = this.savedViews[sheet] || [];
    const body = h('div', { class: 'form' });
    views.forEach((view, index) => {
      body.append(h('div', { class: 'btnrow' },
        h('span', { class: 'hint', text: view.name }),
        h('button', { class: 'btn primary', text: 'Uygula', onclick: () => { if (this.applyView(T, view)) d.close(); } }),
        h('button', { class: 'btn', text: 'Sil', onclick: () => { const removed = views.splice(index, 1)[0]; try { localStorage.setItem('excello.m.views.' + this.docId, JSON.stringify(this.savedViews)); } catch (e) { views.splice(index, 0, removed); U.alert('Görünüm silinemedi: ' + (e.message || e), 'Yerel kayıt hatası'); return; } d.close(); this.manageViews(T); } })));
    });
    let d;
    d = U.dialog({ title: icon('layers') + ' Kayıtlı görünümler', body, buttons: [{ text: 'Kapat', value: null }] });
  }
  applyView(T, view) {
    const findColumn = saved => {
      if (!saved.columnName) return T.cols.find(c => c.c === saved.c);
      const matches = T.cols.filter(c => c.name === saved.columnName);
      return matches.find(c => c.c === saved.c) || (matches.length === 1 ? matches[0] : null);
    };
    const filters = [];
    for (const f of view.filters || []) {
      const col = findColumn(f);
      if (!col) { U.alert('“' + (f.columnName || 'Sütun') + '” görünümdeki sütun bulunamadı. Görünüm uygulanmadı.', 'Görünüm uyumsuz'); return false; }
      filters.push({ ...f, c: col.c });
    }
    let sort = null;
    if (view.sort) {
      const col = findColumn(view.sort);
      if (!col) { U.alert('“' + (view.sort.columnName || 'Sütun') + '” görünümdeki sıralama sütunu bulunamadı. Görünüm uygulanmadı.', 'Görünüm uyumsuz'); return false; }
      sort = { c: col.c, dir: view.sort.dir };
    }
    const fmode = view.fmode != null ? !!view.fmode : !!(this.vs[T.si] || {}).fmode;
    this.vs[T.si] = { ...(this.vs[T.si] || {}), q: view.q || '', filters: filters.map(f => { const x = { ...f }; delete x.columnName; if (x.op === 'in') x.vals = (x.vals || []).slice(); else delete x.vals; return x; }), sort, fmode };
    U.closeAutoFilter();
    this.msel = null; this.render(); U.toast('✓ “' + view.name + '” görünümü uygulandı'); return true;
  }

  createLiveView(T) {
    const wb = this.wb, src = wb.sheets[T.si], vs = this.vs[T.si] || { q: '', filters: [], sort: null };
    if (!T.cols.length) { U.toast('Önce verisi olan bir tablo seçin'); return; }
    const first = T.cols[0].c, last = T.cols[T.cols.length - 1].c, qsheet = X.quoteSheet(src.name) + '!';
    const colRange = c => qsheet + '$' + X.colName(c) + '$' + (T.r0 + 1) + ':$' + X.colName(c) + '$1048576';
    const dataRange = qsheet + '$' + X.colName(first) + '$' + (T.r0 + 1) + ':$' + X.colName(last) + '$1048576';
    const quote = v => '"' + String(v).replace(/"/g, '""') + '"';
    const conditions = [];
    const nonempty = [];
    for (let c = first; c <= last; c++) nonempty.push('(ISBLANK(' + colRange(c) + ')=FALSE)');
    conditions.push('(' + nonempty.join('+') + ')>0');
    const formulaValue = (raw, col) => {
      const text = String(raw == null ? '' : raw).trim();
      const n = X.parseNumLoose(text), d = X.parseDateLoose(text);
      if (col && col.kind === 'date' && d) return String(d.v);
      if (col && col.kind !== 'text' && n != null) return String(n);
      return quote(text);
    };
    // renge göre süz formülle ifade edilemez (FILTER renk görmez): atlanır ve AÇIKÇA söylenir (sessizce fazla satır gelmesin)
    const colorSkip = (vs.filters || []).filter(f => f.op === 'color').map(f => (T.cols.find(c => c.c === f.c) || {}).name || X.colName(f.c));
    (vs.filters || []).forEach(f => {
      if (f.op === 'color') return;
      if (f.op === 'in') {
        // değer listesi: seçilen görünen değerlerin ham değerleri (sayı → sayı, metin → "metin", boş → "", hata → EHATALIYSA)
        // (tek terimde ">0" kullanılmaz: DOĞRU/YANLIŞ > 0 her zaman DOĞRU; sütunda hata varsa karşılaştırma EĞERHATA ile korunur)
        const want = inSet(f), lits = new Set(); let errs = false, anyErr = false;
        for (let r = T.r0; r <= T.r2; r++) {
          const v = wb.value(T.si, r, f.c), err = X.isErr(v); if (err) anyErr = true;
          if (!want.has(wb.display(T.si, r, f.c))) continue;
          if (err) errs = true;
          else lits.add(v == null || v === '' ? '""' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : quote(v));
        }
        const terms = [...lits].map(l => anyErr ? 'IFERROR(' + colRange(f.c) + '=' + l + ',FALSE)' : '(' + colRange(f.c) + '=' + l + ')');
        if (errs) terms.push('ISERROR(' + colRange(f.c) + ')');
        conditions.push(!terms.length ? 'FALSE' : terms.length === 1 ? terms[0] : '(' + terms.join('+') + ')>0');
      } else if (f.op === 'empty' || f.op === 'filled') {
        conditions.push('(' + colRange(f.c) + (f.op === 'empty' ? '=""' : '<>"")'));
      } else if (f.op === 'contains') {
        conditions.push('ISNUMBER(SEARCH(' + quote(f.val) + ',' + colRange(f.c) + '))');
      } else {
        const col = T.cols.find(x => x.c === f.c);
        conditions.push('(' + colRange(f.c) + f.op + formulaValue(f.val, col) + ')');
      }
    });
    const query = String(vs.q || '').trim();
    if (query) {
      const matches = [];
      for (let c = first; c <= last; c++) matches.push('ISNUMBER(SEARCH(' + quote(query) + ',' + colRange(c) + '))');
      conditions.push('(' + matches.join('+') + ')>0');
    }
    const include = conditions.map(x => '(' + x + ')').join('*');
    let formula = 'FILTER(' + dataRange + ',' + include + ',"Sonuç yok")';
    if (vs.sort) formula = 'SORT(' + formula + ',' + (vs.sort.c - first + 1) + ',' + (vs.sort.dir < 0 ? -1 : 1) + ')';
    const baseName = ('Görünüm - ' + src.name).slice(0, 31);
    let name = baseName, suffix = 2;
    while (wb.sheetIndex(name) >= 0) {
      const tail = ' (' + suffix++ + ')'; name = baseName.slice(0, 31 - tail.length) + tail;
    }
    this.previewed('Sonuç sayfası: “' + name + '”' + (colorSkip.length ? ' · renk süzgeci (' + colorSkip.join(', ') + ') formüle alınamaz, sonuçta yok' : ''), () => {
    const wb = this.wb;
    wb.begin();
    const sh = wb.addSheet(name), si = wb.sheets.indexOf(sh);
    const headerStyle = { b: 1, bg: '#16a34a', fc: '#ffffff', ha: 'center' };
    for (let c = first; c <= last; c++) {
      const out = c - first, header = T.cols.find(x => x.c === c);
      if (T.hr >= 0) wb.patchCell(si, 0, out, { f: qsheet + '$' + X.colName(c) + '$' + (T.hr + 1), v: null });
      else wb.patchCell(si, 0, out, { v: header ? header.name : '', f: null });
      wb.setStyle(si, 0, out, headerStyle);
      sh.colW[out] = src.colW[c] || 130;
      const nf = header && wb.numFmt(T.si, T.r0, c);
      wb.setStyle(si, 1, out, { nf: nf || 'General' });
    }
    wb.patchCell(si, 1, 0, { f: formula, v: null });
    sh.freezeR = 1;
    wb.end(); return true;
    }).then(ok => {
      if (!ok) return;
      this.view = 'list'; this.render();
      if (colorSkip.length) U.toast('“' + name + '” oluşturuldu, ama renk süzgeci (' + colorSkip.join(', ') + ') formüle alınamadığı için uygulanmadı: sonuçta o renkte olmayan satırlar da var', 'warn', { ms: 7000 });
      else U.toast('✓ “' + name + '” oluşturuldu; kaynak veriler değiştikçe güncellenir');
    });
  }

  // ---------- Özet ----------
  viewSummary(T) {
    const wb = this.wb, si = T.si, vs = this.vsCur; const rows = this.rowsOf(T);
    const textCols = T.cols.filter(c => c.kind === 'text' || c.kind === 'date'), numCols = T.cols.filter(c => c.kind !== 'text' && c.kind !== 'date');
    if (vs.sumG == null || !T.cols.find(c => c.c === vs.sumG)) vs.sumG = (textCols.find(c => c.distinctN !== 0 && this.distinct(T, c).length < rows.length) || textCols[0] || T.cols[0]).c;
    if (vs.sumV == null || !T.cols.find(c => c.c === vs.sumV)) vs.sumV = numCols.length ? numCols[numCols.length - 1].c : -1;
    vs.sumOp = vs.sumOp || 'sum';
    const sel = (opts, v, fn) => { const s = h('select', { class: 'inp' }, ...opts.map(([k, t]) => h('option', { value: k, text: t }))); s.value = v; s.onchange = () => fn(s.value); return s; };
    const ctrl = h('div', { class: 'm-sumctl' },
      h('label', null, h('small', { text: 'Gruplara ayır' }), sel(T.cols.map(c => [c.c, c.name]), vs.sumG, v => { vs.sumG = +v; this.render(); })),
      h('label', null, h('small', { text: 'Ne yapılsın?' }), sel(AGGS.filter(a => a[0] !== 'distinct'), vs.sumOp, v => { vs.sumOp = v; this.render(); })),
      vs.sumOp === 'count' ? null : h('label', null, h('small', { text: 'Hangi değer?' }), sel(numCols.map(c => [c.c, c.name]), vs.sumV, v => { vs.sumV = +v; this.render(); })));
    const gcol = T.cols.find(c => c.c === vs.sumG), vcol = T.cols.find(c => c.c === vs.sumV);
    const groups = new Map();
    for (const r of rows) { const k = wb.display(si, r, gcol.c) || '(boş)'; const key = lc(k); if (!groups.has(key)) groups.set(key, { name: k, rows: [] }); groups.get(key).rows.push(r); }
    const op = vs.sumOp, opName = AGGS.find(a => a[0] === op)[1];
    const list = [...groups.values()].map(g => ({ name: g.name, n: g.rows.length, v: op === 'count' || !vcol ? g.rows.length : this.agg(T, vcol, g.rows, op) }));
    list.sort((a, b) => (b.v || 0) - (a.v || 0));
    const fmt = v => v == null ? '—' : op === 'count' || !vcol ? String(v) : X.formatValue(v, vcol.nf || null);
    const max = Math.max(...list.map(x => Math.abs(x.v || 0)), 1); const total = list.reduce((a, b) => a + (b.v || 0), 0);
    const tbl = h('div', { class: 'm-sumlist' });
    list.forEach(x => tbl.append(h('div', { class: 'm-sumrow' }, h('span', { class: 'm-sum-n', text: x.name }), h('small', { text: x.n + ' kayıt' }), h('div', { class: 'm-sum-bar' }, h('i', { style: { width: (Math.abs(x.v || 0) / max * 100).toFixed(1) + '%' } })), h('b', { text: fmt(x.v) }))));
    if (op === 'sum' || op === 'count') tbl.append(h('div', { class: 'm-sumrow total' }, h('span', { class: 'm-sum-n', text: 'Genel toplam' }), h('small', { text: rows.length + ' kayıt' }), h('div'), h('b', { text: fmt(total) })));
    const title = gcol.name + ' bazında ' + lc(opName) + (op !== 'count' && vcol ? ' — ' + vcol.name : '');
    const addBtn = h('button', { class: 'btn', html: icon('table') + '<span>Dosyaya özet tablo olarak ekle</span>', title: 'Excel dosyasında da görünür ve veri değişince güncellenir', onclick: () => this.summaryToSheet(T, gcol, vcol, op) });
    return h('div', { class: 'm-sum' }, h('div', { class: 'm-card' }, ctrl), h('div', { class: 'm-card' }, h('div', { class: 'm-cardhead' }, h('b', { text: title }), h('div', { class: 'spacer' }), addBtn), tbl));
  }
  summaryToSheet(T, gcol, vcol, op) {
    const wb = this.wb, src = wb.sheets[T.si]; const sh = X.quoteSheet(src.name) + '!';
    const rg = c => sh + '$' + X.colName(c) + '$' + (T.r0 + 1) + ':$' + X.colName(c) + '$1048576';
    const g = rg(gcol.c), v = vcol ? rg(vcol.c) : g, u = 'UNIQUE(' + g + ')';
    const f = op === 'sum' ? `SUMIF(${g},${u},${v})` : op === 'count' ? `COUNTIF(${g},${u})` : op === 'avg' ? `AVERAGEIF(${g},${u},${v})` : op === 'max' ? `MAXIFS(${v},${g},${u})` : `MINIFS(${v},${g},${u})`;
    let name = 'Özet - ' + gcol.name, i = 2; while (wb.sheetIndex(name) >= 0) name = 'Özet - ' + gcol.name + ' ' + i++;
    const nm = AGGS.find(a => a[0] === op)[1] + (op === 'count' || !vcol ? '' : ' ' + vcol.name);
    this.previewed('Özet tablo: “' + name + '”', () => {
      const wb = this.wb;
      wb.begin(); const s = wb.addSheet(name); const si = wb.sheets.indexOf(s);
      const hs = { b: 1, bg: '#16a34a', fc: '#ffffff', ha: 'center' };
      wb.patchCell(si, 0, 0, { v: gcol.name, f: null }); wb.setStyle(si, 0, 0, hs);
      wb.patchCell(si, 0, 1, { v: nm, f: null }); wb.setStyle(si, 0, 1, hs);
      wb.patchCell(si, 1, 0, { f: u, v: null }); wb.patchCell(si, 1, 1, { f, v: null });
      if (op !== 'count' && vcol && vcol.nf) wb.setStyle(si, 1, 1, { nf: vcol.nf });
      s.colW = { 0: 140, 1: 150 }; wb.end(); return true;
    }).then(ok => { if (!ok) return; this.view = 'list'; this.render(); U.toast('✓ “' + name + '” tablosu eklendi (kendiliğinden güncellenir)'); });
  }

  // ---------- Grafik ----------
  chartTheme() { return document.documentElement.classList.contains('dark') ? { bg: '#19191c', fg: '#e4e4e7', muted: '#a1a1aa', grid: '#3f3f46' } : null; }
  viewChart(T) {
    const wb = this.wb, si = T.si, sh = wb.sheets[si]; const theme = this.chartTheme();
    const wrap = h('div', { class: 'm-sum' });
    wrap.append(h('div', { class: 'm-card m-chartbar' }, h('div', null, h('b', { text: 'Grafiklerim' }), h('small', { text: sh.charts.length ? sh.charts.length + ' grafik · Excel dosyasına da kaydedilir' : 'Neyi görmek istediğinizi seçerek grafik oluşturun' })),
      h('div', { class: 'spacer' }), h('button', { class: 'btn primary', html: icon('plus') + '<span>Yeni grafik</span>', onclick: () => this.chartWizard(T) })));
    if (!sh.charts.length) {
      wrap.append(h('button', { class: 'm-rcard add m-chartadd', onclick: () => this.chartWizard(T) }, h('span', { html: icon('chart') }), h('span', { text: 'İlk grafiğinizi oluşturun: ne gösterilsin, neye göre, hangi kayıtlar, tahmin…' })));
      return wrap;
    }
    const gal = h('div', { class: 'm-gallery' });
    sh.charts.forEach(spec => {
      const cv = h('canvas', { class: 'm-chartcv sm' });
      requestAnimationFrame(() => { try { C.draw(cv, spec, C.extract(wb, si, spec), theme); } catch (e) { console.warn(e); } });
      const del = async () => { if (await U.confirm('“' + (spec.title || 'Grafik') + '” silinsin mi?', 'Grafiği sil', 'Sil')) { wb.begin(); wb.snapSheet(si); sh.charts.splice(sh.charts.indexOf(spec), 1); wb.end(); } };
      gal.append(h('div', { class: 'm-card' }, h('div', { class: 'm-cardhead' }, h('b', { text: spec.title || 'Grafik' }), h('div', { class: 'spacer' }),
        spec.q ? h('button', { class: 'ic ghost', html: icon('rules'), title: 'Düzenle', 'aria-label': 'Düzenle', onclick: () => this.chartWizard(T, spec) }) : null,
        h('button', { class: 'ic ghost', html: icon('trash'), title: 'Sil', 'aria-label': 'Sil', onclick: del })), cv));
    });
    wrap.append(gal);
    return wrap;
  }
  // Yeni grafik: Bul ve getir gibi adım adım seç, canlı önizle, tahmin ekle
  chartWizard(T, edit, preset) {
    const wb = this.wb, si = T.si, sh = wb.sheets[si]; const theme = this.chartTheme();
    const textCols = T.cols.filter(c => c.kind === 'text' || c.kind === 'date'), numCols = T.cols.filter(c => c.kind !== 'text' && c.kind !== 'date');
    const q = edit ? JSON.parse(JSON.stringify(edit.q)) : preset ? Object.assign({ conds: [], sort: 'none', top: 0, fc: 0, trend: false }, preset) : { lab: (T.cols.find(c => c.kind === 'text') || textCols[0] || T.cols[0]).c, labMode: 'value', vals: numCols.length ? [{ c: numCols[numCols.length - 1].c, op: 'sum' }] : [{ c: -1, op: 'count' }], conds: [], sort: 'none', top: 0, fc: 0, trend: false };
    let type = edit ? edit.type : 'column', title = edit ? edit.title : '', autoTitle = !edit;
    const body = h('div', { class: 'form m-look m-cw' });
    const cv = h('canvas', { class: 'm-chartcv' });
    const fcBox = h('div', { class: 'm-fcbox' });
    const chip = (t, on, fn, cls) => h('button', { class: 'chip sm' + (on ? ' on' : '') + (cls ? ' ' + cls : ''), type: 'button', text: t, onclick: fn });
    const step = (n, t) => h('div', { class: 'm-step' }, h('b', { text: n }), h('span', { text: t }));
    const colName = c => (T.cols.find(x => x.c === c) || {}).name || '?';
    const makeTitle = () => q.vals.map(v => v.c < 0 ? 'Kayıt sayısı' : C.AGG[v.op] + ' ' + colName(v.c)).join(', ') + ' — ' + colName(q.lab) + (q.conds.length ? ' (' + q.conds.map(f => colName(f.c) + ' ' + OPS.find(o => o[0] === f.op)[1] + (f.op === 'empty' || f.op === 'filled' ? '' : ' ' + f.val)).join(', ') + ')' : '');
    const preview = () => {
      if (autoTitle) { title = makeTitle(); const ti = body.querySelector('.m-cw-title'); if (ti) ti.value = title; }
      let data; try { data = C.query(wb, si, q); } catch (e) { data = { labels: [], series: [] }; }
      requestAnimationFrame(() => C.draw(cv, { type, title, labels: true }, data, theme));
      fcBox.innerHTML = '';
      if (data.forecast) {
        const f = data.forecast; const fm = v => X.formatValue(v, f.fmt || '#,##0.##');
        fcBox.append(h('div', { class: 'm-fc' }, h('b', { text: 'Tahmin (TAHMİN.DOĞRUSAL)' }), h('small', { text: 'Her dönem ortalama ' + (f.slope >= 0 ? '+' : '') + fm(f.slope) + ' değişiyor.' }),
          h('div', { class: 'm-fc-list' }, ...f.items.map(it => h('span', null, h('small', { text: it.t }), h('b', { text: fm(it.v) }))))));
      } else if (q.fc > 0) fcBox.append(h('p', { class: 'hint', text: 'Tahmin için en az 2 dönem gerekir.' }));
    };
    const draw = () => {
      body.innerHTML = '';
      const labCol = T.cols.find(c => c.c === q.lab);
      // 1. tür
      body.append(step('1', 'Grafik türü'), h('div', { class: 'vchips' }, ...C.TYPES.filter(t => t[0] !== 'scatter').map(([k, t]) => chip(t, type === k, () => { type = k; draw(); }))));
      // 2. neye göre
      body.append(step('2', 'Neye göre? (grafiğin altındaki etiketler)'), h('div', { class: 'vchips' }, ...T.cols.map(c => chip(c.name, c.c === q.lab, () => { q.lab = c.c; q.labMode = c.kind === 'date' ? 'month' : 'value'; draw(); }))));
      if (labCol && labCol.kind === 'date') body.append(h('div', { class: 'segs m-modes' }, ...[['value', 'Gün gün'], ['month', 'Aylara göre'], ['year', 'Yıllara göre']].map(([k, t]) => h('button', { class: 'seg' + (q.labMode === k ? ' on' : ''), type: 'button', text: t, onclick: () => { q.labMode = k; draw(); } }))));
      // 3. ne gösterilsin
      body.append(step('3', 'Ne gösterilsin? (birden çok seçebilirsiniz)'));
      const isOn = c => q.vals.find(v => v.c === c);
      body.append(h('div', { class: 'vchips' }, chip('Kayıt sayısı', !!isOn(-1), () => { const v = isOn(-1); if (v) { if (q.vals.length > 1) q.vals.splice(q.vals.indexOf(v), 1); } else q.vals.push({ c: -1, op: 'count' }); draw(); }),
        ...T.cols.filter(c => c.c !== q.lab && c.kind !== 'text' && c.kind !== 'date').map(c => chip(c.name, !!isOn(c.c), () => { const v = isOn(c.c); if (v) { if (q.vals.length > 1) q.vals.splice(q.vals.indexOf(v), 1); } else q.vals.push({ c: c.c, op: 'sum' }); draw(); }))));
      q.vals.filter(v => v.c >= 0).forEach(v => body.append(h('div', { class: 'm-vrow m-oprow' }, h('span', { class: 'm-pill', text: colName(v.c) }), h('div', { class: 'segs' }, ...[['sum', 'Topla'], ['avg', 'Ortalama'], ['max', 'En büyük'], ['min', 'En küçük'], ['count', 'Say']].map(([k, t]) => h('button', { class: 'seg' + (v.op === k ? ' on' : ''), type: 'button', text: t, onclick: () => { v.op = k; draw(); } }))))));
      // 4. koşullar
      body.append(step('4', 'Hangi kayıtlar? (EĞER gibi koşul — boş bırakılırsa hepsi)'));
      q.conds.forEach((f, i) => body.append(h('div', { class: 'm-rule' }, h('span', { class: 'm-rsw m-cond-ic', text: 'EĞER' }), h('span', { text: colName(f.c) + ' ' + OPS.find(o => o[0] === f.op)[1] + (f.op === 'empty' || f.op === 'filled' ? '' : ' ' + f.val) }), h('button', { class: 'ic ghost', type: 'button', html: icon('trash'), title: 'Koşulu kaldır', onclick: () => { q.conds.splice(i, 1); draw(); } }))));
      const cs = h('select', { class: 'inp' }, ...T.cols.map(c => h('option', { value: c.c, text: c.name })));
      const op = h('select', { class: 'inp' }, ...OPS.map(([v, t]) => h('option', { value: v, text: t })));
      const val = h('input', { class: 'inp', placeholder: 'Değer' });
      const vch = h('div', { class: 'vchips' });
      const fillV = () => { vch.innerHTML = ''; const c = T.cols.find(x => x.c === +cs.value); if (c && c.kind === 'text') this.distinct(T, c).slice(0, 14).forEach(v => vch.append(chip(v, val.value === v, () => { val.value = v; U.$$('.chip', vch).forEach(x => x.classList.toggle('on', x.textContent === v)); }))); val.style.display = op.value === 'empty' || op.value === 'filled' ? 'none' : ''; op.value = op.value || '='; };
      cs.onchange = fillV; op.onchange = fillV; fillV();
      body.append(h('div', { class: 'm-cond' }, cs, op, val, h('button', { class: 'btn', type: 'button', html: icon('plus') + '<span>Ekle</span>', onclick: () => { if (!/^(empty|filled)$/.test(op.value) && !val.value.trim()) { U.toast('Bir değer yazın ya da seçin'); return; } q.conds.push({ c: +cs.value, op: op.value, val: val.value.trim() }); draw(); } })), vch);
      // 5. sıralama
      body.append(step('5', 'Sıralama'), h('div', { class: 'segs m-modes' }, ...[['none', 'Olduğu gibi'], ['desc', 'Büyükten küçüğe'], ['asc', 'Küçükten büyüğe'], ['label', 'Ada / tarihe göre']].map(([k, t]) => h('button', { class: 'seg' + (q.sort === k ? ' on' : ''), type: 'button', text: t, onclick: () => { q.sort = k; draw(); } }))),
        h('div', { class: 'vchips' }, ...[[0, 'Hepsi'], [3, 'İlk 3'], [5, 'İlk 5'], [10, 'İlk 10']].map(([n, t]) => chip(t, (q.top || 0) === n, () => { q.top = n; draw(); }))));
      // 6. tahmin
      const pie = type === 'pie' || type === 'doughnut';
      body.append(step('6', 'Tahmin (Excel TAHMİN.DOĞRUSAL)'));
      if (pie) body.append(h('p', { class: 'hint', text: 'Pasta ve halka grafikte tahmin yapılmaz; çizgi ya da sütun seçin.' }));
      else body.append(h('div', { class: 'vchips' }, ...[[0, 'Tahmin yok'], [1, 'Sonraki 1 dönem'], [3, 'Sonraki 3 dönem'], [6, 'Sonraki 6 dönem']].map(([n, t]) => chip(t, (q.fc || 0) === n, () => { q.fc = n; if (n && q.sort !== 'label' && q.sort !== 'none') q.sort = 'label'; draw(); }))),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!q.trend, onchange: e => { q.trend = e.target.checked; preview(); } }), h('span', { text: 'Eğilim çizgisini göster (genel gidişat)' })));
      if (pie) { q.fc = 0; q.trend = false; }
      // başlık + önizleme
      const ti = h('input', { class: 'inp m-cw-title', value: title, oninput: () => { title = ti.value; autoTitle = false; preview(); } });
      body.append(h('label', { class: 'lbl', text: 'Grafiğin adı' }), ti, step('✓', 'Önizleme'), h('div', { class: 'm-card m-cw-prev' }, cv), fcBox);
      preview();
    };
    draw();
    U.dialog({ title: icon('chart') + (edit ? ' Grafiği düzenle' : ' Yeni grafik'), body, wide: true, cls: 'm-cw-dlg', buttons: [{ text: 'Vazgeç', value: null }, { text: edit ? 'Kaydet' : 'Grafiği ekle', kind: 'primary', value: 1, onClick: () => {
      wb.begin(); wb.snapSheet(si);
      if (edit) { const s2 = sh.charts.find(x => x.id === edit.id); Object.assign(s2, { type, title, q }); }
      else { let x = 0; const d = wb.dims(si); for (let c = 0; c <= d.cols; c++) x += sh.colW[c] || 90; sh.charts.push({ id: 'c' + Date.now().toString(36), type, title, labels: true, q, range: { r1: 0, c1: q.lab, r2: Math.max(T.r2, 0), c2: q.lab }, x: x + 16, y: sh.charts.length * 320, w: 520, h: 300 }); }
      wb.end(); this.view = 'chart'; this.render(); U.toast(edit ? '✓ Grafik güncellendi' : '✓ Grafik eklendi');
    } }] });
  }

  // ---------- tablolar ----------
  sheetMenu(anchor, i) {
    const wb = this.wb;
    U.menu(anchor, [
      { text: 'Adını değiştir', icon: 'tag', onClick: async () => { const v = await U.prompt('Tablo adı', wb.sheets[i].name); if (v && v.trim() && wb.sheetIndex(v.trim()) < 0) wb.renameSheet(i, v.trim()); } },
      ...this.sheetClipItems(i),
      { text: 'Yeni sayfa', icon: 'plus', onClick: () => this.newTable() },
      { text: 'Tabloyu sil', icon: 'trash', danger: 1, onClick: () => this.deleteTable(i) }
    ]);
  }
  async deleteTable(i) {
    const wb = this.wb, sh = wb.sheets[i]; const n = Math.max(0, this.table(i).r2 - this.table(i).r0 + 1);
    const ok = await U.confirm('“' + sh.name + '” tablosu ve içindeki ' + n + ' kayıt silinsin mi?' + (wb.sheets.length < 2 ? ' Yerine boş bir tablo açılır.' : '') + ' Yanlışlıkla silerseniz sağ üstteki geri al düğmesiyle geri getirebilirsiniz.', 'Tabloyu sil', 'Sil');
    if (!ok) return;
    wb.begin();
    if (wb.sheets.length < 2) { let nm = 'Tablo 1', k = 2; while (wb.sheetIndex(nm) >= 0) nm = 'Tablo ' + k++; wb.addSheet(nm); }
    wb.removeSheet(i); if (wb.active >= wb.sheets.length) wb.active = wb.sheets.length - 1;
    wb.end(); delete this.vs[i]; this.render(); U.toast('✓ Tablo silindi');
  }
  // yeni tablo / sayfa: ad + (isteğe bağlı) sütun adları tek pencerede, sonra klasik ön izleme
  newTable() {
    const wb = this.wb; let k = wb.sheets.length + 1; while (wb.sheetIndex('Sayfa' + k) >= 0) k++;
    const name = h('input', { class: 'inp', value: 'Sayfa' + k, placeholder: 'Ör: Müşteriler, Giderler' });
    const cols = h('input', { class: 'inp', placeholder: 'Ör: Ad, Telefon, Tutar (boş bırakılabilir)' });
    const body = h('div', { class: 'form' },
      h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Sayfanın adı' }), name),
      h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Sütun başlıkları (virgülle)' }), cols),
      h('p', { class: 'hint', text: 'Oluşturmadan önce klasik Excel görünümünde ön izleme gösterilir.' }));
    const submit = async () => {
      let nm = name.value.trim() || 'Tablo'; if (/[\\/?*[\]:]/.test(nm)) { U.toast('Sayfa adında \\ / ? * [ ] : kullanılamaz'); return false; }
      let i = 2; const base = nm; while (wb.sheetIndex(nm) >= 0) nm = base + ' ' + i++;
      const heads = cols.value.split(/[,;\t]/).map(x => x.trim()).filter(Boolean);
      const ok = await this.previewed('Yeni sayfa: “' + nm + '”' + (heads.length ? ' · ' + heads.length + ' sütun' : ' (boş)'), () => {
        const w = this.wb; const sh = w.addSheet(nm); const ti = w.sheets.indexOf(sh);
        const hs = { b: 1, bg: '#16a34a', fc: '#ffffff', ha: 'center' };
        heads.forEach((t, c) => { w.patchCell(ti, 0, c, { v: t, f: null }); w.setStyle(ti, 0, c, hs); sh.colW[c] = Math.max(100, Math.min(220, t.length * 9 + 40)); });
        if (heads.length) sh.freezeR = 1;
        w.active = ti; return true;
      });
      if (!ok) return false;
      this.view = 'list'; LS.set('m.view', 'list'); this.msel = null; this.render();
      if (!heads.length) setTimeout(() => { if (!U.topDialog()) this.addColumn(this.table()); }, 80);
      return true;
    };
    const d = U.dialog({ title: icon('plus') + ' Yeni sayfa', body, buttons: [{ text: 'Vazgeç', value: null }, { text: 'Oluştur', kind: 'primary', onClick: submit, value: 1 }] });
    [name, cols].forEach(inp => inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); setTimeout(() => { const b = d.foot && d.foot.querySelector('.btn.primary'); b && b.click(); }, 0); } }));
    setTimeout(() => { name.focus(); name.select(); }, 60);
  }

  // ---------- Hazır Hesaplar için gerekenler (klasik görünümle aynı arayüz) ----------
  // Hazır Hesap çoklu sonucu (sihirbaz doğrudan yazar ve setSel(s, true) çağırır): yazılanı klasik görünümde göster, onaylanmazsa geri al
  setSel(s, fromWizard) {
    this.sel = s; this.render();
    if (fromWizard === true && s && this.wb.undoS.length) { setTimeout(() => this.confirmAfter('Hazır hesap sonucu eklensin mi?'), 30); }
  }
  refText(s, selSi, baseSi) { let t = s.r1 === s.r2 && s.c1 === s.c2 ? X.addr(s.r1, s.c1) : X.addr(s.r1, s.c1) + ':' + X.addr(s.r2, s.c2); if (selSi != null && baseSi != null && selSi !== baseSi) t = X.quoteSheet(this.wb.sheets[selSi].name) + '!' + t; return t; }
  currentRegion(r, c) {
    const wb = this.wb, si = wb.active; const has = (rr, cc) => rr >= 0 && cc >= 0 && wb.value(si, rr, cc) != null && wb.value(si, rr, cc) !== '';
    let g = { r1: r, c1: c, r2: r, c2: c }; let ch = true, k = 0;
    while (ch && k++ < 200) {
      ch = false;
      const rowHas = rr => { for (let cc = g.c1 - 1; cc <= g.c2 + 1; cc++) if (has(rr, cc)) return true; return false; };
      const colHas = cc => { for (let rr = g.r1 - 1; rr <= g.r2 + 1; rr++) if (has(rr, cc)) return true; return false; };
      if (g.r1 > 0 && rowHas(g.r1 - 1)) { g.r1--; ch = true; } if (rowHas(g.r2 + 1)) { g.r2++; ch = true; }
      if (g.c1 > 0 && colHas(g.c1 - 1)) { g.c1--; ch = true; } if (colHas(g.c2 + 1)) { g.c2++; ch = true; }
    }
    return g;
  }
  detectHeader(g) {
    const wb = this.wb, si = wb.active; if (g.r2 <= g.r1) return false;
    let txt = 0, nonTxt2 = 0;
    for (let c = g.c1; c <= g.c2; c++) { const a = wb.value(si, g.r1, c), b = wb.value(si, g.r1 + 1, c); if (typeof a === 'string') txt++; if (b != null && typeof b !== 'string') nonTxt2++; }
    const st = (wb.cell(si, g.r1, g.c1) || {}).s;
    return txt === g.c2 - g.c1 + 1 && (nonTxt2 > 0 || (st && st.b));
  }
  evalFormula(f, t) {
    try { const ast = X.parse(f); let v = X.evaluate(ast, { model: this.wb, si: t.si, r: t.r, c: t.c }); if (X.isRng(v)) v = v.h && v.w ? v.get(0, 0) : X.E('#VALUE!'); return v == null ? 0 : v; }
    catch (e) { return X.isErr(e) ? e : X.E('#NAME?'); }
  }
  // Hazır Hesap / işlev sihirbazının sonucu: önce klasik ön izleme, onaylanınca yazılır
  applyFormula(si, r, c, f, n, nf, hdr) {
    const wb = this.wb;
    if (this._calcName && this.fnTarget && wb.sheets[si] && wb.sheets[si].name === 'Hesaplar') {
      const m = /^([A-Z][A-Z0-9.]*)\(/.exec(f); const fd = m && X.FN[m[1]]; const calcName = this._calcName;
      this.fnTarget = null; this._calcName = null;
      this.previewed('“Hesaplar” sayfasına eklensin mi: ' + calcName, () => {
        const w = this.wb; w.begin(); w.patchCell(si, r, 0, { v: (fd ? fd.tr + ' — ' : '') + calcName, f: null }); w.patchCell(si, r, 1, { f, v: null }); if (nf) w.setStyle(si, r, 1, { nf }); w.active = si; w.end(); return true;
      }).then(ok => { if (!ok) return; this.view = 'list'; this.msel = null; this.render(); U.toast('✓ Hesaplar tablosuna eklendi: ' + this.wb.display(si, r, 1)); });
      return;
    }
    // "işlevlerle kendim kurayım": tek hücre yerine bütün satırlara uygula ve başlık sor (plan bir kez kurulur)
    const cm = this._colMode; this._colMode = null; let askName = false;
    if (cm && cm.c === c && (n || 1) === 1 && !hdr) {
      const T = this.table(si);
      if (T.r2 >= r) {
        // tablo sütununun tamamı (D2:D9) verilmişse her satırda kendi hücresini (D2) kullan, sonra aşağı doldur
        const a = T.r0 + 1, b = T.r2 + 1, rows = T.r2 - r + 1;
        let v = null; try { v = X.evaluate(X.parse(f), { model: wb, si, r, c }); } catch (e) { }
        if (X.isRng(v) && v.h === rows && v.w === 1) { f = f.replace(new RegExp("(^|[^A-Za-z0-9_!$'])\\$?([A-Z]{1,3})\\$?" + a + ':\\$?\\2\\$?' + b + '(?![0-9])', 'g'), (m, p, col) => p + col + a); n = rows; }
        else if (!/\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+/.test(f)) n = rows;
        if (T.hr >= 0 && T.hr < r) { hdr = { r: T.hr, c, text: 'Hesap', s: (wb.cell(si, T.hr, T.cols[0].c) || {}).s }; askName = true; }
      }
    }
    const go = async () => {
      if (askName) { const v = await U.prompt('Yeni sütunun adı', 'Hesap'); if (v && v.trim()) hdr.text = v.trim(); }
      const cnt = n || 1;
      const ok = await this.previewed(cnt > 1 ? 'Hesaplanan sütun: ' + X.colName(c) + ' sütununda ' + cnt + ' satıra formül' : 'Formül eklensin mi: ' + X.quoteSheet(wb.sheets[si].name) + '!' + X.addr(r, c), () => {
        const w = this.wb;
        if (hdr) { w.patchCell(si, hdr.r, hdr.c, { v: hdr.text, f: null }); if (hdr.s) w.setStyle(si, hdr.r, hdr.c, Object.assign({}, hdr.s, { nf: null })); }
        for (let i = 0; i < cnt; i++) {
          w.patchCell(si, r + i, c, { f: i ? X.shiftFormula(f, i, 0) : f, v: null });
          const st = (w.cell(si, r + i, c) || {}).s;
          if (nf && !(st && st.nf)) w.setStyle(si, r + i, c, { nf });
        }
        if (w.active !== si) w.active = si;
        return true;
      });
      if (!ok) return;
      this.sel = { r, c, r1: r, c1: c, r2: r + cnt - 1, c2: c }; this.view = this.view === 'chart' || this.view === 'summary' ? 'list' : this.view; this.render();
    };
    go();
  }

  // ---------- dosya ----------
  newDoc() { this.saveLocal(); const wb = new M.Workbook(); wb.name = 'Yeni Çalışma'; wb.sheets[0].name = 'Tablo 1'; this.docId = this.newId(); LS.set('cur', this.docId); this.vs = {}; this.attach(wb); this.saveLocal(); setTimeout(() => { if (!U.topDialog()) this.addColumn(this.table()); }, 120); }
  async openFromUrl(u) {
    const busy = this.busy('Açılıyor…');
    try { const blob = await new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('GET', u); x.responseType = 'blob'; x.onload = () => (x.status === 0 || x.status === 200) ? res(x.response) : rej(new Error(x.status)); x.onerror = () => rej(new Error('okunamadı')); x.send(); }); const name = decodeURIComponent(u.split(/[\\/]/).pop()); const wb = await IO.open(new File([blob], name)); this.docId = this.newId(); LS.set('cur', this.docId); this.vs = {}; this.attach(wb); this.saveLocal(); U.toast('✓ ' + name + ' açıldı'); }
    catch (e) { U.alert('Dosya açılamadı: ' + u, 'Hata'); } finally { busy(); }
  }
  openFile() {
    const inp = h('input', { type: 'file', accept: IO.OPEN_ACCEPT, style: { display: 'none' } });
    inp.onchange = () => { const f = inp.files[0]; inp.remove(); if (f) this.openFileObj(f); };
    document.body.append(inp); inp.click();
  }
  async openFileObj(f) {
    {
      let wb; const busy = this.busy('Açılıyor: ' + f.name);
      try { wb = await IO.open(f); } catch (e) { busy(); console.error(e); U.alert('Dosya açılamadı: ' + (e.message || e), 'Hata'); return; }
      busy();
      // içe aktarılacak kitabın klasik görünümlü ön izlemesi: onaylanmadan hiçbir şey açılmaz
      if (!await this.confirmWorkbook(wb, '“' + f.name + '” içe aktarılsın mı?')) return;
      await this.saveLocal(); wb.format = wb.format || (/\.json$/i.test(f.name) ? 'xlsx' : wb.format);
      this.docId = this.newId(); LS.set('cur', this.docId); this.vs = {}; this.msel = null; this.attach(wb); this.saveLocal(); U.toast('✓ ' + f.name + ' açıldı');
    }
  }

  // ---------- Görseller (hücreye bağlı resimler) ----------
  // Modern tablo süzülüp sıralanan bir kayıt listesidir (satırlar sayfa sırasında değildir, görselin hücresi tablonun dışında da
  // olabilir); bu yüzden görseller hücrenin üstüne bindirilmez, listenin altındaki "Görseller" şeridinde bağlı hücresiyle gösterilir.
  dropCell(e) { const td = e && e.target && e.target.closest ? e.target.closest('.m-t tbody td[data-r]') : null; return td ? { r: +td.dataset.r, c: +td.dataset.c } : this.hostActive(); }
  addPic() {
    const XP = G.XP; if (!XP || !XP.runCommand) return;
    const a = this.hostActive();
    return XP.runCommand(this.host, 'add pic to ' + X.addr(a.r, a.c), { active: { r: a.r, c: a.c } });
  }
  picEdit(si, im, fn) {
    const wb = this.wb, sh = wb.sheets[si]; if (!sh || !(sh.images || []).includes(im)) return false;
    wb.begin(); wb.snapSheet(si); fn(im, sh); wb.end(); return true;
  }
  picNatural(im) { return new Promise(res => { const el = new Image(); el.onload = () => res({ w: el.naturalWidth || 1, h: el.naturalHeight || 1 }); el.onerror = () => res(null); el.src = im.data; }); }
  // − / +: en-boy oranı korunarak küçült / büyüt (hücreye sığan görsel önce kendi boyutunu alır)
  async picScale(si, im, k) {
    const n = await this.picNatural(im); if (!n) { U.toast('Görsel okunamadı', 'warn'); return; }
    let w = im.w > 0 && im.h > 0 ? im.w : Math.min(n.w, 240), a = n.w / n.h;
    if (im.w > 0 && im.h > 0 && im.stretch) a = im.w / im.h;
    w = Math.round(w * k); if (w < 16 || w / a < 16) { U.toast('Görsel daha fazla küçültülemez'); return; }
    if (w > 1600 || w / a > 1600) { U.toast('Görsel daha fazla büyütülemez (en çok 1600 px)'); return; }
    this.picEdit(si, im, o => { o.w = w; o.h = Math.max(1, Math.round(w / a)); });
  }
  async picSizeDialog(si, im) {
    const sized = im.w > 0 && im.h > 0;
    const v = await U.prompt('Görsel boyutu', sized ? Math.round(im.w) + ' x ' + Math.round(im.h) : '', 'Genişlik x yükseklik (piksel, ör. 240 x 160). Yalnız genişlik yazarsanız oran korunur; boş bırakırsanız görsel hücresine sığdırılır.');
    if (v == null) return;
    const t = String(v).trim();
    if (!t) { this.picEdit(si, im, o => { delete o.w; delete o.h; delete o.stretch; }); return; }
    const m = /^(\d{1,4})(?:\s*(?:x|×|\*|,|;|\s)\s*(\d{1,4}))?(?:\s*px)?$/i.exec(t);
    if (!m) { U.toast('Boyutu “240 x 160” biçiminde yazın', 'warn'); return; }
    let w = Math.max(16, Math.min(1600, +m[1])), hgt = m[2] ? Math.max(16, Math.min(1600, +m[2])) : 0, free = !!m[2];
    if (!hgt) { const n = await this.picNatural(im); hgt = n ? Math.max(1, Math.round(w * n.h / n.w)) : w; }
    this.picEdit(si, im, o => { o.w = w; o.h = hgt; if (free) o.stretch = 1; else delete o.stretch; });
  }
  async picDelete(si, im) {
    if (!await U.confirm('“' + (im.alt || 'Görsel') + '” (' + X.addr(im.row, im.col) + ') silinsin mi? Geri al ile geri gelir.', 'Görseli sil', 'Sil')) return;
    if (this.picEdit(si, im, (o, sh) => { sh.images = sh.images.filter(x => x !== o); })) U.toast('✓ Görsel silindi');
  }
  picView(im) {
    U.dialog({ title: icon('image') + ' ' + U.esc((im.alt || 'Görsel') + ' · ' + X.addr(im.row, im.col)), wide: true, cls: 'm-picdlg', body: h('div', { class: 'm-picview' }, h('img', { src: im.data, alt: im.alt || 'Görsel' })), buttons: [{ text: 'Kapat', kind: 'primary', value: 1 }] });
  }
  viewPics(si) {
    const wb = this.wb, sh = wb.sheets[si]; const list = (sh && sh.images) || []; if (!list.length) return null;
    const wrap = h('section', { class: 'm-card m-pics', 'aria-label': 'Görseller' });
    wrap.append(h('div', { class: 'm-cardhead' }, h('b', { text: 'Görseller' }), h('small', { class: 'm-pics-n', text: list.length + ' görsel · hücreye bağlı, Excel dosyasına da kaydedilir' }), h('div', { class: 'spacer' }),
      h('button', { class: 'btn m-pic-add', html: icon('plus') + '<span>Görsel ekle</span>', onclick: () => this.addPic() })));
    const gal = h('div', { class: 'm-picgrid' });
    for (const im of list) {
      const addr = X.addr(im.row, im.col), sized = im.w > 0 && im.h > 0;
      gal.append(h('figure', { class: 'm-pic', 'data-cell': addr },
        h('button', { class: 'm-pic-thumb', title: 'Büyük göster', 'aria-label': 'Görseli büyük göster', onclick: () => this.picView(im) }, h('img', { src: im.data, alt: im.alt || 'Görsel', loading: 'lazy', draggable: 'false' })),
        h('figcaption', null,
          h('div', { class: 'm-pic-t' }, h('button', { class: 'm-pic-cell', title: 'Bağlı hücreye git', text: addr, onclick: () => this.hostSelect({ r1: im.row, c1: im.col }) }), h('b', { text: im.alt || 'Görsel', title: im.alt || '' })),
          h('div', { class: 'm-pic-acts' },
            h('button', { class: 'ic ghost m-pic-minus', title: 'Küçült', 'aria-label': 'Görseli küçült', text: '−', onclick: () => this.picScale(si, im, 0.8) }),
            h('button', { class: 'm-pic-size', title: 'Boyutu yazarak değiştir', text: sized ? Math.round(im.w) + ' × ' + Math.round(im.h) + ' px' : 'Hücreye sığar', onclick: () => this.picSizeDialog(si, im) }),
            h('button', { class: 'ic ghost m-pic-plus', title: 'Büyüt', 'aria-label': 'Görseli büyüt', text: '+', onclick: () => this.picScale(si, im, 1.25) }),
            h('div', { class: 'spacer' }),
            h('button', { class: 'ic ghost m-pic-del', title: 'Sil', 'aria-label': 'Görseli sil', html: icon('trash'), onclick: () => this.picDelete(si, im) })))));
    }
    wrap.append(gal); return wrap;
  }
  saveMenu() {
    const items = ['xlsx', 'json', 'csv', 'xltx', 'xls', 'ods'].filter(k => IO.FORMATS[k]).map(k => ({ text: IO.FORMATS[k].name + (IO.FORMATS[k].name.includes('.' + IO.FORMATS[k].ext) ? '' : ' (.' + IO.FORMATS[k].ext + ')'), icon: 'file', onClick: () => this.saveAs(k) }));
    items.push({ sep: 1 }, ...this.pdfItems());
    U.menu($('.m-head .m-save') || this.head, items);
  }
  // PDF indir: bu tablo (listede süzgeç / sıralama / arama varsa ekrandaki sırayla, yalnız görünen kayıtlar) ya da bütün tablolar
  pdfItems() {
    const n = this.wb.sheets.length;
    return [
      { text: 'PDF olarak indir: bu tablo', icon: 'file', onClick: () => this.saveAs('pdf', this.pdfOpts()) },
      ...(n > 1 ? [{ text: 'PDF olarak indir: bütün tablolar (' + n + ')', icon: 'file', onClick: () => this.saveAs('pdf', { sheets: 'all' }) }] : []),
      { text: 'Yazdır', icon: 'print', onClick: () => IO.print(this.wb, this.wb.active) }
    ];
  }
  pdfOpts() {
    const vs = this.vsCur, T = this.T;
    if (!T || !T.cols.length || !(vs.q || (vs.filters && vs.filters.length) || vs.sort)) return { sheets: 'active' };
    const wb = this.wb, si = wb.active, rows = [];
    for (let r = 0; r < T.r0; r++) if (!wb.isRowHidden(si, r)) rows.push(r);   // başlık ve üstündekiler
    rows.push(...this.rowsOf(T));
    const d = wb.dims(si); for (let r = T.r2 + 1; r < d.rows; r++) if (!wb.isRowHidden(si, r)) rows.push(r);   // altındaki toplamlar
    U.toast('PDF: ekrandaki süzülmüş / sıralı liste');
    return { sheets: 'active', rows };
  }
  async saveAs(fmt, opts) {
    const F = IO.FORMATS[fmt]; const name = (this.wb.name || 'Excello') + '.' + F.ext; let handle = null;
    if (G.showSaveFilePicker && !isIOS) { try { handle = await G.showSaveFilePicker({ suggestedName: name, types: [{ description: F.name, accept: { [F.mime]: ['.' + F.ext] } }] }); } catch (e) { if (e.name === 'AbortError') return; handle = null; } }
    const busy = this.busy('Hazırlanıyor…'); let res;
    try { res = await IO.save(this.wb, fmt, opts); } catch (e) { busy(); console.error(e); U.alert('Kaydedilemedi: ' + (e.message || e), 'Hata'); return; }
    busy();
    if (handle) { try { const w = await handle.createWritable(); await w.write(res.blob); await w.close(); if (fmt !== 'pdf') { this.wb.name = handle.name.replace(/\.[^.]+$/, ''); this.saveLocal(); this.render(); } U.toast('✓ Kaydedildi: ' + handle.name); return; } catch (e) { console.warn(e); } }
    const file = new File([res.blob], res.name, { type: res.mime });
    const download = () => { const url = URL.createObjectURL(res.blob); const a = h('a', { href: url, download: res.name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000); };
    if (navigator.canShare && navigator.canShare({ files: [file] }) && isMobile()) {
      U.dialog({ title: icon('check') + ' Dosya hazır', body: h('div', { class: 'form' }, h('p', { text: res.name }), h('p', { class: 'hint', text: '“Paylaş” ile Dosyalar uygulamasına kaydedebilir, WhatsApp veya e-posta ile gönderebilirsiniz.' })), buttons: [{ text: 'İndir', onClick: download, value: 1 }, { text: 'Paylaş / Kaydet', kind: 'primary', onClick: () => { navigator.share({ files: [file], title: res.name }).catch(() => { }); }, value: 1 }] });
      return;
    }
    download(); U.toast('✓ İndirildi: ' + res.name);
  }
  async installWorkbook(wb, opts) {
    if (opts && opts.preview && !await this.confirmWorkbook(wb, opts.title || '“' + (wb.name || 'Çalışma') + '” açılsın mı?')) return false;
    await this.saveLocal();
    wb.format = wb.format || 'xlsx';
    this.docId = this.newId(); LS.set('cur', this.docId); this.vs = {};
    this.attach(wb);
    if (!await this.saveLocal()) await U.alert('Yeni çalışma açıldı ancak bu cihaza kaydedilemedi.', 'Yerel kayıt hatası');
    return true;
  }
  async stockSample() { await this.installWorkbook(stockWorkbook(true), { preview: true, title: 'Planlama örneği açılsın mı?' }); }
  async saveTemplate() {
    const name = await U.prompt('Şablonu kaydet', (this.wb.name || 'Çalışma') + ' şablonu', 'Bu cihazda saklanacak şablon adı');
    if (!name || !name.trim()) return;
    const doc = { id: 't' + this.newId(), name: name.trim(), updated: Date.now(), isTemplate: true, data: this.wb.toJSON(), format: this.wb.format || 'xlsx' };
    try { await DB.tx('readwrite', s => s.put(doc)); U.toast('✓ Şablon bu cihaza kaydedildi'); }
    catch (e) { console.error(e); await U.alert('Şablon kaydedilemedi: ' + (e.message || e), 'Hata'); }
  }
  async useTemplate(doc) {
    try {
      const data = clearTemplateInputs(doc.data);
      data.name = (doc.name || data.name || 'Şablon') + ' - Kopya';
      const wb = M.Workbook.fromJSON(data); wb.format = doc.format || 'xlsx';
      await this.installWorkbook(wb, { preview: true, title: '“' + (doc.name || 'Şablon') + '” şablonundan yeni çalışma açılsın mı?' });
    } catch (e) { console.error(e); await U.alert('Şablon açılamadı: ' + (e.message || e), 'Hata'); }
  }
  async showTemplates() {
    let saved;
    try { saved = ((await DB.all()) || []).filter(doc => doc.isTemplate).sort((a, b) => b.updated - a.updated); }
    catch (e) { console.error(e); await U.alert('Şablon listesi okunamadı: ' + (e.message || e), 'Hata'); return; }
    const body = h('div', { class: 'm-template-list' });
    let d;
    const open = async fn => { d.close(); await fn(); };
    const card = (title, desc, buttonText, fn) => h('article', { class: 'm-template-card' },
      h('div', null, h('b', { text: title }), h('p', { text: desc })),
      h('button', { class: 'btn primary', onclick: () => open(fn) }, buttonText));
    body.append(
      card('Stok ve işleme planı', 'Planlanan adetleri ve işlem kayıtlarını girin. Özet sayfası kalan miktarı hesaplar; 200 adedin altı kırmızı görünür.', 'Boş şablonu aç', () => this.installWorkbook(stockWorkbook(false), { preview: true, title: 'Stok ve işleme planı şablonu açılsın mı?' })),
      card('Planlama örneği', '100 adet planlanan KLP-L15-2 ürününün 50 adedi işlendiğinde kalan 50 adet olarak görünür. İkinci ürün de eşik karşılaştırmasını gösterir.', 'Örnek veriyi aç', () => this.stockSample()));
    const save = h('button', { class: 'btn', onclick: () => open(() => this.saveTemplate()) }, 'Açık çalışmayı şablon olarak kaydet');
    body.append(save, h('p', { class: 'm-template-note', text: 'Şablon kopyasında formüller, biçimler ve görseller korunur. İlk satır ve biçimlendirilmiş başlık satırları tutulur; diğer hücrelerdeki sabit giriş değerleri temizlenir. Alt başlıkları korumak için kalın veya renkli biçimlendirin.' }));
    if (saved.length) {
      body.append(h('h3', { class: 'm-template-heading', text: 'Bu cihazda kaydedilen şablonlar' }));
      for (const doc of saved) {
        const row = h('article', { class: 'm-template-card' });
        row.append(h('div', null, h('b', { text: doc.name || 'Şablon' }), h('p', { text: 'Kaydedildi: ' + new Date(doc.updated).toLocaleString('tr-TR') })));
        const actions = h('div', { class: 'm-template-actions' });
        actions.append(h('button', { class: 'btn primary', onclick: () => open(() => this.useTemplate(doc)) }, 'Boş kopya oluştur'),
          h('button', { class: 'btn', onclick: async () => {
            if (!await U.confirm('“' + (doc.name || 'Şablon') + '” şablonu bu cihazdan silinsin mi?', 'Şablonu sil', 'Sil')) return;
            try { await DB.del(doc.id); row.remove(); U.toast('✓ Şablon silindi'); }
            catch (e) { console.error(e); await U.alert('Şablon silinemedi: ' + (e.message || e), 'Hata'); }
          } }, 'Sil'));
        row.append(actions); body.append(row);
      }
    } else body.append(h('p', { class: 'm-template-note', text: 'Henüz kaydedilmiş şablon yok.' }));
    body.append(h('a', { class: 'm-template-source', href: 'https://create.microsoft.com/en-us/templates/excel', target: '_blank', rel: 'noopener noreferrer' }, 'Microsoft Excel şablonlarını incele ↗'),
      h('p', { class: 'm-template-note', text: 'İndirdiğiniz .xlsx dosyalarını Dosya → Dosya aç ile Excello’da düzenleyebilirsiniz. Dış kaynak bağlantısı internet gerektirir.' }));
    d = U.dialog({ title: icon('layers') + ' Şablonlar', body, wide: true, buttons: [{ text: 'Kapat', value: null }] });
  }
  async recent() {
    let list = []; try { list = ((await DB.all()) || []).filter(doc => !doc.isTemplate); } catch (e) { }
    list.sort((a, b) => b.updated - a.updated);
    const body = h('div', { class: 'm-recent' });
    if (!list.length) body.append(h('p', { class: 'hint', text: 'Bu cihazda kayıtlı çalışma yok.' }));
    list.slice(0, 50).forEach(doc => {
      const cur = doc.id === this.docId;
      const row = h('div', { class: 'm-recrow' },
        h('button', { class: 'm-opt', onclick: () => { d.close(); if (cur) return; this.saveLocal(); const wb = M.Workbook.fromJSON(doc.data); wb.format = doc.format || 'xlsx'; this.docId = doc.id; LS.set('cur', doc.id); this.vs = {}; this.attach(wb); } }, h('span', { class: 'm-opt-ic', html: icon('file') }), h('span', null, h('b', { text: (doc.name || 'Çalışma') + (cur ? ' (açık)' : '') }), h('small', { text: new Date(doc.updated).toLocaleString('tr-TR') }))),
        h('button', { class: 'ic m-recdel', html: icon('trash'), title: 'Çalışmayı sil', 'aria-label': 'Çalışmayı sil', onclick: async () => {
          if (!await U.confirm('“' + (doc.name || 'Çalışma') + '” çalışması bu cihazdan tamamen silinsin mi? Bu geri alınamaz. (Daha önce Excel olarak kaydettiğiniz dosyalar silinmez.)', 'Çalışmayı sil', 'Sil')) return;
          try { await DB.del(doc.id); } catch (e) { }
          row.remove(); U.toast(cur ? '✓ Silindi · yerine boş bir çalışma açıldı' : '✓ Silindi');
          // açık çalışma silinince yerine açılan boş çalışma, içine bir şey yazılana kadar kaydedilmez: yoksa listede
          // hemen aynı adla ("Yeni Çalışma (açık)") yeniden görünüp silinmemiş sanılıyordu
          if (cur) { const wb = new M.Workbook(); wb.name = 'Yeni Çalışma'; wb.sheets[0].name = 'Tablo 1'; this.docId = this.newId(); LS.set('cur', this.docId); this.vs = {}; this.attach(wb); this._blankId = this.docId; }
        } }));
      body.append(row);
    });
    const d = U.dialog({ title: icon('layers') + ' Son çalışmalar', body, buttons: [{ text: 'Kapat', value: null }] });
  }
  busy(msg) { const el = h('div', { class: 'busy' }, h('div', { class: 'spin' }), h('span', { text: msg })); document.body.append(el); return () => el.remove(); }
  // büyük çalışmada her tuşta kaydetme: hücre sayısına göre bekle
  scheduleSave() { let n = 0; for (const s of this.wb.sheets) n += s.cells.size; clearTimeout(this._saveT); this._saveT = setTimeout(() => this.saveLocal(), n > 20000 ? 4000 : n > 5000 ? 2000 : 1000); }
  async saveLocal() {
    clearTimeout(this._saveT); if (!this.docId) return false;
    if (this._blankId === this.docId && !this.wb.undoS.length) return false;   // dokunulmamış boş yedek çalışma (bkz. recent)
    try { await DB.put({ id: this.docId, name: this.wb.name || 'Çalışma', updated: Date.now(), data: this.wb.toJSON(), format: this.wb.format || 'xlsx' }); LS.set('cur', this.docId); return true; }
    catch (e) { return false; }
  }
  // örnek kitap: özel komut dili örnekleri (XCMD.sample) — ilk açılışta ve menüden; her zaman AYRI belge
  async sample(opts) {
    opts = opts || {};
    const wb = G.XCMD && G.XCMD.sample ? G.XCMD.sample() : this.basicSample(); wb.format = wb.format || 'xlsx';
    if (opts.boot) { this.docId = this.newId(); LS.set('cur', this.docId); this.vs = {}; this.attach(wb); this.saveLocal(); return true; }
    return this.installWorkbook(wb, { preview: true, title: 'Örnek tablo açılsın mı?' });
  }
  basicSample() {
    // klasik görünümdeki örnekle aynı veriler
    const wb = new M.Workbook(); wb.name = 'Örnek Satış Tablosu'; const s = wb.sheets[0]; s.name = 'Satışlar';
    const rows = [['Tarih', 'Ürün', 'Şehir', 'Adet', 'Birim Fiyat', 'Tutar'], ['04.06.2026', 'Defter', 'Ankara', 12, 45], ['18.06.2026', 'Kalem', 'İzmir', 40, 12.5], ['06.07.2026', 'Çanta', 'Ankara', 3, 650], ['21.07.2026', 'Defter', 'İstanbul', 25, 45], ['05.08.2026', 'Silgi', 'İzmir', 60, 6], ['19.08.2026', 'Çanta', 'İstanbul', 5, 650], ['08.09.2026', 'Kalem', 'Ankara', 30, 12.5], ['24.09.2026', 'Defter', 'İzmir', 18, 45], ['07.10.2026', 'Çanta', 'İzmir', 4, 650], ['20.10.2026', 'Defter', 'Ankara', 30, 45]];
    rows.forEach((row, r) => row.forEach((v, c) => { const pi = typeof v === 'string' ? IO.parseInput(v) : { v }; s.cells.set(M.key(r, c), { v: pi.v, f: null, s: pi.nf ? { nf: pi.nf } : null }); }));
    for (let r = 1; r < rows.length; r++) { s.cells.set(M.key(r, 5), { v: null, f: `D${r + 1}*E${r + 1}`, s: { nf: '#,##0.00 ₺' } }); s.cells.get(M.key(r, 4)).s = { nf: '#,##0.00 ₺' }; }
    const H = '#16a34a';
    for (let c = 0; c < 6; c++) s.cells.get(M.key(0, c)).s = { b: 1, bg: H, fc: '#ffffff', ha: 'center' };
    s.colW = { 0: 100, 1: 96, 2: 96, 3: 70, 4: 110, 5: 120 }; s.freezeR = 1;
    const u = new M.Sheet('Ürünler'); wb.sheets.push(u);
    [['Ürün', 'Kategori', 'Stok', 'Tedarikçi'], ['Defter', 'Kırtasiye', 120, 'Ada Kağıt'], ['Kalem', 'Kırtasiye', 300, 'Mavi Yazı'], ['Çanta', 'Aksesuar', 15, 'Deri Dünyası'], ['Silgi', 'Kırtasiye', 200, 'Mavi Yazı']]
      .forEach((row, r) => row.forEach((v, c) => u.cells.set(M.key(r, c), { v, f: null, s: r ? null : { b: 1, bg: H, fc: '#ffffff', ha: 'center' } })));
    u.colW = { 0: 100, 1: 110, 2: 80, 3: 130 }; u.freezeR = 1; wb.active = 0;
    wb.recalc(); wb.format = 'xlsx';
    return wb;
  }
}

G.addEventListener('DOMContentLoaded', () => { G.app = new Modern(); });
})(window);
