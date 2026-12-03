// Excello dosya işlemleri: xlsx/xlsm/xltx (ExcelJS), xls/ods/csv/numbers (SheetJS), PDF (js/pdf.js: indir / aç; ayrıca yazdır)
(function (G) {
'use strict';
const X = G.XF, M = G.XM;
const loaded = {};
function loadScript(src) {
  if (loaded[src]) return loaded[src];
  return loaded[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete loaded[src]; rej(new Error(src + ' yüklenemedi')); }; document.head.append(s); });
}
const needExcelJS = () => G.ExcelJS ? Promise.resolve() : loadScript('vendor/exceljs.min.js');
const needSheetJS = () => G.XLSX ? Promise.resolve() : loadScript('vendor/xlsx.full.min.js');

const FORMATS = {
  xlsx: { ext: 'xlsx', name: 'Excel Çalışma Kitabı (.xlsx)', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  xltx: { ext: 'xltx', name: 'Excel Şablonu (.xltx)', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.template' },
  xlsm: { ext: 'xlsm', name: 'Excel Makrolu (.xlsm)', mime: 'application/vnd.ms-excel.sheet.macroEnabled.12' },
  xls: { ext: 'xls', name: 'Excel 97-2003 (.xls)', mime: 'application/vnd.ms-excel' },
  xlt: { ext: 'xlt', name: 'Excel 97-2003 Şablonu (.xlt)', mime: 'application/vnd.ms-excel' },
  ods: { ext: 'ods', name: 'OpenDocument (.ods)', mime: 'application/vnd.oasis.opendocument.spreadsheet' },
  csv: { ext: 'csv', name: 'CSV (noktalı virgül)', mime: 'text/csv' },
  json: { ext: 'json', name: 'JSON (.json)', mime: 'application/json' },
  pdf: { ext: 'pdf', name: 'PDF (.pdf)', mime: 'application/pdf' },
};
const OPEN_ACCEPT = '.xlsx,.xlsm,.xltx,.xltm,.xls,.xlt,.xlsb,.ods,.fods,.csv,.tsv,.txt,.numbers,.excello,.json,.pdf';

// ---------- Tema renkleri ----------
const THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47'];
const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99', '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];
function tint(hex, t) {
  let [r, g, b] = [0, 2, 4].map(i => parseInt(hex.substr(i, 2), 16));
  const f = v => t < 0 ? v * (1 + t) : v + (255 - v) * t;
  return '#' + [r, g, b].map(v => Math.round(f(v)).toString(16).padStart(2, '0')).join('');
}
function colorOf(c) {
  if (!c) return null;
  if (c.argb) { const a = c.argb.length === 8 ? c.argb.slice(2) : c.argb; return '#' + a.toLowerCase(); }
  if (c.theme != null) { const b = THEME[c.theme]; return b ? tint(b, c.tint || 0) : null; }
  if (c.indexed != null) { if (c.indexed === 64 || c.indexed === 65) return null; const b = INDEXED[c.indexed]; return b ? '#' + b.toLowerCase() : null; }
  return null;
}
const argb = c => c ? { argb: 'FF' + c.replace('#', '').toUpperCase().padStart(6, '0').slice(-6) } : undefined;
const BSTY = { thin: 'thin', hair: 'thin', dotted: 'dashed', dashDot: 'dashed', dashDotDot: 'dashed', dashed: 'dashed', medium: 'medium', mediumDashed: 'medium', mediumDashDot: 'medium', mediumDashDotDot: 'medium', slantDashDot: 'medium', thick: 'thick', double: 'thick' };

function styleFromExcel(st) {
  if (!st) return null; const s = {};
  const f = st.font;
  if (f) { if (f.bold) s.b = 1; if (f.italic) s.i = 1; if (f.underline) s.u = 1; if (f.strike) s.st = 1; if (f.size && f.size !== 11) s.fs = f.size; const fc = colorOf(f.color); if (fc && fc !== '#000000') s.fc = fc; }
  const fl = st.fill;
  if (fl && fl.type === 'pattern' && fl.pattern && fl.pattern !== 'none') { const bg = colorOf(fl.fgColor) || colorOf(fl.bgColor); if (bg) s.bg = bg; }
  else if (fl && fl.type === 'gradient' && fl.stops && fl.stops[0]) { const bg = colorOf(fl.stops[0].color); if (bg) s.bg = bg; }
  const al = st.alignment;
  if (al) { if (al.horizontal && /left|center|right/.test(al.horizontal)) s.ha = al.horizontal.replace('centerContinuous', 'center'); if (al.vertical === 'top' || al.vertical === 'middle' || al.vertical === 'bottom') s.va = al.vertical; else if (al.vertical === 'center') s.va = 'middle'; if (al.wrapText) s.wrap = 1; }
  if (st.numFmt && !/^General$/i.test(st.numFmt)) s.nf = st.numFmt;
  const bd = st.border;
  if (bd) { const o = {}; for (const [k, n] of [['top', 't'], ['bottom', 'b'], ['left', 'l'], ['right', 'r']]) { const e = bd[k]; if (e && e.style) o[n] = { s: BSTY[e.style] || 'thin', c: colorOf(e.color) || '#000000' }; } if (Object.keys(o).length) s.bd = o; }
  return Object.keys(s).length ? s : null;
}
function styleToExcel(s) {
  const o = {};
  const font = {}; if (s.b) font.bold = true; if (s.i) font.italic = true; if (s.u) font.underline = true; if (s.st) font.strike = true; if (s.fs) font.size = s.fs; if (s.fc) font.color = argb(s.fc);
  if (Object.keys(font).length) o.font = Object.assign({ name: 'Calibri', size: 11 }, font);
  if (s.bg) o.fill = { type: 'pattern', pattern: 'solid', fgColor: argb(s.bg), bgColor: argb(s.bg) };
  if (s.ha || s.va || s.wrap) o.alignment = { horizontal: s.ha, vertical: s.va || (s.wrap ? 'top' : undefined), wrapText: !!s.wrap };
  if (s.nf) o.numFmt = s.nf;
  if (s.bd) { o.border = {}; for (const [n, k] of [['t', 'top'], ['b', 'bottom'], ['l', 'left'], ['r', 'right']]) if (s.bd[n]) o.border[k] = { style: s.bd[n].s === 'dashed' ? 'dashed' : s.bd[n].s, color: argb(s.bd[n].c || '#000000') }; }
  return o;
}
function imageDataURL(media) {
  const ext = media.extension === 'jpeg' ? 'jpeg' : media.extension;
  const mime = ext === 'jpg' ? 'image/jpeg' : 'image/' + ext;
  if (media.base64) return 'data:' + mime + ';base64,' + media.base64;
  if (!media.buffer) return null;
  const bytes = media.buffer instanceof Uint8Array ? media.buffer : new Uint8Array(media.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return 'data:' + mime + ';base64,' + btoa(binary);
}
const isDateNF = nf => X.isDateFormat(nf);
// gömülü resmin kısa parmak izi (grafik resmi mi, kullanıcının görseli mi ayırmak için; base64 metni üzerinden FNV-1a)
function imgHash(b64) { b64 = String(b64 || '').replace(/^data:[^,]*,/, ''); let h = 0x811c9dc5; for (let i = 0; i < b64.length; i++) { h ^= b64.charCodeAt(i); h = Math.imul(h, 0x01000193); } return b64.length + ':' + (h >>> 0).toString(36); }
// görselin özgün (doğal) boyutu: en-boy oranını Excel'e bozmadan yazmak için
const natCache = new Map();
function imgNatural(data) {
  if (natCache.has(data)) return natCache.get(data);
  const p = new Promise(res => { try { const im = new Image(); im.onload = () => res(im.naturalWidth > 0 && im.naturalHeight > 0 ? { w: im.naturalWidth, h: im.naturalHeight } : null); im.onerror = () => res(null); im.src = data; } catch (e) { res(null); } });
  if (natCache.size > 200) natCache.clear(); natCache.set(data, p); return p;
}
// Uygulamadaki çizimle aynı dikdörtgen (js/grid.js drawImages): kutu = w x h (yoksa bağlı hücre, 4 px pay); stretch değilse
// görsel kutuya ORANI KORUNARAK sığar ve ortalanır. Dönen: sayfa pikseli { x, y, w, h } — Excel'e bu yazılır (gerilmiş görünmez).
function imageBox(s, image, nat) {
  const px = (map, n, def, hid) => { let t = 0; for (let k = 0; k < n; k++) t += hid.has(k) ? 0 : (map[k] || def); return t; };
  const x0 = px(s.colW, image.col, 88, s.hiddenC), y0 = px(s.rowH, image.row, 26, s.hiddenR);
  const sized = image.w > 0 && image.h > 0, bw = sized ? image.w : (s.colW[image.col] || 88), bh = sized ? image.h : (s.rowH[image.row] || 26);
  if ((image.stretch && sized) || !nat) return { x: x0, y: y0, w: bw, h: bh };
  const pad = sized ? 0 : Math.min(4, bw / 4, bh / 4), k = Math.min((bw - pad * 2) / nat.w, (bh - pad * 2) / nat.h);
  if (!(k > 0)) return { x: x0, y: y0, w: bw, h: bh };
  const fw = nat.w * k, fh = nat.h * k; return { x: x0 + (bw - fw) / 2, y: y0 + (bh - fh) / 2, w: fw, h: fh };
}
const xmlText = s => String(s).replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-fA-F]+);/g, (m, k) => k === 'lt' ? '<' : k === 'gt' ? '>' : k === 'quot' ? '"' : k === 'apos' ? "'" : k === 'amp' ? '&' : String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : +k.slice(1)));
// Excel, BAŞKA SAYFAYA bakan liste doğrulamasını (lookup … with list) <x14:dataValidations> (extLst) içine yazar; ExcelJS onu okumaz.
// Küçük zip okuyucu (tarayıcının DecompressionStream'i): sayfa adı → [{ sqref, f, msg }]. Okunamazsa boş döner (zarar yok).
async function readX14(buf) {
  const out = new Map();
  try {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), td = new TextDecoder();
    let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) return out;
    const n = dv.getUint16(e + 10, true), ents = {}; let p = dv.getUint32(e + 16, true);
    for (let i = 0; i < n && p + 46 <= u8.length && dv.getUint32(p, true) === 0x02014b50; i++) {
      const nl = dv.getUint16(p + 28, true); ents[td.decode(u8.subarray(p + 46, p + 46 + nl))] = { m: dv.getUint16(p + 10, true), cs: dv.getUint32(p + 20, true), lo: dv.getUint32(p + 42, true) };
      p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    }
    const read = async name => {
      const en = ents[name]; if (!en) return null; const st = en.lo + 30 + dv.getUint16(en.lo + 26, true) + dv.getUint16(en.lo + 28, true), raw = u8.subarray(st, st + en.cs);
      if (en.m === 0) return td.decode(raw); if (en.m !== 8 || typeof DecompressionStream === 'undefined') return null;
      return await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    };
    const attr = (tag, k) => { const m = new RegExp('\\b' + k + '="([^"]*)"').exec(tag); return m ? xmlText(m[1]) : null; };
    const wbx = await read('xl/workbook.xml'), rels = await read('xl/_rels/workbook.xml.rels'); if (!wbx || !rels) return out;
    const tgt = {}; for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) tgt[attr(m[0], 'Id')] = attr(m[0], 'Target');
    for (const m of wbx.matchAll(/<sheet\b[^>]*>/g)) {
      const t = tgt[attr(m[0], 'r:id')]; if (!t) continue; const path = t[0] === '/' ? t.slice(1) : 'xl/' + t; const xml = await read(path);
      if (!xml || xml.indexOf('x14:dataValidation') < 0) continue; const list = [];
      for (const d of xml.matchAll(/<x14:dataValidation\b([^>]*)>([\s\S]*?)<\/x14:dataValidation>/g)) {
        if (attr(d[1], 'type') !== 'list') continue;
        const f = /<x14:formula1>\s*<xm:f>([\s\S]*?)<\/xm:f>/.exec(d[2]), q = /<xm:sqref>([\s\S]*?)<\/xm:sqref>/.exec(d[2]);
        if (f && q) list.push({ sqref: xmlText(q[1]).trim(), f: xmlText(f[1]).trim(), msg: attr(d[1], 'error') || '' });
      }
      if (list.length) out.set(attr(m[0], 'name'), list);
    }
  } catch (e) { console.warn('x14 doğrulama okunamadı', e); }
  return out;
}

