// Excello veri modeli: çalışma kitabı, sayfalar, hücreler, geri al / yinele
(function (G) {
'use strict';
const X = G.XF;
const KC = X.MAXC;
const key = (r, c) => r * KC + c;
const kr = k => Math.floor(k / KC), kc = k => k % KC;
const cfFormulaCache = new WeakMap();

let uid = 1;
class Sheet {
  constructor(name) {
    this.name = name;
    this.cells = new Map();
    this.colW = {}; this.rowH = {};
    this.mW = {};          // modern görünümün elle / sığdırılarak verilmiş sütun genişlikleri (px); yoksa içerik kadar (en çok 280)
    this.hiddenR = new Set(); this.hiddenC = new Set(); this.filterR = new Set();
    this.merges = [];      // {r1,c1,r2,c2}
    this.cf = [];          // koşullu biçim kuralları
    this.dv = [];          // veri doğrulama
    this.charts = [];      // grafikler
    this.lives = [];       // canlı listeler (js/cmd.js: list … to Sayfa2!A1 live)
    this.tables = [];      // adlı tablolar (js/cmd.js: make table X): { name, r: başlık satırı, c: ilk sütun, w: sütun sayısı, h?: sabit veri satırı sayısı (3x4),
                           //   style?: { hdr, body, title, zebra, border }, filter?: { crit: { sütun sırası: [değerler] }, colors: {…} }, fr?: [süzgeçte gizli satırlar] }
    this.images = [];      // hücrelere bağlı görseller
    this.filter = null;    // {r1,c1,r2,c2, crit:{col:[değerler]}}
    this.freezeR = 0; this.freezeC = 0;
    this.sectionTemplate = false;
    this.grid = true;
  }
}
function cloneSheet(s) {
  const n = new Sheet(s.name);
  for (const [k, c] of s.cells) n.cells.set(k, { v: c.v, f: c.f, s: c.s });
  n.colW = { ...s.colW }; n.rowH = { ...s.rowH }; n.mW = { ...(s.mW || {}) };
  n.hiddenR = new Set(s.hiddenR); n.hiddenC = new Set(s.hiddenC); n.filterR = new Set(s.filterR);
  n.merges = s.merges.map(m => ({ ...m }));
  n.cf = JSON.parse(JSON.stringify(s.cf)); n.dv = JSON.parse(JSON.stringify(s.dv)); n.charts = JSON.parse(JSON.stringify(s.charts));
  n.images = (s.images || []).map(x => ({ ...x }));
  n.lives = JSON.parse(JSON.stringify(s.lives || []));
  n.tables = (s.tables || []).map(t => dcopy(t));   // style / filter / fr iç içe: derin kopya (geri al tablonun süzgecini de geri getirir)
  n.filter = s.filter ? JSON.parse(JSON.stringify(s.filter)) : null;
  n.freezeR = s.freezeR; n.freezeC = s.freezeC; n.sectionTemplate = !!s.sectionTemplate; n.grid = s.grid;
  return n;
}

class Workbook {
  constructor() {
    this.sheets = [new Sheet('Sayfa1')];
    this.active = 0; this.ver = 1; this.name = 'Yeni Çalışma';
    this.code = '';        // kullanıcının def metinleri (özel komut dili, js/cmd.js)
    this.undoS = []; this.redoS = []; this.tx = null; this.dirty = false;
    this.listeners = [];
  }
  get sheet() { return this.sheets[this.active]; }
  sheetIndex(name) { const u = name.toLocaleUpperCase('tr-TR'); return this.sheets.findIndex(s => s.name.toLocaleUpperCase('tr-TR') === u); }
  dims(si) {
    const s = this.sheets[si]; let rows = 0, cols = 0;
    if (s._dimVer === this.ver) return this._dimSpill(s, s._dim);
    for (const k of s.cells.keys()) { const r = kr(k) + 1, c = kc(k) + 1; if (r > rows) rows = r; if (c > cols) cols = c; }
    s._dimVer = this.ver; s._dim = { rows, cols }; return this._dimSpill(s, s._dim);
  }
  _dimSpill(s, d) {
    if (s._spillVer !== this.ver || !s._spill || !s._spill.size) return d;
    let rows = d.rows, cols = d.cols; for (const k of s._spill.keys()) { rows = Math.max(rows, kr(k) + 1); cols = Math.max(cols, kc(k) + 1); }
    return { rows, cols };
  }
  // Excel'den gelen, verinin altında/sağında kalan boş ama biçimli hücreleri at (dosyayı ve kaydı şişiriyor)
  trimEmpty() {
    let n = 0;
    for (const s of this.sheets) {
      let R = -1, C = -1;
      for (const [k, c] of s.cells) if (c.f != null || (c.v != null && c.v !== '')) { const r = kr(k), cc = kc(k); if (r > R) R = r; if (cc > C) C = cc; }
      for (const m of s.merges) if (m.r1 <= R + 1 && m.c1 <= C + 1) { R = Math.max(R, m.r2); C = Math.max(C, m.c2); }
      for (const t of s.tables || []) { const g = tblSpan(s, t); R = Math.max(R, g.r2); C = Math.max(C, g.c2); }   // sabit boyutlu adlı tablonun boş (kenarlıklı) satırları kalır
      for (const [k, c] of s.cells) if (c.f == null && (c.v == null || c.v === '') && (kr(k) > R || kc(k) > C)) { s.cells.delete(k); n++; }
      s.merges = s.merges.filter(m => m.r1 <= R && m.c1 <= C);
    }
    if (n) this.ver++;
    return n;
  }
  isRowHidden(si, r) { const s = this.sheets[si]; return s.hiddenR.has(r) || s.filterR.has(r) || (!!s.tables && s.tables.length > 0 && this.tblHidden(si).has(r)); }
  // süzgeçte gizli mi (sayfa süzgeci YA DA herhangi bir adlı tablonun süzgeci): görünenleri sil / temizle / Excel'e kayıt
  isFiltered(si, r) { const s = this.sheets[si]; return s.filterR.has(r) || (!!s.tables && s.tables.length > 0 && this.tblHidden(si).has(r)); }
  // ---- adlı tablo süzgeci (Excel'deki gibi her tablonun kendi ▾ süzgeci; gizlenen sayfa satırıdır) ----
  // tablonun gizlediği satırlar t.fr dizisinde; birleşim önbelleği dizilerin kimliğiyle geçerli (t.fr her değişimde YENİ dizi olur)
  tblHidden(si) {
    const s = this.sheets[si], T = s.tables || [], C = s._tfC;
    if (C && C.n === T.length && T.every((t, i) => C.refs[i] === t.fr)) return C.set;
    const set = new Set(); for (const t of T) if (t.fr) for (const r of t.fr) set.add(r);
    s._tfC = { n: T.length, refs: T.map(t => t.fr), set }; return set;
  }
  // tablonun süzgecini bugünkü değerlere göre uygular (Excel "Yeniden uygula"); ölçüt: crit[sütun sırası] = görünen metinler, colors[sütun sırası] = { kind, val }
  applyTblFilter(si, t) {
    const f = t.filter, out = [];
    if (f) {
      const g = tblSpan(this.sheets[si], t);
      const crit = Object.keys(f.crit || {}).filter(k => f.crit[k]).map(k => [t.c + +k, new Set(f.crit[k])]);
      const cols = Object.keys(f.colors || {}).filter(k => f.colors[k]).map(k => [t.c + +k, f.colors[k]]);
      if (crit.length || cols.length) for (let r = t.r + 1; r <= g.r2; r++) {
        if (crit.some(([c, set]) => !set.has(this.display(si, r, c))) || cols.some(([c, x]) => this.shownColor(si, r, c, x.kind) !== (x.val || null))) out.push(r);
      }
    }
    t.fr = out; return out;
  }
  isColHidden(si, c) { return this.sheets[si].hiddenC.has(c); }

  cell(si, r, c) { return this.sheets[si].cells.get(key(r, c)); }
  // Hesaplanmış değer
  value(si, r, c) {
    const cell = this.sheets[si] && this.sheets[si].cells.get(key(r, c));
    if (!cell || (cell.f == null && (cell.v == null || cell.v === '') && this.sheets[si]._spill)) { const sh = this.sheets[si]; if (sh && sh._spillVer === this.ver) { if (sh._dynPend && sh._dynPend.size) this._flushDyn(si, r, c); const sp = sh._spill.get(key(r, c)); if (sp) return sp.v; } return null; }
    if (cell.f == null) return cell.v === undefined ? null : cell.v;
    if (cell._ver === this.ver) return cell._v;
    if (cell._busy) return X.E('#DÖNGÜ!');
    cell._busy = true;
    let v;
    try {
      if (!cell._ast || cell._astF !== cell.f) { cell._ast = X.parse(cell.f); cell._astF = cell.f; }
      v = X.evaluate(cell._ast, { model: this, si, r, c });
      cell._sp = null;
      if (X.isRng(v)) v = this._spillOut(si, r, c, v, cell);
      if (v == null) v = 0;
    } catch (e) { v = X.isErr(e) ? e : X.E('#NAME?'); }
    cell._busy = false; cell._v = v; cell._ver = this.ver;
    return v;
  }
  // Dizi sonucu yan hücrelere "taşır" (FİLTRE, SIRALA, BENZERSİZ…)
  _spillOut(si, r, c, v, cell) {
    const H = v.h, W = v.w; if (!H || !W) return X.E('#VALUE!');
    if (H === 1 && W === 1) return v.get(0, 0);
    if (H * W > 200000) return X.E('#TAŞMA!');
    const sh = this.sheets[si]; if (sh._spillVer !== this.ver) { sh._spill = new Map(); sh._spillVer = this.ver; }
    const me = key(r, c); cell._blk = null;
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
      if (!i && !j) continue; const k = key(r + i, c + j); const o = sh.cells.get(k);
      // engel: sonucun yazılacağı alan (kullanıcıya göstermek için saklanır)
      if (o && ((o.v != null && o.v !== '') || o.f != null)) { cell._blk = { r1: r, c1: c, r2: r + H - 1, c2: c + W - 1 }; return X.E('#TAŞMA!'); }
      const sp = sh._spill.get(k); if (sp && sp.src !== me) { cell._blk = { r1: r, c1: c, r2: r + H - 1, c2: c + W - 1 }; return X.E('#TAŞMA!'); }
    }
    const g = v.grid();
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) { if (!i && !j) continue; let x = g[i][j]; sh._spill.set(key(r + i, c + j), { v: x == null ? null : x, src: me }); }
    cell._sp = { h: H, w: W };
    const f0 = g[0][0]; return f0 == null ? 0 : f0;
  }
  spillAt(si, r, c) { const sh = this.sheets[si]; return sh._spillVer === this.ver && sh._spill ? sh._spill.get(key(r, c)) || null : null; }
  // Önce bütün sayfaların taşma haritası sıfırlanır (başka sayfadan okunan dizi sonucu kaybolmasın), canlı listeler eşitlenir
  // (XCMD.liveSync: kaynak tablonun boyu değiştiyse formül yeniden kurulur), sonra dizi formülleri, sonra öbürleri hesaplanır.
  recalc() {
    const DYN = /\b(FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|TRANSPOSE|TEXTSPLIT|RANDARRAY|TAKE|DROP|CHOOSECOLS|CHOOSEROWS|HSTACK|VSTACK)\(/;
    const reset = () => { this.ver++; for (const sh of this.sheets) { sh._spill = new Map(); sh._spillVer = this.ver; sh._dynPend = null; } };
    reset();
    if (!this._liveBusy && G.XCMD && G.XCMD.liveSync && this.sheets.some(s => s.lives && s.lives.length)) {
      this._liveBusy = true; let ch = false;
      try { ch = G.XCMD.liveSync(this); } catch (e) { console.warn('canlı liste eşitlenemedi', e); } finally { this._liveBusy = false; }
      if (ch) reset();
    }
    const plan = this.sheets.map(sh => {
      const anchors = new Set((sh.lives || []).map(L => key(L.r, L.c)));
      const ks = [], first = []; for (const [k, c] of sh.cells) if (c.f != null) { (c._sp || anchors.has(k) || DYN.test(c.f) || /^[^(]*:/.test(c.f) ? first : ks).push(k); }
      first.sort((a, b) => a - b); ks.sort((a, b) => a - b);
      sh._dynPend = first.length ? new Set(first) : null;
      return { first, ks };
    });
    plan.forEach((p, si) => { for (const k of p.first) this.value(si, kr(k), kc(k)); });
    plan.forEach((p, si) => { this.sheets[si]._dynPend = null; for (const k of p.ks) this.value(si, kr(k), kc(k)); });
    this.sheets.forEach(s => s._cfCache = null);
  }
  // boş hücre okunurken: henüz hesaplanmamış, sol-üstte kalan dizi formülleri önce hesaplanır (taşan sonucu okunabilsin)
  _flushDyn(si, r, c) {
    const sh = this.sheets[si], P = sh._dynPend; if (!P || !P.size || sh._spillVer !== this.ver) return;
    for (const k of [...P]) { if (kr(k) > r || kc(k) > c) continue; P.delete(k); const cell = sh.cells.get(k); if (cell && !cell._busy) this.value(si, kr(k), kc(k)); }
  }
  numFmt(si, r, c) { const cell = this.cell(si, r, c); if (cell && cell.s && cell.s.nf) return cell.s.nf; const sp = this.spillAt(si, r, c); if (sp) { const sh = this.sheets[si], top = sh.cells.get(key(kr(sp.src), c)) || sh.cells.get(sp.src); return top && top.s && top.s.nf; } return undefined; }
  display(si, r, c) { const v = this.value(si, r, c); return X.formatValue(v, this.numFmt(si, r, c)); }
  // Düzenleme kutusunda gösterilecek metin
  editText(si, r, c) {
    const cell = this.cell(si, r, c); if (!cell) return '';
    if (cell.f != null) return '=' + X.toDisplay(cell.f);
    const v = cell.v; if (v == null) return '';
    if (typeof v === 'number') {
      const nf = cell.s && cell.s.nf;
      if (X.isDateFormat(nf)) return X.formatValue(v, v % 1 ? (Math.floor(v) ? 'dd.mm.yyyy hh:mm' : 'hh:mm') : 'dd.mm.yyyy');
      if (nf && nf.includes('%')) return X.fmtGeneral(+(v * 100).toPrecision(12)) + '%';
      return X.fmtGeneral(v);
    }
    if (typeof v === 'boolean') return v ? 'DOĞRU' : 'YANLIŞ';
    if (typeof v === 'string' && (v.startsWith('=') || X.parseNumLoose(v) != null)) return "'" + v;
    return String(v);
  }

  // ---- düzenleme (geri alınabilir) ----
  // Yapıştırılan formül kayınca boş hücrelere bakıp 0 / boş / hata veriyorsa (kaynakta anlamlı değer varken) DEĞER olarak bırakılır.
  // items: [{ r, c, cv }] (cv = kaynaktaki hesaplanmış değer). İşlem (begin … end) İÇİNDE çağrılır. Dönen: değere çevrilenler [{ r, c, f }].
  keepPastedValues(si, items) {
    const isErr = v => v && typeof v === 'object' && v.code != null;
    const blank = v => v == null || v === '' || v === 0 || isErr(v);
    // kaynak 0 / boş olsa da kayan formül burada HATA veriyorsa (ör. metin sütununa bakıyor) değer kalır: kaynakta 0 görünen hücre #DEĞER! olmasın
    const todo = items.filter(x => { const cell = this.cell(si, x.r, x.c); return cell && cell.f != null && !isErr(x.cv); });
    if (!todo.length) return [];
    this.recalc();
    const out = [];
    for (const x of todo) { const nv = this.value(si, x.r, x.c); if (blank(x.cv) ? isErr(nv) : blank(nv)) { out.push({ r: x.r, c: x.c, f: this.cell(si, x.r, x.c).f }); this.patchCell(si, x.r, x.c, { v: x.cv == null ? null : x.cv, f: null }); } }
    return out;
  }
  begin() {
    if (!this.tx) {
      this.tx = { cells: new Map(), sheets: new Map(), list: null, depth: 0 };
      // görünür tutulan süzgeç satırları (modern "yeniden uygula"): işlemden önceki hâl, geri al ile döner
      if (this.pinState) { try { this.tx.pins = this.pinState.get(); } catch (e) { } }
    }
    this.tx.depth++;
  }
  end() {
    const t = this.tx; if (!t) return; if (--t.depth > 0) return; this.tx = null;
    if (t.cells.size || t.sheets.size || t.list) { this.undoS.push(t); if (this.undoS.length > 100) this.undoS.shift(); this.redoS = []; }
    this.dirty = true; this.recalc(); this.emit();
  }
  _rec(si, k) {
    const t = this.tx; if (!t || t.sheets.has(this.sheets[si])) return;
    const mk = si + ':' + k; if (t.cells.has(mk)) return;
    const c = this.sheets[si].cells.get(k);
    t.cells.set(mk, { sheet: this.sheets[si], k, before: c ? { v: c.v, f: c.f, s: c.s } : null });
  }
  snapSheet(si) { const t = this.tx; if (!t) return; const s = this.sheets[si]; if (!t.sheets.has(s)) t.sheets.set(s, cloneSheet(s)); }
  snapList() { const t = this.tx; if (t && !t.list) t.list = { sheets: this.sheets.slice(), names: this.sheets.map(s => s.name), active: this.active }; }
  setCell(si, r, c, data) {
    const k = key(r, c); this._rec(si, k);
    const cells = this.sheets[si].cells;
    if (!data || (data.v == null && data.f == null && !data.s)) { cells.delete(k); return; }
    cells.set(k, { v: data.v == null ? null : data.v, f: data.f == null ? null : data.f, s: data.s || null });
  }
  patchCell(si, r, c, patch) {
    const old = this.cell(si, r, c) || { v: null, f: null, s: null };
    this.setCell(si, r, c, Object.assign({ v: old.v, f: old.f, s: old.s }, patch));
  }
  setStyle(si, r, c, patch) {
    const old = this.cell(si, r, c); const s = Object.assign({}, old && old.s, patch);
    for (const k in s) if (s[k] == null || s[k] === false || s[k] === '') delete s[k];
    this.patchCell(si, r, c, { s: Object.keys(s).length ? s : null });
  }
  _swap(t) {
    // t içindeki durumu uygula, tersini döndür
    const inv = { cells: new Map(), sheets: new Map(), list: null, depth: 0 };
    if (t.list) { inv.list = { sheets: this.sheets.slice(), names: this.sheets.map(s => s.name), active: this.active }; this.sheets = t.list.sheets.slice(); t.list.names.forEach((n, i) => this.sheets[i].name = n); this.active = Math.min(t.list.active, this.sheets.length - 1); }
    for (const [sh, snap] of t.sheets) {
      inv.sheets.set(sh, cloneSheet(sh));
      Object.assign(sh, cloneSheet(snap), { name: sh.name });
    }
    for (const [mk, ch] of t.cells) {
      const c = ch.sheet.cells.get(ch.k);
      inv.cells.set(mk, { sheet: ch.sheet, k: ch.k, before: c ? { v: c.v, f: c.f, s: c.s } : null });
      if (ch.before) ch.sheet.cells.set(ch.k, { ...ch.before }); else ch.sheet.cells.delete(ch.k);
    }
    // görünüm durumu (modern süzgeç / sıralama sütun numaraları; bkz. _colHook): geri al / yinele ile birlikte döner
    if (t.view && this.viewState) { inv.view = this.viewState.get(); this.viewState.set(t.view); }
    if (t.pins && this.pinState) { inv.pins = this.pinState.get(); this.pinState.set(t.pins); }
    return inv;
  }
  // sütun numaraları değişti (taşıma / ekleme / silme): görünüm durumunu işleme kaydet (geri alınabilsin), sonra kancayı çağır
  _colHook(si, fn) {
    if (this.tx && this.viewState && !this.tx.view) { try { this.tx.view = this.viewState.get(); } catch (e) { } }
    if (this.onCols) { try { this.onCols(si, fn); } catch (e) { } }
  }
  undo() { const t = this.undoS.pop(); if (!t) return false; this.redoS.push(this._swap(t)); this.dirty = true; this.recalc(); this.emit(); return true; }
  redo() { const t = this.redoS.pop(); if (!t) return false; this.undoS.push(this._swap(t)); this.dirty = true; this.recalc(); this.emit(); return true; }
  on(fn) { this.listeners.push(fn); }
  emit() { this.listeners.forEach(f => f()); }

  // ---- sayfa işlemleri ----
  addSheet(name, at) {
    this.begin(); this.snapList();
    if (!name) { let i = this.sheets.length + 1; while (this.sheetIndex('Sayfa' + i) >= 0) i++; name = 'Sayfa' + i; }
    const s = new Sheet(name); if (at == null) this.sheets.push(s); else this.sheets.splice(at, 0, s);
    this.active = this.sheets.indexOf(s); this.end(); return s;
  }
  removeSheet(si) { if (this.sheets.length < 2) return; this.begin(); this.snapList(); this.sheets.splice(si, 1); this.active = Math.max(0, Math.min(this.active, this.sheets.length - 1)); this.end(); }
  renameSheet(si, name) {
    name = name.trim(); if (!name || /[\\/?*[\]:]/.test(name)) return false;
    const ex = this.sheetIndex(name); if (ex >= 0 && ex !== si) return false;
    const old = this.sheets[si].name; this.begin(); this.snapList();
    this.sheets.forEach((s, i) => { if (s.cf.some(rule => rule.type === 'formula')) this.snapSheet(i); });
    this.forEachFormula((ss, r, c, cell) => { const nf = X.renameSheetInFormula(cell.f, old, name); if (nf !== cell.f) this.patchCell(ss, r, c, { f: nf }); });
    this.sheets.forEach(s => s.cf.forEach(rule => { if (rule.type === 'formula' && rule.formula) rule.formula = X.renameSheetInFormula(rule.formula, old, name); }));
    // canlı listeler: kaynak sayfa adı, kayıtlı formül ve komut metni yeni adla (yoksa liste "elle değişti" sayılıp durardı)
    const q = n => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(n) ? n : '"' + n.replace(/"/g, '') + '"', esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    this.sheets.forEach((s, i) => { if (!(s.lives && s.lives.length)) return; this.snapSheet(i); s.lives.forEach(L => {
      if (L.f) L.f = X.renameSheetInFormula(L.f, old, name);
      if (L.src === old) { L.src = name; L.cmd = String(L.cmd || '').replace(new RegExp('(^|[^\\p{L}\\p{N}_"])("?)' + esc(old) + '\\2(?=!)', 'gu'), (m, a) => a + q(name)).replace(new RegExp('((?:^|\\s)(?:from|kaynak)\\s+)("?)' + esc(old) + '\\2(?![\\p{L}\\p{N}_])', 'giu'), (m, a) => a + q(name)); }
    }); });
    this.sheets[si].name = name; this.end(); return true;
  }
  duplicateSheet(si) { this.begin(); this.snapList(); const n = cloneSheet(this.sheets[si]); let b = n.name + ' (2)', i = 2; while (this.sheetIndex(b) >= 0) b = n.name + ' (' + (++i) + ')'; n.name = b; this.sheets.splice(si + 1, 0, n); this.active = si + 1; this.end(); }
  moveSheet(si, d) { const j = si + d; if (j < 0 || j >= this.sheets.length) return; this.begin(); this.snapList(); const [s] = this.sheets.splice(si, 1); this.sheets.splice(j, 0, s); this.active = j; this.end(); }
  moveColumn(si, from, to) {
    if (si < 0 || si >= this.sheets.length || from < 0 || to < 0 || from >= KC || to >= KC) return false;
    if (from === to) return true;
    const sh = this.sheets[si];
    const mapCol = c => from < to ? c === from ? to : c > from && c <= to ? c - 1 : c : c === from ? to : c >= to && c < from ? c + 1 : c;
    const mappedCols = range => Array.from({ length: range.c2 - range.c1 + 1 }, (_, i) => mapCol(range.c1 + i)).sort((a, b) => a - b);
    const continuousRange = (c1, c2) => {
      const cols = mappedCols({ c1: Math.min(c1, c2), c2: Math.max(c1, c2) });
      if (cols[cols.length - 1] - cols[0] + 1 !== cols.length) return null;
      return c1 <= c2 ? [cols[0], cols[cols.length - 1]] : [cols[cols.length - 1], cols[0]];
    };
    const mapRangeCols = (c1, c2) => {
      return continuousRange(c1, c2);
    };
    for (const merge of sh.merges) {
      const cols = mappedCols(merge);
      if (cols[cols.length - 1] - cols[0] + 1 !== cols.length) return false;
    }
    if ((sh.charts || []).some(chart => chart.range && !continuousRange(chart.range.c1, chart.range.c2) || chart.lr && !continuousRange(chart.lr.c1, chart.lr.c2))) return false;
    if (sh.filter && !continuousRange(sh.filter.c1, sh.filter.c2)) return false;
    const formulas = [];
    for (let ssi = 0; ssi < this.sheets.length; ssi++) {
      const sheet = this.sheets[ssi];
      for (const [k, cell] of sheet.cells) {
        if (cell.f == null) continue;
        let tokens;
        try { tokens = X.tokenize(cell.f); } catch (e) { return false; }
        let changed = false;
        for (let i = 0; i < tokens.length; i++) {
          const token = tokens[i];
          if (token.t === 'ref' && tokens[i + 1] && tokens[i + 1].t === ':' && tokens[i + 2] && tokens[i + 2].t === 'ref') {
            const end = tokens[i + 2];
            const applies = token.sheet != null ? token.sheet === sh.name : ssi === si;
            if (applies && (end.sheet == null || end.sheet === token.sheet)) {
              const mapped = mapRangeCols(token.c, end.c);
              if (!mapped) return false;
              const [c1, c2] = mapped;
              changed = changed || c1 !== token.c || c2 !== end.c; token.c = c1; end.c = c2;
              i += 2; continue;
            }
          }
          if (token.sheet != null ? token.sheet !== sh.name : ssi !== si) continue;
          if (token.t === 'ref') { const c = mapCol(token.c); changed = changed || c !== token.c; token.c = c; }
          else if (token.t === 'cols') {
            const mapped = mapRangeCols(token.c1, token.c2);
            if (!mapped) return false;
            const [c1, c2] = mapped;
            changed = changed || c1 !== token.c1 || c2 !== token.c2; token.c1 = c1; token.c2 = c2;
          }
        }
        if (changed) formulas.push({ cell, formula: X.serialize(tokens, 'en') });
      }
      for (const rule of sheet.cf) {
        if (rule.type !== 'formula' || !rule.formula) continue;
        let tokens;
        try { tokens = X.tokenize(rule.formula); } catch (e) { return false; }
        let changed = false;
        for (let i = 0; i < tokens.length; i++) {
          const token = tokens[i];
          if (token.t === 'ref' && tokens[i + 1] && tokens[i + 1].t === ':' && tokens[i + 2] && tokens[i + 2].t === 'ref') {
            const end = tokens[i + 2];
            const applies = token.sheet != null ? token.sheet === sh.name : ssi === si;
            if (applies && (end.sheet == null || end.sheet === token.sheet)) {
              const mapped = mapRangeCols(token.c, end.c);
              if (!mapped) return false;
              const [c1, c2] = mapped;
              changed = changed || c1 !== token.c || c2 !== end.c; token.c = c1; end.c = c2;
              i += 2; continue;
            }
          }
          if (token.sheet != null ? token.sheet !== sh.name : ssi !== si) continue;
          if (token.t === 'ref') { const c = mapCol(token.c); changed = changed || c !== token.c; token.c = c; }
          else if (token.t === 'cols') {
            const mapped = mapRangeCols(token.c1, token.c2);
            if (!mapped) return false;
            const [c1, c2] = mapped;
            changed = changed || c1 !== token.c1 || c2 !== token.c2; token.c1 = c1; token.c2 = c2;
          }
        }
        if (changed) formulas.push({ rule, formula: X.serialize(tokens, 'en') });
      }
    }
    this.begin();
    this.sheets.forEach((_, i) => this.snapSheet(i));
    formulas.forEach(x => { if (x.cell) x.cell.f = x.formula; else x.rule.formula = x.formula; });
    const cells = new Map();
    for (const [k, cell] of sh.cells) cells.set(key(kr(k), mapCol(kc(k))), cell);
    sh.cells = cells;
    const mappedObject = o => { const out = {}; for (const k in o) out[mapCol(+k)] = o[k]; return out; };
    sh.colW = mappedObject(sh.colW); sh.mW = mappedObject(sh.mW || {});
    sh.hiddenC = new Set([...sh.hiddenC].map(mapCol));
    sh.images = (sh.images || []).map(image => Object.assign({}, image, { col: mapCol(image.col) }));
    const remapRanges = list => list.flatMap(item => {
      const cols = mappedCols(item.range), segments = [];
      for (const c of cols) {
        const last = segments[segments.length - 1];
        if (last && c === last.c2 + 1) last.c2 = c;
        else segments.push({ c1: c, c2: c });
      }
      return segments.map(segment => Object.assign({}, item, { range: Object.assign({}, item.range, segment) }));
    });
    sh.cf = remapRanges(sh.cf);
    sh.dv = remapRanges(sh.dv);
    sh.charts = (sh.charts || []).map(chart => {
      const out = Object.assign({}, chart);
      for (const field of ['range', 'lr']) if (out[field]) { const [c1, c2] = mapRangeCols(out[field].c1, out[field].c2); out[field] = Object.assign({}, out[field], { c1, c2 }); }
      if (out.q) {
        out.q = Object.assign({}, out.q);
        if (out.q.lab != null) out.q.lab = mapCol(out.q.lab);
        if (out.q.vals) out.q.vals = out.q.vals.map(v => Object.assign({}, v, { c: mapCol(v.c) }));
        if (out.q.conds) out.q.conds = out.q.conds.map(v => Object.assign({}, v, { c: mapCol(v.c) }));
      }
      return out;
    });
    if (sh.filter) {
      const [c1, c2] = mapRangeCols(sh.filter.c1, sh.filter.c2);
      const crit = {};
      Object.keys(sh.filter.crit || {}).forEach(c => { crit[mapCol(+c)] = sh.filter.crit[c]; });
      const colors = {}; Object.keys(sh.filter.colors || {}).forEach(c => { colors[mapCol(+c)] = sh.filter.colors[c]; });
      sh.filter = Object.assign({}, sh.filter, { c1, c2, crit, colors });
    }
    this._colHook(si, mapCol);   // görünüm durumu (modern süzgeç / sıralama)
    this.end();
    return true;
  }

  forEachFormula(fn) { this.sheets.forEach((s, si) => { for (const [k, c] of Array.from(s.cells)) if (c.f != null) fn(si, kr(k), kc(k), c); }); }

  // Satır/sütun ekle (n>0) / sil (n<0)
  shift(si, axis, at, n) {
    this.begin();
    const sh = this.sheets[si];
    this.sheets.forEach((_, i) => this.snapSheet(i));
    // formülleri düzelt
    this.sheets.forEach((s, ssi) => {
      for (const c of s.cells.values()) if (c.f != null) c.f = X.adjustFormula(c.f, s.name, sh.name, axis, at, n);
      for (const rule of s.cf) if (rule.type === 'formula' && rule.formula) rule.formula = X.adjustFormula(rule.formula, s.name, sh.name, axis, at, n);
    });
    const moved = new Map();
    for (const [k, c] of sh.cells) {
      let r = kr(k), cc = kc(k);
      let p = axis === 'r' ? r : cc;
      if (n < 0 && p >= at && p < at - n) continue;
      if (p >= at) p += n;
      if (axis === 'r') r = p; else cc = p;
      moved.set(key(r, cc), c);
    }
    sh.cells = moved;
    const mvObj = o => { const out = {}; for (const k in o) { let p = +k; if (n < 0 && p >= at && p < at - n) continue; if (p >= at) p += n; out[p] = o[k]; } return out; };
    const mvSet = s => new Set([...s].filter(p => !(n < 0 && p >= at && p < at - n)).map(p => p >= at ? p + n : p));
    if (axis === 'r') { sh.rowH = mvObj(sh.rowH); sh.hiddenR = mvSet(sh.hiddenR); sh.filterR = mvSet(sh.filterR); }
    else { sh.colW = mvObj(sh.colW); sh.mW = mvObj(sh.mW || {}); sh.hiddenC = mvSet(sh.hiddenC); }
    const adjR = (o, a1, a2) => {
      let lo = o[a1], hi = o[a2];
      if (n > 0) { if (lo >= at) lo += n; if (hi >= at) hi += n; }
      else { const d = -n; if (lo >= at + d) lo -= d; else if (lo >= at) lo = at; if (hi >= at + d) hi -= d; else if (hi >= at) hi = at - 1; }
      if (hi < lo) return false; o[a1] = lo; o[a2] = hi; return true;
    };
    const [a1, a2] = axis === 'r' ? ['r1', 'r2'] : ['c1', 'c2'];
    sh.merges = sh.merges.filter(m => adjR(m, a1, a2) && (m.r2 > m.r1 || m.c2 > m.c1));
    sh.cf = sh.cf.filter(x => adjR(x.range, a1, a2));
    sh.dv = sh.dv.filter(x => adjR(x.range, a1, a2));
    const mvIdx = p => (n < 0 && p >= at && p < at - n) ? null : (p >= at ? p + n : p);
    const adjVec = v => {
      if (!v || v.sheet != null) return;
      if (v.rows) { if (axis === 'r') v.rows = v.rows.map(mvIdx).filter(p => p != null); else { const c = mvIdx(v.c); if (c == null) v.rows = []; else v.c = c; } }
      else if (v.cols) { if (axis === 'c') v.cols = v.cols.map(mvIdx).filter(p => p != null); else { const r = mvIdx(v.r); if (r == null) v.cols = []; else v.r = r; } }
      else if (v.cells) v.cells = v.cells.map(([r, c]) => axis === 'r' ? [mvIdx(r), c] : [r, mvIdx(c)]).filter(q => q[0] != null && q[1] != null);
      else if (!adjR(v, a1, a2)) v.r2 = v.r1 - 1;
    };
    sh.charts = sh.charts.filter(x => { if (x.series) { x.series.forEach(sr => { adjVec(sr.x); adjVec(sr.y); }); return true; } return !x.range || adjR(x.range, a1, a2); });
    sh.images = (sh.images || []).filter(image => {
      let p = axis === 'r' ? image.row : image.col;
      if (n < 0 && p >= at && p < at - n) return false;
      if (p >= at) p += n;
      if (axis === 'r') image.row = p; else image.col = p;
      return true;
    });
    // süzgeç ölçütleri sütun numarasıyla saklanır: sütun eklenince / silinince kaydır (silinen sütunun ölçütü kalkar)
    if (axis === 'c' && sh.filter) for (const fld of ['crit', 'colors']) if (sh.filter[fld]) { const o = {}; for (const k in sh.filter[fld]) { const c = mvIdx(+k); if (c != null) o[c] = sh.filter[fld][k]; } sh.filter[fld] = o; }
    // süzgecin başlık satırı silindiyse süzgeç kalkar (Excel gibi; alttaki veri satırı başlık olup ▾ almaz)
    if (sh.filter && axis === 'r' && n < 0 && sh.filter.r1 >= at && sh.filter.r1 < at - n) sh.filter = null;
    if (sh.filter && !adjR(sh.filter, a1, a2)) sh.filter = null;
    if (!sh.filter && sh.filterR.size) sh.filterR = new Set();   // süzgeç kalktı: gizlediği satırlar yeniden görünür
    remapTables(sh, axis, mvIdx);   // adlı tablolar: konum, boyut, süzgeç ölçütü ve gizli satırları kayar (başlığı silinen tablo kalkar)
    if (axis === 'c') this._colHook(si, mvIdx);  // görünüm durumu (modern süzgeç / sıralama)
    else if (this.onRows) { try { this.onRows(si, mvIdx, at, n); } catch (e) { } }   // modern: "yeniden uygula" bekleyen satırlar kayar
    this.end();
  }

  // Alanı temizle: Delete / "Temizle" menüsü / kes-yapıştır kaynağı / modern "İçini temizle" bunu kullanır (komut dili de kullanabilir).
  // ranges: [{r1,c1,r2,c2}] (bütün satır / sütun / sayfa seçimi kırpılmadan verilebilir: yalnız var olan hücreler gezilir).
  // opt.mode: 'all' (varsayılan: içerik + biçim, hücre "normal" boş hücre olur) | 'contents' (yalnız içerik) | 'formats' (yalnız biçim)
  // opt.visibleOnly: süzgecin gizlediği satırlara dokunulmaz (Excel gibi; gizli satırdaki veri sessizce silinmez)
  // opt.keep: biçimde korunacak alanlar (ör. ['nf']: modern görünümde sütun türü); opt.images: alana bağlı görseller de silinir
  // opt.rules === false: renk kuralı / açılır listeye dokunulmaz (modern: sütun özelliği); opt.clip: kısmen kesişen kural da kırpılır
  // Yapılar ('all' / 'formats'): alanın TAMAMEN kapsadığı renk kuralı, açılır liste ('all') ve birleşim kalkar. Kısmen kesişen kural / liste
  // yalnız 'formats' ya da opt.clip ile alanın kenarından kırpılır (formül kuralında yalnız alt / sağ kenar: sol üst köşe formülün çapasıdır);
  // Delete'te kırpılmaz: yeniden yazılan değer kuralın rengini almaya devam eder (Excel'de de Delete kurala dokunmaz). 'all': süzgecin başlık satırı
  // ya da bütün aralığı alandaysa süzgeç (tablo ▾ düğmeleri) kalkar ve gizlediği satırlar yeniden görünür. İçinde dokunulmayan gizli
  // dolu hücre kalan yapıya dokunulmaz. Hepsi tek geri al adımıdır (işlem içinde çağrılırsa o işleme katılır).
  // Dönen: { cells, skipped, filterOff, shown, cf, dv, merges, images }
  clearArea(si, ranges, opt) {
    opt = opt || {}; const mode = opt.mode || 'all', sh = this.sheets[si];
    const out = { cells: 0, skipped: 0, filterOff: false, shown: 0, cf: 0, dv: 0, merges: 0, images: 0 };
    const R = (ranges || []).filter(Boolean).map(g => ({ r1: Math.min(g.r1, g.r2), c1: Math.min(g.c1, g.c2), r2: Math.max(g.r1, g.r2), c2: Math.max(g.c1, g.c2) }));
    if (!sh || !R.length) return out;
    // çok parçalı seçim (modern: süzülmüş / sıralı satırlar tek tek gelir): hücre anahtarlarıyla hızlı arama
    const area = R.reduce((a, g) => a + (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1), 0);
    const KS = R.length > 32 && area <= 2e6 ? new Set() : null;
    if (KS) for (const g of R) for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) KS.add(key(r, c));
    const inAny = KS ? (r, c) => KS.has(key(r, c)) : (r, c) => R.some(g => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
    const hidden = r => !!(opt.visibleOnly && ((sh.filter && sh.filterR.has(r)) || (sh.tables && sh.tables.length && this.tblHidden(si).has(r))));
    const keep = opt.keep && opt.keep.length ? opt.keep : null;
    const kept = s => { if (!keep || !s) return null; const o = {}; for (const k of keep) if (s[k] != null) o[k] = s[k]; return Object.keys(o).length ? o : null; };
    // dikdörtgen alanların birleşimince tamamen kapsanıyor mu (koordinat sıkıştırma; parça sayısı az)
    const covered = g => {
      const P = R.filter(x => !(x.r2 < g.r1 || x.r1 > g.r2 || x.c2 < g.c1 || x.c1 > g.c2)).map(x => ({ r1: Math.max(x.r1, g.r1), c1: Math.max(x.c1, g.c1), r2: Math.min(x.r2, g.r2), c2: Math.min(x.c2, g.c2) }));
      if (!P.length) return false;
      if (KS) { if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > 2e5) return false; for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (!KS.has(key(r, c))) return false; return true; }
      if (P.some(x => x.r1 === g.r1 && x.c1 === g.c1 && x.r2 === g.r2 && x.c2 === g.c2)) return true;
      const ys = [...new Set([g.r1, g.r2 + 1, ...P.flatMap(x => [x.r1, x.r2 + 1])])].sort((a, b) => a - b);
      const xs = [...new Set([g.c1, g.c2 + 1, ...P.flatMap(x => [x.c1, x.c2 + 1])])].sort((a, b) => a - b);
      for (let i = 0; i < ys.length - 1; i++) for (let j = 0; j < xs.length - 1; j++) if (!P.some(x => ys[i] >= x.r1 && ys[i] <= x.r2 && xs[j] >= x.c1 && xs[j] <= x.c2)) return false;
      return true;
    };
    const overlaps = g => R.some(x => !(x.r2 < g.r1 || x.r1 > g.r2 || x.c2 < g.c1 || x.c1 > g.c2));
    // dokunulmayacak (süzgeçte gizli, dolu) hücreler: bunları içeren yapı yerinde kalır
    const skipped = [];
    if (opt.visibleOnly && ((sh.filter && sh.filterR.size) || this.tblHidden(si).size)) for (const [k, c] of sh.cells) { const r = kr(k), cc = kc(k); if (hidden(r) && inAny(r, cc) && (c.v != null && c.v !== '' || c.f != null || c.s)) skipped.push([r, cc]); }
    out.skipped = skipped.length;
    const holdsSkipped = g => skipped.some(([r, c]) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
    // kenardan kırp: alan kuralın bütün genişliğini (yüksekliğini) üstten / alttan (soldan / sağdan) kaplıyorsa
    const clip = (g, anchorFixed) => {
      let ch = true;
      while (ch) {
        ch = false;
        for (const x of R) {
          if (x.c1 <= g.c1 && x.c2 >= g.c2) {
            if (!anchorFixed && x.r1 <= g.r1 && x.r2 >= g.r1 && x.r2 < g.r2) { g.r1 = x.r2 + 1; ch = true; }
            else if (x.r2 >= g.r2 && x.r1 > g.r1 && x.r1 <= g.r2) { g.r2 = x.r1 - 1; ch = true; }
          }
          if (x.r1 <= g.r1 && x.r2 >= g.r2) {
            if (!anchorFixed && x.c1 <= g.c1 && x.c2 >= g.c1 && x.c2 < g.c2) { g.c1 = x.c2 + 1; ch = true; }
            else if (x.c2 >= g.c2 && x.c1 > g.c1 && x.c1 <= g.c2) { g.c2 = x.c1 - 1; ch = true; }
          }
        }
      }
    };
    const structs = mode === 'all' || mode === 'formats', rules = structs && opt.rules !== false, clipOk = mode === 'formats' || !!opt.clip;
    const ruleHit = g => g && overlaps(g) && !holdsSkipped(g) && (clipOk || covered(g));
    const f = sh.filter;
    const dropFilter = mode === 'all' && f && (covered({ r1: f.r1, c1: f.c1, r2: f.r1, c2: f.c2 }) || covered(f));
    const cfHit = rules ? sh.cf.filter(x => ruleHit(x.range)) : [];
    const dvHit = rules && mode === 'all' ? sh.dv.filter(x => ruleHit(x.range)) : [];
    const mgHit = structs ? sh.merges.filter(m => covered(m) && !holdsSkipped(m)) : [];
    const imHit = opt.images && mode !== 'formats' ? (sh.images || []).filter(im => inAny(im.row, im.col) && !hidden(im.row)) : [];
    this.begin();
    try {
      // yapı değişecekse önce sayfanın tamamı saklanır (geri al: içerik + biçim + süzgeç + kural birlikte döner)
      if (dropFilter || cfHit.length || dvHit.length || mgHit.length || imHit.length) this.snapSheet(si);
      for (const [k, c] of Array.from(sh.cells)) {
        const r = kr(k), cc = kc(k); if (!inAny(r, cc)) continue;
        if (hidden(r)) continue;
        if (mode === 'contents') { if (c.v == null && c.f == null) continue; this.patchCell(si, r, cc, { v: null, f: null }); }
        else if (mode === 'formats') { if (!c.s) continue; this.patchCell(si, r, cc, { s: kept(c.s) }); }
        else {
          if (c.v == null && c.f == null && (!c.s || (keep && Object.keys(c.s).every(k => keep.includes(k))))) continue;   // zaten normal
          const s = kept(c.s); this.setCell(si, r, cc, s ? { v: null, f: null, s } : null);
        }
        out.cells++;
      }
      const fix = (list, hit, isCf) => {
        if (!hit.length) return list;
        return list.filter(x => {
          if (!hit.includes(x)) return true;
          if (covered(x.range)) { out[isCf ? 'cf' : 'dv']++; return false; }
          const g = Object.assign({}, x.range); clip(g, isCf && x.type === 'formula');
          if (g.r1 > g.r2 || g.c1 > g.c2) { out[isCf ? 'cf' : 'dv']++; return false; }
          x.range = g; return true;
        });
      };
      sh.cf = fix(sh.cf, cfHit, true);
      sh.dv = fix(sh.dv, dvHit, false);
      if (mgHit.length) { sh.merges = sh.merges.filter(m => !mgHit.includes(m)); out.merges = mgHit.length; }
      if (imHit.length) { sh.images = sh.images.filter(im => !imHit.includes(im)); out.images = imHit.length; }
      if (dropFilter) { out.filterOff = true; out.shown = sh.filterR.size; sh.filter = null; sh.filterR = new Set(); }
      if (cfHit.length) sh._cfCache = null;
    } finally { this.end(); }
    return out;
  }

  // Alan değerlerini 2B dizi olarak al
  values(si, r1, c1, r2, c2) { const g = []; for (let r = r1; r <= r2; r++) { const row = []; for (let c = c1; c <= c2; c++) row.push(this.value(si, r, c)); g.push(row); } return g; }
  usedRange(si) { const d = this.dims(si); return { r1: 0, c1: 0, r2: Math.max(0, d.rows - 1), c2: Math.max(0, d.cols - 1) }; }
  mergeAt(si, r, c) { for (const m of this.sheets[si].merges) if (r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) return m; return null; }

  // ---- koşullu biçim ----
  cfStyle(si, r, c) {
    const s = this.sheets[si]; if (!s.cf.length) return null;
    let out = null;
    for (const rule of s.cf) {
      const g = rule.range; if (r < g.r1 || r > g.r2 || c < g.c1 || c > g.c2) continue;
      const v = this.value(si, r, c);
      const st = this.cfEval(si, rule, v, r, c);
      if (st) out = Object.assign(out || {}, st);
    }
    return out;
  }
  // ekranda görünen dolgu ('fill') / yazı ('font') rengi: renk kuralı (koşullu biçim) hücrenin kendi biçimini ezer (grid / modern çizimiyle
  // aynı sıra); renk yoksa null. "Renge göre süz" bunu kullanır. Renk küçük harfe indirilir (#16A34A = #16a34a).
  shownColor(si, r, c, kind) {
    const cell = this.cell(si, r, c), st = cell && cell.s, cf = this.cfStyle(si, r, c);
    const v = kind === 'font' ? ((cf && cf.fc) || (st && st.fc)) : ((cf && cf.bg) || (st && st.bg));
    return v ? String(v).trim().toLowerCase() : null;
  }
  cfStats(si, rule) {
    const s = this.sheets[si]; s._cfCache = s._cfCache || new Map();
    if (s._cfCache.has(rule)) return s._cfCache.get(rule);
    // grp: ayrı duran hücrelere birlikte konan kural (rule G13, I13 bar green) tek küme gibi ölçülür
    const vals = []; const counts = new Map(); const d = this.dims(si);
    const areas = rule.grp != null ? s.cf.filter(x => x !== rule && x.grp === rule.grp && x.type === rule.type).map(x => x.range).concat([rule.range]) : [rule.range];
    for (const g of areas) {
    const r2 = Math.min(g.r2, d.rows - 1), c2 = Math.min(g.c2, d.cols - 1);
    for (let r = g.r1; r <= r2; r++) for (let c = g.c1; c <= c2; c++) { const v = this.value(si, r, c); if (typeof v === 'number') vals.push(v); if (v != null && v !== '') { const k = typeof v === 'string' ? v.toLocaleLowerCase('tr-TR') : String(v); counts.set(k, (counts.get(k) || 0) + 1); } }
    }
    const sorted = vals.slice().sort((a, b) => a - b);
    const st = { min: sorted[0], max: sorted[sorted.length - 1], avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0, sorted, counts };
    s._cfCache.set(rule, st); return st;
  }
  cfEval(si, rule, v, r, c) {
    const num = typeof v === 'number' ? v : null;
    const a = rule.a, b = rule.b;
    const sty = rule.style || {};
    const txt = v == null ? '' : String(typeof v === 'number' ? X.fmtGeneral(v) : v).toLocaleLowerCase('tr-TR');
    const at = String(a == null ? '' : a).toLocaleLowerCase('tr-TR');
    const st = () => this.cfStats(si, rule);
    switch (rule.type) {
      case 'gt': return num != null && num > a ? sty : null;
      case 'lt': return num != null && num < a ? sty : null;
      case 'ge': return num != null && num >= a ? sty : null;
      case 'le': return num != null && num <= a ? sty : null;
      case 'between': return num != null && num >= Math.min(a, b) && num <= Math.max(a, b) ? sty : null;
      case 'eq': return (num != null && typeof a === 'number' ? num === a : txt === at) ? sty : null;
      case 'ne': return (num != null && typeof a === 'number' ? num !== a : txt !== at) && v != null ? sty : null;
      case 'contains': return txt.includes(at) && v != null ? sty : null;
      case 'notcontains': return !txt.includes(at) && v != null ? sty : null;
      case 'begins': return txt.startsWith(at) && v != null ? sty : null;
      case 'ends': return txt.endsWith(at) && v != null && v !== '' ? sty : null;
      case 'date': {
        // tarih dönemi (Excel'in "Tarih: …" kuralı; hafta pazar günü başlar, Excel gibi)
        if (num == null) return null;
        const d = Math.floor(num), t = Math.floor(X.nowSerial()), wd = ((t - 1) % 7 + 7) % 7 + 1;   // WEEKDAY: 1 = pazar
        const ym = s => { const x = X.serialToDate(s); return x.getUTCFullYear() * 12 + x.getUTCMonth(); };
        let ok = false;
        switch (rule.period) {
          case 'today': ok = d === t; break;
          case 'yesterday': ok = d === t - 1; break;
          case 'tomorrow': ok = d === t + 1; break;
          case 'last7Days': ok = t - d <= 6 && d <= t; break;
          case 'thisWeek': ok = t - d <= wd - 1 && d - t <= 7 - wd; break;
          case 'lastWeek': ok = t - d >= wd && t - d < wd + 7; break;
          case 'nextWeek': ok = d - t > 7 - wd && d - t < 15 - wd; break;
          case 'thisMonth': ok = ym(d) === ym(t); break;
          case 'lastMonth': ok = ym(d) === ym(t) - 1; break;
          case 'nextMonth': ok = ym(d) === ym(t) + 1; break;
        }
        return ok ? sty : null;
      }
      case 'blank': return v == null || v === '' ? sty : null;
      case 'notblank': return v != null && v !== '' ? sty : null;
      case 'formula': {
        const dr = r - rule.range.r1, dc = c - rule.range.c1;
        const cache = cfFormulaCache.get(rule) || new Map();
        cfFormulaCache.set(rule, cache);
        const k = rule.formula + '|' + dr + '|' + dc;
        let ast = cache.get(k);
        if (!ast) {
          try { ast = X.parse(X.shiftFormula(rule.formula, dr, dc)); } catch (e) { return null; }
          if (cache.size >= 256) cache.delete(cache.keys().next().value);
          cache.set(k, ast);
        }
        let result;
        try { result = X.evaluate(ast, { model: this, si, r, c }); } catch (e) { return null; }
        return result === true || typeof result === 'number' && result !== 0 ? sty : null;
      }
      case 'dup': case 'unique': { if (v == null || v === '') return null; const k = typeof v === 'string' ? v.toLocaleLowerCase('tr-TR') : String(v); const n = st().counts.get(k) || 0; return (rule.type === 'dup' ? n > 1 : n === 1) ? sty : null; }
      // en büyük / küçük N ya da %N (Excel: adet = taban(sayı × N / 100), en az 1)
      case 'top': { if (num == null) return null; const s = st().sorted; const k = rule.pct ? Math.max(1, Math.floor(s.length * (a || 10) / 100)) : Math.max(1, Math.round(a || 10)); return num >= s[Math.max(0, s.length - k)] ? sty : null; }
      case 'bottom': { if (num == null) return null; const s = st().sorted; const k = rule.pct ? Math.max(1, Math.floor(s.length * (a || 10) / 100)) : Math.max(1, Math.round(a || 10)); return num <= s[Math.min(s.length - 1, k - 1)] ? sty : null; }
      case 'above': return num != null && num > st().avg ? sty : null;
      case 'below': return num != null && num < st().avg ? sty : null;
      case 'neg': return num != null && num < 0 ? sty : null;
      case 'scale': { if (num == null) return null; const s = st(); const t = s.max === s.min ? 0.5 : (num - s.min) / (s.max - s.min); return { bg: mix(rule.c1 || '#f8696b', rule.c3 || '#63be7b', t, rule.c2 === null ? null : rule.c2 || '#ffeb84') }; }   // c2 null = iki renkli ölçek (beyaz → mavi)
      case 'bar': { if (num == null) return null; const s = st(); const lo = Math.min(0, s.min), hi = Math.max(0, s.max); return { bar: hi === lo ? 0 : (num - lo) / (hi - lo), barColor: rule.color || '#4f8ef7', barSolid: rule.solid ? 1 : 0 }; }
      case 'icons': {
        // simge takımı (3Arrows · 3Flags · 4Rating · 5Quarters …): n simge, eşikler yüzde (3: 33/67 · 4: 25/50/75 · 5: 20/40/60/80)
        // icon: up / mid / down (çizim için en yakın üç düzey) · iconLevel: 1 (en düşük) … n · iconSet: takım adı
        if (num == null) return null; const s = st(); const t = s.max === s.min ? 1 : (num - s.min) / (s.max - s.min);
        const n = /^[345]/.test(rule.set || '') ? +rule.set[0] : 3, TH = { 3: [0.33, 0.67], 4: [0.25, 0.5, 0.75], 5: [0.2, 0.4, 0.6, 0.8] }[n];
        let lv = 1; TH.forEach((x, i) => { if (t >= x) lv = i + 2; });
        const icon = n === 3 ? (lv === 3 ? 'up' : lv === 2 ? 'mid' : 'down') : (lv === n ? 'up' : lv === 1 ? 'down' : 'mid');
        return { icon, iconLevel: lv, iconCount: n, iconSet: rule.set || '3Arrows' };
      }
    }
    return null;
  }

  // ---- veri doğrulama ----
  dvAt(si, r, c) { for (const d of this.sheets[si].dv) { const g = d.range; if (r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) return d; } return null; }
  dvItems(si, d) {
    if (d.items && d.items.length) return d.items;
    if (d.src) { try { const ast = X.parse(d.src.replace(/^=/, '')); const v = X.evaluate(ast, { model: this, si, r: 0, c: 0 }); if (X.isRng(v)) return v.list().filter(x => x != null && x !== '').map(x => typeof x === 'number' ? X.fmtGeneral(x) : String(x)); } catch (e) { } }
    return [];
  }
  dvCheck(si, r, c, v) {
    const d = this.dvAt(si, r, c); if (!d || v == null || v === '') return null;
    const fail = d.msg || 'Bu hücreye girilen değer kurala uymuyor.';
    if (d.type === 'list') { const items = this.dvItems(si, d).map(x => x.toLocaleLowerCase('tr-TR')); const s = (typeof v === 'number' ? X.fmtGeneral(v) : String(v)).toLocaleLowerCase('tr-TR'); return items.includes(s) ? null : fail; }
    if (d.type === 'whole' || d.type === 'decimal' || d.type === 'date') {
      if (typeof v !== 'number') return fail; if (d.type === 'whole' && !Number.isInteger(v)) return fail;
      if (d.min != null && v < d.min) return fail; if (d.max != null && v > d.max) return fail; return null;
    }
    if (d.type === 'textlen') { const l = String(v).length; if (d.min != null && l < d.min) return fail; if (d.max != null && l > d.max) return fail; }
    return null;
  }

  // ---- kalıcılık ----
  toJSON() {
    return {
      name: this.name, active: this.active, code: this.code || '',
      sheets: this.sheets.map(s => ({
        name: s.name, cells: Array.from(s.cells, ([k, c]) => [k, c.v, c.f, c.s]),
        colW: dcopy(s.colW), mW: s.mW && Object.keys(s.mW).length ? dcopy(s.mW) : undefined, rowH: dcopy(s.rowH), hiddenR: [...s.hiddenR], hiddenC: [...s.hiddenC], filterR: [...s.filterR],
        merges: dcopy(s.merges), cf: dcopy(s.cf), dv: dcopy(s.dv), charts: dcopy(s.charts), images: dcopy(s.images), lives: s.lives && s.lives.length ? dcopy(s.lives) : undefined, tables: s.tables && s.tables.length ? dcopy(s.tables) : undefined, filter: dcopy(s.filter), freezeR: s.freezeR, freezeC: s.freezeC, sectionTemplate: !!s.sectionTemplate, grid: s.grid
      }))
    };
  }
  static fromJSON(o) {
    const wb = new Workbook(); wb.name = o.name || 'Çalışma'; wb.sheets = []; wb.code = typeof o.code === 'string' ? o.code : '';
    for (const so of o.sheets) {
      const s = new Sheet(so.name);
      for (const [k, v, f, st] of so.cells) s.cells.set(k, { v: v == null ? null : v, f: f == null ? null : f, s: st || null });
      Object.assign(s, { colW: dcopy(so.colW) || {}, mW: dcopy(so.mW) || {}, rowH: dcopy(so.rowH) || {}, merges: dcopy(so.merges) || [], cf: dcopy(so.cf) || [], dv: dcopy(so.dv) || [], charts: dcopy(so.charts) || [], images: dcopy(so.images) || [], lives: Array.isArray(so.lives) ? dcopy(so.lives) : [], filter: dcopy(so.filter) || null, freezeR: so.freezeR || 0, freezeC: so.freezeC || 0, sectionTemplate: so.sectionTemplate === true, grid: so.grid !== false });
      s.hiddenR = new Set(so.hiddenR || []); s.hiddenC = new Set(so.hiddenC || []); s.filterR = new Set(so.filterR || []);
      s.tables = Array.isArray(so.tables) ? dcopy(so.tables) : [];
      wb.sheets.push(s);
    }
    if (!wb.sheets.length) wb.sheets.push(new Sheet('Sayfa1'));
    wb.active = Math.min(o.active || 0, wb.sheets.length - 1);
    wb.trimEmpty(); wb.recalc(); return wb;
  }
}

