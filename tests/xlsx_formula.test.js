// Excello formül dili <-> Excel dosya biçimi dönüşüm testleri (Excel gerekmez). Kullanım: node tests/xlsx_formula.test.js
'use strict';
require('../js/formula.js');
const X = globalThis.XF;
let ok = 0, fail = 0;
const eq = (got, exp, msg) => { if (got === exp) ok++; else { fail++; console.log('  KALDI:', msg, '\n    beklenen:', JSON.stringify(exp), '\n    gelen   :', JSON.stringify(got)); } };
const st = s => { try { return X.toStore(s); } catch (e) { return 'HATA: ' + e.message; } };

// [kullanıcı girişi, saklanan (EN), dosyaya yazılan, dizi formülü mü]
const CASES = [
  ['TOPLA(1;2)', 'SUM(1,2)', 'SUM(1,2)', false],
  ['topla(A1:A3)', 'SUM(A1:A3)', 'SUM(A1:A3)', false],
  ['eğer(A1>1;"Yüksek";"Normal")', 'IF(A1>1,"Yüksek","Normal")', 'IF(A1>1,"Yüksek","Normal")', false],
  ['EĞER(D1>100; "Yüksek"; "Normal")', 'IF(D1>100,"Yüksek","Normal")', 'IF(D1>100,"Yüksek","Normal")', false],
  ['eğersay(A1:A3;">1")', 'COUNTIF(A1:A3,">1")', 'COUNTIF(A1:A3,">1")', false],
  ['indis(A1:B2;1;1)', 'INDEX(A1:B2,1,1)', 'INDEX(A1:B2,1,1)', false],
  ['INDIS(A1:B2;1;1)', 'INDEX(A1:B2,1,1)', 'INDEX(A1:B2,1,1)', false],
  ['Indis(A1:B2,1,1)', 'INDEX(A1:B2,1,1)', 'INDEX(A1:B2,1,1)', false],
  ['MİN(1;2)', 'MIN(1,2)', 'MIN(1,2)', false],
  ['min(1,2)', 'MIN(1,2)', 'MIN(1,2)', false],
  ['mİn(1;2)', 'MIN(1,2)', 'MIN(1,2)', false],
  ['birleştir("a";"b")', 'CONCATENATE("a","b")', 'CONCATENATE("a","b")', false],
  ['kırp(" a ")', 'TRIM(" a ")', 'TRIM(" a ")', false],
  ['ÇEVİR(1;"m";"ft")', 'CONVERT(1,"m","ft")', 'CONVERT(1,"m","ft")', false],
  ['çevir(1,"m","ft")', 'CONVERT(1,"m","ft")', 'CONVERT(1,"m","ft")', false],
  ['TOPLAMA(9;6;A1:A3)', 'AGGREGATE(9,6,A1:A3)', '_xlfn.AGGREGATE(9,6,A1:A3)', true],
  ['DÜŞEYARA(A1; Sayfa2!A:C; 3; YANLIŞ)', 'VLOOKUP(A1,Sayfa2!A:C,3,FALSE)', 'VLOOKUP(A1,Sayfa2!A:C,3,FALSE)', false],
  ['VLOOKUP(A1, Sayfa2!A:C, 3, FALSE)', 'VLOOKUP(A1,Sayfa2!A:C,3,FALSE)', 'VLOOKUP(A1,Sayfa2!A:C,3,FALSE)', false],
  ['TOPLA({1;2;3})', 'SUM({1,2,3})', 'SUM({1,2,3})', false],
  ['TOPLA({1\\2\\3})', 'SUM({1;2;3})', 'SUM({1;2;3})', false],
  ['SUM({1,2;3,4})', 'SUM({1,2;3,4})', 'SUM({1,2;3,4})', false],
  ['TOPLA({1,5;2,5};1)', 'SUM({1.5,2.5},1)', 'SUM({1.5,2.5},1)', false],
  ['TOPLA({1.5;-2})', 'SUM({1.5,-2})', 'SUM({1.5,-2})', false],
  ['{1;2;3}', '{1;2;3}', '{1;2;3}', true],
  ['İNDİS({"a";"b"};2)', 'INDEX({"a","b"},2)', 'INDEX({"a","b"},2)', true],
  ['EĞER(A1=#YOK;#DEĞER!;#BAŞV!)', 'IF(A1=#N/A,#VALUE!,#REF!)', 'IF(A1=#N/A,#VALUE!,#REF!)', false],
  ['#SAYI/0!+#AD?+#SAYI!+#BOŞ!', '#DIV/0!+#NAME?+#NUM!+#NULL!', '#DIV/0!+#NAME?+#NUM!+#NULL!', false],
  ['EĞER(DOĞRU;yanlış;doğru)', 'IF(TRUE,FALSE,TRUE)', 'IF(TRUE,FALSE,TRUE)', false],
  ['1,5+2', '1.5+2', '1.5+2', false],
  ['YUVARLA(1,5*2;1)', 'ROUND(1.5*2,1)', 'ROUND(1.5*2,1)', false],
  ['YUVARLA(1.5*2;1)', 'ROUND(1.5*2,1)', 'ROUND(1.5*2,1)', false],
  ['A1*10%', 'A1*10%', 'A1*10%', false],
  ['-A1^2&"x"', '-A1^2&"x"', '-A1^2&"x"', false],
  ['"a;b,c""d"&B1', '"a;b,c""d"&B1', '"a;b,c""d"&B1', false],
  ["'Mart Satış'!A1+'2026'!A1+Satış!$A$1", "'Mart Satış'!A1+'2026'!A1+Satış!$A$1", "'Mart Satış'!A1+'2026'!A1+'Satış'!$A$1", false],
  ['TOPLA(Sayfa2!C:C;Sayfa2!2:2)', 'SUM(Sayfa2!C:C,Sayfa2!2:2)', 'SUM(Sayfa2!C:C,Sayfa2!2:2)', false],
  ['ÇAPRAZARA(1;A1:A3;B1:B3)', 'XLOOKUP(1,A1:A3,B1:B3)', '_xlfn.XLOOKUP(1,A1:A3,B1:B3)', false],
  ['FİLTRE(A1:A3;A1:A3>1)', 'FILTER(A1:A3,A1:A3>1)', '_xlfn._xlws.FILTER(A1:A3,A1:A3>1)', true],
  ['SIRALA(A1:A3)', 'SORT(A1:A3)', '_xlfn._xlws.SORT(A1:A3)', true],
  ['BENZERSİZ(A1:A3)', 'UNIQUE(A1:A3)', '_xlfn.UNIQUE(A1:A3)', true],
  ['LET(x;1;x+1)', 'LET(x,1,x+1)', '_xlfn.LET(_xlpm.x,1,_xlpm.x+1)', true],
  ['STDSAPMA.S(A1:A3)', 'STDEV.S(A1:A3)', '_xlfn.STDEV.S(A1:A3)', false],
  ['ÇOKEĞER(A1>1;1;DOĞRU;2)', 'IFS(A1>1,1,TRUE,2)', '_xlfn.IFS(A1>1,1,TRUE,2)', true],
  ['METİNBİRLEŞTİR(",";DOĞRU;A1:A3)', 'TEXTJOIN(",",TRUE,A1:A3)', '_xlfn.TEXTJOIN(",",TRUE,A1:A3)', false],
  ['ONDALIKTANİKİLİYE(5)', 'DEC2BIN(5)', 'DEC2BIN(5)', false],
  ['RASTGELEDİZİ(2)', 'RANDARRAY(2)', '_xlfn.RANDARRAY(2)', true],
  ['TOPLA(A1:A3*B1:B3)', 'SUM(A1:A3*B1:B3)', 'SUM(A1:A3*B1:B3)', true],
  ['TOPLA.ÇARPIM(A1:A3;B1:B3)', 'SUMPRODUCT(A1:A3,B1:B3)', 'SUMPRODUCT(A1:A3,B1:B3)', false],
  ['YUVARLA(A1:A3;0)', 'ROUND(A1:A3,0)', 'ROUND(A1:A3,0)', true],
  ['TOPLA(A1:A2)+SUM(A3:A4)+toplA(A5)', 'SUM(A1:A2)+SUM(A3:A4)+SUM(A5)', 'SUM(A1:A2)+SUM(A3:A4)+SUM(A5)', false],
  ['TANIMSIZFONK(1)', 'TANIMSIZFONK(1)', 'TANIMSIZFONK(1)', true],
  ['ÇOKEĞER(A1>1;1;DOĞRU;2)+0', 'IFS(A1>1,1,TRUE,2)+0', '_xlfn.IFS(A1>1,1,TRUE,2)+0', true],
  ['EĞER(A1>1;1;2)', 'IF(A1>1,1,2)', 'IF(A1>1,1,2)', false],
  ['EĞER(A1>1;A1:A2;0)', 'IF(A1>1,A1:A2,0)', 'IF(A1>1,A1:A2,0)', true],
  ['EĞERSAY(A1:A5;A1:A2)', 'COUNTIF(A1:A5,A1:A2)', 'COUNTIF(A1:A5,A1:A2)', true],
  ['İNDİS(A1:A5;0)', 'INDEX(A1:A5,0)', 'INDEX(A1:A5,0)', true],
  ['DOLAYLI("A1")', 'INDIRECT("A1")', 'INDIRECT("A1")', true],
  ['SATIR(A1:A3)', 'ROW(A1:A3)', 'ROW(A1:A3)', true],
  ['Toplam*2', 'Toplam*2', 'Toplam*2', true],
  ['$A$1+A$2+$A3', '$A$1+A$2+$A3', '$A$1+A$2+$A3', false],
];
for (const [inp, store, file, arr] of CASES) {
  const s = st(inp);
  eq(s, store, 'toStore ' + inp);
  const x = X.excelFormula(s);
  eq(x.f, file, 'dosya ' + inp);
  eq(x.arr, arr, 'dizi işareti ' + inp);
  eq(X.fromFile(file), store, 'dosyadan geri ' + file);
  const d = X.toDisplay(s);
  eq(st(d), store, 'görüntü->giriş gidiş-dönüş ' + inp + ' (görüntü: ' + d + ')');
}
// Türkçe görüntü
eq(X.toDisplay('SUM({1,2;3,4})'), 'TOPLA({1;2\\3;4})', 'TR dizi görüntüsü');
eq(X.toDisplay('VLOOKUP(A1,Sayfa2!A:C,3,FALSE)'), 'DÜŞEYARA(A1;Sayfa2!A:C;3;YANLIŞ)', 'TR görüntü');
eq(X.toDisplay('CONVERT(1,"m","cm")'), 'ÇEVİR(1;"m";"cm")', 'katalog dışı ad TR görüntü');
eq(X.toDisplay('INT(1.5)'), 'TAMSAYI(1.5)', 'tek bağımsız değişkenli fonksiyonda ondalık belirsizliği');
eq(X.toDisplay('ROUND(1.5,1)'), 'YUVARLA(1,5;1)', 'TR ondalık');
// Dosyadan okuma önekleri
eq(X.fromFile('_xlfn._xlws.SORT(A1:A3,1,-1)'), 'SORT(A1:A3,1,-1)', '_xlws temizliği');
eq(X.fromFile('=_xlfn.LET(_xlpm.x,1,_xlpm.x+1)'), 'LET(x,1,x+1)', '_xlpm temizliği');
eq(X.fromFile('_xlfn.STDEV.S(A1:A3)'), 'STDEV.S(A1:A3)', '_xlfn temizliği');
// Dizi sabiti hesap
const ev = f => { const m = { value: () => null, sheetIndex: () => 0, dims: () => ({ rows: 0, cols: 0 }) }; return X.evaluate(X.parse(f), { model: m, si: 0, r: 0, c: 0 }); };
eq(ev('SUM({1,2;3,4})'), 10, 'dizi sabiti toplamı');
eq(ev('INDEX({10,20,30},2)'), 20, 'yatay dizi İNDİS');
eq(ev('INDEX({10;20;30},3)'), 30, 'dikey dizi İNDİS');
eq(ev('SUM({1.5,-2})'), -0.5, 'eksi ve ondalık dizi öğeleri');
// Toplayıcılar başvurudaki metni/mantıksalı yok sayar, doğrudan yazılanı çevirir (Excel'le doğrulandı: tests/xlsx_toplayici.py)
{
  const C = { 0: 'abc', 1: '5', 2: true, 4: X.E('#N/A'), 5: 3, 6: '', 7: 4 };   // A1..A8 (A4 boş)
  const m = { value: (si, r, c) => c === 0 && r in C ? C[r] : null, sheetIndex: () => 0, dims: () => ({ rows: 8, cols: 1 }) };
  const evm = f => { const v = X.evaluate(X.parse(f), { model: m, si: 0, r: 20, c: 5 }); return X.isErr(v) ? v.code : v; };
  const AG = [
    ['SUM(A1)', 0], ['SUM(A2)', 0], ['SUM(A3)', 0], ['SUM(A2,A6)', 3], ['SUM(A1:A4,A6)', 3], ['SUM("abc")', '#VALUE!'], ['SUM("5")', 5], ['SUM(TRUE)', 1],
    ['SUM(A5)', '#N/A'], ['SUM(A6,A5)', '#N/A'], ['SUM((A6))', 3], ['SUM({1,"a",TRUE})', 1], ['AVERAGE(A1,A6)', 3], ['AVERAGE(A1)', '#DIV/0!'],
    ['MIN(A2,A6)', 3], ['MAX(A3,A6)', 3], ['PRODUCT(A1,A6)', 3], ['COUNT(A2,A3,A6)', 1], ['COUNT("5",TRUE)', 2], ['COUNTA(A7)', 1], ['COUNTA(A4)', 0],
    ['MEDIAN(A1,A6,A8)', 3.5], ['STDEV(A2,A6,A8)', Math.SQRT1_2], ['GCD(A2)', 5], ['GCD(A6,A1)', '#VALUE!'], ['GCD(A6,A4)', 3], ['GCD(TRUE)', '#VALUE!'],
    ['LCM(A6,A2)', 15], ['MODE(A4)', '#VALUE!'], ['MODE("abc")', '#N/A'], ['AVERAGEA(A1,A3,A6)', 4 / 3], ['AVERAGEA({1,"a",TRUE})', 0.5], ['MINA({1,"a",TRUE})', 1],
    ['HARMEAN(A1)', '#N/A'], ['DEVSQ(A1)', '#NUM!'], ['SUMPRODUCT(A4)', '#VALUE!'], ['COUNTBLANK(A5)', 0], ['SUMSQ(A2,A6)', 9],
  ];
  for (const [f, exp] of AG) { const g = evm(f); if (typeof exp === 'number' && typeof g === 'number') eq(Math.abs(g - exp) < 1e-12, true, f + ' = ' + exp + ' (gelen ' + g + ')'); else eq(g, exp, f); }
}
// Excel'in yalnız başvuru kabul ettiği yerler: formül yazılamaz (yazılırsa dosya açılmaz), değer yazılır
eq(X.excelFormula(st('ALTTOPLAM(9;5)')).f, null, 'ALTTOPLAM(9;5) değer olarak yazılmalı');
eq(X.excelFormula(st('ETOPLA({1;2};">1")')).f, null, 'ETOPLA dizi sabiti alanı');
eq(X.excelFormula(st('EĞERSAY(KAYDIR(A1;0;0;3);">1")')).f, 'COUNTIF(OFFSET(A1,0,0,3),">1")', 'KAYDIR başvuru döndürür');
eq(X.excelFormula(st('ALTTOPLAM(9;A1:A3)')).f, 'SUBTOTAL(9,A1:A3)', 'ALTTOPLAM başvuru ile');
// Katalog adları gerçek Excel adlarıyla aynı (sözlük tests/xlsx_fn_sozluk.py ile Excel'den üretildi)
let diff = 0; for (const en in X.FN) if (X.XL_EN2TR[en] && X.FN[en].tr.toLocaleUpperCase('tr-TR') !== X.XL_EN2TR[en].toLocaleUpperCase('tr-TR')) { diff++; console.log('  katalog/Excel farkı:', en, X.FN[en].tr, X.XL_EN2TR[en]); }
eq(diff, 0, 'katalog TR adları = Excel TR adları');
let missing = Object.keys(X.FN).filter(en => !X.XL_EN2TR[en]); eq(missing.join(','), '', 'Excel\'de olmayan katalog fonksiyonu');

console.log('\nxlsx_formula.test.js: ' + ok + ' geçti, ' + fail + ' kaldı');
process.exit(fail ? 1 : 0);
