// Düzeltme motoru (js/duzelt.js · G.XFIX) birim testleri — çalıştırma: node tests/duzelt.test.js
// Her hata türü için durum + "çalışmayan öneri gösterilmez" (her öneri kopyada yeniden çalıştırılır) + düzeltilemeyen + niyet (şüpheli sonuç)
// + yanlış alarm (sözlük ve KULLANIM.txt'teki, örnek tabloda çalışan bütün örnekler uyarı üretmemeli) + hız (10 000 satır).
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./yukle')(['formula.js', 'model.js', 'cmd.js', 'duzelt.js']);
const { XF, XM, XCMD } = L, XFIX = L.ctx.XFIX;

const tests = []; const test = (name, fn) => tests.push({ name, fn });
const J = x => JSON.stringify(x);
function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
function eq(a, b, msg) { if (J(a) !== J(b)) throw new Error((msg ? msg + ': ' : '') + 'beklenen ' + J(b) + ', gelen ' + J(a)); }

const clone = w => { const c = XM.Workbook.fromJSON(w.toJSON()); c.active = w.active; c.code = w.code || ''; return XFIX.isolate(c); };
const WB = () => XCMD.sample();
const CELL = { r: 1, c: 10 };   // K2 (tablonun sağı, 2. satır)
async function chk(t, o) { const wb = (o && o.wb) || WB(); return { wb, rep: await XFIX.check(t, Object.assign({ wb, si: 0 }, t.trim()[0] === '=' ? { cell: CELL } : {}, o || {})) }; }
// önerinin kendisi gerçekten çalışıyor mu (uydurma yok)
async function works(wb, kind, fixed, o) {
  if (kind === 'formula') { const m = /^(=[\s\S]*?)(\s+to\s+[\s\S]*)?$/i.exec(fixed); if (m[2]) { const p = XCMD.formulaTo(fixed, wb, 0); return !!(p && p.ok); } const c = (o && o.cell) || CELL; const v = XF.evaluate(XF.parse(XF.toStore(m[1].slice(1))), { model: wb, si: 0, r: c.r, c: c.c }); return !XF.isErr(XF.isRng(v) ? v.get(0, 0) : v); }
  if (kind === 'def') { const c = clone(wb); c.code = fixed; const n = (/^def\s+([\p{L}_][\p{L}\p{N}_]*)/mu.exec(fixed) || [])[1]; const r = await XCMD.runDef(c, n, { si: 0, overwrite: true, confirm: async () => true }); return !!r.ok; }
  const r = await XCMD.run(clone(wb), fixed, { si: 0, overwrite: true, choose: async () => null, pick: async () => null, confirm: async () => true });
  return !!(r.ok || r.cancelled || r.needConfirm);
}
// beklenen düzeltme ilk öneri mi + bütün öneriler çalışıyor mu
function fixes(t, want, o) {
  test(`${o && o.title ? o.title + ': ' : ''}${JSON.stringify(t).slice(0, 60)} → ${JSON.stringify(want).slice(0, 60)}`, async () => {
    const { wb, rep } = await chk(t, o);
    ok(rep, 'rapor yok'); eq(rep.level, (o && o.level) || 'error', 'düzey');
    ok(rep.cands.length, 'öneri yok: ' + rep.msg);
    eq(rep.cands[0].fixed, want, 'ilk öneri');
    for (const c of rep.cands) ok(await works(wb, rep.kind, c.fixed, o), 'çalışmayan öneri gösterildi: ' + c.fixed);
    ok(rep.cands[0].why && rep.cands[0].why.length < 220, 'neden tek cümle olmalı');
    if (o && o.span) eq(t.slice(rep.span[0], rep.span[1]), o.span, 'altı çizilen');
  });
}

