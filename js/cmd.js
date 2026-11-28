// Excello özel komut dili motoru: def (sade Python alt kümesi) + komut satırı (new, rows, if, choose, append…)
// DOM'a dokunmaz. formula.js ve model.js'ten sonra yüklenir; G.XCMD olarak açılır.
(function (G) {
'use strict';
const X = G.XF, XM = G.XM;
const KC = X.MAXC;
const key = (r, c) => r * KC + c;
const kr = k => Math.floor(k / KC), kc = k => k % KC;

// ================= Metin yardımcıları =================
const FOLD = { 'ı': 'i', 'ş': 's', 'ğ': 'g', 'ü': 'u', 'ö': 'o', 'ç': 'c', 'â': 'a', 'î': 'i', 'û': 'u' };
// Türkçe harf ve büyük/küçük harf duyarsız karşılaştırma anahtarı
function fold(s) { return String(s == null ? '' : s).trim().toLocaleLowerCase('tr-TR').replace(/[ışğüöçâîû]/g, ch => FOLD[ch]).replace(/̇/g, ''); }
// Ad eşleşmesi: ayrıca boşluk ↔ _
function norm(s) { return fold(s).replace(/[\s_]+/g, '_'); }
const lcTR = s => String(s).toLocaleLowerCase('tr-TR');
function cleanText(s) { return String(s == null ? '' : s).replace(/[“”„″«»]/g, '"').replace(/[‘’‚′]/g, "'").replace(/ /g, ' ').replace(/→/g, '->'); }
function lev(a, b) {
  if (a === b) return 0; const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = []; for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
function closest(name, cands) {
  const n = norm(name); if (!n) return null; let best = null, bd = Infinity;
  for (const c of cands) {
    if (c == null || c === '') continue; const cn = norm(c); if (cn === n) continue;
    let d = lev(n, cn); if (n.length >= 3 && (cn.startsWith(n) || n.startsWith(cn))) d = Math.min(d, 1);
    if (d < bd) { bd = d; best = c; }
  }
  return best != null && bd <= Math.max(1, Math.ceil(n.length / 3)) ? best : null;
}
function hint(name, cands) { const s = closest(name, cands); return s ? `; \`${s}\` mı?` : ''; }

// ================= Hatalar =================
class CmdError extends Error { constructor(msg, extra) { super(msg); this.cmd = true; if (extra) Object.assign(this, extra); } }
const fail = (msg, extra) => { throw new CmdError(msg, extra); };
class SynErr { constructor(msg, pos) { this.msg = msg; this.pos = pos || 0; } }
class DefErr { constructor(line, msg) { this.line = line; this.msg = msg; } }
// Çalışma anı (satır) hatası: hücreye hata kodu olarak yazılır
class RtErr { constructor(code, msg) { this.code = code; this.msg = msg || code; } toString() { return this.code; } }
class Untr extends Error { }
const U = () => { throw new Untr('çevrilemez'); };

// ================= Belirteçlere ayırma =================
const RE_NAME = /^[\p{L}_][\p{L}\p{N}_]*/u;
const OPS2 = ['**', '//', '==', '!=', '<=', '>=', '<>', '&&', '||', '+=', '-=', '*=', '/='];
function lex(src, cmd) {
  const toks = []; let i = 0; const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { i++; continue; }
    if (ch === '#') {
      if (!cmd) break; // yorum
      const m = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9A-Za-z])/.exec(src.slice(i));
      if (m) { toks.push({ t: 'hex', v: m[0], s: i, e: i + m[0].length }); i += m[0].length; continue; }
      throw new SynErr('Renk kodu hatalı (ör. #ffcc00)', i);
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1, s = '';
      while (j < n && src[j] !== ch) { if (src[j] === '\\' && j + 1 < n) { const e = src[j + 1]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e; j += 2; continue; } s += src[j++]; }
      if (j >= n) throw new SynErr('Tırnak kapanmamış', i);
      toks.push({ t: 'str', v: s, s: i, e: j + 1 }); i = j + 1; continue;
    }
    if (ch === '`') { const j = src.indexOf('`', i + 1); if (j < 0) throw new SynErr('` kapanmamış', i); toks.push({ t: 'bq', v: src.slice(i + 1, j), s: i, e: j + 1 }); i = j + 1; continue; }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      toks.push({ t: 'num', v: parseFloat(m[0]), raw: m[0], s: i, e: i + m[0].length }); i += m[0].length; continue;
    }
    const m = RE_NAME.exec(src.slice(i));
    if (m) { toks.push({ t: 'id', v: m[0], s: i, e: i + m[0].length }); i += m[0].length; continue; }
    const two = src.substr(i, 2);
    if (OPS2.includes(two)) { toks.push({ t: 'op', v: two, s: i, e: i + 2 }); i += 2; continue; }
    if ('+-*/%<>=(),:[].&!;'.includes(ch)) { toks.push({ t: 'op', v: ch, s: i, e: i + 1 }); i++; continue; }
    throw new SynErr('Beklenmeyen karakter: ' + ch, i);
  }
  return toks;
}
const tokText = t => !t ? 'satır sonu' : t.t === 'str' ? '"' + t.v + '"' : '`' + (t.raw || t.v) + '`';

// ================= İfade ayrıştırıcı =================
// Sözcük işleçleri büyük/küçük harfe duyarlı (Python gibi; ayrıca TAMAMI BÜYÜK): "Not" / "In" sütun adı olabilir
const OPWORDS = ['and', 'or', 'not', 'in', 'is', 'if', 'else', 'elif', 've', 'veya', 'değil', 'return', 'def', 'pass', 'for', 'while'];
const RESERVED = new Set(OPWORDS.concat(OPWORDS.map(w => w.toLocaleUpperCase('tr-TR'))));
const isRes = name => RESERVED.has(name);
const CONSTS = { True: true, False: false, None: null, true: true, false: false, TRUE: true, FALSE: false, null: null, DOĞRU: true, YANLIŞ: false, doğru: true, yanlış: false };
const hasConst = name => Object.prototype.hasOwnProperty.call(CONSTS, name);
class EP {
  constructor(toks, src) { this.t = toks; this.p = 0; this.src = src; }
  peek(k) { return this.t[this.p + (k || 0)]; }
  word(tok, ...ws) { return !!tok && tok.t === 'id' && ws.some(w => tok.v === w || tok.v === w.toLocaleUpperCase('tr-TR')); }
  op(tok, ...os) { return !!tok && tok.t === 'op' && os.includes(tok.v); }
  fail(msg, tok) { throw new SynErr(msg, tok ? tok.s : this.src.length); }
  ternary() {
    const a = this.or();
    if (this.word(this.peek(), 'if')) {
      this.p++; const c = this.or();
      if (!this.word(this.peek(), 'else')) this.fail('`else` eksik (biçim: x if koşul else y)', this.peek());
      this.p++; const b = this.ternary(); return { k: 'tern', c, a, b };
    }
    return a;
  }
  or() { let a = this.and(); while (this.word(this.peek(), 'or', 'veya') || this.op(this.peek(), '||')) { this.p++; a = { k: 'or', a, b: this.and() }; } return a; }
  and() { let a = this.not(); while (this.word(this.peek(), 'and', 've') || this.op(this.peek(), '&&')) { this.p++; a = { k: 'and', a, b: this.not() }; } return a; }
  not() { if (this.word(this.peek(), 'not', 'değil') || this.op(this.peek(), '!')) { this.p++; return { k: 'not', a: this.not() }; } return this.cmp(); }
  cmp() {
    const first = this.add(); const items = [first], ops = [];
    for (;;) {
      const t = this.peek(); let op = null;
      if (this.op(t, '==', '=', '!=', '<>', '<', '<=', '>', '>=')) { op = t.v === '=' ? '==' : t.v === '<>' ? '!=' : t.v; this.p++; }
      else if (this.word(t, 'in')) { op = 'in'; this.p++; }
      else if (this.word(t, 'not') && this.word(this.peek(1), 'in')) { op = 'notin'; this.p += 2; }
      else if (this.word(t, 'is')) { this.p++; if (this.word(this.peek(), 'not')) { this.p++; op = '!='; } else op = '=='; }
      else break;
      ops.push(op); items.push(this.add());
    }
    return ops.length ? { k: 'cmp', ops, items } : first;
  }
  add() { let a = this.mul(); for (;;) { const t = this.peek(); if (this.op(t, '+', '-', '&')) { this.p++; a = { k: 'bin', op: t.v, a, b: this.mul() }; } else return a; } }
  mul() { let a = this.unary(); for (;;) { const t = this.peek(); if (this.op(t, '*', '/', '//', '%')) { this.p++; a = { k: 'bin', op: t.v, a, b: this.unary() }; } else return a; } }
  unary() {
    if (this.op(this.peek(), '-')) { this.p++; return { k: 'neg', a: this.unary() }; }
    if (this.op(this.peek(), '+')) { this.p++; return this.unary(); }
    return this.power();
  }
  power() { const a = this.postfix(); if (this.op(this.peek(), '**')) { this.p++; return { k: 'bin', op: '**', a, b: this.unary() }; } return a; }
  postfix() {
    let a = this.primary();
    while (this.op(this.peek(), '.')) {
      this.p++; const n = this.peek();
      if (!n || n.t !== 'id') this.fail('`.` sonrasında yöntem adı bekleniyor (ör. .upper())', n);
      this.p++;
      if (!this.op(this.peek(), '(')) this.fail(`\`.${n.v}\` için parantez gerekli: .${n.v}()`, this.peek());
      this.p++; a = { k: 'meth', obj: a, name: n.v, args: this.args(')'), s: n.s };
    }
    return a;
  }
  args(close) {
    const out = [];
    if (this.op(this.peek(), close)) { this.p++; return out; }
    for (;;) {
      out.push(this.ternary()); const t = this.peek();
      if (this.op(t, ',')) { this.p++; if (this.op(this.peek(), close)) { this.p++; return out; } continue; }
      if (this.op(t, close)) { this.p++; return out; }
      this.fail(`\`,\` ya da \`${close}\` bekleniyor, ${tokText(t)} geldi`, t);
    }
  }
  primary() {
    const t = this.peek(); if (!t) this.fail('İfade eksik');
    if (t.t === 'num') { this.p++; return { k: 'num', v: t.v }; }
    if (t.t === 'str') { this.p++; return { k: 'str', v: t.v }; }
    if (t.t === 'bq') { this.p++; return { k: 'name', v: t.v, s: t.s }; }
    if (t.t === 'id') {
      if (hasConst(t.v)) { this.p++; return { k: 'const', v: CONSTS[t.v] }; }
      if (isRes(t.v)) this.fail(`\`${t.v}\` burada kullanılamaz`, t);
      this.p++;
      if (this.op(this.peek(), '(')) { this.p++; return { k: 'call', name: t.v, args: this.args(')'), s: t.s }; }
      return { k: 'name', v: t.v, s: t.s };
    }
    if (this.op(t, '(')) {
      this.p++; const e = this.ternary();
      if (this.op(this.peek(), ',')) {
        const items = [e];
        while (this.op(this.peek(), ',')) { this.p++; if (this.op(this.peek(), ')')) break; items.push(this.ternary()); }
        if (!this.op(this.peek(), ')')) this.fail('`)` eksik', this.peek()); this.p++; return { k: 'list', items };
      }
      if (!this.op(this.peek(), ')')) this.fail('`)` eksik', this.peek()); this.p++; return e;
    }
    if (this.op(t, '[')) { this.p++; return { k: 'list', items: this.args(']') }; }
    if (t.t === 'hex') this.fail('Renk kodu burada kullanılamaz', t);
    this.fail('Beklenmeyen: ' + tokText(t), t);
  }
}
function parseExpr(src) {
  const toks = lex(src, false);
  if (!toks.length) throw new SynErr('İfade eksik', 0);
  const P = new EP(toks, src); const e = P.ternary();
  if (P.p < toks.length) { const t = toks[P.p]; throw new SynErr((t.t === 'op' && t.v === '=' ? 'Atama burada olmaz; karşılaştırma için == yazın' : 'Fazla öğe: ' + tokText(t)), t.s); }
  return e;
}

// ================= def ayrıştırıcı =================
function stripComment(s) { let q = null; for (let i = 0; i < s.length; i++) { const ch = s[i]; if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; } if (ch === '"' || ch === "'") q = ch; else if (ch === '#') return s.slice(0, i); } return s; }
function depthOf(s) { let q = null, d = 0; for (let i = 0; i < s.length; i++) { const ch = s[i]; if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; } if (ch === '"' || ch === "'") q = ch; else if (ch === '(' || ch === '[') d++; else if (ch === ')' || ch === ']') d--; } return d; }
function indentOf(s) { let n = 0; for (const ch of s) { if (ch === ' ') n++; else if (ch === '\t') n += 4; else break; } return n; }
// Tırnak/parantez dışındaki ilk ayraç
function splitTop(s, sep) {
  const out = []; let q = null, d = 0, st = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") q = ch; else if (ch === '(' || ch === '[') d++; else if (ch === ')' || ch === ']') d--;
    else if (ch === sep && d === 0) { out.push(s.slice(st, i)); st = i + 1; }
  }
  out.push(s.slice(st)); return out;
}
const RE_PARAM = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const RE_ASSIGN = /^([\p{L}_][\p{L}\p{N}_]*)\s*(\+=|-=|\*=|\/=|=)(?!=)\s*([\s\S]*)$/u;