// ---------- Okuma ----------
async function open(file) {
  const name = file.name || 'Dosya';
  const ext = (name.split('.').pop() || '').toLowerCase();
  const buf = await file.arrayBuffer();
  let wb;
  if (ext === 'excello' || ext === 'json') wb = readJSON(buf, ext);
  else if (ext === 'pdf') wb = await G.XPDF.read(buf);   // js/pdf.js: Excello PDF'i birebir, başka PDF'in tablosu
  else if (['xlsx', 'xlsm', 'xltx', 'xltm'].includes(ext)) {
    try { wb = await readExcelJS(buf); } catch (e) { console.warn('ExcelJS okuyamadı, SheetJS deneniyor', e); wb = await readSheetJS(buf, ext); }
  } else wb = await readSheetJS(buf, ext);
  wb.name = name.replace(/\.[^.]+$/, '');
  wb.format = ext === 'pdf' ? 'xlsx' : ['xlsx', 'xlsm', 'xltx', 'xls', 'xlt', 'ods', 'csv'].includes(ext) ? ext : (ext === 'xltm' ? 'xlsm' : 'xlsx');
  wb.trimEmpty(); wb.recalc(); wb.undoS = []; wb.redoS = []; wb.dirty = false;
  return wb;
}

// ---------- JSON ----------
// Kabul edilenler: Excello kitap JSON'u ({sheets:[{name,cells:[[k,v,f,s]...]}]}), nesne dizisi ([{Ürün:..,Adet:..}] -> başlıklı tablo),
// dizi dizisi ([[..],[..]]), sayfa adı -> dizi ({Ocak:[...], Şubat:[...]}), tek nesne ({a:1} -> anahtar/değer satırları)
function isBookJSON(o) { return o && typeof o === 'object' && !Array.isArray(o) && Array.isArray(o.sheets) && o.sheets.every(s => s && typeof s === 'object' && Array.isArray(s.cells)); }
function jsonCellValue(v) {
  if (v == null || v === '') return { v: null };
  if (typeof v === 'number' || typeof v === 'boolean') return { v };
  if (typeof v === 'string') {
    if (v.length > 1 && v[0] === '=') { try { const f = X.toStore(v.slice(1)); X.parse(f); return { f }; } catch (e) { } }
    if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(v)) { const d = X.parseDateLoose(v.replace('T', ' ').replace(/(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/, '')); if (d) return { v: d.v, nf: d.time ? 'dd.mm.yyyy hh:mm' : 'dd.mm.yyyy' }; }
    return { v };   // metin olduğu gibi (JSON'da sayı ayrı tiptedir; "00123" metin kalır)
  }
  return { v: JSON.stringify(v) };   // iç içe nesne/dizi: metin olarak
}
function sheetFromRows(name, rows) {
  const s = new M.Sheet(name);
  rows.forEach((row, r) => row.forEach((x, c) => { const p = jsonCellValue(x); if (p.v == null && p.f == null) return; s.cells.set(M.key(r, c), { v: p.v == null ? null : p.v, f: p.f || null, s: p.nf ? { nf: p.nf } : (r === 0 && row.__head ? { b: 1 } : null) }); }));
  return s;
}
function rowsFromArray(a) {
  if (!a.length) return [];
  if (a.every(x => Array.isArray(x))) return a;
  if (a.every(x => x && typeof x === 'object' && !Array.isArray(x))) {
    const keys = []; for (const o of a) for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k);
    const head = keys.slice(); head.__head = true;
    return [head].concat(a.map(o => keys.map(k => o[k] === undefined ? null : o[k])));
  }
  return a.map(x => Array.isArray(x) ? x : [x]);   // karışık / düz değer listesi: tek sütun
}
function bookFromData(o) {
  const wb = new M.Workbook(); wb.sheets = [];
  const used = new Set(); const nm = n => { let b = String(n || 'Sayfa').replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 31).trim() || 'Sayfa', x = b, i = 2; while (used.has(x.toLocaleUpperCase('tr-TR'))) x = b.slice(0, 27) + ' (' + i++ + ')'; used.add(x.toLocaleUpperCase('tr-TR')); return x; };
  if (Array.isArray(o)) wb.sheets.push(sheetFromRows(nm('Sayfa1'), rowsFromArray(o)));
  else if (o && typeof o === 'object') {
    const ks = Object.keys(o);
    if (ks.length && ks.every(k => Array.isArray(o[k]))) for (const k of ks) wb.sheets.push(sheetFromRows(nm(k), rowsFromArray(o[k])));
    else { const rows = [['Alan', 'Değer']]; rows[0].__head = true; for (const k of ks) rows.push([k, o[k]]); wb.sheets.push(sheetFromRows(nm('Sayfa1'), rows)); }
  } else wb.sheets.push(sheetFromRows(nm('Sayfa1'), [[o]]));
  if (!wb.sheets.length) wb.sheets.push(new M.Sheet('Sayfa1'));
  wb.trimEmpty(); wb.recalc(); return wb;
}
function readJSON(buf, ext) {
  let o;
  try { o = JSON.parse(decodeText(buf)); }
  catch (e) { throw new Error((ext === 'excello' ? 'Excello dosyası' : 'JSON dosyası') + ' okunamadı: biçim bozuk (' + (e.message || e) + ')'); }
  if (isBookJSON(o)) {
    try { return M.Workbook.fromJSON(o); } catch (e) { throw new Error('Çalışma kitabı JSON\'u okunamadı: ' + (e.message || e)); }
  }
  if (ext === 'excello') throw new Error('Excello dosyası okunamadı: çalışma kitabı bilgisi yok');
  return bookFromData(o);
}

function refToRange(ref) {
  const [a, b] = ref.replace(/\$/g, '').split(':'); const p = X.parseAddr(a), q = X.parseAddr(b || a);
  if (!p || !q) return null; return { r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) };
}
const rangeRef = g => X.addr(g.r1, g.c1) + (g.r2 !== g.r1 || g.c2 !== g.c1 ? ':' + X.addr(g.r2, g.c2) : '');

