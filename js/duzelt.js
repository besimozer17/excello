// Excello düzeltme motoru (G.XFIX): hatalı komut / =formül / def kodu için düzeltilmiş aday üretir ve her adayı kitabın
// KOPYASINDA gerçekten çalıştırıp doğrular (çalışmayan aday gösterilmez). İkinci katman (niyet): çalışan ama sonucu şüpheli
// kodda (hiç satır tutmayan koşul, son satırı kaçıran aralık, tam eşleşmesiz DÜŞEYARA, tırnaklı sayı…) daha anlamlı sonuç
// veren öneri. Kendiliğinden uygulama yok. cmd.js / formula.js / model.js'ten sonra yüklenir; DOM bölümü yalnız tarayıcıda.
// Niyet sınıfları (v45): komutta and/or önceliği · EĞER+TOPLA→ETOPLA, TOPLA(EĞER(…;1))→EĞERSAY · iç içe 3+ EĞER→ÇOKEĞER (sırasız eşik)
// · TOPLA/SAY→ORTALAMA · ÇOKETOPLA/ÇOKEĞERSAY aralık boyu · metin olarak saklanmış sayı · yüzde 20↔0,2 · lookup / DÜŞEYARA anahtar
// sütunu · `sum X` metin / tarih sütunu · `rule` başlığı boyuyor · hiç çalışmayan elif · formülde and/or→VE/YADA. Aynı sonucu veren
// kısa yazım önerisi `tip: true` taşır. 5000+ satırda niyet denetimi ilk 5000 satırlık kopyada; "hiç / hepsi" tam veride doğrulanır.
(function (G) {
'use strict';
const XC = () => G.XCMD, XF = () => G.XF, XM = () => G.XM;
const fold = s => XC().fold(s);
const LIM = 400;          // doğrulama kopyası: her sayfanın ilk 400 satırı (10 000 satırlı tabloda da hızlı)
const FULL_MAX = 5000;    // niyet denetimi tam kopyada; bundan büyük tabloda ilk 5000 satırlık kopyada (deep: tam kopya)
const MAXRUN = 14;        // aday doğrulama başına en çok çalıştırma
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAYAAAD+Bd/7AAAAE0lEQVR42mP8z8DwnwEJMDIwAAAiNgYBVlJd8QAAAABJRU5ErkJggg==';

// ================= uzaklık (Türkçe harf / büyük-küçük farkı sıfır, klavye komşusu ve yer değiştirme ucuz) =================
const KPOS = {}; ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].forEach((row, y) => [...row].forEach((ch, x) => { KPOS[ch] = [x + y * 0.4, y]; }));
const adj = (a, b) => { const p = KPOS[a], q = KPOS[b]; return !!p && !!q && Math.abs(p[1] - q[1]) <= 1 && Math.abs(p[0] - q[0]) <= 1.01; };
function dist(a, b) {
  a = fold(a).replace(/[\s_]+/g, '_'); b = fold(b).replace(/[\s_]+/g, '_'); if (a === b) return 0;
  const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n);
  const d = []; for (let i = 0; i <= m; i++) d[i] = [i]; for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const s = a[i - 1] === b[j - 1] ? 0 : adj(a[i - 1], b[j - 1]) ? 0.6 : 1;
    let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + s);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 0.6);
    d[i][j] = v;
  }
  return d[m][n];
}
const limitOf = w => { const n = fold(w).length; return n <= 3 ? 1 : n <= 6 ? 1.6 : 2.2; };
// pool: [{ v, ins?, kind, extra? }] → yakın olanlar (uzaklık sırasıyla)
function near(w, pool, max) {
  const lim = max == null ? limitOf(w) : max, fw = fold(w), out = [], seen = new Set();
  for (const p of pool) {
    if (p == null || p.v == null || p.v === '') continue;
    const fv = fold(p.v); if (fv === fw) continue;
    let d = dist(w, p.v); if (fw.length >= 3 && fv.startsWith(fw)) d = Math.min(d, 0.9);
    d += p.extra || 0;
    const k = (p.ins || p.v); if (d <= lim && !seen.has(k)) { seen.add(k); out.push(Object.assign({}, p, { d })); }
  }
  return out.sort((a, b) => a.d - b.d);
}

// ================= sözcük dağarcığı: motorun kendisinden (XCMD.KEYWORDS + sözlük örnekleri); yeni sözcükler kendiliğinden girer =================
let VOC = null;
const MAIN = ['list', 'new', 'del', 'move', 'color', 'append', 'copy', 'duplicate', 'rows', 'choose', 'sum', 'avg', 'count', 'min', 'max', 'unique', 'sort', 'top', 'bottom', 'link', 'apply', 'random', 'shuffle'];
function vocab() {
  const C = XC().CARDS || [], KW = XC().KEYWORDS || {}, key = C.length + ':' + Object.keys(KW).length;
  if (VOC && VOC.key === key) return VOC;
  const all = new Set(), starts = new Set();
  const addW = w => { w = String(w || '').trim(); if (/^[a-zçğıöşü]+$/.test(w)) all.add(fold(w)); };
  Object.keys(KW).forEach(addW);
  for (const c of C) {
    // bütün yazımların (c.uses) yalnız ilk sözcüğü: komut başı (title · shuffle · random …); içteki işlev adları (pi) sözcük sayılmaz
    for (const u of c.uses || []) { const w0 = (/^\s*([a-zçğıöşü]+)(?![\p{L}\p{N}_(])/u.exec(u[0]) || [])[1]; if (w0 && w0 !== 'def') { addW(w0); starts.add(fold(w0)); } }
    for (const src of [c.template, c.example, c.ex2]) {
      const s = String(src || ''); if (!s || s[0] === '=' || /^\s*def\s/i.test(s)) continue;
      const ws = s.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, ' ').match(/[\p{L}_][\p{L}\p{N}_]*/gu) || [];
      ws.forEach(addW);
      if (ws[0] && /^[a-z]+$/.test(ws[0])) starts.add(fold(ws[0]));
    }
    if (c.dict) { String(c.title || '').split(/[\s·/,()!]+/).forEach(addW); String(c.syn || '').split(/[,\s]+/).forEach(addW); }
  }
  Object.keys(XC().GTYPES || {}).forEach(addW); Object.keys(XC().COLORS || {}).forEach(addW);
  ['and', 'or', 'not', 'in', 've', 'veya', 'is', 'then', 'sonra'].forEach(addW);
  for (const k of Object.keys(KW)) if (MAIN.includes(KW[k])) starts.add(k);
  VOC = { key, all, starts, startPool: [...starts].filter(w => w.length >= 3).map(v => ({ v, kind: 'kw' })), kwPool: [...all].filter(w => w.length >= 3).map(v => ({ v, kind: 'kw' })) };
  return VOC;
}
const entryOf = w => { try { const c = XC().wordInfo ? XC().wordInfo(w) : null; return c ? c.id : null; } catch (e) { return null; } };

// ================= kitap kopyaları (önbellekli) =================
const BK = new WeakMap();
function stamp(wb) { return [wb.undoS ? wb.undoS.length : 0, wb.redoS ? wb.redoS.length : 0, wb.active, (wb.code || '').length, wb.sheets.map(s => s.name + ':' + s.cells.size).join(',')].join('|'); }
function trimBook(wb, lim) {
  const M = XM(), c = new M.Workbook(); c.sheets = [];
  c.name = wb.name; c.code = wb.code || ''; c.format = wb.format;
  for (const s of wb.sheets) {
    const n = new M.Sheet(s.name);
    for (const [k, x] of s.cells) if (M.kr(k) < lim) n.cells.set(k, { v: x.v, f: x.f, s: x.s ? Object.assign({}, x.s) : null });
    n.colW = Object.assign({}, s.colW || {}); n.merges = (s.merges || []).filter(g => g.r1 < lim).map(g => Object.assign({}, g));
    try { n.cf = JSON.parse(JSON.stringify(s.cf || [])); n.dv = JSON.parse(JSON.stringify(s.dv || [])); } catch (e) { n.cf = []; n.dv = []; }
    n.charts = []; n.images = []; n.lives = [];
    try { n.tables = JSON.parse(JSON.stringify(s.tables || [])); } catch (e) { n.tables = []; }   // adlı tablolar: ana tablo onları yutmasın, table X … denetlensin
    c.sheets.push(n);
  }
  c.active = wb.active; return c;
}
// fromJSON(toJSON()) sayfa dizilerini (cf / dv / charts / merges …) asıl kitapla PAYLAŞIR: kopyada çalışan `rule` asıl kitabın kurallarını değiştiriyordu
function isolate(c) { for (const s of c.sheets) { for (const k of ['cf', 'dv', 'charts', 'merges', 'lives', 'tables']) if (Array.isArray(s[k])) { try { s[k] = JSON.parse(JSON.stringify(s[k])); } catch (e) { s[k] = s[k].slice(); } } if (Array.isArray(s.images)) s.images = s.images.map(im => Object.assign({}, im)); s.colW = Object.assign({}, s.colW); s.rowH = Object.assign({}, s.rowH); if (s.filter && typeof s.filter === 'object') s.filter = JSON.parse(JSON.stringify(s.filter)); } return c; }
function fullCopy(wb) { if (wb._xfMid) return Object.assign(trimBook(wb, FULL_MAX), { _xfMid: true }); const c = XM().Workbook.fromJSON(wb.toJSON()); c.active = wb.active; c.format = wb.format; c.code = wb.code || ''; return isolate(c); }
// 5000+ satırlı kitapta niyet denetimi bu kopyada (her sayfanın ilk 5000 satırı) yapılır: hız bütçesi aşılmaz
function midOf(B, wb) { return B.mid || (B.mid = Object.assign(trimBook(wb, FULL_MAX), { _xfMid: true })); }
function rowsOf(wb) { let n = 0; for (const s of wb.sheets) for (const k of s.cells.keys()) { const r = XM().kr(k); if (r > n) n = r; } return n + 1; }
function bookOf(wb) {
  let b = BK.get(wb); const st = stamp(wb), now = Date.now();
  if (!b || b.st !== st || now - b.t > 4000) { b = { st, t: now, trim: Object.assign(trimBook(wb, LIM), { _xfTrim: true }), rows: rowsOf(wb), cache: new Map(), vals: new Map() }; BK.set(wb, b); }
  return b;
}
const work = B => trimBook(B.trim, LIM);
function T(wb, si) { try { return XC().table(wb, si); } catch (e) { return null; } }
const HC = new WeakMap();
function heads(wb, si) {
  const m = wb._xfTrim ? (HC.get(wb) || (HC.set(wb, new Map()), HC.get(wb))) : null; if (m && m.has(si)) return m.get(si);
  let r; try { r = XC().columns(wb, si).filter(c => c.header != null && c.header !== ''); } catch (e) { r = []; }
  if (m) m.set(si, r); return r;
}
const identOf = h => { const s = String(h).replace(/\s+/g, '_'); return /^[\p{L}_][\p{L}\p{N}_]*$/u.test(s) ? s : '`' + h + '`'; };
const sheetIns = n => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(n) ? n : '"' + n + '"';
// sayfadaki metin değerleri (ilk 400 satır): fold → { v, col }
function valuesOf(B, si) {
  if (B.vals.has(si)) return B.vals.get(si);
  const m = new Map(), t = T(B.trim, si), sh = B.trim.sheets[si];
  if (t && sh) for (const [k, x] of sh.cells) { const r = XM().kr(k); if (r === t.hr) continue; const v = B.trim.value(si, r, XM().kc(k)); if (typeof v === 'string' && v.trim() && v.length <= 40) { const f = fold(v); if (!m.has(f)) { const hd = t.cols.find(c => c.index === XM().kc(k)); m.set(f, { v: v.trim(), col: hd ? hd.header : X().colName(XM().kc(k)) }); } } }
  B.vals.set(si, m); return m;
}
const X = XF;

// ================= metin taraması (tırnak / ters tırnak dışı sözcükler) =================
function scan(t) {
  const out = []; const re = /"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`[^`]*`?|->|[<>=!]=|=>|=<|<>|[\p{L}_][\p{L}\p{N}_]*|\d+(?:[.,]\d+)?|\S/gu; let m;
  while ((m = re.exec(t))) { const v = m[0], ch = v[0]; out.push({ v, s: m.index, e: m.index + v.length, k: ch === '"' || ch === "'" ? 'str' : ch === '`' ? 'bq' : /[\p{L}_]/u.test(ch) ? 'w' : /\d/.test(ch) ? 'num' : 'op' }); }
  return out;
}
function spotsOf(t, w) { return scan(t).filter(x => x.k === 'w' && x.v === w); }
const isRef = w => /^\$?[A-Z]{1,3}\$?[1-9]\d*$/.test(w) || /^[A-Z]{1,3}$/.test(w);

