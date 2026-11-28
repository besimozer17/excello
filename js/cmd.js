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
      // tırnaksız tarih: 30.11.2026 · 30/11/2026 · 2026-11-30 → tırnaklı tarih metni gibi ele alınır
      const dm = /^(?:\d{1,2}[./]\d{1,2}[./]\d{4}|(?:19|20)\d{2}-\d{2}-\d{2})(?![0-9A-Za-z_.])/.exec(src.slice(i));
      if (dm && !/[0-9A-Za-z_.]/.test(src[i - 1] || '')) { toks.push({ t: 'str', v: dm[0].replace(/\//g, '.'), s: i, e: i + dm[0].length, date: true }); i += dm[0].length; continue; }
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
  datestr: { a: [1, 1], fn: a => { const v = a[0]; if (v == null || v === '') return ''; const d = ymdOf(v); return pad2(d.d) + '.' + pad2(d.m) + '.' + d.y; } },
  // metin yöntemlerinin işlev biçimi (komutta: list upper(A) to G)
  upper: { a: [1, 1], fn: a => text(a[0]).toLocaleUpperCase('tr-TR') },
  lower: { a: [1, 1], fn: a => lcTR(text(a[0])) },
  title: { a: [1, 1], fn: a => lcTR(text(a[0])).replace(/(^|[^\p{L}])(\p{L})/gu, (m, x, y) => x + y.toLocaleUpperCase('tr-TR')) },
  strip: { a: [1, 1], fn: a => text(a[0]).trim() }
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
function makeEnv(wb, si, D, T) { return { wb, si, T: T || table(wb, si), D, cache: new Map(), ops: 0 }; }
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
      let c = resolveIn(wb, env.T, n.v);
      if (c < 0 && env.alias && !sc.locals && env.alias.has(k)) c = env.alias.get(k);   // value / değer: kaynak sütun
      if (c < 0) {
        if (!sc.locals && ALIASW.includes(k)) fail(`\`${n.v}\` (kaynak sütunun değeri) burada kullanılamaz: önce kaynak sütunu yazın (ör. list A if value > 50)`);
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
    case 'name': { const k = norm(n.v); if (sc.vars.has(k)) return sc.vars.get(k); if (sc.locals && sc.locals.has(k)) U(); let c = resolveIn(env.wb, env.T, n.v); if (c < 0 && sc.row && env.alias && env.alias.has(k)) c = env.alias.get(k); if (c < 0) U(); return refT(env, c); }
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
        case 'upper': return fnT('UPPER', [tr(A[0])], 'text');
        case 'lower': return fnT('LOWER', [tr(A[0])], 'text');
        case 'title': return fnT('PROPER', [tr(A[0])], 'text');
        case 'strip': return fnT('TRIM', [tr(A[0])], 'text');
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
  append: 'append', ekle: 'append', add: 'append', color: 'color', colour: 'color', renk: 'color', boya: 'color',
  del: 'del', delete: 'del', sil: 'del', move: 'move', tasi: 'move', list: 'list', listele: 'list', goster: 'list',
  sum: 'sum', topla: 'sum', avg: 'avg', average: 'avg', ortalama: 'avg', count: 'count', say: 'count', min: 'min', max: 'max',
  // boru hattı (kaynak → süzgeç → hedef)
  unique: 'unique', benzersiz: 'unique', tekil: 'unique', sort: 'sort', sirala: 'sort', top: 'top', bottom: 'bottom',
  link: 'link', bagla: 'link', apply: 'apply', with: 'apply', uygula: 'apply'
};
const CANON = new Set(['rows', 'wot', 'only', 'all', 'if', 'new', 'to', 'copy', 'duplicate', 'choose', 'append', 'color', 'del', 'move', 'list', 'sum', 'avg', 'count', 'min', 'max', 'without', 'delete', 'colour', 'average',
  'unique', 'sort', 'top', 'bottom', 'link', 'apply', 'with', 'name']);
// `name` (başlık) yumuşak anahtar kelimedir: ardından ad gelirse başlık, gelmezse sütun adı (Name / Ad sütunları bozulmasın)
const NAMEW = new Set(['name', 'ad', 'adi', 'baslik', 'isim']);
// koşulda / ifadede kaynak sütunun değeri (tabloda bu başlıkta sütun varsa o kazanır)
const ALIASW = ['value', 'deger'];
const TO_MODES = { column: 'col', col: 'col', sutun: 'col', kolon: 'col', sheet: 'sheet', sayfa: 'sheet', cell: 'cell', hucre: 'cell' };
const SORT_DIR = { asc: false, ascending: false, artan: false, desc: true, descending: true, azalan: true };
const CMP_OPS = ['>', '<', '>=', '<=', '==', '!=', '=', '<>'];
// yazım hatası önerisi: anahtar kelimeye 1 harf uzak (ya da iki harfi yer değişmiş) sözcük
const TYPO_KW = ['rows', 'only', 'copy', 'choose', 'append', 'color', 'delete', 'move', 'list', 'count', 'duplicate', 'unique', 'sort', 'bottom', 'link', 'apply', 'name', 'average', 'without', 'colour'];
function swapped(a, b) { if (a.length !== b.length) return false; const d = []; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d.push(i); return d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]; }
function typoOf(w) {
  const f = fold(w);
  if (f.length < 3 || Object.prototype.hasOwnProperty.call(KW, f) || NAMEW.has(f) || ALIASW.includes(f) || LOGIC.has(w) || POS_END.has(f) || POS_START.has(f) || Object.prototype.hasOwnProperty.call(COLORS, f)) return null;
  for (const k of TYPO_KW) { if (Math.abs(k.length - f.length) > 1) continue; if (lev(f, k) === 1 || swapped(f, k)) return k === 'colour' ? 'color' : k; }
  return null;
}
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
const kwOf = t => t && t.t === 'id' && Object.prototype.hasOwnProperty.call(KW, fold(t.v)) ? KW[fold(t.v)] : null;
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
  const err = (msg, t, fix) => errs.push(Object.assign({ msg, s: t ? t.s : src.length, e: t ? t.e : src.length }, fix ? { fix, word: t.v } : {}));
  // `and` / `ve` iki parça ARASINDA dolgu sözcüğüdür (ardından anahtar kelime / başlık / satır sonu gelirse)
  const isAndW = x => !!x && x.t === 'id' && (fold(x.v) === 'and' || fold(x.v) === 've');
  const fillerAt = k => isAndW(tk[k]) && (!tk[k + 1] || kwOf(tk[k + 1]) || isAndW(tk[k + 1]) || (tk[k + 1].t === 'id' && NAMEW.has(fold(tk[k + 1].v)) && nameFollows(k + 1)));
  // `name` / `ad` / `başlık` ardından ad geliyorsa başlık parçasıdır
  const nameFollows = k => { const x = tk[k + 1]; return !!x && (x.t === 'str' || x.t === 'bq' || x.t === 'num' || (x.t === 'id' && !kwOf(x) && !LOGIC.has(x.v))); };
  const isBuiltinCall = x => !!x && x.t === 'call' && x.v === x.v.toLowerCase() && Object.prototype.hasOwnProperty.call(BUILTINS, fold(x.v));
  // kaynak öğeleri: `A, C` (sütunlar) · `A * 1.2` · `upper(A)` · `Adet * Fiyat` (ifadeler); virgül ya da `and` ile ayrılır
  const srcItems = () => {
    const items = [];
    for (;;) {
      const j0 = i; let depth = 0, expect = true;
      while (i < tk.length) {
        const x = tk[i];
        if (depth === 0) {
          if (x.t === 'op' && (x.v === ',' || x.v === '->')) break;
          if (x.t === 'op' && CMP_OPS.includes(x.v)) break;
          if (expect) {
            if (x.t === 'id' && kwOf(x)) break;
            if (x.t === 'id' && NAMEW.has(fold(x.v)) && nameFollows(i) && i > j0) break;
            if (x.t === 'id' && LOGIC.has(x.v) && x.v !== 'not' && x.v !== 'değil') break;
            if (x.t === 'call' && !isBuiltinCall(x) && i === j0) break;
            if (x.t === 'hex') break;
          } else {
            if (x.t === 'id' || x.t === 'str' || x.t === 'num' || x.t === 'bq' || x.t === 'hex' || x.t === 'call') break;
          }
        }
        if (x.t === 'op') { if (x.v === '(' || x.v === '[') { depth++; expect = true; } else if (x.v === ')' || x.v === ']') { depth--; expect = false; } else expect = true; }
        else if (x.t === 'id' && LOGIC.has(x.v)) expect = true;
        else expect = false;
        i++;
      }
      if (i === j0) break;
      const toks = tk.slice(j0, i), a = toks[0], z = toks[toks.length - 1];
      const single = toks.length === 1 && (a.t === 'id' || a.t === 'bq' || a.t === 'str');
      items.push({ v: single ? a.v : src.slice(a.s, z.e), s: a.s, e: z.e, expr: !single, toks });
      if (tk[i] && tk[i].t === 'op' && tk[i].v === ',') { i++; continue; }
      if (isAndW(tk[i]) && !fillerAt(i)) { i++; continue; }
      break;
    }
    return items;
  };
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
      if (isAndW(t) && !fillerAt(i)) { expect = true; i++; continue; }
      break;
    }
    if (items.length && expect) err(`\`${b.word}\`: ayraçtan sonra ad bekleniyor`, tk[i] || null);
    if (required && !items.length) err(`\`${b.word}\` için en az bir sütun gerekli (ör. ${b.word} A, B)`, b.kwTok);
    return items;
  };
  // sayfa adı: tırnaklı ya da bitişik belirteçler; `Sayfa2!E5` · `"Mart Satış"!E` → { v: sayfa, ref: E5 }
  const sheetName = b => {
    const t = tk[i];
    const posW = x => x && x.t === 'id' && (POS_END.has(fold(x.v)) || POS_START.has(fold(x.v)));
    if (!t || t.t === 'call' || (t.t === 'id' && kwOf(t) && isCanon(t) && !posW(t))) { err(`\`${b.word}\` sonrasında ${b.kw === 'to' ? 'hedef (sütun, hücre ya da sayfa)' : 'sayfa adı'} bekleniyor`, t || b.kwTok); return null; }
    if (t.t === 'str' || t.t === 'bq') {
      i++;
      const bang = tk[i];
      if (bang && bang.t === 'op' && bang.v === '!' && bang.s === t.e && tk[i + 1] && tk[i + 1].s === bang.e && (tk[i + 1].t === 'id' || tk[i + 1].t === 'num')) {
        let j = i + 1; while (j + 1 < tk.length && tk[j + 1].s === tk[j].e && tk[j + 1].t !== 'call' && !(tk[j + 1].t === 'op' && tk[j + 1].v === ',')) j++;
        const ref = src.slice(tk[i + 1].s, tk[j].e); i = j + 1;
        return { v: t.v.trim(), s: t.s, e: tk[j].e, quoted: true, ref };
      }
      return { v: t.v.trim(), s: t.s, e: t.e, quoted: true };
    }
    if (t.t !== 'id' && t.t !== 'num') { err(`\`${b.word}\` sonrasında sayfa adı bekleniyor`, t); return null; }
    let j = i; while (j + 1 < tk.length && tk[j + 1].s === tk[j].e && tk[j + 1].t !== 'call' && !(tk[j + 1].t === 'op' && tk[j + 1].v === ',')) j++;
    const s = tk[i].s, e = tk[j].e; i = j + 1;
    const v = src.slice(s, e), k = v.lastIndexOf('!');
    if (k > 0 && k < v.length - 1) return { v: v.slice(0, k), s, e, ref: v.slice(k + 1) };
    return { v, s, e };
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
      if (isAndW(x) && !fillerAt(i)) { expect = true; i++; continue; }
      break;
    }
    if (!items.length) err(`\`${word}\` biçimi: ${word} 1: · ${word} 5:15 · ${word} :15 · ${word} 2, 7, 12 · ${word} first 10 · ${word} last 5`, tk[i] || t);
    else if (expect) err(`\`${word}\`: virgülden sonra satır numarası bekleniyor`, tk[i] || null);
    for (const it of items) if (it.type === 'range' && (it.a < 1 || it.b < it.a || it.a % 1 || (isFinite(it.b) && it.b % 1))) err(`\`${word}\`: ${it.a}:${it.b === Infinity ? '' : it.b} geçersiz aralık`, it);
    return items;
  };
  // örtük `if`: adımda `if` yoksa ve bir karşılaştırma varsa (list Tarih > "30.11.2026"), sol işlenenin önüne `if` konur
  if (!tk.some(x => kwOf(x) === 'if')) {
    let depth = 0;
    for (let k = 1; k < tk.length - 1; k++) {
      const x = tk[k];
      if (x.t === 'op' && (x.v === '(' || x.v === '[')) depth++; else if (x.t === 'op' && (x.v === ')' || x.v === ']')) depth--;
      if (depth || x.t !== 'op' || !['>', '<', '>=', '<=', '==', '!=', '=', '<>'].includes(x.v)) continue;
      let j = k - 1; const L = tk[j];
      if (!(L.t === 'id' || L.t === 'bq' || L.t === 'call' || L.t === 'str') || (L.t === 'id' && kwOf(L) && j === 0)) break;
      if (j > 0 && tk[j - 1].t === 'id' && (tk[j - 1].v === 'not' || tk[j - 1].v === 'değil')) j--;
      // adım doğrudan karşılaştırmayla başlıyorsa (Tarih > 30.11.2026) yine örtük if; isCommand sol işlenenin gerçek sütun olmasını ister
      tk.splice(j, 0, { t: 'id', v: 'if', s: tk[j].s, e: tk[j].s, implied: true, atStart: j === 0 });
      break;
    }
  }
  // `name Başlık` · `name Dikkatli OL` (tırnaksız ad bir sonraki anahtar kelimeye kadar) · `name X, Y`
  const nameStop = k => {
    const x = tk[k], f = fold(x.v), fx = typoOf(x.v), nx = tk[k + 1];
    if (!fx) return false;
    if (fx === 'color') return !!nx && (nx.t === 'hex' || (nx.t === 'id' && Object.prototype.hasOwnProperty.call(COLORS, fold(nx.v))));
    return f.length >= 5 && ['append', 'choose', 'unique', 'bottom', 'duplicate', 'delete'].includes(fx);
  };
  const nameBlock = () => {
    const t = tk[i]; const b = { kw: 'name', word: t.v, kwTok: t, s: t.s, e: t.e }; i++;
    const groups = []; let cur = [];
    const flush = () => { if (!cur.length) return; const a = cur[0], z = cur[cur.length - 1]; groups.push({ v: cur.length === 1 && (a.t === 'str' || a.t === 'bq') ? a.v : src.slice(a.s, z.e), s: a.s, e: z.e, words: cur.filter(x => x.t === 'id' || x.t === 'bq' || x.t === 'num').map(x => ({ v: x.t === 'num' ? x.raw : x.v, s: x.s, e: x.e })) }); cur = []; };
    while (i < tk.length) {
      const x = tk[i];
      if (x.t === 'op' && x.v === ',') { flush(); i++; continue; }
      if (x.t === 'call' || x.t === 'hex') break;
      if (x.t === 'id' && (kwOf(x) || fillerAt(i) || (x.implied) || nameStop(i))) break;
      if (x.t === 'op' && (CMP_OPS.includes(x.v) || x.v === '->')) break;
      cur.push(x); i++;
    }
    flush();
    b.items = groups;
    if (!groups.length) err('`name` için başlık adı gerekli (ör. name GEREKLİ · boşluklu: name Dikkatli OL · birden çok: name X, Y)', t);
    b.e = i > 0 ? Math.max(b.e, tk[i - 1].e) : b.e;
    blocks.push(b);
  };
  while (i < tk.length) {
    const t = tk[i];
    if (t.t === 'call' && !isBuiltinCall(t)) { blocks.push({ kw: 'fn', tok: t, s: t.s, e: t.e }); i++; continue; }
    const kw = kwOf(t);
    if (!kw) {
      const f = t.t === 'id' ? fold(t.v) : '';
      if (fillerAt(i) || (isAndW(t) && blocks.length)) { i++; continue; }
      if (t.t === 'id' && NAMEW.has(f) && nameFollows(i)) { nameBlock(); continue; }
      const prev = blocks[blocks.length - 1];
      const fx = t.t === 'id' ? typoOf(t.v) : null;
      if (fx) {
        err(`\`${t.v}\` anlaşılmadı; \`${fx}\` mı?`, t, fx); i++;
        // önerilen anahtar kelimenin değerini de atla (clor green → yalnız bir hata)
        const nx = tk[i];
        if (nx && fx === 'color' && (nx.t === 'hex' || (nx.t === 'id' && Object.prototype.hasOwnProperty.call(COLORS, fold(nx.v))))) i++;
        else if (nx && ['list', 'copy', 'sort', 'unique', 'choose', 'only', 'without', 'count', 'average'].includes(fx)) { const save = errs.length; srcItems(); errs.length = save; }
        else if (nx && fx === 'name' && nameFollows(i - 1)) { while (i < tk.length && !(tk[i].t === 'id' && kwOf(tk[i]))) i++; }
        continue;
      }
      if (prev && (prev.kw === 'to' || (prev.kw === 'append' && !prev.appendTo)) && prev.name && !prev.name.quoted && t.t === 'id') {
        // belirsiz: çok sözcüklü sayfa adı mı, hedeften sonra yazılmış kaynak sütun mu? tahmin etme, iki yorumu da söyle
        err(`\`${t.v}\` anlaşılmadı. Sayfa adında boşluk varsa tırnak içinde yazın: ${prev.word} "${src.slice(prev.name.s, t.e)}"; \`${t.v}\` kaynak sütunsa başa yazın: list ${t.v} … ${prev.word} ${prev.name.v}`, t); i++; continue;
      }
      // anahtar kelimesiz kaynak: `A choose 1,3 to E` · `Adet * Fiyat to G` · `upper(A) to G`
      if ((t.t === 'id' && !LOGIC.has(t.v) && !isRes(t.v) && !hasConst(t.v)) || t.t === 'bq' || isBuiltinCall(t)) {
        const b = { kw: 'list', word: '', implied: true, kwTok: null, s: t.s, e: t.e };
        b.items = srcItems();
        if (!b.items.length) { err(`Beklenmeyen: ${tokText(t)}`, t); i++; continue; }
        b.e = tk[i - 1].e; blocks.push(b); continue;
      }
      if (t.t === 'id') err(`\`${t.v}\` anlaşılmadı (komut bir anahtar kelimeyle, sütun adıyla ya da Fonksiyon() ile başlar)`, t);
      else err(`Beklenmeyen: ${tokText(t)}`, t);
      i++; continue;
    }
    const b = { kw, word: t.v, kwTok: t, s: t.s, e: t.e }; i++;
    if (t.implied) b.implied = true;
    if (t.atStart) b.atStart = true;
    switch (kw) {
      case 'if': {
        const j0 = i; let depth = 0, expect = true;
        while (i < tk.length) {
          const x = tk[i];
          if (depth === 0 && !expect) {
            if (x.t === 'call') break;
            if (x.t === 'id') {
              if (LOGIC.has(x.v)) { if (fillerAt(i)) break; expect = true; i++; continue; }
              break;   // tam bir işlenenden sonra gelen ad: koşul bitti (anahtar kelime ya da başka parça)
            }
            if (x.t === 'op' && (x.v === ',' || x.v === '->')) break;
            if (x.t === 'str' || x.t === 'num' || x.t === 'bq' || x.t === 'hex') break;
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
      case 'choose': {
        // choose 1,3 · choose 2:5 · choose first 3 · choose last 2 → sıra numarası; choose if … → süzgeç; yalın choose → seçim listesi
        const x = tk[i], nx = tk[i + 1], f = x && x.t === 'id' ? fold(x.v) : '';
        if (x && (x.t === 'num' || (x.t === 'op' && x.v === ':') || ((f === 'first' || f === 'last' || f === 'ilk' || f === 'son') && nx && nx.t === 'num'))) b.picks = rowsItems(t, t.v);
        else if (x && kwOf(x) === 'if') b.filterOnly = true;
        else if (x && kwOf(x) === 'all') { b.items = []; b.allNext = true; }   // choose all: ll ayrı blok kalır (eski davranış)
        else { b.items = list(false, b); if (!b.items.length) b.bare = true; }
        break;
      }
      case 'list': b.items = srcItems(); break;
      case 'sum': case 'avg': case 'count': case 'min': case 'max': case 'unique': b.items = list(false, b); break;
      case 'to': {
        const x = tk[i], nx = tk[i + 1], f = x && x.t === 'id' ? fold(x.v) : '';
        if (TO_MODES[f] && nx && (nx.t === 'id' || nx.t === 'str' || nx.t === 'bq' || (nx.t === 'num' && TO_MODES[f] !== 'sheet')) && !(nx.t === 'id' && kwOf(nx) && isCanon(nx))) { b.mode = TO_MODES[f]; i++; }
        b.name = sheetName(b); break;
      }
      case 'append': if (tk[i] && kwOf(tk[i]) === 'to') b.appendTo = true; else b.name = sheetName(b); break;
      case 'sort': {
        const items = [];
        while (i < tk.length) {
          const x = tk[i];
          if (!(x.t === 'str' || x.t === 'bq' || (x.t === 'id' && !kwOf(x) && !LOGIC.has(x.v) && !(NAMEW.has(fold(x.v)) && nameFollows(i))))) break;
          const it = { v: x.v, s: x.s, e: x.e, desc: false }; i++;
          const d = tk[i]; if (d && d.t === 'id' && Object.prototype.hasOwnProperty.call(SORT_DIR, fold(d.v))) { it.desc = SORT_DIR[fold(d.v)]; it.e = d.e; i++; }
          items.push(it);
          if (tk[i] && tk[i].t === 'op' && tk[i].v === ',') { i++; continue; }
          if (isAndW(tk[i]) && !fillerAt(i)) { i++; continue; }
          break;
        }
        if (!items.length) err(`\`${t.v}\` için sütun gerekli (ör. sort Tutar desc · sort Durum, Tutar desc · sırala Tutar azalan)`, t);
        b.items = items; break;
      }
      case 'top': case 'bottom': {
        let n = null, col = null;
        for (let k = 0; k < 2; k++) {
          const x = tk[i]; if (!x) break;
          if (x.t === 'num' && n == null) { n = x.v; i++; }
          else if (col == null && (x.t === 'str' || x.t === 'bq' || (x.t === 'id' && !kwOf(x) && !LOGIC.has(x.v)))) { col = { v: x.v, s: x.s, e: x.e }; i++; }
          else break;
        }
        if (n == null || col == null || n < 1 || n % 1) err(`\`${t.v}\` biçimi: ${t.v} 3 Tutar (${kw === 'top' ? 'en büyük' : 'en küçük'} 3 satır) · ${kw === 'top' ? 'bottom' : 'top'} 2 Fiyat`, t);
        b.n = n; b.col = col; break;
      }
      case 'apply': {
        const x = tk[i];
        if (x && x.t === 'call') { b.fn = { name: x.v, argSrc: x.argSrc, s: x.s, e: x.e }; i++; }
        else if (x && x.t === 'id' && !kwOf(x)) { b.fn = { name: x.v, argSrc: '', s: x.s, e: x.e }; i++; }
        else err(`\`${t.v}\` için fonksiyon gerekli (ör. ${t.v} Fonk() · list A apply Buyut() to G)`, t);
        break;
      }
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
      case 'copy': {
        const x = tk[i];
        if (x && x.t === 'id' && KW[fold(x.v)] === 'all') { b.all = true; i++; }
        // copy A to G · copy A, C to G · copy Adet * Fiyat to G: değerleri gönderir (list gibi kaynak)
        else if (x && ((x.t === 'id' && !kwOf(x) && !LOGIC.has(x.v)) || x.t === 'bq' || isBuiltinCall(x))) b.items = srcItems();
        break;
      }
    }
    b.e = i > 0 ? Math.max(b.e, tk[i - 1].e) : b.e;
    blocks.push(b);
  }
  return blocks;
}
function emptyStep(index, src, s) { return { index, src, s, fns: [], rows: null, wot: null, only: null, all: false, conds: [], new: false, to: null, copy: false, duplicate: false, choose: null, append: null, color: null, del: false, move: false, list: null, agg: [], spans: [], blocks: [], src: [] }; }
function parseStepCore(src, off, index, errors) {
  const st = emptyStep(index, src, off);
  const E0 = errors.length;
  const errs = [];
  const push = (msg, s, e, x) => errors.push(Object.assign({ step: index, msg, s: off + (s || 0), e: off + (e == null ? (s || 0) + 1 : e) }, x && x.fix ? { fix: x.fix, word: x.word } : {}));
  let tk;
  try { tk = mergeCalls(lex(src, true), src); } catch (e) { if (e instanceof SynErr) { push(e.msg, e.pos); return st; } throw e; }
  const blocks = segment(tk, src, errs);
  for (const e of errs) push(e.msg, e.s, e.e, e);
  const span = (s, e, type) => st.spans.push({ s: off + s, e: off + e, type });
  let toSpan = null;
  const once = (b, field) => { if (st[field] != null && st[field] !== false) push(`\`${b.word || 'kaynak'}\` bu adımda iki kez yazılmış`, b.s, b.e); };
  // kaynak öğeleri: sütun adı ya da ifade (`A * 1.2`, `upper(A)`)
  const srcOf = b => (b.items || []).map(x => {
    if (!x.expr) { span(x.s, x.e, 'col'); return { kind: 'col', v: x.v, s: off + x.s, e: off + x.e }; }
    (x.toks || []).forEach(t => span(t.s, t.t === 'call' ? t.s + t.v.length : t.e, t.t === 'str' ? 'str' : t.t === 'num' ? 'num' : t.t === 'call' ? 'fn' : t.t === 'op' ? 'op' : 'col'));
    let ast = null; try { ast = parseExpr(x.v); } catch (e) { if (e instanceof SynErr) push('Kaynak ifadesi: ' + e.msg, x.s + e.pos, x.e); else throw e; }
    return { kind: 'expr', v: x.v, ast, s: off + x.s, e: off + x.e };
  });
  const setSrc = (b, copy) => {
    const items = b.items || [];
    if (items.length && st.src.length) {
      const a = st.src.map(x => x.v).join(', '), c = items.map(x => x.v).join(', ');
      push(`Kaynak iki kez yazılmış: «${a}» ve «${c}». Hepsi kaynaksa tek yerde virgülle yazın (list ${a}, ${c}); biri hedefse başına to yazın (to ${c})`, b.s, b.e); return;
    }
    if (b.kw === 'list' && !b.implied) { if (st.explicitList) push('`list` bu adımda iki kez yazılmış', b.s, b.e); st.explicitList = true; }
    if (items.length) st.src = srcOf(b);
    st.list = { cols: st.src.filter(x => x.kind === 'col').map(x => x.v) };
    if (copy) st.copySrc = true;
  };
  st.src = [];
  for (const b of blocks) {
    st.blocks.push(Object.assign({ kw: b.kw, word: b.word || (b.tok && b.tok.v) || '', s: off + b.s, e: off + b.e }, b.implied ? { implied: true } : {}, b.kw === 'copy' && b.items ? { src: true } : {}, b.kw === 'choose' ? { pick: !!b.picks, bare: !!b.bare, filterOnly: !!b.filterOnly } : {}));
    if (b.kw === 'list' && b.implied) { setSrc(b); continue; }
    if (b.kw === 'if' && b.implied) {
      if (b.atStart) st.impliedStart = true;
      if (b.condS != null) {
        const cs = src.slice(b.condS, b.condE);
        (b.condToks || []).forEach(x => { if (x.t === 'str') span(x.s, x.e, 'str'); else if (x.t === 'num') span(x.s, x.e, 'num'); else if (x.t === 'id' || x.t === 'bq') span(x.s, x.e, LOGIC.has(x.v) ? 'op' : 'col'); else if (x.t === 'op') span(x.s, x.e, 'op'); });
        try { st.conds.push({ src: cs, ast: parseExpr(cs), implied: true }); } catch (e) { if (e instanceof SynErr) push('Koşul: ' + e.msg, b.condS + e.pos, b.condE); else throw e; }
      }
      continue;
    }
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
    if (b.kwTok) span(b.kwTok.s, b.kwTok.e, 'kw');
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
      case 'to': once(b, 'to'); if (b.name) { st.to = b.name.v; st.toQuoted = !!b.name.quoted; st.toRef = b.name.ref || null; st.toMode = b.mode || null; span(b.name.s, b.name.e, 'sheet'); toSpan = st.spans[st.spans.length - 1]; } break;
      case 'copy': if (b.items) setSrc(b, true); else { st.copy = true; st.copyAll = !!b.all; } break;
      case 'duplicate': st.duplicate = true; break;
      case 'choose':
        if (b.picks) { once(b, 'pick'); st.pick = b.picks; b.picks.forEach(x => span(x.s, x.e, 'num')); }
        else if (b.filterOnly) { st.chooseIf = true; }
        else if (b.bare) { once(b, 'pickAsk'); st.pickAsk = { s: off + b.s, e: off + b.e, word: b.word }; }
        else { once(b, 'choose'); const it = b.items || []; const all = !!b.allNext || (it.length === 1 && KW[fold(it[0].v)] === 'all'); st.choose = { all, cols: all ? [] : it.map(x => x.v) }; if (all) st.all = true; it.forEach(x => span(x.s, x.e, all ? 'kw' : 'col')); }
        break;
      case 'append': if (b.appendTo) { once(b, 'appendTo'); st.appendTo = true; } else { once(b, 'append'); if (b.name) { st.append = b.name.v; span(b.name.s, b.name.e, 'sheet'); } } break;
      case 'name': once(b, 'names'); st.names = (b.items || []).map(g => ({ v: g.v, s: off + g.s, e: off + g.e, words: g.words.map(w => ({ v: w.v, s: off + w.s, e: off + w.e })) })); (b.items || []).forEach(g => span(g.s, g.e, 'str')); break;
      case 'link': st.link = true; break;
      case 'unique': once(b, 'unique'); st.unique = { cols: (b.items || []).map(x => x.v) }; (b.items || []).forEach(x => span(x.s, x.e, 'col')); break;
      case 'sort': once(b, 'sort'); st.sort = (b.items || []).map(x => ({ v: x.v, desc: x.desc })); (b.items || []).forEach(x => span(x.s, x.e, 'col')); break;
      case 'top': case 'bottom': once(b, 'top'); if (b.col && b.n) { st.top = { dir: b.kw, n: b.n, col: b.col.v }; span(b.col.s, b.col.e, 'col'); } break;
      case 'apply': once(b, 'apply'); if (b.fn) { if (b.fn.argSrc && b.fn.argSrc.trim()) push(`\`${b.word} ${b.fn.name}(…)\`: parantez boş olmalı; kaynak değer fonksiyona kendiliğinden verilir`, b.s, b.e); st.apply = { name: b.fn.name }; span(b.fn.s, b.fn.s + b.fn.name.length, 'fn'); } break;
      case 'color': once(b, 'color'); if (b.value != null) { st.color = { value: b.value, hex: b.hex, mode: b.mode || null }; span(b.vs, b.vs + String(b.value).length, 'color'); } break;
      case 'del': st.del = true; break;
      case 'move': st.move = true;
        if (b.rowItems) { st.moveSrc = { type: 'rows', items: b.rowItems }; b.rowItems.forEach(x => span(x.s, x.e, 'num')); }
        if (b.colItems) { st.moveSrc = { type: 'cols', items: b.colItems.map(x => x.v) }; b.colItems.forEach(x => span(x.s, x.e, 'col')); }
        if (b.dir) { st.moveDir = { dir: b.dir.dir, n: b.dir.n }; span(b.dir.s, b.dir.e, 'kw'); }
        break;
      case 'list': setSrc(b); break;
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
  // `append Sayfa2 choose` (yalın): eskisi gibi tüm sütunlarda arama
  if (st.pickAsk && st.append) { st.choose = { all: true, cols: [] }; st.pickAsk = null; }
  // birleşim denetimi
  const others = st.fns.length || st.conds.length || st.rows || st.choose || st.append || st.color || st.del || st.move || st.list || st.agg.length || st.new || st.wot || st.only || st.all || st.pick || st.pickAsk || st.names || st.appendTo || st.unique || st.sort || st.top || st.apply || st.link;
  if (errors.length === E0) {
    if (st.appendTo && st.append) push('`append to …` (hedefe ekle) ile `append Sayfa` (başka sayfadan ekle) birlikte yazılmaz', 0, src.length);
    if (st.appendTo && (st.new || st.move || st.del)) push('`append to` hedefin altına yazar; `new` / `move` / `del` ile birlikte kullanılmaz', 0, src.length);
    if (st.move && (st.names || st.link || st.apply || st.src.length)) push('`move` satırları taşır; `name` / `link` / `apply` / kaynak sütun ile birlikte kullanılmaz (değer göndermek için: list A to E)', 0, src.length);
    if (st.del && (st.names || st.appendTo || st.to)) push('`del` satırları siler; hedef (`to` / `append to` / `name`) ile birlikte kullanılmaz', 0, src.length);
    if (st.agg.length && (st.appendTo || st.names)) push('`sum` / `avg` / `count` özeti sütunun altına yazar; `append to` / `name` ile birlikte kullanılmaz', 0, src.length);
    if (st.link && st.apply) push('`link` (canlı bağlantı) ile `apply` birlikte yazılmaz; fonksiyonun formül karşılığı varsa zaten formül yazılır', 0, src.length);
    if (st.copy && !st.to) push('`copy` için hedef gerekli: copy all to SayfaAdi', 0, src.length);
    if ((st.copy || st.duplicate) && others) push('`copy` / `duplicate` sayfanın tamamını kopyalar; başka blokla birlikte kullanılmaz', 0, src.length);
    if (st.move && !st.to && !st.moveDir) push('`move` için hedef gerekli: move 2 to end · move 5 up · move to Arsiv if …', 0, src.length);
    if (st.move && st.to && st.moveDir) push('`move`: yön (up / down / left / right) ile `to` birlikte yazılmaz', 0, src.length);
    const colMove = st.move && st.moveSrc && st.moveSrc.type === 'cols';
    if (st.moveDir && colMove && (st.moveDir.dir === 'up' || st.moveDir.dir === 'down')) push('Sütun taşırken left / right (sol / sağ) kullanın', 0, src.length);
    if (st.moveDir && !colMove && (st.moveDir.dir === 'left' || st.moveDir.dir === 'right')) push('Satır taşırken up / down (yukarı / aşağı) kullanın', 0, src.length);
    if (colMove && (st.conds.length || st.rows || st.choose || st.fns.length || st.color || st.list || st.agg.length || st.new)) push('Sütun taşıma (move Fiyat to end) tek başına kullanılır', 0, src.length);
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
    const st = parseStep(p.src, p.s, i, errors); st.lineText = line; steps.push(st);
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
  const defs = codeDefsOf(ctx); const dIdx = defs ? new Set(Object.keys(defs).map(norm)) : null;
  const wb = ctx && ctx.sheets ? ctx : null; let T = null;
  if (wb) { try { T = table(wb, wb.active); } catch (e) { T = null; } }
  if (/^(lookup|bul)\s+\$?[A-Z]{1,3}\$?[1-9]\d*\b/i.test(t)) return true;
  let P; try { P = parse(t); } catch (e) { return false; }
  if (P.errors.length && wb) { const t2 = protectTypos(cleanText(t), P, wb, defs); if (t2) { try { P = parse(t2); } catch (e) { return false; } } }
  if (P.errors.length || !P.steps.length) return false;
  const multi = P.steps.length > 1;
  if (!multi && !/[\s(]/.test(t)) return false; // tek kelime
  const colOk = n => /^[A-Z]{1,3}$/.test(n) || (!!T && resolveIn(wb, T, n) >= 0);
  // anahtar kelimesiz kaynak / örtük koşul için: gerçekten tablonun sütunu olmalı ("Ali to Veli" komut değil)
  const strictCol = n => { if (n == null) return false; n = String(n); if (ALIASW.includes(norm(n))) return false; if (!T) return /^[A-Z]{1,2}$/.test(n); const c = resolveIn(wb, T, n); return c >= T.c0 && c <= T.c1 && T.cols.length > 0; };
  const exprNames = ast => { const out = []; const walk = n => { if (!n || typeof n !== 'object') return; if (n.k === 'name') out.push(n.v); for (const k of ['a', 'b', 'c', 'obj']) if (n[k]) walk(n[k]); for (const k of ['items', 'args']) if (Array.isArray(n[k])) n[k].forEach(walk); }; walk(ast); return out; };
  const srcOk = (items, strict) => items.length > 0 && items.every(x => x.kind === 'col' ? (strict ? strictCol(x.v) : colOk(x.v)) : !!x.ast && (() => { const ns = exprNames(x.ast), ok1 = n => (strict ? strictCol(n) : colOk(n)); return ns.length > 0 && (ns.some(ok1) || !strict) && ns.every(n => ok1(n) || ALIASW.includes(norm(n))); })());
  const sheetOk = n => !!wb && wb.sheetIndex(n) >= 0;
  const Tact = T;
  for (const st of P.steps) {
    if (wb) { const fi = st.from ? wb.sheetIndex(String(st.from.sheet).trim()) : -1; if (st.from && fi < 0) return false; T = fi >= 0 ? table(wb, fi) : Tact; }
    const nb = st.blocks.length; let strong = 0, weakOk = true, english = true;
    for (const f of st.fns) {
      if (dIdx) { if (!dIdx.has(norm(f.name))) return false; }
      else { if (X.lookupFn(f.name)) return false; if (f.args.length && nb === 1) return false; }
      strong++;
    }
    if (st.impliedStart) { const a = st.conds[0] && st.conds[0].ast; const L = a && a.k === 'cmp' ? a.items[0] : null; if (!L || L.k !== 'name' || !strictCol(L.v)) return false; strong++; }
    for (const b of st.blocks) {
      if (b.kw === 'fn') continue;
      if (b.extra) { strong++; continue; }
      if (b.implied) {
        if (b.kw === 'list') { if (!srcOk(st.src, true)) return false; }
        if (b.kw === 'if' && !st.impliedStart && st.conds.length) strong++;
        continue;
      }
      if (!CANON.has(fold(b.word)) && !NAMEW.has(fold(b.word))) english = false;
      switch (b.kw) {
        case 'name': case 'link': break;
        case 'unique': case 'sort': case 'top': case 'bottom': {
          const cs = b.kw === 'unique' ? (st.unique ? st.unique.cols : []) : b.kw === 'sort' ? (st.sort || []).map(x => x.v) : st.top ? [st.top.col] : [];
          if (!cs.every(colOk)) weakOk = false; break;
        }
        case 'apply': if (!st.apply || (dIdx && !dIdx.has(norm(st.apply.name)))) return false; break;
        case 'if': { const a = st.conds[0] && st.conds[0].ast; if (a && (a.k === 'cmp' || a.k === 'and' || a.k === 'or' || a.k === 'not' || a.k === 'call')) strong++; else if (nb === 1) return false; break; }
        case 'color': if (nb === 1 && !multi) return false; strong++; break;
        case 'rows': case 'duplicate': strong++; break;
        case 'copy': if (b.src) { if (!srcOk(st.src, false)) return false; } strong++; break;
        case 'move': {
          const ms = st.moveSrc;
          if (!ms && !st.conds.length && !st.rows && !st.choose && !multi) return false;
          if (ms && ms.type === 'cols' && !(ms.items.every(colOk) && (st.toPos || st.moveDir || (st.to && colOk(st.to))))) return false;
          strong++; break;
        }
        case 'to': if (nb === 1 && !sheetOk(st.to)) return false; strong++; break;
        case 'append': if (st.appendTo) break; if (nb === 1 && !sheetOk(st.append)) return false; strong++; break;
        case 'choose':
          if (b.pick) { strong++; break; }
          if (b.filterOnly || b.bare) { if (!CANON.has(fold(b.word))) english = false; break; }
          if (CANON.has(fold(b.word)) || (st.choose && !st.choose.all && st.choose.cols.every(colOk))) strong++; else weakOk = false; break;
        case 'wot': case 'only': if (!(st[b.kw] || []).every(colOk)) weakOk = false; break;
        case 'list': if (st.src.length && !srcOk(st.src, false)) weakOk = false; else if (st.src.length) strong++; break;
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
    data.forEach((row, i) => row.forEach((x, j) => { if (x.v != null || x.s || x.f) wb.setCell(ti, r0 + i, j, { v: x.v, f: x.f || null, s: x.s }); }));
    out.rows = data.map((_, i) => r0 + i); out.cols = headers.map((h, j) => j); out.created = true; return out;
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
    row.forEach((x, j) => { const c = map[j]; if (c == null) return; if (x.v != null || x.s || x.f) wb.setCell(ti, r, c, { v: x.v, f: x.f || null, s: x.s }); });
    for (const c of fillCols) { const s0 = wb.cell(ti, lastData, c); wb.setCell(ti, r, c, { f: X.shiftFormula(s0.f, r - lastData, 0), s: s0.s }); }
    out.rows.push(r);
  });
  if (sumRows.length) refreshSummaries(wb, ti);
  out.cols = map.filter(c => c != null);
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

// ================= Boru hattı: kaynak → süzgeç → hedef =================
const RE_ADDR = /^\$?([A-Z]{1,3}|[a-z])\$?([1-9]\d{0,6})$/;
function parseAddrRef(s) { const m = RE_ADDR.exec(String(s || '').trim()); if (!m) return null; const c = X.colIndex(m[1].toUpperCase()), r = +m[2] - 1; if (c >= KC || r >= 1048576) return null; return { r, c }; }
function quoteSheet(n) { return /^[A-Za-z_À-￿][A-Za-z0-9_À-￿]*$/.test(n) && !/^[A-Za-z]{1,3}\d+$/.test(n) ? n : "'" + String(n).replace(/'/g, "''") + "'"; }
function renderAt(t, r, prefix) { let s = ''; const rn = r + 1; for (const x of t.p) s += typeof x === 'string' ? x : (prefix || '') + X.colName(x.c) + rn; return s; }
// Türkçe ayrılma eki: K5'ten · E16'dan · A20'den
function ablative(addr) {
  const m = /(\d+)$/.exec(addr); if (!m) return addr + "'den"; const n = +m[1];
  const last = n % 10, tens = n % 100, back = { 1: 'den', 2: 'den', 3: 'ten', 4: 'ten', 5: 'ten', 6: 'dan', 7: 'den', 8: 'den', 9: 'dan' };
  let suf;
  if (last) suf = back[last];
  else if (tens) suf = { 10: 'dan', 20: 'den', 30: 'dan', 40: 'tan', 50: 'den', 60: 'tan', 70: 'ten', 80: 'den', 90: 'dan' }[tens];
  else suf = n % 1000 ? 'den' : 'den';
  return addr + "'" + suf;
}
// Hatalı yazım önerisi verilen sözcük aslında sütun / sayfa / def adıysa (ör. «Lisa» sütunu) ters tırnakla korunup yeniden ayrıştırılır
function protectTypos(line, P, wb, defs) {
  const errs = P.errors; if (!errs.length || errs.some(e => !e.fix)) return null;
  let T = null; try { T = table(wb, wb.active); } catch (e) { T = null; }
  const D = defs || codeDefsOf(wb) || {};
  const known = w => (T && T.byKey.has(norm(w))) || wb.sheetIndex(w) >= 0 || Object.keys(D).some(n => norm(n) === norm(w));
  if (!errs.every(e => known(e.word))) return null;
  let out = line; for (const e of errs.slice().sort((a, b) => b.s - a.s)) out = out.slice(0, e.s) + '`' + out.slice(e.s, e.e) + '`' + out.slice(e.e);
  return out;
}
// `choose` (yalın) yerine seçilen sıra numaraları: choose 1,3,7 · choose 2:5 (ardışıklar kısaltılır)
function pickText(nums) {
  const a = [...new Set((nums || []).map(Number).filter(n => n >= 1 && n % 1 === 0))].sort((x, y) => x - y), out = [];
  for (let k = 0; k < a.length;) { let j = k; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(j - k >= 2 ? `${a[k]}:${a[j]}` : j > k ? `${a[k]}, ${a[j]}` : `${a[k]}`); k = j + 1; }
  return out.join(', ');
}
// metindeki step. adımın yalın `choose`'unu (ya da sayılı choose'unu) `choose <nums>` yapar; nums null → yalın `choose`
function fillChoose(line, step, nums) {
  const src = cleanText(line); const P = parse(src);
  const st = P.steps.find(s => s.index === (step || 0)) || P.steps[0]; if (!st) return src;
  const b = st.blocks.find(x => x.kw === 'choose' && (x.bare || x.pick)); if (!b) return src;
  const word = src.slice(b.s, b.e).match(/^\S+/)[0];
  const txt = nums && nums.length ? `${word} ${pickText(nums)}` : word;
  return src.slice(0, b.s) + txt + src.slice(b.e);
}
// hedef çözümleme: adres → hücre; var olan sayfa → sayfa; tablonun başlığı ya da 1–2 BÜYÜK harf → sütun; başka ad → sayfa
function resolveTarget(ctx, st) {
  const wb = ctx.wb, si = ctx.si;
  if (st.move || st.copy || st.duplicate) return null;
  if (st.new) return { kind: 'new' };
  if (st.to == null) return null;
  const raw = String(st.to).trim();
  const colIn = (ti, name, mode) => {
    const Tt = table(wb, ti); const c = resolveIn(wb, Tt, name);
    if (c >= 0) return { kind: 'col', si: ti, c };
    if (/^[A-Za-z]{1,3}$/.test(name) && (mode === 'col' || /^[A-Z]{1,3}$/.test(name))) { const ci = X.colIndex(name.toUpperCase()); if (ci < KC) return { kind: 'col', si: ti, c: ci }; }
    if (mode === 'col') { if (Tt.hr < 0 && Tt.cols.length) fail(`\`to column ${name}\`: «${wb.sheets[ti].name}» sayfasında başlık satırı yok; sütun harfi yazın (ör. to E)`); return { kind: 'col', si: ti, c: Tt.cols.length ? Tt.c1 + 1 : 0, newHeader: name.replace(/_/g, ' ') }; }
    return null;
  };
  if (st.toRef != null) {
    let ti = wb.sheetIndex(raw);
    if (ti < 0) {
      const h = closest(raw, sheetNames(wb));
      if (h) fail(`\`to ${raw}!${st.toRef}\`: «${raw}» sayfası yok; \`${h}\` mı? (yeni sayfa açmak için adı doğru yazın)`);
      ti = createSheet(ctx, raw); ctx.res.messages.push(`«${raw}» sayfası açıldı.`);
    }
    const a = parseAddrRef(st.toRef); if (a) return { kind: 'cell', si: ti, r: a.r, c: a.c };
    const x = colIn(ti, st.toRef, 'col'); if (x) return x;
    fail(`\`to ${raw}!${st.toRef}\`: sütun ya da hücre anlaşılmadı (ör. to ${raw}!E · to ${raw}!E5)`);
  }
  const mode = st.toMode;
  if (mode === 'sheet') return { kind: 'sheet', name: raw };
  if (mode === 'cell') { const a = parseAddrRef(raw); if (!a) fail(`\`to cell ${raw}\`: hücre adresi bekleniyor (ör. to cell E5)`); return { kind: 'cell', si, r: a.r, c: a.c }; }
  if (mode === 'col') return colIn(si, raw, 'col');
  if (!st.toQuoted) { const a = parseAddrRef(raw); if (a) { const tg = { kind: 'cell', si, r: a.r, c: a.c }; if (wb.sheetIndex(raw) >= 0) tg.note = `«${raw}» hücre adresi sayıldı; aynı adlı sayfaya yazmak için: to sheet ${raw}`; return tg; } }
  if (wb.sheetIndex(raw) >= 0) {
    const tg = { kind: 'sheet', name: raw };
    if (!st.toQuoted && colIn(si, raw, null)) tg.note = `«${raw}» adlı sayfa olduğu için sayfaya yazıldı; ${raw} sütunu için: to column ${raw}`;
    return tg;
  }
  if (!st.toQuoted) { const x = colIn(si, raw, null); if (x) return x; }
  return { kind: 'sheet', name: raw };
}
function strictColIn(wb, T, name) { const c = resolveIn(wb, T, name); return c >= T.c0 && c <= T.c1 && T.cols.length ? c : -1; }
// `name Gerekli A, C` (kaynak ayrıca yazılmadıysa): sondaki gerçek sütun adları kaynak, öncesi başlıktır
function splitNameSource(wb, T, st) {
  if (!st.names || st.src.length || st.fns.length || st.apply) return null;
  const W = []; st.names.forEach((g, gi) => g.words.forEach(w => W.push(Object.assign({ gi }, w))));
  for (let k = 1; k < W.length; k++) {
    if (!W.slice(k).every(w => strictColIn(wb, T, w.v) >= 0)) continue;
    const head = W[k - 1], names = [];
    for (let gi = 0; gi < head.gi; gi++) names.push(st.names[gi]);
    const g = st.names[head.gi], firstW = g.words[0], L = st.lineText || '';
    names.push({ v: L ? L.slice(firstW.s, head.e) : g.words.slice(0, g.words.findIndex(w => w.s === head.s) + 1).map(w => w.v).join(' '), s: firstW.s, e: head.e, words: [] });
    return { names, src: W.slice(k).map(w => ({ kind: 'col', v: w.v, s: w.s, e: w.e })) };
  }
  return null;
}
function valueAlias(wb, T, st, srcItems) {
  let c = -1, how = '';
  const firstCol = (srcItems || []).find(x => x.kind === 'col');
  if (firstCol) { c = resolveIn(wb, T, firstCol.v); how = 'ilk kaynak sütun'; }
  if (c < 0) for (const x of srcItems || []) if (x.kind === 'expr' && x.ast) { const ns = []; const walk = n => { if (!n || typeof n !== 'object') return; if (n.k === 'name') ns.push(n.v); for (const k of ['a', 'b', 'c', 'obj']) if (n[k]) walk(n[k]); for (const k of ['items', 'args']) if (Array.isArray(n[k])) n[k].forEach(walk); }; walk(x.ast); for (const n of ns) { const cc = resolveIn(wb, T, n); if (cc >= 0) { c = cc; how = 'ifadedeki ilk sütun'; break; } } if (c >= 0) break; }
  if (c < 0 && T.cols.length) { c = T.cols[0].index; how = 'tablonun ilk sütunu'; }
  return { c, how, map: c >= 0 ? new Map(ALIASW.map(k => [k, c])) : null };
}
const usesAlias = st => { const re = /(^|[^\p{L}\p{N}_`])(value|değer|deger|VALUE|DEĞER)(?![\p{L}\p{N}_])/u; return st.conds.some(c => re.test(c.src)) || st.src.some(x => x.kind === 'expr' && re.test(x.v)); };
// süzgeçlerin sabit sırası: (rows → koşul zaten uygulandı) → unique → sort → top/bottom → sıra numaralı choose → yalın choose (seçim listesi)
function cmpSort(a, b) {
  const blank = v => v == null || v === '';
  if (blank(a) || blank(b)) return blank(a) && blank(b) ? 0 : blank(a) ? 1 : -1;
  const rank = v => typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3;
  const ra = rank(a), rb = rank(b); if (ra !== rb) return ra - rb;
  if (ra === 0) return a - b; if (ra === 1) return a.localeCompare(b, 'tr', { sensitivity: 'base', numeric: true }); if (ra === 2) return (a ? 1 : 0) - (b ? 1 : 0); return 0;
}
async function postFilters(ctx, st, si, T, rows, srcCols) {
  const wb = ctx.wb, res = ctx.res;
  const v = (r, c) => { const x = wb.value(si, r, c); return X.isErr(x) ? null : x; };
  if (st.unique) {
    const cols = st.unique.cols.length ? st.unique.cols.map(n => mustCol(wb, T, n, '`unique`')) : (srcCols && srcCols.length ? srcCols : T.cols.map(c => c.index));
    const seen = new Set(), n0 = rows.length;
    rows = rows.filter(r => { const k = cols.map(c => { const x = v(r, c); return typeof x === 'string' ? 's' + fold(x) : typeof x + ':' + String(x); }).join('\u0001'); if (seen.has(k)) return false; seen.add(k); return true; });
    if (rows.length < n0) res.messages.push(`unique: ${n0 - rows.length} yinelenen satır atıldı.`);
  }
  if (st.sort && st.sort.length) {
    const keys = st.sort.map(x => ({ c: mustCol(wb, T, x.v, '`sort`'), desc: x.desc }));
    rows = rows.map((r, i) => ({ r, i })).sort((a, b) => { for (const k of keys) { const va = v(a.r, k.c), vb = v(b.r, k.c); const bl = x => x == null || x === ''; let d = cmpSort(va, vb); if (k.desc && !bl(va) && !bl(vb)) d = -d; if (d) return d; } return a.i - b.i; }).map(x => x.r);
  }
  if (st.top) {
    const c = mustCol(wb, T, st.top.col, '`' + st.top.dir + '`'), desc = st.top.dir === 'top';
    const vals = rows.filter(r => { const x = v(r, c); return x != null && x !== ''; });
    rows = vals.map((r, i) => ({ r, i })).sort((a, b) => { const d = cmpSort(v(a.r, c), v(b.r, c)); return (desc ? -d : d) || a.i - b.i; }).slice(0, st.top.n).map(x => x.r);
  }
  const pickBy = (nums, word) => {
    const n = rows.length, bad = nums.filter(k => k < 1 || k > n), ok = nums.filter(k => k >= 1 && k <= n);
    if (!ok.length) fail(`\`${word}\`: ${nums.length === 1 ? nums[0] + '. öğe' : 'seçilen sıra numaraları'} yok; sonuç ${n} satır${n ? ` (1–${n} arası yazın)` : ''}`);
    if (bad.length) res.messages.push(`${word}: ${bad.join(', ')}. öğe yok (sonuç ${n} satır); alınmadı.`);
    const seen = new Set(); return ok.filter(k => !seen.has(k) && seen.add(k)).map(k => rows[k - 1]);
  };
  if (st.pick) {
    const n = rows.length, nums = [];
    for (const it of st.pick) {
      if (it.type === 'first') for (let k = 1; k <= Math.min(it.n, n); k++) nums.push(k);
      else if (it.type === 'last') for (let k = Math.max(1, n - it.n + 1); k <= n; k++) nums.push(k);
      else { const b = it.b === Infinity ? Math.max(n, it.a) : it.b; for (let k = it.a; k <= b; k++) nums.push(k); }
    }
    rows = pickBy(nums, 'choose');
  }
  if (st.pickAsk) {
    if (typeof ctx.opts.pick !== 'function') fail('`choose` için seçim gerekli (ör. choose 1,3 · choose first 5 · choose 2:4)');
    const cols = srcCols && srcCols.length ? srcCols : T.cols.map(c => c.index);
    const info = { title: `Seçin — ${rows.length} satır`, sheetName: wb.sheets[si].name, step: ctx.stepNo, headers: cols.map(c => colLabel(T, c)), columns: cols.map(c => X.colName(c)),
      rows: rows.slice(0, 2000).map((r, k) => ({ n: k + 1, row: r + 1, cells: cols.map(c => wb.display(si, r, c)) })), total: rows.length, hasTarget: !!ctx.hasTarget, line: ctx.line };
    const ans = await ctx.opts.pick(info);
    if (ans == null || (Array.isArray(ans) && !ans.length)) fail('İptal edildi', { cancelled: true });
    rows = pickBy((Array.isArray(ans) ? ans : ans.nums || []).map(Number), 'choose');
  }
  return rows;
}
function lastFilledRows(wb, ti, cols, from, skip) {
  const set = new Set(cols), out = new Map(cols.map(c => [c, from - 1]));
  for (const [k, cell] of wb.sheets[ti].cells) { const c = kc(k); if (!set.has(c) || !filled(cell)) continue; const r = kr(k); if (r < from || (skip && skip.has(r))) continue; if (r > out.get(c)) out.set(c, r); }
  return out;
}
// Boru hattının yazma adımı: çıktı sütunlarını hesaplar, hedefe (sütun / hücre / etkin hücre / sayfa / yeni sayfa) yazar
async function pipeWrite(ctx, st, tg, rows, T, fnSpecs, rec) {
  const wb = ctx.wb, si = ctx.si, res = ctx.res, sname = wb.sheets[si].name;
  // 1) kaynak öğeleri
  let srcItems = st.src.slice(), names = st.names ? st.names.map(g => g.v) : null;
  const sp = splitNameSource(wb, T, st);
  if (sp) { srcItems = sp.src; names = sp.names.map(g => g.v); }
  const alias = valueAlias(wb, T, st, srcItems);
  if (usesAlias(st) && alias.how && alias.how !== 'ilk kaynak sütun' && !T.byKey.has('value') && !T.byKey.has('deger')) res.messages.push(`value = ${colLabel(T, alias.c)} (${alias.how}).`);
  const env = makeEnv(wb, si, ctx.D); env.alias = alias.map;
  const outs = [];
  const colOut = (c, label) => ({ kind: 'col', c, header: label || colLabel(T, c) });
  if (!srcItems.length && !fnSpecs.length) for (const c of pickCols(wb, T, st, null)) outs.push(colOut(c));
  const bases = [];
  for (const x of srcItems) {
    if (x.kind === 'col') { const c = mustCol(wb, T, x.v, '`list`'); bases.push({ kind: 'col', c, header: colLabel(T, c), ast: { k: 'name', v: T.cols.find(o => o.index === c) && T.cols.find(o => o.index === c).header || X.colName(c) } }); }
    else { if (!x.ast) fail('Kaynak ifadesi okunamadı: ' + x.v); const ce = compileRowExpr(env, x.ast, `\`${x.v}\``); bases.push({ kind: 'expr', f: ce.f, cols: [...ce.cols], ast: x.ast, header: x.v.length > 30 ? x.v.slice(0, 29) + '…' : x.v }); }
  }
  if (st.apply) {
    const d = lookupDef(ctx, st.apply.name);
    if (!d) fail(`\`${st.apply.name}\` adında fonksiyon (def) yok` + hint(st.apply.name, Object.keys(ctx.D.defs)) + `; önce \`def ${st.apply.name}(x): return …\` yazın`);
    const comp = compileDef(env, d);
    if (!bases.length) fail(`\`apply ${d.name}()\`: hangi sütuna? Örnek: list A apply ${d.name}() to G`);
    if (comp.params.length > 1) { const miss = comp.params.filter((p, i) => comp.paramCols[i] == null); if (miss.length) fail(`\`${d.name}\`: \`${miss[0]}\` sütunu bulunamadı (çok parametreli fonksiyonda parametre adları sütun adı olmalı; tek parametreli fonksiyon kaynağın değerini alır)` + hint(miss[0], headerNames(T))); }
    for (const b of bases) outs.push({ kind: 'apply', comp, base: b, header: `${d.name}(${b.header})` });
  } else outs.push(...bases);
  for (const x of fnSpecs) {
    if (!x.d) fail(`\`${x.f.name}\` adında fonksiyon (def) yok` + hint(x.f.name, Object.keys(ctx.D.defs)) + `; önce \`def ${x.f.name}(…): return …\` yazın`);
    const comp = compileDef(env, x.d);
    const miss = comp.params.filter((p, i) => comp.paramCols[i] == null && !(x.f.args && i < x.f.args.length));
    if (miss.length) fail(`\`${x.f.name}\`: \`${miss[0]}\` sütunu bulunamadı` + hint(miss[0], headerNames(T)));
    const argFns = x.f.args.length ? x.f.args.map(a => compileRowExpr(env, a.ast, `\`${x.f.name}(…)\``).f) : null;
    outs.push({ kind: 'fn', comp, argFns, argAsts: x.f.args.map(a => a.ast), header: x.d.name });
  }
  if (names && names.length > outs.length) fail(`\`name\`: ${names.length} başlık yazılmış ama ${outs.length} sütun gönderiliyor; fazla adı silin ya da kaynağa sütun ekleyin (ör. name ${outs.map((o, j) => 'Ad' + (j + 1)).join(', ')})`);
  const W = outs.length;
  // 2) hücre değerleri (DEĞER + sayı biçimi + dolgu; link → canlı formül)
  if (!rows.length) { res.messages.push('Uyan satır yok; hiçbir şey yazılmadı.'); rec.kind = 'write'; rec.count = 0; return; }
  const nfOf = (r, c) => { const cell = wb.cell(si, r, c); return cell && cell.s && cell.s.nf || null; };
  const firstNf = (r, cs) => { for (const c of cs || []) { const n = nfOf(r, c); if (n) return n; } return null; };
  const tplCache = new Map();
  const tplOf = (o) => {
    if (tplCache.has(o)) return tplCache.get(o);
    let t = null;
    try {
      if (o.kind === 'expr') t = trExpr(env, o.ast, { vars: new Map(), stack: new Set(), row: true });
      else if (o.kind === 'fn') t = translateFn(env, o.comp, o.argAsts.length ? o.argAsts : null);
      else if (o.kind === 'apply') t = o.comp.params.length === 1 ? translateFn(env, o.comp, [o.base.ast]) : translateFn(env, o.comp, null);
    } catch (e) { if (!(e instanceof Untr)) throw e; t = null; }
    tplCache.set(o, t); return t;
  };
  const ownNf = o => { if (o.kind !== 'fn' && o.kind !== 'apply') return null; const c = resolveIn(wb, T, o.comp.name); return c >= 0 && T.rows.length ? nfOf(T.rows[0], c) : null; };
  const data = rows.map(r => outs.map(o => {
    env.ops = 0; let v, cs = [];
    try {
      if (o.kind === 'col') { v = outVal(wb.value(si, r, o.c)); cs = [o.c]; }
      else if (o.kind === 'expr') { v = normOut(o.f({ r, depth: 0 })); cs = o.cols; }
      else if (o.kind === 'fn') { v = normOut(o.comp.run(o.argFns ? o.argFns.map(f => f({ r, depth: 0 })) : null, r, 0)); cs = [...o.comp.paramCols.filter(c => c != null), ...o.comp.cols]; }
      else { const bv = o.base.kind === 'col' ? readCell(wb, si, r, o.base.c) : o.base.f({ r, depth: 0 }); v = normOut(o.comp.params.length === 1 ? o.comp.run([bv], r, 0) : o.comp.run(null, r, 0)); cs = o.base.kind === 'col' ? [o.base.c] : o.base.cols; }
    } catch (e) { if (e instanceof RtErr) v = e; else throw e; }
    if (v instanceof RtErr) v = v.code;
    const s = {};
    if (o.kind === 'col') { const cell = wb.cell(si, r, o.c); if (cell && cell.s) { if (cell.s.nf) s.nf = cell.s.nf; if (cell.s.bg) s.bg = cell.s.bg; } }
    else if (typeof v === 'number') { const nf = ownNf(o) || firstNf(r, cs); if (nf) s.nf = nf; }
    return { v, s, r };
  }));
  // 3) hedef konumu
  const kind = tg ? tg.kind : 'none';
  const ab = (a, b) => a === b ? a : a + '–' + b;
  if (kind === 'none') {
    const headers = outs.map((o, j) => names && names[j] != null ? names[j] : o.header);
    res.list = { title: `«${sname}» — ${rows.length} satır`, sheet: sname, headers, columns: outs.map(o => o.kind === 'col' ? X.colName(o.c) : ''), rows: data.map(row => row.map(x => x.v == null ? '' : X.formatValue(x.v, x.s.nf))), rowNumbers: rows.slice() .map(r => r + 1) };
    if (st.color) { const cols = T.cols.map(c => c.index); for (const r of rows) for (const c of cols) wb.setStyle(si, r, c, { bg: st.color.hex }); res.messages.push(`${rows.length} satır boyandı (${st.color.value}).`); }
    rec.kind = 'list'; return;
  }
  if (kind === 'sheet' || kind === 'new') {
    let ti, created = false, newName = null;
    if (kind === 'new') { newName = uniqueSheetName(wb, 'Sonuç'); ti = createSheet(ctx, newName); created = true; }
    else { ti = wb.sheetIndex(tg.name); if (ti === si) fail('`to`: hedef sayfa etkin sayfanın kendisi olamaz (sütun için: to column ' + tg.name + ')'); if (ti < 0) { ti = createSheet(ctx, tg.name); created = true; } }
    const pre = quoteSheet(sname) + '!';
    const cellsOut = data.map((row, i) => row.map((x, j) => {
      const o = outs[j]; let f = null;
      if (st.link) { if (o.kind === 'col') f = pre + X.colName(o.c) + (rows[i] + 1); else { const t = tplOf(o); if (t) f = renderAt(t, rows[i], pre); } }
      return { v: f ? null : x.v, f, s: Object.keys(x.s).length ? x.s : null };
    }));
    const headers = outs.map((o, j) => names && names[j] != null ? names[j] : o.header);
    const hst = outs.map(o => (o.kind === 'col' && T.hr >= 0 && copyStyle(wb.cell(si, T.hr, o.c))) || (T.hr >= 0 && T.cols.length ? copyStyle(wb.cell(si, T.hr, T.cols[0].index)) : null) || { b: true });
    const ap = appendData(ctx, ti, headers, cellsOut, hst);
    if (created) { outs.forEach((o, j) => { if (o.kind === 'col') { const w = wb.sheets[si].colW[o.c]; if (w) wb.sheets[ti].colW[j] = w; } }); if (kind === 'new') wb.sheets[ti].freezeR = 1; }
    if (st.color) for (const r of ap.rows) for (const c of ap.cols) wb.setStyle(ti, r, c, { bg: st.color.hex });
    wb.recalc();
    const tn = wb.sheets[ti].name;
    if (kind === 'new') { res.newSheet = tn; ctx.activate = tn; res.messages.push(`Yeni sayfa «${tn}» açıldı: ${rows.length} satır, ${W} sütun.`); }
    else res.messages.push(`${rows.length} satır «${tn}» sayfasına ${created ? '(yeni açıldı) ' : 'altına '}eklendi.` + (ap.dropped.length ? ` Karşılığı olmayan sütunlar alınmadı: ${ap.dropped.join(', ')}.` : ''));
    if (tg.note) res.messages.push(tg.note);
    rec.kind = 'write'; rec.target = tn; rec.targetRows = ap.rows.map(r => r + 1); rec.cells = []; for (const r of ap.rows) for (const c of ap.cols) rec.cells.push([r, c]);
    return;
  }
  const ti = tg.si; const Tt = table(wb, ti);
  const tcs = []; for (let j = 0; j < W; j++) { const c = tg.c + j; if (c >= KC) fail('Hedef sayfanın sağ sınırını aşıyor'); tcs.push(c); }
  const isApp = !!st.appendTo && kind !== 'active';
  let hr = null, trs = [];
  if (kind === 'col') {
    let h;
    if (Tt.cols.length) h = Tt.hr >= 0 ? Tt.hr : Tt.start - 1; else h = 0;
    const headerless = Tt.cols.length > 0 && Tt.hr < 0;
    if (names && h < 0) fail(`\`name\`: «${wb.sheets[ti].name}» tablosunun başlık satırı yok ve üstünde boş satır yok; başlık için hücre adresi verin (ör. to ${X.colName(tg.c)}5 name ${names[0]})`);
    hr = h >= 0 && !(headerless && !names) ? h : null;
    const top = Math.max(0, h + 1);
    let start = top;
    if (isApp) { const L = lastFilledRows(wb, ti, tcs, top, Tt.summary); for (const c of tcs) start = Math.max(start, L.get(c) + 1); }
    for (let r = start; trs.length < rows.length; r++) { if (Tt.summary.has(r)) continue; trs.push(r); }
  } else {
    const r0 = tg.r; hr = names ? r0 : null;
    const top = names ? r0 + 1 : r0; let start = top;
    if (isApp) { const L = lastFilledRows(wb, ti, tcs, top, null); for (const c of tcs) start = Math.max(start, L.get(c) + 1); }
    for (let k = 0; k < rows.length; k++) trs.push(start + k);
  }
  if (trs[trs.length - 1] >= 1048576) fail('Hedef sayfanın alt sınırını aşıyor');
  // birleşik hücre
  const chkMerge = (r, c) => { const m = wb.mergeAt(ti, r, c); if (m && !(m.r1 === r && m.c1 === c)) fail(`${X.addr(r, c)} birleştirilmiş hücre alanında (${X.addr(m.r1, m.c1)}:${X.addr(m.r2, m.c2)}); önce birleştirmeyi kaldırın ya da başka bir hedef yazın`); };
  for (const c of tcs) { if (hr != null) chkMerge(hr, c); for (const r of trs) chkMerge(r, c); }
  // başlıklar
  const notes = [], hdrW = [];
  const tname = wb.sheets[ti].name, sameSh = ti === si;
  if (hr != null) tcs.forEach((c, j) => {
    const old = wb.value(ti, hr, c), oldS = old == null || old === '' ? '' : String(old);
    let want = names && names[j] != null ? names[j] : (kind === 'col' && !oldS ? (tg.newHeader && j === 0 ? tg.newHeader : outs[j].header) : null);
    if (tg.newHeader && !(names && names[j] != null) && j === 0 && !oldS) want = tg.newHeader;
    if (oldS && !(names && names[j] != null) && !isApp) want = null;
    if (want == null || norm(oldS) === norm(want) && oldS === want) return;
    if (oldS && isApp) { notes.push(`${X.colName(c)} sütununun başlığı «${oldS}» olduğu için değiştirilmedi`); return; }
    
    if (oldS) notes.push(`başlık «${oldS}» → «${want}»`);
    hdrW.push({ r: hr, c, v: want });
  });
  // üzerine yazma onayı (yalnız değer hücreleri; başlığı `name` açıkça istedi)
  const over = [];
  tcs.forEach((c, j) => trs.forEach((r, i) => { if (filled(wb.cell(ti, r, c))) over.push(X.addr(r, c)); }));
  if (over.length && !ctx.opts.overwrite) {
    const where = tcs.length === 1 ? `${X.colName(tcs[0])} sütununda` : `${X.colName(tcs[0])}–${X.colName(tcs[tcs.length - 1])} sütunlarında`;
    const message = `${where} ${over.length} dolu hücrenin üzerine yazılacak (${over.slice(0, 6).join(', ')}${over.length > 6 ? '…' : ''}).` + (kind === 'col' ? ` Altına eklemek için: append to ${X.colName(tcs[0])}` : '');
    if (typeof ctx.opts.confirm === 'function') { const okc = await ctx.opts.confirm({ message, count: over.length, cells: over }); if (!okc) fail('Vazgeçildi; hiçbir şey yazılmadı', { cancelled: true }); }
    else fail(message + ' — onay gerekli', { needConfirm: true, overwrite: over.length });
  }
  // 4) yaz
  const hstyle = c => {
    if (hr == null) return null;
    for (const cc of [c - 1, c + 1]) { if (cc < 0) continue; const x = wb.cell(ti, hr, cc); if (x && x.s && filled(x)) { const s = Object.assign({}, x.s); delete s.nf; return s; } }
    if (sameSh && T.hr >= 0 && hr === T.hr && T.cols.length) { const x = wb.cell(si, T.hr, T.cols[0].index); if (x && x.s) { const s = Object.assign({}, x.s); delete s.nf; return s; } }
    return null;
  };
  for (const h of hdrW) { const old = wb.cell(ti, h.r, h.c); wb.setCell(ti, h.r, h.c, { v: h.v, f: null, s: (old && old.s) || hstyle(h.c) }); }
  const pre = sameSh ? '' : quoteSheet(sname) + '!';
  const verify = [];
  data.forEach((row, i) => row.forEach((x, j) => {
    const r = trs[i], c = tcs[j], o = outs[j], srcR = rows[i];
    let f = null;
    if (st.link) { if (o.kind === 'col') f = pre + X.colName(o.c) + (srcR + 1); else { const t = tplOf(o); if (t) f = renderAt(t, srcR, pre); } }
    else if ((o.kind === 'fn' || o.kind === 'apply') && sameSh && r === srcR) { const t = tplOf(o); if (t) { f = renderAt(t, srcR, ''); verify.push({ r, c, v: x.v }); } }
    const old = wb.cell(ti, r, c); const s = Object.assign({}, old && old.s, x.s);
    wb.setCell(ti, r, c, { v: f ? null : x.v, f, s: Object.keys(s).length ? s : null });
  }));
  wb.recalc();
  if (verify.length) { let bad = false; for (const y of verify) if (!same(wb.value(ti, y.r, y.c), y.v)) { bad = true; break; } if (bad) { for (const y of verify) wb.patchCell(ti, y.r, y.c, { f: null, v: y.v }); wb.recalc(); } else rec.mode = 'formula'; }
  if (st.color) for (const r of trs) for (const c of tcs) wb.setStyle(ti, r, c, { bg: st.color.hex });
  // 5) ileti
  const a1 = X.addr(trs[0], tcs[0]), a2 = X.addr(trs[trs.length - 1], tcs[tcs.length - 1]);
  const rng = a1 === a2 ? a1 : `${a1}:${a2}`, n = rows.length * W;
  const ws = st.link ? 'bağlantı' : 'değer';
  const sheetTxt = sameSh ? '' : `«${tname}» sayfasında `;
  let msg;
  if (kind === 'col') {
    const cn = tcs.length === 1 ? `${X.colName(tcs[0])} sütununa` : `${ab(X.colName(tcs[0]), X.colName(tcs[tcs.length - 1]))} sütunlarına`;
    const hd = hdrW.length ? ` (başlık: ${hdrW.map(h => '«' + h.v + '»').join(', ')})` : '';
    msg = `${sheetTxt}${cn}${hd} ${n} ${ws} ${isApp ? 'eklendi' : 'yazıldı'} (${rng}).`;
  } else {
    const start = X.addr(hr != null ? hr : trs[0], tcs[0]);
    msg = `${sheetTxt}${ablative(start)} ${hr != null ? 'başlık ' + names.map(x => '«' + x + '»').join(', ') + ', altına' : (W > 1 ? 'aşağı ve sağa' : 'aşağı')} ${n} ${ws} ${isApp ? 'eklendi' : 'yazıldı'} (${rng}).`;
  }
  if (rec.mode === 'formula') msg += ' Fonksiyonun Excel formülü yazıldı.';
  if (st.color) msg += ` Yazılan hücreler boyandı (${st.color.value}).`;
  if (notes.length) msg += ' ' + notes.join('; ') + '.';
  if (over.length) msg += ` ${over.length} dolu hücrenin üzerine yazıldı.`;
  if (tg.note) msg += ' ' + tg.note + '.';
  res.messages.push(msg);
  rec.kind = 'write'; rec.target = tname; rec.range = rng; rec.targetRows = trs.map(r => r + 1); rec.header = hr != null ? hr + 1 : null;
  rec.cells = []; for (const r of trs) for (const c of tcs) rec.cells.push([r, c]);
}

// ================= Komut yürütme =================
async function execStepCore(ctx, st) {
  const wb = ctx.wb, si = ctx.si, res = ctx.res;
  const rec = { kind: 'filter', rows: [], count: 0, sheet: wb.sheets[si].name };
  if (st.copy || st.duplicate) { rec.kind = st.duplicate ? 'duplicate' : 'copy'; rec.sheet = doCopy(ctx, st); res.steps.push(rec); ctx.chain = null; return; }
  if (st.move && st.moveSrc && st.moveSrc.type === 'cols') { rec.kind = 'move'; rec.mode = 'column'; rec.columns = doMoveCols(ctx, si, st); res.steps.push(rec); ctx.chain = null; return; }
  const posMove = !!(st.move && (st.toPos || st.moveDir));
  const picked = !!(st.pick || st.pickAsk || st.top);
  if (posMove && !st.conds.length && !st.rows && !st.choose && !picked && !ctx.chain) fail('`move`: hangi satırlar? Örnek: move 2 to end · move 5:7 to 2 · move 5 up · move to end if Durum == "Bitti"');
  if ((st.del || (st.move && !posMove)) && !st.conds.length && !st.rows && !st.choose && !picked) fail(`\`${st.del ? 'del' : 'move'}\`: koşul ya da satır aralığı gerekli (ör. ${st.del ? 'del if Adet == 0' : 'move to Arsiv if Durum == "Bitti"'}); tüm tabloyu silmemek için çalıştırılmadı`);
  let src = si;
  if (st.append) { src = findSheet(wb, st.append, '`append`'); if (src === si) fail('`append`: kaynak sayfa etkin sayfanın kendisi olamaz'); }
  let T = table(wb, src);
  if (!T.cols.length) fail(`«${wb.sheets[src].name}» sayfası boş`);
  const fnSpecs = st.fns.map(f => ({ f, d: lookupDef(ctx, f.name) }));
  // ---- boru hattı hedefi: to E · to E5 · to Sayfa2!E · append to E · name · etkin boş hücre ----
  let tg = st.append ? null : resolveTarget(ctx, st);
  const isLast = ctx.stepNo === ctx.nSteps - 1;
  if (!tg && !st.append && !st.move && !st.del && !st.agg.length && isLast && (st.list || st.copySrc || st.apply) && st.src.length > 0 && !st.fns.length && ctx.opts.active && ctx.opts.active.r != null) {
    const a = ctx.opts.active, T0 = table(wb, si);
    const inside = T0.cols.length && a.c >= T0.c0 && a.c <= T0.c1 && a.r >= (T0.hr >= 0 ? T0.hr : T0.start) && a.r <= T0.last;
    if (!inside && !filled(wb.cell(si, a.r, a.c))) tg = { kind: 'active', si, r: a.r, c: a.c };
  }
  if (st.copySrc && !tg) fail('`copy`: nereye? (ör. copy A to G · copy A to Sayfa2!B · copy A to K5 · ya da boş bir hücre seçip yalnız copy A yazın)');
  if (st.appendTo && tg && tg.kind === 'new') fail('`append to` ile `new` birlikte kullanılmaz');
  const pipe = !st.append && !st.move && !st.del && !!((tg && (tg.kind === 'col' || tg.kind === 'cell' || tg.kind === 'active')) || st.appendTo || st.names || st.link || st.apply || st.copySrc ||
    st.src.some(x => x.kind === 'expr') || (st.list && tg && (tg.kind === 'sheet' || tg.kind === 'new')));
  ctx.hasTarget = !!tg;
  if (pipe) {
    const sp = splitNameSource(wb, T, st);
    const al = valueAlias(wb, T, st, sp ? sp.src : st.src);
    let rows;
    if (st.rows) rows = applyRows(T, st.rows);
    else if (!st.all && ctx.chain) rows = ctx.chain.filter(r => T.rowSet.has(r));
    else rows = T.rows.slice();
    if (st.choose) { const ch = await doChoose(ctx, st, si, T, rows); rows = ch.rows; rec.term = ch.term; }
    const condEnv = makeEnv(wb, si, ctx.D); condEnv.alias = al.map;
    rows = filterRows(condEnv, st.conds.map(c => compileRowExpr(condEnv, c.ast, '`if`')), rows);
    const srcCols = (sp ? sp.src : st.src).filter(x => x.kind === 'col').map(x => resolveIn(wb, T, x.v)).filter(c => c >= 0);
    rows = await postFilters(ctx, st, si, T, rows, srcCols);
    rec.rows = rows.map(r => r + 1); rec.count = rows.length;
    if (!tg) {
      // hedefsiz dönüşüm / ifade: sonuç penceresinde göster (sayfa değişmez)
      await pipeWrite(ctx, st, { kind: 'none' }, rows, T, fnSpecs, rec);
    } else await pipeWrite(ctx, st, tg, rows, T, fnSpecs, rec);
    ctx.chain = rows; res.steps.push(rec); return;
  }
  if (tg && tg.note && tg.kind === 'sheet') res.messages.push(tg.note);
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
    if (conds.length) { const envS = makeEnv(wb, src, ctx.D); envS.alias = valueAlias(wb, T, st, st.src).map; rows = filterRows(envS, conds.map(c => compileRowExpr(envS, c.ast, '`if` («' + wb.sheets[src].name + '»)')), rows); }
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
  // tablo bir kez okunur (20 000 satırda her table() ~100 ms); sütun açılınca yenilenir
  let Tcur = st.append || src !== si ? table(wb, si) : T;
  for (const x of fnSpecs) {
    let col = resolveIn(wb, Tcur, x.f.name);
    if (col < 0) {
      if (!x.d && !st.choose) fail(`\`${x.f.name}\` sütunu bulunamadı` + hint(x.f.name, headerNames(Tcur)));
      col = createColumn(ctx, si, x.f.name); Tcur = table(wb, si);
    }
    fis.push({ name: x.f.name, d: x.d, col, args: x.f.args });
  }
  if (fis.some(f => f.d)) {
    // bağımlılık: girdi sütunu boşsa ve onu üreten def varsa önce o çalışır; adımdaki fonksiyonlar bağımlılık sırasıyla çalışır
    const depEnv = makeEnv(wb, si, ctx.D, Tcur), depCache = new Map();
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
  const condEnv = makeEnv(wb, si, ctx.D, Tcur);
  const Tsi = Tcur;
  condEnv.alias = valueAlias(wb, Tsi, st, st.src).map;
  const targetSet = new Set(fis.map(f => f.col));
  const cc = conds.map(c => compileRowExpr(condEnv, c.ast, '`if`'));
  const isAfter = c => [...c.cols].some(x => targetSet.has(x));
  rows = filterRows(condEnv, cc.filter(c => !isAfter(c)), rows);
  // fonksiyonlar
  const changed = new Set(); let ran = false;
  for (const fi of fis) {
    if (fi.d) { const r = runFn(ctx, makeEnv(wb, si, ctx.D, ran ? null : Tcur), fi, rows); r.changed.forEach(x => changed.add(x)); ran = true; if (rec.kind === 'filter') rec.kind = 'run'; rec.mode = r.mode; rec.formula = r.formula; }
    else if (found) {
      let n = 0;
      for (const r of rows) { if (!found.has(r)) continue; const v = found.get(r); const old = wb.value(si, r, fi.col); if (!same(old, v)) { changed.add(r); } wb.patchCell(si, r, fi.col, { v, f: null }); n++; }
      wb.recalc(); ran = true; if (rec.kind === 'filter') rec.kind = 'run';
      res.messages.push(`${fi.name}: bulunan değer ${n} satıra yazıldı.`);
    }
  }
  rows = filterRows(condEnv, cc.filter(isAfter), rows);
  if ((st.new || st.to) && ran && !st.all) rows = rows.filter(r => changed.has(r));
  if (st.unique || st.sort || st.top || st.pick || st.pickAsk) rows = await postFilters(ctx, st, si, table(wb, si), rows, (st.src || []).filter(x => x.kind === 'col').map(x => resolveIn(wb, Tsi, x.v)).filter(c => c >= 0));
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
// ================= `from Sayfa` (başka sayfadan kaynak) · `lookup` (bir hücreyi arama kutusu yapma) =================
const LOOKUP_W = new Set(['lookup', 'bul']);
const FROM_W = new Set(['from', 'kaynak']);
// `lookup K1 in Sayfa2 get Fiyat, Kategori to L1 [by Ürün] [name A, B] [with list]` — adımın tamamıdır, parça sırası serbest
function parseLookup(src) {
  let tk; try { tk = lex(src, true); } catch (e) { return null; }
  const li = tk.findIndex(t => t.t === 'id' && LOOKUP_W.has(fold(t.v)));
  if (li < 0) return null;
  const nxt = tk[li + 1];
  // yalnız adımın başında ya da ardından hücre / in / get geliyorsa komuttur ("Bul" başlıklı sütun karışmasın)
  const isAddrT = t => !!t && t.t === 'id' && RE_ADDR.test(t.v) && /^[A-Z]/.test(t.v);
  const keyW = t => t && t.t === 'id' ? fold(t.v) : '';
  if (!(isAddrT(nxt) || ['in', 'from', 'get', 'getir'].includes(keyW(nxt)) || (nxt && (nxt.t === 'id' || nxt.t === 'str') && tk[li + 2] && tk[li + 2].t === 'op' && tk[li + 2].v === '!'))) return null;
  const L = { kind: 'lookup', word: tk[li].v, s: 0, e: src.length, cell: null, sheet: null, get: null, all: false, by: null, pos: null, names: null, list: false, parts: [] };
  const errs = []; const E = (msg, t) => errs.push({ msg: '`' + L.word + '`: ' + msg, s: t ? t.s : 0, e: t ? t.e : src.length });
  const KEYS = new Set(['in', 'from', 'get', 'getir', 'by', 'to', 'with', 'liste', 'list']);
  const isKey = t => !!t && t.t === 'id' && (KEYS.has(fold(t.v)) || NAMEW.has(fold(t.v)) || LOOKUP_W.has(fold(t.v)));
  const isFill = t => !!t && ((t.t === 'op' && t.v === ',') || (t.t === 'id' && (t.v === 'and' || t.v === 've')));
  const cellAt = j => {
    // [Sayfa!]K1
    const a = tk[j];
    if (a && (a.t === 'id' || a.t === 'str') && tk[j + 1] && tk[j + 1].t === 'op' && tk[j + 1].v === '!' && isAddrT(tk[j + 2])) { const p = parseAddrRef(tk[j + 2].v); return { n: 3, v: { sheet: a.v, r: p.r, c: p.c } }; }
    if (isAddrT(a)) { const p = parseAddrRef(a.v); return { n: 1, v: { sheet: null, r: p.r, c: p.c } }; }
    return null;
  };
  const listAt = j => { const out = []; let k = j; while (k < tk.length) { const t = tk[k]; if (isKey(t)) break; if (isFill(t)) { if (isKey(tk[k + 1]) || !tk[k + 1]) break; k++; continue; } if (t.t === 'id' || t.t === 'str' || t.t === 'bq') { let e = k; if (t.t === 'id') while (tk[e + 1] && tk[e + 1].t === 'id' && !isKey(tk[e + 1]) && tk[e + 1].s > tk[e].e && src.slice(tk[e].e, tk[e + 1].s) === ' ' && false) e++; out.push(t.v); k = e + 1; continue; } break; } return { n: k - j, v: out }; };
  let j = 0;
  while (j < tk.length) {
    const t = tk[j], f = keyW(t);
    if (isFill(t)) { j++; continue; }
    if (j === li) { j++; const c = cellAt(j); if (c) { L.cell = c.v; j += c.n; } continue; }
    if (f === 'in' || f === 'from') { const a = tk[j + 1]; if (a && (a.t === 'id' || a.t === 'str') && !isKey(a)) { L.sheet = a.v; j += 2; } else { E('`' + t.v + '` sonrasında sayfa adı gerekli (ör. in Sayfa2)', t); j++; } continue; }
    if (f === 'get' || f === 'getir') { const a = tk[j + 1]; if (a && a.t === 'id' && (fold(a.v) === 'all' || fold(a.v) === 'hepsi' || fold(a.v) === 'tumu')) { L.all = true; j += 2; continue; } const l = listAt(j + 1); if (!l.v.length) E('`' + t.v + '` sonrasında getirilecek sütunlar gerekli (ör. get Fiyat, Kategori · get all)', t); L.get = (L.get || []).concat(l.v); j += 1 + l.n; continue; }
    if (f === 'by') { const a = tk[j + 1]; if (a && (a.t === 'id' || a.t === 'str' || a.t === 'bq') && (!isKey(a) || NAMEW.has(fold(a.v)))) { L.by = a.v; j += 2; } else { E('`by` sonrasında anahtar sütun gerekli (ör. by Ürün)', t); j++; } continue; }
    if (f === 'to') { const c = cellAt(j + 1); if (c) { L.pos = c.v; j += 1 + c.n; } else { E('`to` sonrasında hücre gerekli (ör. to L1 · to Sayfa3!B2)', t); j++; } continue; }
    if (NAMEW.has(f)) { const k0 = j + 1; let k = k0; const out = []; let cur = []; while (k < tk.length && !isKey(tk[k])) { const q = tk[k]; if (q.t === 'op' && q.v === ',') { if (cur.length) out.push(cur.join(' ')); cur = []; } else if (q.t === 'str') { if (cur.length) out.push(cur.join(' ')); cur = []; out.push(q.v); } else if (q.t === 'id' || q.t === 'num') cur.push(src.slice(q.s, q.e).replace(/_/g, ' ')); else break; k++; } if (cur.length) out.push(cur.join(' ')); if (!out.length) E('`name` sonrasında başlık gerekli', t); L.names = out; j = k; continue; }
    if (f === 'with' && tk[j + 1] && ['list', 'liste'].includes(keyW(tk[j + 1]))) { L.list = true; j += 2; continue; }
    if (f === 'liste' || f === 'list') { L.list = true; j++; continue; }
    if (!L.cell) { const c = cellAt(j); if (c) { L.cell = c.v; j += c.n; continue; } }
    E('`' + (t.raw || t.v) + '` anlaşılmadı. Biçim: lookup K1 in Sayfa2 get Fiyat, Kategori to L1 (isteğe bağlı: by Ürün · name … · with list)', t); j++;
  }
  if (!errs.length) {
    if (!L.cell) E('arama hücresi gerekli (ör. lookup K1 in Sayfa2 get Fiyat)');
    else if (!L.sheet) E('kaynak sayfa gerekli (ör. in Sayfa2)');
    else if (!L.all && !(L.get && L.get.length)) E('getirilecek sütunlar gerekli (ör. get Fiyat, Kategori · get all)');
  }
  return { L, errs };
}
// `from Sayfa2`: adımın kaynağı başka sayfa (grafik / görsel parçaları ayıklandıktan sonraki metinde aranır)
function extractFrom(rest) {
  let tk; try { tk = lex(rest, true); } catch (e) { return null; }
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i], a = tk[i + 1];
    if (t.t !== 'id' || !FROM_W.has(fold(t.v)) || !a || !(a.t === 'id' || a.t === 'str') || (a.t === 'id' && (kwOf(a) || CLIP_W.has(fold(a.v))))) continue;
    return { sheet: a.v, s: t.s, e: a.e, rest: rest.slice(0, t.s) + ' '.repeat(a.e - t.s) + rest.slice(a.e) };
  }
  return null;
}
function litOf(wb, s, r, c) {
  // hücre değerini koşulda kullanılacak sabite çevir (metin / tarih tırnaklı, sayı tırnaksız)
  const v = wb.value(s, r, c);
  if (v == null || v === '') return '""';
  if (typeof v === 'number') { const nf = wb.numFmt ? wb.numFmt(s, r, c) : null; return nf && X.isDateFormat(nf) ? '"' + wb.display(s, r, c) + '"' : String(v); }
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  return '"' + String(X.isErr(v) ? v.code : v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}
const RE_CELLCOND = /(==|!=|<>|>=|<=|=|>|<)(\s*)(\$?[A-Z]{1,3}\$?[1-9]\d{0,6})(?![A-Za-z0-9_(!:])/g;
// kaynak tablo + arama hücresi + getirilecek sütunlar → hedefe canlı formül (her Excel sürümünde çalışır)
function doLookup(ctx, L) {
  const wb = ctx.wb, res = ctx.res, home = ctx.si;
  const S = wb.sheetIndex(String(L.sheet).trim());
  if (S < 0) fail('`' + L.word + '`: «' + L.sheet + '» sayfası yok' + hint(L.sheet, sheetNames(wb)));
  const Ts = table(wb, S);
  if (!Ts.cols.length || !Ts.rows.length) fail('`' + L.word + '`: «' + wb.sheets[S].name + '» sayfasında tablo yok');
  const cs = L.cell.sheet != null ? wb.sheetIndex(String(L.cell.sheet).trim()) : home;
  if (cs < 0) fail('`' + L.word + '`: «' + L.cell.sheet + '» sayfası yok' + hint(L.cell.sheet, sheetNames(wb)));
  let key;
  if (L.by != null) key = mustCol(wb, Ts, L.by, '`by`');
  else { key = Ts.cols[0].index; for (const c of Ts.cols) { const k = numericCol(wb, S, c.index, Ts.rows); if (k.any && !k.num) { key = c.index; break; } } }
  const gets = L.all ? Ts.cols.map(c => c.index).filter(c => c !== key) : L.get.map(n => mustCol(wb, Ts, n, '`get`'));
  if (!gets.length) fail('`' + L.word + '`: getirilecek sütun yok');
  if (L.names && L.names.length !== gets.length) fail('`name`: ' + gets.length + ' sütun için ' + L.names.length + ' başlık yazılmış');
  let ti = cs, tr = L.cell.r, tc = L.cell.c + 1;
  if (L.pos) { ti = L.pos.sheet != null ? wb.sheetIndex(String(L.pos.sheet).trim()) : home; if (ti < 0) fail('`to`: «' + L.pos.sheet + '» sayfası yok' + hint(L.pos.sheet, sheetNames(wb))); tr = L.pos.r; tc = L.pos.c; }
  const sname = wb.sheets[S].name, pre = ti === S ? '' : quoteSheet(sname) + '!';
  const cellRef = (cs === ti ? '' : quoteSheet(wb.sheets[cs].name) + '!') + '$' + X.colName(L.cell.c) + '$' + (L.cell.r + 1);
  if (ti === cs) for (let j = 0; j < gets.length; j++) if (tc + j === L.cell.c && (tr === L.cell.r || (L.names && tr + 1 === L.cell.r))) fail('`' + L.word + '`: hedef, arama hücresinin üstüne geliyor; başka bir yer yazın (ör. to ' + X.addr(L.cell.r, L.cell.c + 1) + ')');
  const hrow = L.names ? tr : null, frow = L.names ? tr + 1 : tr;
  // üzerine yazma denetimi
  const over = [];
  for (let j = 0; j < gets.length; j++) for (const r of (hrow != null ? [hrow, frow] : [frow])) { const o = wb.cell(ti, r, tc + j); if (filled(o)) over.push(X.addr(r, tc + j)); }
  if (over.length && !ctx.opts.overwrite) {
    const info = { message: over.length + ' dolu hücrenin üzerine yazılacak (' + over.slice(0, 6).join(', ') + (over.length > 6 ? '…' : '') + ').', cells: over };
    if (typeof ctx.opts.confirm === 'function') { /* eşzamanlı akışta sorulamaz: çağıran önce sorar */ }
    if (!ctx._lookupOk) { const e = new Error(info.message + ' — onay gerekli'); e.cmd = true; e.needConfirm = true; e.info = info; throw e; }
  }
  const kL = X.colName(key);
  const hst = Ts.hr >= 0 ? copyStyle(wb.cell(S, Ts.hr, Ts.cols[0].index)) : { b: true };
  gets.forEach((g, j) => {
    const gL = X.colName(g);
    const f = 'IFERROR(INDEX(' + pre + gL + ':' + gL + ',MATCH(' + cellRef + ',' + pre + kL + ':' + kL + ',0)),"")';
    wb.patchCell(ti, frow, tc + j, { f, v: null });
    const nf = wb.numFmt ? wb.numFmt(S, Ts.rows[0], g) : null; if (nf && nf !== 'General') wb.setStyle(ti, frow, tc + j, { nf });
    if (hrow != null) { wb.patchCell(ti, hrow, tc + j, { v: L.names[j], f: null }); if (hst) wb.setStyle(ti, hrow, tc + j, Object.assign({}, hst, { nf: null })); }
  });
  let listNote = '';
  if (L.list) {
    const sh = wb.sheets[cs]; wb.snapSheet(cs); if (!sh.dv) sh.dv = [];
    sh.dv = sh.dv.filter(d => !(d.range && d.range.r1 === L.cell.r && d.range.r2 === L.cell.r && d.range.c1 === L.cell.c && d.range.c2 === L.cell.c));
    sh.dv = sh.dv.concat([{ type: 'list', range: { r1: L.cell.r, c1: L.cell.c, r2: L.cell.r, c2: L.cell.c }, src: '=' + quoteSheet(sname) + '!$' + kL + '$' + (Ts.rows[0] + 1) + ':$' + kL + '$' + (Ts.rows[Ts.rows.length - 1] + 1), msg: 'Bu değer «' + sname + '» tablosunda yok.' }]);
    listNote = ' Arama hücresine açılır liste eklendi.';
  }
  wb.recalc();
  const kName = colLabel(Ts, key), cur = wb.display(cs, L.cell.r, L.cell.c);
  let dup = 0; if (cur !== '') { const kv = wb.value(cs, L.cell.r, L.cell.c); for (const r of Ts.rows) if (same(wb.value(S, r, key), kv)) dup++; }
  const rng = X.addr(frow, tc) + (gets.length > 1 ? ':' + X.addr(frow, tc + gets.length - 1) : '');
  res.messages.push(X.addr(L.cell.r, L.cell.c) + ' arama kutusu oldu: yazılan değer «' + sname + '» sayfasının «' + kName + '» sütununda aranır; ' + gets.map(g => colLabel(Ts, g)).join(', ') + ' → ' + (ti !== home ? '«' + wb.sheets[ti].name + '» ' : '') + rng + ' (canlı formül).' +
    (cur === '' ? ' ' + X.addr(L.cell.r, L.cell.c) + ' şu an boş: aranacak değeri yazın.' : dup > 1 ? ' «' + cur + '» ' + dup + ' satırda var; ilki getirilir.' : dup === 0 ? ' «' + cur + '» bulunamadı (sonuç boş).' : '') + listNote);
  res.steps.push({ kind: 'lookup', sheet: wb.sheets[ti].name, cell: X.addr(L.cell.r, L.cell.c), range: rng, cells: gets.map((g, j) => [frow, tc + j]), count: 0, rows: [] });
}

// ================= Ek eylemler: `add graph …` · `add pic …` (adımın içinde, istenen sayıda) =================
// Parça `add graph` / `graph` / `add pic` / `pic` ile başlar; kendi sözcükleri (to, x, y, xN, yN, tür, name, size, color,
// fit, from clipboard, "adres") bittiği yerde biter. Öncesi / sonrası boru hattının kalanıdır (konumlar korunur).
const GRAPH_W = new Set(['graph', 'chart', 'grafik']);
const PIC_W = new Set(['pic', 'picture', 'image', 'img', 'gorsel', 'resim']);
const ADD_W = new Set(['add', 'ekle']);
const EXTRA_TYPO = ['graph', 'chart', 'grafik', 'pic', 'picture', 'image', 'resim'];
const GTYPES = { column: 'column', columns: 'column', sutun: 'column', bar: 'bar', cubuk: 'bar', line: 'line', cizgi: 'line', pie: 'pie', pasta: 'pie', area: 'area', alan: 'area',
  scatter: 'scatter', dagilim: 'scatter', doughnut: 'doughnut', donut: 'doughnut', halka: 'doughnut', stacked: 'stacked', yigilmis: 'stacked' };
const GTYPE_TR = { column: 'sütun', bar: 'çubuk', line: 'çizgi', pie: 'pasta', area: 'alan', scatter: 'dağılım', doughnut: 'halka', stacked: 'yığılmış sütun' };
const RE_AXIS = /^([xyXY])(\d{0,3})$/;
const SIZE_W = new Set(['size', 'boyut']);
const ROW_W = new Set(['row', 'satir']);
const CLIP_W = new Set(['clipboard', 'pano', 'panodan']);
function extraTypo(w) { const f = fold(w); if (f.length < 3 || EXTRA_TYPO.includes(f)) return null; let best = null, bd = 9; for (const k of EXTRA_TYPO) { const d = lev(f, k); if (d < bd) { bd = d; best = k; } } return bd <= (f.length >= 5 ? 2 : 1) ? best : null; }
function extractExtras(src) {
  const tk = lex(src, true), extras = [], errs = [];
  const isId = (t, set) => !!t && t.t === 'id' && set.has(fold(t.v));
  const isAddr = t => !!t && t.t === 'id' && RE_ADDR.test(t.v) && /\d/.test(t.v);
  const isAxis = t => !!t && t.t === 'id' && RE_AXIS.test(t.v);
  const opIs = (t, v) => !!t && t.t === 'op' && t.v === v;
  const localKey = t => !!t && t.t === 'id' && (isAxis(t) || kwOf(t) === 'to' || kwOf(t) === 'color' || NAMEW.has(fold(t.v)) || SIZE_W.has(fold(t.v)) || Object.prototype.hasOwnProperty.call(GTYPES, fold(t.v)) || fold(t.v) === 'fit' || fold(t.v) === 'sigdir' || fold(t.v) === 'from' || CLIP_W.has(fold(t.v)));
  let i = 0;
  while (i < tk.length) {
    const t = tk[i], nx = tk[i + 1];
    let kind = null, s = t.s, j = i, word = null;
    const n2 = tk[i + 2]; let preType = null;
    const isType = q => !!q && q.t === 'id' && Object.prototype.hasOwnProperty.call(GTYPES, fold(q.v));
    if (isId(t, ADD_W) && isType(nx) && n2 && n2.t === 'id' && GRAPH_W.has(fold(n2.v))) { kind = 'graph'; j = i + 3; word = n2.v; preType = GTYPES[fold(nx.v)]; }
    else if (isType(t) && nx && nx.t === 'id' && GRAPH_W.has(fold(nx.v)) && !(i > 0 && kwOf(tk[i - 1]) === 'to')) { kind = 'graph'; j = i + 2; word = nx.v; preType = GTYPES[fold(t.v)]; }
    else if (isId(t, ADD_W) && nx && nx.t === 'id') {
      if (GRAPH_W.has(fold(nx.v))) { kind = 'graph'; j = i + 2; word = nx.v; }
      else if (PIC_W.has(fold(nx.v))) { kind = 'pic'; j = i + 2; word = nx.v; }
      else if (fold(t.v) === 'add') { const fx = extraTypo(nx.v); if (fx) { errs.push({ msg: `\`${nx.v}\` anlaşılmadı; \`${fx}\` mı?`, s: nx.s, e: nx.e, fix: fx, word: nx.v }); return { extras: [], errs, rest: src }; } }
    } else if (t.t === 'id' && (GRAPH_W.has(fold(t.v)) || PIC_W.has(fold(t.v)))) {
      // `add` yazılmadan: ardından konum / eksen / tür / to geliyorsa ya da adımın tek sözcüğüyse
      if (isAddr(nx) || (nx && nx.t === 'id' && (kwOf(nx) === 'to' || isAxis(nx) || Object.prototype.hasOwnProperty.call(GTYPES, fold(nx.v)) || CLIP_W.has(fold(nx.v)) || fold(nx.v) === 'from')) || (nx && nx.t === 'str' && PIC_W.has(fold(t.v))) || (i === 0 && !nx)) {
        kind = GRAPH_W.has(fold(t.v)) ? 'graph' : 'pic'; j = i + 1; word = t.v;
      }
    } else if (i === 0 && t.t === 'id' && isAddr(nx)) {
      const fx = extraTypo(t.v); if (fx && !kwOf(t)) { errs.push({ msg: `\`${t.v}\` anlaşılmadı; \`${fx}\` mı?`, s: t.s, e: t.e, fix: fx, word: t.v }); return { extras: [], errs, rest: src }; }
    }
    if (!kind) { i++; continue; }
    const ex = { kind, word, s, e: tk[j - 1].e, pos: null, type: preType, blank: [], title: null, size: null, fit: false, source: null, url: null, color: null, axes: [], parts: [] };
    const E = (msg, a, b) => errs.push({ msg: `\`${word}\`: ${msg}`, s: a.s, e: (b || a).e });
    { const pv = tk[i - 1]; if (pv && (opIs(pv, ',') || (pv.t === 'id' && (pv.v === 'and' || pv.v === 've')))) ex.blank.push([pv.s, pv.e]); }
    const srcSpec = () => {
      // eksen kaynağı: sütun (harf / başlık) · satır (3 · row 3) · aralık (A2:A15 · Sayfa2!B2:B10)
      const a = tk[j]; if (!a) return null;
      if (a.t === 'num') { j++; return { t: 'row', n: a.v, s: a.s, e: a.e }; }
      if (isId(a, ROW_W) && tk[j + 1] && tk[j + 1].t === 'num') { j += 2; return { t: 'row', n: tk[j - 1].v, s: a.s, e: tk[j - 1].e }; }
      let sheet = null, b = a;
      if ((a.t === 'id' || a.t === 'str') && opIs(tk[j + 1], '!') && tk[j + 2]) { sheet = a.v; j += 2; b = tk[j]; }
      if (!b || !(b.t === 'id' || b.t === 'str' || b.t === 'bq')) return null;
      if (b.t === 'id' && isAddr(b) && opIs(tk[j + 1], ':') && isAddr(tk[j + 2])) {
        const p = parseAddrRef(b.v), q = parseAddrRef(tk[j + 2].v); j += 3;
        return { t: 'range', sheet, r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c), s: a.s, e: tk[j - 1].e };
      }
      if (b.t === 'id' && isAddr(b)) { const p = parseAddrRef(b.v); j++; return { t: 'range', sheet, r1: p.r, c1: p.c, r2: p.r, c2: p.c, s: a.s, e: b.e }; }
      if (sheet != null) return null;
      j++; return { t: 'col', v: b.v, s: b.s, e: b.e };
    };
    let lastSeries = null;
    const axisAt = quiet => {
      const x = tk[j], m = RE_AXIS.exec(x.v), ax = m[1].toLowerCase(), n = m[2] === '' ? 0 : +m[2]; j++;
      const list = [];
      for (;;) { const sp = srcSpec(); if (!sp) break; list.push(sp); if (ax === 'y' && opIs(tk[j], ',') && tk[j + 1] && !isAxis(tk[j + 1]) && !localKey(tk[j + 1]) && !isId(tk[j + 1], ADD_W) && !GRAPH_W.has(tk[j + 1].t === 'id' ? fold(tk[j + 1].v) : '')) { j++; continue; } break; }
      if (!list.length) { if (!quiet) E('`' + x.v + '`' + ' sonrasında sütun, satır ya da aralık gerekli (ör. ' + x.v + ' A · ' + x.v + ' Tutar · ' + x.v + ' 3 · ' + x.v + ' A2:A15)', x); return null; }
      list.forEach((sp, k) => { const a = { ax, n: n + k, src: sp, color: null, s: x.s, e: sp.e }; ex.axes.push(a); if (ax === 'y') lastSeries = a; });
      ex.parts.push({ k: 'axis', key: x.v, s: x.s, e: list[list.length - 1].e });
      return [x.s, list[list.length - 1].e];
    };
    const jStart = j;
    const isFill = q => !!q && (opIs(q, ',') || (q.t === 'id' && (q.v === 'and' || q.v === 've')));
    const runParts = () => { while (j < tk.length) {
      const x = tk[j], f = x.t === 'id' ? fold(x.v) : '';
      if (isFill(x)) { const q = tk[j + 1]; if (q && (localKey(q) || isAddr(q) || isFill(q) || (kind === 'pic' && q.t === 'str'))) { j++; continue; } break; }
      if (j === jStart && isAddr(x) && /^[A-Z]/.test(x.v)) { const p = parseAddrRef(x.v); ex.pos = { sheet: null, r: p.r, c: p.c }; j++; ex.parts.push({ k: 'to', s: x.s, e: x.e }); continue; }
      if (isId(x, ADD_W) && tk[j + 1] && tk[j + 1].t === 'id' && (GRAPH_W.has(fold(tk[j + 1].v)) || PIC_W.has(fold(tk[j + 1].v)) || extraTypo(tk[j + 1].v))) break;
      if (x.t === 'id' && isAxis(x) && kind === 'graph') { axisAt(false); continue; }
      if (x.t === 'id' && kwOf(x) === 'to') {
        j++; const a = tk[j];
        if (a && (a.t === 'id' || a.t === 'str') && opIs(tk[j + 1], '!') && isAddr(tk[j + 2])) { const p = parseAddrRef(tk[j + 2].v); ex.pos = { sheet: a.v, r: p.r, c: p.c }; j += 3; }
        else if (isAddr(a)) { const p = parseAddrRef(a.v); ex.pos = { sheet: null, r: p.r, c: p.c }; j++; }
        else if (a && (a.t === 'id' || a.t === 'str') && !localKey(a) && !kwOf(a)) { ex.pos = { sheet: a.v, r: null, c: null }; j++; }
        else E('`to` sonrasında hücre gerekli (ör. to E1 · to Sayfa2!E1)', x);
        ex.parts.push({ k: 'to', s: x.s, e: tk[j - 1].e }); continue;
      }
      if (isAddr(x) && !ex.pos) { const p = parseAddrRef(x.v); ex.pos = { sheet: null, r: p.r, c: p.c }; j++; ex.parts.push({ k: 'to', s: x.s, e: x.e }); continue; }
      if (x.t === 'id' && kind === 'graph' && Object.prototype.hasOwnProperty.call(GTYPES, f)) { ex.type = GTYPES[f]; j++; ex.parts.push({ k: 'type', s: x.s, e: x.e }); continue; }
      if (x.t === 'id' && SIZE_W.has(f)) {
        j++; const a = tk[j]; let w = null, h = null;
        if (a && a.t === 'num') {
          w = a.v; j++; const b = tk[j]; const m = b && b.t === 'id' ? /^[xX×](\d+(?:\.\d+)?)$/.exec(b.v) : null;
          if (m) { h = +m[1]; j++; }
          else if (b && ((b.t === 'id' && /^[xX×]$/.test(b.v)) || opIs(b, '*') || opIs(b, ',')) && tk[j + 1] && tk[j + 1].t === 'num') { h = tk[j + 1].v; j += 2; }
        }
        if (w == null || h == null || w <= 0 || h <= 0) E('`size` biçimi: size 8x15 (sütun x satır hücre) ya da size 480x300 (piksel)', x);
        else ex.size = { w, h };
        ex.parts.push({ k: 'size', s: x.s, e: tk[j - 1].e }); continue;
      }
      if (x.t === 'id' && kwOf(x) === 'color') {
        j++; const a = tk[j]; let hex = null;
        if (a && a.t === 'hex') { let hh = a.v.toLowerCase(); if (hh.length === 4) hh = '#' + hh[1] + hh[1] + hh[2] + hh[2] + hh[3] + hh[3]; hex = hh; }
        else if (a && a.t === 'id' && Object.prototype.hasOwnProperty.call(GCOLORS, fold(a.v))) hex = GCOLORS[fold(a.v)];
        if (!hex) { E('`color` için renk gerekli (ör. color green · color #2563eb)', x); continue; }
        j++; if (lastSeries) lastSeries.color = hex; else ex.color = hex;
        ex.parts.push({ k: 'color', s: x.s, e: a.e }); continue;
      }
      if (x.t === 'id' && NAMEW.has(f)) {
        j++; const a0 = tk[j];
        if (a0 && a0.t === 'str') { ex.title = a0.v; j++; }
        else { const k0 = j; if (a0 && a0.t === 'id' && Object.prototype.hasOwnProperty.call(GTYPES, fold(a0.v)) && !isAxis(a0)) j++;   // başlığın ilk sözcüğü tür adı olabilir (name Dağılım · name Pasta payı)
          while (j < tk.length && (!localKey(tk[j]) || NAMEW.has(fold(tk[j].v))) && !kwOf(tk[j]) && !isId(tk[j], ADD_W) && !isAddr(tk[j]) && tk[j].t !== 'str') j++; if (j > k0) ex.title = src.slice(tk[k0].s, tk[j - 1].e).replace(/_/g, ' ').trim(); }
        if (!ex.title) E('`name` sonrasında başlık gerekli (ör. name Aylık Satış)', x);
        ex.parts.push({ k: 'name', s: x.s, e: tk[j - 1].e }); continue;
      }
      if (kind === 'pic' && x.t === 'id' && (f === 'fit' || f === 'sigdir')) { ex.fit = true; j++; ex.parts.push({ k: 'fit', s: x.s, e: x.e }); continue; }
      if (kind === 'pic' && x.t === 'id' && (f === 'from' || CLIP_W.has(f))) { if (f === 'from') j++; if (isId(tk[j], CLIP_W)) { ex.source = 'clipboard'; j++; } else E('`from` sonrasında `clipboard` (pano) bekleniyor', x); ex.parts.push({ k: 'from', s: x.s, e: tk[j - 1].e }); continue; }
      if (kind === 'pic' && x.t === 'str') { ex.source = 'url'; ex.url = x.v; j++; ex.parts.push({ k: 'url', s: x.s, e: x.e }); continue; }
      break;   // başka bir parça: boru hattının devamı
    } };
    runParts();
    ex.e = tk[j - 1].e;
    // araya `from Sayfa2` girmişse grafiğin kalan parçaları (x, y, tür, size, name, to) ondan sonra da yazılabilir (sıra serbest)
    while (kind === 'graph' && isId(tk[j], FROM_W) && tk[j + 1] && (tk[j + 1].t === 'id' || tk[j + 1].t === 'str') && !(tk[j + 1].t === 'id' && (kwOf(tk[j + 1]) || CLIP_W.has(fold(tk[j + 1].v))))) {
      const j0 = j + 2; j = j0; while (isFill(tk[j]) && tk[j + 1] && (localKey(tk[j + 1]) || isAddr(tk[j + 1]))) j++;
      const j1 = j; runParts();
      if (j > j1) ex.blank.push([tk[j1].s, tk[j - 1].e]); else { j = j0 - 2; break; }
    }
    if (kind === 'graph' && !extras.some(q => q.kind === 'graph')) {
      // sıra serbest: grafik sözcüğünden önce yazılmış x / y / xN / yN parçaları da bu grafiğe aittir
      let fillAt = -1; const end = j, i0 = extras.length ? tk.findIndex(q => q.s >= extras[extras.length - 1].e) : 0;
      for (let k = Math.max(0, i0); k < i; k++) {
        const q = tk[k]; if (!(q.t === 'id' && isAxis(q)) || (k > 0 && (kwOf(tk[k - 1]) === 'to' || (opIs(tk[k - 1], ',') && k - 1 !== fillAt)))) continue;
        j = k; const n0 = ex.axes.length, p0 = ex.parts.length; const sp = axisAt(true);
        if (sp) { if (isFill(tk[j]) && j < i) { sp[1] = tk[j].e; fillAt = j; } ex.blank.push(sp); k = j - 1; } else { ex.axes.length = n0; ex.parts.length = p0; }
      }
      j = end;
    }
    extras.push(ex);
    i = j;
  }
  if (!extras.length) return { extras, errs, rest: src };
  let rest = src;
  for (const ex of extras) for (const [a, b] of [[ex.s, ex.e]].concat(ex.blank || [])) rest = rest.slice(0, a) + ' '.repeat(b - a) + rest.slice(b);
  // eksen denetimi: aynı numara iki kez olmaz
  for (const ex of extras) {
    const seen = new Set();
    for (const a of ex.axes) { const k = a.ax + a.n; if (seen.has(k)) errs.push({ msg: `\`${ex.word}\`: \`${a.ax}${a.n || ''}\` iki kez yazılmış (çoklu seri için ${a.ax}1, ${a.ax}2 … kullanın)`, s: a.s, e: a.e }); seen.add(k); }
    if (ex.axes.length && !ex.axes.some(a => a.ax === 'y')) errs.push({ msg: `\`${ex.word}\`: en az bir \`y\` (değer) gerekli (ör. ${ex.word} E1 x A y D)`, s: ex.s, e: ex.e });
  }
  return { extras, errs, rest };
}
// grafik seri renkleri (canlı tonlar; hücre boyama renkleri soluk olduğu için ayrı)
const GCOLORS = { red: '#dc2626', kirmizi: '#dc2626', green: '#16a34a', yesil: '#16a34a', blue: '#2563eb', mavi: '#2563eb', yellow: '#eab308', sari: '#eab308', orange: '#ea580c', turuncu: '#ea580c',
  purple: '#7c3aed', mor: '#7c3aed', pink: '#db2777', pembe: '#db2777', gray: '#64748b', grey: '#64748b', gri: '#64748b', black: '#111827', siyah: '#111827', cyan: '#0891b2', turkuaz: '#0891b2' };
const SET_W = new Set(['set', 'yerlestir', 'koy']);
function rewriteSet(src) {
  let tk; try { tk = lex(src, true); } catch (e) { return src; }
  let out = src;
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i], nx = tk[i + 1], pv = tk[i - 1];
    if (t.t !== 'id' || !SET_W.has(fold(t.v)) || !nx) continue;
    if (pv && ((pv.t === 'op' && pv.v === ',') || (pv.t === 'id' && ['list', 'copy', 'only', 'wot', 'sort', 'unique'].includes(KW[fold(pv.v)] || '')))) continue;   // sütun listesinin içinde: sütun adıdır
    if (nx.t === 'op' && nx.v !== '!') continue;
    const L = t.e - t.s;
    out = out.slice(0, t.s) + (nx.t === 'id' && kwOf(nx) === 'to' ? ' '.repeat(L) : 'to' + ' '.repeat(L - 2)) + out.slice(t.e);
  }
  return out;
}
function parseStep(src, off, index, errors) { const st = parseStepX(rewriteSet(src), off, index, errors); st.text = src; return st; }
// `Sayfa2!Fiyat` (sütun adının başında sayfa) = `from Sayfa2`. Hedef (`to Sayfa2!E`) ve hücre / aralık (`Sayfa2!B2:B10`) başvurusu
// sayılmaz. Dönen: null ya da { rest (önekler boşlukla örtülmüş; konumlar korunur), hits: [{ sheet, s, e }] }
function sheetPrefix(src) {
  let tk; try { tk = lex(src, true); } catch (e) { return null; }
  const hits = [];
  for (let i = 0; i + 2 < tk.length; i++) {
    const a = tk[i], b = tk[i + 1], c = tk[i + 2];
    if (!(b.t === 'op' && b.v === '!' && (a.t === 'id' || a.t === 'str') && (c.t === 'id' || c.t === 'bq')) || a.e !== b.s || b.e !== c.s) continue;
    if (c.t === 'id' && RE_ADDR.test(c.v)) continue;   // hücre / aralık
    const p = tk[i - 1], pp = tk[i - 2];
    if (p && p.t === 'id' && (kwOf(p) === 'to' || (Object.prototype.hasOwnProperty.call(TO_MODES, fold(p.v)) && kwOf(pp) === 'to'))) continue;   // hedef
    hits.push({ sheet: a.v, s: a.s, e: b.e });
  }
  if (!hits.length) return null;
  let rest = src; for (const h of hits) rest = rest.slice(0, h.s) + ' '.repeat(h.e - h.s) + rest.slice(h.e);
  return { rest, hits };
}
const MIXMSG = (a, b) => 'bir adımda tek kaynak sayfa olur: «' + a + '» ve «' + b + '» karışmış. Her sayfayı ayrı adımda yazın (ör. list ' + a + '!A to K -> list ' + b + '!A to L).';
function parseStepX(src, off, index, errors) {
  const LK = parseLookup(src);
  if (LK) {
    for (const e of LK.errs) errors.push({ step: index, msg: e.msg, s: off + e.s, e: off + e.e });
    const st = emptyStep(index, src, off);
    st.extras = [Object.assign(LK.L, { s: off, e: off + src.length })]; st.core = false;
    st.blocks.push({ kw: 'lookup', word: LK.L.word, s: off + (src.length - src.trimStart().length), e: off + src.trimEnd().length, extra: true });
    return st;
  }
  const SP = sheetPrefix(src); let impl = null;
  if (SP) {
    const other = SP.hits.find(h => fold(h.sheet) !== fold(SP.hits[0].sheet));
    if (other) { errors.push({ step: index, msg: '`' + other.sheet + '!`: ' + MIXMSG(SP.hits[0].sheet, other.sheet), s: off + other.s, e: off + other.e }); return emptyStep(index, src, off); }
    impl = SP.hits[0]; src = SP.rest;
  }
  let XX;
  try { XX = extractExtras(src); } catch (e) { if (e instanceof SynErr) return parseStepCore(src, off, index, errors); throw e; }
  let FR = XX.errs.length ? null : extractFrom(XX.rest);
  if (FR) XX.rest = FR.rest;
  if (impl) {
    if (FR && fold(FR.sheet) !== fold(impl.sheet)) { errors.push({ step: index, msg: '`' + impl.sheet + '!`: ' + MIXMSG(FR.sheet, impl.sheet), s: off + impl.s, e: off + impl.e }); return emptyStep(index, src, off); }
    if (!FR && !XX.errs.length) FR = { sheet: impl.sheet, s: impl.s, e: impl.s, rest: XX.rest, implicit: true };
  }
  const fromOf = () => { const o = { sheet: FR.sheet }; if (FR.implicit) o.implicit = true; return o; };
  const fromBlock = st => { if (FR.implicit) return; st.blocks.push({ kw: 'from', word: src.slice(FR.s, FR.e).split(/\s/)[0] || 'from', s: off + FR.s, e: off + FR.e, extra: true }); st.spans.push({ s: off + FR.s, e: off + FR.s + 4, type: 'kw' }); };
  if (!XX.extras.length && !XX.errs.length && !FR) return parseStepCore(src, off, index, errors);
  if (!XX.extras.length && !XX.errs.length && FR) {
    const st = FR.rest.trim() ? parseStepCore(FR.rest, off, index, errors) : emptyStep(index, src, off);
    if (!FR.rest.trim()) { st.list = { cols: [] }; st.blocks.push({ kw: 'list', word: 'list', s: off + FR.s, e: off + FR.s, implied: true }); }
    st.from = fromOf(); fromBlock(st);
    st.blocks.sort((a, b) => a.s - b.s); st.spans.sort((a, b) => a.s - b.s);
    return st;
  }
  for (const e of XX.errs) errors.push(Object.assign({ step: index, msg: e.msg, s: off + e.s, e: off + e.e }, e.fix ? { fix: e.fix, word: e.word } : {}));
  if (!XX.extras.length) return emptyStep(index, src, off);
  const st = XX.rest.trim() ? parseStepCore(XX.rest, off, index, errors) : emptyStep(index, src, off);
  st.extras = XX.extras.map(x => Object.assign({}, x, { s: off + x.s, e: off + x.e, blank: (x.blank || []).map(q => [off + q[0], off + q[1]]) }));
  for (const x of XX.extras) {
    st.blocks.push({ kw: x.kind, word: x.word, s: off + x.s, e: off + x.e, extra: true });
    st.spans.push({ s: off + x.s, e: off + x.s + (src.slice(x.s, x.e).match(/^\S+(\s+\S+)?/) || [''])[0].length, type: 'kw' });
  }
  st.core = !!XX.rest.trim();
  if (FR) { st.from = fromOf(); fromBlock(st); }
  const g0 = st.extras.find(x => x.kind === 'graph') || st.extras[0];
  const bare = st.core && !st.src.length && !st.fns.length && !st.list && !st.copySrc && !st.new && !st.conds.length && !st.rows && !st.choose && !st.color && !st.del && !st.move && !st.append && !st.agg.length;
  if (bare && g0) {
    let used = false;
    if (st.names && st.names.length && !g0.title) { g0.title = st.names.map(n => n.v).join(', '); st.names = null; st.blocks.forEach(b => { if (b.kw === 'name') { b.extra = true; b.hoist = true; } }); used = true; }
    if (st.to != null && !g0.pos) { const ref = st.toRef != null ? String(st.toRef) : null; const m = /^(?:(.+)!)?([A-Za-z]{1,3}[1-9]\d{0,6})$/.exec(ref != null ? ref.trim() : String(st.to).trim()); const p = m ? parseAddrRef(m[2].toUpperCase()) : null; if (p) { g0.pos = { sheet: ref != null ? st.to : (m[1] || null), r: p.r, c: p.c }; st.toRef = null; st.to = null; st.appendTo = false; st.blocks.forEach(b => { if (b.kw === 'to') { b.extra = true; b.hoist = true; } }); used = true; } }
    if (used && !st.blocks.some(b => !b.extra)) st.core = false;
  }
  st.blocks.sort((a, b) => a.s - b.s); st.spans.sort((a, b) => a.s - b.s);
  return st;
}
const colPx = (sh, c) => { let x = 0; for (let k = 0; k < c; k++) x += sh.hiddenC && sh.hiddenC.has(k) ? 0 : (sh.colW[k] || 88); return x; };
const rowPx = (sh, r) => { let y = 0; for (let k = 0; k < r; k++) y += sh.hiddenR && sh.hiddenR.has(k) ? 0 : (sh.rowH[k] || 26); return y; };
function vecOf(wb, home, s, cells) {
  // hücre listesini en kısa biçime indir: aralık · {c, rows} · {r, cols}
  const o = s !== home ? { sheet: wb.sheets[s].name } : {};
  if (!cells.length) return Object.assign(o, { r1: 0, c1: 0, r2: -1, c2: 0 });
  const sameC = cells.every(x => x[1] === cells[0][1]), sameR = cells.every(x => x[0] === cells[0][0]);
  if (sameC) { const rs = cells.map(x => x[0]); const cont = rs.every((r, k) => !k || r === rs[k - 1] + 1); return cont ? Object.assign(o, { r1: rs[0], c1: cells[0][1], r2: rs[rs.length - 1], c2: cells[0][1] }) : Object.assign(o, { c: cells[0][1], rows: rs }); }
  if (sameR) { const cs = cells.map(x => x[1]); const cont = cs.every((c, k) => !k || c === cs[k - 1] + 1); return cont ? Object.assign(o, { r1: cells[0][0], c1: cs[0], r2: cells[0][0], c2: cs[cs.length - 1] }) : Object.assign(o, { r: cells[0][0], cols: cs }); }
  return Object.assign(o, { cells });
}
function placeFor(ctx, st, ex, what) {
  // konum: to E1 · to Sayfa2!E1 · etkin boş hücre (tablo dışı) · tablonun sağında ilk boş yer
  // `from Sayfa2` ile kaynak başka sayfadayken de nesne ETKİN sayfaya konur (ctx.home)
  const wb = ctx.wb, hs = ctx.home != null ? ctx.home : ctx.si; let ti = hs, r = null, c = null;
  if (ex.pos) {
    if (ex.pos.sheet != null) { ti = wb.sheetIndex(String(ex.pos.sheet).trim()); if (ti < 0) fail(`\`${ex.word}\`: «${ex.pos.sheet}» sayfası yok` + hint(ex.pos.sheet, sheetNames(wb))); }
    r = ex.pos.r; c = ex.pos.c;
  }
  const T = table(wb, ti);
  if (r == null) {
    const a = ti === hs ? (ctx.home != null ? ctx.homeActive : ctx.opts.active) : null;
    const inside = a && a.r != null && T.cols.length && a.c >= T.c0 && a.c <= T.c1 && a.r >= (T.hr >= 0 ? T.hr : T.start) && a.r <= T.last;
    if (a && a.r != null && !inside && !filled(wb.cell(ti, a.r, a.c))) { r = a.r; c = a.c; }
    else { const d = wb.dims(ti); c = Math.max(T.cols.length ? T.c1 + 2 : 0, d.cols + 1); r = T.hr >= 0 ? T.hr : Math.max(0, T.start); if (what === 'pic') r = Math.max(r, 0); }
  }
  return { ti, r, c };
}
function numericCol(wb, s, c, rows) { let n = 0, k = 0, d = 0; for (const r of rows.slice(0, 60)) { const v = wb.value(s, r, c); if (v == null || v === '') continue; k++; if (typeof v === 'number') { n++; const nf = wb.numFmt ? wb.numFmt(s, r, c) : null; if (nf && X.isDateFormat(nf)) d++; } } return { num: k > 0 && n === k && d < k / 2, date: k > 0 && d >= k / 2, any: k > 0 }; }
function doGraph(ctx, st, ex, core) {
  const wb = ctx.wb, res = ctx.res, si = ctx.si;
  const { ti, r: pr, c: pc } = placeFor(ctx, st, ex, 'graph');
  const sh = wb.sheets[ti];
  const T = table(wb, si);
  const baseRows = core && core.rows ? core.rows : T.rows;
  const series = []; const notes = []; let multiX = false;
  const nameOfCol = (s, Ts, c) => { const x = Ts.cols.find(o => o.index === c); return x && x.header ? x.header : X.colName(c) + ' sütunu'; };
  const resolveSrc = sp => {
    // → { s, cells:[[r,c]…], name }
    if (sp.t === 'range') {
      let s = si; if (sp.sheet != null) { s = wb.sheetIndex(String(sp.sheet).trim()); if (s < 0) fail(`\`${ex.word}\`: «${sp.sheet}» sayfası yok` + hint(sp.sheet, sheetNames(wb))); }
      const cells = []; for (let r = sp.r1; r <= sp.r2; r++) for (let c = sp.c1; c <= sp.c2; c++) cells.push([r, c]);
      if (sp.r1 !== sp.r2 && sp.c1 !== sp.c2) fail(`\`${ex.word}\`: eksen aralığı tek satır ya da tek sütun olmalı (${X.addr(sp.r1, sp.c1)}:${X.addr(sp.r2, sp.c2)})`);
      const Ts = table(wb, s); let name = X.addr(sp.r1, sp.c1) + ':' + X.addr(sp.r2, sp.c2);
      if (sp.c1 === sp.c2 && Ts.hr >= 0) name = nameOfCol(s, Ts, sp.c1); else if (sp.r1 === sp.r2 && Ts.cols.length) { const v = wb.display(s, sp.r1, Ts.c0); if (v !== '' && sp.c1 > Ts.c0) name = v; }
      return { s, cells, name };
    }
    if (sp.t === 'row') {
      const r = sp.n - 1; if (!(sp.n >= 1) || sp.n % 1) fail(`\`${ex.word}\`: satır numarası geçersiz (${sp.n})`);
      if (!T.cols.length) fail(`\`${ex.word}\`: sayfada tablo yok`);
      // ilk sütun satırın adıdır (metinse); değerler kalan sütunlardan
      const first = T.c0, lead = wb.value(si, r, first), txtLead = typeof lead === 'string' && T.c1 > T.c0;
      const cells = []; for (let c = txtLead || (T.hr === r && T.c1 > T.c0) ? first + 1 : first; c <= T.c1; c++) cells.push([r, c]);
      return { s: si, cells, name: txtLead ? String(lead) : sp.n + '. satır', isRow: true };
    }
    const c = mustCol(wb, T, sp.v, `\`${ex.word}\``);
    return { s: si, cells: baseRows.map(r => [r, c]), name: nameOfCol(si, T, c) };
  };
  if (ex.axes.length) {
    const xs = new Map(), ys = [];
    for (const a of ex.axes) { if (a.ax === 'x') xs.set(a.n, resolveSrc(a.src)); else ys.push(Object.assign({ n: a.n, color: a.color }, resolveSrc(a.src))); }
    ys.sort((a, b) => a.n - b.n);
    const xFor = n => { let best = null; for (const [k, v] of xs) if (k <= n && (best == null || k > best[0])) best = [k, v]; return best ? best[1] : (xs.size ? [...xs.entries()].sort((a, b) => a[0] - b[0])[0][1] : null); };
    for (const y of ys) {
      let x = xFor(y.n), yc = y.cells;
      // satır kaynağında yalnız sayısal (tarih olmayan) hücreler seri değeridir
      if (y.isRow) yc = yc.filter(([r, c]) => { const v = wb.value(y.s, r, c); if (typeof v !== 'number') return false; const nf = wb.numFmt ? wb.numFmt(y.s, r, c) : null; return !(nf && X.isDateFormat(nf)); });
      // satır ekseninde x ile y aynı sütunlara hizalanır
      if (x && x.isRow && y.isRow) { const set = new Set(yc.map(q => q[1])); x = Object.assign({}, x, { cells: x.cells.filter(q => set.has(q[1])) }); const sx = new Set(x.cells.map(q => q[1])); yc = yc.filter(q => sx.has(q[1])); }
      if (x && x.cells.length !== yc.length) { const n = Math.min(x.cells.length, yc.length); notes.push(`«${y.name}»: x ${x.cells.length}, y ${yc.length} değer; ${n} değere göre çizildi`); x = Object.assign({}, x, { cells: x.cells.slice(0, n) }); yc = yc.slice(0, n); }
      let nums = 0, firstBad = null;
      for (const [r, c] of yc) { const v = wb.value(y.s, r, c); if (typeof v === 'number') nums++; else if (v != null && v !== '' && !firstBad) firstBad = X.addr(r, c) + ' = «' + wb.display(y.s, r, c) + '»'; }
      if (!nums) fail(`\`${ex.word}\`: «${y.name}» serisinde sayı yok` + (firstBad ? ` (${firstBad})` : '') + '; y için sayısal sütun / satır seçin');
      series.push({ name: y.name, color: y.color || null, x: x ? vecOf(wb, ti, x.s, x.cells) : null, y: vecOf(wb, ti, y.s, yc), _x: x, _n: yc.length });
    }
    multiX = xs.size > 1;
  } else {
    // eksen verilmedi: yazılan veri → listelenen sütunlar → tablonun tamamı; ilk metin/tarih sütunu x, sayısallar y
    let s = si, cols = T.cols.map(c => c.index), rows = baseRows, Ts = T, hdrRow = null;
    if (core && core.rec && core.rec.kind === 'write' && core.rec.cells && core.rec.cells.length) {
      s = wb.sheetIndex(core.rec.target); if (s < 0) s = si; Ts = table(wb, s);
      cols = [...new Set(core.rec.cells.map(q => q[1]))].sort((a, b) => a - b); rows = [...new Set(core.rec.cells.map(q => q[0]))].sort((a, b) => a - b);
      hdrRow = core.rec.header != null ? core.rec.header - 1 : (rows[0] > 0 ? rows[0] - 1 : null);
    } else if (core && core.cols && core.cols.length) cols = core.cols;
    if (!cols.length || !rows.length) fail(`\`${ex.word}\`: çizilecek veri yok`);
    let xc = null; const ycs = [];
    for (const c of cols) { const k = numericCol(wb, s, c, rows); if (!k.any) continue; if (k.num) ycs.push(c); else if (xc == null) xc = c; }
    if (!ycs.length) fail(`\`${ex.word}\`: sayısal sütun yok; hangi sütunların çizileceğini yazın (ör. ${ex.word} E1 x A y D)`);
    const nm = c => { if (hdrRow != null) { const v = wb.value(s, hdrRow, c); if (typeof v === 'string' && v.trim()) return v.trim(); } return nameOfCol(s, Ts, c); };
    const xv = xc != null ? { s, cells: rows.map(r => [r, xc]), name: nm(xc) } : null;
    for (const c of ycs) series.push({ name: nm(c), color: null, x: xv ? vecOf(wb, ti, s, xv.cells) : null, y: vecOf(wb, ti, s, rows.map(r => [r, c])), _x: xv, _n: rows.length });
  }
  // tür: yazılmadıysa veriye göre
  let type = ex.type;
  if (!type) {
    const x0 = series[0]._x; let dateX = false;
    if (x0 && x0.cells.length) dateX = numericCol(wb, x0.s, x0.cells[0][1], x0.cells.map(q => q[0])).date && x0.cells.every(q => q[1] === x0.cells[0][1]);
    type = dateX ? 'line' : 'column';
  }
  // dağılım (ve farklı x'li çizgi): x sayısalsa her seri kendi x-y çiftiyle çizilir (chart.js seriesData ile aynı kural)
  const numX = x => !!x && x.cells.length > 0 && x.cells.some(q => typeof wb.value(x.s, q[0], q[1]) === 'number') && x.cells.every(q => { const v = wb.value(x.s, q[0], q[1]); return v == null || v === '' || typeof v === 'number'; });
  const allNumX = series.every(q => numX(q._x)), nX = new Set(series.map(q => JSON.stringify(q.x))).size;
  const xy = allNumX && (type === 'scatter' || (type === 'line' && nX > 1));
  if (xy && nX > 1) notes.push('her seri kendi x-y çiftiyle çizildi');
  else if (type === 'scatter' && !allNumX && series.some(q => q._x)) notes.push('x sayısal olmadığı için noktalar sırayla dizildi (gerçek x-y için sayısal x seçin)');
  else if (multiX) notes.push('seriler farklı x verdi; yatay eksen ilk x sütunundan alındı (her seriye kendi x\'i için tür: scatter)');
  const pts = series[0]._n;
  if (ex.color && !series[0].color) series[0].color = ex.color;
  const spec = { id: 'g' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), type, title: ex.title || '', labels: pts <= 16, series: series.map(x => ({ name: x.name, color: x.color, x: x.x, y: x.y })) };
  // konum ve boyut
  spec.x = colPx(sh, pc); spec.y = rowPx(sh, pr);
  if (ex.size) {
    if (ex.size.w <= 60 && ex.size.h <= 200 && ex.size.w % 1 === 0 && ex.size.h % 1 === 0) { spec.w = colPx(sh, pc + ex.size.w) - spec.x; spec.h = rowPx(sh, pr + ex.size.h) - spec.y; }
    else { spec.w = Math.round(ex.size.w); spec.h = Math.round(ex.size.h); }
    spec.w = Math.max(160, Math.min(2400, spec.w)); spec.h = Math.max(120, Math.min(1800, spec.h));
  } else { spec.w = 480; spec.h = 300; }
  if (!ex.pos) { for (let guard = 0; guard < 50; guard++) { const hit = (sh.charts || []).find(ch => ch.x < spec.x + spec.w && ch.x + (ch.w || 480) > spec.x && ch.y < spec.y + spec.h && ch.y + (ch.h || 300) > spec.y); if (!hit) break; spec.y = hit.y + (hit.h || 300) + 16; } }
  wb.snapSheet(ti);
  sh.charts = (sh.charts || []).concat([spec]);
  const where = (ti !== si ? '«' + sh.name + '» ' : '') + X.addr(pr, pc);
  res.messages.push(`Grafik eklendi (${GTYPE_TR[type] || type}, ${series.length} seri, ${pts} nokta): ${where}` + (spec.title ? ` · «${spec.title}»` : '') + '.' + (notes.length ? ' ' + notes.join('; ') + '.' : ''));
  res.steps.push({ kind: 'graph', sheet: sh.name, id: spec.id, type, series: series.length, points: pts, anchor: X.addr(pr, pc), xy, count: 0, rows: [] });
  res.charts = (res.charts || []).concat([{ sheet: sh.name, id: spec.id }]);
}
async function doPic(ctx, st, ex) {
  const wb = ctx.wb, res = ctx.res, si = ctx.si;
  const { ti, r: pr, c: pc } = placeFor(ctx, st, ex, 'pic');
  const sh = wb.sheets[ti];
  const where = (ti !== si ? '«' + sh.name + '» ' : '') + X.addr(pr, pc);
  if (typeof ctx.opts.pickImage !== 'function') {
    // ön izleme / arayüzsüz çalıştırma: görsel gerçek çalıştırmada seçilir
    res.messages.push(`Görsel çalıştırınca seçilecek (${where}).`);
    res.steps.push({ kind: 'pic', sheet: sh.name, anchor: X.addr(pr, pc), pending: true, count: 0, rows: [] });
    return;
  }
  let imgs = await ctx.opts.pickImage({ source: ex.source || 'file', url: ex.url || null, multiple: true, anchor: X.addr(pr, pc) });
  if (imgs && !Array.isArray(imgs)) imgs = [imgs];
  if (!imgs || !imgs.length) { const e = new Error('Görsel seçilmedi; hiçbir şey eklenmedi.'); e.cmd = true; e.cancelled = true; throw e; }
  wb.snapSheet(ti);
  if (!sh.images) sh.images = [];
  let row = pr; const placed = [];
  for (const im of imgs) {
    if (!im || typeof im.data !== 'string' || !/^data:image\//.test(im.data)) fail('`' + ex.word + '`: görsel okunamadı');
    const nw = im.w > 0 ? im.w : 0, nh = im.h > 0 ? im.h : 0;
    const o = { row, col: pc, data: im.data, ext: im.ext === 'jpeg' || im.ext === 'jpg' ? 'jpeg' : im.ext === 'gif' ? 'gif' : 'png' };
    if (ex.title) o.alt = ex.title; else if (im.name) o.alt = String(im.name).slice(0, 120);
    let step = 1;
    if (ex.fit) { /* hücre boyutu değişmez; görsel hücreye sığdırılır */ }
    else if (ex.size && ex.size.w <= 60 && ex.size.h <= 200 && ex.size.w % 1 === 0 && ex.size.h % 1 === 0) {
      // hücre sayısı: görsel o kadar sütun x satırı kaplar (hücre boyutları değişmez)
      o.w = colPx(sh, pc + ex.size.w) - colPx(sh, pc); o.h = rowPx(sh, row + ex.size.h) - rowPx(sh, row); step = ex.size.h;
    } else {
      let w, h;
      if (ex.size) { w = Math.round(ex.size.w); h = Math.round(ex.size.h); }
      else if (nw && nh) { w = Math.min(nw, 240); h = Math.round(w * nh / nw); if (h > 320) { h = 320; w = Math.round(h * nw / nh); } w = Math.max(w, 40); h = Math.max(h, 26); }
      else { w = 150; h = 112; }
      w = Math.max(24, Math.min(1600, w)); h = Math.max(16, Math.min(1200, h));
      sh.colW = Object.assign({}, sh.colW, { [pc]: Math.max(sh.colW[pc] || 88, w + 8) }); sh.rowH = Object.assign({}, sh.rowH, { [row]: Math.max(sh.rowH[row] || 26, h + 8) });
    }
    sh.images = sh.images.filter(x => x.row !== o.row || x.col !== o.col).concat([o]); placed.push(X.addr(row, pc)); row += step;
  }
  wb.ver = (wb.ver || 0) + 1;
  res.messages.push(`${placed.length > 1 ? placed.length + ' görsel' : 'Görsel'} eklendi: ${ti !== si ? '«' + sh.name + '» ' : ''}${placed.join(', ')}.`);
  res.steps.push({ kind: 'pic', sheet: sh.name, anchor: placed[0], cells: placed, count: 0, rows: [] });
}
async function lookupStep(ctx, L) {
  try { doLookup(ctx, L); }
  catch (e) {
    if (!(e && e.needConfirm) || typeof ctx.opts.confirm !== 'function') throw e;
    const okk = await ctx.opts.confirm(e.info || { message: e.message });
    if (!okk) { const c = new Error('Vazgeçildi'); c.cmd = true; c.cancelled = true; throw c; }
    ctx._lookupOk = true; try { doLookup(ctx, L); } finally { ctx._lookupOk = false; }
  }
}
// koşulda hücre adresi (if Ürün == K1): link varsa canlı arama (lookup), yoksa hücrenin o anki değeriyle bir kez
async function cellCond(ctx, st) {
  if (!st.text || !st.conds || !st.conds.length) return st;
  const wb = ctx.wb, home = ctx.si;
  const S = st.from ? wb.sheetIndex(String(st.from.sheet).trim()) : home; if (S < 0) return st;
  const T = table(wb, S); const found = [];
  const txt = st.text.replace(RE_CELLCOND, (m, op, sp, ref, pos) => {
    if ((st.text.slice(0, pos).match(/"/g) || []).length % 2) return m;
    const nm = ref.replace(/\$/g, ''); if (T.byKey.has(norm(nm))) return m;
    const p = parseAddrRef(nm); if (!p) return m;
    found.push({ op, ref: nm, p }); return op + sp + litOf(wb, home, p.r, p.c);
  });
  if (!found.length) return st;
  if (st.link && found.length === 1 && (found[0].op === '==' || found[0].op === '=') && st.conds.length === 1) {
    const a = st.conds[0].ast, Lh = a && a.k === 'cmp' && a.items && a.items[0] && a.items[0].k === 'name' ? a.items[0].v : null;
    if (Lh == null) fail('canlı arama (link) için koşul `Sütun == Hücre` biçiminde olmalı (ör. if Ürün == K1)');
    const cols = (st.src || []).filter(x => x.kind === 'col').map(x => x.v);
    let pos = null;
    if (st.to != null) { const ref = st.toRef != null ? String(st.toRef) : String(st.to); const p = parseAddrRef(ref.trim().toUpperCase()); if (!p) fail('canlı arama (link) için hedef bir hücre olmalı (ör. to L1)'); pos = { sheet: st.toRef != null ? st.to : null, r: p.r, c: p.c }; }
    await lookupStep(ctx, { kind: 'lookup', word: 'lookup', cell: { sheet: null, r: found[0].p.r, c: found[0].p.c }, sheet: st.from ? st.from.sheet : wb.sheets[home].name, get: cols.length ? cols : null, all: !cols.length, by: Lh, pos, names: st.names ? st.names.map(n => n.v) : null, list: false });
    return null;
  }
  const errs = []; const st2 = parseStepX(rewriteSet(txt), st.s, st.index, errs);
  if (errs.length) fail(errs[0].msg);
  ctx.res.messages.push(found.map(f => f.ref + ' = ' + (wb.display(home, f.p.r, f.p.c) === '' ? '(boş)' : '«' + wb.display(home, f.p.r, f.p.c) + '»')).join(', ') + ' değeriyle arandı (canlı güncelleme için sona `link` ekleyin).');
  return st2;
}
async function execStep(ctx, st) {
  const lk = st.extras && st.extras.find(x => x.kind === 'lookup');
  if (lk) return lookupStep(ctx, lk);
  st = await cellCond(ctx, st);
  if (!st) return;
  if (st.from) {
    const wb = ctx.wb, S = wb.sheetIndex(String(st.from.sheet).trim());
    if (S < 0) fail((st.from.implicit ? '`' + st.from.sheet + '!`' : '`from`') + ': «' + st.from.sheet + '» sayfası yok' + hint(st.from.sheet, sheetNames(wb)));
    if (S !== ctx.si) {
      const home = ctx.si, hname = wb.sheets[home].name, a = ctx.opts.active;
      // hedef (yazılmışsa ve sayfa belirtilmemişse) etkin sayfadadır; yazılmamışsa etkin boş hücre
      if (st.to != null && st.toRef == null && st.toMode !== 'sheet' && wb.sheetIndex(String(st.to).trim()) < 0) { st.toRef = st.to; st.to = hname; st.toMode = null; }
      else if (st.to == null && !st.new && !st.append && !(st.extras && st.extras.some(x => x.kind === 'graph')) && a && a.r != null && !filled(wb.cell(home, a.r, a.c))) {
        const T0 = table(wb, home); const inside = T0.cols.length && a.c >= T0.c0 && a.c <= T0.c1 && a.r >= (T0.hr >= 0 ? T0.hr : T0.start) && a.r <= T0.last;
        if (!inside) { st.to = hname; st.toRef = X.addr(a.r, a.c); }
      }
      const save = ctx.opts; ctx.si = S; ctx.home = home; ctx.homeActive = a || null; ctx.opts = Object.assign({}, save, { active: null });
      try { if (!st.extras || !st.extras.length) return await execStepCore(ctx, st); return await execStepExtras(ctx, st); }
      finally { ctx.si = home; ctx.home = null; ctx.homeActive = null; ctx.opts = save; }
    }
  }
  return execStepExtras(ctx, st);
}
async function execStepExtras(ctx, st) {
  if (!st.extras || !st.extras.length) return execStepCore(ctx, st);
  let core = null;
  if (st.core) {
    // grafik varsa hedefsiz `list` sonuç penceresi açmaz, etkin hücreye de yazmaz: veri grafiğe gider
    const hasGraph = st.extras.some(x => x.kind === 'graph');
    const save = ctx.opts; if (hasGraph) ctx.opts = Object.assign({}, save, { active: null });
    const nBefore = ctx.res.steps.length;
    try { await execStepCore(ctx, st); } finally { ctx.opts = save; }
    const rec = ctx.res.steps[ctx.res.steps.length - 1]; const own = ctx.res.steps.length > nBefore ? rec : null;
    core = { rec: own, rows: own && own.rows ? own.rows.map(n => n - 1) : null, cols: null };
    if (hasGraph && ctx.res.list && own && own.kind !== 'write') {
      const T = table(ctx.wb, ctx.si);
      core.cols = (ctx.res.list.columns || []).map(L => X.colIndex(L)).filter(c => c >= 0);
      if (!(st.src && st.src.length) && !(st.list && st.list.cols && st.list.cols.length)) core.cols = T.cols.map(c => c.index);
      delete ctx.res.list;
    }
  }
  for (const ex of st.extras) { if (ex.kind === 'graph') doGraph(ctx, st, ex, core); else await doPic(ctx, st, ex); }
  if (!st.core) ctx.chain = ctx.chain || null;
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
  const D = parseDefs(opts.code != null ? opts.code : (wb.code || ''));
  if (P.errors.length) {
    // öneri verilen sözcük aslında sütun / sayfa / def adıysa korunur (ör. «Lisa» sütunu)
    const t2 = protectTypos(cleanText(line), P, wb, D.defs);
    if (t2) { try { P = parse(t2); } catch (e) { } }
  }
  if (P.errors.length) {
    const cl = cleanText(line);
    const fixes = P.errors.filter(e => e.fix).map(e => ({ word: e.word, fix: e.fix, line: cl.slice(0, e.s) + e.fix + cl.slice(e.e) }));
    if (fixes.length > 1) { let all = cl; for (const e of P.errors.filter(x => x.fix).sort((a, b) => b.s - a.s)) all = all.slice(0, e.s) + e.fix + all.slice(e.e); fixes.push({ word: '*', fix: 'hepsi', line: all }); }
    return bad(P.errors.map(e => (P.steps.length > 1 || e.step ? `${e.step + 1}. adım: ` : '') + e.msg).join('\n'), { errors: P.errors, fixes });
  }
  if (!P.steps.length) return bad('Komut boş');
  const si = opts.si != null ? opts.si : wb.active;
  if (!wb.sheets[si]) return bad('Sayfa bulunamadı');
  const ctx = { wb, si, D, opts, res, chain: null, activate: null, stepNo: 0, nSteps: P.steps.length, line: cleanText(line) };
  if (wb.tx) return bad('Başka bir düzenleme sürüyor; biraz sonra yeniden deneyin');
  wb.begin();
  try {
    for (let i = 0; i < P.steps.length; i++) { ctx.stepNo = i; const n0 = res.steps.length; await execStep(ctx, P.steps[i]); for (let k = n0; k < res.steps.length; k++) res.steps[k].step = i; }
    if (ctx.activate != null) { const ai = wb.sheetIndex(ctx.activate); if (ai >= 0) { wb.snapList(); wb.active = ai; } res.activate = ctx.activate; }
    finishTx(wb);
  } catch (e) {
    rollback(wb);
    const msg = e && e.cmd ? e.message : 'Beklenmeyen hata: ' + (e && e.message || e);
    return bad((P.steps.length > 1 ? `${ctx.stepNo + 1}. adım: ` : '') + msg, { cancelled: !!(e && e.cancelled), needConfirm: !!(e && e.needConfirm) });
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
  // bütün sütun / bütün satır / tüm sayfa seçimi 1 048 576 x 16 384 hücredir: taramalar KULLANILAN alanla sınırlanır
  // (yoksa satır / sütun dökümü dakikalarca sürer). Formül metnindeki başvurular seçildiği gibi kalır (H1:H1048576).
  const dm = wb.dims(si), maxR = Math.max(dm.rows - 1, lastD, 0), maxC = Math.max(dm.cols - 1, T.cols.length ? T.c1 : 0, 0);
  const used = ranges.map(g => ({ r1: g.r1, c1: g.c1, r2: Math.max(g.r1, Math.min(g.r2, maxR)), c2: Math.max(g.c1, Math.min(g.c2, maxC)) }));
  let cols = selCols(used);
  let tys = cols.map(c => colType(wb, T, c));
  if (colMode && NUM_KINDS.includes(kind)) { // metin sütunları sayısal özete girmez
    const keep = cols.map((c, i) => i).filter(i => tys[i] !== 'text' && tys[i] !== 'bool');
    if (!keep.length) return null;
    cols = keep.map(i => cols[i]); tys = keep.map(i => tys[i]);
  }
  const ps = cols.map(c => paramName(T, c));
  if (!colMode && NUM_KINDS.includes(kind)) { // tek hücreler: metin / mantıksal / hatalı hücreler formüle girmez
    let nums = 0, bad = false, n = 0; const kept = [];
    for (const g of used) for (let r = g.r1; r <= g.r2 && n < 20000; r++) for (let c = g.c1; c <= g.c2 && n < 20000; c++) {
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
    // yalnız tablonun veri satırları (başlık ve tablo dışı satırlar aktarılmaz); art arda satırlar a:b diye yazılır
    const data = new Set(T.rows), set = new Set();
    for (const g of used) for (let r = g.r1; r <= g.r2; r++) if (data.has(r)) set.add(r);
    const rowsSel = [...set].sort((a, b) => a - b);
    if (!rowsSel.length) return null;
    const parts = []; for (let i = 0; i < rowsSel.length;) { let j = i; while (j + 1 < rowsSel.length && rowsSel[j + 1] === rowsSel[j] + 1) j++; parts.push(j > i ? (rowsSel[i] + 1) + ':' + (rowsSel[j] + 1) : String(rowsSel[i] + 1)); i = j + 1; }
    return { command: `new all rows ${parts.join(', ')} only ${ps.join(', ')}`, target: null, label: `Seçilen ${rowsSel.length} satırı yeni sayfaya aktar` };
  }
  const refs = compress(ranges);
  const formula = kind === 'concat' ? `TEXTJOIN(" ",TRUE,${refs})` : `${SEL[kind].fx}(${refs})`;
  // hedef: tek sütunsa seçimin altındaki ilk boş hücre, tek satırsa sağındaki, değilse seçimin altı (ilk sütun)
  const tg = ranges.length > 2000 ? used : ranges.map((g, k) => (g.r2 > maxR || g.c2 > maxC ? used[k] : g));   // hedef, kullanılan alanın hemen dışına
  let rMax = -1, cMax = -1, cMin = Infinity, rMin = Infinity; for (const g of tg) { if (g.r2 > rMax) rMax = g.r2; if (g.c2 > cMax) cMax = g.c2; if (g.c1 < cMin) cMin = g.c1; if (g.r1 < rMin) rMin = g.r1; }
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
  const GO = 'Gönder';
  K('g-append', GO, 'list … append to … name', 'Kaynak → süzgeç → hedef: Ürün sütununun 1. ve 3. öğesini K sütununun altına, «GEREKLİ» başlığıyla ekler (append: son dolu hücrenin altına).', 'list Ürün choose 1,3 append to K name GEREKLİ');
  K('g-to-col', GO, 'to Sütun', 'Seçilen sütunların DEĞERLERİNİ (biçim ve dolguyla) hedef sütundan başlayarak yan yana yazar; dolu hücre varsa önce sorar. Başlık adı ya da harf yazılabilir.', 'list Ürün, Tutar if Tutar > 1000 to K');
  K('g-to-cell', GO, 'to Hücre', 'Sonucu o hücreden aşağı yazar (to K5). Başka sayfa: to Sayfa2!E5 · to Sayfa2!E.', 'list Müşteri unique to K20');
  K('g-sheet', GO, 'to Sayfa!Sütun', 'Başka sayfanın sütununa / hücresine yazar; sayfa yoksa açar (yakın ad varsa önerir).', 'list Ürün choose first 3 to Sayfa2!E');
  K('g-copy', GO, 'copy Sütun to …', 'copy = değerleri gönder (list gibi). Hedefe yazılan hücreler color ile boyanır.', 'copy A to K name Dikkatli OL color yellow');
  K('g-value', GO, 'choose if value', 'value (değer) = kaynak sütunun o satırdaki değeri; choose if = süzgeç. Renk hedefe yazılan hücrelere uygulanır.', 'list Adet choose if value > 50 append to K name Gerekli color green');
  K('g-sort', GO, 'sort / top / unique', 'Sırala (sort Sütun desc · sırala … azalan), en büyük N (top 3 Tutar), en küçük N (bottom 2 Fiyat), yinelenenleri at (unique).', 'list Ürün, Tutar sort Tutar desc to K');
  K('g-top', GO, 'top N Sütun', 'En büyük N satır (bottom: en küçük). Başlık birden çok sözcük olabilir.', 'list Ürün top 3 Tutar to K name En çok');
  K('g-link', GO, 'link (bağla)', 'Değer yerine canlı bağlantı formülü yazar (=A2, başka sayfaya =Sayfa1!A2); kaynak değişince güncellenir.', 'list Tutar choose 1,2 to K link');
  K('g-fn', GO, 'Fonksiyon → hedef', 'def kendi sütununa değil, verilen hedefe yazılır; satırlar hizalıysa Excel formülü olarak.', 'Tutar() if Durum == "Aktif" to K name Aktif tutar');
  K('g-expr', GO, 'İfade → hedef', 'def yazmadan satır içi hesap: A * 1.2 · Adet * Fiyat · upper(Ürün) · round(Fiyat * 1.2, 2). apply Fonk() kaynağa def uygular.', 'list Fiyat * 1.2 to K name Zamlı');
  K('g-new', GO, 'new list …', 'Yalnız seçilen sütunlar ve satırlar yeni sayfaya; name başlık olur.', 'new list Ürün, Müşteri if Durum == "Aktif" name Ürün, Kişi');
  K('z-chain', 'Zincir', '->', 'Adımları sırayla çalıştırır; bir adımın bulduğu / eklediği satırlarda sonraki adım devam eder.', 'append Sayfa2 choose all -> Tutar() -> color red if Tutar > 500');
  const GR = 'Grafik ve görsel';
  K('gr-xy', GR, 'graph E1 x A y D', 'E1 hücresine grafik ekler: x = yatay eksen, y = değerler. Sütun harfi, başlık adı, satır numarası ya da aralık yazılabilir. Sıra serbesttir; virgül ve `and` dolgudur.', 'graph x Ürün, y Tutar to K1');
  K('gr-multi', GR, 'Çoklu seri: y D, F · y1 · y2', 'Birden çok seri: `y D, F` ya da `y D y1 F y2 G`. Her seriye kendi x\'i için `x1 … y1 …`. Seri rengi: `y D color green`.', 'graph K1 x Ürün y Adet, Tutar name Satışlar');
  K('gr-type', GR, 'Tür · başlık · boyut', 'Tür: column bar line pie area scatter doughnut stacked (sütun çubuk çizgi pasta alan dağılım). Başlık `name`, boyut `size 8x15` (hücre) ya da `size 480x300` (piksel).', 'add pie graph to K1 x Ürün y Tutar name Pay size 6x14');
  K('gr-pipe', GR, 'Süzülmüş veriden grafik', 'Satırdaki seçim grafiğin verisi olur: önce listeleyin / süzün, sonra `add graph`. Hedefe yazıyorsanız grafik yazılan veriden çizilir.', 'list Ürün, Tutar if Tutar > 2000 add graph to K1');
  K('gr-pic', GR, 'add pic to E1', 'Hücreye görsel ekler; dosya penceresi açılır (birden çok seçilirse alt alta). `from clipboard` panodaki görseli alır. Boyut: `size 300x200`, `size 4x6` (hücre) ya da `fit`.', 'add pic to K2 size 300x200 name Logo');
  // ---------- KOMUT SÖZLÜĞÜ: dilin her sözcüğü, anlamı ve örneği (tek kaynak; panel "Formüller / Sözlük" sekmesi buradan çizilir) ----------
  // o.need: 'pick' (seçim ister) · 'file' (dosya ister) · o.safe: "Dene" sayfayı değiştirmez · o.ex2: ikinci örnek
  const WORDS = [];
  const W = (id, cat, word, syn, desc, ex, o) => WORDS.push(Object.assign({ id: 'w-' + id, cat, title: word, syn: syn || '', desc, example: ex, template: ex, kind: 'command', dict: true }, o || {}));
  const SK = 'Sözlük · Kaynak', SS = 'Sözlük · Süzgeç', SD = 'Sözlük · Dönüştür', SH = 'Sözlük · Hedef', SB = 'Sözlük · Biçim', SG = 'Sözlük · Grafik / Görsel', SL = 'Sözlük · Bul ve getir', SR = 'Sözlük · Satır / sütun işlemleri', SO = 'Sözlük · Özet', SF = 'Sözlük · Fonksiyon', SM = 'Sözlük · Formül', SN = 'Sözlük · Genel';
  W('list', SK, 'list', 'listele, göster', 'Yazdığınız sütunları alır. Hedef yazmazsanız sonucu pencerede gösterir, sayfayı değiştirmez.', 'list Ürün, Tutar', { safe: true, ex2: 'list  (tüm sütunlar)' });
  W('copy', SK, 'copy', 'kopyala', 'Sütunların değerlerini başka bir yere kopyalar; hedef (to) şarttır.', 'copy A to K name Kopya', { ex2: 'copy A, C to Sayfa2!B' });
  W('from', SK, 'from', 'kaynak', 'Veriyi etkin sayfadan değil, adını yazdığınız sayfadan alır. Hedef yine etkin sayfadadır.', 'list Fiyat, Kategori from Sayfa2 if Ürün == "Kalem" to K5', { ex2: 'list from Sayfa2' });
  W('sheetcol', SK, 'Sayfa2!Fiyat', '', 'Sütun adının başına sayfa yazmak from ile aynıdır: o sütun o sayfadan okunur (bir kez yazmak yeter). Bir adımda tek kaynak sayfa olur; iki sayfa karışırsa hata verir. Hedefteki to Sayfa2!E ise hedeftir.', 'list Sayfa2!Fiyat, Sayfa2!Kategori if Ürün == "Kalem" to K5', { ex2: 'graph K1 x Sayfa2!Ürün y Sayfa2!Fiyat' });
  W('all', SK, 'all', 'tümü, hepsi', 'Tüm satırlar / tüm sütunlar demektir: new ile "değişmeyenler de", choose ile "her sütunda ara".', 'new Tutar() all');
  W('value', SK, 'value', 'değer', 'Listelenen sütunun o satırdaki değeri. Sütun adını yinelemeden koşul ve hesap yazmak içindir.', 'list Adet if value > 50', { safe: true, ex2: 'list Adet value * 2 to K' });
  W('rows', SS, 'rows', '', 'Ekranda görünen satır numaralarıyla satır seçer (1 başlıktır, atlanır).', 'list rows 5:15', { safe: true, ex2: 'rows 2, 7, 12 · rows first 10 · rows last 5 · rows 8:' });
  W('if', SS, 'if', 'eğer', 'Koşula uyan satırları seçer. Metin ve tarih tırnaklı, sayı tırnaksız; and / or / not kullanılır. "if" yazmasanız da olur.', 'list if Adet > 50 and Durum == "Aktif"', { safe: true, ex2: 'list Tarih > 25.11.2026' });
  W('logic', SS, 'and / or / not', 've, veya, değil', 'Koşulları birleştirir: and = ikisi de, or = herhangi biri, not = değil. Parçalar ARASINDAKİ and yalnız dolgudur.', 'list if Adet > 50 or Durum == "Bitti"', { safe: true });
  W('choose-n', SS, 'choose 1,3', 'seç', 'Listelenenlerin SIRA numarasıyla seçer (1 = listedeki ilk öğe). rows ise ekrandaki satır numarasıdır.', 'list Ürün choose 1,3', { safe: true, ex2: 'choose 2:5 · choose first 3 · choose last 2' });
  W('choose', SS, 'choose', 'seç', 'Tek başına yazılırsa işaret kutulu seçim listesi açar; seçtikleriniz koda "choose 1,3" olarak yazılır.', 'list Ürün choose', { need: 'pick' });
  W('choose-col', SS, 'choose Sütun', 'ara', 'Arama kutusu açar; yazdığınız değeri o sütunlarda (choose all: hepsinde) arar.', 'list choose Ürün and Müşteri', { need: 'pick', ex2: 'list choose all' });
  W('choose-if', SS, 'choose if', '', 'choose\'dan sonra if gelirse kutu açılmaz, koşula göre süzer.', 'list Adet choose if value > 50', { safe: true });
  W('unique', SS, 'unique', 'benzersiz, tekil', 'Yinelenen değerleri atar (seçilen sütunlara göre).', 'list Müşteri unique', { safe: true });
  W('sort', SS, 'sort', 'sırala', 'Sıralar: asc / artan (küçükten büyüğe), desc / azalan (büyükten küçüğe). Birden çok sütun yazılabilir.', 'list Ürün, Tutar sort Tutar desc', { safe: true });
  W('top', SS, 'top', '', 'Verilen sütuna göre en büyük N satırı alır.', 'list Ürün, Tutar top 3 Tutar', { safe: true });
  W('bottom', SS, 'bottom', '', 'Verilen sütuna göre en küçük N satırı alır.', 'list Ürün, Tutar bottom 3 Tutar', { safe: true });
  W('expr', SD, 'Satır içi hesap', '', 'Sütun adı yerine hesap yazılır; her satır için hesaplanıp gönderilir (def yazmadan).', 'copy Adet * Fiyat to K name Tutar2', { ex2: 'list upper(Ürün) to K · list round(Fiyat * 1.2, 2) to K' });
  W('fn-to', SD, 'Fonksiyon() to', '', 'Tanımlı fonksiyonu hesaplar ama sonucu kendi sütununa değil, yazdığınız hedefe yazar.', 'Tutar() to K name Toplam');
  W('apply', SD, 'apply', 'with, uygula', 'Listelenen sütunun her değerine bir fonksiyon uygular.', 'list Ürün apply Buyuk() to K');
  W('to', SH, 'to', '', 'Hedef: sütun (to K ya da to Net), hücre (to K5: oradan aşağı), sayfa (to Rapor) ya da sayfadaki hücre (to Sayfa2!B3). Dolu hücre varsa önce sorar.', 'list Ürün to K', { ex2: 'to K5 · to Rapor · to Sayfa2!B3 · to column K · to sheet Rapor' });
  W('append', SH, 'append to', 'add to, ekle', 'Altına ekler: hedef sütunda son dolu hücrenin ALTINA yazar (üzerine yazmaz). Baştan yazmak için set / to.', 'list Ürün choose 1,3 append to K name GEREKLİ');
  W('set', SH, 'set', 'yerleştir, koy', 'Yerine koyar: hedefin BAŞINDAN yazar (to ile aynı; dolu hücre varsa önce sorar). add / append ise var olanın altına ekler.', 'list Ürün choose 1,3 set K name GEREKLİ', { ex2: 'set to K · set K5 · set Sayfa2!B3' });
  W('add', SH, 'add to', 'ekle, append', 'Altına ekler: hedef sütunda son dolu hücrenin altına yazar (append to ile aynı). set ise baştan yazar. add graph / add pic nesne ekler.', 'list Ürün choose 1,3 add to K name GEREKLİ');
  W('new', SH, 'new', 'yeni', 'Sonucu otomatik açılan yeni sayfaya yazar.', 'new list Ürün, Tutar if Tutar > 2000', { ex2: 'new Tutar() all' });
  W('name', SH, 'name', 'ad, başlık', 'Hedef sütunun başlığını yazar. Tırnak gerekmez; birden çok sütun için virgül.', 'copy Ürün to K name Dikkatli OL', { ex2: 'name Ad Bir, Ad İki' });
  W('link', SH, 'link', 'bağla', 'Değer yerine canlı bağlantı formülü yazar (=A2); kaynak değişince hedef de değişir.', 'list Ürün to K link');
  W('wot', SH, 'wot', 'without, hariç', 'Aktarırken yazdığınız sütunları DIŞARIDA bırakır.', 'new all wot Müşteri, Tarih');
  W('only', SH, 'only', 'sadece, yalnız', 'Aktarırken YALNIZ yazdığınız sütunları alır.', 'new all only Ürün, Tutar');
  W('active', SH, 'Boş hücreye yazma', '', 'Hedef yazmazsanız ve tablonun dışında boş bir hücre seçiliyse sonuç o hücreden aşağı yazılır.', 'list Ürün choose 1,3');
  W('color', SB, 'color', 'renk, boya', 'Boyar. Hedef varsa YAZILAN hücreleri, yoksa uyan satırları. color none rengi kaldırır.', 'color green if Durum == "Ödendi"', { ex2: 'renkler: red green blue yellow orange purple pink gray white · #ffcc00' });
  W('graph', SG, 'graph', 'chart, grafik', 'Grafik ekler. Hücre adresi konumdur; "add" ve "to" yazmasanız da olur.', 'graph x Ürün, y Tutar to K1', { ex2: 'add graph  (ilk metin sütunu x, sayısallar y)' });
  W('graph-xy', SG, 'x / y', '', 'x = yatay eksen, y = değerler. Sütun harfi, başlık, satır numarası (x 1) ya da aralık (y D2:D15) yazılır.', 'graph K1 x A y D');
  W('graph-n', SG, 'x1 y1 · y D, F', '', 'Çoklu seri: y D, F ya da y D y1 F y2 G. Her seriye kendi x\'i: x1 … y1 … Dağılım (scatter) türünde her seri kendi x-y çiftiyle çizilir; sütun, çubuk ve pastada yatay eksen ilk x\'tir.', 'graph K1 x Ürün y Adet, Tutar name Satışlar', { ex2: 'graph K1 x Adet y Tutar x1 Fiyat y1 Adet scatter' });
  W('graph-from', SG, 'graph … from Sayfa', '', 'Grafiğin verisi başka sayfadan okunur; grafik yine etkin sayfaya (ya da yazdığınız Sayfa!hücreye) konur.', 'graph x Ürün y Fiyat from Sayfa2 to K1');
  W('graph-type', SG, 'Grafik türü · size', 'sütun çubuk çizgi pasta alan dağılım', 'Tür: column bar line pie area scatter doughnut stacked. Boyut: size 8x15 (hücre) ya da size 480x300 (piksel).', 'add pie graph to K1 x Ürün y Tutar size 6x14');
  W('pic', SG, 'pic', 'picture, image, resim, görsel', 'Hücreye görsel ekler; dosya penceresi açılır. size 300x200, size 4x6 (hücre), fit (sığdır), from clipboard (panodan).', 'add pic to K2', { need: 'file', ex2: 'add pic from clipboard to K2 fit' });
  W('pic-edit', SG, 'Görseli düzenleme', 'sürükle, boyutla', 'Görseli sürükleyip taşıyın; seçip sağ alt tutamaçtan boyutlayın (Shift: serbest oran); Delete siler. Sağ tık: Kes · Kopyala · Öne getir · Arkaya gönder · Hücreye sığdır · Özgün boyut · Değiştir… · Sil. Ctrl+V ya da dosyayı sayfaya bırakmak da ekler; modern görünümde "Görsel" düğmesi ve "Görseller" şeridi vardır. Asistan sekmesi açıkken yapıştırılan görsel asistana, değilken tabloya gider.', 'add pic to K2 size 300x200', { need: 'file', ex2: 'add pic from clipboard to K2 fit' });
  W('lookup', SL, 'lookup', 'bul', 'Bir hücreyi arama kutusu yapar: o hücreye yazdığınız değer başka sayfada aranır, istediğiniz sütunlar yanına canlı formülle gelir.', 'lookup P1 in Sayfa2 get Fiyat, Kategori to Q1', { ex2: 'lookup P1 in Sayfa2 get all' });
  W('get', SL, 'get', 'getir', 'lookup ile getirilecek sütunlar. get all = o satırın hepsi.', 'lookup P1 in Sayfa2 get Kategori');
  W('by', SL, 'by', '', 'lookup hangi sütunda arasın. Yazmazsanız kaynak tablonun ilk metin sütunu.', 'lookup P1 in Sayfa2 by Ürün get Fiyat');
  W('withlist', SL, 'with list', 'liste', 'Arama hücresine, kaynak sütundaki değerlerden açılır liste ekler.', 'lookup P1 in Sayfa2 get Fiyat with list');
  W('cellcond', SL, 'if Sütun == P1', '', 'Koşulda sabit yerine hücre: P1\'in değeriyle arar. Sonuna link eklerseniz canlı olur (P1 değişince güncellenir).', 'list Fiyat from Sayfa2 if Ürün == P1 to Q1 link');
  W('del', SR, 'del', 'delete, sil', 'Koşula ya da satır aralığına uyan satırları siler. Koşulsuz çalışmaz.', 'del if Adet == 0');
  W('move', SR, 'move', 'taşı', 'Satırı / sütunu taşır: konuma (move 2 to end · move 5:7 to 2 · move 5 up), sütunu (move Fiyat to end) ya da başka sayfaya (move to Arsiv if …).', 'move 2 to end', { ex2: 'move to Arsiv if Durum == "Bitti"' });
  W('duplicate', SR, 'duplicate', 'çoğalt', 'Etkin sayfayı "Ad (2)" diye çoğaltır.', 'duplicate');
  W('copyall', SR, 'copy all to', '', 'Sayfanın tamamını (formül, biçim, genişlik) hedef sayfaya birebir kopyalar.', 'copy all to Yedek');
  W('appendsheet', SR, 'append Sayfa choose', 'ekle', 'Değeri başka sayfada arar, bulunan satırı etkin sayfanın altına yeni kayıt olarak ekler.', 'append Sayfa2 choose Ürün', { need: 'pick' });
  W('sum', SO, 'sum', 'topla', 'Sütunun altına gerçek TOPLA formülü yazar.', 'sum Tutar');
  W('avg', SO, 'avg', 'average, ortalama', 'Sütunun altına ORTALAMA formülü yazar.', 'avg Fiyat');
  W('count', SO, 'count', 'say', 'Sütundaki dolu hücreleri sayan formül yazar.', 'count Ürün');
  W('min', SO, 'min', '', 'Sütunun altına en küçük değeri veren formülü yazar.', 'min Fiyat');
  W('max', SO, 'max', '', 'Sütunun altına en büyük değeri veren formülü yazar.', 'max Fiyat');
  W('def', SF, 'def', '', 'Fonksiyon tanımlar: adı = hedef sütun, parametreler = girdi sütunları. Fonksiyonlar sekmesinde yazılır.', 'def Tutar(Adet, Fiyat): return Adet * Fiyat', { kind: 'def' });
  W('call', SF, 'Fonksiyon()', '', 'Tanımlı fonksiyonu çalıştırır; her satıra uygulanır ve kendi sütununa yazar.', 'Tutar()', { ex2: 'Tutar() rows 5:15 if Adet > 10' });
  W('builtins', SF, 'Hazır işlevler', '', 'def ve satır içi hesapta: round abs min max sum avg product len str int float year month day today date datestr · metin: .upper() .lower() .strip() .title() .replace("a","b") .startswith("x")', 'list round(Fiyat * 1.2, 2) to K');
  W('formula', SM, '= formül', '', 'Klasik Excel formülü; hücreye yazılır. Türkçe ya da İngilizce: =TOPLA(D2:D15) = =SUM(D2:D15).', '=TOPLA(D2:D15)', { kind: 'formula', en: '=SUM(D2:D15)' });
  W('formula-to', SM, '= … to Sütun', '', 'Formülü tek seferde sütunun bütün satırlarına yazar; satır numarası kendiliğinden kayar. rows ile yalnız bazı satırlar.', '=D2*E2 to Net', { kind: 'word', ex2: '=D2*E2 to Net rows 5:15 · =F2+G2 to Yeni_Ad' });
  W('formula-rows', SM, '= … to Sütun rows', '', 'Formülü sütunun yalnız yazdığınız satırlarına yazar (rows 5:15 · rows 2, 7 · rows first 10).', '=D2*E2 to Net rows 5:15', { kind: 'word' });
  W('chain', SN, '->', '', 'Adımları sırayla çalıştırır; sonraki adım öncekinin bulduğu satırlarda devam eder.', 'list if Adet > 10 -> color green');
  W('newline', SN, 'Shift+Enter', 'Alt+Enter, yeni satır', 'Çubukta yeni satır açar (çubuk en çok 6 satır büyür); Enter ise komutu çalıştırır. Satır sonu boşluk gibidir: uzun komutu okunaklı bölmek içindir.', 'list Ürün, Tutar\n  if Tutar > 2000\n-> color green', { safe: true });
  W('order', SN, 'Sıra serbest', '', 'Bir adımın parçalarını istediğiniz sırada yazın; uygulama sırası hep aynıdır: kaynak → rows → koşul → unique → sort → top → choose 1,3 → hesap → hedef + name → color. Virgül ve "and" parçalar arasında dolgudur.', 'name Gerekli append to K color green list Adet choose if value > 50');
  C.unshift(...WORDS);
  return C;
}
const CARDS = buildCards();
// sözcüğün sözlük girdisi (çubukta imlecin üstündeki sözcüğün anlamı için)
const WORD_IDX = (() => { const m = new Map(); for (const c of CARDS) { if (!c.dict) continue; const ws = [c.title.split(/[\s·(]/)[0]].concat(String(c.syn || '').split(',')); for (const w of ws) { const k = fold(w); if (k && !m.has(k)) m.set(k, c); } } return m; })();
function wordInfo(w) {
  const k = fold(w); if (!k) return null;
  if (WORD_IDX.has(k)) return WORD_IDX.get(k);
  if (/^[xy]\d*$/.test(k)) return CARDS.find(c => c.id === (k.length > 1 ? 'w-graph-n' : 'w-graph-xy')) || null;
  if (KW[k]) return CARDS.find(c => c.dict && fold(c.title.split(/\s/)[0]) === KW[k]) || null;
  if (Object.prototype.hasOwnProperty.call(GTYPES, k) || k === 'size' || k === 'boyut') return CARDS.find(c => c.id === 'w-graph-type') || null;
  if (k === 'asc' || k === 'desc' || k === 'artan' || k === 'azalan') return WORD_IDX.get('sort') || null;
  if (k === 'in') return WORD_IDX.get('lookup') || null;
  if (k === 'add') return CARDS.find(c => c.id === 'w-add') || null;
  return null;
}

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

// yazım hatalı satır: bütün önerilerle düzeltilince komut oluyorsa düzeltilmiş satır (yoksa null); kendiliğinden ÇALIŞTIRILMAZ
function typoLine(line, wb) {
  let P; try { P = parse(line); } catch (e) { return null; }
  const fx = (P.errors || []).filter(e => e.fix && e.s != null && line.slice(e.s, e.e) === e.word).sort((a, b) => b.s - a.s);
  if (!fx.length) return null;
  let t = line; for (const e of fx) t = t.slice(0, e.s) + e.fix + t.slice(e.e);
  return isCommand(t, wb) ? t : null;
}
G.XCMD = { typoLine, GTYPES, GCOLORS, parseLookup, wordInfo,
  parseDefs, parse, isCommand, run, runDef, defToFormula, columns, resolveColumn, fromSelection, options, CARDS, sample, formulaTo, applyFormulaTo, fillChoose, pickText,
  // hedef türü (blok şeridi için): { kind: 'col'|'cell'|'sheet'|'new', letter?, addr?, sheet? } ya da null
  targetOf(wb, line, step) { try { const P = parse(line); const st = P.steps[step || 0]; if (!st) return null; const ctx = { wb, si: wb.active, res: { messages: [] } }; const fake = Object.assign({}, st); if (st.toRef && wb.sheetIndex(String(st.to).trim()) < 0) return { kind: 'cell', sheet: st.to, ref: st.toRef }; const t = resolveTarget(ctx, fake); if (!t) return null; return Object.assign({}, t, t.c != null ? { letter: X.colName(t.c) } : {}, t.r != null ? { addr: X.addr(t.r, t.c) } : {}); } catch (e) { return null; } },
  // yardımcılar (arayüz ve testler için)
  table, norm, fold, COLORS, KEYWORDS: KW, BUILTINS: Object.keys(BUILTINS), METHODS: Object.keys(METHODS), isDef: t => typeof t === 'string' && /^\s*def\s/i.test(cleanText(t))
};
})(typeof window !== 'undefined' ? window : globalThis);