// Excel'e ifade (expression) olarak yazılan metin / boş / yinelenen kurallarını geri tanır: formül, kuralın sol üst hücresine
// bakıyorsa yerel türe döner (contains · notcontains · begins · ends · blank · notblank · dup · unique); değilse null (formül kalır)
function cfTextRule(f, g) {
  if (!f) return null;
  const S = '"((?:[^"]|"")*)"', C = '\\$?([A-Z]{1,3})\\$?(\\d+)';
  const un = s => s.replace(/""/g, '"'), unw = s => un(s).replace(/~([~*?])/g, '$1');
  const tl = (L, n) => !g || (X.colIndex(L) === g.c1 && +n - 1 === g.r1);
  const pats = [
    [new RegExp('^ISNUMBER\\(SEARCH\\(' + S + ',' + C + '\\)\\)$'), m => tl(m[2], m[3]) && { type: 'contains', a: unw(m[1]) }],
    [new RegExp('^NOT\\(ISERROR\\(SEARCH\\(' + S + ',' + C + '\\)\\)\\)$'), m => tl(m[2], m[3]) && { type: 'contains', a: unw(m[1]) }],
    [new RegExp('^AND\\(LEN\\(' + C + '\\)>0,ISERROR\\(SEARCH\\(' + S + ',' + C + '\\)\\)\\)$'), m => tl(m[1], m[2]) && m[1] === m[4] && m[2] === m[5] && { type: 'notcontains', a: unw(m[3]) }],
    [new RegExp('^ISERROR\\(SEARCH\\(' + S + ',' + C + '\\)\\)$'), m => tl(m[2], m[3]) && { type: 'notcontains', a: unw(m[1]) }],
    [new RegExp('^LEFT\\(' + C + ',LEN\\(' + S + '\\)\\)=' + S + '$'), m => tl(m[1], m[2]) && m[3] === m[4] && { type: 'begins', a: un(m[3]) }],
    [new RegExp('^RIGHT\\(' + C + ',LEN\\(' + S + '\\)\\)=' + S + '$'), m => tl(m[1], m[2]) && m[3] === m[4] && { type: 'ends', a: un(m[3]) }],
    [new RegExp('^LEN\\(TRIM\\(' + C + '\\)\\)=0$'), m => tl(m[1], m[2]) && { type: 'blank' }],
    [new RegExp('^LEN\\(TRIM\\(' + C + '\\)\\)>0$'), m => tl(m[1], m[2]) && { type: 'notblank' }],
    [new RegExp('^COUNTIF\\(\\$([A-Z]{1,3})\\$(\\d+):\\$([A-Z]{1,3})\\$(\\d+),' + C + '\\)(>1|=1)$'), m => g && X.colIndex(m[1]) === g.c1 && +m[2] - 1 === g.r1 && X.colIndex(m[3]) === g.c2 && +m[4] - 1 === g.r2 && tl(m[5], m[6]) && { type: m[7] === '>1' ? 'dup' : 'unique' }]
  ];
  for (const [re, fn] of pats) { const m = re.exec(f); if (m) { const o = fn(m); if (o) return o; } }
  return null;
}
async function readExcelJS(buf) {
  await needExcelJS();
  const ewb = new G.ExcelJS.Workbook(); await ewb.xlsx.load(buf);
  const x14 = await readX14(buf);
  const wb = new M.Workbook(); wb.sheets = [];
  let meta = null; const known = new Set(), imgRefs = new Map();   // görsel → dosyadaki boyutu (üstveri eşlemesi için)
  ewb.eachSheet(ws => {
    if (ws.name === '_excello') { try { let j = ''; for (let i = 1; i <= 400; i++) { const v = ws.getCell('A' + i).value; if (v == null || v === '') break; j += String(v); } meta = JSON.parse(j); } catch (e) { } return; }
    const s = new M.Sheet(ws.name); wb.sheets.push(s);
    // sütunlar
    const cc = ws.columnCount || 0;
    for (let c = 1; c <= Math.min(cc, 2000); c++) { const col = ws.getColumn(c); if (col.width) s.colW[c - 1] = Math.round(col.width * 7 + 5); if (col.hidden) s.hiddenC.add(c - 1); }
    const shared = {}, arrays = [];
    ws.eachRow({ includeEmpty: true }, (row, rn) => {
      const r = rn - 1;
      if (row.height) s.rowH[r] = Math.round(row.height * 4 / 3); if (row.hidden) s.hiddenR.add(r);
      row.eachCell({ includeEmpty: true }, (cell, cn) => {
        const c = cn - 1;
        if (cell.type === G.ExcelJS.ValueType.Merge) { const st = styleFromExcel(cell.style); if (st) s.cells.set(M.key(r, c), { v: null, f: null, s: st }); return; }
        let v = cell.value, f = null;
        if (v && typeof v === 'object' && !(v instanceof Date)) {
          if (v.formula != null || v.sharedFormula != null) {
            f = v.formula != null ? X.fromFile(v.formula) : null;   // _xlfn./_xlws./_xlpm. önekleri atılır
            if (f != null) shared[cell.address] = { f, r, c };
            if (v.shareType === 'array' && v.ref) arrays.push({ r, c, ref: v.ref });
            if (f == null && v.sharedFormula) { const m = shared[v.sharedFormula]; try { f = cell.formula ? X.fromFile(cell.formula) : (m ? X.shiftFormula(m.f, r - m.r, c - m.c) : null); } catch (e) { f = m ? X.shiftFormula(m.f, r - m.r, c - m.c) : null; } }
            v = v.result; if (v && typeof v === 'object' && !(v instanceof Date)) v = v.error ? X.E(v.error) : null;
          }
          else if (v.richText) v = v.richText.map(t => t.text).join('');
          else if (v.text != null) v = typeof v.text === 'object' && v.text.richText ? v.text.richText.map(t => t.text).join('') : v.text;
          else if (v.error) v = X.E(v.error);
          else v = null;
        }
        if (v instanceof Date) v = X.dateToSerial(v);
        if (X.isErr(v)) v = f ? null : v.code;
        const st = styleFromExcel(cell.style);
        if (v instanceof Date) v = X.dateToSerial(v);
        if (typeof v === 'number' && cell.type === G.ExcelJS.ValueType.Date && st && !st.nf) st.nf = 'dd.mm.yyyy';
        if (f) { try { X.parse(f); } catch (e) { f = null; } }
        if (v == null && f == null && !st) return;
        s.cells.set(M.key(r, c), { v: v == null ? null : v, f: f || null, s: st });
      });
    });
    for (const a of arrays) { const g = refToRange(a.ref); if (!g) continue; for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (r !== a.r || c !== a.c) { const k = M.key(r, c); const x = s.cells.get(k); if (x && x.f == null) { if (x.s) delete x.v; else s.cells.delete(k); } } }
    // birleştirmeler
    const merges = (ws.model && ws.model.merges) || [];
    for (const m of merges) { const g = refToRange(m); if (g) s.merges.push(g); }
    for (const image of ws.getImages()) {
      const media = ewb.getImage(image.imageId);
      const data = media && imageDataURL(media);
      const row = image.range && image.range.tl && Math.floor(image.range.tl.row);
      const col = image.range && image.range.tl && Math.floor(image.range.tl.col);
      if (data && Number.isInteger(row) && Number.isInteger(col) && row >= 0 && col >= 0) { const o = { row, col, data, ext: media.extension || 'png' }; s.images.push(o); imgRefs.set(o, image.range); }
    }
    // dondurma
    const vw = ws.views && ws.views[0];
    if (vw && vw.state === 'frozen') { s.freezeR = vw.ySplit || 0; s.freezeC = vw.xSplit || 0; }
    if (vw && vw.showGridLines === false) s.grid = false;
    // filtre
    if (ws.autoFilter) { const ref = typeof ws.autoFilter === 'string' ? ws.autoFilter : (ws.autoFilter.from && ws.autoFilter.to ? null : null); const g = ref && refToRange(ref); if (g) s.filter = Object.assign(g, { crit: {} }); }
    // Excel'in gerçek tabloları (Ekle > Tablo, ListObject) → adlı, sabit boyutlu tablo; süzgeç düğmesi varsa tablonun kendi süzgeci
    // (Excello üstverisi varsa aşağıda onunkiler geçerli olur)
    try {
      for (const T of ws.tables ? Object.values(ws.tables) : []) {
        const m = (T && (T.table || T.model)) || {}, g = refToRange(String(m.tableRef || '').replace(/\$/g, ''));
        if (!g || m.headerRow === false || !m.name || g.r2 <= g.r1) continue;
        const o = { name: String(m.displayName || m.name), r: g.r1, c: g.c1, w: g.c2 - g.c1 + 1, h: Math.max(1, g.r2 - g.r1 - (m.totalsRow ? 1 : 0)) };
        if (m.autoFilterRef || (m.columns || []).some(c => c && c.filterButton)) { o.filter = { crit: {}, colors: {} }; o.fr = []; }
        s.tables.push(o);
      }
    } catch (e) { }
    // veri doğrulama
    try {
      const dvm = ws.dataValidations && ws.dataValidations.model || {};
      let n = 0;
      for (const a in dvm) {
        if (n++ > 3000) break; const d = dvm[a]; const g = refToRange(a.split(' ')[0]); if (!g || !d) continue;
        const o = { range: g, msg: d.error || '' };
        if (d.type === 'list') { o.type = 'list'; const fm = (d.formulae && d.formulae[0]) || ''; if (/^".*"$/.test(fm)) o.items = fm.slice(1, -1).split(','); else o.src = fm; }
        else if (d.type === 'whole' || d.type === 'decimal' || d.type === 'date' || d.type === 'textLength') { o.type = d.type === 'textLength' ? 'textlen' : d.type; const a1 = parseFloat(d.formulae && d.formulae[0]), a2 = parseFloat(d.formulae && d.formulae[1]); if (d.operator === 'between' || !d.operator) { o.min = isNaN(a1) ? null : a1; o.max = isNaN(a2) ? null : a2; } else if (/greaterThan/.test(d.operator)) o.min = a1; else if (/lessThan/.test(d.operator)) o.max = a1; }
        else continue;
        // aynı kuralları birleştir
        const prev = s.dv.find(x => JSON.stringify({ ...x, range: 0 }) === JSON.stringify({ ...o, range: 0 }) && x.range.c1 === g.c1 && x.range.c2 === g.c2 && g.r1 <= x.range.r2 + 1 && g.r2 >= x.range.r1 - 1);
        if (prev) { prev.range.r1 = Math.min(prev.range.r1, g.r1); prev.range.r2 = Math.max(prev.range.r2, g.r2); } else s.dv.push(o);
      }
      for (const d of x14.get(ws.name) || []) for (const part of d.sqref.split(/\s+/)) {
        const g = refToRange(part); if (!g || s.dv.some(x => x.range.r1 <= g.r1 && x.range.r2 >= g.r2 && x.range.c1 <= g.c1 && x.range.c2 >= g.c2)) continue;
        const o = { range: g, msg: d.msg, type: 'list' }; if (/^".*"$/.test(d.f)) o.items = d.f.slice(1, -1).split(','); else o.src = d.f; s.dv.push(o);
      }
      // hücre hücre gelen parçaları sırala ve bitişik olanları birleştir
      const sig = x => JSON.stringify({ ...x, range: 0 }) + x.range.c1 + ':' + x.range.c2;
      s.dv.sort((a, b) => sig(a) < sig(b) ? -1 : sig(a) > sig(b) ? 1 : a.range.r1 - b.range.r1);
      s.dv = s.dv.reduce((out, x) => { const p = out[out.length - 1]; if (p && sig(p) === sig(x) && x.range.r1 <= p.range.r2 + 1) p.range.r2 = Math.max(p.range.r2, x.range.r2); else out.push(x); return out; }, []);
    } catch (e) { }
    // koşullu biçim
    try {
      for (const cfm of ws.conditionalFormattings || []) {
        const g = refToRange(String(cfm.ref).split(' ')[0]); if (!g) continue;
        for (const ru of cfm.rules || []) {
          const st = {}; if (ru.style) { const s2 = styleFromExcel(ru.style); if (s2) { if (s2.bg) st.bg = s2.bg; if (s2.fc) st.fc = s2.fc; if (s2.b) st.b = 1; } }
          const num = x => { const v = parseFloat(x); return isNaN(v) ? String(x || '').replace(/^"|"$/g, '') : v; };
          let o = null;
          if (ru.type === 'cellIs') { const map = { greaterThan: 'gt', lessThan: 'lt', greaterThanOrEqual: 'ge', lessThanOrEqual: 'le', between: 'between', equal: 'eq', notEqual: 'ne' }; if (map[ru.operator]) o = { type: map[ru.operator], a: num(ru.formulae && ru.formulae[0]), b: num(ru.formulae && ru.formulae[1]) }; }
          else if (ru.type === 'containsText' && (ru.operator === 'containsBlanks' || ru.operator === 'notContainsBlanks')) o = { type: ru.operator === 'containsBlanks' ? 'blank' : 'notblank' };
          else if (['containsText', 'notContainsText', 'beginsWith', 'endsWith'].includes(ru.type)) {
            // ExcelJS metin özniteliğini okumaz: metin formülden çıkarılır (NOT(ISERROR(SEARCH("x",A1))) · LEFT(A1,LEN("x"))="x" …)
            const ty = ru.type === 'notContainsText' || ru.operator === 'notContains' ? 'notcontains' : ru.type === 'beginsWith' || ru.operator === 'beginsWith' ? 'begins' : ru.type === 'endsWith' || ru.operator === 'endsWith' ? 'ends' : 'contains';
            const fx = ru.formulae && ru.formulae[0] ? cfTextRule(X.fromFile(String(ru.formulae[0]))) : null;
            const a = ru.text != null ? ru.text : fx ? fx.a : null;
            if (a != null) o = { type: ty, a };
          }
          else if (ru.type === 'timePeriod' && ru.timePeriod) o = { type: 'date', period: ru.timePeriod };
          else if (ru.type === 'colorScale') { const cs = (ru.color || []).map(colorOf); o = { type: 'scale', c1: cs[0], c2: cs.length > 2 ? cs[1] : null, c3: cs[cs.length - 1] }; }
          else if (ru.type === 'dataBar') o = { type: 'bar', color: colorOf(ru.color) || '#4f8ef7' };
          else if (ru.type === 'duplicateValues') o = { type: 'dup' };
          else if (ru.type === 'uniqueValues') o = { type: 'unique' };
          else if (ru.type === 'top10') { o = { type: ru.bottom ? 'bottom' : 'top', a: ru.rank || 10 }; if (ru.percent) o.pct = true; }
          else if (ru.type === 'aboveAverage') o = { type: ru.aboveAverage === false ? 'below' : 'above' };
          else if (ru.type === 'iconSet') { o = { type: 'icons' }; if (ru.iconSet && ru.iconSet !== '3Arrows') o.set = ru.iconSet; }
          else if (ru.type === 'expression' && ru.formulae && ru.formulae[0]) { const ff = X.fromFile(String(ru.formulae[0])); o = cfTextRule(ff, g) || { type: 'formula', formula: ff }; }
          if (o) { o.range = { ...g }; o.style = st; s.cf.push(o); }
        }
      }
    } catch (e) { }
  });
  if (meta && typeof meta.code === 'string') wb.code = meta.code;   // kullanıcının def metni (js/cmd.js)
  if (meta && meta.sheets) meta.sheets.forEach(ms => {
    const s = wb.sheets.find(x => x.name === ms.name); if (!s) return;
    s.charts = ms.charts || []; if (ms.cf && !s.cf.length) s.cf = ms.cf;
    if (Array.isArray(ms.tables)) s.tables = ms.tables.filter(t => t && typeof t.name === 'string' && t.r >= 0 && t.c >= 0 && t.w >= 1).map(t => {
      // adlı tablo: konum + sabit boyut (h) + görünüm (style) + kendi süzgeci (filter, gizli satırlar fr); eski kayıtta yalnız name/r/c/w
      const o = { name: t.name, r: t.r, c: t.c, w: t.w };
      if (t.h > 0) o.h = +t.h;
      if (t.style && typeof t.style === 'object') o.style = JSON.parse(JSON.stringify(t.style));
      if (t.filter && typeof t.filter === 'object') { o.filter = { crit: Object.assign({}, t.filter.crit || {}), colors: Object.assign({}, t.filter.colors || {}) }; o.fr = Array.isArray(t.fr) ? t.fr.filter(r => Number.isInteger(r) && r > t.r) : []; }
      return o;
    });
    if (Array.isArray(ms.lives)) s.lives = ms.lives.filter(L => L && typeof L.f === 'string' && typeof L.cmd === 'string' && typeof L.src === 'string' && L.r >= 0 && L.c >= 0);
    // kural sırası ve türleri tutuyorsa komut metni geri konur (Excel'de kural eklenip silindiyse dokunulmaz)
    // kural üstverisi (kaynak komut metni · canlı): Excel kaydederken kuralları alana göre yeniden sıralar → tür + alanla eşlenir,
    // hepsi eşlenirse Excello'daki sıra (öncelik) da geri kurulur; alanı olmayan eski kayıt sırayla eşlenir
    if (Array.isArray(ms.cfx) && ms.cfx.length === s.cf.length) {
      const gk = g => g ? [g.r1, g.c1, g.r2, g.c2].join(',') : '';
      let pairs = null;
      if (ms.cfx.every(x => !x || x.g)) {
        const used = new Set(); pairs = [];
        for (const x of ms.cfx) {
          if (!x) { pairs.push(null); continue; }
          const j = s.cf.findIndex((ru, k) => !used.has(k) && ru.type === x.t && gk(ru.range) === x.g);
          if (j < 0) { pairs = null; break; }
          used.add(j); pairs.push(j);
        }
        if (pairs && pairs.every(j => j != null)) s.cf = pairs.map(j => s.cf[j]);   // tam eşleşme: özgün sıra
        else if (pairs) { const left = s.cf.filter((ru, k) => !used.has(k)); s.cf = pairs.map(j => j == null ? left.shift() : s.cf[j]); }
        if (pairs) pairs = pairs.map((j, i) => j == null ? null : i);
      } else if (ms.cfx.every((x, i) => !x || x.t === s.cf[i].type)) pairs = ms.cfx.map((x, i) => x ? i : null);
      if (pairs) ms.cfx.forEach((x, i) => { if (x && pairs[i] != null) { const ru = s.cf[pairs[i]]; if (x.src) ru.src = x.src; if (x.live) ru.live = true; if (x.lo) ru.liveOf = x.lo; if (x.fl) ru.followLive = x.fl; } });
    }
    // grafikler dosyaya RESİM olarak da gömülür (Excel'de görünsün diye): geri okurken görsel sayılmaz, grafik üstveriden canlı gelir.
    // Tanıma: yazarken kaydedilen parmak izi (Excel resmi aynen saklar); o yoksa (eski dosya) grafik bağlantı hücresi + boyutu.
    if (s.charts.length && s.images.length) {
      const hs = new Set(ms.cimg || []), old = !ms.cimg, anchors = s.charts.map(ch => { const a = chartAnchor(s, ch); return { r: Math.floor(a.r + 1e-9), c: Math.floor(a.c + 1e-9), w: ch.w || 480, h: ch.h || 300 }; });
      s.images = s.images.filter(im => { if (hs.has(imgHash(im.data))) return false; const e = (imgRefs.get(im) || {}).ext; return !(old && im.ext === 'png' && anchors.some(a => a.r === im.row && a.c === im.col && e && Math.abs(e.width - a.w) < 2 && Math.abs(e.height - a.h) < 2)); });
    }
    // görselin modeli: bağlı hücre (row / col), kutu (w / h; yoksa hücreye sığar), açıklama (alt), serbest oran (stretch).
    // Dosyada görsel ORANI KORUNMUŞ dikdörtgeniyle durur (er / ec = o dikdörtgenin sol üst hücresi); model üstveriden geri kurulur.
    // Görsel Excel'de taşınmışsa (hücresi er / ec değilse) yeni yeri geçerlidir.
    const used = new Set();
    for (const mi of ms.images || []) {
      const er = mi.er != null ? mi.er : mi.row, ec = mi.ec != null ? mi.ec : mi.col, free = x => !used.has(x), sameK = x => !!mi.k && imgHash(x.data) === mi.k;
      const im = s.images.find(x => free(x) && sameK(x) && x.row === er && x.col === ec) || s.images.find(x => free(x) && sameK(x)) || (mi.k ? null : s.images.find(x => free(x) && x.row === er && x.col === ec));
      if (!im) continue; used.add(im); known.add(im);
      if (im.row === er && im.col === ec) { im.row = mi.row; im.col = mi.col; }
      if (mi.w > 0 && mi.h > 0) { im.w = mi.w; im.h = mi.h; if (mi.st) im.stretch = 1; }
      if (mi.alt) im.alt = mi.alt;
    }
  });
  // başka programın (Excel) dosyasındaki görseller: dosyadaki kutusuyla (gerili) gelir, tek hücreye sıkışmaz
  if (ewb.creator !== 'Excello') for (const s of wb.sheets) for (const im of s.images) {
    const g = imgRefs.get(im); if (!g || im.w || known.has(im)) continue; let w = 0, h = 0;
    if (g.ext && g.ext.width > 0 && g.ext.height > 0) { w = g.ext.width; h = g.ext.height; }
    else if (g.br && g.tl) {
      const pos = (map, v, def) => { const n = Math.floor(v); let t = 0; for (let k = 0; k < n; k++) t += map[k] || def; return t + (v - n) * (map[n] || def); };
      w = pos(s.colW, g.br.col, 88) - pos(s.colW, g.tl.col, 88); h = pos(s.rowH, g.br.row, 26) - pos(s.rowH, g.tl.row, 26);
    }
    if (w >= 4 && h >= 4 && isFinite(w) && isFinite(h)) { im.w = Math.round(w); im.h = Math.round(h); im.stretch = 1; }
  }
  if (!wb.sheets.length) wb.sheets.push(new M.Sheet('Sayfa1'));
  return wb;
}