// ---------------- 1) komut: yazım / ad hataları ----------------
fixes('colr red if Fiyat > 100', 'color red if Fiyat > 100', { title: 'komut sözcüğü', span: 'colr' });
fixes('srot Fiyat', 'sort Fiyat', { title: 'yer değiştirmiş harf', span: 'srot' });
fixes('listt Ürün', 'list Ürün', { title: 'fazla harf' });
fixes('srala Fiyat', 'sirala Fiyat', { title: 'Türkçe sözcük (sırala)' });
fixes('lokup A2 in Sayfa2', 'lookup A2 in Sayfa2 get all', { title: 'zincir: sözcük + eksik get', span: 'lokup' });
fixes('list Fiat', 'list Fiyat', { title: 'olmayan sütun', span: 'Fiat' });
fixes('list Kategori', 'list Sayfa2!Kategori', { title: 'başka sayfadaki başlık' });
fixes('list Ürün from Sayfa3', 'list Ürün from Sayfa1', { title: 'olmayan sayfa' });
fixes('new Tutr() all', 'new Tutar() all', { title: 'olmayan def' });
fixes('color redd if Fiyat > 100', 'color red if Fiyat > 100', { title: 'olmayan renk' });
fixes('add pi graph to K1 x Ürün y Tutar', 'add pie graph to K1 x Ürün y Tutar', { title: 'olmayan grafik türü' });
fixes('lsit Fiat if Fiyat > 100', 'list Fiyat if Fiyat > 100', { title: 'aynı satırda iki hata' });
fixes('list Ürün if Fiat > 100 and Durum == Aktif', 'list Ürün if Fiyat > 100 and Durum == "Aktif"', { title: 'iki hata (sütun + tırnaksız metin)' });
// ---------------- 2) komut: yapı ----------------
fixes('list "Ürün', 'list "Ürün"', { title: 'kapanmamış tırnak' });
fixes('list Ürün if (Fiyat > 100', 'list Ürün if (Fiyat > 100)', { title: 'eksik parantez' });
fixes('list Ürün to', 'list Ürün to J', { title: 'eksik hedef (ilk boş sütun)' });
fixes('lookup A2 in', 'lookup A2 in Sayfa2 get all', { title: 'eksik sayfa' });
fixes('list Ürün if Durum == Aktif', 'list Ürün if Durum == "Aktif"', { title: 'tırnaksız metin değer', span: 'Aktif' });
fixes('list Ürün if Fiyat => 100', 'list Ürün if Fiyat >= 100', { title: '=> karşılaştırma' });
fixes('list Ürün if Fiyat =< 100', 'list Ürün if Fiyat <= 100', { title: '=< karşılaştırma' });
fixes('list list Ürün', 'list Ürün', { title: 'fazladan sözcük' });
test('çok adımlı: yalnız hatalı adım değişir', async () => {
  const { rep } = await chk('list Ürün if Fiyat > 100 -> srot Fiyat');
  eq(rep.cands[0].fixed, 'list Ürün if Fiyat > 100 -> sort Fiyat');
});
test('çok satırlı çubuk (Shift+Enter ile yazılmış)', async () => {
  const { rep } = await chk('list Ürün\nif Fiat > 100');
  eq(rep.cands[0].fixed, 'list Ürün\nif Fiyat > 100');
});
// ---------------- 3) düzeltilemeyen: uydurma yok, açıkça söylenir ----------------
test('düzeltilemeyen sözcük: öneri yok, sözcük işaretli + en yakın girdi', async () => {
  const { rep } = await chk('list Qwzx');
  ok(rep && rep.level === 'error', 'hata raporu'); eq(rep.cands.length, 0, 'öneri olmamalı'); eq(rep.word, 'Qwzx'); ok(rep.entry, 'sözlük girdisi');
});
test('komut olmayan metin / doğru komut: rapor yok', async () => {
  for (const t of ['Ali Veli', 'qwe rty uio', 'list Ürün if Fiyat > 100', 'list Urun', 'copy A to K name Kopyaa', '1.250', 'Merhaba dünya']) { const { rep } = await chk(t); eq(rep, null, t); }
});
test('Türkçe harf / büyük-küçük farkı hata sayılmaz', async () => {
  for (const t of ['LIST Ürün', 'list ÜRÜN', 'list urun if fiyat > 100', 'renk kırmızı if Fiyat > 100']) { const { rep } = await chk(t); eq(rep, null, t); }
});