// toJSON / fromJSON sayfa dizileri (merges, cf, dv, charts, images, lives, filter, colW, rowH) derin kopya: kopya kitap asıl kitapla
// nesne paylaşmaz (ön izlemede çalışan `rule` asıl kitabın kuralını değiştiriyordu). Yalnız düz nesne / dizi kopyalanır; dizeler
// (görsel dataURL'leri) değişmez olduğundan kopyalanmaz, yalnız kabuk yenilenir; sınıf örnekleri / işlevler olduğu gibi kalır.
function dcopy(x) {
  if (x == null || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map(dcopy);
  const p = Object.getPrototypeOf(x); if (p !== null && Object.getPrototypeOf(p) !== null) return x;   // düz nesne (her pencerede / bağlamda)
  const o = {}; for (const k of Object.keys(x)) o[k] = dcopy(x[k]); return o;
}
function hex(c) { c = c.replace('#', ''); if (c.length === 3) c = c.split('').map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(c.substr(i, 2), 16)); }
function mix(a, b, t, mid) {
  if (mid) { if (t < 0.5) return mix(a, mid, t * 2); return mix(mid, b, (t - 0.5) * 2); }
  const x = hex(a), y = hex(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

// ---- adlı tablo (js/cmd.js make table X) ----
const filledCell = c => !!c && (c.f != null || (c.v != null && c.v !== ''));
// tablonun alanı: ad hücresi (başlığın üstü) .. son veri satırı. Sabit boyutlu tabloda (t.h: make table X 3x4) başlık + h satır, boş satırlar da
// tablonun içindedir; boyutsuz (eski) tabloda veri, başlığın altından ilk tamamen boş satıra kadar sürer.
function tblSpan(sh, t) {
  if (t.h > 0) return { r1: Math.max(0, t.r - 1), r2: t.r + t.h, c1: t.c, c2: t.c + t.w - 1 };
  const has = r => { for (let c = t.c; c < t.c + t.w; c++) if (filledCell(sh.cells.get(key(r, c)))) return true; return false; };
  let r = t.r + 1; while (r < t.r + 1048576 && has(r)) r++;
  return { r1: Math.max(0, t.r - 1), r2: r - 1, c1: t.c, c2: t.c + t.w - 1 };
}
// satır / sütun eklenince, silinince ya da satırlar taşınınca (sırala) adlı tabloları kaydırır. fn: eski satır/sütun no → yeni no (silindiyse null).
// Başlık satırı ya da bütün sütunları silinen tablo kalkar; araya eklenen satır / sütun sabit tabloyu büyütür (Excel gibi).
function remapTables(sh, axis, fn) {
  // satır numaraları kaydı (ekle / sil / taşı / sırala): modern görünümün sayfa satırıyla tuttuğu kümeler ("yalnız seçililer", kart seçimi) de kaysın
  if (remapTables.onMap) { try { remapTables.onMap(sh, axis, fn); } catch (e) { } }
  if (!sh.tables || !sh.tables.length) return;
  sh.tables = sh.tables.filter(t => {
    if (axis === 'r') {
      const r = fn(t.r); if (r == null) return false;
      if (t.h > 0) { let mx = -1; for (let k = t.r + 1; k <= t.r + t.h; k++) { const q = fn(k); if (q != null && q > mx) mx = q; } t.h = mx > r ? mx - r : 1; }
      t.r = r;
      if (t.fr && t.fr.length) t.fr = t.fr.map(fn).filter(q => q != null);
      return true;
    }
    const cols = []; for (let k = 0; k < t.w; k++) { const q = fn(t.c + k); if (q != null) cols.push([k, q]); }
    if (!cols.length) return false;
    const c0 = Math.min(...cols.map(x => x[1])), c1 = Math.max(...cols.map(x => x[1]));
    if (t.filter) for (const fld of ['crit', 'colors']) if (t.filter[fld]) { const o = {}; for (const k in t.filter[fld]) { const q = cols.find(x => x[0] === +k); if (q) o[q[1] - c0] = t.filter[fld][k]; } t.filter[fld] = o; }
    t.c = c0; t.w = c1 - c0 + 1; return true;
  });
}

// tablonun görünümünü uygular (stil tabloda saklanır: t.style = { hdr, body, title, zebra (true | renk), border }); sabit boyutlu tabloda
// (t.h) bütün hücrelere ince kenarlık varsayılan (border: false ile kalkar) — tablonun boyutu görünsün. prev: değişiklikten önceki
// tblPaintFlags(t) (kapatılan zemin / kenarlık temizlensin; kullanıcının kendi boyadığı hücrelere stil yoksa dokunulmaz).
function tblPaintFlags(t) {
  const st = t.style || {};
  return { border: st.border === true || (t.h > 0 && st.border !== false), body: !!(st.body || st.zebra), title: !!st.title, h: t.h || 0 };
}
const TBL_BD = { s: 'thin', c: '#9aa5b1' };
function tblPaint(wb, si, t, prev) {
  const sh = wb.sheets[si], st = t.style || {}, F = tblPaintFlags(t), P = prev || {};
  const g = tblSpan(sh, t), last = t.h > 0 ? t.r + t.h : Math.max(g.r2, P.h > 0 ? t.r + P.h : 0);
  const bd = { t: TBL_BD, b: TBL_BD, l: TBL_BD, r: TBL_BD };
  const dark = c => { if (!c) return false; const [r, gg, b] = hex(c); return 0.299 * r + 0.587 * gg + 0.114 * b < 140; };
  const hdrBg = st.hdr || '#dbe9f7', zb = typeof st.zebra === 'string' ? st.zebra : mix(st.hdr || '#dbe9f7', '#ffffff', 0.35);
  const bdP = F.border ? bd : P.border ? null : undefined;
  const set = (r, c, patch) => { for (const q of Object.keys(patch)) if (patch[q] === undefined) delete patch[q]; if (Object.keys(patch).length) wb.setStyle(si, r, c, patch); };
  if (t.r > 0) {
    const v = wb.value(si, t.r - 1, t.c);
    if (v != null && String(v).trim().toLocaleLowerCase('tr-TR') === String(t.name).trim().toLocaleLowerCase('tr-TR')) {
      if (F.title) set(t.r - 1, t.c, { b: true, bg: st.title, fc: dark(st.title) ? '#ffffff' : null }); else if (P.title) set(t.r - 1, t.c, { bg: null, fc: null });
    }
  }
  for (let c = t.c; c < t.c + t.w; c++) set(t.r, c, { b: true, bg: hdrBg, fc: dark(hdrBg) ? '#ffffff' : null, bd: bdP });
  for (let r = t.r + 1; r <= last; r++) {
    const i = r - t.r - 1, inT = t.h > 0 ? r <= t.r + t.h : r <= g.r2;
    const bg = !inT ? (P.body ? null : undefined) : F.body ? (st.zebra && i % 2 === 0 ? zb : (st.body || null)) : P.body ? null : undefined;
    for (let c = t.c; c < t.c + t.w; c++) set(r, c, { bg, fc: bg !== undefined ? (dark(bg) ? '#ffffff' : null) : undefined, bd: inT ? bdP : (P.border ? null : undefined) });
  }
}

G.XM = { Workbook, Sheet, cloneSheet, key, kr, kc, mix, hex, tblSpan, remapTables, tblPaint, tblPaintFlags };
})(typeof window !== 'undefined' ? window : globalThis);