function decodeText(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); }
  catch (e) { try { return new TextDecoder('windows-1254').decode(buf); } catch (e2) { return new TextDecoder('latin1').decode(buf); } }
}
// ---------- CSV / TSV / TXT ----------
// Ayraç sezgisi: ilk satırlarda (tırnak dışında) her satırda aynı sayıda geçen aday kazanır; eşitlikte ; > , > sekme > |
function sniffFS(txt, ext) {
  if (ext === 'tsv') return '\t';
  const cands = [';', ',', '\t', '|'], per = cands.map(() => []); let cnt = cands.map(() => 0), q = false, lines = 0, any = false;
  for (let i = 0; i <= txt.length && lines < 30; i++) {
    const ch = txt[i];
    if (ch === '"') q = !q;
    else if (!q && (ch === '\n' || ch === undefined)) { if (any) { cands.forEach((_, j) => per[j].push(cnt[j])); lines++; } cnt = cands.map(() => 0); any = false; }
    else if (!q) { if (ch !== '\r' && !/\s/.test(ch)) any = true; const j = cands.indexOf(ch); if (j >= 0) { cnt[j]++; any = true; } }
  }
  let best = ext === 'csv' ? ';' : '\t', bs = 0;
  cands.forEach((c, j) => {
    const a = per[j]; if (!a.length || !a[0]) return;
    const freq = {}; a.forEach(x => { if (x) freq[x] = (freq[x] || 0) + 1; });
    const mode = +Object.keys(freq).sort((x, y) => freq[y] - freq[x] || y - x)[0];
    const score = freq[mode] * 1000 + mode; if (score > bs) { bs = score; best = c; }
  });
  return best;
}
function parseDelimited(txt, FS) {
  const rows = []; let row = [], f = '', q = false, i = 0; const n = txt.length; let quoted = false;
  const endField = () => { row.push(quoted ? { q: f } : f); f = ''; quoted = false; };
  while (i < n) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; } f += ch; i++; continue; }
    if (ch === '"' && f === '' && !quoted) { q = true; quoted = true; i++; continue; }
    if (ch === FS) { endField(); i++; continue; }
    if (ch === '\r' || ch === '\n') { endField(); rows.push(row); row = []; if (ch === '\r' && txt[i + 1] === '\n') i++; i++; continue; }
    f += ch; i++;
  }
  if (f !== '' || quoted || row.length) { endField(); rows.push(row); }
  return rows;
}
// Ondalık sezgisi: "12,5" gibi değerler virgül, "12.5" gibi değerler nokta ondalık lehine oy verir (3 haneli kesirler binlik olabileceğinden sayılmaz)
function sniffDecimal(rows, FS) {
  let comma = 0, dot = 0;
  for (const row of rows) for (const x of row) {
    const t = (typeof x === 'string' ? x : x.q).trim(); if (t.length > 30) continue;
    let m;
    if ((m = /^[-+]?\d+,(\d+)$/.exec(t)) && m[1].length !== 3) comma++;
    else if (/^[-+]?\d{1,3}(\.\d{3})+,\d+$/.test(t)) comma++;
    else if ((m = /^[-+]?\d+\.(\d+)$/.exec(t)) && m[1].length !== 3) dot++;
    else if (/^[-+]?\d{1,3}(,\d{3})+\.\d+$/.test(t)) dot++;
  }
  if (comma !== dot) return comma > dot ? ',' : '.';
  return FS === ',' ? '.' : ',';
}
function textCellValue(t, dec) {
  if (t === '') return { v: null };
  if (t.length > 1 && t[0] === '=') { try { const f = X.toStore(t.slice(1)); X.parse(f); return { f }; } catch (e) { return { v: t }; } }
  const tt = t.trim();
  if (dec === '.' && !/^[-+]?0\d/.test(tt)) {
    if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(tt)) return { v: parseFloat(tt.replace(/,/g, '')), nf: /\./.test(tt) ? '#,##0.00' : '#,##0' };
    if (/^[-+]?(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?$/i.test(tt)) return { v: parseFloat(tt) };
  }
  return parseInput(t);
}
function readText(buf, ext, name) {
  const txt = decodeText(buf);
  const FS = sniffFS(txt, ext); const rows = parseDelimited(txt, FS); const dec = sniffDecimal(rows, FS);
  const wb = new M.Workbook(); const s = wb.sheets[0];
  rows.forEach((row, r) => row.forEach((x, c) => {
    const quoted = typeof x !== 'string'; const t = quoted ? x.q : x;
    const p = textCellValue(t, dec);
    if (p.v == null && p.f == null) return;
    s.cells.set(M.key(r, c), { v: p.v == null ? null : p.v, f: p.f || null, s: p.nf ? { nf: p.nf } : null });
  }));
  return wb;
}