// ---------------- 4) formül ----------------
fixes('=TOPL(D2:D15)', '=TOPLA(D2:D15)', { title: 'yanlış fonksiyon adı', span: 'TOPL' });
fixes('=SUMM(D2:D15)', '=SUM(D2:D15)', { title: 'İngilizce ad' });
fixes('=TOPLA(D2:D15', '=TOPLA(D2:D15)', { title: 'eksik parantez' });
fixes('=TOPLA(D2:)', '=TOPLA(D2:D15)', { title: 'yarım aralık' });
fixes('=EĞERSAY(I2:I15;Aktif)', '=EĞERSAY(I2:I15;"Aktif")', { title: 'tırnaksız metin' });
fixes('=EĞER(D2>10;"a;"b")', '=EĞER(D2>10;"a";"b")', { title: 'kapanmamış metin' });
fixes('=EĞER(D2>10,"a";"b")', '=EĞER(D2>10;"a";"b")', { title: ', ↔ ; ayraç' });
fixes('=Fiyat*Adet', '=E2*D2', { title: 'başlık adı yerine hücre' });
fixes('=TOPLA(Fiyat)', '=TOPLA(E2:E15)', { title: 'başlık adı yerine aralık' });
fixes('=DÜŞEYARA(A2;Sayfa2!A2:C9;5)', '=DÜŞEYARA(A2;Sayfa2!A2:C9;3)', { title: 'DÜŞEYARA sütun no' });
fixes('=D2==120', '=D2=120', { title: '== yerine =' });
fixes('=D2!=120', '=D2<>120', { title: '!= yerine <>' });
fixes('=D2*', '=D2', { title: 'yarım işlem' });

// ---------------- 5) def kodu ----------------
const D = (t, want, title, span) => fixes(t, want, { mode: 'def', caret: 0, title: 'def · ' + title, span });
D('def Yeni(Adet):\n    if Adet > 10\n        return 1\n    return 0', 'def Yeni(Adet):\n    if Adet > 10:\n        return 1\n    return 0', 'if sonunda :');
D('def Yeni(Adet):\n    if Adet > 10:\n        return 1\n    else\n        return 0', 'def Yeni(Adet):\n    if Adet > 10:\n        return 1\n    else:\n        return 0', 'else sonunda :');
D('def Yeni(Adet):\n    if Adet > 10:\n        return 1\n    else if Adet > 5:\n        return 2\n    return 0', 'def Yeni(Adet):\n    if Adet > 10:\n        return 1\n    elif Adet > 5:\n        return 2\n    return 0', 'else if → elif');
D('def Yeni(Ürün): return Ürün.uper()', 'def Yeni(Ürün): return Ürün.upper()', 'yöntem adı', 'uper');
D('def Yeni(Adet):\n    if Adet > 10:\n    return 1\n    return 0', 'def Yeni(Adet):\n    if Adet > 10:\n        return 1\n    return 0', 'girinti');
D('def Yeni(Adet): Adet * 2', 'def Yeni(Adet): return Adet * 2', 'eksik return');
D('def Yeni(Adet): return Adett * 2', 'def Yeni(Adet): return Adet * 2', 'yanlış sütun', 'Adett');
D('def Yeni(Durum): return Durum == Aktif', 'def Yeni(Durum): return Durum == "Aktif"', 'tırnaksız metin');
D('def Yeni(x): retun x', 'def Yeni(x): return x', 'yanlış Python sözcüğü');
test('def: doğru kod rapor vermez', async () => { const { rep } = await chk('def Yeni(Adet, Fiyat): return Adet * Fiyat', { mode: 'def', caret: 0 }); eq(rep, null); });