// ================= komut =================
const runOk = r => !!r && (r.ok || r.cancelled || r.needConfirm);
async function tryRun(wb, line, ctx) {
  const opts = { si: ctx.si, overwrite: true, choose: async () => null, pick: async () => null, pickImage: async () => [{ data: PNG, ext: 'png', w: 8, h: 6, name: 'görsel' }], confirm: async () => true };
  if (ctx.active) opts.active = ctx.active;
  try { return await XC().run(wb, line, opts); } catch (e) { return { ok: false, error: String(e && e.message || e), messages: [], steps: [] }; }
}
function firstMsg(e) { return String(e || '').split('\n')[0].replace(/^\d+\. adım:\s*/, ''); }
async function diagCmd(t, ctx, B) {
  const r = await tryRun(work(B), t, ctx);
  if (runOk(r)) return { ok: true, res: r, trimmed: B.rows > LIM };
  return { ok: false, msg: firstMsg(r.error), all: String(r.error || ''), errs: r.errors || [] };
}
function cheapDiag(t, B) {
  let P; try { P = XC().parse(t); } catch (e) { return { ok: false, msg: '', all: '', errs: [] }; }
  let ok = false; try { ok = !P.errors.length && XC().isCommand(t, B.trim); } catch (e) { ok = false; }
  return { ok, msg: P.errors.length ? P.errors[0].msg : '', all: P.errors.map(e => e.msg).join('\n'), errs: P.errors };
}
// komut gibi mi: 2 = ilk sözcük komut sözcüğü / -> var · 1 = ilk sözcük komut sözcüğüne çok yakın (lokup) · 0 = değil
function cmdLike(t, wb) {
  t = String(t || '').trim(); if (!t || t[0] === '=' || t[0] === "'" || /^def\s/i.test(t)) return 0;
  const m = /^([\p{L}_][\p{L}\p{N}_]*)(\s*\()?/u.exec(t); if (!m) return 0;
  const V = vocab(), f = fold(m[1]);
  if (/->/.test(t) || V.starts.has(f) || f === 'lookup' || f === 'bul') return /\s|\(/.test(t) ? 2 : 0;
  if (m[2] && wb) { let D = {}; try { D = XC().parseDefs(wb.code || '').defs; } catch (e) { } if (Object.keys(D).some(n => fold(n) === f)) return 2; if (near(m[1], Object.keys(D).map(v => ({ v })), 1).length) return 1; }
  if (f.length >= 4 && /\s/.test(t) && near(m[1], V.startPool.concat([{ v: 'lookup' }]), 1.1).length) return 1;
  return 0;
}
// sözcük biliniyor mu (değiştirilmez)
function known(w, ctx, B, info) {
  if (isRef(w) || /^\d/.test(w)) return true;
  const f = fold(w), V = vocab(); if (V.all.has(f)) return true;
  const wb = B.trim; if (wb.sheetIndex(w) >= 0) return true;
  for (let s = 0; s < wb.sheets.length; s++) if (heads(wb, s).some(c => fold(String(c.header).replace(/\s+/g, '_')) === fold(w.replace(/\s+/g, '_')))) return true;
  if (info.defs.some(n => fold(n) === f)) return true;
  if (info.call && (XC().BUILTINS || []).includes(w.toLowerCase())) return true;
  return false;
}
function genCmd(t, d, ctx, B) {
  const E = [], wb = B.trim, si = ctx.si, toks = scan(t), words = toks.filter(x => x.k === 'w');
  const add = (s, e, ins, cost, why, kind) => { if (t.slice(s, e) === ins || E.some(x => x.s === s && x.e === e && x.ins === ins)) return; E.push({ s, e, ins, cost, why, kind: kind || 'fix' }); };
  let defs = []; try { defs = Object.keys(XC().parseDefs(wb.code || '').defs); } catch (e) { }
  const info = { defs };
  // 1) motorun kendi önerileri (konumlu)
  // (çalışma anı hataları da konumlu gelir: rt = sütun / sayfa / def bulunamadı; renk ayrıştırmada)
  for (const er of d.errs || []) if (er.fix && er.s != null && t.slice(er.s, er.e) === er.word) {
    const fx = String(er.fix).replace(/^["`]|["`]$/g, '');
    if (er.sheet) add(er.s, er.e, er.fix, 0.3, `«${er.word}» adında sayfa yok; en yakını «${fx}».`, 'sheet');
    else if (/rengi tanınmıyor/.test(er.msg || '')) add(er.s, er.e, er.fix, 0.3, `\`${er.word}\` rengi yok; \`${fx}\` olmalı.`, 'color');
    else if (/\(def\)/.test(er.msg || '')) add(er.s, er.e, er.fix, 0.3, `\`${er.word}\` adında fonksiyon (def) yok; en yakını \`${fx}\`.`, 'def');
    else if (er.rt) add(er.s, er.e, er.fix, 0.3, `\`${er.word}\` bulunamadı; en yakını \`${fx}\`.`, 'name');
    else add(er.s, er.e, er.fix, 0.3, `\`${er.word}\` bir komut sözcüğü değil; \`${er.fix}\` olmalı.`, 'kw');
  }
  const msg = d.all || d.msg || '';
  for (const m of msg.matchAll(/`([^`\n]+)`[^`\n]*?;\s*`([^`\n]+)` mı\?/g)) spotsOf(t, m[1]).forEach(p => add(p.s, p.e, m[2], 0.35, `\`${m[1]}\` bulunamadı; en yakını \`${m[2]}\`.`, 'name'));
  for (const m of msg.matchAll(/«([^»\n]+)»[^«\n]*?;\s*`([^`\n]+)` mı\?/g)) spotsOf(t, m[1]).forEach(p => add(p.s, p.e, sheetIns(m[2]), 0.5, `«${m[1]}» adında sayfa yok; en yakını «${m[2]}».`, 'sheet'));
  // 2) şüpheli sözcükler: bilinmeyen ilk sözcük · hata konumundaki / iletideki sözcükler · (yoksa) bilinmeyen sözcükler
  const sus = []; const pushS = w => { if (w && !sus.includes(w)) sus.push(w); };
  const nameAfter = i => { const p = words[i - 1]; return p && ['name', 'ad', 'adi', 'baslik', 'isim', 'as'].includes(fold(p.v)); };
  if (words[0] && words[0].s === toks[0].s && !known(words[0].v, ctx, B, info)) pushS(words[0]);
  for (const er of d.errs || []) if (er.s != null) words.forEach((w, i) => { if (w.s < Math.max(er.e, er.s + 1) && w.e > er.s && !known(w.v, ctx, B, info) && !nameAfter(i)) pushS(w); });
  // iletide «`X` sütunu bulunamadı / yok» denen sözcük (başka sayfanın başlığı olsa da) şüphelidir
  const said = v => new RegExp('[`«]' + v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[`»][^`«\\n]{0,24}(bulunamad|yok\\b|tanınm)').test(msg);
  for (const m of msg.matchAll(/`([^`\n]+)`|«([^»\n]+)»/g)) { const v = m[1] || m[2]; words.forEach((w, i) => { if (w.v === v && (!known(w.v, ctx, B, info) || (said(v) && !vocab().all.has(fold(w.v)) && t[w.s - 1] !== '!')) && !nameAfter(i)) pushS(w); }); }
  words.forEach((w, i) => { const p = words[i - 1]; if (!known(w.v, ctx, B, info) && !nameAfter(i) && !(p && ['to', 'set'].includes(fold(p.v)))) pushS(w); });
  const vals = valuesOf(B, si);
  for (const w of sus.slice(0, 3)) {
    const i = words.indexOf(w), prev = words[i - 1], pf = prev ? fold(prev.v) : '', KW = XC().KEYWORDS || {};
    const nextCh = t.slice(w.e).trimStart()[0], prevCh = t.slice(0, w.s).trimEnd().slice(-1);
    let pool = [];
    const hd = (s, extra, pre) => heads(wb, s).map(c => ({ v: String(c.header).replace(/\s+/g, '_'), ins: (pre || '') + identOf(c.header), kind: 'col', extra, why: s === si ? 'sütun' : 'sheetcol', sheet: wb.sheets[s].name }));
    const fromSheet = (() => { const m = /\b(?:from|in)\s+("([^"]+)"|[\p{L}_][\p{L}\p{N}_]*)/iu.exec(t); const k = m ? wb.sheetIndex(m[2] || m[1]) : -1; return k; })();
    if (i === 0 && w.s === toks[0].s) pool = vocab().startPool.concat([{ v: 'lookup', kind: 'kw' }]).concat(nextCh === '(' ? defs.map(v => ({ v, kind: 'def' })) : []);
    else if (nextCh === '(') pool = defs.map(v => ({ v, kind: 'def' }));
    else if (nextCh === '!') pool = wb.sheets.map(s => ({ v: s.name, ins: sheetIns(s.name), kind: 'sheet' }));
    else if (prevCh === '!') { const sp = toks.filter(x => x.e <= w.s - 1).pop(); const k = sp ? wb.sheetIndex(sp.v.replace(/^"|"$/g, '')) : -1; if (k >= 0) pool = hd(k); }
    else if (['in', 'from', 'on'].includes(pf)) pool = wb.sheets.map(s => ({ v: s.name, ins: sheetIns(s.name), kind: 'sheet' }));
    else if (pf === 'to') pool = wb.sheets.map(s => ({ v: s.name, ins: sheetIns(s.name), kind: 'sheet' })).concat(hd(si, 0.2));
    else if (KW[pf] === 'color' || (words[i + 1] && /^(if|when|eger|olunca)$/.test(fold(words[i + 1].v)) && prev && KW[pf] === 'color')) pool = Object.keys(XC().COLORS || {}).map(v => ({ v, kind: 'color' }));
    else if ((words[i + 1] && fold(words[i + 1].v) === 'graph') || pf === 'type') pool = Object.keys(XC().GTYPES || {}).map(v => ({ v, kind: 'gtype' }));
    else {
      pool = hd(fromSheet >= 0 ? fromSheet : si);
      wb.sheets.forEach((s, k) => { if (k !== si && k !== fromSheet) pool = pool.concat(hd(k, 0.3, sheetIns(s.name) + '!')); });
      pool = pool.concat(vocab().kwPool.map(p => Object.assign({}, p, { extra: 0.25 }))).concat(defs.map(v => ({ v, ins: v + '()', kind: 'def', extra: 0.3 })));
    }
    const exact = pool.filter(p => p.kind === 'col' && p.why === 'sheetcol' && fold(p.v) === fold(w.v));
    for (const p of exact) add(w.s, w.e, p.ins, 0.4, `\`${w.v}\` bu sayfada yok; «${p.sheet}» sayfasında var.`, 'sheetcol');
    for (const p of near(w.v, pool, i === 0 && w.s === toks[0].s && fold(w.v).length <= 5 ? 1.1 : null).slice(0, 3)) {
      const why = p.kind === 'kw' ? `\`${w.v}\` bir komut sözcüğü değil; \`${p.ins || p.v}\` olmalı.` : p.kind === 'col' ? (p.why === 'sheetcol' ? `\`${w.v}\` bu sayfada yok; «${p.sheet}» sayfasında \`${p.v}\` var.` : `\`${w.v}\` adında sütun yok; en yakın sütun \`${p.v}\`.`)
        : p.kind === 'sheet' ? `«${w.v}» adında sayfa yok; en yakını «${p.v}».` : p.kind === 'def' ? `\`${w.v}\` adında fonksiyon (def) yok; en yakını \`${p.v}\`.` : p.kind === 'color' ? `\`${w.v}\` rengi yok; \`${p.v}\` olmalı.` : `\`${w.v}\` grafik türü değil; \`${p.v}\` olmalı.`;
      add(w.s, w.e, p.ins || p.v, p.d, why, p.kind);
    }
    // tablodaki bir değer: tırnaklanır (Durum == Aktif → "Aktif"); yazımı yakın değer de olur (Aktf → "Aktif")
    const fv = vals.get(fold(w.v)); const isCmp = /(==|!=|<>|>=|<=|=|>|<|\bis)\s*$/.test(t.slice(0, w.s));
    if (fv) add(w.s, w.e, '"' + w.v + '"', isCmp ? 0.3 : 0.7, `\`${w.v}\` bir değer (${fv.col} sütununda); metin değer tırnak içinde yazılır.`, 'quote');
    else if (isCmp) { const nv = near(w.v, [...vals.values()].map(x => ({ v: x.v, col: x.col })))[0]; if (nv) add(w.s, w.e, '"' + nv.v + '"', 0.5 + nv.d, `\`${w.v}\` tırnaksız yazılmış; ${nv.col} sütununda «${nv.v}» var.`, 'quote'); else add(w.s, w.e, '"' + w.v + '"', 1.2, `Metin değer tırnak içinde yazılır: "${w.v}".`, 'quote'); }
    if (words.length > 2) add(w.s, Math.min(t.length, w.e + (t[w.e] === ' ' ? 1 : 0)), '', 1.7, `\`${w.v}\` fazladan yazılmış görünüyor.`, 'drop');
  }
  // 3) yapı
  const qs = toks.find(x => x.k === 'str' && (x.v.length < 2 || x.v[x.v.length - 1] !== x.v[0]));
  if (qs) {
    const q = qs.v[0], rest = t.slice(qs.s + 1), m = /^[^\s"'),]*/.exec(rest);
    if (m[0]) add(qs.s + 1 + m[0].length, qs.s + 1 + m[0].length, q, 0.5, 'Tırnak açılmış ama kapanmamış.', 'quote');
    add(t.length, t.length, q, 0.8, 'Tırnak açılmış ama kapanmamış.', 'quote');
  }
  let dep = 0; for (const x of toks) if (x.k === 'op') { if (x.v === '(') dep++; else if (x.v === ')') dep--; }
  if (dep > 0) add(t.length, t.length, ')'.repeat(dep), 0.5, 'Açılan parantez kapanmamış.', 'paren');
  if (dep < 0) { const lp = toks.filter(x => x.v === ')').pop(); add(lp.s, lp.e, '', 0.7, 'Fazladan kapanan parantez var.', 'paren'); }
  for (const x of toks) {
    if (x.v === '=>') add(x.s, x.e, '>=', 0.3, '«Büyük ya da eşit» `>=` diye yazılır.', 'op');
    else if (x.v === '=<') add(x.s, x.e, '<=', 0.3, '«Küçük ya da eşit» `<=` diye yazılır.', 'op');
    else if (x.v === '!' && t[x.e] !== '=' && /\s/.test(t[x.e] || ' ')) add(x.s, x.e, '', 1, 'Fazladan `!` var.', 'op');
  }
  const last = toks[toks.length - 1];
  if (last && /^(and|or|ve|veya|,|&&|\|\|)$/i.test(last.v)) add(t.slice(0, last.s).trimEnd().length, t.length, '', 0.5, `Sondaki \`${last.v}\` yarım kalmış; ardından koşul gelmiyor.`, 'drop');
  if (/hedef .*bekleniyor|\bto\s*$/i.test(msg) || /\bto\s*$/i.test(t)) {
    const Tt = T(wb, si); if (Tt) { let c = Math.max(Tt.c1, 0) + 1; const dm = wb.dims(si); while (c < dm.cols + 2 && wb.value(si, Math.max(Tt.hr, 0), c) != null && wb.value(si, Math.max(Tt.hr, 0), c) !== '') c++; const L = X().colName(c); add(t.trimEnd().length, t.length, (/\s$/.test(t.trimEnd().slice(-1)) ? '' : ' ') + L, 0.9, `\`to\` sonrasında hedef yok; ilk boş sütun ${L} önerilir.`, 'target'); }
  }
  if (/\b(in|from)\s*$/i.test(t)) wb.sheets.forEach((s, k) => { if (k !== si) add(t.trimEnd().length, t.length, ' ' + sheetIns(s.name), 0.9 + k * 0.01, '`in` sonrasında sayfa adı yok.', 'target'); });
  if (/getirilecek sütunlar gerekli/.test(msg)) add(t.trimEnd().length, t.length, ' get all', 0.8, '`lookup` için getirilecek sütun yazılmamış (get …).', 'target');
  for (let i = 1; i < words.length; i++) if (fold(words[i].v) === fold(words[i - 1].v) && vocab().all.has(fold(words[i].v)) && /^\s+$/.test(t.slice(words[i - 1].e, words[i].s))) add(words[i - 1].e, words[i].e, '', 0.6, `\`${words[i].v}\` iki kez yazılmış.`, 'drop');
  const mt = /\s+to\s+("[^"]*"|\S+)(?=\s+\S)/i.exec(t);
  if (mt && !/\b(name|ad|live|canli|size|x|y|get|color|renk|then|sonra)\b|->/i.test(t.slice(mt.index + mt[0].length))) add(mt.index, t.length, t.slice(mt.index + mt[0].length) + mt[0], 1.2, '`to` (hedef) komutun sonunda yazılır.', 'order');
  const parts = t.split(/\s*->\s*|\s+(?:then|sonra)\s+/i);
  if (parts.length === 2 && parts[0].trim() && parts[1].trim() && /^2\. adım/.test(d.all || '')) add(0, t.length, parts[1].trim() + ' -> ' + parts[0].trim(), 1.5, 'Adımların sırası ters görünüyor.', 'order');
  return E;
}
const yieldNow = () => new Promise(r => setTimeout(r, 0));
async function search(t, d0, gen, diag, budget, stale) {
  const seen = new Set([t]); let front = [{ t, d: d0, edits: [], cost: 0 }]; const found = []; let runs = 0;
  for (let depth = 0; depth < 3 && front.length && found.length < 3; depth++) {
    const next = [];
    for (const nd of front) {
      const E = gen(nd.t, nd.d).sort((a, b) => a.cost - b.cost).slice(0, 6);
      for (const ed of E) {
        const t2 = nd.t.slice(0, ed.s) + ed.ins + nd.t.slice(ed.e);
        if (seen.has(t2) || !t2.trim()) continue; seen.add(t2);
        if (runs++ >= budget) break;
        if (stale) { await yieldNow(); if (stale()) return []; }
        const d2 = await diag(t2);
        const n2 = { t: t2, d: d2, edits: nd.edits.concat([ed]), cost: nd.cost + ed.cost };
        if (d2.ok) found.push(n2); else if (d2.all !== nd.d.all) next.push(n2);
      }
    }
    front = next.sort((a, b) => a.cost - b.cost).slice(0, 3);
  }
  found.sort((a, b) => a.cost - b.cost || a.edits.length - b.edits.length);
  return found.filter(n => n.cost <= found[0].cost + 0.9);
}
// konum: düzeltilmeyen hatada altı çizilecek sözcük
function locate(t, d, ctx, B) {
  for (const er of d.errs || []) if (er.s != null && er.e > er.s) return { span: [er.s, er.e], word: t.slice(er.s, er.e) };
  let defs = []; try { defs = Object.keys(XC().parseDefs(B.trim.code || '').defs); } catch (e) { }
  for (const m of String(d.all || '').matchAll(/`([^`\n]+)`|«([^»\n]+)»/g)) { const v = m[1] || m[2], p = spotsOf(t, v).find(w => !known(w.v, ctx, B, { defs })); if (p) return { span: [p.s, p.e], word: v }; }
  const w = scan(t).find(x => x.k === 'w' && !known(x.v, ctx, B, { defs })); return w ? { span: [w.s, w.e], word: w.v } : { span: null, word: '' };
}
function cmdPreview(res) {
  if (!res) return '';
  if (res.cancelled || res.needConfirm) return 'Çalışır (çalıştırınca bir şey sorulacak)';
  if (res.list) return (res.list.rows || []).length + ' satır listelenir';
  const m = (res.messages || []).filter(Boolean)[0]; return m ? (m.length > 90 ? m.slice(0, 88) + '…' : m) : 'Çalışır';
}
// --- komut niyet denetimi (komut çalıştı; tam kopyadaki sonuç) ---
const CMP_RE = /(`[^`]+`|[\p{L}_][\p{L}\p{N}_]*)\s*(==|!=|<>|>=|<=|=|>|<)\s*("([^"]*)"|'([^']*)'|-?\d+(?:[.,]\d+)?|[\p{L}_][\p{L}\p{N}_]*)/gu;
function stepCounts(res) { return (res.steps || []).map(s => ({ kind: s.kind, count: s.count, step: s.step || 0 })); }
// wb: niyet kitabı (5000+ satırda ilk 5000 satırlık kopya, _xfMid) · orig: o durumda asıl kitap ("hiç / hepsi" kesin konuşmadan önce tam veriyle doğrulanır)
async function intentCmd(t, ctx, B, res, wb, orig) {
  if (!res || !res.ok) return null;
  let P; try { P = XC().parse(t); } catch (e) { return null; }
  const st0 = stepCounts(res), si = ctx.si;
  const Tt = T(wb, si); if (!Tt) return null;
  let zero = res.list ? res.list.rows.length === 0 : st0.some(s => s.count === 0 && ['list', 'color', 'del', 'move', 'agg', 'copy'].includes(s.kind));
  const hasCond = P.steps.some(s => s.conds && s.conds.length);
  const out = [];
  { const r1 = await intentAndOr(t, P, ctx, wb, res); if (r1) return r1; }
  if (zero && hasCond && orig) { const rF = await tryRun(fullCopy(orig), t, ctx); zero = !!rF.ok && (rF.list ? rF.list.rows.length === 0 : stepCounts(rF).some(s => s.count === 0 && ['list', 'color', 'del', 'move', 'agg', 'copy'].includes(s.kind))); }
  if (zero && hasCond) {
    const counts = async t2 => { const r = await tryRun(fullCopy(wb), t2, ctx); if (!r.ok) return -1; return r.list ? r.list.rows.length : Math.max(0, ...stepCounts(r).map(s => s.count || 0)); };
    for (const m of t.matchAll(CMP_RE)) {
      const col = m[1].replace(/`/g, ''), c = XC().resolveColumn ? (XC().resolveColumn(wb, si, col) || null) : null; if (!c || c.index == null) continue;
      const vs = Tt.rows.slice(0, 5000).map(r => wb.value(si, r, c.index)).filter(v => v != null && v !== '');
      const nums = vs.filter(v => typeof v === 'number'), strs = vs.filter(v => typeof v === 'string');
      const lit = m[4] != null ? m[4] : m[5] != null ? m[5] : null, s0 = m.index + m[0].length - m[3].length;
      if (lit != null && strs.length) {
        const nv = near(lit, [...new Set(strs.map(String))].map(v => ({ v })), 2.2)[0];
        if (nv) { const t2 = t.slice(0, s0) + '"' + nv.v + '"' + t.slice(s0 + m[3].length); const n = await counts(t2); if (n > 0) out.push({ fixed: t2, why: `${c.header} sütununda «${lit}» yok; «${nv.v}» var (${n} satır tutar).`, edits: [{ s: s0, e: s0 + m[3].length }], cost: nv.d }); }
      }
      if (lit != null && /^-?\d+(?:[.,]\d+)?$/.test(lit.trim()) && nums.length > strs.length) {
        const t2 = t.slice(0, s0) + lit.trim() + t.slice(s0 + m[3].length); const n = await counts(t2);
        if (n > 0) out.push({ fixed: t2, why: `${c.header} sayı sütunu; «"${lit}"» metin olarak karşılaştırıldı. Tırnaksız ${lit} ile ${n} satır tutar.`, edits: [{ s: s0, e: s0 + m[3].length }], cost: 0.5 });
      }
      const after = t.slice(m.index + m[0].length, m.index + m[0].length + 2);
      if (lit == null && /^-?\d/.test(m[3]) && nums.length && !/^[./-]\d/.test(after) && nums.length >= vs.length * 0.8) {
        const k = +m[3].replace(',', '.'), op = m[2], hit = nums.filter(v => op === '>' ? v > k : op === '<' ? v < k : op === '>=' ? v >= k : op === '<=' ? v <= k : op === '!=' || op === '<>' ? v !== k : v === k).length;
        if (hit) continue;   // bu karşılaştırma tek başına satır tutuyor: suç başka koşulda (ve / and) — kesin konuşulmaz
        const mn = Math.min(...nums), mx = Math.max(...nums), f = v => X().formatValue(v, Number.isInteger(v) ? '#,##0' : '#,##0.##');
        return { level: 'warn', msg: `Koşul hiçbir satırı tutmuyor: ${c.header} en küçük ${f(mn)}, en büyük ${f(mx)}.`, span: [m.index, m.index + m[0].length], word: m[0], cands: [], unsure: true };
      }
    }
    if (out.length) return { level: 'warn', msg: 'Komut çalışıyor ama koşul hiçbir satırı tutmuyor.', span: [out[0].edits[0].s, out[0].edits[0].e], word: t.slice(out[0].edits[0].s, out[0].edits[0].e), cands: out.slice(0, 3).map(o => ({ fixed: o.fixed, why: o.why, preview: '' })), unsure: true };
    // somut açıklama yok (ör. koşul boş bir arama hücresine bakıyor): bu konuda yanlış alarm verilmez; öteki denetimler sürer
  }
  let del = st0.find(s => (s.kind === 'del' || s.kind === 'move') && s.count && s.count >= Tt.rows.length && Tt.rows.length > 1);
  if (del && hasCond && orig) { const rF = await tryRun(fullCopy(orig), t, ctx), TF = T(orig, si); if (!(rF.ok && TF && stepCounts(rF).some(s => (s.kind === 'del' || s.kind === 'move') && s.count >= TF.rows.length))) del = null; }
  if (del && hasCond) return { level: 'warn', msg: `Koşul bütün satırları (${orig ? T(orig, si).rows.length : Tt.rows.length}) tutuyor: hepsi ${del.kind === 'del' ? 'silinecek' : 'taşınacak'}.`, span: null, word: '', cands: [], unsure: true };
  for (const st of P.steps) if (st.top && st.top.col) {
    const c = XC().resolveColumn(wb, si, st.top.col); if (!c) continue;
    const vs = Tt.rows.slice(0, 2000).map(r => wb.value(si, r, c.index)).filter(v => v != null && v !== '');
    if (vs.length && vs.filter(v => typeof v === 'number').length < vs.length / 2) {
      const numCols = heads(wb, si).filter(h => { const v = Tt.rows.slice(0, 50).map(r => wb.value(si, r, h.index)).filter(v => v != null && v !== ''); return v.length && v.every(x => typeof x === 'number'); });
      const cands = [];
      for (const h of numCols.slice(-2).reverse()) { const sp = spotsOf(t, st.top.col).pop(); if (!sp) break; const t2 = t.slice(0, sp.s) + identOf(h.header) + t.slice(sp.e); const r = await tryRun(fullCopy(wb), t2, ctx); if (r.ok) cands.push({ fixed: t2, why: `\`${st.top.dir}\` sayıya göre sıralar; ${h.header} sayı sütunu.`, preview: cmdPreview(r) }); }
      const sp = spotsOf(t, st.top.col).pop();
      return { level: 'warn', msg: `\`${st.top.dir} ${st.top.n} ${st.top.col}\`: ${st.top.col} sayı sütunu değil; sıralama anlamsız olabilir.`, span: sp ? [sp.s, sp.e] : null, word: st.top.col, cands, unsure: true };
    }
  }
  return intentAggCol(t, P, ctx, wb).then(r => r || intentLookupKey(t, P, ctx, wb, res)).then(r => r || intentRuleHead(t, P, ctx, wb, res));
}
// ---- niyet sınıfları (komut) ----
const cntOf = r => !r || !r.ok ? -1 : r.list ? r.list.rows.length : Math.max(0, ...stepCounts(r).map(s => s.count || 0));
const colVals = (wb, si, Tt, c, n) => Tt.rows.slice(0, n || FULL_MAX).map(r => wb.value(si, r, c)).filter(v => v != null && v !== '');
const isDateCol = (wb, si, Tt, c) => { const nf = Tt.rows.length && wb.numFmt ? wb.numFmt(si, Tt.rows[0], c) : null; return !!nf && /[dy]/i.test(nf) && !/[#0]/.test(nf); };
const numText = v => typeof v === 'string' && (X().parseNumLoose(v) != null || !!(X().parseDateLoose && X().parseDateLoose(v)));
// adım öğesinin metindeki yeri (konumlar adım başına göre de gelebilir)
function posOf(t, st, it) {
  if (!it || it.v == null) return null; const o = st.s || 0;
  if (it.s != null && t.slice(it.s, it.e) === it.v) return [it.s, it.e];
  if (it.s != null && t.slice(o + it.s, o + it.e) === it.v) return [o + it.s, o + it.e];
  const p = spotsOf(t, it.v).find(x => x.s >= o); return p ? [p.s, p.e] : null;
}
// 1) koşulda `and` / `or` karışık ve parantezsiz: `and` önce işlenir (A or B and C = A or (B and C)); çoğu kişi soldan sağa okur
function regroup(src) {
  const toks = scan(src); let dep = 0; const cn = [];
  for (const x of toks) {
    if (x.k === 'op') { if (x.v === '(') dep++; else if (x.v === ')') dep--; continue; }
    if (dep || x.k !== 'w') continue;
    const k = /^(and|ve|AND|VE)$/.test(x.v) ? 'and' : /^(or|veya|OR|VEYA)$/.test(x.v) ? 'or' : null; if (k) cn.push({ s: x.s, e: x.e, k, v: x.v });
  }
  if (!cn.some(c => c.k === 'and') || !cn.some(c => c.k === 'or')) return null;
  const terms = []; let p = 0; for (const c of cn) { terms.push(src.slice(p, c.s).trim()); p = c.e; } terms.push(src.slice(p).trim());
  if (terms.some(x => !x)) return null;
  const build = grp => { let o = '', i = 0; while (i < terms.length) { let j = i; while (j < cn.length && cn[j].k === grp) j++; const run = terms.slice(i, j + 1).map((x, q) => q ? cn[i + q - 1].v + ' ' + x : x).join(' '); o += (o ? ' ' + cn[i - 1].v + ' ' : '') + (j > i ? '(' + run + ')' : run); i = j + 1; } return o; };
  return { cur: build('and'), alt: build('or'), andW: cn.find(c => c.k === 'and').v, orW: cn.find(c => c.k === 'or').v };
}
async function intentAndOr(t, P, ctx, wb, res) {
  for (const st of P.steps) for (const c of st.conds || []) {
    const src = c.src, at = src ? t.indexOf(src) : -1; if (at < 0) continue;
    const g = regroup(src); if (!g) continue;
    const put = s => t.slice(0, at) + s + t.slice(at + src.length), n0 = cntOf(res);
    const r2 = await tryRun(fullCopy(wb), put(g.alt), ctx), n2 = cntOf(r2); if (n2 < 0 || n2 === n0) continue;
    const cands = [{ fixed: put(g.alt), why: `Soldan sağa okunuşu: önce \`${g.orW}\`, sonra \`${g.andW}\` (${n2} satır tutar).`, preview: cmdPreview(r2) }];
    const r3 = await tryRun(fullCopy(wb), put(g.cur), ctx); if (runOk(r3)) cands.push({ fixed: put(g.cur), why: 'Şimdiki anlamı parantezle açıkça yazılır (sonuç aynı).', preview: cmdPreview(r3) });
    return { level: 'warn', msg: `\`${g.andW}\`, \`${g.orW}\`'dan önce işlenir: koşul «${g.cur}» diye okunuyor (${n0} satır).`, span: [at, at + src.length], word: src, cands, unsure: true };
  }
  return null;
}
// 9) `sum X if …` / `avg X`: X metin (ya da tarih) sütunu → sonuç 0 / anlamsız; sayı sütunları önerilir · 6) X'te metin olarak saklanmış sayı → toplam onları atlar
async function intentAggCol(t, P, ctx, wb) {
  const si = ctx.si, Tt = T(wb, si); if (!Tt || !Tt.rows.length) return null;
  for (const st of P.steps) for (const ag of st.agg || []) for (const it of ag.items || []) {
    if (it.kind !== 'col' || !['sum', 'avg', 'min', 'max'].includes(ag.kind)) continue;
    const c = XC().resolveColumn(wb, si, it.v); if (!c || c.index == null) continue;
    const vs = colVals(wb, si, Tt, c.index); if (!vs.length) continue;
    const nums = vs.filter(v => typeof v === 'number').length, tn = vs.filter(numText), date = nums && isDateCol(wb, si, Tt, c.index);
    const sp = posOf(t, st, it);
    if (tn.length && nums + tn.length >= vs.length * 0.8) {   // sayı sütunu ama bazı hücreler metin olarak saklanmış
      const ex = [...new Set(tn.map(String))].slice(0, 2).map(v => '«' + v + '»').join(', ');
      return { level: 'warn', msg: `${c.header} sütununda ${tn.length} hücre metin olarak saklanmış sayı (${ex}); \`${ag.word}\` bunları atlıyor. Hücreleri sayı olarak yeniden yazın.`, span: sp, word: it.v, cands: [], unsure: true };
    }
    if (!['sum', 'avg'].includes(ag.kind) || (!date && nums >= vs.length / 2)) continue;
    const numCols = heads(wb, si).filter(h => h.index !== c.index && !isDateCol(wb, si, Tt, h.index) && (v => v.length && v.every(x => typeof x === 'number'))(colVals(wb, si, Tt, h.index, 50)));
    const cands = [];
    if (sp) for (const h of numCols.slice(-2).reverse()) { const t2 = t.slice(0, sp[0]) + identOf(h.header) + t.slice(sp[1]); const r = await tryRun(fullCopy(wb), t2, ctx); if (r.ok) cands.push({ fixed: t2, why: `${h.header} sayı sütunu; \`${ag.word}\` sayıları ${ag.kind === 'sum' ? 'toplar' : 'ortalar'}.`, preview: cmdPreview(r) }); }
    return { level: 'warn', msg: date ? `\`${ag.word} ${it.v}\`: ${c.header} tarih sütunu; tarihleri ${ag.kind === 'sum' ? 'toplamak' : 'ortalamak'} anlamsız.` : `\`${ag.word} ${it.v}\`: ${c.header} sayı sütunu değil (metin); sonuç 0 olur.`, span: sp, word: it.v, cands, unsure: true };
  }
  return null;
}
// 8) sütun boyu `lookup X in Sayfa2 get …`: X'in değerlerinin çoğu kaynakta yok → anahtar sütunu yanlış; değerleri kaynakta bulunan sütun önerilir
async function intentLookupKey(t, P, ctx, wb, res) {
  const si = ctx.si, rs = (res.steps || []).find(s => s.kind === 'lookup' && s.mode === 'column');
  if (!rs || !rs.miss || rs.miss < rs.count * 0.5) return null;
  for (const st of P.steps) for (const L of st.extras || []) {
    if (L.kind !== 'lookup' || !L.col || L.cell) continue;
    const S = L.sheet != null ? wb.sheetIndex(String(L.sheet).trim()) : si, Tt = T(wb, si), Ts = S >= 0 ? T(wb, S) : null; if (!Tt || !Ts) continue;
    const src = new Set(); for (const r of Ts.rows.slice(0, FULL_MAX)) for (const h of Ts.cols) { const v = wb.value(S, r, h.index); if (v != null && v !== '') src.add(typeof v === 'string' ? fold(v.trim()) : v); }
    const cur = XC().resolveColumn(wb, si, L.col.v), sp = posOf(t, st, L.col); if (!sp) continue;
    let score = heads(wb, si).filter(h => !cur || h.index !== cur.index).map(h => { const vs = colVals(wb, si, Tt, h.index, 200); return { h, txt: vs.filter(v => typeof v === 'string').length >= vs.length / 2, n: vs.length ? vs.filter(v => src.has(typeof v === 'string' ? fold(v.trim()) : v)).length / vs.length : 0 }; }).filter(x => x.n >= 0.5).sort((a, b) => b.n - a.n);
    if (score.some(x => x.txt)) score = score.filter(x => x.txt);   // metin anahtar (ad / kod) varken sayı sütunu (fiyat) önerilmez
    const cands = [];
    for (const x of score.slice(0, 2)) {
      const t2 = t.slice(0, sp[0]) + identOf(x.h.header) + t.slice(sp[1]), r = await tryRun(fullCopy(wb), t2, ctx), s2 = r.ok ? (r.steps || []).find(s => s.kind === 'lookup') : null;
      if (s2 && (s2.miss || 0) < rs.miss) cands.push({ fixed: t2, why: `${x.h.header} değerleri kaynakta var (${s2.count - (s2.miss || 0)}/${s2.count} satır bulunur).`, preview: cmdPreview(r) });
    }
    return { level: 'warn', msg: `${L.col.v} değerlerinin ${rs.miss}/${rs.count} tanesi «${wb.sheets[S].name}» tablosunda yok: arama (anahtar) sütunu yanlış olabilir.`, span: sp, word: L.col.v, cands, unsure: true };
  }
  return null;
}
// 10) `rule I1:I15 …`: aralık başlık satırından başlıyor ve başlık hücresi de koşula uyuyor → başlık boyanıyor; veri satırından başlayan aralık önerilir
async function intentRuleHead(t, P, ctx, wb, res) {
  const si = ctx.si, Tt = T(wb, si); if (!Tt || Tt.hr < 0) return null;
  const painted = r => { const m = /şu an (\d+) hücre/.exec((r.messages || []).join('\n')); return m ? +m[1] : null; };
  const n0 = painted(res); if (n0 == null) return null;
  for (const rs of res.steps || []) if (rs.kind === 'rule' && rs.range) for (const part of String(rs.range).split(/,\s*/)) {
    const m = /^(\$?[A-Z]{1,3})\$?(\d+)(:\$?([A-Z]{1,3})\$?(\d+))$/.exec(part); if (!m || +m[2] - 1 !== Tt.hr || +m[5] - 1 <= Tt.hr) continue;
    const at = t.toUpperCase().indexOf(part.toUpperCase()); if (at < 0) continue;
    const t2 = t.slice(0, at) + m[1] + (Tt.hr + 2) + m[3] + t.slice(at + part.length);
    const r2 = await tryRun(fullCopy(wb), t2, ctx), n2 = r2.ok ? painted(r2) : null; if (n2 == null || n2 >= n0) continue;
    const hd = heads(wb, si).find(h => h.index === X().colIndex(m[1].replace('$', '')));
    return { level: 'warn', msg: `Kural başlık satırını da boyuyor (${hd ? '«' + hd.header + '» başlığı' : 'başlık hücresi'} koşula uyuyor).`, span: [at, at + part.length], word: t.slice(at, at + part.length), cands: [{ fixed: t2, why: `Aralık veri satırından (${Tt.hr + 2}. satır) başlar; başlık boyanmaz.`, preview: cmdPreview(r2) }], unsure: true };
  }
  return null;
}

// ================= formül =================
const AGG = new Set(['SUM', 'AVERAGE', 'COUNT', 'COUNTA', 'MIN', 'MAX', 'MEDIAN', 'PRODUCT', 'SUMIF', 'COUNTIF', 'AVERAGEIF', 'SUMIFS', 'COUNTIFS', 'AVERAGEIFS', 'SUMPRODUCT', 'STDEV', 'COUNTBLANK', 'MAXIFS', 'MINIFS']);
function fscan(t) {
  const out = []; const re = /"(?:[^"]|"")*"?|(?:'[^']+'|[\p{L}_][\p{L}\p{N}_]*)!\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?|\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?(?![\p{L}\p{N}_])|[\p{L}_][\p{L}\p{N}_.]*|\d+(?:[.,]\d+)?|<>|<=|>=|==|=>|=<|!=|&&|\|\||\S/gu; let m;
  while ((m = re.exec(t))) {
    const v = m[0], ch = v[0], s = m.index, e = s + v.length;
    let k = ch === '"' ? 'str' : /!/.test(v) && v.length > 2 || /^\$?[A-Z]{1,3}\$?\d/.test(v) ? 'ref' : /[\p{L}_]/u.test(ch) ? 'name' : /\d/.test(ch) ? 'num' : 'op';
    if (k === 'name' && /^\s*\(/.test(t.slice(e))) k = 'fn';
    out.push({ v, s, e, k });
  }
  return out;
}
function fnPool() {
  if (fnPool.c) return fnPool.c; const FN = X().FN || {}, out = [];
  for (const en of Object.keys(FN)) { out.push({ v: en, en, lang: 'en' }); if (FN[en].tr && FN[en].tr !== en) out.push({ v: FN[en].tr, en, lang: 'tr' }); }
  return (fnPool.c = out);
}
const knownFn = n => !!(X().lookupFn(n) || (X().lookupXl && X().lookupXl(n)));
const fBody = t => { const m = /^(=[\s\S]*?)(\s+to\s+[\s\S]*)?$/i.exec(t); return m && m[2] && !/"[^"]*$/.test(m[1]) ? { f: m[1], rest: m[2] } : { f: t, rest: '' }; };
function fCell(ctx, B) {
  if (ctx.cell && ctx.cell.r != null) return ctx.cell;
  const Tt = T(B.trim, ctx.si); return Tt && Tt.rows.length ? { r: Tt.rows[0], c: Tt.c1 + 1 } : { r: 1, c: 10 };
}
function evalF(wb, si, f, cell) {
  try { const v = X().evaluate(X().parse(X().toStore(f.replace(/^=/, ''))), { model: wb, si, r: cell.r, c: cell.c }); const x = X().isRng(v) ? v.get(0, 0) : v; return { ok: !X().isErr(x), v: x, code: X().isErr(x) ? x.code : null }; }
  catch (e) { return { ok: false, parse: true, msg: String(e && e.message || e) }; }
}
const ERRTR = { '#NAME?': 'tanınmayan ad (#AD?)', '#VALUE!': 'değer hatası (#DEĞER!)', '#REF!': 'geçersiz başvuru (#BAŞV!)', '#N/A': 'bulunamadı (#YOK)', '#DIV/0!': 'sıfıra bölme (#SAYI/0!)', '#NUM!': 'sayı hatası (#SAYI!)', '#NULL!': '#BOŞ!' };
function diagF(t, ctx, B) {
  const { f, rest } = fBody(t), cell = fCell(ctx, B);
  const r = evalF(B.trim, ctx.si, f, cell);
  const unk = fscan(f).filter(x => (x.k === 'fn' && !knownFn(x.v)) || (x.k === 'name' && !/^(TRUE|FALSE|DOĞRU|YANLIŞ)$/i.test(x.v) && !/^\s*!/.test(f.slice(x.e)))).map(x => x.v).join(',');
  if (!r.ok) return { ok: false, msg: r.parse ? r.msg : 'Formül hata veriyor: ' + (ERRTR[r.code] || r.code), all: (r.parse ? r.msg : r.code) + '|' + unk, code: r.code, errs: [] };
  if (rest) { let p = null; try { p = XC().formulaTo(t, B.trim, ctx.si); } catch (e) { p = { ok: false, error: e.message }; } if (p && !p.ok) return { ok: false, msg: p.error, all: p.error, errs: [] }; }
  return { ok: true, v: r.v };
}
function argsOf(t, open) {   // open: '(' konumu → [{s,e}] argüman aralıkları (tırnak / iç parantez dışı ayraçla)
  const out = []; let dep = 0, q = false, st = open + 1;
  for (let i = open + 1; i < t.length; i++) { const ch = t[i]; if (ch === '"') q = !q; if (q) continue; if (ch === '(') dep++; else if (ch === ')') { if (!dep) { out.push({ s: st, e: i }); return { args: out, close: i }; } dep--; } else if ((ch === ';' || ch === ',') && !dep && !(ch === ',' && /\d/.test(t[i - 1] || '') && /\d/.test(t[i + 1] || '') && /;/.test(t))) { out.push({ s: st, e: i }); st = i + 1; } }
  out.push({ s: st, e: t.length }); return { args: out, close: -1 };
}
function enclosingFn(t, pos) { let dep = 0; for (let i = pos - 1; i >= 0; i--) { const ch = t[i]; if (ch === ')') dep++; else if (ch === '(') { if (!dep) { const m = /([\p{L}_][\p{L}\p{N}_.]*)\s*$/u.exec(t.slice(0, i)); return m ? (X().lookupFn(m[1]) || m[1].toUpperCase()) : null; } dep--; } } return null; }
function sepOf(t) { return /;/.test(t) ? ';' : ','; }
function genF(t, d, ctx, B) {
  const E = [], wb = B.trim, si = ctx.si, cell = fCell(ctx, B), toks = fscan(t), Tt = T(wb, si);
  const add = (s, e, ins, cost, why, kind) => { if (t.slice(s, e) === ins || E.some(x => x.s === s && x.e === e && x.ins === ins)) return; E.push({ s, e, ins, cost, why, kind: kind || 'fix' }); };
  const hs = heads(wb, si), vals = valuesOf(B, si);
  const dataRng = c => Tt && Tt.rows.length ? X().colName(c) + (Tt.rows[0] + 1) + ':' + X().colName(c) + (Tt.rows[Tt.rows.length - 1] + 1) : null;
  const rowOf = () => Tt && Tt.rows.includes(cell.r) ? cell.r : Tt && Tt.rows.length ? Tt.rows[0] : 1;
  for (const x of toks) {
    if (x.k === 'fn' && !knownFn(x.v)) {
      const lang = /[^\x00-\x7f]/.test(x.v) ? 'tr' : null;
      for (const p of near(x.v, fnPool()).filter((p, i, a) => a.findIndex(q => q.en === p.en) === i).slice(0, 3)) {
        const FN = X().FN[p.en] || {}, nm = p.lang === 'tr' || lang === 'tr' ? (FN.tr || p.en) : p.en;
        add(x.s, x.e, nm, p.d, `\`${x.v}\` adında fonksiyon yok; \`${nm}\`${nm !== p.en ? ' (' + p.en + ')' : FN.tr && FN.tr !== nm ? ' (' + FN.tr + ')' : ''} olmalı.`, 'fn');
      }
    }
    if (x.k === 'name' && !/^(TRUE|FALSE|DOĞRU|YANLIŞ)$/i.test(x.v) && !/^\s*!/.test(t.slice(x.e))) {
      const enc = enclosingFn(t, x.s), inAgg = enc && AGG.has(enc), hit = hs.find(c => fold(String(c.header).replace(/\s+/g, '_')) === fold(x.v));
      const asRef = c => inAgg ? dataRng(c.index) : X().colName(c.index) + (rowOf() + 1);
      if (hit && asRef(hit)) add(x.s, x.e, asRef(hit), 0.5, `\`${x.v}\` sütun başlığı; formülde hücre adresi yazılır (${asRef(hit)}).`, 'ref');
      const fv = vals.get(fold(x.v));
      if (fv) add(x.s, x.e, '"' + fv.v + '"', 0.5, `\`${x.v}\` bir değer (${fv.col} sütununda); formülde metin tırnak içinde yazılır.`, 'quote');
      if (!hit) for (const p of near(x.v, hs.map(c => ({ v: String(c.header).replace(/\s+/g, '_'), c }))).slice(0, 2)) if (asRef(p.c)) add(x.s, x.e, asRef(p.c), p.d + 0.5, `\`${x.v}\` tanınmıyor; ${p.v} sütunu mu (${asRef(p.c)})?`, 'ref');
      if (!hit && !fv) add(x.s, x.e, '"' + x.v + '"', 1.4, `\`${x.v}\` tanınmıyor; metinse tırnak içinde yazılır.`, 'quote');
    }
    if (x.k === 'op') {
      const OPS = { '==': ['=', 'Formülde eşitlik tek `=` ile yazılır.'], '!=': ['<>', 'Formülde «eşit değil» `<>` diye yazılır.'], '=>': ['>=', '«Büyük ya da eşit» `>=` diye yazılır.'], '=<': ['<=', '«Küçük ya da eşit» `<=` diye yazılır.'] };
      if (OPS[x.v] && x.s > 0) add(x.s, x.e, OPS[x.v][0], 0.3, OPS[x.v][1], 'op');
    }
  }
  // yarım aralık: A1: → A1:A15 (sütunun son veri satırı)
  for (const m of t.matchAll(/(\$?([A-Z]{1,3})\$?(\d+)):(?=\s*[;,)]|\s*$)/g)) {
    const c = X().colIndex(m[2]), e = m.index + m[0].length;
    if (Tt && Tt.rows.length) add(e, e, X().colName(c) + (Tt.rows[Tt.rows.length - 1] + 1), 0.6, `\`${m[0]}\` aralığı yarım kalmış; sütunun son satırına kadar tamamlanır.`, 'range');
    add(e - 1, e, '', 1, `\`${m[0]}\` aralığı yarım kalmış.`, 'range');
  }
  // tırnak
  const qs = toks.find(x => x.k === 'str' && (x.v.length < 2 || x.v[x.v.length - 1] !== '"'));
  if (qs) for (const x of toks) if (x.k === 'str' && x !== qs && x.s < qs.s) { const sp = /[;,]/.exec(x.v.slice(1)); if (sp) add(x.s + 1 + sp.index, x.s + 1 + sp.index, '"', 0.45, 'Metin tırnağı kapanmamış (ayraçtan önce `"` eksik).', 'quote'); }
  if (qs) {
    const inner = t.slice(qs.s + 1), sp = /[;,]/.exec(inner);
    if (sp) add(qs.s + 1 + sp.index, qs.s + 1 + sp.index, '"', 0.5, 'Metin tırnağı kapanmamış.', 'quote');
    const tail = /\)*\s*$/.exec(t); add(tail.index, tail.index, '"', 0.7, 'Metin tırnağı kapanmamış.', 'quote');
  }
  let dep = 0; for (const x of toks) if (x.k === 'op') { if (x.v === '(') dep++; else if (x.v === ')') dep--; }
  if (dep > 0) add(t.length, t.length, ')'.repeat(dep), 0.4, 'Açılan parantez kapanmamış.', 'paren');
  if (dep < 0) { const lp = toks.filter(x => x.v === ')').pop(); add(lp.s, lp.e, '', 0.6, 'Fazladan kapanan parantez var.', 'paren'); }
  // ayraç karışıklığı (, ↔ ;)
  if (/[;,]/.test(t)) {
    const swap = (a, b) => { let q = false, o = ''; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (ch === '"') q = !q; o += !q && ch === a && !(a === ',' && /\d/.test(t[i - 1] || '') && /\d/.test(t[i + 1] || '')) ? b : ch; } return o; };
    const hasC = toks.some(x => x.v === ','), hasS = toks.some(x => x.v === ';');
    if (hasC && hasS) { add(0, t.length, swap(',', ';'), 0.8, 'Ayraçlar karışmış (`,` ve `;`); hepsi `;` olmalı.', 'sep'); add(0, t.length, swap(';', ','), 0.9, 'Ayraçlar karışmış (`,` ve `;`); hepsi `,` olmalı.', 'sep'); }
    else if (d.code === '#VALUE!' || d.code === '#N/A' || /Ayraç|Fazla/.test(d.msg || '')) add(0, t.length, hasC ? swap(',', ';') : swap(';', ','), 1.1, 'Ayraç yanlış görünüyor.', 'sep');
  }
  // DÜŞEYARA sütun numarası aralık dışında
  for (const x of toks) if (x.k === 'fn' && /^(VLOOKUP|HLOOKUP)$/.test(X().lookupFn(x.v) || '')) {
    const op = t.indexOf('(', x.e); const A = argsOf(t, op).args; if (A.length < 3) continue;
    const rg = /(\$?[A-Z]{1,3})\$?(\d+):(\$?[A-Z]{1,3})\$?(\d+)/.exec(t.slice(A[1].s, A[1].e)), n = +t.slice(A[2].s, A[2].e).trim();
    if (rg && n > 0) { const hor = X().lookupFn(x.v) === 'HLOOKUP', w = hor ? +rg[4] - +rg[2] + 1 : X().colIndex(rg[3].replace('$', '')) - X().colIndex(rg[1].replace('$', '')) + 1; if (n > w) add(A[2].s, A[2].e, String(w), 0.7, `${x.v}: ${hor ? 'satır' : 'sütun'} numarası (${n}) aralığın genişliğinden (${w}) büyük.`, 'arg'); }
  }
  const tl = /([+\-*/&^;,])\s*(\)*)\s*$/.exec(t); if (tl && tl.index > 1) add(tl.index, tl.index + 1, '', 0.8, `Sondaki \`${tl[1]}\` yarım kalmış.`, 'drop');
  // niyet sınıfları (hata veren biçimleri): and/or → VE/YADA · aralık boyları farklı · DÜŞEYARA yanlış anahtar sütunu
  { const a2 = andOrF(t); if (a2) { const mm = /(^|[^\p{L}])(and|or|ve|veya)(?=[^\p{L}]|$)|&&|\|\|/iu.exec(t.replace(/"[^"]*"/g, m => ' '.repeat(m.length))), w = mm ? mm[2] || mm[0] : 'and', tr = trLang(a2); add(0, t.length, a2, 0.3, `Formülde \`${w}\` yazılmaz; ${FNM('AND', tr)}(…) / ${FNM('OR', tr)}(…) kullanılır.`, 'fn'); } }
  { const sz = sizeFix(t); if (sz) add(0, t.length, sz.f2, 0.5, sz.why, 'range'); }
  vlookKey(t, d, ctx, B, add);
  return E;
}
function fPreview(B, ctx, t) { const { f } = fBody(t), r = evalF(B.trim, ctx.si, f, fCell(ctx, B)); return r.ok ? '→ ' + fmtV(r.v) : ''; }
const fmtV = v => { if (v == null || v === '') return '(boş)'; if (typeof v === 'boolean') return v ? 'DOĞRU' : 'YANLIŞ'; if (typeof v === 'number') return X().formatValue(v, Number.isInteger(v) ? '#,##0' : '#,##0.##'); return String(v).length > 40 ? String(v).slice(0, 39) + '…' : String(v); };
const same = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9);
// --- formül niyet denetimi (formül çalışıyor; aynı hücrede iki sonuç karşılaştırılır) ---
function intentF(t, ctx, B, wb) {
  const { f, rest } = fBody(t), toks = fscan(f), cell = fCell(ctx, B), si = ctx.si, Tt = T(wb, si), out = [];
  const ev = s => evalF(wb, si, s, cell);
  const cur = ev(f); if (!cur.ok) return null;
  const tryC = (f2, why, span, cost, force) => { if (f2 === f) return; const r = ev(f2); if (!r.ok || (!force && same(r.v, cur.v))) return; out.push({ fixed: f2 + rest, why, span, cost, preview: '→ ' + fmtV(r.v), now: fmtV(cur.v) }); };
  const sep = sepOf(f);
  for (const x of toks) if (x.k === 'fn') {
    const en = X().lookupFn(x.v) || '', op = f.indexOf('(', x.e), AA = argsOf(f, op), A = AA.args;
    if (en === 'VLOOKUP' && A.length === 3 && AA.close > 0) tryC(f.slice(0, AA.close) + sep + '0' + f.slice(AA.close), `${x.v}'da son bağımsız değişken (tam eşleşme) yok; liste sıralı değilse yanlış satır gelir.`, [x.s, AA.close + 1], 0.4);
    if (AGG.has(en) && Tt && Tt.rows.length) for (const a of A) {
      const m = /^\s*(\$?)([A-Z]{1,3})(\$?)(\d+):(\$?)([A-Z]{1,3})(\$?)(\d+)\s*$/.exec(f.slice(a.s, a.e)); if (!m || m[2] !== m[6]) continue;
      const c = X().colIndex(m[2]); if (c < Tt.c0 || c > Tt.c1) continue;
      const r1 = +m[4] - 1, r2 = +m[8] - 1, f0 = Tt.rows[0], fl = Tt.rows[Tt.rows.length - 1];
      let n1 = r1, n2 = r2; const why = []; let self = false;
      if (ctx.cell && ctx.cell.c === c && ctx.cell.r >= r1 && ctx.cell.r <= r2) { n2 = Math.min(r2, ctx.cell.r - 1); self = true; why.push('aralık formülün kendi hücresini içeriyor (döngü)'); }
      else if (r2 < fl && r2 >= fl - 2 && r1 <= f0) { n2 = fl; why.push(`aralık son ${fl - r2} satırı kaçırıyor (veri ${fl + 1}. satıra kadar)`); }
      if (r1 === Tt.hr && Tt.hr >= 0) { n1 = f0; why.push('aralık başlık satırını içeriyor'); }
      if (n1 === r1 && n2 === r2) continue;
      const rg = m[1] + m[2] + m[3] + (n1 + 1) + ':' + m[5] + m[6] + m[7] + (n2 + 1);
      tryC(f.slice(0, a.s) + f.slice(a.s, a.e).replace(m[0].trim(), rg) + f.slice(a.e), why.join('; ') + '.', [a.s, a.e], 0.5, self);
    }
  }
  for (const m of f.matchAll(/((?:[\p{L}_][\p{L}\p{N}_]*!)?\$?[A-Z]{1,3}\$?\d+\s*)(<>|>=|<=|=|>|<)\s*"(-?\d+(?:[.,]\d+)?)"/gu)) {
    const s = m.index + m[1].length + m[2].length, e = m.index + m[0].length;
    tryC(f.slice(0, s) + f.slice(s, e).replace(/"/g, '') + f.slice(e), `Sayı tırnak içinde yazılınca metin olarak karşılaştırılır; «"${m[3]}"» yerine ${m[3]}.`, [s, e], 0.4);
  }
  // sütuna uygulama (`=… to F`): tablo dışındaki tek hücre (oran / katsayı) aşağı kayınca boşa düşer → $K$1
  if (rest && Tt) {
    let p0 = null; try { p0 = XC().formulaTo(t, wb, si); } catch (e) { p0 = null; }
    if (p0 && p0.ok) for (const x of toks) if (x.k === 'ref' && /^[A-Z]{1,3}\d+$/.test(x.v)) {
      const a = X().parseAddr(x.v); if (!a || (a.c >= Tt.c0 && a.c <= Tt.c1 && Tt.rows.includes(a.r))) continue;
      const f2 = f.slice(0, x.s) + '$' + X().colName(a.c) + '$' + (a.r + 1) + f.slice(x.e); let p2 = null; try { p2 = XC().formulaTo(f2 + rest, wb, si); } catch (e) { p2 = null; }
      if (!p2 || !p2.ok) continue;
      const bad = p => p.cells.slice(0, 60).filter(q => { const r = evalF(wb, si, '=' + X().toDisplay(q.f), { r: q.r, c: p.col }); return !r.ok || r.v === 0 || r.v == null || r.v === ''; }).length;
      const b0 = bad(p0), b2 = bad(p2);
      if (b0 > b2) out.push({ fixed: f2 + rest, why: `${x.v} tablonun dışında tek hücre; aşağı doldurunca ${X().colName(a.c)}${a.r + 2}, ${X().colName(a.c)}${a.r + 3}… olur. Sabit kalması için $${X().colName(a.c)}$${a.r + 1}.`, span: [x.s, x.e], cost: 0.4, preview: `${b0} boş / hatalı satır → ${b2}` });
    }
  }
  const solo = intentF2(f, rest, toks, ctx, wb, si, Tt, cur, ev, out);
  if (out.length) { out.sort((a, b) => a.cost - b.cost); return { level: 'warn', msg: (out[0].tip ? 'Aynı sonuç, daha kolay yazılır: ' : 'Formül çalışıyor ama sonuç şüpheli: ') + out[0].why, span: out[0].span, word: f.slice(out[0].span[0], out[0].span[1]), cands: out.slice(0, 3), unsure: true, tip: !!out[0].tip, now: cur.ok ? fmtV(cur.v) : '' }; }
  if (solo) return solo;
  // toplam / ortalama metin sütununda → 0
  for (const x of toks) if (x.k === 'fn' && /^(SUM|AVERAGE)$/.test(X().lookupFn(x.v) || '') && (cur.v === 0 || cur.code === '#DIV/0!')) {
    const m = /\(\s*\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)\s*\)/.exec(f.slice(x.e)); if (!m) continue;
    const c = X().colIndex(m[1]); let s = 0, n = 0; for (let r = +m[2] - 1; r < +m[4] && r < +m[2] + 400; r++) { const v = wb.value(si, r, c); if (v == null || v === '') continue; n++; if (typeof v === 'string') s++; }
    if (n && s >= n - 1) return { level: 'warn', msg: `Sonuç 0: ${m[1]} sütunundaki değerler metin (${x.v} metni toplamaz). Saymak için ${X().FN.COUNTA ? X().FN.COUNTA.tr : 'BAĞ_DEĞ_DOLU_SAY'} kullanın.`, span: [x.s, x.e], word: x.v, cands: [], unsure: true };
  }
  return null;
}

// ---- niyet sınıfları (formül) ----
const RNG_RE = /^\s*((?:'[^']+'|[\p{L}_][\p{L}\p{N}_]*)!)?(\$?)([A-Z]{1,3})(\$?)(\d+):(\$?)([A-Z]{1,3})(\$?)(\d+)\s*$/u;
function rngOf(s) { const m = RNG_RE.exec(s || ''); return m ? { pre: m[1] || '', d: [m[2], m[4], m[6], m[8]], L1: m[3], L2: m[7], c1: X().colIndex(m[3]), c2: X().colIndex(m[7]), r1: +m[5] - 1, r2: +m[9] - 1, text: s.trim() } : null; }
const rngTxt = (g, r1, r2) => g.pre + g.d[0] + g.L1 + g.d[1] + (r1 + 1) + ':' + g.d[2] + g.L2 + g.d[3] + (r2 + 1);
const sizeOf = g => g.r2 - g.r1;
const enOf = n => X().lookupFn(n) || '';
// öneri, kullanıcının yazdığı dilde (TR adlar ya da `;` ayraç → TR); adlar formula.js eşlemesinden
function trLang(f) { if (/;/.test(f)) return true; return fscan(f).some(x => { if (x.k !== 'fn') return false; const en = enOf(x.v), tr = en && X().FN[en] && X().FN[en].tr; return !!tr && tr !== en && tr === x.v.toLocaleUpperCase('tr-TR'); }); }
const FNM = (en, tr) => tr ? ((X().FN[en] || {}).tr || en) : en;
const inStr = (f, p) => (f.slice(0, p).match(/"/g) || []).length % 2 === 1;
// x konumundaki işlev çağrısı (kapanmışsa): { name, en, s, close, args: [{ s, e, t }] }
function callAt(f, x) { const op = f.indexOf('(', x.e); if (op < 0 || f.slice(x.e, op).trim()) return null; const A = argsOf(f, op); if (A.close < 0) return null; return { name: x.v, en: enOf(x.v), s: x.s, close: A.close, args: A.args.map(a => ({ s: a.s, e: a.e, t: f.slice(a.s, a.e).trim() })) }; }
// argümanın tamamı tek bir çağrı mı (EĞER(…))
function wholeCall(f, a, en) {
  const raw = f.slice(a.s, a.e), lead = a.s + raw.length - raw.trimStart().length, m = /^([\p{L}_][\p{L}\p{N}_.]*)\s*\(/u.exec(f.slice(lead, a.e));
  if (!m || (en && enOf(m[1]) !== en)) return null;
  const c = callAt(f, { v: m[1], s: lead, e: lead + m[1].length }); return c && !f.slice(c.close + 1, a.e).trim() ? c : null;
}
const COND_RE = /^\s*((?:(?:'[^']+'|[\p{L}_][\p{L}\p{N}_]*)!)?\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+)\s*(<>|>=|<=|=|>|<)\s*("(?:[^"]|"")*"|-?\d+(?:[.,]\d+)?|(?:(?:'[^']+'|[\p{L}_][\p{L}\p{N}_]*)!)?\$?[A-Z]{1,3}\$?\d+)\s*$/u;
const critOf = (op, rhs) => /^"/.test(rhs) ? (op === '=' ? rhs : '"' + op + rhs.slice(1)) : /^-?\d/.test(rhs) ? (op === '=' ? rhs : '"' + op + rhs + '"') : (op === '=' ? rhs : '"' + op + '"&' + rhs);
const PCT_RE = /(^|[^a-z])(kdv|vergi|indirim|iskonto|oran|yuzde|komisyon|prim|faiz|stopaj|otv)|(^|[^a-z])zam(i|li)?($|[^a-z])|%/;
// 5) ÇOKETOPLA / ÇOKEĞERSAY / ETOPLA …: aralık boyları farklı → hepsi en uzun aralığın satırlarına (Excel'de #DEĞER! ya da kaymış sonuç)
function sizeFix(f) {
  for (const x of fscan(f)) if (x.k === 'fn') {
    const en = enOf(x.v); if (!/^(SUMIFS|AVERAGEIFS|MAXIFS|MINIFS|COUNTIFS|SUMIF|AVERAGEIF)$/.test(en)) continue;
    const c = callAt(f, x); if (!c) continue;
    const pos = c.args.map((a, i) => i).filter(i => en === 'COUNTIFS' ? i % 2 === 0 : /^(SUMIF|AVERAGEIF)$/.test(en) ? i === 0 || i === 2 : i === 0 || i % 2 === 1);
    const gs = pos.map(i => ({ i, g: rngOf(c.args[i].t) })).filter(o => o.g);
    if (gs.length < 2 || gs.every(o => sizeOf(o.g) === sizeOf(gs[0].g))) continue;
    const big = gs.slice().sort((a, b) => sizeOf(b.g) - sizeOf(a.g))[0].g;
    let f2 = f; for (const o of gs.slice().sort((a, b) => c.args[b.i].s - c.args[a.i].s)) { const a = c.args[o.i]; f2 = f2.slice(0, a.s) + f2.slice(a.s, a.e).replace(o.g.text, rngTxt(o.g, big.r1, big.r2)) + f2.slice(a.e); }
    return { f2, why: `${x.v}: aralıkların boyu farklı (${gs.map(o => o.g.text).join(', ')}); hepsi ${big.r1 + 1}–${big.r2 + 1}. satırlar olmalı.`, span: [x.s, c.close + 1] };
  }
  return null;
}
// 12) formülde `and` / `or` (ve / veya, && / ||) → VE(…) / YADA(…); `and` önce gruplanır (Excel / Python önceliği)
function andOrF(t) {
  const m0 = /^\s*=/.exec(t); if (!m0) return null;
  const tr = trLang(t) || /(^|[^\p{L}])(ve|veya)([^\p{L}]|$)/iu.test(t.replace(/"[^"]*"/g, '')), AND = FNM('AND', tr), OR = FNM('OR', tr);
  let s = t, changed = false;
  for (let pass = 0; pass < 6; pass++) {
    const sep = /;/.test(s) ? ';' : /,/.test(s.replace(/"[^"]*"/g, '')) ? ',' : tr ? ';' : ',';
    const segs = [{ s: m0[0].length, e: null, d: 0, cn: [] }], stack = [0];
    for (const x of fscan(s)) {
      const cur = segs[stack[stack.length - 1]];
      if (x.k === 'op' && x.v === '(') { segs.push({ s: x.e, e: null, d: stack.length, cn: [] }); stack.push(segs.length - 1); continue; }
      if (x.k === 'op' && x.v === ')') { if (stack.length > 1) { cur.e = x.s; stack.pop(); } continue; }
      if (x.k === 'op' && (x.v === ';' || x.v === ',') && stack.length > 1) { cur.e = x.s; segs.push({ s: x.e, e: null, d: cur.d, cn: [] }); stack[stack.length - 1] = segs.length - 1; continue; }
      if ((x.k === 'name' && /^(and|or|ve|veya)$/i.test(x.v)) || x.v === '&&' || x.v === '||') cur.cn.push({ s: x.s, e: x.e, k: /^(and|ve|&&)$/i.test(x.v) ? 'and' : 'or' });
    }
    const sg = segs.filter(g => g.cn.length).sort((a, b) => b.d - a.d)[0]; if (!sg) break;
    const e = sg.e == null ? s.length : sg.e, body = s.slice(sg.s, e), terms = []; let p = sg.s;
    for (const c of sg.cn) { terms.push(s.slice(p, c.s).trim()); p = c.e; } terms.push(s.slice(p, e).trim());
    if (terms.some(x => !x)) return null;
    const groups = [[terms[0]]]; sg.cn.forEach((c, i) => { if (c.k === 'or') groups.push([terms[i + 1]]); else groups[groups.length - 1].push(terms[i + 1]); });
    const parts = groups.map(g => g.length > 1 ? AND + '(' + g.join(sep) + ')' : g[0]), rep = parts.length > 1 ? OR + '(' + parts.join(sep) + ')' : parts[0];
    s = s.slice(0, sg.s) + /^\s*/.exec(body)[0] + rep + /\s*$/.exec(body)[0] + s.slice(e); changed = true;
  }
  return changed ? s : null;
}
// 8) DÜŞEYARA #YOK: aranan hücrenin değeri tablonun ilk sütununda yok ama aynı satırın başka bir hücresi var → yanlış anahtar sütunu
function vlookKey(t, d, ctx, B, add) {
  if (d.code !== '#N/A') return;
  const wb = B.trim, si = ctx.si, Tt = T(wb, si); if (!Tt) return;
  const key = v => typeof v === 'string' ? fold(v.trim()) : v;
  for (const x of fscan(t)) if (x.k === 'fn' && enOf(x.v) === 'VLOOKUP') {
    const c = callAt(t, x); if (!c || c.args.length < 3) continue;
    const km = /^(\$?)([A-Z]{1,3})(\$?)(\d+)$/.exec(c.args[0].t), tm = /^(?:('?)([^'!]+)\1!)?\$?([A-Z]{1,3})\$?(\d+)?:\$?([A-Z]{1,3})\$?(\d+)?$/.exec(c.args[1].t); if (!km || !tm) continue;
    const S = tm[2] ? wb.sheetIndex(tm[2]) : si; if (S < 0) continue;
    const kc = X().colIndex(tm[3]), r1 = tm[4] ? +tm[4] - 1 : 0, r2 = tm[6] ? +tm[6] - 1 : LIM, set = new Set();
    for (let r = r1; r <= r2 && r < r1 + LIM; r++) { const v = wb.value(S, r, kc); if (v != null && v !== '') set.add(key(v)); }
    const kr = +km[4] - 1, k0 = X().colIndex(km[2]), v0 = wb.value(si, kr, k0); if (v0 != null && v0 !== '' && set.has(key(v0))) continue;
    const a = c.args[0], raw = t.slice(a.s, a.e), s0 = a.s + raw.length - raw.trimStart().length; let n = 0;
    for (let col = Tt.c0; col <= Tt.c1 && n < 2; col++) {
      const v = wb.value(si, kr, col); if (col === k0 || v == null || v === '' || !set.has(key(v))) continue;
      const ref = km[1] + X().colName(col) + km[3] + km[4]; n++;
      add(s0, s0 + a.t.length, ref, 0.5, `${a.t} («${fmtV(v0)}») aranan tablonun ilk sütununda yok; ${ref} («${fmtV(v)}») var.`, 'ref');
    }
  }
}
function intentF2(f, rest, toks, ctx, wb, si, Tt, cur, ev, out) {
  const tr = trLang(f), sep = sepOf(f), TRUEW = tr ? 'DOĞRU' : 'TRUE', FALSEW = tr ? 'YANLIŞ' : 'FALSE';
  let solo = null;
  // whySame yoksa yalnız sonuç değişince; force: sonuç aynı olsa da hata sayılır (kayıtlı ama gizli hata)
  const offer = (f2, whyDiff, whySame, span, cost, force) => {
    if (!f2 || f2 === f) return; const r = ev(f2); if (!r.ok) return; const sm = same(r.v, cur.v);
    if (sm && !whySame) return; if (!sm && !whyDiff) return;
    const tip = sm && !force; out.push(Object.assign({ fixed: f2 + rest, why: sm ? whySame : whyDiff, span, cost: tip ? 0.95 : cost, preview: '→ ' + fmtV(r.v), now: fmtV(cur.v) }, tip ? { tip: true } : {}));
  };
  for (const x of toks) if (x.k === 'fn') {
    const c = callAt(f, x); if (!c) continue; const span = [x.s, c.close + 1], put = s => f.slice(0, x.s) + s + f.slice(c.close + 1);
    // 2a) TOPLA(EĞER(aralık="x"; değer)) → ETOPLA · TOPLA(EĞER(…; 1)) / BAĞ_DEĞ_SAY(EĞER(…)) → EĞERSAY · ORTALAMA(EĞER(…)) → EĞERORTALAMA
    if (/^(SUM|COUNT|COUNTA|AVERAGE)$/.test(c.en) && c.args.length === 1) {
      const ic = wholeCall(f, c.args[0], 'IF'), cm = ic && ic.args.length >= 2 ? COND_RE.exec(ic.args[0].t) : null;
      if (cm) {
        const val = ic.args[1].t, els = ic.args[2] ? ic.args[2].t : null, cr = rngOf(cm[1]), vg = rngOf(val), crit = critOf(cm[2], cm[3]);
        const blank = els == null || els === '""' || /^(FALSE|YANLIŞ)$/i.test(els); let en2 = '', A = null;
        if (c.en === 'SUM' && (blank || els === '0')) { if (vg && cr && sizeOf(vg) === sizeOf(cr)) { en2 = 'SUMIF'; A = [cm[1], crit, val]; } else if (val === '1') { en2 = 'COUNTIF'; A = [cm[1], crit]; } }
        else if ((c.en === 'COUNT' || c.en === 'COUNTA') && blank && (c.en === 'COUNTA' || vg || /^-?\d/.test(val))) { en2 = 'COUNTIF'; A = [cm[1], crit]; }
        else if (c.en === 'AVERAGE' && blank && vg && cr && sizeOf(vg) === sizeOf(cr)) { en2 = 'AVERAGEIF'; A = [cm[1], crit, val]; }
        if (A) { const N = FNM(en2, tr); offer(put(N + '(' + A.join(sep) + ')'), `${x.v}(${ic.name}(…)) yerine koşullu ${en2 === 'COUNTIF' ? 'sayım' : en2 === 'SUMIF' ? 'toplam' : 'ortalama'} için ${N} yazılır.`, `${x.v}(${ic.name}(…)) yerine ${N} (tek işlev, her Excel sürümünde çalışır).`, span, 0.5); }
      }
    }
    // 2b) EĞER(aralık="x"; TOPLA(…)) → ETOPLA (koşul aralığın yalnız ilk hücresine bakıyordu)
    if (c.en === 'IF' && c.args.length >= 2 && c.args.length <= 3) {
      const cm = COND_RE.exec(c.args[0].t), ac = cm ? wholeCall(f, c.args[1]) : null, els = c.args[2] ? c.args[2].t : null;
      if (ac && /^(SUM|COUNT|COUNTA|AVERAGE)$/.test(ac.en) && ac.args.length === 1 && (els == null || els === '0' || els === '""')) {
        const cr = rngOf(cm[1]), vg = rngOf(ac.args[0].t), crit = critOf(cm[2], cm[3]), en2 = ac.en === 'SUM' ? 'SUMIF' : ac.en === 'AVERAGE' ? 'AVERAGEIF' : 'COUNTIF';
        if (cr && (en2 === 'COUNTIF' || (vg && sizeOf(vg) === sizeOf(cr)))) { const N = FNM(en2, tr); offer(put(N + '(' + (en2 === 'COUNTIF' ? [cm[1], crit] : [cm[1], crit, ac.args[0].t]).join(sep) + ')'), `${x.v} koşulu ${cm[1]} aralığının yalnız ilk hücresine bakar; koşullu ${en2 === 'COUNTIF' ? 'sayım' : en2 === 'SUMIF' ? 'toplam' : 'ortalama'} için ${N}.`, null, span, 0.4); }
      }
    }
    // 3) iç içe 3+ EĞER → ÇOKEĞER (eşik sırası yanlışsa: hiç çalışmayan dal → sıralı ÇOKEĞER)
    if (c.en === 'IF' && enclosingFn(f, x.s) !== 'IF') {
      const pairs = []; let cc = c, fin = null;
      while (cc && cc.args.length >= 2) { pairs.push([cc.args[0].t, cc.args[1].t]); if (cc.args.length < 3) break; const nx = wholeCall(f, cc.args[2], 'IF'); if (!nx) { fin = cc.args[2].t; break; } cc = nx; }
      if (pairs.length >= 3 && pairs.every(p => p[0] && p[1])) {
        const IFS = FNM('IFS', tr), build = ps => IFS + '(' + ps.map(p => p[0] + sep + p[1]).join(sep) + sep + TRUEW + sep + (fin != null && fin !== '' ? fin : FALSEW) + ')';
        const th = pairs.map(p => /^(\$?[A-Z]{1,3}\$?\d+)\s*(>=|>|<=|<)\s*(-?\d+(?:[.,]\d+)?)$/.exec(p[0])); let done = false;
        if (th.every(Boolean) && th.every(m => m[1].replace(/\$/g, '') === th[0][1].replace(/\$/g, '') && m[2][0] === th[0][2][0])) {
          const up = th[0][2][0] === '>', k = th.map(m => +m[3].replace(',', '.'));
          const iBad = k.findIndex((v, i) => i && k.slice(0, i).some(u => up ? u <= v : u >= v));
          if (iBad > 0 && new Set(k).size === k.length) {
            const i0 = k.slice(0, iBad).findIndex(u => up ? u <= k[iBad] : u >= k[iBad]);
            const ord = pairs.map((p, i) => ({ p, v: k[i] })).sort((a, b) => up ? b.v - a.v : a.v - b.v).map(o => o.p);
            const W = `İç içe ${x.v}: \`${pairs[iBad][0]}\` hiç çalışmaz (üstteki \`${pairs[i0][0]}\` önce yakalıyor); ${up ? 'büyükten küçüğe' : 'küçükten büyüğe'} sıralı ${IFS}.`;
            offer(put(build(ord)), W, W, span, 0.35, true); done = true;
          }
        }
        if (!done) offer(put(build(pairs)), null, `${pairs.length} iç içe ${x.v} yerine tek ${IFS}.`, span, 0.9);
      }
    }
    // 4) TOPLA(R)/BAĞ_DEĞ_SAY(R) · TOPLA(R)/14 → ORTALAMA(R)
    if (c.en === 'SUM' && c.args.length === 1 && rngOf(c.args[0].t) && !/[/^]\s*$/.test(f.slice(0, x.s))) {
      const dm = /^\s*\/\s*/.exec(f.slice(c.close + 1));
      if (dm) {
        const p0 = c.close + 1 + dm[0].length, nm = /^\d+(?:[.,]\d+)?(?![\d(.,])/.exec(f.slice(p0)); let end = -1, dn = '';
        if (nm) { end = p0 + nm[0].length; dn = nm[0]; }
        else { const dt = toks.find(y => y.s === p0 && y.k === 'fn'), dc = dt ? callAt(f, dt) : null; if (dc && /^(COUNT|COUNTA|ROWS)$/.test(dc.en) && dc.args.length === 1 && rngOf(dc.args[0].t)) { end = dc.close + 1; dn = dc.name + '(…)'; } }
        if (end > 0 && !/^\s*\^/.test(f.slice(end))) { const AV = FNM('AVERAGE', tr), R = c.args[0].t; offer(f.slice(0, x.s) + AV + '(' + R + ')' + f.slice(end), `${x.v}(…)/${dn} ortalama değil: bölen ${R} içindeki sayı adedi değil; gerçek ortalama ${AV}(${R}).`, `${x.v}(…)/${dn} yerine ${AV}(${R}).`, [x.s, end], 0.45); }
      }
    }
    // 6) metin olarak saklanmış sayı / tarih: TOPLA / ORTALAMA … onları atlar
    if (/^(SUM|AVERAGE|MIN|MAX|COUNT|SUMIF|SUMIFS|AVERAGEIF|AVERAGEIFS|MAXIFS|MINIFS)$/.test(c.en)) for (const a of c.args) {
      const g = rngOf(a.t); if (!g || g.pre || g.c1 !== g.c2) continue;
      let nums = 0, txt = 0; const tn = [];
      for (let r = g.r1; r <= g.r2 && r < g.r1 + FULL_MAX; r++) { const v = wb.value(si, r, g.c1); if (typeof v === 'number') nums++; else if (numText(v)) tn.push(v); else if (typeof v === 'string' && v.trim()) txt++; }
      if (!tn.length || txt > (nums + tn.length) * 0.2) continue;
      const W = `${X().colName(g.c1)} sütununda ${tn.length} hücre metin olarak saklanmış sayı (${[...new Set(tn.map(String))].slice(0, 2).map(v => '«' + v + '»').join(', ')}); ${x.v} bunları atlıyor.`;
      if (c.en === 'SUM' && c.args.length === 1) { const SP = FNM('SUMPRODUCT', tr), f2 = put(SP + '(--' + a.t + ')'), r = ev(f2); if (r.ok && !same(r.v, cur.v)) { out.push({ fixed: f2 + rest, why: W + ` ${SP}(--…) onları da sayar.`, span: [a.s, a.e], cost: 0.45, preview: '→ ' + fmtV(r.v), now: fmtV(cur.v) }); continue; } }
      if (!solo) solo = { level: 'warn', msg: W + ' Hücreleri sayı olarak yeniden yazın.', span: [x.s, x.e], word: x.v, cands: [], unsure: true };
    }
  }
  // 5) koşullu toplam / sayım aralıkları farklı boyda
  { const sz = sizeFix(f); if (sz) offer(sz.f2, sz.why, sz.why, sz.span, 0.4, true); }
  // 7) yüzde: (1+20) → (1+20%) · «KDV» sütununda *20 → *20% · 0,2% → 0,2
  for (const m of f.matchAll(/\(\s*1\s*([+-])\s*(\d{1,3})\s*\)/g)) {
    const n = +m[2]; if (n < 2 || n > 100 || inStr(f, m.index)) continue; const p = m.index + m[0].lastIndexOf(m[2]) + m[2].length;
    offer(f.slice(0, p) + '%' + f.slice(p), `(1${m[1]}${n}) = ${m[1] === '+' ? 1 + n : 1 - n}; yüzde ${n} için (1${m[1]}${n}%).`, null, [m.index, m.index + m[0].length], 0.4);
  }
  if (Tt) {
    const hh = heads(wb, si), hd = []; if (ctx.cell) { const h = hh.find(q => q.index === ctx.cell.c); if (h) hd.push(String(h.header)); }
    const tm = /\bto\s+(?:([A-Z]{1,3})\b|([\p{L}_][\p{L}\p{N}_]*))/u.exec(rest || ''); if (tm) { const h = tm[1] ? hh.find(q => q.index === X().colIndex(tm[1])) : null; hd.push(tm[1] ? (h ? String(h.header) : '') : tm[2]); }
    const ph = hd.find(h => PCT_RE.test(fold(h)));
    if (ph) for (let i = 0; i < toks.length; i++) {
      const x = toks[i], pv = toks[i - 1], nx = toks[i + 1]; if (x.k !== 'num' || !/^\d{1,3}$/.test(x.v) || +x.v < 2 || +x.v > 100 || (nx && nx.v === '%')) continue;
      if ((pv && pv.v === '*') || (nx && nx.v === '*')) offer(f.slice(0, x.e) + '%' + f.slice(x.e), `«${ph}» bir oran; ${x.v} ile çarpmak ${x.v} kat demek, yüzde ${x.v} için ${x.v}%.`, null, [x.s, x.e], 0.45);
    }
  }
  for (let i = 0; i < toks.length - 1; i++) {
    const x = toks[i], nx = toks[i + 1]; if (x.k !== 'num' || nx.v !== '%' || nx.s !== x.e || (/,/.test(x.v) && !/;/.test(f) && enclosingFn(f, x.s))) continue;   // `0,2` ayraç da olabilir
    const v = +x.v.replace(',', '.'); if (v > 0 && v < 1) offer(f.slice(0, x.e) + f.slice(nx.e), `${x.v}% = ${String(+(v / 100).toFixed(8)).replace('.', ',')}; ${x.v} zaten oran (yüzde ${String(+(v * 100).toFixed(6)).replace('.', ',')}).`, null, [x.s, nx.e], 0.45);
  }
  return solo;
}

// ================= def kodu =================
const PYKW =['return', 'if', 'elif', 'else', 'and', 'or', 'not', 'in', 'def', 'True', 'False', 'None', 'pass'];
function lineSpan(code, n) { const L = code.split('\n'); let s = 0; for (let i = 0; i < n - 1 && i < L.length; i++) s += L[i].length + 1; return { s, e: s + (L[n - 1] || '').length, text: L[n - 1] || '' }; }
function defAt(code, caret) { const re = /^def\s+([\p{L}_][\p{L}\p{N}_]*)/gmu; let m, best = null; while ((m = re.exec(code))) { if (caret == null || m.index <= caret) best = { name: m[1], s: m.index }; else break; } if (!best) { re.lastIndex = 0; m = re.exec(code); if (m) best = { name: m[1], s: m.index }; } return best; }
function defBlock(code, s) { const rest = code.slice(s), m = /\n(?=\S)/.exec(rest.slice(1)); return { s, e: m ? s + 1 + m.index : code.length }; }
async function diagDef(code, ctx, B, name) {
  let P; try { P = XC().parseDefs(code); } catch (e) { return { ok: false, msg: String(e.message || e), all: String(e.message || e), errs: [], line: 1 }; }
  if (P.errors.length) { const e = P.errors[0]; return { ok: false, msg: e.msg.replace(/^`[^`]+`:\s*/, ''), all: P.errors.map(x => x.line + ':' + x.msg).join('\n'), errs: [], line: e.line, n: P.errors.length }; }
  if (!name || !P.defs[name]) return { ok: true, P };
  const c = work(B); c.code = code;
  let r; try { r = await XC().runDef(c, name, { si: ctx.si, overwrite: true, confirm: async () => true }); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
  if (runOk(r)) return { ok: true, P, res: r };
  const msg = firstMsg(r.error), lm = /\(satır (\d+)\)/.exec(msg);
  return { ok: false, msg: msg.replace(/^`[^`]+` \(satır \d+\):\s*/, ''), all: msg, errs: [], line: lm ? +lm[1] : null, rt: true };
}
function genDef(code, d, ctx, B, name) {
  const E = []; const add = (s, e, ins, cost, why, kind) => { if (code.slice(s, e) === ins || E.some(x => x.s === s && x.e === e && x.ins === ins)) return; E.push({ s, e, ins, cost, why, kind: kind || 'fix' }); };
  const msg = d.all || '', n = d.line;
  const ln = n ? lineSpan(code, n) : null;
  const hs = heads(B.trim, ctx.si);
  if (ln) {
    const tx = ln.text, trimE = ln.s + tx.replace(/\s+$/, '').length;
    if (/`:` eksik/.test(msg) || (/^\s*(if|elif|else|def|for|while)\b/.test(tx) && !/:\s*(#.*)?$/.test(tx) && !/^\s*def\b.*:\s*\S/.test(tx))) add(trimE, trimE, ':', 0.3, 'Satırın sonunda `:` (iki nokta) eksik.', 'colon');
    const ei = /\belse\s+if\b/.exec(tx); if (ei) add(ln.s + ei.index, ln.s + ei.index + ei[0].length, 'elif', 0.3, '`else if` yerine `elif` yazılır.', 'kw');
    const el = /^(\s*)else\s+(?!if\b)([^:]+):/.exec(tx); if (el && /koşul almaz/.test(msg)) add(ln.s + el[1].length, ln.s + el[1].length + 4, 'elif', 0.4, '`else` koşul almaz; koşul varsa `elif`.', 'kw');
    const mm = /`\.([\p{L}_][\p{L}\p{N}_]*)\(\)` yöntemi tanınmıyor/u.exec(msg);
    if (mm) { const p = tx.indexOf('.' + mm[1]); if (p >= 0) for (const c of near(mm[1], (XC().METHODS || []).map(v => ({ v }))).slice(0, 2)) add(ln.s + p + 1, ln.s + p + 1 + mm[1].length, c.v, c.d, `\`.${mm[1]}()\` diye yöntem yok; \`.${c.v}()\` olmalı.`, 'method'); }
    if (/girintili .*gövde bekleniyor/.test(msg)) { const nx = lineSpan(code, n + 1); if (nx.text.trim()) { const ind = (/^\s*/.exec(tx)[0]).length + 4, cur = (/^\s*/.exec(nx.text)[0]).length; if (cur < ind) add(nx.s, nx.s + cur, ' '.repeat(ind), 0.4, 'Bu satır bir üstteki `:` satırının içinde; içeri kaydırılmalı (girinti).', 'indent'); } }
    // satırdaki bilinmeyen sözcük: Python sözcüğü / sütun / parametre / hazır işlev
    const known2 = new Set(PYKW.map(w => w.toLowerCase()).concat((XC().BUILTINS || []), (XC().METHODS || []), hs.map(c => fold(String(c.header).replace(/\s+/g, '_')))));
    let q = false; const words = []; for (const m of tx.matchAll(/"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|#.*$|[\p{L}_][\p{L}\p{N}_]*/gu)) { if (/^["'#]/.test(m[0])) continue; words.push({ v: m[0], s: ln.s + m.index, e: ln.s + m.index + m[0].length }); }
    const dm = /^\s*def\s+[\p{L}_][\p{L}\p{N}_]*\s*\(([^)]*)\)/u.exec(code.slice(0, ln.s).split(/\n(?=def\s)/).pop() + tx), params = dm ? dm[1].split(',').map(s => s.trim()).filter(Boolean) : [];
    for (const w of words) {
      const f = fold(w.v); if (known2.has(f) || known2.has(w.v.toLowerCase()) || params.some(p => fold(p) === f) || /^def$/.test(w.v)) continue;
      if (/^\s*def\s/.test(tx) && words.indexOf(w) <= 1) continue;
      const rtHint = new RegExp('`' + w.v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '`[^`]*;\\s*`([^`]+)` mı\\?').exec(msg);
      if (rtHint) { add(w.s, w.e, rtHint[1], 0.3, `\`${w.v}\` bulunamadı; \`${rtHint[1]}\` olmalı.`, 'name'); continue; }
      const pool = PYKW.map(v => ({ v, kind: 'kw' })).concat(params.map(v => ({ v, kind: 'col' })), hs.map(c => ({ v: String(c.header).replace(/\s+/g, '_'), kind: 'col' })), (XC().BUILTINS || []).map(v => ({ v, kind: 'fn' })));
      for (const c of near(w.v, pool).slice(0, 2)) add(w.s, w.e, c.v, c.d, c.kind === 'kw' ? `\`${w.v}\` yerine \`${c.v}\` olmalı.` : `\`${w.v}\` tanınmıyor; \`${c.v}\` olmalı.`, c.kind);
      const fv = valuesOf(B, ctx.si).get(f); if (fv) add(w.s, w.e, '"' + w.v + '"', 0.4, `\`${w.v}\` bir değer (${fv.col} sütununda); metin tırnak içinde yazılır.`, 'quote');
    }
  }
  // eksik return (gövde yalnız ifade): def A(x): x * 2 → return x * 2
  if (name) {
    const at = defAt(code, null), re = new RegExp('^def\\s+' + name + '\\b', 'mu'), m = re.exec(code);
    if (m) { const b = defBlock(code, m.index), body = code.slice(b.s, b.e); if (!/\breturn\b/.test(body)) { const one = /^(def[^:\n]*:\s*)(\S.*)$/m.exec(body); if (one) add(b.s + one[1].length, b.s + one[1].length, 'return ', 0.4, 'Fonksiyon sonuç döndürmüyor: `return` eksik.', 'return'); else { const ls = body.split('\n'); for (let i = ls.length - 1; i > 0; i--) if (ls[i].trim() && !/:\s*$/.test(ls[i])) { let s = b.s; for (let k = 0; k < i; k++) s += ls[k].length + 1; const ind = /^\s*/.exec(ls[i])[0].length; add(s + ind, s + ind, 'return ', 0.5, 'Fonksiyon sonuç döndürmüyor: `return` eksik.', 'return'); break; } } } }
    void at;
  }
  return E;
}
function defName(code, ctx) { const a = defAt(code, ctx.caret); return a ? a.name : null; }
// def niyet: bütün satırlarda boş / aynı sonuç → sütun adı tırnakla yazılmışsa tırnaksız öneri
async function intentDef(code, ctx, B, wb, name) {
  if (!name) return null;
  const run = async c2 => { const c = fullCopy(wb); c.code = c2; let r; try { r = await XC().runDef(c, name, { si: ctx.si, overwrite: true, confirm: async () => true }); } catch (e) { return null; } if (!r.ok) return null; const col = XC().resolveColumn(c, ctx.si, name), Tt = T(c, ctx.si); if (!col || !Tt) return null; return Tt.rows.slice(0, 5000).map(r2 => c.value(ctx.si, r2, col.index)); };
  const v0 = await run(code); if (!v0 || v0.length < 2) return null;
  const allE = v0.every(v => v == null || v === ''), allS = v0.every(v => same(v, v0[0]));
  if (!allE && !allS) return null;
  const m = new RegExp('^def\\s+' + name + '\\b', 'mu').exec(code); if (!m) return null;
  const b = defBlock(code, m.index), hs = heads(wb, ctx.si), cands = [];
  for (const q of code.slice(b.s, b.e).matchAll(/"([^"\n]+)"|'([^'\n]+)'/g)) {
    const w = q[1] || q[2], hit = hs.find(c => fold(String(c.header).replace(/\s+/g, '_')) === fold(w)); if (!hit) continue;
    const s = b.s + q.index, c2 = code.slice(0, s) + identOf(hit.header) + code.slice(s + q[0].length);
    const pm = new RegExp('^(def\\s+' + name + '\\s*\\()([^)]*)\\)', 'mu').exec(c2); let c3 = c2;
    if (pm && !pm[2].split(',').some(p => fold(p.trim()) === fold(identOf(hit.header)))) c3 = c2.slice(0, pm.index) + pm[1] + (pm[2].trim() ? pm[2] + ', ' : '') + identOf(hit.header) + ')' + c2.slice(pm.index + pm[0].length);
    const v2 = await run(c3); if (v2 && !v2.every(v => same(v, v2[0]))) cands.push({ fixed: c3, why: `"${w}" tırnak içinde yazıldığı için sütun değil metin sayıldı; sütun için tırnaksız ${identOf(hit.header)}.`, span: [s, s + q[0].length], preview: '' });
  }
  return { level: 'warn', msg: `${name}() bütün satırlarda ${allE ? 'boş (None) döndü' : 'aynı sonucu (' + fmtV(v0[0]) + ') verdi'}.`, span: cands[0] ? cands[0].span : null, word: cands[0] ? code.slice(cands[0].span[0], cands[0].span[1]) : '', cands, unsure: true };
}
// 11) hiç çalışmayan `elif`: üstteki koşul aynı değerleri önce yakalıyor (if Adet > 10 … elif Adet > 50 · aynı == iki kez). Durağan
// denetim (çalıştırmadan); eşikler tek sütunda ve aynı yöndeyse dallar sıralanmış hali önerilir (kopyada ayrıştırılıp çalıştırılır).
async function intentElif(code, ctx, B, name) {
  const L = code.split('\n'), offs = []; let o = 0; for (const l of L) { offs.push(o); o += l.length + 1; }
  const HR = /^(\s*)(if|elif)\s+(.+?)\s*:\s*(#.*)?$/, CR = /^([\p{L}_][\p{L}\p{N}_]*)\s*(>=|>|<=|<|==)\s*(-?\d+(?:\.\d+)?|"[^"]*"|'[^']*')$/u;
  const chains = [], open = [];   // open: indent sırasıyla açık zincirler
  const ind = l => /^\s*/.exec(l)[0].length;
  L.forEach((l, i) => {
    if (!l.trim() || /^\s*#/.test(l)) return;
    const n = ind(l), h = HR.exec(l), isElse = /^\s*else\s*:/.test(l);
    while (open.length && open[open.length - 1].ind > n) { const ch = open.pop(); if (ch.end == null) ch.end = i; }
    const top = open.length && open[open.length - 1].ind === n ? open[open.length - 1] : null;
    if (h && h[2] === 'elif' && top && !top.closed) { top.br.push({ i, cond: h[3], kw: 'elif', cs: offs[i] + l.indexOf(h[3], h[1].length + 4) }); return; }
    if (top) { open.pop(); if (top.end == null) top.end = i; }
    if (h && h[2] === 'if') { const ch = { ind: n, br: [{ i, cond: h[3], kw: 'if', cs: offs[i] + l.indexOf(h[3], h[1].length + 2) }], end: null }; chains.push(ch); open.push(ch); return; }
    if (isElse && top) { top.end = i; }
  });
  for (const ch of open) if (ch.end == null) ch.end = L.length;
  for (const ch of chains) {
    if (ch.br.length < 2) continue;
    const P = ch.br.map(b => CR.exec(b.cond.trim()));
    for (let j = 1; j < ch.br.length; j++) {
      const pj = P[j]; if (!pj) continue;
      const i0 = P.slice(0, j).findIndex(pi => {
        if (!pi || pi[1] !== pj[1]) return false;
        const a = pi[3], b = pj[3];
        if (pi[2] === '==' && pj[2] === '==') return a.replace(/'/g, '"') === b.replace(/'/g, '"');
        if (!/^-?\d/.test(a) || !/^-?\d/.test(b) || pi[2] === '==' || pj[2] === '==' || pi[2][0] !== pj[2][0]) return false;
        const x = +a, y = +b; return pi[2][0] === '>' ? (y > x || (y === x && !(pi[2] === '>' && pj[2] === '>='))) : (y < x || (y === x && !(pi[2] === '<' && pj[2] === '<=')));
      });
      if (i0 < 0) continue;
      const bj = ch.br[j], bi = ch.br[i0], cands = [];
      // aday: bütün dallar aynı sütunda aynı yönde eşikse büyükten küçüğe (ya da küçükten büyüğe) sıralanır
      if (P.every(p => p && p[1] === pj[1] && p[2] !== '==' && p[2][0] === pj[2][0] && /^-?\d/.test(p[3])) && new Set(P.map(p => +p[3])).size === P.length) {
        const up = pj[2][0] === '>', blocks = ch.br.map((b, k) => { const e = k + 1 < ch.br.length ? ch.br[k + 1].i : ch.end; const ls = L.slice(b.i, e); const tail = []; while (ls.length > 1 && !ls[ls.length - 1].trim()) tail.unshift(ls.pop()); return { ls, tail, v: +P[k][3] }; });
        const tail = blocks.flatMap(b => b.tail), ord = blocks.slice().sort((a, b) => up ? b.v - a.v : a.v - b.v);
        const out = ord.flatMap((b, k) => [b.ls[0].replace(/^(\s*)(if|elif)\b/, '$1' + (k ? 'elif' : 'if'))].concat(b.ls.slice(1)));
        const c2 = L.slice(0, ch.br[0].i).concat(out, tail, L.slice(ch.end)).join('\n');
        const d2 = await diagDef(c2, ctx, B, name); if (d2.ok) cands.push({ fixed: c2, why: `Koşullar ${up ? 'büyükten küçüğe' : 'küçükten büyüğe'} sıralanır; her dal çalışabilir.`, preview: d2.res ? cmdPreview(d2.res) : '' });
      }
      return { level: 'warn', msg: `Satır ${bj.i + 1}: \`${bj.kw} ${bj.cond.trim()}\` hiç çalışmaz; üstteki \`${bi.cond.trim()}\` (satır ${bi.i + 1}) bu değerleri önce yakalıyor.`, span: [bj.cs, bj.cs + bj.cond.length], word: bj.cond, cands, unsure: true, line: bj.i + 1 };
    }
  }
  return null;
}
// 7) def adı oran gibi (KDV, İndirim, Oran…) ama gövdede `* 20`: yüzde 20 için 0.2
async function intentPctDef(code, ctx, B, name) {
  if (!name || !PCT_RE.test(fold(name))) return null;
  const m = new RegExp('^def\\s+' + name + '\\b', 'mu').exec(code); if (!m) return null;
  const b = defBlock(code, m.index), body = code.slice(b.s, b.e);
  for (const q of body.matchAll(/(\*\s*)(\d{1,3})(?![\d.\p{L}_])|(?<![\p{L}\p{N}_.])(\d{1,3})(?=\s*\*)/gu)) {
    const raw = q[2] || q[3], n = +raw; if (n < 2 || n > 100) continue;
    const pos = b.s + q.index + (q[2] ? q[1].length : 0), ls = code.lastIndexOf('\n', pos - 1) + 1, before = code.slice(ls, pos);
    if (/#/.test(before) || (before.match(/["']/g) || []).length % 2 || /^\s*\/\s*100/.test(code.slice(pos + raw.length))) continue;
    const c2 = code.slice(0, pos) + String(n / 100) + code.slice(pos + raw.length), d2 = await diagDef(c2, ctx, B, name); if (!d2.ok) continue;
    return { level: 'warn', msg: `${name} bir oran (yüzde) gibi; ${n} ile çarpmak ${n} kat demek.`, span: [pos, pos + raw.length], word: raw, cands: [{ fixed: c2, why: `Yüzde ${n} için ${n / 100} ile çarpılır.`, preview: d2.res ? cmdPreview(d2.res) : '' }], unsure: true };
  }
  return null;
}

// ================= ana giriş =================
function kindOf(t, ctx) { if (ctx.mode === 'def' || (XC().isDef && XC().isDef(t))) return 'def'; if (/^\s*=/.test(t)) return 'formula'; return 'command'; }
function entryFor(kind, text) {
  if (kind === 'def') return entryOf('def') || null;
  if (kind === 'formula') { const m = /([\p{L}_][\p{L}\p{N}_.]*)\s*\(/u.exec(text); const en = m ? X().lookupFn(m[1]) : null; const C = (XC().CARDS || []).find(c => c.dict && /^=/.test(String(c.template || '')) && en && new RegExp('\\b(' + en + '|' + ((X().FN[en] || {}).tr || en) + ')\\s*\\(', 'i').test(c.template)); return C ? C.id : null; }
  for (const w of scan(text).filter(x => x.k === 'w')) { const id = entryOf(w.v); if (id) return id; }
  return null;
}
// rapor: { kind, level: 'error'|'warn', text, msg, span:[a,b]|null, word, cands:[{ fixed, why, preview }], entry, unsure }
// ctx: { wb, si?, cell?{r,c}, active?{r,c}, caret?, mode?('def'), deep? }
async function check(text, ctx) {
  ctx = Object.assign({}, ctx || {}); const wb = ctx.wb; if (!wb || !XC()) return null;
  if (ctx.si == null) ctx.si = wb.active;
  const t = String(text == null ? '' : text); if (!t.trim()) return null;
  const kind = kindOf(t, ctx), B = bookOf(wb);
  const key = kind + '\u0001' + t + '\u0001' + ctx.si + '\u0001' + (ctx.cell ? ctx.cell.r + ',' + ctx.cell.c : '') + '\u0001' + (kind === 'def' ? ctx.caret : '');
  if (B.cache.has(key)) return B.cache.get(key);
  const p = check0(t, ctx, kind, B, wb).catch(e => { console.warn('XFIX', e); return null; }).then(r => { if (ctx.stale && ctx.stale()) B.cache.delete(key); return r; });
  B.cache.set(key, p); if (B.cache.size > 60) B.cache.delete(B.cache.keys().next().value);
  return p;
}
async function check0(t, ctx, kind, B, wb) {
  const big = B.rows > FULL_MAX && !ctx.deep;
  const fin = rep => { if (!rep) return null; rep.kind = kind; rep.text = t; rep.entry = rep.entry || entryFor(kind, rep.cands[0] ? rep.cands[0].fixed : t); return rep; };
  if (kind === 'formula') {
    const d0 = diagF(t, ctx, B);
    if (d0.ok) return fin(intentF(t, ctx, B, wb));
    const found = await search(t, d0, (x, d) => genF(x, d, ctx, B), async x => diagF(x, ctx, B), 40, ctx.stale);
    const cands = found.slice(0, 3).map(n => ({ fixed: n.t, why: n.edits[0].why + (n.edits.length > 1 ? ` (+${n.edits.length - 1} düzeltme)` : ''), preview: fPreview(B, ctx, n.t) }));
    const loc = found[0] ? locOf(t, found[0].t) : null;
    return fin({ level: 'error', msg: d0.msg, span: loc, word: loc ? t.slice(loc[0], loc[1]) : '', cands });
  }
  if (kind === 'def') {
    const name = defName(t, ctx), d0 = await diagDef(t, ctx, B, name);
    if (d0.ok) { const ret = genDef(t, { all: '' }, ctx, B, name).filter(e => e.kind === 'return'); if (ret.length) { const f2 = t.slice(0, ret[0].s) + ret[0].ins + t.slice(ret[0].e), d2 = await diagDef(f2, ctx, B, name); if (d2.ok) return fin({ level: 'error', msg: ret[0].why, span: [ret[0].s, ret[0].s], word: '', cands: [{ fixed: f2, why: ret[0].why, preview: cmdPreview(d2.res) }] }); }
      const r2 = (await intentElif(t, ctx, B, name)) || (await intentPctDef(t, ctx, B, name)); if (r2) return fin(r2);
      return fin(await intentDef(t, ctx, B, big ? midOf(B, wb) : wb, name)); }
    const found = await search(t, d0, (x, d) => genDef(x, d, ctx, B, name), async x => diagDef(x, ctx, B, name), 12, ctx.stale);
    const cands = found.slice(0, 3).map(n => ({ fixed: n.t, why: n.edits[0].why + (n.edits.length > 1 ? ` (+${n.edits.length - 1} düzeltme)` : ''), preview: n.d.res ? cmdPreview(n.d.res) : '' }));
    const loc = found[0] ? locOf(t, found[0].t) : d0.line ? (l => [l.s + /^\s*/.exec(l.text)[0].length, l.e])(lineSpan(t, d0.line)) : null;
    return fin({ level: 'error', msg: (d0.line ? 'Satır ' + d0.line + ': ' : '') + d0.msg, span: loc, word: loc ? t.slice(loc[0], loc[1]) : '', cands, line: d0.line });
  }
  const like = cmdLike(t, wb); if (!like) return null;
  let d0 = await diagCmd(t, ctx, B);
  if (!d0.ok && B.rows > LIM) { const r = await tryRun(fullCopy(wb), t, ctx); if (runOk(r)) d0 = { ok: true, res: r }; }
  if (d0.ok) {
    // 5000+ satır: niyet denetimi ilk 5000 satırlık kopyada (hız bütçesi); "hiç / hepsi" iddiası asıl kitapta doğrulanır
    const wbI = big ? midOf(B, wb) : wb;
    const res = big ? await tryRun(fullCopy(wbI), t, ctx) : d0.trimmed ? await tryRun(fullCopy(wb), t, ctx) : d0.res;
    return fin(await intentCmd(t, ctx, B, res, wbI, big ? wb : null));
  }
  const found = await search(t, d0, (x, d) => genCmd(x, d, ctx, B), x => diagCmd(x, ctx, B), MAXRUN, ctx.stale);
  if (!found.length && like < 2) return null;
  const cands = [];
  for (const n of found.slice(0, 3)) {
    let res = n.d.res; if (B.rows > LIM && !big) res = await tryRun(fullCopy(wb), n.t, ctx);
    if (!runOk(res)) continue;
    cands.push({ fixed: n.t, why: n.edits[0].why + (n.edits.length > 1 ? ` (+${n.edits.length - 1} düzeltme)` : ''), preview: big ? '' : cmdPreview(res) });
  }
  const loc = cands[0] ? locOf(t, cands[0].fixed) : locate(t, d0, ctx, B).span;
  const rep = { level: 'error', msg: d0.msg, span: loc, word: loc ? t.slice(loc[0], loc[1]) : '', cands };
  if (!cands.length) { const w = locate(t, d0, ctx, B); rep.span = w.span; rep.word = w.word; const nw = w.word ? near(w.word, vocab().startPool.concat(vocab().kwPool), 2.5)[0] : null; rep.entry = nw ? entryOf(nw.v) : entryFor('command', t); rep.nearest = nw ? nw.v : null; }
  return fin(rep);
}
// altı çizilecek ilk yer: sözcük farkında silinen / değişen ilk parça; yalnız ekleme varsa ekleme noktası
function locOf(a, b) { const d = diff(a, b); if (d.a.length) return d.a[0]; const p = spanOf(a, b)[0]; return [p, p]; }
// değişen bölge: ortak önek / sonek dışı (altı çizilecek yer)
function spanOf(a, b) {
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  let s = i, e = a.length - j; const w = /[\p{L}\p{N}_]/u, alpha = /^[\p{L}\p{N}_!$:]+$/u.test(b.slice(i, b.length - j));
  if (s < e || alpha) { while (s > 0 && w.test(a[s - 1])) s--; while (e < a.length && w.test(a[e])) e++; }
  return [s, Math.max(s, e)];
}
// sözcük düzeyinde fark: { a: [[s,e]], b: [[s,e]] } (a'da silinen / değişen, b'de eklenen)
function diff(a, b) {
  const tk = s => { const o = []; const re = /"[^"]*"?|\s+|[\p{L}\p{N}_$]+|./gsu; let m; while ((m = re.exec(s))) o.push({ v: m[0], s: m.index, e: m.index + m[0].length }); return o; };
  const A = tk(a), Bt = tk(b), n = A.length, m = Bt.length;
  if (n * m > 40000) { const sp = spanOf(a, b), j = a.length - sp[1]; return { a: [sp], b: [[sp[0], b.length - j]] }; }
  const L = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i].v === Bt[j].v ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ra = [], rb = []; let i = 0, j = 0;
  const push = (arr, x) => { if (/^\s+$/.test(x.v)) return; const l = arr[arr.length - 1]; if (l && x.s - l[1] <= 1) l[1] = x.e; else arr.push([x.s, x.e]); };
  while (i < n && j < m) { if (A[i].v === Bt[j].v) { i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) push(ra, A[i++]); else push(rb, Bt[j++]); }
  while (i < n) push(ra, A[i++]); while (j < m) push(rb, Bt[j++]);
  return { a: ra, b: rb };
}
// hızlı (eşzamanlı) yol: metin komuta çevrilebiliyor mu (rozet / Enter kararı için). Doğrulama ucuzdur (isCommand), gösterilen öneri yine check() ile çalıştırılarak doğrulanır.
function quickFix(text, wb) {
  try {
    const t = String(text || '').trim(); if (!wb || !t || cmdLike(t, wb) === 0) return null;
    const B = bookOf(wb), ctx = { si: wb.active };
    const key = 'q\u0001' + t; if (B.cache.has(key)) return B.cache.get(key);
    let out = null;
    if (!cheapDiag(t, B).ok) {
      const seen = new Set([t]); let front = [{ t, d: cheapDiag(t, B) }], n = 0;
      for (let depth = 0; depth < 3 && front.length && !out; depth++) {
        const next = [];
        for (const nd of front) { for (const ed of genCmd(nd.t, nd.d, ctx, B).sort((a, b) => a.cost - b.cost).slice(0, 5)) { const t2 = nd.t.slice(0, ed.s) + ed.ins + nd.t.slice(ed.e); if (seen.has(t2)) continue; seen.add(t2); if (n++ > 9) break; const d2 = cheapDiag(t2, B); if (d2.ok) { out = t2; break; } next.push({ t: t2, d: d2 }); } if (out) break; }
        front = next.slice(0, 3);
      }
    }
    B.cache.set(key, out); return out;
  } catch (e) { return null; }
}
async function suggest(text, ctx) { const r = await check(text, ctx); return r ? r.cands.map(c => Object.assign({ span: r.span, entry: r.entry }, c)) : []; }

// ================= arayüz: öneri kartı + girdiye bağlı şerit (yalnız tarayıcı) =================
const HAS_DOM = typeof document !== 'undefined';
const escH = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function marked(text, ranges, ins) {
  let out = '', p = 0;
  for (const [s0, e0] of (ranges || []).slice().sort((a, b) => a[0] - b[0])) {
    const s = Math.max(p, Math.min(s0, text.length)), e = Math.max(s, Math.min(e0, text.length));
    out += escH(text.slice(p, s));
    out += s === e ? '<mark class="xf-bad xf-gap" aria-label="eksik">&#8203;</mark>' : `<${ins ? 'ins' : 'mark'} class="${ins ? 'xf-new' : 'xf-bad'}">${escH(text.slice(s, e))}</${ins ? 'ins' : 'mark'}>`;
    p = e;
  }
  return out + escH(text.slice(p));
}
// çok satırlı metinde (def) yalnız değişen satırlar gösterilir
function excerpt(a, b) {
  if (!/\n/.test(a) && !/\n/.test(b || '')) return { a, b, off: 0, offB: 0 };
  const A = a.split('\n'), Bl = (b == null ? a : b).split('\n');
  let i = 0; while (i < A.length - 1 && i < Bl.length - 1 && A[i] === Bl[i]) i++;
  let j = 0; while (j < A.length - 1 - i && j < Bl.length - 1 - i && A[A.length - 1 - j] === Bl[Bl.length - 1 - j]) j++;
  const off = A.slice(0, i).join('\n').length + (i ? 1 : 0), offB = Bl.slice(0, i).join('\n').length + (i ? 1 : 0);
  return { a: A.slice(i, A.length - j).join('\n'), b: Bl.slice(i, Bl.length - j).join('\n'), off, offB, line: i + 1 };
}
// rep → kart. o: { sel, onFix(c), onPick(i), onHelp(), onDismiss(), onClose(), fixLabel, noHelp }
function card(rep, o) {
  o = o || {}; const h = G.UI.h, warn = rep.level === 'warn';
  const sel = Math.min(o.sel || 0, Math.max(0, rep.cands.length - 1)), c0 = rep.cands[sel];
  const root = h('div', { class: 'xf-card xf-' + rep.level, role: 'group', 'aria-label': warn ? 'Şüpheli sonuç' : 'Hata ve düzeltme önerisi' });
  if (!o.noHead || warn) root.append(h('div', { class: 'xf-h' }, h('span', { class: 'xf-i', 'aria-hidden': 'true', text: warn ? '?' : '!' }), h('span', { class: 'xf-why', text: warn ? rep.msg : c0 ? c0.why : rep.msg })));
  else if (c0) root.append(h('div', { class: 'xf-h xf-h2' }, h('span', { class: 'xf-why', text: c0.why })));
  if (warn && c0 && c0.why && rep.msg.indexOf(c0.why) < 0) root.append(h('div', { class: 'xf-h xf-h2' }, h('span', { class: 'xf-why', text: c0.why })));
  const ex = excerpt(rep.text, c0 ? c0.fixed : null);
  const dd = c0 ? diff(ex.a, ex.b) : null;
  const badR = dd ? (dd.a.length ? dd.a : [[spanOf(ex.a, ex.b)[0], spanOf(ex.a, ex.b)[0]]]) : rep.span ? [[rep.span[0] - ex.off, rep.span[1] - ex.off]] : [];
  root.append(h('div', { class: 'xf-row' }, h('small', { class: 'xf-lb', text: ex.line ? 'Yazdığınız (satır ' + ex.line + ')' : 'Yazdığınız' }), h('code', { class: 'xf-code xf-old', html: marked(ex.a, badR, false) })));
  if (rep.cands.length) {
    const lst = h('div', { class: 'xf-opts', role: 'listbox', 'aria-label': warn ? 'Şunu mu yapmak istediniz?' : 'Şunu mu demek istediniz?' });
    rep.cands.forEach((c, i) => {
      const e2 = excerpt(rep.text, c.fixed), d2 = diff(e2.a, e2.b);
      const pv = c.now != null && c.preview ? 'şimdi ' + c.now + ' · önerilen ' + c.preview.replace(/^→\s*/, '') : c.preview || '';
      const b = h('button', { type: 'button', class: 'xf-opt' + (i === sel ? ' on' : ''), role: 'option', 'aria-selected': i === sel ? 'true' : 'false', title: 'Bunu çubuğa yaz (çalıştırmaz)', onmousedown: e => e.preventDefault(), onclick: () => (o.onPick ? o.onPick(i) : o.onFix && o.onFix(c)) },
        h('code', { class: 'xf-code xf-fixed', html: marked(e2.b, d2.b.length ? d2.b : [], true) }), pv ? h('small', { class: 'xf-pv', text: pv }) : null);
      lst.append(b);
    });
    root.append(h('div', { class: 'xf-row' }, h('small', { class: 'xf-lb', text: warn ? 'Şunu mu yapmak istediniz?' : 'Şunu mu demek istediniz?' }), lst));
  } else if (!warn) {
    root.append(h('div', { class: 'xf-none' }, 'Şurası anlaşılmadı: ', h('code', { text: rep.word || rep.text.trim().split(/\s+/)[0] || '' }), rep.nearest ? h('span', null, ' · en yakın sözcük: ', h('b', { text: rep.nearest })) : null, '. Düzeltme önerisi yok; nasıl yazıldığına bakın.'));
  }
  const btn = (txt, cls, f, title) => h('button', { type: 'button', class: 'xp-btn sm ' + cls, title: title || null, onmousedown: e => e.preventDefault(), onclick: f }, txt);
  const acts = h('div', { class: 'xf-acts' });
  const short = (() => { if (!c0) return ''; const e2 = excerpt(rep.text, c0.fixed), d2 = diff(e2.a, e2.b); const t = d2.b.map(([s, e]) => e2.b.slice(s, e)).join(' … ').trim(); return t && t.length <= 24 && !/\n/.test(t) ? t : ''; })();
  if (c0 && o.onFix) acts.append(btn(o.fixLabel || (short ? 'Düzelt: ' + short : 'Düzelt'), 'primary xf-fix xb-fix xp-fix', () => o.onFix(rep.cands[root._sel != null ? root._sel : sel]), 'Düzeltilmiş metni çubuğa yazar; çalıştırmaz (Ctrl+.) · Ctrl+Z geri alır'), o.fixLabel ? '' : h('kbd', { class: 'xf-kbd', text: 'Ctrl+.' }));
  if (rep.cands.length > 1) acts.append(h('small', { class: 'xf-tip', text: 'Alt+↑↓ seç' }));
  if (!o.noHelp && o.onHelp) acts.append(btn('Nasıl yazılır?', 'xf-help', o.onHelp, 'Bilgi: sizin yazdığınız yanlış → doğru ve iki sonucun ön izlemesi (F1)'));
  if (warn && o.onDismiss) acts.append(btn('Bu sefer sorma', 'xf-dis', o.onDismiss));
  if (o.onClose) acts.append(h('button', { type: 'button', class: 'xp-ib xf-x', 'aria-label': 'Kapat (Esc)', title: 'Kapat (Esc)', text: '×', onmousedown: e => e.preventDefault(), onclick: o.onClose }));
  root.append(acts);
  root._sel = sel;
  return root;
}
let srLive = null;
function announce(t) { if (!HAS_DOM) return; if (!srLive || !srLive.isConnected) { srLive = document.createElement('div'); srLive.className = 'xf-sr'; srLive.setAttribute('aria-live', 'polite'); srLive.setAttribute('role', 'status'); document.body.append(srLive); } srLive.textContent = ''; setTimeout(() => { srLive.textContent = t; }, 30); }
// girdiye bağlı şerit: yazarken susar; Enter'dan sonra / kısa duraklamada (yalnız gerçekten hata ya da şüpheli sonuç varsa) çıkar.
// o: { mode?: 'def', mount?: el (sabit yer), active?: () => bool, cell?: () => {r,c} }
const ATT = new Set();
function attach(input, host, o) {
  if (!HAS_DOM || !input || !G.UI) return null;
  if (input._xf) try { input._xf.detach(); } catch (e) { }
  o = Object.assign({}, o || {});
  const S = { rep: null, shown: false, sel: 0, T1: 0, T2: 0, gen: 0, hide: new Set(), undo: null };
  const box = G.UI.h('div', { class: 'xf-strip ' + (o.mount ? 'xf-static' : 'xf-float'), role: 'region', 'aria-label': 'Düzeltme önerisi' });
  const safe = f => { try { return f(); } catch (e) { return null; } };
  const active = () => { const a = document.activeElement; if (o.active && o.active()) return true; return a === input || (input._xb && input._xb.el && input._xb.el.contains(a)); };
  const blokOpen = () => { const xb = input._xb; const st = xb && xb.state ? safe(() => xb.state()) : null; return st && st.open && o.mode !== 'def' ? xb : null; };
  function ctxFor(t) {
    const wb = host.wb(), si = host.si ? host.si() : wb.active; const a = safe(() => host.activeCell && host.activeCell());
    const cell = (o.cell && safe(o.cell)) || (a && a.r != null ? { r: a.r, c: a.c } : null);
    return { wb, si, cell, active: a && a.r != null ? { r: a.r, c: a.c } : null, mode: o.mode, caret: input.selectionStart, stale: () => input.value !== t };
  }
  function place() {
    if (o.mount || !box.isConnected || box.parentNode !== document.body) return;
    const r = input.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
    const w = Math.min(Math.max(r.width, 300), 680, vw - 12);
    box.style.width = w + 'px'; box.style.left = Math.max(6, Math.min(r.left, vw - w - 6)) + 'px';
    const hh = box.offsetHeight || 120, below = vh - r.bottom - 8;
    // formül yardımcısı (imza kutusu) girdinin altındaysa şerit üste geçer (yer varsa): ikisi üst üste binmez
    const fx = document.querySelector('.fxac'), fr = fx ? fx.getBoundingClientRect() : null, fxBelow = !!(fr && fr.height && fr.top >= r.bottom - 2);
    let down = below >= hh || below >= r.top; if (fxBelow && r.top - 8 >= hh) down = false;
    if (down) { box.style.top = (r.bottom + 6 + (fxBelow ? fr.height + 4 : 0)) + 'px'; box.style.bottom = 'auto'; }
    else { box.style.top = 'auto'; box.style.bottom = (vh - r.top + 6) + 'px'; }
  }
  function mount() {
    if (!S.shown) return;
    if (o.mount) { if (box.parentNode !== o.mount) o.mount.append(box); return; }
    const xb = blokOpen();
    if (xb) { box.classList.remove('xf-float'); if (xb.paintErr) xb.paintErr(); if (box.isConnected) return; }
    box.classList.add('xf-float'); box.style.cssText = ''; if (box.parentNode !== document.body) document.body.append(box); place();
  }
  function render() {
    box.innerHTML = '';
    if (!S.rep) return;
    box.append(card(S.rep, { sel: S.sel, onFix: apply, onPick: i => { S.sel = i; apply(S.rep.cands[i]); }, onHelp: () => help(), onDismiss: dismiss, onClose: dismiss }));
  }
  function show(rep) {
    const same = S.shown && S.rep && S.rep.text === rep.text && S.rep.level === rep.level;
    S.rep = rep; if (!same) S.sel = 0; S.shown = true; render(); mount();
    if (!same) announce((rep.level === 'warn' ? 'Sonuç şüpheli: ' + rep.msg : 'Hata: ' + (rep.cands[0] ? rep.cands[0].why : rep.msg)) + (rep.cands[0] ? ' Öneri: ' + rep.cands[0].fixed + '. Ctrl+nokta ile düzelt.' : ''));
  }
  function hide() {
    if (!S.shown && !box.isConnected) return;
    S.shown = false; S.rep = null; const inB = !!(box.parentNode && box.parentNode.closest && box.parentNode.closest('.xb-root'));
    box.remove(); box.innerHTML = '';
    if (inB) { const xb = input._xb; if (xb && xb.paintErr) safe(() => xb.paintErr()); }
  }
  function typing(rep, t) {
    const p = input.selectionStart == null ? t.length : input.selectionStart;
    if (p < t.trimEnd().length || !/[\p{L}\p{N}_]$/u.test(t)) return false;   // son karakter sözcük değilse (boşluk, `)`, `"`) kullanıcı o parçayı bitirmiştir
    return !rep.span || rep.span[1] >= t.trimEnd().length - 1;
  }
  async function go(long) {
    const t = input.value; if (!t.trim() || (!o.mount && !active())) return;
    if (S.hide.has(t)) return;
    const gen = ++S.gen; let rep = null;
    try { rep = await check(t, ctxFor(t)); } catch (e) { rep = null; }
    if (gen !== S.gen || input.value !== t) return;
    if (!rep || S.hide.has(t)) { if (S.shown) hide(); return; }
    if (!rep.cands.length && !long) return;            // önerisiz uyarı / anlaşılmayan: ancak uzun duraklamada
    if (!long && typing(rep, t)) return;               // kullanıcı hâlâ o sözcüğü yazıyor
    show(rep);
  }
  function schedule(now) {
    clearTimeout(S.T1); clearTimeout(S.T2);
    const t = input.value;
    if (S.shown && S.rep && S.rep.text !== t) hide();
    if (!t.trim()) return;
    if (now) { go(true); return; }
    S.T1 = setTimeout(() => go(false), 900); S.T2 = setTimeout(() => go(true), 2600);
  }
  function setVal(v) {
    try { input.focus({ preventScroll: true }); } catch (e) { }
    let done = false;
    try { input.setSelectionRange(0, input.value.length); done = document.execCommand('insertText', false, v); } catch (e) { done = false; }
    if (!done || input.value !== v) { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); }
    try { input.setSelectionRange(v.length, v.length); } catch (e) { }
    return done;
  }
  function apply(c) {
    if (!c) return;
    const before = input.value;
    hide(); const native = setVal(c.fixed);
    S.undo = native ? null : { from: c.fixed, to: before };
    if (o.onApply) safe(() => o.onApply(c.fixed));
    if (o.mode !== 'def' && input._xb && (c.fixed[0] !== '=' || /\sto\s/i.test(c.fixed))) safe(() => { if (!input._xb.state().open) input._xb.open(); });
    const pv = c.preview ? ' (' + c.preview.replace(/^→\s*/, '→ ') + ')' : '';
    if (G.UI.toast) G.UI.toast('✓ Düzeltildi' + pv + ' — ' + (o.mode === 'def' ? 'kod kutusuna yazıldı' : 'Enter ile uygulayın') + ' · Ctrl+Z geri alır');
    announce('Düzeltildi: ' + c.fixed);
  }
  function dismiss() { S.hide.add(input.value); hide(); announce('Öneri kapatıldı'); }
  async function help(fallback) {
    let rep = S.rep; if (fallback && fallback.nodeType) fallback = null;
    if (!rep && input.value.trim()) { try { rep = await check(input.value, ctxFor(input.value)); } catch (e) { rep = null; } }
    const XP = G.XP; if (!XP || !XP.info) return;
    hide();
    XP.info(host, rep ? { focus: rep.entry, mine: { rep, sel: S.sel, apply: c => apply(c), host, cell: ctxFor(input.value).cell } } : (fallback || {}));
  }
  const onInput = () => { S.undo = null; schedule(false); };
  const onKey = e => {
    if (e.isComposing) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && !e.altKey && (e.key === '.' || e.code === 'Period')) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (S.shown && S.rep && S.rep.cands.length) apply(S.rep.cands[S.sel]);
      else { const t = input.value; S.hide.delete(t); const g = ++S.gen; check(t, ctxFor(t)).then(rep => { if (g !== S.gen || input.value !== t) return; if (rep && rep.cands.length) apply(rep.cands[0]); else if (rep) show(rep); else announce('Düzeltilecek bir şey bulunmadı'); }).catch(() => { }); }
      return;
    }
    if (ctrl && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z') && S.undo && input.value === S.undo.from) { e.preventDefault(); e.stopImmediatePropagation(); const u = S.undo; S.undo = null; setVal(u.to); return; }
    if (!S.shown || !S.rep) { if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !ctrl && o.mode !== 'def') { clearTimeout(S.T1); clearTimeout(S.T2); S.gen++; } return; }
    const n = S.rep.cands.length;
    if (e.altKey && !ctrl && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && n > 1) { e.preventDefault(); e.stopImmediatePropagation(); S.sel = (S.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; render(); mount(); announce(S.rep.cands[S.sel].fixed); return; }
    if (e.key === 'Escape') { if (document.querySelector('.xp-ac.show, .fxac')) return; e.preventDefault(); e.stopImmediatePropagation(); dismiss(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !ctrl && o.mode !== 'def') { clearTimeout(S.T1); clearTimeout(S.T2); S.gen++; hide(); }
  };
  const onBlur = () => setTimeout(() => { if (o.mount || active()) return; const a = document.activeElement; if (box.contains(a)) return; clearTimeout(S.T1); clearTimeout(S.T2); if (S.shown && !blokOpen()) hide(); }, 200);
  const onWin = () => { if (S.shown) place(); };
  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKey, true);
  // klasik: hücrenin içinde yazılırken (odak hücre düzenleyicisinde) de Ctrl+. / Alt+↑↓ / Esc şeride gider
  const onDocKey = e => { if (e.target === input || !o.active || !S.shown || (G.UI.topDialog && G.UI.topDialog())) return; if (!safe(o.active)) return; const a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA)$/.test(a.nodeName) || a.closest('.xp-panel, .xb-root, .xf-strip')) return; onKey(e); };
  document.addEventListener('keydown', onDocKey, true);
  input.addEventListener('blur', onBlur);
  addEventListener('resize', onWin); addEventListener('scroll', onWin, true); addEventListener('xbplace', onWin);
  const api = {
    box, schedule, help, apply: i => S.rep && apply(S.rep.cands[i || 0]),
    has: () => S.shown && !!S.rep, rep: () => S.rep,
    relocate: () => { if (S.shown) mount(); },
    hide, dismiss,
    detach() { hide(); ATT.delete(api); input.removeEventListener('input', onInput); input.removeEventListener('keydown', onKey, true); document.removeEventListener('keydown', onDocKey, true); input.removeEventListener('blur', onBlur); removeEventListener('resize', onWin); removeEventListener('scroll', onWin, true); removeEventListener('xbplace', onWin); if (input._xf === api) input._xf = null; }
  };
  input._xf = api; ATT.add(api);
  return api;
}
// F1: odaktaki girdinin önerisi (Bilgi "sizin yazdığınız" bölümü için)
function mine(el) { const a = el || (HAS_DOM ? document.activeElement : null); return a && a._xf ? a._xf : null; }

const API = { isolate, check, suggest, quickFix, cmdLike, diff, spanOf, dist, near, vocab, card, attach, mine, _book: bookOf };
G.XFIX = API;
})(typeof window !== 'undefined' ? window : globalThis);