async function readSheetJS(buf, ext) {
  const isText = ['csv', 'tsv', 'txt'].includes(ext);
  if (isText) return readText(buf, ext);
  await needSheetJS();
  const XL = G.XLSX;
  let xwb;
  xwb = XL.read(new Uint8Array(buf), { type: 'array', cellFormula: true, cellNF: true, cellStyles: true, cellDates: false });
  const wb = new M.Workbook(); wb.sheets = [];
  for (const sn of xwb.SheetNames) {
    const ws = xwb.Sheets[sn]; const s = new M.Sheet(sn); wb.sheets.push(s);
    if (!ws || !ws['!ref']) continue;
    for (const a in ws) {
      if (a[0] === '!') continue;
      const cell = ws[a]; const p = XL.utils.decode_cell(a);
      let v = cell.v, f = cell.f ? X.fromFile(cell.f) : null, st = null;
      if (cell.t === 'e') v = f ? null : (cell.w || '#N/A');
      if (cell.t === 'd' && v instanceof Date) v = X.dateToSerial(v);
      if (isText && typeof v === 'string') { const pi = parseInput(v); v = pi.v; if (pi.nf) st = { nf: pi.nf }; }
      if (cell.z && cell.z !== 'General' && typeof v === 'number') {
        let z = cell.z;
        // ODS tarih stilleri ayraçsız gelebiliyor; okunur bir biçime çevir
        if (ext === 'ods' && X.isDateFormat(z) && !/[./\-\s]/.test(z.replace(/"[^"]*"/g, ''))) z = v % 1 ? 'dd.mm.yyyy hh:mm' : 'dd.mm.yyyy';
        st = Object.assign(st || {}, { nf: z });
      }
      if (f) { try { X.parse(f); } catch (e) { f = null; } }
      if (v == null && !f) continue;
      s.cells.set(M.key(p.r, p.c), { v: v == null ? null : v, f, s: st });
    }
    (ws['!merges'] || []).forEach(m => s.merges.push({ r1: m.s.r, c1: m.s.c, r2: m.e.r, c2: m.e.c }));
    (ws['!cols'] || []).forEach((c, i) => { if (!c) return; if (c.wpx) s.colW[i] = Math.round(c.wpx); else if (c.wch) s.colW[i] = Math.round(c.wch * 7 + 5); if (c.hidden) s.hiddenC.add(i); });
    (ws['!rows'] || []).forEach((r, i) => { if (!r) return; if (r.hpx) s.rowH[i] = Math.round(r.hpx); if (r.hidden) s.hiddenR.add(i); });
  }
  if (!wb.sheets.length) wb.sheets.push(new M.Sheet('Sayfa1'));
  return wb;
}

// Kullanıcı girdisini değere çevir (hücreye yazma ve CSV için)
function parseInput(text) {
  const t = String(text);
  if (t === '') return { v: null };
  if (t[0] === "'") return { v: t.slice(1) };
  const tt = t.trim();
  const u = tt.toLocaleUpperCase('tr-TR');
  if (u === 'DOĞRU' || u === 'TRUE') return { v: true };
  if (u === 'YANLIŞ' || u === 'FALSE') return { v: false };
  // Türkçe yazımla önde yüzde işareti: "%18" = 18% (kayıt formundaki örnek de böyle yazar); yoksa metin kalıyordu
  if (/^%\s*[-+]?\d/.test(tt)) { const p = X.parseNumLoose(tt.replace(/^%\s*/, '') + '%'); if (p != null) return { v: p, nf: /[.,]\d/.test(tt) ? '0.00%' : '0%' }; }
  const n = X.parseNumLoose(tt);
  if (n != null) {
    let nf = null;
    if (/%$/.test(tt)) nf = /[.,]\d/.test(tt) ? '0.00%' : '0%';
    else if (/₺|TL$/i.test(tt)) nf = '#,##0.00 ₺';
    else if (/^\$/.test(tt)) nf = '$#,##0.00';
    else if (/€/.test(tt)) nf = '#,##0.00 €';
    else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(tt)) nf = /,/.test(tt) ? '#,##0.00' : '#,##0';
    if (/^0\d+$/.test(tt)) return { v: tt }; // baştaki sıfırlı numaralar (telefon, kod) metin kalsın
    return { v: n, nf };
  }
  const d = X.parseDateLoose(tt); if (d) return { v: d.v, nf: d.time ? 'dd.mm.yyyy hh:mm' : 'dd.mm.yyyy' };
  const tm = X.parseTimeLoose(tt); if (tm != null) return { v: tm, nf: 'hh:mm' };
  return { v: t };
}

// ---------- Yazma ----------
async function writeExcelJS(wb, fmt) {
  await needExcelJS();
  const ewb = new G.ExcelJS.Workbook(); ewb.creator = 'Excello'; ewb.created = new Date();
  const meta = { v: 1, sheets: [] }, xlNames = new Set();
  let dynArr = false; const valueOnly = [];
  for (const s of wb.sheets) {
    const si = wb.sheets.indexOf(s);
    const views = [{ state: s.freezeR || s.freezeC ? 'frozen' : 'normal', xSplit: s.freezeC || 0, ySplit: s.freezeR || 0, showGridLines: s.grid !== false }];
    const ws = ewb.addWorksheet(s.name, { views });
    for (const c in s.colW) ws.getColumn(+c + 1).width = Math.max(1, (s.colW[c] - 5) / 7);
    for (const c of s.hiddenC) ws.getColumn(c + 1).hidden = true;
    for (const [k, cell] of s.cells) {
      const r = M.kr(k), c = M.kc(k); const ec = ws.getCell(r + 1, c + 1);
      if (cell.f != null) {
        const res = wb.value(si, r, c); const result = X.isErr(res) ? { error: XL_ERR.has(res.code) ? res.code : '#N/A' } : res;
        // Excel'e İngilizce ad + "," ayraç + "." ondalık + _xlfn. önekleriyle yazılır (Türkçe/İngilizce her Excel çevirerek gösterir)
        const xf = X.excelFormula(cell.f);
        if (xf.f == null) { ec.value = X.isErr(res) ? result : res; valueOnly.push({ sheet: s.name, cell: X.addr(r, c), why: xf.why }); }
        else if (cell._sp || xf.arr) { ec.value = { formula: xf.f, result, shareType: 'array', ref: cell._sp ? X.addr(r, c) + ':' + X.addr(r + cell._sp.h - 1, c + cell._sp.w - 1) : X.addr(r, c) }; dynArr = true; }
        else ec.value = { formula: xf.f, result };
      }
      else if (typeof cell.v === 'string' && XL_ERR.has(cell.v)) ec.value = { error: cell.v };
      else if (cell.v != null) ec.value = cell.v;
      if (cell.s) ec.style = styleToExcel(cell.s);
    }
    // taşan dizi değerleri
    if (s._spill && s._spillVer === wb.ver) for (const [k, sp] of s._spill) { const v = sp.v; if (v == null || X.isErr(v)) continue; const ec = ws.getCell(M.kr(k) + 1, M.kc(k) + 1); ec.value = v; const nf = wb.numFmt(si, M.kr(k), M.kc(k)); if (nf && !s.cells.has(k)) ec.numFmt = nf; }
    for (const r in s.rowH) ws.getRow(+r + 1).height = s.rowH[r] * 0.75;
    for (const r of s.hiddenR) ws.getRow(r + 1).hidden = true;
    for (const r of s.filterR) ws.getRow(r + 1).hidden = true;
    for (const r of wb.tblHidden(si)) ws.getRow(r + 1).hidden = true;   // adlı tabloların süzgecinde gizli satırlar
    for (const m of s.merges) { try { ws.mergeCells(m.r1 + 1, m.c1 + 1, m.r2 + 1, m.c2 + 1); } catch (e) { } }
    if (s.filter) ws.autoFilter = rangeRef({ r1: s.filter.r1, c1: s.filter.c1, r2: s.filter.r1, c2: s.filter.c2 });
    xlTables(wb, si, s, ws, xlNames);
    // doğrulama
    for (const d of s.dv) {
      const g = d.range; let n = 0; const o = { allowBlank: true, showErrorMessage: true, error: d.msg || 'Geçersiz değer', errorTitle: 'Excello' };
      if (d.type === 'list') { o.type = 'list'; o.formulae = [d.items && d.items.length ? '"' + d.items.join(',') + '"' : (X.toFile((d.src || '').replace(/^=/, '')) || (d.src || '').replace(/^=/, ''))]; }
      else { o.type = d.type === 'textlen' ? 'textLength' : d.type; if (d.min != null && d.max != null) { o.operator = 'between'; o.formulae = [d.min, d.max]; } else if (d.min != null) { o.operator = 'greaterThanOrEqual'; o.formulae = [d.min]; } else if (d.max != null) { o.operator = 'lessThanOrEqual'; o.formulae = [d.max]; } else continue; }
      const r2 = Math.min(g.r2, g.r1 + 2000);
      for (let r = g.r1; r <= r2; r++) for (let c = g.c1; c <= g.c2; c++) { if (n++ > 5000) break; ws.getCell(r + 1, c + 1).dataValidation = o; }
    }
    // koşullu biçim
    for (const ru of s.cf) {
      const ref = rangeRef(ru.range); const st = {}; if (ru.style) { if (ru.style.bg) st.fill = { type: 'pattern', pattern: 'solid', bgColor: argb(ru.style.bg), fgColor: argb(ru.style.bg) }; if (ru.style.fc || ru.style.b) st.font = { color: argb(ru.style.fc), bold: !!ru.style.b }; }
      const q = v => typeof v === 'number' ? String(v) : '"' + String(v || '').replace(/"/g, '""') + '"';
      let rule = null; const map = { gt: 'greaterThan', lt: 'lessThan', ge: 'greaterThanOrEqual', le: 'lessThanOrEqual', between: 'between', eq: 'equal', ne: 'notEqual' };
      const tl = X.addr(ru.range.r1, ru.range.c1);
      if (map[ru.type]) rule = { type: 'cellIs', operator: map[ru.type], formulae: ru.type === 'between' ? [q(ru.a), q(ru.b)] : [q(ru.a)], style: st };
      // metin kuralları ifade olarak: ExcelJS containsText'in metin özniteliğini yazmaz, notContains / beginsWith türlerini geçersiz yazar
      // (okurken cfTextRule yerel türe geri çevirir). SEARCH joker karakterleri (* ? ~) ~ ile kaçırılır.
      else if (ru.type === 'contains' || ru.type === 'notcontains' || ru.type === 'begins' || ru.type === 'ends') {
        const t = String(ru.a == null ? '' : ru.a), sq = '"' + t.replace(/"/g, '""') + '"', sw = '"' + t.replace(/[~*?]/g, '~$&').replace(/"/g, '""') + '"';
        const ff = ru.type === 'contains' ? `ISNUMBER(SEARCH(${sw},${tl}))` : ru.type === 'notcontains' ? `AND(LEN(${tl})>0,ISERROR(SEARCH(${sw},${tl})))` : ru.type === 'begins' ? `LEFT(${tl},LEN(${sq}))=${sq}` : `RIGHT(${tl},LEN(${sq}))=${sq}`;
        rule = { type: 'expression', formulae: [ff], style: st };
      }
      else if (ru.type === 'date' && ru.period) rule = { type: 'timePeriod', timePeriod: ru.period, style: st };
      else if (ru.type === 'scale') rule = { type: 'colorScale', cfvo: ru.c2 ? [{ type: 'min' }, { type: 'percentile', value: 50 }, { type: 'max' }] : [{ type: 'min' }, { type: 'max' }], color: (ru.c2 ? [ru.c1 || '#f8696b', ru.c2, ru.c3 || '#63be7b'] : [ru.c1 || '#f8696b', ru.c3 || '#63be7b']).map(argb) };
      else if (ru.type === 'bar') rule = { type: 'dataBar', cfvo: [{ type: 'min' }, { type: 'max' }], color: argb(ru.color || '#4f8ef7') };
      else if (ru.type === 'top' || ru.type === 'bottom') rule = { type: 'top10', rank: ru.a || 10, percent: !!ru.pct, bottom: ru.type === 'bottom', style: st };
      else if (ru.type === 'above' || ru.type === 'below') rule = { type: 'aboveAverage', aboveAverage: ru.type === 'above', style: st };
      else if (ru.type === 'dup') rule = { type: 'expression', formulae: [`COUNTIF(${rangeRef({ ...ru.range, r1: ru.range.r1, c1: ru.range.c1 }).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')},${tl})>1`], style: st };
      else if (ru.type === 'unique') rule = { type: 'expression', formulae: [`COUNTIF(${rangeRef(ru.range).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')},${tl})=1`], style: st };
      else if (ru.type === 'blank') rule = { type: 'expression', formulae: [`LEN(TRIM(${tl}))=0`], style: st };
      else if (ru.type === 'notblank') rule = { type: 'expression', formulae: [`LEN(TRIM(${tl}))>0`], style: st };
      else if (ru.type === 'neg') rule = { type: 'cellIs', operator: 'lessThan', formulae: ['0'], style: st };
      else if (ru.type === 'icons') { const n = /^[45]/.test(ru.set || '') ? +ru.set[0] : 3; rule = { type: 'iconSet', iconSet: ru.set || '3Arrows', cfvo: ({ 3: [0, 33, 67], 4: [0, 25, 50, 75], 5: [0, 20, 40, 60, 80] })[n].map(value => ({ type: 'percent', value })) }; }
      else if (ru.type === 'formula') { const ff = X.toFile(ru.formula); if (ff) rule = { type: 'expression', formulae: [ff], style: st }; }
      if (rule) { rule.priority = 1; try { ws.addConditionalFormatting({ ref, rules: [rule] }); } catch (e) { } }
    }
    // grafikleri resim olarak göm
    const cimg = [], imeta = [];
    for (const ch of s.charts) {
      try {
        const data = G.XC.extract(wb, si, ch); const png = G.XC.toPNG(ch, data, ch.w || 480, ch.h || 300);
        const id = ewb.addImage({ base64: png, extension: 'png' }); cimg.push(imgHash(png));
        const pos = chartAnchor(s, ch);
        ws.addImage(id, { tl: { col: pos.c, row: pos.r }, ext: { width: ch.w || 480, height: ch.h || 300 } });
      } catch (e) { console.warn(e); }
    }
    for (const image of s.images || []) {
      if (!image.data || !Number.isInteger(image.row) || !Number.isInteger(image.col)) continue;
      const match = /^data:image\/(?:png|jpe?g|gif);base64,(.+)$/i.exec(image.data);
      if (!match) continue;
      const extension = image.ext === 'jpeg' ? 'jpeg' : image.ext === 'jpg' ? 'jpeg' : image.ext || 'png';
      const id = ewb.addImage({ base64: match[1], extension });
      // uygulamadaki görünümle aynı dikdörtgen: oranı korunarak sığdırılmış görsel Excel'de gerilmez
      const q = imageBox(s, image, await imgNatural(image.data)), pos = chartAnchor(s, q);
      ws.addImage(id, { tl: { col: pos.c, row: pos.r }, ext: { width: Math.max(1, Math.round(q.w)), height: Math.max(1, Math.round(q.h)) }, editAs: 'oneCell' });
      const mi = { row: image.row, col: image.col, er: Math.floor(pos.r + 1e-9), ec: Math.floor(pos.c + 1e-9), k: imgHash(image.data) };
      if (image.w > 0 && image.h > 0) { mi.w = image.w; mi.h = image.h; if (image.stretch) mi.st = 1; } if (image.alt) mi.alt = image.alt; imeta.push(mi);
    }
    const ms = { name: s.name, charts: s.charts }; if (cimg.length) ms.cimg = cimg; if (imeta.length) ms.images = imeta;
    // canlı kuralın komut metni / işareti (rule …: Excel'de görünmez, geri açınca rules listesinde ve büyüyen tabloda kullanılır)
    if (s.cf.some(ru => ru.src || ru.live)) ms.cfx = s.cf.map(ru => ru.src || ru.live ? Object.assign({ t: ru.type, g: [ru.range.r1, ru.range.c1, ru.range.r2, ru.range.c2].join(','), src: ru.src || null, live: !!ru.live }, ru.liveOf ? { lo: ru.liveOf } : {}, ru.followLive ? { fl: ru.followLive } : {}) : null);
    // canlı listeler (list … to Sayfa2!A1 live): formül Excel'de de canlıdır; kayıt, Excello'da tablo büyüyünce formülü yeniden kurmak için
    if (s.lives && s.lives.length) ms.lives = s.lives.map(L => { const o = Object.assign({}, L); delete o.off; return o; });
    if (s.tables && s.tables.length) ms.tables = s.tables.map(t => { const o = { name: t.name, r: t.r, c: t.c, w: t.w }; if (t.h > 0) o.h = t.h; if (t.style) o.style = t.style; if (t.filter) { o.filter = t.filter; o.fr = t.fr || []; } return o; });   // adlı tablolar (make table X): boyut, görünüm, kendi süzgeci
    meta.sheets.push(ms);
  }
  if (wb.code && String(wb.code).trim()) meta.code = String(wb.code);
  if (meta.code || meta.sheets.some(m => (m.charts && m.charts.length) || m.images || m.cfx || m.lives || m.tables)) {
    // gizli (veryHidden) sayfa: yalnız düz metin, formül yok; hücre başına en çok 32 000 karakter
    const ms = ewb.addWorksheet('_excello', { state: 'veryHidden' });
    const j = JSON.stringify(meta); for (let i = 0, n = 1; i < j.length && n <= 400; i += 32000, n++) ms.getCell('A' + n).value = j.slice(i, i + 32000);
  }
  ewb.views = [{ activeTab: wb.active }];
  let out = new Uint8Array(await ewb.xlsx.writeBuffer());
  if (fmt === 'xltx' || dynArr) out = await patchZip(out, fmt === 'xltx', dynArr);
  out.valueOnly = valueOnly;
  return out;
}
// adlı tablolar Excel'de GERÇEK tablo (ListObject) olarak yazılır: Excel bir sayfada tek autoFilter tutar ama her tablonun kendi süzgeç
// düğmeleri olur (Excello'daki gibi). Excel'in "onarım" uyarısı vermemesi için yalnız güvenli tablo yazılır: başlıklar dolu, metin, tekrarsız,
// formülsüz; alanda birleştirme / taşan dizi yok; sayfa süzgeci ve öteki tablolarla çakışma yok; en az bir veri satırı (boşsa alttaki boş
// satır). Ad Excel kuralına çevrilir (Türkçe harf → ASCII, boşluk → _, hücre adresine benzerse T_ öneki, kitapta tekrarsız). Gerçek ad,
// boyut, görünüm ve süzgeç ölçütü Excello üstverisinde (_excello) durur; Excel'de süzgeçte gizli satırlar gizli satır olarak görünür.
function xlTables(wb, si, s, ws, used) {
  const done = [];
  for (const t of s.tables || []) {
    try {
      const g = M.tblSpan(s, t), last = Math.max(g.r2, t.r + 1), A = { r1: t.r, c1: t.c, r2: last, c2: t.c + t.w - 1 };
      const cut = b => !(b.r2 < A.r1 || b.r1 > A.r2 || b.c2 < A.c1 || b.c1 > A.c2);
      if (s.merges.some(cut) || (s.filter && cut({ r1: s.filter.r1, c1: s.filter.c1, r2: Math.max(s.filter.r2, s.filter.r1), c2: s.filter.c2 })) || done.some(cut)) continue;
      const heads = []; let bad = false;
      for (let c = A.c1; c <= A.c2; c++) { const cl = s.cells.get(M.key(t.r, c)), v = wb.value(si, t.r, c), x = v == null ? '' : String(v).trim(); if (!x || (cl && cl.f != null) || /[\r\n]/.test(x) || x.length > 255) bad = true; heads.push(x); }
      if (bad || new Set(heads.map(x => x.toLocaleLowerCase('tr-TR'))).size !== heads.length) continue;
      for (let r = A.r1; r <= A.r2 && !bad; r++) for (let c = A.c1; c <= A.c2; c++) { const cl = s.cells.get(M.key(r, c)); if (cl && (cl._sp || (cl.f != null && /^\s*\{/.test(cl.f)))) { bad = true; break; } }
      if (bad) continue;
      const TR = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U', â: 'a', î: 'i', û: 'u' };
      let nm = String(t.name).replace(/[çÇğĞıİöÖşŞüÜâîû]/g, ch => TR[ch]).replace(/[^A-Za-z0-9_.]/g, '_').slice(0, 200);
      if (!/^[A-Za-z_]/.test(nm) || /^[A-Za-z]{1,3}\d+$/.test(nm) || /^[RrCc]\d*$/.test(nm) || /^[Rr]\d*[Cc]\d*$/.test(nm)) nm = 'T_' + nm;
      let n2 = nm, k = 2; while (used.has(n2.toLowerCase())) n2 = nm + '_' + k++;
      used.add(n2.toLowerCase());
      const rows = []; for (let r = t.r + 1; r <= last; r++) { const row = []; for (let c = A.c1; c <= A.c2; c++) row.push(ws.getCell(r + 1, c + 1).value); rows.push(row); }
      ws.addTable({ name: n2, displayName: n2, ref: X.addr(t.r, t.c), headerRow: true, totalsRow: false, style: { theme: null, showRowStripes: false },
        columns: heads.map(x => ({ name: x, filterButton: !!t.filter })), rows });
      done.push(A);
    } catch (e) { }
  }
}
const XL_ERR = new Set(['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A']);
// Excel 365'in dinamik dizi işareti (cm="1" + xl/metadata.xml): yoksa dizi formülleri eski {=...} gibi görünür
const DA_META = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>';
function chartAnchor(s, ch) {
  // grafik konumunu (px) hücre konumuna çevir
  let x = 0, c = 0; while (c < 500) { const w = s.hiddenC.has(c) ? 0 : (s.colW[c] || 88); if (x + w > ch.x) break; x += w; c++; }
  let y = 0, r = 0; while (r < 100000) { const hh = s.hiddenR.has(r) ? 0 : (s.rowH[r] || 26); if (y + hh > ch.y) break; y += hh; r++; }
  return { c: c + (ch.x - x) / (s.colW[c] || 88), r: r + (ch.y - y) / (s.rowH[r] || 26) };
}
// ExcelJS çıktısını zip düzeyinde düzelt: şablon içerik türü (xltx) ve dinamik dizi işareti
async function patchZip(u8, template, dynArr) {
  await needSheetJS();
  const CFB = G.XLSX.CFB;
  const z = CFB.read(u8, { type: 'array' });
  const rd = ent => new TextDecoder().decode(ent.content instanceof Uint8Array ? ent.content : new Uint8Array(ent.content));
  const wr = (ent, xml) => { ent.content = new TextEncoder().encode(xml); ent.size = ent.content.length; };
  const ct = CFB.find(z, '[Content_Types].xml'); let ctx = rd(ct);
  if (template) ctx = ctx.replace('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml');
  if (dynArr) {
    let n = 0;
    z.FullPaths.forEach((p, i) => {
      if (!/xl\/worksheets\/sheet\d+\.xml$/.test(p)) return;
      const ent = z.FileIndex[i]; const x = rd(ent);
      const y = x.replace(/<c ([^>]*[^/>])>(<f [^>]*t="array")/g, (m, a, f) => { n++; return '<c ' + a.replace(/\s*cm="\d+"/, '') + ' cm="1">' + f; });
      if (y !== x) wr(ent, y);
    });
    if (n && !CFB.find(z, '/xl/metadata.xml')) {
      CFB.utils.cfb_add(z, '/xl/metadata.xml', new TextEncoder().encode(DA_META));
      ctx = ctx.replace('</Types>', '<Override PartName="/xl/metadata.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml"/></Types>');
      const rel = CFB.find(z, '/xl/_rels/workbook.xml.rels');
      wr(rel, rd(rel).replace('</Relationships>', '<Relationship Id="rIdExcelloMeta" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata" Target="metadata.xml"/></Relationships>'));
    }
  }
  wr(ct, ctx);
  const outp = CFB.write(z, { type: 'array', fileType: 'zip', compression: true });
  return outp instanceof Uint8Array ? outp : new Uint8Array(outp);
}

async function writeSheetJS(wb, fmt) {
  await needSheetJS();
  const XL = G.XLSX; const xwb = XL.utils.book_new();
  wb.sheets.forEach((s, si) => {
    const ws = {}; let mr = 0, mc = 0;
    for (const [k, cell] of s.cells) {
      const r = M.kr(k), c = M.kc(k); const v = wb.value(si, r, c);
      if (v == null && cell.f == null) continue;
      const o = {};
      if (X.isErr(v)) { o.t = 'e'; o.v = 0x0F; o.w = v.code; }
      else if (typeof v === 'number') { o.t = 'n'; o.v = v; }
      else if (typeof v === 'boolean') { o.t = 'b'; o.v = v; }
      else { o.t = 's'; o.v = String(v == null ? '' : v); }
      if (cell.f != null && !cell._sp) o.f = cell.f;
      if (cell.s && cell.s.nf) o.z = cell.s.nf;
      ws[XL.utils.encode_cell({ r, c })] = o; mr = Math.max(mr, r); mc = Math.max(mc, c);
    }
    if (s._spill && s._spillVer === wb.ver) for (const [k, sp] of s._spill) { const r = M.kr(k), c = M.kc(k), v = sp.v; if (v == null || X.isErr(v)) continue; ws[XL.utils.encode_cell({ r, c })] = typeof v === 'number' ? { t: 'n', v } : typeof v === 'boolean' ? { t: 'b', v } : { t: 's', v: String(v) }; mr = Math.max(mr, r); mc = Math.max(mc, c); }
    ws['!ref'] = XL.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: mr, c: mc } });
    if (s.merges.length) ws['!merges'] = s.merges.map(m => ({ s: { r: m.r1, c: m.c1 }, e: { r: m.r2, c: m.c2 } }));
    const cols = []; for (const c in s.colW) cols[+c] = { wpx: s.colW[c] }; for (const c of s.hiddenC) cols[c] = Object.assign(cols[c] || {}, { hidden: true }); if (cols.length) ws['!cols'] = cols;
    XL.utils.book_append_sheet(xwb, ws, s.name.slice(0, 31));
  });
  const out = XL.write(xwb, { bookType: fmt === 'xls' || fmt === 'xlt' ? 'biff8' : fmt, type: 'array' });
  return new Uint8Array(out);
}
function writeCSV(wb) {
  const si = wb.active; const d = wb.dims(si); const lines = [];
  for (let r = 0; r < d.rows; r++) {
    const row = [];
    for (let c = 0; c < d.cols; c++) {
      const v = wb.value(si, r, c); const nf = wb.numFmt(si, r, c);
      let t = v == null ? '' : typeof v === 'number' ? (X.isDateFormat(nf) ? X.formatValue(v, nf) : X.fmtGeneral(v)) : X.formatValue(v);
      if (/[;"\n\r]/.test(t)) t = '"' + t.replace(/"/g, '""') + '"';
      row.push(t);
    }
    lines.push(row.join(';'));
  }
  return new TextEncoder().encode('﻿' + lines.join('\r\n'));
}

async function save(wb, fmt, opts) {
  fmt = fmt || 'xlsx';
  let data;
  if (fmt === 'pdf') data = await G.XPDF.write(wb, opts);   // js/pdf.js (opts: sheets 'active' | 'all', rows)
  else if (fmt === 'xlsx' || fmt === 'xltx' || fmt === 'xlsm') data = await writeExcelJS(wb, fmt === 'xlsm' ? 'xlsx' : fmt);
  else if (fmt === 'csv') data = writeCSV(wb);
  else if (fmt === 'excello') data = new TextEncoder().encode(JSON.stringify(wb.toJSON()));
  else if (fmt === 'json') data = new TextEncoder().encode(JSON.stringify(wb.toJSON(), null, 1));   // açık biçim: tam çalışma kitabı
  else data = await writeSheetJS(wb, fmt);
  const f = FORMATS[fmt] || { ext: fmt, mime: 'application/octet-stream' };
  const res = { blob: new Blob([data], { type: f.mime }), name: (wb.name || 'Excello') + '.' + f.ext, mime: f.mime, ext: f.ext };
  if (data.valueOnly && data.valueOnly.length) res.valueOnly = data.valueOnly;   // Excel'de karşılığı olmadığı için değer olarak yazılan formüller
  return res;
}

// ---------- Yazdır / PDF ----------
function printHTML(wb, onlySel) {
  const si = wb.active, s = wb.sheet; const g = onlySel || wb.usedRange(si);
  let html = '<table>';
  const skip = new Set(); const mm = new Map();
  for (const m of s.merges) { mm.set(m.r1 * 1e5 + m.c1, m); for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) if (r !== m.r1 || c !== m.c1) skip.add(r * 1e5 + c); }
  html += '<colgroup>'; for (let c = g.c1; c <= g.c2; c++) if (!s.hiddenC.has(c)) html += `<col style="width:${s.colW[c] || 88}px">`; html += '</colgroup>';
  for (let r = g.r1; r <= g.r2; r++) {
    if (wb.isRowHidden(si, r)) continue;
    html += `<tr style="height:${s.rowH[r] || 22}px">`;
    for (let c = g.c1; c <= g.c2; c++) {
      if (s.hiddenC.has(c) || skip.has(r * 1e5 + c)) continue;
      const cell = wb.cell(si, r, c); const st = Object.assign({}, cell && cell.s, wb.cfStyle(si, r, c)); const v = wb.value(si, r, c);
      let css = '';
      if (st.b) css += 'font-weight:700;'; if (st.i) css += 'font-style:italic;'; if (st.u) css += 'text-decoration:underline;'; if (st.fc) css += `color:${st.fc};`; if (st.bg) css += `background:${st.bg};`;
      if (st.fs) css += `font-size:${st.fs}pt;`; css += `text-align:${st.ha || (typeof v === 'number' ? 'right' : 'left')};`; if (st.wrap) css += 'white-space:pre-wrap;';
      if (st.bd) for (const [n, k] of [['t', 'top'], ['b', 'bottom'], ['l', 'left'], ['r', 'right']]) if (st.bd[n]) css += `border-${k}:${st.bd[n].s === 'thick' ? 2.5 : st.bd[n].s === 'medium' ? 1.8 : 1}px ${st.bd[n].s === 'dashed' ? 'dashed' : 'solid'} ${st.bd[n].c || '#000'};`;
      const m = mm.get(r * 1e5 + c); const span = m ? ` colspan="${m.c2 - m.c1 + 1}" rowspan="${m.r2 - m.r1 + 1}"` : '';
      html += `<td${span} style="${css}">${G.UI.esc(wb.display(si, r, c))}</td>`;
    }
    html += '</tr>';
  }
  html += '</table>';
  const charts = s.charts.map(ch => `<div class="ch"><img src="${G.XC.toPNG(ch, G.XC.extract(wb, si, ch), ch.w || 480, ch.h || 300)}" style="width:${ch.w || 480}px"></div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${G.UI.esc(wb.name)}</title><style>
  body{font:11pt -apple-system,"Segoe UI",system-ui,sans-serif;margin:16px;color:#111} table{border-collapse:collapse;table-layout:fixed}
  td{border:1px solid ${s.grid !== false ? '#d4d4d8' : 'transparent'};padding:2px 5px;overflow:hidden;white-space:nowrap;vertical-align:bottom}
  .ch{margin-top:16px;page-break-inside:avoid} @page{margin:12mm}</style></head><body>${html}${charts}</body></html>`;
}
function print(wb, sel) {
  const html = printHTML(wb, sel);
  const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.append(fr);
  fr.contentDocument.open(); fr.contentDocument.write(html); fr.contentDocument.close();
  setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { const w = open(); } setTimeout(() => fr.remove(), 60000); }, 300);
}

G.XIO = { open, save, print, parseInput, FORMATS, OPEN_ACCEPT, needExcelJS, needSheetJS, rangeRef, refToRange, readJSON, readText, loadScript, imageBox, sniffDecimal, textCellValue };
})(window);