// ---------------- 6) niyet: çalışıyor ama sonuç şüpheli ----------------
const W = (t, want, title, o) => fixes(t, want, Object.assign({ level: 'warn', title: 'niyet · ' + title }, o || {}));
W('=TOPLA(D2:D14)', '=TOPLA(D2:D15)', 'aralık son satırı kaçırıyor');
W('=SAYDOLU(D1:D15)'.replace('SAYDOLU', 'BAĞ_DEĞ_DOLU_SAY'), '=BAĞ_DEĞ_DOLU_SAY(D2:D15)', 'aralık başlığı içeriyor');
W('=TOPLA(D2:D16)', '=TOPLA(D2:D15)', 'formül kendi hücresini içeriyor (döngü)', { cell: { r: 15, c: 3 } });
W('=DÜŞEYARA("Kulaklık";Sayfa2!A2:C9;3)', '=DÜŞEYARA("Kulaklık";Sayfa2!A2:C9;3;0)', 'DÜŞEYARA tam eşleşme eksik');
W('=EĞER(E5>"300";1;0)', '=EĞER(E5>300;1;0)', 'sayı tırnak içinde', { cell: { r: 4, c: 10 } });
test('niyet · $ eksik: sütuna doldurunca kayan tek hücre', async () => {
  const wb = WB(); wb.patchCell(0, 0, 11, { v: 0.2, f: null }); wb.recalc();
  const { rep } = await chk('=E2*L1 to J', { wb });
  ok(rep && rep.level === 'warn', 'uyarı'); eq(rep.cands[0].fixed, '=E2*$L$1 to J'); ok(await works(wb, 'formula', rep.cands[0].fixed), 'öneri çalışmalı');
});
W('list Ürün if Durum == "Aktf"', 'list Ürün if Durum == "Aktif"', 'koşul hiçbir satırı tutmuyor (yazım)');
W('list Ürün, Adet top 3 Ürün', 'list Ürün, Adet top 3 Tutar', 'top sıralama sütunu sayı değil');
test('niyet · koşul sınırın dışında: öneri uydurulmaz, açıkça söylenir', async () => {
  const { rep } = await chk('list Ürün if Fiyat > 10000');
  ok(rep && rep.level === 'warn', 'uyarı'); eq(rep.cands.length, 0); ok(/en büyük/.test(rep.msg), rep.msg);
});
test('niyet · metin sütununda TOPLA → 0 uyarısı', async () => { const { rep } = await chk('=TOPLA(A2:A15)'); ok(rep && rep.level === 'warn' && /metin/.test(rep.msg), rep && rep.msg); });
test('niyet · koşul bütün satırları siliyor', async () => { const { rep } = await chk('del if Fiyat > 0'); ok(rep && rep.level === 'warn' && /bütün satırları/.test(rep.msg), rep && rep.msg); });
fixes('def Yeni(Durum):\n    if "Durum" == "Aktif":\n        return 1\n    return 0', 'def Yeni(Durum):\n    if Durum == "Aktif":\n        return 1\n    return 0', { mode: 'def', caret: 0, level: 'warn', title: 'niyet · def sütun adı tırnak içinde (hep aynı sonuç)' });
test('niyet · doğru formül / komutta uyarı yok', async () => {
  for (const t of ['=TOPLA(D2:D15)', '=DÜŞEYARA(A2;Sayfa2!A2:C9;3;0)', '=EĞER(E5>300;1;0)', 'list Ürün if Durum == "Aktif"', 'list Ürün, Tutar top 3 Tutar', 'avg Fiyat if Ürün == K1 to L1']) { const { rep } = await chk(t); eq(rep, null, t); }
});

// ---------------- 7) yanlış alarm: sözlük + KULLANIM.txt örnekleri ----------------
test('yanlış alarm yok: örnek tabloda çalışan bütün sözlük / KULLANIM örnekleri', async () => {
  const wb = WB(); const ex = new Set();
  for (const c of XCMD.CARDS) for (const s of [c.template, c.example, c.ex2]) if (s && !/^\s*def\s/i.test(s)) String(s).split(/\s+·\s+/).forEach(x => ex.add(x.replace(/\s+\([^)]*\)\s*$/, '').trim()));
  for (const ln of fs.readFileSync(path.join(__dirname, '..', 'KULLANIM.txt'), 'utf8').split(/\r?\n/)) for (const seg of ln.trim().split(/\s{2,}|\s+·\s+/)) { const t = seg.replace(/\s+\([^)]*\)\s*$/, '').trim(); if ((t[0] === '=' && t.length > 2) || XFIX.cmdLike(t, wb) === 2) ex.add(t); }
  let n = 0; const bad = [];
  for (const t of ex) {
    if (!t) continue;
    let good;
    if (t[0] === '=') { try { good = await works(wb, 'formula', t); } catch (e) { good = false; } }
    else good = await works(wb, 'command', t);
    if (!good) continue;                 // bu tabloda çalışmayan örnek (başka sayfa / hücre ister): denetlenmez
    n++;
    const rep = await XFIX.check(t, Object.assign({ wb, si: 0 }, t[0] === '=' ? { cell: CELL } : {}));
    if (rep) bad.push(`${t} → ${rep.level}: ${rep.msg}`);
  }
  ok(n > 60, 'denetlenen örnek az: ' + n);
  eq(bad, [], `${n} doğru örnekte yanlış alarm`);
});

