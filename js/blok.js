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
// İngilizce sayılan öteki komut sözcükleri (yalnız «Türkçe mi yazıyor?» kararı için; alanı kendiliğinden açtırmazlar)
const EN_X = new Set(['graph', 'chart', 'pic', 'picture', 'image', 'img', 'from', 'lookup', 'add', 'set', 'rule', 'rules', 'live', 'lives']);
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
  graph: ['Grafik', 'act'], gaxis: ['Grafik parçası', 'act'], pic: ['Görsel', 'act'], from: ['Kaynak sayfa', 'sel'], lookup: ['Bul ve getir', 'act'],
  raw: ['Anlaşılmadı', 'raw'], formula: ['Formül', 'fx'], fto: ['Sütuna', 'out'], frows: ['Satırlar', 'sel'], def: ['def', 'fn'],
  // canlı kural / canlı liste adımları (motorun extras türleri): şeritte «?» yerine adıyla görünür
  table: ['Tablo', 'act'], rule: ['Kural', 'act'], rules: ['Kurallar', 'act'], delrule: ['Kural sil', 'act'], copyrule: ['Kural kopyala', 'act'],
  live: ['Canlı', 'out'], lives: ['Canlı listeler', 'act'], dellive: ['Canlı liste sil', 'act'], same: ['Aynı satır', 'sel']
};
const AGGK = new Set(['sum', 'avg', 'count', 'min', 'max']);
// aynı adımda bir kez anlamlı parçalar: ikinci kez eklenmez, var olan düzenlenir
const SINGLE = new Set(['rows', 'if', 'all', 'choose', 'new', 'to', 'append', 'color', 'del', 'move', 'list', 'copy', 'duplicate', 'wot', 'only', 'sum', 'avg', 'count', 'min', 'max', 'name', 'link', 'unique', 'sort', 'top', 'bottom', 'apply', 'from', 'lookup']);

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
      if (b.e <= pos && b.s < pos) continue;   // başka kutunun içinde kalan parça
      const box = { kind: b.kw, word: b.implied ? '' : (b.word || ''), s: b.s, e: b.e };
      if (b.implied) box.implied = true;
      if (b.hoist) box.hoist = true;   // ayrı yazılmış ama grafiğe / görsele ait `to K1` · `name …`
      if (b.kw === 'choose') { box.pick = !!b.pick; box.bare = !!b.bare; box.filterOnly = !!b.filterOnly; }
      if (b.kw === 'list' && b.implied) box.kind = 'list';
      if (b.kw === 'copy' && b.src) box.src = true;
      const nx = bl[k + 1];
      // move / copy / duplicate + hemen ardındaki `to` tek kutu: «move 2 to end», «copy all to Yedek» (copy A to G: kaynak + hedef ayrı kutu)
      if ((b.kw === 'move' || (b.kw === 'copy' && !b.src) || b.kw === 'duplicate') && nx && nx.kw === 'to' && !src.slice(b.e, nx.s).trim()) { box.e = nx.e; box.toWord = nx.word; k++; }
      // `append to E`: tek kutu (hedefin altına ekle)
      if (b.kw === 'append' && nx && nx.kw === 'to' && !src.slice(b.e, nx.s).trim() && /^\s*\S+\s*$/.test(src.slice(b.s, b.e))) { box.kind = 'to'; box.appendTo = true; box.appendWord = b.word; box.word = nx.word; box.e = nx.e; k++; }
      box.text = src.slice(box.s, box.e);
      if (box.kind !== 'fn' && box.word && !EN.has(fold(box.word.split(/\s+/)[0])) && !EN_X.has(fold(box.word.split(/\s+/)[0])) && !(box.appendTo && EN.has(fold(box.appendWord)))) M.tr = true;
      S.boxes.push(box); pos = box.e;
    }
    raw(pos, S.e);
    // çok satırlı çubuk: kutunun / adımın yeni satırda başladığı korunur (yeniden yazarken satırlar birleşmez)
    for (let j = 0; j < S.boxes.length; j++) { const gap = src.slice(j ? S.boxes[j - 1].e : S.s, S.boxes[j].s); if (gap.includes('\n')) { S.boxes[j].nl = true; S.boxes[j].ind = /[ \t]*$/.exec(gap)[0]; } }
    if (i > 0 && /\n\s*$/.test(src.slice(0, p.s - 2))) S.nl = true;
    // grafiğin kendi kutusunun dışında yazılmış parçaları (öndeki x / y, `from`dan sonraki tür / boyut): «anlaşılmadı» değil
    const gb = []; for (const x of (st && st.extras) || []) if (x.kind === 'graph') for (const q of x.blank || []) gb.push(q);
    if (gb.length) for (const x of S.boxes) if (x.kind === 'raw' && gb.some(q => x.s < q[1] && x.e > q[0])) x.kind = 'gaxis';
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
    if (i) t += st.nl ? '\n-> ' : ' -> ';
    pos[i] = [];
    st.boxes.forEach((b, j) => { if (b.nl && (j || i)) t = t.replace(/[ \t]+$/, '') + '\n' + (b.ind || ''); else if (j) t += ' '; const s = t.length; t += b.text; pos[i][j] = [s, t.length]; });
    if (!st.boxes.length) pos[i].end = t.length;
  });
  return { text: t, pos };
}
const build = m => buildText(m).text;
function cloneM(M) { return { mode: M.mode, tr: M.tr, steps: M.steps.map(s => Object.assign({ boxes: s.boxes.map(b => Object.assign({ kind: b.kind, text: b.text, word: b.word }, b.nl ? { nl: true, ind: b.ind || '' } : {})) }, s.nl ? { nl: true } : {})) }; }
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
function mkCtx(host, code, siOver) {
  const wb = host.wb(); const si = siOver != null ? siOver : (host.si ? host.si() : wb.active);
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
// Açıklama ve örnek metinleri TEK kaynaktan gelir: XCMD.CARDS (panelin Komut Sözlüğü ile aynı girdiler). Burada yalnız
// «palet parçası / kutu türü → sözlük girdisi» eşlemesi durur; ikinci bir açıklama listesi tutulmaz.
const CARD_OF = { table: 'w-table', fn: 'w-call', defnew: 'w-def', def: 'w-def', rows: 'w-rows', if: 'w-if', all: 'w-all', choose: 'w-choose-col', append: 'w-appendsheet', new: 'w-new', to: 'w-to', wot: 'w-wot', only: 'w-only', copy: 'w-copyall', duplicate: 'w-duplicate',
  color: 'w-color', del: 'w-del', move: 'w-move', movepos: 'k-move-row', movecol: 'k-move-col', list: 'w-list', sum: 'w-sum', avg: 'w-avg', count: 'w-count', min: 'w-min', max: 'w-max', chain: 'w-chain',
  'g-src': 'w-list', 'g-copy': 'w-copy', 'g-expr': 'w-expr', 'g-apply': 'w-apply', 'g-pick': 'w-choose-n', 'g-pickask': 'w-choose', 'g-chooseif': 'w-choose-if', 'g-unique': 'w-unique', 'g-sort': 'w-sort', 'g-top': 'w-top', 'g-bottom': 'w-bottom',
  'g-tocol': 'g-to-col', 'g-tocell': 'g-to-cell', 'g-append': 'w-append', 'g-name': 'w-name', 'g-link': 'w-link', name: 'w-name', link: 'w-link', unique: 'w-unique', sort: 'w-sort', top: 'w-top', bottom: 'w-bottom', apply: 'w-apply',
  graph: 'w-graph', gaxis: 'w-graph-xy', pic: 'w-pic', from: 'w-from', lookup: 'w-lookup', 'x-graph': 'w-graph', 'x-scatter': 'w-graph-n', 'x-gfrom': 'w-graph-from', 'x-pic': 'w-pic', 'x-from': 'w-from', 'x-sheetcol': 'w-sheetcol', 'x-lookup': 'w-lookup',
  formula: 'w-formula', fto: 'w-formula-to', frows: 'w-formula-rows',
  rule: 'w-rule', rules: 'w-rules', delrule: 'w-delrule', copyrule: 'w-copyrule', live: 'w-live', lives: 'w-lives', dellive: 'w-dellive' };
const PAL_CMD = [
  ['Fonksiyon (def)', [['fn', 'fn', 'Ad()'], ['defnew', 'def', 'def yaz']]],
  ['Satır seçimi', [['rows', 'rows', 'rows'], ['if', 'if', 'if'], ['all', 'all', 'all']]],
  ['Arama', [['choose', 'choose', 'choose'], ['append', 'append', 'append']]],
  ['Aktarma', [['new', 'new', 'new'], ['to', 'to', 'to'], ['wot', 'wot', 'wot'], ['only', 'only', 'only'], ['copy', 'copy', 'copy all to'], ['duplicate', 'duplicate', 'duplicate']]],
  ['Koşul ve işlem', [['color', 'color', 'color'], ['del', 'del', 'del'], ['move', 'move', 'move to'], ['movepos', 'move', 'move 2 to end'], ['movecol', 'move', 'move Sütun'], ['list', 'list', 'list']]],
  ['Özet', [['sum', 'sum', 'sum'], ['avg', 'avg', 'avg'], ['count', 'count', 'count'], ['min', 'min', 'min'], ['max', 'max', 'max']]],
  ['Gönder (kaynak → hedef)', [['g-src', 'list', 'list A (kaynak)'], ['g-copy', 'copy', 'copy A (kaynak)'], ['g-expr', 'list', 'ifade (A * 1.2)'], ['g-apply', 'apply', 'Dönüştür (apply)'], ['g-pick', 'choose', 'choose 1,3'], ['g-pickask', 'choose', 'choose (liste)'],
    ['g-unique', 'unique', 'unique'], ['g-sort', 'sort', 'sort'], ['g-top', 'top', 'top N'], ['g-bottom', 'bottom', 'bottom N'], ['g-tocol', 'to', 'to Sütun'], ['g-tocell', 'to', 'to Hücre'], ['g-append', 'to', 'append to'], ['g-name', 'name', 'name'], ['g-link', 'link', 'link']]],
  ['Grafik · görsel · başka sayfa', [['x-graph', 'graph', 'graph (grafik)'], ['x-pic', 'pic', 'add pic (görsel)'], ['x-from', 'from', 'from Sayfa'], ['x-lookup', 'lookup', 'lookup (bul ve getir)']]],
  ['Zincir', [['chain', 'chain', '->']]]
];
let cardIdx = null;
function cardInfo(id) {
  if (!cardIdx) { cardIdx = new Map(); for (const c of (XC() && XC().CARDS) || []) cardIdx.set(c.id, c); }
  const c = cardIdx.get(CARD_OF[id] || id);
  return c ? { desc: c.desc, ex: c.example, ex2: c.ex2 || '', syn: c.syn || '' } : { desc: '', ex: '', ex2: '', syn: '' };
}
// kutunun sözlük girdisi (aynı kutu türünün farklı kullanımları ayrı girdilerdir)
function boxCard(b) {
  if (b.kind === 'choose') return b.pick ? 'g-pick' : b.bare ? 'g-pickask' : b.filterOnly ? 'g-chooseif' : 'choose';
  if (b.kind === 'to') return b.appendTo ? 'g-append' : 'to';
  if (b.kind === 'copy') return b.src ? 'g-copy' : 'copy';
  return b.kind;
}
// ---- grafik / görsel / lookup metin yardımcıları ----
const STOPT = new Set(['size', 'boyut', 'fit', 'sigdir', 'from', 'kaynak', 'name', 'ad', 'adi', 'baslik', 'isim', 'add', 'ekle', 'and', 've', 'in', 'get', 'getir', 'by', 'with', 'list', 'liste', 'lookup', 'bul', 'clipboard', 'pano', 'panodan', 'graph', 'chart', 'grafik', 'pic', 'picture', 'image', 'img', 'gorsel', 'resim']);
// başlık / açıklama: sade sözcüklerse tırnaksız, komut sözcüğü ya da işaret içeriyorsa tırnaklı
function titleRef(t) {
  t = String(t == null ? '' : t).trim().replace(/"/g, ''); if (!t) return '';
  const GT = (XC() && XC().GTYPES) || {};
  const plain = /^[\p{L}\p{N} ]+$/u.test(t) && !t.split(/\s+/).some(w => { const f = fold(w); return isKw(f) || STOPT.has(f) || Object.prototype.hasOwnProperty.call(GT, f) || /^[xy]\d{0,3}$/i.test(w) || /^[A-Za-z]{1,3}\d+$/.test(w); });
  return plain ? t : '"' + t + '"';
}
function posText(p) { if (!p) return ''; const sh = p.sheet != null ? sheetRef(p.sheet) : ''; return p.r == null ? sh : (sh ? sh + '!' : '') + XF().addr(p.r, p.c); }
// yazılan konum → `K1` / `Sayfa2!K1` (boş: ''; geçersiz: null)
function normPos(v, ctx) {
  v = String(v == null ? '' : v).trim(); if (!v) return '';
  const m = /^(?:(.+)!)?\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})$/.exec(v); if (!m) return null;
  let sh = m[1] ? m[1].replace(/^["']|["']$/g, '').trim() : null;
  if (sh && ctx && ctx.sheets) sh = ctx.sheets.find(n => lower(n) === lower(sh)) || sh;   // kitaptaki yazımıyla
  return (sh ? sheetRef(sh) + '!' : '') + m[2].toUpperCase() + m[3];
}
// `graph` / `pic` sözcüğü tek başına ya da ardından başlık / boyut geliyorsa motor onu ancak `add` ile tanır
function withAdd(P) { if (!/^(add|ekle)\s/i.test(P[0]) && (P.length === 1 || /^(name|ad|size|fit)\b/.test(P[1]))) P[0] = 'add ' + P[0]; return P.join(' '); }
// eksen kaynağı (motorun biçimi: {t:'col',v} · {t:'row',n} · {t:'range',sheet,r1,c1,r2,c2}) ↔ metin
function srcText(sp, pre) {
  if (!sp) return ''; if (sp.t === 'row') return String(sp.n);
  if (sp.t === 'range') return (sp.sheet != null ? sheetRef(sp.sheet) + '!' : '') + XF().addr(sp.r1, sp.c1) + (sp.r1 === sp.r2 && sp.c1 === sp.c2 ? '' : ':' + XF().addr(sp.r2, sp.c2));
  return (pre || '') + identRef(String(sp.v).replace(/`/g, ''));
}
function parseRangeText(v) {
  const m = /^(?:(.+)!)?\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})(?::\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6}))?$/.exec(String(v == null ? '' : v).trim()); if (!m) return null;
  const a = XF().parseAddr((m[2] + m[3]).toUpperCase()), b = m[4] ? XF().parseAddr((m[4] + m[5]).toUpperCase()) : a; if (!a || !b) return null;
  if (a.r !== b.r && a.c !== b.c) return null;   // eksen tek satır ya da tek sütundur
  return { t: 'range', sheet: m[1] ? m[1].replace(/^["']|["']$/g, '') : null, r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) };
}
function tableRowsOf(wb, name) { try { const k = wb.sheetIndex(name); return k < 0 ? 0 : XC().table(wb, k).rows.length; } catch (e) { return 0; } }

// ================= Bileşen =================
let uid = 0;
const KUTU_W = new Set(['lookup', 'bul', 'list', 'listele', 'copy', 'kopyala', 'sum', 'topla', 'avg', 'count', 'min', 'max', 'move', 'tasi', 'rule', 'kural', 'graph', 'grafik']);
function attach(input, host, opts) {
  if (input && input._xb) { try { input._xb.detach(); } catch (e) { } input._xb = null; }
  const inst = attach0(input, host, opts); if (input && inst) input._xb = inst; return inst;
}
function attach0(input, host, opts) {
  opts = Object.assign({ mode: 'command' }, opts || {});
  const defMode = opts.mode === 'def';
  // «çok satırlı kod editörü mü?» kararı seçenekten gelir (opts.multi; verilmezse def modu = çok satır). Girdinin etiket adına
  // (INPUT / TEXTAREA) bakılmaz: komut çubuğu da textarea'dır ve Shift+Enter ile satır atlanabilir; o yine KOMUT çubuğudur.
  const multi = opts.multi != null ? !!opts.multi : defMode;
  const id = ++uid;
  const S = { open: false, pinned: !!LS.get('pin', false), auto: LS.get('auto', true) !== false, dismissed: false, M: null, lastGood: null, text: null,
    sel: null, curStep: 0, ctx: null, ctxs: null, pv: null, pvText: null, pvGen: 0, pvT: 0, counts: [], self: false, q: '', keepEd: false, focusBox: null, justDragged: false, poll: 0, rt: null, compact: false,
    // kutu görünümü: K (cmdSlots), kAct (etkin kutu {k, i, hole}), kHome (komutun sayfası), kOpen (açılmış boş isteğe bağlı kutular),
    // kHole ({k, i}: çok değerli kutuda boş kutunun yeri — ＋ ile sonda ya da boşaltılan öğenin kendi yerinde), kGrid (tablo dışı hücre seçicisi açık), fxAuto (formül yazılırken kendiliğinden açıldı)
    K: null, kSig: '', kAct: null, kHome: null, kOpen: new Set(), kHole: null, kGrid: false, kGridN: 20, fxAuto: false, kChoose: false, kDrag: null, kFocusTo: null, kUndo: [], kRedo: [] };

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
  const stepsBox = el('div', { class: 'xb-steps' });   // sıradaki parça: komutun kalıbı (✓ yazıldı · ✎ şimdi · → sıradaki)
  const secBlk = el('section', { class: 'xb-sec xb-blk' }, el('div', { class: 'xb-st' }, 'BLOKLAR', el('small', { text: ' (tıkla, değiştir)' })), strip, stepsBox, errLine);
  const edBox = el('div', { class: 'xb-ed' });
  const secEd = el('section', { class: 'xb-sec xb-eds xb-hide' }, edBox);
  const q = el('input', { class: 'xb-q', type: 'search', placeholder: 'Parça ara…', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Parça ara' });
  const palBox = el('div', { class: 'xb-pal' });
  const desc = el('div', { class: 'xb-desc' });
  const secPal = el('section', { class: 'xb-sec xb-pals' }, el('div', { class: 'xb-st' }, 'PARÇALAR', el('small', { text: ' (tıkla, ekle)' })), q, palBox, desc);
  const pvBox = el('div', { class: 'xb-pv' });
  const secPv = el('section', { class: 'xb-sec xb-pvs' }, el('div', { class: 'xb-st' }, 'ÖN İZLEME'), pvBox);
  const body = el('div', { class: 'xb-body' }, secBlk, secEd, secPal, secPv);
  // hata şeridi: çalıştırılan komut hatalıysa tam panel yerine yalnız bu ince şerit görünür (tablo örtülmez)
  const cbar = el('div', { class: 'xb-cbar', role: 'alert' });
  root.append(head, body, cbar);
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
    const gone = e.target;
    setTimeout(() => {
      const a = document.activeElement;
      if (root.contains(a) || a === input) return;
      // odak başka yere taşınmadı; odaklı öğe yok oldu / devre dışı kaldı (düzenleyici yeniden çizildi): alan kapanmaz, odak çubuğa döner
      if (S.open && gone && gone !== root && (!gone.isConnected || gone.disabled)) { try { input.focus({ preventScroll: true }); } catch (er) { } return; }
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
    // formül için kendiliğinden açıldıysa: işlev kapanınca (`)`) / formül silinince kendiliğinden kapanır
    if (S.open && S.fxAuto && document.activeElement === input && !kFxInside() && !/\sto\s/i.test(t)) { close(); return; }
    if (S.open) refresh();
  };
  const onKey = e => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && S.open) { e.preventDefault(); e.stopImmediatePropagation(); close(); S.dismissed = true; return; }
    if (e.key === 'Tab' && !e.shiftKey && S.open && !multi && !S.compact && !acVisible()) {
      const b = strip.querySelector('.xb-box[tabindex="0"]');
      if (b) { e.preventDefault(); e.stopImmediatePropagation(); b.focus(); }
    }
  };
  const onCaret = () => { if (!S.open || !S.M) return; scheduleMarks(); const k = caretStep(); if (k !== S.curStep) { S.curStep = k; markCur(); renderPal(); } };
  const onFocus = () => { S.dismissed = false; if (S.pinned && !S.open) open(); };
  const onBlur = () => setTimeout(() => { const a = document.activeElement; if (a === input || root.contains(a)) return; if (!S.pinned && S.open) close(); }, 160);
  input.addEventListener('input', onInput);
  // klasik: hücrenin İÇİNE yazarken metin çubuğa yansır (olaysız) → ızgara 'cellsync' gönderir; düzenleme bitince 'celledit-end'
  input.addEventListener('cellsync', onInput);
  input.addEventListener('celledit-end', () => setTimeout(() => { const a = document.activeElement; if (S.open && !S.pinned && a !== input && !root.contains(a)) close(); }, 0));
  input.addEventListener('keydown', onKey, true);
  // Enter'ı pencere düzeyinde (yakalama) izle: uygulamanın kendi işleyicisi olayı durdursa da çalıştırma denemesi görülür
  const onRunKey = e => { if (e.target === input && e.key === 'Enter' && !e.isComposing && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && S.open && !defMode) afterRun(); };
  G.addEventListener('keydown', onRunKey, true);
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
    if (t[0] === '=') { if (/\sto\s/i.test(t)) return true; if (kFxInside()) { S.fxAuto = true; return true; } return false; }
    if (XC().isDef(t)) return true;
    if (/->/.test(t)) return true;
    // kutu görünümü: yalnız komut sözcüğü + boşluk (`lookup `) yazılınca da açılır (kutular sırayla doldurulur)
    if (/\s$/.test(input.value) && KUTU_W.has(fold(t))) return true;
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
    S.sel = null; clearInterval(S.poll); clearTimeout(S.pvT); S.pvGen++; kReset();
    S.compact = false; root.classList.remove('xb-compact');
    clearMarks();
    if (!opts.mount) placed();
    if (input._xf && input._xf.relocate) setTimeout(() => { try { input._xf.relocate(); } catch (e) { } }, 0);   // öneri şeridi alanın içindeydi: girdinin yanına geçer
  }
  // ---------- hata şeridi (çalıştırma sonrası) ----------
  function isBad() { const M = S.M; return !!((M && M.mode === 'command' && M.errors.length) || (S.pv && !S.pv.ok && (S.pv.kind === 'parse' || S.pv.kind === 'run' || S.pv.kind === 'formula' || S.pv.kind === 'crash'))); }
  function setCompact(on) {
    on = !!on; if (S.compact === on) { if (on) fillCbar(); return; }
    S.compact = on; root.classList.toggle('xb-compact', on); if (on) { S.sel = null; fillCbar(); }
    requestAnimationFrame(place);
  }
  function fillCbar() {
    cbar.innerHTML = '';
    const M = S.M || { errors: [], steps: [] }; let msgs = [];
    if (M.mode === 'command' && M.errors.length) msgs = M.errors.map(e => (M.steps.length > 1 ? `${e.step + 1}. adım: ` : '') + e.msg);
    else if (S.pv && S.pv.error) msgs = String(S.pv.error).split('\n');
    const btn = (t, cls, f, tt) => { const x = el('button', { type: 'button', class: 'xb-btn xb-sm ' + cls, text: t, title: tt || null, onclick: f }); x.addEventListener('mousedown', e => e.preventDefault()); return x; };
    const xf = M.mode === 'command' && !defMode && input._xf && input._xf.has() ? input._xf : null;
    if (xf) { cbar.append(xf.box, btn('Blokları göster', 'xb-cbar-open', () => { setCompact(false); try { input.focus({ preventScroll: true }); } catch (e) { } }, 'Kutuları, parçaları ve ön izlemeyi yeniden aç'), el('button', { type: 'button', class: 'xb-ib xb-x', title: 'Gizle (Esc)', 'aria-label': 'Gizle', text: '×', onclick: () => { close(); S.dismissed = true; } })); return; }
    cbar.append(el('span', { class: 'xb-cbar-i', text: '⚠' }), el('div', { class: 'xb-cbar-m' }, ...msgs.slice(0, 3).map(m => el('div', { text: m })), msgs.length > 3 ? el('div', { class: 'xb-muted', text: `… ${msgs.length - 3} hata daha` }) : null));
    if (M.mode === 'command') for (const er of (M.errors || []).filter(e => e.fix && e.s != null).slice(0, 3))
      cbar.append(btn('Düzelt: ' + er.fix, 'xb-primary xb-fix', () => { const t = M.text; if (t.slice(er.s, er.e) === er.word) { setText(t.slice(0, er.s) + er.fix + t.slice(er.e)); refresh(true); try { input.focus({ preventScroll: true }); } catch (e) { } } }, `«${er.word}» → «${er.fix}»`));
    cbar.append(btn('Blokları göster', 'xb-cbar-open', () => { setCompact(false); try { input.focus({ preventScroll: true }); } catch (e) { } }, 'Kutuları, parçaları ve ön izlemeyi yeniden aç'),
      el('button', { type: 'button', class: 'xb-ib xb-x', title: 'Gizle (Esc)', 'aria-label': 'Gizle', text: '×', onclick: () => { close(); S.dismissed = true; } }));
  }
  // Enter / Çalıştır'dan sonra: metin yerinde duruyor ve hatalıysa alan hata şeridine iner
  function afterRun() {
    const t0 = input.value; if (!clean(t0).trim()) return;
    const fresh = S.pv && S.pvText === t0 && !pvBox.classList.contains('xb-busy');
    Promise.resolve(fresh ? null : runPreview(true)).then(() => setTimeout(() => { const a = document.activeElement; if (S.open && input.value === t0 && isBad() && (S.pinned || a === input || root.contains(a))) setCompact(true); }, 90)).catch(() => { });
  }
  function toggle() { if (S.open) close(); else open(); }
  function place() {
    if (opts.mount || !S.open) return;
    const r = input.getBoundingClientRect(); const vw = G.innerWidth, vh = G.innerHeight;
    const w = Math.min(S.compact ? 760 : 1040, vw - 16);   // hata şeridi dar ve ince
    root.style.width = w + 'px';
    root.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
    const below = vh - r.bottom - 12, above = r.top - 12;
    // 29.11.2026: panel tablonun başlık satırını / üst satırlarını örtmez (sütun adları görünür kalır): girdi üstteyse ekranın ALTINA yaslanır,
    // yüksekliği ekranın yarısını geçmez (içi kayar); hata şeridi (compact) ince olduğundan girdinin hemen altında kalır
    const cap = S.compact ? Infinity : Math.max(260, Math.round(vh * 0.5));
    if (below >= 260 || below >= above) {
      const mh = Math.max(160, Math.min(below, cap)); root.style.maxHeight = mh + 'px';
      if (S.compact || below <= cap) { root.style.top = (r.bottom + 6) + 'px'; root.style.bottom = ''; } else { root.style.top = ''; root.style.bottom = '8px'; }
    }
    else { root.style.top = ''; root.style.bottom = (vh - r.top + 6) + 'px'; root.style.maxHeight = Math.max(160, Math.min(above, cap)) + 'px'; }
    placed();
  }
  // açık öneri listeleri (komut / def / formül tamamlama) şeridin yerine göre kendini yeniden konumlasın: şeridi örtmesinler
  function placed() { try { G.dispatchEvent(new Event('xbplace')); } catch (e) { } }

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
    if (changed) { S.counts = []; S.rt = null; if (S.compact) setCompact(false); }
    if (!S.open) return;
    S.ctx = mkCtx(host, defMode ? t : null); S.ctxs = null;
    renderStrip(); renderSteps(); renderErr(); renderPal(); paintHead();
    if (S.keepEd) { const b = curBox(); const c = edBox.querySelector('.xb-ed-code'); if (b && c) c.textContent = b.text; }
    else renderEd();
    if (S.focusBox) { const f = S.focusBox; S.focusBox = null; const bx = strip.querySelector(`.xb-box[data-s="${f.s}"][data-b="${f.b}"]`) || strip.querySelector('.xb-box[tabindex="0"]'); if (bx) bx.focus(); else input.focus(); }
    if (changed || force) schedulePv();
    requestAnimationFrame(place);
    scheduleMarks();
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
  // «Sayfa2!Sütun» ile verilmiş kaynak sayfa, düzenleyici öneki yazmadıysa `from Sayfa2` kutusu olarak korunur
  function keepFrom(M, m2, i) {
    const fr = M.steps[i] && M.steps[i].st && M.steps[i].st.from; if (!fr || !fr.implicit) return;
    const L = localStep(m2.steps[i].boxes.map(x => x.text).join(' ')); if (L && L.from) return;
    m2.steps[i].boxes.push({ kind: 'from', text: 'from ' + sheetRef(fr.sheet) });
  }
  function commitBox(i, j, text) {
    const M = S.M; const b = M.steps[i] && M.steps[i].boxes[j]; if (!b || b.text === text) return;
    const m2 = cloneM(M); OPS.replace(m2, i, j, text); keepFrom(M, m2, i); applyM(m2, { s: i, b: j }, true);
  }
  // kutuyu yeniden yazarken aynı adımdaki ona ait dağınık parçaları (pred) içine toplar; ref = { i, j } güncellenir
  function commitAbsorb(ref, text, pred) {
    const M = S.M, st = M.steps[ref.i], b = st && st.boxes[ref.j]; if (!b) return;
    const drop = []; st.boxes.forEach((x, k) => { if (k !== ref.j && pred(x)) drop.push(k); });
    if (!drop.length) return commitBox(ref.i, ref.j, text);
    const m2 = cloneM(M); m2.steps[ref.i].boxes[ref.j].text = text;
    m2.steps[ref.i].boxes = m2.steps[ref.i].boxes.filter((x, k) => !drop.includes(k));
    ref.j -= drop.filter(k => k < ref.j).length; keepFrom(M, m2, ref.i);
    applyM(m2, { s: ref.i, b: ref.j }, true);
  }
  // tablo bağlamı: verilen sayfa (yoksa / etkin sayfaysa asıl bağlam). from Sayfa2 adımında sütun seçiciler o sayfayı gösterir.
  function ctxOf(sheet) {
    const base = S.ctx; if (sheet == null || !base) return base;
    const k = base.wb.sheetIndex(String(sheet).trim()); if (k < 0 || k === base.si) return base;
    if (!S.ctxs) S.ctxs = new Map();
    if (!S.ctxs.has(k)) { const c = mkCtx(host, defMode ? input.value : null, k); c.active = base.active; S.ctxs.set(k, c); }
    return S.ctxs.get(k);
  }
  function srcCtx(i) { const st = S.M.steps[i] && S.M.steps[i].st; return st && st.from ? ctxOf(st.from.sheet) : S.ctx; }
  function doRemove(i, j, kb) { const m2 = cloneM(S.M); const sel = OPS.remove(m2, i, j); if (kb) S.focusBox = sel || { s: 0, b: 0 }; applyM(m2, null); }
  function doMove(i, j, dir, kb) { const m2 = cloneM(S.M); const sel = OPS.move(m2, i, j, dir); if (kb) S.focusBox = sel; applyM(m2, S.sel ? sel : null); }
  function doMoveTo(fs, fb, ts, tb) { const m2 = cloneM(S.M); const sel = OPS.moveTo(m2, fs, fb, ts, tb); applyM(m2, sel); }
  function select(i, j) { S.sel = { s: i, b: j }; S.curStep = i; markSel(); markCur(); renderEd(); renderPal(); paintMarks(); }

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
    requestAnimationFrame(revealCur);
  }
  function boxEl(st, b, i, j, stale) {
    let K = KIND[b.kind] || ['?', 'raw'];
    if (b.implied) K = b.kind === 'if' ? ['Koşul', K[1]] : ['Kaynak', K[1]];
    else if (b.kind === 'to' && b.appendTo) K = ['Sona ekle', 'out'];
    else if (b.kind === 'copy' && b.src) K = ['Kaynak (copy)', 'sel'];
    else if (b.kind === 'choose' && (b.pick || b.bare)) K = [b.bare ? 'Seç (liste)' : 'Seç (sıra)', 'sel'];
    else if (b.hoist) K = [b.kind === 'name' ? 'Grafik başlığı' : 'Grafik konumu', 'act'];
    const tip = cardInfo(boxCard(b)).desc;
    const on = S.sel && S.sel.s === i && S.sel.b === j;
    const warn = needWarn(st, b);
    const ctl = (t, tt, f) => el('button', { type: 'button', class: 'xb-cb', tabindex: '-1', title: tt, 'aria-label': tt, text: t, onclick: e => { e.stopPropagation(); f(); } });
    const d = el('div', { class: `xb-box xb-c-${K[1]}${on ? ' xb-on' : ''}${b.err ? ' xb-err' : ''}`, tabindex: stale ? '-1' : '0', role: 'listitem', 'data-s': i, 'data-b': j, 'data-kind': b.kind,
      title: (b.err ? '⚠ ' + b.err + '\n' : '') + K[0] + ': ' + b.text + (tip ? '\n' + tip : '') + (stale ? '' : '\nTıkla / Enter: düzenle · Delete: sil · Alt+←/→: taşı') },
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
  function markSel() { strip.querySelectorAll('.xb-box').forEach(b => b.classList.toggle('xb-on', !!S.sel && +b.dataset.s === S.sel.s && +b.dataset.b === S.sel.b)); revealCur(); }
  function markCur() { strip.querySelectorAll('.xb-step').forEach(g => g.classList.toggle('xb-cur', +g.dataset.step === S.curStep)); revealCur(); }
  // uzun komut: şerit satır sarar ve kendi içinde kayar; seçili kutu / imlecin adımı görünür alana getirilir (sayfa kaydırılmaz)
  function revealCur() {
    const t = strip.querySelector('.xb-box.xb-on') || strip.querySelector('.xb-step.xb-cur'); if (!t || !S.open) return;
    const sr = strip.getBoundingClientRect(), r = t.getBoundingClientRect(); if (!sr.height) return;
    if (r.top < sr.top + 14) strip.scrollTop -= sr.top + 14 - r.top; else if (r.bottom > sr.bottom - 4) strip.scrollTop += Math.min(r.bottom - sr.bottom + 8, r.top - sr.top - 14);
    if (r.left < sr.left) strip.scrollLeft -= sr.left - r.left + 6; else if (r.right > sr.right) strip.scrollLeft += r.right - sr.right + 6;
  }
  const id0 = id;
  // ---------- KUTULAR (kutu görünümü, eski «Sıra» satırının yerinde): imlecin olduğu adımın / işlevin parçaları sırayla kutu kutu ----------
  // Kutuya yazınca çubuk metni anında değişir (G.XCMD.slotSet / slotAdd / slotDel); kutu etkinken tablodaki tık kutuyu doldurur
  // (hücre → B19 · sürükle / Shift → B19:D19 · başlık → sütun adı · başka sayfa → Sayfa2!B2). Kutu etkin değilken tabloya dokunulmaz.
  const POP_FN = ['TOPLA', 'EĞER', 'DÜŞEYARA', 'ÇAPRAZARA', 'EĞERSAY', 'ETOPLA', 'ORTALAMA', 'YUVARLA', 'EĞERHATA', 'MAK', 'MİN', 'BAĞ_DEĞ_DOLU_SAY'];
  const KT_PICK = { cell: 'hücre (sürükleyin ya da Shift: aralık)', cells: 'hücre — her tık yeni hedef ekler', col: 'sütun başlığı ya da sütundaki bir hücre', cols: 'sütun başlıkları — her tık yeni sütun ekler',
    sheet: 'sayfa (sekmeye geçip bir hücreye tıklayın)', target: 'hücre ya da sütun başlığı', cond: 'sütun ya da hücre (imlecin yerine eklenir)', ref: 'hücre ya da aralık (sürükleyin)', text: 'sütun başlığı' };
  const REF_RE = /^(?:(?:'[^']+'|[\p{L}_][\p{L}\p{N}_.]*)!)?\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?$/iu;
  const kTip = el('div', { class: 'xk-tip', role: 'status' }); document.body.append(kTip);
  // üstteki çubukta (odak çubukta) imleç açık bir işlevin içinde mi: `=TOPLA(` · `=EĞER(A1>5;` (hücre içi düzenleyicide panel açılmaz: orada formül yardımcısı imzayı gösterir)
  function kFxInside() {
    if (document.activeElement !== input || defMode) return false;
    const t = input.value; if (!/^\s*=/.test(t)) return false;
    let K = null; try { K = XC().cmdSlots(t, kCaret()); } catch (e) { K = null; }
    const p = kCaret(); return !!(K && K.mode === 'fx' && K.call && p > K.call.open && (K.call.close < 0 || p <= K.call.close));
  }
  function kCaret() { const p = input.selectionStart; return p == null ? input.value.length : p; }
  function kSlots() { try { return XC().cmdSlots ? XC().cmdSlots(input.value, kCaret(), host.wb(), host.si ? host.si() : undefined) : null; } catch (e) { console.warn('kutular', e); return null; } }
  function kSig(K) {
    if (!K) return '-';
    return [K.mode, K.cmd, K.word, K.step.index, K.choose ? 'c' + (K.choose.list || []).map(c => c.id).join('.') : '', (K.path || []).map(p => p.name + p.open).join('.'), S.kChoose ? 'C' : '',
      K.slots.map(o => o.k + ':' + o.items.length + (o.items.some(x => x.sub) ? 's' : '') + (S.kOpen.has(o.k) ? 'o' : '') + (S.kHole && S.kHole.k === o.k ? 'h' + S.kHole.i : '')).join(','), S.kGrid ? 'g' + S.kGridN + ':' + (host.si ? host.si() : 0) : ''].join('|');
  }
  function renderSteps() {
    if (defMode || !S.M || S.M.mode === 'def') { stepsBox.classList.remove('show'); stepsBox.innerHTML = ''; S.K = null; S.kSig = ''; kPickHint(); return; }
    const K = kSlots(); S.K = K;
    const a = document.activeElement, inK = !!a && stepsBox.contains(a), sig = kSig(K);
    if (inK && sig === S.kSig && a.classList.contains('xk-in') && !S.kFocusTo) { kSoft(K); kPickHint(); return; }
    const keep = inK && a.dataset && a.dataset.k != null ? { k: a.dataset.k, i: +a.dataset.i, hole: a.dataset.hole === '1', ss: a.selectionStart, se: a.selectionEnd, v: a.value } : inK && a.classList.contains('xk-fn') ? { fn: true } : null;
    stepsBox.innerHTML = ''; S.kSig = sig;
    let view = null; try { view = K ? kView(K) : null; } catch (e) { console.warn('kutular', e); view = null; }
    stepsBox.classList.toggle('show', !!view);
    if (view) stepsBox.append(view);
    const f = S.kFocusTo || keep; S.kFocusTo = null;
    if (f) kFocus(f);
    kPickHint();
  }
  // yapı aynıysa (yazarken): odaktaki kutuya dokunulmaz, ötekilerin değeri ve durum renkleri güncellenir
  function kSoft(K) {
    const a = document.activeElement;
    stepsBox.querySelectorAll('input.xk-in').forEach(x => { if (x === a || x.dataset.hole) return; const o = K.slots.find(s => s.k === x.dataset.k), it = o && o.items[+x.dataset.i]; const v = it ? XC().slotShow(o, it.text) : ''; if (x.value !== v) { x.value = v; kSize(x); } });
    stepsBox.querySelectorAll('.xk-slot').forEach(g => { const o = K.slots.find(s => s.k === g.dataset.k); if (!o) return; g.classList.toggle('xk-done', !!o.filled); g.classList.toggle('xk-next', !!K.next && K.next.k === o.k); });
    const rb = stepsBox.querySelector('.xk-run'); if (rb) rb.classList.toggle('xk-ready', !!K.ready);
    const hint = stepsBox.querySelector('.xk-say'); if (hint) kSayFill(hint, K);
  }
  function kSize(x) { x.size = Math.max(5, Math.min(30, (x.value || x.placeholder || '').length + 1)); }
  function kOrder(K) {
    const req = K.slots.filter(o => o.req), opt = K.slots.filter(o => !o.req);
    const shown = req.concat(opt.filter(o => o.k === 'main' || o.filled || o.items.length || S.kOpen.has(o.k) || (S.kHole && S.kHole.k === o.k)));
    return { shown: K.slots.filter(o => shown.includes(o)).sort((a, b) => (b.req ? 1 : 0) - (a.req ? 1 : 0)), adds: opt.filter(o => !shown.includes(o)) };
  }
  function kDl(type) {
    const id = 'xk-dl-' + id0 + '-' + type; let opts = [];
    try {
      const wb = host.wb(), si = S.kHome != null ? S.kHome : (host.si ? host.si() : wb.active);
      if (type === 'col' || type === 'cols' || type === 'cond' || type === 'text') opts = XC().table(wb, si).cols.filter(c => c.header).map(c => String(c.header));
      else if (type === 'sheet') opts = wb.sheets.map(s => s.name);
      else if (type === 'color') opts = ['red', 'green', 'yellow', 'blue', 'orange', 'purple', 'pink', 'gray', 'kırmızı', 'yeşil', 'sarı', 'mavi', 'turuncu', 'mor', 'pembe', 'gri'];
      else if (type === 'fn') opts = Object.values(XF().FN).map(f => f.tr).sort((a, b) => a.localeCompare(b, 'tr'));
    } catch (e) { opts = []; }
    if (!opts.length) return null;
    return el('datalist', { id }, ...opts.map(v => el('option', { value: v })));
  }
  function kView(K) {
    const box = el('div', { class: 'xk', role: 'group', 'aria-label': 'Kutular' });
    const dls = new Map(); const dl = type => { if (!dls.has(type)) dls.set(type, kDl(type)); return dls.get(type) ? 'xk-dl-' + id0 + '-' + type : null; };
    const runB = el('button', { type: 'button', class: 'xb-btn xb-sm xk-run' + (K.ready ? ' xk-ready' : ''), text: '▶ Çalıştır', title: 'Çalıştır (son kutuda Enter ile aynı)', onclick: () => kRun() });
    const head = el('div', { class: 'xk-head' });
    box.append(head);
    const cmdChoose = (K.mode === 'cmd' && K.choose) || (S.kChoose && !(K.mode === 'fx' && K.fn));
    const fnChoose = !cmdChoose && K.mode === 'fx' && (K.choose || S.kChoose);
    if (!S.kChoose && K.choose && (K.choose.fx ? !K.choose.at : K.choose.word && !K.choose.list.length)) return null;   // tanınmayan sözcük / düz formül: kutu yok
    if (cmdChoose) {
      const list = (K.choose && K.choose.list && K.choose.list.length ? K.choose.list : XC().SLOT_CMDS.map(c => ({ id: c[0], word: c[1], say: c[2] }))).filter(c => c.id !== 'fx' || K.step.n === 1);
      head.append(el('b', { class: 'xk-q', text: 'Ne yapılsın?' }), el('small', { class: 'xk-title', text: 'birini seçin; sıradaki kutular açılır' }), S.kChoose ? el('button', { type: 'button', class: 'xb-ib', text: '×', title: 'Vazgeç', onclick: () => { S.kChoose = false; S.kSig = ''; renderSteps(); } }) : null);
      box.append(el('div', { class: 'xk-chs' }, ...list.map(c => el('button', { type: 'button', class: 'xk-ch', 'data-cmd': c.id, title: c.say, onclick: () => kPickCmd(K, c) }, el('b', { text: c.id === 'fx' ? '= formül' : c.word }), el('small', { text: c.say })))));
      return box;
    }
    if (fnChoose) {
      const x = el('input', { class: 'xk-fn', type: 'text', placeholder: 'işlev adı: TOPLA, DÜŞEYARA…', spellcheck: 'false', autocomplete: 'off', list: dl('fn'), 'aria-label': 'İşlev adı' });
      x.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); kPickFn(K, x.value); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); S.kChoose = false; kLeave(); } });
      x.addEventListener('input', e => { if (!e.inputType || e.inputType === 'insertReplacementText') { if (XF().lookupFn(x.value.trim())) kPickFn(K, x.value); } });
      head.append(el('b', { class: 'xk-q', text: 'Hangi işlev?' }), el('small', { class: 'xk-title', text: 'yazın ya da seçin; bağımsız değişkenleri kutu kutu açılır' }), S.kChoose ? el('button', { type: 'button', class: 'xb-ib', text: '×', title: 'Vazgeç', onclick: () => { S.kChoose = false; S.kSig = ''; renderSteps(); } }) : null);
      box.append(el('div', { class: 'xk-chs' }, x, ...POP_FN.map(n => el('button', { type: 'button', class: 'xk-ch xk-chf', 'data-fn': n, onclick: () => kPickFn(K, n) }, el('b', { text: n })))),
        el('div', { class: 'xk-say' }, el('span', { text: 'Formül ' }), el('code', { text: input.value.trim() || '=' }), K.ready ? el('span', { text: ' — hazırsa ' }) : null), K.ready ? el('div', { class: 'xk-foot' }, runB) : null);
      dls.forEach(d => { if (d) box.append(d); });
      return box;
    }
    // başlık: komut / işlev seçici + açıklama (+ formülde iç içe yol: TOPLA › EĞER)
    const chip = el('button', { type: 'button', class: 'xk-cmd', title: K.mode === 'fx' ? 'İşlevi değiştir' : 'Komutu değiştir', onclick: () => { S.kChoose = true; S.kSig = ''; renderSteps(); } }, el('b', { text: K.mode === 'fx' ? (K.fn ? K.fn.tr : K.word) : (K.word || K.cmd) }), ' ▾');
    head.append(chip);
    if (K.mode === 'fx' && K.path.length > 1) head.append(el('span', { class: 'xk-path' }, ...K.path.slice(0, -1).map(p => el('button', { type: 'button', class: 'xk-up', title: p.name + ' işlevinin kutularına dön', text: '↰ ' + p.name, onclick: () => kGo(p.open + 1) }))));
    head.append(el('small', { class: 'xk-title', text: (K.step.n > 1 ? (K.step.index + 1) + '. adım · ' : '') + (K.mode === 'fx' ? (K.fn && K.fn.desc ? K.fn.desc : '') : K.title) }), el('span', { class: 'xb-grow' }), runB);
    const row = el('div', { class: 'xk-row' });
    const { shown, adds } = kOrder(K);
    if (!K.slots.length) row.append(el('span', { class: 'xk-none', text: K.mode === 'fx' ? 'Bu işlevin bağımsız değişkeni yok' : 'Bu komutun kutusu yok' }));
    shown.forEach(o => row.append(kSlotEl(K, o, dl)));
    if (adds.length) row.append(el('span', { class: 'xk-adds' }, ...adds.map(o => el('button', { type: 'button', class: 'xk-add', 'data-k': o.k, title: o.lab + (o.say ? ': ' + o.say : '') + ' (isteğe bağlı)', text: '+ ' + (o.kw || o.lab),
      onclick: () => { if (o.type === 'flag') { kApply(XC().slotSet(input.value, o, 0, true)); return; } S.kOpen.add(o.k); S.kFocusTo = { k: o.k, i: 0 }; S.kSig = ''; renderSteps(); } }))));
    box.append(row);
    if (S.kGrid && !host.pickAt) box.append(kGridEl());
    const say = el('div', { class: 'xk-say' }); kSayFill(say, K); box.append(say);
    dls.forEach(d => { if (d) box.append(d); });
    return box;
  }
  function kSayFill(say, K) {
    say.innerHTML = '';
    const a = S.kAct && K.slots.find(o => o.k === S.kAct.k), o = a || K.next;
    if (o) say.append(...[el('b', { text: (o === a ? '' : 'Sıradaki: ') + (o.kw ? o.kw + ' ' : '') + o.lab + ': ' }), o.say || '', o.ex ? el('span', { class: 'xk-ex' }, ' · ör. ', el('code', { text: o.ex })) : null, KT_PICK[o.type] ? el('span', { class: 'xk-ex' }, ' · tablodan: ' + KT_PICK[o.type]) : null].filter(x => x != null && x !== ''));
    else if (K.ready) say.append(el('b', { class: 'xk-ok', text: 'Hazır ✓ ' }), 'Enter ya da ▶ Çalıştır');
  }
  function kSlotEl(K, o, dl) {
    const next = !!K.next && K.next.k === o.k;
    const g = el('div', { class: 'xk-slot' + (o.req ? ' xk-req' : ' xk-opt') + (o.filled ? ' xk-done' : '') + (next ? ' xk-next' : ''), 'data-k': o.k, title: (o.say || o.lab) + (o.req ? '' : ' (isteğe bağlı)') });
    g.append(el('span', { class: 'xk-lab' }, el('span', { class: 'xk-arrow', text: '→' }), o.kw ? el('b', { text: o.kw }) : null, el('span', { text: (o.kw ? ' ' : '') + o.lab + (o.many ? ' (sınırsız)' : '') })));
    if (o.type === 'flag') { g.append(el('button', { type: 'button', class: 'xk-flag', text: '✓ ' + o.kwIns + '  ×', title: 'Kaldır', onclick: () => kApply(XC().slotDel(input.value, o, 0)) })); return g; }
    const list = el('span', { class: 'xk-items' });
    const hole = S.kHole && S.kHole.k === o.k && o.items.length ? Math.min(S.kHole.i, o.items.length) : -1;
    const n = Math.max(1, o.items.length);
    for (let i = 0; i < n; i++) { if (i === hole) list.append(kInput(K, o, i, dl, true)); list.append(kInput(K, o, i, dl)); }
    if (hole === o.items.length) list.append(kInput(K, o, hole, dl, true));
    if (o.many) list.append(el('button', { type: 'button', class: 'xk-plus', title: 'Yeni kutu (sınırsız)', 'aria-label': 'Yeni kutu', text: '＋', onclick: () => { if (!o.items.length) { kFocus({ k: o.k, i: 0 }); return; } S.kHole = { k: o.k, i: o.items.length }; S.kFocusTo = { k: o.k, i: o.items.length, hole: true }; S.kSig = ''; renderSteps(); } }));
    // modern liste görünümü yalnız tablo satırlarını gösterir: tablo dışı hücre (B19) için küçük ızgara seçici
    if (!host.pickAt && ['cell', 'cells', 'ref', 'target'].includes(o.type)) list.append(el('button', { type: 'button', class: 'xk-gridbtn' + (S.kGrid ? ' on' : ''), 'data-k': o.k, title: 'Tablo dışı hücreden seç (tablonun altındaki satırlar)', 'aria-label': 'Tablo dışı hücre seç', text: '▦',
      onclick: () => { const a = document.activeElement; const f = a && a.classList.contains('xk-in') && a.dataset.k === o.k ? { k: o.k, i: +a.dataset.i, hole: a.dataset.hole === '1' } : { k: o.k, i: 0 }; S.kGrid = !S.kGrid; S.kFocusTo = f; S.kSig = ''; renderSteps(); } }));
    g.append(list);
    return g;
  }
  function kInput(K, o, i, dl, hole) {
    const it = hole ? null : o.items[i];
    const x = el('input', { class: 'xk-in xk-t-' + o.type + (hole ? ' xk-hole' : ''), type: 'text', 'data-k': o.k, 'data-i': String(i), 'data-hole': hole ? '1' : null, spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'next',
      list: ['col', 'cols', 'sheet', 'color', 'text'].includes(o.type) ? dl(o.type) : null, inputmode: o.type === 'num' ? 'decimal' : null,
      placeholder: o.ex || (o.fx ? (o.argT === 'range' ? 'A1:A10' : o.opts ? o.opts.map(p => p[0]).join(' / ') : '') : '') || o.lab, 'aria-label': (o.kw ? o.kw + ' ' : '') + o.lab + (o.many ? ' ' + (i + 1) : '') });
    x.value = it ? XC().slotShow(o, it.text) : ''; kSize(x);
    x.addEventListener('focus', () => { S.kAct = { k: o.k, i, hole: !!hole }; if (S.kHome == null) S.kHome = host.si ? host.si() : 0; stepsBox.querySelectorAll('.xk-slot').forEach(g => g.classList.toggle('xk-act', g.dataset.k === o.k)); const sy = stepsBox.querySelector('.xk-say'); if (sy && S.K) kSayFill(sy, S.K); kPickHint(); });
    x.addEventListener('input', () => { kSize(x); kEdit(x.dataset.k, +x.dataset.i, x.value, x.dataset.hole === '1'); });
    x.addEventListener('keydown', e => kKey(e, x));
    x.addEventListener('blur', () => setTimeout(kBlurCheck, 0));
    const w = el('span', { class: 'xk-cell' + (it && it.sub ? ' xk-hassub' : '') }, x);
    if (it && it.sub) w.append(el('button', { type: 'button', class: 'xk-sub', text: '↳ aç', title: it.sub.name + ' işlevinin kutularını aç', onclick: () => kGo(it.sub.open + 1) }));
    if (it && ((o.many && o.items.length > 1) || !o.req)) w.append(el('button', { type: 'button', class: 'xk-del', tabindex: '-1', text: '×', title: 'Sil', 'aria-label': 'Sil', onclick: () => { S.kFocusTo = { k: o.k, i: Math.max(0, i - 1) }; kApply(XC().slotDel(input.value, o, i)); } }));
    return w;
  }
  function kEdit(k, i, v, hole) {
    const K = S.K, o = K && K.slots.find(s => s.k === k); if (!o) return;
    const t = input.value, has = !hole && !!o.items[i];
    let val = XC().slotText(o, v), r;
    // çok değerli kutuya virgül (formülde ;) yazıldı: her parça ayrı öğe olur, odak son parçanın kutusuna geçer
    const parts = o.many ? String(v).split(o.fx ? /[;]/ : /,/) : [v];
    if (parts.length > 1) {
      if (!o.fx) val = parts.filter((q, j) => j < parts.length - 1 || q.trim()).map(q => XC().slotText(o, q.trim())).join(o.sep);   // sondaki boş parça (yazılan virgül) yalnız kutuda kalır
      if (parts[parts.length - 1].trim()) S.kFocusTo = { k, i: i + parts.length - 1 };
    }
    if (!v.trim() && !o.fx) {
      if (!has) return;
      r = XC().slotDel(t, o, i);
      // boşalan kutu açık kalır (yazmaya devam edilir): tek öğe → aynı yerde; çok öğeden biri → sona boş kutu
      // boşalan kutu yerinde açık kalır (yazmaya devam edilir); başka yere geçilince boş öğe silinmiş olur
      if (o.items.length <= 1) { S.kOpen.add(k); S.kFocusTo = { k, i: 0 }; } else { S.kHole = { k, i }; S.kFocusTo = { k, i, hole: true }; }
    } else if (has) r = XC().slotSet(t, o, i, val);
    else {
      // boş kutu (＋ ya da boşaltılan ortadaki öğe): yeni öğe kutunun KENDİ yerine yazılır
      r = o.items.length ? XC().slotAdd(t, o, val, i) : XC().slotSet(t, o, 0, val);
      if (v.trim()) { S.kHole = null; S.kOpen.delete(k); if (!S.kFocusTo) S.kFocusTo = { k, i: o.items.length ? i : 0 }; }
    }
    kApply(r);
  }
  function kApply(r, f) {
    if (f) S.kFocusTo = f;
    if (!r || r.text === input.value) { if (S.kFocusTo) { S.kSig = ''; renderSteps(); } return; }
    S.kUndo.push(input.value); if (S.kUndo.length > 200) S.kUndo.shift(); S.kRedo = [];
    setText(r.text, r.caret);
    refresh();
  }
  function kFocus(f) {
    let x = null;
    if (f.fn) x = stepsBox.querySelector('.xk-fn');
    else if (f.first) { const nx = S.K && S.K.next; x = (nx && stepsBox.querySelector(`.xk-in[data-k="${nx.k}"]`)) || stepsBox.querySelector('.xk-in') || stepsBox.querySelector('.xk-fn') || stepsBox.querySelector('.xk-ch'); }
    else { const all = [...stepsBox.querySelectorAll(`.xk-in[data-k="${f.k}"]`)]; x = all.find(q => +q.dataset.i === f.i && !!q.dataset.hole === !!f.hole) || all.find(q => +q.dataset.i === f.i) || all[Math.min(all.length - 1, Math.max(0, f.i))] || null; }
    if (!x) return;
    try { x.focus({ preventScroll: true }); } catch (e) { }
    if (x.tagName === 'INPUT') { try { if (f.v != null && f.v === x.value && f.ss != null) x.setSelectionRange(f.ss, f.se); else { const L = x.value.length; x.setSelectionRange(L, L); } } catch (e) { } }
  }
  function kBlurCheck() {
    const a = document.activeElement;
    if ((a && stepsBox.contains(a) && (a.classList.contains('xk-in') || a.classList.contains('xk-fn'))) || S.kDrag) return;
    S.kAct = null; kPickHint();
    stepsBox.querySelectorAll('.xk-slot.xk-act').forEach(g => g.classList.remove('xk-act'));
    // açılıp boş bırakılan isteğe bağlı kutular / boş ＋ kutusu kapanır
    if ((S.kOpen.size || S.kHole || S.kGrid) && S.open) { S.kOpen.clear(); S.kHole = null; S.kGrid = false; S.kSig = ''; if (!(a && stepsBox.contains(a))) renderSteps(); }
  }
  function kLeave() { S.kAct = null; kPickHint(); try { input.focus({ preventScroll: true }); } catch (e) { } }
  function kKey(e, x) {
    const k = x.dataset.k, i = +x.dataset.i, K = S.K, o = K && K.slots.find(s => s.k === k);
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); kNext(k); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); kLeave(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key)) {
      const redo = /y/i.test(e.key) || e.shiftKey, from = redo ? S.kRedo : S.kUndo, to = redo ? S.kUndo : S.kRedo;
      if (!from.length) return;
      e.preventDefault(); e.stopPropagation();
      to.push(input.value); const t = from.pop(); S.kFocusTo = { k, i }; S.kSig = ''; setText(t, t.length); refresh(); return;
    }
    if (e.key === 'Backspace' && !x.value && x.dataset.hole && o && o.items.length) { e.preventDefault(); S.kHole = null; S.kFocusTo = { k, i: Math.max(0, Math.min(i, o.items.length) - 1) }; S.kSig = ''; renderSteps(); }
  }
  // Enter: sıradaki boş zorunlu kutu; hepsi doluysa çalıştır
  function kNext(k) {
    const K = S.K; if (!K) return;
    const { shown } = kOrder(K), at = shown.findIndex(o => o.k === k);
    const empty = shown.filter(o => o.req && !o.filled);
    const nx = empty.find(o => shown.indexOf(o) > at) || empty.find(o => o.k !== k);
    if (nx) { kFocus({ k: nx.k, i: 0 }); return; }
    if (empty.length) { kFlash('Bu kutu zorunlu: ' + empty[0].lab); return; }
    kRun();
  }
  function kFlash(msg) { const sy = stepsBox.querySelector('.xk-say'); if (!sy) return; sy.innerHTML = ''; sy.append(el('b', { class: 'xk-warn', text: '⚠ ' + msg })); setTimeout(() => { if (S.K && sy.isConnected) kSayFill(sy, S.K); }, 2200); }
  function kOpenParens(t) { let q = null, d = 0; for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === q) q = null; continue; } if (ch === '"' || ch === "'") q = ch; else if (ch === '(') d++; else if (ch === ')') d--; } return d; }
  function kHomeBack() {
    try { const wb = host.wb(); if (S.kHome != null && host.si && host.si() !== S.kHome && host.activate && wb.sheets[S.kHome]) host.activate(wb.sheets[S.kHome].name); } catch (e) { }
  }
  function kRun() {
    const t = input.value;
    if (S.K && S.K.mode === 'fx') { const d = kOpenParens(t); if (d > 0) { setText(t.replace(/\s+$/, '') + ')'.repeat(d)); refresh(); } }
    kHomeBack(); S.kAct = null; S.kHome = null; kPickHint();
    doRun();
  }
  function kGo(p) { try { input.setSelectionRange(p, p); } catch (e) { } S.kChoose = false; S.kFocusTo = { first: true }; S.kSig = ''; renderSteps(); scheduleMarks(); }
  function kPickCmd(K, c) {
    S.kChoose = false;
    const t = input.value;
    if (c.id === 'fx') { kApply({ text: '=', caret: 1 }, { fn: true }); return; }
    let r;
    if (K.mode === 'cmd' && K.choose) { const a = K.choose.s, b = K.choose.e, pre = a > 0 && !/\s/.test(t[a - 1]) ? ' ' : ''; r = { text: t.slice(0, a) + pre + c.word + ' ' + t.slice(b).replace(/^\s+/, ''), caret: a + pre.length + c.word.length + 1 }; }
    else if (K.mode === 'cmd' && K.cmdSpan) r = { text: t.slice(0, K.cmdSpan.s) + c.word + t.slice(K.cmdSpan.e), caret: K.cmdSpan.s + c.word.length + 1 };
    else r = { text: c.word + ' ', caret: c.word.length + 1 };
    S.kSig = ''; kApply(r, { first: true });
  }
  function kPickFn(K, name) {
    const en = XF().lookupFn(String(name || '').trim()); if (!en) { kFlash('Bilinmeyen işlev: ' + name); return; }
    const tr = XF().FN[en].tr, t = input.value;
    let r;
    if (S.kChoose && K.mode === 'fx' && K.fn && K.cmdSpan) r = { text: t.slice(0, K.cmdSpan.s) + tr + t.slice(K.cmdSpan.e), caret: K.cmdSpan.s + tr.length + 1 };
    else if (!t.trim()) r = { text: '=' + tr + '(', caret: tr.length + 2 };
    else { const p = kCaret(); r = { text: t.slice(0, p) + tr + '(' + t.slice(p), caret: p + tr.length + 1 }; }
    S.kChoose = false; S.kSig = ''; kApply(r, { first: true });
  }
  // ---- tablodan tıklayarak doldurma ----
  function kPickOn() { const a = document.activeElement; return S.open && !!S.kAct && !!a && stepsBox.contains(a) && a.classList.contains('xk-in'); }
  function kActSlot() { return S.K && S.kAct ? S.K.slots.find(o => o.k === S.kAct.k) || null : null; }
  // kutu odaktayken alan küçülür (yalnız başlık + kutular + hata satırı): tablonun daha çoğu tıklanabilir kalır
  function kCompact(on) { on = !!on && S.open; if (root.classList.contains('xk-only') === on) return; root.classList.toggle('xk-only', on); requestAnimationFrame(place); }
  function kPickHint() {
    const on = kPickOn(), o = on ? kActSlot() : null, tx = o && KT_PICK[o.type];
    kCompact(on || !!S.kDrag || (S.fxAuto && !!S.K && S.K.mode === 'fx'));
    root.classList.toggle('xk-dragging', !!(S.kDrag && S.kDrag.moved && !S.kDrag.a.grid));
    document.body.classList.toggle('xk-picking', !!tx);
    kTip.classList.toggle('show', !!tx);
    if (!tx) return;
    kTip.textContent = '▦ Tablodan tıklayın: ' + tx + ' · Esc: bitir';
    const t = document.querySelector('#gridWrap') || document.querySelector('.m-t') || null, r = t ? t.getBoundingClientRect() : null;
    // tablonun sağ üst köşesi (sütun adlarının başını örtmez)
    const w = kTip.offsetWidth || 320, right = r ? Math.min(r.right, G.innerWidth) : G.innerWidth;
    kTip.style.left = Math.max(8, right - w - 10) + 'px'; kTip.style.top = Math.max(4, r ? r.top + 4 : 4) + 'px';
  }
  function kHit(e) {
    const t = e && e.target; if (!t || !t.closest) return null;
    const gt = t.closest('.xk-grid td[data-r][data-c]'); if (gt && root.contains(gt)) return { t: 'cell', r: +gt.dataset.r, c: +gt.dataset.c, grid: true };
    if (root.contains(t) || t === input || t.closest('.dlg-back, .xp-cb-back, .xk-tip')) return null;
    if (host.pickAt) { try { return host.pickAt(e) || null; } catch (er) { return null; } }
    const td = t.closest('td[data-r][data-c]'); if (td) return { t: 'cell', r: +td.dataset.r, c: +td.dataset.c };
    const th = t.closest('th[data-col]'); if (th) return { t: 'col', c: +th.dataset.col };
    return null;
  }
  // tablo dışı hücre seçicisi (modern): tablonun son satırının altından başlayan küçük ızgara; tık = hücre, sürükle = aralık
  function kGridEl() {
    const wb = host.wb(), si = host.si ? host.si() : wb.active; let T = null; try { T = XC().table(wb, si); } catch (e) { T = null; }
    const dm = wb.dims(si), r0 = T && T.dataLast >= 0 ? T.dataLast + 1 : Math.max(0, dm.rows), C = Math.min(26, Math.max(dm.cols, T ? T.c1 + 1 : 0, 3) + 2);
    const a = document.activeElement, cur = a && a.classList.contains('xk-in') ? a.value.trim() : '';
    const m = /^(?:.+!)?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i.exec(cur); let g = null;
    if (m) { const p = XF().parseAddr((m[1] + m[2]).toUpperCase()), q = m[3] ? XF().parseAddr((m[3] + m[4]).toUpperCase()) : p; if (p && q) g = { r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) }; }
    const head = el('tr', null, el('th', { class: 'xk-gc' }), ...Array.from({ length: C }, (_, c) => el('th', { text: XF().colName(c) })));
    const tb = el('tbody');
    for (let r = r0; r < r0 + S.kGridN; r++) tb.append(el('tr', null, el('th', { class: 'xk-gr', text: String(r + 1) }), ...Array.from({ length: C }, (_, c) => el('td', { 'data-r': String(r), 'data-c': String(c), class: g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2 ? 'on' : null, text: String(wb.display(si, r, c) || '') }))));
    return el('div', { class: 'xk-grid', role: 'grid', 'aria-label': 'Tablo dışı hücreler' },
      el('div', { class: 'xk-gt' }, el('b', { text: 'Tablo dışı hücreler' }), el('small', { text: ' · ' + (wb.sheets[si] ? wb.sheets[si].name : '') + ' · ' + (r0 + 1) + '. satırdan · tıklayın, aralık için sürükleyin' }), el('span', { class: 'xb-grow' }),
        el('button', { type: 'button', class: 'xk-gmore', text: '↓ 10 satır', onclick: () => { S.kGridN += 10; const x = document.activeElement; S.kFocusTo = x && x.classList.contains('xk-in') ? { k: x.dataset.k, i: +x.dataset.i, hole: x.dataset.hole === '1' } : null; S.kSig = ''; renderSteps(); } }),
        el('button', { type: 'button', class: 'xb-ib', text: '×', title: 'Kapat', onclick: () => { S.kGrid = false; const x = document.activeElement; S.kFocusTo = x && x.classList.contains('xk-in') ? { k: x.dataset.k, i: +x.dataset.i, hole: x.dataset.hole === '1' } : null; S.kSig = ''; renderSteps(); } })),
      el('div', { class: 'xk-gbox' }, el('table', { class: 'xk-grid-t' }, el('thead', null, head), tb)));
  }
  function kGridPaint(r1, c1, r2, c2) { stepsBox.querySelectorAll('.xk-grid td[data-r]').forEach(td => { const r = +td.dataset.r, c = +td.dataset.c; td.classList.toggle('on', r >= r1 && r <= r2 && c >= c1 && c <= c2); }); }
  function kHitAt(x, y) { const t = document.elementFromPoint(x, y); return t ? kHit({ target: t, clientX: x, clientY: y }) : null; }
  function kRefOf(a, b) { const r1 = Math.min(a.r, b.r), c1 = Math.min(a.c, b.c), r2 = Math.max(a.r, b.r), c2 = Math.max(a.c, b.c); return r1 === r2 && c1 === c2 ? XF().addr(r1, c1) : XF().addr(r1, c1) + ':' + XF().addr(r2, c2); }
  const onPickDown = e => {
    if (!kPickOn() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const h = kHit(e); if (!h) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    const o = kActSlot(), x = document.activeElement; if (!o) return;
    const d = S.kDrag = { a: h, b: h, si: host.si ? host.si() : 0, shift: e.shiftKey, x, v0: x.value, o };
    const rng = ['cell', 'cells', 'ref', 'target', 'cond'].includes(o.type) && h.t === 'cell';
    const mv = ev => {
      if (!rng || S.kDrag !== d) return; const h2 = kHitAt(ev.clientX, ev.clientY); if (!h2 || h2.t !== 'cell' || (h2.r === d.b.r && h2.c === d.b.c)) return;
      d.b = h2; if (!d.moved) { d.moved = true; if (!d.a.grid) root.classList.add('xk-dragging'); } if (ev.cancelable) ev.preventDefault();
      if (d.a.grid) kGridPaint(Math.min(d.a.r, h2.r), Math.min(d.a.c, h2.c), Math.max(d.a.r, h2.r), Math.max(d.a.c, h2.c));
      if (host.marks) { try { host.marks('xbk', [{ si: d.si, r1: Math.min(d.a.r, h2.r), c1: Math.min(d.a.c, h2.c), r2: Math.max(d.a.r, h2.r), c2: Math.max(d.a.c, h2.c), color: '#2563eb', width: 2.5, fill: '26', label: kRefOf(d.a, h2) }]); } catch (er) { } }
    };
    const up = ev => {
      G.removeEventListener('pointermove', mv, true); G.removeEventListener('pointerup', up, true); G.removeEventListener('pointercancel', up, true);
      if (host.marks) { try { host.marks('xbk', null); } catch (er) { } }
      root.classList.remove('xk-dragging'); setTimeout(() => { if (S.kDrag === d) S.kDrag = null; }, 0);
      if (ev.type !== 'pointercancel') kCommitPick(d);
    };
    G.addEventListener('pointermove', mv, true); G.addEventListener('pointerup', up, true); G.addEventListener('pointercancel', up, true);
  };
  // kutu etkinken tablonun kendi fare / dokunma işleyicileri çalışmaz (seçim, düzenleme, sütun menüsü); öteki öğelerde (sayfa sekmesi) odak kutuda kalır
  const onPickBlock = e => {
    if (!kPickOn() && !S.kDrag) return;
    const t = e.target; if (!t || root.contains(t) || t === input) return;
    const p = e.touches && e.touches[0] ? { target: t, clientX: e.touches[0].clientX, clientY: e.touches[0].clientY } : e.changedTouches && e.changedTouches[0] ? { target: t, clientX: e.changedTouches[0].clientX, clientY: e.changedTouches[0].clientY } : e;
    if (kHit(p)) { if (e.cancelable) e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); return; }
    if (e.type === 'mousedown' && t.closest && !t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) e.preventDefault();
  };
  function kCommitPick(d) {
    const o = d.o, x = d.x, wb = host.wb(), si = d.si, home = S.kHome == null ? si : S.kHome;
    const shPre = si !== home && wb.sheets[si] ? XF().quoteSheet(wb.sheets[si].name) + '!' : '';
    let T = null; try { T = XC().table(wb, si); } catch (e) { T = null; }
    const colName = c => { const q = T && T.cols.find(y => y.index === c); return q && q.header ? String(q.header) : XF().colName(c); };
    const colRange = c => { const L = XF().colName(c); return T && T.dataLast >= T.start ? L + (T.start + 1) + ':' + L + (T.dataLast + 1) : L + ':' + L; };
    let a = d.a; const b = d.b;
    if (d.shift && a.t === 'cell') { const m = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(String(d.v0 || '').trim()); const p = m ? XF().parseAddr((m[1] + m[2]).toUpperCase()) : null; if (p) a = { t: 'cell', r: p.r, c: p.c }; }
    const ref = a.t === 'cell' ? shPre + kRefOf(a, b) : null;
    let v = null, mode = 'set';
    switch (o.type) {
      case 'cell': case 'cells': v = ref; break;
      case 'col': case 'cols': v = colName(a.c); break;
      case 'sheet': v = wb.sheets[si] ? wb.sheets[si].name : null; if (v && /[\s,!]/.test(v)) v = '"' + v + '"'; break;
      case 'target': v = a.t === 'col' ? XC().slotText({ type: 'col' }, colName(a.c)) : ref; break;
      case 'cond': v = a.t === 'col' ? XC().slotText({ type: 'col' }, colName(a.c)) : ref; mode = 'ins'; break;
      case 'text': v = colName(a.c); break;
      case 'ref': v = a.t === 'col' ? shPre + colRange(a.c) : ref; mode = 'auto'; break;
    }
    if (v == null) { kFlash(o.type === 'cell' || o.type === 'cells' ? 'Bu kutu için bir hücreye tıklayın' : 'Bu kutuya tablodan seçilmez; yazın'); return; }
    const cur = x && x.isConnected ? x.value : '', i = S.kAct ? S.kAct.i : 0, hole = !!(S.kAct && S.kAct.hole);
    const ins = mode === 'ins' || (mode === 'auto' && cur.trim() && !REF_RE.test(cur.trim()));
    if (ins) {
      const s = x.selectionStart == null ? cur.length : x.selectionStart, e2 = x.selectionEnd == null ? s : x.selectionEnd;
      const pre = s > 0 && !/[\s(=<>+\-*/&;,:]$/.test(cur.slice(0, s)) ? ' ' : '';
      const nv = cur.slice(0, s) + pre + v + cur.slice(e2);
      S.kFocusTo = { k: o.k, i, v: nv, ss: s + pre.length + v.length, se: s + pre.length + v.length };
      kEdit(o.k, i, nv, hole); return;
    }
    // çok değerli kutu (sütunlar / hedef hücreler / TOPLA'nın sayıları): dolu kutudayken her tık yeni öğe ekler
    if (o.many && cur.trim()) { S.kHole = null; S.kOpen.delete(o.k); S.kSig = ''; kApply(XC().slotAdd(input.value, o, XC().slotText(o, v)), { k: o.k, i: o.items.length }); return; }
    S.kFocusTo = { k: o.k, i }; S.kSig = '';
    if (cur === v) { renderSteps(); return; }
    kEdit(o.k, i, v, hole);
  }
  G.addEventListener('pointerdown', onPickDown, true);
  ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu'].forEach(t => G.addEventListener(t, onPickBlock, true));
  G.addEventListener('touchstart', onPickBlock, { capture: true, passive: false });
  G.addEventListener('touchend', onPickBlock, { capture: true, passive: false });
  function kOff() {
    G.removeEventListener('pointerdown', onPickDown, true);
    ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu'].forEach(t => G.removeEventListener(t, onPickBlock, true));
    G.removeEventListener('touchstart', onPickBlock, { capture: true }); G.removeEventListener('touchend', onPickBlock, { capture: true });
    kTip.remove(); document.body.classList.remove('xk-picking');
  }
  function kReset() { S.kAct = null; S.kHome = null; S.kOpen.clear(); S.kHole = null; S.kGrid = false; S.fxAuto = false; S.kChoose = false; S.kFocusTo = null; S.kSig = ''; kPickHint(); }
  function renderErr() {
    errLine.innerHTML = '';
    const M = S.M; let msgs = [];
    // düzeltme motorunun (duzelt.js) doğrulanmış önerisi varsa ileti + Düzelt yerine öneri kartı
    const xf = M.mode === 'command' && !defMode && input._xf && input._xf.has() ? input._xf : null;
    if (xf) { errLine.classList.add('show'); errLine.append(xf.box); return; }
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
    edBox.dataset.kind = b.kind;
    edBox.append(
      el('div', { class: 'xb-ed-h' }, el('span', { class: 'xb-k xb-c-' + K[1], text: K[0] }), el('code', { class: 'xb-ed-code', text: b.text }), el('span', { class: 'xb-grow' }),
        el('button', { type: 'button', class: 'xb-btn xb-sm', text: 'Sil', onclick: () => { if (S.sel) doRemove(S.sel.s, S.sel.b); } }),
        el('button', { type: 'button', class: 'xb-btn xb-sm xb-primary', text: 'Tamam', onclick: () => { S.sel = null; renderEd(); markSel(); input.focus(); } })),
      ...(b.err ? [el('div', { class: 'xb-ed-err', text: '⚠ ' + b.err })] : []),
      node);
    edBox.querySelectorAll('input:not([type=search]), select').forEach(x => x.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); S.sel = null; renderEd(); markSel(); input.focus(); } }));
  }
  function editorFor(b, i, j) {
    const ctx = S.ctx, tr = S.M.tr, sctx = srcCtx(i);   // sctx: kaynak tablo (from Sayfa2 varsa o sayfa), ctx: etkin sayfa (hedef)
    const commit = t => commitBox(i, j, t);
    const ref = { i, j };
    const w = k => tr && TRW[k] ? TRW[k] : k;
    const L = b.kind === 'formula' || b.kind === 'fto' || b.kind === 'frows' || b.kind === 'raw' ? null : localStep(b.text);
    const word = b.implied ? '' : (b.word || firstWord(b.text));
    const wj = (w, rest) => w ? (rest ? w + ' ' + rest : w) : rest;
    if (b.fix) return edFix(b, commit);
    switch (b.kind) {
      case 'fn': return edFn(b, ctx, commit);
      case 'rows': return edRows((L && L.rows) || [], items => commit(`${word} ${rowsText(items, tr)}`), tr, sctx);
      case 'frows': return edRows(parseRowsSpec(b.text.slice(word.length).trim()), items => commit(`${word} ${rowsText(items, false)}`), false, ctx);
      case 'if': return edCond(b.text.slice(word.length).trim(), sctx, c => commit(wj(word, c)), tr);
      case 'color': return edColor(L, word, commit, tr);
      case 'to': return edTarget(b, L, ctx, commit, tr);
      case 'name': return edName(b, word, commit);
      case 'unique': return edCols(L, 'unique', word, sctx, commit);
      case 'sort': return edSort(L, word, sctx, commit, tr);
      case 'top': case 'bottom': return edTop(L, b.kind, word, sctx, commit);
      case 'graph': return edGraph(b, i, ref, sctx, tr);
      case 'pic': return edPic(b, i, ref, tr);
      case 'from': return edSheet(L && L.from ? L.from.sheet : '', ctx, n => { if (n) commit(`${word || 'from'} ${sheetRef(n)}`); }, { exclude: ctx.active, existing: true, tip: cardInfo('from').desc });
      case 'lookup': return edLookup(b, L, ctx, commit);
      case 'gaxis': return el('div', null, el('p', { class: 'xb-muted', text: 'Bu parça aynı adımdaki grafiğe aittir. «Grafik» kutusuna tıklayıp oradan düzenleyin (ilk değişiklikte kutunun içine toplanır) ya da metni burada düzeltin.' }), edRaw(b.text, commit, 'Grafik parçası'));
      case 'apply': return edApply(L, word, ctx, commit);
      case 'link': return el('p', { class: 'xb-muted', text: cardInfo('link').desc + ' Ayarı yok.' });
      case 'choose': if (b.pick || (L && L.pick)) return edPick(L, word, commit, tr, sctx); if (b.bare || (L && L.pickAsk)) return el('p', { class: 'xb-muted', text: 'Yalın choose: ÖN İZLEME bölümündeki listeden satırları işaretleyin; seçim metne «choose 1,3» olarak yazılır.' }); if (b.filterOnly || (L && L.chooseIf)) return el('p', { class: 'xb-muted', text: 'choose if = süzgeç (arama kutusu açılmaz); koşulu yanındaki «if» kutusundan düzenleyin.' }); return edCols(L, b.kind, word, sctx, commit);
      case 'list': if (L && L.src && L.src.some(x => x.kind === 'expr')) return edSrc(b, word, sctx, commit); return edCols(L, b.kind, word, sctx, commit);
      case 'append': return edSheet(L && L.append, ctx, n => commit(`${word} ${sheetRef(n)}`), { exclude: ctx.active });
      case 'copy': { if (b.src || (L && L.copySrc)) return edSrc(b, word, sctx, commit); const aw = (/^\s*\S+\s+(\S+)\s+to\b/i.exec(b.text) || [])[1]; const allW = aw && XC().KEYWORDS[fold(aw)] === 'all' ? aw : w('all'); return edSheet(L && L.to, ctx, n => commit(`${word} ${allW} ${b.toWord || 'to'} ${sheetRef(n)}`), { exclude: ctx.active }); }
      case 'duplicate': return edSheet(L && L.to, ctx, n => commit(n ? `${word} ${b.toWord || 'to'} ${sheetRef(n)}` : word), { optional: true, exclude: ctx.active });
      case 'move': return edMove(b, L, word, ctx, commit, tr);
      case 'wot': case 'only': case 'sum': case 'avg': case 'count': case 'min': case 'max': return edCols(L, b.kind, word, sctx, commit);
      case 'fto': return edFto(b, ctx, commit);
      case 'raw': return edRaw(b.text, commit, 'Anlaşılmayan parça — düzeltin ya da silin');
      case 'formula': return edRaw(b.text, commit, 'Formül');
      case 'rule': return edRule(b, sctx, commit, tr);
      default: return el('p', { class: 'xb-muted', text: cardInfo(boxCard(b)).desc || 'Bu parçanın ayarı yok.' });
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
  // `rule` kutusu: koşul (if kutusuyla aynı satır düzenleyicisi) · boyanacak yer · renk. Değişiklik motorun anladığı kalıpla metne yazılır:
  // rule [live] KOŞUL color RENK [HEDEF] [row] [bold] [text RENK] [in …] [rows a:b] [as …]. Bu kalıba geri yazılınca anlamı değişecek
  // kural (dup / top 3 / scale / Sayfa2!F … gibi özel yazım) yapısal düzenlenmez: metin kutusu + renk seçimi (yalnız renk sözcüğü değişir).
  function edRule(b, sctx, commit, tr) {
    const C = XC().COLORS, KW = XC().KEYWORDS || {};
    const ruleOf = t => { const L = localStep(t); return L && (L.extras || []).find(x => x.kind === 'rule') || null; };
    const sig = R => R ? JSON.stringify([R.pred && R.pred.expr, (R.apply || []).map(a => a.v), R.style, !!R.row, R.sheets, R.sheet, R.inRange, R.rows, R.as, R.target && R.target.v]) : '';
    const errN = t => { try { return (XC().parse(t).errors || []).length; } catch (e) { return 99; } };
    const isRange = v => /^\$?[A-Za-z]{1,3}\$?\d+:\$?[A-Za-z]{1,3}\$?\d+$/.test(v);
    const R = ruleOf(b.text), toks = b.text.trim().split(/\s+/);
    const cw0 = toks.find(w => KW[fold(w)] === 'color');
    const colorWord = n => tr && COLOR_TR[n] ? COLOR_TR[n] : n;
    const swatches = (cur, onPick) => {
      const sws = el('div', { class: 'xb-sws', role: 'group', 'aria-label': 'Kural rengi' });
      const curHex = cur ? (C[fold(cur)] || (/^#[0-9a-f]{3,6}$/i.test(cur) ? cur.toLowerCase() : null)) : null;
      const paint = hex => sws.querySelectorAll('.xb-sw').forEach(x => x.classList.toggle('on', !!hex && C[x.dataset.c] === hex));
      for (const n of COLOR_EN) sws.append(el('button', { type: 'button', class: 'xb-sw', 'data-c': n, title: n + ' / ' + COLOR_TR[n], 'aria-label': n + ' / ' + COLOR_TR[n], style: { background: C[n] }, onclick: () => { paint(C[n]); onPick(colorWord(n)); } }));
      const pick = el('input', { type: 'color', class: 'xb-colorpick', value: /^#[0-9a-f]{6}$/i.test(curHex || '') ? curHex : '#c6efce', 'aria-label': 'Özel renk' });
      pick.addEventListener('input', () => { paint(null); onPick(pick.value); });
      paint(curHex);
      return [sws, lab('özel'), pick];
    };
    const o = R && R.pred && R.bgName && cw0 ? {
      word: toks[0], live: (/^\s*\S+\s+(live|canl[ıi])(?=\s)/iu.exec(b.text) || [])[1] || '',
      cond: R.pred.expr, cw: cw0, color: R.bgName,
      target: (R.apply || []).map(a => isRange(a.v) ? a.v : identRef(a.v)).join(', '),
      row: !!R.row, bold: !!(R.style && R.style.b), fc: R.fcName || '',
      inTxt: R.sheets && R.sheets.length ? 'in ' + (R.inRange ? sheetRef(R.sheets[0]) + '!' + R.inRange : R.sheets.map(sheetRef).join(', ')) : '',
      rows: R.rows ? 'rows ' + R.rows.a + (R.rows.b === R.rows.a ? '' : ':' + (isFinite(R.rows.b) ? R.rows.b : '')) : '',
      as: R.as && R.as.length ? 'as ' + R.as.map(identRef).join(', ') : ''
    } : null;
    const gen = x => [x.word, x.live, x.cond, x.cw, x.color, x.target, x.row ? (tr ? 'satır' : 'row') : '', x.bold ? (tr ? 'kalın' : 'bold') : '', x.fc ? (tr ? 'yazı ' : 'text ') + x.fc : '', x.inTxt, x.rows, x.as].filter(Boolean).join(' ');
    // yapısal düzenleyici ancak kalıba geri yazmak kuralın anlamını değiştirmiyorsa
    const exact = !!o && (() => { const t = gen(o); return sig(ruleOf(t)) === sig(R) && errN(t) <= errN(b.text); })();
    if (!exact) {
      const swap = c => { const parts = b.text.split(/(\s+)/); const k = parts.findIndex(w => KW[fold(w)] === 'color'); if (k < 0 || k + 2 >= parts.length) return; parts[k + 2] = c; commit(parts.join('')); };
      return el('div', { class: 'xb-rule' }, el('p', { class: 'xb-muted', text: 'Bu kural özel bir kalıpla yazılmış (ör. dup · top 3 · scale · başka sayfa); metni burada düzeltin' + (cw0 ? ', rengi aşağıdan seçin.' : '.') }),
        edRaw(b.text, commit, 'Kural'), cw0 ? row(lab('Renk'), ...swatches(R && R.bgName, swap)) : null);
    }
    const out = () => commit(gen(o));
    // boyanacak yer: koşuldaki hücre (otomatik) · satırın tamamı · şu sütun(lar) / aralık
    const mode = o.row ? 'row' : o.target ? 'cols' : '';
    const lid = 'xb-rl-' + id + '-' + i0();
    const tgtI = el('input', { class: 'xb-in xb-wide', value: o.target, spellcheck: 'false', list: lid, placeholder: 'ör. Ürün, Fiyat · K2:K15', 'aria-label': 'Boyanacak sütunlar ya da aralık', disabled: mode !== 'cols' });
    const dl = el('datalist', { id: lid }, ...(sctx && sctx.cols ? sctx.cols : []).map(c => el('option', { value: c.ref, label: c.header ? `${c.header} (${c.letter})` : c.letter })));
    const ms = el('select', { class: 'xb-in', 'aria-label': 'Boyanacak yer' }, el('option', { value: '', text: 'koşuldaki hücre', selected: mode === '' }), el('option', { value: 'row', text: 'satırın tamamı', selected: mode === 'row' }), el('option', { value: 'cols', text: 'şu sütun(lar) / aralık', selected: mode === 'cols' }));
    ms.addEventListener('change', () => {
      o.row = ms.value === 'row'; tgtI.disabled = ms.value !== 'cols';
      if (ms.value !== 'cols') o.target = ''; else { o.target = tgtI.value.trim() || ((sctx && sctx.cols && sctx.cols[0]) ? sctx.cols[0].ref : ''); tgtI.value = o.target; try { tgtI.focus(); } catch (e) { } }
      out();
    });
    tgtI.addEventListener('input', () => { o.target = tgtI.value.trim().replace(/\s*,\s*/g, ', '); out(); });
    const condBox = edCond(o.cond, sctx, c => { if (c && c.trim()) { o.cond = c; out(); } }, tr);
    return el('div', { class: 'xb-rule' },
      row(lab('Koşul'), el('small', { class: 'xb-muted', text: 'koşulu tutan satırlar boyanır; veri değişince kendiliğinden güncellenir' })), condBox,
      row(lab('Yer'), ms, tgtI, dl),
      row(lab('Renk'), ...swatches(o.color, c => { o.color = c; out(); })));
  }
  let ruleSeq = 0; function i0() { return ++ruleSeq; }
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
    if (o.existing) {   // yalnız var olan sayfalar (kaynak sayfa)
      if (name && !names.some(n => lower(n) === lower(name))) chips.append(chipBtn(name + ' ?', true, () => { }, 'Bu adda sayfa yok', 'xb-bad'));
      return el('div', null, row(lab('Sayfa')), names.length ? chips : el('p', { class: 'xb-muted', text: 'Kitapta başka sayfa yok.' }), el('p', { class: 'xb-muted', text: o.tip || '' }));
    }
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

  // ----- grafik · görsel · kaynak sayfa · bul ve getir düzenleyicileri -----
  // Hepsi kutunun metnini baştan üretir (metin tek doğruluk kaynağı). Grafiğin dışarıda yazılmış parçaları (öndeki x / y,
  // from'dan sonraki tür / boyut, ayrı duran `to K1` / `name …`) ilk değişiklikte kutunun içine toplanır.
  const cellInput = (val, ph, label, key, onOk) => {
    const inp = el('input', { class: 'xb-in xb-cell', value: val || '', placeholder: ph, spellcheck: 'false', 'aria-label': label, 'data-g': key });
    inp.addEventListener('input', () => { const v = normPos(inp.value, S.ctx); inp.classList.toggle('xb-bad', v == null); if (v != null) onOk(v); });
    return inp;
  };
  // eksen kaynağı seçici: sütun · satır no · aralık (· yok)
  function srcPick(sp, c, onChange, o) {
    o = o || {}; let cur = sp ? Object.assign({}, sp) : null;
    const wrap = el('span', { class: 'xb-srcp' });
    const same = (a, x) => norm(String(a).replace(/`/g, '')) === norm(x.header || '\u0000') || String(a).toUpperCase() === x.letter;
    const T = c.T, r1 = T && T.rows.length ? T.rows[0] : 1, r2 = T && T.rows.length ? T.rows[T.rows.length - 1] : 1;
    const defCol = () => { const x = o.num ? (c.cols.find(q => c.typeIdx(q.index) === 'num') || c.cols[0]) : (c.cols.find(q => c.typeIdx(q.index) !== 'num') || c.cols[0]); return x ? (x.header || x.letter) : 'A'; };
    function draw() {
      wrap.innerHTML = '';
      const mode = !cur ? 'none' : cur.t;
      const op = (v, t) => el('option', { value: v, text: t, selected: v === mode });
      const ms = el('select', { class: 'xb-in', 'data-g': o.key + '-mode', 'aria-label': o.label + ': kaynak türü' }, ...(o.optional ? [op('none', o.none || '(yok)')] : []), op('col', 'Sütun'), op('row', 'Satır no'), op('range', 'Aralık'));
      ms.addEventListener('change', () => {
        const v = ms.value;
        if (v === 'none') cur = null; else if (v === 'col') cur = { t: 'col', v: defCol() }; else if (v === 'row') cur = { t: 'row', n: (T && T.hr >= 0 ? T.hr : 0) + 1 };
        else { const x = c.cols.find(q => same(defCol(), q)) || { index: 0 }; cur = { t: 'range', sheet: null, r1, c1: x.index, r2, c2: x.index }; }
        draw(); onChange(cur);
      });
      wrap.append(ms);
      if (mode === 'col') {
        const known = c.cols.some(x => same(cur.v, x));
        const cs = el('select', { class: 'xb-in', 'data-g': o.key, 'aria-label': o.label + ': sütun' }, ...(known ? [] : [el('option', { value: cur.v, text: String(cur.v).replace(/`/g, '') + ' ?', selected: true })]),
          ...c.cols.map(x => el('option', { value: x.header || x.letter, text: x.header ? `${x.header} (${x.letter})` : x.letter, selected: same(cur.v, x) })));
        cs.addEventListener('change', () => { cur = { t: 'col', v: cs.value }; onChange(cur); });
        wrap.append(cs);
      } else if (mode === 'row') {
        const n = el('input', { class: 'xb-in xb-num', type: 'number', min: '1', step: '1', value: String(cur.n), 'data-g': o.key, 'aria-label': o.label + ': satır no' });
        n.addEventListener('input', () => { cur = { t: 'row', n: Math.max(1, Math.floor(+n.value || 1)) }; onChange(cur); });
        wrap.append(n, el('small', { class: 'xb-ty', text: 'ekrandaki satır no' }));
      } else if (mode === 'range') {
        const t = el('input', { class: 'xb-in xb-rng', value: srcText(cur), spellcheck: 'false', placeholder: 'A2:A15 · Sayfa2!B2:B10', 'data-g': o.key, 'aria-label': o.label + ': aralık' });
        t.addEventListener('input', () => { const p = parseRangeText(t.value); t.classList.toggle('xb-bad', !p); if (p) { cur = p; onChange(cur); } });
        wrap.append(t);
      }
    }
    draw(); return wrap;
  }
  // adımdaki grafik / görsel parçası (tam adım ayrıştırmasından; yoksa kutu metninden)
  function extraOf(b, i, kind) {
    const st = S.M.steps[i] && S.M.steps[i].st; let ex = st && st.extras ? st.extras.find(x => x.kind === kind && x.s === b.s) : null, first = false;
    if (ex) first = (st.extras.find(x => x.kind === 'graph') || st.extras[0]) === ex;
    else { const L = localStep(b.text); ex = L && L.extras ? L.extras.find(x => x.kind === kind) : null; }
    return { ex: ex || { kind, word: kind, axes: [], parts: [] }, first, impl: st && st.from && st.from.implicit ? st.from.sheet : null };
  }
  function leadOf(b, ex) { const k = lower(b.text).indexOf(lower(ex.word)); const GT = XC().GTYPES || {}; return (k < 0 ? ex.word : b.text.slice(0, k + ex.word.length)).split(/\s+/).filter(w => w && !Object.prototype.hasOwnProperty.call(GT, fold(w))).join(' '); }
  function sizeRow(ex, defW, defH, onChange, o) {
    const sz = ex.size; const isCell = q => !!q && q.w <= 60 && q.h <= 200 && q.w % 1 === 0 && q.h % 1 === 0;
    let mode = ex.fit ? 'fit' : !sz ? 'def' : isCell(sz) ? 'cell' : 'px', w = sz ? sz.w : defW, h = sz ? sz.h : defH;
    const ms = el('select', { class: 'xb-in', 'data-g': 'size-mode', 'aria-label': 'Boyut türü' }, ...[['def', o.def], ['cell', 'hücre (sütun x satır)'], ['px', 'piksel (genişlik x yükseklik)']].concat(o.fit ? [['fit', 'hücreye sığdır (fit)']] : []).map(([v, t]) => el('option', { value: v, text: t, selected: v === mode })));
    const wi = el('input', { class: 'xb-in xb-num', type: 'number', min: '1', value: String(w), 'data-g': 'size-w', 'aria-label': 'Genişlik' }), hi = el('input', { class: 'xb-in xb-num', type: 'number', min: '1', value: String(h), 'data-g': 'size-h', 'aria-label': 'Yükseklik' });
    const emit = () => { const off = mode === 'def' || mode === 'fit'; if (off && (document.activeElement === wi || document.activeElement === hi)) ms.focus(); wi.disabled = hi.disabled = off; onChange(mode === 'fit' ? { fit: true, size: null } : mode === 'def' ? { fit: false, size: null } : { fit: false, size: { w, h } }); };
    ms.addEventListener('change', () => {
      const m0 = mode; mode = ms.value;
      if (mode === 'cell' && m0 !== 'cell') { w = o.cell[0]; h = o.cell[1]; } else if (mode === 'px' && m0 !== 'px') { w = defW; h = defH; }
      wi.value = String(w); hi.value = String(h); emit();
    });
    const num = x => Math.max(1, Math.round(+x.value || 1));
    wi.addEventListener('input', () => { w = num(wi); emit(); }); hi.addEventListener('input', () => { h = num(hi); emit(); });
    wi.disabled = hi.disabled = mode === 'def' || mode === 'fit';
    return row(lab('Boyut'), ms, wi, lab('x'), hi);
  }
  function edGraph(b, i, ref, sctx, tr) {
    const { ex, first, impl } = extraOf(b, i, 'graph');
    const GT = XC().GTYPES || {}, GC = XC().GCOLORS || {};
    const lead = leadOf(b, ex);
    const xs = new Map(), ys = [];
    for (const a of ex.axes || []) { if (a.ax === 'x') xs.set(a.n, a.src); else ys.push(a); }
    ys.sort((a, q) => a.n - q.n);
    const xFor = n => { let best = null; for (const [k, v] of xs) if (k <= n && (best == null || k > best[0])) best = [k, v]; return best ? best[1] : (xs.size ? [...xs.entries()].sort((a, q) => a[0] - q[0])[0][1] : null); };
    let x0 = ys.length ? xFor(ys[0].n) : (xs.size ? xFor(0) : null);
    let series = ys.map(a => { const e = xFor(a.n); return { y: a.src, x: e && x0 && srcText(e) !== srcText(x0) ? e : null, color: a.color || null }; });
    if (ex.color && series[0] && !series[0].color) series[0].color = ex.color;
    let pos = posText(ex.pos), type = ex.type || '', title = ex.title || '', size = ex.size || null;
    const TRT = { column: 'sütun', bar: 'çubuk', line: 'çizgi', pie: 'pasta', area: 'alan', scatter: 'dağılım', doughnut: 'halka', stacked: 'yığılmış' };
    const CN = ['red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink', 'gray', 'black', 'cyan'], CTR = Object.assign({ black: 'siyah', cyan: 'turkuaz' }, COLOR_TR);
    const colorWord = hex => { const n = CN.find(k => GC[k] === hex); return n ? (tr ? CTR[n] : n) : hex; };
    const pre = impl ? sheetRef(impl) + '!' : '';   // «Sayfa2!Sütun» yazımıyla gelen kaynak sayfa korunur
    const gen = () => {
      const P = [lead || 'graph'];
      if (series.length) {
        if (x0) P.push('x ' + srcText(x0, pre));
        let curK = x0 ? srcText(x0) : null;
        series.forEach((s, k) => {
          const e = s.x || x0, key = e ? srcText(e) : null;
          if (k > 0 && e && key !== curK) { P.push('x' + k + ' ' + srcText(e, pre)); curK = key; }
          P.push('y' + (k || '') + ' ' + srcText(s.y, pre) + (s.color ? ' ' + (tr ? 'renk' : 'color') + ' ' + colorWord(s.color) : ''));
        });
      }
      if (type) P.push(tr ? TRT[type] : type);
      if (title.trim()) P.push((tr ? 'ad' : 'name') + ' ' + titleRef(title));
      if (size) P.push('size ' + size.w + 'x' + size.h);
      if (pos) P.push('to ' + pos);
      commitAbsorb(ref, withAdd(P), x => first && (x.kind === 'gaxis' || x.hoist));
    };
    // ilk serinin kendi x'i ortak x olur (sıralama / silme sonrası çiftler bozulmasın)
    const normX = () => { if (!series.length || !series[0].x) return; const old = x0, nx = series[0].x; series.forEach((s, k) => { if (k === 0) s.x = null; else if (!s.x) s.x = old; else if (srcText(s.x) === srcText(nx)) s.x = null; }); x0 = nx; };
    const box = el('div', { class: 'xb-gr' });
    const numCol = k => { const cs = sctx.cols.filter(c => sctx.typeIdx(c.index) === 'num'); const used = series.map(s => s.y && s.y.t === 'col' ? norm(s.y.v) : ''); const c = cs.find(q => !used.includes(norm(q.header || q.letter)) && !used.includes(norm(q.letter))) || cs[k % Math.max(1, cs.length)] || sctx.cols[0]; return c ? (c.header || c.letter) : 'B'; };
    function draw() {
      box.innerHTML = '';
      const ts = el('select', { class: 'xb-in', 'data-g': 'type', 'aria-label': 'Grafik türü' }, el('option', { value: '', text: 'kendiliğinden (tarih x: çizgi, yoksa sütun)', selected: !type }),
        ...[['column', 'Sütun'], ['bar', 'Çubuk (yatay)'], ['line', 'Çizgi'], ['pie', 'Pasta'], ['area', 'Alan'], ['scatter', 'Dağılım (x-y)'], ['doughnut', 'Halka'], ['stacked', 'Yığılmış sütun']].map(([v, t]) => el('option', { value: v, text: `${t} · ${v}`, selected: v === type })));
      ts.addEventListener('change', () => { type = ts.value; gen(); });
      const ti = el('input', { class: 'xb-in xb-wide', value: title, spellcheck: 'false', placeholder: 'grafiğin başlığı (boş olabilir)', 'data-g': 'title', 'aria-label': 'Başlık' });
      ti.addEventListener('input', () => { title = ti.value; gen(); });
      box.append(
        row(lab('Konum'), cellInput(pos, 'K1 · Sayfa2!K1', 'Konum (hücre)', 'pos', v => { pos = v; gen(); }), el('small', { class: 'xb-ty', text: 'boş: seçili boş hücre, yoksa tablonun sağı' })),
        row(lab('Tür'), ts),
        row(lab('Başlık'), ti),
        sizeRow({ size }, 480, 300, o => { size = o.size; gen(); }, { def: 'varsayılan (480 x 300 piksel)', cell: [6, 14] }));
      if (!series.length) {
        box.append(row(lab('Veri'), el('span', { class: 'xb-muted', text: 'kendiliğinden: ilk metin sütunu x, sayısal sütunlar y (ya da satırda listelenen / yazılan veri)' })));
      } else {
        box.append(row(lab('x (yatay eksen)'), srcPick(x0, sctx, v => { x0 = v; gen(); }, { key: 'x', label: 'x', optional: true, none: '(yok: 1, 2, 3 …)' })));
        series.forEach((s, k) => {
          const cs = el('select', { class: 'xb-in', 'data-g': 'color' + k, 'aria-label': `Seri ${k + 1} rengi` }, el('option', { value: '', text: 'renk: otomatik', selected: !s.color }),
            ...CN.map(n => el('option', { value: GC[n], text: CTR[n] + ' · ' + n, selected: GC[n] === s.color })), ...(s.color && !CN.some(n => GC[n] === s.color) ? [el('option', { value: s.color, text: s.color, selected: true })] : []));
          cs.addEventListener('change', () => { s.color = cs.value || null; gen(); });
          const mv = (t, d, tt) => el('button', { type: 'button', class: 'xb-ib', title: tt, 'aria-label': tt, 'data-g': (d < 0 ? 'up' : 'down') + k, text: t, disabled: (d < 0 ? k === 0 : k === series.length - 1) || null, onclick: () => { const q = series[k + d]; series[k + d] = s; series[k] = q; normX(); draw(); gen(); } });
          box.append(el('div', { class: 'xb-crow xb-ser', 'data-ser': k }, lab(`Seri ${k + 1} · y`), srcPick(s.y, sctx, v => { s.y = v; gen(); }, { key: 'y' + k, label: `Seri ${k + 1} y`, num: true }),
            lab('kendi x\'i'), srcPick(s.x, sctx, v => { s.x = v; gen(); }, { key: 'sx' + k, label: `Seri ${k + 1} x`, optional: true, none: '(ortak x)', num: true }), cs, mv('▲', -1, 'Yukarı al'), mv('▼', 1, 'Aşağı al'),
            el('button', { type: 'button', class: 'xb-ib', title: 'Seriyi sil', 'aria-label': 'Seriyi sil', 'data-g': 'del' + k, text: '×', onclick: () => { series.splice(k, 1); normX(); draw(); gen(); } })));
        });
      }
      box.append(row(el('button', { type: 'button', class: 'xb-btn xb-sm', 'data-g': 'add', text: '+ Seri ekle', onclick: () => {
        if (!series.length && !x0) { const c = sctx.cols.find(q => sctx.typeIdx(q.index) !== 'num'); x0 = c ? { t: 'col', v: c.header || c.letter } : null; }
        series.push({ y: { t: 'col', v: numCol(series.length) }, x: null, color: null }); draw(); gen();
      } }), series.length ? el('button', { type: 'button', class: 'xb-btn xb-sm', 'data-g': 'auto', text: 'Eksenleri kendiliğinden seç', title: 'x / y parçalarını siler: ilk metin sütunu x, sayısal sütunlar y olur', onclick: () => { series = []; x0 = null; draw(); gen(); } }) : null));
      box.append(el('p', { class: 'xb-muted', text: cardInfo('x-scatter').desc }));
      if (impl || (S.M.steps[i].st && S.M.steps[i].st.from)) box.append(el('p', { class: 'xb-muted', text: `Veri «${(S.M.steps[i].st.from || {}).sheet}» sayfasından okunur; grafik etkin sayfaya (ya da yazdığınız Sayfa!hücreye) konur.` }));
    }
    draw(); return box;
  }
  function edPic(b, i, ref, tr) {
    const { ex, first } = extraOf(b, i, 'pic');
    const lead = leadOf(b, ex);
    let pos = posText(ex.pos), source = ex.source || 'file', url = ex.url || '', title = ex.title || '', size = ex.size || null, fit = !!ex.fit;
    const gen = () => {
      const P = [lead || 'add pic'];
      if (source === 'clipboard') P.push(tr ? 'panodan' : 'from clipboard'); else if (source === 'url' && url.trim()) P.push('"' + url.trim().replace(/"/g, '') + '"');
      if (pos) P.push('to ' + pos);
      if (fit) P.push('fit'); else if (size) P.push('size ' + size.w + 'x' + size.h);
      if (title.trim()) P.push((tr ? 'ad' : 'name') + ' ' + titleRef(title));
      commitAbsorb(ref, withAdd(P), x => first && !!x.hoist);
    };
    const box = el('div', { class: 'xb-gr' });
    function draw() {
      box.innerHTML = '';
      const ui = el('input', { class: 'xb-in xb-wide', value: url, spellcheck: 'false', placeholder: 'https://… ya da data:image/…', 'data-g': 'url', 'aria-label': 'Görsel adresi' });
      ui.addEventListener('input', () => { url = ui.value; gen(); });
      const ti = el('input', { class: 'xb-in xb-wide', value: title, spellcheck: 'false', placeholder: 'açıklama (boş: dosya adı)', 'data-g': 'title', 'aria-label': 'Açıklama' });
      ti.addEventListener('input', () => { title = ti.value; gen(); });
      const srcChips = el('div', { class: 'xb-chips' }, ...[['file', 'Dosya (pencere açılır)'], ['clipboard', 'Pano'], ['url', 'Adres']].map(([v, t]) => { const c = chipBtn(t, source === v, () => { source = v; draw(); gen(); }); c.dataset.g = 'src-' + v; return c; }));
      box.append(
        row(lab('Konum'), cellInput(pos, 'K2 · Sayfa2!K2', 'Konum (hücre)', 'pos', v => { pos = v; gen(); }), el('small', { class: 'xb-ty', text: 'boş: seçili boş hücre, yoksa tablonun sağı' })),
        row(lab('Kaynak'), srcChips), source === 'url' ? row(lab('Adres'), ui) : null,
        sizeRow({ size, fit }, 300, 200, o => { size = o.size; fit = o.fit; gen(); }, { def: 'kendiliğinden (hücre görsele göre büyür, en çok 240 x 320)', cell: [4, 6], fit: true }),
        row(lab('Açıklama'), ti),
        el('p', { class: 'xb-muted', text: cardInfo('x-pic').desc + ' Ön izlemede görsel seçilmez; çalıştırınca sorulur.' }));
    }
    draw(); return box;
  }
  function edLookup(b, L, ctx, commit) {
    const K = (L && L.extras && L.extras.find(x => x.kind === 'lookup')) || {};
    const word = K.word || firstWord(b.text) || 'lookup', trw = fold(word) === 'bul';
    const other = () => ctx.sheets.find(n => n !== ctx.active && tableRowsOf(ctx.wb, n) > 0) || ctx.sheets.find(n => n !== ctx.active) || ctx.active;
    // sütun boyu (lookup Ürün in Sayfa2 get Kategori to C) · in yazılmamışsa kaynak etkin sayfa
    const colMode = !!K.col;
    let col = K.col ? String(K.col.v) : '', tcol = K.toCol ? (K.toCol.sheet != null ? sheetRef(K.toCol.sheet) + '!' : '') + K.toCol.v : posText(K.pos);
    let cell = posText(K.cell), sheet = K.sheet || (K.word ? ctx.active : other()), by = K.by ? String(K.by).replace(/`/g, '') : '', all = !!K.all || !(K.get && K.get.length), get = (K.get || []).map(x => String(x).replace(/`/g, '')), pos = posText(K.pos), names = (K.names || []).join(', '), list = !!K.list;
    const same = (a, x) => norm(a) === norm(x.header || '\u0000') || String(a).toUpperCase() === x.letter;
    const gen = () => {
      const P = colMode ? [word, identRef(col || 'A')].concat(lower(sheet) === lower(ctx.active) ? [] : ['in', sheetRef(sheet)]) : [word, cell || 'K1', 'in', sheetRef(sheet)];
      if (by) P.push('by ' + identRef(by));
      P.push((trw ? 'getir' : 'get') + ' ' + (all || !get.length ? 'all' : get.map(identRef).join(', ')));
      if (colMode) { if (tcol.trim()) P.push('to ' + tcol.trim()); } else if (pos) P.push('to ' + pos);
      const ns = names.split(',').map(x => x.trim()).filter(Boolean); if (ns.length) P.push('name ' + ns.map(titleRef).join(', '));
      if (list && !colMode) P.push('with list');
      commit(P.join(' '));
    };
    const box = el('div', { class: 'xb-gr' });
    function draw() {
      box.innerHTML = '';
      const sc = ctxOf(sheet), cols = sc && ctx.wb.sheetIndex(sheet) >= 0 ? sc.cols : [];
      const shChips = el('div', { class: 'xb-chips', 'data-g': 'sheets' }, ...ctx.sheets.map(n => { const c = chipBtn(n, lower(n) === lower(sheet), () => { sheet = n; by = ''; get = []; all = true; draw(); gen(); }); c.dataset.n = n; return c; }),
        ...(ctx.sheets.some(n => lower(n) === lower(sheet)) ? [] : [chipBtn(sheet + ' ?', true, () => { }, 'Bu adda sayfa yok', 'xb-bad')]));
      const bs = el('select', { class: 'xb-in', 'data-g': 'by', 'aria-label': 'Anahtar sütun' }, el('option', { value: '', text: 'kendiliğinden (ilk metin sütunu)', selected: !by }), ...(by && !cols.some(x => same(by, x)) ? [el('option', { value: by, text: by + ' ?', selected: true })] : []),
        ...cols.map(x => el('option', { value: x.header || x.letter, text: x.header ? `${x.header} (${x.letter})` : x.letter, selected: !!by && same(by, x) })));
      bs.addEventListener('change', () => { by = bs.value; gen(); });
      const gc = el('div', { class: 'xb-chips', 'data-g': 'get' });
      const allB = chipBtn('hepsi (get all)', all || !get.length, () => { all = true; get = []; draw(); gen(); }, 'O satırın bütün sütunları (anahtar sütun hariç)'); allB.dataset.all = '1'; gc.append(allB);
      cols.forEach(x => { const on = !all && get.some(a => same(a, x)); const c = chipBtn(x.header || x.letter, on, () => { const at = get.findIndex(a => same(a, x)); if (at >= 0) get.splice(at, 1); else get.push(x.header || x.letter); all = !get.length; draw(); gen(); }, x.letter); c.dataset.c = x.header || x.letter; gc.append(c); });
      if (!all) get.filter(a => !cols.some(x => same(a, x))).forEach(a => gc.append(chipBtn(a + ' ?', true, () => { get = get.filter(q => q !== a); all = !get.length; draw(); gen(); }, 'Kaynak sayfada yok', 'xb-bad')));
      const ni = el('input', { class: 'xb-in xb-wide', value: names, spellcheck: 'false', placeholder: 'Fiyatı, Türü  (her sütuna bir başlık; boş olabilir)', 'data-g': 'names', 'aria-label': 'Başlıklar' });
      ni.addEventListener('input', () => { names = ni.value; gen(); });
      const lb = chipBtn('açılır liste (with list)', list, () => { list = !list; draw(); gen(); }, 'Arama hücresine, anahtar sütundaki değerlerden açılır liste ekler'); lb.dataset.g = 'list';
      const txt = (val, ph, label, key, on) => { const inp = el('input', { class: 'xb-in', value: val || '', placeholder: ph, spellcheck: 'false', 'aria-label': label, 'data-g': key }); inp.addEventListener('input', () => { on(inp.value); gen(); }); return inp; };
      if (colMode) {
        box.append(
          row(lab('Aranan sütun'), txt(col, 'Ürün · A', 'Aranan sütun', 'col', v => { col = v; }), el('small', { class: 'xb-ty', text: 'etkin tablonun her satırındaki değer aranır' })),
          row(lab('Kaynak sayfa')), shChips,
          row(lab('Anahtar sütun (by)'), bs),
          row(lab('Getirilecek sütunlar')), gc,
          row(lab('Hedef sütun'), txt(tcol, 'C · Kategori · Sayfa2!C', 'Hedef sütun', 'tcol', v => { tcol = v; }), el('small', { class: 'xb-ty', text: 'her satırın karşısına canlı formül' })),
          row(lab('Başlık (name)'), ni),
          el('p', { class: 'xb-muted', text: (cardInfo('w-lookup-col') || cardInfo('x-lookup')).desc }));
        return;
      }
      box.append(
        row(lab('Arama hücresi'), cellInput(cell, 'K1', 'Arama hücresi', 'cell', v => { if (v) { cell = v; gen(); } }), el('small', { class: 'xb-ty', text: 'buraya yazdığınız değer aranır' })),
        row(lab('Kaynak sayfa')), shChips,
        row(lab('Anahtar sütun (by)'), bs),
        row(lab('Getirilecek sütunlar')), gc,
        row(lab('Hedef'), cellInput(pos, 'L1 · Sayfa3!B2', 'Hedef hücre', 'pos', v => { pos = v; gen(); }), el('small', { class: 'xb-ty', text: 'boş: arama hücresinin sağı' })),
        row(lab('Başlık (name)'), ni),
        row(lb),
        el('p', { class: 'xb-muted', text: cardInfo('x-lookup').desc + ' Birden çok eşleşmede ilki gelir.' }));
    }
    draw(); return box;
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
      case 'x-from': return has.has('lookup') ? '`lookup` kaynak sayfasını kendisi alır (in Sayfa)' : '';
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
      if (!dim && has.has('lookup') && idp !== 'x-lookup' && idp !== 'chain') dim = '`lookup` tek başına bir adımdır; başka iş için «->» ile yeni adım açın';
      const lbl = tr && TRW[kw] && label === kw ? TRW[kw] : label;
      return { id: idp, kw, label: lbl, alt: label, desc: inf.desc, ex: inf.ex, cat: (KIND[kw] || KIND.fn)[1], dim, exist: SINGLE.has(kw) && has.has(kw) };
    })]);
  }
  function formulaPalette() {
    const has = new Set(S.M.steps[0] ? S.M.steps[0].boxes.map(b => b.kind) : []);
    return [['Formülü sütuna uygula', [
      { id: 'fto', kw: 'fto', label: 'to Sütun', desc: cardInfo('fto').desc, ex: cardInfo('fto').ex, cat: 'out', exist: has.has('fto') },
      { id: 'frows', kw: 'frows', label: 'rows …', desc: cardInfo('frows').desc, ex: cardInfo('frows').ex, cat: 'sel', exist: has.has('frows'), dim: has.has('fto') ? '' : 'Önce «to Sütun» (eklenince birlikte gelir)' }]]];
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
      case 'x-graph': case 'x-pic': case 'x-lookup': {
        // tablonun sağında bir sütun boşluk bırakıp ilk boş hücre
        let n = (T && T.cols.length ? T.cols[T.cols.length - 1].index + 2 : 0) + 1, Lt = ''; while (n > 0) { const m = (n - 1) % 26; Lt = String.fromCharCode(65 + m) + Lt; n = Math.floor((n - 1) / 26); }
        if (it.id === 'x-pic') return `add pic to ${Lt}2`;
        if (it.id === 'x-lookup') return `lookup ${Lt}1 in ${sheetRef(other || ctx.sheets.find(q => q !== ctx.active) || 'Sayfa2')} get all`;
        const sc = st && st.st && st.st.from ? ctxOf(st.st.from.sheet) : ctx; const cx = sc.cols.find(c => sc.typeIdx(c.index) !== 'num') || sc.cols[0], cy = sc.cols.find(c => sc.typeIdx(c.index) === 'num') || sc.cols[1] || sc.cols[0];
        const hasSrc = st && st.boxes.some(q => q.kind === 'list' || (q.kind === 'copy' && q.src) || q.kind === 'fn');
        return hasSrc || !cx || !cy ? `add graph to ${Lt}1` : `graph x ${cx.ref} y ${cy.ref} to ${Lt}1`;   // listelenen / yazılan veri varsa grafik ondan çizilir
      }
      case 'x-from': return `from ${sheetRef(other || ctx.sheets.find(q => q !== ctx.active) || 'Sayfa2')}`;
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
    // lookup adımın tamamıdır: adım doluysa yeni adım olarak eklenir
    if (it.id === 'x-lookup' && st && st.boxes.length) { const ns = OPS.addStep(m2, si); applyM(m2, OPS.insert(m2, ns, 0, { kind: it.kw, text })); return; }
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
    if (S.M && S.M.mode === 'command' && S.M.errors.length) { setCompact(true); return; }   // hatalı: kapanmak yerine hata şeridi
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
    const c = G.XM.Workbook.fromJSON(wb.toJSON()); c.active = wb.active; c.format = wb.format; c.code = wb.code || ''; if (G.XFIX && G.XFIX.isolate) G.XFIX.isolate(c); return c;
  }
  async function runPreview(force) {
    if (!S.open) return;
    const gen = ++S.pvGen;
    const M = S.M; const wb = host.wb(); const si = host.si ? host.si() : wb.active;
    const rawText = input.value;
    const text = clean(input.value).trim();
    const out = { ok: true, kind: null, headline: '', short: '', notes: [], grid: null, counts: [], error: null, manual: false, count: null };
    try {
      if (M.mode === 'def' || defMode) await pvDef(out, defMode ? input.value : text, wb, si);
      else if (!text) { out.kind = 'empty'; out.headline = 'Başlamak için bir parça seçin ya da yazın.'; let n = 0; try { n = XC().table(wb, si).rows.length; } catch (e) { } out.counts = [n]; }
      else if (M.mode === 'formula') pvFormula(out, text, wb, si);
      else await pvCommand(out, M, text, wb, si, force);
    } catch (e) { console.error(e); out.ok = false; out.kind = 'crash'; out.error = 'Ön izleme hazırlanamadı: ' + (e && e.message || e); }
    if (gen !== S.pvGen || !S.open) return;   // iptal (yeni tuş geldi)
    S.pv = out; S.pvText = rawText; S.counts = out.counts.slice(); S.recs = out.recs || null; S.recText = rawText; scheduleMarks();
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
    // adım başına sayı: grafik / görsel aynı adımın asıl işinin yanında ayrı kayıt düşer (kayıtlar `step` ile adıma bağlanır)
    const OBJ = { graph: 1, pic: 1, lookup: 1 };
    if (res.steps.every(r => r.step != null)) for (let k = 0; k < M.steps.length; k++) { const rs = res.steps.filter(r => r.step === k); const r = rs.find(q => !OBJ[q.kind]) || rs[0]; if (r) out.counts[k + 1] = r.kind === 'copy' || r.kind === 'duplicate' || OBJ[r.kind] ? '—' : r.count; }
    else res.steps.forEach((r, k) => { out.counts[k + 1] = r.kind === 'copy' || r.kind === 'duplicate' ? '—' : r.count; });
    out.messages = res.messages || [];
    // grafik taslağı: kopyada oluşan grafikler uygulamanın kendi çizicisiyle (XC.draw)
    if (G.XC && res.charts && res.charts.length) out.charts = res.charts.slice(-3).map(c => { const k = copy.sheetIndex(c.sheet); const spec = k < 0 ? null : (copy.sheets[k].charts || []).find(q => q.id === c.id); if (!spec) return null; let data = null; try { data = G.XC.extract(copy, k, spec); } catch (e) { data = null; } const rec = res.steps.find(r => r.kind === 'graph' && r.id === c.id) || {}; return data ? { spec, data, sheet: c.sheet, anchor: rec.anchor || '', xy: !!data.xy } : null; }).filter(Boolean);
    const diff = XP() && XP().diffBooks ? XP().diffBooks(wb, copy) : null;
    out.recs = res.steps;   // tablo vurgusu için (adım başına uyan satırlar / yazılacak hücreler)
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
    const GTN = { column: 'sütun', bar: 'çubuk', line: 'çizgi', pie: 'pasta', area: 'alan', scatter: 'dağılım', doughnut: 'halka', stacked: 'yığılmış sütun' };
    const fCount = () => { let n = 0; if (!diff) return 0; for (const s of diff.sheets) { if (s.isNew) continue; const ci = copy.sheetIndex(s.name); for (const g of s.ranges) for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) { const x = copy.cell(ci, r, c); if (x && x.f) n++; } } return n; };
    const parts = recs.map(r => {
      switch (r.kind) {
        case 'del': return r.mode === 'column' ? `sütun silinecek (${(r.columns || []).slice().reverse().join(', ')})` + (r.cells && r.cells.length ? ` · ${r.cells.length} hücre boşaltılacak` : '') : r.mode === 'cells' ? `${r.count} hücre boşaltılacak` : `${r.count} satır silinecek`;
        case 'move': return r.mode === 'column' ? `sütun taşınacak (${(r.columns || []).join(', ')})` : r.mode === 'sheet' ? `${r.count} satır «${r.target || '?'}» sayfasına taşınacak` : `${r.count} satır taşınacak`;
        case 'new': return `yeni sayfa: ${r.target || 'Sonuç'} (${(r.targetRows || []).length} satır)`;
        case 'to': return `«${r.target}» sayfasına ${(r.targetRows || []).length} satır eklenecek`;
        case 'copy': case 'duplicate': return `«${r.sheet}» sayfası oluşacak (kopya)`;
        case 'append': return `${r.count} satır eklenecek`;
        case 'color': return r.cells ? `${r.count} hücre boyanacak` : `${r.count} satır boyanacak`;
        case 'agg': return 'özet formülü yazılacak';
        case 'list': return `liste: ${r.count} satır (sayfa değişmez)`;
        case 'write': return r.count === 0 || !r.cells || !r.cells.length ? 'hiçbir şey yazılmayacak (uyan satır yok)' : `${r.cells.length} hücre yazılacak → ${r.target || ''}${r.range ? ' ' + r.range : ''}`;
        case 'run': { const f = r.mode === 'formula' ? fCount() : 0; return `${r.count} satır etkilenecek` + (f ? ` · ${f} hücreye formül` : ''); }
        case 'graph': return `grafik eklenecek → ${r.sheet !== sname ? '«' + r.sheet + '» ' : ''}${r.anchor} (${GTN[r.type] || r.type}, ${r.series} seri, ${r.points} nokta${r.xy ? ', gerçek x-y' : ''})`;
        case 'pic': return `görsel eklenecek → ${r.sheet !== sname ? '«' + r.sheet + '» ' : ''}${r.anchor}` + (r.pending ? ' (çalıştırınca seçilecek)' : '');
        case 'lookup': return r.mode === 'column' ? `her satır için arama → ${r.sheet !== sname ? '«' + r.sheet + '» ' : ''}${r.range} (${r.count} satır, canlı formül)` : `${r.cell} arama kutusu olacak → ${r.sheet !== sname ? '«' + r.sheet + '» ' : ''}${r.range} (canlı formül)`;
        case 'rule': { const ti = copy.sheetIndex(r.sheet), n = (r.cells || []).filter(x => { try { return !!copy.cfStyle(ti, x[0], x[1]); } catch (e) { return false; } }).length; return `canlı kural → ${r.sheet !== sname ? '«' + r.sheet + '» ' : ''}${r.range}: şu an ${n} hücre boyanacak (veri değişince kendiliğinden güncellenir)`; }
        default: return `${r.count} satır uydu`;
      }
    });
    out.kind = last.kind; out.count = last.count; out.steps = recs.map(r => ({ kind: r.kind, count: r.count, target: r.target || null }));
    out.headline = parts[parts.length - 1] || 'Değişiklik yok';
    if (parts.length > 1) out.notes.unshift('Adımlar: ' + parts.join(' → '));
    if (diff) { const d = []; if (diff.cells) d.push(`${diff.cells} hücre değişecek`); if (diff.newSheets.length) d.push(`yeni sayfa: ${diff.newSheets.join(', ')}`); if (diff.removed.length) d.push(`silinecek sayfa: ${diff.removed.join(', ')}`); if (!diff.total && last.kind !== 'list' && last.kind !== 'filter') d.push('tabloda değişiklik yok'); if (d.length) out.notes.push(d.join(' · ')); }
    out.short = last.kind === 'del' ? `−${last.count}` : last.kind === 'new' ? `▦ ${(last.targetRows || []).length}` : last.kind === 'graph' ? 'grafik' : last.kind === 'pic' ? 'görsel' : last.kind === 'lookup' ? 'ƒ ' + (last.cells || []).length : String(last.count == null ? '' : last.count);
    if (last.kind === 'graph' || last.kind === 'pic') {
      // grafik / görsel: ızgara, aynı adımın asıl işi hedefe yazdıysa onu gösterir; yoksa yalnız taslak
      const w = [...recs].reverse().find(r => r.kind === 'write' && r.cells && r.cells.length && (last.step == null || r.step === last.step));
      if (!w) return;
      return gridOfWrite(out, w, copy, si, sname, true);
    }
    if (last.kind === 'lookup' && last.cells && last.cells.length) {
      const ti = copy.sheetIndex(last.sheet), rs = [...new Set(last.cells.map(x => x[0]))], cs = [...new Set(last.cells.map(x => x[1]))].sort((a, b) => a - b);
      const kc = XF().parseAddr(last.cell); const cols = cs.slice(0, 6); if (kc && ti === si && rs.includes(kc.r) && !cols.includes(kc.c)) cols.unshift(kc.c);
      if (rs[0] > 0) { let hd = false; for (const c of cs) { const x = copy.cell(ti, rs[0] - 1, c); if (x && x.v != null && x.v !== '') hd = true; } if (hd) rs.unshift(rs[0] - 1); }
      out.grid = { wb: copy, si: ti, rows: rs, cols: cols.sort((a, b) => a - b), hl: new Set(last.cells.map(x => x[0] + ',' + x[1])), strike: false, title: (last.sheet || sname) + ' — canlı formül yazılacak hücreler', total: rs.length };
      return;
    }
    if (last.kind === 'rule' && last.cells && last.cells.length) {
      // canlı kural: şu an boyanacak hücrelerin satırları (kuralın rengiyle); hiçbiri uymuyorsa aralığın ilk satırları
      const ti = copy.sheetIndex(last.sheet); const hit = last.cells.filter(x => { try { return !!copy.cfStyle(ti, x[0], x[1]); } catch (e) { return false; } });
      const rs = [...new Set((hit.length ? hit : last.cells).map(x => x[0]))].sort((a, b) => a - b), rc = [...new Set(last.cells.map(x => x[1]))].sort((a, b) => a - b);
      let Tr = null; try { Tr = XC().table(copy, ti); } catch (e) { }
      const cols = []; const want = (Tr && Tr.cols.length ? [Tr.cols[0].index] : []).concat(ti === si ? refCols(copy, si, M) : [], rc);
      for (const c of want) if (c != null && !cols.includes(c) && cols.length < 7) cols.push(c);
      for (const c of rc) if (!cols.includes(c) && cols.length < 7) cols.push(c);
      out.short = String(hit.length);
      out.grid = { wb: copy, si: ti, rows: rs, cols: cols.sort((a, b) => a - b), hl: new Set(hit.map(x => x[0] + ',' + x[1])), cf: true, strike: false, title: (last.sheet || sname) + (hit.length ? ' — şu an boyanacak hücreler' : ' — şu an uyan hücre yok (kural yine de eklenir)'), total: rs.length };
      return;
    }
    // ızgara
    let gw = copy, gsi = si, rows = (last.rows || []).map(r => r - 1), strike = false, title = sname;
    if (last.kind === 'del' || (last.kind === 'move' && last.mode === 'sheet')) { gw = wb; strike = true; title = sname + (last.kind === 'del' ? ' — silinecek satırlar' : ' — taşınacak satırlar'); }
    else if ((last.kind === 'new' || last.kind === 'to') && last.target && copy.sheetIndex(last.target) >= 0) { gsi = copy.sheetIndex(last.target); rows = (last.targetRows || []).map(r => r - 1); title = last.target; }
    else if ((last.kind === 'copy' || last.kind === 'duplicate') && copy.sheetIndex(last.sheet) >= 0) { gsi = copy.sheetIndex(last.sheet); try { rows = XC().table(copy, gsi).rows.slice(0, 8); } catch (e) { rows = []; } title = last.sheet; }
    else if (last.kind === 'list' && res.list) { out.grid = { list: res.list }; return; }
    else if (last.kind === 'write' && last.cells && last.cells.length) return gridOfWrite(out, last, copy, si, sname, false);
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
  // hedefe yazılan hücrelerin küçük ızgarası
  function gridOfWrite(out, last, copy, si, sname, keepShort) {
    const tn = last.target && copy.sheetIndex(last.target) >= 0 ? last.target : sname; const ti = copy.sheetIndex(tn);
    const rs = [...new Set(last.cells.map(x => x[0]))].sort((a, b) => a - b), cs = [...new Set(last.cells.map(x => x[1]))].sort((a, b) => a - b);
    if (last.header != null && !rs.includes(last.header - 1)) rs.unshift(last.header - 1);
    let tc = []; try { const T2 = XC().table(copy, ti); tc = T2.cols.map(c => c.index); } catch (e) { }
    const cols = []; if (ti === si && tc.length && !cs.includes(tc[0])) cols.push(tc[0]); for (const c of cs) if (cols.length < 7) cols.push(c);
    const hl = new Set(last.cells.map(x => x[0] + ',' + x[1])); if (last.header != null) for (const c of cs) hl.add((last.header - 1) + ',' + c);
    if (!keepShort) out.short = '✎ ' + last.cells.length;
    out.grid = { wb: copy, si: ti, rows: rs, cols: cols.sort((a, b) => a - b), hl, strike: false, title: tn + ' — yazılacak hücreler', total: rs.length };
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
        const cell = g.wb.cell(g.si, r, c); let s = (cell && cell.s) || {};
        if (g.cf) { try { const cs = g.wb.cfStyle(g.si, r, c); if (cs && typeof cs === 'object') s = Object.assign({}, s, cs); } catch (e) { } }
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
    for (const c of out.charts || []) {
      // grafik taslağı (küçültülmüş; gerçek boyut kutunun «Boyut» ayarındadır)
      const w = 320, h = Math.max(150, Math.min(240, Math.round(w * (c.spec.h || 300) / (c.spec.w || 480))));
      const cv = el('canvas', { class: 'xb-pv-chart', role: 'img', 'aria-label': 'Grafik taslağı', 'data-type': c.spec.type, 'data-series': c.data.series.length, 'data-xy': c.xy ? '1' : '0', style: { width: w + 'px', height: h + 'px' } });
      pvBox.append(el('div', { class: 'xb-pv-w xb-pv-cw' }, el('div', { class: 'xb-pv-cap', text: `Grafik taslağı → ${c.sheet} ${c.anchor}` + (c.spec.title ? ` · «${c.spec.title}»` : '') }), cv));
      const dark = document.documentElement.classList.contains('dark');
      try { G.XC.draw(cv, Object.assign({}, c.spec, { w, h }), c.data, dark ? { bg: '#18181b', fg: '#e4e4e7', muted: '#a1a1aa', grid: '#3f3f46' } : null); } catch (e) { console.warn(e); }
    }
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
  // ---------- tablo vurgusu: imlecin / seçili kutunun parçası (ve aynı adımın öteki parçaları) tabloda kutunun rengiyle ----------
  // host.marks('xb', [...]) — klasik: ızgaranın önizleme katmanı (formül yardımcısıyla ortak), modern: hücre sınıfı.
  // Motorun ön izleme kaydı (rec.rows / rec.cells, yazılacak hücreler) varsa o kullanılır; yoksa (büyük tablo, ön izleme
  // istekle) kutu metnindeki sütun adları / harfleri / adresler. Büyük aralıklar tek çerçeve (hücre hücre değil).
  const MKC = { sel: '#2563eb', out: '#7c3aed', act: '#c2410c', agg: '#0f766e', fn: '#15803d', fx: '#15803d', raw: '#71717a' };
  function mkColor(cls) { let v = ''; try { v = getComputedStyle(root).getPropertyValue('--xb-' + cls).trim(); } catch (e) { v = ''; } return /^#[0-9a-f]{6}$/i.test(v) ? v : (MKC[cls] || '#2563eb'); }
  function scheduleMarks() { if (!host.marks) return; clearTimeout(S.mkT); S.mkT = setTimeout(paintMarks, 120); }
  function clearMarks() {
    clearTimeout(S.mkT); strip.querySelectorAll('.xb-lit').forEach(x => x.classList.remove('xb-lit'));
    if (host.marks && S.marked) { S.marked = false; try { host.marks('xb', null); } catch (e) { } }
  }
  function focusBoxIdx() {
    const M = S.M; if (!M || !M.steps.length) return null;
    if (S.sel && M.steps[S.sel.s] && M.steps[S.sel.s].boxes[S.sel.b]) return S.sel;
    const p = input.selectionStart == null ? input.value.length : input.selectionStart;
    const i = Math.max(0, Math.min(caretStep(), M.steps.length - 1)), st = M.steps[i]; if (!st || !st.boxes.length) return null;
    let j = 0; st.boxes.forEach((b, k) => { if (b.s <= p) j = k; });
    return { s: i, b: j };
  }
  function runsOf(list) { const v = [...new Set(list)].sort((a, b) => a - b), out = []; for (const x of v) { const L = out[out.length - 1]; if (L && x === L[1] + 1) L[1] = x; else out.push([x, x]); } return out; }
  function capRects(out, cap) {
    if (out.length <= cap) return out;
    const g = { r1: Infinity, c1: Infinity, r2: -1, c2: -1 }; for (const q of out) { g.r1 = Math.min(g.r1, q.r1); g.c1 = Math.min(g.c1, q.c1); g.r2 = Math.max(g.r2, q.r2); g.c2 = Math.max(g.c2, q.c2); }
    return out.slice(0, cap - 1).concat([Object.assign(g, { outline: true })]);
  }
  // [[r, c], …] → dikdörtgenler: sütun başına ardışık satır dizileri, aynı dizili komşu sütunlar birleşir
  function rectsOf(cells) {
    const byC = new Map(); for (const [r, c] of cells) { if (!byC.has(c)) byC.set(c, []); byC.get(c).push(r); }
    const out = []; let prev = null;
    for (const c of [...byC.keys()].sort((a, b) => a - b)) {
      const runs = runsOf(byC.get(c)), key = runs.map(x => x[0] + '-' + x[1]).join(',');
      if (prev && prev.key === key && prev.c2 === c - 1) { prev.c2 = c; prev.rects.forEach(g => { g.c2 = c; }); continue; }
      prev = { key, c2: c, rects: runs.map(([r1, r2]) => ({ r1, r2, c1: c, c2: c })) }; out.push(...prev.rects);
    }
    return capRects(out, 240);
  }
  function rowRects(rows, c1, c2) { return capRects(runsOf(rows).map(([r1, r2]) => ({ r1, r2, c1, c2 })), 240); }
  // kutu metnindeki adresler (F2, B2:D4, Sayfa2!A1) ve sütun adları / harfleri (Tutar, `Birim Fiyat`, K)
  function textRefs(text, T, wb, si) {
    const cols = [], cells = [], used = [];
    const s = String(text || '').replace(/"(?:[^"\\]|\\.)*"/g, m => ' '.repeat(m.length));
    const reA = /(?:('(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!)?(?<![\p{L}\p{N}_])(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?(?![\p{L}\p{N}_])/gu;
    let m;
    while ((m = reA.exec(s))) {
      const sh = m[1] ? m[1].replace(/^'|'$/g, '').replace(/''/g, "'") : null, k = sh ? wb.sheetIndex(sh) : si;
      const a = XF().parseAddr(m[2].replace(/\$/g, '')), b = m[3] ? XF().parseAddr(m[3].replace(/\$/g, '')) : a;
      if (a && b && k >= 0) cells.push({ si: k, r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) });
      used.push([m.index, m.index + m[0].length]);
    }
    const reW = /`([^`]+)`|([\p{L}_][\p{L}\p{N}_]*)/gu;
    while ((m = reW.exec(s))) {
      if (used.some(u => m.index >= u[0] && m.index < u[1])) continue;
      const n = m[1] || m[2];
      if (!m[1] && (isKw(fold(n)) || EN.has(fold(n)) || EN_X.has(fold(n)) || LOGIC_L.has(n) || CONSTS.has(n) || COLOR_EN.includes(fold(n)))) continue;
      let c = T.byKey ? T.byKey.get(norm(n)) : undefined;
      if (c == null && /^[A-Z]{1,3}$/.test(n)) c = XF().colIndex(n);
      if (c != null && c >= 0 && !cols.includes(c)) cols.push(c);
    }
    return { cols, cells };
  }
  function boxMarks(i, j, strong) {
    const st = S.M.steps[i], b = st && st.boxes[j]; if (!b || b.kind === 'raw') return [];
    const ctx = srcCtx(i) || S.ctx; if (!ctx || !ctx.T || !ctx.wb) return [];
    const wb = ctx.wb, si = ctx.si, T = ctx.T, shName = wb.sheets[si] ? wb.sheets[si].name : '';
    let K = KIND[b.kind] || ['?', 'raw']; if (b.kind === 'to' && b.appendTo) K = ['Sona ekle', 'out'];
    const color = mkColor(K[1]), r1 = T.start, r2 = Math.max(T.start, T.dataLast);
    const recs = S.recs && S.recText === input.value ? S.recs.filter(r => r.step === i || (r.step == null && S.M.steps.length === 1)) : [];
    const out = [], w = strong ? 2.5 : 1.5;
    const push = (g, o) => out.push(Object.assign({ si: g.si != null ? g.si : si, r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2, color, width: w, dash: !!strong, fill: strong ? '24' : '12' }, o || {}));
    const ref = textRefs(b.text, T, wb, si);
    const colsOf = () => ref.cols.forEach(c => push({ r1, r2, c1: c, c2: c }));
    const rowsRec = recs.find(r => r.rows && r.rows.length && (!r.sheet || lower(r.sheet) === lower(shName)));
    const cellRec = recs.find(r => r.cells && r.cells.length && (r.kind === 'color' || r.kind === 'del'));
    const wRec = recs.find(r => r.kind === 'write' && r.cells && r.cells.length);
    if (['if', 'rows', 'choose', 'all', 'unique', 'sort', 'top', 'bottom', 'frows', 'from'].includes(b.kind)) {
      if (rowsRec && T.c1 >= T.c0) rowRects(rowsRec.rows.map(r => r - 1), T.c0, T.c1).forEach(g => push(g, { head: false, dash: false, width: 1, fill: strong ? '22' : '10' }));
      colsOf(); ref.cells.forEach(g => push(g));
    } else if (b.kind === 'color' || b.kind === 'del') {
      if (cellRec) rectsOf(cellRec.cells).forEach(g => push(g, { fill: '33', head: false }));
      else if (rowsRec && T.c1 >= T.c0) rowRects(rowsRec.rows.map(r => r - 1), T.c0, T.c1).forEach(g => push(g, { head: false }));
      else { colsOf(); ref.cells.forEach(g => push(g)); }
    } else if (['to', 'new', 'fto', 'name', 'link', 'append'].includes(b.kind)) {
      const tsi = wRec && wRec.target ? wb.sheetIndex(wRec.target) : si;
      if (wRec && tsi >= 0 && b.kind === 'name' && wRec.header != null) { const cs = runsOf(wRec.cells.map(q => q[1])); cs.forEach(([c1, c2]) => push({ si: tsi, r1: wRec.header - 1, r2: wRec.header - 1, c1, c2 }, { fill: '33' })); }
      else if (wRec && tsi >= 0) rectsOf(wRec.cells).forEach(g => push(Object.assign(g, { si: tsi }), { fill: '30', head: false }));
      else { ref.cells.forEach(g => push(g)); colsOf(); }
    } else { colsOf(); ref.cells.forEach(g => push(g)); }
    if (strong && out.length) { const t = b.text.replace(/\s+/g, ' ').trim(); out[out.length - 1].label = K[0] + ': ' + (t.length > 34 ? t.slice(0, 32) + '…' : t); }
    return out;
  }
  function paintMarks() {
    clearTimeout(S.mkT);
    if (!host.marks) return;
    strip.querySelectorAll('.xb-lit').forEach(x => x.classList.remove('xb-lit'));
    if (!S.open || S.compact || defMode || !S.M || !clean(input.value).trim()) { clearMarks(); return; }
    const f = focusBoxIdx(); if (!f) { clearMarks(); return; }
    let list = [];
    try {
      S.M.steps[f.s].boxes.forEach((b, j) => { if (j !== f.b) list.push(...boxMarks(f.s, j, false)); });
      list.push(...boxMarks(f.s, f.b, true));   // odaktaki parça en üstte çizilir
    } catch (e) { console.warn('blok vurgusu', e); list = []; }
    if (list.length > 600) list = list.slice(-600);
    const bx = strip.querySelector(`.xb-box[data-s="${f.s}"][data-b="${f.b}"]`); if (bx && list.length) bx.classList.add('xb-lit');
    if (list.length) { S.marked = true; try { host.marks('xb', list); } catch (e) { } } else clearMarks();
  }
  function detach() {
    close();
    input.removeEventListener('input', onInput); input.removeEventListener('keydown', onKey, true);
    input.removeEventListener('keyup', onCaret); input.removeEventListener('click', onCaret); input.removeEventListener('select', onCaret);
    input.removeEventListener('focus', onFocus); input.removeEventListener('blur', onBlur);
    G.removeEventListener('keydown', onRunKey, true);
    G.removeEventListener('blur', blurGuard, true); G.removeEventListener('resize', onWin); G.removeEventListener('scroll', onWin, true);
    kOff(); root.remove(); if (tog) tog.remove();
  }
  const api = {
    el: root,
    update() { refresh(true); },
    open() { S.dismissed = false; open(); },
    close, toggle, detach,
    // kutu görünümü kullanılıyor (kutu odakta / tablodan seçiliyor): uygulama çubuk metnini etkin hücreyle değiştirmesin
    busy() { const a = document.activeElement; return S.open && (!!S.kDrag || (!!a && stepsBox.contains(a))); },
    preview: force => runPreview(!!force),
    // düzeltme şeridi değişti: hata satırı / hata şeridi yeniden çizilir
    paintErr() { if (!S.open) return; renderErr(); if (S.compact) fillCbar(); requestAnimationFrame(place); },
    // testler ve hata ayıklama için salt okunur durum
    state() {
      const M = S.M || { mode: 'command', steps: [], errors: [] };
      return { open: S.open, pinned: S.pinned, auto: S.auto, mode: defMode ? 'def' : M.mode, text: input.value, tr: !!M.tr, curStep: S.curStep, sel: S.sel,
        compact: S.compact,
        kutu: S.K ? { mode: S.K.mode, cmd: S.K.cmd, fn: S.K.fn ? S.K.fn.en : null, choose: !!S.K.choose, ready: !!S.K.ready, next: S.K.next ? S.K.next.k : null, slots: S.K.slots.map(o => ({ k: o.k, kw: o.kw, req: o.req, type: o.type, many: o.many, filled: !!o.filled, items: o.items.map(x => x.text) })) } : null, kAct: S.kAct,
        steps: M.steps.map(s => ({ err: s.err, boxes: s.boxes.map(b => ({ kind: b.kind, text: b.text, word: b.word, err: b.err || null, hoist: !!b.hoist })) })), errors: (M.errors || []).map(e => e.msg),
        counts: S.counts.slice(), pv: S.pv ? { ok: S.pv.ok, kind: S.pv.kind, headline: S.pv.headline, error: S.pv.error, count: S.pv.count, steps: S.pv.steps || null, notes: S.pv.notes.slice(), charts: (S.pv.charts || []).map(c => ({ type: c.spec.type, title: c.spec.title || '', series: c.data.series.length, points: c.data.labels.length, xy: c.xy, anchor: c.anchor, sheet: c.sheet })), grid: !!S.pv.grid, pick: S.pv.pick ? { total: S.pv.pick.info.total, nums: S.pv.pick.nums.slice(), step: S.pv.pick.step } : null } : null, pvPending: pvBox.classList.contains('xb-busy') };
    }
  };
  paintHead();
  return api;
}

G.XBLOK = { attach, parseLine, build, buildText, cloneM, OPS, splitCond, parseClause, genClause, genCond, quoteVal, identRef, sheetRef, rowsText, cardInfo, CARD_OF, titleRef, normPos, srcText, parseRangeText, version: 2 };
})(typeof window !== 'undefined' ? window : globalThis);
