// Excello ana uygulama
(function (G) {
'use strict';
const X = G.XF, M = G.XM, U = G.UI, IO = G.XIO, C = G.XC;
const { h, icon, $, $$ } = U;
const LS = { get(k, d) { try { const v = localStorage.getItem('excello.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('excello.' + k, JSON.stringify(v)); } catch (e) { } } };
const isMobile = () => matchMedia('(pointer: coarse)').matches;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const NF_MENU = [
  ['Genel', null, '1234,5'], ['Sayı', '#,##0.00', '1.234,50'], ['Tam sayı', '#,##0', '1.235'], ['Para (₺)', '#,##0.00 ₺', '1.234,50 ₺'], ['Dolar ($)', '$#,##0.00', '$1.234,50'], ['Euro (€)', '#,##0.00 €', '1.234,50 €'],
  ['Muhasebe (eksi kırmızı)', '#,##0.00 ₺;[Red]-#,##0.00 ₺', '-1.234,50 ₺'], ['Yüzde', '0%', '%12'], ['Yüzde (2 hane)', '0.00%', '12,34%'], ['Kısa tarih', 'dd.mm.yyyy', '30.10.2026'], ['Uzun tarih', 'd mmmm yyyy dddd', '30 Ekim 2026 Cuma'],
  ['Ay ve yıl', 'mmmm yyyy', 'Ekim 2026'], ['Saat', 'hh:mm', '14:30'], ['Tarih ve saat', 'dd.mm.yyyy hh:mm', '30.10.2026 14:30'], ['Bilimsel', '0.00E+00', '1,23E+03'], ['Metin', '@', 'abc']];

// ---------- formül kaydırma yardımcıları (sütuna uygula, Ctrl+Enter, çift tık) ----------
const filledCell = x => !!x && (x.f != null || (x.v != null && x.v !== ''));
const SUMRE = /^(SUM|AVERAGE|COUNTA|COUNT|MIN|MAX)\(\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)\)$/;
// Formüldeki satırı göreli (satırında $ olmayan) tek hücre / tek satırlık aralık başvurularının satırları.
// Çok satırlı aralık (D2:D15) ve satırı sabit başvuru ($D$7, D$7) sayılmaz; başka sayfa (Sayfa2!A7) sayılır.
function rowRefRows(f) {
  const rows = new Set(); let toks; try { toks = X.tokenize(f); } catch (e) { return rows; }
  for (let i = 0; i < toks.length; i++) {
    const a = toks[i];
    if (a.t === 'rows') { if (!a.ar1 && !a.ar2 && a.r1 === a.r2) rows.add(a.r1); continue; }
    if (a.t !== 'ref') continue;
    const b = toks[i + 1] && toks[i + 1].t === ':' && toks[i + 2] && toks[i + 2].t === 'ref' ? toks[i + 2] : null;
    if (b) { i += 2; if (!a.ar && !b.ar && a.r === b.r) rows.add(a.r); continue; }
    if (!a.ar) rows.add(a.r);
  }
  return rows;
}
// X.shiftFormula ile aynı sonucu verir; formül bir kez çözümlenir (20 000 satırda hızlı). Başvuru sayfa dışına çıkarsa null.
function makeShifter(f) {
  let toks; try { toks = X.tokenize(f); } catch (e) { return (dr, dc) => { const g = X.shiftFormula(f, dr, dc || 0); return /#REF!/.test(g) && !/#REF!/.test(f) ? null : g; }; }
  return (dr, dc) => {
    dc = dc || 0; if (!dr && !dc) return f;
    const out = new Array(toks.length);
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k];
      if (t.t === 'ref') { const r = t.ar ? t.r : t.r + dr, c = t.ac ? t.c : t.c + dc; if (r < 0 || c < 0 || r >= X.MAXR || c >= X.MAXC) return null; out[k] = Object.assign({}, t, { r, c }); }
      else if (t.t === 'cols') { const c1 = t.ac1 ? t.c1 : t.c1 + dc, c2 = t.ac2 ? t.c2 : t.c2 + dc; if (c1 < 0 || c2 < 0) return null; out[k] = Object.assign({}, t, { c1, c2 }); }
      else if (t.t === 'rows') { const r1 = t.ar1 ? t.r1 : t.r1 + dr, r2 = t.ar2 ? t.r2 : t.r2 + dr; if (r1 < 0 || r2 < 0) return null; out[k] = Object.assign({}, t, { r1, r2 }); }
      else out[k] = t;
    }
    return X.serialize(out, 'en');
  };
}

// ---------- IndexedDB ----------
const DB = {
  db: null,
  open() { if (this.db) return Promise.resolve(this.db); return new Promise((res, rej) => { let r; try { r = indexedDB.open('excello', 1); } catch (e) { return rej(e); } r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' }); r.onsuccess = () => res(this.db = r.result); r.onerror = () => rej(r.error); }); },
  async tx(mode, fn) { const work = (async () => { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('docs', mode); const st = t.objectStore('docs'); const rq = fn(st); t.oncomplete = () => res(rq && rq.result); t.onerror = () => rej(t.error); }); })(); return Promise.race([work, new Promise((_, rej) => setTimeout(() => rej(new Error('zaman aşımı')), 3000))]); },
  put(d) { return this.tx('readwrite', s => s.put(d)).catch(e => { try { localStorage.setItem('excello.doc.' + d.id, JSON.stringify(d)); } catch (e2) { throw e; } }); },
  get(id) { return this.tx('readonly', s => s.get(id)).then(r => r || JSON.parse(localStorage.getItem('excello.doc.' + id) || 'null')).catch(() => JSON.parse(localStorage.getItem('excello.doc.' + id) || 'null')); }, all() { return this.tx('readonly', s => s.getAll()); }, del(id) { return this.tx('readwrite', s => s.delete(id)); }
};

class App {
  constructor() {
    this.zoom = LS.get('zoom', isMobile() && innerWidth < 700 ? 0.9 : 1);
    this.selectMode = false; this.geoVer = 0;
    this.wb = new M.Workbook();
    this.sel = { r: 0, c: 0, r1: 0, c1: 0, r2: 0, c2: 0 }; this.sels = [];
    this.fInput = $('#fInput'); this.nameBox = $('#nameBox');
    this.applyTheme(LS.get('theme', 'auto'));
    this.grid = new G.XG.Grid(this, $('#gridWrap'));
    this.grid.autoWrap = LS.get('k.autoWrap', true) !== false;   // Görünüm › Metni otomatik kaydır (varsayılan açık)
    this.wiz = new G.XW.Wizards(this);
    this.buildRibbon(); this.bindTop(); this.bindFbar(); this.bindKeys(); this.bindClipboardEvents();
    this.initPanel();
    this.attach(this.wb, true);
    this.boot();
  }
  async boot() {
    const params = new URLSearchParams(location.search);
    const openUrl = params.get('open');
    const makeTemplate = params.get('template') === '1';
    try {
      const id = LS.get('cur', null);
      const doc = id && await DB.get(id);
      if (doc) { const wb = M.Workbook.fromJSON(doc.data); wb.format = doc.format || 'xlsx'; this.docId = id; this.attach(wb); }
      else if (!openUrl && !makeTemplate && G.XCMD) { this.docId = this.newId(); LS.set('welcomed', true); this.attach(this.sampleBook()); this.saveLocal(true); }
      else this.docId = this.newId();
    } catch (e) { console.error(e); this.docId = this.newId(); }
    if (openUrl) this.openFromUrl(openUrl);
    else if (makeTemplate) { LS.set('welcomed', true); this.templateDialog(); }
    else if (!LS.get('welcomed', false)) this.welcome();
    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol) && location.hostname !== 'localhost') navigator.serviceWorker.register('sw.js').catch(() => { });
    addEventListener('beforeunload', () => this.saveLocal(true));
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.saveLocal(true); });
  }
  newId() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  attach(wb, first) {
    const changedFreeze = this.clearLegacySectionFreeze(wb);
    this.wb = wb; wb.listeners = [];
    wb.on(() => this.onChange());
    this.sel = { r: 0, c: 0, r1: 0, c1: 0, r2: 0, c2: 0 }; this.sels = [];
    this.clip = null; this.clipExtra = null; this.fileHandle = wb._handle || null;
    $('#docName').value = wb.name || 'Yeni Çalışma';
    this.refreshSheet();
    if (!first) this.updateUndo();
    if (changedFreeze && this.docId) this.saveLocal(true);
  }
  clearLegacySectionFreeze(wb) {
    let changed = false;
    for (const sh of wb.sheets) {
      if (sh.sectionTemplate || sh.freezeR !== 1) continue;
      const title = sh.merges.find(m => m.r1 === 0 && m.r2 === 0 && m.c1 === 0 && m.c2 > 0);
      if (!title) continue;
      const sections = sh.merges.filter(m => m.r1 > 0 && m.r1 === m.r2 && m.c1 === title.c1 && m.c2 === title.c2);
      if (!sections.some(m => { const cell = sh.cells.get(M.key(m.r1, m.c1)); return cell && typeof cell.v === 'string' && cell.v.trim(); })) continue;
      sh.sectionTemplate = true; sh.freezeR = 0; changed = true;
    }
    return changed;
  }
  onChange() {
    this.syncPic();
    this.grid.geoKey = ''; this.grid.render(); this.renderTabs(); this.onSelChange(); this.renderCharts(); this.scheduleSave(); this.updateUndo();
    if (this.panel) this.panel.refresh();
  }
  updateUndo() { $('#btnUndo').disabled = !this.wb.undoS.length; $('#btnRedo').disabled = !this.wb.redoS.length; }
  refreshSheet() {
    const sh = this.wb.sheet;
    this.grid.extraR = 0; this.grid.extraC = 0; this.grid.geoKey = '';
    this.sel = sh._sel || { r: 0, c: 0, r1: 0, c1: 0, r2: 0, c2: 0 }; this.sels = [];
    this.picSel = null;
    this.grid.geo();
    const sc = this.grid.scroller; sc.scrollLeft = sh._sl || 0; sc.scrollTop = sh._st || 0;
    this.renderTabs(); this.renderCharts(); this.onSelChange(); this.grid.render();
  }
  switchSheet(i) {
    if (i === this.wb.active) return;
    U.closeAutoFilter();   // açık süzgeç kutusu öteki sayfaya uygulanmasın
    // kutu görünümünde başka sayfadan seçerken (Sayfa2!B2) çubuktaki komut çalıştırılmaz
    if (this.grid.editing && !this.grid.canInsertRef() && !(this.fInput && this.fInput._xb && this.fInput._xb.busy && this.fInput._xb.busy())) this.grid.commitEdit();
    const sh = this.wb.sheet; sh._sel = this.sel; sh._sl = this.grid.scroller.scrollLeft; sh._st = this.grid.scroller.scrollTop;
    this.wb.active = i; this.refreshSheet(); this.grid.placeEditor();
  }

  // ---------- seçim ----------
  setSel(s, scroll) {
    const nR = this.grid.nR || 1000, nC = this.grid.nC || 50;
    s.r1 = Math.max(0, s.r1); s.c1 = Math.max(0, s.c1); s.r2 = Math.min(Math.max(s.r2, s.r1), X.MAXR - 1); s.c2 = Math.min(Math.max(s.c2, s.c1), X.MAXC - 1);
    this.sel = s; this.wb.sheet._sel = s; this._tabStart = null;
    if (this.picSel && (s.r !== this.picSel.row || s.c !== this.picSel.col)) this.picSel = null;   // başka hücreye geçildi: görsel seçimi biter
    if (!this._multiOp && this.sels && this.sels.length) this.sels = [];
    if (scroll) this.grid.scrollTo(s.r, s.c);
    this.onSelChange(); this.grid.render();
  }
  selBounds(limit) {
    // tam sütun/satır seçimlerini kullanılan alanla sınırla
    const s = this.sel, d = this.wb.dims(this.wb.active);
    const lr = Math.max(d.rows - 1, limit ? 0 : 0), lc = Math.max(d.cols - 1, 0);
    return { r1: s.r1, c1: s.c1, r2: s.r2 >= (this.grid.nR || 200) - 1 ? Math.max(s.r1, Math.min(s.r2, Math.max(lr, s.r1 + (limit || 0)))) : s.r2, c2: s.c2 >= (this.grid.nC || 30) - 1 ? Math.max(s.c1, Math.min(s.c2, Math.max(lc, s.c1))) : s.c2 };
  }
  // birincil seçim + Ctrl ile eklenen parçalar (sınırlı: tam sütun/satır kullanılan alana kırpılır)
  boundRange(g, limit) {
    const d = this.wb.dims(this.wb.active), nR = this.grid.nR || 200, nC = this.grid.nC || 30;
    const lr = Math.max(d.rows - 1, 0), lc = Math.max(d.cols - 1, 0);
    return { r1: g.r1, c1: g.c1, r2: g.r2 >= nR - 1 ? Math.max(g.r1, Math.min(g.r2, Math.max(lr, g.r1 + (limit || 0)))) : g.r2, c2: g.c2 >= nC - 1 ? Math.max(g.c1, Math.min(g.c2, Math.max(lc, g.c1))) : g.c2 };
  }
  allRanges(bounded, limit) {
    const list = [...(this.sels || []), this.sel];
    return bounded ? list.map(g => this.boundRange(g, limit)) : list.map(g => ({ r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2 }));
  }
  inAnySel(r, c) { return this.allRanges().some(g => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2); }
  isWholeCol() { return this.sel.r1 === 0 && this.sel.r2 >= (this.grid.nR || 200) - 1; }
  isWholeRow() { return this.sel.c1 === 0 && this.sel.c2 >= (this.grid.nC || 30) - 1; }
  refText(s, selSi, baseSi) {
    let t;
    const nR = this.grid.nR || 200, nC = this.grid.nC || 30;
    if (s.r1 === 0 && s.r2 >= nR - 1) t = X.colName(s.c1) + ':' + X.colName(s.c2);
    else if (s.c1 === 0 && s.c2 >= nC - 1) t = (s.r1 + 1) + ':' + (s.r2 + 1);
    else t = s.r1 === s.r2 && s.c1 === s.c2 ? X.addr(s.r1, s.c1) : X.addr(s.r1, s.c1) + ':' + X.addr(s.r2, s.c2);
    if (selSi != null && baseSi != null && selSi !== baseSi) t = X.quoteSheet(this.wb.sheets[selSi].name) + '!' + t;
    return t;
  }
  // Hata kodu olan hücre seçilince sade dille ne olduğunu söyle
  errHint(si, r, c) {
    const v = this.wb.value(si, r, c), key = si + ':' + r + ':' + c;
    if (!X.isErr(v)) { this._errKey = null; return; }
    if (this._errKey === key) return; this._errKey = key;
    const cell = this.wb.cell(si, r, c);
    if (v.code === '#TAŞMA!' && cell && cell._blk) {
      const b = cell._blk, wb = this.wb; const blockers = [];
      for (let i = b.r1; i <= b.r2; i++) for (let j = b.c1; j <= b.c2; j++) { if (i === r && j === c) continue; const o = wb.cell(si, i, j); if (o && ((o.v != null && o.v !== '') || o.f != null)) blockers.push(X.addr(i, j)); }
      const list = blockers.slice(0, 4).join(', ') + (blockers.length > 4 ? ' …' : '');
      U.confirm('Bu hücrenin sonucu bir liste ve aşağıya/yana ' + X.addr(b.r1, b.c1) + ':' + X.addr(b.r2, b.c2) + ' alanına yazılmak istiyor, ama ' + (blockers.length ? list + ' hücresi dolu' : 'başka bir liste o alanı kullanıyor') + '. ' + (blockers.length ? 'Engel olan hücreleri temizleyeyim mi?' : 'Formülü başka bir boş yere taşıyın.'), 'Sonuç için yer yok', blockers.length ? 'Temizle' : 'Tamam').then(ok => {
        if (!ok || !blockers.length) return;
        wb.begin(); for (let i = b.r1; i <= b.r2; i++) for (let j = b.c1; j <= b.c2; j++) { if (i === r && j === c) continue; const o = wb.cell(si, i, j); if (o && ((o.v != null && o.v !== '') || o.f != null)) wb.patchCell(si, i, j, { v: null, f: null }); }
        wb.end(); this.grid.render(); this.onSelChange(); U.toast('✓ Alan temizlendi, liste yerleşti');
      });
      return;
    }
    const msg = { '#DIV/0!': 'Sıfıra bölme var: bölen hücre boş ya da 0.', '#VALUE!': 'Yanlış türde değer: sayı beklenen yerde metin var.', '#N/A': 'Aranan değer bulunamadı.', '#NAME?': 'Tanınmayan işlev ya da ad.', '#REF!': 'Başvurulan hücre silinmiş.', '#NUM!': 'Hesaplanamayan sayı (çok büyük ya da geçersiz).', '#DÖNGÜ!': 'Formül kendi sonucunu kullanıyor (döngü).', '#HESAP!': 'Sonuç boş liste.', '#TAŞMA!': 'Sonuç listesi için yer yok: alttaki/yandaki hücreleri boşaltın.' }[v.code];
    if (msg) U.toast(this.wb.display(si, r, c) + ' → ' + msg);
  }
  onSelChange() {
    const s = this.sel, wb = this.wb, si = wb.active;
    this.nameBox.textContent = s.r1 === s.r2 && s.c1 === s.c2 ? X.addr(s.r, s.c) : this.refText(s);
    if (!this.grid.editing) this.fInput.value = wb.editText(si, s.r, s.c);
    const st = (wb.cell(si, s.r, s.c) || {}).s || {};
    const set = (a, on) => $$(`[data-a="${a}"]`).forEach(b => b.classList.toggle('on', !!on));
    set('b', st.b); set('i', st.i); set('u', st.u); set('st', st.st); set('wrap', st.wrap);
    set('alignL', st.ha === 'left'); set('alignC', st.ha === 'center'); set('alignR', st.ha === 'right');
    set('filter', wb.sheet.filter); set('gridlines', wb.sheet.grid !== false); set('selmode', this.selectMode); set('autoWrap', this.grid.autoWrap);
    this.updateHidChip();
    set('merge', wb.mergeAt(si, s.r, s.c));
    const fs = $('#fsVal'); if (fs) fs.textContent = st.fs || 11;
    this.errHint(si, s.r, s.c);
    this.updateStats();
    if (this.pick && this.pick.active) { const ref = this.refText(s, si, this.pick.baseSi); this.pick.onChange(ref); $('#pickRef').textContent = ref; }
    this.updateFxHint();
    if (this.fbarX && !this.grid.editing) this.fbarX.refresh();
    set('fxtip', U.fxTipOn());
    this.updateFxTip();
  }
  // formül balonu: formüllü tek hücre seçilince üstünde formül (Türkçe, başvurular renkli) + işlev açıklaması; başvurulan aralıklar tabloda aynı renkle çerçevelenir
  fxTipWanted() {
    const g = this.grid, s = this.sel, wb = this.wb, si = wb.active;
    if (!wb || g.editing || !U.fxTipOn() || (this.sels && this.sels.length) || U.topDialog()) return null;
    const m = wb.mergeAt(si, s.r, s.c);
    const one = (s.r1 === s.r2 && s.c1 === s.c2) || (m && m.r1 === s.r1 && m.r2 === s.r2 && m.c1 === s.c1 && m.c2 === s.c2);
    const cell = one ? wb.cell(si, s.r, s.c) : null;
    if (!cell || cell.f == null) return null;
    const key = si + ':' + s.r + ':' + s.c + ':' + cell.f;
    return this._fxOff === key ? null : { key, cell, si, r: s.r, c: s.c };
  }
  updateFxTip() {
    const g = this.grid, w = this.fxTipWanted();
    if (!w) { this.hideFxTip(); return; }
    if (!this.fxTip) {
      this.fxTip = h('div', { class: 'fxtip', role: 'tooltip' });
      this.fxTip.addEventListener('mousedown', e => e.stopPropagation());
      g.wrap.appendChild(this.fxTip);
    }
    if (this._fxKey !== w.key) {
      const info = U.fxInfo(this.wb, w.si, w.cell.f);
      this.fxTip.innerHTML = '';
      const code = h('code', { class: 'fxtip-f', html: info.html });   // balon tıklamayı alttaki hücreye geçirir (pointer-events: none); düzenleme F2 / çift tık
      const x = h('button', { class: 'fxtip-x', type: 'button', title: 'Bu hücrede gizle (hepsini kapatmak: Görünüm › Formül balonu)', 'aria-label': 'Gizle', text: '×' });
      x.onclick = () => { this._fxOff = w.key; this.hideFxTip(); };
      const more = h('button', { class: 'fxtip-more', type: 'button', text: 'Açıkla' });
      more.onclick = () => U.alert(X.addr(w.r, w.c) + ' hücresindeki formül:\n=' + info.disp + '\n\n' + X.describeFormula(w.cell.f) + '\n\nGeçerli sonuç: ' + this.wb.display(w.si, w.r, w.c), 'Formül açıklaması');
      this.fxTip.append(h('div', { class: 'fxtip-top' }, h('span', { class: 'fxtip-fx', text: 'ƒx' }), code, more, x));
      if (info.desc) this.fxTip.append(h('div', { class: 'fxtip-d', html: info.desc }));
      this._fxKey = w.key; this._fxMarks = info.marks;
    }
    this.fxTip.style.display = 'block';
    if (g.refMarks !== this._fxMarks) { g.refMarks = this._fxMarks; g.render(); }
    this.placeFxTip();
  }
  hideFxTip() {
    if (this.fxTip) this.fxTip.style.display = 'none';
    this._fxKey = null;
    const g = this.grid; if (g && !g.editing && this._fxMarks && g.refMarks === this._fxMarks) { g.refMarks = null; g.render(); }
    this._fxMarks = null;
  }
  placeFxTip() {
    const t = this.fxTip; if (!t || t.style.display === 'none') return;
    const g = this.grid, w = this.fxTipWanted();
    if (!w || w.key !== this._fxKey) { this.updateFxTip(); return; }
    if (g.refMarks !== this._fxMarks) { g.refMarks = this._fxMarks; g.render(); }
    const q = g.cellRect(w.r, w.c), hw = g.hw(), hh = g.hh(), W = g.W, H = g.H;
    if (q.y + q.h < hh || q.y > H || q.x + q.w < hw || q.x > W) { t.style.visibility = 'hidden'; return; }
    t.style.visibility = 'visible';
    const tw = t.offsetWidth, th = t.offsetHeight;
    let left = Math.max(hw + 2, Math.min(q.x, W - tw - 8));
    let top = q.y - th - 6; if (top < hh + 2) top = q.y + q.h + 6;   // önce hücrenin üstü, yer yoksa altı
    if (top + th > H - 4) top = Math.max(hh + 2, H - th - 4);
    t.style.left = left + 'px'; t.style.top = top + 'px';
  }
  updateFxHint() {
    const c = this.wb.cell(this.wb.active, this.sel.r, this.sel.c); const b = $('#btnFx');
    b.classList.toggle('has', !!(c && c.f));
  }
  updateStats() {
    const el = $('#stats'); const s = this.sel; const multi = this.sels && this.sels.length;
    if (s.r1 === s.r2 && s.c1 === s.c2 && !multi) { el.innerHTML = ''; return; }
    const wb = this.wb, si = wb.active;
    let sum = 0, n = 0, cnt = 0, mn = Infinity, mx = -Infinity, k = 0; const seen = multi ? new Set() : null;
    for (const g of multi ? this.allRanges(true) : [this.selBounds()])
      for (let r = g.r1; r <= g.r2 && k < 300000; r++) { if (wb.isRowHidden(si, r)) continue; for (let c = g.c1; c <= g.c2; c++, k++) { if (seen) { const kk = r * 20000 + c; if (seen.has(kk)) continue; seen.add(kk); } const v = wb.value(si, r, c); if (v == null || v === '') continue; cnt++; const nf = wb.numFmt(si, r, c); if (typeof v === 'number' && !X.isDateFormat(nf)) { sum += v; n++; if (v < mn) mn = v; if (v > mx) mx = v; } } }
    this.stats = { sum, n, cnt, avg: n ? sum / n : 0, mn, mx };
    const f = v => X.formatValue(v, Math.abs(v) >= 1000 || !Number.isInteger(v) ? '#,##0.##' : '0');
    const parts = multi ? `<span>${this.sels.length + 1} parça</span>` : '';
    el.innerHTML = parts + (n ? `<span>Ortalama: <b>${f(sum / n)}</b></span><span>Say: <b>${cnt}</b></span><span>Toplam: <b>${f(sum)}</b></span>` : `<span>Say: <b>${cnt}</b></span>`);
  }
  moveSel(dir, extend, jump) {
    const s = this.sel, wb = this.wb, si = wb.active;
    // Excel gibi: Tab ile sağa yazılan satırdan sonra Enter, Tab'a başlanan sütunun bir altına döner (A1 Tab B1 Tab C1 Enter → A2)
    if (dir === 'tab' || dir === 'tabL') {
      const t = this._tabStart && this._tabStart.r === s.r && this._tabStart.si === si ? this._tabStart : { r: s.r, c: s.c, si };
      this.moveSel(dir === 'tab' ? 'right' : 'left'); this._tabStart = t; return;
    }
    if (dir === 'enter') {
      const t = this._tabStart; this._tabStart = null;
      if (t && t.si === si && t.r === s.r && s.r1 === s.r2 && s.c1 === s.c2 && t.c !== s.c) { const r = s.r + 1; this.setSel({ r, c: t.c, r1: r, c1: t.c, r2: r, c2: t.c }, true); return; }
      dir = 'down';
    }
    let r = extend ? (s._er ?? s.r) : s.r, c = extend ? (s._ec ?? s.c) : s.c;
    const m = wb.mergeAt(si, r, c);
    const step = (dr, dc) => {
      if (jump) {
        const has = (rr, cc) => wb.value(si, rr, cc) != null;
        let nr = r + dr, nc = c + dc;
        if (!has(r, c) || !has(nr, nc)) { while (nr >= 0 && nc >= 0 && nr < this.grid.nR && nc < this.grid.nC && !has(nr, nc)) { nr += dr; nc += dc; } if (nr < 0 || nc < 0 || nr >= this.grid.nR || nc >= this.grid.nC) { nr -= dr; nc -= dc; } }
        else { while (has(nr + dr, nc + dc) && nr + dr >= 0 && nc + dc >= 0) { nr += dr; nc += dc; } }
        r = Math.max(0, nr); c = Math.max(0, nc); return;
      }
      if (m && !extend) { if (dr > 0) r = m.r2; if (dc > 0) c = m.c2; if (dr < 0) r = m.r1; if (dc < 0) c = m.c1; }
      do { r += dr; c += dc; } while (r > 0 && c > 0 && (dr && wb.isRowHidden(si, r) || dc && wb.isColHidden(si, c)));
      r = Math.max(0, r); c = Math.max(0, c);
    };
    if (dir === 'down') step(1, 0); else if (dir === 'up') step(-1, 0); else if (dir === 'left') step(0, -1); else if (dir === 'right') step(0, 1);
    else if (dir === 'pgdn') r += Math.floor(this.grid.H / 26); else if (dir === 'pgup') r = Math.max(0, r - Math.floor(this.grid.H / 26));
    if (extend) { const n = this.grid.expandMerges({ r: s.r, c: s.c, r1: Math.min(s.r, r), c1: Math.min(s.c, c), r2: Math.max(s.r, r), c2: Math.max(s.c, c) }); n._er = r; n._ec = c; this.setSel(n, false); this.grid.scrollTo(r, c); }
    else { const mm = wb.mergeAt(si, r, c); this.setSel(mm ? { r: mm.r1, c: mm.c1, r1: mm.r1, c1: mm.c1, r2: mm.r2, c2: mm.c2 } : { r, c, r1: r, c1: c, r2: r, c2: c }, true); }
  }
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
  targetRange() { const s = this.sel; if (s.r1 !== s.r2 || s.c1 !== s.c2) return this.selBounds(); return this.currentRegion(s.r, s.c); }
  focusGrid() { const a = document.activeElement; if (a && (a === this.fInput || a.id === 'docName')) a.blur(); }
  closePopups() { U.closePop(); }

  // ---------- düzenleme ----------
  // opts: { raw: komut / def / "to" algılama yok (yapıştırma, Ctrl+Enter), noOffer: "sütuna uygula" teklifi gösterilmez }
  commitInput(si, r, c, text, opts) {
    opts = opts || {};
    { const bc = X.bareCalc && X.bareCalc(text); if (bc) text = bc; }   // I16*J16 → =I16*J16
    const wb = this.wb; const cell = wb.cell(si, r, c); const st = cell && cell.s;
    // = ile başlamayan ve komut olan metin hücreye yazılmaz, komut olarak çalışır (hücreye yazmak için başına ')
    if (!opts.raw && G.XCMD && G.XP && text && text[0] !== '=' && text[0] !== "'" && !G.XCMD.isDef(text) && (G.XCMD.isCommand(text, wb) || (G.XCMD.typoLine && G.XCMD.typoLine(text, wb)) || (G.XFIX && G.XFIX.quickFix(text, wb)) || (G.XP.classify && G.XP.classify(text, wb, true) === 'command'))) {
      this._skipMove = true; const line = text;
      // komutun yazıldığı hücre etkin hücredir: boş ve tablonun dışındaysa sonuç oraya yazılır (list A choose 1,3)
      setTimeout(() => G.XP.runCommand(this.host, line, si === wb.active ? { active: { r, c } } : {}), 0);
      return true;
    }
    if (!opts.raw && G.XCMD && G.XP && G.XCMD.isDef(text) && /:\s*\S/.test(text)) {
      this._skipMove = true; wb.code = G.XP.upsertDef(wb.code || '', text.trim()); wb.dirty = true; wb.emit(); U.toast('✓ Fonksiyon eklendi (Fonksiyonlar sekmesi)'); if (this.panel) this.panel.open('funcs'); return true;
    }
    if (text.startsWith('=') && text.length > 1) {
      // `=D2*E2 to F` · `=D2*E2 to Net rows 5:15`: hücreye yazılmaz, sütuna yazılır (motor: XCMD.formulaTo)
      if (!opts.raw && G.XCMD && G.XCMD.formulaTo) {
        let plan = null; try { plan = G.XCMD.formulaTo(text, wb, si); } catch (e) { plan = { ok: false, error: e.message || String(e) }; }
        if (plan) {
          if (!plan.ok) { U.toast(plan.error, 'warn'); return false; }
          this._skipMove = true;
          setTimeout(() => this.runFormulaTo(si, plan), 0);
          return true;
        }
      }
      let f; try { f = X.toStore(text.slice(1)); X.parse(f); } catch (e) { U.toast('Formülde hata var: ' + e.message, 'warn'); return false; }
      wb.begin(); wb.patchCell(si, r, c, { f, v: null });
      const m = /^([A-Z][A-Z0-9.]*)\(/.exec(f); const fd = m && X.FN[m[1]];
      if (fd && fd.fmt && !(st && st.nf)) wb.setStyle(si, r, c, { nf: fd.fmt });
      wb.end();
      if (!opts.noOffer && !opts.raw) setTimeout(() => this.offerColumn(si, r, c), 0);
      return true;
    }
    let pi = IO.parseInput(text);
    const ownNf = st && st.nf;
    if (ownNf === '@' && pi.v != null && typeof pi.v !== 'string') pi = { v: text };   // Metin biçimli hücre: yazılan olduğu gibi metin kalır (Excel gibi)
    // Yüzde biçimli hücreye yalın sayı: Excel'in "otomatik yüzde girişi" gibi 18 → %18, 0,18 → %18 (önce 18 → %1800 oluyordu)
    if (ownNf && /%/.test(ownNf.replace(/"[^"]*"/g, '')) && pi.nf == null && typeof pi.v === 'number' && Math.abs(pi.v) >= 1) pi = { v: +(pi.v / 100).toPrecision(15), nf: null };
    // Tarih alanı: hücrenin kendi biçimi belirler; biçimsiz hücrede yalnız sütunda üstteki en yakın dolu hücre tarihse
    // (önce sütunda herhangi bir tarih biçimli hücre varsa bütün sütuna sayı yazılamıyordu: metin / yüzde biçimli hücreye bile)
    let dateColumn = false;
    if (ownNf) dateColumn = X.isDateFormat(ownNf);
    else for (let rr = r - 1; rr >= 0; rr--) { const o = wb.cell(si, rr, c); if (!filledCell(o)) continue; dateColumn = !!(o.s && X.isDateFormat(o.s.nf)); break; }
    if (dateColumn && pi.nf == null && X.parseNumLoose(text) != null) { U.toast('Tarih alanına tam tarih girin (GG.AA.YYYY).', 'warn'); return false; }
    const bad = wb.dvCheck(si, r, c, pi.v);
    if (bad) { U.alert(bad + ' (Düzeltin ya da Esc ile vazgeçin.)', 'Kural'); return false; }
    wb.begin(); wb.patchCell(si, r, c, { v: pi.v, f: null });
    if (pi.nf && !(st && st.nf && (X.isDateFormat(st.nf) === X.isDateFormat(pi.nf)))) wb.setStyle(si, r, c, { nf: pi.nf });
    wb.end(); return true;
  }
  // ---------- formülü sütuna / seçime uygulama ----------
  // `=… to Sütun` planını yazar (XCMD.formulaTo planı; üzerine yazma varsa onay)
  runFormulaTo(si, plan) {
    const wb = this.wb;
    const go = () => {
      const n = G.XCMD.applyFormulaTo(wb, si, plan);
      if (!n) return false;
      const rs = plan.cells.map(x => x.r), r1 = Math.min(...rs), r2 = Math.max(...rs);
      if (wb.active !== si) { wb.active = si; this.refreshSheet(); }
      this.setSel({ r: r1, c: plan.col, r1, c1: plan.col, r2, c2: plan.col }, true);
      U.toast('✓ ' + plan.letter + (plan.header ? ' (' + plan.header + ')' : '') + ' sütununda ' + n + ' satıra formül yazıldı' + (plan.skipped ? ' · ' + plan.skipped + ' satır atlandı (başvuru sayfanın dışına çıkıyordu)' : ''));
      return true;
    };
    if (plan.overwrite > 0) return U.confirm(plan.overwrite + ' dolu hücrenin üzerine yazılacak. Devam edilsin mi?', 'Formülü sütuna yaz', 'Üzerine yaz').then(ok => ok ? go() : false);
    return go();
  }
  // Hücrenin içinde bulunduğu tablo: { rows (veri satırları; başlık ve özet hariç), set, hr } ya da null
  colTable(si, r, c) {
    const wb = this.wb;
    if (G.XCMD && G.XCMD.table) {
      let T = null; try { T = G.XCMD.table(wb, si); } catch (e) { T = null; }
      if (T && T.rows.length && c >= T.c0 - 1 && c <= T.c1 + 1 && r >= (T.hr >= 0 ? T.hr : T.start) && r <= T.last) return { rows: T.rows, set: T.rowSet, hr: T.hr };
    }
    return this.regionTable(si, r, c);
  }
  // Sayfanın ilk tablosu değilse: hücrenin çevresindeki bitişik dolu alan (aynı kurallarla başlık / özet satırı ayrılır)
  regionTable(si, r, c) {
    const wb = this.wb, sh = wb.sheets[si]; if (!sh) return null;
    const has = (rr, cc) => rr >= 0 && cc >= 0 && filledCell(sh.cells.get(M.key(rr, cc)));
    let c0 = c, c1 = c; while (c0 > 0 && has(r, c0 - 1)) c0--; while (c1 < X.MAXC - 1 && has(r, c1 + 1)) c1++;
    if (c0 === c1) return null;
    const rowHas = rr => { for (let cc = c0; cc <= c1; cc++) if (has(rr, cc)) return true; return false; };
    let top = r, bot = r; while (top > 0 && rowHas(top - 1)) top--; while (bot < X.MAXR - 1 && rowHas(bot + 1)) bot++;
    let hr = -1;
    if (top < r) { const cs = []; for (let cc = c0; cc <= c1; cc++) if (has(top, cc)) cs.push(cc); if (cs.length && cs.every(cc => { const v = wb.value(si, top, cc); return typeof v === 'string' && v.trim() !== ''; })) hr = top; }
    const rows = [], set = new Set();
    for (let rr = hr >= 0 ? hr + 1 : top; rr <= bot; rr++) {
      let sum = false;
      for (let cc = c0; cc <= c1 && !sum; cc++) { const x = sh.cells.get(M.key(rr, cc)); if (x && x.f != null && x.f.length < 40) { const m = SUMRE.exec(x.f); if (m && m[2] === m[4] && X.colIndex(m[2]) === cc && +m[5] <= rr) sum = true; } }
      if (!sum) { rows.push(rr); set.add(rr); }
    }
    return { rows, set, hr };
  }
  // Bütün sütun seçiminde yazılacak satırlar: sütun ilk tablodaysa onun veri satırları, değilse null (kullanılan alan)
  tableRowsForCol(si, c, cache) {
    if (!cache.T && G.XCMD && G.XCMD.table) { try { cache.T = G.XCMD.table(this.wb, si); } catch (e) { cache.T = null; } }
    const T = cache.T; return T && T.rows.length && c >= T.c0 - 1 && c <= T.c1 + 1 ? T.rows : null;
  }
  // Seçimdeki hücreler (tekrarsız; birleşik alanın yalnız sol üstü; bütün sütun → tablonun veri satırları)
  targetCells(ranges, si) {
    const wb = this.wb, nR = this.grid.nR || 200, nC = this.grid.nC || 30, merged = wb.sheets[si].merges.length > 0;
    const seen = new Set(), out = [], cache = {};
    const add = (r, c) => { const k = r * 20000 + c; if (seen.has(k)) return; seen.add(k); if (merged) { const m = wb.mergeAt(si, r, c); if (m && (m.r1 !== r || m.c1 !== c)) return; } out.push([r, c]); };
    for (const g of ranges) {
      const wholeCol = g.r1 === 0 && g.r2 >= nR - 1, wholeRow = g.c1 === 0 && g.c2 >= nC - 1, b = this.boundRange(g);
      for (let c = b.c1; c <= b.c2; c++) {
        const rows = wholeCol && !wholeRow ? this.tableRowsForCol(si, c, cache) : null;
        if (rows) { for (const r of rows) add(r, c); continue; }
        for (let r = b.r1; r <= b.r2; r++) add(r, c);
      }
    }
    return out;
  }
  // f (r0, c0 hücresine göre) hedef hücrelere kaydırılarak yazılırsa ne olur: { writes:[[r,c,g]], overwrite, bad, same }
  planShifted(si, r0, c0, f, cells) {
    const sh = this.wb.sheets[si], shift = makeShifter(f), writes = []; let overwrite = 0, bad = 0, same = 0;
    for (const [rr, cc] of cells) {
      if (rr === r0 && cc === c0) continue;
      const g = shift(rr - r0, cc - c0); if (g == null) { bad++; continue; }
      const ex = sh.cells.get(M.key(rr, cc));
      if (ex && ex.f === g) { same++; continue; }
      if (filledCell(ex)) overwrite++;
      writes.push([rr, cc, g]);
    }
    return { si, r0, c0, f, writes, overwrite, bad, same };
  }
  // Planı tek geri alma adımıyla yazar; kaynağın sayı biçimi (nf) biçimsiz hedeflere taşınır, diğer stil korunur
  runShifted(plan, label) {
    const wb = this.wb, si = plan.si;
    wb.begin();
    if (plan.source) {
      const st = (wb.cell(si, plan.r0, plan.c0) || {}).s;
      wb.patchCell(si, plan.r0, plan.c0, { f: plan.f, v: null });
      const m = /^([A-Z][A-Z0-9.]*)\(/.exec(plan.f); const fd = m && X.FN[m[1]];
      if (fd && fd.fmt && !(st && st.nf)) wb.setStyle(si, plan.r0, plan.c0, { nf: fd.fmt });
    }
    const src = wb.cell(si, plan.r0, plan.c0), nf = src && src.s && src.s.nf;
    for (const [rr, cc, g] of plan.writes) {
      wb.patchCell(si, rr, cc, { f: g, v: null });
      if (nf) { const x = wb.cell(si, rr, cc); if (!(x.s && x.s.nf)) wb.setStyle(si, rr, cc, { nf }); }
    }
    wb.end();
    const n = plan.writes.length + (plan.source ? 1 : 0);
    U.toast('✓ ' + (label ? label + ': ' : '') + n + ' hücreye formül yazıldı' + (plan.bad ? ' · ' + plan.bad + ' satır atlandı (başvuru sayfanın dışına çıkıyordu)' : '') + (plan.mergedSkip ? ' · ' + plan.mergedSkip + ' birleşik hücre atlandı' : '') + ' · Ctrl+Z geri alır');
    return true;
  }
  confirmShifted(plan, label) {
    if (plan.overwrite > 0) return U.confirm(plan.overwrite + ' dolu hücrenin üzerine yazılır. Devam edilsin mi?', label || 'Formülü uygula', 'Üzerine yaz').then(ok => ok ? this.runShifted(plan, label) : false);
    return this.runShifted(plan, label);
  }
  colLabel(si, T, c) { const v = T && T.hr >= 0 ? this.wb.value(si, T.hr, c) : null; return X.colName(c) + (typeof v === 'string' && v.trim() ? ' (' + v.trim() + ')' : ''); }
  // Sütun planı: tablonun bütün veri satırları (özet hariç), birleşik hücrenin iç kısmı atlanır
  columnPlan(si, r, c, f, includeSource, T) {
    const wb = this.wb, merged = wb.sheets[si].merges.length > 0; let mergedSkip = 0;
    const cells = [];
    for (const rr of T.rows) { if (merged && rr !== r) { const m = wb.mergeAt(si, rr, c); if (m && (m.r1 !== rr || m.c1 !== c)) { mergedSkip++; continue; } } cells.push([rr, c]); }
    const plan = this.planShifted(si, r, c, f, cells);
    plan.mergedSkip = mergedSkip; plan.T = T; plan.source = false;
    if (includeSource) { const ex = wb.cell(si, r, c); plan.source = !(ex && ex.f === f); if (plan.source && filledCell(ex)) plan.overwrite++; }
    plan.count = plan.writes.length + plan.same + 1;
    return plan;
  }
  // Enter sonrası teklif: tablo veri satırına kendi satırına göreli başvurulu formül yazıldıysa
  offerColumn(si, r, c) {
    const wb = this.wb; if (!wb.sheets[si]) return;
    const cell = wb.cell(si, r, c); if (!cell || cell.f == null) return;
    if (!rowRefRows(cell.f).has(r)) return;
    const T = this.colTable(si, r, c); if (!T || !T.set.has(r) || T.rows.length < 2) return;
    const plan = this.columnPlan(si, r, c, cell.f, false, T); if (!plan.writes.length) return;
    this._offer = plan;
    U.toast(this.colLabel(si, T, c) + ' sütunu: formül tablonun diğer satırlarına da yazılsın mı?' + (plan.overwrite ? ' (' + plan.overwrite + ' dolu hücrenin üzerine yazılır)' : ''), null,
      { action: { text: 'Bütün sütuna uygula (' + plan.count + ' satır)' + (plan.overwrite ? ' · ' + plan.overwrite + ' dolu' : ''), onClick: () => this.acceptOffer(plan) } });
  }
  acceptOffer(plan) {
    const wb = this.wb, cell = wb.sheets[plan.si] && wb.cell(plan.si, plan.r0, plan.c0);
    if (!cell || cell.f !== plan.f) { U.toast('Hücre değişmiş; sütuna uygulanmadı', 'warn'); return false; }
    const T = this.colTable(plan.si, plan.r0, plan.c0);
    if (!T || !T.set.has(plan.r0)) { U.toast('Hücre artık bir tablonun veri satırında değil', 'warn'); return false; }
    const p = this.columnPlan(plan.si, plan.r0, plan.c0, plan.f, false, T);
    if (!p.writes.length) { U.toast('Sütun zaten bu formülü içeriyor'); return false; }
    return this.confirmShifted(p, this.colLabel(plan.si, T, plan.c0) + ' sütunu');
  }
  // Panel "Sütuna uygula" / Doldur menüsü: formülü (r, c)'ye yazıp tablonun bütün veri satırlarına uygular.
  // Dönen: true/false ya da (üzerine yazma onayı gerekiyorsa) Promise<boolean>
  applyColumn(si, r, c, text, opts) {
    opts = opts || {};
    text = String(text == null ? '' : text).trim();
    if (!text.startsWith('=') || text.length < 2) { U.toast('Sütuna uygulamak için = ile başlayan formül gerekir', 'warn'); return false; }
    let f; try { f = X.toStore(text.slice(1)); X.parse(f); } catch (e) { U.toast('Formülde hata var: ' + e.message, 'warn'); return false; }
    return this.applyColumnF(si, r, c, f, Object.assign({ includeSource: true }, opts));
  }
  applyColumnF(si, r, c, f, opts) {
    const T = this.colTable(si, r, c);
    if (!T || !T.set.has(r)) { U.toast('Etkin hücre bir tablonun veri satırında değil (başlık, özet satırı ya da tablo dışı)', 'warn'); return false; }
    if (T.rows.length < 2) { U.toast('Tabloda tek veri satırı var; uygulanacak başka satır yok', 'warn'); return false; }
    let rows = rowRefRows(f);
    // kart örnekleri bir örnek satıra göre yazılır (ör. =EĞER(D2>50;…)): etkin satıra taşınır
    if (!rows.has(r) && opts.reanchor && rows.size === 1) { const rt = [...rows][0]; if (T.set.has(rt)) { const g = makeShifter(f)(r - rt, 0); if (g) { f = g; rows = new Set([r]); } } }
    if (!rows.size) { U.toast('Bu formül satıra göre değişmiyor (ör. TOPLA(D2:D15)); her satıra aynısını yazmak anlamsız. Tek hücre için "Hücreye yaz".', 'warn'); return false; }
    const plan = this.columnPlan(si, r, c, f, opts.includeSource, T);
    if (!plan.writes.length && !plan.source) { U.toast('Sütun zaten bu formülü içeriyor'); return true; }
    return this.confirmShifted(plan, this.colLabel(si, T, c) + ' sütunu');
  }
  applyColumnFromActive() {
    const wb = this.wb, si = wb.active, r = this.sel.r, c = this.sel.c, cell = wb.cell(si, r, c);
    if (!cell || cell.f == null) { U.toast('Etkin hücrede formül yok: önce formülü yazın, sonra Sütuna uygula', 'warn'); return false; }
    return this.applyColumnF(si, r, c, cell.f, { includeSource: false });
  }
  // Ctrl+Enter: girdiyi seçili bütün hücrelere yazar (formül etkin hücreye göre kaydırılır). null: bu yol uygulanmaz
  // raw: yapıştırılan metin (komut / def / "to" diye yorumlanmaz)
  commitToSelection(si, r, c, text, raw) {
    const wb = this.wb;
    if (si !== wb.active || !text) return null;
    if (!raw && G.XCMD && text[0] !== '=' && text[0] !== "'" && (G.XCMD.isDef(text) || G.XCMD.isCommand(text, wb) || (G.XCMD.typoLine && G.XCMD.typoLine(text, wb)))) return null;
    if (!raw && text[0] === '=' && G.XCMD && G.XCMD.formulaTo) { try { if (G.XCMD.formulaTo(text, wb, si)) return null; } catch (e) { return null; } }
    const cells = this.targetCells(this.allRanges(), si);
    if (cells.length <= 1) return null;
    // etkin hücre hedeflerde değilse (ör. bütün sütun seçiminde başlık satırı) ona yazılmaz, yalnız kaydırma tabanıdır
    const inTargets = cells.some(([rr, cc]) => rr === r && cc === c);
    let src, n = 0, bad = 0, ruleBad = 0;
    if (inTargets) {
      wb.begin();
      if (!this.commitInput(si, r, c, text, { raw: true })) { wb.end(); return false; }
      src = wb.cell(si, r, c) || {}; n = 1;
    } else if (text.startsWith('=') && text.length > 1) {
      let f; try { f = X.toStore(text.slice(1)); X.parse(f); } catch (e) { U.toast('Formülde hata var: ' + e.message, 'warn'); return false; }
      const m = /^([A-Z][A-Z0-9.]*)\(/.exec(f), fd = m && X.FN[m[1]];
      src = { f, s: fd && fd.fmt ? { nf: fd.fmt } : null }; wb.begin();
    } else { src = { f: null }; wb.begin(); }
    if (src.f != null) {
      const shift = makeShifter(src.f), nf = src.s && src.s.nf;
      for (const [rr, cc] of cells) {
        if (rr === r && cc === c) continue;
        const g = shift(rr - r, cc - c); if (g == null) { bad++; continue; }
        wb.patchCell(si, rr, cc, { f: g, v: null }); n++;
        if (nf) { const x = wb.cell(si, rr, cc); if (!(x.s && x.s.nf)) wb.setStyle(si, rr, cc, { nf }); }
      }
    } else {
      const pi = IO.parseInput(text);
      for (const [rr, cc] of cells) {
        if (rr === r && cc === c) continue;
        if (wb.dvCheck(si, rr, cc, pi.v)) { ruleBad++; continue; }
        const st = (wb.cell(si, rr, cc) || {}).s;
        wb.patchCell(si, rr, cc, { v: pi.v, f: null }); n++;
        if (pi.nf && !(st && st.nf && (X.isDateFormat(st.nf) === X.isDateFormat(pi.nf)))) wb.setStyle(si, rr, cc, { nf: pi.nf });
      }
    }
    wb.end();
    U.toast('✓ ' + n + ' hücreye yazıldı' + (bad ? ' · ' + bad + ' hücre atlandı (başvuru sayfanın dışına çıkıyordu)' : '') + (ruleBad ? ' · ' + ruleBad + ' hücre kurala uymadığı için atlandı' : ''));
    return true;
  }
  // Ctrl ile çoklu seçim: ilk parça formüllü tek hücreyse, formülü diğer parçalara (kaydırarak) uygula
  firstFormulaSource() {
    if (!this.sels || !this.sels.length) return null;
    const g = this.sels[0], wb = this.wb, si = wb.active;
    const m = wb.mergeAt(si, g.r1, g.c1);
    const single = (g.r1 === g.r2 && g.c1 === g.c2) || (m && m.r1 === g.r1 && m.c1 === g.c1 && m.r2 === g.r2 && m.c2 === g.c2);
    if (!single) return null;
    const cell = wb.cell(si, g.r1, g.c1);
    return cell && cell.f != null ? { r: g.r1, c: g.c1, f: cell.f } : null;
  }
  applyFirstToSelected() {
    const src = this.firstFormulaSource(); if (!src) { U.toast('İlk seçilen parça formüllü tek bir hücre olmalı', 'warn'); return false; }
    const si = this.wb.active;
    const cells = this.targetCells([...this.sels.slice(1), this.sel], si).filter(([r, c]) => !(r === src.r && c === src.c));
    if (!cells.length) { U.toast('Formülün uygulanacağı başka hücre seçilmedi'); return false; }
    const plan = this.planShifted(si, src.r, src.c, src.f, cells);
    if (!plan.writes.length) { U.toast(plan.bad ? 'Formül seçilen hücrelere kaydırılamıyor (başvuru sayfanın dışına çıkıyor)' : 'Seçilen hücreler zaten bu formülü içeriyor'); return false; }
    return this.confirmShifted(plan, X.addr(src.r, src.c) + ' formülü');
  }
  // Doldurma tutamacına çift tık: tablonun son veri satırına (tablo dışında: yan sütunun dolu olduğu yere) kadar
  fillHandleDouble() {
    const wb = this.wb, si = wb.active;
    if (this.sels && this.sels.length) { U.toast('Çoklu seçimde çift tıkla doldurma yapılmaz'); return; }
    const s = this.selBounds(); let last = -1;
    const T = this.colTable(si, s.r2, s.c1);
    if (T && T.set.has(s.r2)) { let rr = s.r2; while (T.set.has(rr + 1)) rr++; last = rr; }
    else {
      const sh = wb.sheets[si], has = (rr, cc) => cc >= 0 && filledCell(sh.cells.get(M.key(rr, cc)));
      for (const cc of [s.c1 - 1, s.c2 + 1]) if (has(s.r2 + 1, cc)) { let rr = s.r2 + 1; while (rr < X.MAXR - 1 && has(rr + 1, cc)) rr++; last = rr; break; }
    }
    if (last <= s.r2) { U.toast('Aşağıda doldurulacak satır yok (tablo ya da yan sütun burada bitiyor)'); return; }
    const src = { r1: s.r1, c1: s.c1, r2: s.r2, c2: s.c2 }, dst = { r1: s.r1, c1: s.c1, r2: last, c2: s.c2 };
    this.copyFillHandle(src, dst, '✓ ' + (last - s.r2) + ' satır dolduruldu (' + X.addr(s.r2 + 1, s.c1) + ':' + X.addr(last, s.c2) + ') · Ctrl+Z geri alır');
    this.setSel(Object.assign({ r: this.sel.r, c: this.sel.c }, dst));
  }
  evalFormula(f, t) {
    try { const ast = X.parse(f); let v = X.evaluate(ast, { model: this.wb, si: t.si, r: t.r, c: t.c }); if (X.isRng(v)) v = v.h && v.w ? v.get(0, 0) : X.E('#VALUE!'); return v == null ? 0 : v; }
    catch (e) { return X.isErr(e) ? e : X.E('#NAME?'); }
  }
  applyFormula(si, r, c, f, n, nf, hdr) {
    const wb = this.wb; wb.begin();
    if (hdr) { wb.patchCell(si, hdr.r, hdr.c, { v: hdr.text, f: null }); if (hdr.s) wb.setStyle(si, hdr.r, hdr.c, Object.assign({}, hdr.s, { nf: null })); }
    for (let i = 0; i < (n || 1); i++) {
      wb.patchCell(si, r + i, c, { f: i ? X.shiftFormula(f, i, 0) : f, v: null });
      const st = (wb.cell(si, r + i, c) || {}).s;
      if (nf && !(st && st.nf)) wb.setStyle(si, r + i, c, { nf });
      if (hdr && hdr.band) { const b = (wb.cell(si, r + i, c - 1) || {}).s; if (b && b.bg) wb.setStyle(si, r + i, c, { bg: b.bg }); }
    }
    wb.end();
    if (hdr) { const sh = wb.sheet; if (sh.filter && sh.filter.r1 === hdr.r && sh.filter.c2 === hdr.c - 1) sh.filter.c2 = hdr.c; this.autoFit([c]); this.moveChartsRightOf(si, c); }
    if (wb.active !== si) { wb.active = si; this.refreshSheet(); }
    this.setSel({ r, c, r1: r, c1: c, r2: r + (n || 1) - 1, c2: c }, true);
  }
  // yeni yazılan sütun bir grafiğin altında kalıyorsa grafiği sağa kaydır
  moveChartsRightOf(si, c) {
    const sh = this.wb.sheets[si]; if (!sh.charts.length) return;
    let x0 = 0; for (let k = 0; k < c; k++) x0 += sh.hiddenC.has(k) ? 0 : (sh.colW[k] || G.XG.DEF_W);
    const x1 = x0 + (sh.colW[c] || G.XG.DEF_W);
    const hit = sh.charts.filter(ch => ch.x < x1 && ch.x + ch.w > x0);
    if (!hit.length) return;
    this.wb.begin(); this.wb.snapSheet(si); hit.forEach(ch => { const s2 = sh.charts.find(x => x.id === ch.id); s2.x = x1 + 16; }); this.wb.end();
  }
  forSel(fn, limitRows) {
    const si = this.wb.active;
    if (!this.sels || !this.sels.length) { const g = this.selBounds(limitRows || 0); for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) fn(si, r, c, g); return; }
    const seen = new Set();
    for (const g of this.allRanges(true, limitRows || 0)) for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) { const k = r * 20000 + c; if (seen.has(k)) continue; seen.add(k); fn(si, r, c, g); }
  }
  styleSel(patch) {
    const wb = this.wb; wb.begin();
    const done = new Set();
    this.forSel((si, r, c) => { const m = wb.mergeAt(si, r, c); const rr = m ? m.r1 : r, cc = m ? m.c1 : c; const k = rr * 20000 + cc; if (done.has(k)) return; done.add(k); wb.setStyle(si, rr, cc, typeof patch === 'function' ? patch(wb.cell(si, rr, cc), rr, cc) : patch); }, 100);
    wb.end();
  }
  toggle(prop) { const st = (this.wb.cell(this.wb.active, this.sel.r, this.sel.c) || {}).s || {}; this.styleSel({ [prop]: st[prop] ? null : 1 }); }
  // Temizle: 'all' (Delete / Backspace, "Sil"): içerik + biçim gider, hücre normal boş hücre olur; alanın tamamen kapsadığı renk kuralı,
  // açılır liste, birleşim kalkar; süzgecin (Ctrl+T tablosunun) başlık satırı ya da tamamı silinirse ▾ düğmeleri de kalkar.
  // 'contents': yalnız içerik · 'formats': yalnız biçim (kısmen kesişen renk kuralı kırpılır; opt.clip ile 'all'da da: "Tümünü temizle").
  // Süzgeçte gizli satırlara dokunulmaz (Excel gibi). Ortak iş: wb.clearArea (model.js).
  clearSel(mode, opt) {
    const wb = this.wb, si = wb.active; mode = mode || 'all';
    // seçim kırpılmadan verilir (bütün satır / sütun / sayfa): kural / süzgeç aralığı kullanılan alanın dışına taşabilir
    const nR = this.grid.nR || 200, nC = this.grid.nC || 30;
    const ranges = this.allRanges(false).map(g => ({ r1: g.r1, c1: g.c1, r2: g.r2 >= nR - 1 ? X.MAXR - 1 : g.r2, c2: g.c2 >= nC - 1 ? X.MAXC - 1 : g.c2 }));
    const res = wb.clearArea(si, ranges, Object.assign({ mode, visibleOnly: true, images: true }, opt));
    if (res.filterOff) U.toast('Süzgeç kaldırıldı' + (res.shown ? ' · süzgeçte gizli ' + res.shown + ' satır yeniden göründü' + (res.skipped ? ' (içindeki veri silinmedi)' : '') : ''));
    else if (res.skipped) U.toast('Süzgeçte gizli satırlara dokunulmadı (' + res.skipped + ' hücre); yalnız görünenler temizlendi');
    return res;
  }
  setNF(code) { this.styleSel({ nf: code }); }
  changeDecimals(delta) {
    const wb = this.wb, si = wb.active; const v = wb.value(si, this.sel.r, this.sel.c);
    this.styleSel(cell => {
      let nf = cell && cell.s && cell.s.nf;
      if (!nf || /^General$/i.test(nf)) { const val = cell ? wb.value(si, 0, 0) : null; const g = typeof v === 'number' ? X.fmtGeneral(v) : '0'; const d = (g.split(',')[1] || '').length; const n = Math.max(0, d + delta); return { nf: n ? '0.' + '0'.repeat(n) : '0' }; }
      if (X.isDateFormat(nf)) return {};
      const out = nf.split(';').map(sec => sec.replace(/([0#])(\.([0#]*))?(?![0#.,])/, (m, d0, dot, decs) => { const n = Math.max(0, (decs || '').length + delta); return d0 + (n ? '.' + '0'.repeat(n) : ''); })).join(';');
      return { nf: out };
    });
  }
  fontSize(d) { this.styleSel(cell => { const fs = ((cell && cell.s && cell.s.fs) || 11) + d; return { fs: Math.max(6, Math.min(72, fs)) === 11 ? null : Math.max(6, Math.min(72, fs)) }; }); }
  borders(kind, color) {
    const g = this.selBounds(100); const col = color || this.penColor || '#000000';
    const S = kind === 'thick' ? 'medium' : 'thin';
    this.styleSel((cell, r, c) => {
      const bd = Object.assign({}, cell && cell.s && cell.s.bd); const e = { s: S, c: col };
      if (kind === 'none') return { bd: null };
      if (kind === 'all') { bd.t = bd.b = bd.l = bd.r = e; }
      if (kind === 'outer' || kind === 'thick') { if (r === g.r1) bd.t = e; if (r === g.r2) bd.b = e; if (c === g.c1) bd.l = e; if (c === g.c2) bd.r = e; }
      if (kind === 'bottom' && r === g.r2) bd.b = e; if (kind === 'top' && r === g.r1) bd.t = e;
      if (kind === 'left' && c === g.c1) bd.l = e; if (kind === 'right' && c === g.c2) bd.r = e;
      if (kind === 'double' && r === g.r2) bd.b = { s: 'thick', c: col };
      return { bd: Object.keys(bd).length ? bd : null };
    });
  }
  async merge() {
    const wb = this.wb, si = wb.active, sh = wb.sheet; const g = this.selBounds();
    const inter = sh.merges.filter(m => !(m.r2 < g.r1 || m.r1 > g.r2 || m.c2 < g.c1 || m.c1 > g.c2));
    if (inter.length) { wb.begin(); wb.snapSheet(si); sh.merges = sh.merges.filter(m => !inter.includes(m)); wb.end(); return; }
    if (g.r1 === g.r2 && g.c1 === g.c2) { U.toast('Birleştirmek için birden fazla hücre seçin'); return; }
    let filled = 0; for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (wb.value(si, r, c) != null) filled++;
    if (filled > 1 && !(await U.confirm('Birleştirince yalnızca sol üstteki değer kalır. Devam edilsin mi?', 'Hücreleri birleştir', 'Birleştir'))) return;
    wb.begin(); wb.snapSheet(si);
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (r !== g.r1 || c !== g.c1) { const cell = wb.cell(si, r, c); if (cell) cell.v = cell.f = null; }
    sh.merges.push({ ...g });
    const top = wb.cell(si, g.r1, g.c1); wb.setStyle(si, g.r1, g.c1, { ha: 'center', va: (top && top.s && top.s.va) || null });
    wb.end(); this.setSel(Object.assign({ r: g.r1, c: g.c1 }, g));
  }

  // ---------- satır/sütun ----------
  insertRows(after) { const s = this.selBounds(); const n = s.r2 - s.r1 + 1; this.wb.shift(this.wb.active, 'r', after ? s.r2 + 1 : s.r1, n); }
  insertCols(after) { const s = this.selBounds(); const n = s.c2 - s.c1 + 1; this.wb.shift(this.wb.active, 'c', after ? s.c2 + 1 : s.c1, n); }
  moveColumn(from, to) {
    if (from === to) return;
    if (!this.wb.moveColumn(this.wb.active, from, to)) { U.toast('Sütun taşınamadı; birleştirilmiş alanı veya formülleri kontrol edin.', 'warn'); return; }
    this.setSel({ r: 0, c: to, r1: 0, c1: to, r2: Math.max(this.grid.nR - 1, 0), c2: to });
    U.toast('✓ Sütun taşındı');
  }
  // süzgeç açıkken yalnız görünen satırlar silinir (Excel gibi): aradaki gizli satırlar ve verisi yerinde kalır
  deleteRows() {
    const s = this.selBounds(), wb = this.wb, si = wb.active, sh = wb.sheet;
    // gizli = sayfa süzgeci ya da adlı tablonun süzgeci (make filter to table X)
    const H = new Set([...(sh.filter ? sh.filterR : []), ...wb.tblHidden(si)]), hid = [...H].filter(r => r >= s.r1 && r <= s.r2).length;
    if (!hid) wb.shift(si, 'r', s.r1, -(s.r2 - s.r1 + 1));
    else {
      wb.begin();
      try { for (let r = s.r2; r >= s.r1; r--) { if (wb.isFiltered(si, r)) continue; const e = r; while (r - 1 >= s.r1 && !wb.isFiltered(si, r - 1)) r--; wb.shift(si, 'r', r, -(e - r + 1)); } }
      finally { wb.end(); }
      U.toast('Görünen satırlar silindi · süzgeçte gizli ' + hid + ' satır yerinde kaldı');
    }
    this.setSel({ r: s.r1, c: this.sel.c, r1: s.r1, c1: this.sel.c1, r2: s.r1, c2: this.sel.c2 });
  }
  deleteCols() { const s = this.selBounds(); this.wb.shift(this.wb.active, 'c', s.c1, -(s.c2 - s.c1 + 1)); this.setSel({ r: this.sel.r, c: s.c1, r1: this.sel.r1, c1: s.c1, r2: this.sel.r2, c2: s.c1 }); }
  hide(axis, show) {
    if (axis !== 'r') return show ? this.showCols() : this.hideCols();
    const wb = this.wb, sh = wb.sheet, s = this.selBounds(); wb.begin(); wb.snapSheet(wb.active);
    if (show) { if (s.r1 === s.r2) sh.hiddenR.clear(); else for (let r = s.r1; r <= s.r2; r++) sh.hiddenR.delete(r); } else for (let r = s.r1; r <= s.r2; r++) sh.hiddenR.add(r);
    wb.end();
  }
  // ---------- sütun gizle / göster (gizli küme: sh.hiddenC — modern görünüm de aynı kümeyi okur) ----------
  // seçili sütunlar: birincil seçim + Ctrl ile eklenen parçalar (A, D, G ayrı ayrı seçilebilir)
  selectedCols() { const set = new Set(); for (const g of this.allRanges(true)) for (let c = g.c1; c <= g.c2; c++) set.add(c); return [...set].sort((a, b) => a - b); }
  colsText(cols) { const L = cols.map(c => X.colName(c)); return L.length > 6 ? L.slice(0, 5).join(', ') + ' … (' + L.length + ' sütun)' : L.join(', '); }
  // gizli sütun kümesini değiştirir (geri alınabilir). En az bir dolu sütun görünür kalır (değilse false + uyarı).
  // grp (Sütunlar penceresi): aynı pencerede art arda yapılan değişiklikler TEK geri al adımı olur (Ctrl+Z pencereden öncesine döner).
  setHiddenCols(next, grp) {
    const wb = this.wb, si = wb.active, sh = wb.sheet, d = wb.dims(si);
    if (sh.hiddenC.size === next.size && [...next].every(c => sh.hiddenC.has(c))) return true;
    if (d.cols > 0) { let vis = false; for (let c = 0; c < d.cols && !vis; c++) if (!next.has(c)) vis = true; if (!vis) { U.toast('En az bir sütun görünür kalmalı', 'warn'); return false; } }
    const put = () => { sh.hiddenC.clear(); next.forEach(c => sh.hiddenC.add(c)); };
    if (grp && grp.tx && grp.sh === sh && wb.undoS[wb.undoS.length - 1] === grp.tx && !wb.redoS.length) { put(); wb.dirty = true; this.markGeo(); this.onSelChange(); }
    else { wb.begin(); wb.snapSheet(si); put(); wb.end(); if (grp) { grp.tx = wb.undoS[wb.undoS.length - 1]; grp.sh = sh; } }
    this.selOffHidden();
    return true;
  }
  // etkin hücre gizlenen sütunda kaldıysa en yakın görünen sütuna (önce sağa) geçer
  selOffHidden() {
    const s = this.sel, hc = this.wb.sheet.hiddenC; if (!hc.has(s.c)) return;
    let c = s.c; while (c < X.MAXC - 1 && hc.has(c)) c++;
    if (hc.has(c)) { c = s.c; while (c > 0 && hc.has(c)) c--; }
    const whole = this.isWholeCol();
    this.setSel(whole ? { r: s.r, c, r1: s.r1, r2: s.r2, c1: c, c2: c } : { r: s.r, c, r1: s.r, c1: c, r2: s.r, c2: c });
  }
  hideCols(cols) {
    cols = cols || this.selectedCols(); const next = new Set(this.wb.sheet.hiddenC); cols.forEach(c => next.add(c));
    if (this.setHiddenCols(next)) U.toast(this.colsText(cols) + ' gizlendi · başlıktaki ‹› işaretine ' + (isMobile() ? 'dokununca' : 'tıklayınca') + ' geri gelir');
  }
  // Gizlileri göster: tek sütun seçiliyse bütün gizliler, aralık / parçalar seçiliyse içlerindeki gizliler
  showCols() {
    const sh = this.wb.sheet, cols = this.selectedCols(), next = new Set(sh.hiddenC);
    if (cols.length <= 1) next.clear(); else cols.forEach(c => next.delete(c));
    this.setHiddenCols(next);
  }
  showAllCols() { this.setHiddenCols(new Set()); }
  showGap(g) { const next = new Set(this.wb.sheet.hiddenC); for (let c = g.c1; c <= g.c2; c++) next.delete(c); this.setHiddenCols(next); }
  // Yalnız seçili sütunları göster: seçilmeyen bütün dolu sütunlar gizlenir, çalışılacak sütunlar yan yana kalır
  showOnlyCols() {
    const wb = this.wb, sh = wb.sheet, keep = new Set(this.selectedCols()), d = wb.dims(wb.active);
    let last = d.cols - 1; for (const c of keep) last = Math.max(last, c); for (const c of sh.hiddenC) last = Math.max(last, c);
    const next = new Set(); for (let c = 0; c <= last; c++) if (!keep.has(c)) next.add(c);
    if (this.setHiddenCols(next)) U.toast('Yalnız ' + this.colsText([...keep].sort((a, b) => a - b)) + ' görünüyor · geri getirmek: alttaki “göster” ya da Ctrl+Z');
  }
  colChooser() { const grp = {}; U.colChooser({ wb: this.wb, si: this.wb.active, apply: next => this.setHiddenCols(next, grp), onClose: () => this.focusGrid() }); }
  // durum çubuğunda "N sütun gizli · göster" (gizli sütun yoksa görünmez)
  updateHidChip() {
    let el = this._hidChip; const n = this.wb.sheet.hiddenC.size;
    if (!el) {
      const st = $('#stats'); if (!st || !n) return;
      el = h('div', { class: 'hidchip', role: 'group', 'aria-label': 'Gizli sütunlar' },
        h('button', { class: 'hc-n', type: 'button', title: 'Sütunlar penceresini aç (hangi sütunların görüneceğini seç)', onclick: () => this.colChooser() }),
        h('button', { class: 'hc-show', type: 'button', text: 'göster', title: 'Gizli bütün sütunları göster', onclick: () => this.showAllCols() }));
      st.parentNode.insertBefore(el, st); this._hidChip = el;
    }
    el.style.display = n ? '' : 'none'; if (n) { el.firstChild.innerHTML = icon('eyeOff') + '<span>' + n + ' sütun gizli</span>'; el.firstChild.dataset.n = n; }
  }
  toggleAutoWrap() {
    const g = this.grid; g.autoWrap = !g.autoWrap; LS.set('k.autoWrap', g.autoWrap);
    g.geoKey = ''; g.render(); this.positionCharts(); this.onSelChange();
    U.toast(g.autoWrap ? 'Metni otomatik kaydır açık: sütuna sığmayan yazı alt satıra iner, satır kendiliğinden büyür' : 'Metni otomatik kaydır kapalı: yazı tek satırda (sığmayan kısmı kesilir)');
  }
  // sütun / satır kenarına çift tık (Excel): o sütun / satır içeriğe sığar; birkaç bütün sütun (satır) seçiliyse ve tıklanan kenar
  // seçimin içindeyse seçili hepsi sığar
  fitBorder(h) {
    const s = this.sel;
    if (h.t === 'colB') { const many = this.isWholeCol() && s.c1 !== s.c2 && h.c >= s.c1 && h.c <= s.c2; this.autoFit(many ? range(s.c1, s.c2) : [h.c]); }
    else { const many = this.isWholeRow() && s.r1 !== s.r2 && h.r >= s.r1 && h.r <= s.r2; this.autoFitRows(many ? range(s.r1, s.r2) : [h.r]); }
    this.markGeo && this.markGeo();
  }
  // satır yüksekliğini içeriğe sığdır: yazı boyutu ve kaydırılmış (wrap) / çok satırlı metin; içerik varsayılana sığıyorsa varsayılana döner
  autoFitRows(rows) {
    const wb = this.wb, si = wb.active, sh = wb.sheet, g = this.grid, ctx = g.ctx, d = wb.dims(si), z = g.z || 1;
    wb.begin(); wb.snapSheet(si);
    for (const r of rows) {
      let need = 0;
      for (let c = 0; c < Math.min(d.cols, 2000); c++) {
        const cell = sh.cells.get(M.key(r, c)); if (!cell) continue;
        const m = wb.mergeAt(si, r, c); if (m && m.r1 !== m.r2) continue;
        const t = wb.display(si, r, c); if (!t) continue;
        const st = cell.s || {}, fs = st.fs || 11, lh = fs * 1.25 * 1.25;
        let n = 1;
        if (st.wrap) { ctx.font = g.font(st).replace(/[\d.]+px/, x => (parseFloat(x) / z) + 'px'); let w = 0; if (m) for (let k = m.c1; k <= m.c2; k++) w += sh.hiddenC.has(k) ? 0 : (sh.colW[k] || 88); else w = sh.colW[c] || 88; n = g.wrapLines(t, w - 8).length; }
        need = Math.max(need, n * lh + 6);
      }
      if (need <= 26) delete sh.rowH[r]; else sh.rowH[r] = Math.round(Math.min(409, need));
    }
    wb.end();
  }
  autoFit(cols) {
    const wb = this.wb, si = wb.active, sh = wb.sheet; const ctx = this.grid.ctx; const d = wb.dims(si);
    if (!cols) { const g = this.selBounds(); cols = []; const c2 = this.isWholeRow() || (g.c1 === g.c2 && g.r1 === g.r2) ? Math.max(0, d.cols - 1) : g.c2; for (let c = (g.c1 === g.c2 && g.r1 === g.r2) ? 0 : g.c1; c <= c2; c++) cols.push(c); }
    wb.begin(); wb.snapSheet(si);
    for (const c of cols) {
      let w = 0;
      for (let r = 0; r < Math.min(d.rows, 3000); r++) { const cell = sh.cells.get(M.key(r, c)); if (!cell) continue; if (wb.mergeAt(si, r, c)) continue; const t = wb.display(si, r, c); if (!t) continue; ctx.font = this.grid.font(Object.assign({}, cell.s, { fs: (cell.s && cell.s.fs) || 11 })).replace(/[\d.]+px/, m => (parseFloat(m) / this.zoom) + 'px'); for (const ln of String(t).split('\n')) w = Math.max(w, ctx.measureText(ln).width); }
      if (sh.filter && c >= sh.filter.c1 && c <= sh.filter.c2) w += 20;
      sh.colW[c] = Math.round(Math.max(40, Math.min(480, w + 16)));
    }
    wb.end();
  }

  // ---------- pano ----------
  copy(cut) {
    if (this.sels && this.sels.length) return this.copyMulti(cut);
    const g = this.selBounds(); const wb = this.wb, si = wb.active;
    const whole = this.isWholeSheet();
    const cells = []; const lines = [];
    for (let r = g.r1; r <= g.r2; r++) { const row = [], tl = []; for (let c = g.c1; c <= g.c2; c++) { const cell = wb.cell(si, r, c); row.push(cell ? { v: cell.v, f: cell.f, s: cell.s, cv: wb.value(si, r, c) } : wb.spillAt(si, r, c) ? { v: wb.value(si, r, c), f: null, s: null, cv: wb.value(si, r, c) } : null); let t = wb.display(si, r, c); if (/[\t\n"]/.test(t)) t = '"' + t.replace(/"/g, '""') + '"'; tl.push(t); } cells.push(row); lines.push(tl.join('\t')); }
    const merges = wb.sheet.merges.filter(m => m.r1 >= g.r1 && m.r2 <= g.r2 && m.c1 >= g.c1 && m.c2 <= g.c2).map(m => ({ r1: m.r1 - g.r1, c1: m.c1 - g.c1, r2: m.r2 - g.r1, c2: m.c2 - g.c1 }));
    this.clipData = { si, g, cells, cut, merges }; this.clip = Object.assign({ si }, g); this.clipExtra = null;
    if (whole && !cut) { this.clipData.sheetCopy = M.cloneSheet(wb.sheet); this.sheetClip = this.clipData.sheetCopy; }
    this.clipTSV = lines.join('\n');
    try { navigator.clipboard && navigator.clipboard.writeText(this.clipTSV).catch(() => { }); } catch (e) { }
    this.grid.render(); U.toast(cut ? 'Kesildi — yapıştırılacak yeri seçin' : whole ? 'Tüm sayfa kopyalandı — başka sayfada Ctrl+V ile birebir yapıştırın' : 'Kopyalandı');
    return this.clipTSV;
  }
  isWholeSheet() { const s = this.sel; return s.r1 === 0 && s.c1 === 0 && s.r2 >= (this.grid.nR || 200) - 1 && s.c2 >= (this.grid.nC || 30) - 1; }
  // Excel gibi: parçalar aynı satırlardaysa yan yana, aynı sütunlardaysa alt alta birleştirilir
  copyMulti(cut) {
    if (cut) { U.toast('Kesme birden çok seçimde yapılamaz; kopyalayın ya da tek alan seçin', 'warn'); return ''; }
    const wb = this.wb, si = wb.active; const parts = this.allRanges(true);
    const sameRows = parts.every(g => g.r1 === parts[0].r1 && g.r2 === parts[0].r2), sameCols = parts.every(g => g.c1 === parts[0].c1 && g.c2 === parts[0].c2);
    const free = !sameRows && !sameCols;
    const cellAt = (r, c) => { const cell = wb.cell(si, r, c); const x = cell ? { v: cell.v, f: cell.f, s: cell.s, cv: wb.value(si, r, c) } : wb.spillAt(si, r, c) ? { v: wb.value(si, r, c), f: null, s: null, cv: wb.value(si, r, c) } : null; if (x) { x.r0 = r; x.c0 = c; } return x; };
    const txt = (r, c) => { let t = wb.display(si, r, c); if (/[\t\n"]/.test(t)) t = '"' + t.replace(/"/g, '""') + '"'; return t; };
    const cells = [], lines = []; let box = null;
    if (free) {
      // hizasız parçalar: sınır kutusu içinde yerleşim korunur; seçilmemiş hücreler `undefined` (yapıştırırken dokunulmaz)
      box = { r1: Math.min(...parts.map(g => g.r1)), c1: Math.min(...parts.map(g => g.c1)), r2: Math.max(...parts.map(g => g.r2)), c2: Math.max(...parts.map(g => g.c2)) };
      const d = wb.dims(si); box.r2 = Math.min(box.r2, Math.max(box.r1, d.rows - 1)); box.c2 = Math.min(box.c2, Math.max(box.c1, d.cols - 1));
      const inAny = (r, c) => parts.some(g => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
      for (let r = box.r1; r <= box.r2; r++) { const row = [], tl = []; for (let c = box.c1; c <= box.c2; c++) { if (inAny(r, c)) { row.push(cellAt(r, c)); tl.push(txt(r, c)); } else { row.push(undefined); tl.push(''); } } cells.push(row); lines.push(tl.join('	')); }
    } else if (sameRows) {
      const ps = parts.slice().sort((a, b) => a.c1 - b.c1); const cols = []; ps.forEach(g => { for (let c = g.c1; c <= g.c2; c++) if (!cols.includes(c)) cols.push(c); });
      for (let r = parts[0].r1; r <= parts[0].r2; r++) { cells.push(cols.map(c => cellAt(r, c))); lines.push(cols.map(c => txt(r, c)).join('\t')); }
    } else {
      const ps = parts.slice().sort((a, b) => a.r1 - b.r1); const rows = []; ps.forEach(g => { for (let r = g.r1; r <= g.r2; r++) if (!rows.includes(r)) rows.push(r); });
      for (const r of rows) { const row = [], tl = []; for (let c = parts[0].c1; c <= parts[0].c2; c++) { row.push(cellAt(r, c)); tl.push(txt(r, c)); } cells.push(row); lines.push(tl.join('\t')); }
    }
    const g0 = box || parts[parts.length - 1];
    this.clipData = { si, g: g0, cells, cut: false, merges: [] }; this.clip = Object.assign({ si }, this.sel); this.clipExtra = this.sels.map(g => Object.assign({ si }, g));
    this.clipTSV = lines.join('\n');
    try { navigator.clipboard && navigator.clipboard.writeText(this.clipTSV).catch(() => { }); } catch (e) { }
    this.grid.render(); U.toast(free ? `Kopyalandı (${parts.length} parça, yerleşimi korunarak)` : `Kopyalandı (${parts.length} parça birleştirildi)`);
    return this.clipTSV;
  }
  // ---------- sayfayı birebir kopyala / yapıştır ----------
  copySheet(i) {
    const wb = this.wb; if (i == null) i = wb.active; const sh = wb.sheets[i];
    this.sheetClip = M.cloneSheet(sh);
    const d = wb.dims(i); const lines = [];
    for (let r = 0; r < d.rows; r++) { const tl = []; for (let c = 0; c < d.cols; c++) { let t = wb.display(i, r, c); if (/[\t\n"]/.test(t)) t = '"' + t.replace(/"/g, '""') + '"'; tl.push(t); } lines.push(tl.join('\t')); }
    const tsv = lines.join('\n');
    try { navigator.clipboard && navigator.clipboard.writeText(tsv).catch(() => { }); } catch (e) { }
    this.clipTSV = tsv; this.clipData = { si: i, g: { r1: 0, c1: 0, r2: Math.max(0, d.rows - 1), c2: Math.max(0, d.cols - 1) }, cells: [[null]], cut: false, merges: [], sheetCopy: this.sheetClip };
    U.toast(`«${sh.name}» sayfası kopyalandı — hedef sayfada “Sayfayı Yapıştır” ya da Ctrl+V`);
  }
  async pasteSheet(i, snap) {
    const wb = this.wb; if (i == null) i = wb.active; snap = snap || this.sheetClip;
    if (!snap) { U.toast('Önce bir sayfayı kopyalayın (Sayfayı Kopyala ya da tüm sayfa seçiliyken Ctrl+C)'); return false; }
    const sh = wb.sheets[i];
    if (sh.cells.size && !(await U.confirm(`«${sh.name}» sayfası dolu. Kopyalanan sayfa üzerine yazılsın mı? (Geri alınabilir)`, 'Sayfayı yapıştır', 'Üzerine yaz'))) return false;
    wb.begin(); wb.snapSheet(i);
    const keep = sh.name; Object.assign(sh, M.cloneSheet(snap)); sh.name = keep;
    sh._dimVer = -1; sh._spillVer = -1; sh._cfCache = null; sh._sel = null; wb.ver++;
    wb.end();
    if (wb.active !== i) this.switchSheet(i); else this.refreshSheet();
    this.markGeo(); U.toast(`✓ Sayfa birebir yapıştırıldı: «${keep}»`);
    return true;
  }
  async paste(mode) {
    let txt = null;
    if (!mode || mode === 'normal') { try { if (navigator.clipboard && navigator.clipboard.readText) txt = await navigator.clipboard.readText(); } catch (e) { } }
    // menüden "Yapıştır": panoda metin yok ama resim varsa etkin hücreye görsel olarak eklenir (Ctrl+V ile aynı)
    if ((!mode || mode === 'normal') && !(txt && txt.trim()) && !this.clipData && !this.picClip && navigator.clipboard && navigator.clipboard.read) {
      try {
        const blobs = []; for (const it of await navigator.clipboard.read()) { const ty = it.types.find(t => /^image\//.test(t)); if (ty) blobs.push(await it.getType(ty)); }
        if (blobs.length) { this.addImageFiles(blobs, this.sel.r1, this.sel.c1); return; }
      } catch (e) { }
    }
    this.pasteFrom(txt, mode);
  }
  pasteFrom(txt, mode) {
    if (this.picClip && txt === this.picClip.mark && (!mode || mode === 'normal')) return this.pastePic();
    const norm = s => (s || '').replace(/\r/g, '').replace(/\n$/, '');
    if (txt != null && txt !== '' && (!this.clipData || norm(txt) !== norm(this.clipTSV))) return this.pasteText(txt);
    if (!this.clipData) { U.toast('Panoda yapıştırılacak bir şey yok'); return; }
    if (this.clipData.sheetCopy && (!mode || mode === 'normal') && (this.isWholeSheet() || (this.sel.r1 === 0 && this.sel.c1 === 0 && this.sel.r2 === 0 && this.sel.c2 === 0))) {
      if (this.wb.sheet === this.wb.sheets[this.clipData.si] && this.wb.sheet.name === this.clipData.sheetCopy.name) { U.toast('Aynı sayfaya yapıştırılamaz; başka bir sayfaya geçin'); return; }
      return this.pasteSheet(this.wb.active, this.clipData.sheetCopy);
    }
    const cd = this.clipData, wb = this.wb, si = wb.active; const H = cd.cells.length, W = cd.cells[0].length;
    const s = this.sel; let rows = H, cols = W;
    const tr = mode === 'transpose';
    if (tr) { rows = W; cols = H; }
    const sb = this.selBounds();
    if (H === 1 && W === 1 && !tr && !cd.cut && this.sels && this.sels.length) return this.pasteOneToAll(cd, mode);
    // hedefler: Ctrl ile seçilmiş her parça (kesmede yalnız etkin alan). Hedef, kopyalananın tam katıysa yinelenir (Excel gibi);
    // bütün satır / sütun seçiliyken yalnız tek hücre yinelenir (blok yüzlerce satıra çoğaltılmaz).
    const nR = this.grid.nR || 200, nC = this.grid.nC || 30;
    const parts = !cd.cut && this.sels && this.sels.length ? this.allRanges() : [sb];
    const jobs = parts.map(g => {
      const gh = g.r2 - g.r1 + 1, gw = g.c2 - g.c1 + 1; let rr = rows, cc = cols;
      if (H === 1 && W === 1) { rr = gh; cc = gw; }
      else if (!tr && gh % H === 0 && gw % W === 0 && (gh > H || gw > W) && gh < nR && gw < nC) { rr = gh; cc = gw; }
      return { r1: g.r1, c1: g.c1, rows: rr, cols: cc };
    });
    const pasted = [];
    // kesip yapıştırma (Excel gibi): kesilen alana bakan bütün formüller yeni yere bakar; taşınan formülün dışarıya bakan başvuruları
    // başka sayfaya taşınınca kaynak sayfanın adını alır (önce =C2*D2 hedef sayfanın C2'sine, kesilen Fiyat'a bakan Tutar / TOPLA boşa bakıyordu)
    const mv = cd.cut && !tr && jobs.length === 1 ? { dr: jobs[0].r1 - cd.g.r1, dc: jobs[0].c1 - cd.g.c1 } : null;
    wb.begin();
    let carry = null;
    if (cd.cut) {
      wb.snapSheet(cd.si);
      // kesilen alanın tamamen içindeki renk kuralı / açılır liste / süzgeç (tablo ▾) yeni yere taşınır (Excel gibi); kaynakta kalan
      // birleşim, kapsanan yapı ve biçim wb.clearArea ile temizlenir: kesilen yer normal boş hücreye döner
      const ssh = wb.sheets[cd.si], inside = g => !!g && g.r1 >= cd.g.r1 && g.r2 <= cd.g.r2 && g.c1 >= cd.g.c1 && g.c2 <= cd.g.c2;
      if (mv && wb.sheets[cd.si]) {
        carry = { cf: ssh.cf.filter(x => inside(x.range)), dv: ssh.dv.filter(x => inside(x.range)), filter: inside(ssh.filter) ? ssh.filter : null, hidden: [] };
        ssh.cf = ssh.cf.filter(x => !carry.cf.includes(x)); ssh.dv = ssh.dv.filter(x => !carry.dv.includes(x));
        if (carry.filter) { carry.hidden = [...ssh.filterR].filter(r => r >= cd.g.r1 && r <= cd.g.r2); ssh.filter = null; ssh.filterR = new Set(); }
      }
      wb.clearArea(cd.si, [cd.g], { mode: 'all' });
      if (mv) wb.sheets.forEach((sh, k) => { const ch = []; for (const [key, x] of sh.cells) if (x.f != null) { const nf = this.moveRefs(x.f, k, k, cd.si, cd.g, si, mv.dr, mv.dc); if (nf !== x.f) ch.push([key, nf]); } for (const [key, nf] of ch) wb.patchCell(k, M.kr(key), M.kc(key), { f: nf }); });
    }
    if (mode !== 'values' && mode !== 'formats') wb.snapSheet(si);
    for (const job of jobs) for (let i = 0; i < job.rows; i++) for (let j = 0; j < job.cols; j++) {
      const sr = tr ? j % H : i % H, sc = tr ? i % W : j % W; const src = cd.cells[sr][sc];
      if (src === undefined) continue;   // hizasız çoklu kopyadaki boşluk: hedefe dokunma
      const r = job.r1 + i, c = job.c1 + j; const dst = wb.cell(si, r, c);
      if (mode === 'formats') { wb.patchCell(si, r, c, { s: src && src.s }); continue; }
      if (mode === 'values') { wb.patchCell(si, r, c, { v: src ? (X.isErr(src.cv) ? src.cv.code : src.cv) : null, f: null }); continue; }
      if (!src) { wb.setCell(si, r, c, null); continue; }
      const f = src.f != null ? (cd.cut ? (mv ? this.moveRefs(src.f, cd.si, si, cd.si, cd.g, si, mv.dr, mv.dc) : src.f) : X.shiftFormula(src.f, r - (src.r0 != null ? src.r0 : cd.g.r1 + sr), c - (src.c0 != null ? src.c0 : cd.g.c1 + sc))) : null;
      wb.setCell(si, r, c, { v: src.v, f, s: src.s });
      if (f != null && !cd.cut) pasted.push({ r, c, cv: src.cv });
    }
    const kept = pasted.length ? wb.keepPastedValues(si, pasted) : [];
    if (mode !== 'values' && mode !== 'formats' && cd.merges.length && !tr) { const sh = wb.sheet; for (const job of jobs) for (const m of cd.merges) sh.merges.push({ r1: job.r1 + m.r1, c1: job.c1 + m.c1, r2: job.r1 + m.r2, c2: job.c1 + m.c2 }); }
    if (carry && (carry.cf.length || carry.dv.length || carry.filter)) {
      wb.snapSheet(si); const dsh = wb.sheets[si], { dr, dc } = mv;
      const mvG = g => Object.assign({}, g, { r1: g.r1 + dr, r2: g.r2 + dr, c1: g.c1 + dc, c2: g.c2 + dc });
      const mvRule = x => { const y = JSON.parse(JSON.stringify(x)); y.range = mvG(x.range); if (y.formula) y.formula = this.moveRefs(y.formula, cd.si, si, cd.si, cd.g, si, dr, dc); return y; };
      dsh.cf.push(...carry.cf.map(mvRule)); dsh.dv.push(...carry.dv.map(mvRule)); dsh._cfCache = null;
      if (carry.filter) {
        const f = carry.filter, keys = o => { const out = {}; Object.keys(o || {}).forEach(c => { out[+c + dc] = o[c]; }); return out; };
        dsh.filter = Object.assign(mvG(f), { crit: keys(f.crit), colors: keys(f.colors) });
        dsh.filterR = new Set(carry.hidden.map(r => r + dr));   // sayfada tek süzgeç olur: eskisinin gizledikleri açılır
      }
    }
    wb.end();
    if (cd.cut) { this.clipData = null; this.clip = null; }
    if (jobs.length === 1) { const job = jobs[0]; this.setSel({ r: job.r1, c: job.c1, r1: job.r1, c1: job.c1, r2: job.r1 + job.rows - 1, c2: job.c1 + job.cols - 1 }); }
    else { this.grid.render(); if (!kept.length) U.toast('✓ ' + jobs.length + ' yere yapıştırıldı'); }
    this.keptToast(si, kept);
  }
  // Kesip taşımada formül başvurusu: (fromSi, g) alanına bakan başvuru / aralık (dr, dc) kadar toSi'ye taşınır; formülün sayfası
  // homeOld → homeNew olduysa sayfa adı gereken başvurulara ad eklenir. Değişmediyse aynı metin döner.
  moveRefs(f, homeOld, homeNew, fromSi, g, toSi, dr, dc) {
    let toks; try { toks = X.tokenize(f); } catch (e) { return f; }
    const wb = this.wb, inA = t => t.r >= g.r1 && t.r <= g.r2 && t.c >= g.c1 && t.c <= g.c2;
    let ch = false;
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k];
      if (t.t === 'ref') {
        const nx = toks[k + 1], nx2 = toks[k + 2], rng = nx && nx.t === ':' && nx2 && nx2.t === 'ref';
        const sIdx = t.sheet != null ? wb.sheetIndex(t.sheet) : homeOld; if (sIdx < 0) { if (rng) k += 2; continue; }
        const ends = rng ? [t, nx2] : [t];
        let target = sIdx;
        if (sIdx === fromSi && ends.every(inA)) { ends.forEach(e => { e.r += dr; e.c += dc; }); target = toSi; ch = true; }
        const cur = t.sheet != null ? sIdx : homeNew;
        if (cur !== target) { t.sheet = target === homeNew ? null : wb.sheets[target].name; ch = true; }
        if (rng) k += 2;
      } else if ((t.t === 'cols' || t.t === 'rows') && t.sheet == null && homeNew !== homeOld) { t.sheet = wb.sheets[homeOld].name; ch = true; }
    }
    return ch ? X.serialize(toks, 'en') : f;
  }
  // Formül kayınca boş hücrelere bakacağı için değer olarak yapıştırılanlar: bilgi + tek tıkla "formül olarak yapıştır"
  keptToast(si, kept) {
    if (!kept || !kept.length) return;
    U.toast(`✓ Değerler yapıştırıldı (${kept.length} formül burada boş hücrelere bakıp 0 verecekti)`, { action: { text: 'Formül olarak yapıştır', onClick: () => { const wb = this.wb; wb.begin(); for (const k of kept) wb.patchCell(si, k.r, k.c, { f: k.f, v: null }); wb.end(); this.grid.render(); } } });
  }
  // Kopyalanan TEK hücre + Ctrl ile çoklu seçim: seçili bütün parçalara yapışır (formül her hedefe göre kaydırılır)
  pasteOneToAll(cd, mode) {
    const wb = this.wb, si = wb.active, src = cd.cells[0][0];
    const r0 = src && src.r0 != null ? src.r0 : cd.g.r1, c0 = src && src.c0 != null ? src.c0 : cd.g.c1;
    const cells = this.targetCells(this.allRanges(), si), shift = src && src.f != null ? makeShifter(src.f) : null;
    let n = 0, bad = 0; const pasted = [];
    wb.begin();
    for (const [r, c] of cells) {
      if (mode === 'formats') { wb.patchCell(si, r, c, { s: src && src.s }); n++; continue; }
      if (mode === 'values') { wb.patchCell(si, r, c, { v: src ? (X.isErr(src.cv) ? src.cv.code : src.cv) : null, f: null }); n++; continue; }
      if (!src) { wb.setCell(si, r, c, null); n++; continue; }
      let f = null; if (shift) { f = shift(r - r0, c - c0); if (f == null) { bad++; continue; } }
      wb.setCell(si, r, c, { v: src.v, f, s: src.s }); n++;
      if (f != null) pasted.push({ r, c, cv: src.cv });
    }
    const kept = pasted.length ? wb.keepPastedValues(si, pasted) : [];
    wb.end();
    if (kept.length) return this.keptToast(si, kept);
    U.toast('✓ ' + n + ' hücreye yapıştırıldı' + (bad ? ' · ' + bad + ' hücre atlandı (başvuru sayfanın dışına çıkıyordu)' : ''));
  }
  pasteText(txt) {
    const rows = parseTSV(txt); if (!rows.length) return;
    const wb = this.wb, si = wb.active, s = this.sel;
    if (rows.length === 1 && rows[0].length === 1 && this.sels && this.sels.length) { const t = rows[0][0]; if (this.commitToSelection(si, s.r, s.c, t, true) !== null) return; }
    wb.begin();
    rows.forEach((row, i) => row.forEach((t, j) => { const r = s.r1 + i, c = s.c1 + j; if (t.startsWith('=')) { try { const f = X.toStore(t.slice(1)); X.parse(f); wb.patchCell(si, r, c, { f, v: null }); return; } catch (e) { } } const pi = IO.parseInput(t); wb.patchCell(si, r, c, { v: pi.v, f: null }); if (pi.nf) wb.setStyle(si, r, c, { nf: pi.nf }); }));
    wb.end();
    this.setSel({ r: s.r1, c: s.c1, r1: s.r1, c1: s.c1, r2: s.r1 + rows.length - 1, c2: s.c1 + Math.max(...rows.map(r => r.length)) - 1 });
  }
  bindClipboardEvents() {
    const inField = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable) || U.topDialog(); };
    document.addEventListener('copy', e => { if (inField()) return; e.preventDefault(); const t = this.picSel ? this.copyPic(false) : this.copy(false); e.clipboardData.setData('text/plain', t); });
    document.addEventListener('cut', e => { if (inField()) return; e.preventDefault(); const t = this.picSel ? this.copyPic(true) : this.copy(true); e.clipboardData.setData('text/plain', t); });
    document.addEventListener('paste', e => {
      if (inField()) return;
      const items = e.clipboardData && e.clipboardData.items;
      const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
      // uygulama içinde kopyalanan görsel (boyutu ve adıyla çoğaltılır)
      if (this.picClip && text === this.picClip.mark) { e.preventDefault(); this.pastePic(); return; }
      // panodaki resim (ekran görüntüsü, başka programdan kopyalanan görsel): etkin hücreye eklenir
      const files = items ? Array.from(items).filter(x => x.kind === 'file' && /^image\//i.test(x.type)).map(x => x.getAsFile()).filter(Boolean) : [];
      if (files.length && !(text && text.trim())) { e.preventDefault(); this.addImageFiles(files, this.sel.r1, this.sel.c1); return; }
      e.preventDefault(); this.pasteFrom(text);
    });
  }

  // ---------- doldurma ----------
  fillHandleMenu(src, dst, ev) {
    const at = ev ? { left: ev.clientX, top: ev.clientY, bottom: ev.clientY } : { left: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2 };
    U.menu(at, [
      { text: 'Hücreleri kopyala', icon: 'copy', onClick: () => this.copyFillHandle(src, dst) },
      { text: 'Seri doldur', icon: 'fillDown', onClick: () => this.seriesFillHandle(src, dst) },
      { text: 'Artış / katlama seç…', icon: 'calc', onClick: () => U.seriesDialog((mode, amount) => this.numberSeriesFillHandle(src, dst, mode, amount)) },
      { text: 'Yalnız biçimleri doldur', icon: 'fill', onClick: () => {
        const wb = this.wb, si = wb.active;
        const vertical = dst.r1 !== src.r1 || dst.r2 !== src.r2;
        wb.begin();
        if (vertical) for (let r = dst.r1; r <= dst.r2; r++) for (let c = src.c1; c <= src.c2; c++) {
          if (r >= src.r1 && r <= src.r2) continue;
          const offset = r < src.r1 ? src.r1 - r : r - src.r1;
          const sr = src.r1 + (offset % (src.r2 - src.r1 + 1));
          const sc = wb.cell(si, sr, c);
          wb.patchCell(si, r, c, { s: sc && sc.s ? { ...sc.s } : null });
        } else for (let r = src.r1; r <= src.r2; r++) for (let c = dst.c1; c <= dst.c2; c++) {
          if (c >= src.c1 && c <= src.c2) continue;
          const offset = c - src.c1;
          const sc = wb.cell(si, r, src.c1 + (offset % (src.c2 - src.c1 + 1)));
          wb.patchCell(si, r, c, { s: sc && sc.s ? { ...sc.s } : null });
        }
        wb.end(); U.toast('✓ Biçimler dolduruldu');
      } }
    ]);
  }
  copyFillHandle(src, dst, msg) {
    const wb = this.wb, si = wb.active;
    const vertical = dst.r1 !== src.r1 || dst.r2 !== src.r2;
    wb.begin();
    if (vertical) {
      const h = src.r2 - src.r1 + 1;
      for (let c = src.c1; c <= src.c2; c++) {
        for (let r = dst.r1; r <= dst.r2; r++) {
          if (r >= src.r1 && r <= src.r2) continue;
          const sr = src.r1 + ((r - src.r1) % h + h) % h;
          const sc = wb.cell(si, sr, c);
          wb.setCell(si, r, c, sc ? { v: sc.v, f: sc.f != null ? X.shiftFormula(sc.f, r - sr, 0) : null, s: sc.s } : null);
        }
      }
    } else {
      const w = src.c2 - src.c1 + 1;
      for (let r = src.r1; r <= src.r2; r++) for (let c = dst.c1; c <= dst.c2; c++) {
        if (c >= src.c1 && c <= src.c2) continue;
        const sc = src.c1 + ((c - src.c1) % w + w) % w;
        const cell = wb.cell(si, r, sc);
        wb.setCell(si, r, c, cell ? { v: cell.v, f: cell.f != null ? X.shiftFormula(cell.f, 0, c - sc) : null, s: cell.s } : null);
      }
    }
    wb.end(); U.toast(msg || '✓ Hücreler kopyalandı');
  }
  seriesFillHandle(src, dst) {
    const wb = this.wb, si = wb.active;
    const vertical = dst.r1 !== src.r1 || dst.r2 !== src.r2;
    wb.begin();
    if (vertical) {
      for (let c = src.c1; c <= src.c2; c++) {
        const cells = range(src.r1, src.r2).map(r => wb.cell(si, r, c));
        const nf = wb.numFmt(si, src.r1, c);
        const gen = seriesGen(cells, nf);
        for (let r = dst.r1; r <= dst.r2; r++) {
          if (r >= src.r1 && r <= src.r2) continue;
          const i = r - src.r1;
          const sourceIndex = ((i % cells.length) + cells.length) % cells.length, source = cells[sourceIndex], sourceRow = src.r1 + sourceIndex;
          if (source && source.f != null) wb.setCell(si, r, c, { v: null, f: X.shiftFormula(source.f, r - sourceRow, 0), s: source.s });
          else if (cells.some(cell => cell && cell.f != null)) wb.setCell(si, r, c, source ? { v: source.v, f: null, s: source.s } : null);
          else wb.setCell(si, r, c, { v: gen(i), f: null, s: source ? source.s : null });
        }
      }
    } else {
      for (let r = src.r1; r <= src.r2; r++) {
        const cells = range(src.c1, src.c2).map(c => wb.cell(si, r, c));
        const nf = wb.numFmt(si, r, src.c1);
        const gen = seriesGen(cells, nf);
        for (let c = dst.c1; c <= dst.c2; c++) {
          if (c >= src.c1 && c <= src.c2) continue;
          const i = c - src.c1;
          const sourceIndex = ((i % cells.length) + cells.length) % cells.length, source = cells[sourceIndex], sourceCol = src.c1 + sourceIndex;
          if (source && source.f != null) wb.setCell(si, r, c, { v: null, f: X.shiftFormula(source.f, 0, c - sourceCol), s: source.s });
          else if (cells.some(cell => cell && cell.f != null)) wb.setCell(si, r, c, source ? { v: source.v, f: null, s: source.s } : null);
          else wb.setCell(si, r, c, { v: gen(i), f: null, s: source ? source.s : null });
        }
      }
    }
    wb.end(); U.toast('✓ Seri dolduruldu');
  }
  numberSeriesFillHandle(src, dst, mode, amount) {
    const wb = this.wb, si = wb.active, vertical = dst.r1 !== src.r1 || dst.r2 !== src.r2;
    const lines = vertical ? range(src.c1, src.c2) : range(src.r1, src.r2);
    for (const line of lines) {
      const positions = vertical ? range(src.r1, src.r2) : range(src.c1, src.c2);
      const cells = positions.map(p => wb.cell(si, vertical ? p : line, vertical ? line : p));
      if (!cells.length || cells.some(cell => !cell || cell.f != null || typeof cell.v !== 'number')) { U.toast('Özel sayı serisi için başlangıç hücreleri sayı olmalı', 'warn'); return; }
      const targets = vertical ? range(dst.r1, dst.r2) : range(dst.c1, dst.c2), base = cells[0].v;
      if (targets.some(p => { const i = p - positions[0], v = mode === 'multiply' ? base * Math.pow(amount, i) : base + amount * i; return !Number.isFinite(v); })) { U.toast('Bu artış seçimi çok büyük bir sayı oluşturuyor', 'warn'); return; }
    }
    wb.begin();
    for (const line of lines) {
      const positions = vertical ? range(src.r1, src.r2) : range(src.c1, src.c2);
      const cells = positions.map(p => wb.cell(si, vertical ? p : line, vertical ? line : p));
      const base = cells[0].v;
      const targets = vertical ? range(dst.r1, dst.r2) : range(dst.c1, dst.c2);
      for (const p of targets) {
        if (p >= positions[0] && p <= positions[positions.length - 1]) continue;
        const index = p - positions[0], source = cells[((index % cells.length) + cells.length) % cells.length];
        const value = mode === 'multiply' ? base * Math.pow(amount, index) : base + amount * index;
        const rounded = +value.toPrecision(15);
        wb.setCell(si, vertical ? p : line, vertical ? line : p, { v: rounded, f: null, s: source.s });
      }
    }
    wb.end(); U.toast(mode === 'multiply' ? '✓ Sayılar katlanarak dolduruldu' : '✓ Artışlı sayı serisi dolduruldu');
  }
  autofill(src, dst) {
    if (dst.r1 === src.r1 && dst.r2 === src.r2 && dst.c1 === src.c1 && dst.c2 === src.c2) return;
    const wb = this.wb, si = wb.active; wb.begin();
    if (dst.r2 < src.r2 && dst.r1 === src.r1 && dst.c1 === src.c1 && dst.c2 === src.c2) { for (let r = dst.r2 + 1; r <= src.r2; r++) for (let c = src.c1; c <= src.c2; c++) wb.patchCell(si, r, c, { v: null, f: null }); wb.end(); return; }
    const vertical = dst.r1 !== src.r1 || dst.r2 !== src.r2;
    const lines = vertical ? range(src.c1, src.c2) : range(src.r1, src.r2);
    for (const ln of lines) {
      const seq = (vertical ? range(src.r1, src.r2) : range(src.c1, src.c2)).map(p => { const r = vertical ? p : ln, c = vertical ? ln : p; return { pos: p, cell: wb.cell(si, r, c) }; });
      const L = seq.length; const start = vertical ? src.r1 : src.c1, end = vertical ? src.r2 : src.c2;
      const tgt = vertical ? range(dst.r1, dst.r2) : range(dst.c1, dst.c2);
      const gen = seriesGen(seq.map(x => x.cell), (vertical ? wb.numFmt(si, src.r1, ln) : wb.numFmt(si, ln, src.c1)));
      for (const p of tgt) {
        if (p >= start && p <= end) continue;
        const i = p - start; const k = ((i % L) + L) % L; const sc = seq[k].cell;
        const r = vertical ? p : ln, c = vertical ? ln : p;
        if (!sc) { wb.setCell(si, r, c, null); continue; }
        if (sc.f != null) { wb.setCell(si, r, c, { f: X.shiftFormula(sc.f, vertical ? p - seq[k].pos : 0, vertical ? 0 : p - seq[k].pos), v: null, s: sc.s }); continue; }
        wb.setCell(si, r, c, { v: gen(i), f: null, s: sc.s });
      }
    }
    wb.end();
  }
  fill(dir) {
    const g = this.selBounds(); if (dir === 'down' && g.r1 === g.r2 || dir === 'right' && g.c1 === g.c2) { U.toast('Doldurmak için birden çok hücre seçin'); return; }
    if (dir === 'series') { const src = this.sel.r2 > this.sel.r1 ? { r1: g.r1, c1: g.c1, r2: Math.min(g.r1 + 1, g.r2), c2: g.c2 } : { r1: g.r1, c1: g.c1, r2: g.r2, c2: Math.min(g.c1 + 1, g.c2) }; const wb = this.wb; const two = this.sel.r2 > this.sel.r1 ? typeof wb.value(wb.active, g.r1 + 1, g.c1) === 'number' : typeof wb.value(wb.active, g.r1, g.c1 + 1) === 'number'; if (!two) { if (this.sel.r2 > this.sel.r1) src.r2 = g.r1; else src.c2 = g.c1; } this.autofill(src, g, true); return; }
    const src = dir === 'down' ? { r1: g.r1, c1: g.c1, r2: g.r1, c2: g.c2 } : { r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c1 };
    const wb = this.wb, si = wb.active; wb.begin();
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
      if (r <= src.r2 && c <= src.c2) continue; const sr = dir === 'down' ? src.r1 : r, sc = dir === 'down' ? c : src.c1; const s = wb.cell(si, sr, sc);
      wb.setCell(si, r, c, s ? { v: s.v, f: s.f != null ? X.shiftFormula(s.f, r - sr, c - sc) : null, s: s.s } : null);
    }
    wb.end();
  }

  // ---------- sıralama / filtre ----------
  detectHeader(g) {
    const wb = this.wb, si = wb.active; if (g.r2 <= g.r1) return false;
    const f = wb.sheet.filter; if (f && f.r1 === g.r1) return true;
    let txt = 0, nonTxt2 = 0;
    for (let c = g.c1; c <= g.c2; c++) { const a = wb.value(si, g.r1, c), b = wb.value(si, g.r1 + 1, c); if (typeof a === 'string') txt++; if (b != null && typeof b !== 'string') nonTxt2++; }
    const st = (wb.cell(si, g.r1, g.c1) || {}).s;
    return txt === g.c2 - g.c1 + 1 && (nonTxt2 > 0 || (st && st.b));
  }
  isTotalRow(si, r, c1, c2) {
    const sh = this.wb.sheets[si];
    for (let c = c1; c <= c2; c++) { const x = sh.cells.get(M.key(r, c)); if (x && x.f != null && x.f.length < 40) { const m = SUMRE.exec(x.f); if (m && m[2] === m[4] && X.colIndex(m[2]) === c && +m[5] <= r) return true; } }
    return false;
  }
  sort(keys, g, header) {
    const wb = this.wb, si = wb.active;
    g = g || this.targetRange(); if (header == null) header = this.detectHeader(g);
    const r0 = header ? g.r1 + 1 : g.r1;
    // alttaki toplam / özet satırı (=TOPLA(D2:D9) gibi kendi sütununun üstünü toplayan) sıralamaya katılmaz: önce Z→A'da en üste çıkıp #BAŞV! oluyordu
    g = Object.assign({}, g); while (g.r2 > r0 && this.isTotalRow(si, g.r2, g.c1, g.c2)) g.r2--;
    if (r0 >= g.r2 + (header ? 1 : 0)) return;
    const rows = []; for (let r = r0; r <= g.r2; r++) { const cells = []; for (let c = g.c1; c <= g.c2; c++) { const x = wb.cell(si, r, c); cells.push(x ? { v: x.v, f: x.f, s: x.s } : null); } rows.push({ r, cells, keys: keys.map(k => wb.value(si, r, k.c)) }); }
    rows.sort((a, b) => { for (let i = 0; i < keys.length; i++) { const x = a.keys[i], y = b.keys[i]; const ex = x == null || x === '', ey = y == null || y === ''; if (ex || ey) { if (ex && ey) continue; return ex ? 1 : -1; } const c = X.cmp(x, y); if (c) return keys[i].asc ? c : -c; } return a.r - b.r; });
    wb.begin();
    rows.forEach((row, i) => { const r = r0 + i; row.cells.forEach((x, j) => { const c = g.c1 + j; wb.setCell(si, r, c, x ? { v: x.v, f: x.f != null ? X.shiftFormula(x.f, r - row.r, 0) : null, s: x.s } : null); }); });
    // süzgeç açıkken satırlar yer değiştirdi: gizli satırlar yeni yerlerine göre yeniden hesaplanır (yoksa yanlış satırlar gizli kalıyordu)
    if (wb.sheet.filter && Object.keys(wb.sheet.filter.crit || {}).length) { wb.snapSheet(si); wb.recalc(); this.applyFilter(); }
    wb.end(); U.toast('Sıralandı');
  }
  quickSort(asc) { const g = this.targetRange(); this.sort([{ c: this.sel.c, asc }], g); }
  sortDialog() {
    const g = this.targetRange(); const wb = this.wb, si = wb.active; let header = this.detectHeader(g);
    const colName = c => header ? (wb.display(si, g.r1, c) || X.colName(c)) + ' (' + X.colName(c) + ')' : 'Sütun ' + X.colName(c);
    const body = h('div', { class: 'form' }); const keysBox = h('div');
    const hdr = h('input', { type: 'checkbox', checked: header }); const mkSel = () => { const s = h('select', { class: 'inp' }); for (let c = g.c1; c <= g.c2; c++) s.append(h('option', { value: c, text: colName(c) })); return s; };
    const rows = [];
    const addKey = c => { const s = mkSel(); s.value = c; const o = h('select', { class: 'inp' }, h('option', { value: '1', text: 'A → Z / Küçükten büyüğe' }), h('option', { value: '0', text: 'Z → A / Büyükten küçüğe' })); const row = h('div', { class: 'frow two' }, h('label', { class: 'lbl', text: rows.length ? 'Sonra şuna göre' : 'Şuna göre sırala' }), h('div', { class: 'pair' }, s, o)); rows.push({ s, o }); keysBox.append(row); };
    addKey(this.sel.c);
    body.append(h('p', { class: 'hint', text: `Alan: ${this.refText(g)}` }), h('label', { class: 'chk' }, hdr, ' İlk satır başlık'), keysBox, h('button', { class: 'btn ghost add', html: icon('plus') + ' Düzey ekle', onclick: () => addKey(g.c1) }));
    U.dialog({ title: icon('sortA') + ' Sırala', body, buttons: [{ text: 'Vazgeç', value: 0 }, { text: 'Sırala', kind: 'primary', onClick: () => { this.sort(rows.map(x => ({ c: +x.s.value, asc: x.o.value === '1' })), g, hdr.checked); }, value: 1 }] });
  }
  toggleFilter() {
    const wb = this.wb, sh = wb.sheet; wb.begin(); wb.snapSheet(wb.active);
    U.closeAutoFilter();
    if (sh.filter) { const n = Object.keys(sh.filter.crit || {}).length + Object.keys(sh.filter.colors || {}).length; sh.filter = null; sh.filterR.clear(); U.toast(n ? 'Süzgeç kapatıldı: ' + n + ' süzgeç kaldırıldı' : 'Süzgeç kapatıldı'); }
    else { const g = this.targetRange(); sh.filter = { r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2, crit: {} }; U.toast('Başlıklardaki ▾ düğmelerine dokunarak filtreleyin (Alt+↓)'); }
    wb.end();
  }
  applyFilter() {
    const wb = this.wb, si = wb.active, sh = wb.sheet, f = sh.filter; sh.filterR = new Set(); if (!f) return;
    const d = wb.dims(si); f.r2 = Math.max(f.r2, d.rows - 1);
    const cols = Object.keys(f.colors || {}).filter(c => f.colors[c]);
    for (let r = f.r1 + 1; r <= f.r2; r++) {
      let hide = false;
      for (const c in f.crit) { const set = f.crit[c]; if (!set) continue; if (!set.includes(wb.display(si, r, +c))) { hide = true; break; } }
      // renge göre süz: ekranda görünen dolgu / yazı rengi (renk kuralı + hücre biçimi)
      if (!hide) for (const c of cols) { const x = f.colors[c]; if (wb.shownColor(si, r, +c, x.kind) !== (x.val || null)) { hide = true; break; } }
      if (hide) sh.filterR.add(r);
    }
  }
  // Excel "Yeniden uygula": ölçütler aynı kalır, satırlar bugünkü değerlere göre yeniden süzülür (hücre düzenlemesi satırı kendiliğinden gizlemez)
  reapplyFilter() {
    const wb = this.wb, sh = wb.sheet; U.closeAutoFilter();
    if (!sh.filter) { U.toast('Süzgeç kapalı: önce Ctrl+Shift+L', 'warn'); return; }
    wb.begin(); wb.snapSheet(wb.active); this.applyFilter(); wb.end(); U.toast('Süzgeç yeniden uygulandı');
  }
  // ▾ süzgeç kutusu (UI.autoFilter, modernle ortak): başlık hücresinin ALTINDA açılır. Listede yalnız ÖTEKİ sütunların
  // süzgeçlerinden geçen satırların değerleri (Excel gibi); işaretliler bu sütunun ölçütü (yoksa hepsi)
  openFilter(c, tbl) {
    if (tbl) {   // adlı tablonun kendi süzgeci (make filter to table X): ui.js tblFilter, modernle ortak
      const si0 = this.wb.active, t0 = (this.wb.sheet.tables || []).find(q => q.name === tbl); if (!t0) return;
      const anchor = () => { const t = (this.wb.sheets[si0].tables || []).find(q => q.name === tbl); if (!t || !this.grid || this.wb.active !== si0) return null; const rect = this.grid.cellRect(t.r, c); const wr = $('#gridWrap').getBoundingClientRect(); return { left: wr.left + rect.x, top: wr.top + rect.y, bottom: wr.top + rect.y + rect.h, right: wr.left + rect.x + rect.w }; };
      U.tblFilter(anchor, this.wb, si0, tbl, c);
      return;
    }
    const wb = this.wb, si = wb.active, sh = wb.sheet, f = sh.filter; if (!f || c < f.c1 || c > f.c2) return;
    const d = wb.dims(si); const r2 = Math.max(f.r2, d.rows - 1);
    const others = Object.keys(f.crit || {}).filter(k => +k !== c && f.crit[k]).map(k => [+k, new Set(f.crit[k])]);
    const ocol = Object.keys(f.colors || {}).filter(k => +k !== c && f.colors[k]).map(k => [+k, f.colors[k]]);
    const map = new Map(), fill = new Map(), font = new Map(); let nb = 0, nd = 0;
    for (let r = f.r1 + 1; r <= r2; r++) {
      if (others.some(([k, s]) => !s.has(wb.display(si, r, k)))) continue;
      if (ocol.some(([k, x]) => wb.shownColor(si, r, k, x.kind) !== (x.val || null))) continue;
      const t = wb.display(si, r, c), v = wb.value(si, r, c);
      // tarih: sayı + tarih biçimli hücre → ağaçta yıl › ay › gün
      const dt = typeof v === 'number' && X.isDateFormat(wb.numFmt(si, r, c) || '') ? v : undefined;
      if (t !== '') { nb++; if (dt != null && U.afYMD(dt)) nd++; }
      let it = map.get(t); if (!it) map.set(t, it = { k: t, n: 0, v, d: dt }); it.n++;
      const cf = wb.shownColor(si, r, c, 'fill'), ct = wb.shownColor(si, r, c, 'font');
      fill.set(cf, (fill.get(cf) || 0) + 1); font.set(ct, (font.get(ct) || 0) + 1);
    }
    const items = U.afSort([...map.values()]);
    const clist = m => [...m].map(([val, n]) => ({ val, n })).sort((a, b) => (a.val == null) - (b.val == null) || b.n - a.n);
    const curC = f.colors && f.colors[c] ? { kind: f.colors[c].kind, val: f.colors[c].val || null } : null;
    const cur = f.crit[c] ? new Set(f.crit[c]) : null;
    const has = !!(cur || curC), any = Object.keys(f.crit || {}).length + Object.keys(f.colors || {}).length > 0;
    const g = { r1: f.r1, c1: f.c1, r2: r2, c2: f.c2 };
    const name = wb.display(si, f.r1, c) || 'Sütun ' + X.colName(c);
    const anchor = () => { const sf = this.wb.sheet.filter; if (!sf || !this.grid) return null; const rect = this.grid.cellRect(sf.r1, c); const wr = $('#gridWrap').getBoundingClientRect(); return { left: wr.left + rect.x, top: wr.top + rect.y, bottom: wr.top + rect.y + rect.h, right: wr.left + rect.x + rect.w }; };
    U.autoFilter(anchor, { key: 'k' + si + ':' + c, title: name, items, sel: cur,
      // ağaç yalnız tarih sütununda (dolu hücrelerin en az dörtte üçü tarih biçimli sayı); tek tük tarihte düz liste
      dateTree: nd > 0 && nd * 4 >= nb * 3,
      colors: { fill: clist(fill), font: clist(font), cur: curC },
      actions: [
        { text: 'A → Z / Küçükten büyüğe sırala', icon: 'sortA', onClick: () => this.sort([{ c, asc: true }], g, true) },
        { text: 'Z → A / Büyükten küçüğe sırala', icon: 'sortD', onClick: () => this.sort([{ c, asc: false }], g, true) },
        { text: '“' + name + '” süzgecini kaldır', icon: 'eraser', disabled: !has, onClick: () => this.setFilterCrit(c, null) },
        { text: 'Yeniden uygula', icon: 'undo', disabled: !any, onClick: () => this.reapplyFilter() }
      ],
      onApply: vals => this.setFilterCrit(c, vals),
      onColor: (kind, val) => this.setFilterColor(c, kind, val) });
  }
  // sütun başına tek ölçüt (Excel): değer listesi ile renk birbirinin yerine geçer
  setFilterCrit(c, vals) { const wb = this.wb, sh = wb.sheet; wb.begin(); wb.snapSheet(wb.active); if (vals) sh.filter.crit[c] = vals; else delete sh.filter.crit[c]; if (sh.filter.colors) delete sh.filter.colors[c]; this.applyFilter(); wb.end(); }
  setFilterColor(c, kind, val) { const wb = this.wb, sh = wb.sheet; wb.begin(); wb.snapSheet(wb.active); const o = sh.filter.colors || (sh.filter.colors = {}); delete sh.filter.crit[c]; if (val === undefined) delete o[c]; else o[c] = { kind, val: val || null }; this.applyFilter(); wb.end(); }
  clearFilters() { const wb = this.wb, sh = wb.sheet; if (!sh.filter) return; wb.begin(); wb.snapSheet(wb.active); sh.filter.crit = {}; sh.filter.colors = {}; sh.filterR.clear(); wb.end(); }
  removeDuplicates() {
    const g = this.targetRange(); const wb = this.wb, si = wb.active; let header = this.detectHeader(g);
    const body = h('div', { class: 'form' }); const hdr = h('input', { type: 'checkbox', checked: header }); const cols = [];
    const box = h('div', { class: 'checklist short' });
    for (let c = g.c1; c <= g.c2; c++) { const cb = h('input', { type: 'checkbox', checked: true }); cols.push({ c, cb }); box.append(h('label', { class: 'chk' }, cb, h('span', { text: (header ? wb.display(si, g.r1, c) + ' ' : '') + '(' + X.colName(c) + ')' }))); }
    body.append(h('p', { class: 'hint', text: 'Seçili sütunlarda aynı değerlere sahip tekrar eden satırlar silinir. Alan: ' + this.refText(g) }), h('label', { class: 'chk' }, hdr, ' İlk satır başlık'), box);
    U.dialog({ title: icon('layers') + ' Yinelenenleri kaldır', body, buttons: [{ text: 'Vazgeç', value: 0 }, { text: 'Kaldır', kind: 'primary', value: 1, onClick: () => {
      const keyCols = cols.filter(x => x.cb.checked).map(x => x.c); if (!keyCols.length) return false;
      const r0 = hdr.checked ? g.r1 + 1 : g.r1; const seen = new Set(); const keep = [];
      for (let r = r0; r <= g.r2; r++) { const k = keyCols.map(c => wb.display(si, r, c).toLocaleLowerCase('tr-TR')).join('\u0001'); if (seen.has(k)) continue; seen.add(k); keep.push(r); }
      const removed = g.r2 - r0 + 1 - keep.length;
      const data = keep.map(r => range(g.c1, g.c2).map(c => { const x = wb.cell(si, r, c); return x ? { v: x.v, f: x.f, s: x.s, r } : null; }));
      wb.begin();
      for (let i = 0; i <= g.r2 - r0; i++) for (let j = 0; j <= g.c2 - g.c1; j++) { const x = data[i] && data[i][j]; wb.setCell(si, r0 + i, g.c1 + j, x ? { v: x.v, f: x.f != null ? X.shiftFormula(x.f, r0 + i - x.r, 0) : null, s: x.s } : null); }
      wb.end(); U.toast(removed ? removed + ' yinelenen satır kaldırıldı' : 'Yinelenen satır bulunamadı');
    } }] });
  }
  findReplace(replaceMode) {
    const wb = this.wb; const body = h('div', { class: 'form' });
    const f = h('input', { class: 'inp', placeholder: 'Aranacak' }), r = h('input', { class: 'inp', placeholder: 'Yeni değer' });
    const mc = h('input', { type: 'checkbox' }), whole = h('input', { type: 'checkbox' }), allSheets = h('input', { type: 'checkbox' });
    body.append(h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Ara' }), f), h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Değiştir (isteğe bağlı)' }), r),
      h('div', { class: 'chkrow' }, h('label', { class: 'chk' }, mc, ' Büyük/küçük harf duyarlı'), h('label', { class: 'chk' }, whole, ' Hücrenin tamamı'), h('label', { class: 'chk' }, allSheets, ' Tüm sayfalar')));
    const res = h('p', { class: 'hint' }); body.append(res);
    const norm = s => mc.checked ? s : s.toLocaleLowerCase('tr-TR');
    const match = t => { const a = norm(t), b = norm(f.value); return whole.checked ? a === b : a.includes(b); };
    const hits = () => { const out = []; const sheets = allSheets.checked ? wb.sheets.map((_, i) => i) : [wb.active]; for (const si of sheets) { const ks = [...wb.sheets[si].cells.keys()].sort((a, b) => a - b); for (const k of ks) { const rr = M.kr(k), cc = M.kc(k); const t = wb.display(si, rr, cc); if (t && f.value && match(t)) out.push({ si, r: rr, c: cc }); } } return out; };
    let idx = -1;
    const next = () => { const hs = hits(); if (!hs.length) { res.textContent = 'Bulunamadı.'; return; } idx = (idx + 1) % hs.length; const x = hs[idx]; if (x.si !== wb.active) this.switchSheet(x.si); this.setSel({ r: x.r, c: x.c, r1: x.r, c1: x.c, r2: x.r, c2: x.c }, true); res.textContent = `${hs.length} sonuçtan ${idx + 1}.`; };
    const replaceAll = () => {
      const hs = hits(); let n = 0; wb.begin();
      const re = new RegExp(f.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), mc.checked ? 'g' : 'gi');
      for (const x of hs) { const cell = wb.cell(x.si, x.r, x.c); if (!cell || cell.f != null || typeof cell.v !== 'string') continue; const nv = whole.checked ? r.value : cell.v.replace(re, r.value); if (nv !== cell.v) { const pi = IO.parseInput(nv); wb.patchCell(x.si, x.r, x.c, { v: pi.v }); n++; } }
      wb.end(); res.textContent = n + ' hücre değiştirildi.';
    };
    const d = U.dialog({ title: icon('search') + ' Bul ve değiştir', body, cls: 'side', buttons: [{ text: 'Tümünü değiştir', onClick: () => { replaceAll(); return false; } }, { text: 'Sonrakini bul', kind: 'primary', onClick: () => { next(); return false; } }] });
    f.addEventListener('keydown', e => { if (e.key === 'Enter') next(); });
    f.focus();   // hemen: Ctrl+F'den sonra hızlı yazılan harfler kaybolmasın (önce 60 ms sonra odaklanıyordu)
  }

  // ---------- dondurma / görünüm ----------
  freeze(kind) {
    const wb = this.wb, sh = wb.sheet; wb.begin(); wb.snapSheet(wb.active);
    if (kind === 'row') { sh.freezeR = 1; sh.freezeC = 0; } else if (kind === 'col') { sh.freezeR = 0; sh.freezeC = 1; } else if (kind === 'sel') { sh.freezeR = this.sel.r; sh.freezeC = this.sel.c; } else { sh.freezeR = 0; sh.freezeC = 0; }
    wb.end(); this.grid.scroller.scrollTop = 0; this.grid.scroller.scrollLeft = 0;
  }
  setZoom(z) {
    z = Math.max(0.5, Math.min(2.5, Math.round(z * 100) / 100)); const old = this.zoom; if (z === old) return;
    const sc = this.grid.scroller; const rx = sc.scrollLeft / old, ry = sc.scrollTop / old;
    this.zoom = z; this.grid.geoKey = ''; this.grid.geo(); sc.scrollLeft = rx * z; sc.scrollTop = ry * z;
    this.grid.render(); this.positionCharts(); this.grid.placeEditor(); $('#zoomVal').textContent = Math.round(z * 100) + '%'; LS.set('zoom', z);
  }
  markGeo(final) { this.geoVer++; this.grid.geoKey = ''; this.grid.render(); this.positionCharts(); this.wb.dirty = true; this.scheduleSave(); }
  applyTheme(t) {
    this.theme = t; LS.set('theme', t);
    const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const mt = $('meta[name="theme-color"]'); if (mt) mt.content = dark ? '#18181b' : '#ffffff';
    if (this.grid) { this.grid.readTheme(); this.renderCharts(); }
    if (!this._mq) { this._mq = matchMedia('(prefers-color-scheme: dark)'); this._mq.addEventListener && this._mq.addEventListener('change', () => { if (this.theme === 'auto') this.applyTheme('auto'); }); }
  }

  // ---------- seçim (pick) modu ----------
  startPick(o) {
    const dlg = o.dlg && o.dlg(); const baseSi = this.wb.active;
    const prevSel = { ...this.sel };
    this.pick = { active: true, baseSi, onChange: o.onChange, prevSel };
    if (dlg) dlg.hide(true);
    const bar = $('#pickbar'); bar.classList.add('show'); $('#pickLabel').textContent = o.label || 'Hücreleri seçin'; $('#pickRef').textContent = o.initial || '—';
    // mevcut başvuruyu seç
    const t = (o.initial || '').trim(); if (t) { const i = t.lastIndexOf('!'); const sn = i >= 0 ? t.slice(0, i).replace(/^'|'$/g, '').replace(/''/g, "'") : null; const body = t.slice(i + 1).replace(/\$/g, ''); const [a, b] = body.split(':'); const p = X.parseAddr(a), q = X.parseAddr(b || a); if (p && q) { if (sn) { const si = this.wb.sheetIndex(sn); if (si >= 0) this.switchSheet(si); } this.sel = { r: p.r, c: p.c, r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) }; this.grid.scrollTo(p.r, p.c); } }
    $('#gridWrap').classList.add('picking'); this.grid.render();
    U.toast(isMobile() ? 'Parmağınızı sürükleyerek hücreleri seçin' : 'Fareyle sürükleyerek hücreleri seçin');
    const finish = ok => { bar.classList.remove('show'); $('#gridWrap').classList.remove('picking'); this.pick = null; if (this.wb.active !== baseSi) this.switchSheet(baseSi); this.sel = prevSel; this.onSelChange(); this.grid.render(); if (dlg) dlg.hide(false); o.onDone && o.onDone(ok); };
    $('#pickOk').onclick = () => finish(true); $('#pickCancel').onclick = () => finish(false);
  }

  // ---------- grafikler ----------
  // komutla (graph … x A y D) eklenen grafik: veri komuttan gelir; burada tür, başlık ve etiket değişir
  seriesChartDialog(existing) {
    const wb = this.wb, si = wb.active, C = G.XC; const spec = JSON.parse(JSON.stringify(existing));
    const cv = h('canvas', { class: 'chart-prev' });
    const types = h('div', { class: 'ctypes' });
    const draw = () => requestAnimationFrame(() => C.draw(cv, spec, C.extract(wb, si, spec), this.chartTheme()));
    C.TYPES.forEach(([k, t]) => types.append(h('button', { class: 'ctype' + (spec.type === k ? ' on' : ''), 'data-k': k, html: `<span>${t}</span>`, onclick: () => { spec.type = k; U.$$('.ctype', types).forEach(b => b.classList.toggle('on', b.dataset.k === k)); draw(); } })));
    const title = h('input', { class: 'inp', placeholder: 'Grafik başlığı (isteğe bağlı)', value: spec.title || '', oninput: () => { spec.title = title.value; draw(); } });
    const lab = h('input', { type: 'checkbox', checked: spec.labels !== false, onchange: () => { spec.labels = lab.checked; draw(); } });
    const info = h('p', { class: 'muted', text: 'Seriler: ' + spec.series.map(x => x.name).join(', ') + ' · veriyi değiştirmek için komutu yeniden yazın (graph E1 x A y D).' });
    const body = h('div', { class: 'form' }, types, h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Başlık' }), title), h('label', { class: 'chk' }, lab, ' Değer etiketlerini göster'), info, cv);
    U.dialog({ title: icon('chart') + ' Grafiği düzenle', body, wide: true, buttons: [{ text: 'Vazgeç', value: 0 }, { text: 'Kaydet', kind: 'primary', value: 1, onClick: () => {
      const sh = wb.sheet; wb.begin(); wb.snapSheet(si); const i = sh.charts.findIndex(x => x.id === existing.id); if (i >= 0) sh.charts[i] = Object.assign({}, sh.charts[i], { type: spec.type, title: spec.title, labels: spec.labels }); wb.end();
    } }] });
    draw();
  }
  chartDialog(existing) {
    if (existing && existing.series) return this.seriesChartDialog(existing);
    const wb = this.wb, si = wb.active; const g = existing ? existing.range : this.targetRange();
    const spec = existing ? { ...existing } : { id: 'c' + Date.now().toString(36), type: 'column', range: g, title: '', labels: true };
    const data = () => C.extract(wb, si, spec);
    const cv = h('canvas', { class: 'chart-prev' });
    const types = h('div', { class: 'ctypes' });
    const ICON = { column: 'chart', bar: 'chart', line: 'line', area: 'line', pie: 'pie', doughnut: 'pie', stacked: 'chart', scatter: 'dots' };
    C.TYPES.forEach(([k, t]) => types.append(h('button', { class: 'ctype' + (spec.type === k ? ' on' : ''), 'data-k': k, html: icon(ICON[k], k === 'bar' ? 'rot' : '') + `<span>${t}</span>`, onclick: () => { spec.type = k; U.$$('.ctype', types).forEach(b => b.classList.toggle('on', b.dataset.k === k)); draw(); } })));
    const title = h('input', { class: 'inp', placeholder: 'Grafik başlığı (isteğe bağlı)', value: spec.title || '', oninput: () => { spec.title = title.value; draw(); } });
    const lab = h('input', { type: 'checkbox', checked: spec.labels !== false, onchange: () => { spec.labels = lab.checked; draw(); } });
    const rng = h('input', { class: 'inp', value: IO.rangeRef(spec.range) });
    const pick = this.wiz.pickField({ label: 'Grafik verisi', type: 'range' }, rng, () => d, () => { const gg = IO.refToRange(rng.value.replace(/^.*!/, '')); if (gg) { spec.range = gg; draw(); } });
    const draw = () => requestAnimationFrame(() => C.draw(cv, spec, data(), this.chartTheme()));
    const body = h('div', { class: 'form' }, types, h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Veri alanı' }), pick), h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Başlık' }), title), h('label', { class: 'chk' }, lab, ' Değer etiketlerini göster'), cv);
    const d = U.dialog({ title: icon('chart') + (existing ? ' Grafiği düzenle' : ' Grafik ekle'), body, wide: true, buttons: [{ text: 'Vazgeç', value: 0 }, { text: existing ? 'Kaydet' : 'Ekle', kind: 'primary', value: 1, onClick: () => {
      const sh = wb.sheet; wb.begin(); wb.snapSheet(si);
      if (existing) { const i = sh.charts.findIndex(x => x.id === existing.id); if (i >= 0) sh.charts[i] = Object.assign({}, sh.charts[i], spec); }
      else { this.grid.geo(); spec.x = Math.round(this.grid.colX[Math.min(g.c2 + 1, this.grid.nC)] / this.zoom) + 16; spec.y = Math.round(this.grid.rowY[g.r1] / this.zoom); spec.w = Math.min(520, innerWidth - 80); spec.h = 320; sh.charts.push(spec); }
      wb.end();
      if (!existing) { const el = $(`.chart[data-id="${spec.id}"]`); el && el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); }
    } }] });
    draw();
  }
  chartTheme() { const dark = document.documentElement.classList.contains('dark'); return dark ? { bg: '#1f1f23', fg: '#e4e4e7', muted: '#a1a1aa', grid: '#3f3f46' } : null; }
  renderCharts() {
    const layer = this.grid.spacer; const sh = this.wb.sheet; const si = this.wb.active;
    const ids = new Set(sh.charts.map(c => c.id));
    $$('.chart', layer).forEach(el => { if (!ids.has(el.dataset.id) || el.dataset.si !== String(si)) el.remove(); });
    for (const ch of sh.charts) {
      let el = $(`.chart[data-id="${ch.id}"]`, layer);
      if (!el) { el = this.makeChartEl(ch); layer.append(el); }
      el._spec = ch; el.dataset.si = si;
      const cv = $('canvas', el); C.draw(cv, ch, C.extract(this.wb, si, ch), this.chartTheme());
    }
    this.positionCharts();
  }
  positionCharts() {
    const z = this.zoom; const hw = this.grid.hw(), hh = this.grid.hh();
    $$('.chart', this.grid.spacer).forEach(el => { const ch = el._spec; if (!ch) return; el.style.left = (hw + ch.x * z) + 'px'; el.style.top = (hh + ch.y * z) + 'px'; el.style.width = (ch.w * z) + 'px'; el.style.height = (ch.h * z) + 'px'; });
  }
  makeChartEl(ch) {
    const el = h('div', { class: 'chart', 'data-id': ch.id });
    const bar = h('div', { class: 'chart-bar' }, h('span', { class: 'grip', html: icon('dots') }),
      h('button', { class: 'ic ghost', title: 'Düzenle', html: icon('rules'), onclick: e => { e.stopPropagation(); this.chartDialog(el._spec); } }),
      h('button', { class: 'ic ghost', title: 'Resim olarak kaydet', html: icon('share'), onclick: e => { e.stopPropagation(); const s = el._spec; const url = C.toPNG(s, C.extract(this.wb, this.wb.active, s), s.w * 2, s.h * 2); fetch(url).then(r => r.blob()).then(b => this.deliver(b, (s.title || 'grafik') + '.png', 'image/png')); } }),
      h('button', { class: 'ic ghost', title: 'Sil', html: icon('trash'), onclick: e => { e.stopPropagation(); const wb = this.wb; wb.begin(); wb.snapSheet(wb.active); wb.sheet.charts = wb.sheet.charts.filter(x => x.id !== el._spec.id); wb.end(); } }));
    const cv = h('canvas'); const rs = h('div', { class: 'chart-rs' });
    el.append(bar, cv, rs);
    const drag = (mode, e0) => {
      e0.preventDefault(); e0.stopPropagation();
      const p0 = { x: e0.clientX, y: e0.clientY }; const s = el._spec; const o = { x: s.x, y: s.y, w: s.w, h: s.h }; const wb = this.wb;
      wb.begin(); wb.snapSheet(wb.active);
      const sp = wb.sheet.charts.find(x => x.id === s.id) || s;
      const mv = e => { const dx = (e.clientX - p0.x) / this.zoom, dy = (e.clientY - p0.y) / this.zoom; if (mode === 'move') { sp.x = Math.max(0, Math.round(o.x + dx)); sp.y = Math.max(0, Math.round(o.y + dy)); } else { sp.w = Math.max(200, Math.round(o.w + dx)); sp.h = Math.max(150, Math.round(o.h + dy)); } el._spec = sp; this.positionCharts(); if (mode !== 'move') C.draw(cv, sp, C.extract(wb, wb.active, sp), this.chartTheme()); };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); wb.end(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    };
    bar.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; drag('move', e); });
    rs.addEventListener('pointerdown', e => drag('size', e));
    el.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
    el.addEventListener('dblclick', e => { e.stopPropagation(); this.chartDialog(el._spec); });
    return el;
  }

  // ---------- tablo stili ----------
  tableStyleDialog() {
    const g = this.targetRange(); const wb = this.wb, si = wb.active;
    const STY = [['#2563eb', '#dbeafe', '#eff6ff'], ['#16a34a', '#dcfce7', '#f0fdf4'], ['#ea580c', '#ffedd5', '#fff7ed'], ['#7c3aed', '#ede9fe', '#f5f3ff'], ['#0d9488', '#ccfbf1', '#f0fdfa'], ['#db2777', '#fce7f3', '#fdf2f8'], ['#334155', '#e2e8f0', '#f8fafc'], ['#ca8a04', '#fef9c3', '#fefce8']];
    let pick = 0;
    const sw = h('div', { class: 'tstyles' });
    STY.forEach((s, i) => sw.append(h('button', { class: 'tsw' + (i === 0 ? ' on' : ''), onclick: e => { pick = i; U.$$('.tsw', sw).forEach((b, j) => b.classList.toggle('on', j === i)); }, html: `<i style="background:${s[0]}"></i><i style="background:${s[1]}"></i><i style="background:${s[2]}"></i><i style="background:${s[1]}"></i>` })));
    const hdr = h('input', { type: 'checkbox', checked: true }), band = h('input', { type: 'checkbox', checked: true }), bord = h('input', { type: 'checkbox', checked: true }), flt = h('input', { type: 'checkbox', checked: true }), tot = h('input', { type: 'checkbox' });
    const body = h('div', { class: 'form' }, h('p', { class: 'hint', text: 'Alan: ' + this.refText(g) }), sw,
      h('div', { class: 'chkrow' }, h('label', { class: 'chk' }, hdr, ' Başlık satırı'), h('label', { class: 'chk' }, band, ' Bantlı satırlar'), h('label', { class: 'chk' }, bord, ' Kenarlıklar'), h('label', { class: 'chk' }, flt, ' Filtre düğmeleri'), h('label', { class: 'chk' }, tot, ' Toplam satırı ekle')));
    U.dialog({ title: icon('table') + ' Tablo stili', body, buttons: [{ text: 'Vazgeç', value: 0 }, { text: 'Uygula', kind: 'primary', value: 1, onClick: () => {
      const [c0, c1, c2] = STY[pick]; const sh = wb.sheet; wb.begin(); wb.snapSheet(si);
      let last = g.r2;
      if (tot.checked) { last = g.r2 + 1; for (let c = g.c1; c <= g.c2; c++) { let num = false; for (let r = g.r1 + (hdr.checked ? 1 : 0); r <= g.r2; r++) if (typeof wb.value(si, r, c) === 'number') { num = true; break; } if (c === g.c1 && !num) wb.patchCell(si, last, c, { v: 'Toplam', f: null }); else if (num) wb.patchCell(si, last, c, { f: `SUM(${X.addr(g.r1 + (hdr.checked ? 1 : 0), c)}:${X.addr(g.r2, c)})`, v: null }); } }
      for (let r = g.r1; r <= last; r++) for (let c = g.c1; c <= g.c2; c++) {
        const isH = hdr.checked && r === g.r1, isT = tot.checked && r === last; const i = r - g.r1 - (hdr.checked ? 1 : 0);
        const bd = bord.checked ? { t: { s: 'thin', c: c1 }, b: { s: 'thin', c: c1 }, l: { s: 'thin', c: c1 }, r: { s: 'thin', c: c1 } } : null;
        if (isT && bd) bd.t = { s: 'medium', c: c0 };
        const patch = isH ? { bg: c0, fc: '#ffffff', b: 1, bd } : isT ? { b: 1, bg: c2, bd } : { bg: band.checked ? (i % 2 ? c2 : '#ffffff') : null, bd };
        if (isT) { const nf = (wb.cell(si, g.r2, c) || {}).s; if (nf && nf.nf) patch.nf = nf.nf; }
        wb.setStyle(si, r, c, patch);
      }
      if (flt.checked && hdr.checked) { sh.filter = { r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2, crit: {} }; sh.filterR.clear(); }
      wb.end(); this.autoFit(range(g.c1, g.c2));
    } }] });
  }

  // ---------- koşullu biçim ----------
  rulesDialog() {
    const g = this.targetRange(); const wb = this.wb, si = wb.active;
    const TYPES = [
      ['gt', 'Büyükse', 1], ['lt', 'Küçükse', 1], ['ge', 'Büyük ya da eşitse', 1], ['le', 'Küçük ya da eşitse', 1], ['between', 'Arasındaysa', 2], ['eq', 'Eşitse', 1], ['ne', 'Eşit değilse', 1],
      ['contains', 'Metni içeriyorsa', 1], ['notcontains', 'Metni içermiyorsa', 1], ['begins', 'Şununla başlıyorsa', 1], ['ends', 'Şununla bitiyorsa', 1],
      ['date', 'Tarih dönemi', 'd'], ['dup', 'Yinelenen değerler', 0], ['unique', 'Benzersiz değerler', 0], ['top', 'En büyük N', 'n'], ['bottom', 'En küçük N', 'n'], ['toppct', 'En büyük %N', 'n'], ['bottompct', 'En küçük %N', 'n'],
      ['above', 'Ortalamanın üstü', 0], ['below', 'Ortalamanın altı', 0],
      ['neg', 'Negatif sayılar', 0], ['blank', 'Boş hücreler', 0], ['notblank', 'Dolu hücreler', 0], ['formula', 'Formüle göre', 'f'], ['scale', 'Renk skalası', 's'], ['bar', 'Veri çubukları', 'b'], ['icons', 'Simge takımı', 'i']];
    // tarih dönemleri (Excel "Tarih: …") ve simge takımları (Excel adlarıyla; çizimde üç düzeyli ok gösterilir)
    const PERIODS = [['today', 'Bugün'], ['yesterday', 'Dün'], ['tomorrow', 'Yarın'], ['last7Days', 'Son 7 gün'], ['thisWeek', 'Bu hafta'], ['lastWeek', 'Geçen hafta'], ['nextWeek', 'Gelecek hafta'], ['thisMonth', 'Bu ay'], ['lastMonth', 'Geçen ay'], ['nextMonth', 'Gelecek ay']];
    const ICONSETS = [['3Arrows', '3 ok'], ['3ArrowsGray', '3 gri ok'], ['3Flags', '3 bayrak'], ['3TrafficLights1', '3 trafik ışığı'], ['3Signs', '3 işaret'], ['3Symbols', '3 sembol'], ['3Stars', '3 yıldız'], ['3Triangles', '3 üçgen'],
      ['4Arrows', '4 ok'], ['4Rating', '4 puan'], ['4TrafficLights', '4 trafik ışığı'], ['5Arrows', '5 ok'], ['5Rating', '5 puan'], ['5Quarters', '5 çeyrek'], ['5Boxes', '5 kutu']];
    const sel = h('select', { class: 'inp' });
    const fillSel = opts => { sel.innerHTML = ''; opts.forEach(([v, t]) => sel.append(h('option', { value: v, text: t }))); };
    const PRE = [['Kırmızı', { bg: '#fee2e2', fc: '#b91c1c' }], ['Yeşil', { bg: '#dcfce7', fc: '#15803d' }], ['Sarı', { bg: '#fef9c3', fc: '#a16207' }], ['Mavi', { bg: '#dbeafe', fc: '#1d4ed8' }], ['Mor', { bg: '#ede9fe', fc: '#6d28d9' }], ['Kalın kırmızı yazı', { fc: '#dc2626', b: 1 }], ['Kalın yeşil yazı', { fc: '#16a34a', b: 1 }], ['Turuncu dolgu', { bg: '#fdba74' }]];
    let type = 'gt', style = PRE[0][1], scale = 0;
    const SCALES = [['#f8696b', '#ffeb84', '#63be7b'], ['#63be7b', '#ffeb84', '#f8696b'], ['#ffffff', null, '#2563eb'], ['#ffffff', null, '#16a34a']];
    const body = h('div', { class: 'form' });
    const grid = h('div', { class: 'cfgrid' });
    TYPES.forEach(([k, t]) => grid.append(h('button', { class: 'chip' + (k === type ? ' on' : ''), 'data-k': k, text: t, onclick: () => { type = k; U.$$('.chip', grid).forEach(b => b.classList.toggle('on', b.dataset.k === k)); upd(); } })));
    const a = h('input', { class: 'inp', placeholder: 'Değer' }), b = h('input', { class: 'inp', placeholder: 've' });
    const vals = h('div', { class: 'frow' }); const styles = h('div', { class: 'cfstyles' });
    PRE.forEach(([t, s], i) => styles.append(h('button', { class: 'cfs' + (i === 0 ? ' on' : ''), style: { background: s.bg || 'transparent', color: s.fc, fontWeight: s.b ? 700 : 400 }, text: t, onclick: e => { style = s; U.$$('.cfs', styles).forEach(x => x.classList.toggle('on', x === e.currentTarget)); } })));
    const scales = h('div', { class: 'cfstyles' }); SCALES.forEach((s, i) => scales.append(h('button', { class: 'cfs scale' + (i === 0 ? ' on' : ''), style: { background: `linear-gradient(90deg, ${s[0]}, ${s[1] || s[0]}, ${s[2]})` }, onclick: e => { scale = i; U.$$('.scale', scales).forEach(x => x.classList.toggle('on', x === e.currentTarget)); } })));
    const rng = h('input', { class: 'inp', value: IO.rangeRef(g) });
    // hangi sayfa(lar)a: varsayılan etkin sayfa; birden çok seçilirse kural aynı alanla her birine konur (komutla: rule … in Sayfa2, Sayfa3)
    const shSel = new Set([si]); const shBox = h('div', { class: 'cfstyles' });
    const shOf = () => { const m = /^\s*'?([^'!]+)'?!/.exec(rng.value); const k = m ? wb.sheetIndex(m[1].trim()) : -1; return k; };
    const drawSheets = () => { shBox.innerHTML = ''; wb.sheets.forEach((s, k) => shBox.append(h('button', { class: 'chip' + (shSel.has(k) ? ' on' : ''), text: s.name, onclick: () => { if (shSel.has(k) && shSel.size > 1) shSel.delete(k); else shSel.add(k); drawSheets(); renderList(); } }))); };
    rng.addEventListener('change', () => { const k = shOf(); if (k >= 0) { shSel.clear(); shSel.add(k); drawSheets(); renderList(); } });
    let d;
    const upd = () => {
      const t = TYPES.find(x => x[0] === type); vals.innerHTML = '';
      if (t[2] === 1 || t[2] === 2 || t[2] === 'n' || t[2] === 'f') {
        const formula = t[2] === 'f';
        vals.append(h('label', { class: 'lbl', text: formula ? 'Formül (DOĞRU döndürdüğünde renklendirir)' : t[2] === 'n' ? 'Kaç tane?' : 'Değer' }));
        a.placeholder = formula ? 'Ör: =$B2="Gecikti" veya =EĞER($B2<10;DOĞRU;YANLIŞ)' : 'Değer';
        const p = h('div', { class: 'pair' }, a); if (t[2] === 2) p.append(b); vals.append(p);
        if (formula) vals.append(h('p', { class: 'hint', text: 'Başvurular, uygulanacak alanın sol üst hücresine göre kayar. Ör: D2:D100 için =$B2="Gecikti".' }));
        if (t[2] === 'n' && !a.value) a.value = '10';
      }
      if (t[2] === 'd' || t[2] === 'i') { fillSel(t[2] === 'd' ? PERIODS : ICONSETS); vals.append(h('label', { class: 'lbl', text: t[2] === 'd' ? 'Dönem' : 'Simge takımı' }), h('div', { class: 'pair' }, sel)); }
      styles.style.display = /^[sbi]$/.test(String(t[2])) ? 'none' : ''; scales.style.display = t[2] === 's' ? '' : 'none';
    };
    const list = h('div', { class: 'rulelist' });
    const renderList = () => {
      list.innerHTML = '';
      for (const k of [...shSel].sort((x, y) => x - y)) { const sh = wb.sheets[k]; if (!sh || !sh.cf.length) continue;
      list.append(h('div', { class: 'lbl', text: k === si && shSel.size === 1 ? 'Bu sayfadaki kurallar' : `«${sh.name}» sayfasındaki kurallar` }));
      sh.cf.forEach((ru, i) => { const t = TYPES.find(x => x[0] === (ru.pct && (ru.type === 'top' || ru.type === 'bottom') ? ru.type + 'pct' : ru.type));
        const per = ru.type === 'date' ? PERIODS.find(x => x[0] === ru.period) : null, ics = ru.type === 'icons' ? ICONSETS.find(x => x[0] === (ru.set || '3Arrows')) : null;
        const condition = ru.type === 'formula' ? '=' + X.toDisplay(ru.formula) : per ? ': ' + per[1] : ics ? ': ' + ics[1] : `${ru.a != null && ru.a !== '' ? ' ' + ru.a : ''}${ru.b != null && ru.b !== '' ? ' – ' + ru.b : ''}` + (ru.src ? '  (' + ru.src + ')' : ''); list.append(h('div', { class: 'rule' }, h('i', { class: 'sw', style: { background: ru.style && ru.style.bg || (ru.type === 'scale' ? 'linear-gradient(90deg,#f8696b,#63be7b)' : ru.type === 'bar' ? '#4f8ef7' : '#eee') } }), h('span', { text: `${t ? t[1] : ru.type}${condition}  ·  ${IO.rangeRef(ru.range)}` }), h('button', { class: 'ic ghost', html: icon('trash'), onclick: () => { wb.begin(); wb.snapSheet(k); sh.cf.splice(i, 1); wb.end(); renderList(); } }))); }); }
    };
    body.append(h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Uygulanacak alan' }), this.wiz.pickField({ label: 'Kural alanı', type: 'range', wholeColumn: true }, rng, () => d)), h('label', { class: 'lbl', text: 'Sayfa (birden çok seçilebilir)' }), shBox, h('label', { class: 'lbl', text: 'Kural' }), grid, vals, h('label', { class: 'lbl', text: 'Görünüm' }), styles, scales, list);
    d = U.dialog({ title: icon('rules') + ' Renk kuralları', body, wide: true, buttons: [{ text: 'Kapat', value: 0 }, { text: 'Kural ekle', kind: 'primary', onClick: () => {
      const gg = IO.refToRange(rng.value.replace(/^.*!/, '')); if (!gg) { U.toast('Alanı kontrol edin', 'warn'); return false; }
      const num = v => { const n = X.parseNumLoose(v); return n != null ? n : v; };
      const ru = { type: type === 'toppct' ? 'top' : type === 'bottompct' ? 'bottom' : type, range: gg, style: { ...style } };
      if (type === 'toppct' || type === 'bottompct') ru.pct = true;
      if (type === 'date') ru.period = sel.value || 'today';
      if (type === 'icons' && sel.value && sel.value !== '3Arrows') ru.set = sel.value;
      const t = TYPES.find(x => x[0] === type);
      if (type === 'formula') {
        const source = a.value.trim().replace(/^=/, '');
        if (!source) { U.toast('Formül yazın', 'warn'); return false; }
        try { ru.formula = X.toStore(source); X.parse(ru.formula); } catch (e) { U.toast('Formülü kontrol edin: ' + e.message, 'warn'); return false; }
      }
      if (t[2] === 1 || t[2] === 2 || t[2] === 'n') { if (a.value.trim() === '') { U.toast('Bir değer girin', 'warn'); return false; } ru.a = num(a.value.trim()); }
      if (t[2] === 2) ru.b = num(b.value.trim());
      if (type === 'scale') { const s = SCALES[scale]; ru.c1 = s[0]; ru.c2 = s[1]; ru.c3 = s[2]; ru.style = {}; }
      if (type === 'bar') { ru.color = '#4f8ef7'; ru.style = {}; } if (type === 'icons') ru.style = {};
      const ks = [...shSel].filter(k => wb.sheets[k]).sort((x, y) => x - y);
      wb.begin(); for (const k of ks) { wb.snapSheet(k); wb.sheets[k].cf.push(JSON.parse(JSON.stringify(ru))); wb.sheets[k]._cfCache = null; } wb.end(); renderList();
      U.toast(ks.length > 1 ? `✓ Kural ${ks.length} sayfaya eklendi (${ks.map(k => wb.sheets[k].name).join(', ')})` : ks[0] === si ? '✓ Kural eklendi' : `✓ Kural «${wb.sheets[ks[0]].name}» sayfasına eklendi`); return false;
    } }] });
    U.formulaAutocomplete(a, wb, () => {
      const current = IO.refToRange(rng.value.replace(/^.*!/, '')) || g;
      return { si, r: current.r1, c: current.c1 };
    });
    { const k0 = shOf(); if (k0 >= 0) { shSel.clear(); shSel.add(k0); } }
    upd(); drawSheets(); renderList();
  }

  // ---------- veri doğrulama ----------
  validationDialog() {
    const g = this.targetRange(); const wb = this.wb, si = wb.active; const ex = wb.dvAt(si, g.r1, g.c1);
    const type = h('select', { class: 'inp' }, h('option', { value: 'list', text: 'Açılır liste (seçenekler)' }), h('option', { value: 'whole', text: 'Tam sayı' }), h('option', { value: 'decimal', text: 'Ondalık sayı' }), h('option', { value: 'date', text: 'Tarih' }), h('option', { value: 'textlen', text: 'Metin uzunluğu' }));
    const items = h('textarea', { class: 'inp', rows: 4, placeholder: 'Her satıra bir seçenek yazın\nÖr:\nEvet\nHayır\nBeklemede' });
    const src = h('input', { class: 'inp', placeholder: 'veya tablodan bir liste seçin' });
    const mn = h('input', { class: 'inp', placeholder: 'En az' }), mx = h('input', { class: 'inp', placeholder: 'En çok' });
    const msg = h('input', { class: 'inp', placeholder: 'Hata mesajı (isteğe bağlı)' });
    const rng = h('input', { class: 'inp', value: IO.rangeRef(g) }); let d;
    if (ex) { type.value = ex.type; items.value = (ex.items || []).join('\n'); src.value = ex.src || ''; mn.value = ex.min ?? ''; mx.value = ex.max ?? ''; msg.value = ex.msg || ''; }
    const listBox = h('div', null, h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Seçenekler' }), items), h('div', { class: 'frow' }, this.wiz.pickField({ label: 'Liste kaynağı', type: 'range' }, src, () => d)));
    const numBox = h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Aralık' }), h('div', { class: 'pair' }, mn, mx));
    const upd = () => { listBox.style.display = type.value === 'list' ? '' : 'none'; numBox.style.display = type.value === 'list' ? 'none' : ''; };
    type.addEventListener('change', upd);
    const body = h('div', { class: 'form' }, h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Alan' }), this.wiz.pickField({ label: 'Kural alanı', type: 'range' }, rng, () => d)), h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'İzin verilen' }), type), listBox, numBox, h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Mesaj' }), msg));
    d = U.dialog({ title: icon('list') + ' Açılır liste / giriş kuralı', body, buttons: [{ text: 'Kuralı kaldır', onClick: () => { const gg = IO.refToRange(rng.value.replace(/^.*!/, '')) || g; wb.begin(); wb.snapSheet(si); wb.sheet.dv = wb.sheet.dv.filter(x => x.range.r2 < gg.r1 || x.range.r1 > gg.r2 || x.range.c2 < gg.c1 || x.range.c1 > gg.c2); wb.end(); }, value: 0 }, { text: 'Kaydet', kind: 'primary', onClick: () => {
      const gg = IO.refToRange(rng.value.replace(/^.*!/, '')); if (!gg) return false;
      const o = { range: gg, type: type.value, msg: msg.value.trim() };
      if (o.type === 'list') { o.items = items.value.split(/[\n;]/).map(s => s.trim()).filter(Boolean); if (!o.items.length) { delete o.items; o.src = src.value.trim(); if (!o.src) { U.toast('Seçenek girin veya liste seçin', 'warn'); return false; } } }
      else { const p = v => { const t = v.trim(); if (!t) return null; if (o.type === 'date') { const dd = X.parseDateLoose(t); return dd ? dd.v : null; } return X.parseNumLoose(t); }; o.min = p(mn.value); o.max = p(mx.value); }
      wb.begin(); wb.snapSheet(si); wb.sheet.dv = wb.sheet.dv.filter(x => x.range.r2 < gg.r1 || x.range.r1 > gg.r2 || x.range.c2 < gg.c1 || x.range.c1 > gg.c2); wb.sheet.dv.push(o); wb.end();
      U.toast(o.type === 'list' ? '✓ Açılır liste eklendi — hücreye dokunun' : '✓ Kural eklendi');
    }, value: 1 }] });
    upd();
  }
  openDvList(r, c) {
    const wb = this.wb, si = wb.active; const dv = wb.dvAt(si, r, c); if (!dv) return;
    const its = wb.dvItems(si, dv); const rect = this.grid.cellRect(r, c); const wr = $('#gridWrap').getBoundingClientRect();
    U.menu({ left: wr.left + rect.x, top: wr.top + rect.y, bottom: wr.top + rect.y + rect.h }, [...its.map(t => ({ text: t, onClick: () => { const pi = IO.parseInput(t); wb.begin(); wb.patchCell(si, r, c, { v: pi.v, f: null }); wb.end(); } })), { sep: 1 }, { text: 'Temizle', icon: 'eraser', onClick: () => { wb.begin(); wb.patchCell(si, r, c, { v: null, f: null }); wb.end(); } }]);
  }

  // ---------- sayfa sekmeleri ----------
  renderTabs() {
    const box = $('#sheetTabs'); box.innerHTML = '';
    this.wb.sheets.forEach((s, i) => {
      const b = h('button', { class: 'stab' + (i === this.wb.active ? ' on' : ''), text: s.name, onclick: () => this.switchSheet(i), ondblclick: () => this.sheetMenu(i, b), oncontextmenu: e => { e.preventDefault(); this.sheetMenu(i, b); } });
      let lt; b.addEventListener('touchstart', () => { lt = setTimeout(() => { lt = null; this.sheetMenu(i, b); }, 500); }, { passive: true }); b.addEventListener('touchend', () => clearTimeout(lt)); b.addEventListener('touchmove', () => clearTimeout(lt));
      box.append(b);
    });
  }
  // Sayfa taşı / sil: görüntülenen sayfa (seçimi, kaydırması) korunur; o sayfa silindiyse komşusu açılır.
  // (önce başka bir sekmeyi taşıyınca etkin sayfa ona geçiyor ama seçim eski sayfadan kalıyordu; silmede yanlış sayfa açılabiliyordu)
  keepView(fn) {
    const wb = this.wb, cur = wb.sheet; cur._sel = this.sel; cur._sl = this.grid.scroller.scrollLeft; cur._st = this.grid.scroller.scrollTop;
    fn(); const k = wb.sheets.indexOf(cur); if (k >= 0) wb.active = k;
    this.refreshSheet();
  }
  sheetMenu(i, anchor) {
    const wb = this.wb;
    U.menu(anchor, [
      { text: 'Yeniden adlandır', icon: 'italic', onClick: async () => { const n = await U.prompt('Sayfa adı', wb.sheets[i].name); if (n != null && !wb.renameSheet(i, n)) U.toast('Bu ad kullanılamaz', 'warn'); } },
      { text: 'Çoğalt', icon: 'copy', onClick: () => { wb.duplicateSheet(i); this.refreshSheet(); } },
      { text: 'Sayfayı Kopyala', icon: 'copy', onClick: () => this.copySheet(i) },
      { text: 'Sayfayı Yapıştır', icon: 'paste', disabled: !this.sheetClip, onClick: () => this.pasteSheet(i) },
      { text: 'Sola taşı', icon: 'left', disabled: i === 0, onClick: () => this.keepView(() => wb.moveSheet(i, -1)) },
      { text: 'Sağa taşı', icon: 'right', disabled: i === wb.sheets.length - 1, onClick: () => this.keepView(() => wb.moveSheet(i, 1)) },
      { sep: 1 },
      { text: 'Sayfayı sil', icon: 'trash', danger: 1, disabled: wb.sheets.length < 2, onClick: async () => { if (await U.confirm(`"${wb.sheets[i].name}" sayfası silinsin mi?`, 'Sayfayı sil', 'Sil')) this.keepView(() => wb.removeSheet(i)); } },
    ]);
  }

  // ---------- bağlam menüsü ----------
  extraMenu() {
    const it = [{ sep: 1 }];
    const fs = this.firstFormulaSource();
    if (fs) it.push({ text: 'İlk hücredeki formülü seçilenlere uygula', icon: 'fillDown', onClick: () => this.applyFirstToSelected() });
    if (G.XP) it.push(...G.XP.selectionMenu(this.host));
    it.push({ text: 'Sayfayı Kopyala', icon: 'copy', onClick: () => this.copySheet() }, { text: 'Sayfayı Yapıştır', icon: 'paste', disabled: !this.sheetClip, onClick: () => this.pasteSheet() });
    return it;
  }
  contextMenu(x, y, hit) {
    const at = { left: x, top: y, bottom: y };
    const cell = this.wb.cell(this.wb.active, this.sel.r, this.sel.c);
    if (hit && hit.t === 'col') return U.menu(at, [
      { text: 'Sola sütun ekle', icon: 'colAdd', onClick: () => this.insertCols() }, { text: 'Sağa sütun ekle', icon: 'colAdd', onClick: () => this.insertCols(true) }, { text: 'Sütunu sil', icon: 'colDel', danger: 1, onClick: () => this.deleteCols() },
      { sep: 1 }, { text: 'Genişliği sığdır', icon: 'fit', onClick: () => this.autoFit() },
      { text: this.selectedCols().length > 1 ? 'Seçili sütunları gizle' : 'Sütunu gizle', icon: 'eyeOff', onClick: () => this.hide('c') },
      { text: 'Yalnız seçili sütunları göster', icon: 'eye', onClick: () => this.showOnlyCols() },
      { text: 'Gizlileri göster', icon: 'eye', disabled: !this.wb.sheet.hiddenC.size, onClick: () => this.hide('c', true) }, { text: 'Sütunlar…', icon: 'columns', onClick: () => this.colChooser() },
      { sep: 1 }, { text: 'A → Z sırala', icon: 'sortA', onClick: () => this.quickSort(true) }, { text: 'Z → A sırala', icon: 'sortD', onClick: () => this.quickSort(false) }, ...this.extraMenu()]);
    if (hit && hit.t === 'row') return U.menu(at, [
      { text: 'Üste satır ekle', icon: 'rowAdd', onClick: () => this.insertRows() }, { text: 'Alta satır ekle', icon: 'rowAdd', onClick: () => this.insertRows(true) }, { text: 'Satırı sil', icon: 'rowDel', danger: 1, onClick: () => this.deleteRows() },
      { sep: 1 }, { text: 'Yüksekliği sığdır', icon: 'fit', onClick: () => { const s = this.selBounds(); this.autoFitRows(range(s.r1, s.r2)); this.markGeo && this.markGeo(); } }, { text: 'Satırı gizle', icon: 'eyeOff', onClick: () => this.hide('r') }, { text: 'Gizlileri göster', icon: 'eye', onClick: () => this.hide('r', true) }, ...this.extraMenu()]);
    U.menu(at, [
      { text: 'Kes', icon: 'cut', kbd: 'Ctrl+X', onClick: () => this.copy(true) }, { text: 'Kopyala', icon: 'copy', kbd: 'Ctrl+C', onClick: () => this.copy(false) },
      { text: 'Yapıştır', icon: 'paste', kbd: 'Ctrl+V', onClick: () => this.paste() }, { text: 'Yalnızca değerleri yapıştır', icon: 'paste', onClick: () => this.paste('values') },
      { text: 'Hücreleri birleştir / birleşimi kaldır', icon: 'merge', onClick: () => this.merge() },
      { text: this._painter ? 'Biçimi uygula' : 'Biçim boyası', icon: 'fill', onClick: () => this.act('painter', at) },
      { text: 'Dolgu rengini boya', icon: 'fill', onClick: () => U.colorPicker(at, c => { this.colors.bg = c || '#fef08a'; this.updateColorBars(); this.styleSel({ bg: c }); }, 'Dolgu yok') },
      { text: 'Yazı rengini boya', icon: 'color', onClick: () => U.colorPicker(at, c => { this.colors.fc = c || '#dc2626'; this.updateColorBars(); this.styleSel({ fc: c }); }, 'Otomatik (siyah)') },
      ...(cell && cell.f ? [{ text: 'Formülü açıkla', icon: 'calc', onClick: () => U.alert(X.addr(this.sel.r, this.sel.c) + ' hücresindeki formül:\n=' + X.toDisplay(cell.f) + '\n\n' + X.describeFormula(cell.f) + '\n\nGeçerli sonuç: ' + this.wb.display(this.wb.active, this.sel.r, this.sel.c), 'Formül açıklaması') }] : []),
      { sep: 1 }, { text: 'Hazır hesap…', icon: 'wand', onClick: () => this.wiz.openRecipes() }, { text: 'Renk kuralı…', icon: 'rules', onClick: () => this.rulesDialog() }, { text: 'Açılır liste…', icon: 'list', onClick: () => this.validationDialog() },
      { sep: 1 }, { text: 'Üste satır ekle', icon: 'rowAdd', onClick: () => this.insertRows() }, { text: 'Sola sütun ekle', icon: 'colAdd', onClick: () => this.insertCols() }, { text: 'Satırı sil', icon: 'rowDel', onClick: () => this.deleteRows() }, { text: 'Sütunu sil', icon: 'colDel', onClick: () => this.deleteCols() },
      { sep: 1 }, { text: 'Sil (içerik + biçim)', icon: 'trash', kbd: 'Del', onClick: () => this.clearSel('all') }, { text: 'Yalnız içeriği temizle', icon: 'eraser', onClick: () => this.clearSel('contents') }, { text: 'Biçimi temizle', icon: 'eraser', onClick: () => this.clearSel('formats') }, ...this.extraMenu()]);
  }

  // ---------- şerit ----------
  buildRibbon() {
    const B = (a, i, t, o) => Object.assign({ a, i, t }, o || {});
    const TABS = {
      'Giriş': [
        [B('paste', 'paste', 'Yapıştır', { menu: 1 }), B('cut', 'cut', 'Kes', { sm: 1 }), B('copy', 'copy', 'Kopyala', { sm: 1 }), B('painter', 'fill', 'Biçim kopyala', { sm: 1 })],
        [B('b', 'bold', 'Kalın', { sm: 1 }), B('i', 'italic', 'İtalik', { sm: 1 }), B('u', 'underline', 'Altı çizili', { sm: 1 }), B('st', 'strike', 'Üstü çizili', { sm: 1 }), B('fsDown', 'minus', 'Küçült', { sm: 1 }), { a: 'fsVal', html: '<span id="fsVal">11</span>', t: 'Yazı boyutu', menu: 1, sm: 1 }, B('fsUp', 'plus', 'Büyüt', { sm: 1 }), B('fc', 'color', 'Yazı rengi', { sm: 1, color: 'fc' }), B('bg', 'fill', 'Dolgu', { sm: 1, color: 'bg' })],
        [B('alignL', 'alignL', 'Sola', { sm: 1 }), B('alignC', 'alignC', 'Ortala', { sm: 1 }), B('alignR', 'alignR', 'Sağa', { sm: 1 }), B('valign', 'vMid', 'Dikey', { sm: 1, menu: 1 }), B('wrap', 'wrap', 'Metni kaydır', { sm: 1 }), B('merge', 'merge', 'Birleştir', { sm: 1 })],
        [B('nf', 'hash', 'Sayı biçimi', { menu: 1 }), B('nfTL', null, '₺ Para', { html: '<b class="glyph">₺</b>', sm: 1 }), B('nfPct', null, 'Yüzde', { html: '<b class="glyph">%</b>', sm: 1 }), B('nfThou', null, 'Binlik ayraç', { html: '<b class="glyph">000</b>', sm: 1 }), B('decUp', null, 'Ondalık artır', { html: '<b class="glyph">,0+</b>', sm: 1 }), B('decDown', null, 'Ondalık azalt', { html: '<b class="glyph">,0−</b>', sm: 1 })],
        [B('border', 'border', 'Kenarlık', { menu: 1 }), B('tableStyle', 'table', 'Tablo stili'), B('rules', 'rules', 'Renk kuralları'), B('clear', 'eraser', 'Temizle', { menu: 1 })],
      ],
      'Ekle': [
        [B('rowAdd', 'rowAdd', 'Satır ekle'), B('colAdd', 'colAdd', 'Sütun ekle'), B('rowDel', 'rowDel', 'Satır sil'), B('colDel', 'colDel', 'Sütun sil')],
        [B('chart', 'chart', 'Grafik'), B('tableStyle', 'table', 'Tablo'), B('dv', 'list', 'Açılır liste')],
        [B('template', 'table', 'Bölümlü şablon'), B('image', 'image', 'Hücreye görsel'), B('imageRemove', 'trash', 'Görseli kaldır')],
        [B('sheetAdd', 'file', 'Yeni sayfa'), B('today', 'calendar', 'Bugünün tarihi'), B('now', 'clock', 'Şu anki saat')],
      ],
      'Hesapla': [
        [B('recipes', 'wand', 'Hazır Hesaplar', { big: 1 }), B('sum', 'sigma', 'Toplam', { menu: 1 }), B('fx', null, 'Tüm işlevler', { html: '<span class="fx">fx</span>' })],
        [B('rc:Koşullu', 'filter', 'Koşullu'), B('rc:Para ve Yüzde', 'tag', 'Para ve %'), B('rc:Tarih', 'calendar', 'Tarih'), B('rc:Metin', 'italic', 'Metin')],
        [B('recalc', 'redo', 'Yeniden hesapla')],
        [B('xpFuncs', 'calc', 'Fonksiyonlar'), B('xpCards', 'list', 'Formül kartları'), B('xpCmd', 'pointer', 'Komut çalıştır'), B('xpSample', 'table', 'Örnek tablo')],
      ],
      'Veri': [
        [B('sortA', 'sortA', 'A → Z'), B('sortD', 'sortD', 'Z → A'), B('sortX', 'sortA', 'Özel sırala')],
        [B('filter', 'filter', 'Filtre'), B('filterClear', 'eraser', 'Filtreleri temizle'), B('filterReapply', 'undo', 'Yeniden uygula')],
        [B('dedupe', 'layers', 'Yinelenenleri kaldır'), B('find', 'search', 'Bul / Değiştir'), B('dv', 'list', 'Açılır liste / Kural'), B('fillMenu', 'fillDown', 'Doldur', { menu: 1 })],
      ],
      'Görünüm': [
        [B('zoomOut', 'zoomOut', 'Uzaklaş', { sm: 1 }), { a: 'zoom100', html: '<span id="zoomVal">100%</span>', t: 'Yakınlaştırma', sm: 1 }, B('zoomIn', 'zoomIn', 'Yakınlaş', { sm: 1 })],
        [B('freeze', 'freeze', 'Dondur', { menu: 1 }), B('gridlines', 'grid', 'Kılavuz çizgileri'), B('fxtip', 'calc', 'Formül balonu'), B('selmode', 'pointer', 'Dokunarak seç'), B('fit', 'fit', 'Sütunları sığdır'), B('colChooser', 'columns', 'Sütunlar'), B('hideMenu', 'eyeOff', 'Gizle / göster', { menu: 1 }), B('autoWrap', 'wrap', 'Metni otomatik kaydır')],
        [B('theme', 'moon', 'Tema', { menu: 1 }), B('print', 'print', 'Yazdır / PDF')],
      ],
    };
    const tabs = $('#tabs'), rib = $('#ribbon');
    Object.keys(TABS).forEach((name, i) => {
      tabs.append(h('button', { class: 'tab' + (i === 0 ? ' on' : ''), text: name, onclick: e => { $$('.tab', tabs).forEach(t => t.classList.toggle('on', t === e.currentTarget)); $$('.panel', rib).forEach(p => p.classList.toggle('on', p.dataset.tab === name)); LS.set('tab', name); } }));
      const panel = h('div', { class: 'panel' + (i === 0 ? ' on' : ''), 'data-tab': name });
      TABS[name].forEach(grp => {
        const g = h('div', { class: 'grp' });
        grp.forEach(bt => {
          const el = h('button', { class: 'rb' + (bt.sm ? ' sm' : '') + (bt.big ? ' big' : '') + (bt.menu ? ' hasmenu' : ''), 'data-a': bt.a, title: bt.t, 'aria-label': bt.t, html: (bt.html || icon(bt.i)) + (bt.color ? `<i class="cbar" data-c="${bt.color}"></i>` : '') + (bt.sm ? '' : `<span class="rl">${bt.t}</span>`) });
          el.addEventListener('mousedown', e => e.preventDefault());
          el.addEventListener('click', e => this.act(bt.a, el, e));
          g.append(el);
        });
        panel.append(g);
      });
      rib.append(panel);
    });
    const lt = LS.get('tab', null); if (lt) { const t = $$('.tab', tabs).find(x => x.textContent === lt); t && t.click(); }
    $('#zoomVal').textContent = Math.round(this.zoom * 100) + '%';
    this.colors = { fc: '#dc2626', bg: '#fef08a' }; this.updateColorBars();
  }
  updateColorBars() { $$('.cbar').forEach(b => b.style.background = this.colors[b.dataset.c]); }
  act(a, el, e) {
    const g = this.grid; if (g.editing && !['fx', 'recipes'].includes(a)) g.commitEdit();
    const wb = this.wb;
    if (a.startsWith('rc:')) return this.wiz.openRecipes(a.slice(3));
    switch (a) {
      case 'paste': return U.menu(el, [{ text: 'Yapıştır', icon: 'paste', onClick: () => this.paste() }, { text: 'Yalnızca değerler', icon: 'hash', onClick: () => this.paste('values') }, { text: 'Yalnızca biçim', icon: 'fill', onClick: () => this.paste('formats') }, { text: 'Satır/sütun çevir', icon: 'redo', onClick: () => this.paste('transpose') }]);
      case 'cut': return this.copy(true);
      case 'copy': return this.copy(false);
      case 'painter': {
        if (this._painter) { const p = this._painter; this._painter = null; if (el && el.classList) el.classList.remove('on'); wb.begin(); this.forSel((si, r, c) => wb.patchCell(si, r, c, { s: Object.keys(p).length ? { ...p } : null }), 100); wb.end(); U.toast('✓ Biçim uygulandı'); return; }
        const c = wb.cell(wb.active, this.sel.r, this.sel.c); this._painter = (c && c.s) || {}; if (el && el.classList) el.classList.add('on');
        U.toast('Biçim alındı — hedef hücreleri seçip “Biçim kopyala”ya tekrar basın'); return;
      }
      case 'b': case 'i': case 'u': case 'st': case 'wrap': return this.toggle(a);
      case 'fsUp': return this.fontSize(1); case 'fsDown': return this.fontSize(-1);
      case 'fsVal': return U.menu(el, [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48].map(n => ({ text: String(n), onClick: () => this.styleSel({ fs: n === 11 ? null : n }) })));
      case 'fc': case 'bg': return U.colorPicker(el, c => { if (c) { this.colors[a] = c; this.updateColorBars(); } this.styleSel({ [a]: c }); }, a === 'fc' ? 'Otomatik (siyah)' : 'Dolgu yok');
      case 'alignL': case 'alignC': case 'alignR': { const v = { alignL: 'left', alignC: 'center', alignR: 'right' }[a]; const st = (wb.cell(wb.active, this.sel.r, this.sel.c) || {}).s || {}; return this.styleSel({ ha: st.ha === v ? null : v }); }
      case 'valign': return U.menu(el, [{ text: 'Üste', icon: 'vTop', onClick: () => this.styleSel({ va: 'top' }) }, { text: 'Ortaya', icon: 'vMid', onClick: () => this.styleSel({ va: 'middle' }) }, { text: 'Alta', icon: 'vBot', onClick: () => this.styleSel({ va: 'bottom' }) }]);
      case 'merge': return this.merge();
      case 'nf': return U.menu(el, [...NF_MENU.map(([t, code, ex]) => ({ text: t + '   ' + ex, onClick: () => this.setNF(code) })), { sep: 1 }, { text: 'Özel biçim…', icon: 'hash', onClick: () => this.customNF() }]);
      case 'nfTL': return this.setNF('#,##0.00 ₺'); case 'nfPct': return this.setNF('0%'); case 'nfThou': return this.setNF('#,##0');
      case 'decUp': return this.changeDecimals(1); case 'decDown': return this.changeDecimals(-1);
      case 'border': return U.menu(el, [{ text: 'Tüm kenarlıklar', icon: 'grid', onClick: () => this.borders('all') }, { text: 'Dış kenarlık', icon: 'border', onClick: () => this.borders('outer') }, { text: 'Kalın dış kenarlık', icon: 'border', onClick: () => this.borders('thick') }, { text: 'Alt kenarlık', icon: 'minus', onClick: () => this.borders('bottom') }, { text: 'Çift alt (toplam)', icon: 'minus', onClick: () => this.borders('double') }, { text: 'Üst kenarlık', icon: 'minus', onClick: () => this.borders('top') }, { text: 'Sol', icon: 'alignL', onClick: () => this.borders('left') }, { text: 'Sağ', icon: 'alignR', onClick: () => this.borders('right') }, { sep: 1 }, { text: 'Kenarlık rengi…', swatch: this.penColor || '#000', onClick: () => U.colorPicker(el, c => { this.penColor = c || '#000000'; }, 'Siyah') }, { text: 'Kenarlık yok', icon: 'x', onClick: () => this.borders('none') }]);
      case 'tableStyle': return this.tableStyleDialog();
      case 'rules': return this.rulesDialog();
      case 'clear': return U.menu(el, [{ text: 'İçeriği temizle', icon: 'eraser', onClick: () => this.clearSel('contents') }, { text: 'Biçimi temizle', icon: 'fill', onClick: () => this.clearSel('formats') }, { text: 'Tümünü temizle', icon: 'trash', danger: 1, onClick: () => this.clearSel('all', { clip: true }) }]);
      case 'rowAdd': return this.insertRows(); case 'colAdd': return this.insertCols(); case 'rowDel': return this.deleteRows(); case 'colDel': return this.deleteCols();
      case 'chart': return this.chartDialog();
      case 'template': return this.templateDialog();
      case 'image': return this.insertImage();
      case 'imageRemove': return this.removeImage();
      case 'dv': return this.validationDialog();
      case 'sheetAdd': wb.addSheet(); return this.refreshSheet();
      case 'today': case 'now': { const s = this.sel; const v = a === 'today' ? Math.floor(X.nowSerial()) : X.nowSerial(); wb.begin(); wb.patchCell(wb.active, s.r, s.c, { v, f: null }); wb.setStyle(wb.active, s.r, s.c, { nf: a === 'today' ? 'dd.mm.yyyy' : 'hh:mm' }); wb.end(); return; }
      case 'recipes': return this.wiz.openRecipes();
      case 'fx': return this.wiz.openFunctions();
      case 'sum': return U.menu(el, [['SUM', 'Toplam', 'sigma'], ['AVERAGE', 'Ortalama', 'calc'], ['COUNT', 'Say', 'hash'], ['MAX', 'En büyük', 'sortD'], ['MIN', 'En küçük', 'sortA']].map(([f, t, i]) => ({ text: t, icon: i, onClick: () => this.autoSum(f) })));
      case 'recalc': wb.recalc(); this.grid.render(); return U.toast('Yeniden hesaplandı');
      case 'xpFuncs': return this.panel && this.panel.show('funcs');
      case 'xpCards': return this.panel && this.panel.show('cards');
      case 'xpCmd': return this.focusCommand();
      case 'xpSample': return this.openSample();
      case 'sortA': return this.quickSort(true); case 'sortD': return this.quickSort(false); case 'sortX': return this.sortDialog();
      case 'filter': return this.toggleFilter(); case 'filterClear': return this.clearFilters(); case 'filterReapply': return this.reapplyFilter();
      case 'dedupe': return this.removeDuplicates(); case 'find': return this.findReplace();
      case 'fillMenu': return U.menu(el, [{ text: 'Aşağı doldur', icon: 'fillDown', kbd: 'Ctrl+D', onClick: () => this.fill('down') }, { text: 'Sağa doldur', icon: 'right', kbd: 'Ctrl+R', onClick: () => this.fill('right') }, { text: 'Seri doldur (1, 2, 3…)', icon: 'hash', onClick: () => this.fill('series') }, { sep: 1 }, { text: 'Sütuna uygula (etkin hücredeki formülü tablonun tüm satırlarına)', icon: 'table', onClick: () => this.applyColumnFromActive() }, { text: 'Seçili hücrelere yaz: Ctrl+Enter · tutamaca çift tık: tablonun sonuna kadar', icon: 'info', disabled: true }]);
      case 'zoomIn': return this.setZoom(this.zoom + 0.1); case 'zoomOut': return this.setZoom(this.zoom - 0.1); case 'zoom100': return this.setZoom(1);
      case 'freeze': return U.menu(el, [{ text: 'Üst satırı dondur', onClick: () => this.freeze('row') }, { text: 'İlk sütunu dondur', onClick: () => this.freeze('col') }, { text: 'Seçili hücreye göre dondur', onClick: () => this.freeze('sel') }, { text: 'Dondurmayı kaldır', onClick: () => this.freeze('none') }]);
      case 'fxtip': U.fxTipSet(!U.fxTipOn()); this._fxOff = null; this.onSelChange(); U.toast(U.fxTipOn() ? 'Formül balonu açık: formüllü hücreye tıklayınca formülü gösterir' : 'Formül balonu kapalı'); return;
      case 'gridlines': wb.begin(); wb.snapSheet(wb.active); wb.sheet.grid = wb.sheet.grid === false; wb.end(); return;
      case 'selmode': this.selectMode = !this.selectMode; this.onSelChange(); return U.toast(this.selectMode ? 'Dokunarak seçme açık: sürükleyince hücre seçilir (kaydırmak için iki parmak)' : 'Dokunarak seçme kapalı: sürükleyince sayfa kayar');
      case 'fit': return this.autoFit();
      case 'hideMenu': return U.menu(el, [{ text: 'Sütunlar… (gizle / göster seç)', icon: 'columns', onClick: () => this.colChooser() }, { sep: 1 },
        { text: 'Satırları gizle', icon: 'eyeOff', onClick: () => this.hide('r') }, { text: 'Satırları göster', icon: 'eye', onClick: () => this.hide('r', true) },
        { text: 'Sütunları gizle', icon: 'eyeOff', onClick: () => this.hide('c') }, { text: 'Sütunları göster', icon: 'eye', onClick: () => this.hide('c', true) },
        { text: 'Yalnız seçili sütunları göster', icon: 'eye', onClick: () => this.showOnlyCols() }, { text: 'Bütün sütunları göster', icon: 'eye', disabled: !wb.sheet.hiddenC.size, onClick: () => this.showAllCols() }]);
      case 'colChooser': return this.colChooser();
      case 'autoWrap': return this.toggleAutoWrap();
      case 'theme': return U.menu(el, [['auto', 'Sistem'], ['light', 'Açık'], ['dark', 'Koyu']].map(([k, t]) => ({ text: t, on: this.theme === k, icon: this.theme === k ? 'check' : null, onClick: () => this.applyTheme(k) })));
      case 'print': return IO.print(wb);
    }
  }
  autoSum(fn) {
    const wb = this.wb, si = wb.active, s = this.sel; const g = this.selBounds();
    if (g.r1 !== g.r2 || g.c1 !== g.c2) {
      wb.begin();
      if (g.r2 > g.r1 || g.c1 === g.c2) { for (let c = g.c1; c <= g.c2; c++) wb.patchCell(si, g.r2 + 1, c, { f: `${fn}(${X.addr(g.r1, c)}:${X.addr(g.r2, c)})`, v: null }); wb.end(); this.setSel({ r: g.r2 + 1, c: g.c1, r1: g.r2 + 1, c1: g.c1, r2: g.r2 + 1, c2: g.c2 }); }
      else { wb.patchCell(si, g.r1, g.c2 + 1, { f: `${fn}(${X.addr(g.r1, g.c1)}:${X.addr(g.r1, g.c2)})`, v: null }); wb.end(); this.setSel({ r: g.r1, c: g.c2 + 1, r1: g.r1, c1: g.c2 + 1, r2: g.r1, c2: g.c2 + 1 }); }
      return;
    }
    // yukarıdaki veya soldaki sayıları bul
    const isN = (r, c) => typeof wb.value(si, r, c) === 'number';
    let r = s.r - 1; while (r >= 0 && !isN(r, s.c) && wb.value(si, r, s.c) == null) r--; let r0 = r; while (r0 >= 0 && isN(r0, s.c)) r0--;
    let f;
    if (r >= 0 && isN(r, s.c)) f = `${fn}(${X.addr(r0 + 1, s.c)}:${X.addr(r, s.c)})`;
    else { let c = s.c - 1; while (c >= 0 && isN(s.r, c)) c--; if (c < s.c - 1) f = `${fn}(${X.addr(s.r, c + 1)}:${X.addr(s.r, s.c - 1)})`; }
    if (!f) { this.wiz.openFunctions(fn); return; }
    wb.begin(); wb.patchCell(si, s.r, s.c, { f, v: null }); wb.end(); U.toast('✓ ' + X.FN[fn].tr + ' eklendi');
  }
  customNF() {
    const cur = this.wb.numFmt(this.wb.active, this.sel.r, this.sel.c) || '';
    const v = this.wb.value(this.wb.active, this.sel.r, this.sel.c);
    const inp = h('input', { class: 'inp', value: cur, placeholder: 'Ör: #,##0.00 "adet"' }); const pv = h('div', { class: 'pv-res' });
    const upd = () => { pv.innerHTML = ''; pv.append(h('span', { text: 'Örnek' }), h('b', { text: X.formatValue(typeof v === 'number' ? v : 1234.5, inp.value || null) })); };
    inp.addEventListener('input', upd);
    const body = h('div', { class: 'form' }, h('p', { class: 'hint', html: 'Kodlar: <code>0</code> rakam, <code>#,##0</code> binlik, <code>0.00</code> ondalık, <code>%</code>, <code>dd.mm.yyyy</code> tarih, <code>"metin"</code>' }), inp, pv);
    U.dialog({ title: 'Özel sayı biçimi', body, buttons: [{ text: 'Vazgeç', value: 0 }, { text: 'Uygula', kind: 'primary', value: 1, onClick: () => this.setNF(inp.value.trim() || null) }] }); upd();
  }
  templateDialog() {
    const title = h('input', { class: 'inp', value: 'KLP-L15-2 TAKIMLAR VE ELMASLAR' });
    const columns = h('textarea', { class: 'inp', rows: 5, style: { resize: 'vertical' }, text: 'Sıra\nElmas\nTakım\nNot / Detay\nTakım görseli' });
    const sections = h('textarea', { class: 'inp', rows: 4, style: { resize: 'vertical' }, text: 'FİNİŞ 1 – TORNALAMA (CNC)\nFİNİŞ 2 – TORNALAMA\nFİNİŞ 3 – TORNALAMA' });
    const rows = h('input', { class: 'inp', type: 'number', min: '1', max: '50', value: '5' });
    const imageCol = h('select', { class: 'inp' });
    const syncImageColumns = () => {
      const previous = imageCol.value === '' ? -1 : Number(imageCol.value);
      const labels = columns.value.split(/\r?\n|,/).map(x => x.trim()).filter(Boolean);
      imageCol.innerHTML = '';
      imageCol.append(h('option', { value: '-1', text: 'Görsel sütunu yok' }), ...labels.map((x, i) => h('option', { value: String(i), text: x })));
      const suggested = labels.findIndex(x => /görsel|resim|fotoğraf/i.test(x));
      imageCol.value = Number.isInteger(previous) && previous >= 0 && previous < labels.length ? String(previous) : (suggested >= 0 ? String(suggested) : '-1');
    };
    columns.addEventListener('input', syncImageColumns); syncImageColumns();
    const body = h('div', { class: 'form' },
      h('p', { class: 'hint', text: 'KLP-L15-2 adları yalnızca başlangıç örneğidir; tüm başlıkları değiştirebilirsiniz. Görsel sütununu seçin; hücreye kopyaladığınız resmi Ctrl+V ile yapıştırabilir veya dosya seçicisinden ekleyebilirsiniz. Resim dosyasını özel bir klasöre koymanız gerekmez; görsel çalışma kitabına gömülür. “Görsel dosya adı” sütunu yalnızca metin notudur. Mevcut sayfalarınız korunur.' }),
      h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Ana başlık' }), title),
      h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Sütun başlıkları (her satıra bir başlık)' }), columns),
      h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Alt başlık / bölümler (her satıra bir bölüm)' }), sections),
      h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Bölüm başına boş kayıt satırı' }), rows),
      h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Görsel sütunu (şablon başlangıç yeri)' }), imageCol));
    U.dialog({ title: icon('table') + ' Bölümlü Excel şablonu', body, wide: true, buttons: [
      { text: 'Vazgeç', value: 0 },
      { text: 'Şablonu oluştur', kind: 'primary', value: 1, onClick: () => {
        const names = columns.value.split(/\r?\n|,/).map(x => x.trim()).filter(Boolean);
        const groups = sections.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
        const count = Number(rows.value);
        if (!title.value.trim() || names.length < 2 || names.length > 100 || !groups.length || groups.length > 100 || !Number.isInteger(count) || count < 1 || count > 50 || names.length * groups.length * count > 5000) {
          U.toast('Başlık, en az iki sütun, bir bölüm ve 1–50 satır girin', 'warn'); return false;
        }
        this.createTemplate(title.value.trim(), names, groups, count, Number(imageCol.value));
      } }
    ] });
  }
  createTemplate(title, columns, sections, count, imageCol) {
    const wb = this.wb;
    let name = title.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Şablon';
    const base = name; let suffix = 2;
    while (wb.sheetIndex(name) >= 0) { const tail = ' (' + suffix++ + ')'; name = base.slice(0, 31 - tail.length) + tail; }
    wb.addSheet(name);
    const si = wb.active, sh = wb.sheet, last = columns.length - 1;
    wb.begin(); wb.snapSheet(si);
    sh.grid = false; sh.freezeR = 0; sh.sectionTemplate = true;
    columns.forEach((text, c) => { sh.colW[c] = c === imageCol ? 190 : c === 0 ? 58 : 132; });
    let r = 0;
    wb.patchCell(si, r, 0, { v: title, f: null }); sh.merges.push({ r1: r, c1: 0, r2: r, c2: last });
    wb.setStyle(si, r, 0, { b: 1, fs: 18, fc: '#ffffff', bg: '#164e3f', ha: 'center', va: 'middle' });
    sh.rowH[r++] = 42;
    for (const section of sections) {
      wb.patchCell(si, r, 0, { v: section, f: null }); sh.merges.push({ r1: r, c1: 0, r2: r, c2: last });
      wb.setStyle(si, r, 0, { b: 1, fs: 13, fc: '#173b31', bg: '#dcebe3', va: 'middle', bd: { t: { s: 'medium', c: '#5d806f' }, b: { s: 'medium', c: '#5d806f' } } });
      sh.rowH[r++] = 32;
      columns.forEach((label, c) => {
        wb.patchCell(si, r, c, { v: label, f: null });
        wb.setStyle(si, r, c, { b: 1, fc: '#173b31', bg: '#edf3ef', ha: 'center', va: 'middle', wrap: 1, bd: { t: { s: 'thin', c: '#aabbb1' }, b: { s: 'thin', c: '#aabbb1' }, l: { s: 'thin', c: '#aabbb1' }, r: { s: 'thin', c: '#aabbb1' } } });
      });
      sh.rowH[r++] = 30;
      for (let i = 1; i <= count; i++) {
        for (let c = 0; c < columns.length; c++) {
          const value = c === 0 && /^(sıra|no\.?)$/i.test(columns[c]) ? String(i) : null;
          wb.patchCell(si, r, c, { v: value, f: null });
          wb.setStyle(si, r, c, { va: 'middle', wrap: c !== imageCol, bd: { t: { s: 'thin', c: '#d0d9d4' }, b: { s: 'thin', c: '#d0d9d4' }, l: { s: 'thin', c: '#d0d9d4' }, r: { s: 'thin', c: '#d0d9d4' } } });
        }
        sh.rowH[r++] = imageCol >= 0 ? 112 : 34;
      }
    }
    wb.end();
    this.setSel({ r: sections.length ? 3 : 1, c: 0, r1: sections.length ? 3 : 1, c1: 0, r2: sections.length ? 3 : 1, c2: 0 }, true);
    U.toast('✓ Excel şablonu oluşturuldu; görsel eklemek için hücreyi seçin');
  }
  insertImage() {
    const address = h('input', { class: 'inp', value: X.addr(this.sel.r, this.sel.c), placeholder: 'Ör: E4', autocomplete: 'off', autocapitalize: 'off' });
    const body = h('div', { class: 'form' },
      h('p', { class: 'hint', text: 'Görselin ekleneceği hücrenin adresini yazın. Varsayılan olarak seçili hücre kullanılır; ör. E4. Panodaki resmi Ctrl+V ile yapıştırarak ya da dosyayı sayfaya sürükleyip bırakarak da ekleyebilirsiniz (komutla: add pic to E4). Eklenen görsel sürüklenerek taşınır, sağ alt köşesinden boyutlanır (Shift: serbest oran), sağ tıkla menüsü açılır, Delete ile silinir. Görsel çalışma kitabına gömülür; ayrı bir klasör gerekmez. “Görsel dosya adı” sütunu yalnızca metin notudur.' }),
      h('div', { class: 'frow' }, h('label', { class: 'lbl', text: 'Hedef hücre' }), address));
    const d = U.dialog({ title: icon('image') + ' Hücreye görsel ekle', body, buttons: [
      { text: 'Vazgeç', value: 0 },
      { text: 'Görsel seç', kind: 'primary', onClick: () => {
        const target = IO.refToRange(address.value.trim().toUpperCase());
        if (!target || target.r1 !== target.r2 || target.c1 !== target.c2) { U.toast('Tek bir hücre adresi girin (ör. E4)', 'warn'); address.focus(); return false; }
        d.close(true); setTimeout(() => this.pickImageAt(target.r1, target.c1), 180); return false;
      } }
    ] });
  }
  // Görsel eklemenin TEK yolu motorun `add pic` komutudur (XP.runCommand / XP.addImages): şerit düğmesi, pano ve sürükle-bırak aynı yoldan geçer.
  pickImageAt(row, col) { return this.afterPicAdd(G.XP.runCommand(this.host, 'add pic to ' + X.addr(row, col), { active: { r: row, c: col } }), row, col); }
  addImageFile(file, row, col) { return this.addImageFiles([file], row, col); }
  addImageFiles(files, row, col) {
    if (this.grid.editing) this.grid.commitEdit();
    return this.afterPicAdd(G.XP.addImages(this.host, files, { r: row, c: col }, { offerAi: true }), row, col);
  }
  // sürükle-bırakta farenin altındaki hücre (ızgaranın dışındaysa etkin hücre)
  dropCell(e) {
    let r = this.sel.r1, c = this.sel.c1; const g = this.grid, b = g.wrap.getBoundingClientRect();
    if (e && e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom) { const h = g.hit(e.clientX - b.left, e.clientY - b.top, true); if (h.r != null && h.c != null && h.t !== 'col' && h.t !== 'row') { r = h.r; c = h.c; } }
    return { r, c };
  }
  async afterPicAdd(job, row, col) {
    let res = null; try { res = await job; } catch (e) { console.error(e); }
    if (res && res.ok) { const im = (this.wb.sheet.images || []).filter(x => x.row === row && x.col === col).pop(); if (im) this.selectPic(im); }
    return res;
  }
  // ---------- görsel nesneleri: seç, taşı, boyutla, sil, sırala, çoğalt (hepsi tek Ctrl+Z) ----------
  syncPic() {
    const p = this.picSel; if (!p) return; const list = this.wb.sheet.images || [];
    if (list.includes(p)) return;
    this.picSel = list.find(x => x.row === p.row && x.col === p.col && x.data === p.data) || null;
  }
  selectPic(img) {
    if (img === this.picSel) return;
    this.picSel = img || null;
    if (img) { this.sels = []; this.setSel({ r: img.row, c: img.col, r1: img.row, c1: img.col, r2: img.row, c2: img.col }); }
    else this.grid.render();
  }
  // fn(live, sh): görsel nesnesini yerinde değiştirir; false dönerse geri-al adımı açılmaz
  picEdit(img, fn) {
    const wb = this.wb, si = wb.active, sh = wb.sheet; const live = (sh.images || []).includes(img) ? img : null;
    if (!live) return false;
    if (this.grid.editing) this.grid.commitEdit();
    wb.begin(); wb.snapSheet(si); const r = fn(live, sh); wb.end();
    return r !== false;
  }
  picNatural(img) { const el = this.grid.picImg(img); return el ? { w: el.naturalWidth, h: el.naturalHeight } : null; }
  // w / h'si olmayan (hücreyi dolduran) görselin o anki görünen boyutu: taşınınca / çoğaltılınca küçülmesin diye sabitlenir
  picBox(img, sh) {
    if (img.w > 0 && img.h > 0) return { w: img.w, h: img.h };
    sh = sh || this.wb.sheet; const m = this.wb.mergeAt(this.wb.active, img.row, img.col);
    let bw = 0, bh = 0;
    for (let c = m ? m.c1 : img.col; c <= (m ? m.c2 : img.col); c++) bw += sh.colW[c] || G.XG.DEF_W;
    for (let r = m ? m.r1 : img.row; r <= (m ? m.r2 : img.row); r++) bh += sh.rowH[r] || G.XG.DEF_H;
    bw = Math.max(16, bw - 8); bh = Math.max(16, bh - 8);
    const n = this.picNatural(img); if (!n) return { w: bw, h: bh };
    const k = Math.min(bw / n.w, bh / n.h); return { w: Math.max(8, Math.round(n.w * k)), h: Math.max(8, Math.round(n.h * k)) };
  }
  movePic(img, r, c) {
    if (img.row === r && img.col === c) return false;
    const ok = this.picEdit(img, (o, sh) => { const b = this.picBox(o, sh); o.w = b.w; o.h = b.h; o.row = r; o.col = c; });
    if (ok) { this.setSel({ r, c, r1: r, c1: c, r2: r, c2: c }); U.toast('✓ Görsel ' + X.addr(r, c) + ' hücresine taşındı'); }
    return ok;
  }
  resizePic(img, w, h, stretch) {
    w = Math.max(12, Math.min(4000, Math.round(w))); h = Math.max(12, Math.min(4000, Math.round(h)));
    return this.picEdit(img, o => { o.w = w; o.h = h; if (stretch) o.stretch = 1; else delete o.stretch; });
  }
  deletePic(img) {
    img = img || this.picSel; if (!img) return false;
    const ok = this.picEdit(img, (o, sh) => { sh.images = sh.images.filter(x => x !== o); });
    if (ok) { this.picSel = null; this.grid.render(); U.toast('✓ Görsel silindi (Ctrl+Z ile geri gelir)'); }
    return ok;
  }
  picOrder(img, front) {
    const list = this.wb.sheet.images || []; const i = list.indexOf(img);
    if (i < 0 || list.length < 2 || (front ? i === list.length - 1 : i === 0)) { U.toast(front ? 'Görsel zaten en önde' : 'Görsel zaten en arkada'); return false; }
    return this.picEdit(img, (o, sh) => { const rest = sh.images.filter(x => x !== o); sh.images = front ? rest.concat([o]) : [o].concat(rest); });
  }
  picFitCell(img) { const ok = this.picEdit(img, o => { delete o.w; delete o.h; delete o.stretch; }); if (ok) U.toast('✓ Görsel hücresine sığdırıldı (hücre büyüdükçe o da büyür)'); return ok; }
  picOriginal(img) {
    const n = this.picNatural(img); if (!n) { U.toast('Görsel henüz yüklenmedi', 'warn'); return false; }
    return this.picEdit(img, o => { o.w = n.w; o.h = n.h; delete o.stretch; });
  }
  async picReplace(img) {
    let got = null; try { got = await G.XP.pickImages({ source: 'file' }); } catch (e) { U.toast(e.message || String(e), 'warn'); return false; }
    const im = got && got[0]; if (!im) return false;
    const ok = this.picEdit(img, o => {
      if (o.w > 0 && o.h > 0 && !o.stretch && im.w && im.h) o.h = Math.max(8, Math.round(o.w * im.h / im.w));   // kutu yeni görselin oranına uyar
      o.data = im.data; o.ext = im.ext; if (im.name && !o.alt) o.alt = String(im.name).slice(0, 120);
    });
    if (ok) U.toast('✓ Görsel değiştirildi' + (im.from ? ' (küçültüldü: ' + im.from.w + '×' + im.from.h + ' → ' + im.w + '×' + im.h + ')' : ''));
    return ok;
  }
  copyPic(cut) {
    const img = this.picSel; if (!img) return '';
    const b = this.picBox(img); const copy = Object.assign({}, img, { w: b.w, h: b.h });
    const mark = '[Excello görseli' + (img.alt ? ': ' + img.alt : '') + ' #' + Date.now().toString(36) + ']';
    this.picClip = { mark, img: copy }; this.clip = null; this.clipExtra = null; this.clipData = null; this.clipTSV = null;
    try { navigator.clipboard && navigator.clipboard.writeText(mark).catch(() => { }); } catch (e) { }   // menüden kopyalamada da pano eşleşsin
    if (cut) this.deletePic(img);
    U.toast(cut ? '✓ Görsel kesildi: hedef hücreyi seçip Ctrl+V' : '✓ Görsel kopyalandı: hedef hücreyi seçip Ctrl+V');
    return mark;
  }
  pastePic() {
    const src = this.picClip && this.picClip.img; if (!src) return false;
    const wb = this.wb, si = wb.active, sh = wb.sheet; let r = this.sel.r1; const c = this.sel.c1;
    while ((sh.images || []).some(x => x.row === r && x.col === c)) r++;   // aynı hücrede görsel varsa bir alt satıra (üst üste tam binmesin)
    if (this.grid.editing) this.grid.commitEdit();
    const o = Object.assign({}, src, { row: r, col: c });
    wb.begin(); wb.snapSheet(si); sh.images = (sh.images || []).concat([o]); wb.end();
    this.picSel = o; this.setSel({ r, c, r1: r, c1: c, r2: r, c2: c }, true);
    U.toast('✓ Görsel ' + X.addr(r, c) + ' hücresine yapıştırıldı');
    return true;
  }
  picMenu(x, y, img) {
    const at = { left: x, top: y, bottom: y }; const n = (this.wb.sheet.images || []).length;
    const sized = img.w > 0 && img.h > 0;
    U.menu(at, [
      { head: (img.alt ? '«' + img.alt + '» · ' : 'Görsel · ') + X.addr(img.row, img.col) + (sized ? ' · ' + Math.round(img.w) + '×' + Math.round(img.h) : ' · hücreye sığar') },
      { text: 'Kes', icon: 'cut', kbd: 'Ctrl+X', onClick: () => { this.picSel = img; this.copyPic(true); } },
      { text: 'Kopyala', icon: 'copy', kbd: 'Ctrl+C', onClick: () => { this.picSel = img; this.copyPic(false); this.grid.render(); } },
      { sep: 1 },
      { text: 'Öne getir', icon: 'layers', disabled: n < 2, onClick: () => this.picOrder(img, true) },
      { text: 'Arkaya gönder', icon: 'layers', disabled: n < 2, onClick: () => this.picOrder(img, false) },
      { sep: 1 },
      { text: 'Hücreye sığdır', icon: 'fit', disabled: !sized, onClick: () => this.picFitCell(img) },
      { text: 'Özgün boyut', icon: 'image', onClick: () => this.picOriginal(img) },
      { text: 'Değiştir…', icon: 'folder', onClick: () => this.picReplace(img) },
      { sep: 1 },
      { text: 'Sil', icon: 'trash', kbd: 'Del', danger: 1, onClick: () => this.deletePic(img) }
    ]);
  }
  removeImage() {
    const wb = this.wb, sh = wb.sheet, g = this.selBounds();
    const found = (sh.images || []).some(image => image.row >= g.r1 && image.row <= g.r2 && image.col >= g.c1 && image.col <= g.c2);
    if (!found) { U.toast('Seçili hücrelerde görsel yok'); return; }
    wb.begin(); wb.snapSheet(wb.active);
    sh.images = sh.images.filter(image => image.row < g.r1 || image.row > g.r2 || image.col < g.c1 || image.col > g.c2);
    wb.end(); U.toast('✓ Görsel kaldırıldı');
  }

  // ---------- üst çubuk, formül çubuğu, klavye ----------
  bindTop() {
    $('#btnUndo').onclick = () => { this.grid.editing && this.grid.cancelEdit(); this.wb.undo(); };
    $('#btnRedo').onclick = () => { this.grid.editing && this.grid.cancelEdit(); this.wb.redo(); };
    $('#btnSave').onclick = () => this.save();
    $('#btnMenu').onclick = () => this.fileMenu();
    $('#btnAddSheet').onclick = () => { this.wb.addSheet(); this.refreshSheet(); };
    const dn = $('#docName'); dn.addEventListener('change', () => { this.wb.name = dn.value.trim() || 'Çalışma'; this.wb.dirty = true; this.scheduleSave(); });
    dn.addEventListener('keydown', e => { if (e.key === 'Enter') dn.blur(); });
    $('#stats').onclick = e => { if (!this.stats) return; const s = this.stats; const f = v => X.formatValue(v, '#,##0.####'); U.menu(e.currentTarget, [{ head: 'Seçim özeti' }, { text: 'Toplam: ' + f(s.sum), icon: 'sigma', onClick: () => this.autoSum('SUM') }, { text: 'Ortalama: ' + f(s.avg), icon: 'calc', onClick: () => this.autoSum('AVERAGE') }, { text: 'Sayı adedi: ' + s.n, icon: 'hash', onClick: () => this.autoSum('COUNT') }, { text: 'Dolu hücre: ' + s.cnt, icon: 'hash' }, { text: 'En küçük: ' + (s.n ? f(s.mn) : '-'), icon: 'sortA', onClick: () => this.autoSum('MIN') }, { text: 'En büyük: ' + (s.n ? f(s.mx) : '-'), icon: 'sortD', onClick: () => this.autoSum('MAX') }]); };
    this.nameBox.onclick = async () => { const v = await U.prompt('Git', this.nameBox.textContent, 'Hücre ya da alan (ör: B5 veya A1:D20)'); if (!v) return; const g = IO.refToRange(v.trim().toUpperCase()); if (g) this.setSel({ r: g.r1, c: g.c1, ...g }, true); else U.toast('Geçersiz adres', 'warn'); };
    $('#btnFx').onclick = () => this.wiz.openFunctions();
    const toModern = async () => { if (this.grid.editing) this.grid.commitEdit(); await this.saveLocal(true); LS.set('ui', 'modern'); location.href = 'index.html'; };
    $('#vModern').onclick = toModern;
    $('#vClassic').onclick = () => U.toast('Klasik görünümdesiniz');
    $('#btnTheme').onclick = () => { const dark = document.documentElement.classList.contains('dark'); this.applyTheme(dark ? 'light' : 'dark'); };
    $('#btnPanel').onclick = () => this.panel && this.panel.toggle();
    $('#btnMulti').onclick = () => this.setMultiMode(!this.multiMode);
    $('#btnFuncs').onclick = () => this.panel && this.panel.toggle('funcs');
    $('#btnCards').onclick = () => this.panel && this.panel.toggle('cards');
    $('#btnRecipes').onclick = () => this.wiz.openRecipes();
    $('#fOk').onclick = () => this.grid.commitEdit();
    $('#fCancel').onclick = () => this.grid.cancelEdit();
    // dosya bırakma
    addEventListener('dragover', e => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; });
    addEventListener('drop', e => {
      e.preventDefault(); const fs = Array.from((e.dataTransfer && e.dataTransfer.files) || []); if (!fs.length) return;
      // görsel dosyası: bırakılan hücreye (ızgaranın dışına bırakıldıysa etkin hücreye) eklenir; başka dosya: açılır
      const imgs = G.XP && G.XP.isImageFile ? fs.filter(G.XP.isImageFile) : [];
      if (imgs.length && !U.topDialog()) {
        const t = this.dropCell(e); this.addImageFiles(imgs, t.r, t.c); return;
      }
      this.openFileObj(fs[0]);
    });
  }
  bindFbar() {
    const fi = this.fInput, g = this.grid;
    // çok satırlı, kendiliğinden büyüyen çubuk (düzenleme sürerken ya da odaktayken büyür; gezinirken tek satır)
    if (U.growField && fi.nodeName === 'TEXTAREA') U.growField(fi, { max: 6, active: () => !!g.editing || document.activeElement === fi });
    U.formulaAutocomplete(fi, () => this.wb, () => g.editing ? { si: g.editing.si, r: g.editing.r, c: g.editing.c } : { si: this.wb.active, r: this.sel.r, c: this.sel.c },
      { preview: m => g.setMarks('fx', m ? [Object.assign({ color: '#f59e0b' }, m)] : null) });
    fi.addEventListener('focus', () => { if (this.pick && this.pick.active) { fi.blur(); return; } if (!g.editing) { g.startEdit(null, 'edit', 'fbar'); } else g.editing.src = 'fbar'; });
    fi.addEventListener('input', () => { g._refIns = null; g.syncInputs(fi); g.updateRefMarks(); });
    fi.addEventListener('keydown', e => g.editorKey(e, fi));
    this.fbarX = null;   // initPanel'de XP.attachBar bağlanır
    fi.addEventListener('blur', () => { setTimeout(() => { if (!g.editing || g.editing.src !== 'fbar') return; const ae = document.activeElement; if (ae === fi || ae === g.editor) return; if (U.topDialog()) return;
      // odak sağ panele / blok alanına geçtiyse yarım metin hücreye YAZILMAZ: düzenleme bekler (metin çubukta durur; Enter / ✓ yazar, Esc / ✗ vazgeçer)
      if (ae && ae.closest && ae.closest('.xp-panel, .xb-root')) return;
      g.commitEdit(); }, 150); });
  }
  onEditStart() { $('#fbar').classList.add('editing'); }
  onEditInput() { if (this.fbarX) this.fbarX.refresh(); }
  bindKeys() {
    const k1 = k => typeof k === 'string' && [...k].length === 1;
    document.addEventListener('keydown', e => {
      const g = this.grid; const a = e.target;
      const inField = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
      // Esc pencereyi kapatır; odak penceredeki bir kutudaysa da (Bul / Git / Yeniden adlandır / süzgeç araması). Önce odak girdideyken kapanmıyordu.
      // Pencere içi öğe Esc'i kendisi kullandıysa (öneri listesi kapatma vb.) dokunulmaz.
      if (U.topDialog() || inField) {
        const d = U.topDialog();
        if (e.key === 'Escape' && d && !e.defaultPrevented && (!inField || (d.back && d.back.contains(a)))) { e.preventDefault(); d.close(null); }
        // pencere açıldı ama odak henüz içinde değil (Git / Yeniden adlandır kutusu biraz sonra odaklanıyor): hızlı yazılan ilk harfler
        // kayboluyor, Enter ise hâlâ odaklı olan açan düğmeye basıp ikinci pencere açıyordu → tuş penceredeki ilk kutuya yönlendirilir
        else if (d && d.back && !inField && !d.back.contains(a) && !e.ctrlKey && !e.metaKey && !e.altKey && (k1(e.key) || e.key === 'Enter')) {
          const ins = d.el.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=color]), textarea, select');
          const inp = ins.length === 1 && ins[0].tagName !== 'SELECT' ? ins[0] : null;   // yalnız tek kutulu pencere (Git, Yeniden adlandır, sor): çok kutuluda dokunma
          if (e.key === 'Enter') { e.preventDefault(); if (inp) { inp.focus(); inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); } }
          else if (inp) { inp.focus(); inp.select(); }
        }
        return;
      }
      if (this.pick && this.pick.active) { if (e.key === 'Enter') $('#pickOk').click(); if (e.key === 'Escape') $('#pickCancel').click(); }
      const k = e.key, ctrl = e.ctrlKey || e.metaKey;
      if (this.picSel) {
        // seçili görsel: Delete siler, Esc seçimi bırakır; ok / yazma tuşları görseli bırakıp hücrede sürer (Ctrl+C / X / V pano olaylarından)
        if (!ctrl && (k === 'Delete' || k === 'Backspace')) { e.preventDefault(); this.deletePic(); return; }
        if (k === 'Escape') { e.preventDefault(); this.selectPic(null); return; }
        if (!ctrl && (/^Arrow/.test(k) || k === 'Enter' || k === 'Tab' || k === 'F2' || k.length === 1)) this.selectPic(null);
      }
      if (ctrl) {
        const kl = k.toLowerCase();
        const map = { z: () => this.wb.undo(), y: () => this.wb.redo(), b: () => this.toggle('b'), i: () => this.toggle('i'), u: () => this.toggle('u'), s: () => this.save(), o: () => this.openFile(), f: () => this.findReplace(), h: () => this.findReplace(true), d: () => this.fill('down'), r: () => this.fill('right'), p: () => IO.print(this.wb), a: () => this.setSel({ r: this.sel.r, c: this.sel.c, r1: 0, c1: 0, r2: g.nR - 1, c2: g.nC - 1 }) };
        if (kl === 'z' && e.shiftKey) { e.preventDefault(); this.wb.redo(); return; }
        if (kl === 'l' && e.shiftKey) { e.preventDefault(); this.toggleFilter(); return; }   // Ctrl+Shift+L: Excel gibi filtre aç / kapat
        if (kl === 't' && !e.shiftKey && !e.altKey) { e.preventDefault(); this.tableStyleDialog(); return; }   // Ctrl+T: Excel gibi tablo oluştur (başlık, bantlı satır, filtre)
        if (map[kl]) { e.preventDefault(); map[kl](); return; }
        if (k === 'Home') { e.preventDefault(); this.setSel({ r: 0, c: 0, r1: 0, c1: 0, r2: 0, c2: 0 }, true); return; }
        if (k === 'End') { e.preventDefault(); const d = this.wb.dims(this.wb.active); const r = Math.max(0, d.rows - 1), c = Math.max(0, d.cols - 1); this.setSel({ r, c, r1: r, c1: c, r2: r, c2: c }, true); return; }
        if (/^Arrow/.test(k)) { e.preventDefault(); this.moveSel(k.slice(5).toLowerCase(), e.shiftKey, true); return; }
        if (k === '+' || k === '=') { e.preventDefault(); this.setZoom(this.zoom + 0.1); return; } if (k === '-') { e.preventDefault(); this.setZoom(this.zoom - 0.1); return; } if (k === '0') { e.preventDefault(); this.setZoom(1); return; }
        return;
      }
      // Alt+↓ (Excel): süzgeç başlığındaki hücrede ▾ kutusunu açar
      if (k === 'ArrowDown' && e.altKey) { const fh = U.filterHeads(this.wb.sheet).find(f => this.sel.r === f.r && this.sel.c >= f.c1 && this.sel.c <= f.c2); if (fh) { e.preventDefault(); this.openFilter(this.sel.c, fh.name); return; } }
      if (/^Arrow/.test(k)) { e.preventDefault(); this.moveSel(k.slice(5).toLowerCase(), e.shiftKey); return; }
      if (k === 'Enter') { e.preventDefault(); this.moveSel(e.shiftKey ? 'up' : 'enter'); return; }
      if (k === 'Tab') { e.preventDefault(); this.moveSel(e.shiftKey ? 'tabL' : 'tab'); return; }
      if (k === 'PageDown') { e.preventDefault(); this.moveSel('pgdn'); return; } if (k === 'PageUp') { e.preventDefault(); this.moveSel('pgup'); return; }
      if (k === 'Home') { e.preventDefault(); this.setSel({ r: this.sel.r, c: 0, r1: this.sel.r, c1: 0, r2: this.sel.r, c2: 0 }, true); return; }
      if (k === 'F2') { e.preventDefault(); g.startEdit(null, 'edit'); return; }
      if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); this.clearSel('all'); return; }   // içerik + biçim: silinen yer normal boş hücre olur
      if (k === 'Escape' && this.multiMode) { this.setMultiMode(false); return; }
      if (k === 'Escape') { this.clip = null; this.clipExtra = null; this.clipData = null; if (this.sels.length) { this.sels = []; this.onSelChange(); } g.render(); return; }
      if (k.length === 1 && !e.altKey) { e.preventDefault(); g.startEdit(k, 'enter'); }
    });
  }

  // ---------- dosya ----------
  fileMenu() {
    const wb = this.wb;
    const body = h('div', { class: 'drawer' });
    const item = (ic, t, sub, fn) => h('button', { class: 'ditem', onclick: () => { d.close(); fn(); } }, h('span', { class: 'dic', html: icon(ic) }), h('span', null, h('b', { text: t }), sub ? h('small', { text: sub }) : null));
    body.append(
      item('file', 'Yeni', 'Boş çalışma kitabı', () => this.newDoc()),
      item('folder', 'Aç', 'Excel (xlsx, xls, xltx, xlt), PDF, ODS, CSV, JSON, Numbers', () => this.openFile()),
      item('save', 'Kaydet', (wb.format || 'xlsx').toUpperCase() + ' olarak', () => this.save()),
      h('div', { class: 'dhead', text: 'Farklı kaydet' }),
      h('div', { class: 'fmtgrid' }, ...['xlsx', 'xls', 'xltx', 'xlt', 'ods', 'csv', 'json', 'pdf'].filter(f => IO.FORMATS[f]).map(f => h('button', { class: 'fmt', onclick: () => { d.close(); this.saveAs(f); } }, h('b', { text: '.' + f }), h('small', { text: IO.FORMATS[f].name.replace(/\s*\(.*\)/, '') })))),
      h('div', { class: 'dhead', text: 'İçe aktar / Dışa aktar' }),
      h('div', { class: 'fmtgrid xp-io' },
        h('button', { class: 'fmt', 'data-imp': '1', onclick: () => { d.close(); this.importFile(); } }, h('b', { text: 'İçe aktar' }), h('small', { text: '.xlsx · .pdf · .json · .csv' })),
        ...[['xlsx', 'Excel (.xlsx)'], ['pdf', 'PDF'], ['json', 'JSON'], ['csv', 'CSV']].map(([f, t]) => h('button', { class: 'fmt', 'data-exp': f, onclick: () => { d.close(); this.exportAs(f); } }, h('b', { text: t }), h('small', { text: 'Dışa aktar (indir)' })))),
      item('file', 'PDF olarak indir', 'Bu sayfa; geniş tablo yatay sayfaya sığar, başlık her sayfada yinelenir. Excello\'da geri açılınca tablo birebir gelir', () => this.exportAs('pdf')),
      ...(wb.sheets.length > 1 ? [item('file', 'PDF olarak indir: bütün sayfalar (' + wb.sheets.length + ')', 'Her sayfa yeni PDF sayfasından başlar', () => this.exportAs('pdf', { sheets: 'all' }))] : []),
      item('print', 'Yazdır', 'Yazıcıya gönder', () => IO.print(wb)),
      item('table', 'Örnek tabloyu aç', 'Satış/stok örneği: TR ve EN formüller, hazır fonksiyonlar (def) — ayrı belge olarak açılır', () => this.openSample()),
      item('chart', 'Grafikli örnek tablo', 'Grafik, renk kuralı ve açılır liste örneği', () => this.sample()),
      item('layers', 'Şablonlar', 'Hazır ve kaydedilmiş şablonlar (Modern görünüm)', async () => { await this.saveLocal(true); LS.set('ui', 'modern'); location.href = 'index.html?templates=1'; }),
      item('layers', 'Modern görünüme geç', 'Aynı çalışma; kayıt listesi, kartlar, özet ve grafik', async () => { await this.saveLocal(true); LS.set('ui', 'modern'); location.href = 'index.html'; }),
    );
    const recent = h('div', { class: 'recent' }); body.append(h('div', { class: 'dhead', text: 'Son çalışmalar (bu cihazda)' }), recent);
    DB.all().then(list => {
      list = list.filter(doc => !doc.isTemplate);
      list.sort((a, b) => b.updated - a.updated);
      if (!list.length) recent.append(h('p', { class: 'hint', text: 'Henüz yok.' }));
      for (const doc of list.slice(0, 30)) recent.append(h('div', { class: 'ritem' + (doc.id === this.docId ? ' on' : '') }, h('button', { class: 'rname', onclick: () => { d.close(); this.openDoc(doc.id); } }, h('b', { text: doc.name }), h('small', { text: new Date(doc.updated).toLocaleString('tr-TR') })), h('button', { class: 'ic ghost', title: 'Sil', html: icon('trash'), onclick: async () => { if (doc.id === this.docId) { U.toast('Açık olan çalışma silinemez'); return; } await DB.del(doc.id); recent.querySelector(`[data-x]`); d.close(); this.fileMenu(); } })));
    }).catch(() => recent.append(h('p', { class: 'hint', text: 'Kayıt alanına erişilemedi.' })));
    body.append(h('p', { class: 'about', html: 'Excello · internetsiz çalışır · tüm veriler yalnızca bu cihazda saklanır' }));
    const d = U.dialog({ title: '<span class="logo-sm">E</span> Dosya', body, cls: 'leftdrawer' });
  }
  async newDoc() { this.saveLocal(true); const wb = new M.Workbook(); wb.format = 'xlsx'; this.docId = this.newId(); LS.set('cur', this.docId); this.fileHandle = null; this.attach(wb); this.saveLocal(true); }
  async openDoc(id) { await this.saveLocal(true); const doc = await DB.get(id); if (!doc) return; const wb = M.Workbook.fromJSON(doc.data); wb.format = doc.format || 'xlsx'; this.docId = id; LS.set('cur', id); this.fileHandle = null; this.attach(wb); }
  async openFile() {
    if (G.showOpenFilePicker && !isIOS) {
      try { const [hd] = await G.showOpenFilePicker({ types: [{ description: 'Tablolar', accept: { 'application/octet-stream': IO.OPEN_ACCEPT.split(',') } }], excludeAcceptAllOption: false }); const f = await hd.getFile(); await this.openFileObj(f, hd); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const inp = h('input', { type: 'file', accept: IO.OPEN_ACCEPT, style: { display: 'none' } });
    inp.onchange = () => { const f = inp.files[0]; if (f) this.openFileObj(f); inp.remove(); };
    document.body.append(inp); inp.click();
  }
  async openFileObj(f, handle) {
    const busy = this.busy('Açılıyor: ' + f.name);
    try { await this.saveLocal(true); const wb = await IO.open(f); this.docId = this.newId(); LS.set('cur', this.docId); this.attach(wb); this.fileHandle = handle || null; this.handleFmt = wb.format; this.saveLocal(true); U.toast('✓ ' + f.name + ' açıldı'); }
    catch (e) { console.error(e); U.alert('Dosya açılamadı: ' + (e.message || e), 'Hata'); }
    finally { busy(); }
  }
  async openFromUrl(u) {
    try { const blob = await new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('GET', u); x.responseType = 'blob'; x.onload = () => (x.status === 0 || x.status === 200) ? res(x.response) : rej(new Error(x.status)); x.onerror = () => rej(new Error('okunamadı')); x.send(); }); const name = decodeURIComponent(u.split(/[\\/]/).pop()); await this.openFileObj(new File([blob], name)); }
    catch (e) { U.alert('Dosya açılamadı: ' + u, 'Hata'); }
  }
  busy(msg) { const el = h('div', { class: 'busy' }, h('div', { class: 'spin' }), h('span', { text: msg })); document.body.append(el); return () => el.remove(); }
  async save() {
    if (this.grid.editing) this.grid.commitEdit();
    const fmt = this.wb.format || 'xlsx';
    if (this.fileHandle && this.handleFmt === fmt) {
      const busy = this.busy('Kaydediliyor…');
      try { const res = await IO.save(this.wb, fmt); const w = await this.fileHandle.createWritable(); await w.write(res.blob); await w.close(); this.wb.dirty = false; U.toast('✓ Kaydedildi: ' + this.fileHandle.name); return; }
      catch (e) { console.warn(e); } finally { busy(); }
    }
    return this.saveAs(fmt);
  }
  async saveAs(fmt, opts) {
    if (this.grid.editing) this.grid.commitEdit();
    const F = IO.FORMATS[fmt]; const name = (this.wb.name || 'Excello') + '.' + F.ext;
    let handle = null;
    if (G.showSaveFilePicker && !isIOS) {
      try { handle = await G.showSaveFilePicker({ suggestedName: name, types: [{ description: F.name, accept: { [F.mime]: ['.' + F.ext] } }] }); }
      catch (e) { if (e.name === 'AbortError') return; handle = null; }
    }
    const busy = this.busy('Hazırlanıyor…'); let res;
    try { res = await IO.save(this.wb, fmt, opts); } catch (e) { busy(); console.error(e); U.alert('Kaydedilemedi: ' + (e.message || e), 'Hata'); return; }
    busy();
    if (handle && fmt === 'pdf') { try { const w = await handle.createWritable(); await w.write(res.blob); await w.close(); U.toast('✓ Kaydedildi: ' + handle.name); return; } catch (e) { console.warn(e); } }
    if (handle && fmt !== 'pdf') {
      try { const w = await handle.createWritable(); await w.write(res.blob); await w.close(); this.fileHandle = handle; this.handleFmt = fmt; this.wb.format = fmt; this.wb.name = handle.name.replace(/\.[^.]+$/, ''); $('#docName').value = this.wb.name; this.wb.dirty = false; this.saveLocal(true); U.toast('✓ Kaydedildi: ' + handle.name); return; }
      catch (e) { console.warn(e); }
    }
    if (fmt !== 'csv' && fmt !== 'pdf') { this.wb.format = fmt; this.saveLocal(true); }
    this.deliver(res.blob, res.name, res.mime);
  }
  deliver(blob, name, mime) {
    // iPad/telefon: paylaş menüsü (Dosyalar'a kaydet); bilgisayar: indir
    const file = new File([blob], name, { type: mime });
    const canShare = navigator.canShare && navigator.canShare({ files: [file] });
    const download = () => { const url = URL.createObjectURL(blob); const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000); };
    if (canShare && isMobile()) {
      const d = U.dialog({ title: icon('check') + ' Dosya hazır', body: h('div', { class: 'form' }, h('p', { text: name }), h('p', { class: 'hint', text: '“Paylaş” ile Dosyalar uygulamasına kaydedebilir, WhatsApp veya e-posta ile gönderebilirsiniz.' })), buttons: [{ text: 'İndir', onClick: () => { download(); }, value: 1 }, { text: 'Paylaş / Kaydet', kind: 'primary', onClick: () => { navigator.share({ files: [file], title: name }).catch(() => { }); }, value: 1 }] });
      return;
    }
    download(); U.toast('✓ İndirildi: ' + name);
  }
  scheduleSave() { clearTimeout(this._saveT); const s = $('#saveState'); s.textContent = 'Kaydediliyor…'; s.classList.add('dirty'); this._saveT = setTimeout(() => this.saveLocal(), 1200); }
  async saveLocal(now) {
    clearTimeout(this._saveT);
    if (!this.docId) return;
    try { await DB.put({ id: this.docId, name: this.wb.name || 'Çalışma', updated: Date.now(), data: this.wb.toJSON(), format: this.wb.format || 'xlsx' }); LS.set('cur', this.docId); $('#saveState').textContent = 'Kaydedildi'; $('#saveState').classList.remove('dirty'); }
    catch (e) { $('#saveState').textContent = 'Yerel kayıt yapılamadı'; }
  }
  // ---------- sağ panel (js/panel.js) ----------
  initPanel() {
    if (!G.XP) return;
    const app = this;
    this.host = {
      wb: () => app.wb,
      si: () => app.wb.active,
      ranges: () => app.allRanges().map(g => {
        const nR = app.grid.nR || 200, nC = app.grid.nC || 30;
        const col = g.r1 === 0 && g.r2 >= nR - 1, row = g.c1 === 0 && g.c2 >= nC - 1;
        return Object.assign({ r1: g.r1, c1: g.c1, r2: col ? X.MAXR - 1 : g.r2, c2: row ? X.MAXC - 1 : g.c2 }, col ? { col: true } : null, row ? { row: true } : null);
      }),
      activeCell: () => ({ r: app.sel.r, c: app.sel.c }),
      activate: name => { const i = app.wb.sheetIndex(name); if (i < 0) return; const sh = app.wb.sheet; sh._sel = app.sel; app.wb.active = i; app.refreshSheet(); },
      select: g => { const r1 = Math.min(g.r1, g.r2 == null ? g.r1 : g.r2), r2 = Math.max(g.r1, g.r2 == null ? g.r1 : g.r2), c1 = Math.min(g.c1, g.c2 == null ? g.c1 : g.c2), c2 = Math.max(g.c1, g.c2 == null ? g.c1 : g.c2); app.setSel({ r: r1, c: c1, r1, c1, r2, c2 }, true); },
      insertText: text => app.insertToBar(text),
      setCell: (r, c, text) => { if (app.grid.editing) app.grid.cancelEdit();   // panelden hücreye yazılıyorsa çubukta bekleyen yarım metin geçersizdir
        const ok = app.commitInput(app.wb.active, r, c, String(text)); app._skipMove = false; app.grid.render(); app.onSelChange(); return ok; },
      // formülü (r, c)'ye yazıp tablonun bütün veri satırlarına uygular; true/false ya da Promise<boolean> (üzerine yazma onayı)
      applyColumn: (r, c, text) => app.applyColumn(app.wb.active, r, c, text, { reanchor: true }),
      refresh: () => { app.grid.geoKey = ''; app.grid.render(); app.renderTabs(); app.renderCharts(); app.onSelChange(); },
      save: () => app.scheduleSave(),
      dock: $('#mainRow'),
      preview: false,
      // geçici tablo vurgusu (blok şeridi / formül yardımcısı): marks(sahip, [{ si, r1, c1, r2, c2, color, label? }]) — boş liste kaldırır
      marks: (owner, list) => app.grid.setMarks(owner, list),
      // kutu görünümü: tablodaki tık → { t: 'cell', r, c } · { t: 'col', c } (ızgara dışı / görsel: null)
      pickAt: e => { const g = app.grid, t = e && e.target; if (!t || !g.scroller.contains(t) || (t.closest && t.closest('.chart'))) return null; const p = g.local(e), q = g.hit(p.x, p.y, true); if (q.t === 'col' || q.t === 'colB') return { t: 'col', c: q.c }; if (q.r != null && q.c != null && ['cell', 'handle', 'filter', 'dv'].includes(q.t)) return { t: 'cell', r: q.r, c: q.c }; return null; },
      theme: () => document.documentElement.classList.contains('dark') ? 'dark' : 'light',
      onLayout: () => { app.grid.resize(); app.positionCharts(); if (app.panel) $('#btnPanel').classList.toggle('on', app.panel.isOpen()); }
    };
    this.panel = G.XP.mount(this.host);
    $('#btnPanel').classList.toggle('on', this.panel.isOpen());
    // Bilgi (?) düğmesi: komut sözlüğü + gerçekten çalıştırılmış örnekler (F1 de açar)
    if (G.XP.info && !$('#btnInfo') && $('#btnCards')) $('#btnCards').insertAdjacentElement('afterend', h('button', { id: 'btnInfo', class: 'xp-topbtn', title: 'Bilgi: komutlar ve örnekleri (F1)', 'aria-label': 'Bilgi (F1)', html: icon('help') + '<span class="xp-tl">Bilgi</span>', onclick: () => G.XP.info(this.host) }));
    // panodan yapıştırılan / sayfaya bırakılan görsel (asistan sekmesi açık değilken): etkin / bırakılan hücreye
    G.XP.imageSink = { paste: files => this.addImageFiles(files, this.sel.r1, this.sel.c1), drop: (files, e) => { const t = this.dropCell(e); this.addImageFiles(files, t.r, t.c); } };
    this.fbarX = G.XP.attachBar(this.fInput, this.host, { enter: false, badgeParent: $('#fbar'), active: () => !!this.grid.editing });
    // rozeti giriş kutusunun hemen sağına taşı
    const b = this.fbarX.badge; this.fInput.insertAdjacentElement('afterend', b);
  }
  insertToBar(text) {
    const fi = this.fInput, g = this.grid;
    if (g.editing && g.editing.src !== 'fbar') g.commitEdit();
    fi.focus();
    if (!g.editing) g.startEdit(null, 'edit', 'fbar');
    fi.value = text; g.syncInputs(fi); g.updateRefMarks();
    const L = text.length; fi.setSelectionRange(L, L);
    fi.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // "Çoklu seç": açıkken her tık / dokunma Ctrl basılıymış gibi seçime ekler (iPad'de Ctrl yok)
  setMultiMode(on) {
    this.multiMode = !!on; const b = $('#btnMulti');
    if (b) { b.classList.toggle('on', this.multiMode); b.setAttribute('aria-pressed', this.multiMode ? 'true' : 'false'); }
    U.toast(this.multiMode ? 'Çoklu seç açık: her tık/dokunma seçime ekler, seçili parçaya dokunmak onu kaldırır (kapatmak: Esc ya da düğme)' : 'Çoklu seç kapalı');
  }
  focusCommand() { this.insertToBar(''); U.toast('Komut yazıp Enter’a basın (ör. list if Adet > 5)'); }
  sampleBook() { const wb = G.XCMD.sample(); wb.format = 'xlsx'; if (!wb.name || wb.name === 'Yeni Çalışma') wb.name = 'Örnek tablo'; return wb; }
  async openSample() {
    if (!G.XCMD) return this.sample();
    await this.saveLocal(true);
    const wb = this.sampleBook(); this.docId = this.newId(); LS.set('cur', this.docId); this.fileHandle = null; this.attach(wb); this.saveLocal(true);
    U.toast('✓ Örnek tablo açıldı (önceki çalışmanız “Son çalışmalar”da)');
  }
  importFile() {
    const inp = h('input', { type: 'file', accept: '.xlsx,.xlsm,.json,.csv,.tsv,.txt,.pdf', style: { display: 'none' } });
    inp.onchange = () => { const f = inp.files[0]; if (f) this.openFileObj(f); inp.remove(); };
    document.body.append(inp); inp.click();
  }
  async exportAs(fmt, opts) {
    if (this.grid.editing) this.grid.commitEdit();
    const busy = this.busy('Hazırlanıyor…'); let res;
    try { res = await IO.save(this.wb, fmt, opts); } catch (e) { busy(); console.error(e); U.alert('Dışa aktarılamadı: ' + (e.message || e), 'Hata'); return; }
    busy(); this.deliver(res.blob, res.name, res.mime);
  }
  welcome() {
    LS.set('welcomed', true);
    const body = h('div', { class: 'welcome' },
      h('div', { class: 'wlogo' }, h('span', { class: 'logo' }, 'E'), h('div', null, h('b', { text: 'Excello\'ya hoş geldiniz' }), h('small', { text: 'İnternetsiz çalışan, formül yazdırmayan tablo uygulaması' }))),
      h('ul', null,
        h('li', { html: icon('wand') + '<span><b>Hazır Hesaplar</b> — Toplam, KDV, yüzde, tarih farkı, “eğer… ise” ve daha fazlası. Hücreleri dokunarak seçin, gerisini Excello yapsın.</span>' }),
        h('li', { html: icon('pointer') + '<span><b>Dokun ve seç</b> — Hücreye dokunun; tekrar dokunursanız yazarsınız. Basılı tutup sürükleyerek alan seçin.</span>' }),
        h('li', { html: icon('chart') + '<span><b>Grafik, renk kuralları, tablo stilleri</b> — Hepsi menüde, tek dokunuşla.</span>' }),
        h('li', { html: icon('save') + '<span><b>Excel ile uyumlu</b> — xlsx, xls, xltx/xlt şablon, ods, csv açar ve kaydeder. Çalışmanız otomatik saklanır.</span>' })));
    U.dialog({ title: '', body, buttons: [{ text: 'Örnek tabloyla başla', onClick: () => this.sample(), value: 1 }, { text: 'Boş başla', kind: 'primary', value: 1 }] });
  }
  sample() {
    const wb = new M.Workbook(); wb.name = 'Örnek Satış Tablosu'; const s = wb.sheets[0]; s.name = 'Satışlar';
    const rows = [['Tarih', 'Ürün', 'Şehir', 'Adet', 'Birim Fiyat', 'Tutar'], ['01.10.2026', 'Defter', 'Ankara', 12, 45], ['02.10.2026', 'Kalem', 'İzmir', 40, 12.5], ['03.10.2026', 'Çanta', 'Ankara', 3, 650], ['05.10.2026', 'Defter', 'İstanbul', 25, 45], ['07.10.2026', 'Silgi', 'İzmir', 60, 6], ['09.10.2026', 'Çanta', 'İstanbul', 5, 650], ['12.10.2026', 'Kalem', 'Ankara', 30, 12.5], ['15.10.2026', 'Defter', 'İzmir', 18, 45]];
    rows.forEach((row, r) => row.forEach((v, c) => { const pi = typeof v === 'string' ? IO.parseInput(v) : { v }; s.cells.set(M.key(r, c), { v: pi.v, f: null, s: pi.nf ? { nf: pi.nf } : null }); }));
    for (let r = 1; r < rows.length; r++) { s.cells.set(M.key(r, 5), { v: null, f: `D${r + 1}*E${r + 1}`, s: { nf: '#,##0.00 ₺' } }); s.cells.get(M.key(r, 4)).s = { nf: '#,##0.00 ₺' }; }
    const H = '#16a34a';
    for (let c = 0; c < 6; c++) s.cells.get(M.key(0, c)).s = { b: 1, bg: H, fc: '#ffffff', ha: 'center' };
    s.cells.set(M.key(9, 4), { v: 'Toplam', f: null, s: { b: 1, ha: 'right' } }); s.cells.set(M.key(9, 5), { v: null, f: 'SUM(F2:F9)', s: { b: 1, nf: '#,##0.00 ₺', bd: { t: { s: 'medium', c: H } } } });
    s.colW = { 0: 100, 1: 96, 2: 96, 3: 70, 4: 110, 5: 120 };
    s.cf.push({ type: 'bar', range: { r1: 1, c1: 3, r2: 8, c2: 3 }, color: '#4f8ef7', style: {} });
    s.cf.push({ type: 'gt', a: 1000, range: { r1: 1, c1: 5, r2: 8, c2: 5 }, style: { bg: '#dcfce7', fc: '#15803d' } });
    s.dv.push({ type: 'list', range: { r1: 1, c1: 2, r2: 200, c2: 2 }, items: ['Ankara', 'İstanbul', 'İzmir', 'Bursa'], msg: '' });
    s.charts.push({ id: 'c1', type: 'column', range: { r1: 0, c1: 1, r2: 8, c2: 1 }, title: '', labels: true, x: 640, y: 0, w: 440, h: 280 });
    s.charts[0].range = { r1: 0, c1: 5, r2: 8, c2: 5 }; s.charts[0].lr = { r1: 0, c1: 1, r2: 8, c2: 1 }; s.charts[0].title = 'Satış tutarları';
    s.freezeR = 1;
    const u = new M.Sheet('Ürünler'); wb.sheets.push(u);
    [['Ürün', 'Kategori', 'Stok', 'Tedarikçi'], ['Defter', 'Kırtasiye', 120, 'Ada Kağıt'], ['Kalem', 'Kırtasiye', 300, 'Mavi Yazı'], ['Çanta', 'Aksesuar', 15, 'Deri Dünyası'], ['Silgi', 'Kırtasiye', 200, 'Mavi Yazı']]
      .forEach((row, r) => row.forEach((v, c) => u.cells.set(M.key(r, c), { v, f: null, s: r ? null : { b: 1, bg: H, fc: '#ffffff', ha: 'center' } })));
    u.colW = { 0: 100, 1: 110, 2: 80, 3: 130 }; u.freezeR = 1; wb.active = 0;
    wb.recalc(); wb.format = 'xlsx';
    this.saveLocal(true); this.docId = this.newId(); LS.set('cur', this.docId); this.attach(wb); this.saveLocal(true);
  }
}

// ---------- seri üretimi (otomatik doldurma) ----------
const LISTS = [['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'], ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'], ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'], ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'], ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], ['1. Çeyrek', '2. Çeyrek', '3. Çeyrek', '4. Çeyrek']];
function seriesGen(cells, nf) {
  const vals = cells.map(c => c ? c.v : null); const L = vals.length;
  if (vals.every(v => typeof v === 'number')) {
    if (L === 1) return i => vals[0] + i;
    const step = (vals[L - 1] - vals[0]) / (L - 1); return i => +(vals[0] + step * i).toPrecision(15);
  }
  if (vals.every(v => typeof v === 'string')) {
    const lo = vals.map(v => v.toLocaleLowerCase('tr-TR'));
    for (const lst of LISTS) { const ll = lst.map(x => x.toLocaleLowerCase('tr-TR')); const idx = lo.map(v => ll.indexOf(v)); if (idx.every(i => i >= 0)) { const step = L > 1 ? (idx[1] - idx[0]) : 1; const up = vals[0] === vals[0].toLocaleUpperCase('tr-TR') && vals[0].length > 1; return i => { const k = ((idx[0] + step * i) % lst.length + lst.length) % lst.length; return up ? lst[k].toLocaleUpperCase('tr-TR') : lst[k]; }; } }
    const m = vals.map(v => /^(.*?)(\d+)(\D*)$/.exec(v));
    if (m.every(x => x) && m.every(x => x[1] === m[0][1] && x[3] === m[0][3])) { const ns = m.map(x => +x[2]); const step = L > 1 ? (ns[L - 1] - ns[0]) / (L - 1) : 1; const w = m[0][2].length; return i => m[0][1] + String(Math.round(ns[0] + step * i)).padStart(m[0][2].startsWith('0') ? w : 0, '0') + m[0][3]; }
  }
  return i => vals[((i % L) + L) % L];
}
function range(a, b) { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; }
function parseTSV(txt) {
  const rows = []; let row = [], cur = '', q = false; const t = txt.replace(/\r\n?/g, '\n');
  for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; } if (ch === '"' && cur === '') { q = true; continue; } if (ch === '\t') { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else cur += ch; }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

addEventListener('DOMContentLoaded', () => { G.app = new App(); });
})(window);