// ---------------- 8) hız (10 000 satır) + hızlı yol ----------------
function bigBook() {
  const wb = new XM.Workbook(); wb.sheets = []; const sh = new XM.Sheet('Sayfa1'); wb.sheets.push(sh);
  ['Ürün', 'Adet', 'Fiyat', 'Durum'].forEach((h, c) => sh.cells.set(XM.key(0, c), { v: h, f: null, s: null }));
  for (let r = 1; r <= 10000; r++) { sh.cells.set(XM.key(r, 0), { v: 'Ürün' + (r % 50), f: null, s: null }); sh.cells.set(XM.key(r, 1), { v: r % 97, f: null, s: null }); sh.cells.set(XM.key(r, 2), { v: (r * 7) % 1000, f: null, s: null }); sh.cells.set(XM.key(r, 3), { v: r % 3 ? 'Aktif' : 'Bitti', f: null, s: null }); }
  wb.recalc(); return wb;
}
test('hız: 10 000 satırda hızlı yol < 150 ms, tam denetim < 2 sn; öneriler doğru', async () => {
  const wb = bigBook();
  let t0 = Date.now(); const q = XFIX.quickFix('colr red if Fiyat > 100', wb); const tq = Date.now() - t0;
  eq(q, 'color red if Fiyat > 100'); ok(tq < 150, 'hızlı yol ' + tq + ' ms');
  t0 = Date.now(); const r = await XFIX.check('list Fiat if Durum == Aktif', { wb, si: 0 }); const tc = Date.now() - t0;
  eq(r.cands[0].fixed, 'list Fiyat if Durum == "Aktif"'); ok(tc < 2000, 'tam denetim ' + tc + ' ms');
  t0 = Date.now(); await XFIX.check('list Fiat if Durum == Aktif', { wb, si: 0 }); ok(Date.now() - t0 < 20, 'önbellek');
  console.log(`      (10 000 satır: hızlı yol ${tq} ms, tam denetim ${tc} ms)`);
});
test('hızlı yol (Enter kararı): düzeltilebilen komut tanınır, düz metin tanınmaz', async () => {
  const wb = WB();
  eq(XFIX.quickFix('list Fiat', wb), 'list Fiyat'); eq(XFIX.quickFix('Ali Veli', wb), null); eq(XFIX.quickFix('Merhaba dünya nasılsın', wb), null);
});
test('fark: sözcük düzeyinde değişen parçalar', () => {
  const d = XFIX.diff('lokup A2 in Sayfa2', 'lookup A2 in Sayfa2 get all');
  eq(d.a, [[0, 5]]); eq(d.b, [[0, 6], [20, 27]]);
});

