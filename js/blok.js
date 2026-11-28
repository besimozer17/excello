// Excello blok şeridi (G.XBLOK) — komut satırını Simulink gibi kutulara ayırır: BLOKLAR (tıkla, değiştir) ·
// PARÇALAR (tıkla, ekle) · ÖN İZLEME (kitabın kopyasında canlı). Tek giriş noktası:
//   G.XBLOK.attach(input, host, opts) → { update(), open(), close(), toggle(), detach(), el, state() }
//   input: komut çubuğunun <input>/<textarea>'sı ya da def editörünün textarea'sı.  host: XP host nesnesi.
//   opts: { mode: 'command' | 'def', mount?: Element (verilmezse girdinin altında kayan kutu), onRun?(satır),
//           toggle?: false (girdinin yanına küçük aç/kapa düğmesi koyma), toggleParent?: Element }
// Girdideki metin TEK doğruluk kaynağıdır: kutular metinden üretilir, kutudaki her değişiklik metni yeniden yazar ve
// girdiye `input` olayı yayar (rozet / renklendirme / klasik hücre eşlemesi çalışmaya devam eder).
// cmd.js'ten (G.XCMD) sonra yüklenir; panel.js (G.XP: cloneBook, diffBooks, runCommand, upsertDef, classify) varsa kullanılır.
// Sınıflar `xb-` önekli (css/blok.css). eval yok.
(function (G) {
'use strict';
const XC = () => G.XCMD, XF = () => G.XF, XP = () => G.XP;
const LS = {
  get(k, d) { try { const v = localStorage.getItem('excello.xb.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('excello.xb.' + k, JSON.stringify(v)); } catch (e) { } }
};
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k]; if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
const lower = s => String(s == null ? '' : s).toLocaleLowerCase('tr-TR');
const fold = s => XC().fold(s);
const norm = s => XC().norm(s);

// ================= Sözcükler =================
const EN = new Set(['rows', 'wot', 'only', 'all', 'if', 'new', 'to', 'copy', 'duplicate', 'choose', 'append', 'color', 'del', 'move', 'list', 'sum', 'avg', 'count', 'min', 'max', 'without', 'delete', 'colour', 'average',
  'name', 'link', 'unique', 'sort', 'top', 'bottom', 'apply', 'with']);
// Türkçe yazan kullanıcıya eklenen parçalar da Türkçe yazılır (motor `fold` ile tanır: eğer → eger)
const TRW = { name: 'ad', link: 'bağla', unique: 'benzersiz', sort: 'sırala', apply: 'uygula', if: 'eğer', new: 'yeni', copy: 'kopyala', duplicate: 'çoğalt', choose: 'seç', append: 'ekle', color: 'renk', del: 'sil', move: 'taşı', list: 'listele', sum: 'topla', avg: 'ortalama', count: 'say', all: 'tümü', wot: 'hariç', only: 'sadece' };
const COLOR_EN = ['red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink', 'gray', 'white'];
const COLOR_TR = { red: 'kırmızı', green: 'yeşil', blue: 'mavi', yellow: 'sarı', orange: 'turuncu', purple: 'mor', pink: 'pembe', gray: 'gri', white: 'beyaz', none: 'yok' };
const LOGIC_L = new Set(['and', 'or', 'not', 'in', 'is', 've', 'veya', 'değil', 'if', 'else', 'elif', 'return', 'def', 'pass', 'for', 'while']);
const CONSTS = new Set(['True', 'False', 'None', 'true', 'false', 'TRUE', 'FALSE', 'null', 'DOĞRU', 'YANLIŞ', 'doğru', 'yanlış']);
const POSW = new Set(['end', 'son', 'last', 'bottom', 'sona', 'start', 'bas', 'first', 'top', 'basa', 'ilk']);
const DIRW = new Set(['up', 'yukari', 'down', 'asagi', 'left', 'sol', 'right', 'sag', 'row', 'satir', 'cell', 'hucre']);
// kutu türü → [başlık, renk sınıfı]
const KIND = {
  fn: ['Fonksiyon', 'fn'], rows: ['Satırlar', 'sel'], if: ['Koşul', 'sel'], all: ['Tümü', 'sel'], choose: ['Arama', 'sel'],
  new: ['Yeni sayfa', 'out'], to: ['Hedef', 'out'], name: ['Başlık', 'out'], link: ['Bağla', 'out'], unique: ['Benzersiz', 'sel'], sort: ['Sırala', 'sel'], top: ['En büyük', 'sel'], bottom: ['En küçük', 'sel'], apply: ['Dönüştür', 'fn'], wot: ['Hariç', 'out'], only: ['Yalnız', 'out'], copy: ['Kopyala', 'out'], duplicate: ['Çoğalt', 'out'], append: ['Ekle', 'out'],
  color: ['Boya', 'act'], del: ['Sil', 'act'], move: ['Taşı', 'act'], list: ['Liste', 'act'],
  sum: ['Toplam', 'agg'], avg: ['Ortalama', 'agg'], count: ['Sayı', 'agg'], min: ['En küçük', 'agg'], max: ['En büyük', 'agg'],
  graph: ['Grafik', 'act'], pic: ['Görsel', 'act'], from: ['Kaynak sayfa', 'sel'], lookup: ['Bul ve getir', 'act'],
  raw: ['Anlaşılmadı', 'raw'], formula: ['Formül', 'fx'], fto: ['Sütuna', 'out'], frows: ['Satırlar', 'sel'], def: ['def', 'fn']
};
const AGGK = new Set(['sum', 'avg', 'count', 'min', 'max']);
// aynı adımda bir kez anlamlı parçalar: ikinci kez eklenmez, var olan düzenlenir
const SINGLE = new Set(['rows', 'if', 'all', 'choose', 'new', 'to', 'append', 'color', 'del', 'move', 'list', 'copy', 'duplicate', 'wot', 'only', 'sum', 'avg', 'count', 'min', 'max', 'name', 'link', 'unique', 'sort', 'top', 'bottom', 'apply']);

const RE_ID = /^[\p{L}_][\p{L}\p{N}_]*$/u;
function isKw(f) { const K = XC() && XC().KEYWORDS; return !!(K && Object.prototype.hasOwnProperty.call(K, f)); }
// sütun adı → komutta yazılacak biçim: boşluk yerine _, anahtar kelime / işleç ya da tuhaf karakter varsa `ters tırnak`
function identRef(name) {
  const raw = String(name == null ? '' : name).trim();
  const u = raw.replace(/\s+/g, '_'); const f = fold(u);
  if (!u) return '``';
  if (!RE_ID.test(u) || isKw(f) || LOGIC_L.has(lower(u)) || CONSTS.has(u) || POSW.has(f) || DIRW.has(f)) return '`' + raw.replace(/`/g, '') + '`';
  return u;
}
// sayfa adı → tırnak gerekiyorsa tırnaklı (boşluk, sayı, anahtar kelime, konum sözcüğü)
function sheetRef(name) {
  const s = String(name == null ? '' : name).trim().replace(/"/g, ''); const f = fold(s);
  if (!RE_ID.test(s) || isKw(f) || POSW.has(f) || DIRW.has(f)) return '"' + s + '"';
  return s;
}
// Tırnak kuralı: metin ve tarih tırnaklı, sayı tırnaksız (ondalık virgül noktaya çevrilir), DOĞRU/YANLIŞ olduğu gibi
function quoteVal(raw, ty) {
  let s = String(raw == null ? '' : raw).trim(), wasQ = false;
  const m = /^"((?:[^"\\]|\\.)*)"$/.exec(s) || /^'((?:[^'\\]|\\.)*)'$/.exec(s);
  if (m) { s = m[1].replace(/\\(.)/g, '$1'); wasQ = true; }
  const q = () => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  let numTxt = null;
  if (/^[+-]?\d+([.,]\d+)?$/.test(s)) numTxt = s.replace(',', '.');
  else if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) numTxt = s.replace(/\./g, '').replace(',', '.');
  const isBool = /^(True|False|DOĞRU|YANLIŞ|true|false)$/.test(s);
  if (ty === 'text' || ty === 'date') return q();
  if (ty === 'num') return numTxt != null ? numTxt : isBool ? s : q();
  if (ty === 'bool') return isBool ? s : q();
  if (wasQ) return q();
  return numTxt != null ? numTxt : isBool ? s : q();
}
function clean(t) { return String(t == null ? '' : t).replace(/[“”„″«»]/g, '"').replace(/[‘’‚′]/g, "'").replace(/\u00a0/g, ' ').replace(/→/g, '->'); }
function splitSteps(line) {
  const out = []; let q = null, st = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (ch === '-' && line[i + 1] === '>') { out.push({ s: st, src: line.slice(st, i) }); st = i + 2; i++; }
  }
  out.push({ s: st, src: line.slice(st) }); return out;
}

// ================= Metin → model =================
// model: { mode: 'command'|'formula'|'def', text, tr, steps: [{ s, e, st, boxes: [{kind, word, s, e, text, err?}], errors, err? }], errors }
function parseLine(text) {
  const src = clean(text);
  if (/^\s*=/.test(src)) return parseFormula(src);
  if (XC().isDef(src)) return { mode: 'def', text: src, tr: false, steps: [], errors: [] };
  const M = { mode: 'command', text: src, tr: false, steps: [], errors: [] };
  let P; try { P = XC().parse(src); } catch (e) { P = { steps: [], errors: [{ step: 0, msg: 'Komut okunamadı: ' + (e && e.message || e), s: 0, e: src.length }] }; }
  M.errors = P.errors || [];
  splitSteps(src).forEach((p, i) => {
    const st = P.steps.find(x => x.index === i) || null;
    const S = { i, s: p.s, e: p.s + p.src.length, st, boxes: [], errors: M.errors.filter(e => e.step === i), err: null };
    const bl = st ? st.blocks : [];
    let pos = S.s;
    const raw = (a, b) => {
      const t = src.slice(a, b); if (!t.trim()) return; const lead = t.length - t.replace(/^\s+/, '').length, tt = t.trim();
      // parçalar arasındaki dolgu `and` / `ve`: ayrı «anlaşılmadı» kutusu değil, önceki kutunun sonuna eklenir (metin korunur)
      const prev = S.boxes[S.boxes.length - 1];
      if (prev && /^(and|ve)$/i.test(tt)) { prev.e = a + lead + tt.length; prev.text = src.slice(prev.s, prev.e); return; }
      S.boxes.push({ kind: 'raw', word: '', s: a + lead, e: a + lead + tt.length, text: tt });
    };
    for (let k = 0; k < bl.length; k++) {
      const b = bl[k]; raw(pos, b.s);
      const box = { kind: b.kw, word: b.implied ? '' : (b.word || ''), s: b.s, e: b.e };
      if (b.implied) box.implied = true;
      if (b.kw === 'choose') { box.pick = !!b.pick; box.bare = !!b.bare; box.filterOnly = !!b.filterOnly; }
      if (b.kw === 'list' && b.implied) box.kind = 'list';
      if (b.kw === 'copy' && b.src) box.src = true;
      const nx = bl[k + 1];
      // move / copy / duplicate + hemen ardındaki `to` tek kutu: «move 2 to end», «copy all to Yedek» (copy A to G: kaynak + hedef ayrı kutu)
      if ((b.kw === 'move' || (b.kw === 'copy' && !b.src) || b.kw === 'duplicate') && nx && nx.kw === 'to' && !src.slice(b.e, nx.s).trim()) { box.e = nx.e; box.toWord = nx.word; k++; }
      // `append to E`: tek kutu (hedefin altına ekle)
      if (b.kw === 'append' && nx && nx.kw === 'to' && !src.slice(b.e, nx.s).trim() && /^\s*\S+\s*$/.test(src.slice(b.s, b.e))) { box.kind = 'to'; box.appendTo = true; box.appendWord = b.word; box.word = nx.word; box.e = nx.e; k++; }
      box.text = src.slice(box.s, box.e);
      if (box.kind !== 'fn' && box.word && !EN.has(fold(box.word)) && !(box.appendTo && EN.has(fold(box.appendWord)))) M.tr = true;
      S.boxes.push(box); pos = box.e;
    }
    raw(pos, S.e);
    // motor hatalarını kutulara dağıt (adımın tamamını kapsayan hata adım çerçevesine)
    for (const er of S.errors) {
      const a = er.s == null ? S.s : er.s, b = Math.max(er.e == null ? a : er.e, a + 1);
      const first = S.boxes[0], last = S.boxes[S.boxes.length - 1];
      if (!first || (a <= first.s && b >= last.e && S.boxes.length > 1)) { S.err = er.msg; continue; }
      const hit = S.boxes.filter(x => a < x.e && b > x.s);
      if (hit.length) hit.forEach(x => { x.err = x.err || er.msg; if (er.fix && !x.fix) x.fix = { s: er.s, e: er.e, to: er.fix, word: er.word }; }); else last.err = last.err || er.msg;
    }
    M.steps.push(S);
  });
  return M;
}
// `=D2*E2 to Net rows 5:15` → [formül][to Net][rows 5:15]
function parseFormula(src) {
  const M = { mode: 'formula', text: src, tr: false, steps: [], errors: [] };
  let cut = -1, len = 0, q = null;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (/\s/.test(ch)) { const m = /^\s+to\s+/i.exec(src.slice(i)); if (m) { cut = i; len = m[0].length; i += len - 1; } }
  }
  const S = { i: 0, s: 0, e: src.length, st: null, boxes: [], errors: [] };
  const lead = src.length - src.replace(/^\s+/, '').length;
  if (cut < 1) { S.boxes.push({ kind: 'formula', word: '=', s: lead, e: src.replace(/\s+$/, '').length, text: src.trim() }); M.steps.push(S); return M; }
  S.boxes.push({ kind: 'formula', word: '=', s: lead, e: cut, text: src.slice(lead, cut).trim() });
  const tail = src.slice(cut + len), t0 = cut + len;
  const m = /^(.+?)(?:\s+(rows|satır|satir|satirlar|satırlar)\s+(.+))?\s*$/i.exec(tail);
  const toWord = src.slice(cut, cut + len).trim();
  if (m) {
    S.boxes.push({ kind: 'fto', word: toWord, s: cut + (len - len), e: t0 + m[1].length, text: toWord + ' ' + m[1].trim() });
    if (m[2]) { const rs = t0 + tail.indexOf(m[2], m[1].length); S.boxes.push({ kind: 'frows', word: m[2], s: rs, e: src.replace(/\s+$/, '').length, text: m[2] + ' ' + m[3].trim() }); }
  } else S.boxes.push({ kind: 'fto', word: toWord, s: cut, e: src.length, text: toWord });
  M.steps.push(S); return M;
}
function buildText(m) {
  let t = ''; const pos = [];
  m.steps.forEach((st, i) => {
    if (i) t += ' -> ';
    pos[i] = [];
    st.boxes.forEach((b, j) => { if (j) t += ' '; const s = t.length; t += b.text; pos[i][j] = [s, t.length]; });
    if (!st.boxes.length) pos[i].end = t.length;
  });
  return { text: t, pos };
}
const build = m => buildText(m).text;
function cloneM(M) { return { mode: M.mode, tr: M.tr, steps: M.steps.map(s => ({ boxes: s.boxes.map(b => ({ kind: b.kind, text: b.text, word: b.word })) })) }; }
// kutu metnini tek başına ayrıştır: o parçaya ait alanlar (rows, conds, color, to …)
function localStep(text) { try { const P = XC().parse(text); return P.steps[0] || null; } catch (e) { return null; } }
function firstWord(t) { const m = /^\s*([\p{L}_][\p{L}\p{N}_]*)/u.exec(t); return m ? m[1] : ''; }

// ---- düzenleme işlemleri (model kopyası üzerinde; dönen: yeni seçim) ----
const OPS = {
  replace(m, i, j, text) { m.steps[i].boxes[j].text = text; return { s: i, b: j }; },
  remove(m, i, j) {
    m.steps[i].boxes.splice(j, 1);
    if (!m.steps[i].boxes.length && m.steps.length > 1) { m.steps.splice(i, 1); return null; }
    return m.steps[i].boxes.length ? { s: i, b: Math.min(j, m.steps[i].boxes.length - 1) } : null;
  },
  insert(m, i, j, box) { if (!m.steps[i]) m.steps[i] = { boxes: [] }; j = Math.max(0, Math.min(j, m.steps[i].boxes.length)); m.steps[i].boxes.splice(j, 0, box); return { s: i, b: j }; },
  // dil sıradan bağımsız: adım içinde yer değiştirir; uçta komşu adıma geçer
  move(m, i, j, dir) {
    const S = m.steps[i], b = S.boxes[j];
    if (dir < 0) {
      if (j > 0) { S.boxes[j] = S.boxes[j - 1]; S.boxes[j - 1] = b; return { s: i, b: j - 1 }; }
      if (i === 0) return { s: i, b: j };
      S.boxes.splice(j, 1); const P = m.steps[i - 1]; P.boxes.push(b); const sel = { s: i - 1, b: P.boxes.length - 1 };
      if (!S.boxes.length) m.steps.splice(i, 1); return sel;
    }
    if (j < S.boxes.length - 1) { S.boxes[j] = S.boxes[j + 1]; S.boxes[j + 1] = b; return { s: i, b: j + 1 }; }
    if (i >= m.steps.length - 1) return { s: i, b: j };
    S.boxes.splice(j, 1); m.steps[i + 1].boxes.unshift(b);
    if (!S.boxes.length) { m.steps.splice(i, 1); return { s: i, b: 0 }; }
    return { s: i + 1, b: 0 };
  },
  moveTo(m, fs, fb, ts, tb) {
    const [b] = m.steps[fs].boxes.splice(fb, 1);
    if (ts === fs && tb > fb) tb--;
    tb = Math.max(0, Math.min(tb, m.steps[ts].boxes.length)); m.steps[ts].boxes.splice(tb, 0, b);
    if (!m.steps[fs].boxes.length && m.steps.length > 1) { m.steps.splice(fs, 1); if (fs < ts) ts--; }
    return { s: ts, b: tb };
  },
  addStep(m, after) { m.steps.splice(after + 1, 0, { boxes: [] }); return after + 1; }
};