function exprAt(src, line, col) {
  try { return parseExpr(src); } catch (e) { if (e instanceof SynErr) throw new DefErr(line, e.msg + (col != null ? '' : '')); throw e; }
}
function parseSimple(text, line) {
  const out = [];
  for (let part of splitTop(text, ';')) {
    part = part.trim(); if (!part) continue; let m;
    const w = fold(part.split(/[\s(:]/)[0]);
    if (w === 'return' || w === 'dondur') { const rest = part.replace(/^[\p{L}_]+/u, '').trim(); out.push({ k: 'ret', e: rest ? exprAt(rest, line) : null, line }); continue; }
    if (w === 'pass') { out.push({ k: 'pass', line }); continue; }
    if (w === 'for' || w === 'while') throw new DefErr(line, 'Döngü (for / while) desteklenmiyor; satır satır çalışma zaten otomatik');
    if (w === 'if' || w === 'elif' || w === 'else') throw new DefErr(line, '`' + w + '` kendi satırında olmalı');
    if (w === 'def') throw new DefErr(line, 'def içinde def tanımlanamaz');
    if ((m = RE_ASSIGN.exec(part))) {
      const name = m[1]; if (isRes(name)) throw new DefErr(line, `\`${name}\` değişken adı olamaz`);
      if (!m[3].trim()) throw new DefErr(line, `\`${name} =\` sonrasında değer eksik`);
      let e = exprAt(m[3], line);
      if (m[2] !== '=') e = { k: 'bin', op: m[2][0], a: { k: 'name', v: name }, b: e };
      out.push({ k: 'assign', key: norm(name), name, e, line }); continue;
    }
    out.push({ k: 'expr', e: exprAt(part, line), line });
  }
  return out;
}
function splitHead(text, kw, line) {
  // "if koşul: gövde" → {cond, rest}
  const body = text.replace(/^[\p{L}_]+/u, '');
  const parts = splitTop(body, ':');
  if (parts.length < 2) throw new DefErr(line, `\`${kw}\` satırının sonunda \`:\` eksik`);
  return { cond: parts[0].trim(), rest: parts.slice(1).join(':').trim() };
}
function parseBlock(lines, i, parentIndent) {
  if (i >= lines.length || lines[i].indent <= parentIndent) throw new DefErr(lines[i - 1].line, 'Bu satırın altında girintili (içeri kaydırılmış) gövde bekleniyor');
  const ind = lines[i].indent; const out = [];
  while (i < lines.length && lines[i].indent >= ind) {
    if (lines[i].indent > ind) throw new DefErr(lines[i].line, 'Beklenmeyen girinti');
    const r = parseStmtLine(lines, i, ind); out.push(...r.stmts); i = r.i;
  }
  if (i < lines.length && lines[i].indent > parentIndent) throw new DefErr(lines[i].line, 'Girinti tutarsız (üstteki satırlarla aynı hizada değil)');
  return { stmts: out, i };
}
function parseStmtLine(lines, i, ind) {
  const ln = lines[i], t = ln.text, w = fold(t.split(/[\s(:]/)[0]);
  if (w === 'if') {
    const branches = []; let els = null;
    let h = splitHead(t, 'if', ln.line); if (!h.cond) throw new DefErr(ln.line, '`if` için koşul eksik');
    let body; if (h.rest) { body = parseSimple(h.rest, ln.line); i++; } else { const b = parseBlock(lines, i + 1, ind); body = b.stmts; i = b.i; }
    branches.push({ c: exprAt(h.cond, ln.line), body, line: ln.line });
    while (i < lines.length && lines[i].indent === ind) {
      const l2 = lines[i], w2 = fold(l2.text.split(/[\s(:]/)[0]);
      if (w2 !== 'elif' && w2 !== 'else') break;
      if (els) throw new DefErr(l2.line, '`else` sonrasında `' + w2 + '` olamaz');
      h = splitHead(l2.text, w2, l2.line);
      if (w2 === 'elif' && !h.cond) throw new DefErr(l2.line, '`elif` için koşul eksik');
      if (w2 === 'else' && h.cond) throw new DefErr(l2.line, '`else` koşul almaz; `elif koşul:` yazın');
      let b2; if (h.rest) { b2 = parseSimple(h.rest, l2.line); i++; } else { const b = parseBlock(lines, i + 1, ind); b2 = b.stmts; i = b.i; }
      if (w2 === 'elif') branches.push({ c: exprAt(h.cond, l2.line), body: b2, line: l2.line }); else els = b2;
    }
    return { stmts: [{ k: 'if', branches, els, line: ln.line }], i };
  }
  if (w === 'elif' || w === 'else') throw new DefErr(ln.line, '`' + w + '` öncesinde `if` yok (ya da girintisi farklı)');
  return { stmts: parseSimple(t, ln.line), i: i + 1 };
}
function walkStmts(stmts, fs, fe) {
  for (const s of stmts) {
    if (fs) fs(s);
    if (s.k === 'if') { s.branches.forEach(b => { walkExpr(b.c, fe); walkStmts(b.body, fs, fe); }); if (s.els) walkStmts(s.els, fs, fe); }
    else if (s.e) walkExpr(s.e, fe);
  }
}
function walkExpr(n, f) {
  if (!n || !f) return; f(n);
  switch (n.k) {
    case 'bin': case 'and': case 'or': walkExpr(n.a, f); walkExpr(n.b, f); break;
    case 'neg': case 'not': walkExpr(n.a, f); break;
    case 'tern': walkExpr(n.c, f); walkExpr(n.a, f); walkExpr(n.b, f); break;
    case 'cmp': n.items.forEach(x => walkExpr(x, f)); break;
    case 'call': n.args.forEach(x => walkExpr(x, f)); break;
    case 'meth': walkExpr(n.obj, f); n.args.forEach(x => walkExpr(x, f)); break;
    case 'list': n.items.forEach(x => walkExpr(x, f)); break;
  }
}

function parseDefs(code) {
  code = cleanText(code).replace(/\r\n?/g, '\n');
  const phys = code.split('\n');
  const L = []; let buf = null;
  for (let i = 0; i < phys.length; i++) {
    const raw = phys[i]; let text = stripComment(raw).replace(/\s+$/, '');
    if (buf) { buf.text += ' ' + text.trim(); buf.endLine = i + 1; if (depthOf(buf.text) <= 0 && !/\\$/.test(buf.text)) { L.push(buf); buf = null; } else buf.text = buf.text.replace(/\\$/, ''); continue; }
    if (!text.trim()) continue;
    const item = { line: i + 1, endLine: i + 1, indent: indentOf(raw), text: text.trim() };
    if (depthOf(item.text) > 0 || /\\$/.test(item.text)) { item.text = item.text.replace(/\\$/, ''); buf = item; } else L.push(item);
  }
  if (buf) L.push(buf);
  const defs = {}, errors = [], failed = {}, order = [];
  let i = 0, lastEmpty = false;
  while (i < L.length) {
    const ln = L[i];
    if (!/^def\b/i.test(ln.text)) { errors.push({ line: ln.line, msg: lastEmpty ? 'Fonksiyon gövdesi girintili (içeri kaydırılmış) yazılmalı' : 'Bu satır bir `def` içinde değil (fonksiyon `def Ad(Sütunlar):` ile başlar)' }); i++; lastEmpty = false; continue; }
    let j = i + 1; while (j < L.length && L[j].indent > ln.indent) j++;
    const lines = L.slice(i, j); let name = null;
    try {
      const m = /^def\s+([\p{L}_][\p{L}\p{N}_]*)\s*\(([^()]*)\)\s*(:)?\s*([\s\S]*)$/iu.exec(ln.text);
      if (!m) {
        const nm = /^def\s+([\p{L}_][\p{L}\p{N}_]*)/iu.exec(ln.text); if (nm) name = nm[1];
        throw new DefErr(ln.line, nm ? 'def satırı hatalı; parantez eksik. Örnek: def Toplam(Adet, Fiyat): return Adet * Fiyat' : 'def sonrasında fonksiyon adı bekleniyor (ad = hedef sütun; boşluk yerine _ kullanın)');
      }
      name = m[1];
      if (isRes(name)) throw new DefErr(ln.line, `\`${name}\` fonksiyon adı olamaz`);
      if (!m[3]) throw new DefErr(ln.line, 'def satırının sonunda `:` eksik');
      const params = m[2].trim() ? m[2].split(',').map(s => s.trim()) : [];
      const seen = new Set();
      for (const p of params) {
        if (!p) throw new DefErr(ln.line, 'Parametre listesinde boş öğe var (fazla virgül)');
        if (!RE_PARAM.test(p)) throw new DefErr(ln.line, `Parametre adı hatalı: "${p}" (sütun harfi ya da başlık adı; boşluk yerine _ kullanın)`);
        if (isRes(p)) throw new DefErr(ln.line, `\`${p}\` parametre adı olamaz`);
        if (seen.has(norm(p))) throw new DefErr(ln.line, `\`${p}\` parametresi iki kez yazılmış`); seen.add(norm(p));
      }
      let body;
      if (m[4].trim()) {
        if (lines.length > 1) throw new DefErr(lines[1].line, 'def satırında gövde varken alt satırlara devam edilemez; gövdeyi alt satırlara girintili yazın');
        const w = fold(m[4].trim().split(/[\s(:]/)[0]);
        if (w === 'if') body = parseStmtLine([{ line: ln.line, indent: 1, text: m[4].trim() }], 0, 1).stmts;
        else body = parseSimple(m[4], ln.line);
      } else {
        if (lines.length < 2) throw new DefErr(ln.line, 'Fonksiyonun gövdesi yok (ör. alt satıra girintili `return ...`)');
        body = parseBlock(lines, 1, ln.indent).stmts;
      }
      if (!body.length) throw new DefErr(ln.line, 'Fonksiyonun gövdesi boş');
      const last = lines[lines.length - 1].endLine;
      const d = { name, params, src: phys.slice(ln.line - 1, last).join('\n'), line: ln.line, endLine: last, body };
      const k = norm(name);
      if (defs[k] || order.some(o => norm(o) === k)) errors.push({ line: ln.line, msg: `\`${name}\` iki kez tanımlı; bu (son) tanım geçerli` });
      order.push(name); defs[k] = d; delete failed[k];
      lastEmpty = false;
    } catch (e) {
      if (!(e instanceof DefErr)) throw e;
      errors.push({ line: e.line, msg: (name ? `\`${name}\`: ` : '') + e.msg });
      if (name) failed[norm(name)] = { line: e.line, msg: e.msg };
      lastEmpty = lines.length === 1 && /:\s*$/.test(ln.text);
    }
    i = j;
  }
  // çağrı denetimi (bilinmeyen fonksiyon / yöntem) — bozuk def'i çağıran da bozuk sayılır
  let changed = true;
  while (changed) {
    changed = false;
    for (const k of Object.keys(defs)) {
      const d = defs[k]; let bad = null;
      walkStmts(d.body, null, n => {
        if (bad) return;
        if (n.k === 'call') { const ck = norm(n.name); if (!defs[ck] && !BUILTINS[fold(n.name)]) bad = failed[ck] ? `\`${n.name}\` fonksiyonunda hata var` : `\`${n.name}\` adında fonksiyon yok` + hint(n.name, Object.values(defs).map(x => x.name).concat(Object.keys(BUILTINS))); }
        else if (n.k === 'meth' && !METHODS[fold(n.name)]) bad = `\`.${n.name}()\` yöntemi tanınmıyor (kullanılabilir: ${Object.keys(METHODS).map(x => '.' + x + '()').join(' ')})`;
      });
      if (bad) { errors.push({ line: d.line, msg: `\`${d.name}\`: ` + bad }); failed[k] = { line: d.line, msg: bad }; delete defs[k]; changed = true; }
    }
  }
  const out = {};
  for (const k of Object.keys(defs)) out[defs[k].name] = defs[k];
  errors.sort((a, b) => a.line - b.line);
  return { defs: out, errors, failed };
}
function defIndex(D) { if (!D._idx) { D._idx = new Map(); for (const n of Object.keys(D.defs)) D._idx.set(norm(n), D.defs[n]); } return D._idx; }
function findDef(D, name) { return defIndex(D).get(norm(name)) || null; }

// ================= Çalışma anı değerleri =================
function isErrV(v) { return v instanceof RtErr || X.isErr(v); }
function chk(v) { if (v instanceof RtErr) throw v; return v; }
function num(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof RtErr) throw v;
  if (Array.isArray(v)) throw new RtErr('#VALUE!', 'Liste sayı değil');
  const s = String(v); const n = X.parseNumLoose(s); if (n != null) return n;
  const d = X.parseDateLoose(s); if (d) return d.v;
  throw new RtErr('#VALUE!', `"${s}" sayı değil`);
}
function text(v) { if (v == null) return ''; if (v instanceof RtErr) throw v; if (Array.isArray(v)) return v.map(text).join(', '); return X.toStr(v); }
function truthy(v) {
  if (v instanceof RtErr) throw v;
  if (v == null || v === false || v === 0 || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}
function numLike(v) { return v == null || typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && (v.trim() === '' || X.parseNumLoose(v) != null)); }
function dateLike(s) { if (typeof s !== 'string' || !/\d/.test(s)) return null; return X.parseDateLoose(s); }
function cleanNum(v) { if (!isFinite(v)) throw new RtErr('#NUM!', 'Sayı sınırların dışında'); return Number.isInteger(v) ? v : +v.toPrecision(15); }
function xround(x, d) { d = Math.trunc(d); const f = Math.pow(10, d); const y = +(Math.abs(x) * f).toPrecision(15); return Math.sign(x) * Math.round(y) / f; }
// + : iki sayı (ya da boş) → toplam; iki metin → birleştirme; metin + sayı → metin sayı gibiyse toplam, değilse
// birleştirme ("Adet: " + Adet → "Adet: 5"; Python'daki hata yerine)
function addV(a, b) {
  chk(a); chk(b);
  if (Array.isArray(a) || Array.isArray(b)) return text(a) + text(b);
  const sa = typeof a === 'string' && a !== '', sb = typeof b === 'string' && b !== '';
  if (!sa && !sb) return num(a) + num(b);
  if (sa && sb) return a + b;
  const str = sa ? a : b, o = sa ? b : a;
  if (o == null || o === '') return str;
  if (X.parseNumLoose(str) != null) return num(a) + num(b);
  return text(a) + text(b);
}
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function arith(op, a, b) {
  const x = num(a), y = num(b);
  switch (op) {
    case '-': return x - y;
    case '*': return x * y;
    case '/': if (y === 0) throw new RtErr('#DIV/0!', 'Sıfıra bölme'); return x / y;
    case '//': if (y === 0) throw new RtErr('#DIV/0!', 'Sıfıra bölme'); return Math.floor(+(x / y).toPrecision(15));
    case '%': if (y === 0) throw new RtErr('#DIV/0!', 'Sıfıra bölme'); return x - y * Math.floor(x / y);
    case '**': { const r = Math.pow(x, y); if (!isFinite(r)) throw new RtErr('#NUM!', 'Üs sonucu geçersiz'); return r; }
  }
  throw new RtErr('#VALUE!');
}
// Karşılaştırma için ortak türe getir: tarih metni ↔ seri sayı, sayı metni ↔ sayı, metin: kırp + harf duyarsız
function coerce(a, b) {
  chk(a); chk(b);
  if (typeof a === 'boolean' && typeof b === 'number') a = a ? 1 : 0;
  if (typeof b === 'boolean' && typeof a === 'number') b = b ? 1 : 0;
  if (typeof a === 'number' && typeof b === 'string') { const d = dateLike(b); if (d) return [d.time ? a : Math.floor(a), d.v]; const n = X.parseNumLoose(b); if (n != null) return [a, n]; }
  if (typeof b === 'number' && typeof a === 'string') { const d = dateLike(a); if (d) return [d.v, d.time ? b : Math.floor(b)]; const n = X.parseNumLoose(a); if (n != null) return [n, b]; }
  if (typeof a === 'string' && typeof b === 'string') { const da = dateLike(a), db = dateLike(b); if (da && db) return [da.v, db.v]; return [fold(a), fold(b)]; }
  if (a == null || a === '') a = typeof b === 'number' ? 0 : typeof b === 'boolean' ? false : '';
  if (b == null || b === '') b = typeof a === 'number' ? 0 : typeof a === 'boolean' ? false : '';
  if (typeof a === 'string') a = fold(a); if (typeof b === 'string') b = fold(b);
  return [a, b];
}
const rank = v => typeof v === 'number' ? 1 : typeof v === 'string' ? 2 : typeof v === 'boolean' ? 3 : 0;
function cmpV(op, a0, b0) {
  if (op === 'in' || op === 'notin') { const r = inV(a0, b0); return op === 'in' ? r : !r; }
  const [a, b] = coerce(a0, b0);
  const ra = rank(a), rb = rank(b);
  const c = ra !== rb ? ra - rb : a < b ? -1 : a > b ? 1 : 0;
  switch (op) { case '==': return ra === rb && c === 0; case '!=': return !(ra === rb && c === 0); case '<': return c < 0; case '<=': return c <= 0; case '>': return c > 0; case '>=': return c >= 0; }
  return false;
}
function inV(a, b) {
  chk(a); chk(b);
  if (Array.isArray(b)) return b.some(x => cmpV('==', a, x));
  if (b == null) return false;
  return fold(text(b)).includes(fold(text(a)));
}
function numsOf(args) {
  const out = [];
  const add = v => { if (Array.isArray(v)) return v.forEach(add); if (v instanceof RtErr) throw v; if (typeof v === 'number') out.push(v); else if (typeof v === 'boolean') out.push(v ? 1 : 0); else if (typeof v === 'string' && v.trim() !== '') { const n = X.parseNumLoose(v); if (n != null) out.push(n); } };
  args.forEach(add); return out;
}
function ymdOf(v) {
  if (typeof v === 'string') { const d = X.parseDateLoose(v); if (d) v = d.v; }
  const n = Math.floor(num(v)); const dt = X.serialToDate(n);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}
const BUILTINS = {
  round: { a: [1, 2], fn: a => xround(num(a[0]), a.length > 1 ? num(a[1]) : 0) },
  abs: { a: [1, 1], fn: a => Math.abs(num(a[0])) },
  min: { a: [1, 255], fn: a => { const n = numsOf(a); return n.length ? Math.min(...n) : 0; } },
  max: { a: [1, 255], fn: a => { const n = numsOf(a); return n.length ? Math.max(...n) : 0; } },
  sum: { a: [1, 255], fn: a => numsOf(a).reduce((s, x) => s + x, 0) },
  len: { a: [1, 1], fn: a => Array.isArray(a[0]) ? a[0].length : text(a[0]).length },
  str: { a: [1, 1], fn: a => text(a[0]) },
  int: { a: [1, 1], fn: a => Math.trunc(num(a[0])) },
  float: { a: [1, 1], fn: a => num(a[0]) },
  year: { a: [1, 1], fn: a => ymdOf(a[0]).y },
  month: { a: [1, 1], fn: a => ymdOf(a[0]).m },
  day: { a: [1, 1], fn: a => ymdOf(a[0]).d },
  today: { a: [0, 0], fn: () => Math.floor(X.nowSerial()) },
  date: { a: [3, 3], fn: a => X.ymdToSerial(num(a[0]), num(a[1]), num(a[2])) },
  avg: { a: [1, 255], fn: a => { const n = numsOf(a); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : 0; } },
  product: { a: [1, 255], fn: a => { const n = numsOf(a); return n.length ? n.reduce((s, x) => s * x, 1) : 0; } },
  datestr: { a: [1, 1], fn: a => { const v = a[0]; if (v == null || v === '') return ''; const d = ymdOf(v); return pad2(d.d) + '.' + pad2(d.m) + '.' + d.y; } }
};
const METHODS = {
  upper: { a: 0, fn: s => text(s).toLocaleUpperCase('tr-TR') },
  lower: { a: 0, fn: s => lcTR(text(s)) },
  strip: { a: 0, fn: s => text(s).trim() },
  lstrip: { a: 0, fn: s => text(s).replace(/^\s+/, '') },
  rstrip: { a: 0, fn: s => text(s).replace(/\s+$/, '') },
  title: { a: 0, fn: s => lcTR(text(s)).replace(/(^|[^\p{L}])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase('tr-TR')) },
  startswith: { a: 1, fn: (s, p) => lcTR(text(s)).startsWith(lcTR(text(p))) },
  endswith: { a: 1, fn: (s, p) => lcTR(text(s)).endsWith(lcTR(text(p))) },
  replace: { a: 2, fn: (s, x, y) => text(s).split(text(x)).join(text(y)) }
};
function normOut(v) {
  if (v instanceof RtErr) return v;
  if (typeof v === 'number') return cleanNum(v);
  if (Array.isArray(v)) return new RtErr('#VALUE!', 'Liste hücreye yazılamaz');
  if (v === undefined) return null;
  return v;
}

// ================= Tablo algılama =================
const filled = c => !!c && (c.f != null || (c.v != null && c.v !== ''));
const SUMRE = /^(SUM|AVERAGE|COUNTA|COUNT|MIN|MAX)\(\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)\)$/;
// İlk dolu satır başlıktır (dolu hücrelerinin hepsi metinse); veri, başlığın altından ilk tamamen boş satıra kadar sürer.
// Sütunlarının üstünü toplayan formül (SUM(D2:D15) vb.) içeren satırlar özet satırıdır, veri sayılmaz.
function table(wb, si) {
  const sh = wb.sheets[si];
  const T = { si, hr: -1, c0: 0, c1: -1, cols: [], start: 0, last: -1, dataLast: -1, rows: [], rowSet: new Set(), summary: new Map(), byKey: new Map(), types: new Map() };
  if (!sh) return T;
  let r0 = Infinity;
  for (const [k, c] of sh.cells) if (filled(c)) { const r = kr(k); if (r < r0) r0 = r; }
  if (r0 === Infinity) return T;
  const d = wb.dims(si);
  const rowCells = r => { const out = []; for (let c = 0; c < d.cols; c++) if (filled(sh.cells.get(key(r, c)))) out.push(c); return out; };
  const allText = (r, cs) => cs.every(c => { const v = wb.value(si, r, c); return typeof v === 'string' && v.trim() !== ''; });
  let hr = r0, hc = rowCells(r0);
  if (hc.length === 1) { // başlık üstünde tek hücrelik tablo adı olabilir
    for (let r = r0 + 1; r <= r0 + 3; r++) { const cs = rowCells(r); if (!cs.length) continue; if (cs.length >= 2 && allText(r, cs)) { hr = r; hc = cs; } break; }
  }
  // sütunlar: ilk dolu hücreden başlayıp boş (başlıksız ve altı boş) sütuna kadar bitişik alan
  const colHas = c => { if (filled(sh.cells.get(key(hr, c)))) return true; for (let r = hr + 1; r <= hr + 20; r++) if (filled(sh.cells.get(key(r, c)))) return true; return false; };
  let c0 = hc[0]; while (c0 > 0 && colHas(c0 - 1)) c0--;
  let c1 = c0; while (c1 + 1 < KC && colHas(c1 + 1)) c1++;
  const hcIn = hc.filter(c => c >= c0 && c <= c1);
  const isHdr = hcIn.length > 0 && allText(hr, hcIn);
  const dataStart = isHdr ? hr + 1 : hr;
  T.hr = isHdr ? hr : -1; T.c0 = c0; T.c1 = c1; T.start = dataStart;
  for (let c = c0; c <= c1; c++) {
    const h = isHdr ? wb.value(si, hr, c) : null;
    const header = h == null || X.isErr(h) ? '' : String(h).trim();
    T.cols.push({ index: c, letter: X.colName(c), header });
    if (header && !T.byKey.has(norm(header))) T.byKey.set(norm(header), c);
  }
  const rowFilled = new Set(), sumCand = [];
  for (const [k, cell] of sh.cells) {
    const cc = kc(k); if (cc < c0 || cc > c1 || !filled(cell)) continue;
    const r = kr(k); rowFilled.add(r);
    if (cell.f != null && cell.f.length < 40) { const m = SUMRE.exec(cell.f); if (m && m[2] === m[4] && X.colIndex(m[2]) === cc && +m[5] <= r) sumCand.push({ r, c: cc, fn: m[1] }); }
  }
  let r = dataStart; while (rowFilled.has(r)) r++;
  T.last = r - 1;
  for (const s of sumCand) if (s.r >= dataStart && s.r <= T.last) { if (!T.summary.has(s.r)) T.summary.set(s.r, new Map()); T.summary.get(s.r).set(s.c, s.fn); }
  for (let rr = dataStart; rr <= T.last; rr++) if (!T.summary.has(rr)) { T.rows.push(rr); T.rowSet.add(rr); }
  T.dataLast = T.rows.length ? T.rows[T.rows.length - 1] : (isHdr ? hr : dataStart - 1);
  return T;
}
function colType(wb, T, c) {
  if (T.types.has(c)) return T.types.get(c);
  let n = 0, s = 0, b = 0, dt = 0, k = 0;
  for (const r of T.rows) {
    if (k >= 40) break; const v = wb.value(T.si, r, c); if (v == null || v === '') continue; k++;
    if (typeof v === 'number') { n++; const nf = wb.numFmt ? wb.numFmt(T.si, r, c) : null; if (nf && X.isDateFormat(nf)) dt++; }
    else if (typeof v === 'string') s++; else if (typeof v === 'boolean') b++;
  }
  const ty = !k ? 'any' : dt > k / 2 ? 'date' : n === k ? 'num' : s === k ? 'text' : b === k ? 'bool' : 'any';
  T.types.set(c, ty); return ty;
}
function isLetterRef(name, wb, T) {
  if (/^[A-Z]{1,2}$/.test(name) || /^[a-z]$/.test(name)) return true;
  if (/^[A-Z]{3}$/.test(name)) { const ci = X.colIndex(name); return ci < KC && ci <= Math.max(T.c1 + 1, wb.dims(T.si).cols); }
  return false;
}
// Başlık önce, sonra sütun harfi; bulunamazsa -1
function resolveIn(wb, T, name) {
  if (name == null) return -1; name = String(name).trim(); if (!name) return -1;
  const k = norm(name); if (T.byKey.has(k)) return T.byKey.get(k);
  if (isLetterRef(name, wb, T)) return X.colIndex(name);
  return -1;
}
const headerNames = T => T.cols.map(c => c.header).filter(Boolean);
function colLabel(T, c) { const x = T.cols.find(o => o.index === c); return x && x.header ? x.header : X.colName(c); }
function mustCol(wb, T, name, where) {
  const c = resolveIn(wb, T, name);
  if (c >= 0) return c;
  const sh = wb.sheets[T.si].name;
  if (T.hr < 0 && !isLetterRef(name, wb, T)) fail(`${where}: «${sh}» sayfasında başlık satırı yok; \`${name}\` yerine sütun harfi yazın (A, B, …)`);
  fail(`${where}: \`${name}\` sütunu bulunamadı` + hint(name, headerNames(T)));
}
function readCell(wb, si, r, c) {
  const v = wb.value(si, r, c);
  if (X.isErr(v)) return new RtErr(v.code, 'Hücrede hata: ' + v.code);
  return v;
}

// ================= Derleyici (yorumlayıcı kapanışları) =================
const OPS_LIMIT = 200000;
function makeEnv(wb, si, D) { return { wb, si, T: table(wb, si), D, cache: new Map(), ops: 0 }; }
function compileDef(env, d) {
  const k = norm(d.name); if (env.cache.has(k)) return env.cache.get(k);
  const comp = { d, name: d.name, params: d.params, paramCols: d.params.map(p => { const c = resolveIn(env.wb, env.T, p); return c >= 0 ? c : null; }), cols: new Set(), run: null };
  env.cache.set(k, comp);
  const locals = new Set(d.params.map(norm));
  walkStmts(d.body, s => { if (s.k === 'assign') locals.add(s.key); }, null);
  const sc = { locals, cols: comp.cols, where: `\`${d.name}\`` };
  let body;
  try { body = compileBlock(env, d.body, sc); }
  catch (e) { env.cache.delete(k); throw e; }
  const pk = d.params.map(norm), wb = env.wb, si = env.si;
  comp.run = (args, r, depth) => {
    if (depth > 60) throw new RtErr('#DÖNGÜ!', `\`${d.name}\` kendini durmadan çağırıyor (sonsuz özyineleme)`);
    if (++env.ops > OPS_LIMIT) throw new RtErr('#DÖNGÜ!', 'İşlem sınırı aşıldı (döngü olabilir)');
    const fr = { v: Object.create(null), r, depth, ret: null };
    for (let i = 0; i < pk.length; i++) {
      let v;
      if (args && i < args.length) v = args[i];
      else { const c = comp.paramCols[i]; if (c == null) throw new RtErr('#NAME?', `\`${d.name}\`: \`${d.params[i]}\` sütunu yok`); v = readCell(wb, si, r, c); }
      fr.v[pk[i]] = v;
    }
    return body(fr) ? fr.ret : null;
  };
  return comp;
}
function compileBlock(env, stmts, sc) {
  const fs = stmts.map(s => compileStmt(env, s, sc));
  if (fs.length === 1) return fs[0];
  return fr => { for (let i = 0; i < fs.length; i++) if (fs[i](fr)) return true; return false; };
}
function compileStmt(env, s, sc) {
  try {
    switch (s.k) {
      case 'ret': case 'expr': { if (!s.e) return fr => { fr.ret = null; return true; }; const f = compileExpr(env, s.e, sc); return fr => { fr.ret = f(fr); return true; }; }
      case 'assign': { const f = compileExpr(env, s.e, sc), k = s.key; return fr => { fr.v[k] = f(fr); return false; }; }
      case 'pass': return () => false;
      case 'if': {
        const br = s.branches.map(b => ({ c: compileExpr(env, b.c, sc), body: compileBlock(env, b.body, sc) }));
        const els = s.els ? compileBlock(env, s.els, sc) : null;
        return fr => { for (let i = 0; i < br.length; i++) if (truthy(br[i].c(fr))) return br[i].body(fr); return els ? els(fr) : false; };
      }
    }
  } catch (e) {
    if (e && e.cmd && !e.located && s.line) { e.message = `${sc.where} (satır ${s.line}): ` + e.message; e.located = true; }
    throw e;
  }
  throw new CmdError('Bilinmeyen deyim');
}
function compileExpr(env, n, sc) {
  const wb = env.wb, si = env.si;
  const C = x => compileExpr(env, x, sc);
  switch (n.k) {
    case 'num': case 'str': case 'const': { const v = n.v; return () => v; }
    case 'name': {
      const k = norm(n.v);
      if (sc.locals && sc.locals.has(k)) return fr => { const v = fr.v[k]; if (v === undefined) throw new RtErr('#NAME?', `\`${n.v}\` henüz bir değer almadı`); return v; };
      const c = resolveIn(wb, env.T, n.v);
      if (c < 0) {
        if (env.T.hr < 0 && !isLetterRef(n.v, wb, env.T)) fail(`\`${n.v}\` bulunamadı (sayfada başlık satırı yok; sütun harfi kullanın)`);
        fail(`\`${n.v}\` bulunamadı` + hint(n.v, headerNames(env.T).concat(sc.locals ? [...sc.locals] : [])));
      }
      sc.cols.add(c);
      return fr => readCell(wb, si, fr.r, c);
    }
    case 'neg': { const a = C(n.a); return fr => -num(a(fr)); }
    case 'not': { const a = C(n.a); return fr => !truthy(a(fr)); }
    case 'and': { const a = C(n.a), b = C(n.b); return fr => truthy(a(fr)) && truthy(b(fr)); }
    case 'or': { const a = C(n.a), b = C(n.b); return fr => truthy(a(fr)) || truthy(b(fr)); }
    case 'tern': { const c = C(n.c), a = C(n.a), b = C(n.b); return fr => truthy(c(fr)) ? a(fr) : b(fr); }
    case 'bin': {
      const a = C(n.a), b = C(n.b), op = n.op;
      if (op === '+') return fr => addV(a(fr), b(fr));
      if (op === '&') return fr => text(a(fr)) + text(b(fr));
      return fr => arith(op, a(fr), b(fr));
    }
    case 'cmp': {
      const items = n.items.map(C), ops = n.ops;
      if (ops.length === 1) { const a = items[0], b = items[1], op = ops[0]; return fr => cmpV(op, a(fr), b(fr)); }
      return fr => { let left = items[0](fr); for (let i = 0; i < ops.length; i++) { const right = items[i + 1](fr); if (!cmpV(ops[i], left, right)) return false; left = right; } return true; };
    }
    case 'list': { const items = n.items.map(C); return fr => items.map(f => f(fr)); }
    case 'meth': {
      const m = METHODS[fold(n.name)];
      if (!m) fail(`\`.${n.name}()\` yöntemi tanınmıyor`);
      if (n.args.length !== m.a) fail(`\`.${n.name}()\` ${m.a} değer alır`);
      const o = C(n.obj), as = n.args.map(C);
      return fr => m.fn(o(fr), ...as.map(f => f(fr)));
    }
    case 'call': {
      const d = findDef(env.D, n.name);
      if (d) {
        const callee = compileDef(env, d), as = n.args.map(C);
        if (as.length > d.params.length) fail(`\`${d.name}\` en çok ${d.params.length} değer alır`);
        if (!as.length) { const miss = d.params.filter((p, i) => callee.paramCols[i] == null); if (miss.length) fail(`\`${d.name}()\` değersiz çağrıldı ama \`${miss[0]}\` sütunu bulunamadı` + hint(miss[0], headerNames(env.T))); }
        for (const c of callee.cols) sc.cols.add(c); callee.paramCols.forEach(c => { if (c != null) sc.cols.add(c); });
        return fr => callee.run(as.length ? as.map(f => f(fr)) : null, fr.r, (fr.depth || 0) + 1);
      }
      const b = BUILTINS[fold(n.name)];
      if (!b) {
        const fx = env.D.failed && env.D.failed[norm(n.name)];
        if (fx) fail(`\`${n.name}\` fonksiyonunda hata var (satır ${fx.line}): ${fx.msg}`);
        const ex = X.lookupFn(n.name) ? ` (Excel fonksiyonu; burada \`round abs min max sum avg product len str int float year month day today date datestr\` kullanılabilir)` : '';
        fail(`\`${n.name}\` adında fonksiyon yok` + (ex || hint(n.name, Object.keys(env.D.defs).concat(Object.keys(BUILTINS)))));
      }
      if (n.args.length < b.a[0] || n.args.length > b.a[1]) fail(`\`${n.name}\` ${b.a[0] === b.a[1] ? b.a[0] : b.a[0] + '–' + b.a[1]} değer alır`);
      const as = n.args.map(C);
      return fr => b.fn(as.map(f => chkArg(f(fr))));
    }
  }
  fail('Bilinmeyen ifade');
}
const chkArg = v => { if (v instanceof RtErr) throw v; return v; };
// Komut koşulu (if) / argüman: adlar sütun, çağrılar def
function compileRowExpr(env, ast, where) {
  const sc = { locals: null, cols: new Set(), where };
  let f;
  try { f = compileExpr(env, ast, sc); } catch (e) { if (e && e.cmd && !e.located) { e.message = where + ': ' + e.message; e.located = true; } throw e; }
  return { f, cols: sc.cols };
}

// ================= Excel formülüne çeviri =================
const TT = (p, ty, atom) => ({ p, ty: ty || 'any', atom: !!atom });
const litT = (s, ty) => TT([s], ty, true);
const par = e => e.atom ? e.p : ['(', ...e.p, ')'];
function fnT(name, args, ty) { const p = [name + '(']; args.forEach((a, i) => { if (i) p.push(','); p.push(...a.p); }); p.push(')'); return TT(p, ty, true); }
const binT = (a, op, b, ty) => TT([...par(a), op, ...par(b)], ty, false);
function numStr(v) { if (!isFinite(v)) U(); const s = String(v); return s.replace('e+', 'E+').replace('e-', 'E-'); }
function strT(s) { return litT('"' + String(s).replace(/"/g, '""') + '"', 'text'); }
function dateT(d) { if (d.time) U(); const dt = X.serialToDate(d.v); return litT(`DATE(${dt.getUTCFullYear()},${dt.getUTCMonth() + 1},${dt.getUTCDate()})`, 'date'); }
const dateLit = n => n && n.k === 'str' ? dateLike(n.v) : null;
function refT(env, c) { return TT([{ c }], colType(env.wb, env.T, c), true); }
function mixTy(a, b) { return a === b ? a : a === 'none' ? b : b === 'none' ? a : 'any'; }
function size(e) { if (e.p.length > 3000) U(); return e; }
function trExpr(env, n, sc) {
  const tr = x => size(trExpr(env, x, sc));
  switch (n.k) {
    case 'num': return litT(numStr(n.v), 'num');
    case 'str': return strT(n.v);
    case 'const': return n.v === true ? litT('TRUE', 'bool') : n.v === false ? litT('FALSE', 'bool') : litT('""', 'none');
    case 'name': { const k = norm(n.v); if (sc.vars.has(k)) return sc.vars.get(k); if (sc.locals && sc.locals.has(k)) U(); const c = resolveIn(env.wb, env.T, n.v); if (c < 0) U(); return refT(env, c); }
    case 'neg': return TT(['-', ...par(tr(n.a))], 'num', false);
    case 'not': return fnT('NOT', [tr(n.a)], 'bool');
    case 'and': case 'or': { const items = []; const flat = x => { if (x.k === n.k) { flat(x.a); flat(x.b); } else items.push(tr(x)); }; flat(n); return fnT(n.k.toUpperCase(), items, 'bool'); }
    case 'tern': { const c = tr(n.c), a = tr(n.a), b = tr(n.b); return fnT('IF', [c, a, b], mixTy(a.ty, b.ty)); }
    case 'bin': {
      const a = tr(n.a), b = tr(n.b);
      switch (n.op) {
        case '+': if (a.ty === 'text' || b.ty === 'text') return binT(a, '&', b, 'text'); return binT(a, '+', b, a.ty === 'date' || b.ty === 'date' ? 'date' : 'num');
        case '&': return binT(a, '&', b, 'text');
        case '-': return binT(a, '-', b, a.ty === 'date' && b.ty !== 'date' ? 'date' : 'num');
        case '*': case '/': return binT(a, n.op, b, 'num');
        case '**': return binT(a, '^', b, 'num');
        case '%': return fnT('MOD', [a, b], 'num');
        case '//': return fnT('FLOOR', [binT(a, '/', b, 'num'), litT('1', 'num')], 'num');
      }
      return U();
    }
    case 'cmp': { const ps = []; for (let i = 0; i < n.ops.length; i++) ps.push(cmpPairT(env, n.ops[i], n.items[i], n.items[i + 1], sc)); return ps.length === 1 ? ps[0] : fnT('AND', ps, 'bool'); }
    case 'call': {
      const d = findDef(env.D, n.name);
      if (d) {
        const k = norm(d.name); if (sc.stack.has(k)) U();
        const callee = compileDef(env, d);
        if (n.args.length > d.params.length) U();
        const pt = d.params.map((p, i) => i < n.args.length ? tr(n.args[i]) : (callee.paramCols[i] != null ? refT(env, callee.paramCols[i]) : U()));
        return trBody(env, d, pt, new Set([...sc.stack, k]));
      }
      const b = fold(n.name), A = n.args;
      const listArgs = () => A.length === 1 && A[0].k === 'list' ? A[0].items : A;
      switch (b) {
        case 'round': return fnT('ROUND', [tr(A[0]), A[1] ? tr(A[1]) : litT('0', 'num')], 'num');
        case 'abs': return fnT('ABS', [tr(A[0])], 'num');
        case 'min': case 'max': case 'sum': { const as = listArgs(); if (!as.length) U(); return fnT(b.toUpperCase(), as.map(tr), 'num'); }
        case 'len': if (A[0].k === 'list') return litT(String(A[0].items.length), 'num'); return fnT('LEN', [tr(A[0])], 'num');
        case 'str': { const a = tr(A[0]); return TT([...par(a), '&""'], 'text', false); }
        case 'int': return fnT('TRUNC', [tr(A[0])], 'num');
        case 'float': return fnT('VALUE', [tr(A[0])], 'num');
        case 'year': case 'month': case 'day': { const dl = dateLit(A[0]); return fnT(b.toUpperCase(), [dl ? dateT(dl) : tr(A[0])], 'num'); }
        case 'today': return litT('TODAY()', 'date');
        case 'date': return fnT('DATE', A.map(tr), 'date');
        case 'avg': { const as = listArgs(); if (!as.length) U(); return fnT('IFERROR', [fnT('AVERAGE', as.map(tr), 'num'), litT('0', 'num')], 'num'); }
        case 'product': { const as = listArgs(); if (!as.length) U(); return fnT('PRODUCT', as.map(tr), 'num'); }
        case 'datestr': { const dl = dateLit(A[0]); const x = dl ? dateT(dl) : tr(A[0]); const t2 = fnT('TEXT', [fnT('DAY', [x]), litT('"00"')], 'text'), t3 = fnT('TEXT', [fnT('MONTH', [x]), litT('"00"')], 'text');
          return fnT('IF', [binT(x, '=', litT('""'), 'bool'), litT('""', 'text'), TT([...t2.p, '&"."&', ...t3.p, '&"."&', ...fnT('YEAR', [x]).p], 'text', false)], 'text'); }
      }
      return U();
    }
    case 'meth': {
      const o = tr(n.obj), A = n.args.map(tr);
      switch (fold(n.name)) {
        case 'upper': return fnT('UPPER', [o], 'text');
        case 'lower': return fnT('LOWER', [o], 'text');
        case 'strip': return fnT('TRIM', [o], 'text');
        case 'title': return fnT('PROPER', [o], 'text');
        case 'startswith': return binT(fnT('LEFT', [o, fnT('LEN', [A[0]])]), '=', A[0], 'bool');
        case 'endswith': return binT(fnT('RIGHT', [o, fnT('LEN', [A[0]])]), '=', A[0], 'bool');
        case 'replace': return fnT('SUBSTITUTE', [o, A[0], A[1]], 'text');
      }
      return U();
    }
  }
  return U();
}
const XOP = { '==': '=', '!=': '<>', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };
function cmpPairT(env, op, an, bn, sc) {
  const tr = x => trExpr(env, x, sc);
  if (op === 'in' || op === 'notin') {
    let e;
    if (bn.k === 'list') { const ors = bn.items.map(it => cmpPairT(env, '==', an, it, sc)); e = !ors.length ? litT('FALSE', 'bool') : ors.length === 1 ? ors[0] : fnT('OR', ors, 'bool'); }
    else e = fnT('ISNUMBER', [fnT('SEARCH', [tr(an), tr(bn)])], 'bool');
    return op === 'notin' ? fnT('NOT', [e], 'bool') : e;
  }
  const da = dateLit(an), db = dateLit(bn);
  let a, b;
  if (db && !da) { a = tr(an); if (a.ty === 'text') b = tr(bn); else { a = fnT('INT', [a], 'num'); b = dateT(db); } }
  else if (da && !db) { b = tr(bn); if (b.ty === 'text') a = tr(an); else { b = fnT('INT', [b], 'num'); a = dateT(da); } }
  else { a = tr(an); b = tr(bn); }
  return binT(a, XOP[op], b, 'bool');
}
function trStmts(env, stmts, i, sc) {
  for (; i < stmts.length; i++) {
    const s = stmts[i];
    if (s.k === 'assign') { const v = size(trExpr(env, s.e, sc)); sc = Object.assign({}, sc, { vars: new Map(sc.vars).set(s.key, v) }); continue; }
    if (s.k === 'ret' || s.k === 'expr') return s.e ? trExpr(env, s.e, sc) : litT('""', 'none');
    if (s.k === 'pass') continue;
    if (s.k === 'if') {
      const rest = stmts.slice(i + 1);
      const parts = s.branches.map(b => ({ c: trExpr(env, b.c, sc), v: trStmts(env, b.body.concat(rest), 0, sc) }));
      let e = trStmts(env, (s.els || []).concat(rest), 0, sc);
      for (let j = parts.length - 1; j >= 0; j--) e = size(fnT('IF', [parts[j].c, parts[j].v, e], mixTy(parts[j].v.ty, e.ty)));
      return e;
    }
    U();
  }
  return litT('""', 'none');
}
function trBody(env, d, ptpls, stack) {
  const vars = new Map(); d.params.forEach((p, i) => vars.set(norm(p), ptpls[i]));
  const locals = new Set(); walkStmts(d.body, s => { if (s.k === 'assign') locals.add(s.key); }, null);
  return trStmts(env, d.body, 0, { vars, stack, locals });
}
// def'in satıra göreli formül kalıbı; çevrilemezse null
function translateFn(env, comp, argAsts) {
  try {
    const d = comp.d; let pt;
    const rowSc = { vars: new Map(), stack: new Set([norm(d.name)]) };
    if (argAsts && argAsts.length) { if (argAsts.length > d.params.length) return null; pt = d.params.map((p, i) => i < argAsts.length ? trExpr(env, argAsts[i], rowSc) : (comp.paramCols[i] != null ? refT(env, comp.paramCols[i]) : U())); }
    else pt = d.params.map((p, i) => comp.paramCols[i] != null ? refT(env, comp.paramCols[i]) : U());
    const t = trBody(env, d, pt, new Set([norm(d.name)]));
    if (render(t, 0).length > 8000) return null;
    return t;
  } catch (e) { if (e instanceof Untr) return null; throw e; }
}
function render(t, r) { let s = ''; const rn = r + 1; for (const x of t.p) s += typeof x === 'string' ? x : X.colName(x.c) + rn; return s; }

// ================= Komut satırı ayrıştırıcı =================
// Anahtar kelimeler (fold edilmiş biçim → asıl ad). Türkçe karşılıklar yalnız blok başında anahtar kelime sayılır.
const KW = {
  rows: 'rows', wot: 'wot', without: 'wot', haric: 'wot', only: 'only', sadece: 'only', yalniz: 'only',
  all: 'all', tumu: 'all', hepsi: 'all', if: 'if', eger: 'if', new: 'new', yeni: 'new', to: 'to',
  copy: 'copy', kopyala: 'copy', duplicate: 'duplicate', cogalt: 'duplicate', choose: 'choose', sec: 'choose', ara: 'choose',
  append: 'append', ekle: 'append', color: 'color', colour: 'color', renk: 'color', boya: 'color',
  del: 'del', delete: 'del', sil: 'del', move: 'move', tasi: 'move', list: 'list', listele: 'list', goster: 'list',
  sum: 'sum', topla: 'sum', avg: 'avg', average: 'avg', ortalama: 'avg', count: 'count', say: 'count', min: 'min', max: 'max'
};
const CANON = new Set(['rows', 'wot', 'only', 'all', 'if', 'new', 'to', 'copy', 'duplicate', 'choose', 'append', 'color', 'del', 'move', 'list', 'sum', 'avg', 'count', 'min', 'max', 'without', 'delete', 'colour', 'average']);
const LOGIC_W = ['and', 'or', 'not', 'in', 'is', 've', 'veya', 'değil'];
const LOGIC = new Set(LOGIC_W.concat(LOGIC_W.map(w => w.toLocaleUpperCase('tr-TR'))));
const MOVE_DIRS = { up: 'up', yukari: 'up', down: 'down', asagi: 'down', left: 'left', sol: 'left', right: 'right', sag: 'right' };
const POS_END = new Set(['end', 'son', 'last', 'bottom', 'sona']), POS_START = new Set(['start', 'bas', 'first', 'top', 'basa']);
const AGG = { sum: ['SUM', 'Toplam'], avg: ['AVERAGE', 'Ortalama'], count: ['COUNTA', 'Sayı'], min: ['MIN', 'En küçük'], max: ['MAX', 'En büyük'] };
const COLORS = {
  red: '#ffc7ce', kirmizi: '#ffc7ce', green: '#c6efce', yesil: '#c6efce', blue: '#cfe2ff', mavi: '#cfe2ff',
  yellow: '#fff2a8', sari: '#fff2a8', orange: '#ffd8a8', turuncu: '#ffd8a8', purple: '#e5d4f7', mor: '#e5d4f7',
  pink: '#fbd3e9', pembe: '#fbd3e9', gray: '#e2e3e5', grey: '#e2e3e5', gri: '#e2e3e5', white: '#ffffff', beyaz: '#ffffff',
  none: null, yok: null, temizle: null, kaldir: null
};
const kwOf = t => t && t.t === 'id' ? KW[fold(t.v)] || null : null;
const isCanon = t => t && t.t === 'id' && CANON.has(fold(t.v));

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
function mergeCalls(tk, src) {
  const out = [];
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i], nx = tk[i + 1];
    if (t.t === 'id' && nx && nx.t === 'op' && nx.v === '(' && nx.s === t.e && !isCanon(t) && !LOGIC.has(t.v) && !hasConst(t.v)) {
      let d = 0, j = i + 1;
      for (; j < tk.length; j++) { if (tk[j].t === 'op' && (tk[j].v === '(' || tk[j].v === '[')) d++; else if (tk[j].t === 'op' && (tk[j].v === ')' || tk[j].v === ']')) { d--; if (!d) break; } }
      if (j >= tk.length) throw new SynErr(`\`${t.v}(\` parantezi kapanmamış`, nx.s);
      out.push({ t: 'call', v: t.v, s: t.s, e: tk[j].e, argSrc: src.slice(nx.e, tk[j].s), argOff: nx.e, inner: tk.slice(i + 2, j) });
      i = j; continue;
    }
    out.push(t);
  }
  return out;
}
function segment(tk, src, errs) {
  const blocks = []; let i = 0;
  const err = (msg, t) => errs.push({ msg, s: t ? t.s : src.length, e: t ? t.e : src.length });
  // a, b and c listesi
  const list = (required, b) => {
    const items = []; let expect = true;
    while (i < tk.length) {
      const t = tk[i];
      if (expect) {
        if (t.t === 'id' || t.t === 'str' || t.t === 'bq' || t.t === 'num') {
          if (t.t === 'id' && (items.length || !required ? kwOf(t) : isCanon(t))) break;
          items.push({ v: t.t === 'num' ? t.raw : t.v, s: t.s, e: t.e }); expect = false; i++; continue;
        }
        break;
      }
      if (t.t === 'op' && (t.v === ',' || t.v === '&')) { expect = true; i++; continue; }
      if (t.t === 'id' && (fold(t.v) === 'and' || fold(t.v) === 've')) { expect = true; i++; continue; }
      break;
    }
    if (items.length && expect) err(`\`${b.word}\`: ayraçtan sonra ad bekleniyor`, tk[i] || null);
    if (required && !items.length) err(`\`${b.word}\` için en az bir sütun gerekli (ör. ${b.word} A, B)`, b.kwTok);
    return items;
  };
  // sayfa adı: tırnaklı ya da bitişik belirteçler
  const sheetName = b => {
    const t = tk[i];
    if (!t || t.t === 'call' || (t.t === 'id' && kwOf(t) && isCanon(t))) { err(`\`${b.word}\` sonrasında sayfa adı bekleniyor`, t || b.kwTok); return null; }
    if (t.t === 'str' || t.t === 'bq') { i++; return { v: t.v.trim(), s: t.s, e: t.e, quoted: true }; }
    if (t.t !== 'id' && t.t !== 'num') { err(`\`${b.word}\` sonrasında sayfa adı bekleniyor`, t); return null; }
    let j = i; while (j + 1 < tk.length && tk[j + 1].s === tk[j].e && tk[j + 1].t !== 'call' && !(tk[j + 1].t === 'op' && tk[j + 1].v === ',')) j++;
    const s = tk[i].s, e = tk[j].e; i = j + 1;
    return { v: src.slice(s, e), s, e };
  };
    const rowsItems = (t, word) => {
    const items = []; let expect = true;
    while (i < tk.length) {
      const x = tk[i], nx = tk[i + 1];
      if (expect) {
        const f = x.t === 'id' ? fold(x.v) : '';
        if ((f === 'first' || f === 'last' || f === 'ilk' || f === 'son') && nx && nx.t === 'num') { items.push({ type: f === 'first' || f === 'ilk' ? 'first' : 'last', n: nx.v, s: x.s, e: nx.e }); i += 2; expect = false; continue; }
        if (x.t === 'num') {
          const a = x.v; i++;
          if (tk[i] && tk[i].t === 'op' && (tk[i].v === ':' || tk[i].v === '-')) { const sep = tk[i]; i++; if (tk[i] && tk[i].t === 'num' && (sep.v === ':' || tk[i].s === sep.e)) { items.push({ type: 'range', a, b: tk[i].v, s: x.s, e: tk[i].e }); i++; } else if (sep.v === ':') items.push({ type: 'range', a, b: Infinity, s: x.s, e: sep.e }); else { err(`\`${word}\`: aralık sonu eksik (ör. ${word} 5:15)`, sep); } }
          else items.push({ type: 'range', a, b: a, s: x.s, e: x.e });
          expect = false; continue;
        }
        if (x.t === 'op' && x.v === ':' && nx && nx.t === 'num') { items.push({ type: 'range', a: 1, b: nx.v, s: x.s, e: nx.e }); i += 2; expect = false; continue; }
        break;
      }
      if (x.t === 'op' && x.v === ',') { expect = true; i++; continue; }
      if (x.t === 'id' && (fold(x.v) === 'and' || fold(x.v) === 've')) { expect = true; i++; continue; }
      break;
    }
    if (!items.length) err(`\`${word}\` biçimi: ${word} 1: · ${word} 5:15 · ${word} :15 · ${word} 2, 7, 12 · ${word} first 10 · ${word} last 5`, tk[i] || t);
    else if (expect) err(`\`${word}\`: virgülden sonra satır numarası bekleniyor`, tk[i] || null);
    for (const it of items) if (it.type === 'range' && (it.a < 1 || it.b < it.a || it.a % 1 || (isFinite(it.b) && it.b % 1))) err(`\`${word}\`: ${it.a}:${it.b === Infinity ? '' : it.b} geçersiz aralık`, it);
    return items;
  };
  while (i < tk.length) {
    const t = tk[i];
    if (t.t === 'call') { blocks.push({ kw: 'fn', tok: t, s: t.s, e: t.e }); i++; continue; }
    const kw = kwOf(t);
    if (!kw) {
      const prev = blocks[blocks.length - 1];
      if (prev && (prev.kw === 'to' || prev.kw === 'append') && t.t === 'id') err(`\`${t.v}\` anlaşılmadı. Sayfa adında boşluk varsa tırnak içinde yazın: ${prev.word} "${src.slice(prev.name ? prev.name.s : t.s, t.e)}"`, t);
      else if (t.t === 'id') { const s = closest(t.v, Object.keys(KW).filter(k => CANON.has(k))); err(`\`${t.v}\` anlaşılmadı` + (s ? `; \`${s}\` mı?` : ' (komut bir anahtar kelimeyle ya da Fonksiyon() ile başlar)'), t); }
      else err(`Beklenmeyen: ${tokText(t)}`, t);
      i++; continue;
    }
    const b = { kw, word: t.v, kwTok: t, s: t.s, e: t.e }; i++;
    switch (kw) {
      case 'if': {
        const j0 = i; let depth = 0, expect = true;
        while (i < tk.length) {
          const x = tk[i];
          if (depth === 0 && !expect) {
            if (x.t === 'call') break;
            if (x.t === 'id') { if (LOGIC.has(x.v)) { expect = true; i++; continue; } if (KW[fold(x.v)]) break; }
            if (x.t === 'op' && x.v === ',') break;
          }
          if (x.t === 'op') {
            if (x.v === '(' || x.v === '[') { depth++; expect = true; }
            else if (x.v === ')' || x.v === ']') { depth--; expect = false; }
            else if (x.v === '.') expect = true;
            else expect = true;
          } else if (x.t === 'id' && LOGIC.has(x.v)) expect = true;
          else expect = false;
          i++;
        }
        if (i === j0) { err('`if` için koşul gerekli (ör. if Adet > 50)', t); break; }
        b.condS = tk[j0].s; b.condE = tk[i - 1].e; b.e = b.condE; b.condToks = tk.slice(j0, i);
        break;
      }
      case 'wot': case 'only': b.items = list(true, b); break;
      case 'choose': b.items = list(false, b); break;
      case 'list': case 'sum': case 'avg': case 'count': case 'min': case 'max': b.items = list(false, b); break;
      case 'to': case 'append': b.name = sheetName(b); break;
      case 'rows': b.items = rowsItems(t, 'rows'); break;
      case 'move': {
        const x = tk[i], nx = tk[i + 1], f = x && x.t === 'id' ? fold(x.v) : '';
        if (x && (x.t === 'num' || (x.t === 'op' && x.v === ':') || ((f === 'first' || f === 'last' || f === 'ilk' || f === 'son') && nx && nx.t === 'num'))) b.rowItems = rowsItems(t, 'move');
        else if (x && (x.t === 'str' || x.t === 'bq' || (x.t === 'id' && !kwOf(x) && !MOVE_DIRS[f]))) b.colItems = list(false, b);
        const d = tk[i];
        if (d && d.t === 'id' && MOVE_DIRS[fold(d.v)]) { b.dir = { dir: MOVE_DIRS[fold(d.v)], n: 1, s: d.s, e: d.e }; i++; if (tk[i] && tk[i].t === 'num') { b.dir.n = tk[i].v; b.dir.e = tk[i].e; i++; } }
        break;
      }
      case 'color': {
        const x = tk[i];
        if (!x || x.t === 'call' || (x.t === 'id' && isCanon(x) && fold(x.v) !== 'none')) { err('`color` için renk gerekli (ör. color green, color #ffcc00, color none)', t); break; }
        i++;
        let hex;
        if (x.t === 'hex') { let h = x.v.toLowerCase(); if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; hex = h; }
        else { const f = fold(x.v); if (Object.prototype.hasOwnProperty.call(COLORS, f)) hex = COLORS[f]; else { const s = closest(x.v, Object.keys(COLORS)); err(`\`${x.v}\` rengi tanınmıyor` + (s ? `; \`${s}\` mı?` : ' (red green blue yellow orange purple pink gray white, kırmızı yeşil mavi…, #hex, none)'), x); break; } }
        b.value = x.v; b.hex = hex; b.vs = x.s;
        const m = tk[i]; const mf = m && m.t === 'id' ? fold(m.v) : '';
        if (mf === 'row' || mf === 'satir') { b.mode = 'row'; i++; } else if (mf === 'cell' || mf === 'hucre') { b.mode = 'cell'; i++; }
        break;
      }
      case 'copy': { const x = tk[i]; if (x && x.t === 'id' && KW[fold(x.v)] === 'all') { b.all = true; i++; } break; }
    }
    b.e = i > 0 ? Math.max(b.e, tk[i - 1].e) : b.e;
    blocks.push(b);
  }
  return blocks;
}
function emptyStep(index, src, s) { return { index, src, s, fns: [], rows: null, wot: null, only: null, all: false, conds: [], new: false, to: null, copy: false, duplicate: false, choose: null, append: null, color: null, del: false, move: false, list: null, agg: [], spans: [], blocks: [] }; }
function parseStep(src, off, index, errors) {
  const st = emptyStep(index, src, off);
  const E0 = errors.length;
  const errs = [];
  const push = (msg, s, e) => errors.push({ step: index, msg, s: off + (s || 0), e: off + (e == null ? (s || 0) + 1 : e) });
  let tk;
  try { tk = mergeCalls(lex(src, true), src); } catch (e) { if (e instanceof SynErr) { push(e.msg, e.pos); return st; } throw e; }
  const blocks = segment(tk, src, errs);
  for (const e of errs) push(e.msg, e.s, e.e);
  const span = (s, e, type) => st.spans.push({ s: off + s, e: off + e, type });
  let toSpan = null;
  const once = (b, field) => { if (st[field] != null && st[field] !== false) push(`\`${b.word}\` bu adımda iki kez yazılmış`, b.s, b.e); };
  for (const b of blocks) {
    st.blocks.push({ kw: b.kw, word: b.word || (b.tok && b.tok.v), s: off + b.s, e: off + b.e });
    if (b.kw === 'fn') {
      const t = b.tok; span(t.s, t.s + t.v.length, 'fn');
      const args = [];
      if (t.argSrc.trim()) {
        for (const part of splitTop(t.argSrc, ',')) {
          if (!part.trim()) { push(`\`${t.v}(…)\`: boş argüman`, t.s, t.e); continue; }
          try { args.push({ src: part.trim(), ast: parseExpr(part) }); } catch (e) { if (e instanceof SynErr) push(`\`${t.v}(…)\`: ${e.msg}`, t.argOff, t.e); else throw e; }
        }
      }
      st.fns.push({ name: t.v, args, s: off + t.s, e: off + t.e });
      continue;
    }
    span(b.kwTok.s, b.kwTok.e, 'kw');
    switch (b.kw) {
      case 'rows': once(b, 'rows'); st.rows = b.items || []; (b.items || []).forEach(x => span(x.s, x.e, 'num')); break;
      case 'wot': case 'only': st[b.kw] = (st[b.kw] || []).concat((b.items || []).map(x => x.v)); (b.items || []).forEach(x => span(x.s, x.e, 'col')); break;
      case 'all': st.all = true; break;
      case 'if': if (b.condS != null) {
        const cs = src.slice(b.condS, b.condE);
        (b.condToks || []).forEach(x => { if (x.t === 'str') span(x.s, x.e, 'str'); else if (x.t === 'num') span(x.s, x.e, 'num'); else if (x.t === 'call') span(x.s, x.s + x.v.length, 'fn'); else if (x.t === 'id' || x.t === 'bq') span(x.s, x.e, LOGIC.has(x.v) ? 'op' : 'col'); else if (x.t === 'op') span(x.s, x.e, 'op'); });
        try { st.conds.push({ src: cs, ast: parseExpr(cs) }); } catch (e) { if (e instanceof SynErr) push('`if` koşulu: ' + e.msg, b.condS + e.pos, b.condE); else throw e; }
      } break;
      case 'new': once(b, 'new'); st.new = true; break;
      case 'to': once(b, 'to'); if (b.name) { st.to = b.name.v; st.toQuoted = !!b.name.quoted; span(b.name.s, b.name.e, 'sheet'); toSpan = st.spans[st.spans.length - 1]; } break;
      case 'copy': st.copy = true; st.copyAll = !!b.all; break;
      case 'duplicate': st.duplicate = true; break;
      case 'choose': once(b, 'choose'); { const it = b.items || []; const all = !it.length || (it.length === 1 && KW[fold(it[0].v)] === 'all'); st.choose = { all, cols: all ? [] : it.map(x => x.v) }; it.forEach(x => span(x.s, x.e, 'col')); } break;
      case 'append': once(b, 'append'); if (b.name) { st.append = b.name.v; span(b.name.s, b.name.e, 'sheet'); } break;
      case 'color': once(b, 'color'); if (b.value != null) { st.color = { value: b.value, hex: b.hex, mode: b.mode || null }; span(b.vs, b.vs + String(b.value).length, 'color'); } break;
      case 'del': st.del = true; break;
      case 'move': st.move = true;
        if (b.rowItems) { st.moveSrc = { type: 'rows', items: b.rowItems }; b.rowItems.forEach(x => span(x.s, x.e, 'num')); }
        if (b.colItems) { st.moveSrc = { type: 'cols', items: b.colItems.map(x => x.v) }; b.colItems.forEach(x => span(x.s, x.e, 'col')); }
        if (b.dir) { st.moveDir = { dir: b.dir.dir, n: b.dir.n }; span(b.dir.s, b.dir.e, 'kw'); }
        break;
      case 'list': once(b, 'list'); st.list = { cols: (b.items || []).map(x => x.v) }; (b.items || []).forEach(x => span(x.s, x.e, 'col')); break;
      default: if (AGG[b.kw]) { st.agg.push({ kind: b.kw, cols: (b.items || []).map(x => x.v) }); (b.items || []).forEach(x => span(x.s, x.e, 'col')); }
    }
  }
  // move: `to` sonrası sayı / end / start → konum; tırnaklı ya da başka ad → sayfa
  if (st.move) {
    if (st.to != null && !st.toQuoted) {
      const tv = String(st.to).trim(), f = fold(tv);
      if (/^\d+$/.test(tv)) st.toPos = { kind: 'num', n: +tv }; else if (POS_END.has(f)) st.toPos = { kind: 'end' }; else if (POS_START.has(f)) st.toPos = { kind: 'start' };
      if (st.toPos && toSpan) toSpan.type = st.toPos.kind === 'num' ? 'num' : 'kw';
    }
    if (st.moveSrc && st.moveSrc.type === 'rows') { if (st.rows) push('`move` satırları ile `rows` birlikte yazılmış; birini kullanın', 0, src.length); else st.rows = st.moveSrc.items; }
  }
  // birleşim denetimi
  const others = st.fns.length || st.conds.length || st.rows || st.choose || st.append || st.color || st.del || st.move || st.list || st.agg.length || st.new || st.wot || st.only || st.all;
  if (errors.length === E0) {
    if (st.copy && !st.to) push('`copy` için hedef gerekli: copy all to SayfaAdi', 0, src.length);
    if ((st.copy || st.duplicate) && others) push('`copy` / `duplicate` sayfanın tamamını kopyalar; başka blokla birlikte kullanılmaz', 0, src.length);
    if (st.move && !st.to && !st.moveDir) push('`move` için hedef gerekli: move 2 to end · move 5 up · move to Arsiv if …', 0, src.length);
    if (st.move && st.to && st.moveDir) push('`move`: yön (up / down / left / right) ile `to` birlikte yazılmaz', 0, src.length);
    const colMove = st.move && st.moveSrc && st.moveSrc.type === 'cols';
    if (st.moveDir && colMove && (st.moveDir.dir === 'up' || st.moveDir.dir === 'down')) push('Sütun taşırken left / right (sol / sağ) kullanın', 0, src.length);
    if (st.moveDir && !colMove && (st.moveDir.dir === 'left' || st.moveDir.dir === 'right')) push('Satır taşırken up / down (yukarı / aşağı) kullanın', 0, src.length);
    if (colMove && (st.conds.length || st.rows || st.choose || st.fns.length || st.color || st.list || st.agg.length || st.new)) push('Sütun taşıma (move Fiyat to end) tek başına kullanılır', 0, src.length);
    if (st.to && st.list) push('`to` ile `list` birlikte kullanılmaz (list sayfayı değiştirmez)', 0, src.length);
    if (st.del && st.move) push('`move` zaten taşıyıp siler; `del` ile birlikte yazmayın', 0, src.length);
    if (st.append && (st.to || st.new || st.move || st.del)) push('`append` etkin sayfaya ekler; `new` / `to` / `move` / `del` ile birlikte kullanılmaz', 0, src.length);
    if (st.copy && st.duplicate) push('`copy` ile `duplicate` aynı işi yapar; birini yazın', 0, src.length);
  }
  st.spans.sort((a, b) => a.s - b.s);
  return st;
}
function parse(line) {
  line = cleanText(line);
  const steps = [], errors = [];
  const parts = splitSteps(line);
  parts.forEach((p, i) => {
    if (!p.src.trim()) { errors.push({ step: i, msg: parts.length > 1 ? (i ? '`->` sonrasında adım boş' : '`->` öncesinde adım boş') : 'Komut boş', s: p.s, e: p.s }); return; }
    steps.push(parseStep(p.src, p.s, i, errors));
  });
  return { steps, errors };
}
function codeDefsOf(ctx) {
  if (!ctx) return null;
  if (typeof ctx === 'string') return parseDefs(ctx).defs;
  if (ctx.sheets) return parseDefs(ctx.code || '').defs;
  if (ctx.code != null) return parseDefs(ctx.code).defs;
  if (ctx.defs) return ctx.defs;
  return null;
}
// Formül çubuğuna yazılan metin komut mu? (yanlış pozitif vermemeye özen gösterir)
// ctx (isteğe bağlı): Workbook (wb.code + başlıklar kullanılır) ya da def metni ya da {code}/{defs}
function isCommand(text, ctx) {
  if (typeof text !== 'string') return false;
  const t = cleanText(text).trim();
  if (!t || t[0] === '=' || t[0] === "'" || /^def\s/i.test(t) || /^[+\-]?[\d.,\s%₺$€:/-]+$/.test(t)) return false;
  let P; try { P = parse(t); } catch (e) { return false; }
  if (P.errors.length || !P.steps.length) return false;
  const multi = P.steps.length > 1;
  if (!multi && !/[\s(]/.test(t)) return false; // tek kelime
  const defs = codeDefsOf(ctx); const dIdx = defs ? new Set(Object.keys(defs).map(norm)) : null;
  const wb = ctx && ctx.sheets ? ctx : null; let T = null;
  if (wb) { try { T = table(wb, wb.active); } catch (e) { T = null; } }
  const colOk = n => /^[A-Z]{1,3}$/.test(n) || (!!T && resolveIn(wb, T, n) >= 0);
  const sheetOk = n => !!wb && wb.sheetIndex(n) >= 0;
  for (const st of P.steps) {
    const nb = st.blocks.length; let strong = 0, weakOk = true, english = true;
    for (const f of st.fns) {
      if (dIdx) { if (!dIdx.has(norm(f.name))) return false; }
      else { if (X.lookupFn(f.name)) return false; if (f.args.length && nb === 1) return false; }
      strong++;
    }
    for (const b of st.blocks) {
      if (b.kw === 'fn') continue;
      if (!CANON.has(fold(b.word))) english = false;
      switch (b.kw) {
        case 'if': { const a = st.conds[0] && st.conds[0].ast; if (a && (a.k === 'cmp' || a.k === 'and' || a.k === 'or' || a.k === 'not' || a.k === 'call')) strong++; else if (nb === 1) return false; break; }
        case 'color': if (nb === 1 && !multi) return false; strong++; break;
        case 'rows': case 'copy': case 'duplicate': strong++; break;
        case 'move': {
          const ms = st.moveSrc;
          if (!ms && !st.conds.length && !st.rows && !st.choose && !multi) return false;
          if (ms && ms.type === 'cols' && !(ms.items.every(colOk) && (st.toPos || st.moveDir || (st.to && colOk(st.to))))) return false;
          strong++; break;
        }
        case 'to': if (nb === 1 && !sheetOk(st.to)) return false; strong++; break;
        case 'append': if (nb === 1 && !sheetOk(st.append)) return false; strong++; break;
        case 'choose': if (CANON.has(fold(b.word)) || (st.choose && !st.choose.all && st.choose.cols.every(colOk))) strong++; else weakOk = false; break;
        case 'wot': case 'only': if (!(st[b.kw] || []).every(colOk)) weakOk = false; break;
        case 'list': if (!st.list.cols.every(colOk)) weakOk = false; else if (st.list.cols.length) strong++; break;
        default: if (AGG[b.kw]) { const a = st.agg.find(x => x.kind === b.kw); if (a && a.cols.length) { if (a.cols.every(colOk)) strong++; else weakOk = false; } }
      }
    }
    if (!weakOk) return false;
    if (strong) continue;
    if (nb >= 2 && english) continue;
    if (multi && nb >= 1) continue;
    return false;
  }
  return true;
}

// ================= Yürütme yardımcıları =================
function same(a, b) {
  const ea = isErrV(a), eb = isErrV(b); if (ea || eb) return ea && eb;
  if (a === '') a = null; if (b === '') b = null;
  if (a == null || b == null) return a == null && b == null;
  if (typeof a === 'number' && typeof b === 'number') return a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  return a === b;
}
function applyRows(T, items) {
  const set = new Set(), R = T.rows;
  for (const it of items) {
    if (it.type === 'first') R.slice(0, it.n).forEach(r => set.add(r));
    else if (it.type === 'last') R.slice(Math.max(0, R.length - it.n)).forEach(r => set.add(r));
    else for (const r of R) { const n = r + 1; if (n >= it.a && n <= it.b) set.add(r); }
  }
  return R.filter(r => set.has(r));
}
const copyStyle = c => c && c.s ? Object.assign({}, c.s) : null;
const outVal = v => X.isErr(v) ? v.code : v === undefined ? null : v;
function rowsData(wb, si, rows, cols) { return rows.map(r => cols.map(c => ({ v: outVal(wb.value(si, r, c)), s: copyStyle(wb.cell(si, r, c)) }))); }
function sheetNames(wb) { return wb.sheets.map(s => s.name); }
function findSheet(wb, name, where) { const i = wb.sheetIndex(String(name).trim()); if (i < 0) fail(`${where}: «${name}» sayfası yok` + hint(name, sheetNames(wb))); return i; }
function checkSheetName(name) {
  name = String(name || '').trim();
  if (!name) fail('Sayfa adı boş olamaz');
  if (name.length > 31) fail(`«${name}» sayfa adı 31 karakterden uzun`);
  if (/[\\/?*[\]:]/.test(name)) fail(`«${name}» sayfa adında \\ / ? * [ ] : kullanılamaz`);
  return name;
}
function uniqueSheetName(wb, base) { if (wb.sheetIndex(base) < 0) return base; let i = 2; while (wb.sheetIndex(base + ' ' + i) >= 0) i++; return base + ' ' + i; }
function createSheet(ctx, name, at) {
  const wb = ctx.wb; name = checkSheetName(name);
  wb.snapList(); const s = new XM.Sheet(name);
  if (at == null || at >= wb.sheets.length) wb.sheets.push(s); else wb.sheets.splice(at, 0, s);
  wb.ver++; return wb.sheets.indexOf(s);
}
function pickCols(wb, T, st, base) {
  let cols = base || T.cols.map(c => c.index);
  if (st.only && st.only.length) { const o = st.only.map(n => mustCol(wb, T, n, '`only`')); cols = base ? cols.filter(c => o.includes(c)) : o; }
  if (st.wot && st.wot.length) { const w = new Set(st.wot.map(n => mustCol(wb, T, n, '`wot`'))); cols = cols.filter(c => !w.has(c)); }
  cols = [...new Set(cols)];
  if (!cols.length) fail('Seçilecek sütun kalmadı (`only` / `wot` hepsini dışladı)');
  return cols;
}
function filterRows(env, cs, rows) {
  if (!cs.length) return rows;
  return rows.filter(r => { env.ops = 0; try { for (const c of cs) if (!truthy(c.f({ r, depth: 0 }))) return false; return true; } catch (e) { if (e instanceof RtErr) return false; throw e; } });
}
function refreshSummaries(wb, si) {
  const T = table(wb, si); if (!T.rows.length) return;
  const a = T.rows[0] + 1, b = T.rows[T.rows.length - 1] + 1;
  for (const [r, m] of T.summary) for (const [c, fn] of m) {
    const L = X.colName(c), f = `${fn}(${L}${a}:${L}${b})`, cell = wb.cell(si, r, c);
    if (cell && cell.f !== f) wb.patchCell(si, r, c, { f });
  }
}
// Hedef sayfanın sonuna satır ekler (başlıklar örtüşüyorsa ada göre, yoksa konuma göre)
function appendData(ctx, ti, headers, data, hstyles) {
  const wb = ctx.wb, T = table(wb, ti), out = { rows: [], dropped: [], created: false };
  if (!T.cols.length) {
    let r0 = 0;
    if (headers.some(h => h)) { headers.forEach((h, j) => wb.setCell(ti, 0, j, { v: h, s: (hstyles && hstyles[j]) || { b: true } })); r0 = 1; }
    data.forEach((row, i) => row.forEach((x, j) => { if (x.v != null || x.s) wb.setCell(ti, r0 + i, j, { v: x.v, s: x.s }); }));
    out.rows = data.map((_, i) => r0 + i); out.created = true; return out;
  }
  let map;
  const byName = headers.map(h => h ? T.byKey.get(norm(h)) : undefined);
  if (T.hr >= 0 && byName.some(x => x != null)) { map = byName; headers.forEach((h, j) => { if (byName[j] == null) out.dropped.push(h || X.colName(j)); }); }
  else {
    map = headers.map((h, j) => j < T.cols.length ? T.cols[j].index : T.c1 + 1 + (j - T.cols.length));
    if (T.hr >= 0) headers.forEach((h, j) => { if (j >= T.cols.length && h) wb.setCell(ti, T.hr, map[j], { v: h, s: (hstyles && hstyles[j]) || null }); });
  }
  const sumRows = [...T.summary.keys()].filter(r => r > T.dataLast).sort((a, b) => a - b);
  let at = T.last + 1;
  if (sumRows.length && data.length) { at = sumRows[0]; wb.shift(ti, 'r', at, data.length); }
  const lastData = T.rows.length ? T.rows[T.rows.length - 1] : -1;
  const mapped = new Set(map.filter(c => c != null));
  const fillCols = lastData >= 0 ? T.cols.map(c => c.index).filter(c => !mapped.has(c) && (wb.cell(ti, lastData, c) || {}).f != null) : [];
  data.forEach((row, i) => {
    const r = at + i;
    row.forEach((x, j) => { const c = map[j]; if (c == null) return; if (x.v != null || x.s) wb.setCell(ti, r, c, { v: x.v, s: x.s }); });
    for (const c of fillCols) { const s0 = wb.cell(ti, lastData, c); wb.setCell(ti, r, c, { f: X.shiftFormula(s0.f, r - lastData, 0), s: s0.s }); }
    out.rows.push(r);
  });
  if (sumRows.length) refreshSummaries(wb, ti);
  return out;
}
// Satırları toplu siler; formül başvurularını düzeltir (az sayıda blokta model.shift kullanılır)
function deleteRows(wb, si, rows) {
  rows = [...new Set(rows)].sort((a, b) => a - b); if (!rows.length) return;
  const runs = []; for (const r of rows) { const l = runs[runs.length - 1]; if (l && r === l.at + l.n) l.n++; else runs.push({ at: r, n: 1 }); }
  if (runs.length <= 25) { for (let i = runs.length - 1; i >= 0; i--) wb.shift(si, 'r', runs[i].at, -runs[i].n); return; }
  wb.begin();
  try {
    const sh = wb.sheets[si], name = sh.name, del = rows;
    wb.sheets.forEach((_, i) => wb.snapSheet(i));
    const below = r => { let lo = 0, hi = del.length; while (lo < hi) { const m = (lo + hi) >> 1; if (del[m] < r) lo = m + 1; else hi = m; } return lo; };
    const isDel = r => { const i = below(r); return i < del.length && del[i] === r; };
    const nr = r => r - below(r);
    const firstKept = r => { while (isDel(r)) r++; return r; };
    const lastKept = r => { while (r >= 0 && isDel(r)) r--; return r; };
    const remap = (f, home) => {
      let toks; try { toks = X.tokenize(f); } catch (e) { return f; }
      let ch = false; const hits = t => (t.sheet == null ? home : t.sheet) === name;
      for (let k = 0; k < toks.length; k++) {
        const t = toks[k], nx = toks[k + 1], nx2 = toks[k + 2];
        if (t.t === 'ref' && nx && nx.t === ':' && nx2 && nx2.t === 'ref' && hits(t)) {
          const lo = Math.min(t.r, nx2.r), hi = Math.max(t.r, nx2.r), a = firstKept(lo), b = lastKept(hi);
          if (a > b) { toks.splice(k, 3, { t: 'refErr' }); ch = true; continue; }
          const na = nr(a), nb = nr(b); if (na !== lo || nb !== hi) ch = true;
          if (t.r <= nx2.r) { t.r = na; nx2.r = nb; } else { t.r = nb; nx2.r = na; }
          k += 2; continue;
        }
        if (t.t === 'ref' && hits(t)) { if (isDel(t.r)) { toks[k] = { t: 'refErr' }; ch = true; } else { const n2 = nr(t.r); if (n2 !== t.r) { t.r = n2; ch = true; } } }
        else if (t.t === 'rows' && hits(t)) { const a = firstKept(t.r1), b = lastKept(t.r2); if (a > b) toks[k] = { t: 'refErr' }; else { t.r1 = nr(a); t.r2 = nr(b); } ch = true; }
      }
      return ch ? X.serialize(toks, 'en') : f;
    };
    wb.sheets.forEach(s => { for (const c of s.cells.values()) if (c.f != null) c.f = remap(c.f, s.name); for (const rule of s.cf) if (rule.type === 'formula' && rule.formula) rule.formula = remap(rule.formula, s.name); });
    const moved = new Map(); for (const [k, c] of sh.cells) { const r = kr(k); if (isDel(r)) continue; moved.set(key(nr(r), kc(k)), c); } sh.cells = moved;
    const mvObj = o => { const out = {}; for (const k in o) { const p = +k; if (!isDel(p)) out[nr(p)] = o[k]; } return out; };
    const mvSet = s => new Set([...s].filter(p => !isDel(p)).map(nr));
    sh.rowH = mvObj(sh.rowH); sh.hiddenR = mvSet(sh.hiddenR); sh.filterR = mvSet(sh.filterR);
    const adj = o => { const a = firstKept(o.r1), b = lastKept(o.r2); if (a > b) return false; o.r1 = nr(a); o.r2 = nr(b); return true; };
    sh.merges = sh.merges.filter(m => adj(m) && (m.r2 > m.r1 || m.c2 > m.c1));
    sh.cf = sh.cf.filter(x => adj(x.range)); sh.dv = sh.dv.filter(x => adj(x.range)); sh.charts = sh.charts.filter(x => !x.range || adj(x.range));
    sh.images = (sh.images || []).filter(im => !isDel(im.row)).map(im => Object.assign({}, im, { row: nr(im.row) }));
    if (sh.filter && !adj(sh.filter)) sh.filter = null;
    wb.ver++;
  } finally { wb.end(); }
}
function lookupDef(ctx, name) {
  const d = findDef(ctx.D, name); if (d) return d;
  const fx = ctx.D.failed[norm(name)];
  if (fx) fail(`\`${name}\` fonksiyonunda hata var (satır ${fx.line}): ${fx.msg}`);
  return null;
}
function createColumn(ctx, si, name) {
  const wb = ctx.wb, T = table(wb, si);
  if (T.hr < 0) fail(`\`${name}\` sütunu yok ve «${wb.sheets[si].name}» sayfasında başlık satırı yok; hedef olarak sütun harfi yazın (ör. def E(…))`);
  const c = T.cols.length ? T.c1 + 1 : 0, label = String(name).replace(/_/g, ' ');
  const left = T.cols.length ? wb.cell(si, T.hr, T.c1) : null;
  wb.setCell(si, T.hr, c, { v: label, s: copyStyle(left) });
  wb.ver++;
  ctx.res.messages.push(`«${label}» sütunu açıldı (${X.colName(c)} sütunu).`);
  return c;
}
function runFn(ctx, env, fi, rows) {
  const wb = ctx.wb, si = ctx.si;
  const comp = compileDef(env, fi.d);
  let argFns = null;
  if (fi.args.length) {
    if (fi.args.length > comp.params.length) fail(`\`${fi.name}\` en çok ${comp.params.length} değer alır`);
    argFns = fi.args.map(a => compileRowExpr(env, a.ast, `\`${fi.name}(…)\``).f);
  }
  const miss = comp.params.filter((p, i) => comp.paramCols[i] == null && !(argFns && i < argFns.length));
  if (miss.length) fail(`\`${fi.name}\`: \`${miss[0]}\` sütunu bulunamadı` + hint(miss[0], headerNames(env.T)));
  const tc = fi.col, n = rows.length;
  if (!n) { ctx.res.messages.push(`${fi.name}: çalışacak satır yok.`); return { changed: [], mode: null }; }
  const vals = new Array(n); let errs = 0, firstErr = null;
  for (let i = 0; i < n; i++) {
    const r = rows[i]; env.ops = 0;
    try { const args = argFns ? argFns.map(f => f({ r, depth: 0 })) : null; vals[i] = normOut(comp.run(args, r, 0)); }
    catch (e) { if (e instanceof RtErr) { vals[i] = e; errs++; if (!firstErr) firstErr = { e, r }; } else throw e; }
  }
  const oldV = rows.map(r => wb.value(si, r, tc));
  const tpl = translateFn(env, comp, fi.args.map(a => a.ast));
  let mode = 'value', f0 = null;
  if (tpl) {
    for (let i = 0; i < n; i++) { const r = rows[i], c = wb.cell(si, r, tc); wb.setCell(si, r, tc, { f: render(tpl, r), s: c ? c.s : null }); }
    wb.recalc();
    let ok = true; for (let i = 0; i < n && ok; i++) if (!same(wb.value(si, rows[i], tc), vals[i])) ok = false;
    if (ok) { mode = 'formula'; f0 = render(tpl, rows[0]); }
  }
  if (mode === 'value') {
    for (let i = 0; i < n; i++) { const r = rows[i], c = wb.cell(si, r, tc), v = vals[i]; wb.setCell(si, r, tc, { v: v instanceof RtErr ? v.code : v, s: c ? c.s : null }); }
    wb.recalc();
  }
  if (tpl && tpl.ty === 'date') for (const r of rows) { const c = wb.cell(si, r, tc); if (c && !(c.s && c.s.nf)) wb.setStyle(si, r, tc, { nf: 'dd.mm.yyyy' }); }
  const changed = rows.filter((r, i) => !same(oldV[i], wb.value(si, r, tc)));
  let msg = mode === 'formula' ? `${fi.name}: ${n} satıra formül yazıldı (=${X.toDisplay(f0)} …)` : `${fi.name}: ${n} satıra değer yazıldı` + (tpl ? ' (formül sonucu her satırda aynı çıkmadığı için)' : ' (Excel formülüne çevrilemediği için)');
  if (errs) msg += `; ${errs} satırda hata (${firstErr.e.code}: ${firstErr.e.msg}, satır ${firstErr.r + 1})`;
  ctx.res.messages.push(msg + '.');
  return { changed, mode, formula: f0, errors: errs };
}
function matchRows(wb, si, rows, cols, term) {
  const ft = fold(term); const pi = parseIn(term);
  const tv = typeof pi.v === 'number' ? pi.v : null;
  const exact = [], fE = new Map(), fC = new Map();
  for (const r of rows) {
    let hit = false;
    for (const c of cols) {
      const v = wb.value(si, r, c); if (v == null || v === '' || X.isErr(v)) continue;
      const disp = fold(wb.display(si, r, c)), raw = typeof v === 'string' ? fold(v) : disp;
      if (disp === ft || raw === ft || (tv != null && typeof v === 'number' && Math.abs(v - tv) < 1e-9)) { exact.push(r); fE.set(r, v); hit = true; break; }
      if (!fC.has(r) && ft && (disp.includes(ft) || raw.includes(ft))) fC.set(r, v);
    }
    if (hit) continue;
  }
  if (exact.length) return { rows: exact, found: fE, exact: true };
  return { rows: rows.filter(r => fC.has(r)), found: fC, exact: false };
}
function parseIn(text) {
  if (G.XIO && typeof G.XIO.parseInput === 'function') { try { return G.XIO.parseInput(text); } catch (e) { } }
  const t = String(text).trim(); if (!t) return { v: null };
  const n = X.parseNumLoose(t); if (n != null) return { v: n };
  const d = X.parseDateLoose(t); if (d) return { v: d.v, nf: 'dd.mm.yyyy' };
  const u = t.toLocaleUpperCase('tr-TR'); if (u === 'DOĞRU' || u === 'TRUE') return { v: true }; if (u === 'YANLIŞ' || u === 'FALSE') return { v: false };
  return { v: t };
}
async function doChoose(ctx, st, src, T, scope) {
  const wb = ctx.wb, sname = wb.sheets[src].name;
  const cols = st.choose.all ? T.cols.map(c => c.index) : st.choose.cols.map(n => mustCol(wb, T, n, '`choose`'));
  const names = cols.map(c => colLabel(T, c));
  const search = term => {
    const m = String(term == null ? '' : term).trim() ? matchRows(wb, src, scope, cols, term) : { rows: scope, exact: false };
    return { headers: T.cols.map(c => c.header || c.letter), rows: m.rows.slice(0, 500).map(r => ({ row: r + 1, cells: T.cols.map(c => wb.display(src, r, c.index)) })), total: m.rows.length, exact: m.exact };
  };
  const bilgi = { title: st.append ? `«${sname}» sayfasında ara (eklenecek kaydı seçin)` : `Ara: ${st.choose.all ? 'tüm sütunlar' : names.join(', ')}`, sheetName: sname, columns: names, search };
  let term = null, pick = null;
  if (typeof ctx.opts.choose === 'function') {
    const ans = await ctx.opts.choose(bilgi);
    if (ans == null) fail('İptal edildi', { cancelled: true });
    if (typeof ans === 'string') term = ans; else { term = ans.term; pick = Array.isArray(ans.rows) && ans.rows.length ? ans.rows : null; }
  } else if (ctx.opts.chooseTerm != null) term = ctx.opts.chooseTerm;
  else fail('`choose`: arama değeri verilmedi');
  term = term == null ? '' : String(term);
  let rows, found;
  if (!term.trim()) {
    if (!pick) fail('`choose`: arama değeri boş');
    const ps = new Set(pick.map(Number)); rows = scope.filter(r => ps.has(r + 1)); found = new Map();
  } else {
    const m = matchRows(wb, src, scope, cols, term); rows = m.rows; found = m.found;
    if (pick) { const ps = new Set(pick.map(Number)); rows = rows.filter(r => ps.has(r + 1)); }
    ctx.res.messages.push(rows.length ? `«${term}» ${m.exact ? 'tam eşleşti' : 'içeren'}: ${rows.length} satır (${sname}).` : `«${term}» bulunamadı (${sname}).`);
  }
  return { rows, found, term };
}
function doCopy(ctx, st) {
  const wb = ctx.wb, si = ctx.si, src = wb.sheets[si], res = ctx.res;
  let name;
  if (st.duplicate && !st.to) {
    let i = 2; name = `${src.name} (2)`; while (wb.sheetIndex(name) >= 0) name = `${src.name} (${++i})`;
    name = name.length > 31 ? uniqueSheetName(wb, src.name.slice(0, 26) + ' kopya') : name;
    wb.snapList(); const n = XM.cloneSheet(src); n.name = name; wb.sheets.splice(si + 1, 0, n);
    res.newSheet = name; ctx.activate = name; res.messages.push(`«${src.name}» çoğaltıldı: «${name}».`);
  } else {
    name = checkSheetName(st.to); const ti = wb.sheetIndex(name);
    if (ti === si) fail('Sayfa kendi üstüne kopyalanamaz; başka bir ad yazın');
    if (ti < 0) { wb.snapList(); const n = XM.cloneSheet(src); n.name = name; wb.sheets.splice(si + 1, 0, n); res.newSheet = name; ctx.activate = name; res.messages.push(`«${src.name}» birebir kopyalandı: yeni sayfa «${name}».`); }
    else { wb.snapSheet(ti); const sh = wb.sheets[ti], keep = sh.name; Object.assign(sh, XM.cloneSheet(src)); sh.name = keep; sh._dimVer = -1; sh._spillVer = -1; sh._cfCache = null; res.messages.push(`«${keep}» sayfasının içeriği «${src.name}» ile değiştirildi.`); }
  }
  wb.ver++;
  return name;
}
function doColor(ctx, si, st, fis, rows, cc) {
  const wb = ctx.wb, mode = st.color.mode || (fis.length ? 'cell' : 'row');
  let cols;
  if (mode === 'cell') {
    cols = fis.length ? fis.map(f => f.col) : [...new Set(cc.flatMap(c => [...c.cols]))];
    if (!cols.length) fail('`color … cell`: hangi sütun? Bir fonksiyon (D() color red) ya da if koşulu verin');
  } else cols = table(wb, si).cols.map(c => c.index);
  for (const r of rows) for (const c of cols) wb.setStyle(si, r, c, { bg: st.color.hex });
  ctx.res.messages.push(rows.length ? `${rows.length} satır ${st.color.hex ? 'boyandı (' + st.color.value + ')' : 'rengi kaldırıldı'}${mode === 'cell' ? ' — yalnız ' + cols.map(c => X.colName(c)).join(', ') + ' hücreleri' : ''}.` : 'Boyanacak satır yok.');
}
function doAgg(ctx, si, st, fis, filtered) {
  const wb = ctx.wb;
  for (const a of st.agg) {
    const [FN, label] = AGG[a.kind];
    const T = table(wb, si);
    const cols = a.cols.length ? a.cols.map(n => mustCol(wb, T, n, '`' + a.kind + '`')) : fis.map(f => f.col);
    if (!cols.length) fail(`\`${a.kind}\`: hangi sütun? Örnek: D() ${a.kind} ya da ${a.kind} D`);
    if (!T.rows.length) fail(`\`${a.kind}\`: özetlenecek veri satırı yok`);
    const r1 = T.rows[0] + 1, r2 = T.rows[T.rows.length - 1] + 1;
    let row = null; for (const [r, m] of T.summary) if ([...m.values()].includes(FN)) { row = r; break; }
    const isNew = row == null; if (isNew) row = T.last + 1;
    const done = [];
    for (const c of cols) {
      const L = X.colName(c), f = `${FN}(${L}${r1}:${L}${r2})`;
      const first = wb.cell(si, T.rows[0], c), nf = a.kind !== 'count' && first && first.s && first.s.nf;
      const old = wb.cell(si, row, c), s = Object.assign({}, old && old.s, { b: true }); if (nf) s.nf = nf;
      wb.setCell(si, row, c, { f, s }); done.push(`${L}${row + 1} = ${X.toDisplay(f)}`);
    }
    let hasLabel = false; for (let c = T.c0; c <= T.c1 + 1; c++) { const v = (wb.cell(si, row, c) || {}).v; if (typeof v === 'string' && fold(v) === fold(label)) hasLabel = true; }
    if (!hasLabel) for (const c of cols.slice().sort((x, y) => x - y)) { const lc = c - 1; if (lc >= T.c0 && !filled(wb.cell(si, row, lc))) { wb.setCell(si, row, lc, { v: label, s: { b: true } }); break; } }
    ctx.res.messages.push(`${label}${isNew ? '' : ' (güncellendi)'}: ${done.join(', ')}` + (filtered ? ' — özet tüm veri satırlarını kapsar.' : '.'));
  }
}
function exportRows(ctx, si, st, rows, ran) {
  const wb = ctx.wb, res = ctx.res, T = table(wb, si);
  if (!rows.length) { res.messages.push(ran && !st.all ? 'Değeri değişen satır yok; aktarılacak bir şey yok.' : 'Uyan satır yok; aktarılacak bir şey yok.'); return null; }
  const cols = pickCols(wb, T, st, null);
  const headers = cols.map(c => colLabel(T, c));
  const hst = cols.map(c => (T.hr >= 0 && copyStyle(wb.cell(si, T.hr, c))) || { b: true });
  const data = rowsData(wb, si, rows, cols);
  if (st.to) {
    let ti = wb.sheetIndex(String(st.to).trim()), created = false;
    if (ti === si) fail('`to`: hedef sayfa etkin sayfanın kendisi olamaz');
    if (ti < 0) { ti = createSheet(ctx, st.to); created = true; }
    const ap = appendData(ctx, ti, headers, data, hst);
    if (created) cols.forEach((c, j) => { const w = wb.sheets[si].colW[c]; if (w) wb.sheets[ti].colW[j] = w; });
    res.messages.push(`${rows.length} satır «${wb.sheets[ti].name}» sayfasına ${created ? '(yeni açıldı) ' : 'altına '}eklendi.` + (ap.dropped.length ? ` Karşılığı olmayan sütunlar alınmadı: ${ap.dropped.join(', ')}.` : ''));
    return { sheet: wb.sheets[ti].name, rows: ap.rows };
  }
  const name = uniqueSheetName(wb, 'Sonuç'), ti = createSheet(ctx, name);
  const ap = appendData(ctx, ti, headers, data, hst);
  cols.forEach((c, j) => { const w = wb.sheets[si].colW[c]; if (w) wb.sheets[ti].colW[j] = w; });
  wb.sheets[ti].freezeR = 1;
  res.newSheet = name; ctx.activate = name;
  res.messages.push(`Yeni sayfa «${name}» açıldı: ${rows.length} satır, ${cols.length} sütun.`);
  return { sheet: name, rows: ap.rows };
}

// ---------- konuma taşıma (move 2 to end, move 5:7 to 2, move Fiyat left) ----------
// Satırları yer değiştirir (map: eski → yeni, aynı satır kümesi üzerinde birebir). Excel'deki kes-yapıştır gibi:
// bu satırlara bakan başvurular yeni konumu gösterir; aralıklar kapsadığı satır kümesi değişmiyorsa olduğu gibi kalır.
function permuteRows(wb, si, map) {
  if (!map.size) return;
  const sh = wb.sheets[si], name = sh.name;
  const mr = r => map.has(r) ? map.get(r) : r;
  let lo = Infinity, hi = -Infinity; for (const r of map.keys()) { if (r < lo) lo = r; if (r > hi) hi = r; }
  // [a,b] → yeni aralık; satır kümesi bitişik kalmıyorsa null
  const mapRange = (a, b) => {
    if (b < lo || a > hi || (a <= lo && b >= hi)) return [a, b];
    let mn = Infinity, mx = -Infinity; for (let r = a; r <= b; r++) { const x = mr(r); if (x < mn) mn = x; if (x > mx) mx = x; }
    return mx - mn === b - a ? [mn, mx] : null;
  };
  const merges = sh.merges.map(m => { const g = mapRange(m.r1, m.r2); if (!g) fail(`Birleştirilmiş hücre (${X.addr(m.r1, m.c1)}:${X.addr(m.r2, m.c2)}) taşınan satırları kesiyor; önce birleştirmeyi kaldırın`); return Object.assign({}, m, { r1: g[0], r2: g[1] }); });
  wb.begin();
  try {
    wb.sheets.forEach((_, i) => wb.snapSheet(i));
    const remap = (f, home) => {
      let toks; try { toks = X.tokenize(f); } catch (e) { return f; }
      let ch = false; const hits = t => (t.sheet == null ? home : t.sheet) === name;
      for (let k = 0; k < toks.length; k++) {
        const t = toks[k], nx = toks[k + 1], nx2 = toks[k + 2];
        if (t.t === 'ref' && nx && nx.t === ':' && nx2 && nx2.t === 'ref' && hits(t)) {
          const a = Math.min(t.r, nx2.r), b = Math.max(t.r, nx2.r), g = mapRange(a, b);
          if (g && (g[0] !== a || g[1] !== b)) { if (t.r <= nx2.r) { t.r = g[0]; nx2.r = g[1]; } else { t.r = g[1]; nx2.r = g[0]; } ch = true; }
          k += 2; continue;
        }
        if (t.t === 'ref' && hits(t)) { const n2 = mr(t.r); if (n2 !== t.r) { t.r = n2; ch = true; } }
        else if (t.t === 'rows' && hits(t)) { const g = mapRange(t.r1, t.r2); if (g && (g[0] !== t.r1 || g[1] !== t.r2)) { t.r1 = g[0]; t.r2 = g[1]; ch = true; } }
      }
      return ch ? X.serialize(toks, 'en') : f;
    };
    wb.sheets.forEach(s => { for (const c of s.cells.values()) if (c.f != null) c.f = remap(c.f, s.name); for (const rule of s.cf) if (rule.type === 'formula' && rule.formula) rule.formula = remap(rule.formula, s.name); });
    const moved = new Map(); for (const [k, c] of sh.cells) moved.set(key(mr(kr(k)), kc(k)), c); sh.cells = moved;
    const mvObj = o => { const out = {}; for (const k in o) out[mr(+k)] = o[k]; return out; };
    sh.rowH = mvObj(sh.rowH); sh.hiddenR = new Set([...sh.hiddenR].map(mr)); sh.filterR = new Set([...sh.filterR].map(mr));
    sh.merges = merges;
    const adj = o => { const g = mapRange(o.r1, o.r2); if (g) { o.r1 = g[0]; o.r2 = g[1]; } };
    sh.cf.forEach(x => adj(x.range)); sh.dv.forEach(x => adj(x.range)); sh.charts.forEach(x => { if (x.range) adj(x.range); });
    sh.images = (sh.images || []).map(im => Object.assign({}, im, { row: mr(im.row) }));
    if (sh.filter) adj(sh.filter);
    wb.ver++;
  } finally { wb.end(); }
}
// Seçili veri satırlarını konuma taşır; taşınan satırların yeni sıra numaralarını (0 tabanlı) döndürür
function doMovePos(ctx, si, st, rows) {
  const wb = ctx.wb, T = table(wb, si), R = T.rows, res = ctx.res;
  if (!rows.length) {
    const hdr = T.hr >= 0 && st.rows && st.rows.some(it => it.type === 'range' && it.a <= T.hr + 1 && it.b >= T.hr + 1);
    res.messages.push(hdr ? `Taşınacak veri satırı yok (${T.hr + 1}. satır başlık satırıdır, taşınmaz).` : 'Taşınacak satır yok.');
    return [];
  }
  const S = rows.slice().sort((a, b) => a - b), Sset = new Set(S), Rest = R.filter(r => !Sset.has(r));
  let k, warn = null; const tp = st.toPos, dir = st.moveDir;
  if (dir) {
    const i0 = R.indexOf(S[0]), n = Math.max(0, Math.trunc(dir.n == null ? 1 : dir.n));
    if (dir.dir === 'up') { k = i0 - n; if (k < 0) { k = 0; warn = 'en üste dayandı'; } }
    else { k = i0 + n; if (k > Rest.length) { k = Rest.length; warn = 'en alta dayandı'; } }
  } else if (tp.kind === 'end') k = Rest.length;
  else if (tp.kind === 'start') k = 0;
  else {
    const n0 = tp.n - 1;
    if (n0 < R[0]) { k = 0; warn = `${tp.n}. satır ${T.hr >= 0 && n0 <= T.hr ? 'başlık satırı ya da üstü' : 'tablonun üstünde'}; ilk veri satırına (${R[0] + 1}) yerleştirildi`; }
    else if (n0 > R[R.length - 1]) { k = Rest.length; warn = `${tp.n}. satır tablonun dışında; sona yerleştirildi`; }
    else { k = R.findIndex(r => r >= n0); if (k > Rest.length) { k = Rest.length; warn = 'blok sığmadığı için tablonun sonuna dayandı'; } }
  }
  const final = Rest.slice(0, k).concat(S, Rest.slice(k));
  const map = new Map(); final.forEach((old, j) => { if (old !== R[j]) map.set(old, R[j]); });
  if (!map.size) { res.messages.push('Satırlar zaten bu konumda.' + (warn ? ` (${warn})` : '')); return S; }
  permuteRows(wb, si, map);
  const nr = S.map(r => map.has(r) ? map.get(r) : r);
  const fmt = a => a.length > 6 ? a.slice(0, 6).map(r => r + 1).join(', ') + '…' : a.map(r => r + 1).join(', ');
  res.messages.push(`${S.length} satır taşındı: ${fmt(S)} → ${fmt(nr)}.` + (warn ? ` Uyarı: ${warn}.` : ''));
  return nr;
}
// Sütunları tablo içinde yeniden sıralar (model.moveColumn ile; formüller, biçimler, genişlikler birlikte gider)
function doMoveCols(ctx, si, st) {
  const wb = ctx.wb, T = table(wb, si), res = ctx.res;
  if (!T.cols.length) fail(`«${wb.sheets[si].name}» sayfası boş`);
  const order = T.cols.map(c => c.index);
  const S = [...new Set(st.moveSrc.items.map(n => mustCol(wb, T, n, '`move`')))];
  for (const c of S) if (!order.includes(c)) fail(`\`move\`: ${X.colName(c)} sütunu tablonun dışında`);
  S.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const Rest = order.filter(c => !S.includes(c));
  let k, warn = null; const tp = st.toPos, dir = st.moveDir;
  if (dir) {
    const i0 = order.indexOf(S[0]), n = Math.max(0, Math.trunc(dir.n == null ? 1 : dir.n));
    if (dir.dir === 'left') { k = i0 - n; if (k < 0) { k = 0; warn = 'en sola dayandı'; } }
    else { k = i0 + n; if (k > Rest.length) { k = Rest.length; warn = 'en sağa dayandı'; } }
  } else if (tp && tp.kind === 'end') k = Rest.length;
  else if (tp && tp.kind === 'start') k = 0;
  else if (tp) { k = tp.n - 1; if (k < 0) { k = 0; warn = 'ilk sıraya yerleştirildi'; } if (k > Rest.length) { k = Rest.length; warn = 'tablonun sonuna yerleştirildi'; } }
  else {
    const tc = resolveIn(wb, T, st.to);
    if (tc < 0 || !order.includes(tc)) fail(`\`move\`: hedef \`${st.to}\` sütunu bulunamadı` + hint(st.to, headerNames(T)) + ' (sütunlar başka sayfaya taşınamaz; konum için end / start / sıra numarası yazın)');
    if (S.includes(tc)) fail('`move`: hedef sütun taşınan sütunlardan biri olamaz');
    k = Math.min(order.indexOf(tc), Rest.length);
  }
  const final = Rest.slice(0, k).concat(S, Rest.slice(k));
  const names = S.map(c => colLabel(T, c));
  if (final.every((c, j) => c === order[j])) { res.messages.push('Sütunlar zaten bu konumda.'); return S.map(c => X.colName(c)); }
  const cur = order.slice();
  for (let j = 0; j < final.length; j++) {
    const p = cur.indexOf(final[j]); if (p === j) continue;
    if (!wb.moveColumn(si, T.c0 + p, T.c0 + j)) fail('Sütun taşınamadı: bir formül aralığı, grafik, süzgeç ya da birleştirilmiş hücre bölünüyor');
    cur.splice(j, 0, cur.splice(p, 1)[0]);
  }
  const letters = S.map(c => X.colName(T.c0 + final.indexOf(c)));
  res.messages.push(`${names.join(', ')} taşındı → ${letters.join(', ')} sütunu.` + (warn ? ` Uyarı: ${warn}.` : ''));
  return letters;
}
// ---------- bir adımdaki fonksiyonların bağımlılık sırası ----------
function calledDefs(D, d, acc) {
  acc = acc || new Set();
  walkStmts(d.body, null, n => { if (n.k === 'call') { const c = findDef(D, n.name); if (c && !acc.has(norm(c.name))) { acc.add(norm(c.name)); calledDefs(D, c, acc); } } });
  return acc;
}
function fnDeps(env, D, fi) {
  const comp = compileDef(env, fi.d);
  const cols = new Set([...comp.cols, ...comp.paramCols.filter((c, i) => c != null && !(fi.args && i < fi.args.length))]);
  for (const a of fi.args || []) compileRowExpr(env, a.ast, `\`${fi.name}(…)\``).cols.forEach(c => cols.add(c));
  return { cols, calls: calledDefs(D, fi.d) };
}
function orderFns(fis, deps) {
  const n = fis.length, idx = fis.map((_, i) => i);
  const need = idx.map(i => idx.filter(j => j !== i && fis[i].d && fis[j].d && (deps[i].cols.has(fis[j].col) || deps[i].calls.has(norm(fis[j].d.name)))));
  const done = new Set(), out = [];
  while (out.length < n) {
    const i = idx.find(x => !done.has(x) && need[x].every(j => done.has(j)));
    if (i == null) {
      const left = idx.filter(x => !done.has(x)).map(x => fis[x].name);
      fail(`Fonksiyonlar birbirine bağlı (döngü): ${left.join(' ↔ ')}; hiçbiri çalıştırılmadı. Birinin girdisini değiştirin`);
    }
    done.add(i); out.push(fis[i]);
  }
  return out;
}

// ================= Komut yürütme =================
async function execStep(ctx, st) {
  const wb = ctx.wb, si = ctx.si, res = ctx.res;
  const rec = { kind: 'filter', rows: [], count: 0, sheet: wb.sheets[si].name };
  if (st.copy || st.duplicate) { rec.kind = st.duplicate ? 'duplicate' : 'copy'; rec.sheet = doCopy(ctx, st); res.steps.push(rec); ctx.chain = null; return; }
  if (st.move && st.moveSrc && st.moveSrc.type === 'cols') { rec.kind = 'move'; rec.mode = 'column'; rec.columns = doMoveCols(ctx, si, st); res.steps.push(rec); ctx.chain = null; return; }
  const posMove = !!(st.move && (st.toPos || st.moveDir));
  if (posMove && !st.conds.length && !st.rows && !st.choose && !ctx.chain) fail('`move`: hangi satırlar? Örnek: move 2 to end · move 5:7 to 2 · move 5 up · move to end if Durum == "Bitti"');
  if ((st.del || (st.move && !posMove)) && !st.conds.length && !st.rows && !st.choose) fail(`\`${st.del ? 'del' : 'move'}\`: koşul ya da satır aralığı gerekli (ör. ${st.del ? 'del if Adet == 0' : 'move to Arsiv if Durum == "Bitti"'}); tüm tabloyu silmemek için çalıştırılmadı`);
  let src = si;
  if (st.append) { src = findSheet(wb, st.append, '`append`'); if (src === si) fail('`append`: kaynak sayfa etkin sayfanın kendisi olamaz'); }
  let T = table(wb, src);
  if (!T.cols.length) fail(`«${wb.sheets[src].name}» sayfası boş`);
  const fnSpecs = st.fns.map(f => ({ f, d: lookupDef(ctx, f.name) }));
  const hasAction = !!(st.fns.length || st.new || st.to || st.color || st.agg.length || st.list || st.del || st.move || st.append);
  for (const x of fnSpecs) if (!x.d && !st.choose && (st.new || st.to || !(st.color || st.agg.length || st.list)))
    fail(`\`${x.f.name}\` adında fonksiyon (def) yok` + hint(x.f.name, Object.keys(ctx.D.defs)) + `; önce \`def ${x.f.name}(…): return …\` yazın`);
  // kapsam
  let rows;
  if (st.rows) rows = applyRows(T, st.rows);
  else if (!st.append && !st.all && ctx.chain) rows = ctx.chain.filter(r => T.rowSet.has(r));
  else rows = T.rows.slice();
  let found = null;
  if (st.choose) { const ch = await doChoose(ctx, st, src, T, rows); rows = ch.rows; found = ch.found; rec.term = ch.term; }
  let conds = st.conds;
  if (st.append) {
    rec.kind = 'append';
    if (conds.length) { const envS = makeEnv(wb, src, ctx.D); rows = filterRows(envS, conds.map(c => compileRowExpr(envS, c.ast, '`if` («' + wb.sheets[src].name + '»)')), rows); }
    conds = [];
    if (!rows.length) { res.messages.push(`«${wb.sheets[src].name}» sayfasında uyan satır yok; hiçbir şey eklenmedi.`); ctx.chain = []; res.steps.push(rec); return; }
    const cols = pickCols(wb, T, st, null);
    const ap = appendData(ctx, si, cols.map(c => colLabel(T, c)), rowsData(wb, src, rows, cols), cols.map(c => T.hr >= 0 ? copyStyle(wb.cell(src, T.hr, c)) : null));
    res.messages.push(`«${wb.sheets[src].name}» sayfasından ${rows.length} satır «${wb.sheets[si].name}» sayfasının sonuna eklendi (satır ${ap.rows[0] + 1}${ap.rows.length > 1 ? '–' + (ap.rows[ap.rows.length - 1] + 1) : ''}).` + (ap.dropped.length ? ` Karşılığı olmayan sütunlar alınmadı: ${ap.dropped.join(', ')}.` : ''));
    rows = ap.rows; found = null;
    wb.recalc();
  }
  // hedef sütunlar
  const fis = [];
  for (const x of fnSpecs) {
    let col = resolveIn(wb, table(wb, si), x.f.name);
    if (col < 0) {
      if (!x.d && !st.choose) fail(`\`${x.f.name}\` sütunu bulunamadı` + hint(x.f.name, headerNames(table(wb, si))));
      col = createColumn(ctx, si, x.f.name);
    }
    fis.push({ name: x.f.name, d: x.d, col, args: x.f.args });
  }
  if (fis.some(f => f.d)) {
    // bağımlılık: girdi sütunu boşsa ve onu üreten def varsa önce o çalışır; adımdaki fonksiyonlar bağımlılık sırasıyla çalışır
    const depEnv = makeEnv(wb, si, ctx.D), depCache = new Map();
    const depOf = fi => { if (!depCache.has(fi)) depCache.set(fi, fnDeps(depEnv, ctx.D, fi)); return depCache.get(fi); };
    const byCol = new Map(); for (const nm of Object.keys(ctx.D.defs)) { const d = ctx.D.defs[nm], c = resolveIn(wb, depEnv.T, d.name); if (c >= 0 && !byCol.has(c)) byCol.set(c, d); }
    const auto = [];
    for (let grew = true; grew;) {
      grew = false;
      for (const fi of fis.slice()) {
        if (!fi.d) continue;
        for (const c of depOf(fi).cols) {
          const d = byCol.get(c);
          if (!d || d === fi.d || fis.some(f => f.col === c) || !rows.length) continue;
          if (rows.every(r => { const v = wb.value(si, r, c); return v == null || v === ''; })) { fis.unshift({ name: d.name, d, col: c, args: [], auto: true }); auto.push(d.name); grew = true; }
        }
      }
    }
    const before = fis.map(f => f.name).join();
    let ordered;
    try { ordered = orderFns(fis, fis.map(f => f.d ? depOf(f) : { cols: new Set(), calls: new Set() })); }
    catch (e) { if (!auto.length) throw e; const keep = fis.filter(f => !f.auto); auto.length = 0; ordered = orderFns(keep, keep.map(f => f.d ? depOf(f) : { cols: new Set(), calls: new Set() })); }
    fis.length = 0; fis.push(...ordered);
    if (auto.length) res.messages.push(`Girdi sütunu boş olduğu için önce ${auto.map(n => n + '()').join(', ')} çalıştırıldı.`);
    else if (fis.length > 1 && fis.map(f => f.name).join() !== before) res.messages.push(`Fonksiyonlar bağımlılık sırasıyla çalıştı: ${fis.map(f => f.name).join(' → ')}.`);
  }
  const condEnv = makeEnv(wb, si, ctx.D);
  const targetSet = new Set(fis.map(f => f.col));
  const cc = conds.map(c => compileRowExpr(condEnv, c.ast, '`if`'));
  const isAfter = c => [...c.cols].some(x => targetSet.has(x));
  rows = filterRows(condEnv, cc.filter(c => !isAfter(c)), rows);
  // fonksiyonlar
  const changed = new Set(); let ran = false;
  for (const fi of fis) {
    if (fi.d) { const r = runFn(ctx, makeEnv(wb, si, ctx.D), fi, rows); r.changed.forEach(x => changed.add(x)); ran = true; if (rec.kind === 'filter') rec.kind = 'run'; rec.mode = r.mode; rec.formula = r.formula; }
    else if (found) {
      let n = 0;
      for (const r of rows) { if (!found.has(r)) continue; const v = found.get(r); const old = wb.value(si, r, fi.col); if (!same(old, v)) { changed.add(r); } wb.patchCell(si, r, fi.col, { v, f: null }); n++; }
      wb.recalc(); ran = true; if (rec.kind === 'filter') rec.kind = 'run';
      res.messages.push(`${fi.name}: bulunan değer ${n} satıra yazıldı.`);
    }
  }
  rows = filterRows(condEnv, cc.filter(isAfter), rows);
  if ((st.new || st.to) && ran && !st.all) rows = rows.filter(r => changed.has(r));
  rec.rows = rows.map(r => r + 1); rec.count = rows.length;
  // işlemler
  if (st.color) { doColor(ctx, si, st, fis, rows, cc); if (rec.kind === 'filter' || rec.kind === 'run') rec.kind = 'color'; }
  if (st.agg.length) { doAgg(ctx, si, st, fis, !!(st.rows || cc.length || st.choose)); rec.kind = 'agg'; }
  if (st.list || !hasAction) {
    const Tn = table(wb, si);
    const base = st.list && st.list.cols.length ? st.list.cols.map(n => mustCol(wb, Tn, n, '`list`')) : null;
    const cols = pickCols(wb, Tn, st, base);
    res.list = { title: `«${wb.sheets[si].name}» — ${rows.length} satır`, sheet: wb.sheets[si].name, headers: cols.map(c => colLabel(Tn, c)), columns: cols.map(c => X.colName(c)), rows: rows.map(r => cols.map(c => wb.display(si, r, c))), rowNumbers: rows.map(r => r + 1) };
    if (st.list) rec.kind = 'list';
    if (!st.list && !st.choose) res.messages.push(`${rows.length} satır uydu.`);
  }
  if ((st.new || st.to) && !st.move) { const ex = exportRows(ctx, si, st, rows, ran); rec.kind = st.to ? 'to' : 'new'; if (ex) { rec.target = ex.sheet; rec.targetRows = ex.rows.map(r => r + 1); } }
  if (st.move && posMove) {
    rec.kind = 'move'; rec.mode = 'position';
    rows = doMovePos(ctx, si, st, rows);
    rec.rows = rows.map(r => r + 1); rec.count = rows.length;
  } else if (st.move) {
    rec.kind = 'move'; rec.mode = 'sheet';
    if (!rows.length) res.messages.push('Uyan satır yok; taşınmadı.');
    else {
      const ex = exportRows(ctx, si, Object.assign({}, st, { new: false }), rows, false);
      deleteRows(wb, si, rows); refreshSummaries(wb, si);
      res.messages.push(`${rows.length} satır «${wb.sheets[si].name}» sayfasından silindi (taşındı).`);
      if (ex) rec.target = ex.sheet;
    }
  }
  if (st.del) {
    rec.kind = 'del';
    if (!rows.length) res.messages.push('Uyan satır yok; silinmedi.');
    else { deleteRows(wb, si, rows); refreshSummaries(wb, si); res.messages.push(`${rows.length} satır silindi.`); }
  }
  ctx.chain = st.del || (st.move && !posMove) ? null : rows;
  res.steps.push(rec);
}
function finishTx(wb) {
  const t = wb.tx;
  if (t && t.depth === 1 && !t.cells.size && !t.sheets.size && !t.list) { wb.tx = null; return; }
  wb.end();
}
function rollback(wb) {
  const t = wb.tx; wb.tx = null;
  if (t && (t.cells.size || t.sheets.size || t.list)) wb._swap(t);
  wb.recalc(); wb.emit();
}
async function run(wb, line, opts) {
  opts = opts || {};
  const res = { ok: true, messages: [], steps: [] };
  const bad = (msg, extra) => Object.assign({ ok: false, error: msg, messages: [], steps: [] }, extra || {});
  if (!wb || !wb.sheets) return bad('Çalışma kitabı yok');
  let P; try { P = parse(line); } catch (e) { return bad('Komut okunamadı: ' + (e && e.message || e)); }
  if (P.errors.length) return bad(P.errors.map(e => (P.steps.length > 1 || e.step ? `${e.step + 1}. adım: ` : '') + e.msg).join('\n'), { errors: P.errors });
  if (!P.steps.length) return bad('Komut boş');
  const si = opts.si != null ? opts.si : wb.active;
  if (!wb.sheets[si]) return bad('Sayfa bulunamadı');
  const D = parseDefs(opts.code != null ? opts.code : (wb.code || ''));
  const ctx = { wb, si, D, opts, res, chain: null, activate: null, stepNo: 0 };
  if (wb.tx) return bad('Başka bir düzenleme sürüyor; biraz sonra yeniden deneyin');
  wb.begin();
  try {
    for (let i = 0; i < P.steps.length; i++) { ctx.stepNo = i; await execStep(ctx, P.steps[i]); }
    if (ctx.activate != null) { const ai = wb.sheetIndex(ctx.activate); if (ai >= 0) { wb.snapList(); wb.active = ai; } res.activate = ctx.activate; }
    finishTx(wb);
  } catch (e) {
    rollback(wb);
    const msg = e && e.cmd ? e.message : 'Beklenmeyen hata: ' + (e && e.message || e);
    return bad((P.steps.length > 1 ? `${ctx.stepNo + 1}. adım: ` : '') + msg, { cancelled: !!(e && e.cancelled) });
  }
  if (D.errors.length && P.steps.some(s => s.fns.length)) res.warnings = D.errors.map(e => `Fonksiyonlar, satır ${e.line}: ${e.msg}`);
  return res;
}
function runDef(wb, name, opts) {
  opts = Object.assign({}, opts || {});
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(String(name || ''))) return Promise.resolve({ ok: false, error: `«${name}» geçerli bir fonksiyon adı değil`, messages: [], steps: [] });
  return run(wb, name + '() all', opts);
}
function columns(wb, si) { if (si == null) si = wb.active; return table(wb, si).cols.map(c => ({ index: c.index, letter: c.letter, header: c.header })); }
function resolveColumn(wb, si, name) {
  if (si == null) si = wb.active; const T = table(wb, si); const c = resolveIn(wb, T, name);
  if (c < 0) return null; const x = T.cols.find(o => o.index === c);
  return { index: c, letter: X.colName(c), header: x ? x.header : '' };
}
// def'i satıra göreli Excel formülüne çevirir (İngilizce ad, `,` ayraç, başında `=` yok); çevrilemezse null.
// ctx: {wb, si, row (0 tabanlı sayfa satırı; varsayılan ilk veri satırı), code | defs}
function defToFormula(def, ctx) {
  ctx = ctx || {};
  let wb = ctx.wb || null; const si = ctx.si != null ? ctx.si : (wb ? wb.active : 0);
  const D = ctx.defs ? { defs: ctx.defs, failed: {}, errors: [] } : parseDefs(ctx.code != null ? ctx.code : (wb && wb.code) || '');
  let d = def;
  if (typeof def === 'string') {
    if (/^\s*def\b/i.test(def)) { const P2 = parseDefs(def); const k = Object.keys(P2.defs)[0]; if (!k) return null; d = P2.defs[k]; D.defs = Object.assign({}, D.defs, { [d.name]: d }); D._idx = null; }
    else d = findDef(D, def);
  }
  if (!d || !d.body) return null;
  if (!wb) wb = new XM.Workbook();
  try {
    const env = makeEnv(wb, si, D); const comp = compileDef(env, d);
    const tpl = translateFn(env, comp, null); if (!tpl) return null;
    const row = ctx.row != null ? ctx.row : (env.T.rows.length ? env.T.rows[0] : Math.max(1, env.T.hr + 1));
    return render(tpl, row);
  } catch (e) { if (e instanceof Untr || (e && e.cmd)) return null; throw e; }
}

// ================= Seçimden öneri =================
const SEL = {
  sum: { name: 'Toplam', fx: 'SUM', label: 'Toplam' }, avg: { name: 'Ortalama', fx: 'AVERAGE', label: 'Ortalama' },
  min: { name: 'EnKüçük', fx: 'MIN', label: 'En küçük' }, max: { name: 'EnBüyük', fx: 'MAX', label: 'En büyük' },
  count: { name: 'Sayı', fx: 'COUNT', label: 'Say' }, product: { name: 'Çarpım', fx: 'PRODUCT', label: 'Çarpım' },
  concat: { name: 'Birleşik', fx: 'TEXTJOIN', label: 'Birleştir' }, def: { name: 'Sonuç', fx: null, label: 'Fonksiyon (def)' },
  new: { name: null, fx: null, label: 'Yeni sayfaya aktar' }
};
function paramName(T, c) {
  const x = T.cols.find(o => o.index === c);
  if (x && x.header) { const id = x.header.replace(/\s+/g, '_'); if (RE_PARAM.test(id) && !isRes(id) && T.byKey.get(norm(id)) === c && !/^[A-Z]{1,3}$/.test(id)) return id; }
  return X.colName(c);
}
function uniqueHeader(T, base) { let n = base, i = 2; while (T.byKey.has(norm(n))) n = base + i++; return n; }
function compress(ranges) {
  const parts = [], singles = new Map();
  for (const g of ranges) {
    if (g.r1 === g.r2 && g.c1 === g.c2) { if (!singles.has(g.c1)) { singles.set(g.c1, []); parts.push({ col: g.c1 }); } singles.get(g.c1).push(g.r1); }
    else parts.push({ txt: X.addr(g.r1, g.c1) + ':' + X.addr(g.r2, g.c2) });
  }
  const out = [];
  for (const p of parts) {
    if (p.txt) { out.push(p.txt); continue; }
    const rs = [...new Set(singles.get(p.col))].sort((a, b) => a - b);
    for (let i = 0; i < rs.length;) { let j = i; while (j + 1 < rs.length && rs[j + 1] === rs[j] + 1) j++; out.push(j > i ? X.addr(rs[i], p.col) + ':' + X.addr(rs[j], p.col) : X.addr(rs[i], p.col)); i = j + 1; }
  }
  return out.join(',');
}
function normRanges(ranges) { return (ranges || []).map(g => ({ r1: Math.min(g.r1, g.r2), r2: Math.max(g.r1, g.r2), c1: Math.min(g.c1, g.c2), c2: Math.max(g.c1, g.c2) })); }
function selCols(ranges) { const out = []; for (const g of ranges) for (let c = g.c1; c <= g.c2; c++) if (!out.includes(c)) out.push(c); return out; }
// tys: sütun türleri; sayısal olmayan (karışık/boş) sütunda metni yok sayan yerleşikler kullanılır
function defExpr(kind, ps, tys) {
  const allNum = tys.every(t => t === 'num' || t === 'date'), L = ps.join(', ');
  switch (kind) {
    case 'sum': return allNum ? ps.join(' + ') : `sum(${L})`;
    case 'avg': return allNum ? (ps.length > 1 ? `(${ps.join(' + ')}) / ${ps.length}` : ps[0]) : `avg(${L})`;
    case 'min': case 'max': return ps.length > 1 || !allNum ? `${kind}(${L})` : ps[0];
    case 'product': return allNum ? ps.join(' * ') : `product(${L})`;
    case 'count': return ps.map(p => `(${p} != "")`).join(' + ');
    case 'concat': return ps.map((p, i) => tys[i] === 'date' ? `datestr(${p})` : `str(${p})`).join(' + " " + ');
  }
  return ps.join(' + ');
}
const NUM_KINDS = ['sum', 'avg', 'min', 'max', 'product'];
// Ctrl ile çoklu seçilen hücre/sütunlardan öneri: tam sütunlar → satır bazlı def; tek tek hücreler → tek hücrelik formül
function fromSelection(wb, si, ranges, kind) {
  if (si == null) si = wb.active; kind = kind || 'sum';
  if (!SEL[kind]) return null;
  const T = table(wb, si); ranges = normRanges(ranges);
  if (!ranges.length) return null;
  const lastD = T.rows.length ? T.rows[T.rows.length - 1] : -1;
  const fullCol = g => (g.r1 === 0 && g.r2 >= X.MAXR - 1) || (T.rows.length > 0 && g.r1 <= T.rows[0] && g.r2 >= lastD && g.r2 > g.r1);
  const colMode = T.rows.length > 0 && ranges.every(fullCol);
  let cols = selCols(ranges);
  let tys = cols.map(c => colType(wb, T, c));
  if (colMode && NUM_KINDS.includes(kind)) { // metin sütunları sayısal özete girmez
    const keep = cols.map((c, i) => i).filter(i => tys[i] !== 'text' && tys[i] !== 'bool');
    if (!keep.length) return null;
    cols = keep.map(i => cols[i]); tys = keep.map(i => tys[i]);
  }
  const ps = cols.map(c => paramName(T, c));
  if (!colMode && NUM_KINDS.includes(kind)) { // tek hücreler: metin / mantıksal / hatalı hücreler formüle girmez
    let nums = 0, bad = false, n = 0; const kept = [];
    for (const g of ranges) for (let r = g.r1; r <= g.r2 && n < 20000; r++) for (let c = g.c1; c <= g.c2 && n < 20000; c++) {
      n++; const v = wb.value(si, r, c);
      if (typeof v === 'number') { nums++; kept.push({ r1: r, c1: c, r2: r, c2: c }); }
      else if (v == null || v === '') kept.push({ r1: r, c1: c, r2: r, c2: c }); else bad = true;
    }
    if (!nums) return null;
    if (bad) ranges = kept;
  }
  if (colMode || kind === 'def') {
    const hdrRow = T.hr >= 0 ? T.hr : 0;
    if (kind === 'new') return { command: `new all only ${ps.join(', ')}`, target: null, label: `${ps.join(', ')} sütunlarını yeni sayfaya aktar` };
    const tc = T.cols.length ? T.c1 + 1 : 0;
    const name = T.hr >= 0 ? uniqueHeader(T, SEL[kind].name) : X.colName(tc);
    const def = `def ${name}(${ps.join(', ')}): return ${defExpr(kind, ps, tys)}`;
    return { def, command: `${name}()`, target: { r: hdrRow, c: tc, addr: X.addr(hdrRow, tc), col: X.colName(tc), header: name }, label: `${SEL[kind].label}: ${ps.join(', ')} → ${T.hr >= 0 ? '«' + name + '» sütunu (' + X.colName(tc) + ')' : X.colName(tc) + ' sütunu'}` };
  }
  if (kind === 'new') {
    const rowsSel = []; for (const g of ranges) for (let r = g.r1; r <= g.r2; r++) if (!rowsSel.includes(r)) rowsSel.push(r);
    rowsSel.sort((a, b) => a - b);
    return { command: `new all rows ${rowsSel.map(r => r + 1).join(', ')} only ${ps.join(', ')}`, target: null, label: `Seçilen ${rowsSel.length} satırı yeni sayfaya aktar` };
  }
  const refs = compress(ranges);
  const formula = kind === 'concat' ? `TEXTJOIN(" ",TRUE,${refs})` : `${SEL[kind].fx}(${refs})`;
  // hedef: tek sütunsa seçimin altındaki ilk boş hücre, tek satırsa sağındaki, değilse seçimin altı (ilk sütun)
  const rMax = Math.max(...ranges.map(g => g.r2)), cMax = Math.max(...ranges.map(g => g.c2)), cMin = Math.min(...ranges.map(g => g.c1)), rMin = Math.min(...ranges.map(g => g.r1));
  const empty = (r, c) => !filled(wb.cell(si, r, c));
  let tr, tcc;
  if (cols.length === 1) { tcc = cols[0]; tr = rMax + 1; while (!empty(tr, tcc)) tr++; }
  else if (rMin === rMax) { tr = rMin; tcc = cMax + 1; while (!empty(tr, tcc)) tcc++; }
  else { tcc = cMin; tr = rMax + 1; while (!empty(tr, tcc)) tr++; }
  return { formula, target: { r: tr, c: tcc, addr: X.addr(tr, tcc) }, label: `${SEL[kind].label}: =${X.toDisplay(formula)} → ${X.addr(tr, tcc)}` };
}
function options(wb, si, ranges) {
  if (si == null) si = wb.active;
  const out = [];
  for (const kind of ['sum', 'avg', 'min', 'max', 'count', 'product', 'concat', 'def', 'new']) {
    let s; try { s = fromSelection(wb, si, ranges, kind); } catch (e) { s = null; }
    if (!s) continue;
    let preview = '';
    try {
      if (s.formula) { const v = X.evaluate(X.parse(s.formula), { model: wb, si, r: s.target.r, c: s.target.c }); preview = '=' + X.toDisplay(s.formula) + '  →  ' + X.formatValue(X.isRng(v) ? v.get(0, 0) : v); }
      else if (s.def) {
        const P = parseDefs(s.def), d = P.defs[Object.keys(P.defs)[0]], T = table(wb, si);
        let val = '';
        if (d && T.rows.length) { const env = makeEnv(wb, si, P); const comp = compileDef(env, d); try { const v = normOut(comp.run(null, T.rows[0], 0)); val = v instanceof RtErr ? v.code : X.formatValue(v); } catch (e) { val = e instanceof RtErr ? e.code : ''; } }
        preview = s.def + (val !== '' ? `  →  ${T.rows[0] + 1}. satır: ${val}` : '');
      } else preview = s.command;
    } catch (e) { preview = s.formula || s.def || s.command || ''; }
    out.push({ tür: kind, kind, label: SEL[kind].label, preview, suggestion: s });
  }
  return out;
}

// ================= Kart kataloğu =================
function trn(en) { return X.FN[en] ? X.FN[en].tr : en; }
function fcard(id, en, desc, enEx, title) {
  let trEx; try { trEx = '=' + X.toDisplay(X.toStore(enEx.replace(/^=/, ''))); } catch (e) { trEx = enEx; }
  return { id, cat: 'Klasik formüller', title: title || `${trn(en)} / ${en}`, desc, example: `${trEx}   ·   ${enEx}`, template: trEx, en: enEx, kind: 'formula' };
}
function buildCards() {
  const C = [];
  C.push(fcard('f-sum', 'SUM', 'Sayıları toplar. Aralık ya da tek tek hücre verilebilir.', '=SUM(D2:D15)'));
  C.push(fcard('f-average', 'AVERAGE', 'Sayıların ortalamasını verir; boş hücreleri saymaz.', '=AVERAGE(E2:E15)'));
  C.push(fcard('f-if', 'IF', 'Koşul doğruysa bir değer, yanlışsa başka bir değer döndürür.', '=IF(D2>50,"Büyük","Küçük")'));
  C.push(fcard('f-vlookup', 'VLOOKUP', 'Bir değeri başka tablonun ilk sütununda arar, aynı satırdan istenen sütunu getirir.', '=VLOOKUP(A2,Sayfa2!A:C,3,FALSE)'));
  C.push(fcard('f-countif', 'COUNTIF', 'Koşula uyan hücreleri sayar.', '=COUNTIF(I2:I15,"Aktif")'));
  C.push(fcard('f-sumif', 'SUMIF', 'Koşula uyan satırların başka bir sütundaki değerlerini toplar.', '=SUMIF(I2:I15,"Aktif",F2:F15)'));
  C.push(fcard('f-max', 'MAX', 'En büyük sayıyı bulur.', '=MAX(F2:F15)'));
  C.push(fcard('f-min', 'MIN', 'En küçük sayıyı bulur.', '=MIN(F2:F15)'));
  C.push(fcard('f-round', 'ROUND', 'Sayıyı istenen ondalık basamağa yuvarlar.', '=ROUND(F2*0.2,2)'));
  C.push(fcard('f-concat', 'CONCATENATE', 'Metinleri birleştirir; & işareti de aynı işi yapar.', '=CONCATENATE(A2," - ",B2)', `${trn('CONCATENATE')} / CONCATENATE · &`));
  C.push(fcard('f-amp', 'CONCATENATE', '& ile metin birleştirme (her Excel sürümünde çalışır).', '=A2&" ("&B2&")"', '& (birleştirme)'));
  C.push(fcard('f-today', 'TODAY', 'Bugünün tarihini verir; dosya her açıldığında güncellenir.', '=TODAY()'));
  C.push(fcard('f-iferror', 'IFERROR', 'Formül hata verirse hata yerine başka bir değer gösterir.', '=IFERROR(VLOOKUP(A2,Sayfa2!A:C,2,FALSE),0)'));
  C.push(fcard('f-xlookup', 'XLOOKUP', 'Yeni nesil arama: aranan değeri bir sütunda bulur, karşılığını başka sütundan getirir.', '=XLOOKUP(A2,Sayfa2!A2:A10,Sayfa2!C2:C10,"Yok")'));
  C.push(fcard('f-index-match', 'INDEX', 'İNDİS + KAÇINCI: herhangi bir yöne arama yapar (KAÇINCI konumu bulur, İNDİS değeri getirir).', '=INDEX(Sayfa2!B2:B10,MATCH(A2,Sayfa2!A2:A10,0))', `${trn('INDEX')}+${trn('MATCH')} / INDEX+MATCH`));
  C.push(fcard('f-countifs', 'COUNTIFS', 'Birden çok koşula birlikte uyan satırları sayar.', '=COUNTIFS(I2:I15,"Aktif",D2:D15,">10")'));
  C.push(fcard('f-and', 'AND', 'Tüm koşullar doğruysa DOĞRU verir (EĞER içinde sık kullanılır).', '=IF(AND(D2>10,I2="Aktif"),"Uygun","")'));
  const K = (id, cat, title, desc, example, kind) => C.push({ id, cat, title, desc, example, template: example, kind: kind || 'command' });
  const FD = 'Fonksiyon (def)';
  K('d-tutar', FD, 'def Tutar(Adet, Fiyat)', 'Fonksiyon adı hedef sütun, parametreler girdi sütunlarıdır (başlık adı ya da harf). Çalıştırınca her satıra uygulanır; mümkünse gerçek Excel formülü yazılır.', 'def Tutar(Adet, Fiyat): return Adet * Fiyat', 'def');
  K('d-harf', FD, 'def H(D, E)', 'Sütun harfleriyle de yazılabilir: H sütununa D × E × 0,9 yazar.', 'def H(D, E): return D * E * 0.9', 'def');
  K('d-if', FD, 'if / elif / else', 'Çok satırlı fonksiyon: koşula göre farklı sonuç. Metinler tırnaklı, sayılar tırnaksız yazılır.', 'def Seviye(Adet):\n    if Adet >= 100:\n        return "Toptan"\n    elif Adet >= 10:\n        return "Orta"\n    else:\n        return "Perakende"', 'def');
  K('d-uygun', FD, 'def UygunMu(Durum, Adet)', 'DOĞRU/YANLIŞ döndüren fonksiyon; komutlarda `if UygunMu()` diye süzgeç olarak kullanılır.', 'def UygunMu(Durum, Adet): return Durum == "Aktif" and Adet > 10', 'def');
  K('d-tarih', FD, 'Tarih karşılaştırma', 'Tarih biçimli sütun, tırnaklı tarih metniyle karşılaştırılabilir ("2026-11-28" ya da "28.11.2026").', 'def Bugunku(Tarih): return "Evet" if Tarih == "2026-11-28" else ""', 'def');
  K('d-cagri', FD, 'Fonksiyon içinden fonksiyon', 'Bir def başka bir def\'i çağırabilir; değersiz çağrıda aynı satırın sütunları kullanılır.', 'def Genel(Tutar): return Tutar + KDV()', 'def');
  const AK = 'Aktarma';
  K('c-new', AK, 'new D()', 'Fonksiyonu çalıştırır; yalnız değeri DEĞİŞEN satırları otomatik açılan yeni sayfaya aktarır (değerler + renkler).', 'new Tutar()');
  K('c-new-all', AK, 'new … all', 'Değişsin değişmesin tüm satırları yeni sayfaya aktarır.', 'new Tutar() all');
  K('c-wot', AK, 'wot (hariç)', 'Yeni sayfaya aktarırken verilen sütunları dışarıda bırakır.', 'new all wot Müşteri, Tarih');
  K('c-only', AK, 'only (yalnız)', 'Yalnız verilen sütunları aktarır.', 'new all only Ürün, Tutar');
  K('c-to', AK, 'to Sayfa', 'Yeni sayfa açmak yerine var olan sayfanın altına ekler (yoksa başlıkla açar).', 'to Rapor if Durum == "Aktif"');
  K('c-copy', AK, 'copy all to', 'Etkin sayfanın tamamını (formül, biçim, genişlik dahil) hedef sayfaya birebir kopyalar.', 'copy all to Yedek');
  K('c-dup', AK, 'duplicate', 'Etkin sayfayı "Ad (2)" adıyla çoğaltır; `to Ad` ile ad verilebilir.', 'duplicate');
  const RS = 'Satır seçimi';
  K('r-from', RS, 'rows 1:', 'O satırdan tablonun sonuna kadar (başlık satırı her zaman atlanır).', 'list rows 1:');
  K('r-range', RS, 'rows 5:15', 'Ekranda görünen satır numaralarıyla aralık.', 'list rows 5:15');
  K('r-pick', RS, 'rows 2, 7, 12', 'Tek tek satırlar; aralıkla karıştırılabilir (rows 2, 5:8, 12).', 'list rows 2, 7, 12');
  K('r-first', RS, 'rows first 10', 'İlk 10 veri satırı.', 'list rows first 10');
  K('r-last', RS, 'rows last 5', 'Son 5 veri satırı.', 'list rows last 5');
  const AR = 'Arama';
  K('s-choose', AR, 'choose', 'Arama kutusu açar; yazılan değer verilen sütunlarda aranır (önce tam eşleşme, yoksa içerir). Eşleşen satırlarda fonksiyon çalışır.', 'Tutar() choose Ürün and Müşteri');
  K('s-choose-all', AR, 'choose all', 'Tüm sütunlarda arar.', 'list choose all');
  K('s-append', AR, 'append … choose', 'Değeri başka sayfada (Düşeyara gibi) arar, bulunan satırı etkin sayfanın en altına yeni kayıt olarak ekler.', 'append Sayfa2 choose Ürün');
  K('s-choose-if', AR, 'choose all if', 'Arama sonucunu bir koşulla daha süzer; koşul bir fonksiyon olabilir.', 'list choose all if UygunMu()');
  const KO = 'Koşul ve işlem';
  K('k-if', KO, 'if', 'Satırları süzer. Metin ve tarih tırnaklı, sayı tırnaksız; and / or / not kullanılabilir.', 'list if Adet > 50 and Tarih == "2026-11-28"');
  K('k-color', KO, 'color', 'Uyan satırları boyar. Fonksiyonla yazılırsa yalnız o sütunun hücresi boyanır. `color none` rengi kaldırır.', 'color green if Durum == "Ödendi"');
  K('k-del', KO, 'del', 'Koşula / satır aralığına uyan satırları siler (koşulsuz silmez).', 'del if Adet == 0');
  K('k-move', KO, 'move to', 'Uyan satırları hedef sayfanın altına taşır (kaynaktan siler).', 'move to Arsiv if Durum == "Bitti"');
  K('k-move-row', KO, 'Satırı taşı', 'Satırı ya da satırları konuma taşır: move 2 to end · move 2 to 5 · move 5:7 to 2 · move 5 up (yukarı/aşağı) · move to start if …. Formüller yeni konumu gösterir.', 'move 2 to end');
  K('k-move-block', KO, 'Satır bloğunu taşı', 'Birden çok satır sıralarını koruyarak birlikte taşınır; hedef satır numarası bloğun yeni ilk satırıdır.', 'move 5:7 to 2');
  K('k-move-up', KO, 'Satırı yukarı / aşağı', 'Satırı verilen adım kadar yukarı ya da aşağı kaydırır (move 5 down 2).', 'move 5 up');
  K('k-move-col', KO, 'Sütunu taşı', 'Sütunu (harf ya da başlık adı) sona, başa, bir sütunun yerine ya da sıra numarasına taşır: move Fiyat to end · move A to C · move Durum to 2 · move Fiyat left.', 'move Fiyat to end');
  K('k-list', KO, 'list', 'Sayfayı değiştirmeden sonuç tablosu gösterir; sütun verilebilir.', 'list Ürün, Tutar if Tutar > 1000');
  const OZ = 'Özet';
  K('o-sum', OZ, 'sum', 'Sütunun altına gerçek TOPLA/SUM formülü yazar; yeniden çalıştırınca aynı hücreyi günceller.', 'Tutar() sum');
  K('o-avg', OZ, 'avg', 'Sütunun altına ORTALAMA/AVERAGE formülü yazar.', 'avg Fiyat');
  K('o-count', OZ, 'count', 'Sütundaki dolu hücreleri sayan formül yazar (BAĞ_DEĞ_DOLU_SAY/COUNTA).', 'count Ürün');
  K('z-chain', 'Zincir', '->', 'Adımları sırayla çalıştırır; bir adımın bulduğu / eklediği satırlarda sonraki adım devam eder.', 'append Sayfa2 choose all -> Tutar() -> color red if Tutar > 500');
  return C;
}
const CARDS = buildCards();

// ================= Örnek çalışma kitabı =================
function sample() {
  const wb = new XM.Workbook(); wb.name = 'Örnek Satış';
  const s1 = wb.sheets[0]; s1.name = 'Sayfa1';
  const set = (sh, r, c, v, s, f) => sh.cells.set(key(r, c), { v: v == null ? null : v, f: f == null ? null : f, s: s || null });
  const H = { b: true, bg: '#e8f0fe' }, TL = '#,##0.00 ₺', DT = 'dd.mm.yyyy';
  ['Ürün', 'Müşteri', 'Tarih', 'Adet', 'Fiyat', 'Tutar', 'KDV', 'Net', 'Durum'].forEach((h, c) => set(s1, 0, c, h, H));
  const rows = [
    ['Kalem', 'Ahmet Yılmaz', '2026-11-20', 120, 12.5, 'Aktif'],
    ['Defter', 'Ayşe Demir', '2026-11-21', 60, 45, 'Ödendi'],
    ['Çanta', 'Mehmet Kaya', '2026-11-22', 3, 650, 'Bitti'],
    ['Kulaklık', 'Zeynep Şahin', '2026-11-24', 8, 899, 'Aktif'],
    ['Silgi', 'İsmail Öztürk', '2026-11-25', 200, 7.5, 'Aktif'],
    ['Mouse', 'Ayşe Demir', '2026-11-26', 15, 349, 'Ödendi'],
    ['Klavye', 'Can Arslan', '2026-11-27', 4, 1250, 'Bitti'],
    ['Matara', 'Elif Çelik', '2026-11-28', 25, 180, 'Aktif'],
    ['Lamba', 'Ahmet Yılmaz', '2026-11-28', 6, 420, 'Aktif'],
    ['Defter', 'Gül Aydın', '2026-11-28', 0, 45, 'Bekliyor'],
    ['Kalem', 'Mehmet Kaya', '2026-11-18', 75, 12.5, 'Ödendi'],
    ['Kulaklık', 'Can Arslan', '2026-11-19', 2, 899, 'Ödendi'],
    ['Çanta', 'Zeynep Şahin', '2026-11-23', 1, 650, 'Aktif'],
    ['Mouse', 'Elif Çelik', '2026-11-27', 30, 349, 'Bitti']
  ];
  rows.forEach((x, i) => {
    const r = i + 1, ser = X.parseDateLoose(x[2]).v;
    set(s1, r, 0, x[0]); set(s1, r, 1, x[1]); set(s1, r, 2, ser, { nf: DT }); set(s1, r, 3, x[3]); set(s1, r, 4, x[4], { nf: TL });
    set(s1, r, 5, null, { nf: TL }, `D${r + 1}*E${r + 1}`);
    set(s1, r, 8, x[5]);
  });
  // tablonun sağında TR ve EN yazılmış örnek formüller (saklama biçimi İngilizce)
  const ex = [
    ['Örnek formüller (TR ve EN yazım)', null],
    ['Toplam adet — TOPLA', '=TOPLA(D2:D15)'],
    ['Toplam adet — SUM', '=SUM(D2:D15)'],
    ['Ortalama fiyat — ORTALAMA', '=ORTALAMA(E2:E15)'],
    ['Ortalama fiyat — AVERAGE', '=AVERAGE(E2:E15)'],
    ['İlk sipariş büyük mü — EĞER', '=EĞER(D2>50;"Büyük";"Küçük")'],
    ['İlk sipariş büyük mü — IF', '=IF(D2>50,"Big","Small")'],
    ['Kalemin kategorisi — DÜŞEYARA', '=DÜŞEYARA(A2;Sayfa2!A:C;3;YANLIŞ)'],
    ['Kalemin kategorisi — VLOOKUP', '=VLOOKUP(A2,Sayfa2!A:C,3,FALSE)'],
    ['Aktif sipariş sayısı — EĞERSAY', '=EĞERSAY(I2:I15;"Aktif")'],
    ['Aktif tutar — SUMIF', '=SUMIF(I2:I15,"Aktif",F2:F15)'],
    ['28.11.2026 siparişleri — ÇOKEĞERSAY', '=ÇOKEĞERSAY(C2:C15;TARİH(2026;11;28))'],
    ['En pahalı ürün — İNDİS+KAÇINCI', '=İNDİS(A2:A15;KAÇINCI(MAK(E2:E15);E2:E15;0))']
  ];
  ex.forEach((x, i) => {
    set(s1, i, 12, x[0], i === 0 ? { b: true } : null);
    if (x[1]) { const f = X.toStore(x[1].replace(/^=/, '')); set(s1, i, 13, null, /SUM\(|AVERAGE\(/.test(f) && /E2/.test(f) ? { nf: TL } : /SUMIF/.test(f) ? { nf: TL } : null, f); }
  });
  Object.assign(s1.colW, { 0: 96, 1: 130, 2: 96, 5: 110, 6: 100, 7: 100, 12: 250, 13: 110 });
  s1.freezeR = 1;
  const s2 = new XM.Sheet('Sayfa2');
  ['Ürün', 'Fiyat', 'Kategori'].forEach((h, c) => set(s2, 0, c, h, H));
  [['Kalem', 12.5, 'Kırtasiye'], ['Defter', 45, 'Kırtasiye'], ['Silgi', 7.5, 'Kırtasiye'], ['Çanta', 650, 'Aksesuar'], ['Matara', 180, 'Aksesuar'], ['Kulaklık', 899, 'Elektronik'], ['Mouse', 349, 'Elektronik'], ['Klavye', 1250, 'Elektronik'], ['Lamba', 420, 'Ev']]
    .forEach((x, i) => { set(s2, i + 1, 0, x[0]); set(s2, i + 1, 1, x[1], { nf: TL }); set(s2, i + 1, 2, x[2]); });
  s2.colW[2] = 110;
  wb.sheets.push(s2, new XM.Sheet('Arsiv'));
  wb.code = [
    '# Tutar: Adet × Fiyat (başlık adlarıyla yazılır; hedef = Tutar sütunu)',
    'def Tutar(Adet, Fiyat): return Adet * Fiyat',
    '',
    "# KDV: tutarın %20'si",
    'def KDV(Tutar): return Tutar * 0.20',
    '',
    '# Uygun mu: aktif ve 10 adetten fazla sipariş (komutlarda: if UygunMu())',
    'def UygunMu(Durum, Adet):',
    '    if Durum == "Aktif" and Adet > 10:',
    '        return True',
    '    return False',
    '',
    '# Harfli örnek: H (Net) sütununa D × E × 0,9 (%10 indirimli tutar) yazar',
    'def H(D, E): return D * E * 0.9',
    ''
  ].join('\n');
  wb.active = 0; wb.recalc(); wb.undoS = []; wb.redoS = []; wb.dirty = false;
  return wb;
}

// ================= Klasik formülü sütuna yönlendirme: `=D2*E2 to F` · `=D2*E2 to Tutar rows 5:15` =================
// Yazmaz, yalnız planlar. null: metin bu biçimde değil. { ok:false, error }: biçim bu ama hatalı.
// { ok:true, f, col, letter, header, newHeader, rows, cells:[{r,f}], skipped, overwrite, base }
function formulaTo(text, wb, si) {
  if (typeof text !== 'string' || text[0] !== '=') return null;
  if (si == null) si = wb.active;
  let cut = -1, len = 0, q = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (/\s/.test(ch)) { const m = /^\s+to\s+/i.exec(text.slice(i)); if (m) { cut = i; len = m[0].length; i += len - 1; } }
  }
  if (cut < 1) return null;
  const tail = text.slice(cut + len).trim();
  const tm = /^(.+?)(?:\s+(?:rows|satır|satir|satirlar|satırlar)\s+(.+))?$/i.exec(tail);
  if (!tm) return null;
  const bad = error => ({ ok: false, error });
  let f; try { f = X.toStore(text.slice(1, cut)); X.parse(f); } catch (e) { return bad('Formülde hata var: ' + (e && e.message || e)); }
  const T = table(wb, si);
  const name = tm[1].trim().replace(/^"(.*)"$/, '$1');
  let col = resolveIn(wb, T, name), newHeader = null;
  if (col < 0) {
    if (/^[A-Za-z]{1,2}$/.test(name)) col = X.colIndex(name.toUpperCase());
    else if (T.hr >= 0 && /^[\p{L}_][\p{L}\p{N}_ ]*$/u.test(name)) { col = T.c1 + 1; newHeader = name.replace(/_/g, ' '); }
    else return bad(`\`to ${name}\`: sütun bulunamadı (sütun harfi ya da başlık adı yazın)`);
  }
  if (!T.rows.length) return bad('Bu sayfada formülün uygulanacağı veri satırı yok');
  let rows = T.rows;
  if (tm[2]) {
    const items = [];
    for (const part of tm[2].split(/\s*(?:,|\s+and\s+|\s+ve\s+)\s*/i)) {
      const p = part.trim(); let m;
      if ((m = /^(first|ilk|last|son)\s+(\d+)$/i.exec(p))) items.push({ type: /^(first|ilk)$/i.test(m[1]) ? 'first' : 'last', n: +m[2] });
      else if ((m = /^(\d+)\s*:\s*(\d+)$/.exec(p))) items.push({ type: 'range', a: +m[1], b: +m[2] });
      else if ((m = /^(\d+)\s*:$/.exec(p))) items.push({ type: 'range', a: +m[1], b: Infinity });
      else if ((m = /^:\s*(\d+)$/.exec(p))) items.push({ type: 'range', a: 1, b: +m[1] });
      else if ((m = /^(\d+)$/.exec(p))) items.push({ type: 'range', a: +m[1], b: +m[1] });
      else return bad('`rows` biçimi: rows 1: · rows 5:15 · rows :15 · rows 2, 7, 12 · rows first 10 · rows last 5');
    }
    if (items.some(it => it.type === 'range' && (it.a < 1 || it.b < it.a))) return bad('`rows`: geçersiz aralık');
    rows = applyRows(T, items);
    if (!rows.length) return bad('`rows`: bu aralıkta veri satırı yok (başlık ve özet satırı sayılmaz)');
  }
  // formüldeki ilk göreli hücre başvurusunun satırı "örnek satır"dır; yoksa formül her satıra aynen yazılır
  // (çok satırlı aralık, ör. D2:D15, örnek satır sayılmaz: yalnız böyle aralık varsa formül kaydırılmaz)
  let base = null;
  try {
    const tk = X.tokenize(f);
    for (let k = 0; k < tk.length && base == null; k++) {
      const t = tk[k]; if (t.t !== 'ref' || t.ar) continue;
      const nx = tk[k + 1] && tk[k + 1].t === ':' ? tk[k + 2] : null, pv = tk[k - 1] && tk[k - 1].t === ':' ? tk[k - 2] : null;
      const other = nx && nx.t === 'ref' ? nx : pv && pv.t === 'ref' ? pv : null;
      if (other && other.r !== t.r) continue;
      base = t.r;
    }
  } catch (e) { }
  const cells = []; let skipped = 0, overwrite = 0;
  for (const r of rows) {
    const g = base == null || r === base ? f : X.shiftFormula(f, r - base, 0);
    if (/#REF!/i.test(g) && !/#REF!/i.test(f)) { skipped++; continue; }
    const old = wb.cell(si, r, col);
    if (filled(old) && old.f !== g) overwrite++;
    cells.push({ r, f: g });
  }
  if (!cells.length) return bad('Formül hiçbir satıra uygulanamadı (başvurular sayfanın dışına çıkıyor)');
  const x = T.cols.find(o => o.index === col);
  return { ok: true, f, col, letter: X.colName(col), header: newHeader || (x ? x.header : ''), newHeader, hr: T.hr, rows, cells, skipped, overwrite, base };
}
// Planı yazar (tek geri alma adımı). Dönen: yazılan hücre sayısı.
function applyFormulaTo(wb, si, plan) {
  if (!plan || !plan.ok) return 0;
  if (si == null) si = wb.active;
  wb.begin();
  if (plan.newHeader && plan.hr >= 0) {
    const left = wb.cell(si, plan.hr, plan.col - 1);
    wb.patchCell(si, plan.hr, plan.col, { v: plan.newHeader, f: null });
    if (left && left.s) wb.setStyle(si, plan.hr, plan.col, Object.assign({}, left.s, { nf: null }));
  }
  for (const x of plan.cells) wb.patchCell(si, x.r, plan.col, { f: x.f, v: null });
  wb.end();
  return plan.cells.length;
}

G.XCMD = {
  parseDefs, parse, isCommand, run, runDef, defToFormula, columns, resolveColumn, fromSelection, options, CARDS, sample, formulaTo, applyFormulaTo,
  // yardımcılar (arayüz ve testler için)
  table, norm, fold, COLORS, KEYWORDS: KW, BUILTINS: Object.keys(BUILTINS), METHODS: Object.keys(METHODS), isDef: t => typeof t === 'string' && /^\s*def\s/i.test(cleanText(t))
};
})(typeof window !== 'undefined' ? window : globalThis);