// ---------------- 9) niyet sınıfları: her sınıf için "yakalar" + "yanlış alarm vermez" ----------------
const quiet = (title, list, o) => test('niyet · ' + title + ': yanlış alarm yok', async () => { for (const t of list) { const { rep } = await chk(t, o); eq(rep && rep.msg, null, t); } });
const TXT = () => { const wb = WB(); wb.patchCell(0, 3, 3, { v: '8', f: null }); wb.patchCell(0, 4, 3, { v: '200', f: null }); wb.recalc(); return wb; };   // Adet'te metin olarak saklanmış iki sayı
// 1) komutta and / or önceliği
W('list Ürün if Durum == "Aktif" or Durum == "Ödendi" and Adet > 10', 'list Ürün if (Durum == "Aktif" or Durum == "Ödendi") and Adet > 10', 'and / or önceliği');
quiet('and / or', ['list Ürün if (Durum == "Aktif" or Durum == "Ödendi") and Adet > 10', 'list Ürün if Durum == "Aktif" or Durum == "Ödendi" or Durum == "Bitti"', 'list Ürün if Durum == "Aktif" and Adet > 10']);
// 2) EĞER + TOPLA → ETOPLA · TOPLA(EĞER(…;1)) → EĞERSAY
W('=EĞER(I2:I15="Aktif";TOPLA(F2:F15))', '=ETOPLA(I2:I15;"Aktif";F2:F15)', 'EĞER(aralık; TOPLA) → ETOPLA');
W('=TOPLA(EĞER(I2:I15="Aktif";1;0))', '=EĞERSAY(I2:I15;"Aktif")', 'TOPLA(EĞER(…;1)) → EĞERSAY (aynı sonuç, kısa yazım)');
quiet('ETOPLA / EĞERSAY', ['=ETOPLA(I2:I15;"Aktif";F2:F15)', '=EĞER(I2="Aktif";TOPLA(F2:F15);0)', '=EĞERSAY(I2:I15;"Aktif")']);
// 3) iç içe 3+ EĞER → ÇOKEĞER (sırasız eşik: hiç çalışmayan dal)
W('=EĞER(D2>10;"C";EĞER(D2>50;"B";EĞER(D2>100;"A";"D")))', '=ÇOKEĞER(D2>100;"A";D2>50;"B";D2>10;"C";DOĞRU;"D")', 'iç içe EĞER sırasız → sıralı ÇOKEĞER');
W('=EĞER(D2>100;"A";EĞER(D2>50;"B";EĞER(D2>10;"C";"D")))', '=ÇOKEĞER(D2>100;"A";D2>50;"B";D2>10;"C";DOĞRU;"D")', 'iç içe 3 EĞER → ÇOKEĞER');
quiet('ÇOKEĞER', ['=EĞER(D2>100;"A";EĞER(D2>50;"B";"C"))', '=ÇOKEĞER(D2>100;"A";D2>50;"B";DOĞRU;"C")']);
// 4) TOPLA / SAY → ORTALAMA
W('=TOPLA(D2:D15)/13', '=ORTALAMA(D2:D15)', 'TOPLA/13 → ORTALAMA');
W('=TOPLA(E2:E15)/BAĞ_DEĞ_SAY(E2:E15)', '=ORTALAMA(E2:E15)', 'TOPLA/BAĞ_DEĞ_SAY → ORTALAMA');
quiet('ORTALAMA', ['=ORTALAMA(E2:E15)', '=TOPLA(D2:D15)/TOPLA(F2:F15)', '=D2/TOPLA(D2:D15)']);
// 5) ÇOKETOPLA / ÇOKEĞERSAY aralık boyu farklı
W('=ÇOKETOPLA(F2:F15;I2:I14;"Aktif")', '=ÇOKETOPLA(F2:F15;I2:I15;"Aktif")', 'ÇOKETOPLA aralık boyu farklı');
fixes('=ÇOKEĞERSAY(I2:I15;"Aktif";D2:D14;">10")', '=ÇOKEĞERSAY(I2:I15;"Aktif";D2:D15;">10")', { title: 'ÇOKEĞERSAY aralık boyu (#DEĞER!)' });
quiet('aralık boyu', ['=ÇOKETOPLA(F2:F15;I2:I15;"Aktif")', '=ÇOKEĞERSAY(I2:I15;"Aktif";D2:D15;">10")']);
// 6) metin olarak saklanmış sayı
test('niyet · metin olarak saklanmış sayı: formül + komut', async () => {
  const wb = TXT();
  let { rep } = await chk('=TOPLA(D2:D15)', { wb }); ok(rep && rep.level === 'warn' && /metin olarak saklanmış/.test(rep.cands[0].why), rep && rep.msg); eq(rep.cands[0].fixed, '=TOPLA.ÇARPIM(--D2:D15)'); ok(await works(wb, 'formula', rep.cands[0].fixed), 'öneri çalışmalı');
  ({ rep } = await chk('sum Adet if Durum == "Aktif"', { wb })); ok(rep && rep.level === 'warn' && /metin olarak saklanmış/.test(rep.msg), rep && rep.msg);
  ({ rep } = await chk('=ORTALAMA(D2:D15)', { wb })); ok(rep && /metin olarak saklanmış/.test(rep.msg), rep && rep.msg);
});
quiet('metin sayı', ['=TOPLA(D2:D15)', 'sum Adet if Durum == "Aktif"', '=ORTALAMA(D2:D15)', 'list Ürün if Adet > 5']);
// 7) yüzde 20 ↔ 0,2
W('=F2*(1+20)', '=F2*(1+20%)', '(1+20) → (1+20%)');
W('=F2*20 to G', '=F2*20% to G', 'KDV sütununa *20 → *20%');
W('=F2*0,2%', '=F2*0,2', '0,2% → 0,2');
fixes('def İndirim(Tutar): return Tutar * 10', 'def İndirim(Tutar): return Tutar * 0.1', { mode: 'def', caret: 0, level: 'warn', title: 'niyet · def oran adı, *10 → *0.1' });
quiet('yüzde', ['=F2*20% to G', '=F2*(1+20%)', '=F2*2', '=F2*0,2', '=D2*12']);
quiet('yüzde (def)', ['def KDV(Tutar): return Tutar * 0.20', 'def Yeni(Adet): return Adet * 2'], { mode: 'def', caret: 0 });
// 8) lookup yanlış anahtar sütunu
W('lookup Müşteri in Sayfa2 get Kategori to K', 'lookup Ürün in Sayfa2 get Kategori to K', 'lookup anahtar sütunu yanlış');
fixes('=DÜŞEYARA(B2;Sayfa2!A2:C10;3;0)', '=DÜŞEYARA(A2;Sayfa2!A2:C10;3;0)', { title: 'DÜŞEYARA anahtar sütunu (#YOK)' });
quiet('lookup', ['lookup Ürün in Sayfa2 get Kategori to K', 'lookup A2 in Sayfa2 get all']);
// 9) sum X if: X metin sütunu
W('sum Ürün if Durum == "Aktif"', 'sum Tutar if Durum == "Aktif"', 'sum metin sütunu');
W('avg Tarih', 'avg Tutar', 'avg tarih sütunu');
quiet('sum sütunu', ['sum Tutar if Durum == "Aktif"', 'avg Fiyat', 'count Ürün if Durum == "Aktif"']);
// 10) rule başlığı boyuyor
W('rule I1:I15 != "Aktif" color red', 'rule I2:I15 != "Aktif" color red', 'rule başlığı boyuyor');
quiet('rule', ['rule I2:I15 != "Aktif" color red', 'rule Durum != "Aktif" color red', 'rule F2:F15 > 100 color red']);
// 11) hiç çalışmayan elif
fixes('def Yeni(Adet):\n    if Adet > 10:\n        return 1\n    elif Adet > 50:\n        return 2\n    return 0', 'def Yeni(Adet):\n    if Adet > 50:\n        return 2\n    elif Adet > 10:\n        return 1\n    return 0', { mode: 'def', caret: 0, level: 'warn', title: 'niyet · hiç çalışmayan elif' });
quiet('elif', ['def Yeni(Adet):\n    if Adet > 50:\n        return 2\n    elif Adet > 10:\n        return 1\n    return 0', 'def Yeni(Durum):\n    if Durum == "Aktif":\n        return 1\n    elif Durum == "Bitti":\n        return 2\n    return 0'], { mode: 'def', caret: 0 });
// 12) formülde and / or → VE / YADA
fixes('=EĞER(D5>10 and I5="Aktif";1;0)', '=EĞER(VE(D5>10;I5="Aktif");1;0)', { title: 'formülde and → VE' });
fixes('=EĞER(D5>10 ve I5="Aktif" veya D5>100;1;0)', '=EĞER(YADA(VE(D5>10;I5="Aktif");D5>100);1;0)', { title: 'formülde ve / veya → YADA(VE)' });
fixes('=IF(D5>10 and I5="Aktif",1,0)', '=IF(AND(D5>10,I5="Aktif"),1,0)', { title: 'formülde and → AND (İngilizce)' });
quiet('VE / YADA', ['=EĞER(VE(D5>10;I5="Aktif");1;0)', '=EĞER(I5="ve";1;0)']);
// hız bütçesi: 5000+ satırda niyet denetimi ilk 5000 satırla; "hiç tutmuyor" iddiası tam veride doğrulanır
test('hız: 10 000 satırda niyet denetimi (ilk 5000 satır) < 2 sn; 5000. satırdan sonraki değer yanlış alarm vermez', async () => {
  const wb = bigBook(); wb.patchCell(0, 8000, 3, { v: 'Nadir', f: null }); wb.recalc();
  let t0 = Date.now(); const r = await XFIX.check('sum Ürün if Durum == "Aktif"', { wb, si: 0 }); const t1 = Date.now() - t0;
  ok(r && r.level === 'warn' && r.cands.length, 'uyarı + öneri'); ok(t1 < 2000, 'niyet ' + t1 + ' ms');
  t0 = Date.now(); eq(await XFIX.check('list Ürün if Durum == "Nadir"', { wb, si: 0 }), null, 'Nadir (8001. satır)'); const t2 = Date.now() - t0; ok(t2 < 2000, 'doğrulama ' + t2 + ' ms');
  console.log(`      (10 000 satır niyet: ${t1} ms, tam veriyle doğrulama: ${t2} ms)`);
});