// ================= Koşul kurucu (metin ↔ satırlar) =================
function splitCond(src) {
  src = String(src || '');
  const out = []; let q = null, d = 0, st = 0, join = null, word = null;
  const re = /^(and|or|ve|veya|AND|OR|VE|VEYA)(?![\p{L}\p{N}_])/u;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (ch === '`') { const j = src.indexOf('`', i + 1); if (j > 0) i = j; continue; }
    if (ch === '(' || ch === '[') d++; else if (ch === ')' || ch === ']') d--;
    else if (d === 0 && /\s/.test(ch)) {
      const m = re.exec(src.slice(i + 1));
      if (m && /\s/.test(src[i + 1 + m[0].length] || ' ')) {
        out.push({ join, word, text: src.slice(st, i).trim() });
        const w = m[1].toLowerCase(); join = w === 'and' || w === 've' ? 'and' : 'or'; word = m[1];
        i += m[0].length; st = i + 1;
      }
    }
  }
  out.push({ join, word, text: src.slice(st).trim() });
  return out.filter((x, k) => x.text || k === 0);
}
function parseClause(t) {
  t = String(t || '').trim(); let not = false, m;
  if ((m = /^(not|NOT|değil)\s+([\s\S]*)$/u.exec(t)) && !/^in\b/.test(m[2])) { not = true; t = m[2].trim(); }
  if ((m = /^([\p{L}_][\p{L}\p{N}_]*)\(\s*\)$/u.exec(t))) return { type: 'def', name: m[1], not };
  m = /^(`[^`]+`|[\p{L}_][\p{L}\p{N}_]*)\s*(==|!=|>=|<=|<>|=|>|<|not\s+in(?![\p{L}\p{N}_])|in(?![\p{L}\p{N}_]))\s*([\s\S]+)$/u.exec(t);
  if (m && !LOGIC_L.has(m[1]) && !CONSTS.has(m[1])) {
    let op = m[2].replace(/\s+/g, ' '); if (op === '=') op = '=='; if (op === '<>') op = '!='; if (op === 'not in') op = 'notin';
    const v = m[3].trim(); let val = null;
    const sq = /^"((?:[^"\\]|\\.)*)"$/.exec(v) || /^'((?:[^'\\]|\\.)*)'$/.exec(v);
    if (op === 'in' || op === 'notin') {
      const lm = /^\[([\s\S]*)\]$/.exec(v);
      if (lm) { const items = []; const r = /\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^,]+?)\s*(?:,|$)/g; let x; while ((x = r.exec(lm[1])) && x[0]) { let s = x[1].trim(); const qq = /^["'](.*)["']$/.exec(s); if (qq) s = qq[1].replace(/\\(.)/g, '$1'); if (s !== '') items.push(s); } val = items.join(', '); }
      else if (sq) val = sq[1].replace(/\\(.)/g, '$1');
    } else if (sq) val = sq[1].replace(/\\(.)/g, '$1');
    else if (/^[+-]?\d+(\.\d+)?$/.test(v) || CONSTS.has(v)) val = v;
    if (val != null) return { type: 'cmp', col: m[1], op, val, not };
  }
  return { type: 'raw', text: (not ? 'not ' : '') + t, not: false };
}
function genClause(c, typeOf) {
  if (c.type === 'raw') return c.text || '';
  if (c.type === 'def') return (c.not ? 'not ' : '') + (c.name || 'UygunMu') + '()';
  const ty = typeOf ? typeOf(c.col) : 'any';
  let val;
  if (c.op === 'in' || c.op === 'notin') val = '[' + String(c.val || '').split(/\s*[;,]\s*/).filter(x => x !== '').map(x => quoteVal(x, ty)).join(', ') + ']';
  else val = quoteVal(c.val, ty);
  return (c.not ? 'not ' : '') + `${c.col} ${c.op === 'notin' ? 'not in' : c.op} ${val}`;
}
function genCond(rows, typeOf, tr) {
  return rows.map((r, k) => {
    const g = genClause(r, typeOf);
    if (!k) return g;
    let w = r.word && ((r.join === 'and') === /^(and|ve)$/i.test(r.word)) ? r.word : null;
    if (!w) w = tr ? (r.join === 'or' ? 'veya' : 've') : (r.join === 'or' ? 'or' : 'and');
    return ' ' + w + ' ' + g;
  }).join('');
}
function rowsText(items, tr) {
  return (items || []).map(it => it.type === 'first' ? `${tr ? 'ilk' : 'first'} ${it.n}` : it.type === 'last' ? `${tr ? 'son' : 'last'} ${it.n}`
    : (it.b == null || it.b === Infinity) ? `${it.a}:` : it.a === it.b ? `${it.a}` : `${it.a}:${it.b}`).join(', ');
}
function parseRowsSpec(spec) { const st = localStep('rows ' + spec); return st && st.rows ? st.rows : []; }

// ================= Tablo bağlamı =================
function colTypeAt(wb, si, c, T) {
  let n = 0, s = 0, b = 0, dt = 0, k = 0;
  for (const r of T.rows) {
    if (k >= 40) break; let v; try { v = wb.value(si, r, c); } catch (e) { v = null; } if (v == null || v === '') continue; k++;
    if (typeof v === 'number') { n++; const nf = wb.numFmt ? wb.numFmt(si, r, c) : null; if (nf && XF().isDateFormat(nf)) dt++; }
    else if (typeof v === 'string') s++; else if (typeof v === 'boolean') b++;
  }
  return !k ? 'any' : dt > k / 2 ? 'date' : n === k ? 'num' : s === k ? 'text' : b === k ? 'bool' : 'any';
}
function mkCtx(host, code) {
  const wb = host.wb(); const si = host.si ? host.si() : wb.active;
  let T = null, cols = [];
  try { T = XC().table(wb, si); cols = T.cols.map(c => ({ index: c.index, letter: c.letter, header: c.header, ref: c.header ? identRef(c.header) : c.letter, label: c.header || c.letter })); } catch (e) { T = null; }
  let defs = {}; try { defs = XC().parseDefs(code != null ? code : (wb.code || '')).defs; } catch (e) { defs = {}; }
  const types = new Map();
  const ctx = {
    wb, si, T, cols, defs, sheets: wb.sheets.map(s => s.name), active: wb.sheets[si] ? wb.sheets[si].name : '',
    colIndex(name) { const n = String(name == null ? '' : name).replace(/^`|`$/g, ''); try { const x = XC().resolveColumn(wb, si, n); return x ? x.index : -1; } catch (e) { return -1; } },
    typeIdx(c) { if (c < 0 || !T) return 'any'; if (!types.has(c)) types.set(c, colTypeAt(wb, si, c, T)); return types.get(c); },
    type(name) { return ctx.typeIdx(ctx.colIndex(name)); },
    values(name, max) {
      const c = ctx.colIndex(name); if (c < 0 || !T) return [];
      const ty = ctx.typeIdx(c), seen = new Set(), out = [];
      for (const r of T.rows) { if (out.length >= (max || 30)) break; let v; try { v = ty === 'date' ? wb.display(si, r, c) : wb.value(si, r, c); } catch (e) { v = null; } if (v == null || v === '' || typeof v === 'object') continue; const s = String(v); if (!seen.has(s)) { seen.add(s); out.push(s); } }
      return out;
    }
  };
  return ctx;
}
function defaultCond(ctx) {
  const c = ctx.cols[0]; if (!c) return 'A == ""';
  const vals = ctx.values(c.ref, 1);
  return `${c.ref} == ${quoteVal(vals[0] == null ? '' : vals[0], ctx.typeIdx(c.index))}`;
}
function defTemplate(ctx, multiline) {
  const nums = ctx.cols.filter(c => ctx.typeIdx(c.index) === 'num');
  const a = (nums[0] || ctx.cols[0] || { ref: 'A' }).ref, b = (nums[1] || ctx.cols[1] || { ref: 'B' }).ref;
  let name = 'Yeni', k = 2; const has = n => Object.keys(ctx.defs).some(x => norm(x) === norm(n)) || ctx.colIndex(n) >= 0;
  while (has(name)) name = 'Yeni' + k++;
  return multiline ? `def ${name}(${a}, ${b}):\n    return ${a} * ${b}` : `def ${name}(${a}, ${b}): return ${a} * ${b}`;
}

// ================= Palet tanımları =================
const CARD_OF = { rows: 'r-range', if: 'k-if', all: 'c-new-all', choose: 's-choose', append: 's-append', new: 'c-new', to: 'c-to', wot: 'c-wot', only: 'c-only', copy: 'c-copy', duplicate: 'c-dup',
  color: 'k-color', del: 'k-del', move: 'k-move', movepos: 'k-move-row', movecol: 'k-move-col', list: 'k-list', sum: 'o-sum', avg: 'o-avg', count: 'o-count', chain: 'z-chain', defnew: 'd-tutar',
  'g-src': 'g-to-col', 'g-copy': 'g-copy', 'g-expr': 'g-expr', 'g-apply': 'g-expr', 'g-pick': 'g-append', 'g-pickask': 'g-append', 'g-unique': 'g-sort', 'g-sort': 'g-sort', 'g-top': 'g-top', 'g-bottom': 'g-top', 'g-tocol': 'g-to-col', 'g-tocell': 'g-to-cell', 'g-append': 'g-append', 'g-name': 'g-append', 'g-link': 'g-link' };
const DESC = {
  fn: ['Fonksiyonu (def) çalıştırır: adı hedef sütun, parametreleri girdi sütunlarıdır.', 'Tutar()'],
  defnew: ['Tek satırlık fonksiyon yazar; Enter ile Fonksiyonlar sekmesine eklenir.', 'def Tutar(Adet, Fiyat): return Adet * Fiyat'],
  rows: ['Ekranda görünen satır numaralarıyla seçer (başlık hep atlanır).', 'rows 5:15'],
  if: ['Satırları koşulla süzer; metin/tarih tırnaklı, sayı tırnaksız.', 'if Adet > 10'],
  all: ['Zincirde öncekinin bulduğu satırlar yerine bütün tablo; new ile değişmeyen satırlar da.', 'new Tutar() all'],
  choose: ['Arama kutusu açar; yazılan değer bu sütunlarda aranır.', 'Tutar() choose Ürün'],
  append: ['Başka sayfada arar, bulunanı bu sayfanın altına ekler.', 'append Sayfa2 choose Ürün'],
  new: ['Sonucu yeni sayfaya aktarır.', 'new Tutar()'], to: ['Var olan sayfanın altına ekler (yoksa açar).', 'to Rapor if Durum == "Aktif"'],
  wot: ['Aktarırken bu sütunlar hariç.', 'new all wot Müşteri'], only: ['Yalnız bu sütunları aktarır.', 'new all only Ürün, Tutar'],
  copy: ['Sayfanın tamamını birebir kopyalar.', 'copy all to Yedek'], duplicate: ['Sayfayı "Ad (2)" diye çoğaltır.', 'duplicate'],
  color: ['Uyan satırları boyar (color none rengi kaldırır).', 'color green if Durum == "Ödendi"'], del: ['Uyan satırları siler (koşulsuz silmez).', 'del if Adet == 0'],
  move: ['Uyan satırları başka sayfaya taşır.', 'move to Arsiv if Durum == "Bitti"'], movepos: ['Satırı konuma taşır (sona, başa, N. satıra, yukarı/aşağı).', 'move 2 to end'],
  movecol: ['Sütunu taşır (sona, başa, bir sütunun yerine, sola/sağa).', 'move Fiyat to end'], list: ['Sayfayı değiştirmeden sonuç tablosu gösterir.', 'list Ürün, Tutar if Tutar > 1000'],
  sum: ['Sütunun altına TOPLA formülü yazar.', 'Tutar() sum'], avg: ['Sütunun altına ORTALAMA formülü yazar.', 'avg Fiyat'], count: ['Dolu hücre sayısı formülü yazar.', 'count Ürün'],
  min: ['Sütunun altına MİN formülü yazar.', 'min Fiyat'], max: ['Sütunun altına MAK formülü yazar.', 'max Fiyat'],
  chain: ['Yeni zincir adımı: sonraki adım öncekinin bulduğu satırlarda sürer.', 'list if Adet > 10 -> color green'],
  'g-src': ['Kaynak sütunlar: değerleri hedefe gönderilecek sütunlar (list A, C).', 'list A, C to K'], 'g-copy': ['copy Sütun = değerleri gönder (list gibi; copy all ayrı).', 'copy A to K name Dikkatli OL color yellow'],
  'g-expr': ['Satır içi hesap: def yazmadan ifade (A * 1.2, Adet * Fiyat, upper(Ürün)).', 'list Fiyat * 1.2 to K'], 'g-apply': ['Kaynağa fonksiyon (def) uygular; sonuç hedefe yazılır.', 'list Ürün apply Fonk() to K'],
  'g-pick': ['Sonucun SIRA numaraları (sayfa satırı değil): 1,3 · 2:5 · first 3 · last 2.', 'list A choose 1,3 to K'], 'g-pickask': ['Yalın choose: işaretli seçim listesi açar; seçim metne «choose 1,3» olarak yazılır.', 'new list A choose'],
  'g-unique': ['Yinelenenleri atar (ilk görülen kalır).', 'list Müşteri unique to K'], 'g-sort': ['Sıralar (asc/desc; çok anahtar).', 'list Ürün sort Tutar desc to K'],
  'g-top': ['En büyük N satır.', 'list Ürün top 3 Tutar to K'], 'g-bottom': ['En küçük N satır.', 'list Ürün bottom 2 Fiyat to K'],
  'g-tocol': ['Değerleri sütuna yazar (başlığın altından; dolu hücre varsa sorar).', 'list A to K'], 'g-tocell': ['Hücreden aşağı yazar.', 'list A to K5'],
  'g-append': ['Sütunun son dolu hücresinin altına ekler.', 'list A choose 1,3 append to E name GEREKLİ'], 'g-name': ['Hedefin başlığı (birden çok: virgülle).', 'name GEREKLİ'], 'g-link': ['Değer yerine canlı bağlantı formülü (=A2).', 'list A to K link'],
  name: ['Hedefin başlığı.', 'name GEREKLİ'], link: ['Canlı bağlantı formülü yazar.', 'link'], unique: ['Yinelenenleri atar.', 'unique'], sort: ['Sıralar.', 'sort Tutar desc'], top: ['En büyük N.', 'top 3 Tutar'], bottom: ['En küçük N.', 'bottom 2 Fiyat'], apply: ['Kaynağa def uygular.', 'apply Fonk()'],
  graph: ['Grafik ekler: x = yatay eksen, y = değerler (y D, F çoklu seri).', 'graph x Ürün, y Tutar to K1'], pic: ['Hücreye görsel ekler (dosya penceresi açılır).', 'add pic to K2'],
  fto: ['Formülü bu sütunun bütün veri satırlarına yazar (satır numarası kayar).', '=D2*E2 to Net'], frows: ['Yalnız bu satırlara yazar.', '=D2*E2 to Net rows 5:15']
};
const PAL_CMD = [
  ['Fonksiyon (def)', [['fn', 'fn', 'Ad()'], ['defnew', 'def', 'def yaz']]],
  ['Satır seçimi', [['rows', 'rows', 'rows'], ['if', 'if', 'if'], ['all', 'all', 'all']]],
  ['Arama', [['choose', 'choose', 'choose'], ['append', 'append', 'append']]],
  ['Aktarma', [['new', 'new', 'new'], ['to', 'to', 'to'], ['wot', 'wot', 'wot'], ['only', 'only', 'only'], ['copy', 'copy', 'copy all to'], ['duplicate', 'duplicate', 'duplicate']]],
  ['Koşul ve işlem', [['color', 'color', 'color'], ['del', 'del', 'del'], ['move', 'move', 'move to'], ['movepos', 'move', 'move 2 to end'], ['movecol', 'move', 'move Sütun'], ['list', 'list', 'list']]],
  ['Özet', [['sum', 'sum', 'sum'], ['avg', 'avg', 'avg'], ['count', 'count', 'count'], ['min', 'min', 'min'], ['max', 'max', 'max']]],
  ['Gönder (kaynak → hedef)', [['g-src', 'list', 'list A (kaynak)'], ['g-copy', 'copy', 'copy A (kaynak)'], ['g-expr', 'list', 'ifade (A * 1.2)'], ['g-apply', 'apply', 'Dönüştür (apply)'], ['g-pick', 'choose', 'choose 1,3'], ['g-pickask', 'choose', 'choose (liste)'],
    ['g-unique', 'unique', 'unique'], ['g-sort', 'sort', 'sort'], ['g-top', 'top', 'top N'], ['g-bottom', 'bottom', 'bottom N'], ['g-tocol', 'to', 'to Sütun'], ['g-tocell', 'to', 'to Hücre'], ['g-append', 'to', 'append to'], ['g-name', 'name', 'name'], ['g-link', 'link', 'link']]],
  ['Zincir', [['chain', 'chain', '->']]]
];
function cardInfo(id) {
  const cards = (XC() && XC().CARDS) || []; const c = cards.find(x => x.id === CARD_OF[id]);
  const d = DESC[id] || ['', ''];
  return { desc: c ? c.desc : d[0], ex: c ? c.example : d[1] };
}

// ================= Bileşen =================
let uid = 0;
function attach(input, host, opts) {
  if (input && input._xb) { try { input._xb.detach(); } catch (e) { } input._xb = null; }
  const inst = attach0(input, host, opts); if (input && inst) input._xb = inst; return inst;
}
function attach0(input, host, opts) {
  opts = Object.assign({ mode: 'command' }, opts || {});
  const defMode = opts.mode === 'def';
  const multi = input.tagName === 'TEXTAREA';
  const id = ++uid;
  const S = { open: false, pinned: !!LS.get('pin', false), auto: LS.get('auto', true) !== false, dismissed: false, M: null, lastGood: null, text: null,
    sel: null, curStep: 0, ctx: null, pv: null, pvGen: 0, pvT: 0, counts: [], self: false, q: '', keepEd: false, focusBox: null, justDragged: false, poll: 0, rt: null };

  // ---------- iskelet ----------
  const root = el('div', { class: 'xb-root ' + (opts.mount ? 'xb-mounted' : 'xb-float'), role: 'region', 'aria-label': 'Blok şeridi', 'data-xb': id });
  const modeTag = el('span', { class: 'xb-mode' });
  const runBtn = el('button', { type: 'button', class: 'xb-btn xb-primary xb-run', title: 'Çalıştır (Enter ile aynı)', text: '▶ Çalıştır', onclick: () => doRun() });
  const autoBtn = el('button', { type: 'button', class: 'xb-btn xb-auto', title: 'Yazmaya başlayınca kendiliğinden açılsın mı?', onclick: () => { S.auto = !S.auto; LS.set('auto', S.auto); paintHead(); } });
  const pinBtn = el('button', { type: 'button', class: 'xb-ib xb-pin', title: 'Sabitle: girdi dışına çıkınca da açık kalsın', 'aria-label': 'Sabitle', text: '📌', onclick: () => { S.pinned = !S.pinned; LS.set('pin', S.pinned); paintHead(); } });
  const closeBtn = el('button', { type: 'button', class: 'xb-ib xb-x', title: 'Gizle (Esc)', 'aria-label': 'Gizle', text: '×', onclick: () => { close(); S.dismissed = true; } });
  const head = el('div', { class: 'xb-head' }, el('b', { class: 'xb-title', text: 'Bloklar' }), modeTag, el('span', { class: 'xb-grow' }), runBtn, autoBtn, pinBtn, closeBtn);
  const strip = el('div', { class: 'xb-strip', role: 'list', 'aria-label': 'Bloklar' });
  const errLine = el('div', { class: 'xb-errline', role: 'alert' });
  const secBlk = el('section', { class: 'xb-sec xb-blk' }, el('div', { class: 'xb-st' }, 'BLOKLAR', el('small', { text: ' (tıkla, değiştir)' })), strip, errLine);
  const edBox = el('div', { class: 'xb-ed' });
  const secEd = el('section', { class: 'xb-sec xb-eds xb-hide' }, edBox);
  const q = el('input', { class: 'xb-q', type: 'search', placeholder: 'Parça ara…', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Parça ara' });
  const palBox = el('div', { class: 'xb-pal' });
  const desc = el('div', { class: 'xb-desc' });
  const secPal = el('section', { class: 'xb-sec xb-pals' }, el('div', { class: 'xb-st' }, 'PARÇALAR', el('small', { text: ' (tıkla, ekle)' })), q, palBox, desc);
  const pvBox = el('div', { class: 'xb-pv' });
  const secPv = el('section', { class: 'xb-sec xb-pvs' }, el('div', { class: 'xb-st' }, 'ÖN İZLEME'), pvBox);
  const body = el('div', { class: 'xb-body' }, secBlk, secEd, secPal, secPv);
  root.append(head, body);
  (opts.mount || document.body).append(root);
  let tog = null;
  if (opts.toggle !== false) {
    tog = el('button', { type: 'button', class: 'xb-tog', title: 'Blok şeridini aç / kapat', 'aria-label': 'Blok şeridi', text: '▦', onmousedown: e => e.preventDefault(), onclick: () => { S.dismissed = false; toggle(); } });
    const paneBar = multi && input.closest ? (input.closest('.xp-pane') || { querySelector: () => null }).querySelector('.xp-bar') : null;
    if (opts.toggleParent) opts.toggleParent.append(tog);
    else if (paneBar) paneBar.append(tog);   // panelin def editörü: düğme araç çubuğunda, kod kutusunun içinde değil
    else { const ref = input.parentElement && input.parentElement.classList.contains('xp-cin') ? input.parentElement : input; ref.insertAdjacentElement('afterend', tog); }
  }

  // ---------- odak: alan içine tıklamak girdinin düzenlemesini bitirmesin ----------
  root.addEventListener('mousedown', e => { if (!e.target.closest('input, select, textarea')) e.preventDefault(); });
  // girdiden alana geçen odakta, uygulamanın blur işleyicisi (klasik: hücreye yaz) çalışmasın
  const blurGuard = e => { if (e.target === input && e.relatedTarget && root.contains(e.relatedTarget)) e.stopImmediatePropagation(); };
  G.addEventListener('blur', blurGuard, true);
  root.addEventListener('focusout', e => {
    if (e.relatedTarget && (root.contains(e.relatedTarget) || e.relatedTarget === input)) return;
    setTimeout(() => {
      const a = document.activeElement;
      if (root.contains(a) || a === input) return;
      // odak alandan dışarı gitti: girdi doğal yoldan bırakılmış gibi davran (klasik hücre düzenlemesini kendi kuralıyla bitirir)
      try { input.dispatchEvent(new FocusEvent('blur')); } catch (er) { }
      if (!S.pinned) close();
    }, 0);
  });

  // ---------- girdi olayları ----------
  const onInput = () => {
    if (S.self) return;
    S.sel = null;
    const t = input.value;
    if (!S.open && S.auto && !S.dismissed && shouldOpen(t)) { open(); return; }
    if (S.open) refresh();
  };
  const onKey = e => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && S.open) { e.preventDefault(); e.stopImmediatePropagation(); close(); S.dismissed = true; return; }
    if (e.key === 'Tab' && !e.shiftKey && S.open && !multi && !acVisible()) {
      const b = strip.querySelector('.xb-box[tabindex="0"]');
      if (b) { e.preventDefault(); e.stopImmediatePropagation(); b.focus(); }
    }
  };
  const onCaret = () => { if (!S.open || !S.M) return; const k = caretStep(); if (k !== S.curStep) { S.curStep = k; markCur(); renderPal(); } };
  const onFocus = () => { S.dismissed = false; if (S.pinned && !S.open) open(); };
  const onBlur = () => setTimeout(() => { const a = document.activeElement; if (a === input || root.contains(a)) return; if (!S.pinned && S.open) close(); }, 160);
  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKey, true);
  input.addEventListener('keyup', onCaret); input.addEventListener('click', onCaret); input.addEventListener('select', onCaret);
  input.addEventListener('focus', onFocus); input.addEventListener('blur', onBlur);
  const onWin = () => { if (S.open) place(); };
  G.addEventListener('resize', onWin); G.addEventListener('scroll', onWin, true);
  q.addEventListener('input', () => { S.q = q.value; renderPal(); });
  q.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); const c = palBox.querySelector('.xb-chip'); if (c) c.click(); } if (e.key === 'Escape') { e.preventDefault(); q.value = ''; S.q = ''; renderPal(); input.focus(); } });
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); if (S.sel) { S.sel = null; renderEd(); markSel(); } input.focus(); }
    e.stopPropagation();   // uygulamanın kısayolları (ızgara gezinme) alan içindeyken çalışmasın
  });

  function acVisible() { return !!document.querySelector('.xp-ac.show'); }
  function hideAc() { document.querySelectorAll('.xp-ac.show').forEach(x => x.classList.remove('show')); }
  function shouldOpen(t) {
    t = clean(t).trim();
    if (defMode) return !!t;
    if (!t) return false;
    if (t[0] === '=') return /\sto\s/i.test(t);
    if (XC().isDef(t)) return true;
    if (/->/.test(t)) return true;
    let k = null; try { k = XP() && XP().classify ? XP().classify(t, host.wb()) : (XC().isCommand(t, host.wb()) ? 'command' : 'value'); } catch (e) { k = null; }
    if (k === 'command') return true;
    const w = firstWord(t);
    if (w && EN.has(w.toLowerCase()) && /\s/.test(t)) return true;
    if (/^[\p{L}_][\p{L}\p{N}_]*\(/u.test(t)) { try { const d = XC().parseDefs(host.wb().code || '').defs; return Object.keys(d).some(n => norm(n) === norm(firstWord(t))); } catch (e) { return false; } }
    return false;
  }
  function caretStep() {
    const M = S.M; if (!M || M.mode !== 'command') return 0;
    const p = input.selectionStart == null ? input.value.length : input.selectionStart;
    for (let i = M.steps.length - 1; i >= 0; i--) if (p >= M.steps[i].s - 2) return i;
    return 0;
  }

  // ---------- açma / kapama / konum ----------
  function open() {
    if (S.open) { place(); return; }
    S.open = true; root.classList.add('xb-show'); if (tog) tog.classList.add('on');
    S.text = null; refresh(); place();
    clearInterval(S.poll); S.poll = setInterval(() => { if (S.open && input.value !== S.text) refresh(); }, 350);
  }
  function close() {
    if (!S.open) return;
    S.open = false; root.classList.remove('xb-show'); if (tog) tog.classList.remove('on');
    S.sel = null; clearInterval(S.poll); clearTimeout(S.pvT); S.pvGen++;
  }
  function toggle() { if (S.open) close(); else open(); }
  function place() {
    if (opts.mount || !S.open) return;
    const r = input.getBoundingClientRect(); const vw = G.innerWidth, vh = G.innerHeight;
    const w = Math.min(1040, vw - 16);
    root.style.width = w + 'px';
    root.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
    const below = vh - r.bottom - 12, above = r.top - 12;
    if (below >= 260 || below >= above) { root.style.top = (r.bottom + 6) + 'px'; root.style.bottom = ''; root.style.maxHeight = Math.max(160, below) + 'px'; }
    else { root.style.top = ''; root.style.bottom = (vh - r.top + 6) + 'px'; root.style.maxHeight = Math.max(160, above) + 'px'; }
  }

  // ---------- yenileme ----------
  function model(t) {
    if (defMode) return { mode: 'def', text: t, tr: false, steps: [], errors: [] };
    return parseLine(t);
  }
  function refresh(force) {
    const t = input.value;
    if (t === S.text && !force) return;
    const changed = t !== S.text;
    S.text = t; S.M = model(t);
    const M = S.M;
    if (M.mode === 'command' && !M.errors.length && M.steps.some(s => s.boxes.length)) S.lastGood = M;
    if (S.sel && !(M.steps[S.sel.s] && M.steps[S.sel.s].boxes[S.sel.b])) S.sel = null;
    if (!S.sel) S.curStep = Math.min(caretStep(), Math.max(0, M.steps.length - 1));
    if (changed) { S.counts = []; S.rt = null; }
    if (!S.open) return;
    S.ctx = mkCtx(host, defMode ? t : null);
    renderStrip(); renderErr(); renderPal(); paintHead();
    if (S.keepEd) { const b = curBox(); const c = edBox.querySelector('.xb-ed-code'); if (b && c) c.textContent = b.text; }
    else renderEd();
    if (S.focusBox) { const f = S.focusBox; S.focusBox = null; const bx = strip.querySelector(`.xb-box[data-s="${f.s}"][data-b="${f.b}"]`) || strip.querySelector('.xb-box[tabindex="0"]'); if (bx) bx.focus(); else input.focus(); }
    if (changed || force) schedulePv();
    requestAnimationFrame(place);
  }
  function curBox() { return S.sel && S.M.steps[S.sel.s] ? S.M.steps[S.sel.s].boxes[S.sel.b] : null; }
  function paintHead() {
    const M = S.M || { mode: 'command' };
    modeTag.textContent = M.mode === 'def' ? 'def (Python)' : M.mode === 'formula' ? 'Formül' : 'Komut';
    modeTag.className = 'xb-mode xb-m-' + M.mode;
    autoBtn.textContent = (S.auto ? '☑' : '☐') + ' Kendiliğinden aç';
    autoBtn.classList.toggle('on', S.auto);
    pinBtn.classList.toggle('on', S.pinned); pinBtn.setAttribute('aria-pressed', S.pinned ? 'true' : 'false');
    runBtn.textContent = defMode || M.mode === 'def' ? (defMode ? '▶ Çalıştır (def)' : '↵ Fonksiyonlara ekle') : '▶ Çalıştır';
  }

  // ---------- metni yaz ----------
  function setText(t, caret) {
    const a = document.activeElement;
    if (a !== input && !root.contains(a)) { try { input.focus({ preventScroll: true }); } catch (e) { } }
    S.self = true;
    try {
      input.value = t;
      const c = caret == null ? t.length : caret;
      try { input.setSelectionRange(c, c); } catch (e) { }
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } finally { S.self = false; }
    hideAc();
  }
  function applyM(m2, sel, keepEd) {
    const B = buildText(m2);
    let caret = null;
    if (sel && B.pos[sel.s] && B.pos[sel.s][sel.b]) caret = B.pos[sel.s][sel.b][1];
    else if (m2._step != null && B.pos[m2._step]) caret = B.pos[m2._step].end != null ? B.pos[m2._step].end : null;
    setText(B.text, caret);
    S.sel = sel || null; if (sel) S.curStep = sel.s; else if (m2._step != null) S.curStep = m2._step;
    S.keepEd = !!keepEd; try { refresh(true); } finally { S.keepEd = false; }
  }
  function commitBox(i, j, text) {
    const M = S.M; const b = M.steps[i] && M.steps[i].boxes[j]; if (!b || b.text === text) return;
    const m2 = cloneM(M); OPS.replace(m2, i, j, text); applyM(m2, { s: i, b: j }, true);
  }
  function doRemove(i, j, kb) { const m2 = cloneM(S.M); const sel = OPS.remove(m2, i, j); if (kb) S.focusBox = sel || { s: 0, b: 0 }; applyM(m2, null); }
  function doMove(i, j, dir, kb) { const m2 = cloneM(S.M); const sel = OPS.move(m2, i, j, dir); if (kb) S.focusBox = sel; applyM(m2, S.sel ? sel : null); }
  function doMoveTo(fs, fb, ts, tb) { const m2 = cloneM(S.M); const sel = OPS.moveTo(m2, fs, fb, ts, tb); applyM(m2, sel); }
  function select(i, j) { S.sel = { s: i, b: j }; S.curStep = i; markSel(); markCur(); renderEd(); renderPal(); }

  // ---------- BLOKLAR ----------
  function srcNode() {
    const ctx = S.ctx; const n = ctx && ctx.T ? ctx.T.rows.length : 0;
    return el('div', { class: 'xb-src', title: 'Kaynak tablo' }, el('span', { class: 'xb-src-i', text: '▦' }), el('b', { text: ctx ? ctx.active : '' }), el('small', { text: n + ' satır' }));
  }
  function arrow(i) {
    const c = S.counts[i];
    return el('div', { class: 'xb-arrow', 'data-i': i, title: i ? `${i}. adımdan çıkan satır sayısı` : 'Tablodaki veri satırı' }, el('span', { class: 'xb-cnt', text: c == null ? '…' : String(c) }));
  }
  function needWarn(st, b) {
    if (b.kind !== 'del' && b.kind !== 'move') return '';
    if (b.kind === 'move') { const L = localStep(b.text); if (L && L.moveSrc) return ''; }
    const has = st.boxes.some(x => x.kind === 'if' || x.kind === 'rows' || x.kind === 'choose');
    return has ? '' : `«${b.word || b.kind}» için koşul (if), satır aralığı (rows) ya da arama (choose) gerekli; koşulsuz çalışmaz.`;
  }
  function renderStrip() {
    strip.innerHTML = '';
    const M = S.M;
    if (M.mode === 'def') return renderDefStrip();
    let view = M, stale = false;
    if (M.mode === 'command' && M.errors.length && !M.steps.some(s => s.boxes.some(b => b.kind !== 'raw')) && S.lastGood && clean(input.value).trim()) { view = S.lastGood; stale = true; }
    strip.classList.toggle('xb-stale', stale);
    strip.append(srcNode());
    if (!clean(input.value).trim()) { strip.append(arrow(0), el('div', { class: 'xb-hint0', text: 'Başlamak için bir parça seçin' })); return; }
    view.steps.forEach((st, i) => {
      strip.append(arrow(i));
      const g = el('div', { class: 'xb-step' + (st.err ? ' xb-err' : '') + (i === S.curStep ? ' xb-cur' : ''), 'data-step': i, role: 'group', 'aria-label': (i + 1) + '. adım', title: st.err || '' });
      if (!st.boxes.length) g.append(el('div', { class: 'xb-empty', text: 'boş adım — parça ekleyin' }));
      st.boxes.forEach((b, j) => { if (j) g.append(el('span', { class: 'xb-join' })); g.append(boxEl(st, b, i, j, stale)); });
      g.addEventListener('click', e => { if (!e.target.closest('.xb-box')) { S.curStep = i; markCur(); renderPal(); } });
      strip.append(g);
    });
    strip.append(arrow(view.steps.length), el('div', { class: 'xb-sink', title: 'Sonuç' }, el('span', { class: 'xb-sink-t', text: S.pv && S.pv.short ? S.pv.short : 'sonuç' })));
    paintRt();
  }
  function boxEl(st, b, i, j, stale) {
    let K = KIND[b.kind] || ['?', 'raw'];
    if (b.implied) K = b.kind === 'if' ? ['Koşul', K[1]] : ['Kaynak', K[1]];
    else if (b.kind === 'to' && b.appendTo) K = ['Sona ekle', 'out'];
    else if (b.kind === 'copy' && b.src) K = ['Kaynak (copy)', 'sel'];
    else if (b.kind === 'choose' && (b.pick || b.bare)) K = [b.bare ? 'Seç (liste)' : 'Seç (sıra)', 'sel'];
    const on = S.sel && S.sel.s === i && S.sel.b === j;
    const warn = needWarn(st, b);
    const ctl = (t, tt, f) => el('button', { type: 'button', class: 'xb-cb', tabindex: '-1', title: tt, 'aria-label': tt, text: t, onclick: e => { e.stopPropagation(); f(); } });
    const d = el('div', { class: `xb-box xb-c-${K[1]}${on ? ' xb-on' : ''}${b.err ? ' xb-err' : ''}`, tabindex: stale ? '-1' : '0', role: 'listitem', 'data-s': i, 'data-b': j, 'data-kind': b.kind,
      title: (b.err ? '⚠ ' + b.err + '\n' : '') + K[0] + ': ' + b.text + (stale ? '' : '\nTıkla / Enter: düzenle · Delete: sil · Alt+←/→: taşı') },
      el('span', { class: 'xb-k', text: K[0] }), el('span', { class: 'xb-t', text: b.text }),
      warn ? el('span', { class: 'xb-warn', title: warn, text: '⚠ koşul yok' }) : null,
      stale ? null : el('span', { class: 'xb-ctl' }, ctl('◀', 'Sola / önceki adıma taşı', () => doMove(i, j, -1)), ctl('▶', 'Sağa / sonraki adıma taşı', () => doMove(i, j, 1)), ctl('×', 'Sil', () => doRemove(i, j))));
    if (!stale) {
      d.addEventListener('click', e => { if (S.justDragged || e.target.closest('.xb-ctl')) return; select(i, j); });
      d.addEventListener('keydown', e => boxKey(e, i, j));
      d.addEventListener('pointerdown', e => startDrag(e, d, i, j));
    }
    return d;
  }
  function boxKey(e, i, j) {
    const k = e.key;
    if (k === 'Enter' || k === ' ') { e.preventDefault(); select(i, j); const f = edBox.querySelector('select, input, button.xb-chip, button.xb-sw'); if (f) f.focus(); }
    else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); doRemove(i, j, true); }
    else if (e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight')) { e.preventDefault(); doMove(i, j, k === 'ArrowLeft' ? -1 : 1, true); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault(); const all = [...strip.querySelectorAll('.xb-box[tabindex="0"]')]; const at = all.indexOf(e.currentTarget);
      const nx = all[at + (k === 'ArrowLeft' ? -1 : 1)]; if (nx) nx.focus();
    }
  }
  function startDrag(e, d, i, j) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('.xb-ctl')) return;
    const x0 = e.clientX, y0 = e.clientY; let drag = false, ghost = null, target = null;
    const clear = () => strip.querySelectorAll('.xb-drop-l, .xb-drop-r, .xb-drop-in').forEach(x => x.classList.remove('xb-drop-l', 'xb-drop-r', 'xb-drop-in'));
    const mv = ev => {
      if (!drag && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!drag) { drag = true; d.classList.add('xb-drag'); ghost = el('div', { class: 'xb-ghost', text: d.querySelector('.xb-t').textContent }); document.body.append(ghost); }
      ghost.style.left = (ev.clientX + 10) + 'px'; ghost.style.top = (ev.clientY + 10) + 'px';
      clear(); target = null;
      const t = document.elementFromPoint(ev.clientX, ev.clientY);
      const bx = t && t.closest ? t.closest('.xb-box') : null, sg = t && t.closest ? t.closest('.xb-step') : null;
      if (bx && bx !== d && strip.contains(bx)) { const r = bx.getBoundingClientRect(); const after = ev.clientX > r.left + r.width / 2; target = { s: +bx.dataset.s, b: +bx.dataset.b + (after ? 1 : 0) }; bx.classList.add(after ? 'xb-drop-r' : 'xb-drop-l'); }
      else if (sg && strip.contains(sg)) { target = { s: +sg.dataset.step, b: 1e9 }; sg.classList.add('xb-drop-in'); }
    };
    const up = () => {
      G.removeEventListener('pointermove', mv); G.removeEventListener('pointerup', up);
      if (ghost) ghost.remove(); d.classList.remove('xb-drag'); clear();
      if (drag) { S.justDragged = true; setTimeout(() => { S.justDragged = false; }, 0); if (target) doMoveTo(i, j, target.s, target.b); }
    };
    G.addEventListener('pointermove', mv); G.addEventListener('pointerup', up);
  }
  function markSel() { strip.querySelectorAll('.xb-box').forEach(b => b.classList.toggle('xb-on', !!S.sel && +b.dataset.s === S.sel.s && +b.dataset.b === S.sel.b)); }
  function markCur() { strip.querySelectorAll('.xb-step').forEach(g => g.classList.toggle('xb-cur', +g.dataset.step === S.curStep)); }
  function renderErr() {
    errLine.innerHTML = '';
    const M = S.M; let msgs = [];
    if (M.mode === 'command' && clean(input.value).trim()) msgs = M.errors.map(e => (M.steps.length > 1 ? `${e.step + 1}. adım: ` : '') + e.msg);
    if (M.mode === 'def' && S.defP && S.defP.errors.length) msgs = S.defP.errors.slice(0, 4).map(e => `Satır ${e.line}: ${e.msg}`);
    errLine.classList.toggle('show', msgs.length > 0);
    msgs.slice(0, 4).forEach(m => errLine.append(el('div', { text: '⚠ ' + m })));
    // yazım hatası önerileri: tek tıkla düzelt
    if (M.mode === 'command') for (const er of (M.errors || []).filter(e => e.fix && e.s != null).slice(0, 4)) {
      const b = el('button', { type: 'button', class: 'xb-btn xb-sm xb-primary xb-fix', text: 'Düzelt: ' + er.fix, title: `«${er.word}» → «${er.fix}»` });
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('click', () => { const t = M.text; if (t.slice(er.s, er.e) === er.word) { setText(t.slice(0, er.s) + er.fix + t.slice(er.e)); try { input.focus({ preventScroll: true }); } catch (e) { } } });
      errLine.append(b);
    }
  }
  // def modunda: fonksiyon kutuları (tıkla → satırına git)
  function renderDefStrip() {
    strip.classList.remove('xb-stale');
    const t = input.value; let P;
    try { P = XC().parseDefs(defMode ? t : t.trim()); } catch (e) { P = { defs: {}, errors: [{ line: 1, msg: String(e.message || e) }], failed: {} }; }
    S.defP = P;
    const cur = curDefName(P);
    strip.append(srcNode());
    const names = Object.keys(P.defs);
    if (!names.length && !Object.keys(P.failed || {}).length) { strip.append(arrow(0), el('div', { class: 'xb-hint0', text: 'Fonksiyon yok — PARÇALAR\'dan «def» ekleyin' })); return; }
    strip.append(arrow(0));
    const g = el('div', { class: 'xb-step xb-cur', 'data-step': 0 });
    let j = 0;
    for (const n of names) {
      const d = P.defs[n];
      let tgt = null; try { tgt = XC().resolveColumn(S.ctx.wb, S.ctx.si, n); } catch (e) { tgt = null; }
      if (j) g.append(el('span', { class: 'xb-join' }));
      const bx = el('div', { class: 'xb-box xb-c-fn' + (n === cur ? ' xb-on' : ''), tabindex: '0', role: 'listitem', 'data-s': 0, 'data-b': j++, 'data-kind': 'def', title: 'Satır ' + d.line + ' — tıkla: satıra git' },
        el('span', { class: 'xb-k', text: 'def · satır ' + d.line }), el('span', { class: 'xb-t', text: `${n}(${d.params.join(', ')})` }),
        el('span', { class: 'xb-sub', text: tgt ? `→ ${tgt.letter}${tgt.header ? ' ' + tgt.header : ''}` : '→ yeni sütun' }));
      bx.addEventListener('click', () => gotoLine(d.line));
      bx.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); gotoLine(d.line); } });
      g.append(bx);
    }
    for (const k of Object.keys(P.failed || {})) {
      const f = P.failed[k];
      if (j) g.append(el('span', { class: 'xb-join' }));
      const bx = el('div', { class: 'xb-box xb-c-fn xb-err', tabindex: '0', 'data-s': 0, 'data-b': j++, 'data-kind': 'def', title: f.msg }, el('span', { class: 'xb-k', text: 'hatalı · satır ' + f.line }), el('span', { class: 'xb-t', text: k }));
      bx.addEventListener('click', () => gotoLine(f.line)); g.append(bx);
    }
    strip.append(g, arrow(1), el('div', { class: 'xb-sink' }, el('span', { class: 'xb-sink-t', text: S.pv && S.pv.short ? S.pv.short : 'sonuç' })));
  }
  function caretLine() { const p = input.selectionStart == null ? input.value.length : input.selectionStart; return input.value.slice(0, p).split('\n').length; }
  function curDefName(P) {
    const names = Object.keys(P.defs); if (!names.length) return null;
    if (!multi) return names[0];
    const ln = caretLine(); let best = null;
    for (const n of names) if (P.defs[n].line <= ln && (!best || P.defs[n].line > P.defs[best].line)) best = n;
    return best || names[0];
  }
  function gotoLine(n) {
    const lines = input.value.split('\n'); let pos = 0; for (let i = 0; i < n - 1 && i < lines.length; i++) pos += lines[i].length + 1;
    input.focus(); try { input.setSelectionRange(pos, pos + (lines[n - 1] || '').length); } catch (e) { }
    S.text = null; refresh();
  }

  // ---------- DÜZENLEYİCİ ----------
  function renderEd() {
    edBox.innerHTML = '';
    const b = curBox();
    secEd.classList.toggle('xb-hide', !b);
    if (!b) return;
    const i = S.sel.s, j = S.sel.b, K = KIND[b.kind] || ['?', 'raw'];
    const node = editorFor(b, i, j);
    edBox.append(
      el('div', { class: 'xb-ed-h' }, el('span', { class: 'xb-k xb-c-' + K[1], text: K[0] }), el('code', { class: 'xb-ed-code', text: b.text }), el('span', { class: 'xb-grow' }),
        el('button', { type: 'button', class: 'xb-btn xb-sm', text: 'Sil', onclick: () => doRemove(i, j) }),
        el('button', { type: 'button', class: 'xb-btn xb-sm xb-primary', text: 'Tamam', onclick: () => { S.sel = null; renderEd(); markSel(); input.focus(); } })),
      ...(b.err ? [el('div', { class: 'xb-ed-err', text: '⚠ ' + b.err })] : []),
      node);
    edBox.querySelectorAll('input:not([type=search]), select').forEach(x => x.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); S.sel = null; renderEd(); markSel(); input.focus(); } }));
  }
  function editorFor(b, i, j) {
    const ctx = S.ctx, tr = S.M.tr;
    const commit = t => commitBox(i, j, t);
    const w = k => tr && TRW[k] ? TRW[k] : k;
    const L = b.kind === 'formula' || b.kind === 'fto' || b.kind === 'frows' || b.kind === 'raw' ? null : localStep(b.text);
    const word = b.implied ? '' : (b.word || firstWord(b.text));
    const wj = (w, rest) => w ? (rest ? w + ' ' + rest : w) : rest;
    if (b.fix) return edFix(b, commit);
    switch (b.kind) {
      case 'fn': return edFn(b, ctx, commit);
      case 'rows': return edRows((L && L.rows) || [], items => commit(`${word} ${rowsText(items, tr)}`), tr, ctx);
      case 'frows': return edRows(parseRowsSpec(b.text.slice(word.length).trim()), items => commit(`${word} ${rowsText(items, false)}`), false, ctx);
      case 'if': return edCond(b.text.slice(word.length).trim(), ctx, c => commit(wj(word, c)), tr);
      case 'color': return edColor(L, word, commit, tr);
      case 'to': return edTarget(b, L, ctx, commit, tr);
      case 'name': return edName(b, word, commit);
      case 'unique': return edCols(L, 'unique', word, ctx, commit);
      case 'sort': return edSort(L, word, ctx, commit, tr);
      case 'top': case 'bottom': return edTop(L, b.kind, word, ctx, commit);
      case 'apply': return edApply(L, word, ctx, commit);
      case 'link': return el('p', { class: 'xb-muted', text: 'Değer yerine canlı bağlantı formülü yazılır (=A2; başka sayfaya =Sayfa1!A2): kaynak değişince hedef de değişir. Ayarı yok.' });
      case 'choose': if (b.pick || (L && L.pick)) return edPick(L, word, commit, tr, ctx); if (b.bare || (L && L.pickAsk)) return el('p', { class: 'xb-muted', text: 'Yalın choose: ÖN İZLEME bölümündeki listeden satırları işaretleyin; seçim metne «choose 1,3» olarak yazılır.' }); if (b.filterOnly || (L && L.chooseIf)) return el('p', { class: 'xb-muted', text: 'choose if = süzgeç (arama kutusu açılmaz); koşulu yanındaki «if» kutusundan düzenleyin.' }); return edCols(L, b.kind, word, ctx, commit);
      case 'list': if (L && L.src && L.src.some(x => x.kind === 'expr')) return edSrc(b, word, ctx, commit); return edCols(L, b.kind, word, ctx, commit);
      case 'append': return edSheet(L && L.append, ctx, n => commit(`${word} ${sheetRef(n)}`), { exclude: ctx.active });
      case 'copy': { if (b.src || (L && L.copySrc)) return edSrc(b, word, ctx, commit); const aw = (/^\s*\S+\s+(\S+)\s+to\b/i.exec(b.text) || [])[1]; const allW = aw && XC().KEYWORDS[fold(aw)] === 'all' ? aw : w('all'); return edSheet(L && L.to, ctx, n => commit(`${word} ${allW} ${b.toWord || 'to'} ${sheetRef(n)}`), { exclude: ctx.active }); }
      case 'duplicate': return edSheet(L && L.to, ctx, n => commit(n ? `${word} ${b.toWord || 'to'} ${sheetRef(n)}` : word), { optional: true, exclude: ctx.active });
      case 'move': return edMove(b, L, word, ctx, commit, tr);
      case 'wot': case 'only': case 'sum': case 'avg': case 'count': case 'min': case 'max': return edCols(L, b.kind, word, ctx, commit);
      case 'fto': return edFto(b, ctx, commit);
      case 'raw': return edRaw(b.text, commit, 'Anlaşılmayan parça — düzeltin ya da silin');
      case 'formula': return edRaw(b.text, commit, 'Formül');
      default: return el('p', { class: 'xb-muted', text: (DESC[b.kind] || [''])[0] || 'Bu parçanın ayarı yok.' });
    }
  }
  const row = (...k) => el('div', { class: 'xb-crow' }, ...k);
  const lab = t => el('span', { class: 'xb-lab', text: t });
  function chipBtn(text, on, f, title, extra) { return el('button', { type: 'button', class: 'xb-chip xb-opt' + (on ? ' on' : '') + (extra ? ' ' + extra : ''), title: title || null, 'aria-pressed': on ? 'true' : 'false', text, onclick: f }); }
  function edRaw(text, commit, label) {
    const inp = el('input', { class: 'xb-in xb-wide', value: text, spellcheck: 'false', 'aria-label': label });
    inp.addEventListener('input', () => commit(inp.value));
    return el('div', null, row(lab(label)), row(inp));
  }
  function edFn(b, ctx, commit) {
    const m = /^([\p{L}_][\p{L}\p{N}_]*)\(([\s\S]*)\)$/u.exec(b.text) || [null, b.text.replace(/\(.*/, ''), ''];
    let name = m[1], args = m[2];
    const names = Object.keys(ctx.defs);
    const nameIn = el('input', { class: 'xb-in', value: name, spellcheck: 'false', 'aria-label': 'Fonksiyon adı' });
    const argIn = el('input', { class: 'xb-in', value: args, spellcheck: 'false', placeholder: '(boş: satırın sütunları)', 'aria-label': 'Argümanlar' });
    const out = () => commit(`${name}(${args})`);
    const chips = el('div', { class: 'xb-chips' }, ...names.map(n => chipBtn(n + '()', norm(n) === norm(name), () => { name = n; nameIn.value = n; out(); chips.querySelectorAll('.xb-opt').forEach(c => c.classList.toggle('on', c.textContent === n + '()')); }, 'def ' + n + '(' + ctx.defs[n].params.join(', ') + ')')));
    nameIn.addEventListener('input', () => { name = nameIn.value.trim().replace(/\s+/g, '_') || 'Yeni'; out(); });
    argIn.addEventListener('input', () => { args = argIn.value; out(); });
    const d = ctx.defs[Object.keys(ctx.defs).find(n => norm(n) === norm(name))];
    return el('div', null, row(lab('Fonksiyon')), names.length ? chips : el('p', { class: 'xb-muted', text: 'Çalışma kitabında def yok; ad yazın (önce Fonksiyonlar sekmesinde tanımlayın).' }),
      row(lab('Ad'), nameIn, lab('Argüman'), argIn),
      d ? el('p', { class: 'xb-muted', text: `Hedef sütun: ${name} · girdiler: ${d.params.join(', ') || '—'}` }) : el('p', { class: 'xb-muted xb-warn-t', text: `«${name}» adında def yok.` }));
  }
  function edRows(items, onChange, tr, ctx) {
    items = (items || []).map(x => Object.assign({}, x));
    if (!items.length) items.push({ type: 'range', a: 1, b: Infinity });
    const box = el('div');
    const T = ctx && ctx.T; const first = T && T.rows.length ? T.rows[0] + 1 : 2, last = T && T.rows.length ? T.rows[T.rows.length - 1] + 1 : 2;
    const emit = () => onChange(items);
    function draw() {
      box.innerHTML = '';
      items.forEach((it, k) => {
        const kind = it.type === 'first' ? 'first' : it.type === 'last' ? 'last' : (it.b == null || it.b === Infinity) ? 'from' : it.a === it.b ? 'one' : 'range';
        const sel = el('select', { class: 'xb-in', 'aria-label': 'Satır biçimi' }, ...[['range', 'Aralık a:b'], ['one', 'Tek satır'], ['from', 'a\'dan sona'], ['first', 'İlk n'], ['last', 'Son n']].map(([v, t]) => el('option', { value: v, text: t, selected: v === kind })));
        const num = (v, lbl, f) => { const x = el('input', { class: 'xb-in xb-num', type: 'number', min: '1', step: '1', value: String(v), 'aria-label': lbl }); x.addEventListener('input', () => { const n = Math.max(1, Math.floor(+x.value || 1)); f(n); emit(); }); return x; };
        sel.addEventListener('change', () => {
          const v = sel.value, a = it.a || first;
          if (v === 'first' || v === 'last') items[k] = { type: v, n: it.n || 10 };
          else if (v === 'one') items[k] = { type: 'range', a, b: a };
          else if (v === 'from') items[k] = { type: 'range', a, b: Infinity };
          else items[k] = { type: 'range', a, b: Math.max(a, (it.b && isFinite(it.b) && it.b > a) ? it.b : last) };
          draw(); emit();
        });
        const parts = [sel];
        if (kind === 'first' || kind === 'last') parts.push(num(it.n || 10, 'Satır sayısı', n => { it.n = n; }));
        else if (kind === 'one') parts.push(num(it.a, 'Satır', n => { it.a = n; it.b = n; }));
        else if (kind === 'from') parts.push(num(it.a, 'İlk satır', n => { it.a = n; }), lab('→ sona kadar'));
        else parts.push(num(it.a, 'İlk satır', n => { it.a = n; if (it.b < n) it.b = n; }), lab(':'), num(it.b, 'Son satır', n => { it.b = Math.max(n, it.a); }));
        if (items.length > 1) parts.push(el('button', { type: 'button', class: 'xb-ib', title: 'Kaldır', 'aria-label': 'Kaldır', text: '×', onclick: () => { items.splice(k, 1); draw(); emit(); } }));
        box.append(row(...parts));
      });
      box.append(row(el('button', { type: 'button', class: 'xb-btn xb-sm', text: '+ satır / aralık ekle', onclick: () => { items.push({ type: 'range', a: last, b: last }); draw(); emit(); } }),
        chipBtn(tr ? 'ilk 10' : 'first 10', false, () => { items = [{ type: 'first', n: 10 }]; draw(); emit(); }),
        chipBtn(tr ? 'son 5' : 'last 5', false, () => { items = [{ type: 'last', n: 5 }]; draw(); emit(); }),
        chipBtn(`tüm veri (${first}:${last})`, false, () => { items = [{ type: 'range', a: first, b: last }]; draw(); emit(); })));
      box.append(el('p', { class: 'xb-muted', text: 'Ekranda görünen satır numaraları; başlık satırı hep atlanır.' }));
    }
    draw(); return box;
  }
  function edCond(src, ctx, onChange, tr) {
    let rows = splitCond(src).map(x => Object.assign(parseClause(x.text), { join: x.join || 'and', word: x.word }));
    if (!rows.length || (rows.length === 1 && rows[0].type === 'raw' && !rows[0].text)) rows = [Object.assign(parseClause(defaultCond(ctx)), { join: 'and' })];
    const box = el('div', { class: 'xb-cond' });
    const codeLn = el('code', { class: 'xb-cond-out' });
    const typeOf = n => ctx.type(n);
    const emit = () => { const c = genCond(rows, typeOf, tr); codeLn.textContent = c; onChange(c); };
    const defNames = Object.keys(ctx.defs);
    const TYN = { text: 'metin → tırnaklı', date: 'tarih → tırnaklı', num: 'sayı → tırnaksız', bool: 'DOĞRU/YANLIŞ', any: 'karışık' };
    let dl = 0;
    function draw() {
      box.innerHTML = '';
      rows.forEach((r, k) => {
        const parts = [];
        if (k) { const js = el('select', { class: 'xb-in xb-join-s', 'data-r': 'join', 'aria-label': 'Bağlaç' }, el('option', { value: 'and', text: tr ? 've (and)' : 'and (ve)', selected: r.join === 'and' }), el('option', { value: 'or', text: tr ? 'veya (or)' : 'or (veya)', selected: r.join === 'or' })); js.addEventListener('change', () => { r.join = js.value; r.word = null; emit(); }); parts.push(js); }
        else parts.push(lab(tr ? 'eğer' : 'if'));
        const notB = chipBtn(tr ? 'değil' : 'not', !!r.not, () => { if (r.type === 'raw') return; r.not = !r.not; notB.classList.toggle('on', r.not); emit(); }, 'Koşulun tersi');
        const kindS = el('select', { class: 'xb-in', 'data-r': 'kind', 'aria-label': 'Koşul türü' }, el('option', { value: 'cmp', text: 'Sütun', selected: r.type === 'cmp' }), el('option', { value: 'def', text: 'Fonksiyon (def)', selected: r.type === 'def' }), el('option', { value: 'raw', text: 'İfade', selected: r.type === 'raw' }));
        kindS.addEventListener('change', () => {
          const v = kindS.value;
          if (v === 'cmp') Object.assign(r, parseClause(defaultCond(ctx)), { not: r.not && r.type !== 'raw' });
          else if (v === 'def') { r.type = 'def'; r.name = defNames.find(n => /uygun/i.test(n)) || defNames[0] || 'UygunMu'; }
          else { r.text = genClause(r, typeOf); r.type = 'raw'; r.not = false; }
          draw(); emit();
        });
        parts.push(kindS);
        if (r.type !== 'raw') parts.push(notB);
        if (r.type === 'cmp') {
          const known = ctx.cols.some(c => c.ref === r.col);
          const colS = el('select', { class: 'xb-in', 'data-r': 'col', 'aria-label': 'Sütun' }, ...(known ? [] : [el('option', { value: r.col, text: r.col.replace(/`/g, '') + ' ?', selected: true })]),
            ...ctx.cols.map(c => el('option', { value: c.ref, text: c.header ? `${c.header} (${c.letter})` : c.letter, selected: c.ref === r.col })));
          const opS = el('select', { class: 'xb-in xb-op', 'data-r': 'op', 'aria-label': 'İşleç' }, ...['==', '!=', '>', '>=', '<', '<=', 'in', 'notin'].map(o => el('option', { value: o, text: o === 'notin' ? 'not in' : o, selected: o === r.op })));
          const lid = 'xb-dl-' + id + '-' + (++dl);
          const vals = ctx.values(r.col, 30);
          const valI = el('input', { class: 'xb-in xb-val', 'data-r': 'val', value: r.val == null ? '' : r.val, spellcheck: 'false', list: lid, placeholder: r.op === 'in' || r.op === 'notin' ? 'değerler: a, b' : 'değer', 'aria-label': 'Değer' });
          const tyl = el('small', { class: 'xb-ty', text: TYN[ctx.type(r.col)] || '' });
          colS.addEventListener('change', () => { r.col = colS.value; tyl.textContent = TYN[ctx.type(r.col)] || ''; const dlx = box.querySelector('#' + lid); if (dlx) { dlx.innerHTML = ''; ctx.values(r.col, 30).forEach(v => dlx.append(el('option', { value: v }))); } emit(); });
          opS.addEventListener('change', () => { r.op = opS.value; valI.placeholder = r.op === 'in' || r.op === 'notin' ? 'değerler: a, b' : 'değer'; emit(); });
          valI.addEventListener('input', () => { r.val = valI.value; emit(); });
          parts.push(colS, opS, valI, el('datalist', { id: lid }, ...vals.map(v => el('option', { value: v }))), tyl);
        } else if (r.type === 'def') {
          const ds = el('select', { class: 'xb-in', 'data-r': 'def', 'aria-label': 'Fonksiyon' }, ...(defNames.some(n => n === r.name) ? [] : [el('option', { value: r.name, text: r.name + '() ?', selected: true })]), ...defNames.map(n => el('option', { value: n, text: n + '()', selected: n === r.name })));
          ds.addEventListener('change', () => { r.name = ds.value; emit(); });
          parts.push(ds, el('small', { class: 'xb-ty', text: 'DOĞRU dönen satırlar' }));
        } else {
          const ri = el('input', { class: 'xb-in xb-wide', value: r.text || '', spellcheck: 'false', 'aria-label': 'İfade', placeholder: 'ör. Tutar > Fiyat * 2' });
          ri.addEventListener('input', () => { r.text = ri.value; emit(); });
          parts.push(ri);
        }
        if (rows.length > 1) parts.push(el('button', { type: 'button', class: 'xb-ib', title: 'Satırı kaldır', 'aria-label': 'Satırı kaldır', text: '×', onclick: () => { rows.splice(k, 1); draw(); emit(); } }));
        box.append(row(...parts));
      });
      const add = j => () => { rows.push(Object.assign(parseClause(defaultCond(ctx)), { join: j })); draw(); emit(); };
      box.append(row(el('button', { type: 'button', class: 'xb-btn xb-sm', text: tr ? '+ ve' : '+ and (ve)', onclick: add('and') }), el('button', { type: 'button', class: 'xb-btn xb-sm', text: tr ? '+ veya' : '+ or (veya)', onclick: add('or') }), codeLn));
      codeLn.textContent = genCond(rows, typeOf, tr);
    }
    draw(); return box;
  }
  function edColor(L, word, commit, tr) {
    const C = XC().COLORS;
    const cur = L && L.color ? L.color : { value: 'green', hex: C.green, mode: null };
    let val = cur.value, mode = cur.mode || '';
    const gen = () => { let cw = val; const f = fold(val); const en = COLOR_EN.find(n => C[n] === C[f] && (n === f || COLOR_TR[n] && fold(COLOR_TR[n]) === f)); if (en) cw = tr ? COLOR_TR[en] : en; else if (f === 'none' || f === 'yok' || f === 'temizle' || f === 'kaldir') cw = tr ? 'yok' : 'none'; commit(`${word} ${cw}${mode ? ' ' + (tr ? (mode === 'row' ? 'satır' : 'hücre') : mode) : ''}`); };
    const sws = el('div', { class: 'xb-sws' });
    const isOn = n => { const f = fold(val); return n === 'none' ? C[f] === null && Object.prototype.hasOwnProperty.call(C, f) : C[f] === C[n] && Object.prototype.hasOwnProperty.call(C, f); };
    const paint = () => sws.querySelectorAll('.xb-sw').forEach(b => b.classList.toggle('on', isOn(b.dataset.c)));
    for (const n of COLOR_EN.concat(['none'])) sws.append(el('button', { type: 'button', class: 'xb-sw' + (n === 'none' ? ' xb-sw-none' : ''), 'data-c': n, title: n + ' / ' + COLOR_TR[n], 'aria-label': n, style: n === 'none' ? null : { background: C[n] }, text: n === 'none' ? '∅' : '', onclick: () => { val = n; paint(); gen(); } }));
    const pick = el('input', { type: 'color', class: 'xb-colorpick', value: /^#[0-9a-f]{6}$/i.test(cur.hex || '') ? cur.hex : '#c6efce', 'aria-label': 'Özel renk' });
    pick.addEventListener('input', () => { val = pick.value; paint(); gen(); });
    const ms = el('select', { class: 'xb-in', 'aria-label': 'Boyama' }, el('option', { value: '', text: 'otomatik', selected: !mode }), el('option', { value: 'row', text: 'satırın tamamı', selected: mode === 'row' }), el('option', { value: 'cell', text: 'yalnız hücre', selected: mode === 'cell' }));
    ms.addEventListener('change', () => { mode = ms.value; gen(); });
    paint();
    return el('div', null, row(lab('Renk'), sws, lab('özel'), pick), row(lab('Boyama'), ms, el('small', { class: 'xb-muted', text: 'Fonksiyonla yazılırsa otomatik: yalnız o sütunun hücresi.' })));
  }
  function edSheet(cur, ctx, onPick, o) {
    o = o || {};
    let name = cur || '';
    const names = ctx.sheets.filter(n => !o.exclude || n !== o.exclude);
    const chips = el('div', { class: 'xb-chips' });
    const inp = el('input', { class: 'xb-in', value: names.some(n => lower(n) === lower(name)) ? '' : name, placeholder: 'yeni sayfa adı', spellcheck: 'false', 'aria-label': 'Sayfa adı' });
    const paint = () => chips.querySelectorAll('.xb-opt').forEach(c => c.classList.toggle('on', lower(c.dataset.n) === lower(name)));
    if (o.optional) chips.append(chipBtn('(ad verme)', !name, () => { name = ''; inp.value = ''; paint(); onPick(''); }, 'Ad (2) biçiminde çoğaltır', '') );
    names.forEach(n => { const c = chipBtn(n, lower(n) === lower(name), () => { name = n; inp.value = ''; paint(); onPick(n); }); c.dataset.n = n; chips.append(c); });
    inp.addEventListener('input', () => { const v = inp.value.trim(); if (!v && !o.optional) return; name = v; paint(); onPick(v); });
    return el('div', null, row(lab('Sayfa')), chips, row(lab('ya da yeni'), inp), el('p', { class: 'xb-muted', text: 'Boşluklu ya da sayı olan ad tırnakla yazılır.' }));
  }
  function edCols(L, kind, word, ctx, commit) {
    let sel = [];
    if (L) { if (kind === 'list') sel = (L.list && L.list.cols) || []; else if (kind === 'choose') sel = L.choose && !L.choose.all ? L.choose.cols : []; else if (AGGK.has(kind)) sel = (L.agg[0] && L.agg[0].cols) || []; else sel = L[kind] || []; }
    sel = sel.map(String);
    const same = (a, c) => norm(String(a).replace(/`/g, '')) === norm(c.header || '\u0000') || String(a) === c.letter;
    const refOf = a => { const c = ctx.cols.find(x => same(a, x)); return c ? c.ref : identRef(a); };
    const gen = () => commit(sel.length ? (word ? word + ' ' : '') + sel.map(refOf).join(', ') : word);
    const chips = el('div', { class: 'xb-chips' });
    const paint = () => chips.querySelectorAll('.xb-opt').forEach(b => b.classList.toggle('on', b.dataset.all ? !sel.length : sel.some(a => same(a, ctx.cols[+b.dataset.k]))));
    if (kind === 'choose' || kind === 'list' || AGGK.has(kind)) { const a = chipBtn(kind === 'choose' ? 'tüm sütunlar' : kind === 'list' ? 'tüm sütunlar' : '(fonksiyonun sütunu)', !sel.length, () => { sel = []; paint(); gen(); }); a.dataset.all = '1'; chips.append(a); }
    ctx.cols.forEach((c, k) => { const b = chipBtn(c.header ? c.header : c.letter, sel.some(a => same(a, c)), () => { const at = sel.findIndex(a => same(a, c)); if (at >= 0) sel.splice(at, 1); else sel.push(c.ref); paint(); gen(); }, c.letter); b.dataset.k = k; chips.append(b); });
    sel.filter(a => !ctx.cols.some(c => same(a, c))).forEach(a => chips.append(chipBtn(a + ' ?', true, () => { sel = sel.filter(x => x !== a); gen(); }, 'Tabloda yok', 'xb-bad')));
    const tip = { list: 'Gösterilecek sütunlar (boş: hepsi)', wot: 'Aktarılmayacak sütunlar', only: 'Yalnız bu sütunlar aktarılır', choose: 'Aramanın yapılacağı sütunlar' }[kind] || 'Özet yazılacak sütunlar';
    return el('div', null, row(lab(tip)), chips);
  }
  function edMove(b, L, word, ctx, commit, tr) {
    const T = ctx.T; const first = T && T.rows.length ? T.rows[0] + 1 : 2;
    let mode = L && L.moveSrc && L.moveSrc.type === 'cols' ? 'col' : L && L.moveDir ? 'dir' : L && (L.toPos || (L.moveSrc && L.moveSrc.type === 'rows')) ? 'pos' : 'sheet';
    let items = L && L.moveSrc && L.moveSrc.type === 'rows' ? L.moveSrc.items.map(x => Object.assign({}, x)) : [{ type: 'range', a: first, b: first }];
    let sheet = mode === 'sheet' && L && L.to ? L.to : (ctx.sheets.find(n => fold(n) === 'arsiv') || 'Arsiv');
    let pos = L && L.toPos ? L.toPos : { kind: 'end' };
    let dir = L && L.moveDir ? Object.assign({}, L.moveDir) : { dir: 'up', n: 1 };
    let cols = L && L.moveSrc && L.moveSrc.type === 'cols' ? L.moveSrc.items.slice() : [(ctx.cols[0] || { ref: 'A' }).ref];
    let ctgt = mode === 'col' ? (L.moveDir ? { kind: L.moveDir.dir } : L.toPos ? Object.assign({}, L.toPos) : { kind: 'col', v: L.to }) : { kind: 'end' };
    const tw = b.toWord || 'to';
    const posTxt = p => p.kind === 'end' ? (tr ? 'son' : 'end') : p.kind === 'start' ? (tr ? 'baş' : 'start') : String(p.n || 1);
    const DIRT = { up: ['up', 'yukarı'], down: ['down', 'aşağı'], left: ['left', 'sol'], right: ['right', 'sağ'] };
    const gen = () => {
      let t;
      if (mode === 'sheet') t = `${word} ${tw} ${sheetRef(sheet)}`;
      else if (mode === 'pos') t = `${word} ${rowsText(items, tr)} ${tw} ${posTxt(pos)}`;
      else if (mode === 'dir') t = `${word} ${rowsText(items, tr)} ${DIRT[dir.dir][tr ? 1 : 0]}${dir.n > 1 ? ' ' + dir.n : ''}`;
      else { const cs = cols.join(', '); t = ctgt.kind === 'left' || ctgt.kind === 'right' ? `${word} ${cs} ${DIRT[ctgt.kind][tr ? 1 : 0]}` : ctgt.kind === 'col' ? `${word} ${cs} ${tw} ${ctgt.v || 'A'}` : `${word} ${cs} ${tw} ${posTxt(ctgt)}`; }
      commit(t);
    };
    const box = el('div');
    function draw() {
      box.innerHTML = '';
      const tabs = el('div', { class: 'xb-chips' }, ...[['sheet', 'Sayfaya taşı'], ['pos', 'Satırı konuma'], ['dir', 'Yukarı / aşağı'], ['col', 'Sütunu taşı']].map(([v, t]) => chipBtn(t, mode === v, () => { mode = v; if (v === 'dir' && (dir.dir === 'left' || dir.dir === 'right')) dir = { dir: 'up', n: 1 }; draw(); gen(); })));
      box.append(tabs);
      if (mode === 'sheet') box.append(edSheet(sheet, ctx, n => { if (n) { sheet = n; gen(); } }, { exclude: ctx.active }), el('p', { class: 'xb-muted', text: 'Uyan satırlar (if / rows) hedef sayfanın altına taşınır, buradan silinir.' }));
      else if (mode === 'pos' || mode === 'dir') {
        box.append(row(lab('Satırlar')), edRows(items, it => { items = it; gen(); }, tr, ctx));
        if (mode === 'pos') {
          const ps = el('select', { class: 'xb-in', 'aria-label': 'Konum' }, el('option', { value: 'end', text: 'sona', selected: pos.kind === 'end' }), el('option', { value: 'start', text: 'başa', selected: pos.kind === 'start' }), el('option', { value: 'num', text: 'satır numarasına', selected: pos.kind === 'num' }));
          const pn = el('input', { class: 'xb-in xb-num', type: 'number', min: '1', value: String(pos.n || first), 'aria-label': 'Hedef satır' });
          ps.addEventListener('change', () => { pos = ps.value === 'num' ? { kind: 'num', n: +pn.value || first } : { kind: ps.value }; pn.disabled = ps.value !== 'num'; gen(); });
          pn.addEventListener('input', () => { if (pos.kind === 'num') { pos.n = Math.max(1, Math.floor(+pn.value || 1)); gen(); } });
          pn.disabled = pos.kind !== 'num';
          box.append(row(lab('Hedef'), ps, pn));
        } else {
          const ds = el('select', { class: 'xb-in', 'aria-label': 'Yön' }, el('option', { value: 'up', text: 'yukarı', selected: dir.dir === 'up' }), el('option', { value: 'down', text: 'aşağı', selected: dir.dir === 'down' }));
          const dn = el('input', { class: 'xb-in xb-num', type: 'number', min: '1', value: String(dir.n || 1), 'aria-label': 'Adım' });
          ds.addEventListener('change', () => { dir.dir = ds.value; gen(); }); dn.addEventListener('input', () => { dir.n = Math.max(1, Math.floor(+dn.value || 1)); gen(); });
          box.append(row(lab('Yön'), ds, lab('adım'), dn));
        }
      } else {
        const chips = el('div', { class: 'xb-chips' });
        ctx.cols.forEach(c => chips.append(chipBtn(c.header || c.letter, cols.some(x => norm(String(x).replace(/`/g, '')) === norm(c.header || '\u0000') || x === c.letter), () => { const at = cols.findIndex(x => norm(String(x).replace(/`/g, '')) === norm(c.header || '\u0000') || x === c.letter); if (at >= 0) { if (cols.length > 1) cols.splice(at, 1); } else cols.push(c.ref); draw(); gen(); }, c.letter)));
        const ts = el('select', { class: 'xb-in', 'aria-label': 'Hedef' }, ...[['end', 'sona'], ['start', 'başa'], ['num', 'sıra numarasına'], ['col', 'bir sütunun yerine'], ['left', 'bir sola'], ['right', 'bir sağa']].map(([v, t]) => el('option', { value: v, text: t, selected: ctgt.kind === v })));
        const tv = ctgt.kind === 'col' ? el('select', { class: 'xb-in', 'aria-label': 'Hedef sütun' }, ...ctx.cols.map(c => el('option', { value: c.letter, text: c.header ? `${c.letter} (${c.header})` : c.letter, selected: c.letter === ctgt.v || norm(c.header || '\u0000') === norm(ctgt.v || '') }))) : ctgt.kind === 'num' ? el('input', { class: 'xb-in xb-num', type: 'number', min: '1', value: String(ctgt.n || 1), 'aria-label': 'Sıra' }) : null;
        ts.addEventListener('change', () => { const v = ts.value; ctgt = v === 'col' ? { kind: 'col', v: (ctx.cols[ctx.cols.length - 1] || { letter: 'A' }).letter } : v === 'num' ? { kind: 'num', n: 1 } : { kind: v }; draw(); gen(); });
        if (tv) tv.addEventListener(tv.tagName === 'SELECT' ? 'change' : 'input', () => { if (ctgt.kind === 'col') ctgt.v = tv.value; else ctgt.n = Math.max(1, Math.floor(+tv.value || 1)); gen(); });
        box.append(row(lab('Sütunlar')), chips, row(lab('Hedef'), ts, tv));
      }
    }
    draw(); return box;
  }
  function edFto(b, ctx, commit) {
    const word = b.word || 'to'; let name = b.text.slice(word.length).trim().replace(/^"(.*)"$/, '$1');
    const chips = el('div', { class: 'xb-chips' });
    const inp = el('input', { class: 'xb-in', value: ctx.colIndex(name) >= 0 ? '' : name, placeholder: 'yeni sütun adı (sağa açılır)', spellcheck: 'false', 'aria-label': 'Yeni sütun adı' });
    const paint = () => chips.querySelectorAll('.xb-opt').forEach(c => c.classList.toggle('on', c.dataset.r === name));
    ctx.cols.forEach(c => { const x = chipBtn(c.header ? `${c.letter} · ${c.header}` : c.letter, c.ref === name || c.letter === name, () => { name = c.ref; inp.value = ''; paint(); commit(`${word} ${name}`); }); x.dataset.r = c.ref; chips.append(x); });
    inp.addEventListener('input', () => { const v = inp.value.trim().replace(/\s+/g, '_'); if (!v) return; name = v; paint(); commit(`${word} ${v}`); });
    return el('div', null, row(lab('Hedef sütun')), chips, row(lab('ya da yeni'), inp));
  }
  // ----- boru hattı düzenleyicileri -----
  // yazım hatası: tek tıkla düzelt (kendiliğinden düzeltilmez)
  function edFix(b, commit) {
    const f = b.fix;
    const go = () => { const t = S.M.text; if (f.s != null && t.slice(f.s, f.e) === f.word) setText(t.slice(0, f.s) + f.to + t.slice(f.e)); else commit(b.text.replace(f.word, f.to)); };
    return el('div', null, row(lab(`«${f.word}» anlaşılmadı`), el('button', { type: 'button', class: 'xb-btn xb-sm xb-primary xb-fix', text: 'Düzelt: ' + f.to, onclick: go })),
      el('p', { class: 'xb-muted', text: 'Kendiliğinden düzeltilmez; düğmeye basınca metin değişir.' }), edRaw(b.text, commit, 'ya da elle düzeltin'));
  }
  // hedef: sütun · hücre · sayfa (· sayfa!sütun) + append
  function edTarget(b, L, ctx, commit, tr) {
    const tw = b.word || 'to', aw = b.appendWord || (tr ? 'ekle' : 'append');
    const cur = (L && L.to) || '', ref = (L && L.toRef) || null, mode0 = L && L.toMode;
    let info = null; try { info = XC().targetOf(ctx.wb, S.M.text, S.curStep); } catch (e) { info = null; }
    const refCell = ref && /\d/.test(ref);
    let kind = ref ? (refCell ? 'cell' : 'col') : mode0 === 'sheet' || mode0 === 'column' || mode0 === 'cell' ? (mode0 === 'column' ? 'col' : mode0) : info && info.kind ? (info.kind === 'new' ? 'sheet' : info.kind) : 'col';
    if (kind !== 'col' && kind !== 'cell' && kind !== 'sheet') kind = 'col';
    let sheet = ref ? cur : (kind === 'sheet' ? cur : ''), addr = ref ? (refCell ? ref : '') : (kind === 'cell' ? cur : ''), col = ref ? (refCell ? '' : ref) : (kind === 'col' ? cur.replace(/`/g, '') : '');
    let app = !!b.appendTo, other = !!ref;
    const gen = () => {
      let t;
      if (kind === 'sheet' && !other) t = sheetRef(sheet || 'Rapor');
      else { const loc = kind === 'cell' ? (addr || 'K2') : identRef(col || 'K'); t = other ? `${sheetRef(sheet || 'Sayfa2')}!${loc}` : loc; }
      commit(`${app ? aw + ' ' : ''}${tw} ${t}`);
    };
    const box = el('div');
    function draw() {
      box.innerHTML = '';
      box.append(el('div', { class: 'xb-chips' }, ...[['col', 'Sütuna'], ['cell', 'Hücreden aşağı'], ['sheet', 'Sayfaya']].map(([v, t]) => chipBtn(t, kind === v, () => { kind = v; if (v === 'sheet') other = false; draw(); gen(); }))),
        row(chipBtn(tr ? 'sona ekle (ekle to)' : 'append (sona ekle)', app, () => { app = !app; draw(); gen(); },'Son dolu hücrenin altına ekler; yoksa başlığın altından yazar (dolu hücre varsa sorulur)')));
      if (kind === 'col') {
        const chips = el('div', { class: 'xb-chips' });
        ctx.cols.forEach(c => chips.append(chipBtn(c.header ? `${c.letter} · ${c.header}` : c.letter, norm(col) === norm(c.header || '\u0000') || col === c.letter, () => { col = c.header || c.letter; draw(); gen(); })));
        const T = ctx.T, nx = T && T.cols.length ? T.cols[T.cols.length - 1].index + 1 : 0;
        const freeL = (n => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; })(nx);
        if (freeL) chips.append(chipBtn(freeL + ' (boş)', col === freeL, () => { col = freeL; draw(); gen(); }, 'Tablonun sağındaki ilk boş sütun'));
        const inp = el('input', { class: 'xb-in', value: ctx.cols.some(c => c.letter === col || norm(c.header || '\u0000') === norm(col)) || col === freeL ? '' : col, placeholder: 'harf (K) ya da başlık', spellcheck: 'false', 'aria-label': 'Hedef sütun' });
        inp.addEventListener('input', () => { const v = inp.value.trim(); if (!v) return; col = v; gen(); });
        box.append(row(lab('Sütun')), chips, row(lab('ya da'), inp));
      } else if (kind === 'cell') {
        const inp = el('input', { class: 'xb-in xb-num', value: addr || 'K2', placeholder: 'K5', spellcheck: 'false', 'aria-label': 'Hücre' });
        inp.addEventListener('input', () => { const v = inp.value.trim().toUpperCase(); if (!/^[A-Z]{1,3}[1-9][0-9]*$/.test(v)) return; addr = v; gen(); });
        box.append(row(lab('Hücre (oradan aşağı)'), inp));
      }
      if (kind === 'sheet' || other) box.append(edSheet(sheet, ctx, n => { if (n) { sheet = n; gen(); } }, {}));
      if (kind !== 'sheet') box.append(row(chipBtn('başka sayfada', other, () => { other = !other; if (other && !sheet) sheet = ctx.sheets.find(n => n !== ctx.active) || 'Sayfa2'; draw(); gen(); }, 'Sayfa2!E biçimi')));
      if (info && info.note) box.append(el('p', { class: 'xb-muted', text: info.note }));
      box.append(el('p', { class: 'xb-muted', text: 'Değerler (biçim ve dolguyla) yazılır; «link» kutusu canlı formül yazar. Başlık için «name».' }));
    }
    draw(); return box;
  }
  function edName(b, word, commit) {
    const cur = b.text.slice(word.length).trim();
    const inp = el('input', { class: 'xb-in xb-wide', value: cur, spellcheck: 'false', placeholder: 'GEREKLİ  ·  birden çok: Ad, Soyad', 'aria-label': 'Başlık' });
    inp.addEventListener('input', () => { const v = inp.value.trim(); if (v) commit(`${word} ${v}`); });
    return el('div', null, row(lab('Başlık'), inp), el('p', { class: 'xb-muted', text: 'Hedefin başlık satırına yazılır (to E5 → E5\'e, başka sayfa → 1. satıra). Komut sözcüğü (to, color…) geçiyorsa tırnaklayın: "Renk to". Birden çok sütun için virgül.' }));
  }
  function colChips(sel, ctx, onTog) {
    const same = (a, c) => norm(String(a).replace(/`/g, '')) === norm(c.header || '\u0000') || String(a) === c.letter;
    return el('div', { class: 'xb-chips' }, ...ctx.cols.map(c => chipBtn(c.header || c.letter, sel.some(a => same(a, c)), () => onTog(c, sel.findIndex(a => same(a, c))), c.letter)));
  }
  function edSort(L, word, ctx, commit, tr) {
    let keys = L && L.sort ? L.sort.map(k => ({ v: k.v, desc: !!k.desc })) : [];
    const gen = () => commit(keys.length ? `${word} ${keys.map(k => identRef(String(k.v).replace(/`/g, '')) + (k.desc ? (tr ? ' azalan' : ' desc') : '')).join(', ')}` : word);
    const box = el('div');
    function draw() {
      box.innerHTML = '';
      box.append(row(lab('Sıralama anahtarları (sırayla)')), colChips(keys.map(k => k.v), ctx, (c, at) => { if (at >= 0) keys.splice(at, 1); else keys.push({ v: c.header || c.letter, desc: false }); draw(); gen(); }));
      keys.forEach((k, i) => box.append(row(lab(`${i + 1}. ${String(k.v).replace(/`/g, '')}`), chipBtn(tr ? 'artan' : 'asc', !k.desc, () => { k.desc = false; draw(); gen(); }), chipBtn(tr ? 'azalan' : 'desc', k.desc, () => { k.desc = true; draw(); gen(); }))));
      box.append(el('p', { class: 'xb-muted', text: 'Türkçe abece; boşlar sona. Anahtar yoksa ilk kaynak sütun.' }));
    }
    draw(); return box;
  }
  function edTop(L, kind, word, ctx, commit) {
    let n = L && L.top ? L.top.n : 3, col = L && L.top && L.top.col ? String(L.top.col).replace(/`/g, '') : ((ctx.cols.find(c => ctx.typeIdx(c.index) === 'num') || ctx.cols[0] || { header: 'A' }).header || 'A');
    const gen = () => commit(`${word} ${n} ${identRef(col)}`);
    const num = el('input', { class: 'xb-in xb-num', type: 'number', min: '1', value: String(n), 'aria-label': 'Kaç satır' });
    num.addEventListener('input', () => { n = Math.max(1, Math.floor(+num.value || 1)); gen(); });
    const cs = el('select', { class: 'xb-in', 'aria-label': 'Sütun' }, ...ctx.cols.map(c => el('option', { value: c.header || c.letter, text: c.header ? `${c.header} (${c.letter})` : c.letter, selected: norm(c.header || c.letter) === norm(col) || c.letter === col })));
    cs.addEventListener('change', () => { col = cs.value; gen(); });
    return el('div', null, row(lab(kind === 'top' ? 'En büyük' : 'En küçük'), num, lab('satır, sütun'), cs));
  }
  function edApply(L, word, ctx, commit) {
    const names = Object.keys(ctx.defs); const cur = L && L.apply ? L.apply.name : '';
    const chips = el('div', { class: 'xb-chips' }, ...names.map(n => chipBtn(n + '()', norm(n) === norm(cur), () => commit(`${word} ${n}()`), 'def ' + n + '(' + ctx.defs[n].params.join(', ') + ')')));
    return el('div', null, row(lab('Dönüştür: kaynağa uygulanacak fonksiyon')), names.length ? chips : el('p', { class: 'xb-muted', text: 'Çalışma kitabında def yok (Fonksiyonlar sekmesi).' }),
      el('p', { class: 'xb-muted', text: 'Tek parametreli def kaynak değerini alır (çok kaynakta her sütuna ayrı); çok parametreli def sütun adlarıyla bağlanır.' }));
  }
  function edPick(L, word, commit, tr, ctx) {
    return el('div', null, row(lab('Sonucun SIRA numaraları (sayfa satırı değil)')), edRows((L && L.pick) || [], items => commit(`${word} ${rowsText(items, tr)}`), tr, null),
      el('p', { class: 'xb-muted', text: 'Önceki süzgeçlerden (if, sort, unique, top) sonra kalan listenin 1., 2., … öğesi. Sayfa satırı için «rows».' }));
  }
  // kaynak: sütunlar ya da ifade (A * 1.2 · Adet * Fiyat · upper(Ürün))
  function edSrc(b, word, ctx, commit) {
    const cur = b.text.slice(word.length).trim();
    const inp = el('input', { class: 'xb-in xb-wide', value: cur, spellcheck: 'false', placeholder: 'A, C  ·  A * 1.2  ·  Adet * Fiyat  ·  upper(Ürün)', 'aria-label': 'Kaynak' });
    inp.addEventListener('input', () => { const v = inp.value.trim(); if (v) commit(word ? `${word} ${v}` : v); });
    const add = t => { const v = inp.value.trim(); inp.value = v ? v + ', ' + t : t; commit(word ? `${word} ${inp.value}` : inp.value); };
    return el('div', null, row(lab('Kaynak (sütun ya da ifade)'), inp), el('div', { class: 'xb-chips' }, ...ctx.cols.map(c => chipBtn(c.header || c.letter, false, () => add(c.ref), c.letter))),
      el('p', { class: 'xb-muted', text: 'Süzgeçler (if, sort…) kaynak DEĞERİNE bakar; value = ilk kaynak sütun.' }));
  }

  // ---------- PARÇALAR ----------
  function stepKinds(st) { const s = new Set(); if (st) for (const b of st.boxes) { s.add(b.kind === 'copy' && b.src ? 'copysrc' : b.kind); if (b.appendTo) s.add('appendto'); if (b.kind === 'move') { const L = localStep(b.text); s.add(L && L.moveSrc ? (L.moveSrc.type === 'cols' ? 'movecol' : 'movepos') : 'movesheet'); } } return s; }
  function dimReason(idp, has, others) {
    const any = others > 0;
    switch (idp) {
      case 'copy': case 'duplicate': return any ? '`copy` / `duplicate` tek başına kullanılır (adımda başka parça var)' : '';
      case 'defnew': return clean(input.value).trim() ? 'Çubuk boşken yazılır' : '';
      case 'wot': case 'only': return has.has('new') || has.has('to') || has.has('list') || has.has('append') || has.has('movesheet') ? '' : 'new / to / list / append ile anlamlı';
      case 'append': return has.has('to') || has.has('new') || has.has('move') || has.has('del') ? '`append` new / to / move / del ile birlikte kullanılmaz' : '';
      case 'to': return has.has('append') ? '`append` ile birlikte kullanılmaz' : '';
      case 'new': return has.has('append') ? '`append` ile birlikte kullanılmaz' : '';
      case 'del': return has.has('move') ? '`move` zaten taşıyıp siler' : has.has('append') ? '`append` ile birlikte kullanılmaz' : '';
      case 'move': case 'movepos': case 'movecol': return has.has('del') ? '`move` ile `del` birlikte yazılmaz' : has.has('append') ? '`append` ile birlikte kullanılmaz' : (idp === 'movecol' && any && !has.has('move')) ? 'Sütun taşıma tek başına kullanılır' : '';
      case 'rows': return has.has('movepos') ? '`move` satırları ile `rows` birlikte yazılmaz' : '';
      default: return '';
    }
  }
  function cmdPalette() {
    const M = S.M, tr = M.tr;
    const st = M.steps[Math.min(S.curStep, M.steps.length - 1)];
    const has = stepKinds(st), others = st ? st.boxes.length : 0;
    const single = has.has('copy') || has.has('duplicate');
    return PAL_CMD.map(([g, items]) => [g, items.map(([idp, kw, label]) => {
      const inf = cardInfo(idp); let dim = dimReason(idp, has, others);
      if (!dim && single && idp !== 'copy' && idp !== 'duplicate' && idp !== 'chain') dim = '`copy` / `duplicate` adımında başka parça kullanılmaz';
      const lbl = tr && TRW[kw] && label === kw ? TRW[kw] : label;
      return { id: idp, kw, label: lbl, alt: label, desc: inf.desc, ex: inf.ex, cat: (KIND[kw] || KIND.fn)[1], dim, exist: SINGLE.has(kw) && has.has(kw) };
    })]);
  }
  function formulaPalette() {
    const has = new Set(S.M.steps[0] ? S.M.steps[0].boxes.map(b => b.kind) : []);
    return [['Formülü sütuna uygula', [
      { id: 'fto', kw: 'fto', label: 'to Sütun', desc: DESC.fto[0], ex: DESC.fto[1], cat: 'out', exist: has.has('fto') },
      { id: 'frows', kw: 'frows', label: 'rows …', desc: DESC.frows[0], ex: DESC.frows[1], cat: 'sel', exist: has.has('frows'), dim: has.has('fto') ? '' : 'Önce «to Sütun» (eklenince birlikte gelir)' }]]];
  }
  function defPalette() {
    const ctx = S.ctx;
    const ln = (id, label, desc) => ({ id, label, line: true, desc, cat: 'fn', dim: !multi && (id === 'd-elif' || id === 'd-else') ? 'Tek satırda: değer if koşul else başka' : (!multi && id === 'd-def' && clean(input.value).trim() ? 'Çubuk boşken' : '') });
    const tok = (label, ins, desc, o) => Object.assign({ id: 't-' + label, label, ins, desc, cat: 'sel' }, o || {});
    const meth = n => { const arg = /^(startswith|endswith)$/.test(n) ? '("")' : n === 'replace' ? '("", "")' : '()'; return tok('.' + n + '()', '.' + n + arg, 'Metin yöntemi', { tight: true, back: arg.length > 2 ? (n === 'replace' ? 6 : 2) : 0, cat: 'agg' }); };
    return [
      ['Yapı', [ln('d-def', 'def', 'Yeni fonksiyon: ad = hedef sütun, parametreler = girdi sütunları.'), ln('d-if', 'if', 'Koşul satırı (altına girintili return).'), ln('d-elif', 'elif', 'Önceki if tutmazsa başka koşul.'), ln('d-else', 'else', 'Hiçbir koşul tutmazsa.'), ln('d-return', 'return', 'Sonucu döndürür.')]],
      ['Karşılaştırma', ['==', '!=', '>', '>=', '<', '<='].map(o => tok(o, o, 'Karşılaştırma (metin tırnaklı, sayı tırnaksız)')).concat([tok('in […]', 'in [""]', 'Listedekilerden biri mi (Durum in ["Aktif","Ödendi"])', { back: 2 })])],
      ['Mantık', ['and', 'or', 'not', 'True', 'False'].map(o => tok(o, o, 'Mantık', { cat: 'out' }))],
      ['Hazır işlevler', (XC().BUILTINS || []).map(n => tok(n + '()', n + '()', 'Hazır işlev', { back: 1, cat: 'act' }))],
      ['Metin işlevleri', (XC().METHODS || []).map(meth)],
      ['Sütunlar', ctx.cols.map(c => tok(c.header || c.letter, c.ref, 'Sütun ' + c.letter + (c.header ? ' · ' + c.header : ''), { cat: 'fn' }))]
    ];
  }
  function renderPal() {
    palBox.innerHTML = '';
    const M = S.M; if (!M) return;
    const groups = M.mode === 'def' || defMode ? defPalette() : M.mode === 'formula' ? formulaPalette() : cmdPalette();
    const ql = lower(S.q.trim());
    for (const [g, items] of groups) {
      const vis = items.filter(it => !ql || lower(it.label + ' ' + (it.alt || '') + ' ' + (it.desc || '') + ' ' + (it.ex || '') + ' ' + g).includes(ql));
      if (!vis.length) continue;
      palBox.append(el('div', { class: 'xb-grp' }, el('div', { class: 'xb-gt', text: g }), el('div', { class: 'xb-chips' }, ...vis.map(it => {
        const c = el('button', { type: 'button', class: 'xb-chip xb-pc xb-c-' + (it.cat || 'sel') + (it.dim ? ' xb-dim' : '') + (it.exist ? ' xb-has' : ''), 'data-id': it.id,
          title: (it.dim ? '⚠ ' + it.dim + '\n' : '') + (it.exist ? 'Adımda var: tıklayınca düzenlenir\n' : '') + (it.desc || '') + (it.ex ? '\nÖrnek: ' + it.ex : ''), text: it.label,
          onclick: () => paletteAdd(it) });
        const show = () => { desc.innerHTML = ''; desc.append(...[el('b', { text: it.label }), ' — ', it.desc || '', it.ex ? el('code', { text: it.ex }) : null, it.dim ? el('span', { class: 'xb-warn-t', text: ' · ' + it.dim }) : null].filter(x => x != null)); };
        c.addEventListener('mouseenter', show); c.addEventListener('focus', show);
        return c;
      }))));
    }
    if (!palBox.children.length) palBox.append(el('p', { class: 'xb-muted', text: 'Eşleşen parça yok.' }));
  }
  function defaultText(it, st, tr) {
    const ctx = S.ctx; const w = k => tr && TRW[k] ? TRW[k] : k;
    const c0 = ctx.cols[0], c1 = ctx.cols[1] || c0, cNum = ctx.cols.find(c => ctx.typeIdx(c.index) === 'num') || c0;
    const T = ctx.T; const hasFn = st && st.boxes.some(b => b.kind === 'fn');
    const firstRow = T && T.rows.length ? T.rows[0] + 1 : 2;
    const other = ctx.sheets.find(n => n !== ctx.active && (() => { try { return XC().table(ctx.wb, ctx.wb.sheetIndex(n)).rows.length > 0; } catch (e) { return false; } })());
    switch (it.id) {
      case 'fn': { const names = Object.keys(ctx.defs); const used = new Set((st ? st.boxes : []).filter(b => b.kind === 'fn').map(b => norm(b.text.replace(/\(.*$/, '')))); return (names.find(n => !used.has(norm(n))) || names[0] || 'Yeni') + '()'; }
      case 'rows': return T && T.rows.length ? `rows ${T.rows[0] + 1}:${T.rows[T.rows.length - 1] + 1}` : 'rows 1:';
      case 'if': return `${w('if')} ${defaultCond(ctx)}`;
      case 'all': return w('all');
      case 'choose': return `${w('choose')} ${c0 ? c0.ref : 'A'}`;
      case 'new': return w('new');
      case 'to': return `to ${sheetRef(ctx.sheets.find(n => fold(n) === 'rapor') || 'Rapor')}`;
      case 'wot': case 'only': return `${w(it.id)} ${(c1 || { ref: 'A' }).ref}`;
      case 'copy': return `${w('copy')} ${w('all')} to ${sheetRef('Yedek')}`;
      case 'duplicate': return w('duplicate');
      case 'append': return `${w('append')} ${sheetRef(other || 'Sayfa2')}`;
      case 'color': return `${w('color')} ${tr ? 'yeşil' : 'green'}`;
      case 'del': return w('del');
      case 'move': return `${w('move')} to ${sheetRef(ctx.sheets.find(n => fold(n) === 'arsiv') || 'Arsiv')}`;
      case 'movepos': return `${w('move')} ${firstRow} to ${tr ? 'son' : 'end'}`;
      case 'movecol': return `${w('move')} ${(c0 || { ref: 'A' }).ref} to ${tr ? 'son' : 'end'}`;
      case 'list': return w('list');
      case 'g-src': return `${w('list')} ${(c0 || { ref: 'A' }).ref}`;
      case 'g-copy': return `${w('copy')} ${(c0 || { ref: 'A' }).ref}`;
      case 'g-expr': return `${w('list')} ${(cNum || { ref: 'A' }).ref} * 1.2`;
      case 'g-apply': { const one = Object.keys(ctx.defs).find(n => ctx.defs[n].params.length === 1) || Object.keys(ctx.defs)[0] || 'Fonk'; return `${tr ? 'uygula' : 'apply'} ${one}()`; }
      case 'g-pick': return `${w('choose')} 1, 3`;
      case 'g-pickask': return w('choose');
      case 'g-unique': return w('unique');
      case 'g-sort': return `${w('sort')} ${(cNum || { ref: 'A' }).ref}${tr ? ' azalan' : ' desc'}`;
      case 'g-top': case 'g-bottom': return `${it.kw} 3 ${(cNum || { ref: 'A' }).ref}`;
      case 'g-tocol': case 'g-tocell': case 'g-append': { const nx = T && T.cols.length ? T.cols[T.cols.length - 1].index + 1 : 0; let L = ''; let n = nx + 1; while (n > 0) { const m = (n - 1) % 26; L = String.fromCharCode(65 + m) + L; n = Math.floor((n - 1) / 26); } return it.id === 'g-append' ? `${w('append')} to ${L}` : it.id === 'g-tocell' ? `to ${L}2` : `to ${L}`; }
      case 'g-name': return `${w('name')} GEREKLİ`;
      case 'g-link': return w('link');
      default: if (AGGK.has(it.id)) return hasFn ? w(it.id) : `${w(it.id)} ${((it.id === 'count' ? c0 : cNum) || { ref: 'A' }).ref}`;
    }
    return it.label;
  }
  function paletteAdd(it) {
    const M = S.M; if (!M) return;
    if (M.mode === 'def' || defMode) return defInsert(it);
    if (M.mode === 'formula') return formulaAdd(it);
    if (it.id === 'defnew') { if (clean(input.value).trim()) { flashDesc('Çubuk boşken yazılır: önce metni silin.'); return; } setText(defTemplate(S.ctx, false)); refresh(true); return; }
    const m2 = cloneM(M); if (!m2.steps.length) m2.steps.push({ boxes: [] });
    const si = Math.max(0, Math.min(S.curStep, m2.steps.length - 1));
    if (it.id === 'chain') { m2._step = OPS.addStep(m2, si); applyM(m2, null); return; }
    const st = M.steps[si];
    if (SINGLE.has(it.kw) && st) { const at = st.boxes.findIndex(b => b.kind === it.kw); if (at >= 0) { select(si, at); return; } }
    const text = defaultText(it, st, M.tr);
    const at = it.kw === 'fn' ? 0 : m2.steps[si].boxes.length;
    const sel = OPS.insert(m2, si, at, { kind: it.kw, text });
    applyM(m2, sel);
  }
  function formulaAdd(it) {
    const M = S.M, ctx = S.ctx; const m2 = cloneM(M); const bx = m2.steps[0].boxes;
    const has = k => bx.findIndex(b => b.kind === k);
    if (it.id === 'fto' && has('fto') >= 0) { select(0, has('fto')); return; }
    if (it.id === 'frows' && has('frows') >= 0) { select(0, has('frows')); return; }
    if (has('fto') < 0) {
      let a = null; try { a = host.activeCell ? host.activeCell() : null; } catch (e) { a = null; }
      const col = a && a.c != null ? ctx.cols.find(c => c.index === a.c) : null;
      const name = col ? col.ref : a && a.c != null ? XF().colName(a.c) : (ctx.cols[ctx.cols.length - 1] || { letter: 'A' }).letter;
      bx.push({ kind: 'fto', text: 'to ' + name });
    }
    if (it.id === 'frows') { const T = ctx.T; bx.push({ kind: 'frows', text: T && T.rows.length ? `rows ${T.rows[0] + 1}:${T.rows[T.rows.length - 1] + 1}` : 'rows 1:' }); }
    applyM(m2, { s: 0, b: bx.length - 1 });
  }
  function flashDesc(t) { desc.innerHTML = ''; desc.append(el('span', { class: 'xb-warn-t', text: t })); }
  function indOf(s) { let n = 0; for (const ch of s) { if (ch === ' ') n++; else if (ch === '\t') n += 4; else break; } return n; }
  function defInsert(it) {
    if (it.dim) { flashDesc(it.dim); return; }
    const v = input.value; const a = input.selectionStart == null ? v.length : input.selectionStart, b = input.selectionEnd == null ? a : input.selectionEnd;
    let from = a, to = b, ins = '', caret = null, selA = null;
    if (it.line) {
      if (!multi) {
        if (it.id === 'd-def') { ins = defTemplate(S.ctx, false); from = 0; to = v.length; }
        else if (it.id === 'd-if') ins = ' if KOŞUL else ""';
        else if (it.id === 'd-return') { if (/\breturn\b/.test(v)) { flashDesc('Bu satırda zaten return var'); return; } ins = (/:\s*$/.test(v.slice(0, a)) ? ' ' : '') + 'return '; }
        else return;
      } else {
        const ls = v.lastIndexOf('\n', a - 1) + 1; let le = v.indexOf('\n', a); if (le < 0) le = v.length;
        const line = v.slice(ls, le), blank = !line.trim();
        const lines = v.slice(0, ls).split('\n'); lines.pop();
        let ref = blank ? null : line;
        if (blank) for (let k = lines.length - 1; k >= 0; k--) if (lines[k].trim()) { ref = lines[k]; break; }
        if (it.id === 'd-def') {
          const base = v.replace(/\s+$/, ''); const tpl = defTemplate(S.ctx, true);
          ins = (base ? '\n\n' : '') + tpl + '\n'; from = base.length; to = v.length;
          selA = [from + ins.indexOf('Yeni'), from + ins.indexOf('(')];
        } else {
          let ind;
          if (it.id === 'd-elif' || it.id === 'd-else') {
            const cur = blank ? (ref != null ? indOf(ref) : 0) : indOf(line); ind = null;
            const scan = blank ? lines : lines.concat([line]);
            for (let k = scan.length - 1; k >= 0; k--) { const L = scan[k]; if (/^\s*(if|elif)\b.*:\s*(#.*)?$/.test(L) && indOf(L) <= cur) { ind = indOf(L); break; } }
            if (ind == null) ind = Math.max(0, cur - 4);
          } else ind = ref == null ? 4 : (/:\s*(#.*)?$/.test(ref.replace(/\s+$/, '')) ? indOf(ref) + 4 : indOf(ref));
          const pad = ' '.repeat(ind);
          const bodyT = it.id === 'd-if' ? `${pad}if KOŞUL:\n${pad}    return ""` : it.id === 'd-elif' ? `${pad}elif KOŞUL:\n${pad}    return ""` : it.id === 'd-else' ? `${pad}else:\n${pad}    return ""` : `${pad}return `;
          if (blank) { from = ls; to = le; ins = bodyT; }
          else if (it.id === 'd-elif' || it.id === 'd-else') {
            // if bloğunun sonuna: bu satırdan sonra girintisi daha derin olan satırları geç
            let end = le;
            while (end < v.length) { let ne = v.indexOf('\n', end + 1); if (ne < 0) ne = v.length; const L = v.slice(end + 1, ne); if (L.trim() && indOf(L) <= ind) break; if (!L.trim()) { const rest = v.slice(ne + 1); if (!rest.trim()) break; } end = ne; }
            from = to = end; ins = '\n' + bodyT;
          } else { from = to = le; ins = '\n' + bodyT; }
        }
      }
      const k = ins.indexOf('KOŞUL'); if (k >= 0) selA = [from + k, from + k + 5];
    } else {
      const before = v[a - 1] || '', after = v[b] || '';
      const sp1 = !it.tight && a > 0 && !/[\s(\[,]/.test(before) ? ' ' : '';
      const sp2 = !it.tight && after && !/[\s)\],:.]/.test(after) ? ' ' : '';
      ins = sp1 + it.ins + sp2; caret = from + sp1.length + it.ins.length - (it.back || 0);
    }
    try { input.focus({ preventScroll: true }); } catch (e) { }
    input.setRangeText(ins, from, to, 'end');
    if (selA) input.setSelectionRange(selA[0], selA[1]); else if (caret != null) input.setSelectionRange(caret, caret);
    S.self = true; try { input.dispatchEvent(new Event('input', { bubbles: true })); } finally { S.self = false; }
    hideAc(); refresh(true);
  }

  // ---------- ÇALIŞTIR ----------
  function doRun() {
    const t = input.value;
    if (opts.onRun) { opts.onRun(t); if (!S.pinned) close(); return; }
    if (defMode) {
      const P = S.defP || XC().parseDefs(t); const n = curDefName(P); if (!n) { flashDesc('Çalıştırılacak fonksiyon yok'); return; }
      try { input.dispatchEvent(new FocusEvent('blur')); } catch (e) { }   // def editörü blur'da kaydeder
      if (XP() && XP().runCommand) XP().runCommand(host, n + '()');
      return;
    }
    // komut / formül / tek satır def: uygulamanın kendi Enter yolu (klasik: hücre düzenlemesini bitirir; modern: çubuk gönderir)
    try { input.focus({ preventScroll: true }); } catch (e) { }
    const ev = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
    input.dispatchEvent(ev);
    if (!S.pinned) close();
    setTimeout(() => { if (S.open) refresh(true); }, 300);
  }

  // ---------- ÖN İZLEME ----------
  function schedulePv() {
    clearTimeout(S.pvT); const g = ++S.pvGen;
    pvBox.classList.add('xb-busy');
    S.pvT = setTimeout(() => { if (g === S.pvGen) runPreview(false); }, 250);
  }
  function cloneWb(wb) {
    if (XP() && XP().cloneBook) return XP().cloneBook(wb);
    const c = G.XM.Workbook.fromJSON(wb.toJSON()); c.active = wb.active; c.format = wb.format; c.code = wb.code || ''; return c;
  }
  async function runPreview(force) {
    if (!S.open) return;
    const gen = ++S.pvGen;
    const M = S.M; const wb = host.wb(); const si = host.si ? host.si() : wb.active;
    const text = clean(input.value).trim();
    const out = { ok: true, kind: null, headline: '', short: '', notes: [], grid: null, counts: [], error: null, manual: false, count: null };
    try {
      if (M.mode === 'def' || defMode) await pvDef(out, defMode ? input.value : text, wb, si);
      else if (!text) { out.kind = 'empty'; out.headline = 'Başlamak için bir parça seçin ya da yazın.'; let n = 0; try { n = XC().table(wb, si).rows.length; } catch (e) { } out.counts = [n]; }
      else if (M.mode === 'formula') pvFormula(out, text, wb, si);
      else await pvCommand(out, M, text, wb, si, force);
    } catch (e) { console.error(e); out.ok = false; out.kind = 'crash'; out.error = 'Ön izleme hazırlanamadı: ' + (e && e.message || e); }
    if (gen !== S.pvGen || !S.open) return;   // iptal (yeni tuş geldi)
    S.pv = out; S.counts = out.counts.slice();
    if (out.kind === 'run' && out.error) S.rt = { step: out.rtStep, msg: out.error }; else S.rt = null;
    paintPv(out); paintCounts(); paintRt();
  }
  function tableRows(wb, si) { try { return XC().table(wb, si).rows.length; } catch (e) { return 0; } }
  async function pvCommand(out, M, text, wb, si, force) {
    const n0 = tableRows(wb, si); out.counts[0] = n0;
    if (M.errors.length) { out.ok = false; out.kind = 'parse'; out.error = M.errors.map(e => (M.steps.length > 1 ? `${e.step + 1}. adım: ` : '') + e.msg).join('\n'); out.short = 'hata'; return; }
    if ((n0 > 5000 || wb.dims(si).rows > 5000) && !force) { out.kind = 'big'; out.manual = true; out.headline = `Büyük tablo (${n0} satır): ön izleme istekle çalışır.`; out.short = '?'; return; }
    let line = text; const ci = M.steps.findIndex(s => s.st && s.st.choose);
    if (ci >= 0) {
      out.notes.push('Arama değeri (choose) çalıştırınca sorulacak; ön izleme ' + (ci ? `${ci}. adıma kadar yapıldı.` : 'arama kutusu açmadan yapılamaz.'));
      for (let k = ci; k < M.steps.length; k++) out.counts[k + 1] = '?';
      if (!ci) { out.kind = 'ask'; out.headline = 'Çalıştırınca arama kutusu açılıp sorulacak (choose).'; out.short = '?'; return; }
      line = M.steps.slice(0, ci).map(s => M.text.slice(s.s, s.e).trim()).join(' -> ');
    }
    let active = null; try { const a = host.activeCell ? host.activeCell() : null; if (a && a.r != null) active = { r: a.r, c: a.c }; } catch (e) { active = null; }
    const base = { si, choose: async () => null, active, confirm: async info => { out.notes.push('⚠ ' + info.message + ' (çalıştırınca sorulur)'); return true; } };
    // seçim listesi (yalın choose / choose 1,3): adımın o andaki sonucu işaret kutularıyla
    const pk = M.steps.findIndex(s2 => s2.st && (s2.st.pickAsk || s2.st.pick));
    if (pk >= 0 && (ci < 0 || pk < ci)) {
      const stp = M.steps[pk].st; let info = null;
      const bare = stp.pick ? XC().fillChoose(line, pk, null) : line;
      try { await XC().run(cloneWb(wb), bare, Object.assign({}, base, { pick: async i => { info = i; return null; } })); } catch (e) { info = null; }
      if (info) {
        out.pick = { info, step: pk, nums: stp.pick ? pickNums(stp.pick, info.total) : [] };
        if (stp.pickAsk) {
          out.kind = 'pick'; out.headline = `Seçin: ${info.total} öğe — işaretledikleriniz metne «choose 1,3» olarak yazılır.`; out.short = '?';
          for (let k = pk; k < M.steps.length; k++) out.counts[k + 1] = '?';
          return;
        }
      }
    }
    const copy = cloneWb(wb);
    const res = await XC().run(copy, line, Object.assign({}, base, { pick: async () => null }));
    if (!res.ok) {
      out.ok = false; out.kind = 'run'; out.error = res.error; out.short = 'hata';
      const m = /^(\d+)\. adım:/.exec(res.error || ''); out.rtStep = m ? +m[1] - 1 : (M.steps.length === 1 ? 0 : null);
      return;
    }
    res.steps.forEach((r, k) => { out.counts[k + 1] = r.kind === 'copy' || r.kind === 'duplicate' ? '—' : r.count; });
    out.messages = res.messages || [];
    const diff = XP() && XP().diffBooks ? XP().diffBooks(wb, copy) : null;
    summarize(out, res, diff, wb, copy, si, M);
  }
  function changedSet(diff, name) {
    const set = new Set(), rows = new Set(), cols = new Set(); if (!diff) return { set, rows, cols };
    const s = diff.sheets.find(x => lower(x.name) === lower(name)); if (!s || s.isNew) return { set, rows, cols };
    for (const g of s.ranges) for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) { set.add(r + ',' + c); rows.add(r); cols.add(c); }
    return { set, rows, cols };
  }
  function refCols(wb, si, M) {
    const out = [];
    const add = n => { try { const x = XC().resolveColumn(wb, si, String(n).replace(/`/g, '')); if (x && !out.includes(x.index)) out.push(x.index); } catch (e) { } };
    for (const S2 of M.steps) { const st = S2.st; if (!st) continue;
      st.fns.forEach(f => add(f.name));
      st.conds.forEach(c => { const re = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`([^`]+)`|([\p{L}_][\p{L}\p{N}_]*)(?!\s*\()/gu; let m; while ((m = re.exec(c.src))) { const n = m[1] || m[2]; if (n && !LOGIC_L.has(n) && !CONSTS.has(n)) add(n); } });
      if (st.list) st.list.cols.forEach(add); st.agg.forEach(a => a.cols.forEach(add)); if (st.only) st.only.forEach(add);
    }
    return out;
  }
  function summarize(out, res, diff, wb, copy, si, M) {
    const recs = res.steps; const last = recs[recs.length - 1] || { kind: 'filter', rows: [], count: 0 };
    const sname = wb.sheets[si].name;
    const fCount = () => { let n = 0; if (!diff) return 0; for (const s of diff.sheets) { if (s.isNew) continue; const ci = copy.sheetIndex(s.name); for (const g of s.ranges) for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) { const x = copy.cell(ci, r, c); if (x && x.f) n++; } } return n; };
    const parts = recs.map(r => {
      switch (r.kind) {
        case 'del': return `${r.count} satır silinecek`;
        case 'move': return r.mode === 'column' ? `sütun taşınacak (${(r.columns || []).join(', ')})` : r.mode === 'sheet' ? `${r.count} satır «${r.target || '?'}» sayfasına taşınacak` : `${r.count} satır taşınacak`;
        case 'new': return `yeni sayfa: ${r.target || 'Sonuç'} (${(r.targetRows || []).length} satır)`;
        case 'to': return `«${r.target}» sayfasına ${(r.targetRows || []).length} satır eklenecek`;
        case 'copy': case 'duplicate': return `«${r.sheet}» sayfası oluşacak (kopya)`;
        case 'append': return `${r.count} satır eklenecek`;
        case 'color': return `${r.count} satır boyanacak`;
        case 'agg': return 'özet formülü yazılacak';
        case 'list': return `liste: ${r.count} satır (sayfa değişmez)`;
        case 'write': return r.count === 0 || !r.cells || !r.cells.length ? 'hiçbir şey yazılmayacak (uyan satır yok)' : `${r.cells.length} hücre yazılacak → ${r.target || ''}${r.range ? ' ' + r.range : ''}`;
        case 'run': { const f = r.mode === 'formula' ? fCount() : 0; return `${r.count} satır etkilenecek` + (f ? ` · ${f} hücreye formül` : ''); }
        default: return `${r.count} satır uydu`;
      }
    });
    out.kind = last.kind; out.count = last.count; out.steps = recs.map(r => ({ kind: r.kind, count: r.count, target: r.target || null }));
    out.headline = parts[parts.length - 1] || 'Değişiklik yok';
    if (parts.length > 1) out.notes.unshift('Adımlar: ' + parts.join(' → '));
    if (diff) { const d = []; if (diff.cells) d.push(`${diff.cells} hücre değişecek`); if (diff.newSheets.length) d.push(`yeni sayfa: ${diff.newSheets.join(', ')}`); if (diff.removed.length) d.push(`silinecek sayfa: ${diff.removed.join(', ')}`); if (!diff.total && last.kind !== 'list' && last.kind !== 'filter') d.push('tabloda değişiklik yok'); if (d.length) out.notes.push(d.join(' · ')); }
    out.short = last.kind === 'del' ? `−${last.count}` : last.kind === 'new' ? `▦ ${(last.targetRows || []).length}` : String(last.count == null ? '' : last.count);
    // ızgara
    let gw = copy, gsi = si, rows = (last.rows || []).map(r => r - 1), strike = false, title = sname;
    if (last.kind === 'del' || (last.kind === 'move' && last.mode === 'sheet')) { gw = wb; strike = true; title = sname + (last.kind === 'del' ? ' — silinecek satırlar' : ' — taşınacak satırlar'); }
    else if ((last.kind === 'new' || last.kind === 'to') && last.target && copy.sheetIndex(last.target) >= 0) { gsi = copy.sheetIndex(last.target); rows = (last.targetRows || []).map(r => r - 1); title = last.target; }
    else if ((last.kind === 'copy' || last.kind === 'duplicate') && copy.sheetIndex(last.sheet) >= 0) { gsi = copy.sheetIndex(last.sheet); try { rows = XC().table(copy, gsi).rows.slice(0, 8); } catch (e) { rows = []; } title = last.sheet; }
    else if (last.kind === 'list' && res.list) { out.grid = { list: res.list }; return; }
    else if (last.kind === 'write' && last.cells && last.cells.length) {
      const tn = last.target && copy.sheetIndex(last.target) >= 0 ? last.target : sname; const ti = copy.sheetIndex(tn);
      const rs = [...new Set(last.cells.map(x => x[0]))].sort((a, b) => a - b), cs = [...new Set(last.cells.map(x => x[1]))].sort((a, b) => a - b);
      if (last.header != null && !rs.includes(last.header - 1)) rs.unshift(last.header - 1);
      let tc = []; try { const T2 = XC().table(copy, ti); tc = T2.cols.map(c => c.index); } catch (e) { }
      const cols = []; if (ti === si && tc.length && !cs.includes(tc[0])) cols.push(tc[0]); for (const c of cs) if (cols.length < 7) cols.push(c);
      const hl = new Set(last.cells.map(x => x[0] + ',' + x[1])); if (last.header != null) for (const c of cs) hl.add((last.header - 1) + ',' + c);
      out.short = '✎ ' + last.cells.length;
      out.grid = { wb: copy, si: ti, rows: rs, cols: cols.sort((a, b) => a - b), hl, strike: false, title: tn + ' — yazılacak hücreler', total: rs.length };
      return;
    }
    const ch = changedSet(diff, gw.sheets[gsi].name);
    if (!rows.length && ch.rows.size) rows = [...ch.rows].sort((a, b) => a - b);
    if (last.kind === 'move' && last.mode === 'column') { try { rows = XC().table(copy, si).rows.slice(0, 8); } catch (e) { } }
    let Tg = null; try { Tg = XC().table(gw, gsi); } catch (e) { }
    let cols = [];
    if (Tg && Tg.cols.length) {
      const tc = Tg.cols.map(c => c.index);
      if (gsi !== si || gw !== copy || strike) cols = tc.slice(0, 7);
      else {
        const want = [tc[0]].concat(refCols(copy, si, M), [...ch.cols].sort((a, b) => a - b));
        for (const c of want) if (c != null && !cols.includes(c) && cols.length < 7) cols.push(c);
        if (cols.length < 3) for (const c of tc) if (!cols.includes(c) && cols.length < 4) cols.push(c);
        cols.sort((a, b) => a - b);
      }
    }
    out.grid = { wb: gw, si: gsi, rows, cols, hl: gw === copy && gsi === si ? ch.set : new Set(), strike, title, total: rows.length };
  }
  function pvFormula(out, text, wb, si) {
    const n0 = tableRows(wb, si); out.counts = [n0];
    let plan = null; try { plan = XC().formulaTo(text, wb, si); } catch (e) { plan = { ok: false, error: String(e.message || e) }; }
    if (!plan) { out.kind = 'formula1'; out.headline = 'Formül etkin hücreye yazılır.'; out.notes.push('Bütün sütuna uygulamak için PARÇALAR\'dan «to Sütun» ekleyin (ör. =D2*E2 to Net rows 5:15).'); out.short = '1 hücre'; out.counts[1] = 1; return; }
    if (!plan.ok) { out.ok = false; out.kind = 'formula'; out.error = plan.error; out.short = 'hata'; return; }
    out.kind = 'formula'; out.count = plan.cells.length; out.counts[1] = plan.cells.length;
    out.headline = `${plan.cells.length} hücreye formül · ${plan.letter}${plan.header ? ' (' + plan.header + ')' : ''}${plan.newHeader ? ' — yeni sütun' : ''}`;
    if (plan.overwrite) out.notes.push(`${plan.overwrite} dolu hücrenin üzerine yazılacak`);
    if (plan.skipped) out.notes.push(`${plan.skipped} satır atlanacak (başvuru sayfa dışına çıkıyor)`);
    out.short = `${plan.cells.length} hücre`;
    const copy = cloneWb(wb); try { XC().applyFormulaTo(copy, si, plan); } catch (e) { }
    let T = null; try { T = XC().table(copy, si); } catch (e) { }
    const c0 = T && T.cols.length ? T.cols[0].index : 0;
    const hl = new Set(plan.cells.map(x => x.r + ',' + plan.col));
    out.grid = { wb: copy, si, rows: plan.cells.map(x => x.r), cols: c0 === plan.col ? [c0] : [c0, plan.col], hl, title: copy.sheets[si].name, total: plan.cells.length, formulas: true };
  }
  async function pvDef(out, text, wb, si) {
    const code = defMode ? text : (XP() && XP().upsertDef ? XP().upsertDef(wb.code || '', text.trim()) : (wb.code || '') + '\n\n' + text.trim());
    let P; try { P = XC().parseDefs(code); } catch (e) { out.ok = false; out.error = String(e.message || e); return; }
    out.counts = [tableRows(wb, si)];
    const local = defMode ? P : XC().parseDefs(text.trim());
    const name = curDefName(local);
    if (P.errors.length) out.notes.push(P.errors.slice(0, 3).map(e => `Satır ${e.line}: ${e.msg}`).join(' · '));
    if (!name || !P.defs[name]) { out.kind = 'def0'; if (!name) out.headline = 'Fonksiyon yok — «def» parçasıyla başlayın.'; else { out.ok = false; out.error = (local.failed && local.failed[name] && local.failed[name].msg) || 'Fonksiyon hatalı'; } return; }
    let fx = null; try { fx = XC().defToFormula(name, { wb, si, code }); } catch (e) { fx = null; }
    const copy = cloneWb(wb);
    const res = await XC().run(copy, name + '() all', { si, code });
    if (!res.ok) { out.ok = false; out.kind = 'run'; out.error = res.error; out.short = 'hata'; return; }
    const rec = res.steps[0] || { rows: [], count: 0 };
    const diff = XP() && XP().diffBooks ? XP().diffBooks(wb, copy) : null;
    let tgt = null; try { tgt = XC().resolveColumn(copy, si, name); } catch (e) { }
    const ch = changedSet(diff, copy.sheets[si].name);
    out.kind = 'def'; out.count = rec.count; out.counts[1] = rec.count;
    out.headline = `${name}() → ${tgt ? tgt.letter + (tgt.header ? ' (' + tgt.header + ')' : '') : 'yeni sütun'} · ${rec.count} satıra yazılacak` + (diff ? ` · ${diff.cells} hücre değişecek` : '');
    out.notes.unshift(fx ? 'Excel formülü olarak: =' + fx : 'Excel karşılığı yok: değer olarak yazılır');
    out.short = `${rec.count} satır`;
    const cols = []; let T = null; try { T = XC().table(copy, si); } catch (e) { }
    if (T && T.cols.length) cols.push(T.cols[0].index);
    (P.defs[name].params || []).forEach(p => { try { const x = XC().resolveColumn(copy, si, p); if (x && !cols.includes(x.index)) cols.push(x.index); } catch (e) { } });
    if (tgt && !cols.includes(tgt.index)) cols.push(tgt.index);
    cols.sort((a, b) => a - b);
    out.grid = { wb: copy, si, rows: (rec.rows || []).map(r => r - 1), cols: cols.slice(0, 7), hl: ch.set, title: copy.sheets[si].name, total: rec.count, formulas: !!fx };
  }
  function cellText(wb, si, r, c) { try { const v = wb.value(si, r, c); return v == null || v === '' ? '' : wb.display(si, r, c); } catch (e) { return '#?'; } }
  function miniGrid(g) {
    const T = (() => { try { return XC().table(g.wb, g.si); } catch (e) { return null; } })();
    const hdr = c => { const x = T && T.cols.find(o => o.index === c); return x && x.header ? x.header : XF().colName(c); };
    const tbl = el('table', { class: 'xb-pv-t' });
    tbl.append(el('thead', null, el('tr', null, el('th', { text: '#' }), ...g.cols.map(c => el('th', { text: hdr(c), title: XF().colName(c) })))));
    const tb = el('tbody');
    for (const r of g.rows.slice(0, 8)) {
      const tr = el('tr', { class: g.strike ? 'xb-strike' : '' }, el('th', { text: String(r + 1) }));
      for (const c of g.cols) {
        const cell = g.wb.cell(g.si, r, c); const s = (cell && cell.s) || {};
        let v = null; try { v = g.wb.value(g.si, r, c); } catch (e) { }
        const td = el('td', { text: cellText(g.wb, g.si, r, c), title: cell && cell.f ? '=' + cell.f : null });
        if (s.bg) { td.style.background = s.bg; td.style.color = s.fc || '#18181b'; } else if (s.fc) td.style.color = s.fc;
        if (s.b) td.style.fontWeight = '700';
        if (typeof v === 'number') td.classList.add('xb-n');
        if (g.hl && g.hl.has(r + ',' + c)) td.classList.add('xb-chg');
        tr.append(td);
      }
      tb.append(tr);
    }
    tbl.append(tb);
    const wrap = el('div', { class: 'xb-pv-w' }, el('div', { class: 'xb-pv-cap', text: g.title || '' }), el('div', { class: 'xb-pv-sc' }, tbl));
    if (g.rows.length > 8) wrap.append(el('div', { class: 'xb-muted xb-more', text: `… ${g.rows.length - 8} satır daha` }));
    if (!g.rows.length) wrap.append(el('div', { class: 'xb-muted xb-more', text: 'Gösterilecek satır yok.' }));
    return wrap;
  }
  function listGrid(L) {
    const tbl = el('table', { class: 'xb-pv-t' });
    tbl.append(el('thead', null, el('tr', null, el('th', { text: '#' }), ...L.headers.slice(0, 7).map(x => el('th', { text: x })))));
    const tb = el('tbody'); L.rows.slice(0, 8).forEach((r, i) => tb.append(el('tr', null, el('th', { text: String(L.rowNumbers ? L.rowNumbers[i] : i + 1) }), ...r.slice(0, 7).map(v => el('td', { text: v == null ? '' : String(v) })))));
    tbl.append(tb);
    const w = el('div', { class: 'xb-pv-w' }, el('div', { class: 'xb-pv-cap', text: L.title || '' }), el('div', { class: 'xb-pv-sc' }, tbl));
    if (L.rows.length > 8) w.append(el('div', { class: 'xb-muted xb-more', text: `… ${L.rows.length - 8} satır daha` }));
    return w;
  }
  // choose 1,3 · 2:5 · first 3 · last 2 → sıra numaraları
  function pickNums(items, total) {
    const set = new Set();
    for (const it of items || []) {
      if (it.type === 'first') for (let k = 1; k <= Math.min(it.n, total); k++) set.add(k);
      else if (it.type === 'last') for (let k = Math.max(1, total - it.n + 1); k <= total; k++) set.add(k);
      else { const b = it.b == null || it.b === Infinity ? total : Math.min(it.b, total); for (let k = it.a; k <= b; k++) set.add(k); }
    }
    return [...set].sort((a, b) => a - b);
  }
  // ön izlemede satır içi seçim listesi: işaretlemek metni günceller, odak çubukta kalır
  function pickList(P) {
    const info = P.info, sel = new Set(P.nums); let last = S.pickLast != null && sel.has(S.pickLast) ? S.pickLast : null, q = S.pickQ || '';
    const inp = el('input', { class: 'xb-in xb-pk-q', type: 'search', value: q, placeholder: 'Süz…', spellcheck: 'false', 'aria-label': 'Listeyi süz' });
    const cnt = el('small', { class: 'xb-muted xb-pk-cnt' });
    const tbl = el('table', { class: 'xb-pv-t xb-pk-t' });
    const vis = () => info.rows.filter(r => !q || r.cells.some(c => lower(c).includes(lower(q))) || String(r.n) === q);
    const write = () => { const t = clean(input.value); const nt = XC().fillChoose(t, P.step, [...sel].sort((a, b) => a - b)); S.pickQ = q; setText(nt); try { input.focus({ preventScroll: true }); input.setSelectionRange(nt.length, nt.length); } catch (e) { } };
    const draw = () => {
      tbl.innerHTML = '';
      tbl.append(el('thead', null, el('tr', null, el('th', { text: '✓' }), el('th', { text: 'Sıra' }), el('th', { text: 'Satır' }), ...(info.headers || []).slice(0, 6).map(x => el('th', { text: x })))));
      const tb = el('tbody');
      for (const r of vis().slice(0, 300)) {
        const cb = el('input', { type: 'checkbox', tabindex: '-1', 'aria-label': r.n + '. öğe' }); cb.checked = sel.has(r.n);
        const tr = el('tr', { class: 'xb-pk-r' + (sel.has(r.n) ? ' on' : ''), 'data-n': r.n }, el('td', null, cb), el('th', { text: String(r.n) }), el('td', { class: 'xb-muted', text: String(r.row) }), ...r.cells.slice(0, 6).map(c => el('td', { text: c })));
        tr.addEventListener('mousedown', e => e.preventDefault());
        tr.addEventListener('click', e => {
          e.preventDefault(); const on = !sel.has(r.n);
          if (e.shiftKey && last != null) { const ns = vis().map(x => x.n), a = ns.indexOf(last), b = ns.indexOf(r.n); for (let k = Math.min(a, b); k <= Math.max(a, b); k++) on ? sel.add(ns[k]) : sel.delete(ns[k]); }
          else on ? sel.add(r.n) : sel.delete(r.n);
          last = r.n; S.pickLast = r.n; write();
        });
        tb.append(tr);
      }
      tbl.append(tb);
      cnt.textContent = `${sel.size} seçili / ${info.total}` + (sel.size ? ' · choose ' + XC().pickText([...sel]) : ' · satıra tıklayın (Shift: aralık)');
    };
    inp.addEventListener('input', () => { q = inp.value.trim(); S.pickQ = q; draw(); });
    const btn = (t, f) => { const b = el('button', { type: 'button', class: 'xb-btn xb-sm', text: t, onclick: f }); b.addEventListener('mousedown', e => e.preventDefault()); return b; };
    draw();
    return el('div', { class: 'xb-pk' }, el('div', { class: 'xb-pv-cap', text: (info.title || 'Seçin') + (info.hasTarget ? '' : ' (hedef yok: Enter liste gösterir)') }),
      el('div', { class: 'xb-crow' }, inp, btn('Tümü', () => { vis().forEach(r => sel.add(r.n)); write(); }), btn('Hiçbiri', () => { sel.clear(); write(); }), cnt),
      el('div', { class: 'xb-pv-sc xb-pk-sc' }, tbl));
  }
  function paintPv(out) {
    pvBox.classList.remove('xb-busy'); pvBox.innerHTML = '';
    pvBox.dataset.kind = out.kind || ''; pvBox.dataset.ok = out.ok ? '1' : '0';
    if (out.headline) pvBox.append(el('div', { class: 'xb-pv-h', text: out.headline }));
    if (out.error) pvBox.append(el('div', { class: 'xb-pv-err', role: 'alert', text: out.error }));
    for (const n of out.notes) pvBox.append(el('div', { class: 'xb-pv-n', text: n }));
    if (out.messages && out.messages.length) pvBox.append(el('div', { class: 'xb-pv-n xb-muted', text: 'Motor: ' + out.messages.join(' ') }));
    if (out.manual) pvBox.append(el('button', { type: 'button', class: 'xb-btn xb-primary xb-sm xb-pvgo', text: 'Ön izle', onclick: () => runPreview(true) }));
    if (out.pick) pvBox.append(pickList(out.pick));
    if (out.grid) pvBox.append(out.grid.list ? listGrid(out.grid.list) : miniGrid(out.grid));
    pvBox.append(el('div', { class: 'xb-pv-foot xb-muted', text: 'Kitabın kopyasında denendi; tabloya bir şey yazılmadı.' }));
  }
  function paintCounts() {
    strip.querySelectorAll('.xb-arrow').forEach(a => { const c = S.counts[+a.dataset.i]; const t = a.querySelector('.xb-cnt'); if (t) t.textContent = c == null ? '…' : String(c); });
    const sk = strip.querySelector('.xb-sink-t'); if (sk) sk.textContent = S.pv && S.pv.short ? S.pv.short : 'sonuç';
    const sink = strip.querySelector('.xb-sink'); if (sink) sink.classList.toggle('xb-err', !!(S.pv && !S.pv.ok));
  }
  // çalıştırma hatası: iletideki `ad`'a uyan kutu (yoksa adım) kırmızı
  function paintRt() {
    strip.querySelectorAll('.xb-rterr').forEach(x => x.classList.remove('xb-rterr'));
    const R = S.rt; if (!R || !S.M || S.M.mode !== 'command') return;
    const k = R.step == null ? 0 : R.step; const st = S.M.steps[k]; if (!st) return;
    const toks = [...String(R.msg).matchAll(/`([^`]+)`/g)].map(m => fold(m[1].replace(/\(.*$/, '').trim()));
    let hit = false;
    st.boxes.forEach((b, j) => {
      const nm = b.kind === 'fn' ? fold(b.text.replace(/\(.*$/, '')) : null;
      if (toks.some(t => t === b.kind || t === fold(b.word) || (nm && t === nm))) { const e = strip.querySelector(`.xb-box[data-s="${k}"][data-b="${j}"]`); if (e) { e.classList.add('xb-rterr'); hit = true; } }
    });
    if (!hit) { const g = strip.querySelector(`.xb-step[data-step="${k}"]`); if (g) g.classList.add('xb-rterr'); }
  }

  // ---------- API ----------
  function detach() {
    close();
    input.removeEventListener('input', onInput); input.removeEventListener('keydown', onKey, true);
    input.removeEventListener('keyup', onCaret); input.removeEventListener('click', onCaret); input.removeEventListener('select', onCaret);
    input.removeEventListener('focus', onFocus); input.removeEventListener('blur', onBlur);
    G.removeEventListener('blur', blurGuard, true); G.removeEventListener('resize', onWin); G.removeEventListener('scroll', onWin, true);
    root.remove(); if (tog) tog.remove();
  }
  const api = {
    el: root,
    update() { refresh(true); },
    open() { S.dismissed = false; open(); },
    close, toggle, detach,
    preview: force => runPreview(!!force),
    // testler ve hata ayıklama için salt okunur durum
    state() {
      const M = S.M || { mode: 'command', steps: [], errors: [] };
      return { open: S.open, pinned: S.pinned, auto: S.auto, mode: defMode ? 'def' : M.mode, text: input.value, tr: !!M.tr, curStep: S.curStep, sel: S.sel,
        steps: M.steps.map(s => ({ err: s.err, boxes: s.boxes.map(b => ({ kind: b.kind, text: b.text, word: b.word, err: b.err || null })) })), errors: (M.errors || []).map(e => e.msg),
        counts: S.counts.slice(), pv: S.pv ? { ok: S.pv.ok, kind: S.pv.kind, headline: S.pv.headline, error: S.pv.error, count: S.pv.count, steps: S.pv.steps || null, notes: S.pv.notes.slice(), pick: S.pv.pick ? { total: S.pv.pick.info.total, nums: S.pv.pick.nums.slice(), step: S.pv.pick.step } : null } : null, pvPending: pvBox.classList.contains('xb-busy') };
    }
  };
  paintHead();
  return api;
}

G.XBLOK = { attach, parseLine, build, buildText, cloneM, OPS, splitCond, parseClause, genClause, genCond, quoteVal, identRef, sheetRef, rowsText, version: 1 };
})(typeof window !== 'undefined' ? window : globalThis);
