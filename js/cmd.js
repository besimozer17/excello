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
// mutlak hücre adresi (ifadede K1 = o hücrenin değeri; sütun adı değilse)
const RE_ABS = /^[A-Z]{1,3}[1-9]\d{0,6}$/;
function absAddr(name) { if (!RE_ABS.test(String(name || ''))) return null; const m = /^([A-Z]+)(\d+)$/.exec(name), c = X.colIndex(m[1]), r = +m[2] - 1; return c < KC && r < 1048576 ? { r, c } : null; }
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
    // öznesiz karşılaştırma (yalnız koşulda): if < 2000 · when >= 5 and < 9 → özne kaynak sütunun değeri (value)
    const t0 = this.peek(); const first = this.subj && this.op(t0, '==', '=', '!=', '<>', '<', '<=', '>', '>=') ? { k: 'name', v: 'value', s: t0.s } : this.add(); const items = [first], ops = [];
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
      // hücre aralığı ifadede: E2:E15 * 1.2 → E sütunu, yalnız 2–15. satırlar (adımın satırları aralıktan gelir)
      const nx = this.peek(), z = this.peek(1);
      if (RE_ABS.test(t.v) && this.op(nx, ':') && z && z.t === 'id' && RE_ABS.test(z.v) && nx.s === t.e && z.s === nx.e) {
        this.p += 2; const g = cellRefOf(t.v + ':' + z.v);
        if (!g) this.fail(`\`${t.v}:${z.v}\`: sayfanın dışında bir aralık`, t);
        if (g.c1 !== g.c2) this.fail(`\`${t.v}:${z.v}\`: ifadede tek sütunlu aralık yazın (ör. E2:E15 * 1.2); çok sütun için kaynakta ayrı yazın (B2:B5, C2:C5)`, t);
        return { k: 'name', v: X.colName(g.c1), col: g.c1, range: g, s: t.s };
      }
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
function parseExpr(src, subj) {
  const toks = lex(src, false);
  if (!toks.length) throw new SynErr('İfade eksik', 0);
  const P = new EP(toks, src); P.subj = !!subj; const e = P.ternary();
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

// Python yazımı: `import math` satırı atlanır; math.sqrt(x) → sqrt(x) · math.pi → pi() (satır sayısı korunur)
function mathPy(code) {
  return code.replace(/^[ \t]*(?:import[ \t]+(?:math|random)\b|from[ \t]+(?:math|random)[ \t]+import\b)[^\n]*$/gm, '')
    .replace(/\brandom\.(random|randint|uniform|randrange|choice)(?=[ \t]*\()/g, '$1')
    .replace(/\bmath\.(pi|e|tau)\b(?![ \t]*\()/g, '$1()').replace(/\bmath\.([A-Za-z_]\w*)(?=[ \t]*\()/g, '$1');
}
function parseDefs(code) {
  code = mathPy(cleanText(code).replace(/\r\n?/g, '\n'));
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
  // count: boş olmayan değer sayısı (Excel COUNTA / BAĞ_DEĞİŞKEN_SAY) · median: ortanca
  count: { a: [1, 255], fn: a => { let n = 0; const add = v => { if (Array.isArray(v)) return v.forEach(add); if (v instanceof RtErr) throw v; if (v != null && v !== '') n++; }; a.forEach(add); return n; } },
  median: { a: [1, 255], fn: a => { const n = numsOf(a).sort((x, y) => x - y), k = n.length; return !k ? 0 : k % 2 ? n[(k - 1) / 2] : (n[k / 2 - 1] + n[k / 2]) / 2; } },
  datestr: { a: [1, 1], fn: a => { const v = a[0]; if (v == null || v === '') return ''; const d = ymdOf(v); return pad2(d.d) + '.' + pad2(d.m) + '.' + d.y; } },
  // metin yöntemlerinin işlev biçimi (komutta: list upper(A) to G)
  upper: { a: [1, 1], fn: a => text(a[0]).toLocaleUpperCase('tr-TR') },
  lower: { a: [1, 1], fn: a => lcTR(text(a[0])) },
  title: { a: [1, 1], fn: a => lcTR(text(a[0])).replace(/(^|[^\p{L}])(\p{L})/gu, (m, x, y) => x + y.toLocaleUpperCase('tr-TR')) },
  strip: { a: [1, 1], fn: a => text(a[0]).trim() },
  // matematik (Python math): sqrt(x) · math.sqrt(x) · pi() · math.pi — ikisi de yazılabilir
  sqrt: { a: [1, 1], fn: a => { const x = num(a[0]); return x < 0 ? mathErr('sqrt: eksi sayının karekökü olmaz') : Math.sqrt(x); } },
  pow: { a: [2, 2], fn: a => mathNum(Math.pow(num(a[0]), num(a[1])), 'pow') },
  floor: { a: [1, 1], fn: a => Math.floor(num(a[0])) },
  ceil: { a: [1, 1], fn: a => Math.ceil(num(a[0])) },
  trunc: { a: [1, 1], fn: a => Math.trunc(num(a[0])) },
  fabs: { a: [1, 1], fn: a => Math.abs(num(a[0])) },
  exp: { a: [1, 1], fn: a => mathNum(Math.exp(num(a[0])), 'exp') },
  log: { a: [1, 2], fn: a => { const x = num(a[0]); if (x <= 0) return mathErr('log: sayı sıfırdan büyük olmalı'); if (a.length < 2) return Math.log(x); const b = num(a[1]); return b <= 0 || b === 1 ? mathErr('log: taban sıfırdan büyük ve 1 dışında olmalı') : Math.log(x) / Math.log(b); } },
  log10: { a: [1, 1], fn: a => { const x = num(a[0]); return x <= 0 ? mathErr('log10: sayı sıfırdan büyük olmalı') : Math.log10(x); } },
  log2: { a: [1, 1], fn: a => { const x = num(a[0]); return x <= 0 ? mathErr('log2: sayı sıfırdan büyük olmalı') : Math.log2(x); } },
  sin: { a: [1, 1], fn: a => Math.sin(num(a[0])) },
  cos: { a: [1, 1], fn: a => Math.cos(num(a[0])) },
  tan: { a: [1, 1], fn: a => Math.tan(num(a[0])) },
  asin: { a: [1, 1], fn: a => mathNum(Math.asin(num(a[0])), 'asin (değer -1 ile 1 arasında olmalı)') },
  acos: { a: [1, 1], fn: a => mathNum(Math.acos(num(a[0])), 'acos (değer -1 ile 1 arasında olmalı)') },
  atan: { a: [1, 1], fn: a => Math.atan(num(a[0])) },
  atan2: { a: [2, 2], fn: a => Math.atan2(num(a[0]), num(a[1])) },
  degrees: { a: [1, 1], fn: a => num(a[0]) * 180 / Math.PI },
  radians: { a: [1, 1], fn: a => num(a[0]) * Math.PI / 180 },
  hypot: { a: [1, 255], fn: a => Math.hypot(...numsOf(a)) },
  factorial: { a: [1, 1], fn: a => { const x = num(a[0]); if (x < 0 || x !== Math.floor(x)) return mathErr('factorial: eksi olmayan tam sayı gerekli'); if (x > 170) return mathErr('factorial: sayı çok büyük'); let r = 1; for (let i = 2; i <= x; i++) r *= i; return r; } },
  gcd: { a: [1, 255], fn: a => numsOf(a).map(x => Math.abs(Math.trunc(x))).reduce((x, y) => { while (y) { const t = x % y; x = y; y = t; } return x; }, 0) },
  lcm: { a: [1, 255], fn: a => { const g = (x, y) => { while (y) { const t = x % y; x = y; y = t; } return x; }; return numsOf(a).map(x => Math.abs(Math.trunc(x))).reduce((x, y) => x && y ? x / g(x, y) * y : 0, 1); } },
  isqrt: { a: [1, 1], fn: a => { const x = num(a[0]); return x < 0 ? mathErr('isqrt: eksi sayının karekökü olmaz') : Math.floor(Math.sqrt(x)); } },
  sinh: { a: [1, 1], fn: a => mathNum(Math.sinh(num(a[0])), 'sinh') },
  cosh: { a: [1, 1], fn: a => mathNum(Math.cosh(num(a[0])), 'cosh') },
  tanh: { a: [1, 1], fn: a => Math.tanh(num(a[0])) },
  asinh: { a: [1, 1], fn: a => Math.asinh(num(a[0])) },
  acosh: { a: [1, 1], fn: a => mathNum(Math.acosh(num(a[0])), 'acosh (değer 1 ya da büyük olmalı)') },
  atanh: { a: [1, 1], fn: a => mathNum(Math.atanh(num(a[0])), 'atanh (değer -1 ile 1 arasında olmalı)') },
  cbrt: { a: [1, 1], fn: a => Math.cbrt(num(a[0])) },
  exp2: { a: [1, 1], fn: a => mathNum(Math.pow(2, num(a[0])), 'exp2') },
  expm1: { a: [1, 1], fn: a => mathNum(Math.expm1(num(a[0])), 'expm1') },
  log1p: { a: [1, 1], fn: a => { const x = num(a[0]); return x <= -1 ? mathErr('log1p: sayı -1 değerinden büyük olmalı') : Math.log1p(x); } },
  fmod: { a: [2, 2], fn: a => { const x = num(a[0]), y = num(a[1]); return y === 0 ? mathErr('fmod: bölen sıfır olamaz') : x % y; } },
  copysign: { a: [2, 2], fn: a => { const x = Math.abs(num(a[0])), y = num(a[1]); return y < 0 || Object.is(y, -0) ? -x : x; } },
  sign: { a: [1, 1], fn: a => Math.sign(num(a[0])) },
  comb: { a: [2, 2], fn: a => { const n = num(a[0]), k = num(a[1]); if (n < 0 || k < 0 || n !== Math.floor(n) || k !== Math.floor(k)) return mathErr('comb: eksi olmayan tam sayılar gerekli'); if (k > n) return 0; let r = 1; const m = Math.min(k, n - k); for (let i = 1; i <= m; i++) r = r * (n - m + i) / i; return mathNum(Math.round(r), 'comb'); } },
  perm: { a: [1, 2], fn: a => { const n = num(a[0]), k = a.length > 1 ? num(a[1]) : n; if (n < 0 || k < 0 || n !== Math.floor(n) || k !== Math.floor(k)) return mathErr('perm: eksi olmayan tam sayılar gerekli'); if (k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r *= n - i; return mathNum(r, 'perm'); } },
  prod: { a: [1, 255], fn: a => { const n = numsOf(a); return n.length ? n.reduce((s, x) => s * x, 1) : 1; } },
  fsum: { a: [1, 255], fn: a => numsOf(a).reduce((s, x) => s + x, 0) },
  dist: { a: [2, 2], fn: a => { const p = numsOf([a[0]]), q = numsOf([a[1]]); if (!p.length || p.length !== q.length) return mathErr('dist: iki nokta aynı sayıda değer içermeli, ör. dist([x1, y1], [x2, y2])'); return Math.hypot(...p.map((x, i) => x - q[i])); } },
  pi: { a: [0, 0], fn: () => Math.PI },
  e: { a: [0, 0], fn: () => Math.E },
  tau: { a: [0, 0], fn: () => 2 * Math.PI },
  // rastgele (Python random): random() 0–1 · randint(1, 100) uçlar dahil tam sayı · uniform(0.5, 2.5) ondalık · randrange(0, 100, 5) · choice("a", "b")
  random: { a: [0, 0], fn: () => rnd() },
  randint: { a: [2, 2], fn: a => { const x = Math.ceil(num(a[0])), y = Math.floor(num(a[1])); if (x > y) return mathErr(`randint: ilk sayı (${a[0]}) ikinciden (${a[1]}) büyük olamaz`); return x + Math.floor(rnd() * (y - x + 1)); } },
  uniform: { a: [2, 2], fn: a => { const x = num(a[0]), y = num(a[1]); return x + (y - x) * rnd(); } },
  randrange: { a: [1, 3], fn: a => {
    const x = a.length > 1 ? Math.trunc(num(a[0])) : 0, y = Math.trunc(num(a[a.length > 1 ? 1 : 0])), s = a.length > 2 ? Math.trunc(num(a[2])) : 1;
    if (!s) return mathErr('randrange: adım sıfır olamaz');
    const n = Math.ceil((y - x) / s); if (n <= 0) return mathErr(`randrange: aralık boş (${x} … ${y}, adım ${s}); ör. randrange(1, 11) 1–10 verir`);
    return x + s * Math.floor(rnd() * n); } },
  choice: { a: [1, 255], fn: a => {
    const xs = a.length === 1 ? (Array.isArray(a[0]) ? a[0] : typeof a[0] === 'string' ? [...a[0]] : [a[0]]) : a;
    if (!xs.length) return mathErr('choice: seçilecek değer yok');
    return chkArg(xs[Math.floor(rnd() * xs.length)]); } },
  // metin (işlev biçimi): capitalize = yalnız ilk harf büyük (Python) · swapcase · left / right / mid (Excel gibi) · replace · contains · zfill
  capitalize: { a: [1, 1], fn: a => capTR(text(a[0])) },
  swapcase: { a: [1, 1], fn: a => swapTR(text(a[0])) },
  lstrip: { a: [1, 1], fn: a => text(a[0]).replace(/^\s+/, '') },
  rstrip: { a: [1, 1], fn: a => text(a[0]).replace(/\s+$/, '') },
  left: { a: [1, 2], fn: a => { const n = a.length > 1 ? Math.trunc(num(a[1])) : 1; if (n < 0) return mathErr('left: harf sayısı eksi olamaz'); return [...text(a[0])].slice(0, n).join(''); } },
  right: { a: [1, 2], fn: a => { const n = a.length > 1 ? Math.trunc(num(a[1])) : 1; if (n < 0) return mathErr('right: harf sayısı eksi olamaz'); const s = [...text(a[0])]; return n ? s.slice(-n).join('') : ''; } },
  mid: { a: [3, 3], fn: a => { const p = Math.trunc(num(a[1])), n = Math.trunc(num(a[2])); if (p < 1 || n < 0) return mathErr('mid: başlangıç 1 ya da büyük, harf sayısı eksi olmamalı (mid(Ad, 2, 3))'); return [...text(a[0])].slice(p - 1, p - 1 + n).join(''); } },
  replace: { a: [3, 3], fn: a => text(a[0]).split(text(a[1])).join(text(a[2])) },
  contains: { a: [2, 2], fn: a => fold(text(a[0])).includes(fold(text(a[1]))) },
  startswith: { a: [2, 2], fn: a => lcTR(text(a[0])).startsWith(lcTR(text(a[1]))) },
  endswith: { a: [2, 2], fn: a => lcTR(text(a[0])).endsWith(lcTR(text(a[1]))) },
  zfill: { a: [2, 2], fn: a => zfillS(text(a[0]), num(a[1])) },
  isnumber: { a: [1, 1], fn: a => typeof a[0] === 'number' },
  isblank: { a: [1, 1], fn: a => a[0] == null || a[0] === '' },
  // tek / çift: yalnız tam sayı (eksi de: -3 tek); ondalık (2.5), metin, boş hücre ne tek ne çift (if odd · tek ise · % 2 == 1)
  isodd: { a: [1, 1], fn: a => typeof a[0] === 'number' && Number.isInteger(a[0]) && Math.abs(a[0] % 2) === 1 },
  iseven: { a: [1, 1], fn: a => typeof a[0] === 'number' && Number.isInteger(a[0]) && a[0] % 2 === 0 },
  // tarih / saat: weekday (Pazartesi = 0, Python) · isoweekday (Pazartesi = 1) · weeknum (ISO hafta) · now() · hour / minute / second · days(bitiş, başlangıç) · edate / eomonth
  weekday: { a: [1, 1], fn: a => (Math.floor(dateNum(a[0])) + 5) % 7 },
  isoweekday: { a: [1, 1], fn: a => (Math.floor(dateNum(a[0])) + 5) % 7 + 1 },
  weeknum: { a: [1, 1], fn: a => isoWeek(Math.floor(dateNum(a[0]))) },
  now: { a: [0, 0], fn: () => X.nowSerial() },
  hour: { a: [1, 1], fn: a => hmsOf(a[0]).h },
  minute: { a: [1, 1], fn: a => hmsOf(a[0]).m },
  second: { a: [1, 1], fn: a => hmsOf(a[0]).s },
  days: { a: [2, 2], fn: a => Math.floor(dateNum(a[0])) - Math.floor(dateNum(a[1])) },
  edate: { a: [2, 2], fn: a => { const d = ymdOf(a[0]), n = Math.trunc(num(a[1])); const m0 = d.m - 1 + n, y = d.y + Math.floor(m0 / 12), m = ((m0 % 12) + 12) % 12 + 1; const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return X.ymdToSerial(y, m, Math.min(d.d, last)); } },
  eomonth: { a: [2, 2], fn: a => { const d = ymdOf(a[0]), n = Math.trunc(num(a[1])); const m0 = d.m - 1 + n, y = d.y + Math.floor(m0 / 12), m = ((m0 % 12) + 12) % 12 + 1; return X.ymdToSerial(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate()); } }
};
BUILTINS.average = BUILTINS.mean = BUILTINS.ortalama = BUILTINS.avg;
BUILTINS.rand = BUILTINS.random; BUILTINS.randbetween = BUILTINS.randint; BUILTINS.proper = BUILTINS.title;
// hata iletisi ve sözlük için işlev adları (gruplu)
const FN_NAMES = 'sayı: round abs min max sum avg (average) count median product int float str len · metin: upper lower title (proper) capitalize swapcase strip lstrip rstrip replace left right mid contains startswith endswith zfill isnumber isblank · tek / çift: isodd iseven · tarih: year month day today date datestr weekday isoweekday weeknum now hour minute second days edate eomonth · rastgele: random randint uniform randrange choice (rand randbetween) · matematik: sqrt pow floor ceil trunc fabs exp log log10 log2 sin cos tan asin acos atan atan2 degrees radians hypot factorial gcd lcm isqrt cbrt sinh cosh tanh asinh acosh atanh exp2 expm1 log1p fmod copysign sign comb perm prod fsum dist pi() e() tau()';
// rastgele kaynağı: testte tohumlu üreteçle değiştirilebilir (XCMD.setRandom(fn) · setRandom(null) = Math.random)
let RND = Math.random;
function rnd() { const v = RND(); return v >= 1 ? 0.9999999999 : v < 0 ? 0 : v; }
function setRandom(fn) { RND = typeof fn === 'function' ? fn : Math.random; }
// oynak işlevler (her hesapta değişir): değer olarak yazılır; Excel formülüne yalnız link / live ile çevrilir
const VOLATILE = new Set(['random', 'rand', 'randint', 'randbetween', 'uniform', 'randrange', 'choice', 'now']);
// sonucun türü (sayı biçimi için): year(Tarih) düz sayıdır (Tarih'in biçimi alınmaz) · date / today / edate tarih · now tarih + saat; bilinmiyorsa null
const RES_NUM = new Set(['year', 'month', 'day', 'weekday', 'isoweekday', 'weeknum', 'hour', 'minute', 'second', 'days', 'len', 'count', 'find', 'random', 'rand', 'randint', 'randbetween', 'uniform', 'randrange', 'int', 'factorial', 'comb', 'perm', 'gcd', 'lcm', 'isqrt', 'sign']);
const RES_DATE = new Set(['date', 'today', 'edate', 'eomonth']);
function resKind(n) { if (!n) return null; const f = n.k === 'call' || n.k === 'meth' ? fold(n.name) : null; if (!f) return null; if (n.k === 'meth') return f === 'find' || f === 'count' ? 'num' : null; return RES_NUM.has(f) ? 'num' : RES_DATE.has(f) ? 'date' : f === 'now' ? 'datetime' : null; }
// ifadede rastgele / now çağrısı var mı (sütunsuz «list randint(1, 6) to K» de komuttur)
function volCall(n) { if (!n || typeof n !== 'object') return false; if (n.k === 'call' && VOLATILE.has(fold(n.name))) return true; for (const k of ['a', 'b', 'c', 'obj']) if (volCall(n[k])) return true; for (const k of ['items', 'args']) if (Array.isArray(n[k]) && n[k].some(volCall)) return true; return false; }
function capTR(s) { const t = lcTR(s); const ch = [...t]; return ch.length ? ch[0].toLocaleUpperCase('tr-TR') + ch.slice(1).join('') : t; }
function swapTR(s) { return [...s].map(ch => { const u = ch.toLocaleUpperCase('tr-TR'), l = ch.toLocaleLowerCase('tr-TR'); return ch === u && ch !== l ? l : u; }).join(''); }
function zfillS(s, w) { w = Math.trunc(w); const sg = /^[+-]/.test(s) ? s[0] : '', b = sg ? s.slice(1) : s; return b.length + sg.length >= w ? s : sg + '0'.repeat(w - b.length - sg.length) + b; }
function dateNum(v) { if (typeof v === 'string') { const d = X.parseDateLoose(v); if (d) return d.v; } return num(v); }
function hmsOf(v) { const x = dateNum(v); let t = Math.round((x - Math.floor(x)) * 86400); if (t >= 86400) t = 0; return { h: Math.floor(t / 3600), m: Math.floor(t / 60) % 60, s: t % 60 }; }
function isoWeek(serial) { const dt = X.serialToDate(serial), d = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate())); const wd = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - wd + 3); const y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4)); return 1 + Math.round(((d - y0) / 86400000 - 3 + ((y0.getUTCDay() + 6) % 7)) / 7); }
// def içinde sütun özeti: tek bağımsız değişkenli özet işlevi + değişken düz sütun (ya da yalnız sütunlardan ifade) → bütün sütunun özeti
// (def Ortalama(Tutar): return avg(Tutar) → sütunun ortalaması; sum(Adet, Fiyat) · max(Adet, 0) gibi çok değişkenli çağrılar satır bazlı kalır)
const AGG1 = { avg: 'avg', average: 'avg', mean: 'avg', ortalama: 'avg', sum: 'sum', fsum: 'sum', min: 'min', max: 'max', count: 'count', product: 'product', prod: 'product', median: 'median' };
const AGG1_FX = { avg: 'AVERAGE', sum: 'SUM', min: 'MIN', max: 'MAX', count: 'COUNTA', product: 'PRODUCT', median: 'MEDIAN' };
function mathErr(msg) { throw new RtErr('#NUM!', msg); }
function mathNum(v, what) { return typeof v === 'number' && isFinite(v) ? v : mathErr(what + ': sonuç sayı değil'); }
const METHODS = {
  upper: { a: 0, fn: s => text(s).toLocaleUpperCase('tr-TR') },
  lower: { a: 0, fn: s => lcTR(text(s)) },
  strip: { a: 0, fn: s => text(s).trim() },
  lstrip: { a: 0, fn: s => text(s).replace(/^\s+/, '') },
  rstrip: { a: 0, fn: s => text(s).replace(/\s+$/, '') },
  title: { a: 0, fn: s => lcTR(text(s)).replace(/(^|[^\p{L}])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase('tr-TR')) },
  startswith: { a: 1, fn: (s, p) => lcTR(text(s)).startsWith(lcTR(text(p))) },
  endswith: { a: 1, fn: (s, p) => lcTR(text(s)).endsWith(lcTR(text(p))) },
  replace: { a: 2, fn: (s, x, y) => text(s).split(text(x)).join(text(y)) },
  capitalize: { a: 0, fn: s => capTR(text(s)) },
  swapcase: { a: 0, fn: s => swapTR(text(s)) },
  // .find("x"): Python gibi 0'dan sayılan konum, yoksa -1 · .count("x"): kaç kez geçiyor · .zfill(5): başa sıfır
  find: { a: 1, fn: (s, p) => text(s).indexOf(text(p)) },
  count: { a: 1, fn: (s, p) => { const t = text(s), q = text(p); if (!q) return [...t].length + 1; let n = 0, i = 0; while ((i = t.indexOf(q, i)) >= 0) { n++; i += q.length; } return n; } },
  zfill: { a: 1, fn: (s, w) => zfillS(text(s), num(w)) },
  isdigit: { a: 0, fn: s => /^\d+$/.test(text(s)) },
  isnumeric: { a: 0, fn: s => /^\p{N}+$/u.test(text(s)) },
  isalpha: { a: 0, fn: s => /^\p{L}+$/u.test(text(s)) },
  isalnum: { a: 0, fn: s => /^[\p{L}\p{N}]+$/u.test(text(s)) },
  isupper: { a: 0, fn: s => { const t = text(s); return /\p{L}/u.test(t) && t === t.toLocaleUpperCase('tr-TR'); } },
  islower: { a: 0, fn: s => { const t = text(s); return /\p{L}/u.test(t) && t === lcTR(t); } }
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
// koşullu özet (SUMIFS(F2:F15,…) · COUNTIFS(F2:F15,"<>",…)) ve açık hücre listesi (SUM(F3,F5:F7)) de özet satırıdır
const IFSRE = /^(SUMIFS|AVERAGEIFS|MINIFS|MAXIFS|COUNTIFS)\(\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+),/;
const LISTRE = /^(SUM|AVERAGE|COUNTA|COUNT|MIN|MAX)\(((?:\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?,)+\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)\)$/;
// özet formülünün türü: SUM (yenilenir) · SUMIFS (yenilenir, koşul korunur) · SUM* (açık liste, yenilenmez); özet değilse null
function sumKind(f, c, r) {
  let m = SUMRE.exec(f); if (m) return m[2] === m[4] && X.colIndex(m[2]) === c && +m[5] <= r ? m[1] : null;
  m = IFSRE.exec(f); if (m) return m[2] === m[4] && X.colIndex(m[2]) === c && +m[5] <= r ? m[1] : null;
  m = LISTRE.exec(f); if (m) { const L = X.colName(c); return m[2].split(',').every(p => { const q = /^\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(p); return q && q[1] === L && (!q[3] || q[3] === L) && +(q[4] || q[2]) <= r; }) ? m[1] + '*' : null; }
  return null;
}
// İlk dolu satır başlıktır (dolu hücrelerinin hepsi metinse); veri, başlığın altından ilk tamamen boş satıra kadar sürer.
// Sütunlarının üstünü toplayan formül (SUM(D2:D15) vb.) içeren satırlar özet satırıdır, veri sayılmaz.
// adlı tablo (make table X): adımın kaynağı `from table X` iken table(wb, si) o tablonun alanını verir
let TBL_OV = null;
const tblSpan = (sh, t) => XM.tblSpan(sh, t);   // adlı tablonun alanı (model.js): ad hücresi .. son veri satırı (sabit tabloda başlık + h)
function table(wb, si, nt) {
  const sh = wb.sheets[si];
  const T = { si, hr: -1, c0: 0, c1: -1, cols: [], start: 0, last: -1, dataLast: -1, rows: [], rowSet: new Set(), summary: new Map(), byKey: new Map(), types: new Map() };
  if (!sh) return T;
  if (!nt && TBL_OV && TBL_OV.si === si && TBL_OV.sheet === sh) nt = TBL_OV.t;
  // taşan dizi sonuçları (FİLTRE / canlı liste) da tablonun hücresidir
  const SP = sh._spill && sh._spillVer === wb.ver && sh._spill.size ? sh._spill : null;
  const spF = k => { const x = SP.get(k); return !!x && x.v != null && x.v !== ''; };
  // ana tablo aranırken adlı tabloların hücreleri sayılmaz (aynı sayfada ayrı tablo)
  const NS = !nt && sh.tables && sh.tables.length ? sh.tables.map(t => tblSpan(sh, t)) : null;
  const inN = NS ? (k => { const r = kr(k), c = kc(k); return NS.some(g => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2); }) : null;
  const isF0 = SP ? (k => filled(sh.cells.get(k)) || spF(k)) : (k => filled(sh.cells.get(k)));
  const isF = inN ? (k => !inN(k) && isF0(k)) : isF0;
  if (nt) {   // adlı tablo: başlık nt.r, sütunlar nt.c .. nt.c + nt.w - 1
    T.named = nt.name; T.hr = nt.r; T.c0 = nt.c; T.c1 = nt.c + nt.w - 1; T.start = nt.r + 1;
    for (let c = T.c0; c <= T.c1; c++) {
      const h = wb.value(si, nt.r, c), header = h == null || X.isErr(h) ? '' : String(h).trim();
      T.cols.push({ index: c, letter: X.colName(c), header });
      if (header && !T.byKey.has(norm(header))) T.byKey.set(norm(header), c);
    }
    let r = T.start; const has = rr => { for (let c = T.c0; c <= T.c1; c++) if (isF0(key(rr, c))) return true; return false; };
    if (nt.h > 0) {   // sabit boyutlu tablo (make table X 3x4): satırlar = tablonun içindeki DOLU satırlar (boş satırlar listeye / toplama girmez)
      T.fixed = true; T.end = nt.r + nt.h;
      for (; r <= T.end; r++) if (has(r)) { T.rows.push(r); T.rowSet.add(r); }
      T.last = T.rows.length ? T.rows[T.rows.length - 1] : T.hr;
    } else { while (has(r)) { T.rows.push(r); T.rowSet.add(r); r++; } T.last = r - 1; }
    T.dataLast = T.rows.length ? T.rows[T.rows.length - 1] : T.hr;
    return T;
  }
  let r0 = Infinity;
  for (const [k, c] of sh.cells) if (filled(c) && !(inN && inN(k))) { const r = kr(k); if (r < r0) r0 = r; }
  if (r0 === Infinity) return NS && sh.tables.length === 1 ? table(wb, si, sh.tables[0]) : T;   // sayfada yalnız bir adlı tablo varsa o
  const d = wb.dims(si);
  const rowCells = r => { const out = []; for (let c = 0; c < d.cols; c++) if (isF(key(r, c))) out.push(c); return out; };
  const allText = (r, cs) => cs.every(c => { const v = wb.value(si, r, c); return typeof v === 'string' && v.trim() !== ''; });
  let hr = r0, hc = rowCells(r0);
  if (hc.length === 1) { // başlık üstünde tek hücrelik tablo adı olabilir
    for (let r = r0 + 1; r <= r0 + 3; r++) { const cs = rowCells(r); if (!cs.length) continue; if (cs.length >= 2 && allText(r, cs)) { hr = r; hc = cs; } break; }
  }
  // sütunlar: ilk dolu hücreden başlayıp boş (başlıksız ve altı boş) sütuna kadar bitişik alan
  const colHas = c => { if (isF(key(hr, c))) return true; for (let r = hr + 1; r <= hr + 20; r++) if (isF(key(r, c))) return true; return false; };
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
    if (cell.f != null && cell.f.length < 4000 && /^[A-Z]/.test(cell.f)) { const fn = sumKind(cell.f, cc, r); if (fn) sumCand.push({ r, c: cc, fn }); }
  }
  if (SP) for (const k of SP.keys()) { const cc = kc(k); if (cc >= c0 && cc <= c1 && spF(k)) rowFilled.add(kr(k)); }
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
// `F2` · `F2:F5` · `B2:D4` · `B:D` (sütun aralığı) → {r1,c1,r2,c2} (r1 null = sütunun veri satırları)
function cellRefOf(v) {
  const t = String(v == null ? '' : v).replace(/\s+/g, '').replace(/\$/g, '');
  let m = /^([A-Z]{1,3})([1-9]\d{0,6})(?::([A-Z]{1,3})([1-9]\d{0,6}))?$/.exec(t);
  if (m) {
    const a = { r: +m[2] - 1, c: X.colIndex(m[1]) }, b = m[3] ? { r: +m[4] - 1, c: X.colIndex(m[3]) } : a;
    if (a.c >= KC || b.c >= KC || a.r >= X.MAXR || b.r >= X.MAXR) return null;   // XFE1 · A1048577: sayfanın dışında
    return { r1: Math.min(a.r, b.r), r2: Math.max(a.r, b.r), c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c) };
  }
  m = /^([A-Z]{1,3}):([A-Z]{1,3})$/.exec(t);
  if (m) { const a = X.colIndex(m[1]), b = X.colIndex(m[2]); if (a >= KC || b >= KC) return null; return { r1: null, r2: null, c1: Math.min(a, b), c2: Math.max(a, b) }; }
  return null;
}
// hücre adresine benzeyen ama sayfanın dışında kalan yazım (XFE1 · A1048577 · A1:XFZ3)
const RE_ADDRISH = /^\$?[A-Z]{1,3}\$?\d{1,8}(?::\$?[A-Z]{1,3}\$?\d{1,8})?$/;
const badAddr = v => RE_ADDRISH.test(String(v || '').replace(/\s+/g, '')) && !cellRefOf(v) && !/^[A-Z]{1,3}0+$/.test(String(v));
// hücre adreslerini kısa yazıya çevirir: [[r,c],…] → "K1:K3, M2" (sütun sütun, ardışık satırlar aralık)
function cellsText(cells, sheetPre) {
  const byC = new Map(); for (const [r, c] of cells) { if (!byC.has(c)) byC.set(c, new Set()); byC.get(c).add(r); }
  const out = [];
  for (const c of [...byC.keys()].sort((a, b) => a - b)) {
    const rs = [...byC.get(c)].sort((a, b) => a - b);
    for (let i = 0; i < rs.length;) { let j = i; while (j + 1 < rs.length && rs[j + 1] === rs[j] + 1) j++; out.push((sheetPre || '') + (j > i ? X.addr(rs[i], c) + ':' + X.addr(rs[j], c) : X.addr(rs[i], c))); i = j + 1; }
  }
  // aynı satırları kapsayan bitişik sütun parçaları tek dikdörtgene: K1:K3, L1:L3 → K1:L3
  const rect = []; const re = /^(.*?)([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/;
  for (const p of out) {
    const m = re.exec(p), prev = rect[rect.length - 1];
    const g = { pre: m[1], c1: X.colIndex(m[2]), r1: +m[3], c2: X.colIndex(m[4] || m[2]), r2: +(m[5] || m[3]) };
    if (prev && prev.pre === g.pre && prev.r1 === g.r1 && prev.r2 === g.r2 && prev.c2 + 1 === g.c1) prev.c2 = g.c2; else rect.push(g);
  }
  return rect.map(g => g.pre + (g.r1 === g.r2 && g.c1 === g.c2 ? X.addr(g.r1 - 1, g.c1) : X.addr(g.r1 - 1, g.c1) + ':' + X.addr(g.r2 - 1, g.c2))).join(', ');
}
function resolveIn(wb, T, name) {
  if (name == null) return -1; name = String(name).trim(); if (!name) return -1;
  const k = norm(name); if (T.byKey.has(k)) return T.byKey.get(k);
  if (isLetterRef(name, wb, T)) return X.colIndex(name);
  return -1;
}
const headerNames = T => T.cols.map(c => c.header).filter(Boolean);
function colLabel(T, c) { const x = T.cols.find(o => o.index === c); return x && x.header ? x.header : T.extra && T.extra.has(c) ? T.extra.get(c) : X.colName(c); }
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
  // dep: sonuç satıra bağlı mı (özet dışında sütun / parametre okunuyor mu), içinde sütun özeti var mı; ldep: satıra bağlı yerel değişkenler
  const sc = { locals, cols: comp.cols, where: `\`${d.name}\``, pidx: new Map(d.params.map((p, i) => [norm(p), i])), pcol: comp.paramCols, dep: { row: false, agg: false }, ldep: new Set() };
  let body;
  try { body = compileBlock(env, d.body, sc); }
  catch (e) { env.cache.delete(k); throw e; }
  comp.rowDep = sc.dep.row; comp.hasAgg = sc.dep.agg; comp.aggOnly = sc.dep.agg && !sc.dep.row;
  const pk = d.params.map(norm), wb = env.wb, si = env.si;
  comp.run = (args, r, depth) => {
    if (depth > 60) throw new RtErr('#DÖNGÜ!', `\`${d.name}\` kendini durmadan çağırıyor (sonsuz özyineleme)`);
    if (++env.ops > OPS_LIMIT) throw new RtErr('#DÖNGÜ!', 'İşlem sınırı aşıldı (döngü olabilir)');
    const fr = { v: Object.create(null), r, depth, ret: null, ex: args ? args.length : 0 };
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
      case 'assign': {
        let f; const k = s.key, d0 = sc.dep;
        if (d0) { const dd = { row: false, agg: false }; sc.dep = dd; try { f = compileExpr(env, s.e, sc); } finally { sc.dep = d0; } if (dd.row) sc.ldep.add(k); if (dd.agg) d0.agg = true; }
        else f = compileExpr(env, s.e, sc);
        return fr => { fr.v[k] = f(fr); return false; };
      }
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
      if (sc.locals && sc.locals.has(k)) {
        if (sc.dep && ((sc.pidx && sc.pidx.has(k)) || (sc.ldep && sc.ldep.has(k)))) sc.dep.row = true;
        return fr => { const v = fr.v[k]; if (v === undefined) throw new RtErr('#NAME?', `\`${n.v}\` henüz bir değer almadı`); return v; };
      }
      // yazılan hücrenin kendi değeri / aynı adımda yazılan başlık (renk koşulu: color red when value > 100 · when KDVli > 100)
      if (!sc.locals && n.col == null && env.virt && env.virt.has(k)) { const g = env.virt.get(k); return fr => g(fr); }
      if (sc.dep) sc.dep.row = true;   // def içinde sütun okuması: sonuç satıra bağlı
      let c = n.col != null ? n.col : resolveIn(wb, env.T, n.v);
      if (c < 0 && env.alias && !sc.locals && env.alias.has(k)) c = env.alias.get(k);   // value / değer: kaynak sütun
      if (c < 0 && !sc.locals) { const a = absAddr(n.v); if (a) { sc.abs = true; return () => readCell(wb, si, a.r, a.c); } }   // K1: sabit hücre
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
        if (sc.dep) { if (callee.rowDep !== false) sc.dep.row = true; if (callee.hasAgg) sc.dep.agg = true; }
        return fr => callee.run(as.length ? as.map(f => f(fr)) : null, fr.r, (fr.depth || 0) + 1);
      }
      const ak = sc.locals && n.args.length === 1 && n.args[0].k !== 'list' ? AGG1[fold(n.name)] : null;
      const agc = ak ? aggArgCols(env, n.args[0], sc) : null;
      if (agc) {
        // sütun özeti (def içinde): değişken bütün satırlar boyunca hesaplanır (adımın süzdüğü satırlar: env.aggRows), sonuç bir kez hesaplanır
        const bf = BUILTINS[fold(n.name)].fn, d0 = sc.dep;
        let rowF; sc.dep = d0 ? { row: false, agg: false } : null; try { rowF = C(n.args[0]); } finally { sc.dep = d0; }
        if (d0) d0.agg = true;
        const colF = compileExpr(env, n.args[0], { locals: null, cols: sc.cols, where: sc.where });
        const label = `${n.name}(${agc.label})`;
        return fr => {
          // parametreye değer açıkça verildiyse (Fn(Adet * 2)) sütun yok: satır bazlı
          if (fr && fr.ex && agc.params.some(i => i < fr.ex)) return bf([chkArg(rowF(fr))]);
          const rows = env.aggRows || env.T.rows;
          const cache = env.aggCache || (env.aggCache = new Map());
          let e = cache.get(n);
          if (!e || e.rows !== rows) {
            const ops0 = env.ops; e = { rows };
            try {
              const vals = []; for (const r of rows) { env.ops = 0; const v = colF({ r, depth: (fr && fr.depth || 0) + 1 }); if (v instanceof RtErr) throw v; vals.push(v); }
              e.v = bf([vals]);
              if (ak !== 'count' && !numsOf([vals]).length) (env.aggNotes || (env.aggNotes = new Set())).add(`${label}: ${rows.length ? 'sütunda sayı yok' : 'satır yok'}, sonuç 0`);
            } catch (er) { if (er instanceof RtErr) e.err = er; else throw er; }
            env.ops = ops0; cache.set(n, e);
          }
          if (e.err) throw e.err;
          return e.v;
        };
      }
      const b = BUILTINS[fold(n.name)];
      if (!b) {
        const fx = env.D.failed && env.D.failed[norm(n.name)];
        if (fx) fail(`\`${n.name}\` fonksiyonunda hata var (satır ${fx.line}): ${fx.msg}`);
        const ex = X.lookupFn(n.name) ? ` (Excel fonksiyonu; burada şunlar kullanılabilir: ${FN_NAMES})` : '';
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
// aggArgCols'un formül çevirisindeki karşılığı (sc.vars: parametre / yerel kalıpları, sc.locals: atanan yereller)
function aggArgColsT(env, ast, sc) {
  let ok = true, cols = 0;
  const walk = n => {
    if (!ok || !n || typeof n !== 'object') return;
    if (n.k === 'name') {
      const k = norm(n.v);
      if (sc.locals && sc.locals.has(k)) ok = false;
      else if (sc.vars && sc.vars.has(k)) { const t = sc.vars.get(k); if (t.p.length === 1 && typeof t.p[0] === 'object' && !t.p[0].abs) cols++; else ok = false; }
      else if (n.col != null || resolveIn(env.wb, env.T, n.v) >= 0) cols++;
      else ok = false;
      return;
    }
    for (const q of ['a', 'b', 'c', 'obj']) if (n[q]) walk(n[q]);
    for (const q of ['items', 'args']) if (Array.isArray(n[q])) n[q].forEach(walk);
  };
  walk(ast);
  return ok && cols > 0;
}
// özet işlevinin değişkeni yalnız sütunlardan mı (sütun adı / harfi ya da sütundan dolan parametre; yerel değişken yok)? → { params, label } | null
function aggArgCols(env, ast, sc) {
  const params = []; let ok = true, cols = 0;
  const walk = n => {
    if (!ok || !n || typeof n !== 'object') return;
    if (n.k === 'name') {
      const k = norm(n.v);
      if (sc.pidx && sc.pidx.has(k)) { const i = sc.pidx.get(k); if (sc.pcol[i] == null || (sc.ldep && sc.ldep.has(k))) { ok = false; return; } params.push(i); cols++; }
      else if (sc.locals && sc.locals.has(k)) ok = false;
      else if (n.col != null || resolveIn(env.wb, env.T, n.v) >= 0) cols++;
      else ok = false;
      return;
    }
    for (const q of ['a', 'b', 'c', 'obj']) if (n[q]) walk(n[q]);
    for (const q of ['items', 'args']) if (Array.isArray(n[q])) n[q].forEach(walk);
  };
  walk(ast);
  if (!ok || !cols) return null;
  return { params, label: ast.k === 'name' ? ast.v : '…' };
}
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
    case 'name': { const k = norm(n.v); if (sc.vars.has(k)) return sc.vars.get(k); if (sc.locals && sc.locals.has(k)) U(); let c = n.col != null ? n.col : resolveIn(env.wb, env.T, n.v); if (c < 0 && sc.row && env.alias && env.alias.has(k)) c = env.alias.get(k);
      if (c < 0 && sc.row) { const a = absAddr(n.v); if (a) return TT([{ c: a.c, r: a.r, abs: true }], 'any', true); }
      if (c < 0) U(); return refT(env, c); }
    case 'neg': return TT(['-', ...par(tr(n.a))], 'num', false);
    case 'not': return TR_ARR ? fnT('IF', [tr(n.a), litT('FALSE', 'bool'), litT('TRUE', 'bool')], 'bool') : fnT('NOT', [tr(n.a)], 'bool');
    case 'and': case 'or': { const items = []; const flat = x => { if (x.k === n.k) { flat(x.a); flat(x.b); } else items.push(tr(x)); }; flat(n); return TR_ARR ? boolJoin(n.k, items) : fnT(n.k.toUpperCase(), items, 'bool'); }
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
    case 'cmp': { const ps = []; for (let i = 0; i < n.ops.length; i++) ps.push(cmpPairT(env, n.ops[i], n.items[i], n.items[i + 1], sc)); return ps.length === 1 ? ps[0] : TR_ARR ? boolJoin('and', ps) : fnT('AND', ps, 'bool'); }
    case 'call': {
      const d = findDef(env.D, n.name);
      if (d) {
        const k = norm(d.name); if (sc.stack.has(k)) U();
        const callee = compileDef(env, d);
        if (n.args.length > d.params.length) U();
        const pt = d.params.map((p, i) => i < n.args.length ? tr(n.args[i]) : (callee.paramCols[i] != null ? refT(env, callee.paramCols[i]) : U()));
        if (!n.args.length) return trBody(env, d, pt, new Set([...sc.stack, k]));
        env.trNoAgg = (env.trNoAgg || 0) + 1;   // değer verilen parametre sütun değil: içerdeki özet satır bazlı
        try { return trBody(env, d, pt, new Set([...sc.stack, k])); } finally { env.trNoAgg--; }
      }
      const b = fold(n.name), A = n.args;
      const ak = sc.locals && A.length === 1 && A[0].k !== 'list' ? AGG1[b] : null;
      if (ak && !env.trNoAgg && aggArgColsT(env, A[0], sc)) {
        // sütun özeti: =AVERAGE($F$2:$F$4) (adımın satırları bitişikse; değilse çevrilmez → değer yazılır)
        if (TR_ARR) U();
        const rows = env.aggRows || env.T.rows; if (!rows.length || rows[rows.length - 1] - rows[0] + 1 !== rows.length) U();
        const r1 = rows[0], r2 = rows[rows.length - 1], a = tr(A[0]);
        const toRng = t => TT(t.p.map(q => typeof q === 'string' ? q : q.abs ? q : { c: q.c, r: r1, r2, abs: true }), t.ty, t.atom);
        if (a.p.length === 1 && typeof a.p[0] === 'object' && !a.p[0].abs) return fnT(AGG1_FX[ak], [toRng(a)], 'num');
        if (ak === 'sum') return fnT('SUMPRODUCT', [toRng(a)], 'num');
        U();
      }
      const listArgs = () => A.length === 1 && A[0].k === 'list' ? A[0].items : A;
      if (VOLATILE.has(b) && !TR_VOL) U();   // rastgele / now: sabit değer yazılır (formül her hesapta değişirdi)
      switch (b) {
        case 'random': case 'rand': return litT('RAND()', 'num');
        case 'randint': case 'randbetween': { const iA = (x, f) => x.k === 'num' && Number.isInteger(x.v) ? tr(x) : f === 'C' ? fnT('CEILING', [tr(x), litT('1', 'num')], 'num') : fnT('INT', [tr(x)], 'num'); return fnT('RANDBETWEEN', [iA(A[0], 'C'), iA(A[1], 'I')], 'num'); }
        case 'uniform': { const x = tr(A[0]), y = tr(A[1]); return TT([...par(x), '+RAND()*(', ...par(y), '-', ...par(x), ')'], 'num', false); }
        case 'randrange': { const x = A.length > 1 ? tr(A[0]) : litT('0', 'num'), y = tr(A[A.length > 1 ? 1 : 0]), s = A.length > 2 ? tr(A[2]) : litT('1', 'num');
          return TT([...par(x), '+', ...par(s), '*', ...fnT('INT', [TT(['RAND()*', ...fnT('CEILING', [TT(['(', ...par(y), '-', ...par(x), ')/', ...par(s)], 'num', false), litT('1', 'num')]).p], 'num', false)]).p], 'num', false); }
        case 'choice': { const as = listArgs(); if (as.length < 2) U(); return fnT('CHOOSE', [litT(`RANDBETWEEN(1,${as.length})`, 'num'), ...as.map(tr)], 'any'); }
        case 'now': return litT('NOW()', 'date');
        case 'capitalize': { const x = tr(A[0]); return TT([...fnT('UPPER', [fnT('LEFT', [x, litT('1', 'num')])]).p, '&', ...fnT('LOWER', [fnT('MID', [x, litT('2', 'num'), fnT('LEN', [x])])]).p], 'text', false); }
        case 'proper': return fnT('PROPER', [tr(A[0])], 'text');
        case 'lstrip': case 'rstrip': case 'swapcase': case 'isblank': U(); break;
        case 'isnumber': return fnT('ISNUMBER', [tr(A[0])], 'bool');
        // tek / çift: metin / boş FALSE (MOD metinde hata verirdi), ondalıkta MOD 0 / 1 çıkmaz
        case 'isodd': case 'iseven': { const x = tr(A[0]); return fnT('IF', [fnT('ISNUMBER', [x], 'bool'), binT(fnT('MOD', [x, litT('2', 'num')], 'num'), '=', litT(b === 'isodd' ? '1' : '0', 'num'), 'bool'), litT('FALSE', 'bool')], 'bool'); }
        case 'left': case 'right': return fnT(b.toUpperCase(), A.map(tr), 'text');
        case 'mid': return fnT('MID', A.map(tr), 'text');
        case 'replace': return fnT('SUBSTITUTE', A.map(tr), 'text');
        case 'contains': return fnT('ISNUMBER', [fnT('SEARCH', [tr(A[1]), tr(A[0])])], 'bool');
        case 'startswith': { const o = tr(A[0]), p = tr(A[1]); return binT(fnT('LEFT', [o, fnT('LEN', [p])]), '=', p, 'bool'); }
        case 'endswith': { const o = tr(A[0]), p = tr(A[1]); return binT(fnT('RIGHT', [o, fnT('LEN', [p])]), '=', p, 'bool'); }
        case 'zfill': { const o = tr(A[0]), w = tr(A[1]); return TT([...fnT('REPT', [litT('"0"'), fnT('MAX', [litT('0', 'num'), TT([...par(w), '-', ...fnT('LEN', [o]).p], 'num', false)])]).p, '&', ...par(o)], 'text', false); }
        case 'weekday': return TT([...fnT('WEEKDAY', [tr(A[0]), litT('2', 'num')]).p, '-1'], 'num', false);
        case 'isoweekday': return fnT('WEEKDAY', [tr(A[0]), litT('2', 'num')], 'num');
        case 'weeknum': return fnT('ISOWEEKNUM', [tr(A[0])], 'num');
        case 'hour': case 'minute': case 'second': return fnT(b.toUpperCase(), [tr(A[0])], 'num');
        case 'days': { const da = dateLit(A[0]), db = dateLit(A[1]); return fnT('DAYS', [da ? dateT(da) : tr(A[0]), db ? dateT(db) : tr(A[1])], 'num'); }
        case 'edate': case 'eomonth': { const dl = dateLit(A[0]); return fnT(b.toUpperCase(), [dl ? dateT(dl) : tr(A[0]), tr(A[1])], 'date'); }
        case 'round': return fnT('ROUND', [tr(A[0]), A[1] ? tr(A[1]) : litT('0', 'num')], 'num');
        case 'abs': return fnT('ABS', [tr(A[0])], 'num');
        case 'min': case 'max': case 'sum': { const as = listArgs(); if (!as.length) U();
          if (TR_ARR) { if (b === 'sum' || as.length !== 2) U(); const x = tr(as[0]), y = tr(as[1]); return fnT('IF', [binT(x, b === 'min' ? '<=' : '>=', y, 'bool'), x, y], 'num'); }
          return fnT(b.toUpperCase(), as.map(tr), 'num'); }
        case 'len': if (A[0].k === 'list') return litT(String(A[0].items.length), 'num'); return fnT('LEN', [tr(A[0])], 'num');
        case 'str': { const a = tr(A[0]); return TT([...par(a), '&""'], 'text', false); }
        case 'int': return fnT('TRUNC', [tr(A[0])], 'num');
        case 'float': return fnT('VALUE', [tr(A[0])], 'num');
        case 'year': case 'month': case 'day': { const dl = dateLit(A[0]); return fnT(b.toUpperCase(), [dl ? dateT(dl) : tr(A[0])], 'num'); }
        case 'today': return litT('TODAY()', 'date');
        case 'date': return fnT('DATE', A.map(tr), 'date');
        case 'avg': { const as = listArgs(); if (!as.length || TR_ARR) U(); return fnT('IFERROR', [fnT('AVERAGE', as.map(tr), 'num'), litT('0', 'num')], 'num'); }
        case 'product': { const as = listArgs(); if (!as.length || TR_ARR) U(); return fnT('PRODUCT', as.map(tr), 'num'); }
        case 'upper': return fnT('UPPER', [tr(A[0])], 'text');
        case 'lower': return fnT('LOWER', [tr(A[0])], 'text');
        case 'title': return fnT('PROPER', [tr(A[0])], 'text');
        case 'strip': return fnT('TRIM', [tr(A[0])], 'text');
        case 'sqrt': case 'exp': case 'log10': case 'sin': case 'cos': case 'tan': case 'asin': case 'acos': case 'atan': case 'degrees': case 'radians': case 'trunc': case 'gcd': case 'lcm':
          if (!A.length) U(); return fnT(b.toUpperCase(), A.map(tr), 'num');
        case 'pow': return fnT('POWER', A.map(tr), 'num');
        case 'sinh': case 'cosh': case 'tanh': case 'asinh': case 'acosh': case 'atanh': case 'sign': return fnT(b.toUpperCase(), [tr(A[0])], 'num');
        case 'cbrt': { const x = tr(A[0]); return TT([...fnT('SIGN', [x]).p, '*', ...fnT('POWER', [fnT('ABS', [x], 'num'), litT('1/3', 'num')]).p], 'num', false); }
        case 'exp2': return fnT('POWER', [litT('2', 'num'), tr(A[0])], 'num');
        case 'expm1': return TT([...fnT('EXP', [tr(A[0])]).p, '-1'], 'num', false);
        case 'log1p': { const x = tr(A[0]); return fnT('LN', [TT(['1+', ...par(x)], 'num', false)], 'num'); }
        case 'fmod': { const x = tr(A[0]), y = tr(A[1]); return TT([...par(x), '-', ...par(y), '*', ...fnT('TRUNC', [TT([...par(x), '/', ...par(y)], 'num', false)]).p], 'num', false); }
        case 'copysign': return TT([...fnT('ABS', [tr(A[0])]).p, '*', ...fnT('IF', [TT([...par(tr(A[1])), '<0'], 'bool', false), litT('-1', 'num'), litT('1', 'num')]).p], 'num', false);
        // Python: k > n → 0 (Excel #SAYI! verir) → IF ile aynı sonuca getirilir
        case 'comb': case 'perm': { if (A.length < 2) return fnT('FACT', [tr(A[0])], 'num'); const n2 = tr(A[0]), k2 = tr(A[1]); return fnT('IF', [binT(k2, '>', n2, 'bool'), litT('0', 'num'), fnT(b === 'comb' ? 'COMBIN' : 'PERMUT', [n2, k2], 'num')], 'num'); }
        case 'prod': { const as = listArgs(); if (!as.length || TR_ARR) U(); return fnT('PRODUCT', as.map(tr), 'num'); }
        case 'fsum': { const as = listArgs(); if (!as.length || TR_ARR) U(); return fnT('SUM', as.map(tr), 'num'); }
        case 'floor': return fnT('INT', [tr(A[0])], 'num');
        case 'ceil': return fnT('CEILING', [tr(A[0]), litT('1', 'num')], 'num');
        case 'fabs': return fnT('ABS', [tr(A[0])], 'num');
        case 'log': return A.length > 1 ? fnT('LOG', A.map(tr), 'num') : fnT('LN', [tr(A[0])], 'num');
        case 'log2': return fnT('LOG', [tr(A[0]), litT('2', 'num')], 'num');
        case 'atan2': return fnT('ATAN2', [tr(A[1]), tr(A[0])], 'num');   // Excel sırası: x, y
        case 'hypot': if (!A.length) U(); return fnT('SQRT', [fnT('SUMSQ', A.map(tr), 'num')], 'num');
        case 'factorial': return fnT('FACT', [tr(A[0])], 'num');
        case 'isqrt': return fnT('INT', [fnT('SQRT', [tr(A[0])], 'num')], 'num');
        case 'pi': return litT('PI()', 'num');
        case 'e': return fnT('EXP', [litT('1', 'num')], 'num');
        case 'tau': return litT('2*PI()', 'num');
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
        case 'capitalize': return TT([...fnT('UPPER', [fnT('LEFT', [o, litT('1', 'num')])]).p, '&', ...fnT('LOWER', [fnT('MID', [o, litT('2', 'num'), fnT('LEN', [o])])]).p], 'text', false);
        case 'find': return TT([...fnT('IFERROR', [fnT('FIND', [A[0], o]), litT('0', 'num')]).p, '-1'], 'num', false);
        case 'count': return fnT('IF', [binT(fnT('LEN', [A[0]]), '=', litT('0', 'num'), 'bool'), TT([...fnT('LEN', [o]).p, '+1'], 'num', false), TT(['(', ...fnT('LEN', [o]).p, '-', ...fnT('LEN', [fnT('SUBSTITUTE', [o, A[0], litT('""')])]).p, ')/', ...fnT('LEN', [A[0]]).p], 'num', false)], 'num');
        case 'zfill': return TT([...fnT('REPT', [litT('"0"'), fnT('MAX', [litT('0', 'num'), TT([...par(A[0]), '-', ...fnT('LEN', [o]).p], 'num', false)])]).p, '&', ...par(o)], 'text', false);
      }
      return U();
    }
  }
  return U();
}
// dizi kipi (canlı liste formülü): AND / OR / NOT / MIN / MAX dizide tek sonuç verir; öğe öğe çarpım / toplam / EĞER kullanılır
let TR_ARR = false;
// oynak işlev (random · now) formüle yalnız link / live ile çevrilir (TR_VOL); öbür yerde değer yazılır
let TR_VOL = false;
function boolJoin(k, items) { const p = ['(']; items.forEach((it, i) => { if (i) p.push(k === 'and' ? '*' : '+'); p.push('(', ...it.p, ')'); }); p.push('>0)'); return TT(p, 'bool', true); }
const XOP = { '==': '=', '!=': '<>', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };
function cmpPairT(env, op, an, bn, sc) {
  const tr = x => trExpr(env, x, sc);
  if (op === 'in' || op === 'notin') {
    let e;
    if (bn.k === 'list') { const ors = bn.items.map(it => cmpPairT(env, '==', an, it, sc)); e = !ors.length ? litT('FALSE', 'bool') : ors.length === 1 ? ors[0] : TR_ARR ? boolJoin('or', ors) : fnT('OR', ors, 'bool'); }
    else e = fnT('ISNUMBER', [fnT('SEARCH', [tr(an), tr(bn)])], 'bool');
    return op === 'notin' ? (TR_ARR ? fnT('IF', [e, litT('FALSE', 'bool'), litT('TRUE', 'bool')], 'bool') : fnT('NOT', [e], 'bool')) : e;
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
    const ex = !!(argAsts && argAsts.length); if (ex) env.trNoAgg = (env.trNoAgg || 0) + 1;
    let t; try { t = trBody(env, d, pt, new Set([norm(d.name)])); } finally { if (ex) env.trNoAgg--; }
    if (render(t, 0).length > 8000) return null;
    return t;
  } catch (e) { if (e instanceof Untr) return null; throw e; }
}
// sabit hücre ($K$1) ya da sabit aralık ($F$2:$F$4: def içindeki sütun özeti)
function absTok(x, pre) { const L = X.colName(x.c); return pre + '$' + L + '$' + (x.r + 1) + (x.r2 != null ? ':$' + L + '$' + (x.r2 + 1) : ''); }
function render(t, r) { let s = ''; const rn = r + 1; for (const x of t.p) s += typeof x === 'string' ? x : x.abs ? absTok(x, '') : X.colName(x.c) + rn; return s; }

// ================= Komut satırı ayrıştırıcı =================
// Anahtar kelimeler (fold edilmiş biçim → asıl ad). Türkçe karşılıklar yalnız blok başında anahtar kelime sayılır.
const KW = {
  rows: 'rows', wot: 'wot', without: 'wot', haric: 'wot', only: 'only', sadece: 'only', yalniz: 'only',
  all: 'all', tumu: 'all', hepsi: 'all', if: 'if', eger: 'if', new: 'new', yeni: 'new', to: 'to',
  copy: 'copy', kopyala: 'copy', duplicate: 'duplicate', cogalt: 'duplicate', choose: 'choose', sec: 'choose', ara: 'choose',
  append: 'append', ekle: 'append', add: 'append', color: 'color', colour: 'color', renk: 'color', boya: 'color', make: 'color', paint: 'color', renklendir: 'color',
  del: 'del', delete: 'del', sil: 'del', clear: 'del', temizle: 'del', bosalt: 'del', move: 'move', tasi: 'move', list: 'list', listele: 'list', goster: 'list',
  sum: 'sum', topla: 'sum', avg: 'avg', average: 'avg', ortalama: 'avg', count: 'count', say: 'count', min: 'min', max: 'max',
  // boru hattı (kaynak → süzgeç → hedef)
  unique: 'unique', benzersiz: 'unique', tekil: 'unique', sort: 'sort', sirala: 'sort', top: 'top', bottom: 'bottom',
  // rastgele: random 3 B, A (rastgele 3 satır) · random B, A (rastgele sıra) · shuffle / karıştır (tablonun satırlarını yerinde karıştırır)
  random: 'random', rastgele: 'random', shuffle: 'shuffle', karistir: 'shuffle',
  link: 'link', bagla: 'link', apply: 'apply', with: 'apply', uygula: 'apply',
  // hücre dili: get F2 to K1 · al F2:F5 to K1 (değer al = list)
  get: 'list', al: 'list', getir: 'list'
};
const CANON = new Set(['rows', 'wot', 'only', 'all', 'if', 'new', 'to', 'copy', 'duplicate', 'choose', 'append', 'color', 'del', 'move', 'list', 'sum', 'avg', 'count', 'min', 'max', 'without', 'delete', 'colour', 'average', 'make', 'paint', 'clear',
  'unique', 'sort', 'top', 'bottom', 'link', 'apply', 'with', 'name', 'get', 'random', 'shuffle']);
// `then` / `sonra` = `->` (adım zinciri) · `it` = önceki adımın yazdığı / boyadığı hücreler
const THEN_RE = /^(then|sonra|ardından|ardindan)(?![\p{L}\p{N}_])/iu;
const IT_W = new Set(['it', 'them', 'bunu', 'onu', 'bunlari', 'onlari']);
const VERB_IT_RE = /^([\p{L}_]+)\s+(?:it|them|bunu|onu|bunlar[ıi]|onlar[ıi])(?![\p{L}\p{N}_])/iu;
const STEP_VERBS = new Set(['copy', 'append', 'color', 'del', 'move', 'list', 'sum', 'avg', 'count', 'min', 'max', 'link']);
const AND_IT_RE = /^(and|ve)\s+(?:[\p{L}_]+\s+)?(?:it|them|bunu|onu|bunlar[ıi]|onlar[ıi])(?![\p{L}\p{N}_])/iu;
// canlı kural: … color red when Fiyat > 3000 live → sheet.cf (veri değişince renk de değişir)
const LIVE_W = new Set(['live', 'canli']);
// `name` (başlık) yumuşak anahtar kelimedir: ardından ad gelirse başlık, gelmezse sütun adı (Name / Ad sütunları bozulmasın)
const NAMEW = new Set(['name', 'ad', 'adi', 'baslik', 'isim']);
const NAME_VERB1 = new Set(['list', 'copy', 'move', 'duplicate', 'sum', 'avg', 'count', 'min', 'max']);
// koşulda / ifadede kaynak sütunun değeri (tabloda bu başlıkta sütun varsa o kazanır)
const ALIASW = ['value', 'deger'];
// renk koşulu sözcükleri: `color red Pahalı when Fiyat > 3000` (her zaman renk koşulu; `if` yalnız adımda ikinci if ise)
const WHEN_W = new Set(['when', 'olunca']);
const TARGET_IN = new Set(['in', 'on', 'at', 'inside', 'within', 'icinde']);   // to D in Sayfa2 · to D on sheet Sayfa2
// iki parçalı hedefte (to Sayfa2 to Ürün) hangisinin sayfa olduğu yazımdan anlaşılmadıysa: var olan sayfa adı sayfadır
function fixTwoTarget(st, wb) {
  if (!st || !st.toTwo || st.toRef == null || !wb) return st;
  if (wb.sheetIndex(String(st.to).trim()) < 0 && wb.sheetIndex(String(st.toRef).trim()) >= 0) { const x = st.to; st.to = st.toRef; st.toRef = x; st.toQuoted = false; }
  st.toTwo = false; return st;
}
const TO_MODES = { column: 'col', col: 'col', sutun: 'col', kolon: 'col', sheet: 'sheet', sayfa: 'sheet', cell: 'cell', hucre: 'cell' };
const SORT_DIR = { asc: false, ascending: false, artan: false, desc: true, descending: true, azalan: true };
const CMP_OPS = ['>', '<', '>=', '<=', '==', '!=', '=', '<>'];
// yazım hatası önerisi: anahtar kelimeye 1 harf uzak (ya da iki harfi yer değişmiş) sözcük
const TYPO_KW = ['rows', 'only', 'copy', 'choose', 'append', 'color', 'delete', 'move', 'list', 'count', 'duplicate', 'unique', 'sort', 'bottom', 'link', 'apply', 'name', 'average', 'without', 'colour', 'random', 'shuffle'];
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
  brown: '#e6ccb2', kahverengi: '#e6ccb2', kahve: '#e6ccb2', cyan: '#c5f1f7', turkuaz: '#c5f1f7',
  none: null, yok: null, temizle: null, kaldir: null
};
const kwOf = t => t && t.t === 'id' && Object.prototype.hasOwnProperty.call(KW, fold(t.v)) ? KW[fold(t.v)] : null;
const isCanon = t => t && t.t === 'id' && CANON.has(fold(t.v));

function splitSteps(line) {
  const out = []; let q = null, st = 0, depth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (ch === '(' || ch === '[') depth++; else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === '-' && line[i + 1] === '>') { out.push({ s: st, src: line.slice(st, i) }); st = i + 2; i++; continue; }
    // then / sonra: ayrı sözcük, parantez dışında
    if (!depth && (i === 0 || /\s/.test(line[i - 1])) && /[tTsSaA]/.test(ch)) { const m = THEN_RE.exec(line.slice(i)); if (m) { out.push({ s: st, src: line.slice(st, i) }); st = i + m[0].length; i = st - 1; continue; } }
    // and / ve + (komut) + them / it: yeni adım (… color green and copy them to K = … then copy them to K)
    if (!depth && i > st && /\s/.test(line[i - 1]) && /[aAvV]/.test(ch) && line.slice(st, i).trim()) { const m = AND_IT_RE.exec(line.slice(i)); if (m) { out.push({ s: st, src: line.slice(st, i) }); st = i + m[1].length; i = st - 1; continue; } }
    // komut + them (and'siz de): if A < 1000 move them to B → if A < 1000 then move them to B
    if (!depth && i > st && /\s/.test(line[i - 1]) && /\p{L}/u.test(ch) && line.slice(st, i).trim()) { const m = VERB_IT_RE.exec(line.slice(i)); if (m && STEP_VERBS.has(KW[fold(m[1])])) { out.push({ s: st, src: line.slice(st, i) }); st = i; i += m[0].length - 1; } }
  }
  out.push({ s: st, src: line.slice(st) });
  // and / ve + komut sözcüğü, iki yanda da `to` varsa yeni adım (… to K and sum B to L); tek adımda iki `to` zaten olmaz
  const NOT_VERB = new Set(['if', 'to', 'name', 'new', 'only', 'all', 'wot', 'rows', 'without', 'with', 'apply']);
  const hasTo = s => /(^|\s)to(\s|$)/i.test(s.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, m => '_'.repeat(m.length)));
  for (let k = 0; k < out.length; k++) {
    const p = out[k], masked = p.src.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\([^()]*\)/g, m => '_'.repeat(m.length));
    const re = /\s(and|ve)\s+([\p{L}_]+)/giu; let m;
    while ((m = re.exec(masked))) {
      const f = fold(m[2]); if (!Object.prototype.hasOwnProperty.call(KW, f) || NOT_VERB.has(KW[f]) || NOT_VERB.has(f)) continue;
      const cut = m.index + 1, a = p.src.slice(0, cut), b = p.src.slice(cut + m[1].length);
      if (!hasTo(masked.slice(0, cut)) || !hasTo(masked.slice(cut + m[1].length))) continue;
      out.splice(k, 1, { s: p.s, src: a }, { s: p.s + cut + m[1].length, src: b }); break;   // kalan parça sıradaki turda yeniden bakılır
    }
  }
  return out;
}
// `it` / them / bunu / onu / bunları / onları: adım metnindeki yerleri (tırnak dışı, ayrı sözcük); yoksa []
function itSpots(src) {
  let tk; try { tk = lex(src, true); } catch (e) { return []; }
  return tk.filter(t => t.t === 'id' && IT_W.has(fold(t.v))).map(t => ({ s: t.s, e: t.e, v: t.v }));
}
function replaceSpots(src, spots, txt) { let out = src; for (const p of spots.slice().sort((a, b) => b.s - a.s)) out = out.slice(0, p.s) + txt + out.slice(p.e); return out; }
// komut satırında ikinci ve sonraki adımlardaki `it`i verilen metinle değiştirir (isCommand: A1 ile denetler)
function itLine(line, txt) {
  const parts = splitSteps(line); if (parts.length < 2) return line;
  let out = line;
  for (let i = parts.length - 1; i >= 1; i--) {
    const p = parts[i], sp = itSpots(p.src); if (!sp.length) continue;
    let src = p.src; { let tk = []; try { tk = lex(src, true); } catch (e) { } const mv = tk.find(t => kwOf(t) === 'move'); if (mv && tk.some(t => kwOf(t) === 'to')) src = src.slice(0, mv.s) + 'list'.padEnd(mv.e - mv.s) + src.slice(mv.e); }
    out = out.slice(0, p.s) + replaceSpots(src, sp, txt) + out.slice(p.s + p.src.length);
  }
  return out;
}
function mergeCalls(tk, src) {
  const out = [];
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i], nx = tk[i + 1];
    if (t.t === 'id' && nx && nx.t === 'op' && nx.v === '(' && nx.s === t.e && (!isCanon(t) || fold(t.v) === 'random' || (tk[i - 1] && tk[i - 1].t === 'op' && tk[i - 1].v === '.' && tk[i - 1].e === t.s)) && !LOGIC.has(t.v) && !hasConst(t.v)) {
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
  const nameFollows = k => { const x = tk[k + 1]; return !!x && (x.t === 'str' || x.t === 'bq' || x.t === 'num' || (x.t === 'id' && (!kwOf(x) || nameWordKw(k + 1)) && !LOGIC.has(x.v))); };
  // başlık içindeki komut sözcüğü (name Tutar Ortalama · name Max Fiyat · name Yeni Tutar): adımın asıl komutu zaten varsa ikinci komut olamaz, addır
  const nameWordKw = k => {
    const x = tk[k]; if (!x || x.t !== 'id' || x.implied) return false;
    const kw = kwOf(x); if (!kw) return false;
    const nx = tk[k + 1], plain = y => !!y && (y.t === 'bq' || y.t === 'str' || (y.t === 'id' && !kwOf(y) && !LOGIC.has(y.v) && !NAMEW.has(fold(y.v))));
    if (kw === 'new' || kw === 'all') return plain(nx);
    if (!NAME_VERB1.has(kw)) return false;
    if (blocks.some(q => NAME_VERB1.has(q.kw))) return true;
    // Fonksiyon() + özet + name zaten birlikte yazılamaz: Fonksiyon() olan adımda başlıktaki özet sözcüğü addır (Kdvli() to I name KDVli Ortalama)
    if (AGG[kw] && tk.some(y => y.t === 'call' && !isBuiltinCall(y))) return true;
    for (let j = k + 1; j < tk.length; j++) if (tk[j].t === 'id' && !tk[j].implied && NAME_VERB1.has(kwOf(tk[j])) && (plain(tk[j + 1]) || (tk[j + 1] && tk[j + 1].t === 'id' && IT_W.has(fold(tk[j + 1].v))))) return true;
    return false;
  };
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
  // iki parçalı hedef (sayfa + sütun / hücre), `Sayfa2!D` ile aynı:
  //   to Sayfa2 to D · to D to Sayfa2 · to Sayfa2 D · to Sayfa2 column D · to sheet Sayfa2 cell D5 · to D in Sayfa2 · to D on sheet Sayfa2
  const twoPartTarget = b => {
    const A = b.name, t = tk[i]; if (!t || t.t !== 'id') return;
    const f = fold(t.v), i0 = i, e0 = errs.length;
    const nameTok = y => !!y && (y.t === 'str' || y.t === 'bq' || (y.t === 'id' && !(kwOf(y) && isCanon(y))));
    const looks = n => !n.quoted && (/^[A-Z]{1,3}$/.test(n.v) || /^[A-Za-z]{1,3}[1-9]\d{0,6}$/.test(n.v) || /^[a-z]$/.test(n.v));
    let conn = false, bare = false;
    if (kwOf(t) === 'to') i++;
    else if (TARGET_IN.has(f) && !kwOf(t)) { i++; conn = true; }
    else if (TO_MODES[f] && nameTok(tk[i + 1])) { /* to Sayfa2 column D */ }
    else if (!kwOf(t) && !A.quoted && !b.mode && (/^[A-Z]{1,3}$/.test(t.v) || /^[A-Za-z]{1,3}[1-9]\d{0,6}$/.test(t.v)) && !looks(A)) bare = true;   // to Sayfa2 D
    else return;
    let mode2 = null;
    const m = tk[i], mf = m && m.t === 'id' ? fold(m.v) : '';
    if (!bare && TO_MODES[mf] && nameTok(tk[i + 1])) { mode2 = TO_MODES[mf]; i++; }
    if (!nameTok(tk[i])) { i = i0; return; }
    const B = sheetName(b);
    if (!B || B.ref != null) { i = i0; errs.length = e0; return; }
    const refA = b.mode ? b.mode !== 'sheet' : null, refB = mode2 ? mode2 !== 'sheet' : conn ? false : null;
    let aRef, sure = true;
    if (refA != null && refB != null && refA === refB) { err(refA ? 'Hedefte iki sütun / hücre yazılmış; biri sayfa olmalı (ör. to Sayfa2 to D)' : 'Hedefte iki sayfa yazılmış; biri sütun ya da hücre olmalı (ör. to Sayfa2 to D)', b.kwTok); return; }
    if (refA != null) aRef = refA; else if (refB != null) aRef = !refB;
    else {
      const la = looks(A), lb = looks(B);
      if (la && lb) { err(`Hedefte iki sütun / hücre yazılmış: \`${A.v}\` ve \`${B.v}\`. Biri sayfaysa belirtin (ör. to sheet ${A.v} column ${B.v}); iki ayrı hedef için iki adım yazın (… then copy them to ${B.v})`, b.kwTok); return; }
      aRef = la && !lb; sure = false;
    }
    const S = aRef ? B : A, R = aRef ? A : B;
    b.name = { v: S.v, ref: R.v, s: A.s, e: A.e, x: { s: B.s, e: B.e }, quoted: !!S.quoted, two: !sure };
    b.mode = null;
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
  // Türkçe sıra: «bunu kırmızı boya» · «F2 sarı renklendir» → renk sözcüğü boyama fiilinin önündeyse yer değiştirir (boya kırmızı)
  for (let k = 0; k + 1 < tk.length; k++) {
    const a = tk[k], b = tk[k + 1], c = tk[k + 2];
    const isCol = y => !!y && (y.t === 'hex' || (y.t === 'id' && Object.prototype.hasOwnProperty.call(COLORS, fold(y.v))));
    if (isCol(a) && b.t === 'id' && kwOf(b) === 'color' && !isCol(c) && !(tk[k - 1] && kwOf(tk[k - 1]) === 'color')) { tk[k] = b; tk[k + 1] = a; k++; }
  }
  // `when` / `olunca` önünde (aynı adımda) color yoksa süzgeçtir = if (list A when > 10 · get B olunca B < 5); color'dan sonra renk koşulu kalır
  { let colorSeen = false;
    for (let k = 0; k < tk.length; k++) {
      const x = tk[k];
      if (x.t === 'id' && kwOf(x) === 'color') colorSeen = true;
      else if (!colorSeen && x.t === 'id' && WHEN_W.has(fold(x.v))) tk[k] = Object.assign({}, x, { v: 'if', whenAsIf: x.v });
    } }
  // örtük `if`: adımda `if` yoksa ve bir karşılaştırma varsa (list Tarih > "30.11.2026"), sol işlenenin önüne `if` konur
  if (!tk.some(x => kwOf(x) === 'if')) {
    let depth = 0;
    for (let k = 1; k < tk.length - 1; k++) {
      const x = tk[k];
      if (x.t === 'id' && WHEN_W.has(fold(x.v))) break;   // when / olunca sonrası renk koşuludur, süzgeç değil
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
      if (x.t === 'id' && !nameWordKw(i) && (kwOf(x) || fillerAt(i) || (x.implied) || nameStop(i))) break;
      if (x.t === 'op' && (CMP_OPS.includes(x.v) || x.v === '->')) break;
      cur.push(x); i++;
    }
    flush();
    b.items = groups;
    if (!groups.length) err('`name` için başlık adı gerekli (ör. name GEREKLİ · boşluklu: name Dikkatli OL · birden çok: name X, Y)', t);
    b.e = i > 0 ? Math.max(b.e, tk[i - 1].e) : b.e;
    blocks.push(b);
  };
  // koşul ifadesi (if … · color … when …): tam bir işlenenden sonra gelen ad / sabit koşulu bitirir
  const condAt = () => {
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
    return i === j0 ? null : { condS: tk[j0].s, condE: tk[i - 1].e, condToks: tk.slice(j0, i) };
  };
  const ifCount = tk.filter(x => kwOf(x) === 'if' && !x.implied).length;
  // renk zinciri: color red if > 100 else if > 50 yellow else green (else / elif / otherwise / yoksa)
  const ELSE_W = new Set(['else', 'elif', 'otherwise', 'yoksa', 'degilse']);
  const isElse = q => !!q && q.t === 'id' && ELSE_W.has(fold(q.v));
  const hasElse = tk.some(isElse);
  while (i < tk.length) {
    const t = tk[i];
    if (t.t === 'call' && !isBuiltinCall(t)) { blocks.push({ kw: 'fn', tok: t, s: t.s, e: t.e }); i++; continue; }
    const kw = kwOf(t);
    if (!kw) {
      const f = t.t === 'id' ? fold(t.v) : '';
      if (fillerAt(i) || (isAndW(t) && blocks.length)) { i++; continue; }
      if (t.t === 'id' && NAMEW.has(f) && nameFollows(i)) { nameBlock(); continue; }
      // random B, A 3: sayı sonda (random'dan sonra kaynak yazılmış)
      if (t.t === 'num') { const rb = blocks.find(q => (q.kw === 'random' || (q.kw === 'sort' && q.random)) && q.n == null); if (rb) { rb.n = t.v; rb.nTok = t; i++; continue; } }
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
        const c = condAt();
        if (!c) { err('`if` için koşul gerekli (ör. if Adet > 50)', t); break; }
        b.condS = c.condS; b.condE = c.condE; b.e = b.condE; b.condToks = c.condToks;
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
      case 'unique': b.items = list(false, b); break;
      // özet: sütun · hücre / aralık (F2:F15) · ifade (Adet * Fiyat)
      case 'sum': case 'avg': case 'count': case 'min': case 'max': b.items = srcItems(); break;
      case 'to': {
        const x = tk[i], nx = tk[i + 1], f = x && x.t === 'id' ? fold(x.v) : '';
        if (TO_MODES[f] && nx && (nx.t === 'id' || nx.t === 'str' || nx.t === 'bq' || (nx.t === 'num' && TO_MODES[f] !== 'sheet')) && !(nx.t === 'id' && kwOf(nx) && isCanon(nx))) { b.mode = TO_MODES[f]; i++; }
        b.name = sheetName(b);
        if (b.name && b.name.ref == null) twoPartTarget(b);
        // çok hedef: to I and J · to I, J · to I1 and K1 (kaynak sütunlar sırayla; `to I and B to J` / `to I and B > 5` sayılmaz)
        if (b.name && !b.name.quoted && !b.mode) {
          const lk = v => /^[A-Z]{1,3}$/.test(v) || /^[A-Za-z]{1,3}[1-9]\d{0,6}$/.test(v) || /^[a-z]$/.test(v);
          while (lk(b.name.ref != null ? b.name.ref : b.name.v) && tk[i] && tk[i + 1] && (isAndW(tk[i]) || (tk[i].t === 'op' && tk[i].v === ',')) && tk[i + 1].t === 'id' && !kwOf(tk[i + 1]) && lk(tk[i + 1].v)) {
            const n2 = tk[i + 2];
            if (n2 && ((n2.t === 'id' && kwOf(n2) === 'to') || (n2.t === 'op' && n2.v !== ',') || (n2.t === 'id' && IT_W.has(fold(n2.v))))) break;
            (b.more = b.more || []).push({ v: tk[i + 1].v, s: tk[i + 1].s, e: tk[i + 1].e }); i += 2;
          }
        }
        break;
      }
      case 'append': if (tk[i] && kwOf(tk[i]) === 'to') b.appendTo = true; else b.name = sheetName(b); break;
      case 'sort': {
        // sort random (rastgele sıra) · sort random 3
        if (tk[i] && kwOf(tk[i]) === 'random') { b.random = true; b.rTok = tk[i]; i++; if (tk[i] && tk[i].t === 'num') { b.n = tk[i].v; b.nTok = tk[i]; i++; } b.items = []; break; }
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
      case 'random': {
        // random 3 (3 satır) · random -2 / random 0 → hata (parseStepCore) · sayı sonda da olur: random B, A 3
        const x = tk[i];
        if (x && x.t === 'num') { b.n = x.v; b.nTok = x; i++; }
        else if (x && x.t === 'op' && x.v === '-' && tk[i + 1] && tk[i + 1].t === 'num' && tk[i + 1].s === x.e) { b.n = -tk[i + 1].v; b.nTok = { s: x.s, e: tk[i + 1].e }; i += 2; }
        break;
      }
      case 'shuffle': break;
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
        else if (x && x.t === 'id' && RE_ABS.test(x.v)) {
          // hücre bloğu: move K1:K3 to M1 · move F2 to G2 · move K1:K3 down 2
          const i0 = i, e0 = errs.length, items = srcItems(), refs = items.map(it => cellRefOf(it.v));
          if (items.length && refs.every(g => g && g.r1 != null)) b.cellItems = items.map((it, k) => ({ v: String(it.v).replace(/\s+/g, ''), ref: refs[k], s: it.s, e: it.e }));
          else { i = i0; errs.length = e0; b.colItems = list(false, b); }
        }
        else if (x && (x.t === 'str' || x.t === 'bq' || (x.t === 'id' && !kwOf(x) && !MOVE_DIRS[f]))) b.colItems = list(false, b);
        const d = tk[i];
        if (d && d.t === 'id' && MOVE_DIRS[fold(d.v)]) { b.dir = { dir: MOVE_DIRS[fold(d.v)], n: 1, s: d.s, e: d.e }; i++; if (tk[i] && tk[i].t === 'num') { b.dir.n = tk[i].v; b.dir.e = tk[i].e; i++; } }
        break;
      }
      case 'color': {
        const isColTok = y => !!y && (y.t === 'hex' || (y.t === 'id' && Object.prototype.hasOwnProperty.call(COLORS, fold(y.v))));
        if (tk[i] && !isColTok(tk[i]) && (tk[i].t === 'id' || tk[i].t === 'bq') && !kwOf(tk[i])) {
          // make F yellow · make F2, F4 yellow: renkten önce yazılan kaynak (hücre / sütun)
          const i0 = i, e0 = errs.length, items = srcItems();
          if (items.length && isColTok(tk[i])) blocks.push({ kw: 'list', word: '', implied: true, kwTok: null, s: items[0].s, e: items[items.length - 1].e, items });
          else { i = i0; errs.length = e0; }
        }
        const x = tk[i];
        if (!x || x.t === 'call' || (x.t === 'id' && isCanon(x) && fold(x.v) !== 'none')) { err('`color` için renk gerekli (ör. color green, color #ffcc00, color none)', t); break; }
        i++;
        let hex;
        if (x.t === 'hex') { let h = x.v.toLowerCase(); if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; hex = h; }
        else { const f = fold(x.v); if (Object.prototype.hasOwnProperty.call(COLORS, f)) hex = COLORS[f]; else { const s = closest(x.v, Object.keys(COLORS)); err(`\`${x.v}\` rengi tanınmıyor` + (s ? `; \`${s}\` mı?` : ' (red green blue yellow orange purple pink gray white, kırmızı yeşil mavi…, #hex, none)'), x, s || undefined); break; } }
        b.value = x.v; b.hex = hex; b.vs = x.s;
        const m = tk[i]; const mf = m && m.t === 'id' ? fold(m.v) : '';
        if (mf === 'row' || mf === 'satir') { b.mode = 'row'; i++; } else if (mf === 'cell' || mf === 'hucre') { b.mode = 'cell'; i++; }
        b.valE = tk[i - 1].e;
        // renkten sonra sütun(lar): hedefli gönderimde YAZILAN sütun (color yellow Pahalı · color red K), hedefsiz adımda boyanacak kaynak (color yellow F2:F4)
        const y = tk[i], isWhen = q => !!q && q.t === 'id' && WHEN_W.has(fold(q.v));
        if (y && (y.t === 'bq' || (y.t === 'id' && !kwOf(y) && !isWhen(y) && !LOGIC.has(y.v) && !(NAMEW.has(fold(y.v)) && nameFollows(i)) && !typoOf(y.v)))) {
          const i0 = i, e0 = errs.length, items = srcItems();
          if (items.length) b.cols = items; else { i = i0; errs.length = e0; }
        }
        // renk koşulu: when / olunca … her zaman; hemen ardındaki if … yalnız adımda ikinci bir if varsa (tek if = süzgeç, eskisi gibi)
        const z = tk[i];
        if (isWhen(z) || (z && kwOf(z) === 'if' && (ifCount >= 2 || (hasElse && tk.slice(i + 1).some(isElse))))) {
          i++; const c = condAt();
          if (!c) err(`\`${z.v}\` için koşul gerekli (ör. color red Pahalı ${z.v} Fiyat > 3000)`, z);
          else b.cond = Object.assign({ word: z.v, ws: z.s, we: z.e }, c);
          // else dalları: her dal öncekilere uymayan hücrelerde (else if KOŞUL RENK · else RENK · else color RENK)
          while (b.cond && isElse(tk[i])) {
            const e = tk[i]; i++; let c2 = null, ifw = null;
            if (fold(e.v) === 'elif' || (tk[i] && kwOf(tk[i]) === 'if')) { if (fold(e.v) !== 'elif') { ifw = tk[i]; i++; } c2 = condAt(); if (!c2) { err(`\`${e.v} if\` için koşul gerekli (ör. else if > 50 yellow)`, e); break; } }
            if (tk[i] && kwOf(tk[i]) === 'color') i++;
            const q = tk[i];
            const qh = q && q.t === 'hex' ? (q.v.length === 4 ? '#' + q.v[1] + q.v[1] + q.v[2] + q.v[2] + q.v[3] + q.v[3] : q.v).toLowerCase() : q && q.t === 'id' && Object.prototype.hasOwnProperty.call(COLORS, fold(q.v)) ? COLORS[fold(q.v)] : undefined;
            if (qh === undefined) { err(`\`${e.v}\` sonrasında renk gerekli (ör. else green · else if > 50 yellow)`, q || e); break; }
            i++; (b.elses = b.elses || []).push({ word: e.v, ws: e.s, we: e.e, ifw, cond: c2, value: q.v, hex: qh, vs: q.s });
          }
        }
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
let FMT_ONLY = false;   // parseStep → parseStepCore: biçim tek başına adım (renksiz boyama)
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
    if (!x.expr && badAddr(x.v)) push(`\`${x.v}\`: geçersiz hücre adresi (sayfanın dışında; en çok XFD1048576)`, x.s, x.e);
    const rf = cellRefOf(x.v);
    if (rf) { span(x.s, x.e, 'col'); return { kind: 'ref', v: String(x.v).replace(/\s+/g, ''), ref: rf, s: off + x.s, e: off + x.e }; }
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
    st.blocks.push(Object.assign({ kw: b.kw, word: b.word || (b.tok && b.tok.v) || '', s: off + b.s, e: off + b.e }, b.implied ? { implied: true } : {}, b.kw === 'copy' && b.items ? { src: true } : {}, b.kw === 'choose' ? { pick: !!b.picks, bare: !!b.bare, filterOnly: !!b.filterOnly } : {}, b.kw === 'random' || (b.kw === 'sort' && b.random) ? { random: true, n: b.n != null ? b.n : null } : {}));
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
        try { st.conds.push({ src: cs, ast: parseExpr(cs, true) }); } catch (e) { if (e instanceof SynErr) push('`if` koşulu: ' + e.msg, b.condS + e.pos, b.condE); else throw e; }
      } break;
      case 'new': once(b, 'new'); st.new = true; break;
      case 'to': once(b, 'to'); if (b.name) { st.to = b.name.v; st.toQuoted = !!b.name.quoted; st.toRef = b.name.ref || null; st.toMode = b.mode || null; st.toTwo = !!b.name.two; span(b.name.s, b.name.e, 'sheet'); toSpan = st.spans[st.spans.length - 1]; if (b.name.x) span(b.name.x.s, b.name.x.e, 'sheet'); if (b.more) { st.toMore = b.more.map(x => x.v); b.more.forEach(x => span(x.s, x.e, 'sheet')); } } break;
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
      case 'sort': if (b.random) { once(b, 'random'); st.random = { n: b.n != null ? b.n : null, word: b.word + ' random', viaSort: true }; if (b.rTok) span(b.rTok.s, b.rTok.e, 'kw'); if (b.nTok) span(b.nTok.s, b.nTok.e, 'num'); if (b.n != null && (b.n < 1 || b.n % 1)) push(`\`sort random ${b.n}\`: satır sayısı 1 ya da büyük bir tam sayı olmalı`, b.nTok.s, b.nTok.e); break; }
        once(b, 'sort'); st.sort = (b.items || []).map(x => ({ v: x.v, desc: x.desc })); (b.items || []).forEach(x => span(x.s, x.e, 'col')); break;
      case 'random': case 'shuffle': if (b.kw === 'shuffle') { st.shuffle = true; break; }
        once(b, 'random'); st.random = { n: b.n != null ? b.n : null, word: b.word }; if (b.nTok) span(b.nTok.s, b.nTok.e, 'num');
        if (b.n != null && (b.n < 1 || b.n % 1)) push(`\`${b.word} ${b.n}\`: rastgele seçilecek satır sayısı 1 ya da büyük bir tam sayı olmalı (ör. ${b.word} 3 B, A)`, b.nTok ? b.nTok.s : b.s, b.nTok ? b.nTok.e : b.e);
        break;
      case 'top': case 'bottom': once(b, 'top'); if (b.col && b.n) { st.top = { dir: b.kw, n: b.n, col: b.col.v }; span(b.col.s, b.col.e, 'col'); } break;
      case 'apply': once(b, 'apply'); if (b.fn) { if (b.fn.argSrc && b.fn.argSrc.trim()) push(`\`${b.word} ${b.fn.name}(…)\`: parantez boş olmalı; kaynak değer fonksiyona kendiliğinden verilir`, b.s, b.e); st.apply = { name: b.fn.name }; span(b.fn.s, b.fn.s + b.fn.name.length, 'fn'); } break;
      case 'color': if (b.value != null) {
        span(b.vs, b.vs + String(b.value).length, 'color');
        const cl = { value: b.value, hex: b.hex, mode: b.mode || null, cols: b.cols || null, cond: null, blk: st.blocks[st.blocks.length - 1], b };
        if (b.cond) {
          span(b.cond.ws, b.cond.we, 'kw');
          (b.cond.condToks || []).forEach(x => { if (x.t === 'str') span(x.s, x.e, 'str'); else if (x.t === 'num') span(x.s, x.e, 'num'); else if (x.t === 'id' || x.t === 'bq') span(x.s, x.e, LOGIC.has(x.v) ? 'op' : 'col'); else if (x.t === 'op') span(x.s, x.e, 'op'); });
          const cs = src.slice(b.cond.condS, b.cond.condE);
          try { cl.cond = { src: cs, ast: parseExpr(cs, true), word: b.cond.word }; } catch (e) { if (e instanceof SynErr) push('Renk koşulu: ' + e.msg, b.cond.condS + e.pos, b.cond.condE); else throw e; }
        }
        (st.colorRules = st.colorRules || []).push(cl);
        if (b.elses && cl.cond) {
          // else zinciri → koşullu renkler: not (önceki) and (bu dal)
          const prev = [cl.cond.src];
          for (const x of b.elses) {
            span(x.ws, x.we, 'kw'); if (x.ifw) span(x.ifw.s, x.ifw.e, 'kw'); span(x.vs, x.vs + String(x.value).length, 'color');
            let own = null;
            if (x.cond) { (x.cond.condToks || []).forEach(q => { if (q.t === 'str') span(q.s, q.e, 'str'); else if (q.t === 'num') span(q.s, q.e, 'num'); else if (q.t === 'id' || q.t === 'bq') span(q.s, q.e, LOGIC.has(q.v) ? 'op' : 'col'); else if (q.t === 'op') span(q.s, q.e, 'op'); }); own = src.slice(x.cond.condS, x.cond.condE); }
            const es = prev.map(c => 'not (' + c + ')').concat(own ? ['(' + own + ')'] : []).join(' and ');
            let ast = null; try { ast = parseExpr(es, true); } catch (e) { if (e instanceof SynErr) { push('Renk koşulu: ' + e.msg, x.ws, x.we); continue; } throw e; }
            st.colorRules.push({ value: x.value, hex: x.hex, mode: null, cols: null, cond: { src: es, ast, word: x.word }, blk: cl.blk, b: { s: x.ws, e: x.we } });
            if (own) prev.push(own);
          }
        }
      } break;
      case 'del': st.del = true; if (['clear', 'temizle', 'bosalt'].includes(fold(b.word))) st.clearOnly = true; break;
      case 'move': st.move = true;
        if (b.rowItems) { st.moveSrc = { type: 'rows', items: b.rowItems }; b.rowItems.forEach(x => span(x.s, x.e, 'num')); }
        if (b.colItems) { st.moveSrc = { type: 'cols', items: b.colItems.map(x => x.v) }; b.colItems.forEach(x => span(x.s, x.e, 'col')); }
        if (b.cellItems) { st.moveSrc = { type: 'cells', refs: b.cellItems.map(x => ({ v: x.v, ref: x.ref })) }; b.cellItems.forEach(x => span(x.s, x.e, 'col')); }
        if (b.dir) { st.moveDir = { dir: b.dir.dir, n: b.dir.n }; span(b.dir.s, b.dir.e, 'kw'); }
        break;
      case 'list': setSrc(b); break;
      default: if (AGG[b.kw]) { const its = srcOf(b);
        st.agg.push({ kind: b.kw, word: b.word, cols: its.filter(x => x.kind === 'col').map(x => x.v), items: its }); }
    }
  }
  // shuffle + kaynak / hedef = random (shuffle B, A to K); sort random tek başına (kaynak / hedef / iş yok) = yerinde karıştır
  if (st.shuffle && (st.src.length || st.to != null || st.new || st.appendTo || st.names || st.explicitList || st.fns.length || st.agg.length || st.del || st.move)) { st.random = st.random || { n: null, word: 'shuffle' }; st.shuffle = false; }
  else if (st.shuffle && st.random) push('`shuffle` (yerinde karıştır) ile `random` birlikte yazılmış; birini yazın (rastgele 3 satır için: random 3)', 0, src.length);
  if (st.random && st.random.viaSort && st.random.n == null && !st.shuffle && !(st.src.length || st.to != null || st.new || st.appendTo || st.names || st.explicitList || st.fns.length || st.agg.length || st.del || st.move || st.color || st.list)) { st.shuffle = true; st.random = null; }
  // biçim tek başına (center B): renk yazılmamış boyama gibi çözülür; renk değişmez (keep), hücreler biçimlenir
  if (FMT_ONLY && !st.colorRules && !st.color) st.color = { value: 'none', hex: null, keep: true };
  // renk cümleleri: hedefli gönderimde (to / append to / new) sütun sütun ve koşullu renk; hedefsizde eskisi gibi tek renk
  // (renkten sonra yazılan sütunlar boyanacak kaynak olur: color yellow F2:F4 · boya sarı Tarih, Ad; when koşulu süzgeç olur)
  if (st.colorRules) {
    const R = st.colorRules;
    st.color = { value: R[0].value, hex: R[0].hex, mode: R[0].mode };
    const targeted = st.to != null || st.appendTo || st.new;
    const fancy = R.length > 1 || R.some(c => c.cols || c.cond);
    if (targeted && fancy) {
      st.colorRules = R.map(c => { const o = { value: c.value, hex: c.hex, cols: c.cols ? c.cols.map(x => x.v) : null, cond: c.cond }; (c.cols || []).forEach(x => span(x.s, x.e, 'col')); return o; });
    } else {
      // boyamada koşullu renk zinciri: color I2:I4 red when > 100 color yellow when > 50 color green (else zincirinin çevirisi); boyama değilse aşağıda hata
      const multi = R.length > 1 && R.slice(1).every(x => !x.cols) && R.every(x => x.cond);
      if (R.length > 1 && !multi) push('Birden çok `color` yalnız hedefli gönderimde sütun sütun kullanılır (ör. list Ürün, Fiyat to K name Kalem, Pahalı color green Kalem color red Pahalı)', R[1].b.s, R[1].b.e);
      if (multi) st.paintMulti = { rules: R.map(x => ({ value: x.value, hex: x.hex, cond: x.cond })), s: R[1].b.s, e: R[1].b.e };
      const c = R[0];
      if (c.cols) {
        if (!c.cond && c.blk) {   // kutu: «color yellow» + kaynak «F2:F4» (eski görünüm)
          c.blk.e = off + c.b.valE;
          st.blocks.push({ kw: 'list', word: '', s: off + c.cols[0].s, e: off + c.cols[c.cols.length - 1].e, implied: true });
        }
        setSrc({ kw: 'list', implied: true, items: c.cols, s: c.cols[0].s, e: c.cols[c.cols.length - 1].e });
      }
      if (c.cond && !multi) st.conds.push({ src: c.cond.src, ast: c.cond.ast });
      st.colorRules = null;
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
  // boyama: `F color yellow` · `F2 color yellow` · `make yellow F4, F2` · `color red F2:F5 if Adet > 20`
  // (list sözcüğü yok, kaynak yalnız sütun / hücre, hedef yok) → yalnız o hücreler boyanır, liste açılmaz
  if (st.color && st.src.length && !st.explicitList && !st.copySrc && st.src.every(x => x.kind === 'col' || x.kind === 'ref') &&
    !(st.fns.length || st.to != null || st.new || st.agg.length || st.del || st.move || st.append || st.appendTo || st.names || st.apply || st.link || st.copy || st.duplicate || st.wot || st.only || st.choose || st.pick || st.pickAsk)) st.paint = true;   // choose 1,3 = değer gönderme (etkin hücreye) olarak kalır
  if (st.paintMulti && !st.paint) { push('Birden çok `color` yalnız hedefli gönderimde sütun sütun kullanılır (ör. list Ürün, Fiyat to K name Kalem, Pahalı color green Kalem color red Pahalı)', st.paintMulti.s, st.paintMulti.e); st.paintMulti = null; }
  // silme: `del K and L` (sütunları kaldırır) · `del F2` · `del F2:F5` (hücreyi boşaltır) · `clear K` (içerik, sütun kalır) · `del K if …` (uyan satırlarda K boşalır)
  if (st.del && !st.color && st.src.length && !st.explicitList && !st.copySrc && st.src.every(x => x.kind === 'col' || x.kind === 'ref') &&
    !(st.fns.length || st.to != null || st.new || st.agg.length || st.move || st.append || st.appendTo || st.names || st.apply || st.link || st.copy || st.duplicate || st.wot || st.only)) st.erase = true;
  if (st.clearOnly && !st.erase && errors.length === E0) push('`clear` için sütun ya da hücre gerekli (ör. clear K · clear F2:F5 · clear K if Adet == 0); satır silmek için del if … yazın', 0, src.length);
  if (!st.paint && !st.erase && st.src.some(x => x.kind === 'ref') && errors.length === E0) {
    // hücre / aralık kaynağı: get F2:F5 to K1 · link F2 to K1 · sum F2:F15 to F16 · list F2:F5 (pencerede). Satır ekleyen / silen işlerle olmaz.
    const x = st.src.find(y => y.kind === 'ref');
    const bad = st.append ? '`append ' + st.append + '` (başka sayfadan satır ekler)' : st.fns.length ? 'Fonksiyon() (kendi sütununa yazar)' : (st.del || st.move) ? '`' + (st.del ? 'del' : 'move') + '` (satır işlemi)' : (st.copy || st.duplicate) ? '`copy all`' : st.wot || st.only ? '`wot` / `only`' : st.agg.length ? '`' + st.agg[0].word + '` (özet kendi kaynağını alır: ' + st.agg[0].word + ' ' + x.v + ')' : null;
    const col = st.src.find(y => y.kind === 'col');
    if (bad) push(`\`${x.v}\` hücre adresi ${bad} ile birlikte kullanılmaz; değeri göndermek için: get ${x.v} to K1 · boyamak için: ${x.v} color yellow · silmek için: del ${x.v}`, x.s - off, x.e - off);
    else if (st.rows) push(`\`rows\` ile hücre aralığı birlikte yazılmaz: aralık satırları zaten belirler (ör. ${X.colName(x.ref.c1)}5:${X.colName(x.ref.c1)}15)`, x.s - off, x.e - off);
    else if (col) push(`Kaynakta hücre aralığı (\`${x.v}\`) ile sütun adı (\`${col.v}\`) karışmış; ya hepsi aralık (F2:F5, G2:G5) ya hepsi sütun (Fiyat, Adet) olmalı`, col.s - off, col.e - off);
  }
  // `append Sayfa2 choose` (yalın): eskisi gibi tüm sütunlarda arama
  if (st.pickAsk && st.append) { st.choose = { all: true, cols: [] }; st.pickAskWas = st.pickAsk; st.pickAsk = null; }
  // birleşim denetimi
  const others = st.fns.length || st.conds.length || st.rows || st.choose || st.append || st.color || st.del || st.move || st.list || st.agg.length || st.new || st.wot || st.only || st.all || st.pick || st.pickAsk || st.names || st.appendTo || st.unique || st.sort || st.top || st.apply || st.link || st.random || st.shuffle;
  if (errors.length === E0) {
    if (st.appendTo && st.append) push('`append to …` (hedefe ekle) ile `append Sayfa` (başka sayfadan ekle) birlikte yazılmaz', 0, src.length);
    if (st.appendTo && (st.new || st.move || st.del)) push('`append to` hedefin altına yazar; `new` / `move` / `del` ile birlikte kullanılmaz', 0, src.length);
    if (st.move && (st.names || st.link || st.apply || st.src.length)) push('`move` satırları taşır; `name` / `link` / `apply` / kaynak sütun ile birlikte kullanılmaz (değer göndermek için: list A to E)', 0, src.length);
    if (st.del && (st.names || st.appendTo || st.to)) push('`del` satırları siler; hedef (`to` / `append to` / `name`) ile birlikte kullanılmaz', 0, src.length);
    if (st.agg.length && st.fns.length && (st.appendTo || st.names)) push('Fonksiyon() + özet sütunun altına yazar; `append to` / `name` için ayrı adım yazın (… then sum Sütun to K1 name …)', 0, src.length);
    if (st.link && st.apply) push('`link` (canlı bağlantı) ile `apply` birlikte yazılmaz; fonksiyonun formül karşılığı varsa zaten formül yazılır', 0, src.length);
    if (st.copy && !st.to) push('`copy` için hedef gerekli: copy all to SayfaAdi', 0, src.length);
    if ((st.copy || st.duplicate) && others) push('`copy` / `duplicate` sayfanın tamamını kopyalar; başka blokla birlikte kullanılmaz', 0, src.length);
    if (st.move && !st.to && !st.moveDir) push('`move` için hedef gerekli: move 2 to end · move 5 up · move to Arsiv if …', 0, src.length);
    if (st.move && st.to && st.moveDir) push('`move`: yön (up / down / left / right) ile `to` birlikte yazılmaz', 0, src.length);
    const colMove = st.move && st.moveSrc && st.moveSrc.type === 'cols';
    if (st.moveDir && colMove && (st.moveDir.dir === 'up' || st.moveDir.dir === 'down')) push('Sütun taşırken left / right (sol / sağ) kullanın', 0, src.length);
    const cellMove = st.move && st.moveSrc && st.moveSrc.type === 'cells';
    if (st.moveDir && !colMove && !cellMove && (st.moveDir.dir === 'left' || st.moveDir.dir === 'right')) push('Satır taşırken up / down (yukarı / aşağı) kullanın', 0, src.length);
    if (cellMove && (st.conds.length || st.rows || st.choose || st.fns.length || st.color || st.agg.length || st.new || st.sort || st.top || st.unique)) push('Hücre taşıma (move K1:K3 to M1) tek başına kullanılır; koşul / renk / özet ayrı adımda yazılır (… then it color yellow)', 0, src.length);
    if (cellMove && st.moveSrc.refs.length > 1) push('`move`: bir adımda tek hücre bloğu taşınır (ör. move K1:L3 to M1); ötekiler için ayrı adım yazın (… then move …)', 0, src.length);
    if (cellMove && st.toPos) push('`move ' + st.moveSrc.refs[0].v + '`: hedef bir hücre olmalı (ör. to M1 · to Sayfa2!M1) ya da yön (down 2 · right)', 0, src.length);
    if (colMove && (st.conds.length || st.rows || st.choose || st.fns.length || st.color || st.list || st.agg.length || st.new)) push('Sütun taşıma (move Fiyat to end) tek başına kullanılır', 0, src.length);
    if (st.del && st.move) push('`move` zaten taşıyıp siler; `del` ile birlikte yazmayın', 0, src.length);
    if (st.append && (st.to || st.new || st.move || st.del)) push('`append` etkin sayfaya ekler; `new` / `to` / `move` / `del` ile birlikte kullanılmaz', 0, src.length);
    if (st.copy && st.duplicate) push('`copy` ile `duplicate` aynı işi yapar; birini yazın', 0, src.length);
  }
  st.spans.sort((a, b) => a.s - b.s); st.blocks.sort((a, b) => a.s - b.s);
  return st;
}
function parse(line) {
  line = cleanText(line);
  const steps = [], errors = [];
  const parts = splitSteps(line);
  parts.forEach((p, i) => {
    if (!p.src.trim()) { errors.push({ step: i, msg: parts.length > 1 ? (i ? '`->` sonrasında adım boş' : '`->` öncesinde adım boş') : 'Komut boş', s: p.s, e: p.s }); return; }
    // sonraki adımda `move them to …`: them çalışma anında sütun + satır olur, taşıma «yaz + kaynağı boşalt»a çevrilir (itStep);
    // burada aynı uzunlukta `list` ile denetlenir, adım metni olduğu gibi kalır
    let src = p.src;
    if (i && itSpots(src).length) { let tk = []; try { tk = lex(src, true); } catch (e) { } const mv = tk.find(t => kwOf(t) === 'move'); if (mv && tk.some(t => kwOf(t) === 'to')) src = src.slice(0, mv.s) + 'list'.padEnd(mv.e - mv.s) + src.slice(mv.e); }
    const st = parseStep(src, p.s, i, errors); st.text = p.src; st.lineText = line; steps.push(st);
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
// konuşma dili cümlesi de komuttur; ama hücreye yazılan düz metin komut sanılmasın diye yalnız komut sözcüğüyle başlıyorsa
// ya da them / it / those içeriyorsa denenir
const SPEAK_START = /^(all|send|put|place|write|paste|transfer|carry|bring|show|display|find|give|take|remove|erase|highlight|mark|shade|fill|make|move|copy|list|get|add|color|colour|paint|delete|clear|sum|count|min|max|average|if|title|titlecase|capitali[sz]e|proper|upper|uppercase|lower|lowercase|trim|strip|sentence|capitals?|first|initials?)\s/i;
function isCommand(text, ctx) {
  if (isCommandCore(text, ctx)) return true;
  if (typeof text !== 'string' || !ctx || !ctx.sheets) return false;
  const t = cleanText(text).trim(); if (!SPEAK_START.test(t) && !/(^|\s)(them|it|those|these|bars?|scale|çubuk|cubuk|skala|graph|chart|grafik|else|elif|otherwise|rule|if|eğer|eger)(\s|$)/i.test(t)) return false;
  let alt = null; try { alt = speak(t, ctx); } catch (e) { alt = null; }
  return !!alt && isCommandCore(alt.replace(/(^|\s)__next__(?=\s|$)/g, '$1ZZ1'), ctx);
}
function isCommandCore(text, ctx) { return fmtWithHeadsSync(ctx, text, () => isCommandCoreX(text, ctx)); }
function isCommandCoreX(text, ctx) {
  if (typeof text !== 'string') return false;
  let t = cleanText(text).trim();
  if (!t || t[0] === '=' || t[0] === "'" || /^def\s/i.test(t) || /^[+\-]?[\d.,\s%₺$€:/-]+$/.test(t)) return false;
  // çıplak tablo adı / tek-çift / sıralı: çalıştırmadaki ön yazımın aynısı (del Tablo1 gibi açık hata da komuttur: hücreye metin yazılmaz, hata görünür)
  if (ctx && ctx.sheets) { let pr = null; try { pr = preLine(t, ctx, ctx.active); } catch (e) { pr = null; } if (pr && pr.err) return true; if (pr) t = cleanText(pr.line).trim(); }
  const defs = codeDefsOf(ctx); const dIdx = defs ? new Set(Object.keys(defs).map(norm)) : null;
  const wb = ctx && ctx.sheets ? ctx : null; let T = null;
  if (wb) { try { T = table(wb, wb.active); } catch (e) { T = null; } }
  // adlı tablo komutları (hücreye yazılınca da): make table X · column1=AD · table X add … · tables · del / rename table X
  { let TB = null; try { TB = parseTable(t); } catch (e) { TB = null; }
    if (TB) {
      if (TB.errs.length) return false;
      const R = TB.R, anyT = !!wb && wb.sheets.some(s => s.tables && s.tables.length);
      if (R.op === 'make') return true;   // ad yazılmazsa Tablo1, Tablo2…
      if (R.op === 'list') return anyT && /\s/.test(t);   // tek sözcük (Tablolar) hücreye yazılmış başlık olabilir: list tables / show tables
      if (R.last) return !!wb && ((wb.sheets[wb.active].tables || []).length > 0 || (!!T && T.hr >= 0));
      return !!wb && !!findTbl(wb, R.name, wb.active);
    }
    // list Ad from table X: sütunlar o tablodan denetlenir
    const ft = /(?:^|\s)(?:from|in|of)\s+(?:table|tablo)\s+([\p{L}_][\p{L}\p{N}_.\-]*)/iu.exec(t) || /^\s*(?:list|get)\s+(?:table|tablo)\s+([\p{L}_][\p{L}\p{N}_.\-]*)/iu.exec(t);
    if (wb && ft) { const x = findTbl(wb, ft[1], wb.active); if (!x) return false; T = table(wb, x.si, x.t); }
    // … to table X / and table X: tablo varsa hedef sayılır (denetimde sütun hedefiyle aynı)
    const tt = /(\s+(?:and|ve)\s+(?:to\s+)?|\s*,\s*(?:to\s+)?|\s+(?:to|into)\s+)(?:table|tablo|tablosuna)\s+([\p{L}_][\p{L}\p{N}_.\-]*)(?=\s|$)/iu.exec(t);
    if (wb && tt) { if (!findTbl(wb, tt[2], wb.active)) return false; if (!/\sto\s/i.test(t.replace(tt[0], ' '))) return isCommandCore(t.replace(tt[0], ' to ZZ'), ctx); } }
  if (/^(lookup|bul)\s+\$?[A-Z]{1,3}\$?[1-9]\d*\b/i.test(t)) return true;
  let P; try { P = parse(itLine(t, 'A1')); } catch (e) { return false; }   // sonraki adımlardaki `it` = önceki adımın hücreleri
  if (P.errors.length && wb) { const t2 = protectTypos(cleanText(t), P, wb, defs); if (t2) { try { P = parse(t2); } catch (e) { return false; } } }
  if (P.errors.length || !P.steps.length) return false;
  const multi = P.steps.length > 1;
  if (!multi && !/[\s(]/.test(t) && !/^(?:shuffle|karıştır|karistir)$/i.test(t)) return false; // tek kelime (shuffle / karıştır tek başına komuttur)
  // önceki adımlarda yazılan başlıklar (… to K name Vergi then color Vergi red if Vergi > 500): sonraki adımda sütun sayılır
  const intro = new Set();
  const colOk = n => /^[A-Z]{1,3}$/.test(n) || (!!T && resolveIn(wb, T, n) >= 0) || intro.has(norm(n));
  // anahtar kelimesiz kaynak / örtük koşul için: gerçekten tablonun sütunu olmalı ("Ali to Veli" komut değil)
  const strictCol = n => { if (n == null) return false; n = String(n); if (ALIASW.includes(norm(n))) return false; if (!T) return /^[A-Z]{1,2}$/.test(n); if (intro.has(norm(n))) return true; const c = resolveIn(wb, T, n); return c >= T.c0 && c <= T.c1 && T.cols.length > 0; };
  // ifadedeki hücre / aralık (E2:E15 · K1) adı ayrıca sayılır: sütun olmasa da kaynak geçerlidir
  const exprNames = ast => { const out = []; const walk = n => { if (!n || typeof n !== 'object') return; if (n.k === 'name') out.push(n.range ? { cell: true } : n.v); for (const k of ['a', 'b', 'c', 'obj']) if (n[k]) walk(n[k]); for (const k of ['items', 'args']) if (Array.isArray(n[k])) n[k].forEach(walk); }; walk(ast); return out; };
  const cellName = n => typeof n === 'object' || (!!absAddr(n) && !(T && T.byKey.has(norm(n))));
  const srcOk = (items, strict) => items.length > 0 && items.every(x => x.kind === 'ref' ? true : x.kind === 'col' ? (strict ? strictCol(x.v) : colOk(x.v)) : !!x.ast && (() => { const ns = exprNames(x.ast), ok1 = n => cellName(n) || (strict ? strictCol(n) : colOk(n)); return (ns.length > 0 || volCall(x.ast)) && (ns.some(ok1) || !strict || !ns.length) && ns.every(n => ok1(n) || ALIASW.includes(norm(n))); })());
  const sheetOk = n => !!wb && wb.sheetIndex(n) >= 0;
  const Tact = T;
  let prevSt = null;
  for (const st of P.steps) {
    if (prevSt && (prevSt.to != null || prevSt.appendTo)) { for (const g of prevSt.names || []) intro.add(norm(g.v)); for (const f of prevSt.fns || []) intro.add(norm(f.name)); }
    prevSt = st;
    if (wb) { const fi = st.from ? wb.sheetIndex(String(st.from.sheet).trim()) : -1; if (st.from && fi < 0) return false; T = fi >= 0 ? table(wb, fi) : Tact; }
    fixTwoTarget(st, wb);
    if (st.values) {
      // değer listesi: hedef gerçek olmalı (sütun harfi / başlık / hücre / var olan sayfa / new); "add some milk to coffee" komut değil
      const V = st.values, lit = x => x.quoted || x.kind === 'num' || x.kind === 'date';
      if (st.valSheet != null && wb && !sheetOk(st.valSheet)) return false;
      const Tt = wb && st.valSheet != null ? table(wb, wb.sheetIndex(st.valSheet)) : T;
      let okT;
      if (st.new) okT = true;
      else if (st.to == null) okT = V.head === 'list' || V.items.every(lit);
      else {
        const raw = String(st.to).trim();
        if (st.toRef != null) okT = !wb || sheetOk(raw);
        else okT = st.toMode === 'col' || st.toMode === 'cell' || !!parseAddrRef(raw) || /^[A-Z]{1,3}$/.test(raw) || (!!Tt && resolveIn(wb, Tt, raw) >= 0) || sheetOk(raw);
      }
      if (!okT) return false;
      continue;
    }
    const nb = st.blocks.length; let strong = 0, weakOk = true, english = true;
    for (const f of st.fns) {
      if (dIdx) { if (!dIdx.has(norm(f.name))) return false; }
      else { if (X.lookupFn(f.name)) return false; if (f.args.length && nb === 1) return false; }
      strong++;
    }
    if (st.impliedStart) { const a = st.conds[0] && st.conds[0].ast; const L = a && a.k === 'cmp' ? a.items[0] : null; if (!L || L.k !== 'name' || !strictCol(L.v)) return false; strong++; }
    for (const b of st.blocks) {
      if (b.kw === 'fn') continue;
      if (b.kw === 'fmt') { if (!st.fmtOnly || st.src.length || st.conds.length || st.rows || (st.fmt && st.fmt.header) || st.here || itSpots(st.text || '').length) strong++; continue; }   // hedefsiz «Ortala» / «Bold» hücre metnidir
      if (b.extra) { if (b.kw !== 'same') strong++; continue; }   // same row tek başına komut yapmaz
      if (b.implied) {
        if (b.kw === 'list') {
          const cs = st.src.filter(x => x.kind !== 'ref'); const pe = st.paint || st.erase;
          // hücre kaynağı (F2:F5 to K1 · K1 * 2 to M1): hedef ya da zincir varsa komuttur
          const cellT = st.to != null || st.new || st.appendTo || st.link || multi;
          if (cs.length < st.src.length && !pe && !cellT) return false;
          if (cs.length && !srcOk(cs, !pe)) return false;
          if (pe || (cs.length < st.src.length && cellT)) strong++;
        }
        if (b.kw === 'if' && !st.impliedStart && st.conds.length) strong++;
        continue;
      }
      if (!CANON.has(fold(b.word)) && !NAMEW.has(fold(b.word))) english = false;
      switch (b.kw) {
        case 'name': case 'link': break;
        case 'unique': case 'sort': case 'top': case 'bottom': {
          if (b.random) { strong++; break; }
          const cs = b.kw === 'unique' ? (st.unique ? st.unique.cols : []) : b.kw === 'sort' ? (st.sort || []).map(x => x.v) : st.top ? [st.top.col] : [];
          if (!cs.every(colOk)) weakOk = false; break;
        }
        case 'apply': if (!st.apply || (dIdx && !dIdx.has(norm(st.apply.name)))) return false; break;
        case 'if': { const a = st.conds[0] && st.conds[0].ast; if (a && (a.k === 'cmp' || a.k === 'and' || a.k === 'or' || a.k === 'not' || a.k === 'call')) strong++; else if (nb === 1) return false; break; }
        case 'color': if (nb === 1 && !multi) return false; strong++; break;
        case 'rows': case 'duplicate': case 'shuffle': strong++; break;
        case 'random': if (b.n != null || st.src.length || st.rnd) strong++; break;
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
        default: if (AGG[b.kw]) {
          const a = st.agg.find(x => x.kind === b.kw);
          if (a && a.items.some(x => x.kind === 'expr' && /^\(/.test(x.v))) return false;   // SUM(A1:A3) · TOPLA(A1): Excel formülü, komut değil
          if (a && a.items.length) { if (srcOk(a.items, false)) strong++; else weakOk = false; }
        }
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
// özet formüllerini tablonun yeni veri satırlarına genişletir. Yalnız BÜTÜN veri satırlarını kapsayan özet yenilenir
// (aralığı ilk veri satırından son veri satırına — ya da ekleme öncesi son satıra, prevLast — kadar); seçili satırlı / açık listeli özet korunur.
function refreshSummaries(wb, si, prevLast) {
  const T = table(wb, si); if (!T.rows.length) return;
  const a = T.rows[0] + 1, b = T.rows[T.rows.length - 1] + 1;
  for (const [r, m] of T.summary) for (const [c, fn] of m) {
    if (/\*$/.test(fn)) continue;
    const cell = wb.cell(si, r, c); if (!cell || !cell.f) continue;
    const q = /\(\$?[A-Z]{1,3}\$?(\d+):\$?[A-Z]{1,3}\$?(\d+)/.exec(cell.f); if (!q) continue;
    const s0 = +q[1], e0 = +q[2];
    if (s0 !== a || !(e0 === b || (prevLast != null && e0 === prevLast + 1))) continue;
    const L = X.colName(c);
    const f = SUMRE.test(cell.f) ? `${fn}(${L}${a}:${L}${b})` : cell.f.replace(/(\$?[A-Z]{1,3}\$?)(\d+)(:\$?[A-Z]{1,3}\$?)(\d+)/g, (x, p1, n1, p2, n2) => +n1 === s0 && +n2 === e0 ? p1 + a + p2 + b : x);
    if (cell.f !== f) wb.patchCell(si, r, c, { f });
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
  if (sumRows.length) refreshSummaries(wb, ti, lastData);
  // tablonun veri satırlarını kapsayan canlı kurallar (rule …) yeni satırlara da uzar
  if (lastData >= 0 && out.rows.length) { const nl = Math.max(...out.rows); if (nl > lastData) for (const ru of wb.sheets[ti].cf) if (ru.range && ru.range.r2 === lastData && ru.range.r1 <= lastData && ru.range.r1 >= T.start && ru.live) { wb.snapSheet(ti); ru.range.r2 = nl; wb.sheets[ti]._cfCache = null; } }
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
    const hdrDel = !!sh.filter && isDel(sh.filter.r1);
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
    // süzgecin başlık satırı silindiyse süzgeç kalkar, gizlediği satırlar görünür (alttaki veri satırı ▾'li başlık olmasın)
    if (sh.filter && (hdrDel || !adj(sh.filter))) { sh.filter = null; sh.filterR = new Set(); }
    XM.remapTables(sh, 'r', p => isDel(p) ? null : nr(p));   // adlı tablolar: konum / boyut / süzgeçte gizli satırlar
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
  env.aggRows = rows;   // def içindeki sütun özeti: adımın satırları
  const comp = compileDef(env, fi.d);
  if (comp.aggOnly && !fi.args.length) {
    // yalnız sütun özeti (def Aralik(Tutar): return max(Tutar) - min(Tutar)): tek değer, sütunun ilk satırına (her satıra aynı sayı yazılmaz)
    const tc = fi.col, r0 = rows[0];
    if (r0 == null) { ctx.res.messages.push(`${fi.name}: çalışacak satır yok.`); return { changed: [], mode: null }; }
    env.ops = 0; let v; try { v = normOut(comp.run(null, r0, 0)); } catch (e) { if (e instanceof RtErr) v = e; else throw e; }
    const old = wb.value(si, r0, tc), c0 = wb.cell(si, r0, tc), tpl = translateFn(env, comp, null);
    let mode = 'value', f0 = null;
    if (tpl && typeof v === 'number') { f0 = render(tpl, r0); wb.setCell(si, r0, tc, { f: f0, s: c0 ? c0.s : null }); wb.recalc(); if (same(wb.value(si, r0, tc), v)) mode = 'formula'; else f0 = null; }
    if (mode === 'value') { wb.setCell(si, r0, tc, { v: v instanceof RtErr ? v.code : v, s: c0 ? c0.s : null }); wb.recalc(); }
    ctx.res.messages.push(`${fi.name}: sütun özeti tek değer, ${X.addr(r0, tc)} hücresine ${mode === 'formula' ? 'formül yazıldı (=' + X.toDisplay(f0) + ')' : 'değer yazıldı'}` + (v instanceof RtErr ? ` (${v.code}: ${v.msg})` : '') + (env.aggNotes && env.aggNotes.size ? '; ' + [...env.aggNotes].join('; ') : '') + `. Başka yere: ${fi.name}() to K1.`);
    return { changed: same(old, wb.value(si, r0, tc)) ? [] : [r0], mode, formula: f0, errors: v instanceof RtErr ? 1 : 0 };
  }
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
  if (env.aggNotes && env.aggNotes.size) msg += '; ' + [...env.aggNotes].join('; ');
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
// başka sayfada (from Sayfa2 · Sayfa2!F2) yapılan işin iletisine sayfa adı eklenir
const onSheet = (ctx, si) => ctx.home != null && si !== ctx.home ? `«${ctx.wb.sheets[si].name}» sayfasında ` : '';
function doColor(ctx, si, st, fis, rows, cc) {
  const wb = ctx.wb, mode = st.color.mode || (fis.length ? 'cell' : 'row');
  let cols;
  if (mode === 'cell') {
    cols = fis.length ? fis.map(f => f.col) : [...new Set(cc.flatMap(c => [...c.cols]))];
    if (!cols.length) fail('`color … cell`: hangi sütun? Bir fonksiyon (D() color red) ya da if koşulu verin');
  } else cols = table(wb, si).cols.map(c => c.index);
  if (st.colorRules && st.colorRules.some(c => c.cond || c.cols)) {
    // to Sayfa / new ile renk zinciri: koşul satır satır; value = fonksiyonun yazdığı değer (fonksiyonsuzda ilk kaynak sütun), fonksiyon adı = onun sütunu
    const T = table(wb, si), env = makeEnv(wb, si, ctx.D, T), parts = [];
    env.alias = fis.length ? new Map(ALIASW.filter(k => !T.byKey.has(k)).map(k => [k, fis[0].col])) : valueAlias(wb, T, st, st.src).map;
    for (const rl of st.colorRules) {
      const cs = rl.cols ? rl.cols.map(v => mustCol(wb, T, v, '`color ' + rl.value + '`')) : cols;
      const f = rl.cond ? compileRowExpr(env, rl.cond.ast, '`' + rl.cond.word + '`').f : null; let n = 0;
      for (const r of rows) { if (f) { env.ops = 0; let ok; try { ok = truthy(f({ r, depth: 0 })); } catch (e) { if (e instanceof RtErr) ok = false; else throw e; } if (!ok) continue; } for (const c of cs) wb.setStyle(si, r, c, { bg: rl.hex }); n++; }
      parts.push(`${rl.value}${rl.cond ? ' (' + rl.cond.word + ' ' + rl.cond.src + ')' : ''}: ${n} satır`);
    }
    ctx.res.messages.push(`${onSheet(ctx, si)}Renk: ${parts.join('; ')}.`); return;
  }
  if (!st.color.keep) for (const r of rows) for (const c of cols) wb.setStyle(si, r, c, { bg: st.color.hex });
  if (ctx.fmtCells) { const T = table(wb, si), cells = []; for (const r of rows) for (const c of cols) cells.push([r, c]); fmtCollect(ctx, si, T, cells, cols, rows.length !== T.rows.length || !!st.rows); }
  ctx.res.messages.push(rows.length ? `${onSheet(ctx, si)}${rows.length} satır ${st.color.hex ? 'boyandı (' + st.color.value + ')' : 'rengi kaldırıldı'}${mode === 'cell' ? ' — yalnız ' + cols.map(c => X.colName(c)).join(', ') + ' hücreleri' : ''}.` : 'Boyanacak satır yok.');
}
// yalnız yazılan sütun / hücre boyanır: F (sütunun veri hücreleri) · F2 · F2:F5 · B2:D4 · B:D · Tarih
// koşul / rows / zincir varsa: sütunda yalnız uyan satırlar, adreste yalnız uyan satırdaki hücreler
// koşulda value / öznesiz karşılaştırma ya da renk zinciri (… red when > 100 color green): koşul HÜCRE HÜCRE, value = boyanacak hücrenin kendi değeri
// (color them red if > 100 · color I2:I4 red when > 100 color green when not (> 100)); tablonun dışındaki hücreler de (önceki adımın yazdığı I2, K6:K8) olur
const astHasValue = ast => { let hit = false; walkExpr(ast, n => { if (n.k === 'name' && ALIASW.includes(norm(n.v))) hit = true; }); return hit; };
async function paintCells(ctx, si, st, T, rec) {
  const wb = ctx.wb;
  let rows;
  if (st.rows) rows = applyRows(T, st.rows);
  else if (!st.all && ctx.chain) rows = ctx.chain.filter(r => T.rowSet.has(r));
  else rows = T.rows.slice();
  if (st.choose) { const ch = await doChoose(ctx, st, si, T, rows); rows = ch.rows; rec.term = ch.term; }
  const colsOf = st.src.filter(x => x.kind === 'col').map(x => resolveIn(wb, T, x.v)).filter(c => c >= 0);
  rows = await postFilters(ctx, st, si, T, rows, colsOf);
  const rowSet = new Set(rows), top = T.cols.length ? (T.hr >= 0 ? T.hr : T.start) : Infinity, inTab = r => r >= top && r <= T.last;
  const seen = new Set(), cands = [], parts = [];
  const add = (r, c) => { const k = r + ',' + c; if (seen.has(k)) return; seen.add(k); cands.push([r, c]); };
  for (const x of st.src) {
    const n0 = cands.length;
    if (x.kind === 'ref' && !(x.ref.r1 === x.ref.r2 && x.ref.c1 === x.ref.c2 && T.byKey.has(norm(x.v)))) {
      const f = x.ref;
      if (f.r1 == null) { for (let c = f.c1; c <= f.c2; c++) for (const r of rows) add(r, c); }
      else for (let r = f.r1; r <= f.r2; r++) { if (inTab(r) && !rowSet.has(r)) continue; for (let c = f.c1; c <= f.c2; c++) add(r, c); }
      if (cands.length - n0 > 200000) fail(`\`${x.v}\` çok büyük bir aralık; daha küçük bir aralık yazın`);
    } else { const c = mustCol(wb, T, x.v, '`color`'); for (const r of rows) add(r, c); }
    parts.push(x.v);
  }
  const env = makeEnv(wb, si, ctx.D, T); env.alias = valueAlias(wb, T, st, st.src.filter(x => x.kind === 'col')).map;
  const own = fr => readCell(wb, si, fr.r, fr.c); env.virt = new Map(ALIASW.filter(k => !T.byKey.has(k)).map(k => [k, own]));
  const conds = st.conds.map(c => compileRowExpr(env, c.ast, '`if`').f);
  const R = st.paintMulti ? st.paintMulti.rules.map(rl => ({ rl, f: rl.cond ? compileRowExpr(env, rl.cond.ast, '`' + rl.cond.word + '`').f : null, n: 0 }))
    : [{ rl: { value: st.color.value, hex: st.color.hex, keep: st.color.keep }, f: null, n: 0 }];
  const test = (fs, r, c) => { env.ops = 0; try { for (const f of fs) if (!truthy(f({ r, c, depth: 0 }))) return false; return true; } catch (e) { if (e instanceof RtErr) return false; throw e; } };
  const cells = [], done = new Set();
  for (const [r, c] of cands) {
    if (!test(conds, r, c)) continue;
    for (const q of R) { if (q.f && !test([q.f], r, c)) continue; if (!q.rl.keep) wb.setStyle(si, r, c, { bg: q.rl.hex }); q.n++; const k = r + ',' + c; if (!done.has(k)) { done.add(k); cells.push([r, c]); } }
  }
  const rws = [...new Set(cells.map(x => x[0]))].sort((a, b) => a - b);
  rec.kind = 'color'; rec.rows = rws.map(r => r + 1); rec.count = cells.length; rec.cells = cells;
  fmtCollect(ctx, si, T, cells, [], true);
  ctx.chain = rws.filter(r => T.rowSet.has(r));
  const say = q => `${q.n} hücre ${q.rl.hex ? 'boyandı (' + q.rl.value + ')' : 'rengi kaldırıldı'}`;
  ctx.res.messages.push(cells.length ? `${onSheet(ctx, si)}${parts.join(', ')}: ${R.length > 1 ? 'boyandı → ' + R.filter(q => q.n).map(q => (q.rl.hex ? q.rl.value : 'renksiz') + ' ' + q.n).join(', ') + ' hücre' : say(R[0])}.` : 'Boyanacak hücre yok (koşula uyan hücre yok).');
}
async function doPaint(ctx, si, st, T, rec) {
  const wb = ctx.wb;
  if (st.paintMulti || st.conds.some(c => c.ast && astHasValue(c.ast))) return paintCells(ctx, si, st, T, rec);
  const scoped = !!(st.rows || st.conds.length || st.choose || st.unique || st.sort || st.top || st.random || st.pick || st.pickAsk || (!st.all && ctx.chain));
  let rows;
  if (st.rows) rows = applyRows(T, st.rows);
  else if (!st.all && ctx.chain) rows = ctx.chain.filter(r => T.rowSet.has(r));
  else rows = T.rows.slice();
  if (st.choose) { const ch = await doChoose(ctx, st, si, T, rows); rows = ch.rows; rec.term = ch.term; }
  const condEnv = makeEnv(wb, si, ctx.D, T); condEnv.alias = valueAlias(wb, T, st, st.src.filter(x => x.kind === 'col')).map;
  rows = filterRows(condEnv, st.conds.map(c => compileRowExpr(condEnv, c.ast, '`if`')), rows);
  const colsOf = st.src.filter(x => x.kind === 'col').map(x => resolveIn(wb, T, x.v)).filter(c => c >= 0);
  rows = await postFilters(ctx, st, si, T, rows, colsOf);
  const rowSet = new Set(rows), seen = new Set(), cells = [], parts = [];
  const add = (r, c) => { const k = r + ',' + c; if (seen.has(k)) return; seen.add(k); cells.push([r, c]); };
  for (const x of st.src) {
    const n0 = cells.length;
    if (x.kind === 'ref' && !(x.ref.r1 === x.ref.r2 && x.ref.c1 === x.ref.c2 && T.byKey.has(norm(x.v)))) {
      const f = x.ref;
      if (f.r1 == null) { for (let c = f.c1; c <= f.c2; c++) for (const r of rows) add(r, c); }
      else for (let r = f.r1; r <= f.r2; r++) { if (scoped && !rowSet.has(r)) continue; for (let c = f.c1; c <= f.c2; c++) add(r, c); }
      if (cells.length - n0 > 200000) fail(`\`${x.v}\` çok büyük bir aralık; daha küçük bir aralık yazın`);
    } else {
      const c = mustCol(wb, T, x.v, '`color`');
      for (const r of rows) add(r, c);
    }
    parts.push(x.v);
  }
  if (!st.color.keep) for (const [r, c] of cells) wb.setStyle(si, r, c, { bg: st.color.hex });
  if (ctx.fmtCells) {
    // biçimde başlık yalnız bütün satırlar seçiliyse girer: önceki adımın zinciri bütün satırlarsa (bold B then not bold B) kapsam daralmamıştır
    const fs = !!(st.rows || st.conds.length || st.choose || st.unique || st.sort || st.top || st.random || st.pick || st.pickAsk || st.except) || rows.length !== T.rows.length;
    const cols = []; for (const x of st.src) { if (x.kind === 'ref' && !(x.ref.r1 === x.ref.r2 && x.ref.c1 === x.ref.c2 && T.byKey.has(norm(x.v)))) { if (x.ref.r1 == null) for (let c = x.ref.c1; c <= x.ref.c2; c++) cols.push(c); } else { const c = resolveIn(wb, T, x.v); if (c >= 0) cols.push(c); } } fmtCollect(ctx, si, T, cells, cols, fs); }
  const rws = [...new Set(cells.map(x => x[0]))].sort((a, b) => a - b);
  rec.kind = 'color'; rec.rows = rws.map(r => r + 1); rec.count = cells.length; rec.cells = cells;
  ctx.chain = rws.filter(r => T.rowSet.has(r));
  ctx.res.messages.push(cells.length ? `${onSheet(ctx, si)}${parts.join(', ')}: ${cells.length} hücre ${st.color.hex ? 'boyandı (' + st.color.value + ')' : 'rengi kaldırıldı'}.` : 'Boyanacak hücre yok (koşula uyan satır yok).');
}
// del K and L → sütunlar kaldırılır (sağdakiler sola kayar) · del F2 / F2:F5 → hücre içeriği + biçimi gider (normal boş hücre)
// clear K → K'nin veri hücreleri boşalır, sütun kalır · koşul / rows / zincir varsa sütun kaldırılmaz, yalnız uyan satırlardaki hücreler boşalır
async function doErase(ctx, si, st, T, rec) {
  const wb = ctx.wb;
  const scoped = !!(st.rows || st.conds.length || st.choose || st.unique || st.sort || st.top || st.random || st.pick || st.pickAsk || (!st.all && ctx.chain));
  let rows;
  if (st.rows) rows = applyRows(T, st.rows);
  else if (!st.all && ctx.chain) rows = ctx.chain.filter(r => T.rowSet.has(r));
  else rows = T.rows.slice();
  if (st.choose) { const ch = await doChoose(ctx, st, si, T, rows); rows = ch.rows; rec.term = ch.term; }
  const condEnv = makeEnv(wb, si, ctx.D, T); condEnv.alias = valueAlias(wb, T, st, st.src.filter(x => x.kind === 'col')).map;
  rows = filterRows(condEnv, st.conds.map(c => compileRowExpr(condEnv, c.ast, '`if`')), rows);
  rows = await postFilters(ctx, st, si, T, rows, st.src.filter(x => x.kind === 'col').map(x => resolveIn(wb, T, x.v)).filter(c => c >= 0));
  const rowSet = new Set(rows), seen = new Set(), cells = [], dropCols = new Set(), parts = [], areas = [];
  const add = (r, c) => { const k = r + ',' + c; if (seen.has(k)) return; seen.add(k); cells.push([r, c]); };
  const wholeCol = !scoped && !st.clearOnly;
  for (const x of st.src) {
    let c1, c2, r1 = null, r2 = null;
    if (x.kind === 'ref' && !(x.ref.r1 === x.ref.r2 && x.ref.c1 === x.ref.c2 && T.byKey.has(norm(x.v)))) ({ c1, c2, r1, r2 } = x.ref);
    else c1 = c2 = mustCol(wb, T, x.v, '`del`');
    if (r1 == null) { for (let c = c1; c <= c2; c++) { if (wholeCol) dropCols.add(c); else for (const r of rows) add(r, c); } }
    else { for (let r = r1; r <= r2; r++) { if (scoped && !rowSet.has(r)) continue; for (let c = c1; c <= c2; c++) add(r, c); } if (!scoped) areas.push({ r1, c1, r2, c2 }); }
    if (cells.length > 200000) fail(`\`${x.v}\` çok büyük bir aralık; daha küçük bir aralık yazın`);
    parts.push(x.v);
  }
  // del: içerik + biçim gider, hücre normale döner (renk, kenarlık, kalın); alanın tamamen kapsadığı kural / açılır liste / birleşim ve
  // başlığı silinen süzgeç de kalkar (wb.clearArea). clear: yalnız içerik, biçim kalır.
  const fmt = !st.clearOnly; let n = 0;
  for (const [r, c] of cells) { if (dropCols.has(c)) continue; const old = wb.cell(si, r, c); if (old && (old.v != null || old.f != null || (fmt && old.s))) { wb.patchCell(si, r, c, fmt ? { v: null, f: null, s: null } : { v: null, f: null }); n++; } }
  if (fmt && areas.length && typeof wb.clearArea === 'function') wb.clearArea(si, areas, { mode: 'all' });
  const drops = [...dropCols].sort((a, b) => b - a);
  const labels = drops.slice().reverse().map(c => { const h = colLabel(T, c), L = X.colName(c); return h && h !== L ? `${L} (${h})` : L; });
  for (const c of drops) wb.shift(si, 'c', c, -1);
  wb.recalc();
  rec.kind = 'del'; rec.mode = drops.length ? 'column' : 'cells'; rec.columns = drops.map(c => X.colName(c)); rec.cells = cells; rec.count = cells.length;
  rec.rows = [...new Set(cells.map(x => x[0]))].sort((a, b) => a - b).map(r => r + 1);
  ctx.chain = null;
  const msg = [];
  if (drops.length) msg.push(`${drops.length === 1 ? 'Sütun' : drops.length + ' sütun'} silindi: ${labels.join(', ')}; sağdaki sütunlar sola kaydı (geri almak için Ctrl+Z; yalnız içeriği boşaltmak için clear ${parts[0]}).`);
  if (cells.length) msg.push(`${parts.filter(v => !wholeCol || cellRefOf(v) && cellRefOf(v).r1 != null).join(', ') || parts.join(', ')}: ${n} hücre boşaltıldı${n < cells.length ? ` (${cells.length - n} hücre zaten boştu)` : ''}.`);
  if (!msg.length) msg.push('Silinecek hücre yok (koşula uyan satır yok).');
  const os = onSheet(ctx, si), mj = msg.join(' ');
  ctx.res.messages.push(os ? os + (/^(Sütun|Silinecek)/.test(mj) ? mj.charAt(0).toLocaleLowerCase('tr-TR') + mj.slice(1) : mj) : mj);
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
// ---------- özet (sum / avg / count / min / max): hedefli, koşullu, aralık / ifade kaynaklı ----------
// Formül seçimi: süzgeç yoksa SUM(F2:F15) · yalnız basit koşul (and + karşılaştırma) varsa SUMIFS / AVERAGEIFS / COUNTIFS / MINIFS / MAXIFS ·
// rows / top / choose / zincir / karmaşık koşul varsa açık hücre listesi SUM(F3,F5:F7). Yazıldıktan sonra JS değeriyle doğrulanır.
const R1Of = T => T.rows.length ? T.rows[0] + 1 : -1, R2Of = T => T.rows.length ? T.rows[T.rows.length - 1] + 1 : -1;
const AGG_IFS = { sum: 'SUMIFS', avg: 'AVERAGEIFS', count: 'COUNTIFS', min: 'MINIFS', max: 'MAXIFS' };
function aggJS(kind, vals) {
  for (const v of vals) { if (v instanceof RtErr) return { err: v.code }; if (X.isErr(v)) return { err: v.code }; }
  const nums = vals.filter(v => typeof v === 'number');
  switch (kind) {
    case 'sum': return cleanNum(nums.reduce((a, b) => a + b, 0));
    case 'avg': return nums.length ? cleanNum(nums.reduce((a, b) => a + b, 0) / nums.length) : { err: '#DIV/0!' };
    case 'count': return vals.filter(v => v != null && v !== '').length;
    case 'min': return nums.length ? Math.min(...nums) : 0;
    case 'max': return nums.length ? Math.max(...nums) : 0;
  }
  return null;
}
// koşul → ölçüt çiftleri [{ c, crit }] (yalnız `and` ile bağlı basit karşılaştırmalar); çevrilemezse null
function condCriteria(wb, T, ast, alias) {
  const out = [], parts = [];
  const flat = n => { if (n.k === 'and') { flat(n.a); flat(n.b); } else parts.push(n); };
  flat(ast);
  const colOfN = n => { if (!n || n.k !== 'name' || n.range) return -1; const c = resolveIn(wb, T, n.v); if (c >= 0) return c; return alias && alias.has(norm(n.v)) ? alias.get(norm(n.v)) : -1; };
  const FLIP = { '>': '<', '<': '>', '>=': '<=', '<=': '>=', '==': '==', '!=': '!=' };
  const esc = s => String(s).replace(/[~*?]/g, '~$&').replace(/"/g, '""');
  const lit = (n, c) => {
    if (n.k === 'num') return { num: n.v };
    if (n.k === 'neg' && n.a.k === 'num') return { num: -n.a.v };
    if (n.k === 'const') return typeof n.v === 'boolean' ? { bool: n.v } : null;
    if (n.k === 'str') { const d = dateLike(n.v); if (d && !d.time && (colType(wb, T, c) === 'date' || /^\d{1,2}[./]\d{1,2}[./]\d{4}$|^\d{4}-\d{2}-\d{2}$/.test(n.v.trim()))) return { date: d.v }; if (X.parseNumLoose(n.v) != null) return null; return { str: n.v }; }
    if (n.k === 'name' && !n.range && resolveIn(wb, T, n.v) < 0) { const a = absAddr(n.v); if (a) return { cell: '$' + X.colName(a.c) + '$' + (a.r + 1) }; }
    return null;
  };
  for (const p of parts) {
    if (p.k !== 'cmp') return null;
    for (let i = 0; i < p.ops.length; i++) {
      let op = p.ops[i], A = p.items[i], B = p.items[i + 1];
      if (op === 'in' || op === 'notin') return null;
      let c = colOfN(A), L;
      if (c >= 0) L = lit(B, c); else { c = colOfN(B); if (c < 0) return null; L = lit(A, c); op = FLIP[op]; }
      if (!L) return null;
      const xo = op === '==' ? '=' : op === '!=' ? '<>' : op;
      let crit;
      if (L.num != null) crit = op === '==' ? numStr(L.num) : `"${xo}${numStr(L.num)}"`;
      else if (L.bool != null) crit = op === '==' ? (L.bool ? 'TRUE' : 'FALSE') : `"${xo}${L.bool ? 'TRUE' : 'FALSE'}"`;
      else if (L.date != null) { const dt = X.serialToDate(L.date), D = `DATE(${dt.getUTCFullYear()},${dt.getUTCMonth() + 1},${dt.getUTCDate()})`; crit = op === '==' ? D : `"${xo}"&${D}`; }
      else if (L.cell) crit = `"${xo}"&${L.cell}`;
      else { if (op !== '==' && op !== '!=') return null; crit = `"${xo}${esc(L.str)}"`; }
      out.push({ c, crit });
    }
  }
  return out.length ? out : null;
}
async function doAggStep(ctx, st, rec, T) {
  const wb = ctx.wb, si = ctx.si, res = ctx.res, A0 = st.agg[0];
  const W0 = '`' + A0.word + '`';
  if (st.src.length) fail(`${W0} özeti ile kaynak (${st.src.map(x => x.v).join(', ')}) aynı adımda olmaz; özetlenecek sütunu ${A0.word} sonrasına yazın (${A0.word} ${st.src[0].v}) ya da ayrı adım yazın (list … then ${A0.word} …)`);
  const bad = [st.append && '`append ' + st.append + '`', st.del && '`del`', st.move && '`move`', st.apply && '`apply`', st.sameRow && '`same row`', (st.wot || st.only) && '`wot` / `only`', (st.copy || st.duplicate) && '`copy all`'].filter(Boolean);
  if (bad.length) fail(`${W0} özeti ${bad.join(', ')} ile birlikte kullanılmaz`);
  const tg = resolveTarget(ctx, st);
  if (tg && tg.kind === 'sheet') { const k = wb.sheetIndex(tg.name); if (k === si) fail('`to`: hedef sayfa etkin sayfanın kendisi olamaz; hücre yazın (ör. to K1)'); }
  const names = st.names ? st.names.map(g => g.v) : null;
  const items = []; for (const a of st.agg) { if (!a.items.length) fail(`\`${a.word}\`: hangi sütun? (ör. ${a.word} Tutar · ${a.word} F2:F15 · ${a.word} Adet * Fiyat)`); for (const x of a.items) items.push({ a, x }); }
  if (names && names.length > items.length) fail(`\`name\`: ${names.length} başlık yazılmış ama ${items.length} özet var`);
  const scopeW = [st.rows && 'rows', st.choose && 'choose', st.pick && 'choose 1,3', st.pickAsk && 'choose', st.top && st.top.dir, st.random && 'random', st.unique && 'unique'].filter(Boolean);
  const chained = !st.all && !!ctx.chain;
  const env = makeEnv(wb, si, ctx.D, T);
  const condSrc = st.conds.map(c => c.src).join(' and ');
  const plans = [];
  for (const { a, x } of items) {
    const kind = a.kind, FN = AGG[kind][0];
    // 1) blok: özetlenecek hücreler (sütun: tablonun veri satırları · aralık: yazılan satırlar · ifade: aralığı ya da tablo satırları)
    let blockRows, c1, c2, exprF = null, exprAst = null, isRef = false;
    if (x.kind === 'col') { c1 = c2 = mustCol(wb, T, x.v, '`' + a.word + '`'); if (!T.rows.length) fail(`\`${a.word}\`: özetlenecek veri satırı yok`); blockRows = T.rows.slice(); }
    else if (x.kind === 'ref') {
      isRef = true; c1 = x.ref.c1; c2 = x.ref.c2;
      if (st.rows) fail(`\`rows\` ile hücre aralığı (${x.v}) birlikte yazılmaz; aralık satırları zaten belirler`);
      if (x.ref.r1 == null) { if (!T.rows.length) fail(`\`${a.word}\`: özetlenecek veri satırı yok`); blockRows = T.rows.slice(); }
      else { blockRows = []; const last = Math.max(wb.dims(si).rows - 1, x.ref.r1); for (let r = x.ref.r1; r <= Math.min(x.ref.r2, last); r++) blockRows.push(r); if (blockRows.length > 200000) fail(`\`${x.v}\` çok büyük bir aralık`); }
    } else {
      if (!x.ast) fail('Özet ifadesi okunamadı: ' + x.v);
      const inf = exprInfo(wb, T, x.ast);
      const spans = [...new Set(inf.ranges.map(g => g.r1 + ':' + g.r2))];
      if (spans.length > 1) fail(`\`${x.v}\`: ifadedeki aralıklar aynı satırları kapsamalı`);
      if (inf.ranges.length) { if (st.rows) fail('`rows` ile hücre aralığı birlikte yazılmaz'); const g = inf.ranges[0]; blockRows = []; for (let r = g.r1; r <= g.r2; r++) blockRows.push(r); isRef = true; }
      else { if (!inf.cols.length) fail(`\`${x.v}\` tek bir değer; özet için sütun ya da aralık yazın (ör. ${a.word} Adet * Fiyat)`); if (!T.rows.length) fail(`\`${a.word}\`: özetlenecek veri satırı yok`); blockRows = T.rows.slice(); }
      exprAst = x.ast; exprF = compileRowExpr(env, x.ast, `\`${x.v}\``).f;
    }
    // 2) kapsam: rows → zincir → choose → koşul → unique / sort / top / choose 1,3
    let rows = blockRows;
    if (st.rows) rows = applyRows(T, st.rows);
    else if (chained && !isRef) rows = rows.filter(r => ctx.chain.includes(r));
    if (st.choose) { const ch = await doChoose(ctx, st, si, T, rows); rows = ch.rows; rec.term = ch.term; }
    const al = valueAlias(wb, T, st, [x.kind === 'col' ? x : x.kind === 'ref' ? x : { kind: 'expr', ast: x.ast }]);
    const cenv = makeEnv(wb, si, ctx.D, T); cenv.alias = al.map;
    rows = filterRows(cenv, st.conds.map(c => compileRowExpr(cenv, c.ast, '`if`')), rows);
    rows = await postFilters(ctx, st, si, T, rows, [c1 != null ? c1 : -1].filter(c => c >= 0));
    // 3) değerler ve JS sonucu
    const vals = [], cells = [];
    for (const r of rows) {
      if (exprF) { env.ops = 0; let v; try { v = normOut(exprF({ r, depth: 0 })); } catch (e) { if (e instanceof RtErr) v = e; else throw e; } vals.push(v); }
      else for (let c = c1; c <= c2; c++) { vals.push(wb.value(si, r, c)); cells.push([r, c]); }
    }
    const want = aggJS(kind, vals);
    const contiguous = blockRows.length === blockRows[blockRows.length - 1] - blockRows[0] + 1;
    const full = !scopeW.length && !(chained && !isRef) && rows.length === blockRows.length && contiguous && !st.conds.length;
    const R1 = blockRows[0] + 1, R2 = blockRows[blockRows.length - 1] + 1;
    const rng = (p, a1, a2) => p + X.colName(a1) + R1 + ':' + X.colName(a2) + R2;
    let fx = null, alt = null, how;
    const listF = p => { if (!cells.length) return null; const t = cellsText(cells, p).replace(/, /g, ','); const f = `${FN}(${t})`; return f.length > 8000 ? null : f; };
    if (exprF) {
      // ifade: yalnız süzgeçsiz toplam SUMPRODUCT olur; diğerleri değer
      let tpl = null; try { tpl = trExpr(env, exprAst, { vars: new Map(), stack: new Set(), row: true }); } catch (e) { if (!(e instanceof Untr)) throw e; }
      if (kind === 'sum' && full && tpl && contiguous) { fx = p => 'SUMPRODUCT(' + tpl.p.map(q => typeof q === 'string' ? q : q.abs ? absTok(q, p) : p + X.colName(q.c) + R1 + ':' + X.colName(q.c) + R2).join('') + ')'; how = 'ifade'; }
      else how = 'değer';
    } else if (full) { fx = p => `${FN}(${rng(p, c1, c2)})`; how = 'aralık'; }
    else if (st.conds.length && !scopeW.length && !(chained && !isRef) && contiguous && c1 === c2) {
      const cr = st.conds.every(c => c.ast) ? condCriteria(wb, T, st.conds.length === 1 ? st.conds[0].ast : st.conds.map(c => c.ast).reduce((x1, x2) => ({ k: 'and', a: x1, b: x2 })), al.map) : null;
      if (cr) {
        const crs = p => cr.map(q => `${p}${X.colName(q.c)}${R1}:${X.colName(q.c)}${R2},${q.crit}`).join(',');
        fx = kind === 'count' ? p => `COUNTIFS(${rng(p, c1, c1)},"<>",${crs(p)})` : p => `${AGG_IFS[kind]}(${rng(p, c1, c1)},${crs(p)})`;
        alt = p => listF(p); how = 'koşul';
      } else { fx = p => listF(p); how = 'liste'; }
    } else { fx = p => listF(p); how = 'liste'; }
    if (fx && how === 'liste' && !cells.length) fx = null;   // uyan hücre yok ve koşul formüle çevrilemiyor: değer yazılır
    if (fx && how !== 'aralık' && how !== 'ifade' && how !== 'koşul' && !listF('')) fx = null;
    if (!fx) how = exprF ? 'değer' : how === 'liste' ? 'boş' : how;
    const first = cells.length ? wb.cell(si, cells[0][0], cells[0][1]) : (exprF ? null : wb.cell(si, blockRows[0], c1));
    const nf = kind !== 'count' && first && first.s && first.s.nf ? first.s.nf : null;
    const lbl = AGG[kind][1] + ' ' + (x.kind === 'col' ? colLabel(T, c1) : x.v);
    plans.push({ a, x, kind, FN, fx, alt, how, want, nf, rows, cells, label: lbl, c1, R2, blockRows, isRef, expr: !!exprF });
  }
  const fmtW = w => w && w.err ? w.err : X.formatValue(w);
  const fixedList = !!(st.conds.length || st.top || st.random || st.unique || st.pick || st.pickAsk || st.choose || chained);
  const say = (p, at, f) => `${p.label}${condSrc && (p.how === 'koşul' || p.how === 'liste' || p.how === 'boş') ? ' (' + condSrc + ')' : ''} → ${at}: ${f ? '=' + X.toDisplay(f) + ' = ' : ''}${fmtW(p.want)}` +
    (p.how === 'değer' ? ' (ifade özeti formüle çevrilmedi; değer yazıldı)' : p.how === 'boş' ? ' (uyan satır yok; değer yazıldı)' : p.how === 'liste' && fixedList && f ? ' (seçilen hücreler formüle tek tek yazıldı; satırlar değişirse yeniden çalıştırın)' : '');
  const preOf = ti => ti === si ? '' : quoteSheet(wb.sheets[si].name) + '!';
  const cellOf = p => ({ v: p.want && p.want.err ? p.want.err : p.want, s: p.nf ? { nf: p.nf } : {}, fx: p.fx ? ti => p.fx(preOf(ti)) : null, alt: p.alt ? (ti => p.alt(preOf(ti))) : null, want: p.want });
  rec.kind = 'agg'; rec.cells = []; rec.rows = plans[0].rows.map(r => r + 1); rec.count = plans[0].rows.length;
  if (tg) {
    // hedef: hücre (K1) · sütun (K: başlık + altına) · başka sayfa (Sayfa2!B2) · sayfa (Rapor) · new
    const outs = plans.map(p => ({ kind: 'agg', header: p.label }));
    const st2 = Object.assign({}, st, { link: false });
    const n0 = res.messages.length;
    await placeOut(ctx, st2, tg, [plans[0].rows[0] != null ? plans[0].rows[0] : 0], T, outs, [plans.map(cellOf)], names, () => null, rec);
    rec.kind = 'agg';
    const ti = tg.kind === 'sheet' || tg.kind === 'new' ? wb.sheetIndex(rec.target) : tg.si;
    const msg = plans.map((p, j) => { const at = rec.cells[j]; const cl = at ? wb.cell(ti, at[0], at[1]) : null; return say(p, at ? (ti !== ctx.si ? '«' + wb.sheets[ti].name + '» ' : '') + X.addr(at[0], at[1]) : '?', cl && cl.f); });
    res.messages.splice(n0, 0, msg.join(' · ') + '.');
    ctx.chain = plans[0].rows; res.steps.push(rec); return;
  }
  // hedefsiz: sütun özeti tablonun altındaki özet satırına; aralık özeti aralığın hemen altına; ifade için hedef gerekir
  for (let j = 0; j < plans.length; j++) {
    const p = plans[j], lab = names && names[j] != null ? names[j] : null;
    if (p.expr && !p.isRef) fail(`\`${p.a.word} ${p.x.v}\`: ifade özetinin yeri yok; hedef yazın (ör. ${p.a.word} ${p.x.v} to K1)`);
    if (p.x.kind === 'ref' || p.isRef) {
      const r = p.blockRows[p.blockRows.length - 1] + 1;
      const n0 = res.messages.length, rc = { cells: [] };
      await placeOut(ctx, Object.assign({}, st, { link: false, names: null, appendTo: false }), { kind: 'cell', si, r, c: p.c1 }, [0], T, [{ kind: 'agg', header: p.label }], [[cellOf(p)]], lab ? [lab] : null, () => null, rc);
      const at = rc.cells[0], cl = wb.cell(si, at[0], at[1]);
      res.messages.splice(n0, res.messages.length - n0, say(p, X.addr(at[0], at[1]), cl && cl.f) + '.');
      rec.cells.push(...rc.cells); continue;
    }
    const Tn = table(wb, si), c = p.c1, cx = cellOf(p);
    const f0 = cx.fx ? cx.fx(si) : null;
    let row = null;
    for (const [r, m] of Tn.summary) { if (!m.has(c)) continue; const cf = (wb.cell(si, r, c) || {}).f; if (f0 && cf === f0) { row = r; break; } }
    // aynı türde (SUM) bütün veri satırlarını kapsayan özet satırı varsa yeni sütunun özeti de o satıra (topla B, C → Toplam satırı)
    if (row == null && p.how === 'aralık') for (const [r, m] of Tn.summary) {
      if (m.has(c) && m.get(c) !== p.FN) continue;
      if ([...m].some(([cc, fn]) => { if (fn !== p.FN) return false; const q = SUMRE.exec((wb.cell(si, r, cc) || {}).f || ''); return q && +q[3] === R1Of(Tn) && +q[5] === R2Of(Tn); })) { row = r; break; }
    }
    const isNew = row == null; if (isNew) row = Tn.last + 1;
    const old = wb.cell(si, row, c), s = Object.assign({}, old && old.s, { b: true }); if (p.nf) s.nf = p.nf;
    wb.setCell(si, row, c, f0 ? { f: f0, s } : { v: cx.v, s });
    wb.recalc();
    const notes = f0 ? fixFormulas(wb, si, [{ r: row, c, x: cx }]) : [];
    const label = lab || (AGG[p.kind][1] + (condSrc && p.how !== 'aralık' ? ' (' + condSrc + ')' : scopeW.length || chained ? ' (seçili satırlar)' : ''));
    let hasLabel = false; for (let cc = Tn.c0; cc <= Tn.c1 + 1; cc++) { const v = (wb.cell(si, row, cc) || {}).v; if (typeof v === 'string' && fold(v) === fold(label)) hasLabel = true; }
    if (!hasLabel) { const lc = c - 1; if (lc >= Tn.c0 && !filled(wb.cell(si, row, lc))) wb.setCell(si, row, lc, { v: label, s: { b: true } }); }
    const cl = wb.cell(si, row, c);
    res.messages.push(say(p, X.addr(row, c), cl && cl.f) + (isNew ? '' : ' (güncellendi)') + '.' + (notes.length ? ' ' + notes.join('; ') + '.' : ''));
    rec.cells.push([row, c]);
  }
  if (st.color) { for (const [r, c] of rec.cells) wb.setStyle(si, r, c, { bg: st.color.hex }); res.messages.push(`Özet hücreleri ${st.color.hex ? 'boyandı (' + st.color.value + ')' : 'rengi kaldırıldı'}.`); }
  wb.recalc();
  ctx.chain = plans[0].rows; res.steps.push(rec);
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
    XM.remapTables(sh, 'r', mr);
    wb.ver++;
  } finally { wb.end(); }
}
// shuffle / karıştır / sort random (tek başına): tablonun veri satırları yerinde rastgele sıraya girer (satırlar bütün kalır; formüller, biçim,
// kurallar birlikte gider; Ctrl+Z geri alır). if / rows / önceki adım varsa yalnız o satırlar kendi yerleri arasında karışır.
async function doShuffle(ctx, st, rec) {
  const wb = ctx.wb, si = ctx.si, res = ctx.res, T = table(wb, si);
  if (!T.cols.length) fail(`«${wb.sheets[si].name}» sayfası boş; karıştırılacak satır yok`);
  if (st.color || st.del || st.move || st.agg.length || st.fns.length || st.choose || st.pick || st.pickAsk || st.unique || st.top || (st.sort && st.sort.length)) fail('`shuffle` (karıştır) tablonun satırlarını yerinde karıştırır; yalnız if / rows ile birlikte yazılır. Rastgele seçip göndermek için: random 3 A, B to K');
  let rows = st.rows ? applyRows(T, st.rows) : !st.all && ctx.chain ? ctx.chain.filter(r => T.rowSet.has(r)) : T.rows.slice();
  if (st.conds.length) { const env = makeEnv(wb, si, ctx.D, T); rows = filterRows(env, st.conds.map(c => compileRowExpr(env, c.ast, '`if`')), rows); }
  rec.kind = 'move'; rec.mode = 'position';
  if (rows.length < 2) { res.messages.push(rows.length ? 'Karıştırmak için en az 2 satır gerekli; 1 satır uydu.' : 'Uyan satır yok; karıştırılmadı.'); rec.rows = rows.map(r => r + 1); rec.count = rows.length; ctx.chain = rows; res.steps.push(rec); return; }
  const S = rows.slice().sort((a, b) => a - b), P = shuffled(S), map = new Map();
  P.forEach((old, j) => { if (old !== S[j]) map.set(old, S[j]); });
  permuteRows(wb, si, map); wb.recalc();
  rec.rows = S.map(r => r + 1); rec.count = S.length; ctx.chain = S;
  res.messages.push(`${onSheet(ctx, si)}${S.length} satır rastgele karıştırıldı${S.length < T.rows.length ? ' (yalnız seçilen satırlar, kendi yerleri arasında)' : ''}; geri almak için Ctrl+Z.`);
  res.steps.push(rec);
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
// ---------- hücre bloğu taşıma (kes-yapıştır): move K1:K3 to M1 · move F2 to Sayfa2!B2 · move K1:K3 down 2 ----------
// Excel'deki gibi: taşınan hücrelere bakan formüller yeni yeri gösterir (bloğun tamamını kapsayan aralıklar da), üzerine yazılan
// hedef hücrelere bakan başvurular #REF! olur; taşınan formülün dışarıya bakan başvuruları aynı hücreleri göstermeye devam eder.
async function doMoveCells(ctx, st, rec) {
  const wb = ctx.wb, si = ctx.si, res = ctx.res;
  const src0 = st.moveSrc.refs[0], g = src0.ref;
  if (!g || g.r1 == null) fail(`\`move ${src0.v}\`: hücre bloğu yazın (ör. move K1:K3 to M1); sütun taşımak için: move K to end`);
  const H = g.r2 - g.r1, Wd = g.c2 - g.c1;
  let ti = si, tr, tc;
  if (st.moveDir) {
    const n = Math.max(0, Math.trunc(st.moveDir.n == null ? 1 : st.moveDir.n)), d = st.moveDir.dir;
    tr = g.r1 + (d === 'down' ? n : d === 'up' ? -n : 0); tc = g.c1 + (d === 'right' ? n : d === 'left' ? -n : 0);
  } else {
    const raw = String(st.to).trim(), ref = st.toRef != null ? String(st.toRef).trim() : null;
    if (ref != null) { ti = wb.sheetIndex(raw); if (ti < 0) fail(`\`move\`: «${raw}» sayfası yok` + hint(raw, sheetNames(wb))); }
    const a = parseAddrRef(ref != null ? ref.toUpperCase() : raw.toUpperCase());
    if (!a || (st.toQuoted && ref == null)) fail(`\`move ${src0.v}\`: hedef bir hücre olmalı (ör. to M1 · to Sayfa2!M1) ya da yön (down 2 · right)`);
    tr = a.r; tc = a.c;
  }
  if (tr < 0 || tc < 0) fail(`\`move ${src0.v}\`: blok sayfanın ${tr < 0 ? 'üstüne' : 'soluna'} taşmıyor; daha küçük bir adım yazın`);
  if (tr + H >= X.MAXR || tc + Wd >= KC) fail(`\`move ${src0.v}\`: hedef sayfanın sınırını aşıyor`);
  const dr = tr - g.r1, dc = tc - g.c1, S = wb.sheets[si], Tg = wb.sheets[ti], sName = S.name, tName = Tg.name;
  const D = { r1: tr, c1: tc, r2: tr + H, c2: tc + Wd };
  const destTxt = X.addr(D.r1, D.c1) + (H || Wd ? ':' + X.addr(D.r2, D.c2) : '');
  if (ti === si && !dr && !dc) { res.messages.push(`${src0.v} zaten bu konumda.`); rec.kind = 'move'; rec.mode = 'cells'; rec.cells = []; res.steps.push(rec); return; }
  const inG = (r, c) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2, inD = (r, c) => r >= D.r1 && r <= D.r2 && c >= D.c1 && c <= D.c2;
  const lost = (r, c) => inD(r, c) && !(ti === si && inG(r, c));   // üzerine yazılan (bloğun kendisi değil)
  // birleştirilmiş hücreler: tamamı bloktaysa birlikte gider; bloğu ya da hedefi kesiyorsa taşınmaz
  const cut = (m, test) => { let any = false, all = true; for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) { if (test(r, c)) any = true; else all = false; } return any && !all; };
  for (const m of S.merges) if (cut(m, inG)) fail(`Birleştirilmiş hücre (${X.addr(m.r1, m.c1)}:${X.addr(m.r2, m.c2)}) taşınan bloğu kesiyor; önce birleştirmeyi kaldırın`);
  for (const m of Tg.merges) if (!(ti === si && m.r1 >= g.r1 && m.r2 <= g.r2 && m.c1 >= g.c1 && m.c2 <= g.c2) && (cut(m, inD) || (m.r1 >= D.r1 && m.r2 <= D.r2 && m.c1 >= D.c1 && m.c2 <= D.c2))) fail(`Hedefte birleştirilmiş hücre var (${X.addr(m.r1, m.c1)}:${X.addr(m.r2, m.c2)}); önce birleştirmeyi kaldırın ya da başka hedef yazın`);
  // üzerine yazma onayı
  const over = []; for (let r = D.r1; r <= D.r2; r++) for (let c = D.c1; c <= D.c2; c++) if (lost(r, c) && filled(Tg.cells.get(key(r, c)))) over.push(X.addr(r, c));
  if (over.length && !ctx.opts.overwrite) {
    const message = `${ti !== si ? '«' + tName + '» ' : ''}${over.length} dolu hücrenin üzerine taşınacak (${over.slice(0, 6).join(', ')}${over.length > 6 ? '…' : ''}); bu hücrelere bakan formüller #REF! olur.`;
    if (typeof ctx.opts.confirm === 'function') { if (!(await ctx.opts.confirm({ message, count: over.length, cells: over }))) fail('Vazgeçildi; hiçbir şey taşınmadı', { cancelled: true }); }
    else fail(message + ' — onay gerekli', { needConfirm: true, overwrite: over.length });
  }
  let n = 0;
  wb.begin();
  try {
    wb.sheets.forEach((_, i) => wb.snapSheet(i));
    const remap = (f, home, newHome) => {
      let toks; try { toks = X.tokenize(f); } catch (e) { return f; }
      let ch = false;
      const sh = t => t.sheet == null ? home : t.sheet;
      const put = (t, moved) => {   // başvurunun sayfası: taşınan → hedef sayfa; formül başka sayfaya geçtiyse kaynak sayfa açık yazılır
        const want = moved ? tName : sh(t);
        const ns = want === newHome ? null : want; if (ns !== t.sheet) { t.sheet = ns; ch = true; }
      };
      for (let k = 0; k < toks.length; k++) {
        const t = toks[k], nx = toks[k + 1], nx2 = toks[k + 2];
        if (t.t === 'ref' && nx && nx.t === ':' && nx2 && nx2.t === 'ref') {
          const s0 = sh(t), a1 = Math.min(t.r, nx2.r), a2 = Math.max(t.r, nx2.r), b1 = Math.min(t.c, nx2.c), b2 = Math.max(t.c, nx2.c);
          const whole = s0 === sName && a1 >= g.r1 && a2 <= g.r2 && b1 >= g.c1 && b2 <= g.c2;
          const gone = s0 === tName && a1 >= D.r1 && a2 <= D.r2 && b1 >= D.c1 && b2 <= D.c2 && !whole && !(ti === si && a1 >= g.r1 && a2 <= g.r2 && b1 >= g.c1 && b2 <= g.c2);
          if (gone) { toks.splice(k, 3, { t: 'refErr' }); ch = true; continue; }
          if (whole) { t.r += dr; t.c += dc; nx2.r += dr; nx2.c += dc; ch = true; put(t, true); nx2.sheet = null; }
          else put(t, false);
          k += 2; continue;
        }
        if (t.t === 'ref') {
          const s0 = sh(t);
          if (s0 === sName && inG(t.r, t.c)) { t.r += dr; t.c += dc; ch = true; put(t, true); }
          else if (s0 === tName && lost(t.r, t.c)) { toks[k] = { t: 'refErr' }; ch = true; }
          else put(t, false);
        } else if ((t.t === 'cols' || t.t === 'rows') && home !== newHome) put(t, false);
      }
      return ch ? X.serialize(toks, 'en') : f;
    };
    for (const s of wb.sheets) for (const [k, c] of s.cells) if (c.f != null) {
      const moved = s === S && inG(kr(k), kc(k));
      c.f = remap(c.f, s.name, moved ? tName : s.name);
    }
    // hücreleri kes, hedefe yapıştır (önce hepsi alınır: aynı sayfada üst üste binen taşıma da doğru olur)
    const bag = [];
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) { const k = key(r, c), cl = S.cells.get(k); if (cl) { bag.push([r + dr, c + dc, cl]); if (filled(cl)) n++; } S.cells.delete(k); }
    for (let r = D.r1; r <= D.r2; r++) for (let c = D.c1; c <= D.c2; c++) Tg.cells.delete(key(r, c));
    for (const [r, c, cl] of bag) Tg.cells.set(key(r, c), cl);
    // bloğun tamamındaki birleştirme / koşullu biçim / doğrulama da taşınır
    const inside = x => x.r1 >= g.r1 && x.r2 <= g.r2 && x.c1 >= g.c1 && x.c2 <= g.c2;
    const shiftR = x => Object.assign({}, x, { r1: x.r1 + dr, r2: x.r2 + dr, c1: x.c1 + dc, c2: x.c2 + dc });
    const mv = (arr, get, set) => { const stay = [], go = []; for (const x of arr) (inside(get(x)) ? go : stay).push(x); return { stay, go: go.map(x => set(x, shiftR(get(x)))) }; };
    const M = mv(S.merges, x => x, (x, y) => y); S.merges = M.stay; Tg.merges = (ti === si ? S.merges : Tg.merges).filter(m => !(m.r1 >= D.r1 && m.r2 <= D.r2 && m.c1 >= D.c1 && m.c2 <= D.c2)).concat(M.go);
    for (const fld of ['cf', 'dv']) { const Q = mv(S[fld] || [], x => x.range, (x, y) => Object.assign({}, x, { range: y })); S[fld] = Q.stay; Tg[fld] = (ti === si ? S[fld] : (Tg[fld] || [])).concat(Q.go); }
    S._cfCache = null; Tg._cfCache = null;
    wb.ver++;
  } finally { wb.end(); }
  wb.recalc();
  const cells = []; for (let r = D.r1; r <= D.r2; r++) for (let c = D.c1; c <= D.c2; c++) cells.push([r, c]);
  rec.kind = 'move'; rec.mode = 'cells'; rec.cells = cells; rec.sheet = tName; rec.count = n; rec.rows = [];
  res.messages.push(`${onSheet(ctx, si)}${src0.v} → ${ti !== si ? '«' + tName + '» ' : ''}${destTxt} taşındı (${n} dolu hücre; bu hücrelere bakan formüller yeni yeri gösterir).` + (over.length ? ` ${over.length} hücrenin üzerine yazıldı.` : ''));
  ctx.chain = null; res.steps.push(rec);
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
function renderAt(t, r, prefix) { let s = ''; const rn = r + 1; for (const x of t.p) s += typeof x === 'string' ? x : x.abs ? absTok(x, prefix || '') : (prefix || '') + X.colName(x.c) + rn; return s; }
// koşullu biçim formülü: sütun sabit ($E2), satır göreli (kuralın ilk satırı); colMap: kaynak sütun → hedef sütun
function renderCF(t, r1, prefix, colMap) { let s = ''; for (const x of t.p) { if (typeof x === 'string') { s += x; continue; } if (x.abs) { s += absTok(x, prefix || ''); continue; } const c = colMap ? colMap(x.c) : x.c; s += (prefix || '') + '$' + X.colName(c) + (r1 + 1); } return s; }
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
// ifadedeki adlar: ranges (E2:E15 · satırları belirler) · abs (K1 · sabit hücre) · cols (tablo sütunu / value / değersiz def çağrısı)
function exprInfo(wb, T, ast) {
  const out = { ranges: [], abs: [], cols: [] };
  const walk = n => {
    if (!n || typeof n !== 'object') return;
    if (n.k === 'name') {
      if (n.range) out.ranges.push(n.range);
      else if (resolveIn(wb, T, n.v) >= 0 || ALIASW.includes(norm(n.v))) out.cols.push(n.v);
      else if (absAddr(n.v)) out.abs.push(n.v); else out.cols.push(n.v);
    } else if (n.k === 'call' && !n.args.length && !BUILTINS[fold(n.name)]) out.cols.push(n.name + '()');
    for (const k of ['a', 'b', 'c', 'obj']) if (n[k]) walk(n[k]);
    for (const k of ['items', 'args']) if (Array.isArray(n[k])) n[k].forEach(walk);
  };
  walk(ast); return out;
}
// hücre kaynağının satırları: bütün aralıklar (F2:F5 · E2:E5 * 2) AYNI satırları kapsamalı; yalnız sabit hücreli ifade (K1 * 2) = tek değer
function cellRows(ctx, st, T, si) {
  const wb = ctx.wb, spans = [];
  for (const x of st.src) {
    if (x.kind === 'ref') { spans.push({ r1: x.ref.r1, r2: x.ref.r2, v: x.v }); continue; }
    if (x.kind === 'col') fail(`Kaynakta hücre aralığı ile sütun adı (\`${x.v}\`) karışmış; ya hepsi aralık (F2:F5, G2:G5) ya hepsi sütun (Fiyat, Adet) olmalı`);
    const inf = x.ast ? exprInfo(wb, T, x.ast) : { ranges: [], abs: [], cols: [] };
    if (!inf.ranges.length && inf.cols.length) fail(`\`${x.v}\` tablo sütunlarıyla hesaplanıyor ama aynı adımdaki öbür kaynak hücre aralığı; satırlar karışır. Aralık yazın (ör. ${X.colName(resolveIn(wb, T, inf.cols[0]) >= 0 ? resolveIn(wb, T, inf.cols[0]) : 0)}2:${X.colName(resolveIn(wb, T, inf.cols[0]) >= 0 ? resolveIn(wb, T, inf.cols[0]) : 0)}15) ya da ayrı adım`);
    for (const g of inf.ranges) spans.push({ r1: g.r1, r2: g.r2, v: X.addr(g.r1, g.c1) + ':' + X.addr(g.r2, g.c2) });
  }
  if (st.choose) fail('`choose` (arama) hücre aralığında kullanılmaz; koşul için if yazın (ör. get F2:F9 if value > 100 to K1)');
  if (!spans.length) {
    const bad = [st.conds.length && 'if', st.unique && 'unique', st.sort && 'sort', st.top && st.top.dir, st.random && 'random', (st.pick || st.pickAsk) && 'choose'].filter(Boolean);
    if (bad.length) fail(`\`${bad[0]}\` satır seçer; \`${st.src[0].v}\` tek hücreden hesaplanan tek değerdir (aralık yazın: ör. F2:F9 * 2)`);
    return [0];
  }
  const a = spans[0], b = spans.find(s => s.r1 !== a.r1 || s.r2 !== a.r2);
  if (b) fail(`\`${a.v}\` (${a.r1 + 1}–${a.r2 + 1}. satırlar) ile \`${b.v}\` (${b.r1 + 1}–${b.r2 + 1}. satırlar) aynı satırları kapsamalı (yan yana gönderilen aralıklar eşit boyda olur)`);
  const last = Math.max(wb.dims(si).rows - 1, a.r1), r2 = Math.min(a.r2, last);
  if (r2 - a.r1 + 1 > 200000) fail(`\`${a.v}\` çok büyük bir aralık (${r2 - a.r1 + 1} satır); daha küçük bir aralık yazın`);
  const rows = []; for (let r = a.r1; r <= r2; r++) rows.push(r);
  if (r2 < a.r2) ctx.res.messages.push(`${a.v}: ${r2 + 2}. satırdan sonrası boş, alınmadı.`);
  // yalnız aralık kaynağıysa (ifade yok) ve hücrelerin hepsi boşsa: yazılacak bir şey yok
  if (st.src.every(x => x.kind === 'ref') && rows.every(r => st.src.every(x => { for (let c = x.ref.c1; c <= x.ref.c2; c++) if (filled(wb.cell(si, r, c))) return false; return true; }))) rows.empty = true;
  return rows;
}
function valueAlias(wb, T, st, srcItems) {
  let c = -1, how = '';
  const firstCol = (srcItems || []).find(x => x.kind === 'col'), firstRef = (srcItems || []).find(x => x.kind === 'ref' && x.ref);
  if (firstCol) { c = resolveIn(wb, T, firstCol.v); how = 'ilk kaynak sütun'; }
  else if (firstRef) { c = firstRef.ref.c1; how = 'ilk kaynak sütun'; }
  if (c < 0) for (const x of srcItems || []) if (x.kind === 'expr' && x.ast) { const ns = []; const walk = n => { if (!n || typeof n !== 'object') return; if (n.k === 'name') ns.push(n.v); for (const k of ['a', 'b', 'c', 'obj']) if (n[k]) walk(n[k]); for (const k of ['items', 'args']) if (Array.isArray(n[k])) n[k].forEach(walk); }; walk(x.ast); for (const n of ns) { const cc = resolveIn(wb, T, n); if (cc >= 0) { c = cc; how = 'ifadedeki ilk sütun'; break; } } if (c >= 0) break; }
  if (c < 0 && T.cols.length) { c = T.cols[0].index; how = 'tablonun ilk sütunu'; }
  return { c, how, map: c >= 0 ? new Map(ALIASW.map(k => [k, c])) : null };
}
const usesAlias = st => { const re = /(^|[^\p{L}\p{N}_`])(value|değer|deger|VALUE|DEĞER)(?![\p{L}\p{N}_])/u; return st.conds.some(c => re.test(c.src)) || st.src.some(x => x.kind === 'expr' && re.test(x.v)); };
// süzgeçlerin sabit sırası: (rows → koşul zaten uygulandı) → unique → sort → top/bottom → sıra numaralı choose → yalın choose (seçim listesi)
// canlı liste doğrulamasında metin Excel'in SORT / SORTBY'si gibi sıralanır (sayılar doğal değil: M10, M2'den önce) — formül Excel'de de aynı sırayı versin
let SORT_XL = false;
function cmpSort(a, b) {
  const blank = v => v == null || v === '';
  if (blank(a) || blank(b)) return blank(a) && blank(b) ? 0 : blank(a) ? 1 : -1;
  const rank = v => typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3;
  const ra = rank(a), rb = rank(b); if (ra !== rb) return ra - rb;
  if (ra === 0) return a - b; if (ra === 1) return a.localeCompare(b, 'tr', { sensitivity: 'base', numeric: !SORT_XL }); if (ra === 2) return (a ? 1 : 0) - (b ? 1 : 0); return 0;
}
// Fisher–Yates (rnd: testte tohumlu); 2+ öğede sıra değişmeden dönmez (birkaç deneme)
function shuffled(a) {
  const out = a.slice(); if (out.length < 2) return out;
  for (let t = 0; t < 8; t++) { for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const x = out[i]; out[i] = out[j]; out[j] = x; } if (out.some((x, i) => x !== a[i])) break; }
  return out;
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
  const sortBy = rs => { const keys = st.sort.map(x => ({ c: mustCol(wb, T, x.v, '`sort`'), desc: x.desc }));
    return rs.map((r, i) => ({ r, i })).sort((a, b) => { for (const k of keys) { const va = v(a.r, k.c), vb = v(b.r, k.c); const bl = x => x == null || x === ''; let d = cmpSort(va, vb); if (k.desc && !bl(va) && !bl(vb)) d = -d; if (d) return d; } return a.i - b.i; }).map(x => x.r); };
  if (st.sort && st.sort.length) rows = sortBy(rows);
  if (st.top) {
    const c = mustCol(wb, T, st.top.col, '`' + st.top.dir + '`'), desc = st.top.dir === 'top';
    const vals = rows.filter(r => { const x = v(r, c); return x != null && x !== ''; });
    rows = vals.map((r, i) => ({ r, i })).sort((a, b) => { const d = cmpSort(v(a.r, c), v(b.r, c)); return (desc ? -d : d) || a.i - b.i; }).slice(0, st.top.n).map(x => x.r);
  }
  // random: süzülen satırlar rastgele sıraya girer; sayı yazıldıysa o kadarı alınır (önce süz, sonra seç); sort da yazıldıysa seçilenler sıralanır
  if (st.random) {
    const n0 = rows.length; rows = shuffled(rows);
    if (st.random.n != null) { if (st.random.n > n0) res.messages.push(`${st.random.word || 'random'} ${st.random.n}: ${n0} satır var${n0 ? ', hepsi rastgele sırayla alındı' : ''}.`); rows = rows.slice(0, st.random.n); }
    if (st.sort && st.sort.length) rows = sortBy(rows);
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
  const env = makeEnv(wb, si, ctx.D, T.si === si ? T : null); env.alias = alias.map; env.aggRows = rows;   // def içindeki sütun özeti: adımın süzdüğü satırlar
  const outs = [];
  const colOut = (c, label) => ({ kind: 'col', c, header: label || colLabel(T, c) });
  if (!srcItems.length && !fnSpecs.length) for (const c of pickCols(wb, T, st, null)) outs.push(colOut(c));
  const bases = [];
  for (const x of srcItems) {
    if (x.kind === 'col') { const c = mustCol(wb, T, x.v, '`list`'); bases.push({ kind: 'col', c, header: colLabel(T, c), ast: { k: 'name', v: T.cols.find(o => o.index === c) && T.cols.find(o => o.index === c).header || X.colName(c) } }); }
    else if (x.kind === 'ref') {
      // hücre bloğu: her sütunu ayrı çıktı; başlığı yoktur (hedef sütunun başlığına kendiliğinden yazılmaz)
      const g = x.ref, inT = T.hr >= 0 && g.r1 > T.hr && g.r2 <= T.last;
      for (let c = g.c1; c <= g.c2; c++) bases.push({ kind: 'col', c, refOut: true, header: inT && c >= T.c0 && c <= T.c1 ? colLabel(T, c) : (g.r1 === g.r2 ? X.addr(g.r1, c) : X.addr(g.r1, c) + ':' + X.addr(g.r2, c)), ast: { k: 'name', v: X.colName(c), col: c } });
    }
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
    let t = null; const vol0 = TR_VOL; TR_VOL = !!st.link;   // link: random / now canlı formül (=RANDBETWEEN(1,100))
    try {
      if (o.kind === 'expr') t = trExpr(env, o.ast, { vars: new Map(), stack: new Set(), row: true });
      else if (o.kind === 'fn') t = translateFn(env, o.comp, o.argAsts.length ? o.argAsts : null);
      else if (o.kind === 'apply') t = o.comp.params.length === 1 ? translateFn(env, o.comp, [o.base.ast]) : translateFn(env, o.comp, null);
    } catch (e) { if (!(e instanceof Untr)) throw e; t = null; } finally { TR_VOL = vol0; }
    tplCache.set(o, t); return t;
  };
  const ownNf = o => { if (o.kind !== 'fn' && o.kind !== 'apply') return null; const c = resolveIn(wb, T, o.comp.name); return c >= 0 && T.rows.length ? nfOf(T.rows[0], c) : null; };
  // fonksiyonların hepsi yalnız sütun özeti (def Oran(Tutar): return round(sum(Tutar) / count(Tutar), 2)) → tek değer: hedefe tek hücre (başlık + altında değer)
  const single = outs.length > 0 && outs.every(o => o.kind === 'fn' && !o.argFns && o.comp.aggOnly);
  const wrows = single ? [rows[0]] : rows;
  const data = wrows.map(r => outs.map(o => {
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
    else if (typeof v === 'number') { const k = o.kind === 'expr' ? resKind(o.ast) : null; const nf = k === 'num' ? null : k === 'date' ? 'dd.mm.yyyy' : k === 'datetime' ? 'dd.mm.yyyy hh:mm' : ownNf(o) || firstNf(r, cs); if (nf) s.nf = nf; }
    return { v, s, r };
  }));
  if (single) {
    // canlı formül: =ROUND(SUM($F$2:$F$4)/COUNTA($F$2:$F$4),2) (satırlar bitişikse); yazıldıktan sonra JS sonucuyla denetlenir, tutmazsa değer
    if (!st.link) data[0].forEach((x, j) => { const t = tplOf(outs[j]); if (t && typeof x.v === 'number') { x.want = x.v; x.fx = ti => renderAt(t, 0, ti === si ? '' : quoteSheet(sname) + '!'); } });
    if (!names && tg && tg.kind === 'cell') names = outs.map(o => o.header);
  }
  if (env.aggNotes && env.aggNotes.size) res.messages.push([...env.aggNotes].join('; ') + '.');
  return placeOut(ctx, st, tg, wrows, T, outs, data, names, tplOf, rec);
}
// 3) hedef konumu + yazma (boru hattı ve değer listesi ortak): outs = çıktı sütunları, data[i][j] = { v, s }
// renk cümlelerini yazılan hücrelere uygular: kural = { value, hex, cols (hedef sütun adları / harfleri) | null, cond (kaynak satırda) | null }
// trs[i] / srcRows[i]: i. yazılan satırın hedef ve kaynak satırı; tcs: yazılan sütunlar; colOf(ad) → tcs içindeki sıra ya da -1
// koşulda: value / değer (ya da öznesiz: when > 100) = o satırda YAZILAN değer (birden çok sütunda ilk yazılan); namesOf(j) = j. yazılan sütunun adları
// (name ile verilen başlık, hedef başlığı, fonksiyon adı, hedef sütun harfi) → o satırda yazılan değer; öteki adlar kaynak tablonun sütunu (kaynak satırda)
function paintRules(ctx, st, T, ti, trs, srcRows, tcs, colOf, label, namesOf) {
  const wb = ctx.wb, rules = st.colorRules;
  if (!rules) { for (const r of trs) for (const c of tcs) wb.setStyle(ti, r, c, { bg: st.color.hex }); return ` Yazılan hücreler boyandı (${st.color.value}).`; }
  let env = null; const parts = [];
  const mkEnv = () => {
    const e = makeEnv(wb, ctx.si, ctx.D, T); e.alias = valueAlias(wb, T, st, st.src).map;
    const own = fr => readCell(wb, ti, trs[fr.i], tcs[0]);   // value: satırda ilk yazılan sütunun değeri (tek sütunda yazılan sonuç; list Ürün, Fiyat … → Ürün)
    e.virt = new Map(ALIASW.filter(k => !T.byKey.has(k)).map(k => [k, own]));
    if (namesOf) tcs.forEach((c, j) => { for (const nm of namesOf(j) || []) { const k = norm(nm); if (k && !e.virt.has(k)) e.virt.set(k, fr => readCell(wb, ti, trs[fr.i], tcs[j])); } });
    return e;
  };
  for (const rl of rules) {
    let js = tcs.map((c, j) => j);
    if (rl.cols) js = rl.cols.map(v => { const j = colOf(v); if (j < 0) fail(`\`color ${rl.value} ${v}\`: «${v}» yazılan sütunlardan biri değil (yazılanlar: ${tcs.map((c, j) => label(j)).join(', ')}); name ile verdiğiniz başlığı ya da hedef sütun harfini yazın`); return j; });
    let f = null;
    if (rl.cond) {
      if (!env) env = mkEnv();
      f = compileRowExpr(env, rl.cond.ast, '`' + rl.cond.word + '`').f;
    }
    let n = 0;
    for (let i = 0; i < trs.length; i++) for (const j of js) {
      if (f) { env.ops = 0; let ok; try { ok = truthy(f({ r: srcRows[i], depth: 0, i, j })); } catch (e) { if (e instanceof RtErr) ok = false; else throw e; } if (!ok) continue; }
      wb.setStyle(ti, trs[i], tcs[j], { bg: rl.hex }); n++;
    }
    parts.push(`${rl.cols ? js.map(label).join(', ') : 'yazılan hücreler'} → ${rl.value}${rl.cond ? ` (${rl.cond.word} ${rl.cond.src}: ${n} hücre)` : ''}`);
  }
  return ` Renk: ${parts.join('; ')}.`;
}
// yazılan özet formüllerini JS ile hesaplanan değerle karşılaştırır: tutmazsa önce açık hücre listesi (x.alt), o da tutmazsa değer yazılır
function fixFormulas(wb, ti, list) {
  const okV = (got, want) => want && want.err ? X.isErr(got) && got.code === want.err : same(got, want);
  const notes = []; let again = [];
  for (const y of list) if (!okV(wb.value(ti, y.r, y.c), y.x.want)) { if (y.x.alt) { wb.patchCell(ti, y.r, y.c, { f: y.x.alt(ti), v: null }); again.push(y); } else again.push(Object.assign({ final: true }, y)); }
  if (again.length) wb.recalc();
  let fixed = false;
  for (const y of again) {
    if (!y.final && okV(wb.value(ti, y.r, y.c), y.x.want)) { notes.push(`${X.addr(y.r, y.c)}: koşul formüle birebir çevrilemedi, uyan hücreler tek tek yazıldı (veri değişince yeniden çalıştırın)`); continue; }
    const w = y.x.want; wb.patchCell(ti, y.r, y.c, { f: null, v: w && w.err ? w.err : w }); fixed = true;
    notes.push(`${X.addr(y.r, y.c)}: formül sonucu tutmadı, değer yazıldı (canlı değil)`);
  }
  if (fixed) wb.recalc();
  return notes;
}
async function placeOut(ctx, st, tg, rows, T, outs, data, names, tplOf, rec) {
  const wb = ctx.wb, si = ctx.si, res = ctx.res, sname = wb.sheets[si].name, W = outs.length;
  const kind = tg ? tg.kind : 'none';
  const ab = (a, b) => a === b ? a : a + '–' + b;
  if (st.sameRow) {
    // karşısına yazma: kaynak satır kaçsa hedefte de o satır (başka sayfada da aynı satır numarası)
    if (kind !== 'col') fail(kind === 'cell' ? '`same row` (aynı satır) hücreden aşağı yazmayla birlikte olmaz: hedef sütun yazın (to K · to Sayfa2!K); hücreden başlamak için same row yazmayın (to K5)' : '`same row` (aynı satır) için hedef sütun gerekli: to K · to Sayfa2!K');
    if (st.appendTo) fail('`same row` ile `append to` / `add to` birlikte olmaz: aynı satır = kaynağın satırı, add to = son dolu hücrenin altı. `to K same row` yazın');
    const bad = [st.unique && 'unique', st.sort && 'sort', st.top && st.top.dir, st.random && 'random', (st.pick || st.pickAsk) && 'choose 1,3'].filter(Boolean);
    if (bad.length) fail(`\`same row\`: ${bad.join(' / ')} satırları sıralar ya da sırayla seçer; hedefte karşı karşıya gelmez. Ya ${bad.join(' / ')} ya same row (koşul için if kullanın)`);
  }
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
      const o = outs[j]; let f = x.fx ? x.fx(ti) : null;
      if (f) { /* özet formülü: yazıldıktan sonra doğrulanır */ }
      else if (st.link) { if (o.kind === 'col') f = pre + X.colName(o.c) + (rows[i] + 1); else { const t = tplOf(o); if (t) f = renderAt(t, rows[i], pre); } }
      return { v: f ? null : x.v, f, s: Object.keys(x.s).length ? x.s : null };
    }));
    const headers = outs.map((o, j) => names && names[j] != null ? names[j] : o.header);
    const hst = outs.map(o => (o.kind === 'col' && T.hr >= 0 && copyStyle(wb.cell(si, T.hr, o.c))) || (T.hr >= 0 && T.cols.length ? copyStyle(wb.cell(si, T.hr, T.cols[0].index)) : null) || { b: true });
    const ap = appendData(ctx, ti, headers, cellsOut, hst);
    if (created) { outs.forEach((o, j) => { if (o.kind === 'col') { const w = wb.sheets[si].colW[o.c]; if (w) wb.sheets[ti].colW[j] = w; } }); if (kind === 'new') wb.sheets[ti].freezeR = 1; }
    wb.recalc();
    const fxs = []; data.forEach((row, i) => row.forEach((x, j) => { if (x.fx && ap.rows[i] != null && ap.cols[j] != null) fxs.push({ r: ap.rows[i], c: ap.cols[j], x }); }));
    const fxNotes = fxs.length ? fixFormulas(wb, ti, fxs) : [];
    let cmsg = '';
    // renk koşulu yazılan değere bakar: önce hesap
    if (st.color) { const Tn = table(wb, ti); cmsg = paintRules(ctx, st, T, ti, ap.rows, rows, ap.cols, v => { const c = Tn.byKey.has(norm(v)) ? Tn.byKey.get(norm(v)) : /^[A-Z]{1,3}$/.test(v) ? X.colIndex(v) : -1; return ap.cols.indexOf(c); }, j => X.colName(ap.cols[j]) + (colLabel(Tn, ap.cols[j]) !== X.colName(ap.cols[j]) ? ' «' + colLabel(Tn, ap.cols[j]) + '»' : ''), j => [colLabel(Tn, ap.cols[j])]); }
    const tn = wb.sheets[ti].name;
    if (fxNotes.length) res.messages.push(fxNotes.join('; ') + '.');
    if (kind === 'new') { res.newSheet = tn; ctx.activate = tn; res.messages.push(`Yeni sayfa «${tn}» açıldı: ${rows.length} satır, ${W} sütun.`); }
    else res.messages.push(`${rows.length} satır «${tn}» sayfasına ${created ? '(yeni açıldı) ' : 'altına '}eklendi.` + (ap.dropped.length ? ` Karşılığı olmayan sütunlar alınmadı: ${ap.dropped.join(', ')}.` : ''));
    if (st.colorRules && cmsg) res.messages.push(cmsg.trim());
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
    if (st.sameRow) { trs = rows.slice(); if (hr != null && trs.includes(hr)) fail(`\`same row\`: ${hr + 1}. satır «${wb.sheets[ti].name}» sayfasında başlık satırı; o satıra yazılamaz`); }
    else for (let r = start; trs.length < rows.length; r++) { if (Tt.summary.has(r)) continue; trs.push(r); }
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
    let want = names && names[j] != null ? names[j] : (kind === 'col' && !oldS ? (tg.newHeader && j === 0 ? tg.newHeader : outs[j].refOut ? null : outs[j].header) : null);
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
  const verify = [], fxCheck = [];
  data.forEach((row, i) => row.forEach((x, j) => {
    const r = trs[i], c = tcs[j], o = outs[j], srcR = rows[i];
    let f = x.fx ? x.fx(ti) : null;
    if (f) fxCheck.push({ r, c, x });
    else if (st.link) { if (o.kind === 'col') f = pre + X.colName(o.c) + (srcR + 1); else { const t = tplOf(o); if (t) f = renderAt(t, srcR, pre); } }
    else if ((o.kind === 'fn' || o.kind === 'apply') && sameSh && r === srcR) { const t = tplOf(o); if (t) { f = renderAt(t, srcR, ''); verify.push({ r, c, v: x.v }); } }
    const old = wb.cell(ti, r, c); const s = Object.assign({}, old && old.s, x.s);
    wb.setCell(ti, r, c, { v: f ? null : x.v, f, s: Object.keys(s).length ? s : null });
  }));
  wb.recalc();
  if (verify.length) { let bad = false; for (const y of verify) if (!same(wb.value(ti, y.r, y.c), y.v)) { bad = true; break; } if (bad) { for (const y of verify) wb.patchCell(ti, y.r, y.c, { f: null, v: y.v }); wb.recalc(); } else rec.mode = 'formula'; }
  if (fxCheck.length) { const nb = fixFormulas(wb, ti, fxCheck); if (nb.length) notes.push(...nb); }
  let cmsg = '';
  if (st.color) {
    const hd = j => { if (names && names[j] != null) return names[j]; const v = hr != null ? wb.value(ti, hr, tcs[j]) : null; return v == null ? '' : String(v); };
    cmsg = paintRules(ctx, st, T, ti, trs, rows, tcs, v => {
      let j = tcs.findIndex((c, k) => hd(k) && norm(hd(k)) === norm(v)); if (j >= 0) return j;
      if (/^[A-Za-z]{1,3}$/.test(v)) { j = tcs.indexOf(X.colIndex(v.toUpperCase())); if (j >= 0) return j; }
      return outs.findIndex(o => o.kind === 'col' && norm(colLabel(T, o.c)) === norm(v));   // kaynak sütunun adı (Fiyat → yazıldığı sütun)
    }, j => X.colName(tcs[j]) + (hd(j) ? ' «' + hd(j) + '»' : ''),
    j => [hd(j), outs[j] && outs[j].comp ? outs[j].comp.name : null, ti === si ? X.colName(tcs[j]) : null].filter(Boolean));
  }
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
  // özet: yeri ve formülü doAggStep söyler; burada yalnız başlık / ek bilgiler
  if (outs.every(o => o.kind === 'agg')) msg = hdrW.length ? `Başlık: ${hdrW.map(h => X.addr(h.r, h.c) + ' «' + h.v + '»').join(', ')}.` : '';
  if (rec.mode === 'formula') msg += ' Fonksiyonun Excel formülü yazıldı.';
  if (st.sameRow) msg += ` Kaynakla aynı satırlara yazıldı (${rows.length} satır; uymayan satırlara dokunulmadı).`;
  if (st.color) msg += cmsg;
  if (notes.length) msg += ' ' + notes.join('; ') + '.';
  if (over.length) msg += ` ${over.length} dolu hücrenin üzerine yazıldı.`;
  if (tg.note) msg += ' ' + tg.note + '.';
  if (st.link && !sameSh && !st.sameRow) msg += ' Kaynağa sonradan eklenen satırları da izlemek için komutun sonuna live yazın.';
  if (msg.trim()) res.messages.push(msg.trim());
  rec.kind = 'write'; rec.target = tname; rec.range = rng; rec.targetRows = trs.map(r => r + 1); rec.header = hr != null ? hr + 1 : null; if (st.sameRow) rec.sameRow = true;
  rec.cells = []; for (const r of trs) for (const c of tcs) rec.cells.push([r, c]);
}

// ================= Komut yürütme =================
// def'in gövdesi tek bir sütun özeti mi (return avg(Tutar) · return sum(F))? → { kind, word, col } | null
function simpleAggDef(ctx, d, T) {
  if (!d || d.body.length !== 1) return null;
  const s = d.body[0]; if (s.k !== 'ret' || !s.e || s.e.k !== 'call' || s.e.args.length !== 1 || findDef(ctx.D, s.e.name)) return null;
  const kind = AGG1[fold(s.e.name)]; if (!kind || !AGG[kind]) return null;
  const a = s.e.args[0]; if (a.k !== 'name' || a.range) return null;
  const c = resolveIn(ctx.wb, T, a.v); if (c < 0) return null;
  const h = colLabel(T, c);
  return { kind, word: s.e.name, col: h !== X.colName(c) && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(h) ? h : X.colName(c) };
}
// önceki adımlarda yazılan (tablonun bitişiğinde olmayan) sütunların başlıkları ad olarak eklenir; tablonun kendi adları önce gelir
function withHeads(ctx, T, si) {
  const wb = ctx.wb, m = ctx.heads && ctx.heads.get(wb.sheets[si].name);
  let add = null; const put = (k, c) => { if (k && !T.byKey.has(k) && !(add && add.some(x => x[0] === k))) (add = add || []).push([k, c]); };
  if (m) for (const [k, c] of m) if (!T.cols.length || c < T.c0 || c > T.c1) put(k, c);
  // tablonun başlık satırında, boş sütunla ayrılmış başlıklar (önceki komutla I'ya yazılan «KDVli»): yalnız adla çözmek için
  if (T.cols.length && T.hr >= 0) { const W = Math.min(wb.dims(si).cols, T.c1 + 200); for (let c = T.c1 + 2; c < W; c++) { const v = wb.value(si, T.hr, c); if (typeof v === 'string' && v.trim()) put(norm(v), c); } }
  if (!add) return T;
  const extra = new Map(); for (const [, c] of add) { const v = wb.value(si, T.hr >= 0 ? T.hr : 0, c); if (typeof v === 'string' && v.trim()) extra.set(c, v); }
  return Object.assign({}, T, { byKey: new Map([...T.byKey, ...add]), extra });
}
async function execStepCore(ctx, st) {
  const wb = ctx.wb, si = ctx.si, res = ctx.res;
  const rec = { kind: 'filter', rows: [], count: 0, sheet: wb.sheets[si].name };
  if (st.copy || st.duplicate) { rec.kind = st.duplicate ? 'duplicate' : 'copy'; rec.sheet = doCopy(ctx, st); res.steps.push(rec); ctx.chain = null; return; }
  if (st.live && (st.to != null || st.new)) return doLiveList(ctx, st, rec);
  if (st.live) {
    if (!st.color) fail('`live` yalnız boyamada (color red if Fiyat > 3000 live · F color yellow if Adet > 20 live) ve rule ile kullanılır');
    if (st.to != null || st.new || st.appendTo || st.names || st.copySrc) fail('`live` yazılan hücrelere uygulanmaz; önce yazın, sonra kural koyun: … then rule it > 100 color red');
    const other = [st.fns.length && 'Fonksiyon()', st.agg.length && '`' + st.agg[0].word + '`', st.del && '`del`', st.move && '`move`', st.explicitList && '`list`', st.apply && '`apply`', st.link && '`link`', st.append && '`append`'].filter(Boolean);
    if (other.length) fail(`\`live\` ile ${other.join(', ')} birlikte kullanılmaz (live yalnız boyamayı canlı kural yapar)`);
    if (st.colorRules && st.colorRules.length > 1) fail('`live`: tek renk yazın');
    return doLiveColor(ctx, st, rec, table(wb, si));
  }
  if (st.shuffle) return doShuffle(ctx, st, rec);
  if (st.move && st.moveSrc && st.moveSrc.type === 'cells') return doMoveCells(ctx, st, rec);
  if (st.move && st.moveSrc && st.moveSrc.type === 'cols') { rec.kind = 'move'; rec.mode = 'column'; rec.columns = doMoveCols(ctx, si, st); res.steps.push(rec); ctx.chain = null; return; }
  const posMove = !!(st.move && (st.toPos || st.moveDir));
  const picked = !!(st.pick || st.pickAsk || st.top || st.random);
  if (posMove && !st.conds.length && !st.rows && !st.choose && !picked && !ctx.chain) fail('`move`: hangi satırlar? Örnek: move 2 to end · move 5:7 to 2 · move 5 up · move to end if Durum == "Bitti"');
  if (st.erase) { const Te = table(wb, si); if (!Te.cols.length) fail(`«${wb.sheets[si].name}» sayfası boş`); await doErase(ctx, si, st, Te, rec); res.steps.push(rec); return; }
  if ((st.del || (st.move && !posMove)) && !st.conds.length && !st.rows && !st.choose && !picked) fail(`\`${st.del ? 'del' : 'move'}\`: koşul ya da satır aralığı gerekli (ör. ${st.del ? 'del if Adet == 0' : 'move to Arsiv if Durum == "Bitti"'}); tüm tabloyu silmemek için çalıştırılmadı`);
  let src = si;
  if (st.append) { src = findSheet(wb, st.append, '`append`'); if (src === si) fail('`append`: kaynak sayfa etkin sayfanın kendisi olamaz'); }
  let T = withHeads(ctx, table(wb, src), src);
  // hücre kaynağı: get F2:F5 · F2:F5 * 2 · K1 * 2 (satırlar aralıktan); tablo başlığı «Q1» gibi adlandırılmışsa sütun sayılır
  if (!st.paint && !st.erase && st.src.some(x => x.kind === 'ref')) st = Object.assign({}, st, { src: st.src.flatMap(x => {
    if (x.kind !== 'ref') return [x];
    if (x.ref.r1 === x.ref.r2 && x.ref.c1 === x.ref.c2 && T.byKey.has(norm(x.v))) return [Object.assign({}, x, { kind: 'col' })];
    if (x.ref.r1 == null) { const out = []; for (let c = x.ref.c1; c <= x.ref.c2; c++) out.push(Object.assign({}, x, { kind: 'col', v: X.colName(c) })); return out; }   // B:D = sütunlar
    return [x];
  }) });
  const infos = st.src.map(x => x.kind === 'expr' && x.ast ? exprInfo(wb, T, x.ast) : null);
  const cellSrc = !st.paint && !st.erase && st.src.length > 0 && (st.src.some((x, k) => x.kind === 'ref' || (infos[k] && infos[k].ranges.length)) || st.src.every((x, k) => infos[k] && infos[k].abs.length && !infos[k].cols.length));
  if (!T.cols.length && !cellSrc && !(st.rnd && st.to != null)) fail(`«${wb.sheets[src].name}» sayfası boş`);
  if (st.paint) { await doPaint(ctx, si, st, T, rec); res.steps.push(rec); return; }
  // def yalnız bir sütun özetiyse (def Ortalama(Tutar): return avg(Tutar)) → özet adımı: avg Tutar ile aynı yer / formül (koşulla AVERAGEIFS), başlık = fonksiyon adı
  if (st.fns.length === 1 && !st.fns[0].args.length && !st.src.length && !st.apply && !st.del && !st.move && !st.append && !st.link && !st.sameRow && !st.copySrc && !st.explicitList) {
    const d = lookupDef(ctx, st.fns[0].name), sa = d && simpleAggDef(ctx, d, T);
    if (sa) {
      if (st.agg.length) fail(`\`${d.name}\` zaten sütunun tek özet değerini verir (${sa.word}(${sa.col})); üstüne \`${st.agg[0].word}\` gerekmez. Yerini yazın: ${d.name}() to K1`);
      return doAggStep(ctx, Object.assign({}, st, { fns: [], agg: [{ kind: sa.kind, word: sa.word, cols: [sa.col], items: [{ kind: 'col', v: sa.col }] }], names: st.names || [{ v: d.name }] }), rec, T);
    }
  }
  if (st.agg.length && !st.fns.length) return doAggStep(ctx, st, rec, T);
  if (st.agg.length && (st.to != null || st.new || st.appendTo || st.agg.some(a => a.items.some(x => x.kind !== 'col')))) fail(`\`${st.agg[0].word}\` ile Fonksiyon() birlikte yazıldığında özet fonksiyonun sütununa yazılır; hedef / sütun için ayrı adım yazın (${st.fns[0].name}() then ${st.agg[0].word} ${st.fns[0].name} to K1)`);
  const fnSpecs = st.fns.map(f => ({ f, d: lookupDef(ctx, f.name) }));
  // ---- boru hattı hedefi: to E · to E5 · to Sayfa2!E · append to E · name · etkin boş hücre ----
  let tg = st.append ? null : resolveTarget(ctx, st);
  const isLast = ctx.stepNo === ctx.nSteps - 1;
  // renk yazılmışsa seçili boş hücreye dökülmez: renk tabloyu boyar (list D if D < 5 make color green); tıklanan yere almak için hedef açık yazılır (… get them to K1)
  if (!tg && !st.color && !st.append && !st.move && !st.del && !st.agg.length && isLast && (st.list || st.copySrc || st.apply) && st.src.length > 0 && !st.fns.length && ctx.opts.active && ctx.opts.active.r != null) {
    const a = ctx.opts.active, T0 = table(wb, si);
    const inside = T0.cols.length && a.c >= T0.c0 && a.c <= T0.c1 && a.r >= (T0.hr >= 0 ? T0.hr : T0.start) && a.r <= T0.last;
    if (!inside && !filled(wb.cell(si, a.r, a.c))) tg = { kind: 'active', si, r: a.r, c: a.c };
  }
  if (st.copySrc && !tg) fail('`copy`: nereye? (ör. copy A to G · copy A to Sayfa2!B · copy A to K5 · ya da boş bir hücre seçip yalnız copy A yazın)');
  if (st.appendTo && tg && tg.kind === 'new') fail('`append to` ile `new` birlikte kullanılmaz');
  const pipe = !st.append && !st.move && !st.del && !!((tg && (tg.kind === 'col' || tg.kind === 'cell' || tg.kind === 'active')) || st.appendTo || st.names || st.link || st.apply || st.copySrc ||
    st.src.some(x => x.kind === 'expr' || x.kind === 'ref') || (st.list && tg && (tg.kind === 'sheet' || tg.kind === 'new')));
  ctx.hasTarget = !!tg;
  if (st.sameRow && (!pipe || !tg)) fail('`same row` (aynı satır) için hedef sütun gerekli: to K · to Sayfa2!K');
  if (pipe) {
    const sp = splitNameSource(wb, T, st);
    const al = valueAlias(wb, T, st, sp ? sp.src : st.src);
    let rows;
    if (cellSrc) rows = cellRows(ctx, st, T, src);
    else if (st.rows) rows = applyRows(T, st.rows);
    else if (!st.all && ctx.chain) rows = ctx.chain.filter(r => T.rowSet.has(r));
    else rows = T.rows.slice();
    if (rows.empty) { res.messages.push(`${onSheet(ctx, si)}${st.src.map(x => x.v).join(', ')} boş; hiçbir şey yazılmadı.`); rec.kind = 'write'; rec.count = 0; rec.cells = []; ctx.chain = []; res.steps.push(rec); return; }
    if (st.choose) { const ch = await doChoose(ctx, st, si, T, rows); rows = ch.rows; rec.term = ch.term; }
    const condEnv = makeEnv(wb, si, ctx.D, src === si ? T : null); condEnv.alias = al.map;
    rows = filterRows(condEnv, st.conds.map(c => compileRowExpr(condEnv, c.ast, '`if`')), rows);
    const srcCols = (sp ? sp.src : st.src).flatMap(x => x.kind === 'col' ? [resolveIn(wb, T, x.v)] : x.kind === 'ref' ? Array.from({ length: x.ref.c2 - x.ref.c1 + 1 }, (_, k) => x.ref.c1 + k) : []).filter(c => c >= 0);
    rows = await postFilters(ctx, st, si, T, rows, srcCols);
    // rastgele sayı: hücre hedefinde tek değer (to K5) ya da aralık kadar (to K5:K10); sütun hedefinde tablonun (süzülen) her satırına
    if (st.rnd && tg && (tg.kind === 'cell' || tg.kind === 'active')) { const r0 = rows.length ? rows[0] : T.rows.length ? T.rows[0] : 0; rows = Array.from({ length: st.rnd.count || 1 }, () => r0); }
    else if (st.rnd && !rows.length && !st.conds.length && tg && tg.kind === 'col') fail('Tabloda satır yok; rastgele sayıları hücreden aşağı yazmak için aralık yazın (ör. random 1 100 to K1:K10)');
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
  if (st.unique || st.sort || st.top || st.random || st.pick || st.pickAsk) rows = await postFilters(ctx, st, si, table(wb, si), rows, (st.src || []).filter(x => x.kind === 'col').map(x => resolveIn(wb, Tsi, x.v)).filter(c => c >= 0));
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
    else { deleteRows(wb, si, rows); refreshSummaries(wb, si); res.messages.push(`${onSheet(ctx, si)}${rows.length} satır silindi.`); }
  }
  ctx.chain = st.del || (st.move && !posMove) ? null : rows;
  res.steps.push(rec);
}
// ================= `from Sayfa` (başka sayfadan kaynak) · `lookup` (bir hücreyi arama kutusu yapma) =================
const LOOKUP_W = new Set(['lookup', 'bul']);
// adımın ilk sözcüğü `lookup`un yazım hatası mı (lokup · lookp · loookup): yerine lookup yazılınca adım lookup olarak okunuyorsa
function lookupTypo(src) {
  let tk; try { tk = lex(src, true); } catch (e) { return null; }
  const t = tk[0]; if (!t || t.t !== 'id' || !tk[1]) return null;
  const f = fold(t.v); if (f.length < 4 || LOOKUP_W.has(f) || kwOf(t) || Object.prototype.hasOwnProperty.call(COLORS, f)) return null;
  if (!(lev(f, 'lookup') <= (f.length >= 5 ? 2 : 1) || swapped(f, 'lookup'))) return null;
  return parseLookup('lookup' + src.slice(t.e)) ? t : null;
}
const FROM_W = new Set(['from', 'kaynak']);
// `lookup K1 in Sayfa2 get Fiyat, Kategori to L1 [by Ürün] [name A, B] [with list]` — adımın tamamıdır, parça sırası serbest
function parseLookup(src) {
  let tk; try { tk = lex(src, true); } catch (e) { return null; }
  const li = tk.findIndex(t => t.t === 'id' && LOOKUP_W.has(fold(t.v)));
  if (li < 0) return null;
  const nxt = tk[li + 1];
  // yalnız adımın başında ya da ardından hücre / in / get geliyorsa komuttur ("Bul" başlıklı sütun karışmasın)
  const isAddrT = t => !!t && t.t === 'id' && RE_ADDR.test(t.v);
  const keyW = t => t && t.t === 'id' ? fold(t.v) : '';
  // sütun boyu: `lookup Ürün in Sayfa2 get Kategori to C` (ardından ad + adımda get / getir)
  const colForm = !!nxt && (nxt.t === 'id' || nxt.t === 'str' || nxt.t === 'bq') && !isAddrT(nxt) && tk.some(t => ['get', 'getir'].includes(keyW(t)));
  if (!(isAddrT(nxt) || ['in', 'from', 'get', 'getir'].includes(keyW(nxt)) || (nxt && (nxt.t === 'id' || nxt.t === 'str') && tk[li + 2] && tk[li + 2].t === 'op' && tk[li + 2].v === '!') || colForm)) return null;
  const L = { kind: 'lookup', word: tk[li].v, s: 0, e: src.length, cell: null, col: null, sheet: null, get: null, all: false, by: null, pos: null, toCol: null, names: null, list: false, parts: [] };
  const errs = []; const E = (msg, t) => errs.push({ msg: '`' + L.word + '`: ' + msg, s: t ? t.s : 0, e: t ? t.e : src.length });
  const KEYS = new Set(['in', 'from', 'get', 'getir', 'by', 'to', 'with', 'liste', 'list', 'link', 'bagla']);
  const isKey = t => !!t && t.t === 'id' && (KEYS.has(fold(t.v)) || NAMEW.has(fold(t.v)) || LOOKUP_W.has(fold(t.v)));
  const isFill = t => !!t && ((t.t === 'op' && t.v === ',') || (t.t === 'id' && (t.v === 'and' || t.v === 've')));
  const cellAt = j => {
    // [Sayfa!]K1
    const a = tk[j];
    if (a && (a.t === 'id' || a.t === 'str') && tk[j + 1] && tk[j + 1].t === 'op' && tk[j + 1].v === '!' && isAddrT(tk[j + 2])) { const p = parseAddrRef(tk[j + 2].v); return { n: 3, v: { sheet: a.v, r: p.r, c: p.c } }; }
    if (isAddrT(a)) { const p = parseAddrRef(a.v); return { n: 1, v: { sheet: null, r: p.r, c: p.c } }; }
    return null;
  };
  // liste yerindeki Ad / İsim sütun adıdır; ardından başlık (düz sözcük) geliyorsa `name` anahtar kelimesidir (get Fiyat, Ad · get Fiyat name Tutar)
  const namAsCol = k => !!tk[k] && tk[k].t === 'id' && NAMEW.has(fold(tk[k].v)) && !(tk[k + 1] && (tk[k + 1].t === 'id' || tk[k + 1].t === 'str') && !isKey(tk[k + 1]) && !isFill(tk[k + 1]));
  const listAt = j => { const out = []; let k = j; while (k < tk.length) { const t = tk[k]; if (isKey(t) && !((k === j || isFill(tk[k - 1])) && namAsCol(k))) break; if (isFill(t)) { if ((isKey(tk[k + 1]) && !namAsCol(k + 1)) || !tk[k + 1]) break; k++; continue; } if (t.t === 'id' || t.t === 'str' || t.t === 'bq') { let e = k; if (t.t === 'id') while (tk[e + 1] && tk[e + 1].t === 'id' && !isKey(tk[e + 1]) && tk[e + 1].s > tk[e].e && src.slice(tk[e].e, tk[e + 1].s) === ' ' && false) e++; out.push(t.v); k = e + 1; continue; } break; } return { n: k - j, v: out }; };
  let j = 0;
  while (j < tk.length) {
    const t = tk[j], f = keyW(t);
    if (isFill(t)) { j++; continue; }
    if (j === li) { j++; const c = cellAt(j); if (c) { L.cell = c.v; j += c.n; } else if (tk[j] && (tk[j].t === 'id' || tk[j].t === 'str' || tk[j].t === 'bq') && (!isKey(tk[j]) || NAMEW.has(fold(tk[j].v)))) { L.col = { v: tk[j].v, s: tk[j].s, e: tk[j].e }; j++; } continue; }
    if (f === 'in' || f === 'from') { const a = tk[j + 1]; if (a && (a.t === 'id' || a.t === 'str') && !isKey(a)) { L.sheet = a.v; j += 2; } else { E('`' + t.v + '` sonrasında sayfa adı gerekli (ör. in Sayfa2)', t); j++; } continue; }
    if (f === 'get' || f === 'getir') { const a = tk[j + 1]; if (a && a.t === 'id' && (fold(a.v) === 'all' || fold(a.v) === 'hepsi' || fold(a.v) === 'tumu')) { L.all = true; j += 2; continue; } const l = listAt(j + 1); if (!l.v.length) E('`' + t.v + '` sonrasında getirilecek sütunlar gerekli (ör. get Fiyat, Kategori · get all)', t); L.get = (L.get || []).concat(l.v); j += 1 + l.n; continue; }
    if (f === 'by') { const a = tk[j + 1]; if (a && (a.t === 'id' || a.t === 'str' || a.t === 'bq') && (!isKey(a) || NAMEW.has(fold(a.v)))) { L.by = a.v; j += 2; } else { E('`by` sonrasında anahtar sütun gerekli (ör. by Ürün)', t); j++; } continue; }
    if (f === 'to') {
      const c = cellAt(j + 1), a = tk[j + 1];
      if (c) {
        // `to C19` · `to C19 and D19` · `to C19, D19` · `to C19:D19` (her getirilen sütun sırayla kendi hücresine)
        L.pos = c.v; j += 1 + c.n; const list = [c.v];
        for (;;) {
          if (tk[j] && tk[j].t === 'op' && tk[j].v === ':' && isAddrT(tk[j + 1])) {
            const p = parseAddrRef(tk[j + 1].v), a0 = list[list.length - 1];
            for (let r = Math.min(a0.r, p.r); r <= Math.max(a0.r, p.r); r++) for (let cc = Math.min(a0.c, p.c); cc <= Math.max(a0.c, p.c); cc++) if (!(r === a0.r && cc === a0.c)) list.push({ sheet: a0.sheet, r, c: cc });
            j += 2; continue;
          }
          let k = j; while (isFill(tk[k])) k++;
          const c2 = cellAt(k);
          if (c2) { if (c2.v.sheet == null) c2.v.sheet = list[0].sheet; list.push(c2.v); j = k + c2.n; continue; }
          break;
        }
        if (list.length > 1) L.posList = list;
      }
      else if (a && (a.t === 'id' || a.t === 'str') && tk[j + 2] && tk[j + 2].t === 'op' && tk[j + 2].v === '!' && tk[j + 3] && (tk[j + 3].t === 'id' || tk[j + 3].t === 'str')) { L.toCol = { sheet: a.v, v: tk[j + 3].v }; j += 4; }
      else if (a && (a.t === 'id' || a.t === 'str' || a.t === 'bq') && !isKey(a)) { L.toCol = { sheet: null, v: a.v }; j += 2; }
      else { E('`to` sonrasında hedef gerekli (arama kutusu: to L1 · to Sayfa3!B2 · sütun boyu: to C · to Sayfa2!C)', t); j++; }
      continue;
    }
    if (f === 'link' || f === 'bagla') { j++; continue; }   // lookup zaten canlı formül yazar
    if (NAMEW.has(f)) { const k0 = j + 1; let k = k0; const out = []; let cur = []; while (k < tk.length && !isKey(tk[k])) { const q = tk[k]; if (q.t === 'op' && q.v === ',') { if (cur.length) out.push(cur.join(' ')); cur = []; } else if (q.t === 'str') { if (cur.length) out.push(cur.join(' ')); cur = []; out.push(q.v); } else if (q.t === 'id' || q.t === 'num') cur.push(src.slice(q.s, q.e).replace(/_/g, ' ')); else break; k++; } if (cur.length) out.push(cur.join(' ')); if (!out.length) E('`name` sonrasında başlık gerekli', t); L.names = out; j = k; continue; }
    if (f === 'with' && tk[j + 1] && ['list', 'liste'].includes(keyW(tk[j + 1]))) { L.list = true; j += 2; continue; }
    if (f === 'liste' || f === 'list') { L.list = true; j++; continue; }
    if (!L.cell) { const c = cellAt(j); if (c) { L.cell = c.v; j += c.n; continue; } }
    E('`' + (t.raw || t.v) + '` anlaşılmadı. Biçim: lookup K1 in Sayfa2 get Fiyat, Kategori to L1 (arama kutusu) · lookup Ürün in Sayfa2 get Kategori to C (her satır için); isteğe bağlı: by Ürün · name … · with list. in yazılmazsa etkin sayfada aranır', t); j++;
    if (errs.length) break;   // tek, anlaşılır hata
  }
  if (!errs.length) {
    if (!L.cell && !L.col) E('arama hücresi ya da sütunu gerekli (ör. lookup K1 in Sayfa2 get Fiyat to L1 · lookup Ürün in Sayfa2 get Kategori to C)');
    else if (!L.all && !(L.get && L.get.length)) E('getirilecek sütunlar gerekli (ör. get Fiyat, Kategori · get all)');
    else if (L.col && !L.toCol && !L.pos) E('her satır için arama: hedef sütun gerekli (ör. lookup ' + L.col.v + ' ' + (L.sheet ? 'in ' + L.sheet + ' ' : '') + 'get ' + (L.all ? 'all' : L.get[0]) + ' to K)');
    else if (L.col && L.list) E('`with list` (açılır liste) yalnız arama hücresinde olur (lookup K1 … with list)');
    else if (L.cell && L.toCol) E('arama kutusunda hedef bir hücre olmalı (ör. to ' + (/^[A-Za-z]{1,3}$/.test(L.toCol.v) ? L.toCol.v.toUpperCase() + (L.cell.r + 1) : 'L1') + '); her satır için arama: lookup <Sütun> … to ' + L.toCol.v);
  }
  return { L, errs };
}
// ================= Canlı kural: `rule Fiyat > 3000 color red` → sheet.cf (koşullu biçim; veri değişince renk de değişir) =================
// Kural biçimi (sheet.cf öğesi): { type, range:{r1,c1,r2,c2}, style:{bg,fc,b}, a, b, pct, period, set, formula, live:true, src:'komut metni' }
// type: gt lt ge le eq ne between contains notcontains begins ends blank notblank dup unique top bottom above below neg date formula scale bar icons
const RULE_W = new Set(['rule', 'kural']), RULES_W = new Set(['rules', 'kurallar']), RULEDEL_W = new Set(['del', 'delete', 'sil', 'remove', 'kaldir', 'clear', 'temizle']);
const RULE_ONE = new Set(['rule', 'kural', 'kurali']), RULE_ALL = new Set(['rules', 'kurallar', 'kurallari']);
const PERIOD_W = [
  [['last', '7', 'days'], 'last7Days'], [['son', '7', 'gun'], 'last7Days'], [['this', 'week'], 'thisWeek'], [['bu', 'hafta'], 'thisWeek'], [['last', 'week'], 'lastWeek'], [['gecen', 'hafta'], 'lastWeek'],
  [['next', 'week'], 'nextWeek'], [['gelecek', 'hafta'], 'nextWeek'], [['this', 'month'], 'thisMonth'], [['bu', 'ay'], 'thisMonth'], [['last', 'month'], 'lastMonth'], [['gecen', 'ay'], 'lastMonth'],
  [['next', 'month'], 'nextMonth'], [['gelecek', 'ay'], 'nextMonth'], [['today'], 'today'], [['bugun'], 'today'], [['yesterday'], 'yesterday'], [['dun'], 'yesterday'], [['tomorrow'], 'tomorrow'], [['yarin'], 'tomorrow']];
const PERIOD_TR = { today: 'bugün', yesterday: 'dün', tomorrow: 'yarın', last7Days: 'son 7 gün', thisWeek: 'bu hafta', lastWeek: 'geçen hafta', nextWeek: 'gelecek hafta', thisMonth: 'bu ay', lastMonth: 'geçen ay', nextMonth: 'gelecek ay' };
const RULE_WORD = {   // tek sözcüklü yüklem → tür (Türkçe çekimler dahil)
  dup: 'dup', dups: 'dup', duplicate: 'dup', duplicates: 'dup', yinelenen: 'dup', tekrar: 'dup', tekrarlanan: 'dup', unique: 'unique', benzersiz: 'unique', tekil: 'unique',
  blank: 'blank', empty: 'blank', bos: 'blank', bossa: 'blank', notblank: 'notblank', filled: 'notblank', dolu: 'notblank', doluysa: 'notblank', negative: 'neg', negatif: 'neg', neg: 'neg',
  scale: 'scale', skala: 'scale', bar: 'bar', bars: 'bar', databar: 'bar', cubuk: 'bar', icons: 'icons', icon: 'icons', simge: 'icons', simgeler: 'icons'
};
const TEXT_W = { contains: 'contains', has: 'contains', icerir: 'contains', iceriyorsa: 'contains', icersin: 'contains', begins: 'begins', starts: 'begins', startswith: 'begins', baslar: 'begins', basliyorsa: 'begins',
  ends: 'ends', endswith: 'ends', biter: 'ends', bitiyorsa: 'ends', icermez: 'notcontains', icermiyorsa: 'notcontains', notcontains: 'notcontains' };
const ICON_SETS = ['3Arrows', '3ArrowsGray', '3Flags', '3TrafficLights1', '3TrafficLights2', '3Signs', '3Symbols', '3Symbols2', '3Stars', '3Triangles', '4Arrows', '4ArrowsGray', '4RedToBlack', '4Rating', '4TrafficLights', '5Arrows', '5ArrowsGray', '5Rating', '5Quarters', '5Boxes'];
const ICON_W = { arrows: 'Arrows', arrow: 'Arrows', oklar: 'Arrows', ok: 'Arrows', flags: 'Flags', bayrak: 'Flags', bayraklar: 'Flags', traffic: 'TrafficLights1', trafik: 'TrafficLights1', lights: 'TrafficLights1', isik: 'TrafficLights1', isiklar: 'TrafficLights1',
  signs: 'Signs', isaretler: 'Signs', symbols: 'Symbols', semboller: 'Symbols', stars: 'Stars', yildiz: 'Stars', yildizlar: 'Stars', triangles: 'Triangles', ucgen: 'Triangles', ucgenler: 'Triangles', rating: 'Rating', puan: 'Rating', quarters: 'Quarters', ceyrek: 'Quarters', boxes: 'Boxes', kutu: 'Boxes', kutular: 'Boxes', gray: 'ArrowsGray', gri: 'ArrowsGray' };
const STYLE_TEXT_W = new Set(['text', 'yazi', 'font']), STYLE_BOLD_W = new Set(['bold', 'kalin']), ROW_MOD_W = new Set(['row', 'satir', 'satiri']);
const RTYPE_TR = { gt: '>', lt: '<', ge: '>=', le: '<=', eq: '==', ne: '!=', between: 'arasında', contains: 'içerir', notcontains: 'içermez', begins: 'ile başlar', ends: 'ile biter', blank: 'boş', notblank: 'dolu',
  dup: 'yinelenen', unique: 'benzersiz', top: 'en büyük', bottom: 'en küçük', above: 'ortalamanın üstü', below: 'ortalamanın altı', neg: 'negatif', date: 'tarih', formula: 'formül', scale: 'renk skalası', bar: 'veri çubuğu', icons: 'simgeler' };
// `rule …` · `rules` · `del rule 2` adımını ayrıştırır; kural adımı değilse null
// ================= adlı tablo (aynı sayfada ayrı tablo): make table X · table X add A1=Kerem · column1=AD · add … to table X =================
// X = tablonun adı. Tablo: ad hücresi (kalın) + altında başlık satırı + veri satırları; sheet.tables'ta { name, r: başlık satırı, c, w } tutulur.
// Tablo içi adres: A1 = tablonun 1. sütunu, 1. veri satırı (sayfanın A1'i değil). column1 / col2 / sütun3 / kolon1 = o sütunun başlığı.
const TBL_NAME = '("[^"]+"|\'[^\']+\'|[\\p{L}_][\\p{L}\\p{N}_.\\-]*)';
const TBL_WORD = '(?:table|tablo|tabloyu|tablosu|tablosuna|tablosunun|tablonun)';
const TBL_FW = '(?:filter|filtre|filtreyi|filtresi|filtresini|s[üu]zge[çc]|s[üu]zgeci|s[üu]zgecini|s[üu]zgeci|autofilter)';
const TBL_C = '(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3}|[\\p{L}]+)(?![\\p{L}\\p{N}_#=:])';
const unq = s => /^["']/.test(s) ? s.slice(1, -1) : s;
// renk adı (Türkçe / İngilizce, COLORS) ya da #hex → '#rrggbb'; none / yok → null; tanınmazsa undefined
function tblColor(w) {
  if (/^#[0-9a-f]{3}$/i.test(w)) return ('#' + w[1] + w[1] + w[2] + w[2] + w[3] + w[3]).toLowerCase();
  if (/^#[0-9a-f]{6}$/i.test(w)) return w.toLowerCase();
  const f = fold(w); return Object.prototype.hasOwnProperty.call(COLORS, f) ? COLORS[f] : undefined;
}
// tablo süzgeci: make filter to tablo X · add filter to table X · filter table X · table X filter · süzgeç koy tablo X (koy) ·
// del filter table X · remove filter from table X · filtreyi kaldır tablo X · table X no filter (kaldır) · clear filter table X (▾ kalır, hepsi görünür)
function parseTblFilter(s) {
  const NM = TBL_NAME, TW = TBL_WORD, FW = TBL_FW, A = '(?:(?:the|a|an)\\s+)?', P = '(?:(?:to|on|for|in|into|onto|from|of)\\s+)?';
  const out = (mode, word, name) => ({ R: { kind: 'table', op: 'filter', mode, word, name: unq(name) }, errs: [] });
  const re = x => new RegExp(x, 'iu'); let m;
  if ((m = re('^(del|delete|remove|drop|sil|kald[ıi]r|turn\\s+off|switch\\s+off)\\s+' + A + FW + '\\s+' + P + A + '(?:' + TW + '\\s+)?' + NM + '$').exec(s))) return out('off', m[1], m[2]);
  if ((m = re('^' + FW + '\\s+(?:off|kald[ıi]r|sil|kapat)\\s+' + P + A + '(?:' + TW + '\\s+)?' + NM + '$').exec(s))) return out('off', 'filter off', m[1]);
  if ((m = re('^' + TW + '\\s+' + NM + '\\s+(?:' + TW + '\\s+)?(?:(?:no|without)\\s+' + FW + '|' + FW + '\\s+(?:off|kald[ıi]r|sil|kapat|yok))$').exec(s))) return out('off', 'filter off', m[1]);
  if ((m = re('^' + NM + '\\s+' + TW + '\\s+' + FW + '\\s+(?:kald[ıi]r|sil|kapat)$').exec(s))) return out('off', 'filter off', m[1]);
  if ((m = re('^(clear|reset|temizle|s[ıi]f[ıi]rla)\\s+' + A + FW + '\\s+' + P + A + '(?:' + TW + '\\s+)?' + NM + '$').exec(s))) return out('clear', m[1], m[2]);
  if ((m = re('^' + FW + '\\s+(?:clear|reset|temizle|s[ıi]f[ıi]rla)\\s+' + P + A + '(?:' + TW + '\\s+)?' + NM + '$').exec(s))) return out('clear', 'filter clear', m[1]);
  if ((m = re('^' + TW + '\\s+' + NM + '\\s+(?:' + FW + '\\s+(?:clear|reset|temizle|s[ıi]f[ıi]rla)|show\\s+all|hepsini\\s+g[öo]ster)$').exec(s))) return out('clear', 'filter clear', m[1]);
  if ((m = re('^(make|add|put|set|apply|create|insert|turn\\s+on|switch\\s+on|koy|ekle|yap|a[çc])\\s+' + A + FW + '\\s+' + P + A + '(?:' + TW + '\\s+)?' + NM + '$').exec(s))) return out('on', m[1], m[2]);
  if ((m = re('^' + FW + '\\s+(?:(?:koy|ekle|yap|a[çc]|on)\\s+)?' + P + A + TW + '\\s+' + NM + '$').exec(s))) return out('on', 'filter', m[1]);
  if ((m = re('^' + FW + '\\s+(?:koy|ekle|yap|a[çc])\\s+' + NM + '$').exec(s))) return out('on', 'filter', m[1]);
  if ((m = re('^' + TW + '\\s+' + NM + '\\s+(?:' + FW + '|with\\s+' + FW + ')(?:\\s+(?:on|koy|ekle|a[çc]))?$').exec(s))) return out('on', 'filter', m[1]);
  if ((m = re('^' + NM + '\\s+' + TW + '\\s+' + FW + '(?:\\s+(?:koy|ekle|a[çc]))?$').exec(s))) return out('on', 'filter', m[1]);
  return null;
}
// sırala anahtarları: Puan desc, Ad · Puan büyükten küçüğe · `Birim Fiyat` azalan
const TBL_DIR = /\s+(asc|ascending|artan|a-z|desc|descending|azalan|z-a|ters|b[üu]y[üu]kten\s+k[üu][çc][üu][ğg]e|k[üu][çc][üu]kten\s+b[üu]y[üu][ğg]e)$/iu;
function tblSortR(word, name, txt) {
  const keys = [], errs = [];
  for (let part of String(txt || '').split(/\s*,\s*|\s+(?:and|ve)\s+/iu)) {
    part = part.trim(); if (!part) continue; let desc = false; const d = TBL_DIR.exec(part);
    if (d) { desc = /^(desc|descending|azalan|z-a|ters|b[üu]y)/iu.test(d[1]); part = part.slice(0, d.index).trim(); }
    part = part.replace(/^(?:by|göre|gore)\s+/iu, '').replace(/^[`"'](.*)[`"']$/u, '$1').trim();
    if (part) keys.push({ col: part, desc });
  }
  if (!keys.length) errs.push({ msg: `\`${word}\`: hangi sütuna göre? (ör. table ${name} sort Puan desc · sırala tablo ${name} Puan azalan)` });
  return { R: { kind: 'table', op: 'sort', word, name, keys }, errs };
}
function parseTable(src) {
  const t = cleanText(src); let s = t.trim();
  // Türkçe sıra: buraya 3x5 tablo yap · Satış adında 3x5 tablo yap → tablo yap … (buraya sona)
  { let tm = /^(?:(here|buraya|burada)\s+)?(?!(?:make|create|build|olu[sş]tur|yap|kur|table|tablo)\s)(.+?)\s+(?:bir\s+)?(?:table|tablo)\s+(yap|olu[sş]tur|kur)$/iu.exec(s);
    if (tm && !/(^|\s)(to|from|in|if|then)\s/i.test(tm[2] + ' ')) s = 'tablo yap ' + tm[2].replace(/^("[^"]+"|\S+)\s+(?:ad[ıi]nda|adl[ıi]|isimli)(?=\s|$)/iu, 'name $1') + (tm[1] ? ' ' + tm[1] : '');
    else if ((tm = /^(here|buraya|burada)\s+(?:bir\s+)?(?:table|tablo)\s+(yap|olu[sş]tur|kur)(?:\s+(.*))?$/iu.exec(s))) s = 'tablo yap ' + (tm[3] || '') + ' ' + tm[1]; }
  // tek başına başlık / satır ataması: column1=AD · col2=Soyad, col3=Yaş · row1=Kalem → son kurulan / düzenlenen adlı tablo (yoksa ana tablo)
  if (/^(?:col[a-zçğıöşü]*|kolon[a-zçğıöşü]*|s[uü]tun[a-zçğıöşü]*|header|ba[sş]l[ıi]k|row|sat[ıi]r)\s*\d+\s*[=:]/iu.test(s)) return tblBody({ kind: 'table', op: 'edit', word: s.split(/[\s\d=:]/)[0], name: null, last: true }, s);
  const TF = parseTblFilter(s); if (TF) return TF;
  if (!/(^|[\s,])(table|tablo|tabloyu|tablosu|tablosuna|tablosunun|tablonun|tables|tablolar)(?![\p{L}\p{N}_])/iu.test(s)) return null;
  let m;
  if ((m = /^(tables|tablolar|(?:list|show|göster|goster)\s+(?:tables|tablolar))$/iu.exec(s))) return { R: { kind: 'table', op: 'list', word: m[1] }, errs: [] };
  if ((m = new RegExp('^(del|delete|remove|drop|sil|kald[ıi]r)\\s+' + TBL_WORD + '\\s+' + TBL_NAME + '$', 'iu').exec(s))) return { R: { kind: 'table', op: 'del', word: m[1], name: unq(m[2]) }, errs: [] };
  if ((m = new RegExp('^(?:rename\\s+' + TBL_WORD + '\\s+' + TBL_NAME + '|' + TBL_WORD + '\\s+' + TBL_NAME + '\\s+rename)\\s+(?:to\\s+|as\\s+)?' + TBL_NAME + '$', 'iu').exec(s))) return { R: { kind: 'table', op: 'rename', word: 'rename', name: unq(m[1] || m[2]), to: unq(m[3]) }, errs: [] };
  // add A1=Kerem, B1=25 to table X (atamalı) = table X add …
  if ((m = new RegExp('^(add|ekle|set)\\s+(.+?)\\s+(?:to|into|in)\\s+' + TBL_WORD + '\\s+' + TBL_NAME + '$', 'iu').exec(s)) && /=/.test(m[2].replace(/"[^"]*"|'[^']*'/g, ''))) {
    return tblBody({ kind: 'table', op: 'edit', word: m[1], name: unq(m[3]) }, 'add ' + m[2]);
  }
  // boyut / renk: resize table X 4x5 · size table X 3x6 · color table X red · renk tablo X mavi
  if ((m = new RegExp('^(resize|size|boyutland[ıi]r|boyut)\\s+' + TBL_WORD + '\\s+' + TBL_NAME + '\\s+(.+)$', 'iu').exec(s))) return tblBody({ kind: 'table', op: 'edit', word: m[1], name: unq(m[2]) }, 'size ' + m[3]);
  // tabloya göreli / koşullu boyama: table X paint A3 green · table X paint green if > 4 (çıplak ad: Tablo1 A3 green)
  if ((m = new RegExp('^' + TBL_WORD + '\\s+' + TBL_NAME + '\\s+(paint|boya)\\s+(.+)$', 'iu').exec(s))) return { R: { kind: 'table', op: 'paint', word: m[2], name: unq(m[1]), txt: m[3] }, errs: [] };
  // yerinde sırala (yalnız tablonun satırları, yalnız tablonun sütunları): sort table X by Puan desc · table X sort Puan · sırala tablo X Puan azalan
  if ((m = new RegExp('^(sort|s[ıi]rala|order)\\s+' + TBL_WORD + '\\s+' + TBL_NAME + '(?:\\s+(.*))?$', 'iu').exec(s))) return tblSortR(m[1], unq(m[2]), m[3]);
  if ((m = new RegExp('^' + TBL_WORD + '\\s+' + TBL_NAME + '\\s+(sort|s[ıi]rala|order)(?![\\p{L}\\p{N}_])(?:\\s+(.*))?$', 'iu').exec(s))) return tblSortR(m[2], unq(m[1]), m[3]);
  if ((m = new RegExp('^(colou?r|renk|boya|paint)\\s+' + TBL_WORD + '\\s+' + TBL_NAME + '\\s+(.+)$', 'iu').exec(s))) return tblBody({ kind: 'table', op: 'edit', word: m[1], name: unq(m[2]) }, (new RegExp('^' + TBL_C + '\\s*$', 'iu').test(m[3].trim()) ? 'color ' : '') + m[3]);
  let rest = null, word = null;
  if ((m = new RegExp('^(make|create|build|olu[sş]tur|yap|kur)\\s+(?:a\\s+|an\\s+|the\\s+)?(?:new\\s+|yeni\\s+)?' + TBL_WORD + '(?![\\p{L}\\p{N}_])\\s*(.*)$', 'iu').exec(s))) { word = m[1]; rest = m[2]; }
  else if ((m = new RegExp('^' + TBL_WORD + '\\s+(?:yap|olu[sş]tur|kur)(?![\\p{L}\\p{N}_])\\s*(.*)$', 'iu').exec(s))) { word = 'tablo yap'; rest = m[1]; }
  else if ((m = new RegExp('^(?:(?:in|inside|into|to)\\s+)?' + TBL_WORD + '\\s+' + TBL_NAME + '\\s+(.+)$', 'iu').exec(s)) && TBL_EDIT_RE.test(m[2])) {
    return tblBody({ kind: 'table', op: 'edit', word: 'table', name: unq(m[1]) }, m[2]);
  }
  if (rest == null) return null;
  const R = { kind: 'table', op: 'make', word, name: null };
  // ad: make table X · make table name X · make table "Satış 2026" (yazılmazsa Tablo1, Tablo2…)
  rest = rest.trim();
  { const hm = /^(?:(?:to|at|in|into)\s+)?(here|buraya|burada|bura)(?![\p{L}\p{N}_])\s*/iu.exec(rest); if (hm) { R.here = hm[1]; rest = rest.slice(hm[0].length); } }
  m = new RegExp('^(?:(?:name|named|ad[ıi]?|isim|called)\\s+)?' + TBL_NAME + '(?=\\s|,|$)', 'iu').exec(rest);
  if (m && !TBL_KWS.test(rest) && !/^[^\s=]+\s*=/.test(rest) && !/^(?:name|ad[ıi]?|isim)\s+(?:colou?r|renk|rengi)\s/iu.test(rest)) { R.name = unq(m[1]); rest = rest.slice(m[0].length); }
  return tblBody(R, rest);
}
// make table'dan sonra ad sanılmayacak sözcükler
const TBL_KWS = /^(add|ekle|at|to|konum|yer|here|buraya|burada|bura|columns?|cols?|with|without|ile|kolonlar|s[uü]tunlar|headers?|ba[sş]l[ıi]k(?:lar)?|size|boyut|boyutu|colou?r|renk|rengi|renkli|body|g[öo]vde|title|zebra|banded|stripes?|striped|[şs]eritli|bantl[ıi]|borders?|bordered|kenarl[ıi]k|kenarl[ıi]|kenarl[ıi]ks[ıi]z|filter|filtre|filtreli|filtresiz|s[üu]zge[çc]|s[üu]zge[çc]li|s[üu]zge[çc]siz|autofilter|no|row\s*\d|sat[ıi]r\s*\d)(?![\p{L}\p{N}_])/iu;
// table X … : ardından düzenleme gelirse
const TBL_EDIT_RE = /^(add|ekle|set|columns?|cols?|col[a-zçğıöşü]*\s*\d|kolon|s[uü]tun|header|ba[sş]l[ıi]k|[A-Za-z]{1,3}\d+\s*=|[A-Za-z]\s*=|row\s*\d+\s*[=:]|sat[ıi]r\s*\d+\s*[=:]|size|boyut|resize|\d+\s*[x×*]\s*\d+|\d+\s*(?:s[üu]tun|columns?|cols?|sat[ıi]r|rows?)(?![\p{L}])|colou?r|renk|rengi|body|g[öo]vde|rows\s|title|zebra|banded|stripes?|striped|[şs]eritli|bantl[ıi]|borders?|bordered|kenarl|no\s|without\s)/iu;
// tablonun gövdesi: name X · at E1 / to K · 3x4 · color blue · zebra · border · filter · columns Ad, Soyad · column1=AD · row1=Kalem;5 ·
// add A1=Kerem, A2=Öztürk · add Ali, 25 (yeni satır)
function tblBody(R, body) {
  const errs = []; R.cols = []; R.sets = []; R.rows = []; R.at = null;
  let s = body, mode = R.op === 'make' ? 'cols' : 'add', cur = null, i = 0;
  const STOP = '\\s+(?:add|ekle|columns?|cols?)\\s|\\s+(?:to|at)\\s+\\$?[A-Za-z]{1,3}\\$?\\d*(?![\\p{L}\\p{N}_])|\\s+(?:size|boyut|boyutu|resize)\\s|\\s+\\d+\\s*[x×*]\\s*\\d+(?![\\p{L}\\p{N}_])|\\s+\\d+\\s*(?:s[üu]tun|columns?|cols?|sat[ıi]r|rows?)(?![\\p{L}])' +
    '|\\s+(?:colou?r|renk|rengi|renkli|headers?|ba[sş]l[ıi]k|body|g[öo]vde|title|zebra|banded|stripes?|striped|[şs]eritli|bantl[ıi]|borders?|bordered|kenarl[ıi]k|kenarl[ıi]|kenarl[ıi]ks[ıi]z|filter|filtre|filtreli|filtresiz|s[üu]zge[çc]|s[üu]zge[çc]li|s[üu]zge[çc]siz|autofilter|no|without)(?![\\p{L}\\p{N}_])' +
    '|\\s+(?:row|sat[ıi]r)\\s*\\d+\\s*[=:]|\\s+(?:(?:to|at|in|into)\\s+)?(?:here|buraya|burada|bura)(?![\\p{L}\\p{N}_])';
  // değer: virgüle, sonraki anahtar sözcüğe ya da sonraki atamaya (… A2=öztürk colom1=AD) kadar
  const VAL = new RegExp('^("(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|[^,]*?)(?=\\s*,|' + STOP + '|\\s+(?:col[a-zçğıöşü]*|kolon[a-zçğıöşü]*|s[uü]tun[a-zçğıöşü]*|header|ba[sş]l[ıi]k)\\s*(?:\\d+|[A-Za-z])\\s*[=:]|\\s+[A-Za-z]{1,3}[1-9]\\d{0,6}\\s*[=:]|\\s*$)', 'iu');
  const val = x => {
    x = x.trim(); if (/^["']/.test(x)) return { v: x.slice(1, -1), quoted: true };
    if (/^(?:[^\s!]+!)?\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6}$/.test(x)) return { v: x, ref: x };
    const it = valItem(null, x, 0, 0); return it.kind === 'num' ? { v: it.num } : it.kind === 'date' ? { v: it.serial, date: true } : { v: x };
  };
  const txt = x => { x = x.trim(); return /^["']/.test(x) ? x.slice(1, -1) : x; };   // başlık metin kalır (column1=1 → "1")
  const style = () => R.style || (R.style = {});
  const color = (w, what) => { const c = tblColor(w); if (c === undefined) { const sg = closest(w, Object.keys(COLORS)); errs.push({ msg: `\`${w}\` rengi tanınmıyor (${what})` + (sg ? `; \`${sg}\` mı?` : ' (red green blue yellow orange purple pink gray, kırmızı yeşil mavi sarı…, #hex)') }); return false; } return c; };
  const re = x => new RegExp(x, 'iu');
  while (s.length && i++ < 500) {
    s = s.replace(/^[\s,]+/, ''); if (!s) break;
    let m;
    if (!R.name && (m = re('^(?:name|named|ad[ıi]?|isim|called)\\s+' + TBL_NAME).exec(s)) && !re('^(?:name|ad[ıi]?|isim)\\s+(?:colou?r|renk|rengi)\\s').test(s)) { R.name = unq(m[1]); s = s.slice(m[0].length); continue; }
    // boyut: 3x4 · 3×4 · 3*4 · size 3x4 · boyut 3x4 · 3 sütun 4 satır · 4 rows 3 cols · 4 satır (yalnız satır) · 3 sütun (yalnız sütun) = sütun × VERİ satırı
    if ((m = /^(?:(?:size|boyut|boyutu|resize)\s+)?(\d+)\s*[x×*]\s*(\d+)(?![\p{L}\p{N}_])/iu.exec(s))) { R.size = { w: +m[1], h: +m[2] }; s = s.slice(m[0].length); continue; }
    if ((m = /^(?:(?:size|boyut|boyutu|resize)\s+)?(\d+)\s*(s[üu]tun|columns?|cols?|kolon|sat[ıi]r|rows?)(?![\p{L}])(?:\s*(?:,|ve|and|x|×)?\s*(\d+)\s*(s[üu]tun|columns?|cols?|kolon|sat[ıi]r|rows?)(?![\p{L}]))?/iu.exec(s))) {
      const isC = w => /^(s[üu]tun|col|kolon)/iu.test(w), z = R.size || (R.size = { w: null, h: null });
      z[isC(m[2]) ? 'w' : 'h'] = +m[1]; if (m[3]) z[isC(m[4]) ? 'w' : 'h'] = +m[3];
      s = s.slice(m[0].length); continue;
    }
    if ((m = /^(?:size|boyut|boyutu|resize)(?![\p{L}\p{N}_])/iu.exec(s))) { errs.push({ msg: '`' + m[0] + '` sonrasında boyut gerekli: 3x4 (3 sütun, 4 satır)' }); break; }
    // yer: here / buraya / to here = tıklanan hücre (ad hücresi; at E1 gibi) · at E1 · to K (K sütununda tablonun sığdığı ilk boş yer) · to K sütunu
    if ((m = /^(?:(?:to|at|in|into)\s+)?(here|buraya|burada|bura)(?![\p{L}\p{N}_])/iu.exec(s))) {
      if (R.op !== 'make') { errs.push({ msg: `\`${m[0]}\` yalnız tablo kurarken yazılır (make table X 3x5 here); var olan tabloyu taşımak için önce silin` }); break; }
      R.here = m[1]; s = s.slice(m[0].length); continue;
    }
    if ((m = /^(?:at|konum|yer|to|in)\s+\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})(?![\p{L}\p{N}_])/iu.exec(s))) { R.at = { r: +m[2] - 1, c: X.colIndex(m[1].toUpperCase()) }; s = s.slice(m[0].length); continue; }
    if ((m = /^(?:at|to)\s+\$?([A-Za-z]{1,3})(?:\s+(?:column|col|s[üu]tun[a-zçğıöşü]*))?(?=$|[\s,])/iu.exec(s)) && R.op === 'make') { R.at = { r: null, c: X.colIndex(m[1].toUpperCase()) }; s = s.slice(m[0].length); continue; }
    // renk / görünüm: color blue · renk mavi · header color red · başlık rengi mavi · body color … · rows color … · title color … · zebra [renk] · border · no border
    if ((m = re('^(?:header|headers|ba[sş]l[ıi]k|ba[sş]l[ıi]klar)\\s+(?:(?:colou?r|renk|rengi)\\s+)?' + TBL_C).exec(s)) && (tblColor(m[1]) !== undefined || /\s(colou?r|renk|rengi)\s/i.test(m[0] + ' '))) { const c = color(m[1], 'başlık'); if (c === false) break; style().hdr = c; s = s.slice(m[0].length); continue; }
    if ((m = re('^(?:body|rows|row|g[öo]vde|sat[ıi]rlar|sat[ıi]r|data|veri)\\s+(?:colou?r|renk|rengi)\\s+' + TBL_C).exec(s))) { const c = color(m[1], 'satırlar'); if (c === false) break; style().body = c; s = s.slice(m[0].length); continue; }
    if ((m = re('^(?:title|name|ad|ad[ıi]n[ıi]n|isim)\\s+(?:colou?r|renk|rengi)\\s+' + TBL_C).exec(s))) { const c = color(m[1], 'tablo adı'); if (c === false) break; style().title = c; s = s.slice(m[0].length); continue; }
    if ((m = re('^(?:colou?r|renk|rengi|renkli|boya|paint)\\s+' + TBL_C).exec(s))) { const c = color(m[1], 'başlık'); if (c === false) break; style().hdr = c; s = s.slice(m[0].length); continue; }
    if ((m = /^(?:no\s+colou?r|renksiz)(?![\p{L}\p{N}_])/iu.exec(s))) { style().hdr = null; style().body = null; style().zebra = false; s = s.slice(m[0].length); continue; }
    if ((m = /^(?:no\s+(?:zebra|bands?|stripes?)|zebras[ıi]z|[şs]eritsiz|bants[ıi]z)(?![\p{L}\p{N}_])/iu.exec(s))) { style().zebra = false; s = s.slice(m[0].length); continue; }
    if ((m = re('^(?:zebra|banded(?:\\s+rows)?|bands|stripes|striped|[şs]eritli|bantl[ıi])(?![\\p{L}\\p{N}_])(?:\\s+' + TBL_C + ')?').exec(s))) {
      let z = true; if (m[1]) { const c = tblColor(m[1]); if (c !== undefined && c) z = c; else m = [m[0].slice(0, m[0].length - m[1].length).trimEnd()]; }
      style().zebra = z; s = s.slice(m[0].length); continue;
    }
    if ((m = /^(?:no\s+borders?|without\s+borders?|kenarl[ıi]ks[ıi]z|[çc]er[çc]evesiz)(?![\p{L}\p{N}_])/iu.exec(s))) { style().border = false; s = s.slice(m[0].length); continue; }
    if ((m = /^(?:borders?|bordered|with\s+borders?|kenarl[ıi]k|kenarl[ıi]|[çc]er[çc]eve(?:li)?|grid\s*lines?|[çc]izgili)(?![\p{L}\p{N}_])/iu.exec(s))) { style().border = true; s = s.slice(m[0].length); continue; }
    // süzgeç: filter · with filter · filtreli · süzgeçli · no filter · filtresiz
    if ((m = /^(?:no\s+filter|without\s+filter|filter\s+off|filtresiz|s[üu]zge[çc]siz)(?![\p{L}\p{N}_])/iu.exec(s))) { R.filter = false; s = s.slice(m[0].length); continue; }
    if ((m = /^(?:with\s+)?(?:filter|filtre|filtreli|s[üu]zge[çc]|s[üu]zge[çc]li|autofilter)(?:\s+on)?(?![\p{L}\p{N}_=:])(?!\s*[=:])/iu.exec(s))) { R.filter = true; s = s.slice(m[0].length); continue; }
    // satır ataması: row1=Kalem · row1=Kalem;5;10 (soldan sağa) · satır2=… · row 2 = … (ardından gelen virgüllü değerler de o satıra)
    if ((m = /^(?:row|sat[ıi]r)\s*(\d+)\s*[=:]\s*/iu.exec(s))) {
      const n = +m[1] - 1, rest = s.slice(m[0].length), v = VAL.exec(rest), raw = v ? v[1] : rest;
      if (n < 0) { errs.push({ msg: `\`${m[0].trim()}\`: satır numarası 1'den başlar` }); break; }
      if (!raw.trim()) { errs.push({ msg: `\`${m[0].trim()}\` sonrasında değer gerekli (ör. row1=Kalem · row1=Kalem;5;10)` }); break; }
      cur = raw.split(';').map(x => val(x)); R.sets.push({ kind: 'row', row: n, vals: cur }); mode = 'rowcont';
      s = rest.slice(raw.length); continue;
    }
    // atama: column1=AD · col 2 = Soyad · sütun3: Yaş · A1=Kerem · B=Soyad (B sütununun başlığı)
    if ((m = /^(?:(col[a-zçğıöşü]*|kolon[a-zçğıöşü]*|s[uü]tun[a-zçğıöşü]*|header|ba[sş]l[ıi]k)\s*(\d+|[A-Za-z](?![\p{L}\p{N}_]))|([A-Za-z]{1,3})([1-9]\d{0,6})|([A-Za-z]))\s*[=:]\s*/iu.exec(s))) {
      const rest = s.slice(m[0].length), v = VAL.exec(rest), raw = v ? v[1] : rest;
      if (!raw.trim()) { errs.push({ msg: `\`${m[0].trim()}\` sonrasında değer gerekli (ör. column1=Ad · A1=Kerem)` }); break; }
      if (m[1]) {
        const n = /^\d+$/.test(m[2]) ? +m[2] - 1 : X.colIndex(m[2].toUpperCase());
        if (n < 0 || n > 200) { errs.push({ msg: `\`${m[0].trim()}\`: sütun numarası 1'den başlar` }); break; }
        R.sets.push({ kind: 'hdr', i: n, v: txt(raw) });
      } else if (m[3]) {
        const ci = X.colIndex(m[3].toUpperCase());
        // tablo içi adres A1..Z9 gibi kısa olmalı: ROW1 / ABC1 gibi uzak sütun tabloyu binlerce sütun büyütüyordu
        if (ci >= 200) { errs.push({ msg: `\`${m[0].trim()}\` anlaşılmadı: tablo hücresi A1, B2 gibi yazılır (1. veri satırı için row1=…; başlık için column1=…)` }); break; }
        R.sets.push({ kind: 'cell', i: ci, row: +m[4] - 1, val: val(raw) });
      }
      else R.sets.push({ kind: 'hdr', i: X.colIndex(m[5].toUpperCase()), v: txt(raw) });
      if (mode === 'rowcont') mode = R.op === 'make' ? 'cols' : 'add';
      s = rest.slice(raw.length); continue;
    }
    if ((m = /^(columns?|cols?|with|ile|kolonlar|s[uü]tunlar|headers?|ba[sş]l[ıi]klar)(?![\p{L}\p{N}_=])\s*/iu.exec(s))) { mode = 'cols'; s = s.slice(m[0].length); continue; }
    if ((m = /^(add|ekle|row|sat[ıi]r|values?)(?![\p{L}\p{N}_])\s*/iu.exec(s))) { mode = 'add'; cur = null; s = s.slice(m[0].length); continue; }
    const v = VAL.exec(s);
    if (!v || !v[1].trim()) { errs.push({ msg: `\`${s.split(/\s/)[0]}\` anlaşılmadı (tablo: make table X 3x4 · to K · color blue · filter · columns Ad, Soyad · column1=Ad · row1=Kalem · add A1=Kerem · add Ali, 25)` }); break; }
    if (mode === 'rowcont') cur.push(val(v[1]));
    else if (mode === 'cols') R.cols.push(txt(v[1]));
    else { if (!cur) { cur = []; R.rows.push(cur); } cur.push(val(v[1])); }
    s = s.slice(v[1].length);
  }
  if (R.size) for (const k of ['w', 'h']) if (R.size[k] != null && (R.size[k] < 1 || R.size[k] > (k === 'w' ? 200 : 100000))) { errs.push({ msg: `Boyut ${R.size.w != null ? R.size.w : '?'}x${R.size.h != null ? R.size.h : '?'} olmaz: sütun 1–200, satır 1–100000 (ör. 3x4 = 3 sütun, 4 satır)` }); break; }
  return { R, errs };
}
function findTbl(wb, name, si) {
  const f = fold(String(name).trim()), out = [];
  wb.sheets.forEach((sh, k) => (sh.tables || []).forEach(t => { if (fold(t.name) === f) out.push({ si: k, t }); }));
  return out.find(x => x.si === si) || out[0] || null;
}
function mustTbl(wb, name, si) {
  const x = findTbl(wb, name, si); if (x) return x;
  const all = []; wb.sheets.forEach(sh => (sh.tables || []).forEach(t => all.push(t.name)));
  fail(`«${name}» adında tablo yok` + (all.length ? hint(name, all) + ' (tablolar: ' + all.join(', ') + ')' : '; kurmak için: make table ' + name));
}
const TBL_HDR = { b: true, bg: '#dbe9f7' }, TBL_TITLE = { b: true };
function tblCellVal(wb, si, x) {
  if (x.ref) {
    const m = /^(?:([^\s!]+)!)?\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(x.ref), k = m[1] ? wb.sheetIndex(m[1]) : si;
    if (k < 0) fail(`\`${x.ref}\`: «${m[1]}» sayfası yok`);
    const a = parseAddrRef(m[2] + m[3]), o = wb.cell(k, a.r, a.c), v = wb.value(k, a.r, a.c);
    return { v: v == null ? null : v, s: o && o.s && o.s.nf ? { nf: o.s.nf } : null };
  }
  return { v: x.v, s: x.date ? { nf: 'dd.mm.yyyy' } : null };
}
const tblSizeTxt = t => t.h > 0 ? `${t.w} sütun × ${t.h} satır` : `${t.w} sütun`;
// sabit tablonun ilk tamamen boş veri satırı (yoksa -1)
function tblFreeRow(wb, k, t) { for (let r = t.r + 1; r <= t.r + t.h; r++) { let e = true; for (let c = t.c; c < t.c + t.w; c++) if (filled(wb.cell(k, r, c))) { e = false; break; } if (e) return r; } return -1; }
async function doTable(ctx, R) {
  const wb = ctx.wb, si = ctx.si, res = ctx.res, sh = wb.sheets[si], rec = { kind: 'write', cells: [], count: 0, sheet: sh.name };
  if (!sh.tables) sh.tables = [];
  const put = (k, r, c, d) => { wb.setCell(k, r, c, d); if (k === si) rec.cells.push([r, c]); };
  const area = (k, t) => { const g = tblSpan(wb.sheets[k], t); return X.addr(g.r1, g.c1) + ':' + X.addr(g.r2, g.c2); };
  const done = () => { rec.count = rec.cells.length; res.steps.push(rec); ctx.chain = null; };
  if (R.op === 'list') {
    const all = []; wb.sheets.forEach((s2, k) => (s2.tables || []).forEach(t => all.push(`«${t.name}» ${s2.name}!${area(k, t)} (${tblSizeTxt(t)}, ${table(wb, k, t).rows.length} dolu satır${t.filter ? ', süzgeçli' : ''})`)));
    res.messages.push(all.length ? 'Tablolar: ' + all.join(' · ') : 'Adlı tablo yok. Kurmak için: make table X'); return done();
  }
  if (R.op === 'del') {
    const x = mustTbl(wb, R.name, si), g = tblSpan(wb.sheets[x.si], x.t); wb.snapSheet(x.si);
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
      if (r < x.t.r) { const v = wb.value(x.si, r, c); if (!(c === x.t.c && v != null && fold(String(v)) === fold(x.t.name))) continue; }   // yalnız ad hücresi
      put(x.si, r, c, null);
    }
    wb.sheets[x.si].tables = wb.sheets[x.si].tables.filter(t => fold(t.name) !== fold(x.t.name));
    res.messages.push(`«${x.t.name}» tablosu silindi (${X.addr(g.r1, g.c1)}:${X.addr(g.r2, g.c2)}).`); return done();
  }
  if (R.op === 'rename') {
    const x = mustTbl(wb, R.name, si);
    if (fold(R.to) !== fold(x.t.name) && findTbl(wb, R.to, x.si)) fail(`«${R.to}» adında tablo zaten var`);
    wb.snapSheet(x.si); const t = wb.sheets[x.si].tables.find(q => fold(q.name) === fold(x.t.name)), old = t.name;
    const v = t.r > 0 ? wb.value(x.si, t.r - 1, t.c) : null;
    if (v != null && fold(String(v)) === fold(old)) put(x.si, t.r - 1, t.c, { v: R.to, s: Object.assign({}, (wb.cell(x.si, t.r - 1, t.c) || {}).s || TBL_TITLE) });
    t.name = R.to; res.messages.push(`«${old}» tablosunun adı «${R.to}» oldu.`); return done();
  }
  if (R.op === 'filter') {
    const x = mustTbl(wb, R.name, si); wb.snapSheet(x.si);
    const t = wb.sheets[x.si].tables.find(q => fold(q.name) === fold(x.t.name)), hd = X.addr(t.r, t.c) + ':' + X.addr(t.r, t.c + t.w - 1), nh = (t.fr || []).length;
    if (R.mode === 'on') {
      if (t.filter) res.messages.push(`«${t.name}» tablosunda süzgeç zaten var (${hd}). Başlıktaki ▾'ye dokunarak süzün.`);
      else { t.filter = { crit: {}, colors: {} }; t.fr = []; res.messages.push(`«${t.name}» tablosunun başlıklarına ▾ süzgeç kondu (${hd}). Başlıktaki ▾'ye dokunarak süzün; kaldırmak için: del filter table ${t.name}`); }
    } else if (R.mode === 'clear') {
      if (!t.filter) fail(`«${t.name}» tablosunda süzgeç yok; koymak için: make filter to table ${t.name}`);
      t.filter = { crit: {}, colors: {} }; t.fr = [];
      res.messages.push(`«${t.name}» tablosunun süzgeci temizlendi` + (nh ? `: ${nh} satır yeniden göründü` : '') + ' (▾ duruyor).');
    } else {
      if (!t.filter) res.messages.push(`«${t.name}» tablosunda süzgeç yoktu.`);
      else { delete t.filter; delete t.fr; res.messages.push(`«${t.name}» tablosunun süzgeci kaldırıldı` + (nh ? `: ${nh} gizli satır yeniden göründü` : '') + '.'); }
    }
    wb.ver++; return done();
  }
  if (R.op === 'sort') return tblSortDo(ctx, R, put, done);
  if (R.op === 'paint') {
    const x = mustTbl(wb, R.name, si), pr = preTblPaint(wb, si, x, R.txt);
    if (!pr) fail(`«${x.t.name}»: «${R.txt}» anlaşılmadı. Örnek: ${x.t.name} A3 green · ${x.t.name} Puan green · ${x.t.name} row 2 yellow · ${x.t.name} green if > 4 · ${x.t.name} green if Puan > 4 · ${x.t.name} Puan green if odd`);
    if (pr.err) fail(pr.err);
    const P2 = parse(pr.line); if (P2.errors.length) fail(P2.errors[0].msg);
    const n0 = res.messages.length;
    for (const st2 of P2.steps) await execStepMain(ctx, st2);
    if (pr.notes.length && res.messages.length > n0) res.messages[n0] = pr.notes.join(', ') + ': ' + res.messages[n0].replace(/^(?:[^\s!]+!)?[A-Z]{1,3}\d+(?::[A-Z]{1,3}\d+)?(?:, (?:[^\s!]+!)?[A-Z]{1,3}\d+(?::[A-Z]{1,3}\d+)?)*: /, '');
    return;
  }
  // var olan tabloya make table X color green (yer yazılmadan): düzenleme (eskiden «zaten var» hatası)
  if (R.op === 'make' && R.name && !R.at && !R.here && findTbl(wb, R.name, si) && (R.style || R.size || R.filter != null || R.sets.length || R.cols.length || R.rows.length)) R = Object.assign({}, R, { op: 'edit' });
  // here / buraya: tablonun sol üst köşesi (ad hücresi) tıklanan hücre
  if (R.op === 'make' && R.here) {
    const a = ctx.home != null ? ctx.homeActive : ctx.opts.active;
    if (R.at) fail('`' + R.here + '` ile `at` / `to` birlikte yazılmaz; biri yeter (here = tıkladığınız hücre)');
    if (!a || a.r == null) fail('`' + R.here + '`: önce tablonun kurulacağı hücreye tıklayın ya da yeri yazın (ör. make table ' + (R.name || 'Satış') + (R.size ? ' ' + R.size.w + 'x' + R.size.h : '') + ' at K5)');
    R = Object.assign({}, R, { at: { r: a.r, c: a.c } });
  }
  // make / edit
  let k = si, t, prevPaint = null;
  const need = () => Math.max(R.cols.length, ...R.sets.map(q => q.kind === 'row' ? q.vals.length : q.i + 1), ...R.rows.map(r => r.length), 0);
  const needH = () => Math.max(R.rows.length, ...R.sets.filter(q => q.kind === 'cell' || q.kind === 'row').map(q => q.row + 1), 0);
  if (R.op === 'make') {
    if (!R.name) { const has = n => !!findTbl(wb, n, si); let n = 1; while (has('Tablo' + n)) n++; R.name = 'Tablo' + n; }
    if (/^[A-Za-z]{1,3}[1-9]\d*$/.test(R.name)) fail(`«${R.name}» hücre adresine benziyor; tablo adı olarak başka bir ad yazın (ör. make table Liste)`);
    const ex = findTbl(wb, R.name, si); if (ex) fail(`«${R.name}» adında tablo zaten var (${wb.sheets[ex.si].name}!${area(ex.si, ex.t)}). Eklemek için: table ${R.name} add …`);
    const Z = R.size || {}, nw = need(), nhh = needH();
    if (Z.w && nw > Z.w) fail(`${Z.w} sütunluk tabloya ${nw}. sütun yazılamaz; boyutu büyütün: make table ${R.name} ${nw}x${Z.h || Math.max(nhh, 1)}`);
    if (Z.h && nhh > Z.h) fail(`${Z.h} satırlık tabloya ${nhh}. satır yazılamaz; boyutu büyütün: make table ${R.name} ${Z.w || nw || 3}x${nhh}`);
    const w = Z.w || nw || 3, h = Z.h || null, dataN = h || nhh;
    let tr, tc;   // ad hücresi
    let minR = Infinity, maxC = -1; for (const [kk, cl] of sh.cells) if (filled(cl)) { maxC = Math.max(maxC, kc(kk)); minR = Math.min(minR, kr(kk)); }
    if (R.at && R.at.r != null) { tr = R.at.r; tc = R.at.c; }
    else if (R.at) {
      // to K: K sütununda tablonun sığdığı İLK boş yer (sayfa içeriğinin üst satırından aşağı; üstünde bir boş satır bırakılır)
      tc = R.at.c; const r0 = minR === Infinity ? 0 : minR;
      const fits = r => { if (r > r0 && r > 0) for (let c = tc; c < tc + w; c++) if (filled(wb.cell(si, r - 1, c))) return false;
        for (let rr = r; rr <= r + 1 + dataN; rr++) for (let c = tc; c < tc + w; c++) if (filled(wb.cell(si, rr, c))) return false;
        for (const q of sh.tables) { const g = tblSpan(sh, q); if (!(tc + w - 1 < g.c1 || tc > g.c2 || r + 1 + dataN < g.r1 || r > g.r2 + 1)) return false; }
        return true; };
      const lim = Math.max(r0, wb.dims(si).rows) + 2; tr = r0; while (tr <= lim && !fits(tr)) tr++;
      if (tr > r0) R.placed = X.colName(tc) + ' sütununda ilk boş yer: ' + X.addr(tr, tc);
    }
    else {
      // var olan her şeyin sağına, bir boş sütun bırakarak (aynı sayfada ayrı tablo); sayfa boşsa A1
      for (const q of sh.tables) maxC = Math.max(maxC, q.c + q.w - 1);
      tc = maxC < 0 ? 0 : maxC + 2; tr = minR === Infinity ? 0 : minR;
    }
    if (tc + w > KC) fail('Tablo sayfanın sağ sınırını aşıyor; at ile başka yer yazın');
    const busy = []; for (let r = tr; r <= tr + 1 + dataN; r++) for (let c = tc; c < tc + w; c++) if (filled(wb.cell(si, r, c))) busy.push(X.addr(r, c));
    if (busy.length) { let c2 = tc; for (const q of sh.tables) c2 = Math.max(c2, q.c + q.w); for (const [kk, cl] of sh.cells) if (filled(cl) && kr(kk) >= tr && kr(kk) <= tr + 1 + dataN) c2 = Math.max(c2, kc(kk) + 1); fail(`«${R.name}» tablosunun yeri dolu (${busy.slice(0, 4).join(', ')}${busy.length > 4 ? '…' : ''}); boş bir yer yazın: make table ${R.name}${R.size ? ' ' + w + 'x' + (h || dataN || 1) : ''} at ${X.addr(tr, c2 + 1)}`); }
    for (const q of sh.tables) { const g = tblSpan(sh, q); if (!(tc + w - 1 < g.c1 || tc > g.c2 || tr + 1 + dataN < g.r1 || tr > g.r2 + 1)) fail(`Bu yer «${q.name}» tablosuyla çakışıyor; at ile başka yer yazın`); }
    wb.snapSheet(si);
    t = { name: R.name, r: tr + 1, c: tc, w }; if (h) t.h = h; wb.sheets[si].tables.push(t);
    put(si, tr, tc, { v: R.name, s: TBL_TITLE });
    for (let j = 0; j < w; j++) put(si, t.r, tc + j, { v: R.cols[j] != null && R.cols[j] !== '' ? R.cols[j] : 'Sütun' + (j + 1), s: TBL_HDR });
  } else {
    if (R.last && !R.name) {
      // column1=AD tek başına: son kullanılan adlı tablo; sayfada adlı tablo yoksa ana tablonun başlığı
      const nts = sh.tables || [];
      if (!nts.length) {
        const T0 = table(wb, si); if (T0.hr < 0 || !T0.cols.length) fail('`' + R.word + '`: bu sayfada başlıklı tablo yok; önce tablo kurun (make table X columns Ad, Soyad)');
        if (R.sets.some(q => q.kind !== 'hdr')) fail('Hücre / satır yazmak için tabloyu belirtin: table X add A1=… · table X row1=…');
        wb.snapSheet(si);
        for (const q of R.sets) { const c = T0.c0 + q.i; if (c > T0.c1 + 1) fail(`Tabloda ${q.i + 1}. sütun yok (${T0.cols.length} sütun var)`); const o = wb.cell(si, T0.hr, c); put(si, T0.hr, c, { v: q.v, s: (o && o.s) || { b: true } }); }
        res.messages.push('Başlık değişti: ' + R.sets.map(q => `${X.colName(T0.c0 + q.i)} = ${q.v}`).join(', ') + '.'); return done();
      }
      R.name = (nts.find(q => sh.lastTbl && fold(q.name) === fold(sh.lastTbl)) || nts[nts.length - 1]).name;
    }
    const x = mustTbl(wb, R.name, si); k = x.si; wb.snapSheet(k); t = wb.sheets[k].tables.find(q => fold(q.name) === fold(x.t.name));
    prevPaint = XM.tblPaintFlags(t);
    R.cols.forEach((h, j) => R.sets.push({ kind: 'hdr', i: j, v: h }));   // table X columns Ad, Soyad: başlıklar sırayla
  }
  const wsh = wb.sheets[k];
  const others = () => wsh.tables.filter(q => q !== t).map(q => Object.assign({ name: q.name }, tblSpan(wsh, q)));
  const hit = (r, c) => others().find(g => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
  // boyut değiştirme: table X size 3x6 · resize table X 4x5 (boyutsuz tablo sabit olur). Küçültürken atılacak hücre doluysa hata.
  if (R.op === 'edit' && R.size) {
    const g = tblSpan(wsh, t), T0 = table(wb, k, t), nw = R.size.w || t.w, nh = R.size.h || t.h || Math.max(1, T0.last - t.r);
    const lastR = Math.max(g.r2, t.r + nh), lastC = t.c + Math.max(t.w, nw) - 1;
    for (let r = t.r + 1; r <= Math.max(g.r2, T0.last); r++) for (let c = t.c; c < t.c + t.w; c++) if ((c >= t.c + nw || r > t.r + nh) && filled(wb.cell(k, r, c))) fail(`«${t.name}» ${nw}x${nh} boyutuna küçültülemiyor: ${X.addr(r, c)} dolu (önce silin ya da daha büyük boyut yazın)`);
    for (let r = t.r; r <= t.r + nh; r++) for (let c = t.c; c < t.c + nw; c++) {
      if (c < t.c + t.w && r <= g.r2) continue;   // tablonun içi
      const o = hit(r, c); if (o) fail(`«${t.name}» ${nw}x${nh} boyutuna büyüyemiyor: ${X.addr(r, c)} «${o.name}» tablosunda`);
      if (filled(wb.cell(k, r, c))) fail(`«${t.name}» ${nw}x${nh} boyutuna büyüyemiyor: ${X.addr(r, c)} dolu`);
    }
    // atılan sütun / satırların başlık, kenarlık ve renkleri kalkar
    for (let r = t.r; r <= lastR; r++) for (let c = t.c; c <= lastC; c++) if ((c >= t.c + nw || r > t.r + nh) && wb.cell(k, r, c)) put(k, r, c, null);
    for (let j = t.w; j < nw; j++) put(k, t.r, t.c + j, { v: 'Sütun' + (j + 1), s: TBL_HDR });
    if (t.filter && nw < t.w) for (const fld of ['crit', 'colors']) if (t.filter[fld]) for (const q of Object.keys(t.filter[fld])) if (+q >= nw) delete t.filter[fld][q];
    t.w = nw; t.h = nh;
  }
  // tabloyu sağa genişletme (başlık / hücre / satır yeni sütuna giderse); sabit tabloda boyut da güncellenir
  const grow = n => {
    if (n <= t.w) return;
    if (n > 200) fail(`«${t.name}» tablosu ${n} sütuna genişleyemez (en çok 200)`);
    const g = tblSpan(wsh, t);
    for (let j = t.w; j < n; j++) for (let r = t.r; r <= Math.max(g.r2, t.r); r++) { if (filled(wb.cell(k, r, t.c + j))) fail(`«${t.name}» tablosu sağa genişleyemiyor: ${X.addr(r, t.c + j)} dolu`); const o = hit(r, t.c + j); if (o) fail(`«${t.name}» tablosu sağa genişleyemiyor: ${X.addr(r, t.c + j)} «${o.name}» tablosunda`); }
    for (let j = t.w; j < n; j++) put(k, t.r, t.c + j, { v: 'Sütun' + (j + 1), s: TBL_HDR });
    t.w = n;
  };
  // sabit tabloda satır sınırı
  const rowOk = (n, what) => { if (t.h > 0 && n >= t.h) fail(`«${t.name}» tablosu ${t.h} satırlık; ${what} ${n + 1}. satıra yazılamaz. Büyütmek için: table ${t.name} size ${t.w}x${n + 1}`); };
  for (const q of R.sets) if (q.kind === 'hdr') { grow(q.i + 1); put(k, t.r, t.c + q.i, { v: q.v, s: TBL_HDR }); }
  for (const q of R.sets) if (q.kind === 'cell') { rowOk(q.row, X.colName(q.i) + (q.row + 1)); grow(q.i + 1); const d = tblCellVal(wb, si, q.val); put(k, t.r + 1 + q.row, t.c + q.i, { v: d.v, s: d.s }); }
  for (const q of R.sets) if (q.kind === 'row') { rowOk(q.row, 'row' + (q.row + 1)); grow(q.vals.length); q.vals.forEach((x, j) => { const d = tblCellVal(wb, si, x); put(k, t.r + 1 + q.row, t.c + j, { v: d.v, s: d.s }); }); }
  let added = 0;
  for (const row of R.rows) {
    grow(row.length); let r;
    if (t.h > 0) { r = tblFreeRow(wb, k, t); if (r < 0) fail(`«${t.name}» tablosu dolu (${tblSizeTxt(t)}); satır eklenemiyor. Büyütmek için: table ${t.name} size ${t.w}x${t.h + 1}`); }
    else {
      r = table(wb, k, t).last + 1;
      for (let j = 0; j < t.w; j++) if (filled(wb.cell(k, r, t.c + j))) fail(`«${t.name}» tablosunun altı dolu (${X.addr(r, t.c + j)}); satır eklenemiyor`);
    }
    row.forEach((x, j) => { const d = tblCellVal(wb, si, x); put(k, r, t.c + j, { v: d.v, s: d.s }); });
    added++;
  }
  // görünüm: renk / zebra / kenarlık (stil tabloda saklanır: yeni satırlar da aynı biçimi alır) · süzgeç
  if (R.style) { const st = Object.assign({}, t.style || {}, R.style); for (const q of Object.keys(st)) if (st[q] == null || (st[q] === false && q !== 'border')) delete st[q]; if (Object.keys(st).length) t.style = st; else delete t.style; }
  if (R.filter === true && !t.filter) { t.filter = { crit: {}, colors: {} }; t.fr = []; }
  else if (R.filter === false && t.filter) { delete t.filter; delete t.fr; }
  XM.tblPaint(wb, k, t, prevPaint);
  const T3 = table(wb, k, t), g3 = tblSpan(wsh, t), span = X.addr(t.r - 1, t.c) + ':' + X.addr(Math.max(g3.r2, t.r), t.c + t.w - 1), heads = T3.cols.map(c => c.header).join(', ');
  const extra = (t.h > 0 ? ` ${tblSizeTxt(t)}.` : '') + (R.filter === true ? ' ▾ süzgeç başlıklarda.' : R.filter === false ? ' Süzgeç kaldırıldı.' : '') + (R.style ? ' Biçim: ' + tblStyleTxt(t.style) + '.' : '');
  let msg = R.op === 'make'
    ? `«${t.name}» tablosu kuruldu (${span}${R.placed ? '; ' + R.placed : ''}): ${heads}.` + extra + (T3.rows.length ? ` ${T3.rows.length} dolu satır.` : '') + ` Eklemek için: table ${t.name} add A1=…, B1=… · add … to table ${t.name}`
    : `«${t.name}» tablosu güncellendi (${span})` + (added ? `: ${added} satır eklendi` : '') + '.' + (R.size ? ` Boyut: ${tblSizeTxt(t)}.` : '') + extra.replace(/^ \d+ sütun × \d+ satır\./, '');
  if (k !== si) msg += ` (sayfa: ${wsh.name})`;
  wsh.lastTbl = t.name;   // tek başına column1=AD bu tabloya
  res.messages.push(msg); done();
}
// adlı tabloyu yerinde sırala: yalnız tablonun veri satırları, yalnız tablonun sütunları (yan tablo / sayfanın başka hücreleri kıpırdamaz);
// boş anahtar sona, tamamen boş satırlar en sona; formüller satırla kayar; biçim (renk / zebra / kenarlık) yeniden boyanır; süzgeç yeniden uygulanır
function tblSortDo(ctx, R, put, done) {
  const wb = ctx.wb, x = mustTbl(wb, R.name, ctx.si), k = x.si, sh = wb.sheets[k];
  const t = sh.tables.find(q => fold(q.name) === fold(x.t.name)), g = tblSpan(sh, t), r0 = t.r + 1, r2 = g.r2;
  const heads = []; for (let j = 0; j < t.w; j++) { const v = wb.value(k, t.r, t.c + j); heads.push(v == null ? '' : String(v).trim()); }
  const keys = (R.keys || []).map(q => {
    let j = heads.findIndex(h => h && norm(h) === norm(q.col));
    if (j < 0 && /^[A-Za-z]{1,3}$/.test(q.col)) { const a = X.colIndex(q.col.toUpperCase()); j = a < t.w ? a : (a >= t.c && a < t.c + t.w ? a - t.c : -1); }   // A = tablonun 1. sütunu (sayfa harfi de olur)
    if (j < 0) fail(`«${t.name}» tablosunda \`${q.col}\` sütunu yok` + (hint(q.col, heads.filter(Boolean)) || ` (sütunlar: ${heads.filter(Boolean).join(', ')})`));
    return { j, desc: !!q.desc };
  });
  if (!keys.length) fail(`\`${R.word}\`: hangi sütuna göre? (ör. table ${t.name} sort Puan desc)`);
  const rows = [];
  for (let r = r0; r <= r2; r++) { const cells = []; let any = false; for (let j = 0; j < t.w; j++) { const o = wb.cell(k, r, t.c + j); cells.push(o ? Object.assign({}, o) : null); if (filled(o)) any = true; } rows.push({ r, cells, any, keys: keys.map(q => wb.value(k, r, t.c + q.j)) }); }
  const n = rows.filter(q => q.any).length;
  if (n < 2) { ctx.res.messages.push(`«${t.name}» tablosunda sıralanacak ${n ? 'tek satır var' : 'satır yok'}.`); return done(); }
  const bl = v => v == null || v === '';
  const sorted = rows.slice().sort((a, b) => {
    if (a.any !== b.any) return a.any ? -1 : 1;
    for (let i = 0; i < keys.length; i++) { const va = a.keys[i], vb = b.keys[i]; let d = cmpSort(va, vb); if (keys[i].desc && !bl(va) && !bl(vb)) d = -d; if (d) return d; }
    return a.r - b.r;
  });
  if (sorted.every((q, i) => q.r === rows[i].r)) { ctx.res.messages.push(`«${t.name}» zaten sıralı (${keys.map(q => heads[q.j] || X.colName(q.j)).join(', ')}).`); return done(); }
  wb.snapSheet(k); const pf = XM.tblPaintFlags(t); let fx = false;
  sorted.forEach((row, i) => {
    const r = r0 + i; if (row.r === r) return;
    row.cells.forEach((o, j) => { if (o && o.f != null) { o.f = X.shiftFormula(o.f, r - row.r, 0); fx = true; } put(k, r, t.c + j, o); });
  });
  if (fx) wb.recalc();
  XM.tblPaint(wb, k, t, pf); if (t.filter) wb.applyTblFilter(k, t);
  wb.ver++; sh.lastTbl = t.name;
  const dirT = q => q.desc ? 'büyükten küçüğe' : 'küçükten büyüğe';
  ctx.res.messages.push(`«${t.name}» sıralandı: ${keys.map(q => (heads[q.j] || X.colName(q.j)) + ' ' + dirT(q)).join(', ')} · ${n} satır (${X.addr(r0, t.c)}:${X.addr(r2, t.c + t.w - 1)}${k !== ctx.si ? ', sayfa: ' + sh.name : ''}); yalnız tablonun sütunları taşındı. Geri almak için Ctrl+Z.`);
  done();
}
function tblStyleTxt(st) {
  if (!st) return 'varsayılan';
  const TRN = { '#ffc7ce': 'kırmızı', '#c6efce': 'yeşil', '#cfe2ff': 'mavi', '#fff2a8': 'sarı', '#ffd8a8': 'turuncu', '#e5d4f7': 'mor', '#fbd3e9': 'pembe', '#e2e3e5': 'gri', '#ffffff': 'beyaz', '#e6ccb2': 'kahverengi', '#c5f1f7': 'turkuaz' };
  const nm = c => TRN[c] || c;
  const out = [];
  if (st.hdr) out.push('başlık ' + nm(st.hdr)); if (st.body) out.push('satırlar ' + nm(st.body)); if (st.title) out.push('ad ' + nm(st.title));
  if (st.zebra) out.push('şeritli' + (typeof st.zebra === 'string' ? ' ' + nm(st.zebra) : '')); if (st.border === true) out.push('kenarlıklı'); if (st.border === false) out.push('kenarlıksız');
  return out.join(', ') || 'varsayılan';
}
// adımın içinde: `to table X` (hedef) · `and table X` (ek hedef) · `from table X` / `in table X` (kaynak) · `list table X` (= list all from table X)
function extractTblRefs(src) {
  const mask = x => x.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, q => '_'.repeat(q.length));
  let out = src, toT = null, fromT = null, m;
  const blank = (a, b) => { out = out.slice(0, a) + ' '.repeat(b - a) + out.slice(b); };
  const NM = '([\\p{L}_][\\p{L}\\p{N}_.\\-]*|_+)';
  const nameAt = (a, b) => unq(src.slice(a, b).trim());
  let re = new RegExp('(\\s+(?:and|ve)\\s+(?:to\\s+)?|\\s*,\\s*(?:to\\s+)?|(?:^|\\s)(?:to|into)\\s+(?:the\\s+)?)' + TBL_WORD + '\\s+' + NM + '(?=\\s|$)', 'iu');
  if ((m = re.exec(mask(out)))) { const ns = m.index + m[0].length - m[2].length; toT = { name: nameAt(ns, ns + m[2].length), s: m.index, e: m.index + m[0].length }; blank(m.index, m.index + m[0].length); }
  re = new RegExp('(?:^|\\s)(?:from|in|of|içinden|icinden)\\s+(?:the\\s+)?' + TBL_WORD + '\\s+' + NM + '(?=\\s|$)', 'iu');
  if ((m = re.exec(mask(out)))) { const ns = m.index + m[0].length - m[1].length; fromT = { name: nameAt(ns, ns + m[1].length), s: m.index, e: m.index + m[0].length }; blank(m.index, m.index + m[0].length); }
  else {
    re = new RegExp('^(\\s*(?:list|get|copy|sum|avg|average|count|min|max|show|göster|goster|listele)\\s+)' + TBL_WORD + '\\s+' + NM + '(?=\\s|$)', 'iu');
    if ((m = re.exec(mask(out)))) { const a = m[1].length, ns = m[0].length - m[2].length; fromT = { name: nameAt(ns, ns + m[2].length), s: a, e: m[0].length, bare: true }; blank(a, m[0].length); }
  }
  if (!toT && !fromT) return null;
  if (fromT && fromT.bare && /^\s*\S+\s*(?:$|to\s|->|then\s|if\s|where\s)/i.test(out.replace(/\s+/g, ' '))) out = out.replace(/^(\s*\S+)/, '$1 all');
  return { rest: out, toT, fromT };
}
async function tblTo(ctx, st) {
  const wb = ctx.wb, x = mustTbl(wb, st.toTbl.name, ctx.si), base = Object.assign({}, st, { toTbl: null });
  if (st.to != null || st.new) await execStepMain(ctx, base);   // asıl hedef (to H) önce: add A5, B5, C3 to H and table X
  else if (!st.values && !(st.list || st.copySrc || (st.src && st.src.length) || st.all)) fail('`to table ' + x.t.name + '`: tabloya ne yazılacak? (ör. add Ali, 25 to table ' + x.t.name + ' · list Ad, Yaş if Yaş > 30 to table ' + x.t.name + ')');
  if (st.values) {
    const row = st.values.items.map(v => v.quoted ? { v: v.v, quoted: true } : v.kind === 'num' ? { v: v.num } : v.kind === 'date' ? { v: v.serial, date: true } : /^(?:[^\s!]+!)?\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6}$/.test(v.v) ? { v: v.v, ref: v.v } : { v: v.v });
    return doTable(ctx, { kind: 'table', op: 'edit', name: x.t.name, cols: [], sets: [], rows: [row] });
  }
  // liste / kopya: tablonun altındaki ilk boş satırdan, tablonun 1. sütunundan (başlıksız, yalnız veri)
  const r = table(wb, x.si, x.t).last + 1, a = X.addr(r, x.t.c), sh = wb.sheets[x.si];
  const rowHas = rr => { for (let c = x.t.c; c < x.t.c + x.t.w; c++) if (filled(wb.cell(x.si, rr, c))) return true; return false; };
  const fixEnd = x.t.h > 0 ? x.t.r + x.t.h : -1, belowWas = fixEnd >= 0 && rowHas(fixEnd + 1);
  const st2 = x.si === ctx.si ? Object.assign({}, base, { to: a, toRef: null, toMode: null, names: null }) : Object.assign({}, base, { to: wb.sheets[x.si].name, toRef: a, toMode: null, names: null });
  await execStepMain(ctx, st2);
  wb.snapSheet(x.si); const t = sh.tables.find(q => fold(q.name) === fold(x.t.name)), pf = XM.tblPaintFlags(t);
  const T3 = table(wb, x.si, t); let lastC = t.c + t.w - 1, msg = '';
  for (const rr of T3.rows) for (let c = lastC + 1; c < lastC + 30 && filled(wb.cell(x.si, rr, c)); c++) lastC = c;
  if (lastC > t.c + t.w - 1) {
    for (let j = t.w; j <= lastC - t.c; j++) if (!filled(wb.cell(x.si, t.r, t.c + j))) wb.setCell(x.si, t.r, t.c + j, { v: 'Sütun' + (j + 1), s: TBL_HDR });
    t.w = lastC - t.c + 1;
  }
  // sabit tablo: liste tablonun altına taştıysa tablo o kadar büyür (söylenir)
  if (fixEnd >= 0 && !belowWas && rowHas(fixEnd + 1)) { let e = fixEnd + 1; while (rowHas(e + 1)) e++; const old = t.h; t.h = e - t.r; msg = ` Liste sığmadı: tablo ${old} satırdan ${t.h} satıra büyüdü.`; }
  XM.tblPaint(wb, x.si, t, pf);
  ctx.res.messages.push(`«${x.t.name}» tablosuna yazıldı (${a}'dan aşağı).` + msg);
}
async function tblFrom(ctx, st) {
  const wb = ctx.wb, x = mustTbl(wb, st.fromTbl.name, ctx.si), prev = TBL_OV;
  // sort Puan from table X (başka iş yok): tablonun satırları yerinde sıralanır (eskiden yalnız «4 satır uydu» deyip hiçbir şey yapmıyordu)
  if (st.sort && st.sort.length && !(st.src && st.src.length) && !st.list && st.to == null && !st.new && !st.toTbl && !st.color && !st.colorRules && !st.del && !st.move && !st.agg.length && !st.fns.length && !st.values && !st.unique && !st.top && !st.random && !st.rows && !(st.extras && st.extras.length)) {
    if (st.conds.length) fail(`\`sort\` tablonun bütün satırlarını yerinde sıralar; koşulla sıralı liste için: list … if … sort ${st.sort[0].v} from table ${x.t.name} to P`);
    return doTable(ctx, { kind: 'table', op: 'sort', word: 'sort', name: x.t.name, keys: st.sort.map(q => ({ col: q.v, desc: q.desc })) });
  }
  const st2 = Object.assign({}, st, { fromTbl: null });
  if (x.si !== ctx.si && !st2.from) st2.from = { sheet: wb.sheets[x.si].name };
  TBL_OV = { si: x.si, sheet: wb.sheets[x.si], t: x.t };
  try { return await execStepMain(ctx, st2); } finally { TBL_OV = prev; }
}
// ================= Ön yazım (çalışma kitabı bilinirken, ayrıştırmadan önce) =================
// 1) çıplak tablo adı özne: make Tablo1 color green · Tablo1 make A3 green · Tablo1 green if > 4 · list Ad from Tablo1 · Tablo1'i yeşil yap
// 2) tek / çift: if odd · if Puan is even · tek ise · çiftse · Puan tek ise · if % 2 == 1 · mod 2 → isodd() / iseven()
// 3) sıralı getir: sorted by Puan · order by · sıralı · sırala (sütunsuz: koşulun / kaynağın sütunu) · büyükten küçüğe → desc
// Öncelik: sayfa adı > etkin sayfanın sütun başlığı > def adı > tablo adı (çakışmada sözcük olduğu gibi kalır, eski davranış).
const PRE_TBLW = /^\s+(?:table|tablo|tablosu|tablosunu|tablosuna|tablosunda|tablosundan|tablosunun|tabloyu|tablonun|tablosuyla)(?![\p{L}\p{N}_])/iu;
const PRE_TBLW_BEFORE = /(?:^|\s)(?:table|tablo|tabloyu|tablosu|tablosuna|tablosunun|tablonun|tables|tablolar|name|named|called|ad[ıi]|ad[ıi]nda|adl[ıi]|isim|isimli)\s*$/iu;
const PRE_REF = /(?:^|\s)(?:to|into|onto|from|in|of|on|for|inside|i[çc]inden|and|ve)\s*$|,\s*$/iu;
const PRE_LISTV = /^(?:list|get|getir|copy|kopyala|sum|topla|avg|average|ortalama|count|say|min|max|show|g[öo]ster|listele|rename)$/iu;
const PRE_SUBJV = /^(?:make|yap|do|set|colou?r|paint|boya|renk|renklendir|highlight|mark|shade|fill|sort|s[ıi]rala|order|filter|filtre|s[üu]zge[çc])$/iu;
const PRE_DELV = /^(?:del|delete|sil|remove|kald[ıi]r|erase|clear|temizle|drop|bo[sş]alt)$/iu;
const PRE_COND = /(^|\s)(if|when|where|whose|e[ğg]er|olunca)(?=\s|$)/iu;
const PRE_CMP = /^(?:==|!=|<>|>=|<=|=|<|>)/;
function preMaskQ(x) { return x.replace(/"(?:\\.|[^"\\])*"|`[^`]*`/g, m => '_'.repeat(m.length)); }
function preColTxt(h) { return /^[\p{L}_][\p{L}\p{N}_]*$/u.test(h) ? h : '`' + h.replace(/`/g, '') + '`'; }
// bu sözcük çıplak tablo adı olarak kullanılabilir mi? (yoksa null)
function preTblOk(wb, si, name, T, defs, virt) {
  if (!name || /^[A-Za-z]{1,3}\d*$/.test(name)) return null;
  const f = fold(name);
  if (Object.prototype.hasOwnProperty.call(KW, f) || NAMEW.has(f) || ALIASW.includes(f) || LOGIC.has(name) || Object.prototype.hasOwnProperty.call(COLORS, f)) return null;
  const x = findTbl(wb, name, si) || (virt && virt.has(f) ? { si, t: null, virt: true } : null); if (!x) return null;
  if (wb.sheetIndex(name) >= 0) return null;   // sayfa adı önce
  if (T && T.byKey.has(norm(name))) return null;   // etkin sayfanın sütun başlığı önce
  for (const q of wb.sheets[si].tables || []) for (let j = 0; j < q.w; j++) { const h = wb.value(si, q.r, q.c + j); if (h != null && norm(String(h)) === norm(name)) return null; }
  if (defs && Object.keys(defs).some(k => norm(k) === norm(name))) return null;   // def adı önce
  return x;
}
// tablonun sütunu: başlık adı (önce) ya da tabloya göreli harf (A = tablonun 1. sütunu); yoksa -1
function preTblCol(wb, x, w) {
  const t = x.t; w = String(w).replace(/^`|`$/g, '').trim();
  for (let j = 0; j < t.w; j++) { const h = wb.value(x.si, t.r, t.c + j); if (h != null && String(h).trim() && norm(String(h)) === norm(w)) return j; }
  if (/^[A-Za-z]{1,3}$/.test(w)) { const j = X.colIndex(w.toUpperCase()); if (j < t.w) return j; }
  return -1;
}
function preTblHead(wb, x, j) { const h = wb.value(x.si, x.t.r, x.t.c + j); return h != null && String(h).trim() ? preColTxt(String(h).trim()) : X.colName(x.t.c + j); }
// tek / çift sözcükleri koşula: if odd · if Puan is not even · Puan tek ise · tekse · çift olanlar · if % 2 == 1 · Puan mod 2 = 0
function preOddEven(s, subj) {
  const OE = '(odd|even|tek|[çc]ift)';
  const COL = '(?!(?:is|are|not|an?|de[ğg]il|if|when)\\s)(`[^`]+`|[\\p{L}_][\\p{L}\\p{N}_]*)';
  const fn = w => /^(odd|tek)/iu.test(w) ? 'isodd' : 'iseven';
  let out = s;
  // canlı kural: rule Fiyat odd color green · rule Fiyat is even … · kural Fiyat tek ise …
  out = out.replace(new RegExp('^(\\s*(?:rule|kural)\\s+)(?:if\\s+)?(?:' + COL + '\\s+)?(?:(?:is|are)\\s+)?(?:(not|de[ğg]il)\\s+)?' + OE + '(?:se|\\s+ise|\\s+olanlar[ıi]?|\\s+olan|\\s+numbers?)?(?![\\p{L}\\p{N}_])', 'iu'),
    (m, pre, col, n, w) => pre + (n ? 'not ' : '') + fn(w) + '(' + (col || subj()) + ')');
  out = out.replace(new RegExp('(^|\\s)(if|when|where|whose|e[ğg]er|olunca)\\s+(?:(not|de[ğg]il)\\s+)?(?:' + COL + '\\s+)?(?:(?:is|are)\\s+)?(?:(not)\\s+)?(?:an?\\s+)?' + OE + '(?:se|ler|leri)?(?:\\s+(?:numbers?|number|say[ıi]lar[ıi]?|say[ıi]|ise|olanlar[ıi]?|olan))?(?![\\p{L}\\p{N}_])', 'giu'),
    (m, pre, kw, n1, col, n2, w) => { const c = col && !Object.prototype.hasOwnProperty.call(KW, fold(col)) ? col : subj(); return pre + kw + ' ' + (n1 || n2 ? 'not ' : '') + fn(w) + '(' + c + ')'; });
  // Türkçe sonda: [Sütun] tek ise · tekse · çift olanlar(ı) · tekler · çift sayılar (sütun yalnız adımın başında özne sayılır)
  out = out.replace(new RegExp('(^\\s*' + COL + '\\s+|(?:^|\\s))(tek|[çc]ift)(se|ler|leri|lerini|\\s+ise|\\s+olanlar[ıi]?|\\s+olanlar[ıi]n[ıi]|\\s+olan|\\s+say[ıi]lar[ıi]?|\\s+say[ıi]lar[ıi]n[ıi])(?![\\p{L}\\p{N}_])', 'giu'),
    (m, lead, col, w) => { if (col && Object.prototype.hasOwnProperty.call(KW, fold(col))) return lead + 'if ' + fn(w) + '(' + subj() + ')'; return (col ? '' : lead) + (col || /\s$/.test(lead) || !lead ? '' : ' ') + 'if ' + fn(w) + '(' + (col || subj()) + ')'; });
  // mod: Puan mod 2 == 1 → Puan % 2 == 1 · öznesiz if % 2 == 1 / %2=0 → isodd(özne)
  out = out.replace(/(\S)\s+mod\s+(?=\d)/giu, '$1 % ');
  out = out.replace(/(^|\s)(if|when|where|e[ğg]er|olunca)\s+(?:mod|%)\s*2\s*(==|=|!=|<>)\s*([01])(?![\d.])/giu, (m, pre, kw, op, d) => pre + kw + ' ' + (op === '!=' || op === '<>' ? 'not ' : '') + (d === '1' ? 'isodd' : 'iseven') + '(' + subj() + ')');
  return out;
}
// adımın tablosu (from table X / list table X; yoksa etkin sayfanın ana tablosu) ve kaynak sütunları
function preStepInfo(s, wb, si) {
  let T = null; const m = /(?:^|\s)(?:from|in|of|i[çc]inden)\s+(?:table|tablo)\s+("[^"]+"|[\p{L}_][\p{L}\p{N}_.\-]*)/iu.exec(s) || /^\s*(?:list|get|getir|listele|show|g[öo]ster)\s+(?:table|tablo)\s+("[^"]+"|[\p{L}_][\p{L}\p{N}_.\-]*)/iu.exec(s);
  try { if (m) { const x = findTbl(wb, unq(m[1]), si); if (x) T = table(wb, x.si, x.t); } if (!T) T = table(wb, si); } catch (e) { T = null; }
  const src = [];
  const v = /^\s*(?:list|get|getir|listele|copy|kopyala|show|g[öo]ster|colou?r|paint|boya|make|sum|topla|avg|average|count|min|max)\s+(.*)$/iu.exec(s);
  if (v && T) {
    const head = v[1].split(/(?:^|\s)(?:if|when|where|whose|e[ğg]er|olunca|to|from|in|sort|s[ıi]rala|then|name|rows|new|desc|asc)(?=\s|$)/iu)[0];
    for (let w of head.split(/\s*,\s*|\s+(?:and|ve)\s+|\s+/u)) { w = w.trim().replace(/^`|`$/g, ''); if (!w || /^(all|hepsi|t[üu]m[üu])$/iu.test(w) || tblColor(w) !== undefined) continue; const c = resolveIn(wb, T, w); if (c >= 0) src.push({ w, c }); }
  }
  return { T, src };
}
// sayı sütunu mu (dolu hücrelerin en az yarısı sayı; tarih biçimli değil)
function preNumCol(wb, T, c) { const ty = colType(wb, T, c); if (ty === 'num') return true; if (ty !== 'any') return false; let n = 0, k = 0; for (const r of T.rows) { if (k >= 200) break; const v = wb.value(T.si, r, c); if (v == null || v === '') continue; k++; if (typeof v === 'number') n++; } return k > 0 && n * 2 >= k; }
// öznesiz tek / çift: tek kaynak ya da ilk kaynak sayıysa value; değilse ilk sayı sütunu (list Ad, Puan if odd → Puan)
function preSubj(s, wb, si) {
  if (!wb) return 'value';
  const { T, src } = preStepInfo(s, wb, si); if (!T || !T.cols.length) return 'value';
  const num = c => preNumCol(wb, T, c);
  const name = c => { const x = T.cols.find(o => o.index === c); return x && x.header ? preColTxt(x.header) : X.colName(c); };
  if (src.length) { if (num(src[0].c)) return 'value'; const n = src.find(q => num(q.c)); if (n) return name(n.c); }   // kaynakta sayı yoksa tablonun ilk sayı sütunu
  if (num(T.cols[0].index)) return 'value';
  const n = T.cols.find(o => num(o.index)); return n ? name(n.index) : 'value';
}
// sıralı getir: sorted by / order by / sıralı → sort · sütunsuz sort → koşulun sütunu ya da ilk sayı kaynağı · büyükten küçüğe → desc
function preSort(s, wb, si) {
  let out = s.replace(/(^|\s)(?:sorted|ordered|order|sort)\s+by(?=\s)/giu, '$1sort').replace(/(^|\s)(?:sorted|s[ıi]ral[ıi])(?![\p{L}\p{N}_])/giu, '$1sort')
    .replace(/(^|\s)b[üu]y[üu]kten\s+k[üu][çc][üu][ğg]e(?![\p{L}\p{N}_])/giu, '$1desc').replace(/(^|\s)k[üu][çc][üu]kten\s+b[üu]y[üu][ğg]e(?![\p{L}\p{N}_])/giu, '$1asc');
  // büyükten küçüğe sıralı (yön sort'un önünde): sort Sütun desc
  { const dm = /(^|\s)(desc|asc|azalan|artan)\s+(sort|s[ıi]rala)(?![\p{L}\p{N}_])(\s+(?!(?:to|from|in|into|then|here|buraya)(?![\p{L}\p{N}_]))(?:`[^`]+`|[\p{L}_][\p{L}\p{N}_]*))?/iu.exec(out);
    if (dm) out = out.slice(0, dm.index) + dm[1] + dm[3] + (dm[4] || '') + ' ' + dm[2] + out.slice(dm.index + dm[0].length); }
  const bare = /(^|\s)(sort|s[ıi]rala)(?=\s*$|\s+(?:to|from|in|into|then|asc|desc|artan|azalan|ascending|descending|here|buraya)(?![\p{L}\p{N}_]))/iu;
  if (bare.test(out) && /^\s*(?:list|get|getir|listele|copy|kopyala|show|g[öo]ster)\s/iu.test(out)) {
    let col = null; const oe = /\bis(?:odd|even)\((`[^`]+`|[\p{L}_][\p{L}\p{N}_]*)\)/u.exec(out);
    if (oe && !ALIASW.includes(fold(oe[1]))) col = oe[1];
    else if (wb) { const { T, src } = preStepInfo(out, wb, si); if (T && src.length) { const n = src.find(q => preNumCol(wb, T, q.c)) || src[0]; const x = T.cols.find(o => o.index === n.c); col = x && x.header ? preColTxt(x.header) : X.colName(n.c); } }
    if (!col) { const c1 = /(?:^|\s)(?:if|when)\s+(`[^`]+`|[\p{L}_][\p{L}\p{N}_]*)\s*(?:==|!=|<>|>=|<=|=|<|>)/iu.exec(out); if (c1 && !ALIASW.includes(fold(c1[1]))) col = c1[1]; }
    if (col) out = out.replace(bare, (m, a, w) => a + w + ' ' + col);
  }
  return out;
}
// çıplak tablo adı (bir adım): değişen metin / { err } / null
function preTbl(s, wb, si, notes, virt) {
  const T = (() => { try { return table(wb, si); } catch (e) { return null; } })(), defs = codeDefsOf(wb);
  const masked = preMaskQ(s), edits = [];
  const re = /(^|[^\p{L}\p{N}_.\-'`!])([\p{L}_][\p{L}\p{N}_]*(?:[.\-][\p{L}\p{N}_]+)*)(?![\p{L}\p{N}_(=!])/gu;
  let m, subjDone = false, out = null;
  while ((m = re.exec(masked))) {
    const a = m.index + m[1].length, b = a + m[2].length, name = s.slice(a, b);
    const x = preTblOk(wb, si, name, T, defs, virt); if (!x) continue;
    const pre = s.slice(0, a);
    if (PRE_TBLW_BEFORE.test(pre)) continue;   // table Tablo1 / name Tablo1: zaten açık
    let e = b; const tw = PRE_TBLW.exec(s.slice(b)); if (tw) e = b + tw[0].length;
    const nm = x.t ? x.t.name : name, N = /^[\p{L}_][\p{L}\p{N}_.\-]*$/u.test(nm) ? nm : '"' + nm + '"';
    const preT = pre.trim();
    if (edits.length && /^\s*rename\s/iu.test(s)) continue;   // rename Tablo1 to Tablo2: yeni ad tablo sözcüğü almaz
    if (PRE_REF.test(pre) || PRE_LISTV.test(preT)) { edits.push({ a, e, txt: 'table ' + N }); continue; }   // to / from / list Tablo1 → table Tablo1
    const fLead = preFmtLead(preT);   // center Tablo1 · align Tablo1 right · kalın italik Tablo1
    if (subjDone || !(preT === '' || PRE_SUBJV.test(preT) || PRE_DELV.test(preT) || fLead)) continue;
    subjDone = true;
    const r = preTblSubj(wb, si, x, N, fLead ? '' : fold(preT), (fLead ? preT + ' ' : '') + s.slice(e).trim(), notes, name);
    if (r && r.err) return r;
    if (r != null) { out = r; break; }
  }
  if (out != null) return out;
  if (!edits.length) return null;
  let o = s; for (const q of edits.sort((p, q) => q.a - p.a)) o = o.slice(0, q.a) + q.txt + o.slice(q.e);
  return o;
}
// özne olarak tablo: Tablo1 <iş> · make/color Tablo1 <iş>
function preTblSubj(wb, si, x, N, verb, P, notes, typed) {
  const t = { name: x.t ? x.t.name : typed };
  // Türkçe sondaki fiil: yeşil yap · boya · renklendir · olsun · sırala · getir / listele
  let m = /(?:^|\s+)(yap[ıi]?n?|yapal[ıi]m|boya|renklendir|olsun)$/iu.exec(P); if (m) { P = P.slice(0, m.index).trim(); if (!verb) verb = 'make'; }
  if ((m = /(?:^|\s+)(getir|listele|g[öo]ster)$/iu.exec(P))) { P = 'list ' + P.slice(0, m.index).trim(); }
  if ((m = /^(?:(.*?)\s+)?(s[ıi]rala)$/iu.exec(P)) && !/^(list|get)\s/i.test(P)) { P = 'sort ' + (m[1] || ''); }
  if (PRE_DELV.test(verb) || PRE_DELV.test(P) || (/^(del|delete|sil)\s*$/iu.test(P))) return { err: `«${t.name}» bir tablo adı; tabloyu silmek için açık yazın: del table ${t.name} (yanlışlıkla silinmesin diye «table» sözcüğü gerekir)` };
  if (!verb) { const v = /^(make|yap|do|set|colou?r|paint|boya|renklendir|renk|rengi)(?![\p{L}\p{N}_])\s*/iu.exec(P); if (v && !/^set\s/i.test(P)) { verb = fold(v[1]); P = P.slice(v[0].length); } }
  else if (/^(make|yap|do)$/.test(verb)) { const v = /^(colou?r|renk|rengi|boya|paint)(?![\p{L}\p{N}_])\s*/iu.exec(P); if (v && !PRE_COND.test(P)) P = P.slice(v[0].length); }
  P = P.trim();
  if (/^(sort|s[ıi]rala|order)$/.test(verb)) return 'table ' + N + ' sort ' + P;
  if (/^(filter|filtre|s[üu]zge[çc])$/.test(verb) && !P) return 'table ' + N + ' filter';
  if (!P) return null;
  // biçim: Tablo1 center · make Tablo1 bold italic · Tablo1 header center · Tablo1 Puan right · Tablo1 A3 italic · Tablo1 green center
  if (!/^(?:list|get|getir|show|g[öo]ster|listele|sum|topla|avg|average|ortalama|count|say|min|max|copy|kopyala|sort|s[ıi]rala|order|add|ekle|filter|filtre|size|resize)(?![\p{L}\p{N}_])/iu.test(P) && !PRE_COND.test(P)) {
    // adlı tablonun kendi metni: sayfanın başlık adları (Right adlı sütun) burada biçim / sütun ayrımına girmez
    const h0 = FMT_HEADS; let FM; FMT_HEADS = null; try { FM = extractFmt(P); } finally { FMT_HEADS = h0; }
    if (FM && FM.err) return { err: FM.err };
    if (FM) return preTblFmt(wb, si, x, N, FM, notes);
  }
  if (/^(?:sort|s[ıi]rala|order)(?![\p{L}\p{N}_])/iu.test(P)) return 'table ' + N + ' ' + P.replace(/^(?:order)\s+by/iu, 'sort');
  if (/^(?:list|get|getir|show|g[öo]ster|listele|sum|topla|avg|average|ortalama|count|say|min|max|copy|kopyala)(?![\p{L}\p{N}_])/iu.test(P)) return P + ' from table ' + N;
  if (/^(?:(?:no|without)\s+)?(?:filter|filtre|filtreli|filtresiz|s[üu]zge[çc]|s[üu]zgeci|s[üu]zge[çc]siz|autofilter)(?![\p{L}\p{N}_])/iu.test(P)) return 'table ' + N + ' ' + P;
  if (/^(?:add|ekle)(?![\p{L}\p{N}_])/iu.test(P)) return 'table ' + N + ' ' + P;
  const one = P.split(/\s+/);
  if (one.length === 1 && typeof tblColor(P) === 'string') return 'table ' + N + ' color ' + P;   // Tablo1 yeşil · make Tablo1 green = başlık rengi
  // koşullu boyama (Tablo1 green if > 4) · tabloya göreli hücre / sütun / satır (Tablo1 A3 green · Puan · row 3): çalışırken çözülür
  // (then zincirinde önceki adım tabloyu kurmuş / büyütmüş olabilir) → table Tablo1 paint …
  const hasCol = (P.match(/#[0-9A-Fa-f]{3,6}|[\p{L}]+/gu) || []).some(w => typeof tblColor(w) === 'string');
  if (hasCol && (PRE_COND.test(P) || /(^|\s)(?:tek|[çc]ift)(?:se|ler|leri|\s+ise|\s+olan)/iu.test(P))) return 'table ' + N + ' paint ' + P;
  if ((/^\d+\s*[x×*]\s*\d+/u.test(P) || TBL_EDIT_RE.test(P)) && !(hasCol && /^\d+\s*\.?\s*(?:sat[ıi]r[ıi]?|rows?)\s+\S+$/iu.test(P))) return 'table ' + N + ' ' + P;
  if (hasCol) return 'table ' + N + ' paint ' + P;
  return null;
}
// tablo öznesinin önündeki biçim sözcükleri (center Tablo1 · align Tablo1 right · kalın yap Tablo1): yalnız biçim / fiil sözcükleri
function preFmtLead(preT) {
  if (!preT) return false; const W = fmtToks(preMaskQ(preT));
  return W.length > 0 && W.some(t => t.t === 'w' && fmtIsWord(t.f)) && W.every(t => (t.t === 'w' && (fmtIsWord(t.f) || FMT_LEAD.has(t.f) || FMT_TRAIL.has(t.f) || FMT_HEAD.has(t.f) || t.f === 'and' || t.f === 've')) || (t.t === 'o' && t.v === ','));
}
// adlı tabloya biçim: alan sayfa adresine çevrilir (başlık + veri; sütun = başlığıyla; A3 = 3. veri satırı; header = başlık satırı)
function preTblFmt(wb, si, x, N, FM, notes) {
  const t = x.t, sh = wb.sheets[x.si], pre = x.si !== si ? (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(sh.name) ? sh.name : "'" + sh.name + "'") + '!' : '';
  const rest = FM.rest.replace(/\s+/g, ' ').trim().replace(/^(?:(?:make|do|set|yap)\s+)+/iu, '').replace(/(?:\s+(?:yap|yap[ıi]n|et|olsun))+$/iu, '').trim();
  const g = tblSpan(sh, t), r2 = Math.max(g.r2, t.r), A = (r, c) => X.addr(r, c);
  const tg = preTblTarget(wb, x, rest); let color = null;
  if (tg.rest) {
    const c = preColorOf(tg.rest);
    if (!c || c.rest) { const w = (/^(`[^`]+`|\S+)/.exec(tg.rest) || [tg.rest])[0]; return { err: `«${t.name}»: \`${w}\` anlaşılmadı` + (tblColor(w) === undefined && /^[\p{L}_]/u.test(w) && !tg.items.length ? ' (tabloda böyle sütun yok)' : '') + `. Biçim yazımı: ${t.name} center · ${t.name} header bold · ${t.name} Puan right · ${t.name} A3 italic · ${t.name} green center` }; }
    color = c.color;
  }
  if (FM.header && tg.items.length) return { err: `«${t.name}»: başlık satırı ile ${tg.items.map(q => q.txt).join(', ')} birlikte yazılmış; birini yazın (${t.name} header center · ${t.name} ${tg.items[0].txt} center)` };
  let ranges = [];
  if (FM.header) ranges = [pre + A(t.r, t.c) + ':' + A(t.r, t.c + t.w - 1)];
  else if (tg.items.length) {
    const cols = color ? [] : tg.items.filter(q => q.kind === 'cols'), other = tg.items.filter(q => !cols.includes(q));
    if (other.length) { const abs = preTblAbs(wb, si, x, other); if (abs.err) return abs; ranges.push(...abs.txt); }
    for (const q of cols) { const c1 = Math.min(q.c1, q.c2), c2 = Math.max(q.c1, q.c2); if (c1 < 0 || c2 >= t.w) return { err: `«${t.name}» tablosunda ${X.colName(Math.max(c2, 0))} sütunu yok: tablo ${t.w} sütunlu (A–${X.colName(t.w - 1)})` }; ranges.push(pre + A(t.r, t.c + c1) + ':' + A(r2, t.c + c2)); }
  } else ranges = [pre + A(t.r, t.c) + ':' + A(r2, t.c + t.w - 1)];
  notes.push(`${t.name}${FM.header ? ' başlık' : tg.items.length ? ' ' + tg.items.map(z => z.txt).join(', ') : ''} (${ranges.map(r => r.replace(/^.*!/, '')).join(', ')})`);
  if (color && !tg.items.length && !FM.header) return 'table ' + N + ' color ' + color + ' then ' + FM.words + ' ' + ranges.join(', ');
  if (color) return 'color ' + ranges.join(', ') + ' ' + color + ' ' + FM.words;
  return FM.words + ' ' + ranges.join(', ');
}
// table Tablo1 paint … (çalışırken): koşullu ya da göreli hedefli boyama komutuna çevrilir; { line, notes } ya da { err }
function preTblPaint(wb, si, x, P) {
  const notes = [];
  if (PRE_COND.test(P) || /(^|\s)(?:tek|[çc]ift)(?:se|ler|leri|\s+ise|\s+olan)/iu.test(P)) {
    const r = preTblCond(wb, si, x, /^[\p{L}_][\p{L}\p{N}_.\-]*$/u.test(x.t.name) ? x.t.name : '"' + x.t.name + '"', P);
    return r == null ? null : r.err ? r : { line: r, notes };
  }
  const q = P.replace(/^(?:make|yap|do)\s+/iu, '');
  const tg = preTblTarget(wb, x, q);
  if (!tg.items.length) { const w = /^(`[^`]+`|[\p{L}_][\p{L}\p{N}_]*)/u.exec(q); return w && tblColor(w[1]) === undefined ? { err: `«${x.t.name}» tablosunda \`${w[1].replace(/`/g, '')}\` sütunu yok` + (hint(w[1], (() => { const o = []; for (let j = 0; j < x.t.w; j++) { const h = wb.value(x.si, x.t.r, x.t.c + j); if (h != null && String(h).trim()) o.push(String(h).trim()); } return o; })()) || '') + ` (hücre: ${x.t.name} A3 green · sütun: ${x.t.name} A green · satır: ${x.t.name} row 3 green)` } : null; }
  const c = preColorOf(tg.rest); if (!c || c.rest) return null;
  const abs = preTblAbs(wb, si, x, tg.items); if (abs.err) return abs;
  notes.push(`${x.t.name} ${tg.items.map(z => z.txt).join(', ')} (${abs.txt.join(', ')})`);
  return { line: 'color ' + abs.txt.join(', ') + ' ' + c.color, notes };
}
// renk sözcüğü (önünde color / renk olabilir; sonda yap / boya): { color, rest } | null
function preColorOf(q) {
  q = q.trim(); let m = /^(?:(?:colou?r|renk|rengi|renkli|boya|paint|make|yap)\s+)?(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3}|[\p{L}]+)(?![\p{L}\p{N}_])\s*/u.exec(q);
  if (!m || typeof tblColor(m[1]) !== 'string') return null;
  return { color: m[1], rest: q.slice(m[0].length).replace(/^(?:yap|boya|olsun|renklendir)\s*$/iu, '').trim() };
}
// tabloya göreli hedefler (baştan): A3 · A3:B4 · A:B · A · Puan · row 3 · rows 2:3 · 3. satır · satır 3 (virgülle birden çok)
function preTblTarget(wb, x, P) {
  const items = []; let q = P.trim(), m;
  for (let k = 0; k < 20 && q; k++) {
    let it = null;
    if ((m = /^(?:rows?|sat[ıi]r(?:lar[ıi]?)?)\s*(\d+)(?:\s*(?::|-|to|ile)\s*(\d+))?(?![\p{L}\p{N}_])/iu.exec(q))) it = { kind: 'rows', a: +m[1], b: +(m[2] || m[1]) };
    else if ((m = /^(\d+)\s*\.?\s*(?:rows?|sat[ıi]r[ıi]?)(?![\p{L}\p{N}_])/iu.exec(q))) it = { kind: 'rows', a: +m[1], b: +m[1] };
    else if ((m = /^\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})(?:\s*:\s*\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6}))?(?![\p{L}\p{N}_])/u.exec(q))) it = { kind: 'cell', c1: X.colIndex(m[1].toUpperCase()), r1: +m[2], c2: X.colIndex((m[3] || m[1]).toUpperCase()), r2: +(m[4] || m[2]) };
    else if ((m = /^([A-Za-z]{1,3})\s*:\s*([A-Za-z]{1,3})(?![\p{L}\p{N}_])/u.exec(q))) it = { kind: 'cols', c1: X.colIndex(m[1].toUpperCase()), c2: X.colIndex(m[2].toUpperCase()) };
    else if ((m = /^(`[^`]+`|[\p{L}_][\p{L}\p{N}_]*)(?![\p{L}\p{N}_])/u.exec(q)) && tblColor(m[1]) === undefined && !Object.prototype.hasOwnProperty.call(KW, fold(m[1])) && !/^(rows?|sat[ıi]r)$/iu.test(m[1])) {
      const j = preTblCol(wb, x, m[1]); if (j < 0) break; it = { kind: 'cols', c1: j, c2: j };
    }
    if (!it) break;
    it.txt = it.kind === 'cell' ? m[0].trim().toUpperCase().replace(/\s+/g, '') : m[0].trim(); items.push(it); q = q.slice(m[0].length).trim();
    const sep = /^(?:,|and\s|ve\s)\s*/iu.exec(q); if (sep && preTblTarget(wb, x, q.slice(sep[0].length)).items.length) q = q.slice(sep[0].length); else break;
  }
  return { items, rest: q };
}
// göreli hedef → sayfa adresleri (tablo dışı hata). A3 = 3. VERİ satırı (başlığın altından), A = tablonun 1. sütunu
function preTblAbs(wb, si, x, items, typed) {
  const t = x.t, sh = wb.sheets[x.si], g = tblSpan(sh, t), r0 = t.r + 1;
  let r2 = g.r2; if (!(t.h > 0)) { const T = table(wb, x.si, t); r2 = Math.max(T.last, t.r); }
  const nData = Math.max(0, r2 - t.r), pre = x.si !== si ? (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(sh.name) ? sh.name : "'" + sh.name + "'") + '!' : '';
  const lastC = X.colName(t.w - 1), out = [];
  const colOk = j => { if (j < 0 || j >= t.w) return { err: `«${t.name}» tablosunda ${X.colName(Math.max(j, 0))} sütunu yok: tablo ${t.w} sütunlu (A–${lastC}; sayfada ${X.colName(t.c)}–${X.colName(t.c + t.w - 1)})` }; return null; };
  const rowOk = n => { if (n < 1 || n > nData) return { err: nData ? `«${t.name}» tablosunda ${n}. veri satırı yok: ${nData} satır var (1–${nData}; sayfada ${r0 + 1}–${r2 + 1}). A1 = başlığın altındaki ilk satır` : `«${t.name}» tablosunda veri satırı yok; önce ekleyin: table ${t.name} add …` }; return null; };
  for (const it of items) {
    let c1, c2, ra, rb;
    if (it.kind === 'rows') { c1 = 0; c2 = t.w - 1; ra = Math.min(it.a, it.b); rb = Math.max(it.a, it.b); }
    else if (it.kind === 'cols') { c1 = Math.min(it.c1, it.c2); c2 = Math.max(it.c1, it.c2); ra = 1; rb = nData; if (!nData) return rowOk(1); }
    else { c1 = Math.min(it.c1, it.c2); c2 = Math.max(it.c1, it.c2); ra = Math.min(it.r1, it.r2); rb = Math.max(it.r1, it.r2); }
    const e = colOk(c1) || colOk(c2) || rowOk(ra) || rowOk(rb); if (e) return e;
    const A = X.addr(t.r + ra, t.c + c1), B = X.addr(t.r + rb, t.c + c2);
    out.push(pre + (A === B ? A : A + ':' + B));
  }
  return { txt: out };
}
// koşullu boyama: Tablo1 green if > 4 (veri hücreleri tek tek; metin girmez) · Tablo1 Puan green if > 4 (o sütun) · Tablo1 green if Puan > 4 (satırlar, yalnız tablo sütunları)
function preTblCond(wb, si, x, N, P) {
  P = preOddEven(P, () => 'value');
  const cm = PRE_COND.exec(P); if (!cm) return null;
  const kwAt = cm.index + cm[1].length, kw = cm[2];
  let head = P.slice(0, kwAt).trim(), cond = P.slice(kwAt + kw.length).trim(), color = null;
  head = head.replace(/^(?:make|yap|do)\s+/iu, '');
  // renk: başta (green if …) ya da koşulun sonunda (if > 4 green · tek ise yeşil yap)
  const tg = preTblTarget(wb, x, head); let rest = tg.rest;
  const c = preColorOf(rest); if (c && !c.rest) { color = c.color; rest = ''; }
  if (!color) { const e = /\s+(?:(?:colou?r|renk|boya|paint|make)\s+)?(#[0-9A-Fa-f]{3,6}|[\p{L}]+)(?:\s+(?:yap|boya|olsun|renklendir))?$/u.exec(' ' + cond); if (e && typeof tblColor(e[1]) === 'string') { color = e[1]; cond = (' ' + cond).slice(0, e.index).trim(); } }
  if (!color || rest.trim()) return null;
  if (!cond) return null;
  if (tg.items.length) {
    if (tg.items.some(q => q.kind !== 'cols')) return null;
    const cols = []; for (const q of tg.items) for (let j = q.c1; j <= q.c2; j++) if (j < x.t.w && !cols.includes(j)) cols.push(j);
    if (!cols.length) return { err: `«${x.t.name}» tablosunda ${tg.items[0].txt} sütunu yok` };
    return 'color ' + cols.map(j => preTblHead(wb, x, j)).join(', ') + ' ' + color + ' ' + kw + ' ' + cond + ' from table ' + N;
  }
  // koşulda tablonun sütunu geçiyorsa: o satırlar (yalnız tablo sütunları)
  const words = (preMaskQ(cond).match(/[\p{L}_][\p{L}\p{N}_]*/gu) || []).filter(w => !ALIASW.includes(fold(w)) && !LOGIC.has(w) && !/^(isodd|iseven|isnumber|and|or|not)$/i.test(w));
  if (words.some(w => preTblCol(wb, x, w) >= 0 && !/^[A-Za-z]{1,3}$/.test(w))) return 'color ' + color + ' ' + kw + ' ' + cond + ' from table ' + N;
  // öznesiz: her veri hücresi kendi değeriyle; karşılaştırmada yalnız sayı hücreleri
  const all = []; for (let j = 0; j < x.t.w; j++) all.push(preTblHead(wb, x, j));
  const c2 = PRE_CMP.test(cond) ? 'isnumber(value) and (' + cond + ')' : cond;
  return 'color ' + all.join(', ') + ' ' + color + ' when ' + c2 + ' from table ' + N;
}
function preStep(s, wb, si, notes, virt) {
  let out = s;
  if (virt.size || wb.sheets.some(q => q.tables && q.tables.length)) { const r = preTbl(out, wb, si, notes, virt); if (r && r.err) return r; if (r != null) out = r; }
  if (/^\s*(?:table|tablo)\s/iu.test(out) || parseTblFilter(out.trim())) return out;   // tablo işi (table X paint … tek / çift'i çalışırken kendisi çözer)
  if (/(?:^|\s)(?:odd|even|tek|[çc]ift|tekse|[çc]iftse|tekler|[çc]iftler|tekleri|[çc]iftleri|mod)(?![\p{L}\p{N}_])|%\s*2\s*(?:==|!=|<>|=)/iu.test(preMaskQ(out))) { const o2 = out; out = preOddEven(out, () => preSubj(o2, wb, si)); if (/^\s*if\s+(?:not\s+)?is(?:odd|even)\([^)]*\)\s*$/u.test(out)) out = o2; }   // tek başına «çiftler» hücre metnidir, komut değil
  if (/(?:^|\s)(?:sort|s[ıi]rala|sorted|ordered|order|s[ıi]ral[ıi]|b[üu]y[üu]kten|k[üu][çc][üu]kten)(?![\p{L}\p{N}_])/iu.test(preMaskQ(out))) out = preSort(out, wb, si);
  return out;
}
// bütün satır (then / sonra adımları ayrı ayrı); değişmediyse null
function preLine(line, wb, si) {
  if (!wb || !wb.sheets || typeof line !== 'string') return null;
  let t = cleanText(line); const tt = t.trim(); if (!tt || tt[0] === '=' || tt[0] === "'" || /^def\s/i.test(tt)) return null;
  if (si == null || !wb.sheets[si]) si = wb.active;
  // Türkçe ek: Tablo1'i · Tablo1'e · Puan'a göre (tablo adı / sütun başlığından sonra; tırnak sanılmasın)
  if (t.includes("'")) {
    const names = new Set(); wb.sheets.forEach((sh, k) => (sh.tables || []).forEach(q => { names.add(fold(q.name)); for (let j = 0; j < q.w; j++) { const h = wb.value(k, q.r, q.c + j); if (h != null) names.add(fold(String(h))); } }));
    try { const T = table(wb, si); T.cols.forEach(o => o.header && names.add(fold(o.header))); } catch (e) { }
    t = t.replace(/(^|[^\p{L}\p{N}_'])([\p{L}_][\p{L}\p{N}_.\-]*)'([\p{L}]{1,6})(?![\p{L}\p{N}_'])/gu, (m, a, w, sfx) => names.has(fold(w)) ? a + w : m);
  }
  const parts = splitSteps(t), notes = []; let out = t, changed = out !== cleanText(line);
  // aynı satırda önceki adımda kurulan / adı değişen tablo (make table Satış 3x4 then Satış A1 green)
  const virt = parts.map(() => new Set()); let acc = new Set();
  parts.forEach((p, i) => {
    virt[i] = new Set(acc);
    const mk = /^\s*(?:make|create|build|olu[sş]tur|kur)\s+(?:(?:a|an|the)\s+)?(?:(?:new|yeni)\s+)?(?:table|tablo)\s+(?:(?:name|named|called|ad[ıi]?|isim)\s+)?("[^"]+"|[\p{L}_][\p{L}\p{N}_.\-]*)/iu.exec(p.src)
      || /^\s*rename\s+(?:table|tablo)\s+\S+\s+(?:to|as)\s+("[^"]+"|[\p{L}_][\p{L}\p{N}_.\-]*)/iu.exec(p.src);
    if (mk && !TBL_KWS.test(mk[1]) && !/^[A-Za-z]{1,3}\d*$/.test(mk[1])) acc.add(fold(unq(mk[1])));
  });
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; let r;
    try { r = preStep(p.src, wb, si, notes, virt[i]); } catch (e) { if (e && e.cmd) return { err: e.message }; throw e; }
    if (r && r.err) return { err: r.err };
    if (r != null && r !== p.src) { r = /^\s*/.exec(p.src)[0] + r.trim() + /\s*$/.exec(p.src)[0]; out = out.slice(0, p.s) + r + out.slice(p.s + p.src.length); changed = true; }
  }
  return changed ? { line: out, notes: notes.reverse() } : null;
}
function parseRule(src) {
  let tk; try { tk = lex(src, true); } catch (e) { return null; }
  if (!tk.length) return null;
  const f0 = tk[0].t === 'id' ? fold(tk[0].v) : '', f1 = tk[1] && tk[1].t === 'id' ? fold(tk[1].v) : '';
  const errs = [], E = (msg, t) => { errs.push({ msg, s: t ? t.s : 0, e: t ? t.e : src.length }); };
  const sheetOf = k => { const t = tk[k]; if (t && t.t === 'id' && (FROM_W.has(fold(t.v)) || VAL_IN.has(fold(t.v))) && tk[k + 1] && (tk[k + 1].t === 'id' || tk[k + 1].t === 'str')) return tk[k + 1].v; return null; };
  const allW = t => !!t && t.t === 'id' && KW[fold(t.v)] === 'all';
  // rules · rules Sayfa2 · rules in Sayfa2 · rules all (bütün sayfalar) — lives (canlı listeler) aynı biçimde
  if ((RULES_W.has(f0) || LIVES_W.has(f0)) && (tk.length === 1 || (tk.length === 3 && sheetOf(1) != null) || (tk.length === 2 && (tk[1].t === 'id' || tk[1].t === 'str' || tk[1].t === 'bq')))) {
    const kind = LIVES_W.has(f0) ? 'lives' : 'rules';
    if (tk.length === 2 && allW(tk[1])) return { R: { kind, word: tk[0].v, sheet: null, all: true }, errs };
    return { R: { kind, word: tk[0].v, sheet: tk.length === 3 ? sheetOf(1) : tk.length === 2 ? tk[1].v : null, all: false }, errs };
  }
  // del live 2 · del live 1, 3 · del lives (hepsi) · del lives in Sayfa2
  if (RULEDEL_W.has(f0) && (LIVE_W.has(f1) || LIVES_W.has(f1))) {
    const R = { kind: 'dellive', word: tk[0].v + ' ' + tk[1].v, all: LIVES_W.has(f1), nums: [], sheet: null };
    for (let k = 2; k < tk.length; k++) {
      const t = tk[k];
      if ((t.t === 'op' && t.v === ',') || (t.t === 'id' && (fold(t.v) === 'and' || fold(t.v) === 've'))) continue;
      const sh = sheetOf(k); if (sh != null) { R.sheet = sh; k++; continue; }
      if (t.t === 'num' && Number.isInteger(t.v) && t.v >= 1) { R.nums.push(t.v); continue; }
      if (allW(t)) { R.all = true; continue; }
      E('`' + R.word + '`: «' + (t.raw || t.v) + '» anlaşılmadı. Biçim: del live 2 · del live 1, 3 · del lives (hepsi) · del lives in Sayfa2 (numaralar: lives)', t); break;
    }
    if (!errs.length && !R.all && !R.nums.length) E('`' + R.word + '`: hangi canlı liste? (del live 2 · del lives = hepsi; numaralar için: lives)', tk[1]);
    return { R, errs };
  }
  // copy rule 2 to Sayfa3!D2:D50 · copy rule 1, 3 from Sayfa2 to Sayfa3 · copy rules to Sayfa3 · … as Tutar
  if ((f0 === 'copy' || f0 === 'kopyala') && (RULE_ONE.has(f1) || RULE_ALL.has(f1))) {
    const R = { kind: 'copyrule', word: tk[0].v + ' ' + tk[1].v, all: RULE_ALL.has(f1), nums: [], sheet: null, to: null, toRange: null, as: null };
    for (let k = 2; k < tk.length; k++) {
      const t = tk[k], f = t.t === 'id' ? fold(t.v) : '';
      if ((t.t === 'op' && t.v === ',') || f === 'and' || f === 've') continue;
      if (t.t === 'num' && Number.isInteger(t.v) && t.v >= 1) { R.nums.push(t.v); continue; }
      if (allW(t)) { R.all = true; continue; }
      if (FROM_W.has(f) && tk[k + 1] && (tk[k + 1].t === 'id' || tk[k + 1].t === 'str')) { R.sheet = tk[k + 1].v; k++; continue; }
      if (f === 'to' || f === 'in') {
        const a = tk[k + 1]; if (!a || !(a.t === 'id' || a.t === 'str')) { E('`to` sonrasında hedef sayfa gerekli (ör. to Sayfa3 · to Sayfa3!D2:D50)', t); break; }
        R.to = a.v; k++;
        if (tk[k + 1] && tk[k + 1].t === 'op' && tk[k + 1].v === '!' && tk[k + 2] && tk[k + 2].t === 'id') { let v = tk[k + 2].v; k += 2; if (tk[k + 1] && tk[k + 1].t === 'op' && tk[k + 1].v === ':' && tk[k + 2] && tk[k + 2].t === 'id') { v += ':' + tk[k + 2].v; k += 2; } R.toRange = v; }
        continue;
      }
      if (f === 'as' || f === 'olarak') { const out = []; let j = k + 1; while (tk[j] && (tk[j].t === 'id' || tk[j].t === 'str' || tk[j].t === 'bq')) { out.push(tk[j].v); j++; if (tk[j] && tk[j].t === 'op' && tk[j].v === ',') j++; else break; } if (!out.length) { E('`as`: hedef sayfadaki sütun adı gerekli (ör. as Tutar)', t); break; } R.as = out; k = j - 1; continue; }
      E('`' + R.word + '`: «' + (t.raw || t.v) + '» anlaşılmadı. Biçim: copy rule 2 to Sayfa3!D2:D50 · copy rule 1, 3 from Sayfa2 to Sayfa3 · copy rules to Sayfa3 · … as Tutar', t); break;
    }
    if (!errs.length && !R.to) E('`' + R.word + '`: nereye? (ör. copy rule 2 to Sayfa3 · to Sayfa3!D2:D50)', tk[1]);
    if (!errs.length && !R.all && !R.nums.length) E('`' + R.word + '`: hangi kural? (copy rule 2 · copy rules = hepsi; numaralar için: rules)', tk[1]);
    return { R, errs };
  }
  if (RULEDEL_W.has(f0) && (RULE_ONE.has(f1) || RULE_ALL.has(f1))) {
    const R = { kind: 'delrule', word: tk[0].v + ' ' + tk[1].v, all: RULE_ALL.has(f1), nums: [], targets: [], sheet: null };
    for (let k = 2; k < tk.length; k++) {
      const t = tk[k];
      if (t.t === 'op' && t.v === ',') continue;
      if (t.t === 'id' && (fold(t.v) === 'and' || fold(t.v) === 've')) continue;
      const sh = sheetOf(k); if (sh != null) { R.sheet = sh; k++; continue; }
      if (t.t === 'num' && Number.isInteger(t.v) && t.v >= 1) { R.nums.push(t.v); continue; }
      if (t.t === 'id' && KW[fold(t.v)] === 'all') { R.all = true; continue; }
      if (t.t === 'id' && RE_ABS.test(t.v) && tk[k + 1] && tk[k + 1].t === 'op' && tk[k + 1].v === ':' && tk[k + 2] && tk[k + 2].t === 'id' && RE_ABS.test(tk[k + 2].v)) { R.targets.push(t.v + ':' + tk[k + 2].v); k += 2; continue; }
      if (t.t === 'id' || t.t === 'bq' || t.t === 'str') { R.targets.push(t.v); continue; }
      E('`' + R.word + '`: «' + (t.raw || t.v) + '» anlaşılmadı. Biçim: del rule 2 · del rule 1, 3 · del rule Fiyat · del rule F2:F15 · del rules (hepsi)', t); break;
    }
    if (!errs.length && !R.all && !R.nums.length && !R.targets.length) E('`' + R.word + '`: hangi kural? (del rule 2 · del rule Fiyat · del rules = hepsi; numaralar için: rules)', tk[1]);
    return { R, errs };
  }
  if (!RULE_W.has(f0)) return null;
  { const fe = fmtRuleErr(src, tk); if (fe) return { R: { kind: 'rule', word: tk[0].v, src: src.trim() }, errs: [fe] }; }
  const R = { kind: 'rule', word: tk[0].v, src: src.trim(), sheet: null, sheets: null, inRange: null, rows: null, as: null, style: null, row: false, apply: null, pred: null, target: null };
  // serbest yazım: rule [live] if KOŞUL [HEDEF] color … · rule HEDEF color … if | when KOŞUL  →  rule KOŞUL [HEDEF] color …
  {
    const COND_W = new Set(['if', 'when', 'eger', 'olunca']);
    const isC = t => !!t && t.t === 'id' && COND_W.has(fold(t.v));
    const styW = t => !!t && t.t === 'id' && (kwOf(t) === 'color' || STYLE_TEXT_W.has(fold(t.v)) || STYLE_BOLD_W.has(fold(t.v)));
    const tailW = t => !!t && t.t === 'id' && (LIVE_W.has(fold(t.v)) || ROW_MOD_W.has(fold(t.v)) || FROM_W.has(fold(t.v)) || VAL_IN.has(fold(t.v)) || ['rows', 'satirlar', 'as', 'olarak'].includes(fold(t.v)));
    let p = 1; while (tk[p] && tk[p].t === 'id' && LIVE_W.has(fold(tk[p].v))) p++;
    if (isC(tk[p]) && tk[p + 1]) tk.splice(p, 1);
    else {
      const q = tk.findIndex((t, i) => i > 1 && isC(t));
      if (q > 0 && tk.slice(1, q).some(styW)) {
        let e = q + 1; while (e < tk.length && !tailW(tk[e]) && !styW(tk[e])) e++;
        const cond = tk.slice(q + 1, e);
        if (cond.length) tk = [tk[0], ...cond, ...tk.slice(1, q), ...tk.slice(e)];
      }
    }
  }
  // uyarlama parçaları: in Sayfa2, Sayfa3 · in Sayfa3!D2:D50 · rows 2:50 · as Tutar (hedef sayfada sütunun adı)
  const MOD_W = new Set(['rows', 'satirlar', 'as', 'olarak']);
  const isModW = t => !!t && t.t === 'id' && (MOD_W.has(fold(t.v)) || kwOf(t) === 'color' || STYLE_TEXT_W.has(fold(t.v)) || STYLE_BOLD_W.has(fold(t.v)) || ROW_MOD_W.has(fold(t.v)) || LIVE_W.has(fold(t.v)) || FROM_W.has(fold(t.v)) || VAL_IN.has(fold(t.v)));
  const modAt = k => {
    const t = tk[k], f = t && t.t === 'id' ? fold(t.v) : '';
    if (t && t.t === 'id' && (FROM_W.has(f) || VAL_IN.has(f)) && tk[k + 1] && (tk[k + 1].t === 'id' || tk[k + 1].t === 'str')) {
      const names = []; let j = k + 1;
      while (tk[j] && (tk[j].t === 'id' || tk[j].t === 'str') && !(names.length && isModW(tk[j]))) {
        names.push(tk[j].v); j++;
        if (tk[j] && tk[j].t === 'op' && tk[j].v === '!' && tk[j + 1] && tk[j + 1].t === 'id') { let v = tk[j + 1].v; j += 2; if (tk[j] && tk[j].t === 'op' && tk[j].v === ':' && tk[j + 1] && tk[j + 1].t === 'id') { v += ':' + tk[j + 1].v; j += 2; } R.inRange = v; break; }
        const sep = tk[j]; if (sep && ((sep.t === 'op' && sep.v === ',') || (sep.t === 'id' && (fold(sep.v) === 'and' || fold(sep.v) === 've'))) && tk[j + 1] && (tk[j + 1].t === 'id' || tk[j + 1].t === 'str') && !isModW(tk[j + 1])) { j++; continue; }
        break;
      }
      R.sheets = (R.sheets || []).concat(names); R.sheet = R.sheets[0];
      if (R.inRange && R.sheets.length > 1) E('`in`: hücre aralığı (Sayfa3!D2:D50) tek sayfayla yazılır; birden çok sayfada sütun adıyla yazın (in Sayfa2, Sayfa3)', t);
      return j - k;
    }
    if (f === 'rows' || f === 'satirlar') {
      const a = tk[k + 1], c = tk[k + 2], b = tk[k + 3];
      if (a && a.t === 'num' && c && c.t === 'op' && c.v === ':') { if (b && b.t === 'num') { R.rows = { a: Math.min(a.v, b.v), b: Math.max(a.v, b.v) }; return 4; } R.rows = { a: a.v, b: Infinity }; return 3; }
      if (a && a.t === 'num') { R.rows = { a: a.v, b: a.v }; return 2; }
      E('`rows`: satır aralığı gerekli (ör. rows 2:50 · rows 5:)', t); return 1;
    }
    if (f === 'as' || f === 'olarak') {
      const out = []; let j = k + 1;
      while (tk[j] && (tk[j].t === 'id' || tk[j].t === 'str' || tk[j].t === 'bq') && !isModW(tk[j])) { out.push(tk[j].v); j++; if (tk[j] && tk[j].t === 'op' && tk[j].v === ',') j++; else break; }
      if (!out.length) E('`as`: hedef sayfadaki sütun adı gerekli (ör. in Sayfa2 as Tutar)', t);
      R.as = out; return Math.max(1, j - k);
    }
    return 0;
  };
  // biçim kısmı: color / renk / boya <renk> · text <renk> · bold · row; görsel türler (scale / bar / icons) yüklemin kendisidir
  let k = 1; const body = [];
  for (; k < tk.length; k++) {
    const t = tk[k], f = t.t === 'id' ? fold(t.v) : '';
    if (t.t === 'id' && LIVE_W.has(f)) continue;
    if (body.length) { const m = modAt(k); if (m) { k += m - 1; continue; } }
    if (t.t === 'id' && (kwOf(t) === 'color' || STYLE_TEXT_W.has(f) || STYLE_BOLD_W.has(f) || ROW_MOD_W.has(f))) break;
    body.push(t);
  }
  const style = {};
  for (; k < tk.length; k++) {
    const t = tk[k], f = t.t === 'id' ? fold(t.v) : '', nx = tk[k + 1];
    if (t.t === 'id' && LIVE_W.has(f)) continue;
    if (ROW_MOD_W.has(f)) { R.row = true; continue; }
    if (STYLE_BOLD_W.has(f)) { style.b = 1; continue; }
    { const m = modAt(k); if (m) { k += m - 1; continue; } }
    const colorTok = y => !!y && (y.t === 'hex' || (y.t === 'id' && Object.prototype.hasOwnProperty.call(COLORS, fold(y.v))));
    const hexOf = (y, strong) => { if (y.t === 'hex') { let h = y.v.toLowerCase(); if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; return h; } const g = fold(y.v); return strong ? GCOLORS[g] || COLORS[g] : COLORS[g]; };
    if (t.t === 'id' && (kwOf(t) === 'color' || STYLE_TEXT_W.has(f))) {
      if (!colorTok(nx)) { E('`' + t.v + '` için renk gerekli (red green blue yellow orange purple pink gray brown, kırmızı yeşil mavi…, #hex)', nx || t); break; }
      const h = hexOf(nx, STYLE_TEXT_W.has(f)); if (!h) { E('`' + t.v + ' ' + nx.v + '`: kuralın rengi olmalı (none olmaz; kuralı silmek için del rule …)', nx); break; }
      if (STYLE_TEXT_W.has(f)) { style.fc = h; R.fcName = nx.v; } else { style.bg = h; R.bgName = nx.v; }
      k++;
      // renkten sonra uygulanacak hücreler / sütunlar: color red Ürün, Fiyat · color red K2:K15
      const items = [];
      while (k + 1 < tk.length) {
        const y = tk[k + 1], fy = y.t === 'id' ? fold(y.v) : '';
        if (y.t === 'op' && y.v === ',') { k++; continue; }
        if (y.t === 'id' && (kwOf(y) === 'color' || STYLE_TEXT_W.has(fy) || STYLE_BOLD_W.has(fy) || ROW_MOD_W.has(fy) || LIVE_W.has(fy) || MOD_W.has(fy) || fy === 'and' || fy === 've' || FROM_W.has(fy) || VAL_IN.has(fy))) { if ((fy === 'and' || fy === 've') && tk[k + 2] && !(tk[k + 2].t === 'id' && (kwOf(tk[k + 2]) === 'color' || STYLE_TEXT_W.has(fold(tk[k + 2].v)) || STYLE_BOLD_W.has(fold(tk[k + 2].v))))) { k++; continue; } break; }
        if (y.t === 'id' && RE_ABS.test(y.v) && tk[k + 2] && tk[k + 2].t === 'op' && tk[k + 2].v === ':' && tk[k + 3] && tk[k + 3].t === 'id') { items.push({ v: y.v + ':' + tk[k + 3].v, s: y.s, e: tk[k + 3].e }); k += 3; continue; }
        if (y.t === 'id' || y.t === 'bq' || y.t === 'str') { items.push({ v: y.v, s: y.s, e: y.e }); k++; continue; }
        break;
      }
      if (items.length) R.apply = (R.apply || []).concat(items);
      continue;
    }
    E('`' + (t.raw || t.v) + '` anlaşılmadı (kuralın sonunda: color <renk> · text <renk> · bold · row · cells)', t); break;
  }
  // koşuldan hemen sonra yazılan hedef sütunlar: F > 2000 Tutar · Durum == "Aktif" Ürün, Adet  →  renk o sütunlara
  {
    const CMP = new Set(['>', '<', '>=', '<=', '==', '!=', '=', '<>']), RESW = new Set(OPWORDS.map(fold).concat(Object.keys(TEXT_W), ['ile', 'true', 'false', 'dogru', 'yanlis']));
    const ci = body.findIndex(t => t.t === 'op' && CMP.has(t.v)), free = t => (t.t === 'id' && !RESW.has(fold(t.v))) || t.t === 'bq';
    let e = body.length, done = false; const items = [];
    while (ci > 0 && e - 2 > ci) {
      const t = body[e - 1], pv = body[e - 2];
      if (!free(t)) break;
      if (pv.t === 'op' && pv.v === ',') { items.unshift(t); e -= 2; continue; }
      if (pv.t === 'num' || pv.t === 'str' || free(pv) || (pv.t === 'op' && pv.v === ')')) { items.unshift(t); e -= 1; done = true; }
      break;
    }
    if (done) { body.length = e; R.apply = items.map(t => ({ v: t.v, s: t.s, e: t.e })).concat(R.apply || []); }
  }
  if (Object.keys(style).length) R.style = style;
  if (errs.length) return { R, errs };
  // yüklem: hedef + özel sözcük (top 3 · last 7 days · contains "x" · dup · scale …) ya da ifade (Fiyat > 3000 and Durum == "Aktif")
  if (!body.length) { E('`' + R.word + '`: koşul gerekli (ör. rule Fiyat > 3000 color red · rule Fiyat top 3 color green · rule Tarih last 7 days color yellow)', tk[0]); return { R, errs }; }
  const fw = t => t && t.t === 'id' ? fold(t.v) : t && t.t === 'num' ? String(t.raw || t.v) : t && t.t === 'op' ? t.v : '';
  let j = 0, tgt = null;
  const a0 = body[0], a1 = body[1], a2 = body[2];
  if (a0.t === 'id' && RE_ABS.test(a0.v) && a1 && a1.t === 'op' && a1.v === ':' && a2 && a2.t === 'id' && RE_ABS.test(a2.v) && a1.s === a0.e) { tgt = { v: a0.v + ':' + a2.v, s: a0.s, e: a2.e }; j = 3; }
  else if ((a0.t === 'id' || a0.t === 'str') && a1 && a1.t === 'op' && a1.v === '!' && a2 && (a2.t === 'id' || a2.t === 'bq') && a1.s === a0.e && a2.s === a1.e) {
    R.sheet = a0.v; j = 2;
    const b3 = body[3], b4 = body[4];
    if (a2.t === 'id' && RE_ABS.test(a2.v) && b3 && b3.t === 'op' && b3.v === ':' && b4 && b4.t === 'id') { tgt = { v: a2.v + ':' + b4.v, s: a2.s, e: b4.e }; j = 5; } else { tgt = { v: a2.v, s: a2.s, e: a2.e }; j = 3; }
  }
  else if (a0.t === 'id' || a0.t === 'bq' || a0.t === 'str') { tgt = { v: a0.v, s: a0.s, e: a0.e }; j = 1; }
  // birden çok hedef: rule G13, H13, I13 bar green · rule B and C top 3 color green (ardından koşul sözcüğü geliyorsa; yoksa `A and B` ifadedir)
  let tgts = null;
  if (tgt) {
    const sep = t => !!t && ((t.t === 'op' && t.v === ',') || (t.t === 'id' && (fold(t.v) === 'and' || fold(t.v) === 've')));
    const list = [tgt]; let k = j;
    while (sep(body[k])) {
      let q = k + 1; if (body[k].t === 'op' && body[q] && body[q].t === 'id' && sep(body[q])) q++;
      const b0 = body[q], b1 = body[q + 1], b2 = body[q + 2];
      if (!b0 || !(b0.t === 'id' || b0.t === 'bq')) break;
      if (b0.t === 'id' && RE_ABS.test(b0.v) && b1 && b1.t === 'op' && b1.v === ':' && b2 && b2.t === 'id' && RE_ABS.test(b2.v) && b1.s === b0.e) { list.push({ v: b0.v + ':' + b2.v, s: b0.s, e: b2.e }); k = q + 3; }
      else { list.push({ v: b0.v, s: b0.s, e: b0.e }); k = q + 1; }
    }
    const w = fw(body[k]);
    if (list.length > 1 && (RULE_WORD[w] || ['top', 'bottom', 'above', 'below', 'en', 'ortalamanin', 'ortalama'].includes(w))) { tgts = list; j = k; }
  }
  const rest = body.slice(j), rw = rest.map(fw);
  const special = () => {
    if (!tgt) return null;
    if (!rest.length) return null;
    const w0 = rw[0];
    // top 3 · top 10 % · bottom 2 · en büyük 3 · ilk 3
    if (w0 === 'top' || w0 === 'bottom' || ((w0 === 'en') && (rw[1] === 'buyuk' || rw[1] === 'kucuk'))) {
      const dir = w0 === 'top' || rw[1] === 'buyuk' ? 'top' : 'bottom', o = w0 === 'en' ? 2 : 1, n = rest[o];
      if (!n || n.t !== 'num' || n.v <= 0 || (n.v % 1 && rest[o + 1] && rest[o + 1].v !== '%')) return { err: '`' + w0 + '` için sayı gerekli (ör. top 3 · top 10 % · bottom 2)', t: n || rest[0] };
      const pct = !!(rest[o + 1] && rest[o + 1].t === 'op' && rest[o + 1].v === '%') || fw(rest[o + 1]) === 'percent' || fw(rest[o + 1]) === 'yuzde';
      const used = o + 1 + (pct ? 1 : 0); if (rest.length > used) return { err: '`' + w0 + ' ' + n.v + '` sonrasında fazla öğe', t: rest[used] };
      if (pct && n.v > 100) return { err: 'yüzde 1–100 arası olmalı', t: n };
      return { type: dir, a: n.v, pct };
    }
    // above / below average · ortalamanın üstü / altı
    if ((w0 === 'above' || w0 === 'below') && (rest.length === 1 || rw[1] === 'average' || rw[1] === 'avg')) return { type: w0 };
    if ((w0 === 'ortalamanin' || w0 === 'ortalama') && (rw[1] === 'ustu' || rw[1] === 'ustunde' || rw[1] === 'alti' || rw[1] === 'altinda')) return { type: rw[1].startsWith('ust') ? 'above' : 'below' };
    // tarih dönemi
    for (const [ws, p] of PERIOD_W) if (ws.length === rest.length && ws.every((w, q) => w === rw[q])) return { type: 'date', period: p };
    // tek sözcük: dup · unique · blank · scale · bar · icons [takım]
    if (RULE_WORD[w0]) {
      const ty = RULE_WORD[w0];
      if (ty === 'icons') {
        let n = null, nm = null;
        for (const t of rest.slice(1)) { if (t.t === 'num' && [3, 4, 5].includes(t.v)) n = t.v; else if (t.t === 'id' && ICON_W[fold(t.v)]) nm = ICON_W[fold(t.v)]; else if (t.t === 'id' && ICON_SETS.includes(t.v)) nm = t.v.replace(/^\d/, ''); else return { err: '`icons` takımı anlaşılmadı: «' + (t.raw || t.v) + '» (arrows · flags · traffic · symbols · stars · triangles · rating · quarters; 3 / 4 / 5 ile: icons 5 arrows)', t }; }
        nm = nm || 'Arrows';
        let set = ICON_SETS.find(s => s === (n || 3) + nm) || (!n ? ICON_SETS.find(s => s.slice(1) === nm) : null);
        if (!set) return { err: '`icons ' + (n || '') + ' ' + nm + '` takımı yok; olanlar: ' + ICON_SETS.join(', '), t: rest[0] };
        return { type: 'icons', set };
      }
      if (ty === 'scale') {
        // scale · scale reverse · scale blue (beyaz → mavi: sayı büyüdükçe koyulaşır) · scale white blue · scale red yellow green · scale #fff #2563eb
        let rev = false; const cols = [];
        for (const t of rest.slice(1)) {
          const g = fw(t);
          if (['reverse', 'ters', 'tersten'].includes(g)) { rev = true; continue; }
          if (['to', 'and', 've', 'color', 'colour', 'renk'].includes(g) || (t.t === 'op' && (t.v === ',' || t.v === '-' || t.v === '>'))) continue;
          let h = null;
          if (t.t === 'hex') { h = t.v.toLowerCase(); if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; }
          else if (t.t === 'id') h = SCALE_COLORS[g] || GCOLORS[g] || COLORS[g] || null;
          if (!h) return { err: '`scale` sonrasında renk (en çok üç) ya da reverse / ters yazılabilir (ör. scale blue · scale white blue · scale red yellow green)', t };
          cols.push(h);
        }
        if (cols.length > 3) return { err: '`scale` en çok üç renk alır (küçük, orta, büyük)', t: rest[1] };
        return { type: 'scale', rev, cols };
      }
      if (ty === 'bar') {
        // bar · bar blue · bar #2563eb · bar green solid (düz dolgu; yazılmazsa Excel gibi sağa doğru solar)
        let color = null, solid = false;
        for (const t of rest.slice(1)) {
          const g = fw(t);
          if (['solid', 'duz', 'flat'].includes(g)) { solid = true; continue; }
          if (['gradient', 'gecisli', 'color', 'colour', 'renk'].includes(g)) continue;
          let h = null;
          if (t.t === 'hex') { h = t.v.toLowerCase(); if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; }
          else if (t.t === 'id') h = BAR_COLORS[g] || GCOLORS[g] || null;
          if (!h || color) return { err: '`bar` sonrasında bir renk ve / veya solid (düz) yazılabilir (ör. bar blue · bar green solid · bar #2563eb)', t };
          color = h;
        }
        return { type: 'bar', color, solid };
      }
      if (rest.length > 1) return { err: '`' + rest[0].v + '` sonrasında fazla öğe', t: rest[1] };
      return { type: ty };
    }
    if ((w0 === 'not' || w0 === 'degil') && TEXT_W[rw[1]] === 'contains' && rest[2] && (rest[2].t === 'str' || rest[2].t === 'id' || rest[2].t === 'num')) return { type: 'notcontains', a: String(rest[2].t === 'num' ? rest[2].raw : rest[2].v) };
    // metin: contains "x" · "x" içerir · begins "Ka" · "Ka" ile başlar · ends · biter · içermez
    if (TEXT_W[w0] && rest.length === 2 && rest[1].t !== 'op') return { type: TEXT_W[w0], a: String(rest[1].t === 'num' ? rest[1].raw : rest[1].v) };
    const last = rw[rw.length - 1], v0 = rest[0];
    if (TEXT_W[last] && (rest.length === 2 || (rest.length === 3 && rw[1] === 'ile')) && v0.t !== 'op') return { type: TEXT_W[last], a: String(v0.t === 'num' ? v0.raw : v0.v) };
    // between A and B · A ile B arası
    if (w0 === 'between' && rest.length === 4 && (rw[2] === 'and' || rw[2] === 've')) return { type: 'between', a: rest[1], b: rest[3] };
    if (rest.length === 4 && rw[1] === 'ile' && (rw[3] === 'arasi' || rw[3] === 'arasinda' || rw[3] === 'arasindaysa')) return { type: 'between', a: rest[0], b: rest[2] };
    return null;
  };
  const sp = special();
  if (sp && sp.err) { E(sp.err, sp.t); return { R, errs }; }
  if (sp) {
    const litOf2 = t => t.t === 'num' ? t.v : t.t === 'op' && t.v === '-' ? null : t.t === 'str' && dateLike(t.v) ? dateLike(t.v).v : t.t === 'str' ? t.v : null;
    if (sp.type === 'between') { const a = litOf2(sp.a), b = litOf2(sp.b); if (a == null || b == null) { E('`between`: iki değer gerekli (ör. Fiyat between 100 and 500)', sp.a); return { R, errs }; } sp.a = a; sp.b = b; }
    R.target = tgt; R.pred = sp; if (tgts) R.targets = tgts;
    // bar color green solid: renkten sonra yazılan solid / gradient hedef sütun değil, çubuğun dolgusudur
    if (sp.type === 'bar' && R.apply) { R.apply = R.apply.filter(it => { const g = fold(String(it.v)); if (['solid', 'duz', 'flat'].includes(g)) { sp.solid = true; return false; } return !['gradient', 'gecisli'].includes(g); }); if (!R.apply.length) R.apply = null; }
  } else {
    // genel ifade
    // Sayfa2!Fiyat > 500: sayfa öneki R.sheet'e alındı, ifade sütun adından başlar
    const pre = R.sheet != null && a1 && a1.t === 'op' && a1.v === '!' && a2 && body.length > 2;
    const s0 = (pre ? a2 : body[0]).s, e0 = body[body.length - 1].e, cs = src.slice(s0, e0);
    let ast; try { ast = parseExpr(cs); } catch (e) { if (e instanceof SynErr) { E('`' + R.word + '` koşulu: ' + e.msg, { s: s0 + e.pos, e: e0 }); return { R, errs }; } throw e; }
    R.pred = { expr: cs, ast };
  }
  const visual = R.pred.type === 'scale' || R.pred.type === 'bar' || R.pred.type === 'icons';
  if (!visual && !R.style) E('`' + R.word + '`: renk gerekli (ör. … color red · text red · bold)', tk[tk.length - 1]);
  if (visual && (R.row || R.apply)) E('`' + R.pred.type + '` yalnız sütunun kendi hücrelerine uygulanır; row / hedef sütun yazmayın', tk[0]);
  if (R.row && R.apply) E('`row` (bütün satır) ile hedef sütunlar birlikte yazılmaz', tk[0]);
  return { R, errs };
}
// koşulsuz yüklem (top / contains / date …) için formül: hücre $E2 (sütun sabit, satır göreli), veri alanı $E$2:$E$15
function predFormula(p, cell, data) {
  const q = v => typeof v === 'number' ? numStr(v) : '"' + String(v).replace(/"/g, '""') + '"';
  const sq = v => '"' + String(v).replace(/"/g, '""') + '"';
  const esc = v => sq(String(v).replace(/[~*?]/g, '~$&'));
  const OP = { gt: '>', lt: '<', ge: '>=', le: '<=', eq: '=', ne: '<>' };
  switch (p.type) {
    case 'gt': case 'lt': case 'ge': case 'le': return typeof p.a === 'number' ? `AND(ISNUMBER(${cell}),${cell}${OP[p.type]}${q(p.a)})` : `${cell}${OP[p.type]}${q(p.a)}`;
    case 'eq': case 'ne': return `${cell}${OP[p.type]}${q(p.a)}`;
    case 'between': return `AND(ISNUMBER(${cell}),${cell}>=${q(Math.min(p.a, p.b))},${cell}<=${q(Math.max(p.a, p.b))})`;
    case 'contains': return `ISNUMBER(SEARCH(${esc(p.a)},${cell}))`;
    case 'notcontains': return `AND(LEN(${cell})>0,ISERROR(SEARCH(${esc(p.a)},${cell})))`;
    case 'begins': return `LEFT(${cell},LEN(${sq(p.a)}))=${sq(p.a)}`;
    case 'ends': return `RIGHT(${cell},LEN(${sq(p.a)}))=${sq(p.a)}`;
    case 'blank': return `LEN(TRIM(${cell}))=0`;
    case 'notblank': return `LEN(TRIM(${cell}))>0`;
    case 'neg': return `AND(ISNUMBER(${cell}),${cell}<0)`;
    case 'dup': return `AND(${cell}<>"",COUNTIF(${data},${cell})>1)`;
    case 'unique': return `AND(${cell}<>"",COUNTIF(${data},${cell})=1)`;
    case 'above': return `AND(ISNUMBER(${cell}),${cell}>AVERAGE(${data}))`;
    case 'below': return `AND(ISNUMBER(${cell}),${cell}<AVERAGE(${data}))`;
    case 'top': case 'bottom': { const k = p.pct ? `MAX(1,ROUNDDOWN(COUNT(${data})*${numStr(p.a)}/100,0))` : `MIN(${numStr(p.a)},COUNT(${data}))`; return `AND(ISNUMBER(${cell}),${cell}${p.type === 'top' ? '>=LARGE' : '<=SMALL'}(${data},${k}))`; }
    case 'date': {
      const d = `FLOOR(${cell},1)`;
      switch (p.period) {
        case 'today': return `AND(ISNUMBER(${cell}),${d}=TODAY())`;
        case 'yesterday': return `AND(ISNUMBER(${cell}),${d}=TODAY()-1)`;
        case 'tomorrow': return `AND(ISNUMBER(${cell}),${d}=TODAY()+1)`;
        case 'last7Days': return `AND(ISNUMBER(${cell}),TODAY()-${d}<=6,${d}<=TODAY())`;
        case 'thisWeek': return `AND(ISNUMBER(${cell}),TODAY()-${d}<=WEEKDAY(TODAY())-1,${d}-TODAY()<=7-WEEKDAY(TODAY()))`;
        case 'lastWeek': return `AND(ISNUMBER(${cell}),TODAY()-${d}>=WEEKDAY(TODAY()),TODAY()-${d}<WEEKDAY(TODAY())+7)`;
        case 'nextWeek': return `AND(ISNUMBER(${cell}),${d}-TODAY()>7-WEEKDAY(TODAY()),${d}-TODAY()<15-WEEKDAY(TODAY()))`;
        case 'thisMonth': return `AND(ISNUMBER(${cell}),MONTH(${cell})=MONTH(TODAY()),YEAR(${cell})=YEAR(TODAY()))`;
        case 'lastMonth': return `AND(ISNUMBER(${cell}),MONTH(${cell})=MONTH(EDATE(TODAY(),-1)),YEAR(${cell})=YEAR(EDATE(TODAY(),-1)))`;
        case 'nextMonth': return `AND(ISNUMBER(${cell}),MONTH(${cell})=MONTH(EDATE(TODAY(),1)),YEAR(${cell})=YEAR(EDATE(TODAY(),1)))`;
      }
    }
  }
  return null;
}
const rngTxt = g => X.addr(g.r1, g.c1) + (g.r1 === g.r2 && g.c1 === g.c2 ? '' : ':' + X.addr(g.r2, g.c2));
const ruleCells = g => { const out = []; for (let r = g.r1; r <= g.r2 && out.length < 20000; r++) for (let c = g.c1; c <= g.c2; c++) out.push([r, c]); return out; };
function ruleDesc(ru) {
  if (ru.src) return ru.src;
  const t = RTYPE_TR[ru.type] || ru.type;
  if (ru.type === 'formula') return '=' + X.toDisplay(ru.formula);
  if (ru.type === 'date') return 'tarih: ' + (PERIOD_TR[ru.period] || ru.period);
  if (ru.type === 'top' || ru.type === 'bottom') return t + ' ' + (ru.pct ? '%' : '') + (ru.a || 10);
  if (ru.type === 'icons') return t + (ru.set ? ' (' + ru.set + ')' : '');
  if (ru.type === 'between') return ru.a + ' – ' + ru.b + ' ' + t;
  return ru.a != null ? t + ' ' + ru.a : t;
}
// kuralı sayfaya ekler (aynı alan + aynı koşul varsa görünümü günceller); kaç hücrenin şu an uyduğunu döndürür
function addRule(wb, si, ru) {
  const sh = wb.sheets[si]; wb.snapSheet(si);
  const sig = x => JSON.stringify([x.type, x.range, x.a, x.b, x.pct, x.period, x.set, x.formula, x.rev]);
  const i = sh.cf.findIndex(x => sig(x) === sig(ru));
  if (i >= 0) sh.cf[i] = ru; else sh.cf.push(ru);
  sh._cfCache = null;
  // sürüm burada artırılmaz: taşan dizi sonuçları (canlı liste) sürüm değişince yeniden hesaplanana dek görünmez; komutun sonundaki recalc yeter
  let n = 0; const g = ru.range, d = wb.dims(si), r2 = Math.min(g.r2, d.rows - 1);
  for (let r = g.r1; r <= r2; r++) for (let c = g.c1; c <= g.c2; c++) if (wb.cfEval(si, ru, wb.value(si, r, c), r, c)) n++;
  sh._cfCache = null;
  return { n, updated: i >= 0 };
}
// koşul ifadesinin JS sonucu ile kuralın sonucu her satırda aynı mı? (değilse ilk farklı satır)
function ruleMismatch(wb, si, ru, rows, colAt, f) {
  for (const r of rows) { let js; try { js = truthy(f({ r, depth: 0 })); } catch (e) { if (e instanceof RtErr) js = false; else throw e; } const c = colAt; const got = !!wb.cfEval(si, ru, wb.value(si, r, c), r, c); if (got !== js) return r; }
  return -1;
}
// kural planı: alanlar + yüklem → sheet.cf öğeleri (doğrulanmış)
function makeRules(ctx, si, T, plan) {
  const wb = ctx.wb, out = [];
  const style = plan.style, live = true;
  for (const ap of plan.applies) {
    const g = ap.range;
    let ru = null;
    if (plan.pred.type) {
      const p = plan.pred, pc = plan.predCol, data = plan.predData;
      const same = pc != null && g.c1 === g.c2 && g.c1 === pc && data && g.r1 === data.r1 && g.r2 === data.r2;
      if (same || plan.predOnRange) ru = Object.assign({ type: p.type, range: Object.assign({}, g) }, p.a != null ? { a: p.a } : {}, p.b != null ? { b: p.b } : {}, p.pct ? { pct: true } : {}, p.period ? { period: p.period } : {}, p.set ? { set: p.set } : {});
      else {
        if (p.type === 'scale' || p.type === 'bar' || p.type === 'icons') fail('`' + p.type + '` yalnız sütunun kendi hücrelerine uygulanır');
        const L = X.colName(pc), f = predFormula(p, '$' + L + (g.r1 + 1), '$' + L + '$' + (data.r1 + 1) + ':$' + L + '$' + (data.r2 + 1));
        if (!f) fail('Bu kural türü başka hücrelere uygulanamaz: ' + p.type);
        ru = { type: 'formula', range: Object.assign({}, g), formula: f };
      }
      if (p.type === 'scale') {
        const cs = p.cols && p.cols.length ? (p.cols.length === 1 ? ['#ffffff', null, p.cols[0]] : p.cols.length === 2 ? [p.cols[0], null, p.cols[1]] : p.cols.slice()) : ['#f8696b', '#ffeb84', '#63be7b'];
        if (p.rev) cs.reverse();
        ru.c1 = cs[0]; ru.c2 = cs[1]; ru.c3 = cs[2]; delete ru.rev; delete ru.cols;
      }
      if (p.type === 'bar') {
        // `bar color blue`: soluk dolgu rengi yerine aynı adın çubuk rengi (çubuk görünür olsun)
        const strong = bg => { const k = Object.keys(COLORS).find(n => COLORS[n] === bg); return (k && (BAR_COLORS[k] || GCOLORS[k])) || bg; };
        ru.color = p.color || (style && style.bg ? strong(style.bg) : '#4f8ef7');
        if (p.solid) ru.solid = true; else delete ru.solid;
      }
    } else {
      // ifade: basit karşılaştırma (Sütun op sabit) ve alan o sütunsa yerel kural (gt / eq …), değilse formül; ikisi de JS sonucuyla doğrulanır
      const ast = plan.pred.ast, env = makeEnv(wb, si, ctx.D, T); env.alias = plan.alias || null;
      const ce = compileRowExpr(env, ast, '`' + plan.word + '`');
      const rows = []; for (let r = g.r1; r <= g.r2 && rows.length < 20000; r++) rows.push(r);
      const typed = simpleTyped(wb, T, ast, g);
      let tried = null;
      if (typed) { tried = Object.assign({ range: Object.assign({}, g) }, typed); if (ruleMismatch(wb, si, Object.assign({ style: { bg: '#000' } }, tried), rows, g.c1, ce.f) >= 0) tried = null; }
      if (!tried) {
        let t = null; try { t = trExpr(env, ast, { vars: new Map(), stack: new Set(), row: true }); } catch (e) { if (!(e instanceof Untr)) throw e; }
        if (!t) fail(`\`${plan.expr}\` Excel formülüne çevrilemedi; canlı kural olamaz (bir kez boyamak için: color … if ${plan.expr})`);
        const f = renderCF(t, g.r1, '', null);
        tried = { type: 'formula', range: Object.assign({}, g), formula: f };
        const bad = ruleMismatch(wb, si, Object.assign({ style: { bg: '#000' } }, tried), rows, g.c1, ce.f);
        if (bad >= 0) fail(`\`${plan.expr}\`: canlı kural ${bad + 1}. satırda komutla farklı sonuç veriyor (=${X.toDisplay(f)}); kural eklenmedi. Bir kez boyamak için live yazmayın`);
      }
      ru = tried;
    }
    if (style && plan.pred.type !== 'scale' && plan.pred.type !== 'icons') ru.style = Object.assign({}, style); else ru.style = {};
    ru.live = live; if (plan.src) ru.src = plan.src;
    out.push(ru);
  }
  return out;
}
// `Fiyat > 3000` · `Durum == "Aktif"` · `3000 < Fiyat` (alan o sütun) → { type, a } (yerel kural); değilse null
function simpleTyped(wb, T, ast, g) {
  if (!ast || ast.k !== 'cmp' || ast.ops.length !== 1) return null;
  let op = ast.ops[0], A = ast.items[0], B = ast.items[1];
  const colOfN = n => n && n.k === 'name' ? (n.range ? (n.range.c1 === n.range.c2 ? n.range.c1 : -1) : resolveIn(wb, T, n.v)) : -1;
  const litN = n => n.k === 'num' ? n.v : n.k === 'neg' && n.a.k === 'num' ? -n.a.v : n.k === 'str' ? (dateLike(n.v) && !dateLike(n.v).time ? dateLike(n.v).v : X.parseNumLoose(n.v) != null ? null : n.v) : null;
  const FL = { '>': '<', '<': '>', '>=': '<=', '<=': '>=', '==': '==', '!=': '!=' };
  let c = colOfN(A), v;
  if (c >= 0) v = litN(B); else { c = colOfN(B); v = litN(A); op = FL[op]; }
  if (c < 0 || v == null || c !== g.c1 || g.c1 !== g.c2) return null;
  const TY = { '>': 'gt', '<': 'lt', '>=': 'ge', '<=': 'le', '==': 'eq', '!=': 'ne' };
  if (!TY[op] || (typeof v === 'string' && op !== '==' && op !== '!=')) return null;
  return { type: TY[op], a: v };
}
function ruleSheet(ctx, name, word) { return name != null ? findSheet(ctx.wb, name, '`' + word + '`') : ctx.si; }
// kuraldaki sütun adları (görünme sırasıyla; `as` eşlemesi için)
function ruleCols(R) {
  if (R.pred.type) return (R.targets || (R.target ? [R.target] : [])).filter(t => !cellRefOf(t.v)).map(t => t.v);
  const out = []; const walk = n => { if (!n || typeof n !== 'object') return; if (n.k === 'name' && !n.range && !absAddr(n.v) && !out.some(x => norm(x) === norm(n.v))) out.push(n.v); for (const k of ['a', 'b', 'c', 'obj']) if (n[k]) walk(n[k]); for (const k of ['items', 'args']) if (Array.isArray(n[k])) n[k].forEach(walk); };
  walk(R.pred.ast); return out;
}
// `as Tutar` · `in Sayfa3!D2:D50`: kuralı hedef sayfanın sütun / satırlarına uyarlar (sütun adları eşlenir, alan / satırlar daralır)
function adaptRule(R) {
  if (R.targets && (R.as || R.inRange)) fail('Birden çok hedefle `as` / `in Sayfa!aralık` yazılmaz; hedefleri tek tek yazın ya da yalnız sayfa adı verin (in Sayfa2)');
  let as = R.as ? R.as.slice() : null, rows = R.rows, apply = R.apply;
  if (R.inRange) {
    const g = cellRefOf(R.inRange); if (!g) fail(`\`in …!${R.inRange}\`: hücre aralığı anlaşılmadı (ör. in Sayfa3!D2:D50 · in Sayfa3!D)`);
    const cols = ruleCols(R);
    if (g.c1 === g.c2 && cols.length === 1 && !as && !R.apply && !R.row) as = [X.colName(g.c1)];
    else if (!R.apply && !R.row) apply = [{ v: g.r1 == null ? X.colName(g.c1) + (g.c2 !== g.c1 ? ':' + X.colName(g.c2) : '') : R.inRange }];
    if (g.r1 != null && !rows) rows = { a: g.r1 + 1, b: g.r2 + 1 };
  }
  const R2 = Object.assign({}, R, { apply, rows });
  if (as) {
    const cols = ruleCols(R);
    if (!cols.length) fail('`as`: kuralda sütun adı yok');
    if (as.length > cols.length) fail(`\`as\`: ${as.length} ad yazılmış, kuralda ${cols.length} sütun var (${cols.join(', ')})`);
    const map = new Map(cols.slice(0, as.length).map((c, i) => [norm(c), as[i]]));
    if (R.pred.type) R2.target = Object.assign({}, R.target, { v: map.get(norm(R.target.v)) || R.target.v });
    else {
      const ren = n => { if (Array.isArray(n)) return n.map(ren); if (!n || typeof n !== 'object') return n; const o = {}; for (const k of Object.keys(n)) o[k] = ren(n[k]); if (o.k === 'name' && !o.range && map.has(norm(o.v))) o.v = map.get(norm(o.v)); return o; };
      let ex = R.pred.expr; for (const [k, v] of map) { const orig = cols.find(c => norm(c) === k); ex = ex.replace(new RegExp('(^|[^\\p{L}\\p{N}_])' + orig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}_])', 'gu'), (m, a) => a + (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(v) ? v : '`' + v + '`')); }
      R2.pred = Object.assign({}, R.pred, { ast: ren(R.pred.ast), expr: ex });
    }
    R2.asNote = [...map].map(([k, v]) => `${cols.find(c => norm(c) === k)} → ${v}`).join(', ');
  }
  return R2;
}
// `rule … in Sayfa2, Sayfa3`: her sayfaya ayrı kural (sütun adı o sayfada aranır; yoksa açık hata ya da `as`)
async function doRuleMulti(ctx, R) {
  const names = R.sheets && R.sheets.length ? [...new Set(R.sheets.map(String))] : [R.sheet];
  for (const nm of names) {
    // birden çok sayfada `as`: sütun o sayfada yoksa kullanılacak ad (olan sayfada özgün adıyla)
    let R1 = Object.assign({}, R, { sheet: nm });
    if (names.length > 1 && R.as && nm != null) { const S = ctx.wb.sheetIndex(String(nm).trim()); if (S >= 0) { const T = table(ctx.wb, S), cols = ruleCols(R); if (cols.length && cols.every(c => resolveIn(ctx.wb, T, c) >= 0)) R1.as = null; } }
    try { await doRule(ctx, R1); }
    catch (e) {
      if (!(e && e.cmd)) throw e;
      if (names.length > 1 && nm != null && !e.located2) { e.message = `«${nm}»: ` + e.message; e.located2 = true; }
      if (/bulunamadı/.test(e.message) && !R.as && nm != null && !e.asHint) { e.message += ` — bu sayfada sütunun adı başkaysa: … in ${nm} as <sütun> (ya da in ${nm}!D2:D50)`; e.asHint = true; }
      throw e;
    }
  }
}
// canlı listenin alanı tablo gibi (başlık = listenin başlık satırı): `rule Tutar > 5000 color red in Sayfa2` liste sayfanın ilk tablosu değilse de bulunur
function liveTable(wb, si, L) {
  const T = { si, hr: L.hdr != null ? L.hdr : -1, c0: L.c, c1: L.c + L.w - 1, cols: [], start: L.r, last: -1, dataLast: -1, rows: [], rowSet: new Set(), summary: new Map(), byKey: new Map(), types: new Map() };
  for (let c = T.c0; c <= T.c1; c++) { const h = T.hr >= 0 ? wb.value(si, T.hr, c) : null; const header = h == null || X.isErr(h) ? '' : String(h).trim(); T.cols.push({ index: c, letter: X.colName(c), header }); if (header && !T.byKey.has(norm(header))) T.byKey.set(norm(header), c); }
  for (let r = L.r; r < L.r + Math.max(1, L.cap); r++) { let any = false; for (let c = T.c0; c <= T.c1; c++) { const v = wb.value(si, r, c); if (v != null && v !== '') { any = true; break; } } if (!any && r > L.r) break; T.rows.push(r); T.rowSet.add(r); }
  T.last = T.dataLast = T.rows[T.rows.length - 1];
  return T;
}
async function doRule(ctx, R) {
  const wb = ctx.wb, res = ctx.res;
  R = adaptRule(R);
  const si = ruleSheet(ctx, R.sheet, R.word), sname = wb.sheets[si].name;
  let T = table(wb, si);
  { const want = ruleCols(R).filter(n => !ALIASW.includes(norm(n))); if (want.length && want.some(n => resolveIn(wb, T, n) < 0)) { const L = (wb.sheets[si].lives || []).find(x => x.hdr != null && want.every(n => liveTable(wb, si, x).byKey.has(norm(n)))); if (L) T = liveTable(wb, si, L); } }
  if (!T.cols.length) fail(`«${sname}» sayfası boş`);
  const dataOf = c => { if (!T.rows.length) fail(`\`${R.word}\`: «${sname}» tablosunda veri satırı yok`); return { r1: T.rows[0], r2: T.rows[T.rows.length - 1], c1: c, c2: c }; };
  const refOrCol = (v, where) => {
    const g = cellRefOf(v);
    if (g && !(g.r1 != null && g.r1 === g.r2 && g.c1 === g.c2 && T.byKey.has(norm(v)))) { if (g.r1 == null) { const d = dataOf(g.c1); return { r1: d.r1, r2: d.r2, c1: g.c1, c2: g.c2 }; } return g; }
    if (badAddr(v)) fail(`\`${v}\`: geçersiz hücre adresi`);
    return dataOf(mustCol(wb, T, v, where));
  };
  const plan = { word: R.word, style: R.style, pred: R.pred, src: R.src, applies: [], predCol: null, predData: null, predOnRange: false, expr: R.pred.expr };
  if (R.pred.type) {
    if (R.targets) {
      // hücre / aralık parçaları tek küme: bitişikler birleşir (G13, H13, I13 → G13:I13), ayrı kalanlar aynı ölçeği paylaşır (grp); sütunlar ayrı ayrı
      if (R.row || R.apply) fail(`\`${R.word}\`: birden çok hedefle row / hedef sütun yazılmaz`);
      const cellsG = [], colsG = [];
      for (const t of R.targets) { const cr = cellRefOf(t.v), isCell = cr && cr.r1 != null && !(cr.r1 === cr.r2 && cr.c1 === cr.c2 && T.byKey.has(norm(t.v))); (isCell ? cellsG : colsG).push(Object.assign({}, refOrCol(t.v, '`' + R.word + '`'))); }
      const eqR = (a, b) => a.r1 === b.r1 && a.r2 === b.r2 && a.c1 === b.c1 && a.c2 === b.c2, inR = (a, b) => a.r1 >= b.r1 && a.r2 <= b.r2 && a.c1 >= b.c1 && a.c2 <= b.c2;
      const merge = list => {
        const L = list.filter((g, i) => !list.some((h, k) => k !== i && inR(g, h) && (!eqR(g, h) || k < i)));
        for (let again = true; again;) {
          again = false;
          for (let a = 0; a < L.length && !again; a++) for (let b = a + 1; b < L.length && !again; b++) {
            const x = L[a], y = L[b];
            const side = x.r1 === y.r1 && x.r2 === y.r2 && (y.c1 === x.c2 + 1 || x.c1 === y.c2 + 1), under = x.c1 === y.c1 && x.c2 === y.c2 && (y.r1 === x.r2 + 1 || x.r1 === y.r2 + 1);
            if (side || under) { L[a] = { r1: Math.min(x.r1, y.r1), r2: Math.max(x.r2, y.r2), c1: Math.min(x.c1, y.c1), c2: Math.max(x.c2, y.c2) }; L.splice(b, 1); again = true; }
          }
        }
        return L;
      };
      const cg = merge(cellsG); let grp = null;
      if (cg.length > 1) { grp = 1; for (const s of wb.sheets) for (const x of s.cf || []) if (x.grp >= grp) grp = x.grp + 1; }
      for (const g of cg) plan.applies.push(grp ? { range: g, grp } : { range: g });
      for (const g of colsG.filter((g, i) => !colsG.some((h, k) => k < i && eqR(g, h)))) plan.applies.push({ range: g });
      plan.predOnRange = true;
    } else {
    const g = refOrCol(R.target.v, '`' + R.word + '`');
    if (R.pred.type === 'scale' || R.pred.type === 'bar' || R.pred.type === 'icons' || !(R.row || R.apply)) { plan.applies.push({ range: g }); plan.predOnRange = true; }
    else { if (g.c1 !== g.c2) fail(`\`${R.target.v}\`: koşul tek sütunda olmalı (row / hedef sütunla)`); plan.predCol = g.c1; plan.predData = g; }
    }
  } else {
    // ifade: alan = yazılan hedefler · row → tablonun bütün satırı · yoksa koşuldaki ilk sütun (yalnız bir sütun / aralık geçiyorsa) ya da bütün satır
    const inf = exprInfo(wb, T, R.pred.ast);
    if (inf.cols.some(n => ALIASW.includes(norm(n)) && !T.byKey.has(norm(n)))) fail('`value` kuralda kullanılmaz; sütun adını yazın (ör. rule Fiyat > 3000 color red)');
    const named = [...new Set(inf.cols.map(n => resolveIn(wb, T, n)).filter(c => c >= 0))];
    if (!R.row && !R.apply && inf.ranges.length === 1 && !named.length) plan.applies.push({ range: Object.assign({}, inf.ranges[0]) });
    else if (!R.row && !R.apply && !inf.ranges.length && inf.abs.length && !named.length) fail(`\`${R.pred.expr}\`: koşul yalnız sabit hücreye bakıyor; hangi hücreler boyansın? (ör. rule ${R.pred.expr} color red F2:F15)`);
    else if (!R.row && !R.apply && named.length === 1 && !inf.ranges.length) plan.applies.push({ range: dataOf(named[0]) });
    else if (!R.apply) { if (inf.ranges.length) fail(`\`${R.pred.expr}\`: aralıklı koşulda bütün satır boyanmaz; hücreleri color'dan sonra yazın (ör. … color red F2:F15)`); const d = dataOf(T.c0); plan.applies.push({ range: { r1: d.r1, r2: d.r2, c1: T.c0, c2: T.c1 } }); }
    if (R.row && inf.ranges.length) fail('`row`: aralıklı koşul (F2:F9 > 3) bütün satıra uygulanmaz; sütun adı yazın');
  }
  if (R.apply && !R.targets) for (const it of R.apply) plan.applies.push({ range: refOrCol(it.v, '`' + R.word + '`') });
  else if (R.row && R.pred.type) { const d = dataOf(T.c0); plan.applies.push({ range: { r1: d.r1, r2: d.r2, c1: T.c0, c2: T.c1 } }); }
  // rows 2:50: kuralın alanı (ve top / yinelenen gibi kuralların veri alanı) o satırlar; veri henüz yoksa da kurulur
  if (R.rows) {
    const a = R.rows.a - 1, b = R.rows.b === Infinity ? null : R.rows.b - 1;
    if (a < 0) fail('`rows`: satır numarası 1 ya da büyük olmalı');
    const clip = g => Object.assign({}, g, { r1: a, r2: b == null ? Math.max(g.r2, a) : b });
    plan.applies.forEach(ap => { ap.range = clip(ap.range); }); if (plan.predData) plan.predData = clip(plan.predData);
  }
  // canlı listenin sütununa konan kural, liste büyüyünce de geçerli: alan listenin en çok satırına kadar
  const lives = wb.sheets[si].lives || [];
  const follow = !R.rows ? g => lives.find(L => g.c1 >= L.c && g.c2 <= L.c + L.w - 1 && g.r1 >= L.r && g.r1 <= L.r + 1) || null : () => null;
  for (const ap of plan.applies) { const L = follow(ap.range); if (L) { ap.range.r2 = Math.max(ap.range.r2, L.r + Math.max(1, L.cap) - 1); ap.live = L.id; } }
  if (plan.predData) { const L = follow(plan.predData); if (L) plan.predData.r2 = Math.max(plan.predData.r2, L.r + Math.max(1, L.cap) - 1); }
  for (const ap of plan.applies) if ((ap.range.r2 - ap.range.r1 + 1) * (ap.range.c2 - ap.range.c1 + 1) > 2000000) fail(`\`${rngTxt(ap.range)}\` çok büyük bir alan`);
  const rules = makeRules(ctx, si, T, plan);
  rules.forEach((ru, i) => { const ap = plan.applies[i]; if (ap && ap.live) ru.followLive = ap.live; if (ap && ap.grp) ru.grp = ap.grp; });
  const parts = [], cells = []; let upd = 0;
  for (const ru of rules) { const k = addRule(wb, si, ru); if (k.updated) upd++; parts.push(`${rngTxt(ru.range)}${ru.type === 'formula' ? ' =' + X.toDisplay(ru.formula) : ''} (şu an ${k.n} hücre)`); cells.push(...ruleCells(ru.range)); }
  wb.recalc();
  const look = R.style ? [R.style.bg && 'dolgu ' + (R.bgName || R.style.bg), R.style.fc && 'yazı ' + (R.fcName || R.style.fc), R.style.b && 'kalın'].filter(Boolean).join(' + ') : RTYPE_TR[R.pred.type];
  res.messages.push(`${onSheet(ctx, si)}Canlı kural${upd ? ' (güncellendi)' : ''}: ${R.pred.expr || ((R.targets ? R.targets.map(t => t.v).join(', ') : R.target.v) + ' ' + ruleDesc(Object.assign({}, rules[0], { src: null })))} → ${look}; ${parts.join(' · ')}. Veri değişince renk de değişir (kurallar: rules${si !== wb.active ? ' ' + sname : ''} · silmek: del rule ${wb.sheets[si].cf.indexOf(rules[rules.length - 1]) + 1}${si !== wb.active ? ' in ' + sname : ''}).${R.asNote ? ' Sütun eşlemesi: ' + R.asNote + '.' : ''}${rules.some(ru => ru.followLive) ? ' Canlı listeyle birlikte büyür.' : ''}${rules.some(ru => ru.grp) ? ' Ayrı duran hücreler tek küme sayılır (çubuk / ölçek hepsine göre).' : ''}`);
  res.steps.push({ kind: 'rule', sheet: sname, cells, count: rules.length, rows: [], range: rules.map(r => rngTxt(r.range)).join(', ') });
  ctx.chain = null;
}
// `color red if Fiyat > 3000 live` · `F color yellow if Adet > 20 live` · `Fiyat color green top 3 Fiyat live` → canlı kural
async function doLiveColor(ctx, st, rec, T) {
  const wb = ctx.wb, si = ctx.si;
  const no = [st.rows && 'rows', (st.choose || st.pick || st.pickAsk) && 'choose', st.unique && 'unique', st.sort && 'sort', st.random && 'random', (!st.all && ctx.chain) && 'zincir (önceki adımın satırları)'].filter(Boolean);
  if (no.length) fail(`\`live\`: ${no.join(' / ')} canlı kurala çevrilemez (kural veriye göre kendisi seçer); koşul yazın (… if Fiyat > 3000 live) ya da live yazmayın`);
  if (!st.conds.length && !st.top) fail('`live` bir koşul ister (ör. color red if Fiyat > 3000 live · F color green top 3 Fiyat live); koşulsuz renk zaten kalıcıdır');
  if (st.conds.length && st.top) fail('`live`: koşul ile top / bottom birlikte canlı kurala çevrilmez; iki ayrı kural yazın');
  if (!st.color.hex) fail('`live` ile color none olmaz; kuralı silmek için: del rule …');
  if (!T.rows.length) fail(`«${wb.sheets[si].name}» tablosunda veri satırı yok`);
  const src = st.lineText ? st.text || st.lineText : st.text;
  const data = c => ({ r1: T.rows[0], r2: T.rows[T.rows.length - 1], c1: c, c2: c });
  const applies = [];
  if (st.paint) for (const x of st.src) {
    if (x.kind === 'ref' && !(x.ref.r1 != null && x.ref.r1 === x.ref.r2 && x.ref.c1 === x.ref.c2 && T.byKey.has(norm(x.v)))) applies.push({ range: x.ref.r1 == null ? { r1: T.rows[0], r2: T.rows[T.rows.length - 1], c1: x.ref.c1, c2: x.ref.c2 } : Object.assign({}, x.ref) });
    else applies.push({ range: data(mustCol(wb, T, x.v, '`color`')) });
  } else applies.push({ range: { r1: T.rows[0], r2: T.rows[T.rows.length - 1], c1: T.c0, c2: T.c1 } });
  const style = { bg: st.color.hex };
  let plan;
  if (st.top) { const c = mustCol(wb, T, st.top.col, '`' + st.top.dir + '`'); plan = { word: 'live', style, pred: { type: st.top.dir, a: st.top.n }, predCol: c, predData: data(c), applies, src: (src || '').trim() }; }
  else {
    const expr = st.conds.map(c => c.src).join(' and ');
    const ast = st.conds.length === 1 ? st.conds[0].ast : st.conds.map(c => c.ast).reduce((a, b) => ({ k: 'and', a, b }));
    const al = valueAlias(wb, T, st, st.src.filter(x => x.kind === 'col'));
    plan = { word: 'live', style, pred: { expr, ast }, applies, src: (src || '').trim(), expr, alias: al.map };
  }
  const rules = makeRules(ctx, si, T, plan);
  const parts = [], cells = [];
  for (const ru of rules) { const k = addRule(wb, si, ru); parts.push(`${rngTxt(ru.range)} (şu an ${k.n} hücre)`); cells.push(...ruleCells(ru.range)); }
  wb.recalc();
  ctx.res.messages.push(`${onSheet(ctx, si)}Canlı kural: ${plan.expr || (st.top.dir + ' ' + st.top.n + ' ' + st.top.col)} → ${st.color.value}; ${parts.join(' · ')}. Veri değişince renk de değişir (kurallar: rules).`);
  rec.kind = 'rule'; rec.cells = cells; rec.count = rules.length; rec.rows = [];
  ctx.chain = null; ctx.res.steps.push(rec);
}
function doRules(ctx, R) {
  const wb = ctx.wb;
  if (R.all) {
    const look2 = ru => ru.type === 'scale' ? 'renk skalası' : ru.type === 'bar' ? 'veri çubuğu' : ru.type === 'icons' ? 'simge: ' + (ru.set || '3Arrows') : [ru.style && ru.style.bg && 'dolgu ' + ru.style.bg, ru.style && ru.style.fc && 'yazı ' + ru.style.fc, ru.style && ru.style.b && 'kalın'].filter(Boolean).join(', ') || '—';
    const rows = []; wb.sheets.forEach(s => s.cf.forEach((ru, i) => rows.push([s.name, String(i + 1), RTYPE_TR[ru.type] || ru.type, rngTxt(ru.range), ruleDesc(ru) + (ru.liveOf ? ' (canlı liste rengi)' : ''), look2(ru)])));
    ctx.res.list = { title: `Bütün sayfalar — ${rows.length} kural`, sheet: '', headers: ['Sayfa', '#', 'Tür', 'Alan', 'Koşul', 'Görünüm'], columns: ['', '', '', '', '', ''], rows, rowNumbers: rows.map((_, i) => i + 1) };
    ctx.res.messages.push(rows.length ? `${wb.sheets.filter(s => s.cf.length).length} sayfada ${rows.length} kural var; silmek için: del rule <numara> in <Sayfa>.` : 'Hiçbir sayfada kural yok.');
    ctx.res.steps.push({ kind: 'rules', sheet: '', count: rows.length, rows: [] });
    return;
  }
  const si = ruleSheet(ctx, R.sheet, R.word), sh = wb.sheets[si];
  const look = ru => ru.type === 'scale' ? 'renk skalası' : ru.type === 'bar' ? 'veri çubuğu' : ru.type === 'icons' ? 'simge: ' + (ru.set || '3Arrows') : [ru.style && ru.style.bg && 'dolgu ' + ru.style.bg, ru.style && ru.style.fc && 'yazı ' + ru.style.fc, ru.style && ru.style.b && 'kalın'].filter(Boolean).join(', ') || '—';
  ctx.res.list = { title: `«${sh.name}» — ${sh.cf.length} kural`, sheet: sh.name, headers: ['#', 'Tür', 'Alan', 'Koşul', 'Görünüm'], columns: ['', '', '', '', ''],
    rows: sh.cf.map((ru, i) => [String(i + 1), RTYPE_TR[ru.type] || ru.type, rngTxt(ru.range), ruleDesc(ru), look(ru)]), rowNumbers: sh.cf.map((_, i) => i + 1) };
  ctx.res.messages.push(sh.cf.length ? `«${sh.name}» sayfasında ${sh.cf.length} kural var; silmek için: del rule <numara>${si !== wb.active ? ' in ' + sh.name : ''}.` : `«${sh.name}» sayfasında kural yok (eklemek için: rule Fiyat > 3000 color red).`);
  ctx.res.steps.push({ kind: 'rules', sheet: sh.name, count: sh.cf.length, rows: [] });
}
function doDelRule(ctx, R) {
  const wb = ctx.wb, si = ruleSheet(ctx, R.sheet, R.word), sh = wb.sheets[si], T = table(wb, si);
  if (!sh.cf.length) fail(`«${sh.name}» sayfasında silinecek kural yok`);
  const kill = new Set();
  if (R.all) sh.cf.forEach((_, i) => kill.add(i));
  for (const n of R.nums) { if (n > sh.cf.length) fail(`\`${R.word} ${n}\`: ${n}. kural yok (bu sayfada ${sh.cf.length} kural var; numaralar için: rules)`); kill.add(n - 1); }
  for (const v of R.targets) {
    let g = cellRefOf(v);
    if (!g || (g.r1 != null && g.r1 === g.r2 && g.c1 === g.c2 && T.byKey.has(norm(v)))) { const c = mustCol(wb, T, v, '`' + R.word + '`'); g = { r1: null, c1: c, c2: c }; }
    const hit = (ru) => { const x = ru.range; const colsOk = x.c1 <= g.c2 && x.c2 >= g.c1; return g.r1 == null ? colsOk && x.c1 >= g.c1 && x.c2 <= g.c2 : colsOk && x.r1 <= g.r2 && x.r2 >= g.r1; };
    const found = sh.cf.map((ru, i) => hit(ru) ? i : -1).filter(i => i >= 0);
    if (!found.length) fail(`\`${R.word} ${v}\`: ${v} için kural yok (bu sayfadaki kurallar: rules)`);
    found.forEach(i => kill.add(i));
  }
  wb.snapSheet(si);
  const gone = sh.cf.filter((_, i) => kill.has(i));
  sh.cf = sh.cf.filter((_, i) => !kill.has(i)); sh._cfCache = null; wb.ver = (wb.ver || 0) + 1;
  ctx.res.messages.push(`${gone.length} kural silindi (${gone.map(ru => rngTxt(ru.range) + ' ' + ruleDesc(ru)).slice(0, 4).join(' · ')}${gone.length > 4 ? ' …' : ''}); boyalar kalktı, hücreler yerinde.`);
  ctx.res.steps.push({ kind: 'delrule', sheet: sh.name, count: gone.length, rows: [], cells: gone.flatMap(ru => ruleCells(ru.range)).slice(0, 20000) });
}
// `copy rule 2 to Sayfa3!D2:D50` · `copy rules from Sayfa2 to Sayfa3 as Tutar`: komut metni olan kural hedef sayfada yeniden kurulur
// (sütun adları orada aranır; aralık yazılırsa kuralın sütunu o aralığın sütunu olur); metni olmayan kural (pencereden / Excel'den) aynen kopyalanır
async function doCopyRule(ctx, R) {
  const wb = ctx.wb, S = ruleSheet(ctx, R.sheet, R.word), sh = wb.sheets[S];
  if (!sh.cf.length) fail(`«${sh.name}» sayfasında kopyalanacak kural yok`);
  const ti = findSheet(wb, R.to, '`' + R.word + '`');
  const picks = R.all ? sh.cf.map((_, i) => i) : R.nums.map(n => { if (n > sh.cf.length) fail(`\`${R.word} ${n}\`: ${n}. kural yok («${sh.name}» sayfasında ${sh.cf.length} kural var; numaralar için: rules${S !== wb.active ? ' ' + sh.name : ''})`); return n - 1; });
  const src = picks.map(i => sh.cf[i]);
  if (ti === S && !R.toRange) fail(`\`${R.word}\`: kural zaten «${sh.name}» sayfasında; başka sayfa ya da alan yazın (to Sayfa3 · to ${sh.name}!D2:D50)`);
  let n = 0; const notes = [];
  for (const ru of src) {
    if (ru.liveOf) { notes.push(`${rngTxt(ru.range)}: canlı listenin rengi (canlı listeyle gelir), kopyalanmadı`); continue; }
    const P = ru.src ? parseRule(ru.src) : null;
    if (P && !P.errs.length && P.R.kind === 'rule') {
      const R2 = Object.assign({}, P.R, { sheet: wb.sheets[ti].name, sheets: null, inRange: R.toRange || null, rows: R.toRange ? null : P.R.rows, as: R.as || null });
      try { await doRule(ctx, R2); } catch (e) { if (e && e.cmd && /bulunamadı/.test(e.message) && !R.as && !e.asHint) { e.message = `«${ru.src}» → «${wb.sheets[ti].name}»: ` + e.message + ` — hedefte sütunun adı başkaysa: ${R.word} … to ${wb.sheets[ti].name} as <sütun> (ya da to ${wb.sheets[ti].name}!D2:D50)`; e.asHint = true; } throw e; }
      n++; continue;
    }
    if (R.as) fail(`\`as\`: ${rngTxt(ru.range)} kuralının komut metni yok (pencereden / Excel'den gelmiş); sütun eşlenemez, alan yazın: ${R.word} … to ${wb.sheets[ti].name}!D2:D50`);
    const c = JSON.parse(JSON.stringify(ru)); delete c.followLive; delete c.liveOf;
    if (R.toRange) {
      let g = cellRefOf(R.toRange); if (!g) fail(`\`to …!${R.toRange}\`: hücre aralığı anlaşılmadı`);
      if (g.r1 == null) { const Tt = table(wb, ti); if (!Tt.rows.length) fail(`«${wb.sheets[ti].name}» tablosunda veri satırı yok; satırlı aralık yazın (ör. to ${wb.sheets[ti].name}!D2:D50)`); g = { r1: Tt.rows[0], r2: Tt.rows[Tt.rows.length - 1], c1: g.c1, c2: g.c2 }; }
      c.range = g;
    }
    const k = addRule(wb, ti, c); n++;
    ctx.res.messages.push(`«${wb.sheets[ti].name}» ${rngTxt(c.range)}: ${ruleDesc(c)} kuralı kopyalandı (şu an ${k.n} hücre)${c.type === 'formula' ? '; formül yeni alanın ilk hücresine göre aynen kaydı' : ''}.`);
  }
  wb.recalc();
  if (notes.length) ctx.res.messages.push(notes.join('; ') + '.');
  if (!n && !notes.length) fail(`\`${R.word}\`: kopyalanacak kural yok`);
  ctx.chain = null;
}
// ================= Canlı liste: `list … to Sayfa2!A1 live` (sayfalar arası canlı yansıtma) =================
// Hedefe TEK dinamik dizi formülü yazılır (FILTER · SORTBY · UNIQUE · TAKE · DROP · CHOOSECOLS · CHOOSEROWS · HSTACK): Excello'da ve
// Excel 365'te kaynak değişince sonuç kendiliğinden güncellenir; satır sayısı artınca / azalınca sonuç taşar / daralır (altı doluysa #TAŞMA!).
// Kayıt (sheet.lives): { id, cmd, src (kaynak sayfa adı), r, c (formül hücresi), w, cap (en çok satır), f, sig, hdr }. Kaynak tablonun
// boyu değişince (satır / sütun eklenip silinince) formül komuttan yeniden kurulur (model.recalc → XCMD.liveSync).
// Yazmadan önce aynı komut canlı olmadan kitabın kopyasında çalıştırılır; formülün sonucu her hücrede onunla aynı değilse komut reddedilir.
const LIVES_W = new Set(['lives', 'canlilar']);
function renderArr(t, pre, r1, r2) { let s = ''; for (const x of t.p) { if (typeof x === 'string') { s += x; continue; } const L = X.colName(x.c); s += x.abs ? absTok(x, pre) : pre + '$' + L + '$' + (r1 + 1) + ':$' + L + '$' + (r2 + 1); } return s; }
function trArr(env, ast) { TR_ARR = true; try { return trExpr(env, ast, { vars: new Map(), stack: new Set(), row: true }); } catch (e) { if (e instanceof Untr) return null; throw e; } finally { TR_ARR = false; } }
function trFnArr(env, comp, argAsts) { TR_ARR = true; try { return translateFn(env, comp, argAsts); } finally { TR_ARR = false; } }
// komut adımı → { f (saklanan biçim, başında = yok), W, cap, outs:[{header, nf, refOut}], u1, u2 }
function liveFormula(wb, si, st, D) {
  const T = table(wb, si), sname = wb.sheets[si].name, pre = quoteSheet(sname) + '!';
  const ctx0 = { wb, si, D, res: { messages: [] }, opts: {} };
  const infos = st.src.map(x => x.kind === 'expr' && x.ast ? exprInfo(wb, T, x.ast) : null);
  const refSrc = st.src.length > 0 && st.src.some((x, k) => x.kind === 'ref' || (infos[k] && infos[k].ranges.length));
  const absOnly = st.src.length > 0 && st.src.every((x, k) => infos[k] && infos[k].abs.length && !infos[k].cols.length && !infos[k].ranges.length);
  let u1, u2, keep;
  if (refSrc || absOnly) {
    if (st.rows) fail('`live`: rows hücre aralığıyla birlikte olmaz; aralığı daraltın (ör. get F2:F9 … live)');
    if (absOnly) { if (st.conds.length || st.unique || st.sort || st.top || st.pick) fail('`live`: tek hücreden hesaplanan tek değerde satır seçilmez'); u1 = u2 = 0; keep = null; }
    else {
      const spans = [];
      for (let k = 0; k < st.src.length; k++) { const x = st.src[k]; if (x.kind === 'ref') spans.push({ r1: x.ref.r1, r2: x.ref.r2, v: x.v }); else if (x.kind === 'col') fail(`Kaynakta hücre aralığı ile sütun adı (\`${x.v}\`) karışmış; ya hepsi aralık ya hepsi sütun olmalı`); else for (const g of infos[k].ranges) spans.push({ r1: g.r1, r2: g.r2, v: X.addr(g.r1, g.c1) + ':' + X.addr(g.r2, g.c2) }); }
      const a = spans[0], b = spans.find(s => s.r1 !== a.r1 || s.r2 !== a.r2);
      if (b) fail(`\`${a.v}\` ile \`${b.v}\` aynı satırları kapsamalı (yan yana gönderilen aralıklar eşit boyda olur)`);
      if (a.r2 - a.r1 + 1 > 100000) fail(`\`${a.v}\`: canlı liste için çok büyük aralık`);
      u1 = a.r1; u2 = a.r2; keep = null;
    }
  } else {
    if (!T.cols.length) fail(`«${sname}» sayfası boş`);
    if (T.rows.length) { u1 = T.rows[0]; u2 = T.rows[T.rows.length - 1]; } else { u1 = u2 = T.hr >= 0 ? T.hr + 1 : T.start; }
    keep = T.rowSet;
  }
  const n = u2 - u1 + 1;
  if (n > 100000) fail(`«${sname}»: canlı liste en çok 100 000 satırlık kaynakla olur (${n} satır)`);
  const R = c => { const L = X.colName(c); return pre + '$' + L + '$' + (u1 + 1) + ':$' + L + '$' + (u2 + 1); };
  const colArr = c => `IF(${R(c)}="","",${R(c)})`;
  const sp = splitNameSource(wb, T, st);
  const srcItems = sp ? sp.src : st.src.slice(), names = sp ? sp.names.map(g => g.v) : st.names ? st.names.map(g => g.v) : null;
  const env = makeEnv(wb, si, D, T); env.alias = valueAlias(wb, T, st, srcItems).map;
  const nfOf = c => { const r = T.rows.length ? T.rows[0] : u1; const cell = wb.cell(si, r, c); return cell && cell.s && cell.s.nf || null; };
  const outs = [];
  const untr = what => fail(`\`live\`: \`${what}\` Excel formülüne çevrilemiyor; canlı listede yalnız formüle çevrilebilen hesap olur (bir kez yazmak için live yazmayın)`);
  if (!srcItems.length && !st.fns.length) for (const c of pickCols(wb, T, st, null)) outs.push({ kind: 'col', c, a: colArr(c), header: colLabel(T, c), nf: nfOf(c) });
  const bases = [];
  for (const x of srcItems) {
    if (x.kind === 'col') { const c = mustCol(wb, T, x.v, '`list`'); bases.push({ kind: 'col', c, a: colArr(c), header: colLabel(T, c), nf: nfOf(c), ast: { k: 'name', v: X.colName(c), col: c } }); }
    else if (x.kind === 'ref') { const g = x.ref; for (let c = g.c1; c <= g.c2; c++) bases.push({ kind: 'col', c, a: colArr(c), refOut: true, header: g.r1 === g.r2 ? X.addr(g.r1, c) : X.addr(g.r1, c) + ':' + X.addr(g.r2, c), nf: nfOf(c), ast: { k: 'name', v: X.colName(c), col: c } }); }
    else { if (!x.ast) fail('Kaynak ifadesi okunamadı: ' + x.v); compileRowExpr(env, x.ast, `\`${x.v}\``); const t = trArr(env, x.ast); if (!t) untr(x.v); bases.push({ kind: 'expr', a: renderArr(t, pre, u1, u2), header: x.v.length > 30 ? x.v.slice(0, 29) + '…' : x.v, nf: null, ast: x.ast }); }
  }
  if (st.apply) {
    const d = findDef(D, st.apply.name); if (!d) fail(`\`${st.apply.name}\` adında fonksiyon (def) yok` + hint(st.apply.name, Object.keys(D.defs)));
    if (!bases.length) fail(`\`apply ${d.name}()\`: hangi sütuna? Örnek: list A apply ${d.name}() to G live`);
    const comp = compileDef(env, d);
    for (const b of bases) { const t = trFnArr(env, comp, comp.params.length === 1 ? [b.ast] : null); if (!t) untr(d.name + '()'); outs.push({ kind: 'apply', a: renderArr(t, pre, u1, u2), header: `${d.name}(${b.header})`, nf: null }); }
  } else outs.push(...bases);
  for (const f of st.fns) {
    const d = findDef(D, f.name); if (!d) fail(`\`${f.name}\` adında fonksiyon (def) yok` + hint(f.name, Object.keys(D.defs)) + `; önce \`def ${f.name}(…): return …\` yazın`);
    const comp = compileDef(env, d), t = trFnArr(env, comp, f.args && f.args.length ? f.args.map(a => a.ast) : null); if (!t) untr(f.name + '()');
    const own = resolveIn(wb, T, d.name);
    outs.push({ kind: 'fn', a: renderArr(t, pre, u1, u2), header: d.name, nf: own >= 0 ? nfOf(own) : null });
  }
  if (!outs.length) fail('`live`: gönderilecek sütun yok');
  if (names && names.length > outs.length) fail(`\`name\`: ${names.length} başlık yazılmış ama ${outs.length} sütun gönderiliyor`);
  const W = outs.length;
  // satır süzgeci (maske): evrende tablonun dışında kalan satırlar (özet satırı) · rows · if
  const terms = [], SEQ = `SEQUENCE(${n})`;
  if (keep && keep.size !== n) {
    const ex = []; for (let r = u1; r <= u2; r++) if (!keep.has(r)) ex.push(r - u1 + 1);
    if (ex.length > 200) fail(`«${sname}» tablosunda çok fazla özet / boş satır var (${ex.length}); canlı liste kurulamadı`);
    for (const p of ex) terms.push(`(${SEQ}<>${p})`);
  }
  if (st.rows) {
    const sel = applyRows(T, st.rows).map(r => r - u1 + 1), iv = [];
    for (const p of sel) { const L = iv[iv.length - 1]; if (L && L[1] === p - 1) L[1] = p; else iv.push([p, p]); }
    if (iv.length > 50) fail('`rows`: canlı listede en çok 50 ayrı satır aralığı olur');
    terms.push(iv.length ? '(' + iv.map(([a, b]) => a === b ? `(${SEQ}=${a})` : `(${SEQ}>=${a})*(${SEQ}<=${b})`).join('+') + '>0)' : 'FALSE');
  }
  for (const c of st.conds) {
    compileRowExpr(env, c.ast, '`if`');
    const t = trArr(env, c.ast); if (!t) untr(c.src);
    const a = renderArr(t, pre, u1, u2); terms.push(`IFERROR(${a},FALSE)`);
  }
  const mask = terms.length ? terms.join('*') : null;
  // sütunlar + yardımcı sıralama / top anahtarları (gönderilmeyen sütuna göre sıralama)
  const X0 = outs.map(o => o.a);
  const helper = c => `IFERROR(IF(${R(c)}="","",${R(c)}),"")`;
  const keyIdx = c => { const j = outs.findIndex(o => o.kind === 'col' && o.c === c); if (j >= 0) return j + 1; const h = helper(c), k = X0.indexOf(h); if (k >= 0) return k + 1; X0.push(h); return X0.length; };
  const sortKeys = st.sort && st.sort.length ? st.sort.map(x => ({ i: keyIdx(mustCol(wb, T, x.v, '`sort`')), desc: x.desc })) : [];
  const topKey = st.top ? keyIdx(mustCol(wb, T, st.top.col, '`' + st.top.dir + '`')) : null;
  if (st.unique) {
    const srcCols = srcItems.filter(x => x.kind === 'col').map(x => resolveIn(wb, T, x.v)).filter(c => c >= 0);
    const keyCols = new Set(st.unique.cols.length ? st.unique.cols.map(nm => mustCol(wb, T, nm, '`unique`')) : (srcCols.length ? srcCols : T.cols.map(c => c.index)));
    const xCols = new Set(outs.filter(o => o.kind === 'col').map(o => o.c));
    if (X0.length !== W || outs.some(o => o.kind !== 'col') || xCols.size !== keyCols.size || [...keyCols].some(c => !xCols.has(c)))
      fail('`unique` canlı listede gönderilen sütunların hepsine göre olur (ör. list Müşteri unique to Sayfa2!A1 live); hesaplı sütun, başka sütuna göre benzersiz ya da gönderilmeyen sütunla sıralama birlikte olmaz');
  }
  // sıralama / benzersiz / top varsa LET: ara sonuçlar bir kez hesaplanır (10 000 satırda da hızlı); süzgeç bir yardımcı sütun olarak taşınır
  // (sıralama kararlıdır: önce süzüp sonra sıralamakla aynı), top = top sütununa göre (eşitlikte sort sırasıyla) ilk N dolu satır
  const letParts = [];
  let F;
  if (!(st.unique || sortKeys.length || st.top)) {
    const base = W === 1 ? X0[0] : `HSTACK(${X0.join(',')})`;
    F = mask ? `FILTER(${base},${mask},"")` : base;
  } else {
    if (mask) X0.push(`IF(${mask},1,0)`);
    const width = X0.length; letParts.push('xd', width === 1 ? X0[0] : `HSTACK(${X0.join(',')})`);
    let cur = 'xd';
    if (st.unique) { letParts.push('xu', `UNIQUE(${cur})`); cur = 'xu'; }
    const keys = [];
    if (st.top) keys.push(`CHOOSECOLS(${cur},${topKey}),${st.top.dir === 'top' ? -1 : 1}`);
    for (const k of sortKeys) keys.push(`CHOOSECOLS(${cur},${k.i})="",1,CHOOSECOLS(${cur},${k.i}),${k.desc ? -1 : 1}`);
    if (keys.length) { letParts.push('xs', `SORTBY(${cur},${keys.join(',')})`); cur = 'xs'; }
    const mt = []; if (mask) mt.push(`CHOOSECOLS(${cur},${width})`);
    if (st.top) mt.push(`IFERROR(CHOOSECOLS(${cur},${topKey})<>"",FALSE)`);
    const pc = width === W ? cur : `CHOOSECOLS(${cur},${outs.map((_, j) => j + 1).join(',')})`;
    F = mt.length ? `FILTER(${pc},${mt.join('*')},"")` : pc;
    if (st.top) F = `TAKE(${F},${st.top.n})`;
  }
  let capPick = Infinity;
  if (st.pick && st.pick.length) {
    const P = st.pick;
    if (P.length === 1 && P[0].type === 'first') { F = `TAKE(${F},${P[0].n})`; capPick = P[0].n; }
    else if (P.length === 1 && P[0].type === 'last') { F = `TAKE(${F},-${P[0].n})`; capPick = P[0].n; }
    else if (P.length === 1 && P[0].type === 'range' && P[0].a !== P[0].b) { const { a, b } = P[0]; F = b === Infinity ? (a > 1 ? `DROP(${F},${a - 1})` : F) : a > 1 ? `DROP(TAKE(${F},${b}),${a - 1})` : `TAKE(${F},${b})`; capPick = b === Infinity ? Infinity : b - a + 1; }
    else if (P.every(x => x.type === 'range' && x.b !== Infinity)) {
      const nums = []; for (const x of P) for (let k = x.a; k <= x.b && nums.length <= 200; k++) nums.push(k);
      if (nums.length > 200) fail('`choose`: canlı listede en çok 200 sıra numarası');
      if (nums.some((k, i) => i && k <= nums[i - 1])) fail('`choose`: canlı listede sıra numaraları küçükten büyüğe yazılır (choose 1, 3, 5)');
      F = `CHOOSEROWS(${F},${nums.join(',')})`; capPick = nums.length;
    } else fail('`choose`: canlı listede choose 2 · choose 1, 3 · choose 2:5 · choose first 3 · choose last 2 olur (first / last başka seçimle karışmaz)');
  }
  if (letParts.length) F = `LET(${letParts.join(',')},${F})`;
  if (F.length > 8000) fail('`live`: komut Excel formülü için çok uzun (8000 karakter); sütun / koşul sayısını azaltın');
  const nKeep = keep ? keep.size : n;
  const cap = Math.max(1, Math.min(nKeep, st.top ? st.top.n : Infinity, capPick));
  return { f: F, W, cap, outs: outs.map((o, j) => ({ header: names && names[j] != null ? names[j] : o.header, named: !!(names && names[j] != null), refOut: !!o.refOut, nf: o.nf, c: o.kind === 'col' ? o.c : null })), u1, u2, T, ctx0 };
}
const liveSig = (wb, S) => { const sh = wb.sheets[S]; let rows = 0, cols = 0; for (const k of sh.cells.keys()) { const r = kr(k) + 1, c = kc(k) + 1; if (r > rows) rows = r; if (c > cols) cols = c; } return rows + 'x' + cols; };
const regionOf = L => ({ r1: L.r, r2: L.r + Math.max(1, L.cap) - 1, c1: L.c, c2: L.c + L.w - 1 });
const overlap = (a, b) => a.r1 <= b.r2 && a.r2 >= b.r1 && a.c1 <= b.c2 && a.c2 >= b.c1;
let liveSeq = 0;
const newLiveId = wb => { let m = 0; for (const s of wb.sheets) for (const L of s.lives || []) m = Math.max(m, L.id || 0); return Math.max(m, liveSeq) + 1; };
// bütün kitabın canlı listeleri, numaralı (lives / del live N)
function allLives(wb) { const out = []; wb.sheets.forEach((s, ti) => (s.lives || []).forEach(L => out.push({ ti, L }))); return out; }
function liveState(wb, ti, L) {
  if (L.off) return 'durdu (formül hücresi elle değişti)';
  if (wb.sheetIndex(L.src) < 0) return `kaynak «${L.src}» sayfası yok`;
  if (L.err) return 'hata: ' + L.err;
  const v = wb.value(ti, L.r, L.c), cell = wb.cell(ti, L.r, L.c);
  if (X.isErr(v)) { if (v.code === '#TAŞMA!' || v.code === '#SPILL!') { const b = cell && cell._blk; return `TAŞIYOR: altında / yanında dolu hücre var${b ? ' (' + rngTxt(b) + ' alanı)' : ''}; o hücreleri boşaltın`; } return 'hata: ' + v.code; }
  const h = cell && cell._sp ? cell._sp.h : (v === '' || v == null ? 0 : 1);
  return `canlı · şu an ${h} satır`;
}
async function doLiveList(ctx, st, rec) {
  if (st.random || st.shuffle) fail('`random` canlı listede kullanılmaz (canlı liste her hesapta yeniden karışırdı); live yazmadan çalıştırın: list … random 3 to Sayfa2!A1');
  const wb = ctx.wb, si = ctx.si, res = ctx.res, sname = wb.sheets[si].name;
  const no = [st.sameRow && '`same row`', st.appendTo && '`append to` / `add to`', st.agg.length && '`' + st.agg[0].word + '` (özet formülü zaten canlıdır; live yazmayın)', st.del && '`del`', st.move && '`move`',
    st.choose && '`choose` (arama kutusu)', st.pickAsk && '`choose` (seçim listesi; sıra numarası yazın: choose 1, 3)', st.paint && 'boyama', st.erase && '`clear`', (!st.all && ctx.chain) && 'zincir (önceki adımın satırları)',
    st.colorRules && st.colorRules.some(c => c.cond) && '`when` (koşullu renk; hedef sayfada kural yazın: rule … in Sayfa2)', st.extras && st.extras.length && 'grafik / görsel', st.copy && '`copy all`'].filter(Boolean);
  if (no.length) fail(`\`live\` (canlı liste) ile ${no.join(', ')} birlikte olmaz`);
  if (st.color && !st.color.hex) fail('`live`: color none olmaz');
  const L = liveFormula(wb, si, st, ctx.D);
  // hedef
  let tg = resolveTarget(ctx, st), ti, ar, ac, hr = null, created = false;
  if (!tg) fail('`live`: nereye? (ör. … to Sayfa2!A1 live · to Sayfa2!B live · new … live)');
  if (tg.kind === 'new' || tg.kind === 'sheet') {
    if (tg.kind === 'new') { ti = createSheet(ctx, uniqueSheetName(wb, 'Sonuç')); created = true; }
    else { ti = wb.sheetIndex(tg.name); if (ti === si) fail('`to`: hedef sayfa kaynağın kendisi olamaz (sütun için: to column ' + tg.name + ')'); if (ti < 0) { ti = createSheet(ctx, checkSheetName(tg.name)); created = true; } else if ([...wb.sheets[ti].cells.values()].some(filled)) fail(`\`to ${tg.name}\`: sayfa dolu; canlı liste için başlangıç hücresi yazın (ör. to ${tg.name}!A1 live)`); }
    hr = 0; ar = 1; ac = 0;
  } else if (tg.kind === 'col') {
    ti = tg.si; const Tt = table(wb, ti); const h = Tt.cols.length ? (Tt.hr >= 0 ? Tt.hr : Tt.start - 1) : 0;
    if (h < 0 && L.outs.some(o => o.named)) fail(`\`name\`: «${wb.sheets[ti].name}» tablosunun başlık satırı yok; hücre hedefi yazın (ör. to ${X.colName(tg.c)}5 name …)`);
    hr = h >= 0 ? h : null; ar = Math.max(0, h + 1); ac = tg.c;
  } else { ti = tg.si; ar = tg.r; ac = tg.c; if (L.outs.some(o => o.named)) { hr = ar; ar++; } }
  if (ac + L.W > KC) fail('Hedef sayfanın sağ sınırını aşıyor');
  if (ar + L.cap > 1048576) fail('Hedef sayfanın alt sınırını aşıyor');
  const tname = wb.sheets[ti].name, sh = wb.sheets[ti];
  const me = { r: ar, c: ac, w: L.W, cap: L.cap };
  const reg = regionOf(me);
  // döngü: hedef alan kaynağın üstünde
  if (ti === si && overlap(reg, { r1: Math.min(L.u1, L.T.hr >= 0 ? L.T.hr : L.u1), r2: L.u2, c1: L.T.cols.length ? L.T.c0 : 0, c2: L.T.cols.length ? L.T.c1 : KC - 1 })) fail(`döngüsel bağ: ${tname}!${rngTxt(reg)} canlı listenin kaynağının (${rngTxt({ r1: L.u1, r2: L.u2, c1: L.T.c0, c2: L.T.c1 })}) üstüne düşüyor; başka sayfaya ya da tablonun dışına yazın`);
  const lives = sh.lives || [];
  const old = lives.find(x => x.r === ar && x.c === ac) || null;
  for (const x of lives) if (x !== old && overlap(reg, regionOf(x))) fail(`\`live\`: ${tname}!${rngTxt(reg)} başka bir canlı listenin (${tname}!${X.addr(x.r, x.c)}: ${x.cmd}) alanıyla çakışıyor; önce onu silin (del live …) ya da başka hücre yazın`);
  // beklenen sonuç: aynı komut canlı olmadan kitabın kopyasında
  const cw = XM.Workbook.fromJSON(wb.toJSON()); cw.code = wb.code; cw.active = wb.active;
  if (old) cw.setCell(ti, old.r, old.c, null);
  const cres = { messages: [], steps: [] };
  const cctx = { wb: cw, si, D: ctx.D, opts: { overwrite: true, confirm: async () => true, active: null }, res: cres, chain: null, activate: null, stepNo: 0, nSteps: 1, line: '' };
  const st2 = Object.assign({}, st, { live: false, color: null, colorRules: null, link: false });
  if (tg.kind === 'new' || tg.kind === 'sheet') Object.assign(st2, { new: false, to: tname, toRef: 'A2', toMode: null, names: null });
  const want = [];
  cw.begin();
  try {
    if (created) { const ci = cw.sheetIndex(tname); if (ci < 0) cw.sheets.push(new XM.Sheet(tname)); }
    SORT_XL = true; try { await execStepCore(cctx, st2); } finally { SORT_XL = false; } cw.recalc();
    const cr = cres.steps[cres.steps.length - 1];
    const cti = cw.sheetIndex(cr && cr.target || tname);
    if (cr && Array.isArray(cr.cells) && cr.cells.length && cti >= 0) {
      const byR = new Map(); for (const [r, c] of cr.cells) { if (!byR.has(r)) byR.set(r, []); byR.get(r).push(c); }
      const rs = [...byR.keys()].sort((a, b) => a - b);
      for (const r of rs) want.push(byR.get(r).sort((a, b) => a - b).map(c => ({ v: cw.value(cti, r, c), nf: cw.numFmt(cti, r, c) || null })));
    }
  } finally { cw.tx = null; }
  if (want.length && want[0].length !== L.W) fail(`\`live\`: komutun yazdığı sütun sayısı (${want[0].length}) ile canlı formülünki (${L.W}) farklı; bu birleşim canlı formüle çevrilemedi`);
  const Ne = want.length;
  // üzerine yazma / taşma
  const over = [], risk = [];
  for (let i = 0; i < L.cap; i++) for (let j = 0; j < L.W; j++) {
    const r = ar + i, c = ac + j; if (old && r === old.r && c === old.c) continue;
    if (filled(wb.cell(ti, r, c))) (i < Math.max(1, Ne) ? over : risk).push(X.addr(r, c));
  }
  if (over.length && !ctx.opts.overwrite) {
    const message = `${tname}: canlı listenin yazılacağı ${over.length} dolu hücre boşaltılacak (${over.slice(0, 6).join(', ')}${over.length > 6 ? '…' : ''}).`;
    if (typeof ctx.opts.confirm === 'function') { const okc = await ctx.opts.confirm({ message, count: over.length, cells: over }); if (!okc) fail('Vazgeçildi; hiçbir şey yazılmadı', { cancelled: true }); }
    else fail(message + ' — onay gerekli', { needConfirm: true, overwrite: over.length });
  }
  wb.snapSheet(ti);
  for (const a of over) { const p = parseAddrRef(a); const old0 = wb.cell(ti, p.r, p.c); wb.setCell(ti, p.r, p.c, old0 && old0.s ? { v: null, f: null, s: old0.s } : null); }
  // başlıklar (sabit) · sayı biçimi (formül satırında; taşan hücreler onu kullanır) · formül · kayıt
  const hdrs = [];
  if (hr != null) L.outs.forEach((o, j) => {
    const c = ac + j, oldV = wb.value(ti, hr, c), oldS = oldV == null || oldV === '' ? '' : String(oldV);
    let v = o.named ? o.header : (tg.kind === 'col' || tg.kind === 'new' || tg.kind === 'sheet') && !oldS && !o.refOut ? o.header : null;
    if (v == null || oldS === v) return;
    const hc = o.c != null && L.T.hr >= 0 ? copyStyle(wb.cell(si, L.T.hr, o.c)) : (L.T.hr >= 0 && L.T.cols.length ? copyStyle(wb.cell(si, L.T.hr, L.T.cols[0].index)) : { b: true });
    const oc = wb.cell(ti, hr, c); wb.setCell(ti, hr, c, { v, f: null, s: (oc && oc.s) || hc }); hdrs.push(v);
  });
  L.outs.forEach((o, j) => { const nf = (want[0] && want[0][j].nf) || o.nf; const cc = wb.cell(ti, ar, ac + j); const s = Object.assign({}, cc && cc.s); if (nf) s.nf = nf; else delete s.nf; wb.setCell(ti, ar, ac + j, { v: null, f: j === 0 ? L.f : null, s: Object.keys(s).length ? s : null }); });
  const id = old ? old.id : newLiveId(wb); liveSeq = Math.max(liveSeq, id);
  const R = { id, cmd: String(st.text || '').trim(), src: sname, r: ar, c: ac, w: L.W, cap: L.cap, f: L.f, sig: liveSig(wb, si), hdr: hr };
  sh.cf = sh.cf.filter(ru => ru.liveOf !== id);
  sh.lives = lives.filter(x => x !== old).concat([R]);
  if (st.color) {
    const rules = st.colorRules || [{ value: st.color.value, hex: st.color.hex, cols: null }];
    for (const rl of rules) {
      const js = rl.cols ? rl.cols.map(v => { let j = L.outs.findIndex(o => norm(o.header) === norm(v)); if (j < 0 && /^[A-Za-z]{1,3}$/.test(v)) j = X.colIndex(v.toUpperCase()) - ac; if (j < 0 || j >= L.W) fail(`\`color ${rl.value} ${v}\`: «${v}» canlı listenin sütunlarından biri değil (${L.outs.map(o => o.header).join(', ')})`); return j; }) : L.outs.map((_, j) => j);
      for (const j of [...new Set(js)].sort((a, b) => a - b)) sh.cf.push({ type: 'notblank', range: { r1: ar, r2: ar + L.cap - 1, c1: ac + j, c2: ac + j }, style: { bg: rl.hex }, liveOf: id, live: true, src: R.cmd });
    }
    sh._cfCache = null;
  }
  wb.recalc();
  // doğrulama: formülün sonucu = komutun yazacağı değerler
  const av = wb.value(ti, ar, ac), acell = wb.cell(ti, ar, ac);
  if (X.isErr(av) && (av.code === '#DÖNGÜ!' || av.code === '#CIRC!')) fail(`döngüsel bağ: ${tname}!${X.addr(ar, ac)} kendi sonucuna bakıyor (kaynak = hedef); başka sayfaya / hücreye yazın`);
  if (X.isErr(av) && av.code === '#TAŞMA!') { const b = acell && acell._blk; fail(`\`live\`: sonuç ${b ? rngTxt(b) : 'alanına'} sığmıyor; altında / yanında başka bir formül sonucu var`); }
  const disp = v => v == null || v === '' ? '(boş)' : X.isErr(v) ? v.code : typeof v === 'number' ? X.fmtGeneral(v) : String(v);
  const h = acell && acell._sp ? acell._sp.h : 1, w = acell && acell._sp ? acell._sp.w : 1;
  const eqv = (a, e) => X.isErr(a) ? (typeof e === 'string' && e === a.code) || (X.isErr(e) && e.code === a.code) : same(a, e);
  let bad = null;
  if (!Ne) { if (!(h === 1 && (av === '' || av == null))) bad = { r: ar, c: ac, a: av, e: null, why: `komut hiçbir satır yazmıyor, formül ${h} satır veriyor` }; }
  else if (h !== Ne || (L.W > 1 && w !== L.W)) bad = { r: ar + Math.min(h, Ne), c: ac, a: null, e: null, why: `komut ${Ne} satır, formül ${h} satır veriyor` };
  else outer: for (let i = 0; i < Ne; i++) for (let j = 0; j < L.W; j++) { const a = wb.value(ti, ar + i, ac + j), e = want[i][j].v; if (!eqv(a, e)) { bad = { r: ar + i, c: ac + j, a, e }; break outer; } }
  if (bad) fail(`\`live\`: canlı formül komutla aynı sonucu vermiyor (${bad.why || `${X.addr(bad.r, bad.c)}: formül «${disp(bad.a)}», komut «${disp(bad.e)}»`}); bu birleşim canlı formüle birebir çevrilemedi. Bir kez yazmak için live yazmayın`);
  const num = allLives(wb).findIndex(x => x.L === R) + 1;
  const msg = [`Canlı liste: «${sname}» → ${tname}!${X.addr(ar, ac)}${hdrs.length ? ' (başlık: ' + hdrs.map(x => '«' + x + '»').join(', ') + ')' : ''}: şu an ${Ne} satır × ${L.W} sütun. Kaynakta değer değişince, satır eklenip silinince kendiliğinden güncellenir (Excel'de de canlı: dinamik dizi formülü =${X.toDisplay(L.f).length > 90 ? X.toDisplay(L.f).slice(0, 89) + '…' : X.toDisplay(L.f)}).`];
  if (old) msg.push(`Aynı hücredeki önceki canlı liste değiştirildi.`);
  if (over.length) msg.push(`${over.length} dolu hücre boşaltıldı.`);
  if (risk.length) msg.push(`DİKKAT: sonuç büyürse ${tname}!${rngTxt(reg)} alanına kadar uzar; ${risk.slice(0, 3).join(', ')}${risk.length > 3 ? '…' : ''} dolu, o zaman ${X.addr(ar, ac)} #TAŞMA! gösterir (dolu hücrenin üstüne yazılmaz).`);
  if (st.color) msg.push(`Renk canlı: dolu satırlar boyanır (kural: rules${ti !== wb.active ? ' ' + tname : ''}).`);
  if (hr == null && (tg.kind === 'cell' || tg.kind === 'active')) msg.push(`Başlık için: … name ${L.outs.map(o => o.header).join(', ')}.`);
  msg.push(`Canlılar: lives · durdurmak: del live ${num}.`);
  res.messages.push(msg.join(' '));
  rec.kind = 'write'; rec.live = true; rec.target = tname; rec.count = Ne; rec.rows = []; rec.cells = [];
  for (let i = 0; i < Math.max(1, Ne); i++) for (let j = 0; j < L.W; j++) rec.cells.push([ar + i, ac + j]);
  if (tg.kind === 'new') { res.newSheet = tname; ctx.activate = tname; }
  ctx.chain = null; res.steps.push(rec);
}
// model.recalc başında: kaynak tablonun boyu değişen canlı listelerin formülünü komuttan yeniden kurar; değişiklik olduysa true
function liveSync(wb) {
  let changed = false, D = null;
  for (let ti = 0; ti < wb.sheets.length; ti++) {
    const sh = wb.sheets[ti]; if (!sh.lives || !sh.lives.length) continue;
    for (const L of sh.lives) {
      const cell = sh.cells.get(key(L.r, L.c));
      const S = wb.sheetIndex(L.src);
      // kaynak sayfa silindi: sonuç boş görünmesin, formül hücresi açıkça #REF! gösterir (sayfa geri gelince — Ctrl+Z — formül geri konur)
      if (L.broken && cell && cell.f === '#REF!') { if (S < 0) continue; cell.f = L.f; cell._ast = null; cell._ver = 0; delete L.broken; delete L.err; L.sig = ''; changed = true; }
      else if (!cell || cell.f !== L.f) { L.off = true; continue; }
      if (L.off) delete L.off;
      if (S < 0) { L.err = `kaynak «${L.src}» sayfası yok`; L.broken = true; cell.f = '#REF!'; cell._ast = null; cell._ver = 0; changed = true; continue; }
      const sig = liveSig(wb, S); if (sig === L.sig && !L.err) continue;
      L.sig = sig;
      try {
        D = D || parseDefs(wb.code || '');
        const P = parse(L.cmd); const st = P.steps[0];
        if (P.errors.length || !st) throw new CmdError(P.errors.length ? P.errors[0].msg : 'komut boş');
        const F = liveFormula(wb, S, st, D);
        if (F.W !== L.w) throw new CmdError(`sütun sayısı değişti (${L.w} → ${F.W}); komutu yeniden çalıştırın`);
        delete L.err;
        if (F.f !== L.f) { cell.f = F.f; cell._ast = null; cell._ver = 0; L.f = F.f; changed = true; }
        if (F.cap !== L.cap) { L.cap = F.cap; for (const ru of sh.cf) if (ru.liveOf === L.id || ru.followLive === L.id) ru.range.r2 = L.r + Math.max(1, F.cap) - 1; sh._cfCache = null; changed = true; }
      } catch (e) { if (!(e && e.cmd)) throw e; L.err = e.message; }
    }
  }
  return changed;
}
function doLives(ctx, R) {
  const wb = ctx.wb, all = allLives(wb);
  const S = R.sheet != null && !R.all ? findSheet(wb, R.sheet, '`' + R.word + '`') : -1;
  const show = all.map((x, i) => Object.assign({ n: i + 1 }, x)).filter(x => S < 0 || x.ti === S || wb.sheetIndex(x.L.src) === S);
  ctx.res.list = { title: `Canlı listeler — ${show.length}`, sheet: S >= 0 ? wb.sheets[S].name : '', headers: ['#', 'Hedef', 'Kaynak', 'Komut', 'Durum'], columns: ['', '', '', '', ''],
    rows: show.map(x => [String(x.n), wb.sheets[x.ti].name + '!' + X.addr(x.L.r, x.L.c), x.L.src, x.L.cmd, liveState(wb, x.ti, x.L)]), rowNumbers: show.map(x => x.n) };
  ctx.res.messages.push(show.length ? `${show.length} canlı liste var${S >= 0 ? ` («${wb.sheets[S].name}» kaynak ya da hedef)` : ''}; durdurmak için: del live <numara> (değerler yerinde kalır).` : 'Canlı liste yok (kurmak için: list Ürün, Fiyat if Fiyat > 500 to Sayfa2!A1 live).');
  ctx.res.steps.push({ kind: 'lives', count: show.length, rows: [] });
}
function doDelLive(ctx, R) {
  const wb = ctx.wb, all = allLives(wb);
  if (!all.length) fail('Silinecek canlı liste yok');
  const S = R.sheet != null ? findSheet(wb, R.sheet, '`' + R.word + '`') : -1;
  let kill;
  if (R.all) kill = all.filter(x => S < 0 || x.ti === S);
  else kill = R.nums.map(n => { if (n > all.length) fail(`\`${R.word} ${n}\`: ${n}. canlı liste yok (${all.length} tane var; numaralar için: lives)`); return all[n - 1]; });
  if (!kill.length) fail(`«${wb.sheets[S].name}» sayfasında canlı liste yok`);
  const done = [];
  for (const { ti, L } of kill) {
    const sh = wb.sheets[ti]; wb.snapSheet(ti);
    const cell = sh.cells.get(key(L.r, L.c));
    if (cell && cell.f === L.f) {
      // değerleri yerinde bırak: taşan sonuç hücrelere değer olarak yazılır
      const h = cell._sp ? cell._sp.h : 1, w = cell._sp ? cell._sp.w : 1, vals = [];
      for (let i = 0; i < h; i++) { const row = []; for (let j = 0; j < w; j++) row.push(outVal(wb.value(ti, L.r + i, L.c + j))); vals.push(row); }
      vals.forEach((row, i) => row.forEach((v, j) => { const r = L.r + i, c = L.c + j, oc = sh.cells.get(key(r, c)); const s = oc ? oc.s : (sh.cells.get(key(L.r, c)) || {}).s; wb.setCell(ti, r, c, { v: v === '' ? null : v, f: null, s: s || null }); }));
    }
    sh.lives = sh.lives.filter(x => x !== L); sh.cf = sh.cf.filter(ru => ru.liveOf !== L.id); sh.cf.forEach(ru => { if (ru.followLive === L.id) delete ru.followLive; }); sh._cfCache = null;
    done.push(`${sh.name}!${X.addr(L.r, L.c)}`);
  }
  ctx.res.messages.push(`${done.length} canlı liste durduruldu (${done.join(', ')}); değerler yerinde kaldı, artık kaynakla birlikte değişmez.`);
  ctx.res.steps.push({ kind: 'dellive', count: done.length, rows: [] });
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
// aranan / getirilen sütun başvurusu: başka sayfada bütün sütun (B:B, tablo büyüyünce de çalışır); formülle AYNI sayfada tablo aralığı
// ($B$2:$B$15): bütün sütun formülün kendi hücresini ya da arama hücresini kapsayıp döngüsel başvuru / kendini bulma yapabilir
function lkRange(wb, S, Ts, c, same) { const L = X.colName(c); return same ? '$' + L + '$' + (Ts.rows[0] + 1) + ':$' + L + '$' + (Ts.rows[Ts.rows.length - 1] + 1) : L + ':' + L; }
// arama kutusunda `by` yoksa: 1) kutudaki değerin bulunduğu sütun (kutunun altında durduğu sütun önce) 2) kutu aynı sayfada tablonun bir sütununun altındaysa o sütun 3) ilk metin sütunu
// arama karşılaştırması: büyük / küçük harf (Türkçe İ-ı dahil) ve baş / son boşluk fark etmez
function lkSame(a, b) { const n = v => typeof v === 'string' ? v.trim().toLocaleLowerCase('tr') : v; return same(n(a), n(b)); }
function lkAutoKey(wb, S, Ts, L, cs) {
  const under = cs === S && Ts.cols.some(c => c.index === L.cell.c) ? L.cell.c : null;
  const kv = wb.value(cs, L.cell.r, L.cell.c);
  if (kv != null && kv !== '') {
    const hits = Ts.cols.map(c => c.index).filter(c => Ts.rows.some(r => !(cs === S && r === L.cell.r && c === L.cell.c) && lkSame(wb.value(S, r, c), kv)));
    if (hits.length) { L._autoKey = true; return under != null && hits.includes(under) ? under : hits[0]; }
  }
  if (under != null) { L._autoKey = true; return under; }
  return lkKey(wb, S, Ts, L, null);
}
function lkKey(wb, S, Ts, L, prefer) {
  if (L.by != null) return mustCol(wb, Ts, L.by, '`by`');
  if (prefer != null && Ts.byKey.has(norm(prefer))) return Ts.byKey.get(norm(prefer));   // aynı adlı başlık (lookup Ürün … → kaynakta Ürün)
  let key = Ts.cols[0].index; for (const c of Ts.cols) { const k = numericCol(wb, S, c.index, Ts.rows); if (k.any && !k.num) { key = c.index; break; } } return key;
}
// sütun boyu lookup: etkin tablonun her veri satırı için o satırın değeriyle kaynakta arayan canlı formül
async function doColLookup(ctx, L) {
  const wb = ctx.wb, res = ctx.res, home = ctx.si, T = table(wb, home);
  if (!T.cols.length || !T.rows.length) fail('`' + L.word + '`: etkin sayfada tablo yok');
  const sc = mustCol(wb, T, L.col.v, '`' + L.word + '`');
  const S = L.sheet != null ? wb.sheetIndex(String(L.sheet).trim()) : home;
  if (S < 0) fail('`' + L.word + '`: «' + L.sheet + '» sayfası yok' + hint(L.sheet, sheetNames(wb)));
  const Ts = S === home ? T : table(wb, S);
  if (!Ts.cols.length || !Ts.rows.length) fail('`' + L.word + '`: «' + wb.sheets[S].name + '» sayfasında tablo yok');
  const key = lkKey(wb, S, Ts, L, colLabel(T, sc));
  const gets = L.all ? Ts.cols.map(c => c.index).filter(c => c !== key) : L.get.map(n => mustCol(wb, Ts, n, '`get`'));
  if (!gets.length) fail('`' + L.word + '`: getirilecek sütun yok');
  if (L.names && L.names.length !== gets.length) fail('`name`: ' + gets.length + ' sütun için ' + L.names.length + ' başlık yazılmış');
  // hedef: to C · to Başlık (yoksa tablonun sağına yeni sütun) · to Sayfa2!C (aynı satır numaraları) · to C2 (C sütunu)
  let ti = home, tc, newHdr = null;
  const tsh = L.toCol ? L.toCol.sheet : L.pos ? L.pos.sheet : null;
  if (tsh != null) { ti = wb.sheetIndex(String(tsh).trim()); if (ti < 0) fail('`to`: «' + tsh + '» sayfası yok' + hint(tsh, sheetNames(wb))); }
  const Tt = ti === home ? T : table(wb, ti);
  if (L.pos) tc = L.pos.c;
  else { const v = String(L.toCol.v).trim(); if (Tt.byKey.has(norm(v))) tc = Tt.byKey.get(norm(v)); else if (/^[A-Za-z]{1,3}$/.test(v) && X.colIndex(v.toUpperCase()) < KC) tc = X.colIndex(v.toUpperCase()); else { tc = Tt.cols.length ? Tt.c1 + 1 : 0; newHdr = v.replace(/_/g, ' '); } }
  if (tc + gets.length > KC) fail('Hedef sayfanın sağ sınırını aşıyor');
  const tcs = gets.map((g, j) => tc + j);
  const safe = () => X.colName(Math.max(T.c1, ti === S ? Ts.c1 : 0) + 1);
  if (ti === home && tcs.includes(sc)) fail('`' + L.word + '`: hedef, aranan «' + colLabel(T, sc) + '» sütununun üstüne geliyor; boş bir sütun yazın (ör. to ' + safe() + ')');
  if (ti === S) for (const c of tcs) if (c === key || gets.includes(c)) fail('`' + L.word + '`: hedef ' + X.colName(c) + ' sütunu aranan / getirilen sütun («' + colLabel(Ts, c) + '»); döngüsel başvuru olur. Boş bir sütun yazın (ör. to ' + safe() + ')');
  const rows = T.rows.slice(), hr = ti === home ? (T.hr >= 0 ? T.hr : null) : (Tt.hr >= 0 ? Tt.hr : (Tt.cols.length ? null : 0));
  if (hr != null && rows.includes(hr)) fail('`' + L.word + '`: hedef sayfanın başlık satırı veri satırlarıyla çakışıyor');
  // başlıklar: name > yeni başlık > boşsa getirilen sütunun adı; dolu başlık name yoksa korunur
  const hdr = [];
  if (hr != null) tcs.forEach((c, j) => { const old = wb.value(ti, hr, c), oldS = old == null ? '' : String(old); const want = L.names ? L.names[j] : (j === 0 && newHdr) ? newHdr : oldS ? null : colLabel(Ts, gets[j]); if (want != null && want !== oldS) hdr.push({ c, v: want, old: oldS }); });
  const over = []; for (const c of tcs) for (const r of rows) if (filled(wb.cell(ti, r, c))) over.push(X.addr(r, c));
  if (over.length && !ctx.opts.overwrite) {
    const message = (ti !== home ? '«' + wb.sheets[ti].name + '» ' : '') + over.length + ' dolu hücrenin üzerine yazılacak (' + over.slice(0, 6).join(', ') + (over.length > 6 ? '…' : '') + ').';
    if (typeof ctx.opts.confirm === 'function') { if (!(await ctx.opts.confirm({ message, count: over.length, cells: over }))) fail('Vazgeçildi; hiçbir şey yazılmadı', { cancelled: true }); }
    else fail(message + ' — onay gerekli', { needConfirm: true, overwrite: over.length });
  }
  const sameS = ti === S, pre = sameS ? '' : quoteSheet(wb.sheets[S].name) + '!', hpre = ti === home ? '' : quoteSheet(wb.sheets[home].name) + '!';
  const kR = pre + lkRange(wb, S, Ts, key, sameS), sL = X.colName(sc);
  const hst = Ts.hr >= 0 ? copyStyle(wb.cell(S, Ts.hr, Ts.cols[0].index)) : { b: true };
  for (const h of hdr) { wb.patchCell(ti, hr, h.c, { v: h.v, f: null }); if (hst && !h.old) wb.setStyle(ti, hr, h.c, Object.assign({}, hst, { nf: null })); }
  gets.forEach((g, j) => {
    const gR = pre + lkRange(wb, S, Ts, g, sameS), nf = wb.numFmt ? wb.numFmt(S, Ts.rows[0], g) : null;
    for (const r of rows) { wb.patchCell(ti, r, tcs[j], { f: 'IFERROR(INDEX(' + gR + ',MATCH(' + hpre + sL + (r + 1) + ',' + kR + ',0)),"")', v: null }); if (nf && nf !== 'General') wb.setStyle(ti, r, tcs[j], { nf }); }
  });
  wb.recalc();
  let miss = 0; for (const r of rows) { const v = wb.value(home, r, sc); const w = wb.value(ti, r, tcs[0]); if (v != null && v !== '' && (w == null || w === '')) miss++; }
  const rng = X.addr(rows[0], tcs[0]) + ':' + X.addr(rows[rows.length - 1], tcs[tcs.length - 1]);
  res.messages.push(`«${colLabel(T, sc)}» sütununun her satırı ${S === home ? 'bu sayfanın' : '«' + wb.sheets[S].name + '» sayfasının'} «${colLabel(Ts, key)}» sütununda aranır; ${gets.map(g => colLabel(Ts, g)).join(', ')} → ${ti !== home ? '«' + wb.sheets[ti].name + '» ' : ''}${rng} (${rows.length} satır, canlı formül).` +
    (hdr.length ? ` Başlık: ${hdr.map(h => '«' + h.v + '»').join(', ')}.` : '') + (miss ? ` ${miss} satırın değeri kaynakta yok (boş kaldı).` : '') + (over.length ? ` ${over.length} dolu hücrenin üzerine yazıldı.` : ''));
  const cells = []; for (const r of rows) for (const c of tcs) cells.push([r, c]);
  res.steps.push({ kind: 'lookup', mode: 'column', sheet: wb.sheets[ti].name, range: rng, cells, count: rows.length, miss, rows: rows.map(r => r + 1), header: hr != null ? hr + 1 : null });
  ctx.chain = null;
}
function doLookup(ctx, L) {
  const wb = ctx.wb, res = ctx.res, home = ctx.si;
  const S = L.sheet != null ? wb.sheetIndex(String(L.sheet).trim()) : home;   // in yazılmazsa etkin sayfada aranır
  if (S < 0) fail('`' + L.word + '`: «' + L.sheet + '» sayfası yok' + hint(L.sheet, sheetNames(wb)));
  const Ts = table(wb, S);
  if (!Ts.cols.length || !Ts.rows.length) fail('`' + L.word + '`: «' + wb.sheets[S].name + '» sayfasında tablo yok');
  const cs = L.cell.sheet != null ? wb.sheetIndex(String(L.cell.sheet).trim()) : home;
  if (cs < 0) fail('`' + L.word + '`: «' + L.cell.sheet + '» sayfası yok' + hint(L.cell.sheet, sheetNames(wb)));
  // arama kutusu tabloya bitişikse tablo algısı kutunun (ve önceki sonuçların) sütununu da içine alır: kutu satırı dışında verisi olmayan sütun aranacak sütun olamaz
  const real = c => !(Ts.hr >= 0 && !filled(wb.cell(S, Ts.hr, c))) && (cs !== S || Ts.rows.some(r => r !== L.cell.r && filled(wb.cell(S, r, c))));   // başlıklı tabloda başlıksız sütun da (eski arama kutuları) tablo sayılmaz
  const Tk = Object.assign({}, Ts, { cols: Ts.cols.filter(c => real(c.index)) });
  if (!Tk.cols.length) fail('`' + L.word + '`: «' + wb.sheets[S].name + '» sayfasında aranacak tablo yok');
  const key = L.by != null ? lkKey(wb, S, Ts, L, null) : lkAutoKey(wb, S, Tk, L, cs);
  const gets = L.all ? Tk.cols.map(c => c.index).filter(c => c !== key) : L.get.map(n => mustCol(wb, Ts, n, '`get`'));
  if (!gets.length) fail('`' + L.word + '`: getirilecek sütun yok');
  if (L.names && L.names.length !== gets.length) fail('`name`: ' + gets.length + ' sütun için ' + L.names.length + ' başlık yazılmış');
  let ti = cs, tr = L.cell.r, tc = L.cell.c + 1;
  if (L.pos) { ti = L.pos.sheet != null ? wb.sheetIndex(String(L.pos.sheet).trim()) : home; if (ti < 0) fail('`to`: «' + L.pos.sheet + '» sayfası yok' + hint(L.pos.sheet, sheetNames(wb))); tr = L.pos.r; tc = L.pos.c; }
  // `to C19 and D19` / `to C19:D19`: her getirilen sütun sırayla kendi hücresine; tek hücre: ilki oraya, kalanı yanına
  const PL = L.posList && L.posList.length > 1 ? L.posList : null;
  if (PL) {
    if (PL.some(p => (p.sheet != null ? wb.sheetIndex(String(p.sheet).trim()) : home) !== ti)) fail('`to`: hedef hücreler aynı sayfada olmalı');
    if (PL.length !== gets.length) fail('`to`: ' + gets.length + ' sütun getiriliyor ama ' + PL.length + ' hedef hücre yazılmış (' + PL.map(p => X.addr(p.r, p.c)).join(', ') + '); ikisi eşit olmalı ya da yalnız ilk hücreyi yazın (kalanlar yanına gelir)');
  }
  const TR = j => PL ? PL[j].r : tr, TC = j => PL ? PL[j].c : tc + j;
  const sname = wb.sheets[S].name, pre = ti === S ? '' : quoteSheet(sname) + '!';
  const cellRef = (cs === ti ? '' : quoteSheet(wb.sheets[cs].name) + '!') + '$' + X.colName(L.cell.c) + '$' + (L.cell.r + 1);
  if (ti === cs) for (let j = 0; j < gets.length; j++) if (TC(j) === L.cell.c && (TR(j) === L.cell.r || (L.names && TR(j) + 1 === L.cell.r))) fail('`' + L.word + '`: hedef, arama hücresinin üstüne geliyor; başka bir yer yazın (ör. to ' + X.addr(L.cell.r, L.cell.c + 1) + ')');
  const HR = j => L.names ? TR(j) : null, FR = j => L.names ? TR(j) + 1 : TR(j);
  const frow = FR(0);
  // aynı sayfada: hedef aranan tablonun aranan / getirilen sütunlarına düşerse döngüsel başvuru olur
  if (ti === S) for (let j = 0; j < gets.length; j++) { const c = TC(j); if ((c === key || gets.includes(c)) && [HR(j), FR(j)].some(r => r != null && r >= (Ts.hr >= 0 ? Ts.hr : Ts.rows[0]) && r <= Ts.rows[Ts.rows.length - 1])) fail('`' + L.word + '`: hedef ' + X.addr(FR(j), c) + ' aranan tablonun «' + colLabel(Ts, c) + '» sütununda; döngüsel başvuru olur. Tablonun dışında bir hücre yazın (ör. to ' + X.addr(L.cell.r, Math.max(Ts.c1 + 1, L.cell.c + 1)) + ')'); }
  // üzerine yazma denetimi
  const over = [];
  for (let j = 0; j < gets.length; j++) for (const r of (L.names ? [HR(j), FR(j)] : [FR(j)])) { const o = wb.cell(ti, r, TC(j)); if (filled(o)) over.push(X.addr(r, TC(j))); }
  if (over.length && !ctx.opts.overwrite) {
    const info = { message: over.length + ' dolu hücrenin üzerine yazılacak (' + over.slice(0, 6).join(', ') + (over.length > 6 ? '…' : '') + ').', cells: over };
    if (typeof ctx.opts.confirm === 'function') { /* eşzamanlı akışta sorulamaz: çağıran önce sorar */ }
    if (!ctx._lookupOk) { const e = new Error(info.message + ' — onay gerekli'); e.cmd = true; e.needConfirm = true; e.info = info; throw e; }
  }
  const kL = X.colName(key), sameS = ti === S;
  const hst = Ts.hr >= 0 ? copyStyle(wb.cell(S, Ts.hr, Ts.cols[0].index)) : { b: true };
  // by yazılmadıysa değer anahtar sütunda yoksa öteki sütunlarda da aranır (önce metin sütunları; en çok 4 ek sütun); hedef sütunlar dışarıda
  const tset = new Set(gets.map((g, j) => TC(j)));
  const alt = L.by != null ? [] : Tk.cols.map(c => c.index).filter(c => c !== key && !(ti === S && tset.has(c)))
    .map((c, i) => ({ c, i, num: numericCol(wb, S, c, Ts.rows).num })).sort((a, b) => (a.num - b.num) || (a.i - b.i)).slice(0, 4).map(o => o.c);
  const kRng = c => pre + lkRange(wb, S, Ts, c, sameS);
  let mx = alt.length ? alt.slice().reverse().reduce((acc, c) => acc == null ? 'MATCH(' + cellRef + ',' + kRng(c) + ',0)' : 'IFERROR(MATCH(' + cellRef + ',' + kRng(c) + ',0),' + acc + ')', null) : null;
  mx = 'IFERROR(MATCH(' + cellRef + ',' + kRng(key) + ',0),' + (mx ? 'IFERROR(MATCH(TRIM(' + cellRef + '),' + kRng(key) + ',0),' + mx + ')' : 'MATCH(TRIM(' + cellRef + '),' + kRng(key) + ',0)') + ')';
  gets.forEach((g, j) => {
    const f = 'IFERROR(INDEX(' + pre + lkRange(wb, S, Ts, g, sameS) + ',' + mx + '),"")';
    wb.patchCell(ti, FR(j), TC(j), { f, v: null });
    const nf = wb.numFmt ? wb.numFmt(S, Ts.rows[0], g) : null; if (nf && nf !== 'General') wb.setStyle(ti, FR(j), TC(j), { nf });
    if (L.names) { wb.patchCell(ti, HR(j), TC(j), { v: L.names[j], f: null }); if (hst) wb.setStyle(ti, HR(j), TC(j), Object.assign({}, hst, { nf: null })); }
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
  let dup = 0; if (cur !== '') { const kv = wb.value(cs, L.cell.r, L.cell.c); for (const r of Ts.rows) if (lkSame(wb.value(S, r, key), kv)) dup++; if (!dup && alt.some(c => Ts.rows.some(r => lkSame(wb.value(S, r, c), kv)))) dup = 1; }
  const rng = PL ? gets.map((g, j) => X.addr(FR(j), TC(j))).join(', ') : X.addr(frow, tc) + (gets.length > 1 ? ':' + X.addr(frow, tc + gets.length - 1) : '');
  res.messages.push(X.addr(L.cell.r, L.cell.c) + ' arama kutusu oldu: yazılan değer «' + sname + '» sayfasının «' + kName + '» sütununda aranır; ' + gets.map(g => colLabel(Ts, g)).join(', ') + ' → ' + (ti !== home ? '«' + wb.sheets[ti].name + '» ' : '') + rng + ' (canlı formül).' +
    (alt.length ? ' Orada yoksa ' + alt.map(c => '«' + colLabel(Ts, c) + '»').join(', ') + ' sütun' + (alt.length > 1 ? 'larına' : 'una') + ' da bakılır; yalnız bir sütunda aramak için: by <sütun adı>.' : '') + ' Büyük / küçük harf fark etmez.' +
    (cur === '' ? ' ' + X.addr(L.cell.r, L.cell.c) + ' şu an boş: aranacak değeri yazın.' : dup > 1 ? ' «' + cur + '» ' + dup + ' satırda var; ilki getirilir.' : dup === 0 ? ' «' + cur + '» bulunamadı (sonuç boş).' : '') + listNote);
  res.steps.push({ kind: 'lookup', sheet: wb.sheets[ti].name, cell: X.addr(L.cell.r, L.cell.c), range: rng, cells: gets.map((g, j) => [FR(j), TC(j)]), count: 0, rows: [] });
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
    if (kind === 'graph' && i === 0) {
      // koşuldan sonra yazılan başlık / boyut / konum da grafiğindir: add graph x A y C if C > 100 name Pay size 6x14 to H2
      // (koşulun içindeki `Ad == "Ali"` gibi sütun adları sayılmaz: önünde değer, ardında karşılaştırma olmayan sözcük aranır)
      const end0 = j; let hit = false;
      for (let k = j; k < tk.length; k++) {
        const q = tk[k], pv = tk[k - 1], nq = tk[k + 1], fq = q.t === 'id' ? fold(q.v) : '';
        if (q.t === 'id' && kwOf(q) === 'then') break;
        if (q.t !== 'id' || !nq || nq.t === 'op' || !pv || pv.t === 'op' || (pv.t === 'id' && (kwOf(pv) || ['and', 'or', 'not', 've', 'veya', 'degil'].includes(fold(pv.v))))) continue;
        if (k === end0 && !hit) continue;   // grafiğin hemen ardı: olağan sıra, yukarıda zaten denendi
        if (!((NAMEW.has(fq) && !ex.title) || (SIZE_W.has(fq) && !ex.size) || (kwOf(q) === 'to' && !ex.pos))) continue;
        const e0 = errs.length, p0 = ex.parts.length; j = k; runParts();
        if (j > k && errs.length === e0) { ex.blank.push([tk[k].s, tk[j - 1].e]); k = j - 1; hit = true; } else { errs.length = e0; ex.parts.length = p0; }
      }
      j = end0;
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
  purple: '#7c3aed', mor: '#7c3aed', pink: '#db2777', pembe: '#db2777', gray: '#64748b', grey: '#64748b', gri: '#64748b', black: '#111827', siyah: '#111827', cyan: '#0891b2', turkuaz: '#0891b2', brown: '#92400e', kahverengi: '#92400e', kahve: '#92400e' };
// renk ölçeğinin koyu ucu (üstündeki siyah yazı okunur kalsın diye GCOLORS'tan açık)
const SCALE_COLORS = { blue: '#5a8ac6', mavi: '#5a8ac6', green: '#63be7b', yesil: '#63be7b', red: '#f8696b', kirmizi: '#f8696b', yellow: '#ffeb84', sari: '#ffeb84', orange: '#f7a35c', turuncu: '#f7a35c',
  purple: '#9b7fd1', mor: '#9b7fd1', pink: '#ee82b4', pembe: '#ee82b4', gray: '#9aa3ad', grey: '#9aa3ad', gri: '#9aa3ad', cyan: '#4fb6c9', turkuaz: '#4fb6c9', white: '#ffffff', beyaz: '#ffffff', brown: '#b98b5e', kahverengi: '#b98b5e', kahve: '#b98b5e' };
// veri çubuğu renkleri (Excel'in hazır çubuk renkleri)
const BAR_COLORS = { blue: '#4f8ef7', mavi: '#4f8ef7', green: '#63c384', yesil: '#63c384', red: '#ff555a', kirmizi: '#ff555a', orange: '#ffb628', turuncu: '#ffb628', yellow: '#f2c811', sari: '#f2c811',
  purple: '#9b59d0', mor: '#9b59d0', pink: '#ee6fa9', pembe: '#ee6fa9', cyan: '#008aef', turkuaz: '#22b8cf', gray: '#8a94a3', grey: '#8a94a3', gri: '#8a94a3', brown: '#b5651d', kahverengi: '#b5651d', kahve: '#b5651d' };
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
// ================= Değer listesi: `add gemi, uçak, vapur to F name UZAK` =================
// Komutta yazılan sabit değerler hedefe sırayla (satır satır) yazılır. Ayırma kuralı: virgül VARSA virgül ayırır (aradaki boşluklu
// sözcükler tek değer: kara yolu, gemi); virgül YOKSA boşluk ayırır (gemi uçak vapur); tırnak her zaman tek değer ("kara yolu").
// Sütun mu değer mi kararı çalıştırırken verilir (tablonun başlığı / tek BÜYÜK harf → sütun; bkz. execValues).
const VAL_HEAD = { add: 'add', ekle: 'add', append: 'add', set: 'set', yerlestir: 'set', koy: 'set', list: 'list', listele: 'list', goster: 'list', copy: 'list', kopyala: 'list', get: 'list', al: 'list', getir: 'list' };
const VAL_IN = new Set(['in', 'on']);
function vChunks(src) {
  // sözcük / tırnaklı metin / virgül parçaları (konumlu). Sözcük içindeki kesme işareti (Ali'nin) tırnak sayılmaz;
  // rakamlar arasındaki virgül sayının parçasıdır (12,5 · 1.250,50), sayı olmayan "5,10,15" ise üç parçaya ayrılır.
  const out = []; let i = 0; const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '"' || ch === "'") {
      let j = i + 1, s = '';
      while (j < n && src[j] !== ch) { if (src[j] === '\\' && j + 1 < n) { s += src[j + 1]; j += 2; continue; } s += src[j++]; }
      if (j >= n) return null;
      out.push({ q: true, v: s, s: i, e: j + 1 }); i = j + 1; continue;
    }
    if (ch === ',') { out.push({ comma: true, s: i, e: i + 1 }); i++; continue; }
    let j = i;
    while (j < n && !/\s/.test(src[j]) && !(src[j] === ',' && !(/\d/.test(src[j - 1] || '') && /\d/.test(src[j + 1] || '')))) j++;
    const w = src.slice(i, j);
    if (w.includes(',') && X.parseNumLoose(w) == null) { let p = i; for (const part of w.split(',')) { if (part) out.push({ w: true, v: part, s: p, e: p + part.length }); p += part.length; if (p < j) { out.push({ comma: true, s: p, e: p + 1 }); p++; } } }
    else out.push({ w: true, v: w, s: i, e: j });
    i = j;
  }
  return out;
}
function valItem(x, v, s, e) {
  if (x && x.q) return { v: x.v, quoted: true, kind: 'str', s, e };
  if (/^\d/.test(v)) { const d = X.parseDateLoose(v); if (d && !d.time) return { v, kind: 'date', serial: d.v, s, e }; }
  if (/\d/.test(v)) { const n = X.parseNumLoose(v); if (n != null) return { v, kind: 'num', num: n, s, e }; }
  return { v, kind: 'word', s, e };
}
function extractValues(src) {
  const C = vChunks(src); if (!C) return null;
  const fw = x => x && x.w ? fold(x.v) : '';
  const isColorW = x => !!x && x.w && (Object.prototype.hasOwnProperty.call(COLORS, fold(x.v)) || /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(x.v));
  for (let h = 0; h < C.length; h++) {
    const H = C[h]; if (!H.w) continue;
    const head = VAL_HEAD[fold(H.v)]; if (!head) continue;
    const nx = C[h + 1], pv = C[h - 1];
    if (!nx || nx.comma || KW[fw(nx)] === 'to') continue;
    if (head === 'add' && (GRAPH_W.has(fw(nx)) || PIC_W.has(fw(nx)) || (Object.prototype.hasOwnProperty.call(GTYPES, fw(nx)) && GRAPH_W.has(fw(C[h + 2]))) || (nx.w && fold(H.v) === 'add' && extraTypo(nx.v)))) continue;
    if (head === 'set' && pv && (pv.comma || ['list', 'copy', 'only', 'wot', 'sort', 'unique'].includes(KW[fw(pv)] || ''))) continue;
    const got = []; let k = h + 1, stopKind = null;
    for (; k < C.length; k++) {
      const x = C[k];
      if (x.w) {
        const f = fold(x.v), n1 = C[k + 1], hasNext = !!n1 && !n1.comma, items = got.some(g => !g.comma);
        if (KW[f] === 'to') { stopKind = 'to'; break; }
        if (NAMEW.has(f) && items && hasNext) { stopKind = 'name'; break; }
        if (KW[f] === 'color' && isColorW(n1)) { stopKind = 'color'; break; }
        if ((VAL_IN.has(f) || FROM_W.has(f)) && hasNext && items) { stopKind = 'in'; break; }
        if (((KW[f] && CANON.has(f)) || f === 'eger') && hasNext && KW[fw(n1)] !== 'to') { stopKind = 'kw'; break; }
      }
      got.push(x);
    }
    while (got.length && got[got.length - 1].comma) got.pop();
    const parts = got.filter(g => !g.comma);
    if (!parts.length) continue;
    // değerler: virgül varsa virgül ayırır, yoksa boşluk
    const items = [];
    if (got.some(g => g.comma)) {
      let grp = [];
      const flush = () => {
        if (!grp.length) return;
        if (grp.length === 1 || grp.some(g => g.q)) grp.forEach(g => items.push(valItem(g, g.v, g.s, g.e)));
        else { const a = grp[0], z = grp[grp.length - 1]; items.push(valItem(null, src.slice(a.s, z.e).replace(/\s+/g, ' '), a.s, z.e)); }
        grp = [];
      };
      for (const g of got) { if (g.comma) flush(); else grp.push(g); }
      flush();
    } else parts.forEach(g => items.push(valItem(g, g.v, g.s, g.e)));
    const hasTo = C.slice(k).some(x => x.w && KW[fold(x.v)] === 'to');
    // eski anlamlar korunur: `append Sayfa2` · `append Sayfa2 choose Ürün` · `set H list …` · `list Ad to K` (sütun)
    if (head === 'add' && !hasTo && (items.length < 2 || stopKind === 'kw' || items.some(x => !x.quoted && KW[fold(x.v)]))) continue;
    if (head === 'set' && !hasTo) continue;
    if (head === 'list' && items.some(x => x.kind === 'word')) continue;
    const segE = got[got.length - 1].e;
    let rest = src.slice(0, H.s) + ' '.repeat(segE - H.s) + src.slice(segE), sheet = null, inSpan = null;
    // `in Sayfa2` / `on Sayfa2`: hedef sayfa (to A in Sayfa2 = to Sayfa2!A)
    for (let q = k; q < C.length - 1; q++) {
      if (!(C[q].w && VAL_IN.has(fold(C[q].v)))) continue;
      const a = C[q + 1]; if (!(a.q || a.w)) continue;
      sheet = a.v; inSpan = { word: C[q].v, s: C[q].s, e: a.e };
      rest = rest.slice(0, C[q].s) + ' '.repeat(a.e - C[q].s) + rest.slice(a.e); break;
    }
    return { head, word: H.v, s: H.s, e: segE, items, rest, sheet, inSpan };
  }
  return null;
}
// `same row` (eşanlamlı: same rows · aynı satır(a) · karşısına · yanına · beside): kaynak satır kaçsa hedefte de o satıra yazılır
const SAME_1 = new Set(['karsisina', 'yanina', 'beside']), SAME_A = new Set(['same', 'ayni']), SAME_B = new Set(['row', 'rows', 'satir', 'satira', 'satirlar', 'satirlara', 'satirina', 'satirlarina']);
function extractSameRow(src) {
  const C = vChunks(src); if (!C) return null;
  for (let k = 0; k < C.length; k++) {
    const x = C[k]; if (!x.w) continue; const f = fold(x.v);
    let a = null;
    if (SAME_1.has(f)) a = { s: x.s, e: x.e };
    else if (SAME_A.has(f) && C[k + 1] && C[k + 1].w && SAME_B.has(fold(C[k + 1].v))) a = { s: x.s, e: C[k + 1].e };
    if (a) return { s: a.s, e: a.e, word: src.slice(a.s, a.e), rest: src.slice(0, a.s) + ' '.repeat(a.e - a.s) + src.slice(a.e) };
  }
  return null;
}
// `live` / `canlı`: boyama komutunu canlı kurala çevirir (adımın sonunda ya da adımda renk sözcüğü varken)
function extractLive(src) {
  const C = vChunks(src); if (!C) return null;
  const words = C.filter(x => x.w), hasColor = words.some(x => KW[fold(x.v)] === 'color');
  for (let k = 0; k < C.length; k++) {
    const x = C[k]; if (!x.w || !LIVE_W.has(fold(x.v))) continue;
    if (!hasColor && x !== words[words.length - 1] && !words.some(w => KW[fold(w.v)] === 'to' || KW[fold(w.v)] === 'new')) continue;
    return { s: x.s, e: x.e, word: x.v, rest: src.slice(0, x.s) + ' '.repeat(x.e - x.s) + src.slice(x.e) };
  }
  return null;
}
// ================= except / hariç: `all color green except A5` · `clear C except rows 3` · `list all to K except A` =================
// Öğeler: hücre (A5) · aralık (A5:B7) · satır (rows 3 · rows 3:5) · sütun (A · Fiyat); virgül / and / ve ile çoğaltılır.
// ================= Biçim sözcükleri: hizalama + yazı biçimi (03.12.2026) =================
// Yatay: center / left / right (ortala · sola yasla · sağa yasla) · dikey: middle / top / bottom (dikey ortala · üste / alta yasla) · ikisi: center both / tam ortala
// Yazı: bold / italic / underline (kalın · italik · altı çizili); kaldırma: unbold · not bold · no italic · kalın kaldır · italiği kaldır · altı çizgisini kaldır
// normal = hizalama + kalın / italik / altı çizgi temizlenir (renk, sayı biçimi, kenarlık yerinde) · plain / regular = yalnız kalın / italik / altı çizgi
// align B auto / default / normal = yalnız hizalama otomatik (vertical auto: yalnız dikey).
// Sözcükler adımın neresinde yazılırsa yazılsın ayıklanır (aynı uzunlukta boşlukla örtülür, konumlar korunur); kalan olağan komut çözülür ve biçim
// o adımın yazdığı / boyadığı hücrelere uygulanır. Yalnız hedef kaldıysa (center B · make A1:C5 right · başlıkları ortala) biçim tek başına iştir.
const FMT_H = { center: 'center', centre: 'center', centered: 'center', centred: 'center', ortala: 'center', ortalayin: 'center', ortali: 'center', ortalanmis: 'center', ortalansin: 'center', ortaya: 'center', left: 'left', sola: 'left', right: 'right', saga: 'right' };
const FMT_H2 = { sag: 'right', sol: 'left', orta: 'center' };   // yalnız yasla / hizala ile: sağ yasla
const FMT_V = { middle: 'middle', vcenter: 'middle', vmiddle: 'middle', top: 'top', uste: 'top', bottom: 'bottom', alta: 'bottom' };
const FMT_F = { bold: ['b', 1], bolded: ['b', 1], kalin: ['b', 1], italic: ['i', 1], italics: ['i', 1], italicize: ['i', 1], italicized: ['i', 1], italik: ['i', 1], egik: ['i', 1],
  underline: ['u', 1], underlined: ['u', 1], unbold: ['b', 0], unbolded: ['b', 0], unitalic: ['i', 0], ununderline: ['u', 0], ununderlined: ['u', 0] };
const FMT_FACC = { kalini: 'b', kalinligi: 'b', kalinligini: 'b', italigi: 'i', italigini: 'i', italikligi: 'i', italikligini: 'i', egikligi: 'i', egikligini: 'i' };   // yalnız «kaldır» ile: kalını kaldır
const FMT_PRENEG = new Set(['not', 'no', 'non', 'remove']), FMT_POSTNEG = new Set(['kaldir', 'degil', 'olmasin', 'off']);
const FMT_ALIGNV = new Set(['align', 'aligned', 'alignment', 'hizala', 'hizalayin', 'hizali', 'hizalanmis', 'hizalansin', 'yasla', 'yaslayin', 'yasli', 'yaslanmis', 'yaslansin', 'dayali', 'dayala']);
const FMT_DIR = { vertical: 'v', vertically: 'v', dikey: 'v', dikeyde: 'v', horizontal: 'h', horizontally: 'h', yatay: 'h', yatayda: 'h' };
const FMT_RESET = { normal: 'normal', normale: 'normal', plain: 'plain', regular: 'plain' };
const FMT_AUTO = new Set(['auto', 'automatic', 'default', 'general', 'otomatik', 'varsayilan', 'genel']);
const FMT_HEAD = new Set(['header', 'headers', 'basliklar', 'basliklari', 'basliklarini', 'basligi', 'basligini']);
const FMT_FILL = new Set(['text', 'texts', 'font', 'yazi', 'yaziyi', 'yazilari', 'yazilarini', 'metin', 'metni', 'metinleri', 'icerik', 'icerigi', 'column', 'columns', 'col', 'sutun', 'sutunu', 'sutununu', 'sutunlari', 'sutunlarini', 'kolon', 'kolonu', 'kolonunu', 'cell', 'cells', 'hucre', 'hucreyi', 'hucreleri', 'hucrelerini', 'range', 'aralik', 'araligi', 'araligini']);
const FMT_LEAD = new Set(['make', 'do', 'set', 'turn', 'format', 'please', 'yap', 'bicimle', 'bicimlendir']), FMT_TRAIL = new Set(['yap', 'yapin', 'yapiniz', 'et', 'olsun', 'olsunlar', 'dondur']);
const FMT_JUST = new Set(['justify', 'justified', 'justification']);
const FMT_BLOCKPREV = new Set(['to', 'into', 'onto', 'from', 'in', 'on', 'at', 'kaynak', 'name', 'named', 'called', 'ad', 'adi', 'isim', 'baslik', 'list', 'get', 'getir', 'al', 'copy', 'kopyala', 'sum', 'topla', 'avg', 'average', 'ortalama', 'count', 'say', 'min', 'max', 'sort', 'sirala', 'by', 'if', 'eger', 'when', 'olunca', 'listele', 'goster', 'show', 'unique', 'apply', 'with', 'link', 'as', 'olarak']);
const FMT_ALLOWKW = new Set(['if', 'rows', 'all', 'wot']);   // biçim tek başına işken kalan parçada olabilecek anahtar kelimeler (koşul, satır, hariç)
const FMT_TR = { ha: { center: 'ortalandı', left: 'sola yaslandı', right: 'sağa yaslandı' }, va: { middle: 'dikeyde ortalandı', top: 'üste yaslandı', bottom: 'alta yaslandı' } };
const hasP = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const fmtIsWord = f => hasP(FMT_H, f) || hasP(FMT_V, f) || hasP(FMT_F, f) || FMT_ALIGNV.has(f) || hasP(FMT_DIR, f) || hasP(FMT_RESET, f) || FMT_JUST.has(f) || f === 'alti' || f === 'altini' || f === 'alt' || hasP(FMT_FACC, f) || hasP(FMT_H2, f);
function fmtToks(m) {
  const out = []; const re = /([\p{L}_][\p{L}\p{N}_]*)|(\d+(?:[.,]\d+)?)|(==|!=|<>|<=|>=|->|[^\s\p{L}\p{N}_])/gu; let x;
  while ((x = re.exec(m))) out.push({ t: x[1] ? 'w' : x[2] ? 'n' : 'o', v: x[0], f: x[1] ? fold(x[1]) : x[0], s: x.index, e: x.index + x[0].length });
  return out;
}
// çalışırken (run / isCommand) sayfalardaki tek sözcüklü başlık adları + satırda `name X` ile verilen adlar (fold): biçim sözcüğüyle aynı adlı sütun
// (Right · Top · Normal · Ad) biçim sayılmaz. Önce başlık adı olan bütün sözcükler sütun sayılır; hiç biçim kalmazsa yalnız zayıf (yön / normal)
// sözcükler sütun sayılır (Bold adlı sütunda «bold B» yine kalın yapar). Parse kitapsız çağrılınca (yazım rengi) null.
let FMT_HEADS = null;
const FMT_WEAK = new Set(['left', 'right', 'top', 'bottom', 'middle', 'normal', 'normale', 'plain', 'regular', 'auto', 'automatic', 'default', 'general', 'otomatik', 'varsayilan', 'genel', 'sol', 'sag', 'orta', 'sola', 'saga', 'uste', 'alta']);
const FMT_NAMEW = new Set(['name', 'named', 'called', 'ad', 'adi', 'isim', 'baslik']);
function fmtHeads(wb, line) {
  // biçim sözcüğü (ya da başlık / yazı dolgusu) geçmeyen satırda başlıklar okunmaz (hücreye her yazışta isCommand çağrılır)
  if (!fmtToks(String(line || '')).some(t => t.t === 'w' && (fmtIsWord(t.f) || FMT_HEAD.has(t.f) || FMT_FILL.has(t.f) || FMT_AUTO.has(t.f) || t.f === 'baslik'))) return null;
  const H = new Set();
  try {
    for (let i = 0; i < wb.sheets.length; i++) { const T = table(wb, i); for (const c of T.cols) { const h = c.header != null ? String(c.header).trim() : ''; if (h && !/\s/.test(h)) H.add(fold(h)); } }
    // name / named / called her yerde; Türkçe ad / isim / başlık yalnız hedeften sonra (… to K ad Right; «Ad right» = Ad sütununu sağa yasla)
    const L = String(line || ''), re = /(?:^|\s)(name|named|called|ad|ad[ıi]|isim|ba[sş]l[ıi]k)\s+([\p{L}_][\p{L}\p{N}_]*)/giu; let m;
    while ((m = re.exec(L))) if (/^(name|named|called)$/i.test(m[1]) || /(^|\s)(to|into)\s/i.test(L.slice(0, m.index))) H.add(fold(m[2]));
  } catch (e) { /* başlık okunamazsa ayrım yapılmaz */ }
  return H;
}
async function fmtWithHeads(wb, line, fn) { const prev = FMT_HEADS; FMT_HEADS = wb && wb.sheets ? fmtHeads(wb, line) : null; try { return await fn(); } finally { FMT_HEADS = prev; } }
function fmtWithHeadsSync(wb, line, fn) { const prev = FMT_HEADS; FMT_HEADS = wb && wb.sheets ? fmtHeads(wb, line) : null; try { return fn(); } finally { FMT_HEADS = prev; } }
// metindeki biçim sözcükleri: null (yok) · { err, es, ee } · { rest, patch, header, only, items, words, s, e }
// opt.table: adlı tablo komutu (make table X … headers …): başlık sözcüğü yalnız biçim sözcüğünün yanındaysa ayıklanır (header bold), biçim tek başına iş olmaz
function extractFmt(src, opt) {
  const H = FMT_HEADS;
  if (!H || !H.size || !fmtToks(src).some(t => t.t === 'w' && H.has(t.f))) return extractFmtX(src, opt, null);
  const r0 = extractFmtX(src, opt, 0); if (r0 && !r0.err) return r0;
  const r1 = extractFmtX(src, opt, 1); if (r1 && !r1.err) return r1;
  return r0 || r1;
}
function extractFmtX(src, opt, mode) {
  opt = opt || {};
  let m0 = src.replace(/"(?:\\.|[^"\\])*"|`[^`]*`/g, x => '_'.repeat(x.length));
  if (!fmtToks(m0).some(t => t.t === 'w' && (fmtIsWord(t.f) || FMT_HEAD.has(t.f)))) return null;
  // Türkçe ek: B'yi ortala · A1:C5'i sağa yasla · Tutar'ı kalın yap (kesme işaretinden sonraki ek boşlukla örtülür)
  let s1 = src;
  m0 = m0.replace(/([\p{L}\p{N}_:$])'(y?[ıiuü]|n[ıiuü]n?|y?[ae]|[dt][ae]|n[ıiuü])(?![\p{L}\p{N}_'])/gu, (x, a, sfx, i) => { s1 = s1.slice(0, i + 1) + ' '.repeat(x.length - 1) + s1.slice(i + x.length); return a + ' '.repeat(x.length - 1); });
  const M = m0.replace(/'(?:\\.|[^'\\])*'/g, x => '_'.repeat(x.length));
  const W = fmtToks(M), n = W.length;
  const wf = k => W[k] && W[k].t === 'w' ? W[k].f : '';
  const hasMove = W.some(t => t.t === 'w' && KW[t.f] === 'move'), hasAlignV = W.some(t => t.t === 'w' && FMT_ALIGNV.has(t.f)), hasDir = W.some(t => t.t === 'w' && FMT_DIR[t.f]);
  const lastW = [...W].reverse().find(t => t.t === 'w'), lead = !!W[0] && FMT_LEAD.has(wf(0)), trail = !!lastW && FMT_TRAIL.has(lastW.f);
  const CMPV = /^(==|!=|<>|<=|>=|<|>|=)$/;
  // başlık adı olan sözcük (mode 0: hepsi · mode 1: yalnız zayıf yön / normal sözcükleri) biçim değil sütundur
  // ad metninin içindeki sözcük (list A to K name X right) sütun başvurusu olamaz: orada ayrım yapılmaz
  const nameTail = k => { for (let j = k - 1; j >= 0; j--) { const t = W[j]; if (t.t !== 'w') return false; if (t.f === 'name' || t.f === 'named' || t.f === 'called') return true; if (KW[t.f] || t.f === 'to') return false; } return false; };
  const hdrSkip = k => mode != null && !!W[k] && W[k].t === 'w' && FMT_HEADS.has(W[k].f) && (mode === 0 || FMT_WEAK.has(W[k].f)) && !nameTail(k);
  // adımın ilk sözcüğü mü (önünde yalnız make / please / yap)
  const firstAt = k => { for (let j = 0; j < k; j++) if (!(W[j].t === 'w' && FMT_LEAD.has(W[j].f))) return false; return true; };
  const blocked = k => {
    const p = W[k - 1], q = W[k + 1];
    // ad / name / başlık: ardından gelen başlık metnidir (… to K name Right). Adımın başındaysa (Ad center · başlık ortala) ya da
    // sütun adıysa ve önünde hedef yoksa (color green Ad center · count Ad center) ad sözcüğü değildir
    if (p && p.t === 'w' && FMT_BLOCKPREV.has(p.f)) {
      if (!FMT_NAMEW.has(p.f)) return true;
      const tgtBefore = W.slice(0, k - 1).some(t => (t.t === 'w' && (t.f === 'to' || t.f === 'into' || t.f === 'new')) || (t.t === 'o' && t.v === '->'));
      if (!(firstAt(k - 1) || (FMT_HEADS && FMT_HEADS.has(p.f) && !tgtBefore))) return true;
    }
    if (p && p.t === 'o' && (CMPV.test(p.v) || p.v === '!' || p.v === '.')) return true;
    if (q && q.t === 'o' && (CMPV.test(q.v) || ['(', '!', ':', '.', '['].includes(q.v))) return true;
    return false;
  };
  const items = [], used = new Set();
  const push = (k1, k2, it) => { for (let j = k1; j <= k2; j++) used.add(j); items.push(Object.assign(it, { s: W[k1].s, e: W[k2].e, k1, k2 })); return it; };
  // yazı biçimi + olumsuz: not bold · no italic · remove underline · kalın değil · kalın kaldır · bold off
  const fontAt = (k, key, on, k2) => {
    let a = k, b = k2 == null ? k : k2;
    if (on && W[a - 1] && W[a - 1].t === 'w' && FMT_PRENEG.has(W[a - 1].f) && !used.has(a - 1)) { a--; on = 0; }
    if (on && W[b + 1] && W[b + 1].t === 'w' && FMT_POSTNEG.has(W[b + 1].f)) { b++; on = 0; }
    return push(a, b, { k: 'f', key, on });
  };
  // 1. kesin sözcükler
  for (let k = 0; k < n; k++) {
    const t = W[k]; if (t.t !== 'w' || used.has(k) || hdrSkip(k)) continue;
    const f = t.f, f1 = wf(k + 1), f2 = wf(k + 2);
    if ((f === 'alti' || f === 'alt' || f === 'altini') && (f1 === 'cizgisini' || f1 === 'cizgiyi' || f1 === 'cizgileri' || f1 === 'cizgisi') && f2 === 'kaldir') { push(k, k + 2, { k: 'f', key: 'u', on: 0 }); continue; }
    if ((f === 'alti' || f === 'alt') && f1 === 'cizgisiz') { push(k, k + 1, { k: 'f', key: 'u', on: 0 }); continue; }
    if ((f === 'alti' && (f1 === 'cizili' || f1 === 'cizgili')) || (f === 'altini' && (f1 === 'ciz' || f1 === 'cizin' || f1 === 'cizgili'))) { if (!blocked(k)) fontAt(k, 'u', 1, k + 1); continue; }
    if (hasP(FMT_FACC, f) && f1 === 'kaldir') { push(k, k + 1, { k: 'f', key: FMT_FACC[f], on: 0 }); continue; }
    if (f === 'tam' && FMT_H[f1] === 'center') { push(k, k + 1, { k: 'both' }); continue; }
    if (hasP(FMT_H2, f) && FMT_ALIGNV.has(f1) && !hasMove) { push(k, k, { k: 'h', v: FMT_H2[f] }); continue; }
    // align B to the center · align text to the left (to / at hizalama fiiliyle hedef değil yöndür)
    if ((f === 'to' || f === 'at') && hasAlignV && !hasMove) { const j = f1 === 'the' ? k + 2 : k + 1, g = wf(j); if (FMT_H[g] || FMT_V[g]) { push(k, j, FMT_H[g] ? { k: 'h', v: FMT_H[g] } : { k: 'v', v: FMT_V[g] }); k = j; continue; } }
    if (blocked(k)) continue;
    if (hasP(FMT_F, f)) { fontAt(k, FMT_F[f][0], FMT_F[f][1]); continue; }
    if (FMT_H[f] === 'center' || (FMT_H[f] && f !== 'left' && f !== 'right' && !hasMove)) {
      const it = push(k, k, { k: 'h', v: FMT_H[f] });
      if (FMT_H[f] === 'center' && f1 === 'both') { it.k = 'both'; used.add(k + 1); it.e = W[k + 1].e; it.k2 = k + 1; }
      else if (FMT_H[f] === 'center' && wf(k - 1) === 'both' && !used.has(k - 1)) { it.k = 'both'; used.add(k - 1); it.s = W[k - 1].s; it.k1 = k - 1; }
      continue;
    }
    if (FMT_V[f] === 'middle') { push(k, k, { k: 'v', v: 'middle' }); continue; }
    if (FMT_JUST.has(f)) { push(k, k, { k: 'just' }); continue; }
  }
  const ctxOk = items.length > 0 || hasAlignV || hasDir || lead || trail;
  // komutsuz adım (top B · B bottom · normal B · plain A1:C5 if …): yanında başka sözcük / hedef var, komut sözcüğü (list, color, renk …) yok
  const free = k => W.some((t, j) => j !== k && t.t !== 'o') && !W.some((t, j) => j !== k && t.t === 'w' && !fmtIsWord(t.f) && !FMT_LEAD.has(t.f) && !FMT_TRAIL.has(t.f)
    && !(FMT_HEADS && FMT_HEADS.has(t.f)) && ((KW[t.f] && !FMT_ALLOWKW.has(KW[t.f])) || hasP(COLORS, t.f) || (W[j + 1] && W[j + 1].t === 'o' && W[j + 1].v === '(')));
  const numAt = j => !!W[j] && (W[j].t === 'n' || (W[j].t === 'o' && W[j].v === '%'));
  // 2. bağlama göre: left / right (move'da yön) · top / bottom (sayıyla süzgeç: top 3) · üste / alta · normal / plain · auto
  for (let k = 0; k < n; k++) {
    const t = W[k]; if (t.t !== 'w' || used.has(k) || blocked(k) || hdrSkip(k)) continue;
    const f = t.f, q = W[k + 1], pv = wf(k - 1);
    if ((f === 'left' || f === 'right') && !hasMove) { push(k, k, { k: 'h', v: f }); continue; }
    if ((f === 'top' || f === 'bottom') && !hasMove && !numAt(k + 1) && pv !== 'the' && (ctxOk || (free(k) && !numAt(k + 2) && !numAt(k - 1)))) { push(k, k, { k: 'v', v: f }); continue; }
    if ((f === 'uste' || f === 'alta') && !hasMove && (hasAlignV || hasDir)) { push(k, k, { k: 'v', v: FMT_V[f] }); continue; }
    if (hasP(FMT_RESET, f) && (ctxOk || (q && q.t === 'w' && FMT_TRAIL.has(q.f)) || free(k))) { push(k, k, { k: 'reset', v: FMT_RESET[f] }); continue; }
    if (FMT_AUTO.has(f) && (hasAlignV || hasDir)) { push(k, k, { k: 'auto' }); continue; }
  }
  const E = (msg, it) => ({ err: msg, es: it ? it.s : 0, ee: it ? it.e : src.length });
  const word = it => src.slice(it.s, it.e);
  const askDir = it => E(`\`${word(it)}\`: hangi yöne? Yatay: left · center · right (sola yasla · ortala · sağa yasla), dikey: top · middle · bottom, ya da auto (ör. align B center · align A1:C5 right · align B middle)`, it);
  if (!items.length) {
    const k = W.findIndex(t => t.t === 'w' && FMT_ALIGNV.has(t.f)), kd = W.findIndex(t => t.t === 'w' && FMT_DIR[t.f]);
    if (k >= 0 && !blocked(k) && !hasMove && !opt.table && W.filter(t => t.t === 'w').length <= 6) return askDir(W[k]);
    if (kd >= 0 && !blocked(kd) && !hasMove && !opt.table && W.filter(t => t.t === 'w').length <= 6) return E(`\`${src.slice(W[kd].s, W[kd].e)}\`: hangi hizalama? ${FMT_DIR[W[kd].f] === 'v' ? 'dikey: top · middle · bottom (ör. align B vertical center · dikey ortala B)' : 'yatay: left · center · right (ör. yatay ortala B)'}`, W[kd]);
    return null;
  }
  // 3. dolgu: align / hizala / yasla · vertical / dikey · text / yazı · column / sütun · başlık (satırı)
  for (let k = 0; k < n; k++) {
    const t = W[k]; if (t.t !== 'w' || used.has(k)) continue;
    const f = t.f, pv = wf(k - 1);
    if (FMT_ALIGNV.has(f)) { push(k, k, { k: 'verb' }); continue; }
    if (FMT_DIR[f]) { push(k, k, { k: 'dir', v: FMT_DIR[f] }); continue; }
    if (hdrSkip(k)) continue;
    // adlı tablo kurarken / düzenlerken başlık: yalnız biçim sözcüğünün yanında (make table X 3x3 header bold · bold header); header red = tablonun başlık rengi
    if (opt.table) {
      const fmtAt = j => items.some(x => x.k1 <= j && j <= x.k2 && x.k !== 'verb' && x.k !== 'fill' && x.k !== 'head');
      const colW = g => hasP(COLORS, g) || /^(colou?r|renk|rengi)$/.test(g);
      if ((FMT_HEAD.has(f) || f === 'baslik') && (fmtAt(k + 1) || (fmtAt(k - 1) && !colW(wf(k + 1))))) push(k, k, { k: 'head' });
      continue;
    }
    if (blocked(k) || hasP(COLORS, pv)) continue;
    if ((f === 'baslik' || f === 'title' || f === 'header') && /^(satiri|satirini|satir|row)$/.test(wf(k + 1))) { push(k, k + 1, { k: 'head' }); continue; }
    if (FMT_HEAD.has(f)) { push(k, k, { k: 'head' }); continue; }
    if (f === 'baslik' && firstAt(k)) { push(k, k, { k: 'head' }); continue; }   // başlık ortala · başlık kalın yap
    if (FMT_FILL.has(f)) { push(k, k, { k: 'fill' }); continue; }
    if ((f === 'in' || f === 'of' || f === 'on' || f === 'for') && items.some(x => x.k === 'fill' && x.k2 === k - 1)) { push(k, k, { k: 'fill' }); continue; }   // text in B
  }
  items.sort((a, b) => a.s - b.s);
  const real = items.filter(x => x.k !== 'verb' && x.k !== 'fill' && x.k !== 'head');
  if (!real.length) { const v = items.find(x => x.k === 'verb'); return v && !hasMove && !opt.table ? askDir(v) : null; }
  // yön sözcüğü (vertical / dikey · horizontal / yatay) en yakın hizalamaya bağlanır (önce sonraki, yoksa önceki)
  const AL = x => x.k === 'h' || x.k === 'v' || x.k === 'auto' || x.k === 'both' || x.k === 'reset';
  for (const d of real.filter(x => x.k === 'dir')) {
    const ix = real.indexOf(d), nx = real.slice(ix + 1).find(AL), pv = real.slice(0, ix).reverse().find(AL);
    const tg = nx && !nx.dir ? nx : pv && !pv.dir ? pv : null;
    if (!tg) return E(`\`${word(d)}\`: hangi hizalama? ${d.v === 'v' ? 'dikey: top · middle · bottom (ör. align B vertical center · dikey ortala B)' : 'yatay: left · center · right (ör. align B horizontal center · yatay ortala B)'}`, d);
    tg.dir = d.v;
  }
  const P = {}, seen = {}, hasFont = real.some(x => x.k === 'f');
  const put = (key, v, it) => { if (seen[key] && seen[key].v !== v) return E(`\`${word(seen[key].it)}\` ile \`${word(it)}\` birlikte yazılmış; ${key === 'ha' ? 'tek yatay hizalama seçin (left · center · right)' : key === 'va' ? 'tek dikey hizalama seçin (top · middle · bottom)' : 'ikisinden birini yazın'}`, it); seen[key] = { v, it }; P[key] = v; return null; };
  const reset = real.find(x => x.k === 'reset');
  if (reset) { if (reset.v === 'plain') Object.assign(P, { b: null, i: null, u: null }); else if (hasAlignV && !hasFont) Object.assign(P, { ha: null, va: null }); else Object.assign(P, { ha: null, va: null, b: null, i: null, u: null }); }
  for (const it of real) {
    let e = null;
    if (it.k === 'just') return E(`\`${word(it)}\` (iki yana yaslama) yok; yatay hizalama left · center · right olur`, it);
    if (it.k === 'h') {
      if (it.dir === 'v') { if (it.v !== 'center') return E(`\`${word(it)}\` dikey hizalama değil; dikey: top · middle · bottom (ör. align B vertical top)`, it); e = put('va', 'middle', it); }
      else e = put('ha', it.v, it);
    } else if (it.k === 'v') {
      if (it.dir === 'h') { if (it.v !== 'middle') return E(`\`${word(it)}\` yatay hizalama değil; yatay: left · center · right`, it); e = put('ha', 'center', it); }
      else e = put('va', it.v, it);
    } else if (it.k === 'both') e = put('ha', 'center', it) || put('va', 'middle', it);
    else if (it.k === 'auto') { if (it.dir !== 'v') e = put('ha', null, it); if (!e && it.dir !== 'h') e = put('va', null, it); }
    else if (it.k === 'f') e = put(it.key, it.on ? 1 : null, it);
    if (e) return e;
  }
  // ayıklanan parçalar + aralarındaki ayraçlar (bold, italic and center · kalın ve italik) boşlukla örtülür
  const blank = items.map(x => [x.s, x.e]);
  const fmtK = new Set(); items.forEach(x => { for (let j = x.k1; j <= x.k2; j++) fmtK.add(j); });
  const isSep = k => !!W[k] && ((W[k].t === 'o' && (W[k].v === ',' || W[k].v === '&' || W[k].v === '+')) || (W[k].t === 'w' && (W[k].f === 'and' || W[k].f === 've' || W[k].f === 'ile')));
  const allFmtAfter = k => { for (let j = k + 1; j < n; j++) if (!fmtK.has(j) && !(W[j].t === 'w' && FMT_TRAIL.has(W[j].f))) return false; return true; };
  for (let k = 0; k < n; k++) {
    if (!isSep(k) || fmtK.has(k)) continue;
    const a = fmtK.has(k - 1), b = fmtK.has(k + 1);
    if ((a && b) || (a && allFmtAfter(k)) || (b && allFmtAfter(k))) { blank.push([W[k].s, W[k].e]); fmtK.add(k); }
  }
  // biçim tek başına mı (center B · make A2 left · ortala B · başlıkları ortala · them · if …)
  const restIdx = []; for (let k = 0; k < n; k++) if (!fmtK.has(k)) restIdx.push(k);
  let a0 = 0, b0 = restIdx.length;
  while (a0 < b0 && W[restIdx[a0]].t === 'w' && FMT_LEAD.has(W[restIdx[a0]].f)) a0++;
  while (b0 > a0 && W[restIdx[b0 - 1]].t === 'w' && FMT_TRAIL.has(W[restIdx[b0 - 1]].f)) b0--;
  const only = !opt.table && !restIdx.slice(a0, b0).some(k => { const t = W[k]; if (t.t === 'o' && t.v === '#') return true; if (t.t !== 'w') return false; const call = !!(W[k + 1] && W[k + 1].t === 'o' && W[k + 1].v === '('); if (FMT_HEADS && FMT_HEADS.has(t.f) && !call) return false; const kw = KW[t.f]; if (kw && !FMT_ALLOWKW.has(kw)) return true; if (hasP(COLORS, t.f) || NAMEW.has(t.f) || GRAPH_W.has(t.f) || PIC_W.has(t.f) || LIVE_W.has(t.f) || LOOKUP_W.has(t.f)) return true; return !!(W[k + 1] && W[k + 1].t === 'o' && W[k + 1].v === '('); });
  if (only) { for (let j = 0; j < a0; j++) blank.push([W[restIdx[j]].s, W[restIdx[j]].e]); for (let j = b0; j < restIdx.length; j++) blank.push([W[restIdx[j]].s, W[restIdx[j]].e]); }
  let rest = s1; for (const [a, b] of blank) rest = rest.slice(0, a) + ' '.repeat(b - a) + rest.slice(b);
  const header = items.some(x => x.k === 'head');
  if (only) {
    // satır: row 3 · 3. satır · satır 2-4 → rows 3 · rows 2:4 (tırnak dışında; konum en çok bir iki harf kayar)
    const mk = rest.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`/g, x => '_'.repeat(x.length)), reps = [];
    for (const re of [/(^|\s)(?:rows?|lines?|sat[ıi]r(?:lar)?[ıi]?(?:n[ıi])?)\s+(\d+)(?:\s*(?:-|:|to|ile)\s*(\d+))?(?![\p{L}\p{N}_.:])/giu, /(^|\s)(\d+)(?:\s*\.|st|nd|rd|th)?\s*(?:rows?|lines?|sat[ıi]r(?:lar)?[ıi]?(?:n[ıi])?)(?![\p{L}\p{N}_])/giu]) {
      let x; while ((x = re.exec(mk))) reps.push({ a: x.index + x[1].length, b: x.index + x[0].length, txt: 'rows ' + x[2] + (x[3] ? ':' + x[3] : '') });
    }
    reps.sort((p, q) => q.a - p.a).forEach(r => { const old = r.b - r.a; rest = rest.slice(0, r.a) + (r.txt.length <= old ? r.txt.padEnd(old) : r.txt) + rest.slice(r.b); });
  }
  const show = items.filter(x => x.k !== 'fill' && x.k !== 'head');
  return { rest, patch: P, header, only, items: items.map(x => ({ k: x.k, s: x.s, e: x.e, word: word(x) })), words: show.map(word).join(' '), s: items[0].s, e: items[items.length - 1].e };
}
// biçim yaması → Türkçe açıklama (ileti için)
function fmtDesc(P0) {
  let P = P0;
  const out = [], has = k => hasP(P, k), K5 = ['ha', 'va', 'b', 'i', 'u'];
  if (K5.every(k => has(k) && P[k] == null)) return 'normale döndü (hizalama, kalın, italik, altı çizgi kaldırıldı; renk yerinde)';
  if (K5.every(has)) { out.push('normale döndü'); P = Object.fromEntries(Object.entries(P).filter(([, v]) => v != null)); }
  if (has('ha') && has('va') && P.ha == null && P.va == null) out.push('hizalama otomatik');
  else { if (has('ha')) out.push(P.ha ? FMT_TR.ha[P.ha] : 'yatay hizalama otomatik'); if (has('va')) out.push(P.va ? FMT_TR.va[P.va] : 'dikey hizalama varsayılan'); }
  if (has('b')) out.push(P.b ? 'kalın' : 'kalın kaldırıldı');
  if (has('i')) out.push(P.i ? 'italik' : 'italik kaldırıldı');
  if (has('u')) out.push(P.u ? 'altı çizili' : 'altı çizgi kaldırıldı');
  return out.join(', ');
}
// sütunun dolu hücrelerinin satır aralığı (tablonun dışındaki yazılmış liste için): { r1, r2 } | null
function colFilled(wb, si, c) {
  let r1 = Infinity, r2 = -1; for (const [k, cell] of wb.sheets[si].cells) { if (kc(k) !== c || !filled(cell)) continue; const r = kr(k); if (r < r1) r1 = r; if (r > r2) r2 = r; }
  return r2 < 0 ? null : { r1, r2 };
}
// boyama işinin hücreleri biçim için toplanır (ctx.fmtCells: [si, r, c]); kapsamsız sütun hedefinde başlık da (tablonun dışındaki sütunda dolu kısmı) girer
function fmtCollect(ctx, si, T, cells, cols, scoped) {
  if (!ctx.fmtCells) return;
  for (const [r, c] of cells) ctx.fmtCells.push([si, r, c]);
  if (scoped || !T.cols.length) return;
  for (const c of cols) {
    if (c >= T.c0 && c <= T.c1) { if (T.hr >= 0) ctx.fmtCells.push([si, T.hr, c]); continue; }
    const g = colFilled(ctx.wb, si, c); if (g) for (let r = g.r1; r <= g.r2; r++) ctx.fmtCells.push([si, r, c]);
  }
}
// adımdan sonra biçimi uygula: boyanan (ctx.fmtCells) + yazılan hücreler (kayıtlar; yazılan başlık da) · adlı tablo işinde tablonun tamamı
function fmtAfter(ctx, st, F, itFmt) {
  const wb = ctx.wb, fm = st.fmt, map = new Map();
  const add = (si, r, c) => { if (si < 0 || r < 0 || c < 0) return; const k = si + ':' + r + ':' + c; if (!map.has(k)) map.set(k, [si, r, c]); };
  for (const [si, r, c] of ctx.fmtCells || []) add(si, r, c);
  ctx.fmtCells = null;
  const recs = ctx.res.steps.slice(F.nRec);
  if (st.fmtTbl) {
    const R = st.extras && st.extras.find(x => x.kind === 'table');
    let x = null; try { x = R && R.name ? findTbl(wb, R.name, ctx.si) : null; } catch (e) { x = null; }
    if (!x) { const k = ctx.si, nm = wb.sheets[k].lastTbl; const t = nm && (wb.sheets[k].tables || []).find(q => q.name === nm); if (t) x = { si: k, t }; }
    if (x) { const g = tblSpan(wb.sheets[x.si], x.t), r2 = fm.header ? x.t.r : Math.max(g.r2, x.t.r); for (let r = x.t.r; r <= r2; r++) for (let c = x.t.c; c < x.t.c + x.t.w; c++) add(x.si, r, c); }   // header bold: yalnız başlık satırı
  } else for (const rec of recs) {
    if (!Array.isArray(rec.cells) || !rec.cells.length || !Array.isArray(rec.cells[0])) continue;
    const si = wb.sheetIndex(rec.target || rec.sheet); if (si < 0) continue;
    for (const [r, c] of rec.cells) add(si, r, c);
    // yazılan listenin başlığı da biçimlenir (list A to K center); var olan sütunun altına ekleme (add 5 to B center) başlığa dokunmaz
    if (rec.header != null && rec.kind !== 'color' && !st.appendTo) for (const c of new Set(rec.cells.map(q => q[1]))) add(si, rec.header - 1, c);
  }
  // them = önceki adımın yazdığı liste: başlığı da biçimlenir (then center them)
  if (itFmt && ctx.last && ctx.last.header != null) { const si = wb.sheetIndex(ctx.last.sheet), cs = new Set(ctx.last.cells.map(q => q[1])); for (const [s2, , c] of [...map.values()]) if (s2 === si && cs.has(c)) add(si, ctx.last.header - 1, c); }
  const cells = [...map.values()], desc = fmtDesc(fm.patch);
  // biçim tek başına işse boyamanın «N hücre rengi kaldırıldı» iletisi biçim iletisiyle değişir
  if (st.fmtOnly) for (let k = ctx.res.messages.length - 1; k >= F.nMsg; k--) if (/(?:boyandı|rengi kaldırıldı|Boyanacak (?:hücre|satır) yok)/.test(ctx.res.messages[k])) ctx.res.messages.splice(k, 1);
  if (!cells.length) {
    const sc = [...new Set((st.src || []).filter(x => x.kind === 'col' || x.kind === 'ref').map(x => x.v).concat(Array.isArray(st.sort) ? st.sort.map(x => x.v) : [], st.unique && st.unique.cols ? st.unique.cols : []))].filter(Boolean).join(', ');
    ctx.res.messages.push(st.fmtOnly ? 'Biçimlenecek hücre yok (koşula / satıra uyan hücre yok).' : `Biçim (${desc}) uygulanmadı: bu adım sayfaya hücre yazmadı (sonuç pencerede ya da satır işi). Hedef yazın: … to K ${fm.words}${sc ? ` · ya da ayrı adımda: … then ${fm.words} ${sc}` : ''}`); return;
  }
  if (cells.length > 200000) fail('Biçim için çok fazla hücre (' + cells.length + '); daha küçük bir alan yazın');
  for (const [si, r, c] of cells) wb.setStyle(si, r, c, Object.assign({}, fm.patch));
  const bySheet = new Map(); for (const [si, r, c] of cells) { if (!bySheet.has(si)) bySheet.set(si, []); bySheet.get(si).push([r, c]); }
  const parts = [...bySheet.entries()].map(([si, cs]) => { const t = cellsText(cs, '').split(', '); return (si !== ctx.si ? '«' + wb.sheets[si].name + '» ' : '') + (t.length > 4 ? t.slice(0, 4).join(', ') + ' …' : t.join(', ')); });
  ctx.res.messages.push(`${parts.join(' · ')}: ${cells.length} hücre ${desc}.`);
  if (st.fmtOnly) { const rec = recs.find(q => q.kind === 'color'); if (rec) { const si = wb.sheetIndex(rec.sheet), own = cells.filter(q => q[0] === si).map(q => [q[1], q[2]]); if (own.length) { rec.cells = own; rec.count = own.length; rec.rows = [...new Set(own.map(q => q[0] + 1))]; } rec.format = fm.patch; } }
}
// başlık satırı (make header center · başlıkları ortala) ya da tıklanan hücre (center here): boyama makinesi olmadan
function fmtDirect(ctx, st) {
  const wb = ctx.wb; let si = ctx.si; const cells = [];
  if (st.from) { si = wb.sheetIndex(String(st.from.sheet).trim()); if (si < 0) fail('`from`: «' + st.from.sheet + '» sayfası yok' + hint(st.from.sheet, sheetNames(wb))); }
  if (st.fmt.header) {
    const T = table(wb, si);
    if (!T.cols.length || T.hr < 0) fail(`${onSheet(ctx, si)}başlık satırı bulunamadı; alanı açık yazın (ör. center A1:F1)`);
    for (const c of T.cols) cells.push([T.hr, c.index]);
  } else {
    const a = ctx.home != null ? ctx.homeActive : ctx.opts.active, w = '`' + st.here.word + '`';
    if (!a || a.r == null) fail(w + ': önce biçimlenecek hücreye tıklayın (ya da hücreyi yazın: center B2)');
    cells.push([a.r, a.c]);
  }
  for (const [r, c] of cells) wb.setStyle(si, r, c, Object.assign({}, st.fmt.patch));
  ctx.res.messages.push(`${onSheet(ctx, si)}${cellsText(cells, '')}: ${cells.length} hücre ${fmtDesc(st.fmt.patch)}.`);
  ctx.res.steps.push({ kind: 'color', cells, count: cells.length, rows: [...new Set(cells.map(q => q[0] + 1))], sheet: wb.sheets[si].name, format: st.fmt.patch });
  ctx.chain = null;
}
// kural (canlı koşullu biçim) hizalama / italik / altı çizgi taşımaz: anlaşılır hata + öneri (sözcükler sondaysa: rule … then center Fiyat)
function fmtRuleErr(src, tk) {
  const bad = [];
  for (let k = 1; k < tk.length; k++) {
    const t = tk[k]; if (t.t !== 'id') continue; const f = fold(t.v), nx = tk[k + 1], f1 = nx && nx.t === 'id' ? fold(nx.v) : '';
    if (nx && nx.t === 'op' && nx.v === '(') continue;
    if ((f === 'alti' && (f1 === 'cizili' || f1 === 'cizgili')) || (f === 'altini' && f1 === 'ciz')) { bad.push({ kind: 'font', s: t.s, e: nx.e }); k++; continue; }
    if (FMT_H[f] || FMT_V[f] === 'middle' || FMT_ALIGNV.has(f) || FMT_DIR[f]) { bad.push({ kind: 'align', s: t.s, e: t.e }); continue; }
    if (FMT_F[f] && FMT_F[f][0] !== 'b') bad.push({ kind: 'font', s: t.s, e: t.e });
  }
  if (!bad.length) return null;
  const s = bad[0].s, e = bad[bad.length - 1].e, words = src.slice(s, e).replace(/\s+/g, ' ').trim(), al = bad.some(b => b.kind === 'align');
  // konu: karşılaştırmanın solundaki sütun (rule Fiyat > 500 …)
  let subj = null; for (let k = 1; k + 1 < tk.length; k++) if (tk[k].t === 'id' && tk[k + 1].t === 'op' && /^(==|!=|<>|<=|>=|<|>|=)$/.test(tk[k + 1].v) && !KW[fold(tk[k].v)]) { subj = tk[k].v; break; }
  const tailOk = !src.slice(e).trim(), ex = subj ? src.slice(0, s).trim() + ' then ' + words + ' ' + subj : 'rule Fiyat > 500 color red then ' + words + ' Fiyat';
  const msg = al ? `\`${words}\`: renk kuralı (canlı koşullu biçim) hizalama taşımaz; Excel'in koşullu biçiminde de hizalama yoktur. Kuralı yazın, hizalamayı ayrı adımda verin: ${ex}`
    : `\`${words}\`: renk kuralı yalnız dolgu rengi (color), yazı rengi (text) ve kalın (bold) taşır; italik / altı çizgi kuralda olmaz (Excel dosyasına da yazılmaz). Sabit biçim için ayrı adım: ${ex}`;
  const out = { msg, s, e };
  if (tailOk && subj) { out.fix = 'then ' + words + ' ' + subj; out.word = src.slice(s, e); }
  return out;
}
const EXC_RE = /(^|\s)(except|excluding|but\s+not|other\s+than|apart\s+from|without|wot|hari[çc]|d[ıi][şs][ıi]nda)(?=\s)/giu;
const EXC_ITEM = /^(?:(?:rows?|lines?|sat[ıi]r(?:lar)?)\s+(\d+)(?:\s*(?::|-|to\s)\s*(\d+))?|(\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6})(?::(\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6}))?|`([^`]+)`|([\p{L}_][\p{L}\p{N}_]*))/iu;
function extractExcept(src) {
  const masked = src.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, m => '_'.repeat(m.length));
  const stopW = n => { const f = fold(n); return Object.prototype.hasOwnProperty.call(KW, f) || IT_W.has(f) || Object.prototype.hasOwnProperty.call(COLORS, f) || NAMEW.has(f) || LOGIC.has(n) || THEN_RE.test(n) || LOOKUP_W.has(f); };
  const re = new RegExp(EXC_RE.source, 'giu'); let m;
  while ((m = re.exec(masked))) {
    const ws = m.index + m[1].length, native = /^wot$/i.test(m[2]);
    let p = re.lastIndex; const items = [];
    for (;;) {
      const sp = /^\s*/.exec(masked.slice(p))[0].length;
      // değer: "Kalem Kutusu" · 'x' · 15 → o değeri taşıyan satır (listede) / hücre (yerinde işte) dışarıda kalır
      const q = /^(["'])((?:\\.|(?!\1)[^\\])*)\1/.exec(src.slice(p + sp)), nm = !q && /^-?\d+(?:[.,]\d+)?(?![\p{L}\p{N}_:.])/u.exec(masked.slice(p + sp));
      const x = q || nm ? null : EXC_ITEM.exec(masked.slice(p + sp)); if (!x && !q && !nm) break;
      let it;
      if (q) it = { kind: 'val', v: q[2], quoted: true };
      else if (nm) it = { kind: 'val', v: +nm[0].replace(',', '.') };
      else if (x[1]) it = { kind: 'rows', a: +x[1], b: +(x[2] || x[1]) };
      else if (x[3]) it = { kind: 'ref', a: x[3].replace(/\$/g, '').toUpperCase(), b: (x[4] || x[3]).replace(/\$/g, '').toUpperCase() };
      else { const n = x[5] || x[6]; if (!x[5] && stopW(n)) break; it = { kind: 'col', v: n }; }
      const tx = (q || nm || x)[0]; it.text = tx; it.s = p + sp; it.e = p + sp + tx.length; items.push(it); p += sp + tx.length;
      const sep = /^\s*(?:,|(?:and|ve)(?=\s))\s*/i.exec(masked.slice(p)); if (!sep) break;
      const rest2 = masked.slice(p + sep[0].length), nx = EXC_ITEM.exec(rest2); if (!/^(?:["'_]|-?\d)/.test(src.slice(p + sep[0].length)) && (!nx || (nx[6] && stopW(nx[6])))) break;   // and color … : adımın kalanı
      p += sep[0].length;
    }
    if (!items.length) continue;
    // wot / without / hariç / except hepsi burada: sütun (listeden çıkar), hücre / satır (o satır), değer (o değerin satırı)
    return { rest: src.slice(0, ws) + ' '.repeat(p - ws) + src.slice(p), items, word: m[2], s: ws, e: p };
  }
  return null;
}
function exceptApply(ctx, st) {
  const wb = ctx.wb, si = ctx.si, EX = st.except, T = table(wb, si), w = '`' + EX.word + '`';
  const cells = [], rowsEx = new Set(), colsEx = [], vals = [];
  for (const it of EX.items) {
    // sütun değilse değer: without kalemlik (sütun adı / harfi kazanır; tırnaklı ve sayı her zaman değer)
    if (it.kind === 'val' || (it.kind === 'col' && resolveIn(wb, T, it.v) < 0 && !isLetterRef(it.v, wb, T) && T.hr >= 0)) { vals.push(it.v); continue; }
    if (it.kind === 'rows') { for (let r = Math.min(it.a, it.b); r <= Math.max(it.a, it.b) && rowsEx.size < 100000; r++) rowsEx.add(r - 1); }
    else if (it.kind === 'ref') { const a = parseAddrRef(it.a), b = parseAddrRef(it.b); for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) { cells.push([r, c]); if (cells.length > 50000) fail(w + ': aralık çok büyük'); } }
    else colsEx.push(mustCol(wb, T, it.v, w));
  }
  const inPlace = st.paint || st.erase;
  const eqv = (v, w) => v != null && v !== '' && (typeof w === 'number' ? Number(v) === w : fold(String(v).trim()) === fold(String(w).trim()));
  const tcols = T.cols.map(c => c.index), isVal = (r, c) => vals.some(w => eqv(wb.value(si, r, c), w));
  const target = !inPlace && (st.to != null || st.new || st.append || st.appendTo || (st.agg && st.agg.length) || (st.list && !st.color));
  const structural = !inPlace && ((st.del && !st.erase) || st.move);
  if (vals.length && (target || structural)) {
    const hit = T.rows.filter(r => tcols.some(c => isVal(r, c)));
    if (!hit.length) {
      const pool = new Set(); for (const r of T.rows.slice(0, 5000)) for (const c of tcols) { const v = wb.value(si, r, c); if (typeof v === 'string' && v.trim()) pool.add(v.trim()); }
      const v0 = fold(String(vals[0]).trim()); let sg = null, bd = Math.max(2, Math.floor(v0.length / 3)) + 1;
      for (const c of pool) { const d = lev(v0, fold(c)); if (d < bd) { bd = d; sg = c; } }
      fail(w + ': ' + vals.map(v => '«' + v + '»').join(', ') + ' değeri tabloda yok (sütun adı da değil)' + (sg ? `; «${sg}» mı?` : hint(String(vals[0]), headerNames(T))));
    }
    hit.forEach(r => rowsEx.add(r));
  }
  if (target || structural) {
    cells.forEach(x => rowsEx.add(x[0]));   // listede / silmede hücre = o satır (list A without A8, A7)
    if (colsEx.length) {
      if (structural) fail(w + ': satır silme / taşımada sütun dışarıda tutulamaz; satır yazın (ör. ' + EX.word + ' rows 3)');
      // açık yazılmış listeden (list A, B without B) sütun çıkar; list all / new all için wot
      const ex = new Set(colsEx), sc = (st.src || []).filter(x => x.kind === 'col');
      if (sc.length) {
        const keep = st.src.filter(x => !(x.kind === 'col' && ex.has(resolveIn(wb, T, x.v))));
        if (!keep.length) fail(w + ': yazılan sütunların hepsi dışarıda kaldı; listelenecek sütun yok');
        st = Object.assign({}, st, { src: keep }); if (st.list && st.list.cols) st.list = Object.assign({}, st.list, { cols: keep.filter(x => x.kind === 'col').map(x => x.v) });
      } else st = Object.assign({}, st, { wot: (st.wot || []).concat(colsEx.map(c => X.colName(c))) });
    }
    // satır / hücre / değer: kalan satırlar adımın satır seçimi olur (list all ve zincir de uyar)
    if (rowsEx.size) {
      const base = st.rows ? applyRows(T, st.rows) : !st.all && Array.isArray(ctx.chain) ? ctx.chain.filter(r => T.rowSet.has(r)) : T.rows;
      const kept = base.filter(r => !rowsEx.has(r));
      if (!kept.length) fail(w + ': bütün satırlar dışarıda kaldı');
      st = Object.assign({}, st, { rows: kept.map(r => ({ type: 'range', a: r + 1, b: r + 1 })) });
    }
    return { st, keep: null };
  }
  const d = wb.dims(si), lastC = Math.max((d && d.cols ? d.cols : 1) - 1, T.c1), keys = new Map(), add = (r, c) => keys.set(r + ':' + c, [r, c]);
  cells.forEach(x => add(x[0], x[1]));
  if (vals.length) { let n = 0; for (const r of T.rows) for (const c of tcols) if (isVal(r, c)) { add(r, c); n++; } if (!n) fail(w + ': ' + vals.map(v => '«' + v + '»').join(', ') + ' değeri tabloda yok (sütun adı da değil)'); }
  for (const r of rowsEx) for (let c = 0; c <= lastC; c++) add(r, c);
  const r0 = T.hr >= 0 ? T.hr : T.start, r1 = Math.max(T.last, d && d.rows ? d.rows - 1 : 0);
  for (const c of colsEx) for (let r = r0; r <= r1; r++) add(r, c);
  const keep = [...keys.values()].map(([r, c]) => { const o = wb.cell(si, r, c); return [r, c, o ? { v: o.v, f: o.f, s: o.s ? JSON.parse(JSON.stringify(o.s)) : null } : null]; });
  return { st, keep };
}
// rastgele sayı (iki sayı yazılmışsa): random 1 100 to K · random 1 to 100 to K · random between 1 and 100 · random 0.5 2.5 to K (ondalıklı uç →
// o kadar ondalık) · random to K (0–1) · to K5 = tek hücre · to K5:K10 = o aralık (K5:L10 iki sütun). Değer yazılır; link ile =RANDBETWEEN(…) formülü.
// → { src: 'list randint(1, 100) to K', count } | null (random 5 B, A gibi tek sayı = rastgele 5 satır, burada değil)
function rewriteRandNum(src) {
  const NUM = '(-?\\d+(?:[.,]\\d+)?)(?![\\d])', HEAD = '^(\\s*)(?:(?:list|get)\\s+)?(?:random|rastgele|rand)(?:\\s+(?:numbers?|integers?|ints?|decimals?|say[ıi](?:lar)?|tam\\s+say[ıi]))?';
  let lead, expr, rest;
  let m = new RegExp(HEAD + '\\s+(?:between\\s+|from\\s+)?' + NUM + '(?:\\s*(?:,|-|\\.\\.|…)\\s*|\\s+(?:(?:to|and|ile|ve)\\s+)?)' + NUM + '(?:\\s+aras[ıi](?:nda)?)?(?=\\s|$)(.*)$', 'iu').exec(src);
  if (m) {
    const a0 = m[2].replace(',', '.'), b0 = m[3].replace(',', '.'); let a = +a0, b = +b0; if (a > b) { const t = a; a = b; b = t; }
    const dec = Math.max((a0.split('.')[1] || '').length, (b0.split('.')[1] || '').length);
    lead = m[1]; rest = m[4]; expr = dec ? `round(uniform(${a}, ${b}), ${dec})` : `randint(${a}, ${b})`;
  } else {
    m = new RegExp(HEAD + '(\\s+(?:to|link|name|if)\\b.*|\\s*)$', 'iu').exec(src);
    if (!m || !/^\s*(?:list\s+|get\s+)?\S+\s+(?:numbers?|integers?|ints?|decimals?|say[ıi]|to\b)/iu.test(src)) return null;   // yalnız «random» = rastgele sırayla liste (burada değil)
    lead = m[1]; rest = m[2]; expr = 'random()';
  }
  let count = null, cols = 1;
  // to K5:K10 · to Sayfa2!K5:L10 → üst sol hücre + satır / sütun sayısı
  rest = rest.replace(/(\bto\s+(?:\S+!)?)\$?([A-Za-z]{1,3})\$?(\d+)\s*:\s*\$?([A-Za-z]{1,3})?\$?(\d+)(?=\s|$)/u, (x, pre, c1, r1, c2, r2) => {
    const k1 = X.colIndex(c1.toUpperCase()), k2 = c2 ? X.colIndex(c2.toUpperCase()) : k1, a1 = +r1, a2 = +r2;
    count = Math.abs(a2 - a1) + 1; cols = Math.abs(k2 - k1) + 1;
    return pre + X.colName(Math.min(k1, k2)) + Math.min(a1, a2);
  });
  return { src: lead + 'list ' + Array(cols).fill(expr).join(', ') + rest, count, expr };
}
// başlık adı = biçim sözcüğü (Right adlı sütun varken «right B» · «list A to K right»): önce sütun okunur; adım hata verirse biçim okunuşu denenir,
// o hatasızsa (ya da hatası biçimin kendi hatasıysa: make B left right → «birlikte yazılmış») o alınır
function parseStep(src, off, index, errors) {
  const H = FMT_HEADS;
  if (!H || !H.size) return parseStepY(src, off, index, errors);
  const e1 = [], st1 = parseStepY(src, off, index, e1);
  if (!e1.length) return st1;
  const e2 = []; let st2; FMT_HEADS = null; try { st2 = parseStepY(src, off, index, e2); } finally { FMT_HEADS = H; }
  if ((!e2.length && st2.fmt) || (e2.length && e2.some(e => e.fmt))) { errors.push(...e2); return st2; }
  errors.push(...e1); return st1;
}
function parseStepY(src, off, index, errors) {
  // biçim sözcükleri (center / left / right · middle / top / bottom · bold / italic / underline · normal): ayıklanır, kalan olağan çözülür
  // (kural kendi denetler: hizalama kurala bağlanmaz · grafik / görsel / lookup / formül adımına dokunulmaz)
  let FM = null; const fsrc = src;
  if (!/^\s*(?:=|def\s|(?:rule|kural|rules|kurallar|lives|canl[ıi]lar|lookup|bul)(?![\p{L}\p{N}_])|(?:copy|kopyala)\s+(?:rules?|kurallar?)(?![\p{L}\p{N}_])|(?:del|delete|sil|remove|kald[ıi]r)\s+(?:rules?|kurallar?|live|lives|canl[ıi])(?![\p{L}\p{N}_]))/iu.test(src)
    && !/(^|\s)(?:graph|chart|grafik|pic|picture|image|img|g[öo]rsel|resim)(?![\p{L}\p{N}_])/iu.test(src)) {
    FM = extractFmt(src, { table: /(^|[\s,])(?:table|tablo|tabloyu|tablosu|tablosuna|tablosunun|tablonun|tables|tablolar)(?![\p{L}\p{N}_])/iu.test(src) || /^\s*(?:col[a-zçğıöşü]*|kolon[a-zçğıöşü]*|s[uü]tun[a-zçğıöşü]*|header|ba[sş]l[ıi]k|row|sat[ıi]r)\s*\d+\s*[=:]/iu.test(src) });
    if (FM && FM.err) { errors.push({ step: index, msg: FM.err, s: off + FM.es, e: off + FM.ee, fmt: true }); return emptyStep(index, src, off); }
    if (FM) src = FM.rest;
  }
  const fmtTag = st => {
    if (!FM) return st;
    st.fmt = { patch: FM.patch, header: FM.header, words: FM.words, s: off + FM.s, e: off + FM.e }; st.fmtOnly = !!FM.only;
    for (const it of FM.items) st.spans.push({ s: off + it.s, e: off + it.e, type: 'kw' });
    // blok görünümü: ardışık biçim sözcükleri tek kutu
    let g = null; for (const it of FM.items) { if (g && !fsrc.slice(g.e, it.s).replace(/[\s,&+]|\b(?:and|ve|ile)\b/giu, '')) { g.e = it.s + (it.e - it.s); continue; } g = { s: it.s, e: it.e }; st.blocks.push(Object.assign(g, { kw: 'fmt', word: it.word, extra: true, fmt: true })); }
    for (const b of st.blocks) if (b.fmt) { b.s += off; b.e += off; delete b.fmt; }
    st.blocks.sort((a, b) => a.s - b.s); st.spans.sort((a, b) => a.s - b.s);
    return st;
  };
  // adlı tablo komutu (make table X · table X add … · del table X · tables): kendi çözümleyicisi
  const TB = parseTable(src);
  if (TB) {
    for (const e of TB.errs) errors.push({ step: index, msg: e.msg, s: off, e: off + src.length });
    const st = emptyStep(index, src, off);
    st.extras = [Object.assign(TB.R, { s: off, e: off + src.length })]; st.core = false; st.text = src;
    st.blocks.push({ kw: 'table', word: TB.R.word || 'table', s: off + (src.length - src.trimStart().length), e: off + src.trimEnd().length, extra: true });
    st.spans.push({ s: off + (src.length - src.trimStart().length), e: off + (src.length - src.trimStart().length) + String(TB.R.word || 'table').length, type: 'kw' });
    if (FM) { if (!['make', 'edit'].includes(TB.R.op)) errors.push({ step: index, msg: `\`${FM.words}\`: biçim yalnız tablo kurarken / düzenlerken yazılır (ör. make table Liste 3x4 center · Tablo1 center)`, s: off + FM.s, e: off + FM.e }); fmtTag(st); st.fmtOnly = false; st.fmtTbl = true; st.text = fsrc; }
    return st;
  }
  if (/\bmath\./.test(src)) src = mathPy(src);
  if (/\bimport\s+random\b|\brandom\.\w/.test(src)) src = src.replace(/\brandom\.(random|randint|uniform|randrange|choice)\b/g, '$1');   // random.randint(1, 100) = randint(1, 100)
  const RN = /^\s*(?:(?:list|get)\s+)?(?:random|rastgele|rand)(?![\p{L}\p{N}_(])/iu.test(src) ? rewriteRandNum(src) : null; if (RN) src = RN.src;
  // H1 = A4*C5*D6 → A4*C5*D6 to H1 (hücreye hesap yaz)
  { const m = /^(\s*)(\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6})\s*=(?!=)\s*(\S.*?)\s*$/u.exec(src); if (m && !/(^|\s)(to|if|then)(\s|$)/i.test(m[3]) && !/->/.test(m[3])) src = m[1] + (/^(list|get|copy|sum|avg|average|count|min|max|link)/i.test(m[3]) ? '' : 'list ') + m[3] + ' to ' + m[2].toUpperCase(); }
  // Carp(A4, C5, D6) to H1: yalnız hücre alan fonksiyon çağrısı tek değerdir (her satıra yazılmaz)
  { const m = /^(\s*)(?:(?:list|get)\s+)?([\p{L}_][\p{L}\p{N}_]*\(\s*\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6}(?:\s*,\s*\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6})*\s*\))(\s+to\s.*)$/u.exec(src); if (m) src = m[1] + 'list (' + m[2] + ')' + m[3]; }
  const SR = extractSameRow(src); const src0 = src; if (SR) src = SR.rest;
  const EX = extractExcept(src); if (EX) src = EX.rest;
  // here / buraya / burada (= to <tıklanan hücre>): yer çalışırken bilinir (seçili hücre); tırnak içindekiler sayılmaz
  let HR = null;
  { const masked = src.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`/g, m => '_'.repeat(m.length)), m = /(^|\s)(here|buraya|burada|bura)(?=\s|$)/iu.exec(masked);
    if (m) { const s0 = m.index + m[1].length; HR = { word: m[2], s: s0, e: s0 + m[2].length }; src = src.slice(0, s0) + ' '.repeat(m[2].length) + src.slice(HR.e); } }
  // to table X · and table X · from table X · list table X (adlı tablo)
  const TR = /(^|[\s,])(table|tablo|tabloyu|tablosu|tablosuna)\s/iu.test(src) ? extractTblRefs(src) : null; if (TR) src = TR.rest;
  const LV = /^\s*(rule|kural|copy\s+rules?|kopyala\s+kural|lives|canl[ıi]lar|(del|delete|sil|remove|kald[ıi]r)\s+(live|canl[ıi]|lives|canl[ıi]lar))(?![\p{L}\p{N}_])/iu.test(src) ? null : extractLive(src); if (LV) src = LV.rest;
  const VL = extractValues(src);
  // biçim tek başına (center B · make A2 left · them · if …): boyama adımı gibi çözülür, renk korunur (FMT_ONLY → st.color.keep)
  if (FM && FM.only && (FM.header || HR) && src.trim()) { errors.push({ step: index, msg: `${FM.header ? 'başlık satırı' : '`' + HR.word + '`'} ile başka hedef birlikte yazılmaz; ör. ${FM.header ? 'center header · center A1:F1' : 'center here · center B2'}`, s: off + FM.s, e: off + FM.e }); }
  let st;
  if (FM && FM.only && (FM.header || HR) && !src.trim()) st = emptyStep(index, src, off);
  else { FMT_ONLY = !!(FM && FM.only); try { st = parseStepX(rewriteSet(VL ? VL.rest : src), off, index, errors); } finally { FMT_ONLY = false; } }
  if (VL) {
    st.values = { head: VL.head, word: VL.word, items: VL.items.map(x => Object.assign({}, x, { s: off + x.s, e: off + x.e })) };
    if (VL.sheet != null) { st.valSheet = VL.sheet; st.blocks.push({ kw: 'from', word: VL.inSpan.word, s: off + VL.inSpan.s, e: off + VL.inSpan.e, extra: true }); st.spans.push({ s: off + VL.inSpan.s, e: off + VL.inSpan.s + VL.inSpan.word.length, type: 'kw' }); }
    if (VL.head === 'add' && !st.new) st.appendTo = true;
    st.blocks.push({ kw: 'list', word: VL.word, s: off + VL.s, e: off + VL.e, values: true });
    st.spans.push({ s: off + VL.s, e: off + VL.s + VL.word.length, type: 'kw' });
    for (const x of st.values.items) st.spans.push({ s: x.s, e: x.e, type: x.kind === 'num' || x.kind === 'date' ? 'num' : 'str' });
    st.blocks.sort((a, b) => a.s - b.s); st.spans.sort((a, b) => a.s - b.s);
  }
  if (LV) {
    st.live = true;
    st.blocks.push({ kw: 'live', word: LV.word, s: off + LV.s, e: off + LV.e, extra: true }); st.spans.push({ s: off + LV.s, e: off + LV.e, type: 'kw' });
    st.blocks.sort((a, b) => a.s - b.s); st.spans.sort((a, b) => a.s - b.s);
  }
  if (SR) {
    st.sameRow = true;
    st.blocks.push({ kw: 'same', word: SR.word, s: off + SR.s, e: off + SR.e, extra: true }); st.spans.push({ s: off + SR.s, e: off + SR.e, type: 'kw' });
    st.blocks.sort((a, b) => a.s - b.s); st.spans.sort((a, b) => a.s - b.s);
  }
  if (EX) {
    st.except = EX; st.spans.push({ s: off + EX.s, e: off + EX.s + EX.word.length, type: 'kw' });
    // yalnız sütun yazılmışsa (wot Müşteri, Tarih) blok görünümünde `wot` kutusu olur
    if (EX.items.every(x => x.kind === 'col')) {
      st.blocks.push({ kw: 'wot', word: EX.word, s: off + EX.s, e: off + EX.e, items: EX.items.map(x => ({ v: x.v, s: off + x.s, e: off + x.e })) });
      EX.items.forEach(x => st.spans.push({ s: off + x.s, e: off + x.e, type: 'col' }));
      st.blocks.sort((a, b) => a.s - b.s);
    }
    st.spans.sort((a, b) => a.s - b.s);
  }
  if (RN) st.rnd = { count: RN.count, expr: RN.expr };
  if (HR) {
    st.here = HR; st.spans.push({ s: off + HR.s, e: off + HR.e, type: 'kw' }); st.spans.sort((a, b) => a.s - b.s);
    st.blocks.push({ kw: 'to', word: HR.word, s: off + HR.s, e: off + HR.e, here: true, extra: true }); st.blocks.sort((a, b) => a.s - b.s);
  }
  if (TR) {
    if (TR.toT) { st.toTbl = TR.toT; st.spans.push({ s: off + TR.toT.s, e: off + TR.toT.e, type: 'kw' }); st.blocks.push({ kw: 'to', word: 'table', s: off + TR.toT.s, e: off + TR.toT.e, extra: true }); }
    if (TR.fromT) { st.fromTbl = TR.fromT; st.spans.push({ s: off + TR.fromT.s, e: off + TR.fromT.e, type: 'kw' }); st.blocks.push({ kw: 'from', word: 'table', s: off + TR.fromT.s, e: off + TR.fromT.e, extra: true }); }
    st.blocks.sort((a, b) => a.s - b.s); st.spans.sort((a, b) => a.s - b.s);
  }
  st.text = FM ? fsrc : src0; return fmtTag(st);
}
// `Sayfa2!Fiyat` (sütun adının başında sayfa) = `from Sayfa2`. Hedef (`to Sayfa2!E`) ve hücre / aralık (`Sayfa2!B2:B10`) başvurusu
// sayılmaz. Dönen: null ya da { rest (önekler boşlukla örtülmüş; konumlar korunur), hits: [{ sheet, s, e }] }
function sheetPrefix(src) {
  let tk; try { tk = lex(src, true); } catch (e) { return null; }
  const hits = [];
  // hücre / aralık (Sayfa2!F2 · Sayfa2!F2:F5) yalnız grafik / görsel / lookup olmayan adımda kaynak sayfa sayılır (del Sayfa2!F2 · Sayfa2!F2 color yellow)
  const addrOk = !tk.some(t => t.t === 'id' && (GRAPH_W.has(fold(t.v)) || PIC_W.has(fold(t.v)) || LOOKUP_W.has(fold(t.v))));
  for (let i = 0; i + 2 < tk.length; i++) {
    const a = tk[i], b = tk[i + 1], c = tk[i + 2];
    if (!(b.t === 'op' && b.v === '!' && (a.t === 'id' || a.t === 'str') && (c.t === 'id' || c.t === 'bq')) || a.e !== b.s || b.e !== c.s) continue;
    if (c.t === 'id' && RE_ADDR.test(c.v) && (!addrOk || (tk[i - 1] && tk[i - 1].t === 'id' && RE_AXIS.test(tk[i - 1].v)))) continue;   // grafik ekseni / hücre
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
  const RU = parseRule(src);
  if (RU) {
    for (const e of RU.errs) errors.push(Object.assign({ step: index, msg: e.msg, s: off + e.s, e: off + e.e }, e.fix ? { fix: e.fix, word: e.word } : {}));
    const st = emptyStep(index, src, off);
    st.extras = [Object.assign(RU.R, { s: off, e: off + src.length })]; st.core = false;
    st.blocks.push({ kw: RU.R.kind, word: RU.R.word, s: off + (src.length - src.trimStart().length), e: off + src.trimEnd().length, extra: true });
    return st;
  }
  const LK = parseLookup(src);
  if (LK) {
    for (const e of LK.errs) errors.push({ step: index, msg: e.msg, s: off + e.s, e: off + e.e });
    const st = emptyStep(index, src, off);
    st.extras = [Object.assign(LK.L, { s: off, e: off + src.length })]; st.core = false;
    st.blocks.push({ kw: 'lookup', word: LK.L.word, s: off + (src.length - src.trimStart().length), e: off + src.trimEnd().length, extra: true });
    return st;
  }
  // `lokup A2 in Sayfa2`: lookup yazım hatası → hata ilk sözcükte (eskiden `in` işaretleniyordu), öneri `lookup`
  const LT = lookupTypo(src);
  if (LT) { errors.push({ step: index, msg: `\`${LT.v}\` anlaşılmadı; \`lookup\` mı?`, s: off + LT.s, e: off + LT.e, fix: 'lookup', word: LT.v }); return emptyStep(index, src, off); }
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
  if (L.col) return doColLookup(ctx, L);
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
  const LV = st.live ? extractLive(txt) : null;
  const errs = []; const st2 = parseStepX(rewriteSet(LV ? LV.rest : txt), st.s, st.index, errs);
  if (errs.length) fail(errs[0].msg);
  if (st.live) st2.live = true;
  ctx.res.messages.push(found.map(f => f.ref + ' = ' + (wb.display(home, f.p.r, f.p.c) === '' ? '(boş)' : '«' + wb.display(home, f.p.r, f.p.c) + '»')).join(', ') + ' değeriyle arandı (canlı güncelleme için sona `link` ekleyin).');
  return st2;
}
// `append K` / `add K5` (to'suz): K var olan bir sayfa değilse ve sütun harfi / etkin tablonun başlığı / hücre adresiyse `append to K` sayılır.
// Hem sayfa hem sütun adıysa sayfa kazanır (eski anlam), iletide ipucu verilir.
function appendAsTarget(wb, si, st) {
  if (!st.append || st.appendTo) return null;
  const raw = String(st.append).trim(), T = table(wb, si);
  const colLike = /^[A-Z]{1,3}$/.test(raw) && X.colIndex(raw) < KC || !!parseAddrRef(raw) || T.byKey.has(norm(raw));
  if (!colLike) return null;
  if (wb.sheetIndex(raw) >= 0) return { note: `«${raw}» adlı sayfa olduğu için o sayfadan satır eklendi; ${raw} sütununun altına eklemek için: append to ${raw}` };
  const st2 = Object.assign({}, st, { append: null, appendTo: true, to: raw, toQuoted: false, toRef: null, toMode: null });
  if (st.pickAskWas) { st2.choose = null; st2.pickAsk = st.pickAskWas; }
  return { st: st2 };
}
// değer listesini çalıştırır: hepsi sütunsa eski anlam (list Sütun append to K), hepsi değerse hedefe sırayla yazar
async function execValues(ctx, st) {
  const wb = ctx.wb, home = ctx.si, res = ctx.res, V = st.values, word = V.word;
  if (st.extras && st.extras.length) fail(`\`${word}\` değer listesi grafik / görsel ile aynı adımda yazılmaz; ayrı adım yapın (… -> add graph …)`);
  const sheetName = st.valSheet != null ? st.valSheet : st.from ? st.from.sheet : null;
  const ti = sheetName != null ? findSheet(wb, sheetName, st.valSheet != null ? '`in`' : '`from`') : home;
  const T = table(wb, ti);
  const isCol = x => {
    if (x.kind === 'num' || x.kind === 'date') return false;
    if (x.quoted) return V.head === 'list' && T.byKey.has(norm(x.v));   // list "Mart Satış" to K: tırnaklı sütun adı (eski)
    return T.byKey.has(norm(x.v)) || /^[A-Z]$/.test(x.v);
  };
  const cols = V.items.filter(isCol), vals = V.items.filter(x => !isCol(x));
  const q = x => /\s|,/.test(x.v) || x.quoted ? '"' + x.v + '"' : x.v;
  if (cols.length && vals.length) fail(`Karışık liste: ${cols.map(x => '«' + x.v + '»').join(', ')} tablonun sütunu, ${vals.map(x => '«' + x.v + '»').join(', ')} değer. ` +
    `Hepsi değerse sütun adlarını tırnakla yazın (${word} ${V.items.map(x => cols.includes(x) ? '"' + x.v + '"' : q(x)).join(', ')} …); sütun göndermek için ayrı adım yazın (list ${cols.map(x => x.v).join(', ')} append to …)`);
  if (cols.length) {
    // sütun gönderme: add Ürün to K = list Ürün append to K (kaynak sayfası in / from ile)
    const st2 = Object.assign({}, st, { values: null, valSheet: null, src: cols.map(x => ({ kind: 'col', v: x.v, s: x.s, e: x.e })), list: { cols: cols.map(x => x.v) } });
    if (sheetName != null && !st.from) st2.from = { sheet: sheetName };
    return execStep(ctx, st2);
  }
  const sel = [st.rows && 'rows', st.conds.length && 'if', (st.choose || st.pick || st.pickAsk || st.chooseIf) && 'choose', st.unique && 'unique', st.sort && 'sort', st.top && st.top.dir, st.random && 'random', st.only && 'only', st.wot && 'wot'].filter(Boolean);
  if (sel.length) fail(`\`${sel.join('` / `')}\` satır seçer; değer listesinde seçilecek satır yok (yazdığınız değerler sırayla yazılır). Süzgeci kaldırın; tablodan süzerek göndermek için: list Sütun if … append to F`);
  const other = [st.src.length && 'kaynak sütun', st.fns.length && 'Fonksiyon()', st.apply && 'apply', st.link && 'link', st.agg.length && 'sum / avg / count', st.del && 'del', st.move && 'move', (st.copy || st.duplicate) && 'copy all', st.append && '`append ' + st.append + '`', st.sameRow && '`same row` (karşılığı olan kaynak satırı yok)', st.colorRules && st.colorRules.some(c => c.cond) && 'koşullu renk (when)'].filter(Boolean);
  if (other.length) fail(`\`${word}\` değer listesi ile ${other.join(', ')} birlikte kullanılmaz`);
  const rec = { kind: 'write', rows: [], count: 0, sheet: wb.sheets[home].name };
  let tg = null; const pre = [];
  if (st.new) {
    if (st.toRef != null) fail(`\`new\` yeni sayfa açar; var olan sayfaya yazmak için new yazmayın: ${word} … to ${st.to}!${st.toRef}`);
    let r = null, c = 0, nm = 'Sonuç';
    if (st.to != null) {
      const raw = String(st.to).trim(), a = !st.toQuoted && parseAddrRef(raw);
      if (a) { r = a.r; c = a.c; } else if (!st.toQuoted && /^[A-Za-z]{1,3}$/.test(raw) && X.colIndex(raw.toUpperCase()) < KC) c = X.colIndex(raw.toUpperCase()); else nm = raw;
    }
    const name = uniqueSheetName(wb, checkSheetName(nm)), ni = createSheet(ctx, name);
    wb.sheets[ni].freezeR = r == null ? 1 : 0;
    tg = r != null ? { kind: 'cell', si: ni, r, c } : { kind: 'col', si: ni, c };
    ctx.activate = name; res.newSheet = name; pre.push(`Yeni sayfa «${name}» açıldı.`);
  } else if (st.to != null) {
    tg = resolveTarget({ wb, si: ti, res }, st);
    if (tg.kind === 'sheet') {
      const k = wb.sheetIndex(tg.name);
      if (k < 0) fail(`\`to ${tg.name}\`: «${tg.name}» adında sütun ya da sayfa yok` + hint(tg.name, headerNames(T).concat(sheetNames(wb))) + `. Sütun (to F), hücre (to F5), başka sayfa (to Sayfa2!F) ya da yeni sayfa (new ${word} … to A) yazın`);
      // sayfanın kendisi: name başlığı varsa o sütunun, yoksa ilk sütunun altına eklenir
      const Tk = table(wb, k); const nc = st.names && st.names.length ? Tk.byKey.get(norm(st.names[0].v)) : undefined;
      tg = { kind: 'col', si: k, c: nc != null ? nc : Tk.cols.length ? Tk.cols[0].index : 0, note: tg.note };
      st = Object.assign({}, st, { appendTo: true });
    }
  } else {
    const a = ctx.opts.active;
    if (ti === home && a && a.r != null && !filled(wb.cell(home, a.r, a.c))) tg = { kind: 'active', si: home, r: a.r, c: a.c };
    else fail(`\`${word}\`: nereye? (ör. ${word} ${V.items.slice(0, 2).map(q).join(', ')} to F · to F5 · to Sayfa2!F · new ${word} … to A · ya da boş bir hücre seçin)`);
  }
  // yazım hatası koruması (tek tırnaksız sözcükte): başlığa 1 harf uzak sözcük (add Adt to K → Adet) değer diye yazılmaz; hedef sütunun kendi başlığı sayılmaz
  if (vals.length === 1 && vals[0].kind === 'word' && !vals[0].quoted && norm(vals[0].v).length >= 3) {
    const x = vals[0], a0 = norm(x.v), own = tg && tg.c != null && tg.si === ti && T.hr >= 0 ? norm(wb.value(ti, T.hr, tg.c) == null ? '' : String(wb.value(ti, T.hr, tg.c))) : null;
    const hs = headerNames(T).filter(hh => { const b = norm(hh); return b !== a0 && b !== own && (lev(a0, b) === 1 || swapped(a0, b)); }).sort((p, q) => q.length - p.length);
    if (hs.length) fail(`\`${x.v}\` tablonun sütunu değil; \`${hs[0]}\` mı? Değer olarak yazmak için tırnak içine alın: ${word} "${x.v}" …`);
  }
  // tırnaksız hücre adresi (add A5, B5, C3 to H): o hücrenin değeri (tırnakla yazılırsa metin: "A5")
  const refV = x => { if (x.quoted || x.kind !== 'word' || !/^(?:[^\s!]+!)?\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6}$/.test(x.v)) return null; const d = tblCellVal(wb, ti, { ref: x.v }); return { v: d.v, s: d.s || {} }; };
  const data = vals.map(x => [refV(x) || (x.kind === 'num' ? { v: x.num, s: {} } : x.kind === 'date' ? { v: x.serial, s: { nf: 'dd.mm.yyyy' } } : { v: x.v, s: {} })]);
  const names = st.names ? st.names.map(g => g.v) : null;
  if (names && names.length > 1) fail(`\`name\`: değer listesi tek sütuna yazılır; tek başlık yazın (ör. name ${names[0]})`);
  const n0 = res.messages.length;
  await placeOut(ctx, st, tg, vals.map((_, i) => i), table(wb, home), [{ kind: 'val', header: null }], data, names, () => null, rec);
  if (pre.length) res.messages.splice(n0, 0, ...pre);
  rec.count = vals.length; rec.rows = [];
  ctx.chain = null; res.steps.push(rec);
}
// `it` = önceki adımın yazdığı / boyadığı / taşıdığı hücreler: adım metninde adresle değiştirilip yeniden ayrıştırılır
function itStep(ctx, st) {
  const wb = ctx.wb, sp = itSpots(st.text || '');
  if (!sp.length) return st;
  const T = table(wb, ctx.si); if (sp.every(p => T.byKey.has(norm(p.v)))) return st;   // «it» adlı sütun varsa o
  const w = '`' + sp[0].v + '`';
  if (!ctx.stepNo) fail(`${w} önceki adımın yazdığı hücreleri gösterir; ilk adımda kullanılamaz (ör. list Ürün to K then ${sp[0].v} color yellow)`);
  const L = ctx.last;
  // önceki adım yalnız satır seçtiyse / boyadıysa ya da hücreleri aralıklı satırlardaysa (A2, A4, A6): them = o sütunlar + o satırlar
  // (zincir korunur; list / copy / sum alt alta doğru çalışır). Boyama / silme / taşıma hücre adresleriyle sürer.
  const reparse = (nt, txt) => { const errs = []; const s2 = parseStep(cleanText(nt), 0, st.index, errs); if (errs.length) fail(`${w} = ${txt}: ${errs[0].msg}`); s2.lineText = nt; return s2; };
  const spots = sp.filter(p => !T.byKey.has(norm(p.v)));
  const viaCols = (cols, rows, alt) => {
    const txt = cols.map(c => X.colName(c)).join(', ');
    let nt = replaceSpots(st.text, spots, txt), s2 = null;
    {
      // move them to B: aralıklı / süzülmüş hücreler taşınır = hedefe yaz + kaynağı boşalt; hedef tablonun sütunuysa aynı satıra
      let tk = []; try { tk = lex(nt, true); } catch (e) { }
      const mv = tk.find(t => kwOf(t) === 'move'), hasTo = tk.some(t => kwOf(t) === 'to');
      if (mv && hasTo) {
        let n2 = nt.slice(0, mv.s) + 'list' + nt.slice(mv.e); s2 = reparse(n2, txt);
        const tc = s2.to != null && s2.toRef == null ? resolveIn(wb, T, String(s2.to)) : -1, inT = tc >= T.c0 && tc <= T.c1 && T.cols.length > 0;
        if (inT && !s2.sameRow) { n2 += ' same row'; s2 = reparse(n2, txt); }
        ctx.afterClear = []; for (const r of rows) for (const c of cols) if (!(inT && c === tc)) ctx.afterClear.push([r, c]);
        ctx.chain = rows; ctx.res.messages.push(`${sp[0].v} = ${txt} (önceki adımın ${rows.length} satırı); taşındı: hedefe yazıldı, kaynak boşaltıldı.`);
        return s2;
      }
    }
    s2 = reparse(nt, txt);
    if (alt && (s2.paint || s2.erase || s2.move || s2.del || (s2.color && !s2.list && s2.to == null && !(s2.agg && s2.agg.length) && !s2.copy && !s2.copySrc))) return null;
    ctx.chain = rows; ctx.res.messages.push(`${sp[0].v} = ${txt} (önceki adımın ${rows.length} satırı).`);
    return s2;
  };
  if ((!L || !L.cells.length) && ctx.prevExpr) {
    // önceki adım hesap yazdı, hedefi yoktu: them = o hesap (d*f send them to J → copy d*f to J)
    const keepChain = ctx.chain, s2 = reparse(replaceSpots(st.text, spots, ctx.prevExpr).replace(/^(\s*)copy(?=\s)/i, '$1list'), ctx.prevExpr);
    ctx.chain = Array.isArray(keepChain) && keepChain.length && keepChain.every(r => T.rowSet.has(r)) && keepChain.length < T.rows.length ? keepChain : null;
    ctx.res.messages.push(`${sp[0].v} = ${ctx.prevExpr}.`);
    return s2;
  }
  if ((!L || !L.cells.length) && Array.isArray(ctx.chain) && ctx.chain.length && T.cols.length) {
    let cols = (ctx.prevCols || []).filter(c => T.cols.some(o => o.index === c));
    if (!cols.length) cols = T.cols.map(c => c.index);
    return viaCols([...new Set(cols)], ctx.chain.slice());
  }
  if (L && L.cells.length && L.cells.length <= 20000 && L.sheet === wb.sheets[ctx.si].name) {
    const rs = [...new Set(L.cells.map(x => x[0]))].sort((a, b) => a - b), cs = [...new Set(L.cells.map(x => x[1]))].sort((a, b) => a - b);
    const gap = rs.some((r, i) => i && r !== rs[i - 1] + 1);
    if (gap && rs.length * cs.length === new Set(L.cells.map(x => x[0] + ':' + x[1])).size && rs.every(r => T.rowSet.has(r))) { const s2 = viaCols(cs, rs, true); if (s2) return s2; }
  }
  if ((!L || !L.cells.length) && Array.isArray(ctx.chain) && !ctx.chain.length) { ctx.res.messages.push(`${sp[0].v}: önceki adımda koşula uyan satır yok; bu adım atlandı.`); return null; }
  if (!L || !L.cells.length) fail(`${w}: önceki adım hücre yazmadı / boyamadı (yalnız satır seçti); o satırlarla sürdürmek için ${sp[0].v} yazmayın (… then color yellow)`);
  if (L.cells.length > 20000) fail(`${w}: önceki adımın hücreleri çok fazla (${L.cells.length}); aralığı açık yazın`);
  const pre = L.sheet !== wb.sheets[ctx.si].name ? (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(L.sheet) ? L.sheet : '"' + L.sheet.replace(/"/g, '') + '"') + '!' : '';
  const txt = cellsText(L.cells, pre);
  let nt = replaceSpots(st.text, sp.filter(p => !T.byKey.has(norm(p.v))), txt);
  {
    let tk = []; try { tk = lex(nt, true); } catch (e) { }
    const mv = tk.find(t => kwOf(t) === 'move'), to = tk.find(t => kwOf(t) === 'to');
    // move them to M1 color green: hücre taşıma başka parçayla birleşmez → hedefe yaz (+ renk) + kaynağı boşalt
    if (mv && to && tk.some(t => kwOf(t) === 'color' || kwOf(t) === 'if')) { nt = nt.slice(0, mv.s) + 'list' + nt.slice(mv.e); ctx.afterClear = L.cells.slice(); }
    // add them to M: hücrelerin değerleri M'nin altına eklenir (adres metni değil)
    else if (tk.length && kwOf(tk[0]) === 'append' && to && tk[1] !== to && !tk.some((t, k) => k && kwOf(t) === 'append')) nt = 'list' + nt.slice(tk[0].e, to.s) + 'append ' + nt.slice(to.s);
  }
  const errs = []; const st2 = parseStep(cleanText(nt), 0, st.index, errs);
  if (errs.length) fail(`${w} = ${txt}: ${errs[0].msg}`);
  st2.lineText = nt; ctx.chain = null; ctx.itAddr = true;   // hücreler açıkça verildi: önceki adımın satır süzgeci uygulanmaz (adımdan sonra geri gelir)
  ctx.res.messages.push(`${sp[0].v} = ${txt}.`);
  return st2;
}
// `__next__` hedefi (konuşma dili: add B · also B): son yazılan listenin sağındaki ilk boş sütun, aynı satırlar
function nextStep(ctx, st) {
  if (!/(^|\s)__next__(\s|$)/.test(st.text || '')) return st;
  const wb = ctx.wb, B = ctx.block;
  if (!B || !B.cells.length || B.sheet !== wb.sheets[ctx.si].name) fail('`add`: yanına eklenecek liste yok; önce bir liste yazın (ör. list A to K then add B) ya da hedefi yazın (list B to L)');
  const rs = B.cells.map(x => x[0]), r0 = Math.min(...rs), r1 = Math.max(...rs); let c = Math.max(...B.cells.map(x => x[1])) + 1;
  const busy = cc => { for (let r = B.header != null ? B.header - 1 : r0; r <= r1; r++) if (filled(wb.cell(ctx.si, r, cc))) return true; return false; };
  for (let k = 0; k < 50 && busy(c); k++) c++;
  const tgt = B.header != null ? X.colName(c) : X.addr(r0, c);
  const nt = st.text.replace(/(^|\s)__next__(?=\s|$)/, '$1' + tgt), errs = [], s2 = parseStep(cleanText(nt), 0, st.index, errs);
  if (errs.length) fail(errs[0].msg);
  s2.lineText = nt; return s2;
}
// çok hedef (to I and J · to I1, K1): bitişikse tek yazım (to I); aralıklıysa her kaynak sütun için ayrı adım
function multiTarget(st) {
  const ref = st.toRef != null, names = [ref ? st.toRef : st.to].concat(st.toMore).map(v => String(v).trim()), txt = names.join(', ');
  const P = names.map(v => { const a = /\d/.test(v) ? parseAddrRef(v.toUpperCase()) : null; return a ? { r: a.r, c: a.c } : { r: null, c: X.colIndex(v.toUpperCase()) }; });
  if (P.some(p => (p.r == null) !== (P[0].r == null))) fail(`Hedefler karışık (to ${txt}): hepsi sütun (to I and J) ya da hepsi hücre (to I1 and K1) olmalı`);
  if (new Set(P.map(p => p.r + ':' + p.c)).size !== P.length) fail(`Aynı hedef iki kez yazılmış (to ${txt})`);
  let src = st.src || [];
  // choose A and B to I and J (tek adım): iki hedef yazıldıysa kaynak aranan sütunlardır (kaydın tamamı değil)
  if (!src.length && st.choose && !st.choose.all && (st.choose.cols.length === P.length || st.choose.cols.length === 1)) {
    src = st.choose.cols.map(v => ({ kind: 'col', v }));
    st = Object.assign({}, st, { src, list: Object.assign({}, st.list || {}, { cols: src.map(x => x.v) }) });
  }
  const n = src.length, m = P.length;
  const near = P.every((p, k) => !k || (p.c === P[k - 1].c + 1 && p.r === P[k - 1].r));
  if (near && (n === 0 || n === m)) return [Object.assign({}, st, { toMore: null })];
  if (n === 0) fail(`\`to ${txt}\`: hedefler yan yana değil; hangi sütun hangisine gidecek? Kaynağı yazın (ör. list A, B to ${txt.replace(/, /g, ' and ')})`);
  if (n !== m && n !== 1) fail(`${n} kaynak sütun, ${m} hedef yazılmış (to ${txt}); sayılar eşit olmalı (ör. list A, B to I and J)`);
  return P.map((_, k) => {
    const s = src[n === 1 ? 0 : k];
    return Object.assign({}, st, ref ? { toRef: names[k] } : { to: names[k] }, { toMore: null, text: '', src: [s],
      list: st.list ? Object.assign({}, st.list, { cols: s.kind === 'col' ? [s.v] : [] }) : st.list,
      names: st.names && st.names.length === m ? [st.names[k]] : st.names });
  });
}
async function execStep(ctx, st) {
  const keep = ctx.chain; ctx.itAddr = false; ctx.afterClear = null;
  const itFmt = !!(st.fmt && itSpots(st.text || '').length);   // center them: önceki adımın yazdığı listenin başlığı da
  fixTwoTarget(st, ctx.wb);
  st = itStep(ctx, nextStep(ctx, st));
  if (!st) { ctx.chain = []; return; }   // them boş (uyan satır yok): adım atlanır, zincir boş kalır
  if (st.fmt && st.fmtOnly && st.live) fail('`live`: hizalama / yazı biçimi canlı kurala bağlanmaz (Excel koşullu biçiminde de yok); live yazmadan çalıştırın');
  if (st.fmt && st.fmtOnly && (st.fmt.header || st.here)) return fmtDirect(ctx, st);
  if (st.toMore && st.toMore.length) {
    const parts = multiTarget(st);
    if (parts.length === 1) st = parts[0];
    else {
      // aralıklı hedefler (to I and L): her kaynak sütun kendi hedefine, aynı satırlarla
      let ch = ctx.chain; const n0 = ctx.res.steps.length, pc = [];
      // arama / seçim kutusu (choose) bir kez sorulur: önce satırlar seçilir, sonra her sütun o satırlarla yazılır
      if (st.choose || st.pickAsk) {
        const sel = Object.assign({}, st, { toMore: null, to: null, toRef: null, toMode: null, src: [], list: null, color: null, colorRules: null, names: null, sort: null, top: null, unique: null, text: '' });
        const save = ctx.opts; ctx.opts = Object.assign({}, save, { active: null });
        try { await execStep(ctx, sel); } finally { ctx.opts = save; }
        delete ctx.res.list; ctx.res.steps.length = n0;
        if (Array.isArray(ctx.chain)) { ch = ctx.chain; for (const p of parts) { p.choose = null; p.pickAsk = null; p.conds = []; p.rows = null; } }
        if (Array.isArray(ch) && !ch.length) { ctx.res.messages.push('Uyan satır yok; yazılmadı.'); return; }
      }
      for (const p of parts) { ctx.chain = ch; await execStep(ctx, p); pc.push(...(ctx.prevCols || [])); }
      ctx.prevCols = [...new Set(pc)]; ctx.prevExpr = null;
      const recs = ctx.res.steps.slice(n0).filter(s => Array.isArray(s.cells) && s.cells.length && Array.isArray(s.cells[0]));
      if (recs.length > 1) { const L = recs[recs.length - 1], sh = L.target || L.sheet; L.cells = [].concat(...recs.filter(s => (s.target || s.sheet) === sh).map(s => s.cells)); }
      return;
    }
  }
  const addr = ctx.itAddr, clr = ctx.afterClear; ctx.afterClear = null;
  // sonraki adımın them'i için: bu adımın kaynak sütunları; kaynak yazılmadıysa koşuldaki sütunlar (if A < 1000 move them … → A)
  try {
    const T = table(ctx.wb, ctx.si); let cols = (st.src || []).length && st.src.every(x => x.kind === 'col') ? st.src.map(x => resolveIn(ctx.wb, T, x.v)).filter(c => c >= 0) : [];
    const chooseFirst = !cols.length && !(st.src || []).length && st.choose && !st.choose.all;
    if (chooseFirst) for (const n of st.choose.cols) { const c = resolveIn(ctx.wb, T, n); if (c >= 0) cols.push(c); }
    if (!cols.length && !(st.src || []).length) for (const cd of st.conds || []) { const walk = n => { if (!n || typeof n !== 'object') return; if (n.k === 'name') { const c = resolveIn(ctx.wb, T, n.v); if (c >= 0) cols.push(c); } for (const k of ['a', 'b', 'c', 'obj']) if (n[k]) walk(n[k]); for (const k of ['items', 'args']) if (Array.isArray(n[k])) n[k].forEach(walk); }; walk(cd.ast); }
    // choose A and B get them to I and J: them = aranan sütunlar (tablonun tamamı değil); choose all → hepsi
    if (!cols.length && !(st.src || []).length && st.choose && !st.choose.all) for (const n of st.choose.cols) { const c = resolveIn(ctx.wb, T, n); if (c >= 0) cols.push(c); }
    ctx.prevCols = [...new Set(cols)];
  } catch (e) { ctx.prevCols = []; }
  // sonraki adımın them'i için: bu adım yalnız hesap yazdıysa (d*f · (d+c)*f, Adet) ve hedefi yoksa them = o hesap (d*f send them to J)
  { const sr = st.src || []; ctx.prevExpr = sr.length && sr.some(x => x.kind === 'expr') && sr.every(x => (x.kind === 'expr' || x.kind === 'col') && x.v) && st.to == null && !st.new && !st.append ? sr.map(x => x.v).join(', ') : null; }
  // except / hariç: dışarıda tutulan hücreler işten önce saklanır, sonra geri konur (yerinde işler); listede satır / sütun çıkarılır
  let exc = null; const nSteps = ctx.res.steps.length;
  if (st.except) { const P = exceptApply(ctx, st); st = P.st; exc = P.keep; }
  const FMt = st.fmt ? { nRec: ctx.res.steps.length, nMsg: ctx.res.messages.length } : null;
  ctx.fmtCells = FMt ? [] : null;
  await execStepMain(ctx, st);
  if (FMt && exc && exc.length) { const ex = new Set(exc.map(x => ctx.si + ':' + x[0] + ':' + x[1])); ctx.fmtCells = (ctx.fmtCells || []).filter(q => !ex.has(q.join(':'))); }
  if (exc && exc.length) {
    const set = new Set(exc.map(x => x[0] + ':' + x[1]));
    for (const [r, c, o] of exc) ctx.wb.setCell(ctx.si, r, c, o);
    ctx.wb.recalc();
    for (let k = nSteps; k < ctx.res.steps.length; k++) { const rec = ctx.res.steps[k]; if (rec && Array.isArray(rec.cells) && rec.sheet === ctx.wb.sheets[ctx.si].name) rec.cells = rec.cells.filter(x => !set.has(x[0] + ':' + x[1])); }
    ctx.res.messages.push('Dışarıda tutuldu (değişmedi): ' + st.except.items.map(x => x.text).join(', ') + '.');
  }
  if (clr && clr.length) {
    const n = ctx.res.steps.length, nm = ctx.res.messages.length, ch = ctx.chain, errs = [];
    const cs = parseStep('clear ' + cellsText(clr, ''), 0, st.index, errs); if (errs.length) fail(errs[0].msg);
    await execStepMain(ctx, cs); ctx.res.steps.length = n; ctx.res.messages.length = nm; ctx.chain = ch;
  }
  if (FMt) fmtAfter(ctx, st, FMt, itFmt);
  if (addr && Array.isArray(keep) && !st.del && !st.move) ctx.chain = keep;
}
async function execStepMain(ctx, st) {
  const tb = st.extras && st.extras.find(x => x.kind === 'table');
  if (tb) return doTable(ctx, tb);
  // here: sonuç tıklanan hücreye (list D when > 7 color green here)
  if (st.here) {
    const a = ctx.home != null ? ctx.homeActive : ctx.opts.active, w = '`' + st.here.word + '`';
    if (st.to != null || st.new) fail(w + ' ile `to` / `new` birlikte yazılmaz; biri yeter (here = tıkladığınız hücre)');
    if (!a || a.r == null) fail(w + ': önce sonucun yazılacağı boş hücreye tıklayın (ya da to K1 yazın)');
    st = Object.assign({}, st, { to: X.addr(a.r, a.c), toRef: null, toMode: null, here: null });
  }
  if (st.fromTbl) return tblFrom(ctx, st);   // list Ad from table X
  if (st.toTbl) return tblTo(ctx, st);       // add A5, B5, C3 to H and table X
  const ru =st.extras && st.extras.find(x => ['rule', 'rules', 'delrule', 'lives', 'dellive', 'copyrule'].includes(x.kind));
  if (ru) return ru.kind === 'rule' ? doRuleMulti(ctx, ru) : ru.kind === 'rules' ? doRules(ctx, ru) : ru.kind === 'delrule' ? doDelRule(ctx, ru) : ru.kind === 'lives' ? doLives(ctx, ru) : ru.kind === 'dellive' ? doDelLive(ctx, ru) : doCopyRule(ctx, ru);
  if (st.live && (st.values || (st.extras && st.extras.length) || st.append)) fail('`live`: canlı liste (list … to Sayfa2!A1 live) ya da canlı boyama (color red if Fiyat > 3000 live) olur; değer listesi, grafik / görsel ve append Sayfa ile olmaz');
  const lk = st.extras && st.extras.find(x => x.kind === 'lookup');
  if (lk) return lookupStep(ctx, lk);
  if (st.values) return execValues(ctx, st);
  if (st.append && !st.appendTo) { const A = appendAsTarget(ctx.wb, ctx.si, st); if (A && A.st) st = A.st; else if (A && A.note) ctx.res.messages.push(A.note); }
  if (!(st.live && (st.to != null || st.new))) st = await cellCond(ctx, st);   // canlı listede K1 başvurusu formülde kalır (K1 değişince sonuç da değişir)
  if (!st) return;
  if (st.from) {
    const wb = ctx.wb, S = wb.sheetIndex(String(st.from.sheet).trim());
    if (S < 0) fail((st.from.implicit ? '`' + st.from.sheet + '!`' : '`from`') + ': «' + st.from.sheet + '» sayfası yok' + hint(st.from.sheet, sheetNames(wb)));
    if (S !== ctx.si) {
      const home = ctx.si, hname = wb.sheets[home].name, a = ctx.opts.active;
      // hedef (yazılmışsa ve sayfa belirtilmemişse) etkin sayfadadır; yazılmamışsa etkin boş hücre
      if (st.to != null && st.toRef == null && st.toMode !== 'sheet' && wb.sheetIndex(String(st.to).trim()) < 0) { st.toRef = st.to; st.to = hname; st.toMode = null; }
      else if (st.to == null && !st.new && !st.append && !st.del && !st.move && !st.paint && !st.erase && !st.agg.length && !(st.color && !st.list) && !(st.extras && st.extras.some(x => x.kind === 'graph')) && a && a.r != null && !filled(wb.cell(home, a.r, a.c))) {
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
// çalışma anı hatası (sütun / sayfa / def / renk bulunamadı) → konumlu hata { step, msg, s, e, word, fix?, rt }: düzeltme şeridi ve blok
// paneli sözcüğün altını çizer, ileti «`X` mı?» diyorsa öneriyi yazar. Sözcük adımın metninde (tırnak dışı, tam sözcük) aranır.
function rtErrors(line, P, k, msg) {
  const st = P && P.steps[k]; if (!st || !line || typeof msg !== 'string') return [];
  const m = /`([^`\n]+)`(?:\s+adında fonksiyon \(def\))?(?:\s+(?:sütunu|rengi))?\s+(?:bulunamadı|tanınmıyor|yok)|«([^»\n]+)»\s+(?:sayfası|adında sütun ya da sayfa)\s+yok/.exec(msg);
  if (!m) return [];
  const word = m[1] != null ? m[1] : m[2], sheet = m[1] == null;
  const a = st.s || 0, b = P.steps[k + 1] && P.steps[k + 1].s > a ? P.steps[k + 1].s : line.length;
  const re = new RegExp('(?<![\\p{L}\\p{N}_])' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}_])', 'gu');
  let pos = -1; re.lastIndex = a; let x;
  while ((x = re.exec(line)) && x.index < b) { if ((line.slice(a, x.index).match(/"/g) || []).length % 2 === 0) { pos = x.index; break; } }
  if (pos < 0) return [];
  const out = { step: k, msg, s: pos, e: pos + word.length, word, rt: true };
  if (sheet) out.sheet = true;
  const h = /^;\s*`([^`\n]+)` mı\?/.exec(msg.slice(m.index + m[0].length));
  if (h) { const f = h[1]; out.fix = RE_PARAM.test(f) ? f : sheet ? '"' + f + '"' : '`' + f + '`'; }
  return [out];
}
// ================= Konuşma dili (İngilizce) =================
// Motorun anlamadığı cümle, motor diline çevrilip yeniden denenir (asıl yazım çalışıyorsa hiç dokunulmaz):
//   send them to Sayfa2 · put those into K · show A where less than 2000 · make 2 row green · highlight B in yellow
//   move the smallest of them to M1 · then add B too · list a and make them green if A<1000 and get them to B
const SPEAK_ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, last: -1 };
const SPEAK_COLOR = 'red|green|blue|yellow|orange|purple|pink|gray|grey|white';
const SPEAK_RULES = [
  [/\b(?:and\s+then|after\s+that|afterwards|and\s+finally|finally)\b/gi, 'then'],
  // make / do = «yap» (emir): make copy them to K → copy them to K · make them move to K → move them to K · make a list of A → list A
  [/\b(?:make|do)\s+(?:a\s+|an\s+|the\s+)?(?=(?:copy|list|sum|move|delete|del|clear|count|average|avg|min|max|sort|get|add|append|send|put|place|write|show|display|find|total|remove|highlight|paint)\b)/gi, ''],
  [/\b(?:make|do)\s+(them|it|those|these)\s+(copy|list|sum|move|delete|del|clear|count|average|avg|min|max|sort|get|add|append|send|put|place|write|show|display|find|total|remove|highlight|paint)\b/gi, '$2 $1'],
  [/\b(list|copy|sum|count|average|avg|min|max|total)\s+of\b/gi, '$1'],
  [/\s+(?:and\s+)?(?:also|too|as\s+well)\s*$/gi, ''], [/^\s*also\s+/gi, ''], [/\bthen\s+also\b/gi, 'then'],
  [/\b(?:please|kindly|just|the|too|as\s+well)\b/gi, ' '],
  [/\b(?:is\s+|are\s+)?(?:greater|more|bigger|larger|higher)\s+than\s+or\s+equal(?:\s+to)?\b/gi, '>='],
  [/\b(?:is\s+|are\s+)?(?:less|smaller|lower|fewer)\s+than\s+or\s+equal(?:\s+to)?\b/gi, '<='],
  [/\bat\s+least\b/gi, '>='], [/\bat\s+most\b/gi, '<='],
  [/\b(?:is\s+|are\s+)?(?:(?:greater|more|bigger|larger|higher)\s+than|above|over|exceeds?)\b/gi, '>'],
  [/\b(?:is\s+|are\s+)?(?:(?:less|smaller|lower|fewer)\s+than|below|under)\b/gi, '<'],
  [/\b(?:(?:is\s+|are\s+)?not\s+equal(?:\s+to)?|(?:does\s+not|doesn't)\s+equal|isn't|aren't)\b/gi, '!='],
  [/\b(?:(?:is\s+|are\s+)?equal\s+to|equals|is\s+exactly)\b/gi, '=='],
  [/\b(?:where|whose|which\s+are|that\s+are|which\s+is|that\s+is|only\s+if)\b/gi, 'if'],
  [/\b(?:is|are)\s+(?=[<>=!])/gi, ''],
  [/\bif\s+(?:it|they|them)\s+(?=[<>=!])/gi, 'if '],
  [/\b(?:rows?|lines?)\s+(\d+)\s*(?:-|to|through|thru)\s*(\d+)\b/gi, 'rows $1:$2'],
  [/\b(?:row|line)\s+(\d+)\b/gi, 'rows $1'],
  [/\b(\d+)(?:st|nd|rd|th)?\s+(?:row|line)\b/gi, 'rows $1'],
  [/\b(?:into|onto|in\s+to|over\s+to)\b/gi, 'to'],
  [/\bto\s+(?:column|col|sheet|cell)\s+/gi, 'to '],
  [/\bcolumn\s+([A-Za-z]{1,2})\b/gi, '$1'], [/\b([A-Za-z]{1,2})\s+column\b/gi, '$1'],
  [/\bmake\s+colou?r\b/gi, 'color'],
  [/\b(?:make|turn|set)\s+((?:[^\s]+\s+){1,2}?)(?:to\s+)?colou?r(?:ed)?\b/gi, 'color $1'],
  [/\b(?:highlight|mark|shade|fill)\b/gi, 'color'],
  [new RegExp('\\b(?:in|as|with)\\s+(?=(?:' + SPEAK_COLOR + ')\\b)', 'gi'), ''],
  [/\b(?:those|these|the\s+ones|ones)\b/gi, 'them'],
  [/\b(?:send|put|place|write|paste|transfer|carry|bring)\b/gi, 'copy'],
  [/\b(?:show|display|find|give\s+me|take)\b/gi, 'list'],
  [/\b(?:remove|erase)\b/gi, 'delete'],
  [/\b(?:smallest|lowest|minimum|least)\b/gi, 'min'], [/\b(?:largest|biggest|highest|maximum|greatest)\b/gi, 'max'],
  [/\b(?:total|add\s+up)\b/gi, 'sum'], [/\bmean\b/gi, 'average'], [/\b(?:number\s+of|how\s+many)\b/gi, 'count'],
  [/\b(min|max|sum|avg|average|count)\s+(?:of|one|value|values)\b/gi, '$1'],
  [/\b(?:named\s+as|named|called|call\s+it|titled|with\s+(?:header|title|name))\b/gi, 'name'],
  [/\b(?:move|copy|list|get)\s+(min|max|sum|avg|average|count)\b/gi, '$1']
];
// if KOŞUL İŞ else if KOŞUL2 İŞ2 else İŞ3 → her dal ayrı adım çifti (all if … then İŞ); sonraki dallar öncekilerin koşuluna uymayan satırlar.
// Kısa dal: yalnız renk (else blue) ya da yalnız hedef (else to M) yazılırsa ilk dalın işi o parçası değiştirilerek kullanılır.
// koşul kısaltmaları: if A, B < 2000 → if (A < 2000 and B < 2000) · if A < 200 B > 10 → if A < 200 and B > 10 (yan yana yazılan koşullar «ve» sayılır)
function speakConds(t) {
  const N = '[\\p{L}_][\\p{L}\\p{N}_]*', OP = '(?:[<>]=?|==|!=)', V = '(?:-?\\d+(?:[.,]\\d+)?|\u0001\\d+\u0001|[\\p{L}_][\\p{L}\\p{N}_]*)';
  t = t.replace(new RegExp('(\\b(?:if|when|rule|live|and|or|not|eğer|eger)\\s+|\\(\\s*)(' + N + '(?:\\s*,\\s*(?:and\\s+|ve\\s+)?' + N + ')+)\\s*(' + OP + ')\\s*(' + V + ')', 'giu'),
    (m, pre, list, op, v) => pre + '(' + list.split(/\s*,\s*(?:and\s+|ve\s+)?/i).map(c => c + ' ' + op + ' ' + v).join(' and ') + ')');
  for (let k = 0; k < 8; k++) { const t2 = t.replace(new RegExp('(' + OP + '\\s*' + V + ')\\s*,?\\s+(?=' + N + '\\s*' + OP + ')', 'giu'), (m, a) => /\s(?:and|or|ve|veya)$/i.test(a) ? m : a + ' and '); if (t2 === t) break; t = t2; }
  return t;
}
// canlı kural zinciri: rule [live] [if] A < 2000 color green else if A > 3000 color yellow else color brown
//   → rule A < 2000 color green then rule not (A < 2000) and (A > 3000) color yellow then rule not (A < 2000) and not (A > 3000) color brown
function speakRuleElse(t) {
  t = t.replace(/(^|\bthen\s+)rule\s+(?:live\s+)?if\s+/gi, '$1rule ');
  const isColor = w => Object.prototype.hasOwnProperty.call(COLORS, fold(w)) || /^#[0-9a-f]{3,8}$/i.test(w);
  const STY = /(?:^|\s)(?=(?:make\s+|then\s+)?(?:(?:it|them|this)\s+)?(?:color|colour|paint|text|bold|renk|boya|kalin|kalın)\b)/i;
  return t.replace(/(^|\bthen\s+)(rule\s(?:(?!\bthen\b)[^])*?\b(?:else|elif|otherwise)\b(?:(?!\bthen\b)[^])*)/gi, (m, pre, seg) => {
    const tail = /\s+$/.exec(seg) ? ' ' : '';
    const body = seg.replace(/^rule\s+/i, '').replace(/\blive\b/gi, ' ').replace(/\belif\b/gi, 'else if').replace(/\botherwise\b/gi, 'else').replace(/\bor\s+else\b/gi, 'else');
    const B = [];
    for (const raw of body.split(/\belse\b/i)) {
      let x = raw.trim().replace(/^(?:and|then)\s+|\s+(?:and|then)$/gi, '').replace(/^if\s+/i, '').trim(); if (!x) return m;
      let cond = '', sty = ''; const k = x.search(STY);
      if (k >= 0) { cond = x.slice(0, k).trim(); sty = x.slice(k).trim().replace(/^(?:make|then)\s+/i, '').replace(/^(?:it|them|this)\s+/i, '').replace(/^(?:paint|colour|renk|boya)\b/i, 'color'); }
      else { const w = x.split(/\s+/), last = w[w.length - 1]; if (!isColor(last)) return m; sty = 'color ' + last; cond = w.slice(0, -1).join(' ').replace(/\s+(?:make|then|is|to)$/i, ''); }
      B.push({ cond, sty });
    }
    if (B.length < 2 || !B[0].cond || B.slice(1, -1).some(b => !b.cond)) return m;
    const prev = [], out = [];
    B.forEach((b, i) => { out.push('rule ' + (i ? prev.map(c => 'not (' + c + ')').concat(b.cond ? ['(' + b.cond + ')'] : []).join(' and ') : b.cond) + ' ' + b.sty); if (b.cond) prev.push(b.cond); });
    return pre + out.join(' then ') + tail;
  });
}
function speakElse(t) {
  t = t.replace(/\belif\b/gi, 'else if').replace(/\botherwise\b/gi, 'else').replace(/\bor\s+else\b/gi, 'else');
  if (!/\belse\b/i.test(t)) return null;
  const segs = t.split(/\belse\b/i).map(s => s.trim().replace(/^(?:then|and)\s+|\s+(?:then|and)$/gi, '')); if (segs.some(s => !s)) return null;
  const VERB = /\s(?=(?:make|color|colour|paint|copy|move|list|get|delete|del|clear|sum|count|min|max|avg|average|add|append)\b)/i;
  const isColor = w => Object.prototype.hasOwnProperty.call(COLORS, fold(w)) || /^#[0-9a-f]{3,8}$/i.test(w);
  // dal → { cond, act }
  const cut = (s, first) => {
    let m = /^if\s+/i.exec(s);
    if (m) {
      const body = s.slice(m[0].length), parts = splitSteps('if ' + body);
      if (parts.length > 1) return { cond: parts[0].src.trim().replace(/^if\s+/i, ''), act: parts.slice(1).map(p => p.src.trim()).join(' then ') };
      const v = VERB.exec(body); if (v) return { cond: body.slice(0, v.index).trim(), act: body.slice(v.index).trim() };
      // kısa dal: if A < 2000 yellow → son sözcük renk
      const w = body.split(/\s+/), last = w[w.length - 1]; if (!first && w.length > 1 && isColor(last)) return { cond: w.slice(0, -1).join(' '), act: last };
      return null;
    }
    if (first) {
      // koşul son adımdaki son if (Kdvli() if Tutar > 50 to I then color them red if > 100 else green → «> 100»)
      let k = -1; const ps = splitSteps(s), lp = ps[ps.length - 1], re = /\sif\s/gi; let m2; while ((m2 = re.exec(lp.src))) k = lp.s + m2.index;
      if (k < 0) k = s.search(/\sif\s/i);
      // if yoksa when (center Tutar when Tutar > 10 otherwise left · color B green when B > 10 else red)
      if (k < 0 && !splitSteps(s).some(p => /(^|\s)(?:color|colou?r|paint|renk|boya)(\s|$)/i.test(p.src))) k = s.search(/\swhen\s/i);
      if (k < 0) return null; return { pre: true, cond: s.slice(k).replace(/^\s*(?:if|when)\s+/i, '').trim(), act: s.slice(0, k).trim() }; }
    return { cond: null, act: s };
  };
  const B = segs.map((s, i) => cut(s, !i)); if (B.some(b => !b) || !B[0].cond) return null;
  let prefix = '';
  if (B[0].pre) { const ps = splitSteps(B[0].act); if (ps.length > 1) { prefix = ps.slice(0, -1).map(p => p.src.trim()).join(' then ') + ' then '; B[0].act = ps[ps.length - 1].src.trim(); } }
  const a0 = B[0].act;
  for (let i = 1; i < B.length; i++) {
    const a = B[i].act, w = a.split(/\s+/);
    if (w.length === 1 && isColor(w[0])) { const k = a0.split(/\s+/).findIndex(isColor); if (k < 0) return null; const z = a0.split(/\s+/); z[k] = w[0]; B[i].act = z.join(' '); }
    else if (/^to\s+\S+$/i.test(a)) { if (!/\bto\s+\S+/i.test(a0)) return null; B[i].act = a0.replace(/\bto\s+\S+/i, a); }
    else {
      // yalnız biçim dalı (center B if B > 10 else right): hedef ilk daldan (right B)
      const fa = extractFmt(a), f0 = extractFmt(a0);
      if (fa && !fa.err && fa.only && !fa.rest.trim() && f0 && !f0.err && f0.only && f0.rest.trim()) B[i].act = a + ' ' + f0.rest.replace(/\s+/g, ' ').trim();
    }
  }
  // dalların işi yalnız rengi farklı aynı boyama (… then color them red if > 100 else green) ya da hedefli yazma (Kdvli() to I color red if > 100 else green):
  // tek adımda renk zinciri (color them red when (> 100) color green when not (> 100)) → them bir kez çözülür, koşul hücre hücre (value = hücrenin değeri)
  {
    const w0 = a0.split(/\s+/), k0 = w0.findIndex(isColor), verb = w => /^(?:color|colour|paint)$/i.test(w);
    const hasTo = /(^|\s)to\s+\S/i.test(a0), vi = w0.findIndex(verb);
    const paintLike = !!prefix && vi === 0 && k0 > 0 && w0.length > 2 && !hasTo;
    const targeted = B[0].pre && hasTo && vi > 0 && k0 === w0.length - 1 && k0 === vi + 1;
    const cs = (paintLike || targeted) ? B.slice(1).map(b => {
      const w = b.act.split(/\s+/);
      if (w.length === 2 && /^(?:color|colour|paint|make)$/i.test(w[0]) && isColor(w[1])) return w[1];
      if (w.length === w0.length && w.every((x, m) => m === k0 ? isColor(x) : x === w0[m])) return w[k0];
      return null;
    }) : null;
    if (cs && cs.every(Boolean)) {
      const prev2 = [B[0].cond]; let s = a0 + ' when (' + B[0].cond + ')';
      B.slice(1).forEach((b, i) => { s += ' color ' + cs[i] + ' when ' + prev2.map(c => 'not (' + c + ')').concat(b.cond ? ['(' + b.cond + ')'] : []).join(' and '); if (b.cond) prev2.push(b.cond); });
      return prefix + s;
    }
  }
  const out = [], prev = [];
  B.forEach((b, i) => {
    const eff = prev.map(c => 'not (' + c + ')').concat(b.cond ? ['(' + b.cond + ')'] : []).join(' and ');
    out.push((i || prefix ? 'all ' : '') + 'if ' + eff + ' then ' + b.act); if (b.cond) prev.push(b.cond);
  });
  return prefix + out.join(' then ');
}
const TXT_W = [
  ['title', '(?:title(?:\\s*case)?|titlecase|capitali[sz]e(?:d)?(?!\\s+(?:the\\s+)?(?:first|initial))|proper(?:\\s*case)?|capitals?(?!\\s+(?:the\\s+)?(?:first|initial))|capital\\s+letters?|(?:first\\s+letters?|initials?|ba[sş]\\s+harf(?:ler)?(?:i)?|ilk\\s+harfler(?:i)?)\\s+(?:to\\s+)?(?:upper(?:\\s*case)?|capitals?|big|b[uü]y[uü]k)|(?:upper(?:\\s*case)?|capitali[sz]e|capital|big)\\s+(?:first\\s+letters?|initials?))'],
  ['capitalize', '(?:sentence(?:\\s*case)?|c[uü]mle(?:\\s+d[uü]zeni)?)'],
  ['upper', '(?:upper(?:\\s*case)?|all\\s+caps|caps|b[uü]y[uü]k(?:\\s+harf(?:le)?)?)'],
  ['lower', '(?:lower(?:\\s*case)?|k[uü][cç][uü]k(?:\\s+harf(?:le)?)?)'],
  ['strip', '(?:trim|strip|k[ıi]rp)']
];
function speakText(s, COLS) {
  const TAIL = '((?:\\s+(?:to|if|name|color|colour|when|link|rows|all|except|hariç|haric|excluding|eğer|eger)\\b.*)?)';
  const VERB = '(?:(?:make|do|convert|change|turn|set|yap)\\s+)?';
  // kullanıcı isteği (30.11, ikinci karar): «make upper B» / «make B upper» = hepsi büyük (upper B ile aynı); baş harfler için title / first letter upper
  for (const [fn, W] of TXT_W) {
    let m = new RegExp('^' + VERB + W + '\\s+(?:(?:of|for|in|on)\\s+)?(' + COLS + ')' + TAIL + '$', 'iu').exec(s), cols, tail;
    if (m) { cols = m[1]; tail = m[2]; }
    else if ((m = new RegExp('^' + VERB + '(' + COLS + ')\\s+(?:(?:to|into|in)\\s+)?' + W + '(?:\\s+(?:yap|et))?' + TAIL + '$', 'iu').exec(s))) { cols = m[1]; tail = m[2]; }
    else if (fn === 'title' && (m = new RegExp('^' + VERB + '(?:first\\s+letters?|initials?)\\s+(?:of\\s+)?(' + COLS + ')\\s+(?:to\\s+)?(?:upper(?:\\s*case)?|capitals?|big)' + TAIL + '$', 'iu').exec(s))) { cols = m[1]; tail = m[2]; }
    if (!m) continue;
    const cs = cols.split(/\s*,\s*/).filter(Boolean);
    if (!cs.length || cs.some(c => Object.prototype.hasOwnProperty.call(KW, fold(c)) || IT_W.has(fold(c)) || LOGIC.has(c))) return null;
    tail = (tail || '').trim();
    if (/(^|\s)to\s/i.test(tail)) return 'list ' + cs.map(c => fn + '(' + c + ')').join(', ') + ' ' + tail;
    return cs.map((c, k) => (k ? 'all ' : '') + 'list ' + fn + '(' + c + ')' + (tail ? ' ' + tail : '') + ' same row to ' + c).join(' then ');
  }
  return null;
}
function speak(line, wb, si) {
  let t = cleanText(line).trim(); if (!t || t[0] === '=' || /^def\s/i.test(t)) return null;
  let T = null; try { T = wb && wb.sheets ? table(wb, si != null ? si : wb.active) : null; } catch (e) { T = null; }
  // tırnak içi korunur
  const keep = []; t = t.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`/g, m => { keep.push(m); return '\u0001' + (keep.length - 1) + '\u0001'; });
  // sıra sayılı sütun: second column · column 2 · 2nd column → tablonun o sütunu
  const nthCol = n => { if (!T || !T.cols.length) return null; const c = n < 0 ? T.cols[T.cols.length - 1] : T.cols[n - 1]; return c ? c.letter : null; };
  t = t.replace(/\b(?:from\s+)?(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|\d+(?:st|nd|rd|th))\s+(?:column|col)\b/gi, (m, w) => { const n = SPEAK_ORD[w.toLowerCase()] || parseInt(w, 10); return nthCol(n) || m; });
  t = t.replace(/\b(?:from\s+)?(?:the\s+)?(?:column|col)\s+(\d+)\b/gi, (m, d) => nthCol(+d) || m);
  // üs ve yüzde: d^2 → d**2 · %18 / 18% → (18/100)
  // mod (Puan % 2 == 1 · %2==1 · if % 2 == 0): işlenenden sonra ya da ardından karşılaştırma gelen % yüzde değildir
  t = t.replace(/\^/g, '**').replace(/(?<![\p{L}\p{N}_)\]]\s*)%\s*(\d+(?:[.,]\d+)?)(?![\d.,]|\s*(?:==|!=|<>|=))/gu, (m, n) => '(' + n.replace(',', '.') + '/100)').replace(/(\d+(?:\.\d+)?)\s*%(?!\s*\d)/g, '($1/100)');
  // grafik emir gibi: make graph to H2 x A y C · create a pie chart … · draw line graph … → add [tür] graph … ; graph of Tutar by Müşteri → graph x Müşteri y Tutar
  {
    const GT = Object.keys(GTYPES).join('|'), GW = '(?:graph|chart|plot|grafik|grafiği|grafigi)';
    t = t.replace(new RegExp('(^|\\bthen\\s+|\\band\\s+|\\bve\\s+)(?:(?:please\\s+)?(?:make|create|draw|insert|show|plot|build|generate|give|put|do|yap|çiz|ciz|oluştur|olustur)\\s+)(?:me\\s+)?(?:(?:a|an|the|new|bir)\\s+)*(?:(' + GT + ')\\s+)?' + GW + '(?![\\p{L}\\p{N}_])', 'giu'), (m, pre, ty) => (/^(?:and|ve)\s/i.test(pre) ? 'then ' : pre) + 'add ' + (ty ? ty + ' ' : '') + 'graph');
    t = t.replace(/\b(graph)\s+(?:of|for)\s+([\p{L}_][\p{L}\p{N}_]*)\s+(?:by|per|vs|versus|against|over)\s+([\p{L}_][\p{L}\p{N}_]*)/giu, '$1 x $3 y $2');
    t = t.replace(/\b(add (?:[a-z]+ )?graph\b[^]*?)\s+(?:called|named|titled|with (?:the )?(?:title|name))\s+/gi, '$1 name ');
  }
  // veri çubuğu / renk ölçeği emir gibi: make bar A color green · bar A green · A bar green solid · make scale A blue → rule A bar green
  {
    const VW = '(?:data\\s*bars?|bars?|colou?r\\s+scale|scale|çubuk|cubuk|skala)(?!\\s+(?:graph|chart|grafik)\\b)', TG = '(?!(?:rule|color|colou?r|if|to|then|and|for|on|in|of|graph|chart|grafik)\\b)[\\p{L}_][\\p{L}\\p{N}_]*(?::[A-Za-z]{1,3}\\d+)?', ST = '(^|\\bthen\\s+|\\band\\s+|\\bve\\s+)';
    const kind = w => /scale|skala/i.test(w) ? 'scale' : 'bar';
    const TGL = TG + '(?:\\s*(?:,\\s*(?:(?:and|ve)\\s+)?|\\s(?:and|ve)\\s+)' + TG + ')*';
    const fix = (pre, tg, w, rest) => (/^(?:and|ve)\s/i.test(pre) ? 'then ' : pre) + 'rule ' + tg.replace(/\s*(?:,\s*(?:(?:and|ve)\s+)?|\s(?:and|ve)\s+)/giu, ',') + ' ' + kind(w) + (rest && rest.trim() ? ' ' + rest.trim() : '') + (/\s$/.test(rest || '') ? ' ' : '');
    t = t.replace(new RegExp(ST + '(?:(?:make|do|add|draw|show|put|create|yap)\\s+)?(?:(?:a|the)\\s+)?(' + VW + ')\\s+(?:(?:for|on|in|to|of)\\s+)?(' + TGL + ')((?:(?!\\bthen\\b).)*)', 'giu'), (m, pre, w, tg, rest) => fix(pre, tg, w, rest));
    t = t.replace(new RegExp(ST + '(?:make\\s+)?(' + TGL + ')\\s+(' + VW + ')(?![\\p{L}\\p{N}_])((?:(?!\\bthen\\b).)*)', 'giu'), (m, pre, tg, w, rest) => /^rule$/i.test(tg) ? m : fix(pre, tg, w, rest));
  }
  for (const [re, to] of SPEAK_RULES) t = t.replace(re, to);
  t = t.replace(/\s+/g, ' ').trim();
  // also: ardından yalnız renk / başlık geliyorsa aynı işin eki (and), başka iş geliyorsa yeni adım (then)
  t = t.replace(/\b(?:and\s+)?also\s+([^]*?)(?=\b(?:also|then)\b|$)/gi, (m, seg) => (/^(?:(?:make\s+)?(?:colou?r|paint)\s+\S+|name\s+\S+)\s*$/i.test(seg.trim()) ? 'and ' : 'then ') + seg);
  // B add them · add them from B → add B (adım bölünmeden önce: «add them» ayrı adım sanılmasın)
  t = t.replace(/(^|\bthen\s+|\band\s+)(?:from\s+)?([\p{L}_][\p{L}\p{N}_]*)\s+(?:add|append|include)\s+(?:them|it|this)(?=\s*(?:$|\bthen\b|\band\b))/giu, (m, a, c) => IT_W.has(fold(c)) ? m : a + 'add ' + c);
  t = t.replace(/\b(?:add|append|include)\s+(?:them|it|this)\s+from\s+([\p{L}_][\p{L}\p{N}_]*)/giu, 'add $1');
  t = speakConds(t);
  t = speakRuleElse(t);
  t = speakElse(t) || t;
  const sheets = wb && wb.sheets ? wb.sheets.map(s => s.name) : [];
  const COLS = '[\\p{L}_][\\p{L}\\p{N}_]*(?:\\s*,\\s*[\\p{L}_][\\p{L}\\p{N}_]*)*';
  const steps = splitSteps(t).map(p => p.src.trim()).filter(Boolean).map((s, i) => {
    // karşılaştırma var, if yok: özne kaynak sütun (list A < 2000 → list A if < 2000)
    if (/(?:[<>]=?|==|!=)/.test(s) && !/(^|\s)(if|when|rule|eğer|eger|olunca)(\s|$)/i.test(s)) s = s.replace(/\s*((?:[<>]=?|==|!=))/, ' if $1');
    // sayfa adı hedef: send them Sayfa2 → copy them to Sayfa2
    if (!/(^|\s)(to|from|in)(\s|$)/i.test(s)) for (const n of sheets) { if (/\s/.test(n)) continue; const re = new RegExp('(^|\\s)' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'iu'); if (re.test(s) && s.trim().length > n.length) { s = s.replace(re, '$1to ' + n); break; } }
    // satır + renk: make rows 2 green → color green rows 2
    { const m = /(^|\s)(rows \d+(?::\d+)?)(?=\s|$)/i.exec(s); if (m && /(^|\s)(color|colour|make|paint)(\s|$)/i.test(s) && m.index + m[0].length < s.length) s = (s.slice(0, m.index) + s.slice(m.index + m[0].length)).trim() + ' ' + m[2]; }
    // hesap sözle: multiply A4, C5 and D6 → A4*C5*D6 · divide A by B → A/B · subtract B from A → A-B
    { let m = /^(?:multiply|product(?: of)?|times|çarp|carp)\s+(.+?)(?=\s+(?:to|copy|name|link|color|if)\b|$)(.*)$/iu.exec(s);
      if (m) { const it = m[1].split(/\s*(?:,|\band\b|\bve\b|\bby\b|\bwith\b|\bx\b)\s*/i).filter(Boolean); if (it.length > 1) s = it.join('*') + m[2]; }
      else if ((m = /^(?:divide|böl|bol)\s+(\S+)\s+(?:by|with)\s+(\S+)(.*)$/iu.exec(s))) s = m[1] + '/' + m[2] + m[3];
      else if ((m = /^(?:subtract|çıkar|cikar)\s+(\S+)\s+from\s+(\S+)(.*)$/iu.exec(s))) s = m[2] + '-' + m[1] + m[3]; }
    // metni biçimle (yerinde ya da to ile başka yere): title B · capitalize B, C · B title · make title B, A ·
    // make first letter upper B · first letter upper B · capital(s) B · make B capital · uppercase first letter B · B baş harf büyük → title (her sözcüğün
    // baş harfi büyük) · upper / lower / trim · sentence B (yalnız ilk harf büyük, Python capitalize). Arkasına to K · if … · name · color · except gelebilir.
    s = speakText(s, COLS) || s;
    // hesap + send to J (them yazılmadan): d*f copy to J → d*f to J
    if (!/^copy\b/i.test(s)) s = s.replace(/\s+copy\s+(?=to\s)/i, ' ');
    // parantezle başlayan hesap: (d+c)*f to J → list (d+c)*f to J
    if (/^\(/.test(s)) s = 'list ' + s;
    if (i) {
      // özet + hedef, kaynak yok: min to M1 → min them to M1
      s = s.replace(/^(min|max|sum|avg|average|count)\s+(?=to\s)/i, '$1 them ');
      // yanına ekle: add B · add B to them · B add · add them from B → son listenin sağındaki boş sütuna
      let m = new RegExp('^(?:add|append|include)\\s+(?:(?:them|it|this)\\s+)?from\\s+(' + COLS + ')$', 'iu').exec(s)
        || new RegExp('^(?:add|append|include)\\s+(' + COLS + ')(?:\\s+(?:to|next to|beside|with)\\s+(?:them|it))?$', 'iu').exec(s)
        || new RegExp('^(?:from\\s+)?(' + COLS + ')\\s+(?:add|append|include)(?:\\s+(?:them|it|this))?$', 'iu').exec(s);
      if (m && !IT_W.has(fold(m[1]))) s = 'list ' + m[1] + ' to __next__';
    }
    return s;
  });
  let out = steps.join(' then ').replace(/\u0001(\d+)\u0001/g, (m, k) => keep[+k]);
  return out && out !== cleanText(line).trim() ? out : null;
}
async function run(wb, line, opts) {
  const r = await runCore(wb, line, opts);
  if (r.ok || r.cancelled || r.needConfirm || !wb || !wb.sheets) return r;
  let alt = null; try { alt = speak(line, wb, opts && opts.si); } catch (e) { alt = null; }
  if (!alt) return r;
  const r2 = await runCore(wb, alt, opts);
  if (r2.ok) { r2.understood = alt; r2.messages.unshift('Şöyle anlaşıldı: ' + alt); return r2; }
  if (r2.needConfirm || r2.cancelled) { r2.understood = alt; return r2; }
  if (/(^|\bthen\s+)rule\s+\S+\s+(?:bar|scale)\b/i.test(alt)) { r2.understood = alt; r2.error = 'Şöyle anlaşıldı: ' + alt + '\n' + r2.error; return r2; }   // make bar A …: hata çubuk / ölçek kuralınınki olsun
  return r;
}
function runCore(wb, line, opts) { return fmtWithHeads(wb, line, () => runCoreX(wb, line, opts)); }
async function runCoreX(wb, line, opts) {
  opts = opts || {};
  const res = { ok: true, messages: [], steps: [] };
  const bad = (msg, extra) => Object.assign({ ok: false, error: msg, messages: [], steps: [] }, extra || {});
  if (!wb || !wb.sheets) return bad('Çalışma kitabı yok');
  // çıplak tablo adı (Tablo1 make A3 green) · tek / çift · sıralı getir: ayrıştırmadan önce yeniden yazılır
  let preN = null;
  { let pr = null; try { pr = preLine(line, wb, opts.si != null ? opts.si : wb.active); } catch (e) { pr = null; } if (pr && pr.err) return bad(pr.err); if (pr) { line = pr.line; preN = pr.notes; } }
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
  const ctx = { wb, si, D, opts, res, chain: null, activate: null, stepNo: 0, nSteps: P.steps.length, line: cleanText(line), heads: new Map() };
  if (wb.tx) return bad('Başka bir düzenleme sürüyor; biraz sonra yeniden deneyin');
  wb.begin();
  try {
    for (let i = 0; i < P.steps.length; i++) {
      ctx.stepNo = i; const n0 = res.steps.length; await execStep(ctx, P.steps[i]);
      for (let k = n0; k < res.steps.length; k++) res.steps[k].step = i;
      // sonraki adımın `it`i: bu adımın yazdığı / boyadığı hücreler (son kayıttan)
      const own = res.steps.slice(n0).reverse().find(s => Array.isArray(s.cells) && s.cells.length && Array.isArray(s.cells[0]));
      ctx.last = own ? { sheet: own.target || own.sheet, cells: own.cells, header: own.header != null && own.kind !== 'color' ? own.header : null } : null;
      if (own && own.kind === 'write' && own.cells.length > 1) ctx.block = { sheet: own.target || own.sheet, cells: own.cells, header: own.header != null ? own.header : null };
      // yazılan sütunların başlıkları: tablonun bitişiğinde olmasa da sonraki adımlarda adıyla çözülür (Kdvli() to I name KDVli then color KDVli red if KDVli > 100)
      if (own && own.header != null && (own.kind === 'write' || own.kind === 'agg')) {
        const sh = own.target || own.sheet, ti = wb.sheetIndex(sh);
        if (ti >= 0) { const m = ctx.heads.get(sh) || new Map(); for (const c of new Set(own.cells.map(q => q[1]))) { const v = wb.value(ti, own.header - 1, c); if (typeof v === 'string' && v.trim()) m.set(norm(v), c); } ctx.heads.set(sh, m); }
      }
    }
    if (ctx.activate != null) { const ai = wb.sheetIndex(ctx.activate); if (ai >= 0) { wb.snapList(); wb.active = ai; } res.activate = ctx.activate; }
    finishTx(wb);
  } catch (e) {
    rollback(wb);
    const msg = e && e.cmd ? e.message : 'Beklenmeyen hata: ' + (e && e.message || e);
    const errors = e && e.cmd && !e.cancelled && !e.needConfirm ? rtErrors(ctx.line, P, ctx.stepNo, msg) : [];
    return bad((P.steps.length > 1 ? `${ctx.stepNo + 1}. adım: ` : '') + msg, Object.assign({ cancelled: !!(e && e.cancelled), needConfirm: !!(e && e.needConfirm) }, errors.length ? { errors } : {}));
  }
  if (D.errors.length && P.steps.some(s => s.fns.length)) res.warnings = D.errors.map(e => `Fonksiyonlar, satır ${e.line}: ${e.msg}`);
  if (preN && preN.length && res.messages.length) res.messages[0] = preN.join(', ') + ': ' + res.messages[0].replace(/^(?:[^\s!]+!)?[A-Z]{1,3}\d+(?::[A-Z]{1,3}\d+)?(?:, (?:[^\s!]+!)?[A-Z]{1,3}\d+(?::[A-Z]{1,3}\d+)?)*: /, '');   // Tablo1 A3 (K5): 1 hücre boyandı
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
  // tek parametrede liste içinde (sum([Adet])): def içinde tek değişkenli özet bütün sütunu özetler, öneri satır bazlı kalmalı
  const allNum = tys.every(t => t === 'num' || t === 'date'), L = ps.length === 1 ? `[${ps[0]}]` : ps.join(', ');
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
  const K = (id, cat, title, desc, example, kind, uses) => C.push(Object.assign({ id, cat, title, desc, example, template: example, kind: kind || 'command' }, uses ? { uses } : {}));
  const FD = 'Fonksiyon (def)';
  K('d-tutar', FD, 'def Tutar(Adet, Fiyat)', 'Fonksiyon adı hedef sütun, parametreler girdi sütunlarıdır (başlık adı ya da harf). Çalıştırınca her satıra uygulanır; mümkünse gerçek Excel formülü yazılır.', 'def Tutar(Adet, Fiyat): return Adet * Fiyat', 'def');
  K('d-harf', FD, 'def H(D, E)', 'Sütun harfleriyle de yazılabilir: H sütununa D × E × 0,9 yazar.', 'def H(D, E): return D * E * 0.9', 'def');
  K('d-if', FD, 'if / elif / else', 'Çok satırlı fonksiyon: koşula göre farklı sonuç. Metinler tırnaklı, sayılar tırnaksız yazılır.', 'def Seviye(Adet):\n    if Adet >= 100:\n        return "Toptan"\n    elif Adet >= 10:\n        return "Orta"\n    else:\n        return "Perakende"', 'def');
  K('d-uygun', FD, 'def UygunMu(Durum, Adet)', 'DOĞRU/YANLIŞ döndüren fonksiyon; komutlarda `if UygunMu()` diye süzgeç olarak kullanılır.', 'def UygunMu(Durum, Adet): return Durum == "Aktif" and Adet > 10', 'def');
  K('d-tarih', FD, 'Tarih karşılaştırma', 'Tarih biçimli sütun, tırnaklı tarih metniyle karşılaştırılabilir ("2026-11-28" ya da "28.11.2026").', 'def Bugunku(Tarih): return "Evet" if Tarih == "2026-11-28" else ""', 'def');
  K('d-cagri', FD, 'Fonksiyon içinden fonksiyon', 'Bir def başka bir def\'i çağırabilir; değersiz çağrıda aynı satırın sütunları kullanılır.', 'def Genel(Tutar): return Tutar + KDV()', 'def');
  // def içinde kullanılabilen işlevler (BUILTINS / METHODS ile aynı liste)
  K('d-fn-rastgele', FD, 'İşlevler · rastgele', 'random() 0–1 · randint(a, b) uçlar dahil tam sayı · uniform(a, b) ondalık · randrange(a, b, adım) · choice(x, y, …) birini seçer · rand / randbetween Excel adıyla. Python gibi random.randint de yazılır. Değer olarak yazılır (her hesapta değişmez); link ile canlı formül.', 'def Zar(): return randint(1, 6)', 'def', [['list random() to K', '0 ile 1 arası'], ['list rand() to K', 'random() ile aynı (Excel adı)'], ['list randint(1, 100) to K', '1–100 tam sayı, uçlar dahil'], ['list randbetween(1, 6) to K', 'randint ile aynı (Excel adı)'], ['list random.randint(1, 6) to K', 'Python yazımı: zar'], ['list uniform(0.5, 2.5) to K', '0,5–2,5 ondalık'], ['list round(uniform(1, 2), 1) to K', 'tek ondalık: 1,7'], ['list randrange(0, 100, 10) to K', '0, 10, 20 … 90'], ['list randrange(10) to K', '0–9'], ['list choice("Evet", "Hayır") to K', 'ikisinden biri'], ['list choice(Ürün, Müşteri) to K', 'satırdaki iki değerden biri'], ['list Fiyat * uniform(0.9, 1.1) to K', '±%10 oynat'], ['list randint(1, 100) to K link', 'link: canlı formül =RANDBETWEEN(1,100) (her hesapta değişir)'], ['def Zar(): return randint(1, 6)', 'def içinde; Zar() her satıra'], ['def Kura(Müşteri): return Müşteri if random() < 0.5 else ""', 'yarı yarıya']]);
  K('d-fn-sayi', FD, 'İşlevler · sayı', 'round abs min max sum avg (average) product count median int float. Tek sütunla yazılan avg / sum / min / max / count / median / product bütün sütunu özetler; birden çok değerle satır bazlıdır (max(Adet, 0)).', 'def Yuvarla(Fiyat): return round(Fiyat * 1.18, 2)', 'def', [['list round(Fiyat * 1.18, 2) to K', '12,5 → 14,75 (2 ondalık)'], ['list round(Fiyat) to K', '12,5 → 13 (ondalıksız)'], ['list abs(Adet - 100) to K', '120 → 20 (işaretsiz)'], ['list min(Adet, 50) to K', 'küçük olan: 120 → 50'], ['list max(Adet, 10) to K', 'büyük olan: 3 → 10'], ['list sum(Adet, Fiyat) to K', 'satırdaki değerlerin toplamı'], ['list avg(Adet, Fiyat) to K', 'satırdaki ortalama (average · mean · ortalama da olur)'], ['list average(Adet, Fiyat) to K', 'avg ile aynı'], ['list product(Adet, Fiyat) to K', 'çarpım: 120 × 12,5 = 1500'], ['list median(Adet, Fiyat, 100) to K', 'ortanca'], ['list count(Adet, Fiyat) to K', 'dolu değer sayısı → 2'], ['list int(Fiyat) to K', '12,5 → 12 (küsurat atılır)'], ['list float("3.5") * 2 to K', 'metin → sayı: 7'], ['list str(Adet) + " adet" to K', '"120 adet"'], ['list len(Ürün) to K', '"Kalem" → 5 (harf sayısı)'], ['def OrtTutar(Tutar): return avg(Tutar)', 'tek sütunla: bütün sütunun ortalaması (tek değer)'], ['def Sapma(Tutar): return Tutar - avg(Tutar)', 'satır − sütun ortalaması']]);
  K('d-fn-metin', FD, 'İşlevler · metin', 'len str upper lower title (proper) capitalize swapcase strip lstrip rstrip replace left right mid contains startswith endswith zfill isnumber isblank · yöntem olarak: .upper() .lower() .title() .capitalize() .swapcase() .strip() .lstrip() .rstrip() .replace("a", "b") .startswith("x") .endswith("x") .find("x") .count("x") .zfill(5) .isdigit() .isalpha() .isnumeric() .isalnum() .isupper() .islower(). Metin + sayı için str() kullanın.', 'def Etiket(Ürün, Adet): return upper(Ürün) + " x" + str(Adet)', 'def', [['list upper(Ürün) to K', '"Kalem" → "KALEM"'], ['list Ürün.upper() to K', 'yöntem biçimi, aynı'], ['list lower(Ürün) to K', '"Kalem" → "kalem"'], ['list Ürün.lower() to K', 'aynı'], ['list title(Müşteri) to K', '"ahmet yılmaz" → "Ahmet Yılmaz" (her sözcük)'], ['list proper(Müşteri) to K', 'title ile aynı (Excel YAZIM.DÜZENİ)'], ['list Müşteri.title() to K', 'aynı'], ['list capitalize(Müşteri) to K', '"AHMET YILMAZ" → "Ahmet yılmaz" (yalnız ilk harf)'], ['list Müşteri.capitalize() to K', 'aynı'], ['list swapcase(Ürün) to K', '"Kalem" → "kALEM"'], ['list Ürün.swapcase() to K', 'aynı'], ['list strip(Müşteri) to K', '"  Ali  " → "Ali"'], ['list Müşteri.strip() to K', 'aynı'], ['list lstrip(Müşteri) to K', 'yalnız baştaki boşluk'], ['list Müşteri.lstrip() to K', 'aynı'], ['list rstrip(Müşteri) to K', 'yalnız sondaki boşluk'], ['list Müşteri.rstrip() to K', 'aynı'], ['list replace(Ürün, "a", "e") to K', '"Kalem" → "Kelem" (hepsi)'], ['list Ürün.replace("a", "e") to K', 'aynı'], ['list left(Müşteri, 5) to K', '"Ahmet Yılmaz" → "Ahmet"'], ['list right(Ürün, 2) to K', '"Kalem" → "em"'], ['list mid(Müşteri, 7, 3) to K', '7. harften 3 harf → "Yıl"'], ['list contains(Müşteri, "ayşe") to K', 'içinde geçiyor mu (büyük / küçük harf fark etmez) → DOĞRU'], ['list if contains(Müşteri, "Demir")', 'koşulda: Demir geçen satırlar'], ['list startswith(Ürün, "Ka") to K', '"Kalem" → DOĞRU'], ['list Ürün.startswith("Ka") to K', 'aynı'], ['list endswith(Ürün, "em") to K', '"Kalem" → DOĞRU'], ['list Ürün.endswith("em") to K', 'aynı'], ['list Ürün.find("l") to K', '"Kalem" → 2 (0\'dan sayılır; yoksa -1)'], ['list Müşteri.count("a") to K', '"Ayşe Demir" → 0 ("a" küçük harf sayılır)'], ['list zfill(Adet, 5) to K', '120 → "00120"'], ['list str(Adet).zfill(5) to K', 'aynı'], ['list Ürün.isalpha() to K', 'yalnız harf mi → DOĞRU'], ['list str(Adet).isdigit() to K', 'yalnız rakam mı → DOĞRU'], ['list str(Adet).isnumeric() to K', 'sayı karakteri mi'], ['list Ürün.isalnum() to K', 'harf ya da rakam mı'], ['list Ürün.isupper() to K', 'hepsi büyük mü → YANLIŞ'], ['list Ürün.islower() to K', 'hepsi küçük mü'], ['list isnumber(Fiyat) to K', 'sayı mı → DOĞRU'], ['list isblank(KDV) to K', 'boş mu → DOĞRU'], ['list Ürün & " / " & Müşteri to K', 'birleştir: "Kalem / Ahmet Yılmaz"'], ['def Etiket(Ürün, Adet): return upper(Ürün) + " x" + str(Adet)', 'def içinde: "KALEM x120"']]);
  K('d-fn-tarih', FD, 'İşlevler · tarih', 'year month day today date datestr weekday isoweekday weeknum now hour minute second days edate eomonth: year(Tarih) yıl, month ay, day gün; today() bugün, now() şu an; date(2026, 11, 28) tarih yapar; datestr(Tarih) "28.11.2026" metni; weekday Pazartesi = 0; weeknum ISO hafta; days(bitiş, başlangıç) gün farkı; edate(Tarih, 1) bir ay sonrası; eomonth(Tarih, 0) ayın son günü.', 'def AyNo(Tarih): return month(Tarih)', 'def', [['list year(Tarih) to K', '20.11.2026 → 2026'], ['list month(Tarih) to K', '→ 11'], ['list day(Tarih) to K', '→ 20'], ['list today() to K', 'bugünün tarihi'], ['list date(2026, 12, 31) to K', '31.12.2026'], ['list datestr(Tarih) to K', '"20.11.2026" (metin)'], ['list weekday(Tarih) to K', 'Pazartesi 0 … Pazar 6 (20.11.2026 Cuma → 4)'], ['list isoweekday(Tarih) to K', 'Pazartesi 1 … Pazar 7 (Cuma → 5)'], ['list weeknum(Tarih) to K', 'ISO hafta numarası → 47'], ['list now() to K', 'şu an (tarih + saat)'], ['list hour(now()) to K', 'saat (0–23)'], ['list minute(now()) to K', 'dakika'], ['list second(now()) to K', 'saniye'], ['list days(today(), Tarih) to K', 'aradaki gün sayısı (bitiş, başlangıç)'], ['list days("31.12.2026", Tarih) to K', 'yıl sonuna kaç gün'], ['list edate(Tarih, 1) to K', 'bir ay sonrası: 20.12.2026'], ['list eomonth(Tarih, 0) to K', 'ayın son günü: 30.11.2026'], ['list if weekday(Tarih) >= 5', 'hafta sonu satırları'], ['def AyNo(Tarih): return month(Tarih)', 'def içinde']]);
  K('d-fn-mat', FD, 'İşlevler · matematik', 'sqrt pow floor ceil trunc fabs exp log log10 log2 sin cos tan asin acos atan atan2 degrees radians hypot factorial gcd lcm isqrt cbrt sinh cosh tanh asinh acosh atanh exp2 expm1 log1p fmod copysign sign comb perm prod fsum dist · sabitler pi() e() tau(). Python gibi math. ile de yazılır (math.sqrt).', 'def Kok(Adet): return round(sqrt(Adet), 2)', 'def', [['list sqrt(Adet) to K', 'karekök: 120 → 10,95'], ['list math.sqrt(Adet) to K', 'math. öneki de olur'], ['list pow(Adet, 2) to K', 'kare (Adet ** 2 de olur)'], ['list floor(Fiyat) to K', '12,5 → 12'], ['list ceil(Fiyat) to K', '12,5 → 13'], ['list trunc(-Fiyat) to K', '-12,5 → -12'], ['list fabs(-Fiyat) to K', '12,5'], ['list exp(1) to K', 'e¹ = 2,718…'], ['list log(Adet) to K', 'doğal log'], ['list log(Adet, 2) to K', '2 tabanında'], ['list log10(Adet) to K', '10 tabanında'], ['list log2(Adet) to K', '2 tabanında'], ['list sin(radians(30)) to K', '0,5'], ['list cos(0) to K', '1'], ['list tan(radians(45)) to K', '1'], ['list asin(0.5) to K', 'radyan'], ['list acos(1) to K', '0'], ['list atan(1) to K', 'π/4'], ['list atan2(1, 1) to K', 'π/4'], ['list degrees(pi()) to K', '180'], ['list radians(180) to K', 'π'], ['list hypot(3, 4) to K', '5'], ['list factorial(5) to K', '120'], ['list gcd(Adet, 12) to K', 'ortak bölen'], ['list lcm(4, 6) to K', '12'], ['list isqrt(Adet) to K', 'tam karekök: 120 → 10'], ['list cbrt(27) to K', '3'], ['list sinh(1) to K', 'hiperbolik'], ['list cosh(1) to K', ''], ['list tanh(1) to K', ''], ['list asinh(1) to K', ''], ['list acosh(2) to K', ''], ['list atanh(0.5) to K', ''], ['list exp2(10) to K', '1024'], ['list expm1(0.001) to K', 'eˣ − 1'], ['list log1p(0.001) to K', 'ln(1 + x)'], ['list fmod(Adet, 7) to K', 'kalan (Adet % 7 de olur)'], ['list copysign(5, -1) to K', '-5'], ['list sign(Adet - 50) to K', '-1 · 0 · 1'], ['list comb(5, 2) to K', '10 (kombinasyon)'], ['list perm(5, 2) to K', '20 (permütasyon)'], ['list prod(Adet, Fiyat) to K', 'çarpım'], ['list fsum(Adet, Fiyat) to K', 'toplam'], ['list dist([0, 0], [3, 4]) to K', '5 (iki nokta arası)'], ['list pi() to K', '3,14159…'], ['list e() to K', '2,71828…'], ['list tau() to K', '2π'], ['list math.pi * 2 to K', 'math.pi = pi()'], ['def Kok(Adet): return round(sqrt(Adet), 2)', 'def içinde']]);
  // sütun özeti fonksiyonu
  K('d-ozet', FD, 'Sütun özeti: avg(Tutar)', 'Özet işlevi TEK sütunla yazılırsa bütün sütunu özetler (birden çok değerle satır bazlıdır). Sonuç tek değerdir: hedefsiz çalışınca sütunun altına özet satırı, to ile tek hücre (başlık + altında değer).', 'def Ortalama(Tutar): return avg(Tutar)', 'def');
  K('d-ozet-diger', FD, 'Sütun özeti: sum · min · max · count', 'sum toplam, min en küçük, max en büyük, count dolu hücre sayısı, median ortanca verir. Birlikte de yazılır: max(Tutar) - min(Tutar) tek değerdir.', 'def Aralik(Tutar): return max(Tutar) - min(Tutar)', 'def');
  K('d-ozet-karisik', FD, 'Satır − sütun özeti', 'Satırın değeri ile sütun özeti birlikte: her satıra yazılır, özet kısmı sabit aralıktır (=F2-AVERAGE($F$2:$F$15)).', 'def Sapma(Tutar): return Tutar - avg(Tutar)', 'def');
  // fonksiyonu çalıştırma ve sonucu gönderme
  const FC = 'Fonksiyonu çalıştır';
  K('fc-to', FC, 'Fonk() to K', 'Sonucu tablonun dışındaki sütuna yazar; başlık = fonksiyon adı. Satırlar hizalıysa Excel formülü yazılır.', 'Tutar() to K');
  K('fc-cell', FC, 'Fonk() to K5', 'Sonucu o hücreden aşağı yazar.', 'KDV() to K5');
  K('fc-name', FC, 'Fonk() to K name …', 'name ile başlık; birden çok sözcük olabilir (içinde Ortalama, Max, Yeni gibi sözcük geçse de).', 'Tutar() to K name Yeni Tutar Max');
  K('fc-color', FC, 'Fonk() to K color green', 'Yazılan hücreleri boyar.', 'Tutar() to K color green');
  K('fc-if', FC, 'Fonk() if … to K', 'if = süzgeç: yalnız uyan satırların sonucu yazılır (uymayan gelmez, alt alta sıkışık).', 'Tutar() if Adet > 50 to K');
  K('fc-when', FC, 'Fonk() to K color red when …', 'when = renk koşulu: bütün satırlar yazılır, yalnız koşula uyanlar boyanır (kaynak tablo sütunuyla).', 'Tutar() to K color red when Adet > 50');
  K('fc-value', FC, 'Sonuca göre boya: when value > …', 'value (ya da öznesiz when > 500) = o satırda YAZILAN sonuç; aynı adımda name ile verilen başlık ya da fonksiyon adı da sonuç demektir (when KDV > 500).', 'KDV() to K name KDV tutarı color red when value > 500');
  K('fc-else', FC, 'then color them red if … else green', 'them = önceki adımın yazdığı hücreler; öznesiz koşul hücrenin kendi değeri. else başka renk verir.', 'KDV() to K then color them red if > 500 else green');
  K('fc-elif', FC, '… else if … else …', 'Zincir: her dal öncekilere uymayan hücrelerde (kırmızı > 1000, sarı > 200, kalan yeşil).', 'KDV() to K then color them red if > 1000 else if > 200 yellow else green');
  K('fc-heads', FC, 'Yazılan başlıkla sonraki adım', 'Önceki adımda yazılan sütun (tablonun bitişiğinde olmasa da) sonraki adımda başlığıyla bulunur.', 'KDV() to K name Vergi then color Vergi red if Vergi > 500');
  K('fc-avg-them', FC, 'then avg them to M1', 'Yazılan sonuçların özeti başka hücreye; name başlık, color boyar.', 'Tutar() to K then avg them to M1 name Ortalama tutar color yellow');
  K('fc-agg', FC, 'Fonk() avg', 'Fonksiyonu kendi sütununa yazar, altına özet satırı ekler (sum · avg · count · min · max).', 'Tutar() avg');
  K('fc-ozet', FC, 'Özet fonksiyonu → hücre', 'def Ortalama(Tutar): return avg(Tutar) tek değer verir: başlık + altında =AVERAGE(…); if ile koşullu ortalama (AVERAGEIFS).', 'Ortalama() to K name Tutar Ortalama color green');
  const AK = 'Aktarma';
  K('c-new', AK, 'new D()', 'Fonksiyonu çalıştırır; yalnız değeri DEĞİŞEN satırları otomatik açılan yeni sayfaya aktarır (değerler + renkler).', 'new Tutar()');
  K('c-new-all', AK, 'new … all', 'Değişsin değişmesin tüm satırları yeni sayfaya aktarır.', 'new Tutar() all');
  K('c-wot', AK, 'wot / without (hariç)', 'Verilen sütunları, hücrelerin satırlarını ya da değeri taşıyan satırları dışarıda bırakır (without A8, A7 · without kalemlik).', 'new all wot Müşteri, Tarih');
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
  K('k-if', KO, 'if', 'Satırları süzer. Metin ve tarih tırnaklı, sayı tırnaksız; and / or / not kullanılabilir.', 'list if Adet > 5 and Tarih == "2026-11-28"');
  K('k-odd', KO, 'if odd / even (tek / çift)', 'Tek ya da çift sayılar: if odd · if Adet is even · tek ise · çiftse · tek olanlar · Adet % 2 == 1 (mod). Sütun yazılmazsa kaynak sütun; kaynak metinse ilk sayı sütunu. Yalnız tam sayılar tek / çifttir (-3 tek); ondalık, metin, boş hücre ikisi de değildir. Her komutta: list, color, del, rule, adlı tablo.', 'list Ürün, Adet if odd sort Adet to K', 'command', [['list Ürün, Adet if odd to K', 'Adet tek olanlar'], ['list Ürün, Adet if Adet is even sort Adet desc to K', 'çift olanlar, büyükten küçüğe'], ['list Ürün, Adet tek ise sıralı to K', 'Türkçe: tek olanlar, Adet sırasıyla'], ['list Adet if % 2 == 0 to K', 'mod: çift'], ['color green if Adet odd', 'tek Adet satırları yeşil'], ['list Ürün if isodd(Adet) to K', 'işlev biçimi: isodd(x) / iseven(x)'], ['list Ürün if iseven(Adet) to K', 'çift']]);
  K('k-color', KO, 'color', 'Uyan satırları boyar. Fonksiyonla yazılırsa yalnız o sütunun hücresi boyanır. `color none` rengi kaldırır.', 'color green if Durum == "Ödendi"');
  K('k-paint', KO, 'F color yellow · F2 color yellow', 'Yalnız yazılan sütunu (veri hücreleri) ya da hücreleri boyar: F · Tarih · F2 · F4, F2 · F2:F5 · B2:D4 · B:D. `make` / `paint` da olur, renk önce ya da sonra yazılır. if ile yalnız uyan satırlar.', 'make yellow F4, F2');
  K('k-erase', KO, 'del K and L · del F2 · clear K', '`del K and L` sütunları kaldırır (sağdakiler sola kayar, Ctrl+Z geri alır). `del F2` / `del F2:F5` hücreyi boşaltır. `clear K` (temizle) içeriği siler, sütun kalır. `del K if …` yalnız uyan satırlarda K boşalır. Başka sayfada: del K from Sayfa2 · del Sayfa2!F2:F5.', 'del Tarih if Adet == 0');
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
  K('g-to-cell', GO, 'to Hücre', 'Sonucu o hücreden aşağı yazar (to K5). Başka sayfa: to Sayfa2!E5 · to Sayfa2!E · iki parça da olur: to Sayfa2 to E · to E in Sayfa2.', 'list Müşteri unique to K20');
  K('g-sheet', GO, 'to Sayfa!Sütun', 'Başka sayfanın sütununa / hücresine yazar; sayfa yoksa açar (yakın ad varsa önerir).', 'list Ürün choose first 3 to Sayfa2!E');
  K('g-copy', GO, 'copy Sütun to …', 'copy = değerleri gönder (list gibi). Hedefe yazılan hücreler color ile boyanır.', 'copy A to K name Dikkatli OL color yellow');
  K('g-value', GO, 'choose if value', 'value (değer) = kaynak sütunun o satırdaki değeri; choose if = süzgeç. Renk hedefe yazılan hücrelere uygulanır.', 'list Adet choose if value > 50 append to K name Gerekli color green');
  K('g-sort', GO, 'sort / top / unique', 'Sırala (sort Sütun desc · sırala … azalan), en büyük N (top 3 Tutar), en küçük N (bottom 2 Fiyat), yinelenenleri at (unique).', 'list Ürün, Tutar sort Tutar desc to K');
  K('g-top', GO, 'top N Sütun', 'En büyük N satır (bottom: en küçük). Başlık birden çok sözcük olabilir.', 'list Ürün top 3 Tutar to K name En çok');
  K('g-link', GO, 'link (bağla)', 'Değer yerine canlı bağlantı formülü yazar (=A2, başka sayfaya =Sayfa1!A2); kaynak değişince güncellenir.', 'list Tutar choose 1,2 to K link');
  K('g-fn', GO, 'Fonksiyon → hedef', 'def kendi sütununa değil, verilen hedefe yazılır; satırlar hizalıysa Excel formülü olarak.', 'Tutar() if Durum == "Aktif" to K name Aktif tutar');
  K('g-expr', GO, 'İfade → hedef', 'def yazmadan satır içi hesap: A * 1.2 · Adet * Fiyat · upper(Ürün) · round(Fiyat * 1.2, 2). apply Fonk() kaynağa def uygular.', 'list Fiyat * 1.2 to K name Zamlı');
  K('g-values', GO, 'add değer, değer to …', 'Yazdığınız sabit değerleri hedef sütuna sırayla (alt alta) ekler; name başlık olur. Virgül varsa virgül ayırır (kara yolu, gemi), yoksa boşluk (gemi uçak vapur); tırnak tek değer ("kara yolu"). Sayı ve tarih (30.11.2026) gerçek sayı / tarih yazılır. set … to F baştan yazar, new add … to A yeni sayfaya, to Sayfa2!F ya da to F in Sayfa2 başka sayfaya.', 'add gemi, uçak, vapur to F name UZAK');
  K('g-same', GO, 'same row + sütun rengi', 'Uyan satırları kaynağın KARŞISINA yazar (karşısına / aynı satır); her hedef sütuna ayrı renk, istenirse koşullu (when).', 'list Ürün, Fiyat if Fiyat > 500 same row to K name Kalem, Pahalı color green Kalem color red Pahalı when Fiyat > 800');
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
  W('value', SK, 'value', 'değer', 'Listelenen sütunun o satırdaki değeri. Sütun adını yinelemeden koşul ve hesap yazmak içindir.', 'list Adet if value > 50', { safe: true, ex2: 'list Adet, value * 2 to K' });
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
  W('random', SS, 'random', 'rastgele', 'Satırları rastgele sırayla alır; sayı yazılırsa o kadar satır seçer (önce if süzer, sonra seçer; sayı satırdan fazlaysa hepsi). list ile aynı yere yazar: hedef yoksa pencerede gösterir; to / name / color / then ile birleşir. İki sayı yazılırsa (random 1 100) rastgele SAYI üretir.', 'random 3 Ürün, Müşteri', { safe: true, ex2: 'list Ürün random 3 to K · list Ürün if Tutar > 1000 random 2 to K · list Ürün sort random', uses: [['random Ürün, Müşteri', 'iki sütun, satırlar rastgele sırada (pencerede)'], ['random 3 Ürün, Müşteri', 'rastgele 3 satır'], ['random Ürün, Müşteri 3', 'sayı sonda da olur'], ['rastgele 2 Ürün', 'Türkçe'], ['random 3 Ürün, Tutar to K', 'rastgele 3 satır K–L sütunlarına'], ['list Ürün, Tutar random 3 to K', 'list ile; aynı iş'], ['list Ürün if Tutar > 1000 random 2 to K', 'önce süzer (Tutar > 1000), sonra 2 seçer'], ['random 1 Müşteri to K1', 'tek kişi (kura) K1\'e'], ['random 3 Ürün to K name Kura color yellow', 'başlık + renk'], ['list Ürün sort random to K', 'sort random = rastgele sıra'], ['list Ürün, Tutar random 3 sort Tutar desc to K', 'rastgele 3, sonra sıralı'], ['random 2 Ürün to Sayfa2 to E', 'başka sayfaya'], ['random 2 Ürün to K and M', 'aralıklı iki hedef'], ['color green random 2', '2 rastgele satırı boyar'], ['random 3 Ürün to K then color them yellow', 'then ile sürer']] });
  W('bottom', SS, 'bottom', '', 'Verilen sütuna göre en küçük N satırı alır.', 'list Ürün, Tutar bottom 3 Tutar', { safe: true });
  W('expr', SD, 'Satır içi hesap', '', 'Sütun adı yerine hesap yazılır; her satır için hesaplanıp gönderilir (def yazmadan).', 'copy Adet * Fiyat to K name Tutar2', { ex2: 'list upper(Ürün) to K · list round(Fiyat * 1.2, 2) to K' });
  W('randnum', SD, 'random 1 100 (rastgele sayı)', 'rastgele sayı, randint, zar', 'İki sayı yazılırsa o aralıkta rastgele SAYI üretir (uçlar dahil); ondalıklı uç ondalıklı sonuç verir, random to K 0–1 verir. Sütun hedefinde her satıra, hücrede tek değer, aralıkta (K5:K10) o kadar. Değer yazılır (her hesapta değişmez); link yazarsanız canlı formül.', 'random 1 100 to K', { uses: [['random 1 100 to K', 'tablonun her satırına 1–100 tam sayı (uçlar dahil)'], ['random 1 to 100 to K', 'aynı'], ['random between 1 and 6 to K', 'zar'], ['rastgele 1 6 to K', 'Türkçe'], ['random 0.5 2.5 to K', 'ondalıklı uç → 1,7 gibi tek ondalık'], ['random to K', '0 ile 1 arası'], ['random 1 100 to K5', 'tek hücre'], ['random 1 100 to K5:K10', 'K5–K10 arası 6 sayı'], ['random 1 100 to K5:L7', 'iki sütun × 3 satır'], ['random 1 100 to K and M', 'iki sütun (her biri ayrı sayılar)'], ['random 1 100 to K name Puan color green', 'başlık + renk'], ['random 1 100 to K if Durum == "Aktif"', 'yalnız Aktif satırlar kadar (alt alta)'], ['random 1 100 to Sayfa2 to D', 'başka sayfa'], ['random 1 100 to K link', 'canlı formül =RASTGELEARADA(1;100): her hesapta değişir'], ['random 1 100 to K then color them red if > 50', 'then ile boya']] });
  W('textfmt', SD, 'title / upper / lower (harf biçimi)', 'baş harf büyük, büyük harf, küçük harf, capitalize, proper, make upper, make title, first letter upper, capital, sentence, trim', 'Metnin harflerini düzeltir: title her sözcüğün baş harfini büyütür ("ahmet yılmaz" → "Ahmet Yılmaz"), upper hepsini büyük, lower hepsini küçük yapar, trim baştaki / sondaki boşluğu atar, sentence yalnız ilk harfi büyütür. Yerinde yazar (önce sorar); to ile başka sütuna; if ile yalnız uyan satırlar. Türkçe i / İ, ı / I doğru çevrilir.', 'list title(Müşteri) to K', { uses: [['title Müşteri', '"ahmet yılmaz" → "Ahmet Yılmaz" (yerinde; önce sorar)'], ['capitalize Müşteri', 'title ile aynı'], ['proper Müşteri', 'aynı (Excel YAZIM.DÜZENİ)'], ['Müşteri title', 'sıra serbest'], ['make title Müşteri, Ürün', 'iki sütun'], ['make first letter upper Müşteri', 'aynı'], ['first letter upper Müşteri', 'aynı'], ['capital Müşteri', 'aynı'], ['make Müşteri capital', 'aynı'], ['uppercase first letter Müşteri', 'aynı'], ['Müşteri baş harf büyük', 'Türkçe'], ['title Müşteri to K', 'K sütununa (kaynak değişmez)'], ['list title(Müşteri) to K name Ad', 'işlev biçimi + başlık'], ['title Müşteri if Durum == "Aktif"', 'yalnız Aktif satırlar'], ['title Müşteri then color it green', 'sonra boya'], ['upper Ürün', '"Kalem" → "KALEM" (hepsi büyük)'], ['uppercase Ürün to K', 'hepsi büyük, K\'ya'], ['make Ürün all caps', 'hepsi büyük'], ['make upper Ürün', 'hepsi büyük (upper ile aynı)'], ['make Ürün upper', 'aynı'],['lower Ürün', '"Kalem" → "kalem"'], ['trim Müşteri', '"  Ali " → "Ali"'], ['sentence Müşteri', '"AHMET YILMAZ" → "Ahmet yılmaz" (yalnız ilk harf)'], ['def Bas(Müşteri): return title(Müşteri)', 'def içinde işlev'], ['def Bas2(Müşteri): return Müşteri.title()', 'yöntem biçimi'], ['def Ilk(Müşteri): return capitalize(Müşteri)', 'Python capitalize: yalnız ilk harf']] });
  W('fn-to', SD, 'Fonksiyon() to', '', 'Tanımlı fonksiyonu hesaplar ama sonucu kendi sütununa değil, yazdığınız hedefe yazar.', 'Tutar() to K name Toplam');
  W('apply', SD, 'apply', 'with, uygula', 'Listelenen sütunun her değerine bir fonksiyon uygular.', 'list Fiyat apply KDV() to K name Vergi');
  W('to', SH, 'to', '', 'Hedef: sütun (to K ya da to Net), hücre (to K5: oradan aşağı), sayfa (to Rapor) ya da sayfadaki hücre (to Sayfa2!B3). Dolu hücre varsa önce sorar.', 'list Ürün to K', { ex2: 'to K5 · to Rapor · to Sayfa2!B3 · to Sayfa2 to D · to D in Sayfa2 · to column K · to sheet Rapor' });
  W('here', SH, 'here', 'buraya, burada', 'Sonucu TIKLADIĞINIZ hücreye yazar (oradan aşağı). Renk, koşul, name ile birleşir; to ile birlikte yazılmaz.', 'list D when > 7 color green here', { ex2: 'list Ürün, Puan if Puan > 7 buraya · add Kerem, Ali here' });
  W('append', SH, 'append to', 'add to, ekle', 'Altına ekler: hedef sütunda son dolu hücrenin ALTINA yazar (üzerine yazmaz). Baştan yazmak için set / to. to yazmadan da olur: append K (K bir sayfa adı değilse sütundur). Değer listesi: add gemi, uçak to F.', 'list Ürün choose 1,3 append to K name GEREKLİ');
  W('same', SH, 'same row', 'same rows, aynı, aynı satır, karşısına, yanına, beside', 'Karşısına yazar: kaynak satır kaçsa hedefte de o satıra (uymayan satırlar boş kalır, eski değerleri silinmez). Hedef sütun olmalı (to K · to Sayfa2!K: aynı satır numarası); sort / top / unique / choose 1,3 ve append to ile birlikte olmaz.', 'list Ürün, Fiyat if Fiyat > 500 same row to K name Kalem, Pahalı');
  W('when', SB, 'when', 'olunca', 'Önünde color yoksa if ile aynıdır (süzgeç): list A when > 10. color cümlesinden sonra renk koşuludur: color red Pahalı when Fiyat > 800 → yalnız koşula uyan satırların o hücreleri boyanır (koşul kaynak satırın değerleriyle; value da olur). Adımda ikinci bir if, color cümlesinin hemen ardındaysa o da renk koşuludur; tek if her zaman süzgeçtir.', 'list Ürün, Fiyat if Fiyat > 500 to K name Kalem, Pahalı color green Kalem color red Pahalı when Fiyat > 800');
  W('set', SH, 'set', 'yerleştir, koy', 'Yerine koyar: hedefin BAŞINDAN yazar (to ile aynı; dolu hücre varsa önce sorar). add / append ise var olanın altına ekler.', 'list Ürün choose 1,3 set K name GEREKLİ', { ex2: 'set to K · set K5 · set Sayfa2!B3' });
  W('add', SH, 'add to', 'ekle, append', 'Altına ekler: hedef sütunda son dolu hücrenin altına yazar (append to ile aynı). set ise baştan yazar. Sabit değerler: add gemi, uçak, vapur to F name UZAK. add graph / add pic nesne ekler.', 'list Ürün choose 1,3 add to K name GEREKLİ');
  W('new', SH, 'new', 'yeni', 'Sonucu otomatik açılan yeni sayfaya yazar.', 'new list Ürün, Tutar if Tutar > 2000', { ex2: 'new Tutar() all' });
  W('name', SH, 'name', 'ad, başlık', 'Hedef sütunun başlığını yazar. Tırnak gerekmez; birden çok sütun için virgül.', 'copy Ürün to K name Dikkatli OL', { ex2: 'name Ad Bir, Ad İki' });
  W('link', SH, 'link', 'bağla', 'Değer yerine canlı bağlantı formülü yazar (=A2, başka sayfadan =Sayfa1!A2); kaynak değişince hedef de değişir. Hücre de bağlanır: link E2:E5 to K1 · link Sayfa2!B2 to K1; hesap formül olarak gider (link E2:E5 * 2 to K1).', 'link E2:E5 to K1', { ex2: 'list Ürün to K link · link Sayfa2!B2 to K1' });
  W('wot', SH, 'wot', 'without, except, hariç, dışında', 'DIŞARIDA bırakır. Sütun (Müşteri / B) listeden çıkar; hücre (A8, A3:A5) o satırı çıkarır; değer (kalemlik, "Kalem Kutusu", 2500) o değeri taşıyan satırları çıkarır. Boyama / silme gibi yerinde işlerde yazılan hücreler değişmeden kalır.', 'new all wot Müşteri, Tarih', { ex2: 'list A without A8, A7 · list A to K without kalemlik · list Ürün, Fiyat to K except Fiyat · all color green hariç Laptop' });
  W('only', SH, 'only', 'sadece, yalnız', 'Aktarırken YALNIZ yazdığınız sütunları alır.', 'new all only Ürün, Tutar');
  W('active', SH, 'Boş hücreye yazma', '', 'Hedef yazmazsanız ve tablonun dışında boş bir hücre seçiliyse sonuç o hücreden aşağı yazılır. Renk yazarsanız seçili hücreye yazılmaz, tablodaki uyan satırlar boyanır; yazdırmak için hedefi açık yazın (… get them to K1 · to K color green).', 'list Ürün choose 1,3');
  W('color', SB, 'color', 'renk, boya, make, paint', 'Boyar. Hedef varsa YAZILAN hücreleri (color yellow Pahalı / color yellow K: yalnız o hedef sütun; birden çok color olur; when Fiyat > 3000 ile koşullu), hedef yoksa uyan satırları. color none rengi kaldırır.', 'color green if Durum == "Ödendi"', { ex2: 'renkler: red green blue yellow orange purple pink gray white · #ffcc00' });
  W('align', SB, 'center · left · right (hizalama)', 'ortala, align, hizala, hizalama, yasla, left, right, middle, top, bottom, sola yasla, sağa yasla, dikey ortala, tam ortala, center both, üste yasla, alta yasla', 'Hücrelerin yazısını hizalar. Yatay: center (ortala) · left (sola yasla) · right (sağa yasla); dikey: middle (dikey ortala) · top (üste) · bottom (alta); ikisi birden: center both / tam ortala. auto = otomatik (sayı sağa, yazı sola). Tek başına yazılırsa yerinde biçimler (sütun = başlık + veri; aralık, satır, header, here, all, except olur); başka komutun arkasına yazılırsa o adımın YAZDIĞI hücreleri biçimler (list … to K center · Fonk() to I center · then center them). if / when ile yalnız uyan hücreler. Renk ve sayı biçimi yerinde kalır; Ctrl+Z tek adımda geri alır. Excel dosyasına da yazılır.', 'center Müşteri', { uses: [
    ['center Müşteri', 'sütun ortalanır (başlık + veri)'], ['make Müşteri center', 'make ile; sıra serbest'], ["Müşteri'yi ortala", 'Türkçe ek'], ['Müşteri sütununu ortala', 'Türkçe'], ["A1:C5'i sağa yasla", 'aralık'],
    ['center B, D and F', 'çok hedef'], ['right Fiyat, Tutar', 'sağa yasla'], ['left rows 3:5', 'yalnız 3–5. satırlar'], ['3. satırı ortala', 'Türkçe satır'], ['center header', 'başlık satırı'], ['başlıkları ortala', 'aynı (Türkçe)'],
    ['center all except Müşteri', 'Müşteri dışındaki her şey'], ['align Adet middle', 'dikey ortala'], ['align Adet vertical center', 'aynı'], ['dikey ortala Adet', 'aynı (Türkçe)'], ['center both Ürün', 'yatay + dikey ortala'],
    ['tam ortala Ürün', 'aynı (Türkçe)'], ['top Ürün', 'üste yasla'], ['Fiyat bottom', 'alta yasla'], ["Ürün'ü üste yasla", 'Türkçe'], ['align Fiyat auto', 'hizalama otomatiğe döner'], ['align Fiyat to the right', 'konuşur gibi'],
    ['center Adet if Adet > 10', 'yalnız uyan hücreler'], ['make Adet center when Adet > 10', 'when = if'], ['center Adet if Adet > 10 else right', 'uymayanlar sağa'], ['color green center Durum', 'boya + ortala'],
    ['list Ürün, Adet to K center bold', 'yazılan liste (başlık dahil) ortalı + kalın'], ['get Ürün to K name Liste center', 'başlık adıyla'], ['Tutar() to K center', 'fonksiyonun yazdığı sütun'], ['list Ürün to K then center them', 'them = önceki adımın yazdığı'],
    ['list Ürün to K -> right them', '-> = then'], ['sum Adet to K1 center bold', 'özet hücresi'], ['center Fiyat from Sayfa1', 'sayfa adıyla'], ['make table Liste 3x4 at P1 center', 'tablo kurarken'], ['make table Liste 3x4 at P1 header center', 'yalnız tablonun başlığı']] });
  W('fontstyle', SB, 'bold · italic · underline (yazı biçimi)', 'italic, underline, kalın, italik, eğik, altı çizili, unbold, not bold, no italic, kalın kaldır, normal, plain', 'Yazıyı kalın (bold), italik (italic) ya da altı çizili (underline) yapar; birlikte yazılabilir (bold italic). Kaldırmak: unbold · not bold · no italic · remove underline · kalın kaldır · italiği kaldır · altı çizgisini kaldır. normal = hizalama + kalın / italik / altı çizgi temizlenir (renk yerinde); plain = yalnız kalın / italik / altı çizgi. Hedef, koşul ve zincir hizalamadaki gibidir (bold B · list … to K bold · then bold them · bold B if …). Canlı renk kuralı (rule) yalnız bold taşır.', 'bold Ürün', { uses: [
    ['bold Ürün', 'kalın'], ['italic Müşteri', 'italik'], ['underline Tutar', 'altı çizili'], ['make Ürün bold and italic', 'ikisi birden'], ["Ürün'ü kalın yap", 'Türkçe'], ['Müşteri italik yap', 'Türkçe'], ["Tutar'ın altını çiz", 'Türkçe'],
    ['not bold Ürün', 'kalın kaldırılır'], ['no italic Müşteri', 'italik kaldırılır'], ['unbold Ürün', 'aynı'], ['kalın kaldır Ürün', 'Türkçe'], ['italiği kaldır Müşteri', 'Türkçe'], ['remove underline Tutar', 'altı çizgi kaldırılır'],
    ['normal Ürün', 'hizalama + kalın / italik / altı çizgi temizlenir'], ['plain Ürün', 'yalnız kalın / italik / altı çizgi'], ['make header bold', 'başlık satırı'], ['başlıkları kalın yap', 'Türkçe'], ['bold rows 2:4', 'satırlar'],
    ['bold Adet if Adet > 50', 'yalnız uyan hücreler'], ['list Ürün to K bold', 'yazılan liste'], ['get Ürün, Fiyat to K name Ad, Fiyat italic', 'başlık + italik'], ['Tutar() to K bold', 'fonksiyon sonucu'], ['list Ürün to K then italic them', 'them'],
    ['color yellow bold Durum', 'boya + kalın'], ['bold Ürün then center it', 'it = aynı hücreler'], ['make table Liste 3x4 at P1 header italic', 'yalnız tablonun başlığı']] });
  W('graph', SG, 'graph', 'chart, grafik', 'Grafik ekler. Hücre adresi konumdur; "add" ve "to" yazmasanız da olur.', 'graph x Ürün, y Tutar to K1', { ex2: 'add graph  (ilk metin sütunu x, sayısallar y)' });
  W('graph-xy', SG, 'x / y', '', 'x = yatay eksen, y = değerler. Sütun harfi, başlık, satır numarası (x 1) ya da aralık (y D2:D15) yazılır.', 'graph K1 x A y D');
  W('graph-n', SG, 'x1 y1 · y D, F', '', 'Çoklu seri: y D, F ya da y D y1 F y2 G. Her seriye kendi x\'i: x1 … y1 … Dağılım (scatter) türünde her seri kendi x-y çiftiyle çizilir; sütun, çubuk ve pastada yatay eksen ilk x\'tir.', 'graph K1 x Ürün y Adet, Tutar name Satışlar', { ex2: 'graph K1 x Adet y Tutar x1 Fiyat y1 Adet scatter' });
  W('graph-from', SG, 'graph … from Sayfa', '', 'Grafiğin verisi başka sayfadan okunur; grafik yine etkin sayfaya (ya da yazdığınız Sayfa!hücreye) konur.', 'graph x Ürün y Fiyat from Sayfa2 to K1');
  W('graph-type', SG, 'Grafik türü · size', 'sütun çubuk çizgi pasta alan dağılım', 'Tür: column bar line pie area scatter doughnut stacked. Boyut: size 8x15 (hücre) ya da size 480x300 (piksel).', 'add pie graph to K1 x Ürün y Tutar size 6x14');
  W('pic', SG, 'pic', 'picture, image, resim, görsel', 'Hücreye görsel ekler; dosya penceresi açılır. size 300x200, size 4x6 (hücre), fit (sığdır), from clipboard (panodan).', 'add pic to K2', { need: 'file', ex2: 'add pic from clipboard to K2 fit' });
  W('pic-edit', SG, 'Görseli düzenleme', 'sürükle, boyutla', 'Görseli sürükleyip taşıyın; seçip sağ alt tutamaçtan boyutlayın (Shift: serbest oran); Delete siler. Sağ tık: Kes · Kopyala · Öne getir · Arkaya gönder · Hücreye sığdır · Özgün boyut · Değiştir… · Sil. Ctrl+V ya da dosyayı sayfaya bırakmak da ekler; modern görünümde "Görsel" düğmesi ve "Görseller" şeridi vardır. Asistan sekmesi açıkken yapıştırılan görsel asistana, değilken tabloya gider.', 'add pic to K2 size 300x200', { need: 'file', ex2: 'add pic from clipboard to K2 fit' });
  W('table', SL, 'make table', 'tablo yap, create table, make tablo 3x4, size, resize, color, renk, zebra, border, kenarlık, filter, süzgeç, make filter to table X, del filter table X, row1=, column1=, table X add, add … to table X, from table X, del table, rename table, tables', 'AYNI sayfada adlı, ayrı bir tablo kurar (yeni sayfa için new). X = tablonun adı (yazılmazsa Tablo1, Tablo2…). Boyut: 3x4 = 3 sütun × 4 VERİ satırı (başlık ayrıca; 3 sütun 4 satır, 3*4, size 3x4 de olur): tablo sonsuz uzamaz, bütün hücreleri ince kenarlıklıdır, add satırı ilk BOŞ satıra yazar, dolunca table X size 3x6 ile büyütülür (resize table X 4x5; küçültürken atılacak hücre doluysa hata). Yer: to K (K sütunu, sayfanın üst satırı) · at E1 · yazılmazsa var olanın sağına bir boş sütunla. Başlık: columns Ad, Soyad ya da column1=Ad (metin kalır: column1=1). Satır: row1=Kalem (1. veri satırının ilk hücresi) · row1=Kalem;5;10 (soldan sağa). Hücre: add A1=Kerem (tablonun 1. sütunu, 1. veri satırı). Renk: color blue / renk mavi = başlık zemini; header color · body color · title color · zebra (şeritli) · border (kenarlık) · no border; stil tabloda saklanır, yeni satırlar da aynı biçimi alır (table X color green · color table X red). Süzgeç: filter (make içinde) ya da make filter to table X · table X filter · süzgeç koy tablo X → her başlıkta ▾; her tablonun KENDİ süzgeci vardır (Excel tablosu gibi), seçim o tablonun satırlarını gizler. Kaldır: del filter table X · filtreyi kaldır tablo X; ▾ kalsın hepsi görünsün: clear filter table X. Satır: add Ali, 25 to table X. Okuma: list Ad from table X to K · list table X to K. Yer: here / buraya = tıkladığınız hücre tablonun sol üst köşesi (make tablo Satış 3x5 here · buraya 3x5 tablo yap); to K = K sütununda tablonun sığdığı ilk boş yer. Çıplak ad («table» yazmadan, sayfa / sütun / def adıyla çakışmıyorsa): Tablo1 color green · make Tablo1 green · Tablo1 yeşil yap · Tablo1 A3 green (A = tablonun 1. sütunu, 3 = 3. VERİ satırı) · Tablo1 Puan green · Tablo1 row 2 green · Tablo1 green if > 4 (sayı hücreleri tek tek) · Tablo1 Puan green if odd · Tablo1 green if Puan > 4 (satırlar) · Tablo1 sort Puan desc (yalnız tablonun satırları) · Tablo1 tek olanları sıralı getir · list Ad from Tablo1 to P · make filter to Tablo1. Silmek için her zaman: del table X. Excel kaydında gerçek Excel tablosu (süzgeç düğmeleriyle) olur.', 'make tablo name Tablo1 3x4 to P color blue filter column1=1, row1=Kalem', { ex2: 'make tablo Satış 3x5 here · make tablo1 color green · tablo1 make A3 green · tablo1 make green if > 4 · Tablo1 sort Puan desc · sort table X by Puan · make tablo name Tablo1 3x4 to K colomn1=1, row1=Kalem · make table X 3x4 to K · make tablo 3 sütun 4 satır renk mavi süzgeçli · make filter to tablo Tablo1 · table X size 3x6 · table X color green zebra · del filter table X · make table X columns Ad, Soyad, Yaş · table X add Ali, Veli, 30 · add A5, B5, C3 to H and table X · list Ad from table X to K · rename table X to Y · del table X · tables',
    uses: [['make table Liste 3x4 at P1', 'sabit boyut: 3 sütun × 4 veri satırı, kenarlıklı (sonsuz uzamaz)'], ['make tablo name Tablo1 3x4 at P1 color blue filter column1=1, row1=Kalem', 'başlık mavi + ▾ süzgeç + 1. başlık + 1. satır'], ['make table Liste at P1 columns Ad, Yaş zebra border', 'şeritli ve kenarlıklı'], ['make table Liste 2x3 at P1 header color green body color yellow title color blue', 'başlık / satır / ad rengi'], ['make tablo Liste 3 sütun 4 satır at P1 renk mavi süzgeçli row1=Kalem;5;10', 'Türkçe; satır soldan sağa'], ['make table Liste 3x2 at P1 then make filter to table Liste', 'sonra süzgeç (then)']] });
  W('lookup', SL, 'lookup', 'bul', 'Bir hücreyi arama kutusu yapar: o hücreye yazdığınız değer başka sayfada (in yazılmazsa aynı sayfada) aranır, istediğiniz sütunlar yanına canlı formülle gelir. Hücre yerine sütun yazarsanız her satır için arar (DÜŞEYARA gibi).', 'lookup P1 in Sayfa2 get Fiyat, Kategori to Q1', { ex2: 'lookup B19 get Müşteri and Fiyat to C19 and D19 (her sütun kendi hücresine; by yazılmazsa B19\'un altındaki / değerin bulunduğu sütunda arar) · lookup P1 in Sayfa2 get all' });
  W('lookup-col', SL, 'lookup Sütun … to Sütun', 'bul', 'Sütun boyu arama: etkin tablonun her satırındaki değer kaynakta aranır, getirilen sütun hedef sütunun aynı satırına canlı formülle (EĞERHATA(İNDİS(…;KAÇINCI(…)))) yazılır. Çok sütun yan yana; name başlık; dolu hedefte onay sorulur. in yazılmazsa aynı sayfada aranır.', 'lookup Ürün in Sayfa2 get Kategori to K', { ex2: 'bul Ürün in Sayfa2 getir Fiyat, Kategori to K name Birim, Tür · lookup Ürün get Fiyat to G (aynı sayfada)' });
  W('get', SK, 'get', 'al, getir', 'Hücre / aralık değerini alır ve hedefe yazar (get = list): get E2:E5 to K1 · get Sayfa2!B2 to K1 (başka sayfadan) · get D2:E4 to K1 (çok sütun yan yana). lookup içinde getirilecek sütunlardır (get all = hepsi).', 'get E2:E5 to K1', { ex2: 'get Sayfa2!B2:B4 to K1 · lookup P1 in Sayfa2 get Kategori' });
  W('cellsrc', SK, 'F2:F5 (hücre kaynağı)', 'hücre, aralık', 'Sütun adı yerine hücre ya da aralık yazılır; satırlar aralıktan gelir. Hesap da olur (E2:E5 * 2 · K1 * 1.2). Yan yana aralıklar aynı satırları kapsamalıdır; aralık ile sütun adı karışmaz. Hedefte başlık yazılmaz.', 'list E2:E5 * 2 to K1 name İki kat', { ex2: 'get D2:E4 to K1 · E2:E9 if value > 100 to K1 · link E2:E5 to K1' });
  W('by', SL, 'by', '', 'lookup hangi sütunda arasın. Yazmazsanız: sütun boyu aramada aranan sütunla aynı adlı başlık, yoksa kaynak tablonun ilk metin sütunu.', 'lookup P1 in Sayfa2 by Ürün get Fiyat');
  W('withlist', SL, 'with list', 'liste', 'Arama hücresine, kaynak sütundaki değerlerden açılır liste ekler.', 'lookup P1 in Sayfa2 get Fiyat with list');
  W('cellcond', SL, 'if Sütun == P1', '', 'Koşulda sabit yerine hücre: P1\'in değeriyle arar. Sonuna link eklerseniz canlı olur (P1 değişince güncellenir).', 'list Fiyat from Sayfa2 if Ürün == P1 to Q1 link');
  W('del', SR, 'del', 'delete, sil', 'Koşula ya da satır aralığına uyan satırları siler. Koşulsuz çalışmaz. Sütun / hücre yazılırsa: del K and L sütunları kaldırır, del F2 · del F2:F5 hücreyi boşaltır (rengi / biçimi de gider; yalnız içeriği silmek için clear), del K if … uyan satırlarda K boşalır.', 'del if Adet == 0', { ex2: 'del K and L · del F2 · del Tarih if Adet == 0' });
  W('clear', SR, 'clear', 'temizle, boşalt', 'Sütunun / hücrenin içeriğini siler, sütun ve biçim yerinde kalır.', 'clear Tutar', { ex2: 'clear F2:F5 · clear K if Durum == "Bitti"' });
  W('move', SR, 'move', 'taşı', 'Satırı / sütunu taşır: konuma (move 2 to end · move 5:7 to 2 · move 5 up), sütunu (move Fiyat to end) ya da başka sayfaya (move to Arsiv if …).', 'move 2 to end', { ex2: 'move to Arsiv if Durum == "Bitti"' });
  W('movecells', SR, 'move K1:K3 to M1', 'taşı, kes', 'Hücre bloğunu keser, hedefe yapıştırır (Excel kes-yapıştır gibi): bu hücrelere bakan formüller yeni yeri gösterir, üzerine yazılan hücrelere bakanlar #REF! olur; dolu hedefte önce sorar. Yön de olur: move E2:E5 down 2 · right. Başka sayfaya: to Sayfa2!B2.', 'move E2:E5 to K2', { ex2: 'move D2:E4 down 20 · move Sayfa2!B2:B4 to K1' });
  W('shuffle', SR, 'shuffle', 'karıştır, sort random', 'Tablonun satırlarını YERİNDE rastgele karıştırır: satırlar bütün kalır, formüller ve biçim birlikte gider; Ctrl+Z geri alır. if / rows ile yalnız o satırlar kendi yerleri arasında karışır.', 'shuffle', { uses: [['shuffle', 'bütün satırlar yerinde karışır'], ['karıştır', 'Türkçe'], ['sort random', 'aynı iş'], ['shuffle if Durum == "Aktif"', 'yalnız Aktif satırlar kendi yerleri arasında'], ['shuffle rows 2:6', 'yalnız 2–6. satırlar'], ['shuffle Ürün, Tutar to K', 'kaynak / hedef yazılırsa = random (tablo değişmez)']] });
  W('duplicate', SR, 'duplicate', 'çoğalt', 'Etkin sayfayı "Ad (2)" diye çoğaltır.', 'duplicate');
  W('copyall', SR, 'copy all to', '', 'Sayfanın tamamını (formül, biçim, genişlik) hedef sayfaya birebir kopyalar.', 'copy all to Yedek');
  W('appendsheet', SR, 'append Sayfa choose', 'ekle', 'Değeri başka sayfada arar, bulunan satırı etkin sayfanın altına yeni kayıt olarak ekler.', 'append Sayfa2 choose Ürün', { need: 'pick' });
  W('sum', SO, 'sum', 'topla', 'Gerçek TOPLA formülü yazar: hedefsiz sütunun altındaki özet satırına, to ile istediğiniz yere (to K1 · to K · to Sayfa2!B2 · to Rapor). Aralık (sum E2:E9), hesap (sum Adet * Fiyat to K1: TOPLA.ÇARPIM) ve koşul (if: ÇOKETOPLA) olur; rows / top / choose seçilen hücreleri tek tek yazar. Yazılan sonuç her zaman doğrulanır.', 'sum Tutar', { ex2: 'sum Tutar if Durum == "Aktif" to K1 · sum E2:E5 to K1 · sum Adet * Fiyat to K1' });
  W('avg', SO, 'avg', 'average, ortalama', 'ORTALAMA formülü yazar; koşulla ÇOKEĞERORTALAMA (avg Fiyat if Durum == "Aktif"), hedefle istediğiniz hücreye (to K1).', 'avg Fiyat if Durum == "Aktif" to K1', { ex2: 'avg Fiyat · avg E2:E9' });
  W('count', SO, 'count', 'say', 'Dolu hücreleri sayan formül yazar (BAĞ_DEĞ_DOLU_SAY); koşulla ÇOKEĞERSAY.', 'count Ürün if Adet > 20 to K1', { ex2: 'count Ürün' });
  W('min', SO, 'min', '', 'Sütunun altına en küçük değeri veren formülü yazar.', 'min Fiyat');
  W('max', SO, 'max', '', 'Sütunun altına en büyük değeri veren formülü yazar.', 'max Fiyat');
  W('def', SF, 'def', '', 'Fonksiyon tanımlar: adı = hedef sütun, parametreler = girdi sütunları. Fonksiyonlar sekmesinde yazılır.', 'def Tutar(Adet, Fiyat): return Adet * Fiyat', { kind: 'def' });
  W('call', SF, 'Fonksiyon()', '', 'Tanımlı fonksiyonu çalıştırır; her satıra uygulanır ve kendi sütununa yazar.', 'Tutar()', { ex2: 'Tutar() rows 5:15 if Adet > 10' });
  W('builtins', SF, 'Hazır işlevler', '', 'def ve satır içi hesapta: ' + FN_NAMES + ' · sütun özeti: def içinde tek sütunla yazılan avg / sum / min / max / count / median / product bütün sütunu özetler (def Ortalama(Tutar): return avg(Tutar) → Ortalama() to I: tek değer; Tutar - avg(Tutar) → satır başına fark); birden çok değişkenle satır bazlı (max(Adet, 0)) · math. ve random. önekiyle de yazılır (math.sqrt · random.randint). Her işlevin örneği: Fonksiyon (def) · İşlevler kartlarında.', 'list round(Fiyat * 1.2, 2) to K');
  W('formula', SM, '= formül', '', 'Klasik Excel formülü; hücreye yazılır. Türkçe ya da İngilizce: =TOPLA(D2:D15) = =SUM(D2:D15).', '=TOPLA(D2:D15)', { kind: 'formula', en: '=SUM(D2:D15)' });
  W('formula-to', SM, '= … to Sütun', '', 'Formülü tek seferde sütunun bütün satırlarına yazar; satır numarası kendiliğinden kayar. rows ile yalnız bazı satırlar.', '=D2*E2 to Net', { kind: 'word', ex2: '=D2*E2 to Net rows 5:15 · =F2+G2 to Yeni_Ad' });
  W('formula-rows', SM, '= … to Sütun rows', '', 'Formülü sütunun yalnız yazdığınız satırlarına yazar (rows 5:15 · rows 2, 7 · rows first 10).', '=D2*E2 to Net rows 5:15', { kind: 'word' });
  W('chain', SN, '->', '', 'Adımları sırayla çalıştırır; sonraki adım öncekinin bulduğu satırlarda devam eder.', 'list if Adet > 10 -> color green');
  W('then', SN, 'then', 'sonra, ardından', '-> ile aynı: adımları sırayla çalıştırır (list … to K then it color yellow). Tırnak içindeki then bölmez.', 'list Ürün if Fiyat > 500 to K then it color yellow');
  W('it', SN, 'it', 'them, bunu, onu, bunları, onları', 'Önceki adımın YAZDIĞI / boyadığı / taşıdığı hücreler: then it color yellow · then move it to M1 · then sum it to K10 · then rule it > 100 color red. İlk adımda ya da önceki adım hücre yazmadıysa açık hata verir.', 'get E2:E5 to K1 then it color yellow', { ex2: 'list Ürün to K sonra bunu kırmızı boya' });
  W('speak', SN, 'konuşur gibi (İngilizce)', 'send, put, show, make, less than, into, the smallest', 'Cümle gibi yazın; motor kendi diline çevirip «Şöyle anlaşıldı: …» diye gösterir. Koşulda özne yazmasanız kaynak sütundur (if < 2000). and / komut + them yeni adımdır; them her adımda öncekinin sonucunu taşır (süzülen satırlar, boyanan ya da yazılan hücreler). move them = hedefe yaz + kaynağı boşalt; add B = son listenin yanına.', 'list Fiyat if < 500 color green and copy them to K name Ucuz', { ex2: 'if A < 1000 move them to B make color green · make 2 row green · show A where less than 2000 and send them to Sayfa2 then add B too' });
  W('rule', SB, 'rule', 'kural', 'CANLI renk kuralı (koşullu biçim): veri değişince renk de değişir, Excel dosyasında da kalır. Koşul: Fiyat > 500 · top 3 · bottom 10 % · last 7 days / bu ay · contains "Ka" · ends "m" · dup · blank · above average · between 100 and 500; görünüm: color red · text blue · bold; row = bütün satır; color red Ürün, Fiyat = o sütunlar. scale / bar / icons (arrows flags traffic stars …) renk istemez.', 'rule Fiyat > 500 color red', { ex2: 'rule Adet top 3 color green · rule Tarih last 7 days color yellow · rule Ürün contains "Ka" text blue · rule Durum == "Aktif" color pink row · rule Fiyat icons flags' });
  W('rules', SB, 'rules', 'kurallar', 'Sayfadaki renk kurallarını numaralı listeler (tür, alan, koşul, görünüm). Silmek: del rule 2 · del rule Fiyat (o sütunun kuralları) · del rule E2:E9 · del rules (hepsi).', 'rule Fiyat > 500 color red then rules', { ex2: 'rules · rules Sayfa2 · rules all · del rule 1' });
  W('delrule', SB, 'del rule', 'sil kural, del rules', 'Renk kuralını siler: numarasıyla (del rule 2 · del rule 1, 3), sütunuyla (del rule Fiyat), alanıyla (del rule E2:E9) ya da hepsini (del rules). Hücreler ve değerler yerinde kalır.', 'rule Fiyat > 500 color red then rule Adet top 3 color green then del rule 1');
  W('live', SB, 'live', 'canlı', 'İki işi var. (1) list … to Hedef live = CANLI LİSTE: hedefe tek dinamik dizi formülü yazılır; kaynakta değer değişince, satır eklenip silinince liste kendiliğinden güncellenir, Excel dosyasında da canlıdır. if · and/or/not/in · rows · sort · top/bottom · unique · choose · hesap (Fiyat * 2) · apply / Fonksiyon() · name · color hepsiyle olur; hedef: Sayfa2!A1 · Sayfa2!B (sütun) · new (yeni sayfa) · K1. Sonuç büyürse dolu hücrelerin üstüne yazmaz (#TAŞMA!, lives uyarır); küçülürse eski satırlar boşalır. (2) color … if … live = boyama yerine canlı kural (rule gibi).', 'list Ürün, Tutar if Tutar > 4000 to Sayfa2!F1 live', { ex2: 'list Müşteri unique sort Müşteri to Sayfa2!J1 live · new list Ürün, Fiyat top 5 Fiyat live · color orange if Adet > 50 live' });
  W('lives', SB, 'lives', 'canlılar', 'Canlı listeleri numaralı listeler: kaynak, hedef, şu anki satır sayısı ve durum (canlı · TAŞIYOR · durdu · kaynak yok). lives Sayfa2 = yalnız o sayfa.', 'list Ürün if Fiyat > 500 to Sayfa2!F1 live then lives', { ex2: 'lives · lives Sayfa2' });
  W('dellive', SB, 'del live', 'sil canlı, del lives', 'Canlı listeyi durdurur: değerler yerinde kalır, formül ve canlı bağ kalkar (del live 1 · del live 1, 2 · del lives = hepsi). Ctrl+Z geri getirir.', 'list Ürün if Fiyat > 500 to Sayfa2!F1 live then del live 1');
  W('rulein', SB, 'rule … in Sayfa', 'kural … in', 'Kuralı başka sayfa(lar)a koyar: in Sayfa2, Sayfa3 (her sayfada aynı adlı sütun) · in Sayfa3!D2:D50 (o alana) · rows 2:50 (yalnız bu satırlar) · as Tutar (o sayfada sütunun adı başkaysa). rules Sayfa2 · rules all · del rule 1 in Sayfa2.', 'rule Fiyat > 800 color red in Sayfa2', { ex2: 'rule Fiyat > 500 color red rows 2:8 · rule Fiyat > 800 color red in Sayfa2 then rules all' });
  W('copyrule', SB, 'copy rule', 'kopyala kural', 'Var olan kuralı başka sayfaya / alana kopyalar: copy rule 2 to Sayfa3!D2:D50 · copy rules to Sayfa2 (bütün kurallar, aynı adlı sütunlara) · … as Tutar (sütun adı başkaysa).', 'rule Fiyat > 800 color red then copy rule 1 to Sayfa2!B2:B10');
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
    '',
    '# Sütun özeti: tek sütunla avg / sum / min / max / count → bütün sütun (Ortalama() to K1: tek değer)',
    'def Ortalama(Tutar): return avg(Tutar)',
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
// ================= Sıradaki parça yardımcısı (yazarken ipucu şeridi): komutun kalıbı · dolan ✓ · şimdi yazılan · sıradaki =================
// cmdSteps('lookup B19 get Müşteri', wb, si) → { cmd, title, slots:[{kw, lab, ex, say, req, state:'done'|'now'|'next'|'todo', val}], next, ready }
// Örnekler etkin tablonun gerçek başlıklarıyla dolar ({t} metin sütunu, {t2} ikinci metin sütunu, {n} sayı sütunu).
const STEP_KW = {
  to: ['to'], if: ['if', 'eger', 'when', 'olunca'], in: ['in', 'from', 'kaynak'], by: ['by'], get: ['get', 'getir', 'al'],
  name: [...NAMEW], live: ['live', 'canli'], sort: ['sort', 'sirala'], top: ['top', 'bottom'], withlist: ['liste', 'list'],
  color: ['color', 'colour', 'renk', 'boya', 'paint', 'make'], x: ['x'], y: ['y', 'y1']
};
// type: kutunun türü (tablodan tıklayınca ne yazılır): cell · cells · col · cols · sheet · cond · color · num · text · flag · target (hücre ya da sütun); many: sınırsız öğe
const S_ = (k, lab, ex, say, req, type, many) => ({ k, lab, ex, say, req: !!req, type: type || 'text', many: !!many });
const STEP_SCHEMA = {
  lookup: { title: 'Arama kutusu (tek sonuç: ilk eşleşen satır)', slots: [
    S_(null, 'arama hücresi', 'B19', 'Bu hücre arama kutusu olur; içine yazdığınız değer aranır', 1, 'cell'),
    S_('by', 'hangi sütunda aransın', '{t}', 'Arama kutusundaki değer bu sütunda aranır: başlık ya da harf (B); yazmazsanız kendisi seçer', 0, 'col'),
    S_('get', 'ne gelsin', '{t2}, {n}', 'Bulunan satırdan getirilecek sütunlar: başlık ya da sütun harfi (C, D); virgül ya da and ile', 1, 'cols', 1),
    S_('to', 'nereye', 'C19', 'İlki buraya, kalanı yanına; ya da her birine ayrı: to C19 and D19 (yazmazsanız arama kutusunun sağına)', 0, 'cells', 1),
    S_('in', 'tablo hangi sayfada', 'Sayfa2', 'Aranan tablo başka sayfadaysa (yazmazsanız bu sayfa)', 0, 'sheet'),
    S_('withlist', 'açılır liste', 'with list', 'Arama kutusuna tablodaki değerlerden açılır liste ekler', 0, 'flag')] },
  lookupCol: { title: 'Sütun boyu arama (her satır için, DÜŞEYARA gibi)', slots: [
    S_(null, 'aranan sütun', '{t}', 'Bu sütunun her satırındaki değer kaynakta aranır', 1, 'col'),
    S_('in', 'tablo hangi sayfada', 'Sayfa2', 'Aranan tablo başka sayfadaysa (yazmazsanız bu sayfa)', 0, 'sheet'),
    S_('by', 'kaynakta hangi sütunda', '{t}', 'Kaynakta aranacak sütun (yazmazsanız aynı adlı sütun)', 0, 'col'),
    S_('get', 'ne gelsin', '{n}', 'Getirilecek sütunlar; virgül ya da and ile', 1, 'cols', 1),
    S_('to', 'hangi sütuna', 'K', 'Sonuçların yazılacağı sütun harfi ya da yeni başlık', 1, 'col'),
    S_('name', 'başlık', 'Birim', 'Hedef sütunun başlığı', 0, 'text')] },
  list: { title: 'Listele (koşula uyan bütün satırlar)', slots: [
    S_(null, 'hangi sütunlar', '{t}, {n}', 'Yazmazsanız bütün sütunlar', 0, 'cols', 1),
    S_('in', 'hangi sayfadan', 'Sayfa2', 'Kaynak başka sayfadaysa: from Sayfa2', 0, 'sheet'),
    S_('if', 'koşul', '{t} == B19', 'Yalnız koşula uyan satırlar; hücre yazarsanız (== B19) o hücrenin değeriyle', 0, 'cond'),
    S_('sort', 'sıralama', '{n} desc', 'Sıralanacak sütun; desc büyükten küçüğe', 0, 'cond'),
    S_('top', 'en büyük kaç satır', '3 {n}', 'Bu sütunda en büyük N satır (en küçükler: bottom 2 {n})', 0, 'cond'),
    S_('to', 'nereye', 'K1', 'Listenin başlayacağı hücre', 0, 'cell'),
    S_('name', 'başlık', '{t}, {n}', 'Listenin üstüne başlık', 0, 'text', 1),
    S_('live', 'canlı', 'live', 'Kaynak ya da koşul hücresi değişince liste kendiliğinden yenilenir', 0, 'flag')] },
  copy: { title: 'Kopyala', slots: [
    S_(null, 'ne kopyalansın', '{t}, {n}', 'Sütunlar (all: hepsi)', 1, 'cols', 1),
    S_('if', 'koşul', '{n} > 100', 'Yalnız koşula uyan satırlar', 0, 'cond'),
    S_('to', 'nereye', 'Sayfa2', 'Hedef sayfa, sütun ya da hücre', 1, 'target')] },
  agg: { title: 'Hesap (topla / ortalama / say / en küçük / en büyük)', slots: [
    S_(null, 'hangi sütun', '{n}', 'Hesaplanacak sütun', 1, 'col'),
    S_('if', 'koşul', '{t} == "…"', 'Yalnız koşula uyan satırlar', 0, 'cond'),
    S_('to', 'sonuç nereye', 'K1', 'Sonucun yazılacağı hücre (yazmazsanız seçili hücre)', 0, 'cell')] },
  move: { title: 'Taşı', slots: [
    S_(null, 'ne taşınsın', '{n}', 'Sütun, satır numarası (2 · 5:7) ya da hücre aralığı (K1:K3); koşulla taşırken boş bırakın', 0, 'target'),
    S_('if', 'koşul', '{n} > 100', 'Yalnız koşula uyan satırlar', 0, 'cond'),
    S_('to', 'nereye', 'Sayfa2', 'Hedef sayfa, sütun ya da hücre', 1, 'target')] },
  rule: { title: 'Canlı kural (veri değişince renk de değişir)', slots: [
    S_(null, 'koşul', '{n} > 100', 'Hangi hücreler boyansın (ör. {n} > 100 · top 3 · blank); sütun yazıp koşulu if ile de verebilirsiniz', 0, 'cond'),
    S_('if', 'koşul (önce sütun yazdıysanız)', '{n} > 100', 'rule {n} color red if {n} > 100 biçiminde', 0, 'cond'),
    S_('color', 'renk', 'red', 'red, green, yellow… ya da kırmızı, yeşil, sarı…', 1, 'color')] },
  graph: { title: 'Grafik', slots: [
    S_('x', 'yatay eksen', '{t}', 'Etiket sütunu', 1, 'col'),
    S_('y', 'dikey eksen', '{n}', 'Sayı sütunu (birden çok: y {n}, …)', 1, 'cols', 1),
    S_('to', 'nereye', 'H2', 'Grafiğin konacağı hücre', 0, 'cell')] }
};
function cmdSteps(text, wb, si) {
  const src = String(text || ''); if (!src.trim() || src.trim()[0] === '=' || /->|\bthen\b|\bsonra\b/i.test(src)) return null;
  const toks = [...src.matchAll(/"[^"]*"?|[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]/gu)].map(m => ({ v: m[0], f: fold(m[0]), s: m.index, e: m.index + m[0].length }));
  if (!toks.length) return null;
  // ana komut: lookup her zaman öncelikli (içindeki get, list'in eşanlamlısı)
  let cmd = null, ci = toks.findIndex(t => LOOKUP_W.has(t.f));
  if (ci >= 0) { const n = toks[ci + 1]; cmd = n && /^[\p{L}_"`]/u.test(n.v) && !RE_ADDR.test(n.v.replace(/\$/g, '')) && !Object.entries(STEP_KW).some(([k, a]) => k !== 'name' && a.includes(n.f)) ? 'lookupCol' : 'lookup'; }
  else {
    ci = toks.findIndex(t => /^[\p{L}]/u.test(t.v)); const w = ci >= 0 ? toks[ci].f : '';
    const k = KW[w];
    if (RULE_W.has(w)) cmd = 'rule'; else if (GRAPH_W.has(w)) cmd = 'graph';
    else if (k === 'list') cmd = 'list'; else if (k === 'copy') cmd = 'copy'; else if (k === 'move') cmd = 'move';
    else if (['sum', 'avg', 'count', 'min', 'max'].includes(k)) cmd = 'agg';
  }
  if (!cmd) return null;
  // örnekler gerçek başlıklarla
  const ex = { t: 'Ürün', t2: 'Müşteri', n: 'Fiyat' };
  try { if (wb) { const s = si == null ? wb.active : si, T = table(wb, s); const tx = [], nm = []; for (const c of T.cols) { if (!c.header) continue; (numericCol(wb, s, c.index, T.rows).num ? nm : tx).push(c.header); } if (tx[0]) ex.t = tx[0]; if (tx[1]) ex.t2 = tx[1]; else if (nm[1]) ex.t2 = nm[1]; if (nm[0]) ex.n = nm[0]; } } catch (e) { /* örnek isteğe bağlı */ }
  const fill = s => String(s).replace(/\{(t2|t|n)\}/g, (m, k) => /\s/.test(ex[k]) ? '"' + ex[k] + '"' : ex[k]);
  const sc = STEP_SCHEMA[cmd];
  const used = sc.slots.filter(o => o.k);
  const kwOf = (t, j) => { for (const o of used) { if (o.k === 'withlist') { if (t.f === 'liste' || (t.f === 'with' && toks[j + 1] && ['list', 'liste'].includes(toks[j + 1].f))) return o.k; continue; } if (STEP_KW[o.k].includes(t.f)) return o.k; } return null; };
  // komut sözcüğünün / get'in / virgülün hemen ardındaki Ad, İsim sütun adıdır (name değil)
  const at = []; toks.forEach((t, j) => { let a = j === ci ? '@cmd' : kwOf(t, j); if (a === 'name' && j > 0 && (j - 1 === ci || at[j - 1] === 'get' || toks[j - 1].v === ',' || toks[j - 1].f === 'and' || toks[j - 1].f === 've')) a = null; at.push(a); });
  const isFillT = t => t.v === ',' || t.f === 'and' || t.f === 've';
  const valOf = j => { const out = []; for (let k = j + 1; k < toks.length; k++) { if (at[k] || (k > j + 1 && toks[k - 1].f === 'with' && at[k - 1])) break; if (toks[k].f === 'with' && toks[k + 1] && ['list', 'liste'].includes(toks[k + 1].f)) break; out.push(toks[k]); } while (out.length && isFillT(out[out.length - 1])) out.pop(); return out.length ? src.slice(out[0].s, out[out.length - 1].e) : ''; };
  const endsSpace = /\s$/.test(src);
  let lastKw = -1; for (let j = toks.length - 1; j >= 0; j--) if (at[j]) { lastKw = j; break; }
  const slots = sc.slots.map(o => {
    const kwText = o.k == null ? toks[ci].v : o.k === 'withlist' ? 'with list' : STEP_KW[o.k][0];
    const j = o.k == null ? ci : at.findIndex(a => a === o.k);
    let state = 'todo', val = '';
    if (o.k === 'withlist' || o.k === 'live') { if (j >= 0) state = 'done'; }
    else if (j >= 0) { val = valOf(j); state = val ? (j === lastKw && !endsSpace ? 'now' : 'done') : (j === lastKw ? 'now' : 'todo'); }
    return { kw: kwText, lab: o.lab, ex: fill(o.ex), say: o.say, req: o.req, state, val };
  });
  // şimdi yazılan parça boşsa sıradaki odur; doluysa (yazılıyor) sıradaki zorunlu eksik parça
  const now = slots.find(o => o.state === 'now') || null;
  let next = now && !now.val ? now : null;
  if (!next) { next = slots.find(o => o.req && o.state === 'todo') || null; if (next) next.state = 'next'; }
  const ready = !(now && !now.val) && slots.every(o => !o.req || o.state === 'done' || (o.state === 'now' && o.val));
  return { cmd, title: sc.title, slots, next, ready };
}

// ================= Kutu görünümü (G.XCMD.cmdSlots): imlecin olduğu adımın parçaları metin içi konumlarıyla + saf metin dönüşümleri =================
// cmdSlots(text, cursor, wb, si) → { mode: 'cmd'|'fx', cmd, title, step: {index, s, e, n}, cmdSpan, slots: [slot], next, ready, choose? }
// slot: { k, kw, kwIns, lab, say, ex, req, type, many, sep, kwSpan: {s, e}|null, items: [{text, s, e}], ins, filled }  (konumlar bütün metinde)
// Formülde (=…): imlecin içinde olduğu işlevin bağımsız değişkenleri kutu olur (G.XF.FN args; many → sınırsız; o → isteğe bağlı).
// slotSet / slotAdd / slotDel: { text, caret } döndürür; metnin öteki kısımlarına dokunmaz.
const SLOT_SEP = { cols: ', ', text: ', ', cells: ' and ' };
const SLOT_CMDS = [
  ['lookup', 'lookup', 'Arama kutusu: bir hücreye yazılan değeri tabloda arar, bulunan satırdan sütunları getirir'],
  ['list', 'list', 'Koşula uyan satırları listeler'], ['copy', 'copy', 'Sütunları / satırları başka yere kopyalar'],
  ['sum', 'sum', 'Sütunu toplar'], ['avg', 'avg', 'Sütunun ortalaması'], ['count', 'count', 'Satır sayar'], ['min', 'min', 'En küçük değer'], ['max', 'max', 'En büyük değer'],
  ['move', 'move', 'Sütun / satır / aralık taşır'], ['rule', 'rule', 'Canlı renk kuralı'], ['graph', 'graph', 'Grafik çizer'], ['fx', '=', 'Excel formülü (TOPLA, DÜŞEYARA, EĞER …)']
];
function slotTok(src, off) { return [...src.matchAll(/"[^"]*"?|[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]/gu)].map(m => ({ v: m[0], f: fold(m[0]), s: off + m.index, e: off + m.index + m[0].length })); }
function slotExamples(wb, si) {
  const ex = { t: 'Ürün', t2: 'Müşteri', n: 'Fiyat' };
  try { if (wb) { const s = si == null ? wb.active : si, T = table(wb, s); const tx = [], nm = []; for (const c of T.cols) { if (!c.header) continue; (numericCol(wb, s, c.index, T.rows).num ? nm : tx).push(c.header); } if (tx[0]) ex.t = tx[0]; if (tx[1]) ex.t2 = tx[1]; else if (nm[1]) ex.t2 = nm[1]; if (nm[0]) ex.n = nm[0]; } } catch (e) { /* örnek isteğe bağlı */ }
  return s => String(s).replace(/\{(t2|t|n)\}/g, (m, k) => /\s/.test(ex[k]) ? '"' + ex[k] + '"' : ex[k]);
}
function cmdSlots(text, cursor, wb, si) {
  const src = String(text == null ? '' : text);
  if (cursor == null || cursor > src.length) cursor = src.length;
  const lead = src.search(/\S/);
  if (lead >= 0 && src[lead] === '=') return fxSlots(src, cursor);
  const parts = splitSteps(src); let k = 0;
  for (let i = 0; i < parts.length; i++) if (cursor >= parts[i].s) k = i;
  const P = parts[k], stepEnd = P.s + P.src.replace(/\s+$/, '').length;
  const step = { index: k, s: P.s, e: P.s + P.src.length, n: parts.length };
  const toks = slotTok(P.src, P.s);
  const base = { mode: 'cmd', cmd: null, title: '', step, cmdSpan: null, slots: [], next: null, ready: false };
  // komut sözcüğü (cmdSteps ile aynı karar; lookup her zaman öncelikli)
  let cmd = null, ci = toks.findIndex(t => LOOKUP_W.has(t.f));
  if (ci >= 0) { const n = toks[ci + 1]; cmd = n && /^[\p{L}_"`]/u.test(n.v) && !RE_ADDR.test(n.v.replace(/\$/g, '')) && !(toks[ci + 2] && toks[ci + 2].v === '!') && !Object.entries(STEP_KW).some(([q, a]) => q !== 'name' && a.includes(n.f)) ? 'lookupCol' : 'lookup'; }
  else {
    ci = toks.findIndex(t => /^[\p{L}]/u.test(t.v)); const w = ci >= 0 ? toks[ci].f : '', q = KW[w];
    if (RULE_W.has(w)) cmd = 'rule'; else if (GRAPH_W.has(w)) cmd = 'graph';
    else if (q === 'list') cmd = 'list'; else if (q === 'copy') cmd = 'copy'; else if (q === 'move') cmd = 'move';
    else if (['sum', 'avg', 'count', 'min', 'max'].includes(q)) cmd = 'agg';
  }
  // komut yok: adım boş ya da tek (yarım) sözcükse komut seçici
  if (!cmd) {
    const w = P.src.trim();
    base.choose = !w || (!/\s/.test(w) && /^[\p{L}]*$/u.test(w)) ? { s: toks.length ? toks[0].s : stepEnd, e: toks.length ? toks[toks.length - 1].e : stepEnd, word: w,
      list: SLOT_CMDS.filter(c => !w || fold(c[1]).startsWith(fold(w)) || fold(c[0]).startsWith(fold(w))).map(c => ({ id: c[0], word: c[1], say: c[2] })) } : null;
    return base;
  }
  const sc = STEP_SCHEMA[cmd], fill = slotExamples(wb, si);
  const used = sc.slots.filter(o => o.k);
  const kwOf = (t, j) => { for (const o of used) { if (o.k === 'withlist') { if (t.f === 'liste' || (t.f === 'with' && toks[j + 1] && ['list', 'liste'].includes(toks[j + 1].f))) return o.k; continue; } if (STEP_KW[o.k].includes(t.f)) return o.k; } return null; };
  // komut sözcüğünün / get'in / virgülün hemen ardındaki Ad, İsim sütun adıdır (name değil); `Sayfa2!B2` içindeki sözcük anahtar değildir
  const at = []; toks.forEach((t, j) => { let a = j === ci ? '@cmd' : j < ci ? '@pre' : kwOf(t, j); if (a === 'name' && j > 0 && (j - 1 === ci || at[j - 1] === 'get' || toks[j - 1].v === ',' || toks[j - 1].f === 'and' || toks[j - 1].f === 've')) a = null; if (a && a[0] !== '@' && ((toks[j - 1] && toks[j - 1].v === '!') || (toks[j + 1] && toks[j + 1].v === '!'))) a = null; at.push(a); });
  const isSepT = t => t.v === ',' || t.f === 'and' || t.f === 've';
  const valToks = j => { const out = []; let k2 = j + 1; if (at[j] === 'withlist' && toks[j].f === 'with') k2++; for (; k2 < toks.length; k2++) { if (at[k2]) break; out.push(toks[k2]); } return out; };
  const slots = sc.slots.map(o => {
    const key = o.k || 'main', many = !!o.many, sep = SLOT_SEP[o.type] || ', ';
    const j = o.k == null ? ci : at.findIndex(a => a === o.k);
    let kwSpan = null, items = [];
    if (o.k && j >= 0) kwSpan = { s: toks[j].s, e: o.k === 'withlist' && toks[j].f === 'with' && toks[j + 1] ? toks[j + 1].e : toks[j].e };
    if (j >= 0 && o.type !== 'flag' && !(o.k == null && cmd === 'graph')) {
      const vt = valToks(j);
      // koşulda `and` ayraç değil, koşulun parçasıdır
      if (many) { let cur = []; const push = () => { if (cur.length) items.push({ s: cur[0].s, e: cur[cur.length - 1].e }); cur = []; }; for (const t of vt) { if (isSepT(t)) push(); else cur.push(t); } push(); }
      else if (vt.length) { let e2 = vt.length; while (e2 > 0 && isSepT(vt[e2 - 1])) e2--; if (e2) items.push({ s: vt[0].s, e: vt[e2 - 1].e }); }
      items = items.map(x => Object.assign(x, { text: src.slice(x.s, x.e) }));
    }
    const kwIns = o.k == null ? '' : o.k === 'withlist' ? 'with list' : STEP_KW[o.k][0];
    return { k: key, kw: o.k == null ? (cmd === 'graph' ? '' : toks[ci].v) : kwIns, kwIns, lab: o.lab, say: o.say, ex: fill(o.ex), req: o.req, type: o.type, many, sep, kwSpan, items, ins: null };
  });
  // kw yokken ekleme yeri: kalıp sırasındaki bir sonraki VAR OLAN parçanın önü; yoksa adım sonu
  slots.forEach((o, d) => {
    if (o.k === 'main') { o.ins = toks[ci].e; return; }
    const nx = slots.slice(d + 1).find(x => x.kwSpan);
    o.ins = nx ? nx.kwSpan.s : stepEnd;
  });
  slots.forEach(o => { o.filled = o.type === 'flag' ? !!o.kwSpan : o.items.some(x => x.text.trim()); });
  const next = slots.find(o => o.req && !o.filled) || null;
  return Object.assign(base, { cmd, word: toks[ci].v, title: sc.title, cmdSpan: { s: toks[ci].s, e: toks[ci].e }, slots, next, ready: !next });
}
// ---- formül ----
function fxCalls(src) {
  const calls = [], stack = []; let q = null, br = 0; const lead = src.search(/\S/);
  for (let i = lead + 1; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === q) { if (src[i + 1] === q) i++; else q = null; } continue; }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (ch === '{') { br++; continue; } if (ch === '}') { br = Math.max(0, br - 1); continue; }
    if (ch === '(') { const m = /([\p{L}_][\p{L}\p{N}_.]*)\s*$/u.exec(src.slice(lead + 1, i)); const c = { name: m ? m[1] : '', nameS: m ? lead + 1 + m.index : i, open: i, close: -1, starts: [i + 1], seps: [], parent: stack.length ? stack[stack.length - 1] : null }; calls.push(c); stack.push(c); continue; }
    if (ch === ')') { const c = stack.pop(); if (c) c.close = i; continue; }
    if (!br && stack.length && (ch === ';' || (ch === ',' && !(/\d/.test(src[i - 1] || '') && /\d/.test(src[i + 1] || ''))))) { const c = stack[stack.length - 1]; c.starts.push(i + 1); c.seps.push(ch); }
  }
  return calls;
}
function fxSlots(src, cursor) {
  const calls = fxCalls(src).filter(c => c.name);
  let call = null;
  for (const c of calls) if (c.open < cursor && (c.close < 0 || cursor <= c.close) && (!call || c.open > call.open)) call = c;
  if (!call) { const done = calls.filter(c => !c.parent && c.close >= 0 && c.close < cursor && !src.slice(c.close + 1, cursor).trim()); call = done[done.length - 1] || null; }
  const sepAll = calls.flatMap(c => c.seps).join('');
  const sep = /;/.test(sepAll) || !sepAll ? ';' : ',';
  const base = { mode: 'fx', cmd: null, title: '', step: { index: 0, s: 0, e: src.length, n: 1 }, cmdSpan: null, slots: [], next: null, ready: false, sep, fn: null, path: [] };
  // işlev yok: imleç işlev yazılabilecek yerdeyse (= ( ; + … ardı) işlev seçici; `=D2*E2 to F` gibi düz formülde kutu yok
  if (!call) { base.choose = { fx: true, list: [], at: /[=(;,+\-*/^&<>:]\s*$/.test(src.slice(0, cursor)) }; base.ready = !!src.replace(/^\s*=/, '').trim(); return base; }
  const end = call.close >= 0 ? call.close : src.replace(/\s+$/, '').length;
  // bağımsız değişkenler (boş olanlar da: «A1;» → ikinci kutu boş)
  const args = call.starts.map((a, i) => { const b = i + 1 < call.starts.length ? call.starts[i + 1] - 1 : end; const raw = src.slice(a, Math.max(a, b)), ls = raw.length - raw.replace(/^\s+/, '').length, t = raw.trim(); return { text: t, s: a + ls, e: a + ls + t.length }; });
  if (args.length === 1 && !args[0].text) args.length = 0;
  let en = null; try { en = X.lookupFn ? X.lookupFn(call.name) : null; } catch (e) { en = null; }
  const def = en && X.FN ? X.FN[en] : null;
  const defs = def ? (def.args || []) : [];
  const n = args.length;
  const mk = (d, a, from, to, many) => ({ k: 'a' + d, kw: '', kwIns: '', lab: a ? a.n : (d + 1) + '. değer', say: a ? (a.d || '') : '', ex: '', req: a ? !a.o && a.def == null : false, type: 'ref', argT: a ? a.t : 'any', opts: a && a.opts ? a.opts : null, many: !!many, sep: sep + ' ', kwSpan: null,
    items: args.slice(from, to).map((x, i) => Object.assign({ ai: from + i }, x)), ins: end, fx: { open: call.open, end, n, argIdx: from } });
  const slots = []; const mi = defs.findIndex(a => a.many);
  if (!def) { for (let d = 0; d < Math.max(1, n); d++) slots.push(mk(d, null, d, d + 1, false)); }
  else if (mi < 0) { defs.forEach((a, d) => slots.push(mk(d, a, d, d + 1, false))); for (let d = defs.length; d < n; d++) slots.push(mk(d, null, d, d + 1, false)); }
  else {
    const after = defs.length - 1 - mi, mEnd = Math.max(mi + 1, n - after);
    defs.forEach((a, d) => { if (d < mi) slots.push(mk(d, a, d, d + 1, false)); else if (d === mi) slots.push(mk(d, a, mi, Math.min(n, mEnd), true)); else { const x = mEnd + (d - mi - 1); slots.push(mk(d, a, x, x + 1, false)); } });
  }
  // iç içe işlev: kutuda metin olarak durur; sub → «↳ aç» ile o işlevin kutularına inilir
  slots.forEach(o => { o.filled = o.items.some(x => x.text); o.items.forEach(x => { const inner = calls.find(c => c.parent === call && c.open > x.s && c.open < x.e); if (inner) x.sub = { name: inner.name, open: inner.open }; }); });
  const path = []; for (let c = call; c; c = c.parent) path.unshift({ name: c.name, open: c.open });
  const next = slots.find(o => o.req && !o.filled) || null;
  return Object.assign(base, { fn: def ? { en: def.en, tr: def.tr, desc: def.desc } : { en: call.name, tr: call.name, desc: '' }, title: def ? def.tr + (def.desc ? ' — ' + def.desc : '') : call.name.toLocaleUpperCase('tr-TR'), word: call.name,
    cmdSpan: { s: call.nameS, e: call.open }, call: { open: call.open, close: call.close, end }, path, slots, next, ready: !next });
}
// ---- metin dönüşümleri ----
function slotIns(text, p, str) {
  const pre = p > 0 && !/\s/.test(text[p - 1]) ? ' ' : '', post = p < text.length && !/\s/.test(text[p]) ? ' ' : '';
  return { text: text.slice(0, p) + pre + str + post + text.slice(p), caret: p + pre.length + str.length };
}
function slotCut(text, a, b) {
  let s = a; while (s > 0 && /[ \t]/.test(text[s - 1])) s--;
  const pad = s > 0 && b < text.length && !/\s/.test(text[b]) && !/\s/.test(text[s - 1]) ? ' ' : '';
  return { text: text.slice(0, s) + pad + text.slice(b), caret: s };
}
function slotSet(text, slot, i, value) {
  text = String(text == null ? '' : text); value = String(value == null ? '' : value);
  if (!slot) return { text, caret: text.length };
  if (slot.type === 'flag') { if (!value || value === 'false') return slot.kwSpan ? slotDel(text, slot, 0) : { text, caret: text.length }; return slot.kwSpan ? { text, caret: slot.kwSpan.e } : slotIns(text, slot.ins, slot.kwIns); }
  const it = slot.items[i];
  if (slot.fx) {
    if (it) return { text: text.slice(0, it.s) + value + text.slice(it.e), caret: it.s + value.length };
    if (!value) return { text, caret: text.length };
    if (slot.items.length) return slotAdd(text, slot, value);
    const f = slot.fx, a = f.argIdx + i, sp = slot.sep.trim(), pre = f.n ? sp.repeat(Math.max(1, a - f.n + 1)) : sp.repeat(a);
    return { text: text.slice(0, f.end) + pre + value + text.slice(f.end), caret: f.end + pre.length + value.length };
  }
  if (!value.trim()) return it ? slotDel(text, slot, i) : { text, caret: text.length };
  if (it) return { text: text.slice(0, it.s) + value + text.slice(it.e), caret: it.s + value.length };
  if (slot.items.length) return slotAdd(text, slot, value);
  if (slot.kwSpan) return slotIns(text, slot.kwSpan.e, value);
  if (slot.k === 'main') return slotIns(text, slot.ins, value);
  return slotIns(text, slot.ins, slot.kwIns + ' ' + value);
}
// at: öğenin konacağı sıra (verilmezse sona); ortadaki öğe silinip yeniden yazılınca kendi yerine döner
function slotAdd(text, slot, value, at) {
  text = String(text == null ? '' : text); value = String(value == null ? '' : value);
  if (!slot) return { text, caret: text.length };
  if (!slot.items.length) return slotSet(text, slot, 0, value);
  if (!value.trim() && !slot.fx) return { text, caret: text.length };
  const sep = slot.fx ? slot.sep.trim() : slot.sep;
  if (at != null && at >= 0 && at < slot.items.length) { const N = slot.items[at]; return { text: text.slice(0, N.s) + value + sep + text.slice(N.s), caret: N.s + value.length }; }
  const L = slot.items[slot.items.length - 1];
  return { text: text.slice(0, L.e) + sep + value + text.slice(L.e), caret: L.e + sep.length + value.length };
}
function slotDel(text, slot, i) {
  text = String(text == null ? '' : text);
  if (!slot) return { text, caret: text.length };
  if (slot.type === 'flag') return slot.kwSpan ? slotCut(text, slot.kwSpan.s, slot.kwSpan.e) : { text, caret: text.length };
  const its = slot.items, it = its[i]; if (!it) return { text, caret: text.length };
  if (slot.fx) {
    const f = slot.fx;
    if (slot.many && its.length > 1) return i > 0 ? { text: text.slice(0, its[i - 1].e) + text.slice(it.e), caret: its[i - 1].e } : { text: text.slice(0, it.s) + text.slice(its[1].s), caret: it.s };
    // son bağımsız değişken: önündeki ayraçla birlikte silinir (sonda boş «;» kalmaz)
    if (it.ai === f.n - 1 && f.n > 1) { let a = it.s; while (a > f.open + 1 && /\s/.test(text[a - 1])) a--; if (/[;,]/.test(text[a - 1])) a--; return { text: text.slice(0, a) + text.slice(it.e), caret: a }; }
    return { text: text.slice(0, it.s) + text.slice(it.e), caret: it.s };
  }
  if (its.length > 1) return i > 0 ? { text: text.slice(0, its[i - 1].e) + text.slice(it.e), caret: its[i - 1].e } : { text: text.slice(0, it.s) + text.slice(its[1].s), caret: it.s };
  return slotCut(text, slot.kwSpan ? slot.kwSpan.s : it.s, it.e);
}
// kutuya yazılan değer → metne yazılacak biçim (sütun adı boşluk / anahtar sözcük içeriyorsa `Birim Fiyat`; başlık metni "…") · metindeki öğe → kutuda görünen
// «Ad», «İsim» (name eşanlamlısı) motorda sütun adı olarak da tanınır: tırnak gerekmez
const SLOT_KWS = new Set([].concat(...Object.entries(STEP_KW).filter(([k]) => k !== 'name').map(([, a]) => a), 'with', 'and', 've', 'or', 'veya', 'not', 'then', 'sonra'));
function slotText(slot, v) {
  v = String(v == null ? '' : v); const t = v.trim();
  if (!slot || !t || slot.fx || !['col', 'cols', 'text'].includes(slot.type)) return v;
  if (/^".*"$/.test(t) || /^`.*`$/.test(t)) return t;
  if (/[\s,!]/.test(t) || SLOT_KWS.has(fold(t)) || (Object.prototype.hasOwnProperty.call(KW, fold(t)) && !NAMEW.has(fold(t)))) return slot.type === 'text' ? '"' + t.replace(/"/g, '') + '"' : '`' + t.replace(/`/g, '') + '`';
  return v;
}
function slotShow(slot, t) { t = String(t == null ? '' : t); return slot && !slot.fx && ['col', 'cols', 'text', 'target', 'cond'].includes(slot.type) && /^("[^"]*"|`[^`]*`)$/.test(t.trim()) ? t.trim().slice(1, -1) : t; }

G.XCMD = { _deleteRows: deleteRows, preLine, cmdSlots, slotSet, slotAdd, slotDel, slotText, slotShow, SLOT_CMDS, cmdSteps, typoLine, GTYPES, GCOLORS, parseLookup, wordInfo, liveSync, liveFormula, allLives, liveState,
  parseDefs, parse, isCommand, run, runDef, defToFormula, columns, resolveColumn, fromSelection, options, CARDS, sample, formulaTo, applyFormulaTo, fillChoose, pickText,
  // hedef türü (blok şeridi için): { kind: 'col'|'cell'|'sheet'|'new', letter?, addr?, sheet? } ya da null
  targetOf(wb, line, step) { try { const P = parse(line); const st = P.steps[step || 0]; if (!st) return null; const A = st.append ? appendAsTarget(wb, wb.active, st) : null; const vs = st.values && st.valSheet != null ? wb.sheetIndex(st.valSheet) : -1; const ctx = { wb, si: vs >= 0 ? vs : wb.active, res: { messages: [] } }; const fake = Object.assign({}, A && A.st ? A.st : st); if (st.toRef && wb.sheetIndex(String(st.to).trim()) < 0) return { kind: 'cell', sheet: st.to, ref: st.toRef }; const t = resolveTarget(ctx, fake); if (!t) return null; return Object.assign({}, t, t.c != null ? { letter: X.colName(t.c) } : {}, t.r != null ? { addr: X.addr(t.r, t.c) } : {}); } catch (e) { return null; } },
  // yardımcılar (arayüz ve testler için)
  table, norm, fold, COLORS, KEYWORDS: KW, BUILTINS: Object.keys(BUILTINS), METHODS: Object.keys(METHODS), speak, setRandom, isDef: t => typeof t === 'string' && /^\s*def\s/i.test(cleanText(t))
};
})(typeof window !== 'undefined' ? window : globalThis);