// ---------------- 10) cmd.js çalışma anı hataları konumlu + model.js derin kopya ----------------
test('cmd: çalışma anı hataları {s, e, word, fix}; lokup → lookup ilk sözcükte', async () => {
  const R = async t => (await XCMD.run(WB(), t, { si: 0, overwrite: true, confirm: async () => true })).errors || [];
  const pick = e => e && { s: e.s, e: e.e, word: e.word, fix: e.fix };
  eq(pick((await R('list Fiat'))[0]), { s: 5, e: 9, word: 'Fiat', fix: 'Fiyat' }, 'sütun');
  eq(pick((await R('list Ürün from Sayfa3'))[0]), { s: 15, e: 21, word: 'Sayfa3', fix: 'Sayfa1' }, 'sayfa');
  eq(pick((await R('new Tutr() all'))[0]), { s: 4, e: 8, word: 'Tutr', fix: 'Tutar' }, 'def');
  eq(pick((await R('color redd if Fiyat > 100'))[0]), { s: 6, e: 10, word: 'redd', fix: 'red' }, 'renk');
  eq(pick((await R('list Ürün -> sort Fiat'))[0]), { s: 18, e: 22, word: 'Fiat', fix: 'Fiyat' }, '2. adım');
  eq(pick((await R('lokup A2 in Sayfa2'))[0]), { s: 0, e: 5, word: 'lokup', fix: 'lookup' }, 'lokup');
});
test('model: fromJSON(toJSON()) kopyası sayfa dizilerini paylaşmaz (dataURL dizesi aynı kalır)', () => {
  const wb = WB(), s = wb.sheets[0];
  s.cf = [{ range: { r1: 1, r2: 3, c1: 0, c2: 0 }, type: 'gt', a: 1, style: { bg: '#fff' } }]; s.dv = [{ range: { r1: 1, r2: 2, c1: 1, c2: 1 }, type: 'list', items: ['a'] }];
  s.merges = [{ r1: 1, c1: 0, r2: 1, c2: 1 }]; s.charts = [{ type: 'pie', x: { c: 0 }, ys: [{ c: 5 }] }]; s.images = [{ data: 'data:image/png;base64,AAAA', w: 8, h: 6 }]; s.lives = [{ kind: 'list', src: 'list Ürün' }];
  s.filter = { r1: 0, c1: 0, c2: 8, conds: { 1: { vals: ['a'] } } }; s.colW[3] = 77; s.rowH[2] = 30;
  const c = XM.Workbook.fromJSON(wb.toJSON()), d = c.sheets[0];
  d.cf[0].style.bg = '#000'; d.cf.push({}); d.dv[0].items.push('b'); d.merges[0].c2 = 5; d.charts[0].ys.push({ c: 6 }); d.images[0].w = 99; d.lives.push({}); d.filter.conds[1].vals.push('b'); d.colW[3] = 1; d.rowH[2] = 1;
  eq([s.cf.length, s.cf[0].style.bg, s.dv[0].items.length, s.merges[0].c2, s.charts[0].ys.length, s.images[0].w, s.lives.length, s.filter.conds[1].vals.length, s.colW[3], s.rowH[2]], [1, '#fff', 1, 1, 1, 8, 1, 1, 77, 30]);
  eq(d.images[0].data, s.images[0].data, 'dataURL');
  const j = wb.toJSON(); j.sheets[0].cf.push({}); eq(s.cf.length, 1, 'toJSON çıktısı da ayrı');
});

(async () => {
  let pass = 0, fail = 0;
  for (const t of tests) {
    try { await t.fn(); pass++; console.log('  ✓ ' + t.name); }
    catch (e) { fail++; console.log('  ✗ ' + t.name + '\n      ' + (e && e.message || e)); }
  }
  console.log(`\n${pass} geçti, ${fail} kaldı`);
  process.exit(fail ? 1 : 0);
})();
