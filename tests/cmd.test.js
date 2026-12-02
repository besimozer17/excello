// Excello komut dili motoru birim testleri — çalıştırma: node tests/cmd.test.js
'use strict';
const { XF, XM, XCMD } = require('./yukle')();

// ---------- küçük test altyapısı ----------
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const J = x => JSON.stringify(x);
function eq(a, b, msg) { if (J(a) !== J(b)) throw new Error((msg ? msg + ': ' : '') + 'beklenen ' + J(b) + ', gelen ' + J(a)); }
function ok(c, msg) { if (!c) throw new Error(msg || 'koşul sağlanmadı'); }
function has(s, part, msg) { if (!String(s).includes(part)) throw new Error((msg ? msg + ': ' : '') + J(part) + ' bekleniyordu, gelen: ' + J(s)); }

// ---------- yardımcılar ----------
const D = s => ({ d: s });
function mk(sheets, code) {
  const wb = new XM.Workbook(); wb.sheets = [];
  for (const name of Object.keys(sheets)) {
    const sh = new XM.Sheet(name);
    sheets[name].forEach((row, r) => row.forEach((v, c) => {
      if (v == null) return; const k = XM.key(r, c);
      if (typeof v === 'string' && v[0] === '=') sh.cells.set(k, { v: null, f: XF.toStore(v.slice(1)), s: null });
      else if (v && typeof v === 'object' && v.d) sh.cells.set(k, { v: XF.parseDateLoose(v.d).v, f: null, s: { nf: 'dd.mm.yyyy' } });
      else sh.cells.set(k, { v, f: null, s: null });
    }));
    wb.sheets.push(sh);
  }
  wb.code = code || ''; wb.recalc(); return wb;
}
const addr = a => XF.parseAddr(a);
function si(wb, name) { return name == null ? wb.active : wb.sheetIndex(name); }
function val(wb, a, sheet) { const p = addr(a); return wb.value(si(wb, sheet), p.r, p.c); }
function cell(wb, a, sheet) { const p = addr(a); return wb.cell(si(wb, sheet), p.r, p.c); }
function fml(wb, a, sheet) { const c = cell(wb, a, sheet); return c ? c.f : null; }
function bg(wb, a, sheet) { const c = cell(wb, a, sheet); return c && c.s ? c.s.bg || null : null; }
function grid(wb, sheet) { const i = si(wb, sheet), d = wb.dims(i), out = []; for (let r = 0; r < d.rows; r++) { const row = []; for (let c = 0; c < d.cols; c++) row.push(wb.display(i, r, c)); out.push(row); } return out; }
const run = (wb, cmd, opts) => XCMD.run(wb, cmd, opts);
async function mustOk(wb, cmd, opts) { const r = await run(wb, cmd, opts); if (!r.ok) throw new Error(`«${cmd}» başarısız: ${r.error}`); return r; }

// Ana deney tablosu: A Ad · B Adet · C Fiyat · D Sonuç · E Durum · F Tarih
const CODE = [
  'def D(B, C): return B + C',
  'def Toplam(Adet, Fiyat): return Adet * Fiyat',
  'def UygunMu(Durum, Adet):',
  '    if Durum == "Aktif" and Adet > 5:',
  '        return True',
  '    return False'
].join('\n');
function base(extra) {
  return mk(Object.assign({
    Sayfa1: [
      ['Ad', 'Adet', 'Fiyat', 'Sonuç', 'Durum', 'Tarih'],
      ['Ali', 10, 5, null, 'Aktif', D('2026-11-28')],
      ['Veli', 30, 40, null, 'Bitti', D('2026-11-27')],
      ['Ayşe', 50, 20, null, 'Aktif', D('2026-11-28')],
      ['Fatma', 0, 0, null, 'Bitti', D('2026-11-20')],
      ['Can', 100, 1, null, 'Aktif', D('2026-11-28')],
      ['Ece', 7, 8, null, 'Ödendi', D('2026-11-26')]
    ],
    Sayfa2: [
      ['Ad', 'Adet', 'Fiyat', 'Kategori'],
      ['Kulaklık', 2, 899, 'Elektronik'],
      ['Kalem', 100, 12.5, 'Kırtasiye'],
      ['Klavye', 1, 1250, 'Elektronik']
    ],
    Arsiv: []
  }, extra || {}), CODE);
}

// =================== def ayrıştırma ===================
test('parseDefs: tek satır, başlık adlı, çok satır if/elif/else, yorum', () => {
  const P = XCMD.parseDefs([
    '# yorum satırı',
    'def D(B, C): return B + C  # satır sonu yorum',
    'def Toplam(Adet, Fiyat): return Adet * Fiyat',
    'def Seviye(Adet):',
    '    x = Adet * 2',
    '    if x >= 200:',
    '        return "Toptan"',
    '    elif x >= 20:',
    '        return "Orta"',
    '    else:',
    '        return "Perakende"'
  ].join('\n'));
  eq(P.errors, []);
  eq(Object.keys(P.defs), ['D', 'Toplam', 'Seviye']);
  eq(P.defs.D.params, ['B', 'C']); eq(P.defs.D.line, 2);
  eq(P.defs.Seviye.line, 4); has(P.defs.Seviye.src, 'Perakende');
});
test('parseDefs: hata satır numaralı ve diğer def\'leri engellemiyor', () => {
  const P = XCMD.parseDefs([
    'def A(B): return B + 1',
    'def Bozuk(C):',
    '    return C +',
    'def E(F): return F * 2',
    'def G(H) return H',
    'def I(J):',
    'return J'
  ].join('\n'));
  ok(P.defs.A && P.defs.E, 'sağlam def\'ler kaldı');
  ok(!P.defs.Bozuk && !P.defs.G, 'bozuk def\'ler alınmadı');
  const lines = P.errors.map(e => e.line);
  ok(lines.includes(3), 'satır 3 hatası: ' + J(P.errors));
  ok(lines.includes(5), 'satır 5 hatası');
  ok(P.errors.some(e => /girintili/.test(e.msg)), 'girinti uyarısı: ' + J(P.errors));
  ok(P.errors.every(e => typeof e.msg === 'string' && /[a-zçğıöşü]/i.test(e.msg)));
});
test('parseDefs: bilinmeyen fonksiyon / bozuk def çağıran def de hatalı', () => {
  const P = XCMD.parseDefs('def A(B): return Yok(B)\ndef C(D): return A(D)\ndef E(F): return round(F, 1)');
  ok(!P.defs.A && !P.defs.C && P.defs.E);
  has(P.errors.map(e => e.msg).join('|'), '`Yok` adında fonksiyon yok');
});

// =================== çalıştırma: harf, başlık, Türkçe ad ===================
test('def D(B, C): return B + C → D sütununa gerçek formül', async () => {
  const wb = base();
  const r = await mustOk(wb, 'D()');
  eq(fml(wb, 'D2'), 'B2+C2'); eq(val(wb, 'D2'), 15); eq(val(wb, 'D6'), 101);
  eq(r.steps[0].mode, 'formula');
});
test('def Toplam(Adet, Fiyat): return Adet * Fiyat → yeni "Toplam" sütunu açılır', async () => {
  const wb = base();
  await mustOk(wb, 'Toplam()');
  eq(val(wb, 'G1'), 'Toplam'); eq(fml(wb, 'G2'), 'B2*C2'); eq(val(wb, 'G3'), 1200);
});
test('Türkçe ad eşleşmesi: büyük/küçük, İ/I/ı/i, ş ğ ü ö ç, boşluk ↔ _', async () => {
  const wb = mk({ S: [['Ürün Adı', 'İl', 'Birim Fiyat', 'ŞUBE'], ['kalem', 'izmir', 10, 'a'], ['silgi', 'Iğdır', 20, 'b']] },
    'def Etiket(urun_adi, IL, birim_fiyat, şube): return urun_adi.upper() + "-" + IL + "-" + str(birim_fiyat) + şube');
  await mustOk(wb, 'Etiket()');
  eq(val(wb, 'E1'), 'Etiket'); eq(val(wb, 'E2'), 'KALEM-izmir-10a'); eq(val(wb, 'E3'), 'SİLGİ-Iğdır-20b');
});
test('başlık önce: hem harf hem başlık olabilen ad', async () => {
  const wb = mk({ S: [['B', 'A', 'X'], [1, 100, null], [2, 200, null]] }, 'def X(A): return A * 2');
  await mustOk(wb, 'X()');
  eq(val(wb, 'C2'), 200, '"A" başlığı (B sütunu) kullanılmalı');
});
test('başlıksız tablo: yalnız harfler', async () => {
  const wb = mk({ S: [[1, 2], [3, 4]] }, 'def C(A, B): return A * B\ndef Ad(A): return A');
  await mustOk(wb, 'C()');
  eq(val(wb, 'C1'), 2); eq(val(wb, 'C2'), 12);
  const r = await run(wb, 'Ad()'); ok(!r.ok); has(r.error, 'başlık satırı yok');
});
test('def başka def çağırır (argümanlı ve argümansız)', async () => {
  const wb = base();
  wb.code = CODE + '\ndef Net(Adet, Fiyat): return Toplam() - Indirim(Adet)\ndef Indirim(n): return n * 0.5';
  const r = await mustOk(wb, 'Net()');
  eq(val(wb, 'G2'), 45); eq(val(wb, 'G6'), 50);
  eq(r.steps[0].mode, 'formula'); eq(fml(wb, 'G2'), '(B2*C2)-(B2*0.5)');
});
test('sonsuz özyineleme korumalı (hücreye hata, motor donmuyor)', async () => {
  const wb = base(); wb.code = 'def Sonsuz(Adet): return Sonsuz(Adet) + 1';
  const r = await mustOk(wb, 'Sonsuz()');
  eq(val(wb, 'G2'), '#DÖNGÜ!'); has(r.messages.join(' '), 'hata');
});

// =================== rows biçimleri ===================
test('rows: 1: · 3: · 3:5 · :3 · 2, 4, 6 · 2, 4:5, 7 · first · last', async () => {
  const wb = base();
  const nums = async c => (await mustOk(wb, c)).list.rowNumbers;
  eq(await nums('list rows 1:'), [2, 3, 4, 5, 6, 7]);
  eq(await nums('list rows 3:'), [3, 4, 5, 6, 7]);
  eq(await nums('list rows 3:5'), [3, 4, 5]);
  eq(await nums('list rows :3'), [2, 3]);
  eq(await nums('list rows 2, 4, 6'), [2, 4, 6]);
  eq(await nums('list rows 2, 4:5, 7'), [2, 4, 5, 7]);
  eq(await nums('list rows first 2'), [2, 3]);
  eq(await nums('list rows last 2'), [6, 7]);
  eq(await nums('list rows 50'), []);
  eq(grid(wb, 'Sayfa1').length, 7, 'list sayfayı değiştirmez');
});

// =================== sıradan bağımsızlık ===================
test('aynı komutun 6 farklı sıralaması aynı sonucu verir', async () => {
  const forms = [
    'new D() rows 2: wot A, B if D > 50 and Tarih == "2026-11-28" color green',
    'color green if D > 50 and Tarih == "2026-11-28" wot A, B rows 2: D() new',
    'D() new color green rows 2: if D > 50 and Tarih == "2026-11-28" wot A, B',
    'wot A, B new if D > 50 and Tarih == "2026-11-28" color green D() rows 2:',
    'rows 2: if D > 50 and Tarih == "2026-11-28" D() wot A and B color green new',
    'NEW d() ROWS 2: WOT A, B IF D > 50 AND Tarih == "2026-11-28" COLOR GREEN'
  ];
  let ref = null;
  for (const f of forms) {
    const wb = base(); await mustOk(wb, f);
    const snap = J(wb.toJSON());
    if (ref == null) {
      ref = snap;
      eq(grid(wb, 'Sonuç'), [['Fiyat', 'Sonuç', 'Durum', 'Tarih'], ['20', '70', 'Aktif', '28.11.2026'], ['1', '101', 'Aktif', '28.11.2026']]);
      ok(bg(wb, 'D4', 'Sayfa1') && bg(wb, 'D6', 'Sayfa1') && !bg(wb, 'D3', 'Sayfa1') && !bg(wb, 'A4', 'Sayfa1'), 'yalnız D hücreleri yeşil');
      eq(bg(wb, 'B2', 'Sonuç'), bg(wb, 'D4', 'Sayfa1'), 'yeni sayfaya renk gider');
    } else eq(snap, ref, 'sıralama: ' + f);
  }
  const p1 = XCMD.parse(forms[0]).steps[0], p2 = XCMD.parse(forms[1]).steps[0];
  const strip = x => JSON.stringify(x, (k, v) => k === 's' || k === 'e' || k === 'vs' ? undefined : v);
  for (const k of ['rows', 'wot', 'new', 'color']) eq(strip(p1[k]), strip(p2[k]), k);
  eq(p1.conds.map(c => c.src), p2.conds.map(c => c.src));
});

// =================== if süzgeçleri ===================
test('if: metin, tarih (iki biçim), sayı, and / or / not, in, def çağrısı', async () => {
  const wb = base();
  const rn = async c => (await mustOk(wb, c)).list.rowNumbers;
  eq(await rn('list if Durum == "Aktif"'), [2, 4, 6]);
  eq(await rn('list if Durum == "  aktif "'), [2, 4, 6], 'kırp + harf duyarsız');
  eq(await rn('list if Durum == "ODENDI"'), [7], 'Türkçe harf duyarsız');
  eq(await rn('list if Tarih == "2026-11-28"'), [2, 4, 6]);
  eq(await rn('list if Tarih == "28.11.2026"'), [2, 4, 6]);
  eq(await rn('list if Tarih < "2026-11-27"'), [5, 7]);
  eq(await rn('list if Adet > 50'), [6]);
  eq(await rn('list if Adet >= 10 and Fiyat < 30'), [2, 4, 6]);
  eq(await rn('list if Adet == 0 or Durum = "Ödendi"'), [5, 7]);
  eq(await rn('list if not Durum == "Aktif"'), [3, 5, 7]);
  eq(await rn('list if Durum != "Aktif" and Adet <> 0'), [3, 7]);
  eq(await rn('list if Durum in ["Bitti", "Ödendi"]'), [3, 5, 7]);
  eq(await rn('list if Durum not in ("Bitti", "Ödendi")'), [2, 4, 6]);
  eq(await rn('list if UygunMu()'), [2, 4, 6]);
  eq(await rn('list if Adet > 5 if Durum == "Aktif"'), [2, 4, 6], 'iki if → and');
  eq(await rn('list if Adet ve Fiyat > 10'), [3, 4], 've = and');
});

// =================== zincir ===================
test('-> zinciri: sonraki adım önceki adımın satırlarında çalışır', async () => {
  const wb = base();
  await mustOk(wb, 'list if Durum == "Aktif" -> color yellow -> D()');
  ok(bg(wb, 'A2') && bg(wb, 'F4') && !bg(wb, 'A3'), 'yalnız aktifler sarı');
  eq(val(wb, 'D2'), 15); eq(val(wb, 'D3'), null, 'zincir dışı satıra yazılmadı');
  const r = await mustOk(wb, 'list if Adet > 1000 -> color red');
  ok(!bg(wb, 'A5') || bg(wb, 'A5') !== '#ffc7ce', 'boş küme sonrası tüm tablo boyanmaz');
  has(r.messages.join(' '), 'Boyanacak satır yok');
});

// =================== new ===================
test('new D(): yalnız değeri değişen satırlar; ikinci çalıştırmada sayfa açılmaz', async () => {
  const wb = base();
  wb.sheets[0].cells.set(XM.key(1, 3), { v: 15, f: null, s: null }); wb.recalc(); // Ali zaten 15
  const r = await mustOk(wb, 'new D()');
  eq(r.newSheet, 'Sonuç'); eq(r.activate, 'Sonuç'); eq(wb.sheets[wb.active].name, 'Sonuç');
  eq(grid(wb, 'Sonuç').length, 6, 'başlık + 5 değişen satır (Ali değişmedi)');
  eq(val(wb, 'D2', 'Sonuç'), 70); eq(fml(wb, 'D2', 'Sonuç'), null, 'formül değil değer');
  eq(val(wb, 'F2', 'Sonuç') > 40000, true); eq(cell(wb, 'F2', 'Sonuç').s.nf, 'dd.mm.yyyy', 'sayı biçimi korunur');
  const n = wb.sheets.length;
  const r2 = await mustOk(wb, 'new D()', { si: 0 });
  eq(wb.sheets.length, n, 'değişen yok → sayfa açılmaz'); has(r2.messages.join(' '), 'değişen satır yok');
});
test('new D() all · new D() wot A, B · new D() only A, D', async () => {
  let wb = base(); await mustOk(wb, 'D()');
  await mustOk(wb, 'new D() all', { si: 0 });
  eq(grid(wb, 'Sonuç').length, 7);
  wb = base(); await mustOk(wb, 'new D() wot A, B');
  eq(grid(wb, 'Sonuç')[0], ['Fiyat', 'Sonuç', 'Durum', 'Tarih']);
  wb = base(); await mustOk(wb, 'new D() only A, D');
  eq(grid(wb, 'Sonuç'), [['Ad', 'Sonuç'], ['Ali', '15'], ['Veli', '70'], ['Ayşe', '70'], ['Fatma', '0'], ['Can', '101'], ['Ece', '15']]);
});
test('new if / new rows (fonksiyonsuz) ve boş sonuç', async () => {
  const wb = base();
  await mustOk(wb, 'new if Durum == "Bitti"');
  eq(grid(wb, 'Sonuç').map(r => r[0]), ['Ad', 'Veli', 'Fatma']);
  await mustOk(wb, 'new rows 2, 3', { si: 0 });
  eq(grid(wb, 'Sonuç 2').length, 3);
  const n = wb.sheets.length; const r = await mustOk(wb, 'new if Adet > 9999', { si: 0 });
  eq(wb.sheets.length, n); has(r.messages.join(' '), 'Uyan satır yok');
});

// =================== to / copy / duplicate ===================
test('to SayfaAdi D(): yoksa başlıkla açar, varsa altına ekler; başlık adına göre eşler', async () => {
  const wb = base();
  await mustOk(wb, 'to Rapor D()');
  eq(grid(wb, 'Rapor').length, 7); eq(val(wb, 'A1', 'Rapor'), 'Ad');
  eq(wb.sheets[wb.active].name, 'Sayfa1', 'to etkin sayfayı değiştirmez');
  // farklı sırada başlıkları olan hedef
  wb.sheets.push(Object.assign(new XM.Sheet('Hedef'))); const h = wb.sheets[wb.sheets.length - 1];
  h.cells.set(XM.key(0, 0), { v: 'Sonuç', f: null, s: null }); h.cells.set(XM.key(0, 1), { v: 'Ad', f: null, s: null }); h.cells.set(XM.key(1, 0), { v: 1, f: null, s: null }); h.cells.set(XM.key(1, 1), { v: 'eski', f: null, s: null }); wb.recalc();
  await mustOk(wb, 'to Hedef if Adet > 50');
  eq(grid(wb, 'Hedef'), [['Sonuç', 'Ad'], ['1', 'eski'], ['101', 'Can']]);
  await mustOk(wb, 'to "Mart Satış" rows 2');
  eq(grid(wb, 'Mart Satış')[1][0], 'Ali');
});
test('copy all to SayfaAdi: değer, formül, stil, genişlik, birleşim birebir; varsa içerik değişir', async () => {
  const wb = base(); await mustOk(wb, 'D()');
  wb.sheets[0].colW[1] = 140; wb.sheets[0].merges.push({ r1: 9, c1: 0, r2: 9, c2: 1 }); wb.sheets[0].cells.set(XM.key(1, 0), { v: 'Ali', f: null, s: { bg: '#ff0000', b: true } });
  await mustOk(wb, 'copy all to Yedek');
  eq(fml(wb, 'D2', 'Yedek'), 'B2+C2'); eq(val(wb, 'D2', 'Yedek'), 15); eq(bg(wb, 'A2', 'Yedek'), '#ff0000');
  const y = wb.sheets[wb.sheetIndex('Yedek')]; eq(y.colW[1], 140); eq(y.merges.length, 1);
  await mustOk(wb, 'copy all to Arsiv', { si: 0 });
  eq(grid(wb, 'Arsiv'), grid(wb, 'Sayfa1'));
  const r = await run(wb, 'copy all to Sayfa1', { si: 0 }); ok(!r.ok);
});
test('duplicate: "Ad (2)"; duplicate to Ad; tırnaklı ad', async () => {
  const wb = base();
  let r = await mustOk(wb, 'duplicate'); eq(r.newSheet, 'Sayfa1 (2)'); eq(wb.sheetIndex('Sayfa1 (2)'), 1);
  r = await mustOk(wb, 'duplicate', { si: 0 }); eq(r.newSheet, 'Sayfa1 (3)');
  await mustOk(wb, 'duplicate to "Kopya Sayfa"', { si: 0 }); eq(grid(wb, 'Kopya Sayfa'), grid(wb, 'Sayfa1'));
});

// =================== choose / append ===================
function chooseFixture() {
  return mk({
    Sayfa1: [['Ad', 'Soyad', 'Adet', 'Fiyat', 'Durum'], ['Ali', 'Kaya', 10, 5, 'Aktif'], ['Ayşe', 'Ali', 3, 9, 'Bitti'], ['Mehmet', 'Yılmaz', 20, 2, 'Aktif'], ['Alican', 'Demir', 8, 4, 'Aktif']],
    Sayfa2: [['Ad', 'Adet', 'Fiyat', 'Kategori'], ['Kulaklık', 2, 899, 'Elektronik'], ['Kalem', 100, 12.5, 'Kırtasiye'], ['Klavye', 1, 1250, 'Elektronik']]
  }, 'def UygunMu(Durum, Adet): return Durum == "Aktif" and Adet > 5\ndef Toplam(Adet, Fiyat): return Adet * Fiyat');
}
test('F() choose A and B (def yok): önce tam eşleşme, bulunan değer F\'ye yazılır', async () => {
  const wb = chooseFixture();
  await mustOk(wb, 'F() choose A and B', { chooseTerm: 'ali' });
  eq([val(wb, 'F2'), val(wb, 'F3'), val(wb, 'F4'), val(wb, 'F5')], ['Ali', 'Ali', null, null], 'tam eşleşme A2 ve B3');
  const wb2 = chooseFixture();
  await mustOk(wb2, 'F() choose A and B', { chooseTerm: 'yıl' });
  eq(val(wb2, 'F4'), 'Yılmaz', 'tam yoksa içerir');
});
test('F() choose all + geri çağrı (search, satır seçimi, iptal)', async () => {
  const wb = chooseFixture(); let info = null;
  await mustOk(wb, 'F() choose all', { choose: async b => { info = b; const s = b.search('demir'); eq(s.rows.map(x => x.row), [5]); eq(s.headers[0], 'Ad'); return { term: 'aktif' }; } });
  eq(info.columns, ['Ad', 'Soyad', 'Adet', 'Fiyat', 'Durum']); eq(info.sheetName, 'Sayfa1');
  eq([val(wb, 'F2'), val(wb, 'F3'), val(wb, 'F4')], ['Aktif', null, 'Aktif']);
  const wb2 = chooseFixture();
  await mustOk(wb2, 'Toplam() choose all', { choose: async () => ({ term: 'aktif', rows: [4] }) });
  eq(val(wb2, 'F4'), 40); eq(val(wb2, 'F2'), null, 'yalnız seçilen satır');
  const before = J(wb2.toJSON());
  const r = await run(wb2, 'F() choose all', { choose: async () => null });
  ok(!r.ok && r.cancelled); eq(J(wb2.toJSON()), before, 'iptal → değişiklik yok');
});
test('F() choose all if UygunMu()', async () => {
  const wb = chooseFixture();
  await mustOk(wb, 'F() choose all if UygunMu()', { chooseTerm: 'aktif' });
  eq([val(wb, 'F2'), val(wb, 'F4'), val(wb, 'F5')], ['Aktif', 'Aktif', 'Aktif']);
  const wb2 = chooseFixture();
  await mustOk(wb2, 'F() choose all if UygunMu()', { chooseTerm: 'a' });
  eq([val(wb2, 'F2'), val(wb2, 'F3'), val(wb2, 'F5')], ['Ali', null, 'Alican'], 'UygunMu olmayan Ayşe süzüldü');
});
test('append Sayfa2 choose A: Düşeyara gibi bulur, etkin sayfanın altına ekler (ada göre eşler)', async () => {
  const wb = chooseFixture();
  const r = await mustOk(wb, 'append Sayfa2 choose A', { chooseTerm: 'kalem' });
  eq(grid(wb, 'Sayfa1')[5], ['Kalem', '', '100', '12,5', '']);
  has(r.messages.join(' '), 'Kategori'); eq(r.steps[0].kind, 'append'); eq(r.steps[0].rows, [6]);
});
test('append Sayfa2 choose all (içerir: birden çok satır) ve append Sayfa2 if …', async () => {
  const wb = chooseFixture();
  await mustOk(wb, 'append Sayfa2 choose all', { chooseTerm: 'elektronik' });
  eq(grid(wb, 'Sayfa1').slice(5).map(r => r[0]), ['Kulaklık', 'Klavye']);
  const wb2 = chooseFixture();
  await mustOk(wb2, 'append Sayfa2 if Fiyat > 100 only Ad, Fiyat');
  eq(grid(wb2, 'Sayfa1').slice(5).map(r => [r[0], r[2], r[3]]), [['Kulaklık', '', '899'], ['Klavye', '', '1250']]);
  const wb3 = chooseFixture(); const r = await mustOk(wb3, 'append Sayfa2 choose A', { chooseTerm: 'yok-böyle' });
  eq(grid(wb3, 'Sayfa1').length, 5); has(r.messages.join(' '), 'bulunamadı');
});
test('append: formül sütunu yeni satıra kaydırılarak doldurulur, özet satırı aşağı iner', async () => {
  const wb = mk({ Sayfa1: [['Ad', 'Adet', 'Fiyat', 'Tutar'], ['a', 2, 3, '=B2*C2'], ['b', 4, 5, '=B3*C3']], Sayfa2: [['Ad', 'Adet', 'Fiyat'], ['x', 10, 10]] });
  await mustOk(wb, 'sum Tutar');
  eq(fml(wb, 'D4'), 'SUM(D2:D3)');
  await mustOk(wb, 'append Sayfa2 choose all', { chooseTerm: 'x' });
  eq(val(wb, 'A4'), 'x'); eq(fml(wb, 'D4'), 'B4*C4'); eq(val(wb, 'D4'), 100);
  eq(fml(wb, 'D5'), 'SUM(D2:D4)'); eq(val(wb, 'D5'), 126); eq(val(wb, 'C5'), 'Toplam');
});

// =================== color ===================
test('color: fonksiyonla hücre, fonksiyonsuz satır, row/cell, none, #hex, Türkçe', async () => {
  const wb = base();
  await mustOk(wb, 'D() color red if D > 60');
  ok(bg(wb, 'D3') && !bg(wb, 'A3') && !bg(wb, 'D2'), 'yalnız D hücresi');
  await mustOk(wb, 'color mavi if Durum == "Bitti"');
  ok(bg(wb, 'A3') && bg(wb, 'F3') && bg(wb, 'A5'), 'satırın tamamı');
  await mustOk(wb, 'D() color #ABC row if Ad == "Can"');
  eq(bg(wb, 'A6'), '#aabbcc');
  await mustOk(wb, 'color yellow cell if Adet > 40');
  ok(bg(wb, 'B4') === '#fff2a8' && bg(wb, 'A4') !== '#fff2a8', 'cell: koşuldaki sütun');
  await mustOk(wb, 'color none rows 1:');
  ok(!bg(wb, 'A3') && !bg(wb, 'D3') && !bg(wb, 'A6'), 'renk kaldırıldı');
  const r = await run(wb, 'color mor-ish if Adet > 1'); ok(!r.ok);
  const r2 = await run(wb, 'color redd if Adet > 1'); ok(!r2.ok); has(r2.error, '`red` mı?');
});

test('boyama: F color yellow yalnız F, F2 tek hücre, make, aralık, if, none; liste açılmaz', async () => {
  let wb = base(); let r = await mustOk(wb, 'F color yellow');
  ok(!r.list, 'liste açılmaz'); ok(bg(wb, 'F2') && bg(wb, 'F7') && !bg(wb, 'A2') && !bg(wb, 'F1'), 'yalnız F veri hücreleri');
  wb = base(); await mustOk(wb, 'F2 color yellow'); ok(bg(wb, 'F2') && !bg(wb, 'F3') && !bg(wb, 'E2'));
  wb = base(); await mustOk(wb, 'make yellow F4,F2'); ok(bg(wb, 'F2') && bg(wb, 'F4') && !bg(wb, 'F3'));
  wb = base(); await mustOk(wb, 'make F2, B3 red'); eq([bg(wb, 'F2'), bg(wb, 'B3'), bg(wb, 'B2')].map(Boolean), [true, true, false]);
  wb = base(); await mustOk(wb, 'B2:C3 paint green'); ok(bg(wb, 'B2') && bg(wb, 'C3') && !bg(wb, 'D2') && !bg(wb, 'B4'));
  wb = base(); await mustOk(wb, 'B:C color yellow'); ok(bg(wb, 'B2') && bg(wb, 'C7') && !bg(wb, 'B1') && !bg(wb, 'A2'));
  wb = base(); await mustOk(wb, 'Ad color yellow if Adet > 20'); ok(bg(wb, 'A3') && !bg(wb, 'A2') && !bg(wb, 'B3'));
  wb = base(); await mustOk(wb, 'color yellow F2:F4 if Adet > 20'); ok(bg(wb, 'F3') && bg(wb, 'F4') && !bg(wb, 'F2'));
  wb = base(); await mustOk(wb, 'boya sarı Tarih, Ad'); ok(bg(wb, 'A2') && bg(wb, 'F2') && !bg(wb, 'B2'));
  await mustOk(wb, 'color none F'); ok(!bg(wb, 'F2') && bg(wb, 'A2'));
  for (const t of ['F color yellow', 'F2 color yellow', 'make yellow F4, F2', 'make F yellow', 'B2:C3 paint green', 'del K and L', 'del F2', 'clear Adet']) ok(XCMD.isCommand(t, wb), 'komut: ' + t);
  // hücre kaynağı artık gönderilir (29.11): list F2 to K = F2'nin değeri K sütununa
  const w2 = base(); await mustOk(w2, 'list F2 to K'); eq(val(w2, 'K2'), val(w2, 'F2'));
  const e = await run(base(), 'list F2 to K append Sayfa2'); ok(!e.ok);
});
test('sütun / hücre silme: del K and L sütun kaldırır, del F2 boşaltır, clear, del Sütun if', async () => {
  let wb = base(); await mustOk(wb, 'del E and F'); eq(grid(wb, 'Sayfa1')[0].filter(Boolean), ['Ad', 'Adet', 'Fiyat', 'Sonuç']);
  wb = base(); await mustOk(wb, 'sil Durum'); eq(grid(wb, 'Sayfa1')[0][4], 'Tarih');
  wb = base(); await mustOk(wb, 'del B2'); eq([val(wb, 'B2'), val(wb, 'B3')], [null, 30]);
  wb = base(); await mustOk(wb, 'del B2:B3, A4'); eq([val(wb, 'B2'), val(wb, 'B3'), val(wb, 'A4'), val(wb, 'B4')], [null, null, null, 50]);
  wb = base(); await mustOk(wb, 'clear Adet'); eq([val(wb, 'B1'), val(wb, 'B2'), val(wb, 'C2')], ['Adet', null, 5]);
  wb = base(); await mustOk(wb, 'del Adet if Durum == "Bitti"'); eq([val(wb, 'B2'), val(wb, 'B3'), val(wb, 'B5')], [10, null, null]);
  wb = base(); await mustOk(wb, 'del if Adet == 0'); eq(grid(wb, 'Sayfa1').map(r => r[0]).filter(Boolean).length, 6, 'eski satır silme aynı');
  let r = await run(base(), 'clear if Adet > 2'); ok(!r.ok); has(r.error, 'sütun ya da hücre');
  r = await run(base(), 'del'); ok(!r.ok);
  wb = base(); await mustOk(wb, 'del Adet'); wb.undo(); eq(val(wb, 'B1'), 'Adet', 'Ctrl+Z geri alır');
});

// =================== del / move ===================
test('del if D == 0 ve koşulsuz del reddedilir', async () => {
  const wb = base(); await mustOk(wb, 'D()');
  const r0 = await run(wb, 'del'); ok(!r0.ok); has(r0.error, 'koşul ya da satır aralığı gerekli');
  const r1 = await run(wb, 'del all'); ok(!r1.ok);
  await mustOk(wb, 'del if D == 0');
  eq(grid(wb, 'Sayfa1').map(r => r[0]), ['Ad', 'Ali', 'Veli', 'Ayşe', 'Can', 'Ece']);
  eq(fml(wb, 'D5'), 'B5+C5', 'formüller kaydı');
  await mustOk(wb, 'del rows 2, 4');
  eq(grid(wb, 'Sayfa1').map(r => r[0]), ['Ad', 'Veli', 'Can', 'Ece']);
});
test('del: çok sayıda dağınık satır (toplu silme yolu) + formül düzeltme', async () => {
  const rows = [['N', 'Kare']]; for (let i = 1; i <= 200; i++) rows.push([i, '=A' + (i + 1) + '*A' + (i + 1)]);
  const wb = mk({ S: rows }); wb.sheets[0].cells.set(XM.key(0, 3), { v: null, f: 'SUM(A2:A201)', s: null }); wb.recalc();
  await mustOk(wb, 'del if N % 2 == 0');
  eq(wb.dims(0).rows, 101); eq(val(wb, 'A3'), 3); eq(fml(wb, 'B3'), 'A3*A3'); eq(val(wb, 'B101'), 199 * 199);
  eq(fml(wb, 'D1'), 'SUM(A2:A101)'); eq(val(wb, 'D1'), 10000);
  ok(wb.undo()); eq(wb.dims(0).rows, 201); eq(fml(wb, 'D1'), 'SUM(A2:A201)');
});
test('move to Arsiv if Durum == "Bitti"', async () => {
  const wb = base();
  const r0 = await run(wb, 'move to Arsiv'); ok(!r0.ok);
  await mustOk(wb, 'move to Arsiv if Durum == "Bitti"');
  eq(grid(wb, 'Arsiv').map(r => r[0]), ['Ad', 'Veli', 'Fatma']);
  eq(grid(wb, 'Sayfa1').map(r => r[0]), ['Ad', 'Ali', 'Ayşe', 'Can', 'Ece']);
  await mustOk(wb, 'move to Arsiv if Ad == "Ece"');
  eq(grid(wb, 'Arsiv').map(r => r[0]), ['Ad', 'Veli', 'Fatma', 'Ece']);
});

// =================== list ===================
test('list rows 1: wot A if D > 50 · list C rows 1: wot A if D > 100 and Durum == "Aktif"', async () => {
  const wb = base(); await mustOk(wb, 'D()');
  let r = await mustOk(wb, 'list rows 1: wot A if D > 50');
  eq(r.list.headers, ['Adet', 'Fiyat', 'Sonuç', 'Durum', 'Tarih']); eq(r.list.rowNumbers, [3, 4, 6]);
  eq(r.list.rows[0], ['30', '40', '70', 'Bitti', '27.11.2026']);
  r = await mustOk(wb, 'list C rows 1: wot A if D > 100 and Durum == "Aktif"');
  eq(r.list.headers, ['Fiyat']); eq(r.list.rows, [['1']]); eq(r.list.rowNumbers, [6]);
});

// =================== özet ===================
test('D() sum · D() avg · D() count; ikinci çalıştırma çoğaltmaz', async () => {
  const wb = base();
  await mustOk(wb, 'D() sum');
  eq(fml(wb, 'D8'), 'SUM(D2:D7)'); eq(val(wb, 'D8'), 271); eq(val(wb, 'C8'), 'Toplam');
  await mustOk(wb, 'D() sum');
  eq(fml(wb, 'D9'), null, 'ikinci özet satırı yok'); eq(fml(wb, 'D8'), 'SUM(D2:D7)');
  await mustOk(wb, 'D() avg');
  eq(fml(wb, 'D9'), 'AVERAGE(D2:D7)'); eq(val(wb, 'C9'), 'Ortalama');
  await mustOk(wb, 'D() count');
  eq(fml(wb, 'D10'), 'COUNTA(D2:D7)'); eq(val(wb, 'D10'), 6);
  await mustOk(wb, 'D() avg');
  eq(fml(wb, 'D11'), null);
  const r = await mustOk(wb, 'list rows 1:'); eq(r.list.rowNumbers.length, 6, 'özet satırları veri sayılmaz');
  await mustOk(wb, 'append Sayfa2 choose all', { chooseTerm: 'kalem' });
  eq(val(wb, 'A8'), 'Kalem'); eq(fml(wb, 'D9'), 'SUM(D2:D8)', 'özet aralığı genişledi');
  await mustOk(wb, 'topla B, C');
  eq(fml(wb, 'B9'), 'SUM(B2:B8)');
});

// =================== geri al ===================
test('tek komut = tek geri-al adımı (zincir + yeni sayfa dahil)', async () => {
  const wb = base(); const before = J(wb.toJSON()); const n = wb.undoS.length;
  await mustOk(wb, 'D() -> color red if D > 60 -> new if Durum == "Aktif"');
  eq(wb.undoS.length, n + 1);
  ok(wb.undo()); eq(J(wb.toJSON()), before);
  const r = await mustOk(wb, 'list rows 1:'); eq(wb.undoS.length, n, 'list geri-al yığınına girmez'); ok(r.list);
});

test('geri al: copy (var olan sayfa), duplicate, move, del; hata → açılan sayfa da geri alınır', async () => {
  for (const c of ['copy all to Sayfa2', 'duplicate', 'move to Arsiv if Durum == "Bitti"', 'del rows 2:4', 'append Sayfa2 if Adet > 1']) {
    const wb = base(); const before = J(wb.toJSON());
    await mustOk(wb, c); ok(wb.undo(), c); eq(J(wb.toJSON()), before, 'geri al: ' + c);
  }
  const wb = base(); const before = J(wb.toJSON());
  const r = await run(wb, 'new if Durum == "Aktif" -> to Yeni -> color red if Yok > 1');
  ok(!r.ok); has(r.error, '3. adım'); eq(J(wb.toJSON()), before); eq(wb.sheets.length, 3); eq(wb.undoS.length, 0);
});
test('uç durumlar: kendine başvuran def, tarih sonucu, konuma göre eşleme, "Not" başlığı, sayı araması', async () => {
  let wb = base(); wb.code = 'def Fiyat(Fiyat): return Fiyat * 2';
  let r = await mustOk(wb, 'Fiyat()'); eq(r.steps[0].mode, 'value', 'döngüsel formül yazılmaz'); eq(val(wb, 'C3'), 80);
  wb = base(); wb.code = 'def Vade(Tarih): return Tarih + 30';
  r = await mustOk(wb, 'Vade()'); eq(fml(wb, 'G2'), 'F2+30'); eq(wb.display(0, 1, 6), '28.12.2026');
  wb = base(); wb.sheets.push(new XM.Sheet('Konum')); const k = wb.sheets[3];
  k.cells.set(XM.key(0, 0), { v: 'Kişi', f: null, s: null }); k.cells.set(XM.key(0, 1), { v: 'Sayı', f: null, s: null }); wb.recalc();
  await mustOk(wb, 'to Konum only Ad, Adet if Adet > 40');
  eq(grid(wb, 'Konum'), [['Kişi', 'Sayı'], ['Ayşe', '50'], ['Can', '100']]);
  wb = mk({ S: [['Ad', 'Not', 'In'], ['a', 70, 1], ['b', 40, 2]] }, 'def Durum(Not): return "Geçti" if Not >= 50 else "Kaldı"');
  r = await mustOk(wb, 'list if Not >= 50 and In == 1'); eq(r.list.rowNumbers, [2]);
  await mustOk(wb, 'Durum()'); eq(val(wb, 'D2'), 'Geçti');
  wb = base(); wb.code = 'def Not(Adet): return Adet * 10'; await mustOk(wb, 'Not()'); eq(val(wb, 'G1'), 'Not'); eq(val(wb, 'G2'), 100);
  wb = base(); r = await mustOk(wb, 'choose Adet', { chooseTerm: '100' }); eq(r.list.rowNumbers, [6]);
  r = await mustOk(wb, 'list choose Tarih', { chooseTerm: '2026-11-28' }); eq(r.list.rowNumbers, [2, 4, 6]);
});

// =================== move: konuma taşıma ===================
const names = wb => grid(wb, 'Sayfa1').slice(1, 7).map(r => r[0]);
test('move satır: to end · to N · blok · çoklu (sıra korunur) · first/last · rows biçimi', async () => {
  const exp = {
    'move 2 to end': ['Veli', 'Ayşe', 'Fatma', 'Can', 'Ece', 'Ali'],
    'move 2 to 4': ['Veli', 'Ayşe', 'Ali', 'Fatma', 'Can', 'Ece'],
    'move 5:7 to 2': ['Fatma', 'Can', 'Ece', 'Ali', 'Veli', 'Ayşe'],
    'move rows 5:7 to 2': ['Fatma', 'Can', 'Ece', 'Ali', 'Veli', 'Ayşe'],
    'move 2, 5, 7 to end': ['Veli', 'Ayşe', 'Can', 'Ali', 'Fatma', 'Ece'],
    'move last 2 to start': ['Can', 'Ece', 'Ali', 'Veli', 'Ayşe', 'Fatma'],
    'move first 2 to end': ['Ayşe', 'Fatma', 'Can', 'Ece', 'Ali', 'Veli'],
    'move 6 to son': ['Ali', 'Veli', 'Ayşe', 'Fatma', 'Ece', 'Can'],
    'move 7 to baş': ['Ece', 'Ali', 'Veli', 'Ayşe', 'Fatma', 'Can'],
    'move 5 up': ['Ali', 'Veli', 'Fatma', 'Ayşe', 'Can', 'Ece'],
    'move 5 up 2': ['Ali', 'Fatma', 'Veli', 'Ayşe', 'Can', 'Ece'],
    'move 3 down': ['Ali', 'Ayşe', 'Veli', 'Fatma', 'Can', 'Ece'],
    'move 3 aşağı 2': ['Ali', 'Ayşe', 'Fatma', 'Veli', 'Can', 'Ece'],
    'move 2:3 yukarı': ['Ali', 'Veli', 'Ayşe', 'Fatma', 'Can', 'Ece'],
    'move to end if Durum == "Bitti"': ['Ali', 'Ayşe', 'Can', 'Ece', 'Veli', 'Fatma'],
    'move to start if Adet > 40': ['Ayşe', 'Can', 'Ali', 'Veli', 'Fatma', 'Ece'],
    'move to 3 if Durum == "Ödendi"': ['Ali', 'Ece', 'Veli', 'Ayşe', 'Fatma', 'Can']
  };
  for (const c of Object.keys(exp)) { const wb = base(); const r = await mustOk(wb, c); eq(names(wb), exp[c], c); eq(r.steps[0].mode, 'position', c); }
  let wb = base(); let r = await mustOk(wb, 'move 2, 5, 7 to end'); eq(r.steps[0].rows, [5, 6, 7]); eq(r.steps[0].kind, 'move');
  wb = base(); r = await mustOk(wb, 'move 2 to 99'); eq(names(wb)[5], 'Ali'); has(r.messages.join(' '), 'tablonun dışında');
  wb = base(); r = await mustOk(wb, 'move 7 to 1'); eq(names(wb)[0], 'Ece'); has(r.messages.join(' '), 'başlık');
  wb = base(); r = await mustOk(wb, 'move 3 down 10'); eq(names(wb)[5], 'Veli'); has(r.messages.join(' '), 'en alta');
  wb = base(); const before = J(wb.toJSON()); r = await mustOk(wb, 'move 1 to end'); eq(J(wb.toJSON()), before, 'başlık taşınmaz'); has(r.messages.join(' '), 'başlık satırıdır');
  r = await run(wb, 'move to end'); ok(!r.ok); has(r.error, 'hangi satırlar');
});
test('move satır → sayfa: move 2 to Arsiv · move 5:7 to Arsiv · tırnaklı sayı adlı sayfa · eski biçim aynı', async () => {
  let wb = base(); let r = await mustOk(wb, 'move 2 to Arsiv'); eq(r.steps[0].mode, 'sheet');
  eq(grid(wb, 'Arsiv').map(x => x[0]), ['Ad', 'Ali']); eq(names(wb).length, 5); eq(grid(wb, 'Sayfa1').length, 6);
  wb = base(); await mustOk(wb, 'move 5:7 to Arsiv'); eq(grid(wb, 'Arsiv').map(x => x[0]), ['Ad', 'Fatma', 'Can', 'Ece']);
  wb = base(); await mustOk(wb, 'move 3 to "2026"'); eq(grid(wb, '2026').map(x => x[0]), ['Ad', 'Veli']);
  wb = base(); await mustOk(wb, 'move to Arsiv if Durum == "Bitti"'); eq(grid(wb, 'Arsiv').map(x => x[0]), ['Ad', 'Veli', 'Fatma']);
});
test('move satır: formüller kes-yapıştır gibi izler; özet satırı yerinde; stil, yükseklik, birleşim; geri al', async () => {
  const wb = base(); await mustOk(wb, 'D()'); await mustOk(wb, 'D() sum');
  const s1 = wb.sheets[0];
  s1.cells.set(XM.key(1, 7), { v: null, f: 'D6*2', s: null }); // H2 = D6*2 (Can: 100+1)
  s1.rowH[5] = 40; s1.cells.get(XM.key(5, 0)).s = { bg: '#ff0000' };
  s1.merges.push({ r1: 1, c1: 8, r2: 1, c2: 9 });
  wb.sheets[1].cells.set(XM.key(6, 0), { v: null, f: 'Sayfa1!D6', s: null }); wb.recalc();
  const before = J(wb.toJSON()); const nU = wb.undoS.length;
  const r = await mustOk(wb, 'move 6 to end');
  eq(r.steps[0].rows, [7]); eq(names(wb)[5], 'Can');
  eq(fml(wb, 'D7'), 'B7+C7', 'taşınan satırın kendi formülü'); eq(val(wb, 'D7'), 101);
  eq(fml(wb, 'H2'), 'D7*2'); eq(val(wb, 'H2'), 202);
  eq(fml(wb, 'A7', 'Sayfa2'), 'Sayfa1!D7');
  eq(fml(wb, 'D8'), 'SUM(D2:D7)', 'özet aralığı kapsamını korur'); eq(val(wb, 'D8'), 271); eq(val(wb, 'C8'), 'Toplam');
  eq(s1.rowH[6], 40); eq(bg(wb, 'A7'), '#ff0000'); eq(s1.merges.find(m => m.c1 === 8).r1, 1, 'dokunulmayan birleşim yerinde');
  eq(wb.undoS.length, nU + 1); ok(wb.undo()); eq(J(wb.toJSON()), before, 'tek geri al');
  await mustOk(wb, 'move 2 to end'); eq(fml(wb, 'D8'), 'SUM(D2:D7)', 'end = özet satırının üstü'); eq(names(wb)[5], 'Ali');
  const w2 = base(); w2.sheets[0].merges.push({ r1: 2, c1: 0, r2: 3, c2: 0 }); w2.recalc(); const b2 = J(w2.toJSON());
  const r2 = await run(w2, 'move 3 to end'); ok(!r2.ok); has(r2.error, 'Birleştirilmiş'); eq(J(w2.toJSON()), b2);
  const w3 = base(); w3.sheets[0].merges.push({ r1: 1, c1: 0, r2: 1, c2: 1 }); w3.recalc();
  await mustOk(w3, 'move 2 to end'); eq(w3.sheets[0].merges[0].r1, 6, 'tek satırlık birleşim satırla gider');
});
test('move: zincir yeni satırlarda sürer; sıradan bağımsız', async () => {
  const wb = base(); await mustOk(wb, 'move 2 to end -> color yellow');
  ok(bg(wb, 'A7') && !bg(wb, 'A2'), 'taşınan satır (artık 7) boyandı');
  const forms = [['move 2 to end', 'to end move 2', 'TO END MOVE 2', 'Move 2 To End'], ['move to end if Durum == "Bitti"', 'if Durum == "Bitti" move to end', 'to end if Durum == "Bitti" move']];
  for (const group of forms) { let ref = null; for (const f of group) { const w = base(); await mustOk(w, f); const sn = J(w.toJSON()); if (ref == null) ref = sn; else eq(sn, ref, f); } }
});
test('move sütun: harf, başlık, end/start, sıra no, hedef sütun, left/right; formül izler', async () => {
  const H = wb => grid(wb, 'Sayfa1')[0];
  const exp = {
    'move A to C': ['Adet', 'Fiyat', 'Ad', 'Sonuç', 'Durum', 'Tarih'],
    'move Fiyat to end': ['Ad', 'Adet', 'Sonuç', 'Durum', 'Tarih', 'Fiyat'],
    'move Tarih to start': ['Tarih', 'Ad', 'Adet', 'Fiyat', 'Sonuç', 'Durum'],
    'move F to start': ['Tarih', 'Ad', 'Adet', 'Fiyat', 'Sonuç', 'Durum'],
    'move B, C to end': ['Ad', 'Sonuç', 'Durum', 'Tarih', 'Adet', 'Fiyat'],
    'move Durum to 2': ['Ad', 'Durum', 'Adet', 'Fiyat', 'Sonuç', 'Tarih'],
    'move A to 3': ['Adet', 'Fiyat', 'Ad', 'Sonuç', 'Durum', 'Tarih'],
    'move Fiyat left': ['Ad', 'Fiyat', 'Adet', 'Sonuç', 'Durum', 'Tarih'],
    'move Ad sağ 2': ['Adet', 'Fiyat', 'Ad', 'Sonuç', 'Durum', 'Tarih'],
    'to end move Fiyat': ['Ad', 'Adet', 'Sonuç', 'Durum', 'Tarih', 'Fiyat']
  };
  for (const c of Object.keys(exp)) { const wb = base(); const r = await mustOk(wb, c); eq(H(wb), exp[c], c); eq(r.steps[0].mode, 'column'); }
  const wb = base(); await mustOk(wb, 'D()'); const b = J(wb.toJSON());
  await mustOk(wb, 'move Adet to end');
  eq(fml(wb, 'C2'), 'F2+B2'); eq(val(wb, 'C2'), 15); eq(grid(wb, 'Sayfa1')[1], ['Ali', '5', '15', 'Aktif', '28.11.2026', '10']);
  ok(wb.undo()); eq(J(wb.toJSON()), b);
  const r = await run(wb, 'move A to Yok'); ok(!r.ok); has(r.error, 'sütunu bulunamadı');
  const r2 = await run(wb, 'move Fiyat up'); ok(!r2.ok);
});
test('move: isCommand ve vurgulama', () => {
  const wb = base();
  for (const t of ['move 2 to end', 'move 5:7 to 2', 'move 5 up', 'move 5 down 2', 'move Fiyat to end', 'to end move 2', 'move to end if Durum == "Bitti"', 'move A to C', 'move 2 to Arsiv', 'move last 3 to start']) ok(XCMD.isCommand(t, wb), 'komut: ' + t);
  for (const t of ['move', 'Move it', 'Move on', 'move up', 'Move fast to win', 'Move to Paris', 'move it to the left']) ok(!XCMD.isCommand(t, wb), 'komut değil: ' + t);
  const sp = XCMD.parse('move 5:7 to end').steps[0].spans.map(x => x.type);
  eq(sp, ['kw', 'num', 'kw', 'kw']);
  eq(XCMD.parse('move Fiyat left').steps[0].spans.map(x => x.type), ['kw', 'col', 'kw']);
  eq(XCMD.parse('move 2 to Arsiv').steps[0].spans.map(x => x.type), ['kw', 'num', 'kw', 'sheet']);
});

// =================== fonksiyon yazma sırası ===================
test('sıra 1: Ad() bloğunun komuttaki yeri sonucu değiştirmez', async () => {
  const pairs = [['D() color red if D > 100', 'color red D() if D > 100', 'if D > 100 color red D()'], ['new D() all wot A', 'all wot A D() new']];
  for (const g of pairs) { let ref = null; for (const f of g) { const w = base(); await mustOk(w, f); const sn = J(w.toJSON()); if (ref == null) ref = sn; else eq(sn, ref, f); } }
});
test('sıra 2: def, kendisinden sonra tanımlanan def\'i çağırabilir (defToFormula dahil)', async () => {
  const code = 'def Genel(Adet, Fiyat): return Ara(Adet, Fiyat) * 1.2\ndef Ara(a, b): return a * b';
  eq(XCMD.parseDefs(code).errors, []);
  const wb = mk({ S: [['Adet', 'Fiyat'], [2, 10], [3, 5]] }, code);
  eq(XCMD.defToFormula('Genel', { wb, si: 0 }), '(A2*B2)*1.2');
  await mustOk(wb, 'Genel()'); eq(val(wb, 'C2'), 24); eq(fml(wb, 'C3'), '(A3*B3)*1.2');
});
test('sıra 3: bir adımda birden çok fonksiyon bağımlılık sırasıyla; döngü reddedilir; runDef boş girdiyi önce üretir', async () => {
  const code = 'def KDV(Tutar): return Tutar * 0.2\ndef Tutar(Adet, Fiyat): return Adet * Fiyat';
  const mkT = () => mk({ S: [['Adet', 'Fiyat', 'Tutar', 'KDV'], [2, 10, null, null], [3, 5, null, null]] }, code);
  const a = mkT(), b = mkT();
  const ra = await mustOk(a, 'KDV() Tutar()'); await mustOk(b, 'Tutar() KDV()');
  eq(J(a.toJSON()), J(b.toJSON())); eq(val(a, 'D2'), 4); eq(fml(a, 'D2'), 'C2*0.2');
  has(ra.messages.join(' '), 'bağımlılık sırasıyla');
  const c = mkT(); const rc = await XCMD.runDef(c, 'KDV'); ok(rc.ok, rc.error);
  eq(val(c, 'C3'), 15); eq(val(c, 'D3'), 3); has(rc.messages.join(' '), 'önce Tutar()');
  const cyc = mk({ S: [['Alfa', 'Beta'], [1, 2]] }, 'def Alfa(Beta): return Beta + 1\ndef Beta(Alfa): return Alfa + 1');
  const bc = J(cyc.toJSON()); const r = await run(cyc, 'Alfa() Beta()'); ok(!r.ok); has(r.error, 'döngü'); eq(J(cyc.toJSON()), bc);
  const r2 = await XCMD.runDef(cyc, 'Alfa'); ok(r2.ok, r2.error); eq(val(cyc, 'A2'), 3);
});

// =================== hatalar ===================
test('hatalar: yakın ad önerisi, bilinmeyen fonksiyon/sayfa, hata durumunda hiçbir şey yazılmaz', async () => {
  const wb = base(); const before = J(wb.toJSON());
  let r = await run(wb, 'list if Fiyaat > 5'); ok(!r.ok); has(r.error, '`Fiyaat` bulunamadı; `Fiyat` mı?');
  r = await run(wb, 'Toplamm()'); ok(!r.ok); has(r.error, '`Toplam` mı?');
  r = await run(wb, 'append Sayfa3 choose A', { chooseTerm: 'x' }); ok(!r.ok); has(r.error, '«Sayfa3» sayfası yok; `Sayfa');
  r = await run(wb, 'new only Ad, Fiyaat'); ok(!r.ok); has(r.error, '`only`');
  r = await run(wb, 'D() -> color red if Yok > 1'); ok(!r.ok); has(r.error, '2. adım');
  eq(J(wb.toJSON()), before, 'hatalı zincirin ilk adımı da geri alındı');
  r = await run(wb, 'list if Adet >'); ok(!r.ok); has(r.error, 'if');
  r = await run(wb, 'colr red if Adet > 1'); ok(!r.ok); has(r.error, '`color` mı?');
  r = await run(wb, 'to Mart Satış D()'); ok(!r.ok); has(r.error, 'tırnak');
  r = await run(wb, 'choose A', {}); ok(!r.ok); has(r.error, 'arama değeri');
  r = await run(wb, ''); ok(!r.ok);
  eq(J(wb.toJSON()), before);
});

// =================== isCommand ===================
test('isCommand: doğru pozitif / yanlış pozitif tablosu', () => {
  const wb = base();
  const yes = ['new D()', 'D()', 'list rows 1:', 'del if D == 0', 'copy all to Yedek', 'append Sayfa2 choose A', 'move to Arsiv if Durum == "Bitti"', 'color red if D > 100',
    'D() sum', 'rows 5:15', 'if Adet > 5', 'new all', 'choose all', 'list C rows 1: wot A if D > 100', 'duplicate to Yedek', 'D() color green',
    'append Sayfa2 choose all -> D() -> color red if D > 500', 'sum Adet', 'list Ad, Fiyat', 'new D() wot A, B', 'to Sayfa2 if Adet > 3'];
  const no = ['Ahmet', '12,5', 'all', 'new', 'list', 'sum', '=SUM(A1:A3)', 'SUM(A1:A3)', 'TOPLA(A1)', 'Ahmet Yılmaz', 'to do', 'to be or not to be', 'if only',
    'new york', 'del Piero', 'move on', 'Count me in', 'Sum of money', 'color red', 'Renk mavi', 'list of names', 'Sil', 'Seç', '2026-11-28', '28.11.2026',
    '%20', 'Ödendi', 'Toplam: 500', 'Bitti.', 'Kalem (mavi)', 'def D(B): return B', '', '   ', "'new D()", '1.250,50 ₺', 'Ahmet()', 'yeni ürün', 'ara toplam', 'Copy'];
  for (const t of yes) ok(XCMD.isCommand(t, wb), 'komut sayılmalı: ' + t);
  for (const t of no) ok(!XCMD.isCommand(t, wb), 'komut SAYILMAMALI: ' + t);
  ok(XCMD.isCommand('Tutar()'), 'def bilgisi yoksa boş parantezli çağrı komut');
  ok(!XCMD.isCommand('VLOOKUP(A1)'), 'Excel fonksiyonu komut değil');
});

// =================== defToFormula eşdeğerliği ===================
test('defToFormula: çeviri biçimleri', () => {
  const wb = base();
  const f = src => XCMD.defToFormula(src, { wb, si: 0 });
  eq(f('def X(B, C): return B ** 2 // C % 3'), 'MOD(FLOOR((B2^2)/C2,1),3)');
  eq(f('def X(B): return round(B / 3, 2)'), 'ROUND(B2/3,2)');
  eq(f('def X(Ad): return Ad.upper() + "!"'), 'UPPER(A2)&"!"');
  eq(f('def X(Tarih): return "Evet" if Tarih == "2026-11-28" else "Hayır"'), 'IF(INT(F2)=DATE(2026,11,28),"Evet","Hayır")');
  eq(f('def X(Adet, Durum):\n    if Adet > 50 and Durum == "Aktif":\n        return "A"\n    elif not Adet > 5:\n        return "C"\n    return "B"'), 'IF(AND(B2>50,E2="Aktif"),"A",IF(NOT(B2>5),"C","B"))');
  eq(f('def X(Ad): return Ad.strip().lower()'), 'LOWER(TRIM(A2))');
  eq(f('def X(B, C):\n    t = B * C\n    return t + abs(B - C)'), '(B2*C2)+ABS(B2-C2)');
  eq(f('def X(Durum): return Durum in ["Aktif", "Bitti"]'), 'OR(E2="Aktif",E2="Bitti")');
  eq(f('def X(Ad): return len(Ad)'), 'LEN(A2)');
  eq(f('def X(Tarih): return year(Tarih) * 100 + month(Tarih)'), '(YEAR(F2)*100)+MONTH(F2)');
  eq(XCMD.defToFormula('UygunMu', { wb, si: 0, row: 4 }), 'IF(AND(E5="Aktif",B5>5),TRUE,FALSE)', 'satıra göreli');
  eq(f('def X(Ad): return Ad.lstrip()'), null, 'çevrilemeyen yöntem');
  eq(f('def X(B):\n    if B > 5:\n        y = 1\n    return y'), null, 'karmaşık yerel durum');
  eq(f('def X(Ad): return Bilinmeyen(Ad)'), null);
  eq(XCMD.defToFormula('def X(B, C): return B + C'), 'B2+C2', 'wb olmadan harflerle');
});
test('defToFormula eşdeğerliği: formül sonucu = yorumlayıcı sonucu (her satırda)', async () => {
  const defs = [
    'def X(B, C): return B + C * 2 - 1',
    'def X(B, C): return B / (C + 1)',
    'def X(B, C): return B ** 2 // (C + 1) % 7',
    'def X(B): return round(B / 7, 2)',
    'def X(Ad, Durum): return Ad + " " + Durum',
    'def X(Ad): return Ad.upper()',
    'def X(Durum): return Durum == "aktif"',
    'def X(Tarih): return Tarih == "2026-11-28"',
    'def X(Tarih): return "Eski" if Tarih < "27.11.2026" else "Yeni"',
    'def X(Adet, Durum):\n    if Adet >= 50:\n        return "Çok"\n    elif Durum == "Aktif" or Adet == 0:\n        return "Orta"\n    else:\n        return "Az"',
    'def X(B, C): return max(B, C) - min(B, C) + abs(B - 60)',
    'def X(Adet, Fiyat):\n    t = Adet * Fiyat\n    k = t * 0.2\n    return t + k',
    'def X(Durum): return Durum in ["Bitti", "Ödendi"]',
    'def X(Ad): return len(Ad) > 3 and not Ad.startswith("a")',
    'def X(Tarih): return day(Tarih) + month(Tarih) * 100',
    'def X(B): return int(B / 3)',
    'def X(Ad): return Ad.replace("a", "@")',
    'def X(B, C): return Y(B) * C\ndef Y(n): return n + 1'
  ];
  for (const src of defs) {
    const wb = base(); wb.code = src.replace('def X(', 'def Fx(') + '\ndef Wx(Ad): return Fx() if "a".lstrip() == "a" else 0';
    const fx = XCMD.defToFormula('Fx', { wb, si: 0 });
    ok(fx, 'çevrilmeli: ' + src);
    const r1 = await mustOk(wb, 'Wx()'); eq(r1.steps[0].mode, 'value', 'Wx yorumlayıcı ile');
    const r2 = await mustOk(wb, 'Fx()'); eq(r2.steps[0].mode, 'formula', 'X formül olarak yazılmalı: ' + src);
    for (let r = 1; r <= 6; r++) {
      const fr = XCMD.defToFormula('Fx', { wb, si: 0, row: r });
      ok(fr === XF.shiftFormula(fx, r - 1, 0), 'satıra göreli: ' + fr);
      const fv = XF.evaluate(XF.parse(fr), { model: wb, si: 0, r, c: 20 }); eq(wb.cell(0, r, 7).f, fr);
      const iv = wb.value(0, r, 6);
      const norm = v => v === '' ? null : typeof v === 'number' ? +v.toPrecision(12) : XF.isErr(v) ? 'ERR' : (typeof v === 'string' && v[0] === '#') ? 'ERR' : v;
      eq(norm(fv), norm(iv), `${src} — satır ${r + 1}`);
    }
  }
});
test('formül sonucu yorumlayıcıdan farklıysa değer yazımına düşer', async () => {
  const wb = mk({ S: [['A', 'B'], ['  x ', null], ['Y', null]] }, 'def B(A): return A.strip() == "x"');
  const r = await mustOk(wb, 'B()');
  eq(val(wb, 'B2'), true); eq(val(wb, 'B3'), false);
  const wb2 = mk({ S: [['A', 'B', 'C'], [null, null, 1], [2, null, 1]] }, 'def B(A): return A');
  const r2 = await mustOk(wb2, 'B()'); eq(r2.steps[0].mode, 'value'); eq(val(wb2, 'B2'), null);
});

// =================== fromSelection ===================
test('fromSelection: tam sütunlar → def, tek hücreler → sıkıştırılmış klasik formül', () => {
  const wb = base();
  const R = XF.MAXR - 1;
  let s = XCMD.fromSelection(wb, 0, [{ r1: 0, c1: 1, r2: R, c2: 1 }, { r1: 0, c1: 2, r2: R, c2: 2 }], 'sum');
  eq(s.def, 'def Toplam(Adet, Fiyat): return Adet + Fiyat'); eq(s.target.col, 'G'); eq(s.command, 'Toplam()');
  s = XCMD.fromSelection(wb, 0, [{ r1: 1, c1: 1, r2: 6, c2: 2 }], 'product'); eq(s.def, 'def Çarpım(Adet, Fiyat): return Adet * Fiyat');
  s = XCMD.fromSelection(wb, 0, [{ r1: 1, c1: 1, r2: 1, c2: 1 }, { r1: 4, c1: 2, r2: 4, c2: 2 }, { r1: 6, c1: 3, r2: 6, c2: 3 }], 'sum');
  eq(s.formula, 'SUM(B2,C5,D7)');
  s = XCMD.fromSelection(wb, 0, [2, 3, 4, 5].map(r => ({ r1: r, c1: 1, r2: r, c2: 1 })).concat([{ r1: 1, c1: 2, r2: 1, c2: 2 }]), 'avg');
  eq(s.formula, 'AVERAGE(B3:B6,C2)');
  s = XCMD.fromSelection(wb, 0, [{ r1: 1, c1: 1, r2: 3, c2: 1 }], 'max'); eq(s.formula, 'MAX(B2:B4)'); eq(s.target.addr, 'B8');
  s = XCMD.fromSelection(wb, 0, [{ r1: 1, c1: 0, r2: 1, c2: 0 }, { r1: 1, c1: 4, r2: 1, c2: 4 }], 'concat'); eq(s.formula, 'TEXTJOIN(" ",TRUE,A2,E2)'); eq(s.target.addr, 'G2');
  s = XCMD.fromSelection(wb, 0, [{ r1: 0, c1: 0, r2: R, c2: 0 }, { r1: 0, c1: 3, r2: R, c2: 3 }], 'new'); eq(s.command, 'new all only Ad, Sonuç');
  const op = XCMD.options(wb, 0, [{ r1: 1, c1: 1, r2: 3, c2: 1 }]);
  ok(op.length >= 7); has(op.find(o => o.kind === 'sum').preview, '90');
  ok(XCMD.isCommand(XCMD.fromSelection(wb, 0, [{ r1: 2, c1: 0, r2: 3, c2: 1 }], 'new').command, wb));
});

test('metin + sayı: birleştirme ("Adet: " + Adet), iki sayı toplam, iki metin birleşik; formül eşdeğer', async () => {
  const wb = mk({ S: [['Ad', 'Adet', 'Fiyat', 'Kod', 'Tarih'], ['Ali', 5, 2.5, '12', D('2026-11-28')], ['Can', null, 4, '7', D('2026-01-05')], ['Ece', 3, null, 'x', null]] },
    'def Etiket(Adet): return "Adet: " + Adet\ndef Toplam(Adet, Fiyat): return Adet + Fiyat\ndef Ikili(Ad, Kod): return Ad + Kod\ndef Bir(Adet, Fiyat): return str(Adet) + " " + str(Fiyat)\ndef Gun(Tarih): return datestr(Tarih) + " / " + Ad\ndef Sayisal(Kod, Adet): return Kod + Adet');
  let r = await mustOk(wb, 'Etiket()'); eq(r.steps[0].mode, 'formula'); eq([val(wb, 'F2'), val(wb, 'F3'), val(wb, 'F4')], ['Adet: 5', 'Adet: ', 'Adet: 3']);
  r = await mustOk(wb, 'Toplam()'); eq(r.steps[0].mode, 'formula'); eq([val(wb, 'G2'), val(wb, 'G3'), val(wb, 'G4')], [7.5, 4, 3]);
  await mustOk(wb, 'Ikili()'); eq(val(wb, 'H2'), 'Ali12');
  r = await mustOk(wb, 'Bir()'); eq(r.steps[0].mode, 'formula'); eq([val(wb, 'I2'), val(wb, 'I3')], ['5 2,5', ' 4']);
  r = await mustOk(wb, 'Gun()'); eq(r.steps[0].mode, 'formula'); eq([val(wb, 'J2'), val(wb, 'J3'), val(wb, 'J4')], ['28.11.2026 / Ali', '05.01.2026 / Can', ' / Ece']);
  r = await mustOk(wb, 'Sayisal()'); eq([val(wb, 'K2'), val(wb, 'K4')], [17, 'x3'], 'sayı görünümlü metin + sayı = toplam');
  for (let c = 5; c <= 10; c++) for (let rr = 1; rr <= 3; rr++) ok(!XF.isErr(wb.value(0, rr, c)), XF.addr(rr, c) + ' hata');
});
test('options(): bütün türler; sayı, metin, tarih, karışık, boş sütun; tam sütun ve tek hücre seçimi — hiç hata yok', async () => {
  const mkS = () => mk({ Sayfa1: [['Ad', 'Adet', 'Tarih', 'Karışık', 'Boş', 'Fiyat'],
    ['Ali', 5, D('2026-11-28'), 5, null, 2.5], ['Veli', null, D('2026-11-20'), 'x', null, 4], ['Ece', 3, null, null, null, 10], ['Can', 0, D('2026-01-01'), 7, null, 1]] });
  const R = XF.MAXR - 1, full = c => ({ r1: 0, c1: c, r2: R, c2: c }), one = (r, c) => ({ r1: r, c1: c, r2: r, c2: c });
  const sels = [[full(0)], [full(1)], [full(2)], [full(3)], [full(4)], [full(1), full(5)], [full(0), full(1)], [full(1), full(2)], [full(0), full(2), full(3)], [0, 1, 2, 3, 4, 5].map(full),
    [one(1, 0)], [one(1, 1), one(3, 5)], [one(1, 0), one(2, 1)], [one(1, 2), one(4, 2)], [one(2, 3), one(1, 3)], [one(1, 4)], [{ r1: 1, c1: 0, r2: 4, c2: 5 }], [{ r1: 1, c1: 1, r2: 4, c2: 1 }]];
  const isBad = v => XF.isErr(v) || (typeof v === 'string' && /^#(VALUE!|NAME\?|DIV\/0!|REF!|N\/A|NUM!|DÖNGÜ!)/.test(v));
  let checked = 0;
  for (const sel of sels) {
    const kinds = XCMD.options(mkS(), 0, sel);
    ok(kinds.some(k => k.kind === 'def') && kinds.some(k => k.kind === 'concat') && kinds.some(k => k.kind === 'count'), 'temel türler var');
    for (const o of kinds) {
      const s = o.suggestion, tag = `${o.kind} ${J(sel)}`;
      ok(!/#(VALUE|NAME|DIV|REF|N\/A|NUM)/.test(o.preview), 'önizleme hatalı: ' + tag + ' → ' + o.preview);
      const wb = mkS();
      if (s.formula) { const v = XF.evaluate(XF.parse(s.formula), { model: wb, si: 0, r: s.target.r, c: s.target.c }); ok(!isBad(XF.isRng(v) ? v.get(0, 0) : v), tag + ' = ' + s.formula + ' → ' + String(v)); }
      else if (s.def) {
        wb.code = s.def; const r = await run(wb, s.command); ok(r.ok, tag + ': ' + r.error);
        for (const row of XCMD.table(wb, 0).rows) ok(!isBad(wb.value(0, row, s.target.c)), `${tag}: ${s.def} → satır ${row + 1}: ${wb.value(0, row, s.target.c)}`);
      } else { const r = await run(wb, s.command); ok(r.ok, tag + ': ' + r.error); const ti = wb.sheetIndex(r.newSheet); wb.forEachFormula(() => { }); for (const [, c] of wb.sheets[ti].cells) ok(!isBad(c.v), tag); }
      checked++;
    }
  }
  ok(checked > 100, 'denenen öneri sayısı ' + checked);
  // metin sütunu sayısal özete girmez; yalnız metin seçiliyse sayısal öneri yok
  const w = mkS();
  eq(XCMD.fromSelection(w, 0, [full(0), full(1)], 'sum').def, 'def Toplam(Adet): return Adet');
  eq(XCMD.fromSelection(w, 0, [full(0)], 'sum'), null);
  eq(XCMD.fromSelection(w, 0, [full(1), full(2)], 'concat').def, 'def Birleşik(Adet, Tarih): return str(Adet) + " " + datestr(Tarih)');
  eq(XCMD.fromSelection(w, 0, [full(1), full(3)], 'avg').def, 'def Ortalama(Adet, Karışık): return avg(Adet, Karışık)');
  eq(XCMD.fromSelection(w, 0, [one(1, 0), one(1, 1), one(3, 1)], 'sum').formula, 'SUM(B2,B4)');
});

// =================== örnek kitap, kartlar, kalıcılık ===================
test('sample(): TR/EN formüller hatasız; def\'ler örnek tabloda çalışır', async () => {
  const wb = XCMD.sample();
  eq(wb.sheets.map(s => s.name), ['Sayfa1', 'Sayfa2', 'Arsiv']);
  const T = XCMD.table(wb, 0); eq(T.rows.length, 14); eq(T.cols.map(c => c.header), ['Ürün', 'Müşteri', 'Tarih', 'Adet', 'Fiyat', 'Tutar', 'KDV', 'Net', 'Durum']);
  let n = 0;
  wb.forEachFormula((s, r, c) => { const v = wb.value(s, r, c); n++; ok(!XF.isErr(v), `${wb.sheets[s].name}!${XF.addr(r, c)} = ${v && v.code} (${wb.cell(s, r, c).f})`); });
  ok(n >= 25, 'formül sayısı ' + n);
  eq(val(wb, 'N2'), val(wb, 'N3')); eq(val(wb, 'N8'), 'Kırtasiye'); eq(val(wb, 'N9'), 'Kırtasiye'); eq(val(wb, 'N12'), 3); eq(val(wb, 'N13'), 'Klavye');
  ok(Object.values(XCMD.parseDefs(wb.code).defs).length === 5 && XCMD.parseDefs(wb.code).errors.length === 0);
  const tarih28 = []; for (const r of T.rows) if (wb.display(0, r, 2) === '28.11.2026') tarih28.push(r); ok(tarih28.length >= 2);
  await mustOk(wb, 'KDV()'); eq(fml(wb, 'G2'), 'F2*0.2'); eq(val(wb, 'G2'), 300);
  await mustOk(wb, 'H()'); eq(fml(wb, 'H2'), '(D2*E2)*0.9');
  const r = await mustOk(wb, 'list if UygunMu()'); eq(r.list.rowNumbers, [2, 6, 9]);
  for (const k of XCMD.CARDS.filter(c => c.kind === 'command')) ok(XCMD.parse(k.template).errors.length === 0, 'kart sözdizimi: ' + k.template);
});
test('CARDS: kategoriler eksiksiz, TR adlar XF.FN\'den, örnekler örnek kitapta çalışır', async () => {
  const cats = new Set(XCMD.CARDS.map(c => c.cat));
  for (const c of ['Klasik formüller', 'Fonksiyon (def)', 'Aktarma', 'Satır seçimi', 'Arama', 'Koşul ve işlem', 'Özet', 'Zincir']) ok(cats.has(c), 'kategori: ' + c);
  const titles = XCMD.CARDS.map(c => c.title).join(' | ');
  for (const t of ['TOPLA / SUM', 'ORTALAMA / AVERAGE', 'EĞER / IF', 'DÜŞEYARA / VLOOKUP', 'EĞERSAY / COUNTIF', 'ETOPLA / SUMIF', 'MAK / MAX', 'MİN / MIN', 'YUVARLA / ROUND', 'BİRLEŞTİR', 'BUGÜN / TODAY', 'EĞERHATA / IFERROR', 'ÇAPRAZARA / XLOOKUP', 'İNDİS+KAÇINCI']) has(titles, t);
  for (const c of XCMD.CARDS) ok(c.id && c.title && c.desc && c.example && c.template && ['formula', 'command', 'def', 'word'].includes(c.kind), 'kart alanları: ' + c.id);
  const wb = XCMD.sample();
  for (const c of XCMD.CARDS.filter(c => c.kind === 'formula')) { const v = XF.evaluate(XF.parse(XF.toStore(c.template.slice(1))), { model: wb, si: 0, r: 20, c: 20 }); ok(!(XF.isErr(v) && v.code === '#NAME?'), c.id + ' #NAME?'); }
  for (const c of XCMD.CARDS.filter(c => c.kind === 'def')) eq(XCMD.parseDefs(wb.code + '\n' + c.template).errors.filter(e => !/iki kez/.test(e.msg)), [], c.id);
  wb.code += '\n' + XCMD.CARDS.filter(c => c.kind === 'def' && !/def (Tutar|KDV|UygunMu|H|Ortalama)\(/.test(c.template)).map(c => c.template).join('\n') + '\ndef Buyuk(x): return x.upper()\n';
  for (const c of XCMD.CARDS.filter(c => c.kind === 'command')) {
    const w2 = XCMD.sample(); w2.code = wb.code; w2.sheets.push(new XM.Sheet('Rapor'));
    const r = await run(w2, c.template, { chooseTerm: 'Kalem', pick: async () => [1, 2], pickImage: async () => [{ data: 'data:image/png;base64,iVBORw0KGgo=', ext: 'png', w: 4, h: 4 }], confirm: async () => true, active: /\b(here|buraya|burada)\b/.test(c.template) ? { r: 40, c: 20 } : undefined });
    ok(r.ok, `kart çalışmalı: ${c.template} → ${r.error}`);
  }
});
test('toJSON / fromJSON: code korunur; eski JSON\'da code yoksa ""', () => {
  const wb = XCMD.sample(); const o = JSON.parse(JSON.stringify(wb.toJSON()));
  const w2 = XM.Workbook.fromJSON(o); eq(w2.code, wb.code);
  delete o.code; eq(XM.Workbook.fromJSON(o).code, '');
  eq(new XM.Workbook().code, '');
});

// =================== kullanıcı isteğindeki örnek komutlar (birebir) ===================
test('istek örnekleri birebir', async () => {
  const cases = [
    ['D()', {}], ['Toplam()', {}],
    ['new D()', {}], ['new D() all', {}], ['new D() wot A, B', {}], ['new D() only A, D', {}],
    ['to SayfaAdi D()', {}], ['copy all to SayfaAdi', {}],
    ['D() color red if D > 100', {}], ['del if D == 0', {}], ['move to Arsiv if Durum == "Bitti"', {}],
    ['list rows 1: wot A if D > 50', {}], ['list C rows 1: wot A if D > 100 and Durum == "Aktif"', {}],
    ['D() sum', {}], ['D() avg', {}], ['D() count', {}],
    ['new D() rows 2: wot A, B if D > 50 and Tarih == "2026-11-28" color green', {}],
    ['append Sayfa2 choose A', { chooseTerm: 'Kalem' }], ['append Sayfa2 choose all', { chooseTerm: 'Elektronik' }],
    ['append Sayfa2 choose all -> D() -> color red if D > 500', { chooseTerm: 'Elektronik' }]
  ];
  for (const [c, o] of cases) { const wb = base(); const r = await run(wb, c, o); ok(r.ok, c + ' → ' + r.error); }
  for (const c of ['F() choose A and B', 'F() choose all', 'F() choose all if UygunMu()']) { const wb = chooseFixture(); const r = await run(wb, c, { chooseTerm: 'Ali' }); ok(r.ok, c + ' → ' + r.error); }
  // zincir sonucu: eklenen elektronik satırlar, D hesaplandı, 500 üstü kırmızı
  const wb = base();
  const r = await mustOk(wb, 'append Sayfa2 choose all -> D() -> color red if D > 500', { chooseTerm: 'Elektronik' });
  eq(grid(wb, 'Sayfa1').slice(7).map(x => [x[0], x[3]]), [['Kulaklık', '901'], ['Klavye', '1251']]);
  eq(val(wb, 'D2'), null, 'zincir yalnız eklenen satırlarda'); eq(bg(wb, 'D8'), '#ffc7ce'); eq(bg(wb, 'A8'), '#ffc7ce', 'fonksiyonsuz adımda satırın tamamı'); eq(bg(wb, 'A2'), null);
  eq(r.steps.map(s => s.kind), ['append', 'run', 'color']);
  const wb2 = base(); await mustOk(wb2, 'D() color red if D > 100');
  eq(bg(wb2, 'D6'), '#ffc7ce'); eq(bg(wb2, 'D3'), null);
});

// =================== boru hattı: kaynak → süzgeç → hedef ===================
// A Puan · B Ad · C Fiyat · D Not (boş başlıklı değil: "Not") — E ve sağı boş
function pipeFx(extra) {
  return mk(Object.assign({
    Sayfa1: [['Puan', 'Ad', 'Fiyat', 'Not'], [60, 'Ali', 5, null], [40, 'Veli', 40, null], [70, 'Ayşe', 20, 'x'], [55, 'Can', 1, null], [10, 'Ece', 8, null]],
    Sayfa2: [['Ürün', 'Kategori'], ['Kalem', 'Kırtasiye']]
  }, extra || {}), 'def Buyut(x): return x.upper()\ndef Iki(Puan): return Puan * 2');
}
const colVals = (wb, L, r1, r2, sheet) => { const out = []; for (let r = r1; r <= r2; r++) out.push(val(wb, L + r, sheet)); return out; };
test('kullanıcının örneği birebir: list A choose 1,3 append to E name GEREKLİ', async () => {
  const wb = pipeFx(); const n0 = wb.undoS.length, before = J(wb.toJSON());
  const r = await mustOk(wb, 'list A choose 1,3 append to E name GEREKLİ');
  eq(val(wb, 'E1'), 'GEREKLİ'); eq(colVals(wb, 'E', 2, 4), [60, 70, null]);
  has(r.messages.join(' '), 'E sütununa'); has(r.messages.join(' '), 'eklendi');
  eq(r.steps[0].kind, 'write'); eq(r.steps[0].range, 'E2:E3');
  eq(wb.undoS.length, n0 + 1, 'tek geri alma adımı'); ok(wb.undo()); eq(J(wb.toJSON()), before, 'geri al');
  // ikinci kez append: altına eklenir, başlık aynı kalır
  await mustOk(wb, 'list A choose 1,3 append to E name GEREKLİ'); await mustOk(wb, 'list A choose 2 append to E name GEREKLİ');
  eq(colVals(wb, 'E', 1, 5), ['GEREKLİ', 60, 70, 40, null]);
  // Türkçe sözcüklerle aynı iş
  const w2 = pipeFx(); await mustOk(w2, 'listele A seç 1,3 ekle to E ad GEREKLİ'); eq(colVals(w2, 'E', 1, 3), ['GEREKLİ', 60, 70]);
});
test('choose sıra numarası (sonucun sırası) ile rows (sayfa satırı) farkı; first/last/aralık; 9 > sonuç', async () => {
  let wb = pipeFx(); await mustOk(wb, 'list A rows 3:5 choose 1 to F'); eq(val(wb, 'F2'), 40, 'rows 3:5 → 3. satır ilk öğe');
  wb = pipeFx(); await mustOk(wb, 'list A choose 3 to F'); eq(val(wb, 'F2'), 70);
  wb = pipeFx(); await mustOk(wb, 'list A if Puan > 50 choose 2 to F'); eq(val(wb, 'F2'), 70, 'koşuldan sonraki sıra');
  wb = pipeFx(); await mustOk(wb, 'list B choose first 2 to F'); eq(colVals(wb, 'F', 2, 4), ['Ali', 'Veli', null]);
  wb = pipeFx(); await mustOk(wb, 'list B choose last 2 to F'); eq(colVals(wb, 'F', 2, 3), ['Can', 'Ece']);
  wb = pipeFx(); await mustOk(wb, 'list B choose 2:4 to F'); eq(colVals(wb, 'F', 2, 5), ['Veli', 'Ayşe', 'Can', null]);
  wb = pipeFx(); const before = J(wb.toJSON());
  let r = await run(wb, 'list A choose 9 to F'); ok(!r.ok); has(r.error, '9. öğe yok'); has(r.error, '1–5');
  r = await mustOk(wb, 'list A choose 2, 9 to F'); has(r.messages.join(' '), '9. öğe yok'); eq(val(wb, 'F2'), 40);
  wb = pipeFx(); r = await mustOk(wb, 'list A if Puan > 1000 to F'); has(r.messages.join(' '), 'hiçbir şey yazılmadı'); eq(J(wb.toJSON()), before, 'boş sonuç yazmaz');
});
test('hedef türleri: to E · to Başlık · to E5 · to Sayfa2!E · to Sayfa2!E5 · to Sayfa2 · açık yazım · yeni sayfa', async () => {
  let wb = pipeFx(); await mustOk(wb, 'list B to E'); eq(colVals(wb, 'E', 1, 2), ['Ad', 'Ali'], 'boş başlığa kaynak başlığı');
  wb = pipeFx(); await mustOk(wb, 'list B to Not', { overwrite: true }); eq(colVals(wb, 'D', 1, 3), ['Not', 'Ali', 'Veli'], 'başlık adıyla sütun');
  wb = pipeFx(); let r = await mustOk(wb, 'list B choose 1,2 to G5'); eq(colVals(wb, 'G', 4, 7), [null, 'Ali', 'Veli', null]); has(r.messages.join(' '), "G5'ten aşağı 2 değer");
  wb = pipeFx(); await mustOk(wb, 'list B choose 1,2 to G5 name Kişi'); eq(colVals(wb, 'G', 5, 7), ['Kişi', 'Ali', 'Veli']);
  wb = pipeFx(); await mustOk(wb, 'list B choose 1 to Sayfa2!D'); eq(val(wb, 'D1', 'Sayfa2'), 'Ad'); eq(val(wb, 'D2', 'Sayfa2'), 'Ali');
  wb = pipeFx(); await mustOk(wb, 'list B choose 1 append to Sayfa2!B'); eq(colVals(wb, 'B', 1, 3, 'Sayfa2'), ['Kategori', 'Kırtasiye', 'Ali']);
  wb = pipeFx(); await mustOk(wb, 'list B choose 1,2 to Sayfa2!E5 name Kişi'); eq(colVals(wb, 'E', 5, 7, 'Sayfa2'), ['Kişi', 'Ali', 'Veli']);
  wb = pipeFx(); await mustOk(wb, 'list B to Sayfa2'); eq(val(wb, 'C1', 'Sayfa2'), null, 'Ad başlığı eşleşmez'); // eşleşen başlık yoksa konuma göre
  wb = pipeFx(); r = await mustOk(wb, 'list B to sheet Rapor'); eq(val(wb, 'A1', 'Rapor'), 'Ad'); eq(val(wb, 'A2', 'Rapor'), 'Ali');
  wb = pipeFx(); await mustOk(wb, 'list B to cell H3'); eq(val(wb, 'H3'), 'Ali');
  wb = pipeFx(); await mustOk(wb, 'list B to column Yeni_Sütun'); eq(val(wb, 'E1'), 'Yeni Sütun'); eq(val(wb, 'E2'), 'Ali');
  wb = pipeFx(); r = await run(wb, 'list B to Sayfa3!E'); ok(!r.ok); has(r.error, '«Sayfa3» sayfası yok; `Sayfa');
  wb = pipeFx(); await mustOk(wb, 'list B choose 1 to Özet!B2'); eq(val(wb, 'B2', 'Özet'), 'Ali', 'yakın adı olmayan sayfa açılır');
  wb = pipeFx(); r = await mustOk(wb, 'new list B choose 1,3 name Kişiler'); eq(r.activate, 'Sonuç'); eq(grid(wb, 'Sonuç'), [['Kişiler'], ['Ali'], ['Ayşe']]);
  // to E: hem "E" sayfası hem E sütunu → sayfa kazanır, ipucu
  wb = pipeFx({ E: [] }); r = await mustOk(wb, 'list B choose 1 to E'); eq(val(wb, 'A2', 'E'), 'Ali'); has(r.messages.join(' '), 'to column E');
  wb = pipeFx({ E: [] }); await mustOk(wb, 'list B choose 1 to column E'); eq(val(wb, 'E2'), 'Ali');
});
test('üzerine yazma: onay gerekli / reddedilir / onaylanır; append onay istemez; hedef = kaynak sütun', async () => {
  let wb = pipeFx(); const before = J(wb.toJSON());
  let r = await run(wb, 'list B to C'); ok(!r.ok && r.needConfirm, 'onaysız yazmaz'); has(r.error, '5 dolu hücrenin üzerine'); has(r.error, 'append to C'); eq(J(wb.toJSON()), before);
  let asked = null; r = await run(wb, 'list B to C', { confirm: async i => { asked = i; return false; } }); ok(!r.ok && r.cancelled); eq(asked.count, 5); eq(J(wb.toJSON()), before);
  r = await mustOk(wb, 'list B to C', { confirm: async () => true }); eq(val(wb, 'C2'), 'Ali'); has(r.messages.join(' '), 'dolu hücrenin üzerine yazıldı');
  wb = pipeFx(); r = await mustOk(wb, 'list B append to C'); eq(colVals(wb, 'C', 6, 8), [8, 'Ali', 'Veli'], 'append sona ekler, onay yok');
  wb = pipeFx(); await mustOk(wb, 'list A sort A to A', { overwrite: true }); eq(colVals(wb, 'A', 2, 6), [10, 40, 55, 60, 70], 'hedef = kaynak: önce okunur sonra yazılır');
});
test('name kuralları: append + farklı başlık değişmez; append yok → yazılır; çok sütun; az ad; fazla ad hata; çok sözcüklü ad', async () => {
  let wb = pipeFx(); let r = await mustOk(wb, 'list B choose 1 append to Not name Gerekli'); eq(val(wb, 'D1'), 'Not'); has(r.messages.join(' '), 'değiştirilmedi');
  wb = pipeFx(); await mustOk(wb, 'list B choose 1 to Not name Gerekli', { overwrite: true }); eq(val(wb, 'D1'), 'Gerekli');
  wb = pipeFx(); await mustOk(wb, 'list A, C to F name X, Y'); eq([val(wb, 'F1'), val(wb, 'G1'), val(wb, 'G2')], ['X', 'Y', 5]);
  wb = pipeFx(); await mustOk(wb, 'list A, C to F name X'); eq([val(wb, 'F1'), val(wb, 'G1')], ['X', 'Fiyat'], 'eksik ad: kaynak başlığı');
  wb = pipeFx(); r = await run(wb, 'list A to F name X, Y'); ok(!r.ok); has(r.error, '2 başlık');
  wb = pipeFx(); await mustOk(wb, 'list A to F name Dikkatli OL'); eq(val(wb, 'F1'), 'Dikkatli OL');
  wb = pipeFx(); await mustOk(wb, 'list A, C to F name Ad Bir, Ad İki'); eq([val(wb, 'F1'), val(wb, 'G1')], ['Ad Bir', 'Ad İki']);
  wb = pipeFx(); await mustOk(wb, 'list A to F name "Renk to"'); eq(val(wb, 'F1'), 'Renk to');
  // başlık stili komşudan
  wb = pipeFx(); cell(wb, 'D1').s = { b: true, bg: '#e8f0fe' }; await mustOk(wb, 'list A to E name X'); eq(cell(wb, 'E1').s.bg, '#e8f0fe');
  // kaynaksız name: sondaki gerçek sütunlar kaynak (append to E name Gerekli A, C if …)
  wb = pipeFx(); await mustOk(wb, 'append to E name Gerekli A, C if Puan > 50'); eq([val(wb, 'E1'), val(wb, 'F1')], ['Gerekli', 'Fiyat']); eq(colVals(wb, 'E', 2, 5), [60, 70, 55, null]); eq(colVals(wb, 'F', 2, 4), [5, 20, 1]);
});
test('iki parçalı hedef: to Sayfa2 to F = to Sayfa2!F (kullanıcı 30.11); koşul / renk / hesap / fonksiyon / rule / sort ile birleşir', async () => {
  const col = (wb, c, n) => { const o = []; for (let r = 1; r <= n; r++) o.push(val(wb, c + r, 'Sayfa2')); return o; };
  const ALL = ['Ürün', 'Ali', 'Veli', 'Ayşe', 'Fatma', 'Can', 'Ece'];
  // aynı hedefin bütün yazımları
  for (const tg of ['to Sayfa2 to F', 'to F to Sayfa2', 'to Sayfa2 F', 'to F in Sayfa2', 'to F on sheet Sayfa2', 'to sheet Sayfa2 column F', 'to column F sheet Sayfa2', 'to Sayfa2 to F1', 'to Sayfa2 cell F1', 'to Sayfa2!F']) {
    for (const head of ['list A get them ', 'list A then get them ', 'list A ', 'list A send them ', 'list A copy them ']) {
      const wb = base(), cmd = head + tg + ' name Ürün';
      await mustOk(wb, cmd); eq(col(wb, 'F', 7), ALL, cmd); eq([val(wb, 'F1'), val(wb, 'G1'), val(wb, 'A2')], ['Tarih', null, 'Ali'], cmd + ' (etkin sayfa değişmemeli)');
    }
  }
  // koşul + matematik fonksiyonu + renk + çok sütun + çok başlık
  let wb = base(); await mustOk(wb, 'list A, B if sqrt(B) > 5 and C < 30 get them to Sayfa2 to F name Ürün, Adet color green');
  eq(col(wb, 'F', 4), ['Ürün', 'Ayşe', 'Can', null]); eq(col(wb, 'G', 3), ['Adet', 50, 100]); ok(bg(wb, 'F2', 'Sayfa2') && bg(wb, 'G3', 'Sayfa2'), 'yazılan hücreler boyanmalı'); eq(bg(wb, 'A4'), null);
  // önce tabloyu boya, sonra gönder
  wb = base(); await mustOk(wb, 'list A if B > 20 make color green get them to Sayfa2 to F name Ürün');
  eq(col(wb, 'F', 5), ['Ürün', 'Veli', 'Ayşe', 'Can', null]); ok(bg(wb, 'A3') && !bg(wb, 'A2'), 'tabloda uyan satırlar boyanmalı');
  // hesap · def fonksiyonu · özet · sıralama · ilk N
  wb = base(); await mustOk(wb, 'B*C get them to Sayfa2 to F name Tutar'); eq(col(wb, 'F', 4), ['Tutar', 50, 1200, 1000]);
  wb = base(); await mustOk(wb, 'list Toplam() get them to Sayfa2 to F5'); ok(val(wb, 'F5', 'Sayfa2') != null, 'fonksiyon sonucu gönderilmeli');
  wb = base(); await mustOk(wb, 'sum B get them to Sayfa2 to F1'); eq(val(wb, 'F1', 'Sayfa2'), 197);
  wb = base(); await mustOk(wb, 'list A get them to Sayfa2 to F name Ürün sort A'); eq(col(wb, 'F', 3), ['Ürün', 'Ali', 'Ayşe']);
  wb = base(); await mustOk(wb, 'list A top 2 B get them to Sayfa2 to F name Ürün'); eq(col(wb, 'F', 4), ['Ürün', 'Can', 'Ayşe', null]);
  // rule: gönderilen hücrelere canlı kural
  wb = base(); await mustOk(wb, 'list B get them to Sayfa2 to F name Adet then rule it > 20 color red');
  const cf = wb.sheets[wb.sheetIndex('Sayfa2')].cf || []; eq(cf.length, 1); eq([cf[0].range.c1, cf[0].range.r1, cf[0].range.r2], [5, 1, 6]);
  // başlık adıyla sütun (hangisi sayfa: var olan sayfa adından anlaşılır) · yeni başlık · değer listesi · taşıma
  wb = base(); await mustOk(wb, 'list A to Sayfa2 to Yeni'); eq(col(wb, 'E', 3), ['Yeni', 'Ali', 'Veli']);
  wb = base(); await mustOk(wb, 'list A to Yeni to Sayfa2'); eq(col(wb, 'E', 3), ['Yeni', 'Ali', 'Veli']);
  wb = base(); await mustOk(wb, 'add 1,2,3 to Sayfa2 to F'); eq(col(wb, 'F', 4).filter(x => x != null), [1, 2, 3]);
  wb = base(); await mustOk(wb, 'list A move them to Sayfa2 to F name Ürün'); eq(col(wb, 'F', 3), ['Ürün', 'Ali', 'Veli']); eq(val(wb, 'A2'), null);
  ok(XCMD.isCommand('list A get them to Sayfa2 to F name Ürün', base()), 'isCommand tanımalı');
  // belirsiz / hatalı yazım açık hata verir, sayfa açmaz
  for (const bad of ['list A to K L', 'list A to K to L', 'list A to Sayfa2 to F to G']) { wb = base(); const r = await run(wb, bad); ok(!r.ok, bad + ' hata vermeli'); eq(wb.sheets.length, 3, bad); }
});
test('veri çubuğu ve renk ölçeği renkli yazılır: rule B bar blue · bar green solid · scale blue · scale white blue · reverse (kullanıcı 30.11)', async () => {
  const cf0 = wb => (wb.sheets[wb.active].cf || [])[0];
  let wb = base(); await mustOk(wb, 'rule B bar blue'); eq([cf0(wb).type, cf0(wb).color, !!cf0(wb).solid], ['bar', '#4f8ef7', false]);
  eq(wb.cfStyle(wb.active, 5, 1), { bar: 1, barColor: '#4f8ef7', barSolid: 0 }); eq(wb.cfStyle(wb.active, 3, 1).bar, 0.5);
  wb = base(); await mustOk(wb, 'rule B bar color blue'); eq(cf0(wb).color, '#4f8ef7', 'soluk dolgu rengi değil, çubuk rengi');
  wb = base(); await mustOk(wb, 'rule B bar green solid'); eq([cf0(wb).color, cf0(wb).solid], ['#63c384', true]); eq(wb.cfStyle(wb.active, 5, 1).barSolid, 1);
  wb = base(); await mustOk(wb, 'rule B bar #2563eb'); eq(cf0(wb).color, '#2563eb');
  wb = base(); await mustOk(wb, 'rule B bar'); eq(cf0(wb).color, '#4f8ef7');
  for (const bad of ['rule B bar blue red', 'rule B bar banana', 'rule B scale banana', 'rule B scale red blue green pink']) { wb = base(); ok(!(await run(wb, bad)).ok, bad + ' hata vermeli'); }
  wb = base(); await mustOk(wb, 'rule B scale blue'); eq([cf0(wb).c1, cf0(wb).c2, cf0(wb).c3], ['#ffffff', null, '#5a8ac6']);
  eq([wb.cfStyle(wb.active, 4, 1).bg, wb.cfStyle(wb.active, 5, 1).bg, wb.cfStyle(wb.active, 3, 1).bg], ['#ffffff', '#5a8ac6', '#adc5e3'], 'iki renkli ölçekte ortada sarı olmaz');
  wb = base(); await mustOk(wb, 'rule B scale white green'); eq([cf0(wb).c1, cf0(wb).c2, cf0(wb).c3], ['#ffffff', null, '#63be7b']);
  wb = base(); await mustOk(wb, 'rule B scale blue reverse'); eq([cf0(wb).c1, cf0(wb).c3], ['#5a8ac6', '#ffffff']);
  wb = base(); await mustOk(wb, 'rule B scale'); eq([cf0(wb).c1, cf0(wb).c2, cf0(wb).c3], ['#f8696b', '#ffeb84', '#63be7b']);
  wb = base(); await mustOk(wb, 'rule B scale reverse'); eq([cf0(wb).c1, cf0(wb).c3], ['#63be7b', '#f8696b']);
  // emir gibi yazım: make bar A color green (kullanıcı 30.11) → rule A bar green
  for (const [cmd, type, color, c] of [['make bar B color green', 'bar', '#63c384', 1], ['bar B green', 'bar', '#63c384', 1], ['B bar green solid', 'bar', '#63c384', 1], ['make a bar for B', 'bar', '#4f8ef7', 1],
    ['make bar Adet color green', 'bar', '#63c384', 1], ['make bar C color blue', 'bar', '#4f8ef7', 2], ['make scale B blue', 'scale', null, 1], ['scale B blue', 'scale', null, 1], ['B scale', 'scale', null, 1]]) {
    wb = base(); await mustOk(wb, cmd); eq([cf0(wb).type, cf0(wb).color || null, cf0(wb).range.c1], [type, color, c], cmd); ok(XCMD.isCommand(cmd, base()), cmd + ' komut sayılmalı');
  }
  wb = base(); await mustOk(wb, 'make bar B color green then make scale C blue'); eq((wb.sheets[wb.active].cf || []).map(x => x.type), ['bar', 'scale']);
  wb = base(); await mustOk(wb, 'list B to K name X and make bar it green'); eq([cf0(wb).type, cf0(wb).range.c1], ['bar', 10]);
  ok(!XCMD.isCommand('Snack bar menu', base()), 'düz metin komut sayılmamalı');
  // başka sayfaya gönderilen listeye çubuk
  wb = base(); await mustOk(wb, 'list B if B > 20 get them to Sayfa2 to F name Adet then rule it bar green');
  const s2 = wb.sheetIndex('Sayfa2'); eq(wb.cfStyle(s2, 3, 5), { bar: 1, barColor: '#63c384', barSolid: 0 });
});
test('çubuk / ölçek birden çok hedefe: make G8,H8,I8 bar green · ayrı duran hücreler tek küme · sütunlar ayrı ayrı (kullanıcı 30.11)', async () => {
  const mk3 = () => base({ Sayfa1: [['Ad', 'Adet', 'Fiyat', 'Sonuç', 'Durum', 'Tarih'], ['Ali', 10, 5], ['Veli', 30, 40], ['Ayşe', 50, 20], ['Fatma', 0, 0], ['Can', 100, 1], ['Ece', 7, 8], [null, null, null, null, null, null, 100, 250, 400]] });
  const cfs = wb => wb.sheets[wb.active].cf || [], rg = x => XF.addr(x.range.r1, x.range.c1) + ':' + XF.addr(x.range.r2, x.range.c2);
  for (const cmd of ['make G8,H8,I8 bar green', 'rule G8,H8,I8 bar green', 'make bar G8,H8,I8 green', 'make G8, H8 and I8 bar green', 'make bar G8, H8, I8 color green', 'bar G8,H8,I8 green', 'rule I8, G8, H8 bar green', 'rule G8, H8:I8 bar green']) {
    const wb = mk3(); await mustOk(wb, cmd); eq(cfs(wb).map(x => [x.type, rg(x), x.color, x.grp == null]), [['bar', 'G8:I8', '#63c384', true]], cmd);
    eq([6, 7, 8].map(c => wb.cfStyle(wb.active, 7, c).bar), [0.25, 0.625, 1], cmd + ' (çubuklar üç hücreye göre)'); ok(XCMD.isCommand(cmd, mk3()), cmd + ' komut sayılmalı');
  }
  // ayrı duran hücreler: iki kural, tek küme (çubuk ikisine birlikte bakar)
  let wb = mk3(); await mustOk(wb, 'make G8,I8 bar green'); eq(cfs(wb).map(x => [rg(x), x.grp]), [['G8:G8', 1], ['I8:I8', 1]]);
  eq([wb.cfStyle(wb.active, 7, 6).bar, wb.cfStyle(wb.active, 7, 7), wb.cfStyle(wb.active, 7, 8).bar], [0.25, null, 1]);
  await mustOk(wb, 'rule B2, B4 scale blue'); eq(cfs(wb).slice(2).map(x => x.grp), [2, 2], 'yeni küme yeni numara alır'); eq([wb.cfStyle(wb.active, 1, 1).bg, wb.cfStyle(wb.active, 3, 1).bg], ['#ffffff', '#5a8ac6']);
  // sütunlar ayrı ayrı (her sütun kendi içinde); koşul sözcükleriyle de
  wb = mk3(); await mustOk(wb, 'make B,C bar green'); eq(cfs(wb).map(x => [rg(x), x.grp == null]), [['B2:B8', true], ['C2:C8', true]]); eq([wb.cfStyle(wb.active, 5, 1).bar, wb.cfStyle(wb.active, 2, 2).bar], [1, 1]);
  wb = mk3(); await mustOk(wb, 'rule Adet and Fiyat top 1 color green'); eq(cfs(wb).map(x => [x.type, rg(x)]), [['top', 'B2:B8'], ['top', 'C2:C8']]);
  wb = mk3(); await mustOk(wb, 'make G8,H8,I8 scale blue'); eq([6, 7, 8].map(c => wb.cfStyle(wb.active, 7, c).bg), ['#ffffff', '#adc5e3', '#5a8ac6']);
  wb = mk3(); await mustOk(wb, 'make G8,H8,I8 bar color green solid then make B bar blue'); eq(cfs(wb).map(x => [rg(x), x.color, !!x.solid]), [['G8:I8', '#63c384', true], ['B2:B8', '#4f8ef7', false]]);
  wb = mk3(); await mustOk(wb, 'rule B bar color green solid'); eq([cfs(wb)[0].color, cfs(wb)[0].solid], ['#63c384', true]);
  // ifade bozulmaz; hatalar açık
  wb = mk3(); await mustOk(wb, 'rule Adet > 5 and Fiyat > 5 color red'); eq(cfs(wb)[0].type, 'formula');
  for (const bad of ['rule G8,H8 bar green row', 'rule G8,Olmayan bar green', 'rule G8,H8 bar banana']) { wb = mk3(); ok(!(await run(wb, bad)).ok, bad + ' hata vermeli'); }
});
test('grafik emir gibi: make graph to H2 x Ad y Adet · koşuldan sonra name / size / to grafiğindir (kullanıcı 30.11)', async () => {
  const ch = wb => (wb.sheets[wb.active].charts || [])[0];
  for (const [cmd, type, title, pts] of [['make graph to H2 x Ad y Adet', 'column', '', 6], ['make graph to H2 x Ad y Adet name Satış', 'column', 'Satış', 6],
    ['make graph to H2 x Ad y Adet if Adet > 20 name Büyük Satış', 'column', 'Büyük Satış', 3], ['add pie graph to H2 x Ad y Adet if Adet > 20 name Pay', 'pie', 'Pay', 3],
    ['make a pie chart x Ad y Adet if Adet > 20 and Fiyat < 30 name Pay size 6x14 to H2', 'pie', 'Pay', 2], ['make bar graph to H2 x Ad y Adet name Satış color green', 'bar', 'Satış', 6],
    ['create a line chart to H2 x Ad y Adet top 3 Adet name İlk', 'line', 'İlk', 3], ['make graph of Adet by Ad to H2 called Satış', 'column', 'Satış', 6],
    ['draw graph to H2 x Ad y Adet if Durum == "Aktif" name Aktifler', 'column', 'Aktifler', 3], ['make graph x Ad y Adet if Adet > 20 to H2', 'column', '', 3]]) {
    const wb = base(); await mustOk(wb, cmd); const c = ch(wb); ok(c, cmd + ': grafik yok');
    const y = c.series[0].y, n = y.rows ? y.rows.length : y.r2 - y.r1 + 1;
    eq([c.type, c.title, n, c.x > 500], [type, title, pts, true], cmd); ok(XCMD.isCommand(cmd, base()), cmd + ' komut sayılmalı');
  }
  let wb = base(); await mustOk(wb, 'add graph to H2 x Ad y Adet if Ad == "Ali" name Tek'); eq(ch(wb).title, 'Tek', 'koşuldaki Ad sütunu başlık sözcüğü sayılmaz');
  wb = base(); await mustOk(wb, 'make Adet bar green then make graph to H2 x Ad y Adet'); eq([(wb.sheets[wb.active].cf || []).length, !!ch(wb)], [1, true]);
  wb = base(); await mustOk(wb, 'make bar Adet green'); eq([(wb.sheets[wb.active].cf || [])[0].type, ch(wb) || null], ['bar', null], 'veri çubuğu grafik sanılmaz');
});
test('canlı kural zinciri: rule live if … color … else if … else … · if A, B < 2000 · if A < 200 B > 10 · brown (kullanıcı 30.11)', async () => {
  const cfs = wb => (wb.sheets[wb.active].cf || []), col = (wb, c) => [1, 2, 3, 4, 5, 6].map(r => { const x = wb.cfStyle(wb.active, r, c); return (x && (x.bg || x.fc)) || null; });
  const G = '#c6efce', Y = '#fff2a8', BR = '#e6ccb2';
  // Adet: 10 30 50 0 100 7
  for (const cmd of ['rule live if Adet <20 color  green else if Adet>40 color  yellow else color brown', 'rule Adet < 20 green else if Adet > 40 yellow else brown',
    'rule if Adet < 20 color green elif Adet > 40 color yellow otherwise color brown', 'rule B < 20 color green else if B > 40 color yellow else color brown live']) {
    const wb = base(); await mustOk(wb, cmd); eq(cfs(wb).length, 3, cmd); eq(col(wb, 1), [G, BR, Y, G, Y, G], cmd); eq(col(wb, 0), [null, null, null, null, null, null], cmd + ' (yalnız o sütun)');
    ok(XCMD.isCommand(cmd, base()), cmd + ' komut sayılmalı');
  }
  let wb = base(); await mustOk(wb, 'rule Adet < 20 color green row else color brown row'); eq([col(wb, 0), cfs(wb).length], [[G, BR, BR, G, BR, G], 2]);
  wb = base(); await mustOk(wb, 'rule Adet < 20 color green else if Adet > 40 text red bold else color brown then rule Fiyat bar blue'); eq(cfs(wb).map(x => x.type), ['lt', 'formula', 'formula', 'bar']);
  // kısaltılmış koşullar: virgüllü sütunlar ve yan yana koşullar «ve» sayılır (Adet / Fiyat: 10/5 30/40 50/20 0/0 100/1 7/8)
  wb = base(); await mustOk(wb, 'rule if Adet,Fiyat<20 color green'); eq(col(wb, 0), [G, null, null, G, null, G]);
  wb = base(); await mustOk(wb, 'rule Adet>20 Fiyat>10 color green'); eq(col(wb, 0), [null, G, G, null, null, null]);
  wb = base(); await mustOk(wb, 'rule live if B,C<20 color green else if B>20 C>10 color yellow else color brown'); eq(col(wb, 0), [G, Y, Y, G, BR, G]);
  wb = base(); await mustOk(wb, 'color green if Adet, Fiyat < 20'); eq([1, 2, 3, 4, 5, 6].map(r => bg(wb, 'A' + (r + 1))), [G, null, null, G, null, G]);
  wb = base(); await mustOk(wb, 'list Ad if Adet>20 Fiyat>10 to K'); eq([val(wb, 'K2'), val(wb, 'K3'), val(wb, 'K4')], ['Veli', 'Ayşe', null]);
  wb = base(); await mustOk(wb, 'A2:A3 color brown'); eq(bg(wb, 'A2'), BR); await mustOk(wb, 'A2 color kahverengi'); eq(bg(wb, 'A2'), BR);
  wb = base(); await mustOk(wb, 'rule Adet > 5 and Fiyat > 5 color red'); eq(cfs(wb).length, 1, 'olağan ifade değişmez');
});
test('bareCalc: basinda = olmadan yazilan hucre hesabi formul sayilir (I16*J16), kod / metin sayilmaz', () => {
  for (const [t, w] of [['I16*J16', '=I16*J16'], ['i16*j16', '=I16*J16'], ['(C2+D2)/2', '=(C2+D2)/2'], ['A1*1,18', '=A1*1,18'], ['A1 + B2 - 3', '=A1 + B2 - 3'], ['$A$1*B2', '=$A$1*B2'],
    ['A4-B5', null], ['A4', null], ['3*4', null], ['Ali*Veli', null], ['A1*', null], ['K2', null], ['2026-11-30', null], ['A1/B1)', null], ['TOPLA(A1)*2', null], ['=A1*B1', null], ["'A1*B1", null], ['', null]]) eq(XF.bareCalc(t), w, t);
});
test('del hücreyi normale döndürür (içerik + renk + kural), clear yalnız içeriği siler; başlığı silinen süzgeç kalkar (kullanıcı 30.11)', async () => {
  let wb = base(); await mustOk(wb, 'A2:A4 color green'); ok(bg(wb, 'A2'), 'önce boyanmalı');
  await mustOk(wb, 'del A2:A3'); eq([val(wb, 'A2'), bg(wb, 'A2'), bg(wb, 'A3')], [null, null, null]); ok(bg(wb, 'A4') && val(wb, 'A4') === 'Ayşe', 'silinmeyen hücre kalmalı');
  wb = base(); await mustOk(wb, 'A2:A4 color green'); await mustOk(wb, 'clear A2:A3'); eq(val(wb, 'A2'), null); ok(bg(wb, 'A2'), 'clear biçimi bırakır');
  // alanın tamamen kapsadığı canlı kural da kalkar; kısmen kesişen kalır
  wb = base(); await mustOk(wb, 'rule B bar blue'); await mustOk(wb, 'del B2:B7'); eq((wb.sheets[wb.active].cf || []).length, 0);
  wb = base(); await mustOk(wb, 'rule B bar blue'); await mustOk(wb, 'del B2:B3'); eq((wb.sheets[wb.active].cf || []).length, 1);
  // toplu satır silme yolu (çok parça): süzgecin başlık satırı silinirse süzgeç kalkar
  const rows = [['Ad', 'N']]; for (let k = 1; k <= 120; k++) rows.push(['x' + k, k % 2]);
  wb = mk({ Sayfa1: [['Not'], [null]].concat(rows) }, ''); const sh = wb.sheets[0];
  sh.filter = { r1: 2, c1: 0, r2: 122, c2: 1 }; sh.filterR = new Set([5, 9]);
  XCMD._deleteRows ? XCMD._deleteRows(wb, 0, [2].concat(Array.from({ length: 40 }, (_, k) => 4 + k * 2))) : null;
  if (XCMD._deleteRows) { eq(sh.filter, null); eq(sh.filterR.size, 0); }
});
test('etkin boş hücre: tablo dışında boşsa oraya yazar; içinde / doluysa sonuç penceresi', async () => {
  let wb = pipeFx(); let r = await mustOk(wb, 'list A choose 1,3', { active: { r: 9, c: 6 } }); eq(colVals(wb, 'G', 10, 12), [60, 70, null]); has(r.messages.join(' '), "G10'dan aşağı 2 değer"); ok(!r.list);
  wb = pipeFx(); r = await mustOk(wb, 'list A, B choose 1', { active: { r: 9, c: 6 } }); eq([val(wb, 'G10'), val(wb, 'H10')], [60, 'Ali'], 'çok sütun sağa');
  wb = pipeFx(); r = await mustOk(wb, 'list A choose 1,3', { active: { r: 2, c: 1 } }); ok(r.list, 'tablo içi → pencere'); eq(r.list.rows.length, 2);
  wb = pipeFx(); cell(wb, 'A1'); wb.sheets[0].cells.set(XM.key(9, 6), { v: 'dolu', f: null, s: null });
  r = await mustOk(wb, 'list A choose 1,3', { active: { r: 9, c: 6 } }); ok(r.list, 'dolu hücre → pencere');
  wb = pipeFx(); r = await mustOk(wb, 'A choose 1 color green', { active: { r: 9, c: 6 } }); eq(val(wb, 'G10'), null, 'renk varsa seçili hücreye dökülmez'); eq(bg(wb, 'A2'), '#c6efce', 'tablo boyanır'); eq(bg(wb, 'A3'), null); ok(r.list);
  // renk yazılmışsa seçili boş hücreye dökülmez, tablo boyanır; tıklanan yere almak için hedef açık yazılır (kullanıcı 30.11: list D if D <5 make color green · get them to)
  wb = pipeFx(); r = await mustOk(wb, 'list C if C <5 make color green', { active: { r: 9, c: 6 } }); eq(val(wb, 'G10'), null); eq(bg(wb, 'G10'), null); eq(bg(wb, 'C5'), '#c6efce'); eq([bg(wb, 'C2'), bg(wb, 'C6')], [null, null]); ok(r.list); eq(r.list.rows.length, 1);
  wb = pipeFx(); r = await mustOk(wb, 'list C if C <5 make color green then get them to G10', { active: { r: 9, c: 6 } }); eq(val(wb, 'G10'), 1); eq(val(wb, 'G11'), null); eq(bg(wb, 'C5'), '#c6efce');
  wb = pipeFx(); await mustOk(wb, 'list C if C <5 to G10 color green'); eq(bg(wb, 'G10'), '#c6efce', 'açık hedef: yazılan boyanır'); eq(bg(wb, 'C5'), null);
  wb = pipeFx(); r = await run(wb, 'copy A'); ok(!r.ok); has(r.error, 'nereye');
  wb = pipeFx(); await mustOk(wb, 'copy A choose 2', { active: { r: 9, c: 6 } }); eq(val(wb, 'G10'), 40);
});
test('unique · sort (çok anahtar, asc/desc, Türkçe) · top / bottom; değerler + biçim + dolgu taşınır; link', async () => {
  let wb = base(); await mustOk(wb, 'list Durum unique to H'); eq(colVals(wb, 'H', 2, 5), ['Aktif', 'Bitti', 'Ödendi', null]);
  wb = base(); await mustOk(wb, 'list Ad, Durum unique Durum to H'); eq(colVals(wb, 'H', 2, 4), ['Ali', 'Veli', 'Ece']);
  wb = pipeFx(); await mustOk(wb, 'list A sort Puan to F'); eq(colVals(wb, 'F', 2, 6), [10, 40, 55, 60, 70]);
  wb = pipeFx(); await mustOk(wb, 'list B sırala Puan azalan to F'); eq(colVals(wb, 'F', 2, 3), ['Ayşe', 'Ali']);
  wb = base(); await mustOk(wb, 'list Ad sort Durum, Adet desc to H'); eq(colVals(wb, 'H', 2, 7), ['Can', 'Ayşe', 'Ali', 'Veli', 'Fatma', 'Ece']);
  wb = pipeFx(); await mustOk(wb, 'list B top 2 Puan to F'); eq(colVals(wb, 'F', 2, 4), ['Ayşe', 'Ali', null]);
  wb = pipeFx(); await mustOk(wb, 'list B bottom 2 Fiyat to F'); eq(colVals(wb, 'F', 2, 3), ['Can', 'Ali']);
  wb = pipeFx(); await mustOk(wb, 'list B top Puan 1 to F'); eq(val(wb, 'F2'), 'Ayşe', 'sıra serbest: top Puan 1');
  // tarih biçimi ve dolgu taşınır
  wb = base(); cell(wb, 'F2').s.bg = '#ffc7ce'; await mustOk(wb, 'list Tarih choose 1,2 to H'); eq(wb.display(0, 1, 7), '28.11.2026'); eq(bg(wb, 'H2'), '#ffc7ce'); eq(fml(wb, 'H2'), null, 'değer yazılır, formül değil');
  // link: canlı bağlantı
  wb = pipeFx(); await mustOk(wb, 'list A choose 1,2 to F link'); eq(fml(wb, 'F2'), 'A2'); eq(fml(wb, 'F3'), 'A3');
  wb = pipeFx(); await mustOk(wb, 'list A choose 2 to Sayfa2!D bağla'); eq(fml(wb, 'D2', 'Sayfa2'), 'Sayfa1!A3'); eq(val(wb, 'D2', 'Sayfa2'), 40);
  wb = pipeFx(); wb.sheets[0].cells.get(XM.key(1, 0)).v = 99; await mustOk(wb, 'list A choose 1 to F link'); wb.sheets[0].cells.get(XM.key(1, 0)).v = 61; wb.recalc(); eq(val(wb, 'F2'), 61, 'kaynak değişince güncellenir');
});
test('value / değer · choose if · koşul birleşimleri', async () => {
  let wb = pipeFx(); await mustOk(wb, 'list A choose if value > 50 to F'); eq(colVals(wb, 'F', 2, 5), [60, 70, 55, null]);
  wb = pipeFx(); await mustOk(wb, 'list A choose 1,3 if değer > 50 to F'); eq(colVals(wb, 'F', 2, 3), [60, 55], 'önce koşul, sonra sıra numarası');
  wb = pipeFx(); await mustOk(wb, 'list C, A if value > 10 to F'); eq(colVals(wb, 'F', 2, 3), [40, 20], 'value = ilk kaynak (C)');
  wb = pipeFx({ Sayfa1: [['Value', 'Ad'], [1, 'a'], [9, 'b']] }); await mustOk(wb, 'list Ad if value > 5 to D'); eq(val(wb, 'D2'), 'b', 'Value başlıklı sütun kazanır');
  wb = pipeFx(); const r = await mustOk(wb, 'list A if value > 50 and Fiyat < 10'); eq(r.list.rows.length, 2, 'hedefsiz: pencere');
});
test('kullanıcı örneği 2 (düzeltilmiş): list A choose if value > 50 append to E name Gerekli color green — 8 dizilim aynı sonuç', async () => {
  const forms = [
    'list A choose if value > 50 append to E name Gerekli color green',
    'name Gerekli append to E color green list A choose if value > 50',
    'append to E name Gerekli list A choose if value > 50 color green',
    'color green choose if value > 50 list A name Gerekli append to E',
    'list A append to E choose if value > 50 color green name Gerekli',
    'choose if value > 50 color green append to E list A name Gerekli',
    'list A and choose if value > 50 and append to E and name Gerekli and color green',
    'LIST A CHOOSE IF value > 50 APPEND TO E NAME Gerekli COLOR GREEN'
  ];
  let ref = null;
  for (const f of forms) {
    const wb = pipeFx(); await mustOk(wb, f); const snap = J(wb.toJSON());
    if (!ref) { ref = snap; eq(colVals(wb, 'E', 1, 5), ['Gerekli', 60, 70, 55, null]); eq(bg(wb, 'E2'), '#c6efce'); eq(bg(wb, 'E1'), null, 'başlık boyanmaz'); eq(bg(wb, 'A2'), null, 'kaynak boyanmaz'); }
    else eq(snap, ref, 'dizilim: ' + f);
  }
  // yazım hatası: öneri + düzeltilmiş satır, hiçbir şey yazılmaz
  const wb = pipeFx(); const before = J(wb.toJSON());
  const r = await run(wb, 'list A choose if value > 50 append to E name Gerekli clor green');
  ok(!r.ok); has(r.error, '`clor` anlaşılmadı; `color` mı?'); eq(r.error.split('\n').length, 1, 'tek hata'); eq(r.fixes[0].line, 'list A choose if value > 50 append to E name Gerekli color green'); eq(J(wb.toJSON()), before);
  ok(!XCMD.isCommand('list A choose if value > 50 append to E name Gerekli clor green', wb));
  eq(XCMD.typoLine('list A choose if value > 50 append to E name Gerekli clor green', wb), 'list A choose if value > 50 append to E name Gerekli color green', 'çubuk: düzeltilince komut → komut sayılır');
  eq(XCMD.typoLine('Ali clor Veli', wb), null, 'düz metin komut sayılmaz');
  // öneri verilen sözcük gerçek sütunsa korunur
  const w3 = mk({ Sayfa1: [['Lisa', 'Puan'], ['a', 1]] }); const r3 = await mustOk(w3, 'Lisa to D'); eq(val(w3, 'D2'), 'a'); ok(r3.ok);
});
test('kullanıcı örneği 3: copy A to G name Dikkatli OL color yellow (örnek tablo); copy all to aynen', async () => {
  const wb = XCMD.sample(); const r = await mustOk(wb, 'copy A to G name Dikkatli OL color yellow');
  eq(val(wb, 'G1'), 'Dikkatli OL'); eq(colVals(wb, 'G', 2, 4), ['Kalem', 'Defter', 'Çanta']); eq(val(wb, 'G15'), 'Mouse'); eq(bg(wb, 'G2'), '#fff2a8'); eq(bg(wb, 'A2'), null);
  has(r.messages.join(' '), '«KDV» → «Dikkatli OL»');
  let w2 = pipeFx(); await mustOk(w2, 'copy A, C to F'); eq([val(w2, 'F2'), val(w2, 'G2')], [60, 5]);
  w2 = pipeFx(); await mustOk(w2, 'copy B to Sayfa2!B', { overwrite: true }); eq(val(w2, 'B2', 'Sayfa2'), 'Ali');
  w2 = pipeFx(); await mustOk(w2, 'copy A if value > 50 append to G'); eq(colVals(w2, 'G', 2, 4), [60, 70, 55]);
  w2 = pipeFx(); await mustOk(w2, 'copy all to Yedek'); eq(grid(w2, 'Yedek'), grid(w2, 'Sayfa1'), 'eski copy all');
});
test('yalın choose = seçim listesi (geri çağrı); fillChoose; new list A and choose', async () => {
  let wb = pipeFx(); let info = null;
  let r = await mustOk(wb, 'list A choose to F', { pick: async i => { info = i; return [1, 3]; } });
  eq(colVals(wb, 'F', 2, 3), [60, 70]); eq(info.rows.length, 5); eq(info.rows[0].n, 1); eq(info.headers, ['Puan']); ok(info.hasTarget);
  wb = pipeFx(); r = await run(wb, 'list A choose to F'); ok(!r.ok); has(r.error, 'için seçim gerekli (ör. choose 1,3');
  wb = pipeFx(); r = await run(wb, 'list A choose to F', { pick: async () => null }); ok(!r.ok && r.cancelled);
  wb = pipeFx(); r = await mustOk(wb, 'new list A and choose', { pick: async i => { info = i; return [2, 4]; } }); eq(grid(wb, 'Sonuç'), [['Puan'], ['40'], ['55']]);
  wb = pipeFx(); r = await mustOk(wb, 'list A if Puan > 30 sort Puan choose', { pick: async i => { info = i; return [1]; } }); eq(info.rows.map(x => x.cells[0]), ['40', '55', '60', '70'], 'liste süzgeçlerden sonra'); ok(r.list);
  eq(XCMD.fillChoose('list A choose to F', 0, [1, 3, 7]), 'list A choose 1, 3, 7 to F');
  eq(XCMD.fillChoose('new list A and choose', 0, [2, 3, 4, 5]), 'new list A and choose 2:5');
  eq(XCMD.fillChoose('list A seç 1, 3 to F', 0, [2]), 'list A seç 2 to F', 'sayılı choose da güncellenir');
  eq(XCMD.fillChoose('list A choose 1 to F', 0, null), 'list A choose to F');
  // append Sayfa2 choose (yalın) eskisi gibi tüm sütunlarda arama
  wb = base(); r = await mustOk(wb, 'append Sayfa2 choose', { chooseTerm: 'Klavye' }); eq(val(wb, 'A8'), 'Klavye');
});
test('dönüşüm: def hedefe (formül hizalıysa), apply / with, satır içi ifade', async () => {
  let wb = XCMD.sample(); let r = await mustOk(wb, 'Tutar() to G name Toplam');
  eq(val(wb, 'G1'), 'Toplam'); eq(fml(wb, 'G2'), 'D2*E2'); eq(val(wb, 'G2'), 1500); eq(val(wb, 'F2'), 1500, 'Tutar kendi sütununa da dokunulmadı');
  wb = XCMD.sample(); r = await mustOk(wb, 'KDV() if Adet > 10 append to Sayfa2!C');
  eq(val(wb, 'C11', 'Sayfa2'), 300); eq(fml(wb, 'C11', 'Sayfa2'), null, 'başka sayfa: değer'); eq(val(wb, 'C17', 'Sayfa2'), 120 * 0 + 30 * 349 * 0.2);
  wb = XCMD.sample(); r = await mustOk(wb, 'new Tutar() name Tutarlar'); eq(val(wb, 'A1', 'Sonuç'), 'Tutarlar'); eq(val(wb, 'A2', 'Sonuç'), 1500); eq(XCMD.table(wb, wb.sheetIndex('Sonuç')).rows.length, 14);
  wb = XCMD.sample(); await mustOk(wb, 'Tutar() choose 1,3 to K5'); eq(colVals(wb, 'K', 5, 7), [1500, 1950, null]);
  wb = pipeFx(); await mustOk(wb, 'list B apply Buyut() to F'); eq(colVals(wb, 'F', 1, 3), ['Buyut(Ad)', 'ALİ', 'VELİ']);
  wb = pipeFx(); await mustOk(wb, 'copy B with Buyut() to F name Büyük'); eq(colVals(wb, 'F', 1, 2), ['Büyük', 'ALİ']);
  wb = pipeFx(); await mustOk(wb, 'list A, C uygula Iki() to F'); eq([val(wb, 'F2'), val(wb, 'G2')], [120, 10], 'tek parametreli def her kaynak sütuna ayrı uygulanır');
  wb = pipeFx(); r = await run(wb, 'list A apply Buyutt() to F'); ok(!r.ok); has(r.error, '`Buyut` mı?');
  // satır içi ifade
  wb = pipeFx(); await mustOk(wb, 'list A * 1.2 to F'); eq(colVals(wb, 'F', 2, 3), [72, 48]);
  wb = XCMD.sample(); await mustOk(wb, 'copy Adet * Fiyat to G name Tutar2'); eq(val(wb, 'G1'), 'Tutar2'); eq(val(wb, 'G2'), 1500); eq(wb.numFmt(0, 1, 6), '#,##0.00 ₺');
  wb = pipeFx(); r = await mustOk(wb, 'list value * 2 if value > 50 to F'); eq(colVals(wb, 'F', 2, 5), [120, 140, 110, null]); has(r.messages.join(' '), 'value = Puan');
  wb = pipeFx(); await mustOk(wb, 'list upper(B) to F'); eq(val(wb, 'F3'), 'VELİ');
  wb = pipeFx(); await mustOk(wb, 'list round(Fiyat * 1.25, 1) to F'); eq(val(wb, 'F2'), 6.3);
  wb = pipeFx(); await mustOk(wb, 'list A + " - " + B to F'); eq(val(wb, 'F2'), '60 - Ali');
  wb = pipeFx(); await mustOk(wb, 'list A * 2 to F link'); eq(fml(wb, 'F2'), 'A2*2', 'link + ifade → formül');
  wb = pipeFx(); r = await run(wb, 'list A * to F'); ok(!r.ok); has(r.error, 'Kaynak ifadesi');
  wb = pipeFx(); r = await mustOk(wb, 'list A * 2'); ok(r.list); eq(r.list.rows[0], ['120'], 'hedefsiz ifade: pencere');
});
test('örtük list / örtük if / tırnaksız tarih (list Tarih > 30.11.2026)', async () => {
  let wb = pipeFx(); await mustOk(wb, 'A choose 1,3 to E'); eq(colVals(wb, 'E', 2, 3), [60, 70]);
  wb = pipeFx(); await mustOk(wb, 'Ad, Fiyat choose 1 to F'); eq([val(wb, 'F2'), val(wb, 'G2')], ['Ali', 5]);
  wb = pipeFx(); let r = await mustOk(wb, 'Puan > 50'); eq(r.list.rows.length, 3);
  wb = base(); r = await mustOk(wb, 'list Tarih > 27.11.2026'); eq(r.list.rowNumbers, [2, 4, 6]);
  r = await mustOk(wb, 'Tarih > 30.11.2026'); eq(r.list.rows.length, 0);
  r = await mustOk(wb, 'list if Tarih == 28/11/2026'); eq(r.list.rows.length, 3);
  r = await mustOk(wb, 'list Tarih >= 2026-11-27 and Durum == "Aktif"'); eq(r.list.rowNumbers, [2, 4, 6]);
  wb = pipeFx(); await mustOk(wb, 'B if Puan > 50 to F name Geçen'); eq(colVals(wb, 'F', 1, 4), ['Geçen', 'Ali', 'Ayşe', 'Can']);
});
test('uç durumlar: özet satırı atlanır, birleşik hücre, başlıksız tablo, sağ sınır', async () => {
  let wb = mk({ Sayfa1: [['Ad', 'Adet', 'Not'], ['a', 1, 'x'], ['b', 2, 'y'], ['c', 3, 'z'], [null, '=SUM(B2:B4)', null]] });
  let r = await mustOk(wb, 'list Ad append to C'); eq(colVals(wb, 'C', 5, 8), [null, 'a', 'b', 'c'], 'özet satırı (5) atlandı'); eq(fml(wb, 'B5'), 'SUM(B2:B4)');
  wb = pipeFx(); wb.sheets[0].merges.push({ r1: 1, c1: 5, r2: 2, c2: 6 });
  r = await run(wb, 'list A to F'); ok(!r.ok); has(r.error, 'birleştirilmiş');
  wb = mk({ Sayfa1: [[1, 2], [3, 4]] }); await mustOk(wb, 'list A to D'); eq(colVals(wb, 'D', 1, 2), [1, 3], 'başlıksız: ilk satırdan');
  r = await run(wb, 'list A to D name X', { overwrite: true }); ok(!r.ok); has(r.error, 'başlık satırı yok');
  wb = mk({ Sayfa1: [[1, 2], [3, 4]] }); await mustOk(wb, 'list A to D5 name X'); eq(colVals(wb, 'D', 5, 6), ['X', 1]);
});
test('isCommand: boru hattı doğru / yanlış pozitif', () => {
  const wb = pipeFx(); const smp = XCMD.sample();
  const yes = ['list A choose 1,3 append to E name GEREKLİ', 'A choose 1,3 to E', 'Puan > 50', 'list A to E', 'copy A to G', 'list B sort Puan desc', 'list A choose 2:4',
    'list A choose if value > 50 append to E name Gerekli color green', 'name Gerekli append to E list A', 'list A * 1.2 to G', 'list upper(B) to F', 'Ad, Fiyat to F', 'list value * 2 to F'];
  const no = ['Ali to Veli', 'Ahmet if gelirse', 'Mehmet choose', 'Bugün > dün', 'A1', 'E5', 'Ad', 'Proje top 10', 'Kalem name', 'Lisa to E', 'name Ahmet', 'sort Puan', 'Ali, Veli to Ankara',
    'Ahmet Yılmaz', 'to E', 'x > 5', 'Can > Ece', 'round(5)', 'upper(x)', 'clor green', 'link', 'Puan', 'copy that to me', 'yeni ürün'];
  for (const t of yes) ok(XCMD.isCommand(t, wb), 'komut sayılmalı: ' + t);
  for (const t of no) ok(!XCMD.isCommand(t, wb), 'komut SAYILMAMALI: ' + t);
  ok(!XCMD.isCommand('yeni ürün', smp), 'Türkçe tek sözcük + sütun: değer'); ok(XCMD.isCommand('Tarih > 30.11.2026', smp)); ok(!XCMD.isCommand('Puan > 50'), 'kitap yoksa örtük koşul komut değil');
});
test('kartlar: Gönder kategorisi örnekleri örnek kitapta çalışır', async () => {
  const cards = XCMD.CARDS.filter(c => c.cat === 'Gönder'); ok(cards.length >= 8, 'Gönder kartları');
  for (const c of cards) { const w = XCMD.sample(); w.code += '\ndef Buyut(x): return x.upper()'; const r = await run(w, c.template, { overwrite: true, active: { r: 19, c: 10 }, pick: async () => [1, 2] }); ok(r.ok, `kart: ${c.template} → ${r.error}`); }
});

// =================== performans ===================
test('performans: 20 000 satırda def çalıştırma < 2 sn', async () => {
  const wb = new XM.Workbook(); const sh = wb.sheets[0];
  sh.cells.set(XM.key(0, 0), { v: 'Adet', f: null, s: null }); sh.cells.set(XM.key(0, 1), { v: 'Fiyat', f: null, s: null }); sh.cells.set(XM.key(0, 2), { v: 'Durum', f: null, s: null });
  for (let r = 1; r <= 20000; r++) { sh.cells.set(XM.key(r, 0), { v: r % 97, f: null, s: null }); sh.cells.set(XM.key(r, 1), { v: (r % 13) + 0.5, f: null, s: null }); sh.cells.set(XM.key(r, 2), { v: r % 3 ? 'Aktif' : 'Bitti', f: null, s: null }); }
  wb.code = 'def Tutar(Adet, Fiyat):\n    if Adet > 50:\n        return Adet * Fiyat * 0.9\n    return Adet * Fiyat\ndef Not(Durum): return Durum.lstrip()'; wb.recalc();
  let t = Date.now(); const r = await mustOk(wb, 'Tutar()'); const ms1 = Date.now() - t;
  eq(r.steps[0].mode, 'formula'); eq(val(wb, 'D20001'), 20000 % 97 * 6.5 * (20000 % 97 > 50 ? 0.9 : 1));
  t = Date.now(); const r2 = await mustOk(wb, 'Not()'); const ms2 = Date.now() - t;
  eq(r2.steps[0].mode, 'value');
  t = Date.now(); const r3 = await mustOk(wb, 'list if Tutar > 300 and Durum == "Aktif"'); const ms3 = Date.now() - t;
  console.log(`    20 000 satır: formül yolu ${ms1} ms · değer yolu ${ms2} ms · süzgeç ${ms3} ms (${r3.list.rows.length} satır)`);
  ok(ms1 < 2000 && ms2 < 2000 && ms3 < 2000, 'süre sınırı aşıldı');
});

// ---------- grafik / görsel komutları ----------
const gcharts = (wb, sheet) => (wb.sheets[si(wb, sheet)].charts || []).filter(c => c.series);
const vlen = v => v.rows ? v.rows.length : v.cols ? v.cols.length : v.cells ? v.cells.length : (v.r2 - v.r1 + 1) * (v.c2 - v.c1 + 1);
const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
test('graph: kullanıcının biçimleri birebir (x / y, virgül ve dolgu, sıra serbest)', async () => {
  const forms = ['graph x A, y B to H1', 'graph x A y B to H1', 'add graph to H1 x A y B', 'graph to H1 y B x A', 'graph H1 x A y B', 'x A, y B graph to H1', 'graph x Ad and y Adet and to H1', 'add grafik to H1 x Ad y Adet'];
  let first = null;
  for (const f of forms) {
    const wb = base(); ok(XCMD.isCommand(f, wb), 'komut sayılmalı: ' + f);
    await mustOk(wb, f); const g = gcharts(wb); eq(g.length, 1, f);
    const sig = J([g[0].type, g[0].x, g[0].y, g[0].series.map(x => [x.name, x.x, x.y])]);
    if (first == null) first = sig; else eq(sig, first, 'aynı grafik olmalı: ' + f);
  }
  const wb = base(); await mustOk(wb, 'graph x A, y B to H1'); const g = gcharts(wb)[0];
  eq([g.type, g.series[0].name, g.series[0].y, g.series[0].x], ['column', 'Adet', { r1: 1, c1: 1, r2: 6, c2: 1 }, { r1: 1, c1: 0, r2: 6, c2: 0 }]);
  wb.undo(); eq(gcharts(wb).length, 0, 'geri al');
});
test('graph: çoklu seri (y B, C · y1 / y2 · x1), ad, tür, boyut, seri rengi', async () => {
  let wb = base(); await mustOk(wb, 'graph x A y B, C to H1'); eq(gcharts(wb)[0].series.map(x => x.name), ['Adet', 'Fiyat']);
  wb = base(); await mustOk(wb, 'graph x Ad, y Adet, y1 Fiyat to H1 name Satışlar'); let g = gcharts(wb)[0]; eq([g.title, g.series.map(x => x.name)], ['Satışlar', ['Adet', 'Fiyat']]);
  wb = base(); await mustOk(wb, 'graph H1 x A y B color green y1 C color red pie size 6x10 name Aylık Satış Özeti'); g = gcharts(wb)[0];
  eq([g.type, g.title, g.series.map(x => x.color), g.w, g.h], ['pie', 'Aylık Satış Özeti', ['#16a34a', '#dc2626'], 6 * 88, 10 * 26]);
  wb = base(); await mustOk(wb, 'add pie graph to H1 x A y B size 500x320'); g = gcharts(wb)[0]; eq([g.type, g.w, g.h], ['pie', 500, 320]);
  wb = base(); const r = await mustOk(wb, 'graph H1 x A y B x1 E y1 C'); has(r.messages.join(' '), 'ilk x'); eq(gcharts(wb)[0].series[1].x, { r1: 1, c1: 4, r2: 6, c2: 4 });
  const b1 = await run(base(), 'graph H1 x A y B y B'); ok(!b1.ok); has(b1.error, 'iki kez');
  const b2 = await run(base(), 'graph H1 x A y E'); ok(!b2.ok); has(b2.error, 'sayı yok');
  const b3 = await run(base(), 'graph H1 x A'); ok(!b3.ok); has(b3.error, 'en az bir');
});
test('graph: satır ve aralık kaynağı, süzülmüş satırlar, yazılan veriden, başka sayfaya, etkin hücre', async () => {
  let wb = base(); await mustOk(wb, 'graph H1 x 1 y 2 y1 4'); let g = gcharts(wb)[0];
  eq(g.series.map(x => [x.name, x.y, x.x]), [['Ali', { r1: 1, c1: 1, r2: 1, c2: 2 }, { r1: 0, c1: 1, r2: 0, c2: 2 }], ['Ayşe', { r1: 3, c1: 1, r2: 3, c2: 2 }, { r1: 0, c1: 1, r2: 0, c2: 2 }]]);
  wb = base(); await mustOk(wb, 'graph H1 x A2:A4 y Sayfa2!B2:B4'); g = gcharts(wb)[0]; eq(g.series[0].y, { sheet: 'Sayfa2', r1: 1, c1: 1, r2: 3, c2: 1 });
  wb = base(); await mustOk(wb, 'list Ad, Adet if Adet > 20 add graph to H1'); g = gcharts(wb)[0];
  eq([g.series.length, g.series[0].name, g.series[0].y, g.series[0].x], [1, 'Adet', { c: 1, rows: [2, 3, 5] }, { c: 0, rows: [2, 3, 5] }]);
  wb = base(); const r = await mustOk(wb, 'list Ad, Adet if Adet > 20 to H name Kim, Kaç add graph to K1 line'); ok(!r.list, 'liste penceresi açılmamalı'); g = gcharts(wb)[0];
  eq([g.type, g.series[0].name, vlen(g.series[0].y), val(wb, 'H2'), val(wb, 'I2')], ['line', 'Kaç', 3, 'Veli', 30]);
  wb = base(); await mustOk(wb, 'add graph to Sayfa2!F2 x A y B'); eq([gcharts(wb).length, gcharts(wb, 'Sayfa2').length, gcharts(wb, 'Sayfa2')[0].series[0].y.sheet], [0, 1, 'Sayfa1']);
  wb = base(); await mustOk(wb, 'add graph'); g = gcharts(wb)[0]; eq(g.series.map(x => x.name), ['Adet', 'Fiyat']);
  wb = base(); await mustOk(wb, 'graph x A y B', { active: { r: 9, c: 9 } }); g = gcharts(wb)[0]; eq([g.x, g.y], [9 * 88, 9 * 26], 'etkin boş hücre konumdur');
});
test('graph: yazım hatası önerisi (grap → graph) ve komut algılama', async () => {
  const wb = base();
  for (const t of ['add grap to H1', 'grap H1 x A y B']) { const r = await run(wb, t); ok(!r.ok && r.fixes && r.fixes.length === 1, t); has(r.error, '`graph` mı?'); ok(r.fixes[0].line.includes('graph'), 'düzeltme satırı'); ok(XCMD.typoLine(t, wb), 'typoLine: ' + t); }
  for (const t of ['graph', 'Grafik çok güzel', 'resim ekle', 'pic', 'Ali graph']) ok(!XCMD.isCommand(t, wb), 'komut sayılmamalı: ' + t);
});
test('pic: görsel hücreye bağlanır (boyut, sığdır, çoklu, pano, adres, vazgeç, ön izleme)', async () => {
  const pick = async () => [{ data: PNG1, ext: 'png', w: 400, h: 200, name: 'logo.png' }];
  let wb = base(); await mustOk(wb, 'add pic to H2', { pickImage: pick }); let im = wb.sheets[0].images;
  eq([im.length, im[0].row, im[0].col, im[0].alt, wb.sheets[0].colW[7], wb.sheets[0].rowH[1]], [1, 1, 7, 'logo.png', 248, 128]);
  wb.undo(); eq((wb.sheets[0].images || []).length, 0, 'geri al');
  wb = base(); await mustOk(wb, 'add pic to H2 size 300x200 name Şirket Logosu', { pickImage: async () => [{ data: PNG1, ext: 'png', w: 9, h: 9 }, { data: PNG1, ext: 'jpeg', w: 9, h: 9 }] }); im = wb.sheets[0].images;
  eq([im.map(x => [x.row, x.col, x.alt, x.ext]), wb.sheets[0].colW[7], wb.sheets[0].rowH[1], wb.sheets[0].rowH[2]], [[[1, 7, 'Şirket Logosu', 'png'], [2, 7, 'Şirket Logosu', 'jpeg']], 308, 208, 208]);
  wb = base(); await mustOk(wb, 'pic H2 size 2x3', { pickImage: pick }); eq([wb.sheets[0].images[0].w, wb.sheets[0].images[0].h, wb.sheets[0].colW[7]], [176, 78, undefined]);
  wb = base(); await mustOk(wb, 'add pic to H2 fit', { pickImage: pick }); eq([wb.sheets[0].images[0].w, wb.sheets[0].colW[7]], [undefined, undefined]);
  wb = base(); let seen = null; await mustOk(wb, 'add pic from clipboard to Sayfa2!F3', { pickImage: async i => { seen = i; return pick(); } }); eq([seen.source, wb.sheets[1].images[0].row, wb.sheets[1].images[0].col], ['clipboard', 2, 5]);
  wb = base(); await mustOk(wb, 'add pic "https://ornek.test/a.png" to H2', { pickImage: async i => { seen = i; return pick(); } }); eq([seen.source, seen.url], ['url', 'https://ornek.test/a.png']);
  wb = base(); const c = await run(wb, 'add pic to H2', { pickImage: async () => null }); ok(!c.ok && c.cancelled, 'vazgeç');
  wb = base(); const d = await mustOk(wb, 'add pic to H2'); has(d.messages.join(' '), 'çalıştırınca seçilecek'); eq((wb.sheets[0].images || []).length, 0);
});
test('uzun komut: tek adımda yazma + boya + grafik + görsel, çok satır, çok adım', async () => {
  const wb = base(); const line = 'list Ad if value > "B"\n  append to H name Gerekli color green\n  add graph to K1 x A y B\n  add pic to N1\n-> color red if Adet > 60 -> list Ad, Adet if Adet > 5 -> graph K20 x A y B, C name İkinci';
  ok(XCMD.isCommand(line, wb), 'çok satırlı komut'); await mustOk(wb, line, { pickImage: async () => [{ data: PNG1, ext: 'png', w: 5, h: 5 }] });
  eq([val(wb, 'H1'), val(wb, 'H2'), bg(wb, 'H2'), gcharts(wb).length, gcharts(wb)[1].title, wb.sheets[0].images.length, bg(wb, 'A6')], ['Gerekli', 'Veli', '#c6efce', 2, 'İkinci', 1, '#ffc7ce']);
  wb.undo(); eq([val(wb, 'H1'), gcharts(wb).length, (wb.sheets[0].images || []).length], [null, 0, 0], 'tek geri al');
  const long = Array.from({ length: 40 }, (_, k) => 'color ' + (k % 2 ? 'green' : 'none') + ' if Adet > ' + k).join(' -> '); const t0 = Date.now(); const P = XCMD.parse(long); eq([P.errors.length, P.steps.length], [0, 40]); ok(Date.now() - t0 < 300, 'ayrıştırma yavaş');
});

test('Komut sözlüğü: her anahtar kelimenin anlamı var, her örnek ayrıştırılır, wordInfo', () => {
  const D = XCMD.CARDS.filter(c => c.dict); ok(D.length >= 50, 'sözlük girdisi: ' + D.length);
  for (const c of D) ok(c.title && c.desc && c.desc.length > 15 && c.example, 'girdi alanları: ' + c.id);
  for (const k of Object.keys(XCMD.KEYWORDS)) ok(XCMD.wordInfo(k), 'anahtar kelimenin sözlük girdisi yok: ' + k);
  for (const w of ['from', 'kaynak', 'value', 'değer', 'name', 'başlık', 'graph', 'grafik', 'x', 'y1', 'pie', 'pic', 'resim', 'lookup', 'bul', 'get', 'by', 'liste', 'seç', 'renk', 'hariç', 'yalnız', 'sırala', 'benzersiz', 'topla', 'ortalama', 'say', 'sil', 'taşı', 'çoğalt', 'bağla', 'uygula', 'eğer', 'def']) ok(XCMD.wordInfo(w), 'wordInfo: ' + w);
  eq(XCMD.wordInfo('renk').title, 'color'); eq(XCMD.wordInfo('Ürün'), null);
  const wb = XCMD.sample(); wb.code += '\ndef Buyuk(x): return x.upper()\n';
  for (const c of XCMD.CARDS.filter(c => c.kind === 'command')) { const P = XCMD.parse(c.template); eq(P.errors.map(e => e.msg), [], 'ayrıştırma: ' + c.template); ok(XCMD.isCommand(c.template, wb) || /^(duplicate|Tutar\(\))$/.test(c.template), 'komut sayılmalı: ' + c.template); }
});
test('from Sayfa · hücre başvurulu koşul · lookup (bul ve getir)', async () => {
  const mkb = () => base();
  let wb = mkb(); await mustOk(wb, 'list Fiyat, Kategori from Sayfa2 if Ad == "Kalem" to H5'); eq([val(wb, 'H5'), val(wb, 'I5')], [12.5, 'Kırtasiye']);
  wb = mkb(); let r = await mustOk(wb, 'list from Sayfa2'); eq([r.list.headers, r.list.rows.length > 0], [['Ad', 'Adet', 'Fiyat', 'Kategori'], true]);
  wb = mkb(); await mustOk(wb, 'from Sayfa2 list Ad sort Fiyat desc top 1 Fiyat to H1 name Pahalı color green'); eq([val(wb, 'H1'), val(wb, 'H2'), bg(wb, 'H2')], ['Pahalı', 'Klavye', '#c6efce']);
  wb = mkb(); await mustOk(wb, 'list Kategori from Sayfa2 unique', { active: { r: 9, c: 8 } }); eq(val(wb, 'I10'), 'Elektronik');
  wb = mkb(); r = await run(wb, 'list Ad from Sayfa9'); ok(!r.ok); has(r.error, 'sayfası yok');
  ok(XCMD.isCommand('list Fiyat, Kategori from Sayfa2 if Ad == "Kalem" to H5', mkb()), 'from ile komut algılama (Kategori yalnız Sayfa2\'de)');
  ok(!XCMD.isCommand('Ali from Veli', mkb()), 'hücre metni komut değil');
  // hücre başvurulu koşul: bir kez
  wb = mkb(); wb.begin(); wb.patchCell(0, 0, 7, { v: 'Kalem', f: null }); wb.end();
  r = await mustOk(wb, 'list Fiyat, Kategori from Sayfa2 if Ad == H1 to I1'); eq([val(wb, 'I1'), val(wb, 'J1'), fml(wb, 'I1')], [12.5, 'Kırtasiye', null]); has(r.messages.join(' '), 'H1 = «Kalem»');
  // canlı: link
  wb = mkb(); wb.begin(); wb.patchCell(0, 0, 7, { v: 'Kalem', f: null }); wb.end();
  await mustOk(wb, 'list Fiyat, Kategori from Sayfa2 if Ad == H1 to I1 link');
  eq([fml(wb, 'I1'), val(wb, 'I1'), val(wb, 'J1')], ['IFERROR(INDEX(Sayfa2!C:C,IFERROR(MATCH($H$1,Sayfa2!A:A,0),MATCH(TRIM($H$1),Sayfa2!A:A,0))),"")', 12.5, 'Kırtasiye']);
  wb.begin(); wb.patchCell(0, 0, 7, { v: 'Kulaklık', f: null }); wb.end(); wb.recalc(); eq([val(wb, 'I1'), val(wb, 'J1')], [899, 'Elektronik'], 'arama hücresi değişince güncellenir');
  // lookup kısa yazımı + sıra serbestliği
  const forms = ['lookup H1 in Sayfa2 get Fiyat, Kategori to I1', 'get Fiyat, Kategori to I1 in Sayfa2 lookup H1', 'bul H1 from Sayfa2 getir Fiyat, Kategori to I1 by Ad', 'lookup H1, in Sayfa2, get Fiyat and Kategori, to I1'];
  for (const f of forms) { wb = mkb(); ok(XCMD.isCommand(f, wb), 'komut: ' + f); await mustOk(wb, f); { const by = / by /.test(f); eq([fml(wb, 'I1'), fml(wb, 'J1')], by ? ['IFERROR(INDEX(Sayfa2!C:C,IFERROR(MATCH($H$1,Sayfa2!A:A,0),MATCH(TRIM($H$1),Sayfa2!A:A,0))),"")', 'IFERROR(INDEX(Sayfa2!D:D,IFERROR(MATCH($H$1,Sayfa2!A:A,0),MATCH(TRIM($H$1),Sayfa2!A:A,0))),"")'] : ['IFERROR(INDEX(Sayfa2!C:C,IFERROR(MATCH($H$1,Sayfa2!A:A,0),IFERROR(MATCH(TRIM($H$1),Sayfa2!A:A,0),IFERROR(MATCH($H$1,Sayfa2!D:D,0),IFERROR(MATCH($H$1,Sayfa2!B:B,0),MATCH($H$1,Sayfa2!C:C,0)))))),"")', 'IFERROR(INDEX(Sayfa2!D:D,IFERROR(MATCH($H$1,Sayfa2!A:A,0),IFERROR(MATCH(TRIM($H$1),Sayfa2!A:A,0),IFERROR(MATCH($H$1,Sayfa2!D:D,0),IFERROR(MATCH($H$1,Sayfa2!B:B,0),MATCH($H$1,Sayfa2!C:C,0)))))),"")'], f); } eq(val(wb, 'I1'), '', 'boş arama hücresi → boş sonuç'); }
  wb = mkb(); r = await mustOk(wb, 'lookup H1 in Sayfa2 get all name A1, A2, A3 with list'); eq([val(wb, 'I1'), val(wb, 'K1'), fml(wb, 'I2') != null, wb.sheets[0].dv.length], ['A1', 'A3', true, 1]); has(r.messages.join(' '), 'açılır liste');
  wb.undo(); eq([val(wb, 'I1'), fml(wb, 'I2'), (wb.sheets[0].dv || []).length], [null, null, 0], 'tek geri al');
  wb = mkb(); await mustOk(wb, 'lookup H1 in Sayfa2 get Fiyat to Sayfa2!G2'); eq(fml(wb, 'G2', 'Sayfa2'), 'IFERROR(INDEX($C$2:$C$4,IFERROR(MATCH(Sayfa1!$H$1,$A$2:$A$4,0),IFERROR(MATCH(TRIM(Sayfa1!$H$1),$A$2:$A$4,0),IFERROR(MATCH(Sayfa1!$H$1,$D$2:$D$4,0),IFERROR(MATCH(Sayfa1!$H$1,$B$2:$B$4,0),MATCH(Sayfa1!$H$1,$C$2:$C$4,0)))))),"")', 'formül kaynakla aynı sayfada: tablo aralığı (bütün sütun kendini kapsayabilir)');
  for (const [t, m] of [['lookup H1 in Sayfa2', 'getirilecek'], ['lookup H1 in Sayfa2 get Yok', 'bulunamadı'], ['lookup H1 in Sayfa7 get Fiyat', 'sayfası yok']]) { const b = await run(mkb(), t); ok(!b.ok, t); has(b.error, m); ok(XCMD.isCommand(t, mkb()), 'hatalı lookup da komut sayılır: ' + t); }
  wb = mkb(); const c = await run(wb, 'lookup H1 in Sayfa2 get Fiyat to A2'); ok(!c.ok && c.needConfirm, 'dolu hücre: onay');
  await mustOk(wb, 'lookup H1 in Sayfa2 get Fiyat to A2', { confirm: async () => true }); ok(fml(wb, 'A2') != null);
});

test('set (yerine koy, baştan) · add to / append to (altına ekle) farkı', async () => {
  // boş sütun: ikisi de başlığın altından başlar
  let wb = base(); await mustOk(wb, 'list Ad choose 1,3 set H name GEREKLİ'); eq([val(wb, 'H1'), val(wb, 'H2'), val(wb, 'H3'), val(wb, 'H4')], ['GEREKLİ', 'Ali', 'Ayşe', null]);
  for (const f of ['list Ad choose 1,3 set to H', 'list Ad choose 1,3 to H', 'set H list Ad choose 1,3', 'list Ad choose 1,3 yerleştir H', 'list Ad choose 1,3 koy H']) { wb = base(); ok(XCMD.isCommand(f, wb), f); await mustOk(wb, f); eq([val(wb, 'H2'), val(wb, 'H3')], ['Ali', 'Ayşe'], f); }
  wb = base(); await mustOk(wb, 'list Ad choose 2 set H5'); eq(val(wb, 'H5'), 'Veli', 'set H5 (hücre)');
  wb = base(); await mustOk(wb, 'list Ad choose 2 set Sayfa2!G3'); eq(val(wb, 'G3', 'Sayfa2'), 'Veli', 'set Sayfa!hücre');
  // dolu sütunda fark: add / append altına ekler, set onay ister ve baştan yazar
  wb = base(); await mustOk(wb, 'list Ad choose 1,2 set H name X');
  for (const f of ['list Ad choose 3 add to H', 'list Ad choose 3 append to H', 'list Ad choose 3 ekle to H']) { const w = XCMD.sample ? null : null; const c = base(); await mustOk(c, 'list Ad choose 1,2 set H name X'); await mustOk(c, f); eq([val(c, 'H2'), val(c, 'H3'), val(c, 'H4')], ['Ali', 'Veli', 'Ayşe'], f); }
  const r = await run(wb, 'list Ad choose 3 set H'); ok(!r.ok && r.needConfirm, 'set dolu hücrede onay ister');
  await mustOk(wb, 'list Ad choose 3 set H', { confirm: async () => true }); eq([val(wb, 'H2'), val(wb, 'H3')], ['Ayşe', 'Veli'], 'set baştan yazar (üzerine)');
  // add graph / add pic ile karışmaz; sütun adı olarak set korunur
  wb = base(); await mustOk(wb, 'list Ad, Adet add to H add graph to K1'); eq([val(wb, 'H2'), (wb.sheets[0].charts || []).filter(c => c.series).length], ['Ali', 1]);
  for (const w of ['set', 'yerleştir', 'koy', 'add', 'append']) ok(XCMD.wordInfo(w), 'sözlük: ' + w);
});

// =================== 29.11: Sayfa2!Sütun yazımı · graph + from · dağılımda seri başına gerçek x ===================
test('Sayfa2!Sütun yazımı = from Sayfa2 (kaynak, koşul, sıra serbest); iki sayfa karışırsa açık hata', async () => {
  let wb = base(); await mustOk(wb, 'list Sayfa2!Fiyat, Sayfa2!Kategori if Ad == "Kalem" to H5'); eq([val(wb, 'H5'), val(wb, 'I5')], [12.5, 'Kırtasiye']);
  // from ile birebir aynı sonuç
  const a = base(), b = base(); await mustOk(a, 'list Sayfa2!Ad, Sayfa2!Fiyat sort Fiyat desc to H name X, Y'); await mustOk(b, 'list Ad, Fiyat from Sayfa2 sort Fiyat desc to H name X, Y'); eq(grid(a), grid(b), 'önek = from');
  // öneki bir kez yazmak yeter; koşulda da olur; "list" yazmadan; tırnaklı sayfa adı; aynı sayfayla from birlikte
  for (const f of ['list Sayfa2!Fiyat, Kategori if Ad == "Kalem" to H5', 'list Fiyat, Kategori if Sayfa2!Ad == "Kalem" to H5', 'Sayfa2!Fiyat, Sayfa2!Kategori if Ad == "Kalem" to H5', 'to H5 list "Sayfa2"!Fiyat, Kategori if Ad == "Kalem"', 'list Sayfa2!Fiyat, Kategori from Sayfa2 if Ad == "Kalem" to H5', 'list sayfa2!Fiyat, Kategori if Ad == "Kalem" set H5']) {
    wb = base(); ok(XCMD.isCommand(f, wb), 'komut sayılmalı: ' + f); await mustOk(wb, f); eq([val(wb, 'H5'), val(wb, 'I5')], [12.5, 'Kırtasiye'], f);
  }
  // hedefteki ve aralıktaki Sayfa! öneki kaynak sayılmaz
  wb = base(); await mustOk(wb, 'list Ad choose 2 to Sayfa2!G3'); eq(val(wb, 'G3', 'Sayfa2'), 'Veli', 'to Sayfa2!G3 hedeftir');
  wb = base(); await mustOk(wb, 'list Ad choose 2 to Sayfa2!G'); eq(val(wb, 'G2', 'Sayfa2'), 'Veli', 'to Sayfa2!G hedeftir');
  wb = base(); await mustOk(wb, 'list Sayfa2!Ad choose 2 to Arsiv!B2'); eq(val(wb, 'B2', 'Arsiv'), 'Kalem', 'kaynak Sayfa2, hedef Arsiv');
  let P = XCMD.parse('list Sayfa2!Fiyat to K5'); eq([P.errors.length, P.steps[0].from], [0, { sheet: 'Sayfa2', implicit: true }]);
  ok(!P.steps[0].blocks.some(x => x.kw === 'from'), 'örtük from için ayrı kutu olmaz (metin korunur)');
  P = XCMD.parse('list Ad to Sayfa2!E'); ok(!P.steps[0].from, 'hedef öneki from değildir');
  // iki farklı sayfa: açık hata (kutu konumuyla)
  for (const f of ['list Sayfa2!Fiyat, Arsiv!Kategori to K5', 'list Sayfa2!Fiyat from Arsiv to K5', 'list Fiyat from Sayfa2 if Arsiv!Ad == "x"']) {
    const r = await run(base(), f); ok(!r.ok, f); has(r.error, 'tek kaynak sayfa'); has(r.error, 'Sayfa2'); has(r.error, 'Arsiv');
    const Q = XCMD.parse(f); ok(Q.errors[0].s != null && Q.errors[0].e > Q.errors[0].s, 'hata konumu: ' + f);
  }
  const r = await run(base(), 'list Sayfa9!Fiyat to K5'); ok(!r.ok); has(r.error, 'sayfası yok');
  ok(XCMD.wordInfo('from') && XCMD.CARDS.some(c => c.dict && /Sayfa2!/.test(c.title)), 'sözlükte Sayfa2!Sütun girdisi');
});
test('graph + from: veri kaynak sayfadan, grafik ETKİN sayfaya (to K1 · Sayfa!hücre · etkin boş hücre · önekli eksen)', async () => {
  let wb = base(); let r = await mustOk(wb, 'graph x Ad y Fiyat from Sayfa2 to K1'); let g = gcharts(wb)[0];
  eq([gcharts(wb).length, gcharts(wb, 'Sayfa2').length], [1, 0], 'grafik etkin sayfada');
  eq([g.series[0].x, g.series[0].y, g.series[0].name, g.x, g.y], [{ sheet: 'Sayfa2', r1: 1, c1: 0, r2: 3, c2: 0 }, { sheet: 'Sayfa2', r1: 1, c1: 2, r2: 3, c2: 2 }, 'Fiyat', 10 * 88, 0]);
  eq(r.steps[0].anchor, 'K1');
  for (const f of ['from Sayfa2 graph x Ad y Fiyat to K1', 'graph K1 x Ad y Fiyat from Sayfa2', 'graph to K1 from Sayfa2 x Ad y Fiyat', 'x Ad, y Fiyat from Sayfa2 graph to K1', 'graph K1 x Sayfa2!Ad y Sayfa2!Fiyat', 'add graph to K1 x Sayfa2!Ad y Fiyat']) {
    const w = base(); await mustOk(w, f); const q = gcharts(w)[0]; ok(q, 'etkin sayfada grafik: ' + f); eq([q.series[0].x, q.series[0].y, q.x], [g.series[0].x, g.series[0].y, 880], f);
  }
  wb = base(); await mustOk(wb, 'graph x Ad y Fiyat from Sayfa2', { active: { r: 9, c: 9 } }); g = gcharts(wb)[0]; eq([g.x, g.y, g.series[0].y.sheet], [9 * 88, 9 * 26, 'Sayfa2'], 'etkin boş hücre (etkin sayfada)');
  wb = base(); await mustOk(wb, 'graph x Ad y Fiyat from Sayfa2 to Arsiv!B2'); eq([gcharts(wb).length, gcharts(wb, 'Arsiv').length, gcharts(wb, 'Arsiv')[0].series[0].y.sheet], [0, 1, 'Sayfa2'], 'üçüncü sayfaya');
  wb = base(); await mustOk(wb, 'graph x Ad y Fiyat from Sayfa2 to Sayfa2!F1'); eq([gcharts(wb, 'Sayfa2').length, gcharts(wb, 'Sayfa2')[0].series[0].y.sheet], [1, undefined], 'kaynak sayfanın kendisine');
  // süzülmüş satırlar + from: listelenen satırlardan grafik, liste etkin hücreye YAZILMAZ
  wb = base(); r = await mustOk(wb, 'list Ad, Fiyat from Sayfa2 if Fiyat > 100 add graph to K1 name Pahalılar', { active: { r: 9, c: 9 } }); g = gcharts(wb)[0];
  eq([g.title, g.series[0].y, val(wb, 'J10')], ['Pahalılar', { sheet: 'Sayfa2', c: 2, rows: [1, 3] }, null]);
  // from araya girse de grafiğin kalan parçaları (tür, boyut, başlık) sonra yazılabilir
  wb = base(); await mustOk(wb, 'graph K1 from Sayfa2 x Ad y Fiyat pie size 6x10 name Pay'); g = gcharts(wb)[0]; eq([g.type, g.title, g.w, g.series[0].y.sheet], ['pie', 'Pay', 6 * 88, 'Sayfa2']);
  const bad = await run(base(), 'graph x Ad y Yok from Sayfa2 to K1'); ok(!bad.ok); has(bad.error, 'Yok');
});
test('dağılım (scatter): her seri kendi x-y çifti; çizgide farklı sayısal x; kategori türlerinde ilk x; eski kayıt biçimi', async () => {
  const L = require('./yukle')(['formula.js', 'model.js', 'cmd.js', 'chart.js']); const XC = L.ctx.XC;
  const mkL = () => { const wb = new L.XM.Workbook(); wb.sheets = []; const sh = new L.XM.Sheet('S'); [['X1', 'Y1', 'X2', 'Y2', 'Ad'], [1, 10, 100, 5, 'a'], [2, 20, 300, 6, 'b'], [4, 15, 200, 9, 'c']].forEach((row, r) => row.forEach((v, c) => sh.cells.set(L.XM.key(r, c), { v, f: null, s: null }))); wb.sheets.push(sh); wb.recalc(); return wb; };
  const go = async cmd => { const wb = mkL(); const r = await L.XCMD.run(wb, cmd); if (!r.ok) throw new Error(cmd + ': ' + r.error); const g = wb.sheets[0].charts[0]; return { wb, r, g, d: XC.extract(wb, 0, g) }; };
  // sahte tuval: çizilen dairelerin (nokta) merkezleri kaydedilir
  const draw = (g, d) => { const arcs = []; const c2 = new Proxy({}, { get: (t, k) => k === 'measureText' ? (s => ({ width: String(s).length * 6 })) : k === 'arc' ? ((x, y) => arcs.push([Math.round(x), Math.round(y)])) : (k in t ? t[k] : () => { }), set: (t, k, v) => { t[k] = v; return true; } }); XC.draw({ clientWidth: 480, clientHeight: 300, getContext: () => c2 }, g, d); return arcs; };
  let o = await go('graph H1 x A y B x1 C y1 D scatter');
  eq([o.g.type, o.g.series.map(s => s.x), o.r.steps[0].xy], ['scatter', [{ r1: 1, c1: 0, r2: 3, c2: 0 }, { r1: 1, c1: 2, r2: 3, c2: 2 }], true], 'kayıt: seri başına x');
  has(o.r.messages.join(' '), 'kendi x-y');
  eq([o.d.xy, o.d.series[0].xs, o.d.series[1].xs, o.d.series[1].values], [true, [1, 2, 4], [100, 300, 200], [5, 6, 9]], 'veri: gerçek x');
  let a = draw(o.g, o.d); eq(a.length, 6, 'altı nokta');
  ok(a[0][0] < a[1][0] && a[1][0] < a[2][0] && a[2][0] < a[3][0] && a[3][0] < a[5][0] && a[5][0] < a[4][0], 'yatay konum gerçek x değerine göre: ' + J(a));
  // tek x, tek seri dağılım da gerçek x-y; aralıklar x değeriyle orantılı (1, 2, 4)
  o = await go('graph H1 x A y B scatter'); eq([o.d.xy, o.d.series[0].xs], [true, [1, 2, 4]]);
  a = draw(o.g, o.d); ok(a.length === 3 && Math.abs((a[2][0] - a[1][0]) - 2 * (a[1][0] - a[0][0])) <= 2, 'x aralığı orantılı (1,2,4): ' + J(a));
  // çizgi: tek ortak x → kategori ekseni (eskisi gibi); farklı sayısal x → gerçek x-y, x'e göre sıralı
  o = await go('graph H1 x A y B y1 D line'); ok(!o.d.xy, 'çizgi + ortak x: kategori');
  o = await go('graph H1 x A y B x1 C y1 D line'); eq([o.d.xy, o.r.steps[0].xy], [true, true]); a = draw(o.g, o.d); ok(a.length === 6, 'çizgi noktaları');
  // kategori türleri: ilk x kuralı sürer
  for (const t of ['column', 'bar', 'pie', 'area', 'stacked']) { o = await go('graph H1 x A y B x1 C y1 D ' + t); ok(!o.d.xy, t + ': kategori'); eq(o.d.labels, ['1', '2', '4'], t + ': etiketler ilk x'); has(o.r.messages.join(' '), 'ilk x'); }
  // metin x ile dağılım: sırayla dizilir, iletide söylenir
  o = await go('graph H1 x E y B scatter'); ok(!o.d.xy); has(o.r.messages.join(' '), 'sayısal olmadığı'); eq(o.d.labels, ['a', 'b', 'c']);
  // x'siz dağılım ve eski (alan tabanlı / x'siz) kayıtlar bozulmaz
  o = await go('graph H1 y B scatter'); ok(!o.d.xy); eq(o.d.series[0].values, [10, 20, 15]);
  const wb = mkL(); let d = XC.extract(wb, 0, { type: 'scatter', range: { r1: 0, c1: 0, r2: 3, c2: 1 } }); ok(!d.xy && d.series.length >= 1, 'alan tabanlı eski grafik');
  d = XC.extract(wb, 0, { type: 'scatter', series: [{ name: 'e', x: null, y: { r1: 1, c1: 1, r2: 3, c2: 1 } }] }); ok(!d.xy && d.labels.length === 3, 'x: null eski seri');
  d = XC.extract(wb, 0, { type: 'column', series: [{ name: 'e', x: { r1: 1, c1: 0, r2: 3, c2: 0 }, y: { r1: 1, c1: 1, r2: 3, c2: 1 } }] }); eq([!!d.xy, d.labels], [false, ['1', '2', '4']]);
  // JSON gidiş-dönüşte seri x'leri korunur
  o = await go('graph H1 x A y B x1 C y1 D scatter'); const back = L.XM.Workbook.fromJSON(JSON.parse(JSON.stringify(o.wb.toJSON()))); back.recalc();
  eq(XC.extract(back, 0, back.sheets[0].charts[0]).series[1].xs, [100, 300, 200], 'kayıt → aç');
});

test('fromSelection / options: bütün sütun, hücre + bütün sütun, bütün satır, tüm sayfa (Ctrl+A) seçiminde takılmaz (< 200 ms)', () => {
  const wb = XCMD.sample(), MR = XF.MAXR - 1, MC = XF.MAXC - 1;
  wb.begin(); wb.patchCell(0, 1, 6, { f: 'F2*0.2', v: null }); wb.end();
  const SELS = {
    'bütün sütun': [{ r1: 0, c1: 5, r2: MR, c2: 5 }],
    'iki bütün sütun': [{ r1: 0, c1: 3, r2: MR, c2: 3 }, { r1: 0, c1: 5, r2: MR, c2: 5 }],
    'hücre + bütün sütun': [{ r1: 1, c1: 6, r2: 1, c2: 6 }, { r1: 4, c1: 6, r2: 4, c2: 6 }, { r1: 6, c1: 6, r2: 6, c2: 6 }, { r1: 0, c1: 7, r2: MR, c2: 7 }],
    'bütün satır': [{ r1: 2, c1: 0, r2: 2, c2: MC }],
    'hücre + bütün satır': [{ r1: 1, c1: 3, r2: 1, c2: 3 }, { r1: 4, c1: 0, r2: 4, c2: MC }],
    'tüm sayfa (Ctrl+A)': [{ r1: 0, c1: 0, r2: MR, c2: MC }],
    'bütün satır + bütün sütun': [{ r1: 2, c1: 0, r2: 2, c2: MC }, { r1: 0, c1: 3, r2: MR, c2: 3 }]
  };
  for (const [name, R] of Object.entries(SELS)) {
    for (const kind of ['sum', 'avg', 'min', 'max', 'count', 'product', 'concat', 'def', 'new']) { const t = Date.now(); XCMD.fromSelection(wb, 0, R, kind); const ms = Date.now() - t; ok(ms < 200, `${name} / ${kind}: ${ms} ms`); }
    const t = Date.now(); const o = XCMD.options(wb, 0, R); const ms = Date.now() - t; ok(ms < 200, `${name} / options(): ${ms} ms`); ok(Array.isArray(o), name);
  }
  // sonuçlar: hücre + bütün sütun → yeni sayfa komutu tablonun VERİ satırlarıyla sınırlı ve art arda satırlar aralık olarak
  let s = XCMD.fromSelection(wb, 0, SELS['hücre + bütün sütun'], 'new'); eq(s.command, 'new all rows 2:15 only G, Net'); has(s.label, '14 satır');
  s = XCMD.fromSelection(wb, 0, [{ r1: 1, c1: 0, r2: 2, c2: 0 }, { r1: 6, c1: 0, r2: 6, c2: 1 }, { r1: 400, c1: 0, r2: 400, c2: 0 }], 'new'); eq(s.command, 'new all rows 2:3, 7 only Ürün, Müşteri', 'tablo dışı satır aktarılmaz');
  eq(XCMD.fromSelection(wb, 0, [{ r1: 500, c1: 0, r2: 900, c2: 0 }], 'new'), null, 'yalnız tablo dışı satırlar: öneri yok');
  // bütün satır: formül başvurusu seçildiği gibi, hedef kullanılan alanın hemen sağında (sayfa sonunda değil)
  s = XCMD.fromSelection(wb, 0, SELS['bütün satır'], 'sum'); ok(s && /^SUM\(/.test(s.formula) && s.target.c < 40 && s.target.r === 2, 'bütün satır toplamı: ' + J(s && [s.formula, s.target]));
  s = XCMD.fromSelection(wb, 0, SELS['hücre + bütün sütun'], 'count'); ok(s.target.r < 100, 'hedef satırı kullanılan alanın altında: ' + J(s.target));
  // gerçekten çalışır: komut kopyada yürür
  s = XCMD.fromSelection(wb, 0, SELS['hücre + bütün sütun'], 'new');
  return run(wb, s.command).then(r => { ok(r.ok, r.error); eq(wb.sheets.length, 4); });
});

// =================== 29.11: değer listesi (add gemi, uçak, vapur to F) · append K (to'suz) · başka sayfada silme / boyama ===================
const musteri = () => mk({ Sayfa1: [['Müşteri', 'Tutar', 'Durum', 'Bölge', 'Not'], ['Ali', 5200, 'Aktif', 'Ege', 'x'], ['Veli', 3100, 'Bitti', 'Marmara', null], ['Ayşe', 4800, 'Aktif', 'Ege', null], ['Can', 900, 'Aktif', 'İç', null]], Sayfa2: [['Ad', 'Adet'], ['Kalem', 3]] });
test('değer listesi: kullanıcının örneği, virgüllü / virgülsüz / tırnaklı, sayı ve tarih, dolu sütun, set farkı', async () => {
  let wb = musteri(); let r = await mustOk(wb, 'add gemi, uçak, vapur to F name UZAK');
  eq(['F1', 'F2', 'F3', 'F4', 'F5'].map(a => val(wb, a)), ['UZAK', 'gemi', 'uçak', 'vapur', null]); has(r.messages.join(' '), 'F sütununa (başlık: «UZAK») 3 değer eklendi (F2:F4)');
  eq(r.steps[0].kind, 'write'); eq(r.steps[0].range, 'F2:F4'); eq(r.steps[0].cells.length, 3, 'blok şeridi ön izlemesi için rec');
  // virgülsüz: boşluk ayırır; virgüllü: virgül ayırır, aradaki boşluklu sözcükler tek değer; tırnak tek değer
  for (const [f, want] of [['add gemi uçak vapur to F', ['gemi', 'uçak', 'vapur']], ['add kara yolu, gemi to F', ['kara yolu', 'gemi']], ['add "kara yolu" gemi to F', ['kara yolu', 'gemi']],
    ['ekle gemi,uçak to F', ['gemi', 'uçak']], ["add Ali'nin, Veli'nin to F", ["Ali'nin", "Veli'nin"]], ['list "gemi", "uçak" to F', ['gemi', 'uçak']], ['append gemi, uçak to F', ['gemi', 'uçak']]]) {
    wb = musteri(); ok(XCMD.isCommand(f, wb), 'komut: ' + f); await mustOk(wb, f); eq(want.map((_, i) => val(wb, 'F' + (i + 2))), want, f); eq(val(wb, 'F' + (want.length + 2)), null, f);
  }
  // sayılar sayı, tarihler tarih (seri + dd.mm.yyyy), tırnaklı sayı metin kalır
  wb = musteri(); await mustOk(wb, 'add 5, 12.5, 1.250,50, 12,5, 30.11.2026, "00123" to G');
  eq(['G2', 'G3', 'G4', 'G5', 'G7'].map(a => val(wb, a)), [5, 12.5, 1250.5, 12.5, '00123']);
  eq([typeof val(wb, 'G6'), cell(wb, 'G6').s.nf, wb.display(0, 5, 6)], ['number', 'dd.mm.yyyy', '30.11.2026']);
  wb = musteri(); await mustOk(wb, 'add 5,10,15 to G'); eq([val(wb, 'G2'), val(wb, 'G3'), val(wb, 'G4')], [5, 10, 15], 'sayı olmayan virgüllü yazım ayrılır');
  // dolu sütun: add altına ekler (başlık değişmez, iletide söylenir); set baştan yazar ve onay ister
  wb = musteri(); await mustOk(wb, 'add gemi to F name UZAK'); r = await mustOk(wb, 'add uçak, vapur to F name BAŞKA');
  eq(['F1', 'F2', 'F3', 'F4'].map(a => val(wb, a)), ['UZAK', 'gemi', 'uçak', 'vapur']); has(r.messages.join(' '), 'değiştirilmedi');
  wb = musteri(); await mustOk(wb, 'add gemi, uçak to F'); r = await run(wb, 'set tren to F'); ok(!r.ok && r.needConfirm, 'set dolu hücrede onay ister');
  await mustOk(wb, 'set tren to F', { confirm: async () => true }); eq([val(wb, 'F2'), val(wb, 'F3')], ['tren', 'uçak'], 'set baştan yazar');
  // name yoksa ve başlık boşsa başlık boş kalır, değerler başlık satırının altından başlar
  wb = musteri(); await mustOk(wb, 'add gemi to F'); eq([val(wb, 'F1'), val(wb, 'F2')], [null, 'gemi']);
});
test('değer listesi: hedefler (to F5 · Sayfa2!F · in Sayfa2 · sayfa · new · etkin hücre), color, Ctrl+Z', async () => {
  let wb = musteri(); await mustOk(wb, 'add gemi, uçak to F5'); eq([val(wb, 'F4'), val(wb, 'F5'), val(wb, 'F6')], [null, 'gemi', 'uçak']);
  wb = musteri(); await mustOk(wb, 'add gemi to F5 name UZAK'); eq([val(wb, 'F5'), val(wb, 'F6')], ['UZAK', 'gemi'], 'hücre + name: başlık o hücreye');
  for (const f of ['add gemi, uçak to Sayfa2!C name UZAK', 'add gemi, uçak to C in Sayfa2 name UZAK', 'add gemi, uçak from Sayfa2 to C name UZAK', 'add gemi uçak to Sayfa2!C name UZAK']) {
    wb = musteri(); ok(XCMD.isCommand(f, wb), 'komut: ' + f); const r = await mustOk(wb, f);
    eq([val(wb, 'C1', 'Sayfa2'), val(wb, 'C2', 'Sayfa2'), val(wb, 'C3', 'Sayfa2'), val(wb, 'F2')], ['UZAK', 'gemi', 'uçak', null], f); has(r.messages.join(' '), '«Sayfa2» sayfasında', f); eq(wb.active, 0, 'etkin sayfa değişmez');
  }
  wb = musteri(); await mustOk(wb, 'add Silgi, Defter to Sayfa2'); eq([val(wb, 'A3', 'Sayfa2'), val(wb, 'A4', 'Sayfa2')], ['Silgi', 'Defter'], 'sayfanın ilk sütununun altına');
  wb = musteri(); await mustOk(wb, 'add 7, 9 to Sayfa2 name Adet'); eq([val(wb, 'B3', 'Sayfa2'), val(wb, 'A3', 'Sayfa2')], [7, null], 'name = sayfadaki başlık → o sütun');
  // new: yeni sayfa açar, A1 başlık
  wb = musteri(); let r = await mustOk(wb, 'new add gemi uçak vapur to A name UZAK'); eq(grid(wb, 'Sonuç'), [['UZAK'], ['gemi'], ['uçak'], ['vapur']]); eq(r.newSheet, 'Sonuç'); eq(wb.sheets[wb.active].name, 'Sonuç');
  await mustOk(wb, 'new add tren to C'); eq([val(wb, 'C2', 'Sonuç 2'), val(wb, 'A2', 'Sonuç 2')], ['tren', null]);
  wb = musteri(); await mustOk(wb, 'new add gemi, uçak to Ulaşım name UZAK'); eq(grid(wb, 'Ulaşım'), [['UZAK'], ['gemi'], ['uçak']], 'to Ad → yeni sayfanın adı');
  // to yoksa etkin boş hücre
  wb = musteri(); await mustOk(wb, 'add gemi, uçak', { active: { r: 9, c: 7 } }); eq([val(wb, 'H10'), val(wb, 'H11')], ['gemi', 'uçak']);
  r = await run(musteri(), 'add gemi, uçak'); ok(!r.ok); has(r.error, 'nereye');
  // color: yazılan hücreler boyanır; geri al tek adım
  wb = musteri(); await mustOk(wb, 'add gemi, uçak to F name UZAK color yellow'); ok(bg(wb, 'F2') && bg(wb, 'F3') && !bg(wb, 'F1') && !bg(wb, 'F4'));
  wb.undo(); eq([val(wb, 'F1'), val(wb, 'F2'), bg(wb, 'F2')], [null, null, null], 'Ctrl+Z');
  wb = musteri(); await mustOk(wb, 'new add gemi to A'); wb.undo(); eq([wb.sheetIndex('Sonuç'), wb.sheets[wb.active].name], [-1, 'Sayfa1'], 'Ctrl+Z açılan sayfayı da kaldırır');
  wb = musteri(); await mustOk(wb, 'add gemi to Sayfa2!C'); wb.undo(); eq(val(wb, 'C2', 'Sayfa2'), null);
});
test('değer listesi: sütun adı eski anlam, karışık liste / süzgeç / yazım hatası açık hata, isCommand', async () => {
  // tırnaksız sözcük tablonun başlığı ya da tek BÜYÜK harfse sütun: add Ürün to K = list Ürün append to K
  let wb = base(); await mustOk(wb, 'add Ad to K'); eq([val(wb, 'K1'), val(wb, 'K2'), val(wb, 'K7')], ['Ad', 'Ali', 'Ece']);
  wb = base(); await mustOk(wb, 'add Ad, Adet to K'); eq([val(wb, 'K2'), val(wb, 'L2')], ['Ali', 10]);
  wb = base(); await mustOk(wb, 'add A to K'); eq(val(wb, 'K2'), 'Ali', 'tek büyük harf = sütun');
  wb = base(); await mustOk(wb, 'add Ad to K if Adet > 20'); eq([val(wb, 'K2'), val(wb, 'K3')], ['Veli', 'Ayşe'], 'sütun gönderirken süzgeç çalışır');
  wb = base(); await mustOk(wb, 'add "Ad", "Adet" to K'); eq([val(wb, 'K2'), val(wb, 'K3')], ['Ad', 'Adet'], 'tırnak = değer (add)');
  wb = base(); await mustOk(wb, 'list "Ad" to K'); eq(val(wb, 'K2'), 'Ali', 'list "Başlık" eskisi gibi sütun');
  let r = await run(base(), 'add Ad, gemi to K'); ok(!r.ok); has(r.error, 'Karışık liste'); has(r.error, '"Ad"');
  for (const [f, w] of [['add gemi, uçak to K if Adet > 5', '`if`'], ['add gemi, uçak to K rows 2:3', '`rows`'], ['add gemi, uçak to K sort Adet', '`sort`'], ['add gemi to K link', 'link']]) { r = await run(base(), f); ok(!r.ok, f); has(r.error, w, f); }
  r = await run(base(), 'add Adt to K'); ok(!r.ok); has(r.error, '`Adet` mı'); has(r.error, '"Adt"');
  r = await run(base(), 'add gemi to kahve'); ok(!r.ok); has(r.error, 'sütun ya da sayfa yok');
  r = await run(base(), 'add gemi to K in Yok'); ok(!r.ok); has(r.error, 'sayfası yok');
  r = await run(base(), 'new add gemi to Sayfa2!A'); ok(!r.ok); has(r.error, 'new');
  const yes = ['add gemi, uçak, vapur to F name UZAK', 'add 5, 10, 15 to G', 'add gemi uçak vapur to F', 'set gemi, uçak to H', 'list "gemi", "uçak" to F', 'new add gemi uçak vapur to A name UZAK', 'add gemi to Sayfa2!F', 'add gemi to F in Sayfa2', 'add "a", "b"', 'add Ad to K'];
  const no = ['add some milk to coffee', 'add sugar and milk', 'add gemi, uçak', 'add me to the list', 'append to', 'add gemi to F in Narnia', 'ekle bakalım'];
  wb = base(); for (const t of yes) ok(XCMD.isCommand(t, wb), 'komut sayılmalı: ' + t); for (const t of no) ok(!XCMD.isCommand(t, wb), 'komut SAYILMAMALI: ' + t);
  // eski biçimler bozulmadı
  const P = XCMD.parse('append Sayfa2 choose Ürün'); ok(!P.steps[0].values && P.steps[0].append === 'Sayfa2');
  ok(!XCMD.parse('list Ad choose 1,3 add to K').steps[0].values && !XCMD.parse('set H list Ad').steps[0].values && !XCMD.parse('add graph to K1').steps[0].values);
  ok(XCMD.CARDS.some(c => c.template === 'add gemi, uçak, vapur to F name UZAK'), 'sözlük kartı');
});
test('append K / add K5 (to\'suz) = append to; kullanıcının örneği: list Müşteri and Tutar if Tutar > 4000 append K name Fazla', async () => {
  let wb = musteri(); const f = 'list Müşteri and Tutar if Tutar > 4000 append K name Fazla';
  ok(XCMD.isCommand(f, wb)); let r = await mustOk(wb, f);
  eq([val(wb, 'K1'), val(wb, 'L1'), val(wb, 'K2'), val(wb, 'L2'), val(wb, 'K3'), val(wb, 'L3'), val(wb, 'K4')], ['Fazla', 'Tutar', 'Ali', 5200, 'Ayşe', 4800, null]);
  // ikinci kez: altına ekler (append)
  await mustOk(wb, 'list Müşteri if Tutar < 1000 add K'); eq(val(wb, 'K4'), 'Can');
  for (const g of ['name Fazla append K list Müşteri and Tutar if Tutar > 4000', 'list Müşteri, Tutar if Tutar > 4000 ekle K name Fazla color green']) {
    wb = musteri(); await mustOk(wb, g); eq([val(wb, 'K1'), val(wb, 'K2'), val(wb, 'K3')], ['Fazla', 'Ali', 'Ayşe'], g);
  }
  wb = musteri(); await mustOk(wb, 'list Müşteri and Tutar if Tutar > 4000 append K5 name Fazla'); eq([val(wb, 'K5'), val(wb, 'K6'), val(wb, 'L7')], ['Fazla', 'Ali', 4800], 'append K5: hücre + name');
  wb = musteri(); await mustOk(wb, 'list Müşteri append Bölge if Durum == "Bitti"'); eq(val(wb, 'D6'), 'Veli', 'başlık adı da hedef olur');
  // sayfa adı kazanır (eski anlam) + ipucu
  wb = mk({ Sayfa1: [['Ad'], ['x']], K: [['Ad'], ['y']] }); r = await mustOk(wb, 'append K choose all', { chooseTerm: 'y' }); eq(val(wb, 'A3'), 'y'); has(r.messages.join(' '), 'append to K');
  // eski: append Sayfa2 choose … çalışıyor
  wb = base(); await mustOk(wb, 'append Sayfa2 choose', { chooseTerm: 'Klavye' }); eq(val(wb, 'A8'), 'Klavye');
  ok(XCMD.targetOf(musteri(), 'list Müşteri append K').letter === 'K', 'targetOf (ön izleme) append K');
});
test('başka sayfada silme / boyama: del K from Sayfa2 · del Sayfa2!K · del Sayfa2!F2:F5 · clear · del if · color', async () => {
  const A = { active: { r: 12, c: 9 } };   // gerçek kullanımda etkin hücre hep verilir (boş hücre hedefe dönüşmemeli)
  let wb = base(); let r = await mustOk(wb, 'del Adet from Sayfa2', A); eq(grid(wb, 'Sayfa2')[0], ['Ad', 'Fiyat', 'Kategori']); eq(val(wb, 'B1'), 'Adet', 'etkin sayfa dokunulmadı'); has(r.messages[0], '«Sayfa2» sayfasında sütun silindi');
  wb = base(); await mustOk(wb, 'del Sayfa2!Adet', A); eq(grid(wb, 'Sayfa2')[0], ['Ad', 'Fiyat', 'Kategori']);
  wb = base(); r = await mustOk(wb, 'del Sayfa2!B2:B3', A); eq([val(wb, 'B2', 'Sayfa2'), val(wb, 'B3', 'Sayfa2'), val(wb, 'B4', 'Sayfa2'), val(wb, 'B2')], [null, null, 1, 10]); has(r.messages[0], '«Sayfa2» sayfasında B2:B3');
  wb = base(); await mustOk(wb, 'clear Adet from Sayfa2', A); eq([val(wb, 'B1', 'Sayfa2'), val(wb, 'B2', 'Sayfa2')], ['Adet', null]);
  wb = base(); r = await mustOk(wb, 'del if Adet == 2 from Sayfa2', A); eq(grid(wb, 'Sayfa2').map(x => x[0]), ['Ad', 'Kalem', 'Klavye']); eq(grid(wb, 'Sayfa1').length, 7, 'etkin sayfaya satır eklenmedi'); has(r.messages.join(' '), '«Sayfa2» sayfasında 1 satır silindi');
  wb = base(); await mustOk(wb, 'del Fiyat from Sayfa2 if Adet > 50', A); eq([val(wb, 'C3', 'Sayfa2'), val(wb, 'C2', 'Sayfa2')], [null, 899]);
  wb = base(); r = await mustOk(wb, 'Fiyat color yellow from Sayfa2', A); ok(bg(wb, 'C2', 'Sayfa2') && !bg(wb, 'C2')); has(r.messages[0], '«Sayfa2» sayfasında');
  wb = base(); await mustOk(wb, 'Sayfa2!B2 color yellow', A); ok(bg(wb, 'B2', 'Sayfa2') && !bg(wb, 'B3', 'Sayfa2') && !bg(wb, 'B2'));
  wb = base(); await mustOk(wb, 'color red if Adet > 50 from Sayfa2', A); ok(bg(wb, 'A3', 'Sayfa2') && !bg(wb, 'A2', 'Sayfa2')); eq(grid(wb, 'Sayfa1').length, 7);
  wb = base(); await mustOk(wb, 'del Sayfa2!B2:B3', A); wb.undo(); eq(val(wb, 'B2', 'Sayfa2'), 2, 'Ctrl+Z');
  for (const t of ['del Adet from Sayfa2', 'del Sayfa2!Adet', 'del Sayfa2!B2:B3', 'clear Adet from Sayfa2', 'del if Adet == 0 from Sayfa2', 'Fiyat color yellow from Sayfa2', 'Sayfa2!B2 color yellow']) ok(XCMD.isCommand(t, base()), 'komut: ' + t);
  // grafik eksenindeki Sayfa!aralık kaynak sayılmaz (eski)
  ok(!XCMD.parse('add graph to K1 x Sayfa2!A2:A4 y Sayfa2!C2:C4').steps[0].from);
  wb = base(); await mustOk(wb, 'list Sayfa2!B2 to K'); eq(val(wb, 'K2'), 2, 'başka sayfanın hücresi etkin sayfaya');
});

// =================== 29.11: same row (karşısına yazma) · sütun sütun / koşullu renk ===================
const urun = () => mk({ Sayfa1: [['Ürün', 'Fiyat', 'Adet'], ['Kalem', 15, 3], ['Çanta', 2500, 1], ['Defter', 40, 5], ['Laptop', 3500, 2], ['Saat', 2100, 1]], Sayfa2: [] });
const col2 = (wb, L, sheet) => [2, 3, 4, 5, 6].map(r => val(wb, L + r, sheet));
test('same row: uyan satırlar kaynağın karşısına; eşanlamlılar; başka sayfa; uymayan satır silinmez; çakışma hataları', async () => {
  let wb = urun(); let r = await mustOk(wb, 'list Ürün, Fiyat if Fiyat > 2000 same row to K name Kalem, Pahalı');
  eq([val(wb, 'K1'), val(wb, 'L1')], ['Kalem', 'Pahalı']); eq(col2(wb, 'K'), [null, 'Çanta', null, 'Laptop', 'Saat']); eq(col2(wb, 'L'), [null, 2500, null, 3500, 2100]);
  ok(r.steps[0].sameRow && r.steps[0].cells.length === 6, 'rec: sameRow + hücreler (blok ön izlemesi)'); has(r.messages.join(' '), 'aynı satırlara');
  // varsayılan değişmedi: sıkışık (üstten) yazar
  wb = urun(); await mustOk(wb, 'list Ürün if Fiyat > 2000 to K'); eq(col2(wb, 'K'), ['Çanta', 'Laptop', 'Saat', null, null]);
  for (const f of ['list Ürün if Fiyat > 2000 same rows to K', 'list Ürün if Fiyat > 2000 aynı satır to K', 'list Ürün if Fiyat > 2000 to K aynı satıra', 'list Ürün if Fiyat > 2000 karşısına to K', 'list Ürün if Fiyat > 2000 yanına to K', 'beside to K list Ürün if Fiyat > 2000', 'Fiyat > 2000 list Ürün same row to K']) {
    wb = urun(); ok(XCMD.isCommand(f, wb), 'komut: ' + f); await mustOk(wb, f); eq(col2(wb, 'K'), [null, 'Çanta', null, 'Laptop', 'Saat'], f);
  }
  // başka sayfa: aynı satır numarası
  wb = urun(); r = await mustOk(wb, 'list Ürün if Fiyat > 2000 same row to Sayfa2!B'); eq(col2(wb, 'B', 'Sayfa2'), [null, 'Çanta', null, 'Laptop', 'Saat']); has(r.messages.join(' '), '«Sayfa2» sayfasında');
  // uymayan satırlardaki eski değer silinmez; dolu uyan hücre onay ister
  wb = urun(); await mustOk(wb, 'add x, y, z, t, u to K'); r = await run(wb, 'list Ürün if Fiyat > 2000 same row to K'); ok(!r.ok && r.needConfirm); has(r.error, '3 dolu hücre', 'yalnız uyan 3 hücre sorulur');
  await mustOk(wb, 'list Ürün if Fiyat > 2000 same row to K', { overwrite: true }); eq(col2(wb, 'K'), ['x', 'Çanta', 'z', 'Laptop', 'Saat']);
  wb.undo(); eq(col2(wb, 'K'), ['x', 'y', 'z', 't', 'u'], 'Ctrl+Z');
  for (const [f, w] of [['list Ürün same row to K5', 'hücreden aşağı'], ['list Ürün sort Fiyat same row to K', 'sort'], ['list Ürün top 2 Fiyat same row to K', 'top'], ['list Ürün choose 1,3 same row to K', 'choose'], ['list Ürün unique same row to K', 'unique'],
    ['list Ürün same row append to K', 'append to'], ['list Ürün same row', 'hedef sütun'], ['list Ürün same row to Yedek', 'hedef sütun'], ['add a, b same row to K', 'same row']]) { r = await run(urun(), f); ok(!r.ok, f); has(r.error, w, f); }
  ok(XCMD.wordInfo('karşısına') && XCMD.wordInfo('same'), 'sözlük'); for (const t of ['aynı satır', 'yanına', 'sit beside me', 'karşısına geç']) ok(!XCMD.isCommand(t, urun()), 'komut SAYILMAMALI: ' + t);
});
test('sütun sütun renk: color yellow Pahalı · color yellow K · birden çok renk · when / ikinci if koşulu · eski davranış', async () => {
  const U = 'list Ürün, Fiyat if Fiyat > 2000 same row to K name Kalem, Pahalı';
  let wb = urun(); await mustOk(wb, U + ' color yellow Pahalı'); eq([2, 3, 4, 5, 6].map(r => !!bg(wb, 'L' + r)), [false, true, false, true, true]); ok(!bg(wb, 'K3') && !bg(wb, 'L1'), 'yalnız Pahalı veri hücreleri');
  wb = urun(); await mustOk(wb, U + ' color yellow L'); ok(bg(wb, 'L3') && !bg(wb, 'K3'), 'hedef harfiyle');
  wb = urun(); await mustOk(wb, U + ' color yellow Fiyat'); ok(bg(wb, 'L3') && !bg(wb, 'K3') && !bg(wb, 'B3'), 'kaynak adıyla → yazıldığı sütun');
  // kullanıcının ikinci cümlesi + sıra serbest
  const F2 = [U + ' color green Kalem color red Pahalı when Fiyat > 3000', 'color green Kalem color red Pahalı when Fiyat > 3000 ' + U, 'name Kalem, Pahalı color red Pahalı olunca Fiyat > 3000 same row color green Kalem to K list Ürün, Fiyat if Fiyat > 2000',
    U + ' color green Kalem color red Pahalı if Fiyat > 3000'];
  let ref = null;
  for (const f of F2) {
    wb = urun(); ok(XCMD.isCommand(f, wb), 'komut: ' + f); const r = await mustOk(wb, f); const snap = J(wb.toJSON());
    if (!ref) { ref = snap; eq([bg(wb, 'K3'), bg(wb, 'K5'), bg(wb, 'K6'), bg(wb, 'L3'), bg(wb, 'L5'), bg(wb, 'L6'), bg(wb, 'K2')], ['#c6efce', '#c6efce', '#c6efce', null, '#ffc7ce', null, null]); has(r.messages.join(' '), 'Renk:'); }
    else eq(snap, ref, 'sıra: ' + f);
  }
  // koşul sıkışık yazımda da kaynak satırla değerlendirilir; value kullanılabilir
  wb = urun(); await mustOk(wb, 'list Ürün, Fiyat if Fiyat > 2000 to K name Kalem, Pahalı color red Pahalı when value == "Laptop"'); eq([bg(wb, 'L2'), bg(wb, 'L3'), bg(wb, 'L4')], [null, '#ffc7ce', null], 'value = ilk kaynak (Ürün)');
  wb = urun(); await mustOk(wb, 'list Ürün, Fiyat if Fiyat > 2000 to K name Kalem, Pahalı color red Pahalı when Fiyat > 3000'); eq([bg(wb, 'L2'), bg(wb, 'L3'), bg(wb, 'L4')], [null, '#ffc7ce', null], 'sıkışık: Laptop 2. yazılan satır');
  // eski: tek if = süzgeç, color = bütün yazılan hücreler
  wb = urun(); await mustOk(wb, 'list Ürün, Fiyat to K color red if Fiyat > 2000'); eq([val(wb, 'K2'), val(wb, 'K4'), val(wb, 'K5'), !!bg(wb, 'K2'), !!bg(wb, 'L4')], ['Çanta', 'Saat', null, true, true]);
  wb = urun(); await mustOk(wb, 'list Ürün, Fiyat if Fiyat > 2000 to K name Kalem, Pahalı color yellow'); ok(bg(wb, 'K2') && bg(wb, 'L4') && !bg(wb, 'K5'));
  // hedefsiz boyama (st.paint) ile çakışmaz: F color yellow · color yellow F2:F4 · make yellow B2
  wb = urun(); let r = await mustOk(wb, 'Fiyat color yellow'); ok(!r.list && bg(wb, 'B2') && !bg(wb, 'A2'));
  wb = urun(); await mustOk(wb, 'color yellow B2:B3 if Fiyat > 100'); ok(bg(wb, 'B3') && !bg(wb, 'B2'));
  wb = urun(); await mustOk(wb, 'color red when Fiyat > 3000'); ok(bg(wb, 'A5') && !bg(wb, 'A3'), 'hedefsiz when = süzgeç');
  // hatalar
  r = await run(urun(), U + ' color yellow Ucuz'); ok(!r.ok); has(r.error, 'yazılan sütunlardan biri değil'); has(r.error, 'L «Pahalı»');
  r = await run(urun(), 'Fiyat color yellow Adet color red'); ok(!r.ok); has(r.error, 'Birden çok `color`');
  r = await run(urun(), U + ' color red Pahalı when'); ok(!r.ok); has(r.error, 'koşul gerekli');
  // değer listesinde sütun rengi olur, koşullu renk olmaz
  wb = urun(); await mustOk(wb, 'add gemi, uçak to K name UZAK color yellow UZAK'); ok(bg(wb, 'K2') && bg(wb, 'K3'));
  r = await run(urun(), 'add gemi to K color red when Fiyat > 5'); ok(!r.ok); has(r.error, 'koşullu renk');
  // önünde color yoksa when / olunca = if (süzgeç): kullanıcının cümlesi `list A when > 10`
  for (const [w, f] of [['list B when > 10', 'list B if > 10'], ['list Fiyat when > 2000 to K', 'list Fiyat if > 2000 to K'], ['list Ürün when Fiyat > 2000 to K', 'list Ürün if Fiyat > 2000 to K'],
    ['get Ürün olunca Fiyat > 2000 to K', 'get Ürün if Fiyat > 2000 to K'], ['list Ürün, Fiyat when Fiyat > 2000 to K color red', 'list Ürün, Fiyat if Fiyat > 2000 to K color red'],
    ['list Fiyat when > 2000 to K then color them red', 'list Fiyat if > 2000 to K then color them red'], ['list Ürün when Fiyat > 2000 and Adet < 2 to K', 'list Ürün if Fiyat > 2000 and Adet < 2 to K']]) {
    const a = urun(), b = urun(); ok(XCMD.isCommand(w, a), 'komut: ' + w); await mustOk(a, w); await mustOk(b, f); eq(J(a.toJSON()), J(b.toJSON()), w);
  }
  wb = urun(); await mustOk(wb, 'list Ürün when Fiyat > 2000 to K'); eq([val(wb, 'K2'), val(wb, 'K4'), val(wb, 'K5')], ['Çanta', 'Saat', null], 'when = süzgeç');
  const P = XCMD.parse(U + ' color green Kalem color red Pahalı when Fiyat > 3000'); eq(P.errors, []); eq(P.steps[0].colorRules.map(c => [c.value, c.cols, c.cond && c.cond.src]), [['green', ['Kalem'], null], ['red', ['Pahalı'], 'Fiyat > 3000']]);
});

// =================== 29.11: sütun boyu lookup · aynı sayfada lookup ===================
const siparis = () => mk({ Sayfa1: [['Ürün', 'Adet', 'Kategori'], ['Kalem', 3, null], ['Klavye', 1, null], ['Silgi', 4, null], ['Kulaklık', 2, null]],
  Sayfa2: [['Ad', 'Fiyat', 'Kategori'], ['Kulaklık', 899, 'Elektronik'], ['Kalem', 12.5, 'Kırtasiye'], ['Klavye', 1250, 'Elektronik']], Bos: [] });
test('arama kutusu: to C19 and D19 · to C19:D19 · by yoksa kutunun sütunu / değerin bulunduğu sütun (29.11 kullanıcı)', async () => {
  const rows = [['Sipariş', 'Ürün', 'Müşteri', 'Fiyat'], ['S1', 'Kalem', 'Ali', 10], ['S2', 'Defter', 'Veli', 25], ['S3', 'Silgi', 'Ayşe', 5]];
  const lk = v => { const r = rows.map(x => x.slice()); while (r.length < 18) r.push([]); r.push([null, v]); return mk({ Sayfa1: r }); };
  for (const t of ['lookup B19 get Müşteri and Fiyat to C19 and D19', 'lookup B19 get Müşteri, Fiyat to C19, D19', 'lookup B19 get Müşteri ve Fiyat to C19:D19', 'lookup B19 get Müşteri, Fiyat to C19 D19', 'lookup B19 get Müşteri and Fiyat', 'bul B19 getir Müşteri, Fiyat to C19']) {
    const wb = lk('Defter'); await mustOk(wb, t); eq([val(wb, 'C19'), val(wb, 'D19')], ['Veli', 25], t);
  }
  let wb = lk('Defter'); await mustOk(wb, 'lookup B19 get Müşteri, Fiyat to E19 and C19'); eq([val(wb, 'E19'), val(wb, 'C19'), val(wb, 'D19')], ['Veli', 25, null], 'hedef sırası serbest');
  wb = lk(null); await mustOk(wb, 'lookup B19 get Müşteri, Fiyat to C19'); ok(/\$B\$2:\$B\$4/.test(fml(wb, 'C19')), 'kutu boş: altında durduğu Ürün sütununda arar');
  wb = mk({ Sayfa1: [['Sipariş', 'Ürün', 'Müşteri'], ['S1', 'Kalem', 'Ali'], ['S2', 'Defter', 'Veli'], [], ['Veli']] }); await mustOk(wb, 'lookup A5 get Ürün to B5'); eq(val(wb, 'B5'), 'Defter', 'değer Müşteri sütununda bulundu');
  wb = lk('Defter'); await mustOk(wb, 'lookup B19 by Sipariş get Müşteri to C19'); eq(val(wb, 'C19'), '', 'by yazılınca o sütun');
  const b = await run(lk('Defter'), 'lookup B19 get Müşteri, Fiyat to C19, D19, E19'); ok(!b.ok); has(b.error, '2 sütun getiriliyor ama 3 hedef');
  wb = lk('Defter'); await mustOk(wb, 'lookup B19 get Müşteri, Fiyat to C19, E19 name Kim, Tutar'); eq([val(wb, 'C19'), val(wb, 'E19'), val(wb, 'C20'), val(wb, 'E20')], ['Kim', 'Tutar', 'Veli', 25], 'name: başlık hedefe, değer altına');
});
test('cmdSteps: yazarken komutun parçaları (✓ yazıldı · ✎ şimdi · → sıradaki) ve hazır', () => {
  const wb = base(); const S = t => { const s = XCMD.cmdSteps(t, wb, 0); return s ? s.cmd + ':' + s.slots.map(o => o.state[0] + o.kw).join(',') + '>' + (s.next ? s.next.kw : '-') + (s.ready ? '!' : '') : null; };
  eq(S('lookup '), 'lookup:nlookup,tby,tget,tto,tin,twith list>lookup');
  eq(S('lookup B19 '), 'lookup:dlookup,tby,nget,tto,tin,twith list>get');
  eq(S('lookup B19 by Ad get '), 'lookup:dlookup,dby,nget,tto,tin,twith list>get');
  eq(S('lookup B19 by Ad get Adet, C'), 'lookup:dlookup,dby,nget,tto,tin,twith list>-!');
  eq(S('lookup B19 get Adet to C19 and D19 with list'), 'lookup:dlookup,tby,dget,dto,tin,dwith list>-!');
  eq(S('bul Ad in Sayfa2 getir Fiyat'), 'lookupCol:dbul,din,tby,nget,nto,tname>to');
  eq(S('list Ad if '), 'list:dlist,tin,nif,tsort,ttop,tto,tname,tlive>if');
  eq(S('rule Fiyat > 3 '), 'rule:drule,tif,ncolor>color');
  eq(S('sum Fiyat '), 'agg:dsum,tif,tto>-!');
  eq(S('graph x Ad '), 'graph:dx,ny,tto>y');
  for (const t of ['Ali Veli', '=A1+1', '', 'lookup B19 get A -> list A']) eq(S(t), null, JSON.stringify(t));
  has(XCMD.cmdSteps('lookup B19 ', wb, 0).next.ex, 'Adet', 'örnek gerçek başlıkla');
});
test('lookup: «Ad» sütunu (name eşanlamlısı) sütun adı olarak çalışır; name başlığı bozulmaz; sütun harfi de olur', async () => {
  const mk2 = () => mk({ Sayfa1: [['Kod', 'Ad', 'Fiyat'], ['K1', 'Kalem', 10], ['K2', 'Silgi', 5], [], ['K2']], Sayfa2: [['Ad', 'Tür'], ['Kalem', 'Kırtasiye'], ['Silgi', 'Okul']] });
  const row5 = w => [1, 2, 3, 4].map(c => w.display(0, 4, c)).join('|');
  for (const [t, want] of [['lookup A5 get Ad, Fiyat', 'Silgi|5||'], ['lookup A5 get Ad', 'Silgi|||'], ['lookup A5 get Fiyat, Ad to B5', '5|Silgi||'], ['lookup A5 get Ad and Fiyat to D5 and E5', '||Silgi|5'], ['lookup A5 by A get B, C', 'Silgi|5||']]) {
    const w = mk2(); await mustOk(w, t, { overwrite: true }); eq(row5(w), want, t);
  }
  let w = mk2(); await mustOk(w, 'lookup A5 get Ad to B5 name Ürün', { overwrite: true }); eq([val(w, 'B5'), val(w, 'B6')], ['Ürün', 'Silgi'], 'name başlık');
  w = mk2(); await mustOk(w, 'lookup A5 get Fiyat name Tutar', { overwrite: true }); eq([val(w, 'B5'), val(w, 'B6')], ['Tutar', 5]);
  w = mk2(); await mustOk(w, 'bul Ad in Sayfa2 getir Tür to D', { overwrite: true }); eq([val(w, 'D2'), val(w, 'D3')], ['Kırtasiye', 'Okul'], 'sütun boyu: Ad');
});
test('sütun boyu lookup: lookup Ürün in Sayfa2 get Kategori to C — her satıra göreli canlı formül; çok sütun, name, by, Türkçe, onay, hatalar', async () => {
  let wb = siparis(); let r = await mustOk(wb, 'lookup Ürün in Sayfa2 get Kategori to C', { overwrite: false });
  eq(fml(wb, 'C2'), 'IFERROR(INDEX(Sayfa2!C:C,MATCH(A2,Sayfa2!A:A,0)),"")'); eq(fml(wb, 'C5'), 'IFERROR(INDEX(Sayfa2!C:C,MATCH(A5,Sayfa2!A:A,0)),"")');
  eq([2, 3, 4, 5].map(n => val(wb, 'C' + n)), ['Kırtasiye', 'Elektronik', '', 'Elektronik']); eq(val(wb, 'C1'), 'Kategori', 'dolu başlık korunur');
  has(r.messages[0], '«Ürün» sütununun her satırı'); has(r.messages[0], '1 satırın değeri kaynakta yok'); eq([r.steps[0].kind, r.steps[0].mode, r.steps[0].cells.length], ['lookup', 'column', 4]);
  // canlı: kaynak değişince güncellenir
  wb.begin(); wb.patchCell(1, 2, 2, { v: 'Ofis', f: null }); wb.end(); wb.recalc(); eq(val(wb, 'C2'), 'Ofis');
  // anahtar: aynı adlı başlık yoksa ilk metin sütunu; by ile; çok sütun + name; Türkçe; sıra serbest; yeni başlıklı sütun
  for (const f of ['lookup Ürün in Sayfa2 get Fiyat, Kategori to E name Birim, Tür', 'bul Ürün in Sayfa2 getir Fiyat ve Kategori to E name Birim, Tür', 'lookup A in Sayfa2 by Ad get Fiyat, Kategori to E name Birim, Tür', 'get Fiyat, Kategori in Sayfa2 to E name Birim, Tür lookup Ürün']) {
    wb = siparis(); ok(XCMD.isCommand(f, wb), 'komut: ' + f); await mustOk(wb, f); eq([val(wb, 'E1'), val(wb, 'F1'), val(wb, 'E2'), val(wb, 'F3'), val(wb, 'E4')], ['Birim', 'Tür', 12.5, 'Elektronik', ''], f);
  }
  wb = siparis(); await mustOk(wb, 'lookup Ürün in Sayfa2 get Fiyat to Tutar'); eq([val(wb, 'D1'), val(wb, 'D3')], ['Tutar', 1250], 'to YeniBaşlık → tablonun sağına');
  wb = siparis(); await mustOk(wb, 'lookup Ürün in Sayfa2 get all to E'); eq([val(wb, 'E1'), val(wb, 'F1'), val(wb, 'F5')], ['Fiyat', 'Kategori', 'Elektronik']);
  wb = siparis(); await mustOk(wb, 'lookup Ürün in Sayfa2 get Fiyat to Bos!B'); eq([fml(wb, 'B3', 'Bos'), val(wb, 'B3', 'Bos'), val(wb, 'B1', 'Bos')], ['IFERROR(INDEX(Sayfa2!B:B,MATCH(Sayfa1!A3,Sayfa2!A:A,0)),"")', 1250, 'Fiyat'], 'başka sayfaya: aynı satır numaraları');
  // dolu hedef: onay; geri al tek adım
  wb = siparis(); await mustOk(wb, 'lookup Ürün in Sayfa2 get Fiyat to E'); r = await run(wb, 'lookup Ürün in Sayfa2 get Kategori to E'); ok(!r.ok && r.needConfirm);
  await mustOk(wb, 'lookup Ürün in Sayfa2 get Kategori to E', { confirm: async () => true }); eq(val(wb, 'E2'), 'Kırtasiye'); wb.undo(); eq(val(wb, 'E2'), 12.5, 'Ctrl+Z');
  // tek, anlaşılır hata (zincirleme "Kaynak iki kez" değil)
  for (const [t, m] of [['lookup Ürün in Sayfa2 get Kategori', 'hedef sütun gerekli'], ['lookup Yok in Sayfa2 get Kategori to C', 'bulunamadı'], ['lookup Ürün in Sayfa2 get Yok to E', 'bulunamadı'], ['lookup Ürün in Sayfa9 get Fiyat to E', 'sayfası yok'],
    ['lookup Ürün in Sayfa2 get Fiyat to A', 'aranan «Ürün»'], ['lookup Ürün in Sayfa2 get Fiyat to E with list', 'açılır liste'], ['lookup H1 in Sayfa2 get Fiyat to E', 'hedef bir hücre']]) {
    r = await run(siparis(), t); ok(!r.ok, t); has(r.error, m, t); eq(r.error.split('\n').length, 1, 'tek hata: ' + t); ok(!/iki kez/.test(r.error), t);
  }
  ok(XCMD.CARDS.some(c => /lookup Ürün in Sayfa2/.test(c.template || '')), 'sözlük kartı');
});
test('lookup kutusu tabloya bitişik: H2 get B,D,F → I2:K2; büyük / küçük harf, boşluk, öteki sütun, küçük harfli adres', async () => {
  const rows = () => [['No', 'Ad Soyad', 'Şehir', 'Maaş', 'Bölüm', 'Prim', 'Not'], [1, 'Ali Işık', 'İzmir', 10, 'Satış', 1, 'x'], [2, 'İpek Çağlar', 'Iğdır', 20, 'Üretim', 2, 'y'], [3, 'Şule Öz', 'Uşak', 30, 'Depo', 3, 'z']];
  const row2 = w => [val(w, 'I2'), val(w, 'J2'), val(w, 'K2')];
  const put = (w, v) => { w.patchCell(0, 1, 7, { v, f: null }); w.recalc(); };
  let wb = mk({ Sayfa1: rows() }); await mustOk(wb, 'lookup H2 get B,D,F');
  for (const [v, want] of [['Ali Işık', ['Ali Işık', 10, 1]], ['ali ışık', ['Ali Işık', 10, 1]], ['ALİ IŞIK', ['Ali Işık', 10, 1]], ['ipek çağlar', ['İpek Çağlar', 20, 2]], [' Şule Öz ', ['Şule Öz', 30, 3]], ['uşak', ['Şule Öz', 30, 3]], [2, ['İpek Çağlar', 20, 2]], ['yok', ['', '', '']]]) { put(wb, v); eq(row2(wb), want, JSON.stringify(v)); }
  // kutu önceden dolu (küçük harf) + tabloya bitişik: kendi sütununda aramaz
  wb = mk({ Sayfa1: rows() }); put(wb, 'şule öz'); let r = await mustOk(wb, 'lookup H2 get B,D,F'); eq(row2(wb), ['Şule Öz', 30, 3]); has(r.messages.join(' '), '«Ad Soyad» sütununda');
  // ikinci kutu alt satırda: önceki kutunun sütunu (H) aranacak sütun olmaz
  r = await mustOk(wb, 'lookup H3 get B,D,F'); ok(!/«H» sütununda/.test(r.messages.join(' ')), r.messages.join(' ')); wb.patchCell(0, 2, 7, { v: 'ali ışık', f: null }); wb.recalc(); eq([val(wb, 'I3'), val(wb, 'J3'), val(wb, 'K3')], ['Ali Işık', 10, 1]);
  // küçük harfli adres ve sütun harfi
  wb = mk({ Sayfa1: rows() }); await mustOk(wb, 'lookup h2 get b,d,f'); put(wb, 'İPEK ÇAĞLAR'); eq(row2(wb), ['İpek Çağlar', 20, 2]);
  // by yazılınca yalnız o sütun
  wb = mk({ Sayfa1: rows() }); await mustOk(wb, 'lookup H2 by Ad_Soyad get B,D,F'); put(wb, 'uşak'); eq(row2(wb), ['', '', '']); put(wb, 'şule öz'); eq(row2(wb), ['Şule Öz', 30, 3]);
});
test('without / wot / except / hariç: hücre = o satır, değer = o değerin satırı, sütun listeden çıkar (02.12 kullanıcı: list A without A8,A7 · without kalemlik)', async () => {
  const K = wb => [2, 3, 4, 5, 6, 7].map(r => val(wb, 'K' + r));
  // urun: 2 Kalem · 3 Çanta · 4 Defter · 5 Laptop · 6 Saat
  for (const w of ['without', 'wot', 'except', 'hariç']) {
    let wb = urun(); await mustOk(wb, `list A to K ${w} A5, A3`); eq(K(wb), ['Kalem', 'Defter', 'Saat', null, null, null], w + ' hücre');
    wb = urun(); await mustOk(wb, `list A to K ${w} laptop`); eq(K(wb), ['Kalem', 'Çanta', 'Defter', 'Saat', null, null], w + ' değer (büyük / küçük harf)');
    wb = urun(); await mustOk(wb, `list Ürün, Fiyat to K ${w} Fiyat`); eq([val(wb, 'K2'), val(wb, 'L1'), val(wb, 'L2')], ['Kalem', null, null], w + ' açık listeden sütun');
  }
  let wb = urun(); await mustOk(wb, 'list A without A6,A5 to K'); eq(K(wb), ['Kalem', 'Çanta', 'Defter', null, null, null], 'kullanıcının yazımı (virgül bitişik)');
  wb = urun(); await mustOk(wb, 'list A to K without "Çanta", Saat'); eq(K(wb), ['Kalem', 'Defter', 'Laptop', null, null, null], 'tırnaklı + çıplak değer');
  wb = urun(); await mustOk(wb, 'list A to K without 2500'); eq(K(wb), ['Kalem', 'Defter', 'Laptop', 'Saat', null, null], 'sayı değeri');
  wb = urun(); await mustOk(wb, 'list all to K without A3:A4'); eq([val(wb, 'K2'), val(wb, 'K3'), val(wb, 'L3')], ['Kalem', 'Laptop', 3500], 'list all + aralık');
  wb = urun(); await mustOk(wb, 'list all to K wot Fiyat, Saat'); eq([val(wb, 'K1'), val(wb, 'L1'), val(wb, 'K5'), val(wb, 'K6')], ['Ürün', 'Adet', 'Laptop', null], 'list all: sütun + değer');
  wb = urun(); await mustOk(wb, 'list A to K if Fiyat > 100 without Saat'); eq(K(wb), ['Çanta', 'Laptop', null, null, null, null], 'if ile');
  wb = urun(); await mustOk(wb, 'list A to K without Kalem then color them red'); ok(val(wb, 'K2') === 'Çanta' && bg(wb, 'K2'), 'then them');
  wb = urun(); await mustOk(wb, 'all color green without laptop'); ok(!bg(wb, 'A5') && bg(wb, 'B5') && bg(wb, 'A4'), 'yerinde: değerli hücre değişmez');
  let r = await run(urun(), 'list A to K without laptp'); ok(!r.ok); has(r.error, '«Laptop» mı?');
  r = await run(urun(), 'list A, B to K without A, B'); ok(!r.ok); has(r.error, 'hepsi dışarıda');
});
test('adlı tablo (02.12 kullanıcı): make table X · column1=AD · make tablo X add A1=Kerem, A2=öztürk colom1=AD · add A5,B5,C3 to H and table X', async () => {
  const tb = (wb, n) => (wb.sheets[0].tables || []).find(t => t.name === n);
  // kullanıcının cümleleri, aynı kitapta sırayla
  let wb = urun();
  ok(XCMD.isCommand('make table X', wb) && XCMD.isCommand('make tablo X add A1=Kerem, A2=öztürk', wb), 'komut sayılır');
  await mustOk(wb, 'make table X'); eq(tb(wb, 'X'), { name: 'X', r: 1, c: 4, w: 3 }, 'ana tablonun (A:C) sağına, bir boş sütunla: ad E1, başlık E2');
  eq([val(wb, 'E1'), val(wb, 'E2'), val(wb, 'G2'), !!bg(wb, 'E2')], ['X', 'Sütun1', 'Sütun3', true]);
  await mustOk(wb, 'column1=AD'); eq(val(wb, 'E2'), 'AD', 'tek başına column1 = son tablo');
  await mustOk(wb, 'make tablo Kişi add A1=Kerem , A2=öztürk colom1=AD'); const K = tb(wb, 'Kişi'); eq([K.c, K.w], [8, 1]);
  eq([val(wb, 'I1'), val(wb, 'I2'), val(wb, 'I3'), val(wb, 'I4')], ['Kişi', 'AD', 'Kerem', 'öztürk'], 'virgülsüz sonraki atama ayrı');
  // A5, B5, C3 = sayfanın değerleri: H'ye alt alta, X'e yan yana
  wb = urun(); await mustOk(wb, 'make table X columns Ad, Fiyat, Adet');
  let r = await mustOk(wb, 'add A5,B5,C3 to H and table X');
  eq([val(wb, 'E3'), val(wb, 'F3'), val(wb, 'G3')], ['Laptop', 3500, 1], 'X: tek satır');
  wb = urun(); await mustOk(wb, 'add A5, B5, C3 to H'); eq([val(wb, 'H2'), val(wb, 'H3'), val(wb, 'H4')], ['Laptop', 3500, 1], 'hücre adresi = değer (eskiden "A5" yazısı)');
  wb = urun(); await mustOk(wb, 'add "A5" to H'); eq(val(wb, 'H2'), 'A5', 'tırnakla metin');
  // ana tablo adlı tabloyu yutmaz; adlı tablodan okuma
  wb = urun(); await mustOk(wb, 'make table Kisi columns Ad, Yaş add Ali, 30 add Veli, 45');
  eq([val(wb, 'E3'), val(wb, 'F4')], ['Ali', 45]);
  r = await mustOk(wb, 'list Ürün if Fiyat > 2000 to K'); eq([val(wb, 'K2'), val(wb, 'K3'), val(wb, 'K4')], ['Çanta', 'Laptop', 'Saat'], 'ana tablo aynı');
  wb = urun(); await mustOk(wb, 'make table Kisi columns Ad, Yaş add Ali, 30 add Veli, 45'); await mustOk(wb, 'list Ad if Yaş > 40 from table Kisi to K'); eq([val(wb, 'K2'), val(wb, 'K3'), val(wb, 'K4')], ['Ad', 'Veli', null], 'from table: başlık tablonun başlık satırına');
  wb = urun(); await mustOk(wb, 'make table Kisi columns Ad, Yaş add Ali, 30'); await mustOk(wb, 'list table Kisi to K'); eq([val(wb, 'K2'), val(wb, 'L2'), val(wb, 'K3'), val(wb, 'L3'), val(wb, 'K4')], ['Ad', 'Yaş', 'Ali', 30, null], 'list table X = hepsi');
  // liste sonucu tabloya
  wb = urun(); await mustOk(wb, 'make table Pahali columns Ürün, Fiyat'); await mustOk(wb, 'list Ürün, Fiyat if Fiyat > 2000 to table Pahali'); eq([val(wb, 'E3'), val(wb, 'F5'), val(wb, 'E6')], ['Çanta', 2100, null]);
  await mustOk(wb, 'add Kalem, 15 to table Pahali'); eq([val(wb, 'E6'), val(wb, 'F6')], ['Kalem', 15], 'altına satır');
  // düzenleme, genişleme, ad değiştirme, silme, liste
  wb = urun(); await mustOk(wb, 'make table X columns Ad'); await mustOk(wb, 'table X add A1=Kerem, B1=25 column2=Yaş');
  eq([tb(wb, 'X').w, val(wb, 'F2'), val(wb, 'F3')], [2, 'Yaş', 25], 'sağa genişler');
  await mustOk(wb, 'add B2=Öztürk to table X'); eq(val(wb, 'F4'), 'Öztürk', 'add …= to table X');
  r = await mustOk(wb, 'tables'); has(r.messages.join(' '), '«X»');
  await mustOk(wb, 'rename table X to Kisiler'); eq([tb(wb, 'Kisiler') && val(wb, 'E1'), tb(wb, 'X')], ['Kisiler', undefined]);
  await mustOk(wb, 'del table Kisiler'); eq([val(wb, 'E1'), val(wb, 'E3'), (wb.sheets[0].tables || []).length, val(wb, 'A2')], [null, null, 0, 'Kalem']);
  // yer, kayıt, geri al
  wb = urun(); await mustOk(wb, 'make table Y at H5 columns A1, B1'); eq([val(wb, 'H5'), val(wb, 'H6'), tb(wb, 'Y').r], ['Y', 'A1', 5]);
  const back = XM.Workbook.fromJSON(JSON.parse(JSON.stringify(wb.toJSON()))); eq(back.sheets[0].tables, [{ name: 'Y', r: 5, c: 7, w: 2 }], 'JSON kaydı');
  wb = urun(); const before = J(wb.toJSON()); await mustOk(wb, 'make table Z'); ok(wb.undo()); eq(J(wb.toJSON()), before, 'Ctrl+Z tabloyu da kaldırır');
  // hatalar
  wb = urun(); await mustOk(wb, 'make table X');
  r = await run(wb, 'make table X'); ok(!r.ok); has(r.error, 'zaten var');
  r = await run(wb, 'table Q add A1=1'); ok(!r.ok); has(r.error, 'tablo yok');
  r = await run(urun(), 'make table W at A2'); ok(!r.ok); has(r.error, 'dolu');
  wb = urun(); await mustOk(wb, 'make table'); eq(tb(wb, 'Tablo1'), { name: 'Tablo1', r: 1, c: 4, w: 3 }, 'ad yazılmazsa Tablo1 (02.12 sonrası)');
  await mustOk(wb, 'make tablo'); ok(tb(wb, 'Tablo2'), 'sonraki Tablo2');
  // sayfa hücresine düz atama bozulmadı
  wb = urun(); await mustOk(wb, 'A9 = "düz"'); eq(val(wb, 'A9'), 'düz');
});
test('tablo boyutu + renk + kendi süzgeci (02.12 kullanıcı: make tablo name Tablo1 3x4 to K colomn1=1,row1=Kalem · make filter to tablo Tablo1)', async () => {
  const tb = (wb, n) => (wb.sheets[0].tables || []).find(t => t.name === n);
  const bd = (wb, a) => { const c = cell(wb, a); return !!(c && c.s && c.s.bd); };
  // kullanıcının cümleleri BİREBİR: eskiden row1 = ROW sütunu sanılıp tablo 12 581 sütuna uzuyordu ("sonsuz uzuyor")
  let wb = urun();
  ok(XCMD.isCommand('make tablo name Tablo1 3x4 to K colomn1=1,row1=Kalem', wb), 'komut sayılır');
  let r = await mustOk(wb, 'make tablo name Tablo1 3x4 to K colomn1=1,row1=Kalem');
  eq(tb(wb, 'Tablo1'), { name: 'Tablo1', r: 1, c: 10, w: 3, h: 4 }, '3 sütun × 4 veri satırı, K sütunu, sayfanın üst satırı');
  eq([val(wb, 'K1'), val(wb, 'K2'), val(wb, 'L2'), val(wb, 'M2'), val(wb, 'N2'), val(wb, 'K3'), val(wb, 'L3')], ['Tablo1', '1', 'Sütun2', 'Sütun3', null, 'Kalem', null], 'column1=1 metin başlık · row1 = 1. veri satırının ilk hücresi');
  ok(bd(wb, 'K3') && bd(wb, 'M6') && bd(wb, 'K2') && !bd(wb, 'K7') && !bd(wb, 'N3'), 'sabit tablo: bütün hücreleri ince kenarlıklı (boyut görünür)');
  has(r.messages.join(' '), '3 sütun × 4 satır');
  ok(XCMD.isCommand('make filter to tablo Tablo1', wb), 'süzgeç komutu sayılır');
  r = await mustOk(wb, 'make filter to tablo Tablo1'); eq(tb(wb, 'Tablo1').filter, { crit: {}, colors: {} }); has(r.messages.join(' '), '▾');
  // aynı cümle virgülle / column yazımıyla; tek cümlede renk + süzgeç
  wb = urun(); await mustOk(wb, 'make tablo name Tablo1 3x4 to K column1=1, row1=Kalem'); eq(tb(wb, 'Tablo1').w, 3);
  wb = urun(); eq(XCMD.parse('make tablo name Tablo1 3x4 to K color blue filter column1=1, row1=Kalem').errors, []);
  await mustOk(wb, 'make tablo name Tablo1 3x4 to K color blue filter column1=1, row1=Kalem;5;10');
  eq([tb(wb, 'Tablo1').style, !!tb(wb, 'Tablo1').filter, bg(wb, 'K2'), val(wb, 'L3'), val(wb, 'M3')], [{ hdr: '#cfe2ff' }, true, '#cfe2ff', 5, 10], 'renk başlıkta, süzgeç, satır soldan sağa');
  // boyut yazımları
  for (const f of ['3x4', '3×4', '3*4', '3 x 4', 'size 3x4', 'boyut 3x4', '3 sütun 4 satır', '3 cols 4 rows', '4 rows 3 columns', '3 sütun, 4 satır']) { wb = urun(); await mustOk(wb, 'make table T ' + f + ' at K1'); eq([tb(wb, 'T').w, tb(wb, 'T').h], [3, 4], f); }
  wb = urun(); await mustOk(wb, 'make tablo 3x4'); eq([tb(wb, 'Tablo1').w, tb(wb, 'Tablo1').h], [3, 4], 'adsız + boyut');
  // satır yazımları
  for (const f of ['row1=Ali;30', 'satır1=Ali;30', 'row 1 = Ali;30', 'row1=Ali, 30']) { wb = urun(); await mustOk(wb, 'make table T 2x3 at K1 ' + f); eq([val(wb, 'K3'), val(wb, 'L3')], ['Ali', 30], f); }
  wb = urun(); await mustOk(wb, 'make table T 2x3 at K1'); await mustOk(wb, 'row2=Veli;40'); eq([val(wb, 'K4'), val(wb, 'L4')], ['Veli', 40], 'tek başına row2= son tabloya');
  // sabit tabloda ekleme: ilk BOŞ satır; dolunca hata + öneri; büyüt / küçült
  wb = urun(); await mustOk(wb, 'make table T 2x3 at K1 columns Ad, Yaş'); await mustOk(wb, 'table T add A2=Orta, B2=1');
  await mustOk(wb, 'table T add Ali, 30'); eq([val(wb, 'K3'), val(wb, 'K4')], ['Ali', 'Orta'], 'boş 1. satıra');
  await mustOk(wb, 'add Veli, 40 to table T'); eq(val(wb, 'K5'), 'Veli', 'boş 3. satıra');
  r = await run(wb, 'table T add Can, 50'); ok(!r.ok); has(r.error, 'dolu'); has(r.error, 'table T size 2x4');
  r = await run(wb, 'table T add A5=x'); ok(!r.ok); has(r.error, 'size 2x5');
  await mustOk(wb, 'table T size 2x5'); eq(tb(wb, 'T').h, 5); ok(bd(wb, 'K7') && !bd(wb, 'K8'), 'büyüyen satırlar da kenarlıklı');
  await mustOk(wb, 'table T add Can, 50'); eq(val(wb, 'K6'), 'Can');
  r = await run(wb, 'resize table T 1x5'); ok(!r.ok); has(r.error, 'küçültülemiyor'); has(r.error, 'L3');
  await mustOk(wb, 'resize table T 3x6'); eq([tb(wb, 'T').w, tb(wb, 'T').h, val(wb, 'M2')], [3, 6, 'Sütun3']);
  await mustOk(wb, 'table T size 2x4'); eq([tb(wb, 'T').w, tb(wb, 'T').h, val(wb, 'M2'), bd(wb, 'M3'), bd(wb, 'K7')], [2, 4, null, false, false], 'küçülünce atılan hücrelerin başlık / kenarlığı kalkar');
  wb = urun(); await mustOk(wb, 'make table T at K1 columns Ad'); await mustOk(wb, 'table T add Ali'); await mustOk(wb, 'table T size 1x3'); eq(tb(wb, 'T').h, 3, 'boyutsuz tablo sabit olur');
  // sabit tablonun boş satırları: listeye / toplama girmez; ana tablo yutmaz
  wb = urun(); await mustOk(wb, 'make table X 2x4 at K1 columns Ad, Puan'); await mustOk(wb, 'table X add A1=Ali, B1=5, A3=Can, B3=7');
  await mustOk(wb, 'list Ad from table X to P'); eq([val(wb, 'P3'), val(wb, 'P4'), val(wb, 'P5')], ['Ali', 'Can', null]);
  await mustOk(wb, 'sum Puan from table X to R1'); eq(val(wb, 'R1'), 12);
  await mustOk(wb, 'list Ürün if Fiyat > 2000 to H'); eq([val(wb, 'H2'), val(wb, 'H4'), val(wb, 'H5')], ['Çanta', 'Saat', null], 'ana tablo aynı');
  wb = urun(); await mustOk(wb, 'make tablo X 3x2 to K'); r = await mustOk(wb, 'list Ürün, Fiyat if Fiyat > 100 to table X'); eq(tb(wb, 'X').h, 3); has(r.messages.join(' '), 'büyüdü');
  // geri uyum: boyutsuz tablo eskisi gibi (anahtar eklenmez), JSON'da boyut / stil / süzgeç korunur
  wb = urun(); await mustOk(wb, 'make table X columns Ad'); eq(tb(wb, 'X'), { name: 'X', r: 1, c: 4, w: 1 });
  // renk / görünüm
  for (const [f, k, want] of [['color blue', 'hdr', '#cfe2ff'], ['renk mavi', 'hdr', '#cfe2ff'], ['header color red', 'hdr', '#ffc7ce'], ['başlık rengi yeşil', 'hdr', '#c6efce'], ['color #1F4E79', 'hdr', '#1f4e79'], ['body color yellow', 'body', '#fff2a8'], ['rows color green', 'body', '#c6efce'], ['title color pink', 'title', '#fbd3e9'], ['zebra', 'zebra', true], ['şeritli', 'zebra', true], ['zebra green', 'zebra', '#c6efce'], ['border', 'border', true], ['kenarlık', 'border', true]]) {
    wb = urun(); await mustOk(wb, 'make table T 2x2 at K1 ' + f); eq(tb(wb, 'T').style[k], want, f);
  }
  wb = urun(); await mustOk(wb, 'make table T 2x2 at K1 color #1F4E79'); eq(cell(wb, 'K2').s.fc, '#ffffff', 'koyu başlıkta yazı beyaz');
  wb = urun(); await mustOk(wb, 'make table T 2x4 at K1 zebra'); ok(bg(wb, 'K3') && !bg(wb, 'K4') && bg(wb, 'K5'), 'şeritli satırlar');
  await mustOk(wb, 'table T color green'); await mustOk(wb, 'color table T red'); eq([tb(wb, 'T').style.hdr, bg(wb, 'L2')], ['#ffc7ce', '#ffc7ce'], 'var olan tabloya renk');
  await mustOk(wb, 'table T no zebra'); ok(!bg(wb, 'K3'), 'zebra kalkar');
  await mustOk(wb, 'table T no border'); ok(!bd(wb, 'K3'), 'kenarlık kalkar');
  wb = urun(); await mustOk(wb, 'make table T at K1 columns Ad, Yaş border body color yellow'); await mustOk(wb, 'add Ali, 30 to table T'); await mustOk(wb, 'table T add Veli, 40');
  ok(bd(wb, 'K4') && bg(wb, 'L4') === '#fff2a8', 'yeni satır tablonun biçimini alır');
  r = await run(urun(), 'make table T 2x2 at K1 color blu'); ok(!r.ok); has(r.error, '`blue` mı?');
  // süzgeç komutları
  wb = urun(); await mustOk(wb, 'make table S 2x3 at K1');
  for (const [f, on] of [['add filter to table S', true], ['del filter table S', false], ['filter table S', true], ['remove filter from table S', false], ['table S filter', true], ['filtreyi kaldır tablo S', false], ['süzgeç koy tablo S', true], ['table S no filter', false], ['S tablosuna süzgeç koy', true], ['tablo S süzgecini kaldır', false], ['make filter to S', true], ['turn off filter for table S', false], ['put a filter on table S', true]]) {
    await mustOk(wb, f); eq(!!tb(wb, 'S').filter, on, f); ok(XCMD.isCommand(f, wb), 'hücreye yazılınca komut: ' + f);
  }
  r = await run(wb, 'make filter to tablo Yok'); ok(!r.ok); has(r.error, 'tablo yok');
  ok(!XCMD.isCommand('Kahve filtre', wb) && !XCMD.isCommand('filter', wb), 'düz metin komut sayılmaz');
  // iki tablo yan yana: her tablonun KENDİ süzgeci; gizlenen sayfa satırıdır
  wb = urun(); await mustOk(wb, 'make table A 2x4 at E1 columns Ad, Şehir filter'); await mustOk(wb, 'make table B 2x4 at H1 columns Ürün, Adet filter');
  for (const x of ['Ali, Ankara', 'Veli, İzmir', 'Can, Ankara']) await mustOk(wb, 'table A add ' + x);
  for (const x of ['Kalem, 3', 'Silgi, 1', 'Defter, 3']) await mustOk(wb, 'table B add ' + x);
  const A = tb(wb, 'A'), B = tb(wb, 'B');
  A.filter.crit = { 1: ['Ankara'] }; wb.applyTblFilter(0, A); eq(A.fr, [3, 5], 'A: İzmir satırı + boş satır gizli');
  B.filter.crit = { 1: ['3'] }; wb.applyTblFilter(0, B); eq(B.fr, [3, 5], 'B: Silgi + boş');
  A.filter.crit = { 0: ['Veli'] }; wb.applyTblFilter(0, A); eq([A.fr, B.fr, [...wb.tblHidden(0)].sort()], [[2, 4, 5], [3, 5], [2, 3, 4, 5]], 'süzgeçler ayrı; satır herhangi biri gizliyorsa gizli');
  ok(wb.isRowHidden(0, 3) && wb.isFiltered(0, 2) && !wb.isRowHidden(0, 1), 'isRowHidden');
  // satır ekle / sil: tablo konumu, sabit boyut ve süzgeç satırları kayar (tablonun üstüne satır eklenince konum kaymıyordu)
  wb.shift(0, 'r', 0, 2); eq([A.r, B.r, A.h, A.fr, val(wb, 'E4')], [3, 3, 4, [4, 6, 7], 'Ad'], 'üste 2 satır');
  wb.shift(0, 'r', 5, 1); eq([A.h, A.fr], [5, [4, 7, 8]], 'tablonun içine eklenen satır tabloyu büyütür');
  wb.shift(0, 'r', 0, -2); eq([A.r, A.fr], [1, [2, 5, 6]], 'silinen satırlar');
  wb.shift(0, 'c', 0, 1); eq([A.c, B.c, A.filter.crit], [5, 8, { 0: ['Veli'] }], 'sütun ekle');
  ok(wb.undo(), 'geri al'); eq(tb(wb, 'A').c, 4);
  wb.shift(0, 'r', 1, -1); ok(!tb(wb, 'A') && !tb(wb, 'B'), 'başlık satırı silinen tablo kalkar');
  // kayıt, geri al, kopya
  wb = urun(); await mustOk(wb, 'make tablo name Tablo1 3x4 to K color blue zebra filter column1=Ad, row1=Kalem');
  tb(wb, 'Tablo1').filter.crit = { 0: ['Kalem'] }; wb.applyTblFilter(0, tb(wb, 'Tablo1'));
  const back = XM.Workbook.fromJSON(JSON.parse(JSON.stringify(wb.toJSON())));
  eq(back.sheets[0].tables, [{ name: 'Tablo1', r: 1, c: 10, w: 3, h: 4, style: { hdr: '#cfe2ff', zebra: true }, filter: { crit: { 0: ['Kalem'] }, colors: {} }, fr: [3, 4, 5] }], 'JSON');
  ok(back.isRowHidden(0, 3) && back.cell(0, 5, 12) && back.cell(0, 5, 12).s.bd, 'gizli satır + boş satırın kenarlığı (trimEmpty atmaz)');
  const cp = XM.cloneSheet(wb.sheets[0]); cp.tables[0].filter.crit[0].push('x'); eq(tb(wb, 'Tablo1').filter.crit[0], ['Kalem'], 'cloneSheet derin kopya');
  wb = urun(); const before = J(wb.toJSON()); await mustOk(wb, 'make tablo X 3x4 to K color blue filter'); ok(wb.undo()); eq(J(wb.toJSON()), before, 'Ctrl+Z boyut / renk / süzgeci de geri alır');
  wb = urun(); await mustOk(wb, 'make table X 2x2 at K1'); await mustOk(wb, 'make filter to table X'); ok(wb.undo()); ok(!tb(wb, 'X').filter, 'süzgeç komutu geri alınır');
  // sonsuz uzama: uzak sütun adresi hata verir, tablo büyümez
  wb = urun(); r = await run(wb, 'make tablo X add ABC1=a'); ok(!r.ok); has(r.error, 'anlaşılmadı'); eq((wb.sheets[0].tables || []).length, 0);
  r = await run(urun(), 'make tablo X 0x4'); ok(!r.ok); has(r.error, '0x4');
  r = await run(urun(), 'make tablo X 2x2 at K1 row3=a'); ok(!r.ok); has(r.error, 'make table X 2x3');
  r = await run(urun(), 'make tablo X 2x2 at K1 row1=a;b;c'); ok(!r.ok); has(r.error, '3x2');
  // speak + then + hücreye komut
  wb = urun(); r = await mustOk(wb, 'please make a table named T 3x4 at K1'); eq([tb(wb, 'T').w, tb(wb, 'T').h], [3, 4]);
  wb = urun(); await mustOk(wb, 'make table Q 2x2 at K1 then add Ali, 3 to table Q then color them green'); eq([val(wb, 'K3'), bg(wb, 'L3')], ['Ali', '#c6efce']);
  wb = urun(); await mustOk(wb, 'make table L 3x2 at K1 then make filter to table L'); ok(tb(wb, 'L').filter);
  wb = urun(); await mustOk(wb, 'create a new table called Satis with 3 columns and 4 rows at K1'); eq([tb(wb, 'Satis').w, tb(wb, 'Satis').h], [3, 4]);
});
test('çıplak tablo adı özne + here / to K + tek / çift + yerinde sırala (02.12 kullanıcı: make tablo1 color green · tablo1 make A3 green · tablo1 make green if > 4 · tek ise %1 çift ise %0 sıralasın getirsin)', async () => {
  const tb = (wb, n) => (wb.sheets[0].tables || []).find(t => t.name === n);
  const GR = '#c6efce';
  // Tablo1: K1 ad · K2:L2 Ad, Puan · Ali 5 / Veli 8 / Can 3 / Ece 12 (ana tablo A1:C6 Ürün, Fiyat, Adet)
  const T1 = async () => { const wb = urun(); await mustOk(wb, 'make table Tablo1 2x4 at K1 columns Ad, Puan row1=Ali;5 row2=Veli;8 row3=Can;3 row4=Ece;12'); return wb; };
  const mainBg = wb => ['A1', 'A2', 'B2', 'C3', 'A6', 'C6'].map(a => bg(wb, a));
  const NONE = [null, null, null, null, null, null];
  const col = (wb, c, r1, r2) => { const o = []; for (let r = r1; r <= r2; r++) o.push(val(wb, c + r)); return o; };
  // 1) kullanıcının cümleleri BİREBİR
  let wb = await T1();
  ok(XCMD.isCommand('make tablo1 color green', wb), 'hücreye yazılınca komut');
  let r = await mustOk(wb, 'make tablo1 color green');
  eq([tb(wb, 'Tablo1').style, bg(wb, 'K2'), bg(wb, 'L2'), mainBg(wb)], [{ hdr: GR }, GR, GR, NONE], 'tablonun rengi (eskiden ana tablonun 2 hücresi boyanıyordu)');
  for (const f of ['make Tablo1 color green', 'Tablo1 color green', 'make table Tablo1 color green', 'color Tablo1 green', 'Tablo1 green', 'make Tablo1 green', 'Tablo1 make green', 'Tablo1 yeşil', 'Tablo1 yeşil yap', "Tablo1'i yeşil yap", 'Tablo1 renk yeşil', 'Tablo1 tablosunu yeşil yap']) {
    wb = await T1(); await mustOk(wb, f); eq([tb(wb, 'Tablo1').style, mainBg(wb)], [{ hdr: GR }, NONE], f); ok(XCMD.isCommand(f, wb), 'komut: ' + f);
  }
  wb = await T1(); r = await run(wb, 'make table Tablo1 at P1 color green'); ok(!r.ok); has(r.error, 'zaten var', 'yer yazılırsa yeni tablo isteği: zaten var');
  // tabloya göreli hücre: A = tablonun 1. sütunu, 3 = 3. VERİ satırı → K5 (Can)
  for (const f of ['tablo1 make A3 green', 'make tablo1 A3 green', 'Tablo1 A3 green', 'color Tablo1 A3 green', 'Tablo1 A3 color green', 'tablo1 a3 yeşil yap']) {
    wb = await T1(); r = await mustOk(wb, f);
    eq([bg(wb, 'K5'), bg(wb, 'K3'), bg(wb, 'L5'), bg(wb, 'A3'), mainBg(wb)], [GR, null, null, null, NONE], f); has(r.messages[0], 'Tablo1 A3 (K5)', f);
  }
  wb = await T1(); await mustOk(wb, 'Tablo1 A3:B4 green'); eq([bg(wb, 'K5'), bg(wb, 'L6'), bg(wb, 'K4'), bg(wb, 'K7')], [GR, GR, null, null], 'aralık');
  wb = await T1(); await mustOk(wb, 'Tablo1 A green'); eq([bg(wb, 'K2'), bg(wb, 'K3'), bg(wb, 'K6'), bg(wb, 'L3'), bg(wb, 'K7')], ['#dbe9f7', GR, GR, null, null], 'sütun harfi = tablonun o sütunu (başlık hariç)');
  wb = await T1(); await mustOk(wb, 'Tablo1 Puan green'); eq([bg(wb, 'L2'), bg(wb, 'L3'), bg(wb, 'L6'), bg(wb, 'K3')], ['#dbe9f7', GR, GR, null], 'başlık adı');
  for (const f of ['Tablo1 row 3 green', 'Tablo1 3. satır yeşil', 'Tablo1 satır 3 yeşil']) { wb = await T1(); await mustOk(wb, f); eq([bg(wb, 'K5'), bg(wb, 'L5'), bg(wb, 'K4'), bg(wb, 'M5')], [GR, GR, null, null], f); }
  // tablo dışı: hata, hiçbir şey boyanmaz
  for (const [f, part] of [['Tablo1 A9 green', '9. veri satırı yok'], ['Tablo1 C1 green', 'C sütunu yok'], ['tablo1 make A0 green', '`A0` sütunu yok'], ['Tablo1 Soyad green', '`Soyad` sütunu yok'], ['Tablo1 Yok green', 'anlaşılmadı'], ['Tablo1 row 7 green', '7. veri satırı yok']]) {
    wb = await T1(); r = await run(wb, f); ok(!r.ok, f); has(r.error, part, f); eq(mainBg(wb), NONE);
  }
  // koşullu: ana tabloya / tablo dışına ASLA dokunmaz (eskiden A1:A2 sessizce boyanıyordu)
  for (const f of ['tablo1 make green if > 4', 'tablo1 make green when > 4', 'Tablo1 green if > 4', 'Tablo1 Puan green if > 4', 'color Tablo1 green if > 4']) {
    wb = await T1(); await mustOk(wb, f);
    eq([bg(wb, 'L3'), bg(wb, 'L4'), bg(wb, 'L5'), bg(wb, 'L6'), bg(wb, 'K3'), bg(wb, 'K5'), mainBg(wb)], [GR, GR, null, GR, null, null, NONE], f + ' (metin hücresi sayı karşılaştırmasına girmez)');
  }
  wb = await T1(); await mustOk(wb, 'Tablo1 green if Puan > 4'); eq([bg(wb, 'K3'), bg(wb, 'L3'), bg(wb, 'K5'), bg(wb, 'M3'), mainBg(wb)], [GR, GR, null, null, NONE], 'koşulda sütun: satırlar (yalnız tablo sütunları)');
  wb = await T1(); await mustOk(wb, 'Tablo1 green if odd'); eq([bg(wb, 'L3'), bg(wb, 'L4'), bg(wb, 'L5'), bg(wb, 'K3')], [GR, null, GR, null], 'tek hücreler');
  // 2) here / buraya / to here: tablonun sol üst köşesi tıklanan hücre
  wb = urun(); r = await mustOk(wb, 'make tablo Satış 3x5 to here', { active: addr('H10') });
  eq([tb(wb, 'Satış'), val(wb, 'H10'), val(wb, 'H11'), val(wb, 'J11')], [{ name: 'Satış', r: 10, c: 7, w: 3, h: 5 }, 'Satış', 'Sütun1', 'Sütun3'], '"to here" başlık metni olmaz');
  ok(XCMD.isCommand('make tablo Satış 3x5 to here', urun()));
  for (const f of ['make tablo Satış 3x5 here', 'make tablo Satış 3x5 buraya', 'make tablo here Satış 3x5', 'make table Satış at here 3x5', 'buraya 3x5 tablo yap', 'buraya tablo yap 3x5']) {
    wb = urun(); await mustOk(wb, f, { active: addr('H10') }); const t = wb.sheets[0].tables[0]; eq([t.r, t.c, t.w, t.h], [10, 7, 3, 5], f); ok(!/here|buraya/i.test(String(val(wb, 'H11')) + val(wb, 'H10')), f);
  }
  r = await run(urun(), 'make tablo Satış 3x5 to here'); ok(!r.ok); has(r.error, 'tıklayın');
  r = await run(urun(), 'make tablo Satış 3x5 here at K1', { active: addr('H10') }); ok(!r.ok); has(r.error, 'birlikte');
  r = await run(urun(), 'make tablo S3 3x5 here', { active: addr('H10') }); ok(!r.ok); has(r.error, 'hücre adresine benziyor');
  // to K: K sütununda tablonun sığdığı ilk boş yer (eskiden üst satır doluysa hata)
  wb = await T1(); r = await mustOk(wb, 'make tablo Satış 3x5 to K'); eq([tb(wb, 'Satış').r, tb(wb, 'Satış').c], [8, 10], 'Tablo1 altında bir boş satır bırakıp K8'); has(r.messages.join(' '), 'ilk boş yer: K8');
  wb = urun(); await mustOk(wb, 'make tablo Satış 3x5 to K'); eq([tb(wb, 'Satış').r, tb(wb, 'Satış').c], [1, 10], 'boşsa üst satır (eski)');
  wb = urun(); await mustOk(wb, 'make tablo Satış 3x5 at K4'); eq(tb(wb, 'Satış').r, 4, 'to K5 / at K4 hücre: aynen');
  // 3) bağlı komutlar çıplak adla
  wb = await T1(); await mustOk(wb, 'make filter to Tablo1'); ok(tb(wb, 'Tablo1').filter); await mustOk(wb, 'Tablo1 no filter'); ok(!tb(wb, 'Tablo1').filter); await mustOk(wb, 'Tablo1 filter'); ok(tb(wb, 'Tablo1').filter);
  wb = await T1(); await mustOk(wb, 'list Tablo1 to P'); eq(col(wb, 'P', 2, 6), ['Ad', 'Ali', 'Veli', 'Can', 'Ece']);
  wb = await T1(); await mustOk(wb, 'list Ad from Tablo1 to P'); eq(col(wb, 'P', 3, 4), ['Ali', 'Veli']);
  wb = await T1(); await mustOk(wb, 'sum Puan from Tablo1 to R1'); eq(val(wb, 'R1'), 28);
  wb = await T1(); await mustOk(wb, 'Tablo1 size 2x6'); eq(tb(wb, 'Tablo1').h, 6); await mustOk(wb, 'add Zeki, 7 to Tablo1'); await mustOk(wb, 'Tablo1 add Ayla, 9'); eq([val(wb, 'K7'), val(wb, 'K8')], ['Zeki', 'Ayla']);
  wb = await T1(); await mustOk(wb, 'rename Tablo1 to Satış'); ok(tb(wb, 'Satış') && val(wb, 'K1') === 'Satış');
  wb = await T1(); r = await run(wb, 'del Tablo1'); ok(!r.ok); has(r.error, 'del table Tablo1'); ok(tb(wb, 'Tablo1'), 'çıplak adla silinmez');
  r = await run(wb, "Tablo1'i sil"); ok(!r.ok); has(r.error, 'del table Tablo1');
  // then zinciri: önceki adımda kurulan / büyütülen tablo
  wb = await T1(); await mustOk(wb, 'Tablo1 size 2x6 then Tablo1 add Ali, 5 then Tablo1 A5 green'); eq([val(wb, 'K7'), bg(wb, 'K7')], ['Ali', GR]);
  wb = urun(); await mustOk(wb, 'make table Satış 2x3 at P1 then Satış A1 green then Satış yeşil'); eq([bg(wb, 'P3'), tb(wb, 'Satış').style], [GR, { hdr: GR }]);
  // öncelik: etkin sayfanın sütun başlığı Tablo1 ise eski davranış (sütun)
  wb = mk({ Sayfa1: [['Ad', 'Tablo1'], ['x', 5], ['y', 1]] }); await mustOk(wb, 'make table Tablo1 2x2 at K1');
  await mustOk(wb, 'color Tablo1 green if > 4'); eq([bg(wb, 'B2'), bg(wb, 'B3'), wb.sheets[0].tables[0].style], [GR, null, undefined], 'sütun önce: Tablo1 sütunu boyandı, tablo değil');
  wb = mk({ Sayfa1: [['Ad', 'N'], ['x', 5]], Tablo1: [['a']] }); await mustOk(wb, 'make table Tablo1 2x2 at K1'); eq(XCMD.preLine('Tablo1 green', wb, 0), null, 'sayfa adı önce');
  // boş tablo
  wb = urun(); await mustOk(wb, 'make table Boslar 2x3 at K1 columns Ad, Puan');
  r = await run(wb, 'Boslar A1 green'); ok(r.ok, 'sabit tabloda boş satır da tablonun içi'); eq(bg(wb, 'K3'), GR);
  r = await mustOk(wb, 'Boslar sort Puan'); has(r.messages.join(' '), 'sıralanacak satır yok');
  wb = urun(); await mustOk(wb, 'make table Boslar at K1 columns Ad, Puan'); r = await run(wb, 'Boslar A1 green'); ok(!r.ok); has(r.error, 'veri satırı yok');
  // tek harfli / adres benzeri ad çıplak yazılmaz (sütun harfi sayılır): table T … yazılır
  wb = urun(); await mustOk(wb, 'make table T 2x2 at K1'); eq(XCMD.preLine('T green', wb, 0), null);
  // 4) tek / çift: her yazım, her komut; -3 tek, 2.5 / metin / boş ikisi de değil
  const nums = () => mk({ Sayfa1: [['Ad', 'N'], ['a', -3], ['b', 2.5], ['c', 'x'], ['d', null], ['e', 4], ['f', -4], ['g', 7]] });
  const H = wb => col(wb, 'H', 2, 4);
  for (const f of ['list Ad if odd to H', 'list Ad if N odd to H', 'list Ad if N is odd to H', 'list Ad when odd to H', 'list Ad, N if odd to H', 'list Ad tek ise to H', 'list Ad if N tek ise to H', 'list Ad tekse to H', 'list Ad tek olanlar to H', 'list Ad if N % 2 == 1 to H', 'list Ad if N %2==1 to H', 'list Ad if N mod 2 == 1 to H', 'list Ad if % 2 == 1 to H', 'list Ad if %2=1 to H', 'list Ad if isodd(N) to H']) {
    const w = nums(); await mustOk(w, f); eq(H(w), ['a', 'g', null], f); ok(XCMD.isCommand(f, nums()), 'komut: ' + f);
  }
  for (const f of ['list Ad if even to H', 'list Ad if N is even to H', 'list Ad çift ise to H', 'list Ad çiftse to H', 'list Ad çift olanlar to H', 'list Ad if % 2 == 0 to H', 'list Ad if iseven(N) to H']) { const w = nums(); await mustOk(w, f); eq(H(w), ['e', 'f', null], f); }
  { const w = nums(); await mustOk(w, 'list Ad if N is not odd to H'); eq(col(w, 'H', 2, 7), ['b', 'c', 'd', 'e', 'f', null], 'not odd'); }
  { const w = nums(); await mustOk(w, 'color green if odd'); eq(['A2', 'A3', 'A8', 'A6'].map(a => bg(w, a)), [GR, null, GR, null], 'color'); }
  { const w = nums(); await mustOk(w, 'del if even'); eq(col(w, 'A', 2, 7), ['a', 'b', 'c', 'd', 'g', null], 'del'); }
  { const w = nums(); r = await mustOk(w, 'rule N odd color green'); has(r.messages.join(' '), 'MOD'); ok(w.sheets[0].cf.length === 1, 'canlı kural'); }
  // speak yüzde sanmasın: if %18 eski anlam (yüzde) korunur, % 2 == 1 mod
  has(XCMD.speak('d*%10 send them to J'), '(10/100)'); ok(!/\/100/.test(XCMD.speak('list Ad if N %2==1 send them to H') || ''), 'mod yüzde sanılmaz');
  // 5) sırala + getir: tek olanları sıralı getir, çift olanları sıralı getir
  wb = await T1(); await mustOk(wb, 'list Ad, Puan if odd from table Tablo1 sorted by Puan to P'); eq([col(wb, 'P', 2, 5), col(wb, 'Q', 3, 5)], [['Ad', 'Can', 'Ali', null], [3, 5, null]], 'tek, sıralı');
  wb = await T1(); await mustOk(wb, 'list Ad, Puan if even from Tablo1 sorted by Puan desc to P'); eq(col(wb, 'P', 3, 5), ['Ece', 'Veli', null], 'çift, büyükten küçüğe');
  wb = await T1(); await mustOk(wb, 'Tablo1 list Puan if çift sırala to P'); eq(col(wb, 'P', 3, 5), [8, 12, null]);
  wb = await T1(); await mustOk(wb, 'Tablo1 tek olanları sıralı buraya getir', { active: addr('P3') }); eq([col(wb, 'P', 3, 5), col(wb, 'Q', 3, 4)], [['Can', 'Ali', null], [3, 5]]);
  wb = await T1(); await mustOk(wb, 'Tablo1 çift olanları büyükten küçüğe sıralı buraya getir', { active: addr('P3') }); eq(col(wb, 'P', 3, 5), ['Ece', 'Veli', null]);
  wb = await T1(); await mustOk(wb, 'list Ad, Puan tek ise from Tablo1 order by Puan to P'); eq(col(wb, 'P', 3, 4), ['Can', 'Ali']);
  // yerinde sırala: yalnız tablonun satırları, yalnız tablonun sütunları
  for (const [f, want] of [['sort Puan from table Tablo1', ['Can', 'Ali', 'Veli', 'Ece']], ['sort Puan desc from table Tablo1', ['Ece', 'Veli', 'Ali', 'Can']], ['sort table Tablo1 by Puan desc', ['Ece', 'Veli', 'Ali', 'Can']], ['sort table Tablo1 by Puan büyükten küçüğe', ['Ece', 'Veli', 'Ali', 'Can']], ['table Tablo1 sort Ad', ['Ali', 'Can', 'Ece', 'Veli']], ['Tablo1 sort Puan', ['Can', 'Ali', 'Veli', 'Ece']], ['Tablo1 sırala Puan azalan', ['Ece', 'Veli', 'Ali', 'Can']], ['Tablo1 sort B desc', ['Ece', 'Veli', 'Ali', 'Can']], ["Tablo1'i Puan sırala", ['Can', 'Ali', 'Veli', 'Ece']]]) {
    wb = await T1(); const before = J(wb.toJSON()); await mustOk(wb, f);
    eq(col(wb, 'K', 3, 6), want, f); eq([val(wb, 'K2'), val(wb, 'A2'), val(wb, 'A6'), val(wb, 'K7')], ['Ad', 'Kalem', 'Saat', null], f + ': başka hücre kıpırdamaz');
    ok(wb.undo(), 'geri al'); eq(J(wb.toJSON()), before, f + ': Ctrl+Z');
  }
  r = await run(await T1(), 'Tablo1 sort Yok'); ok(!r.ok); has(r.error, '`Yok` sütunu yok');
  // iki tablo yan yana: sıralama ötekini karıştırmaz; biçim + süzgeç doğru kalır
  wb = await T1(); await mustOk(wb, 'make table Yan 2x4 at M1 columns X, Y row1=a;1 row2=b;2 row3=c;3 row4=d;4 zebra');
  await mustOk(wb, 'table Tablo1 zebra'); await mustOk(wb, 'make filter to Tablo1');
  const T = tb(wb, 'Tablo1'); T.filter.crit = { 0: ['Veli', 'Ece'] }; wb.applyTblFilter(0, T); eq(T.fr, [2, 4], 'Ali, Can gizli');
  await mustOk(wb, 'Tablo1 sort Puan desc');
  eq([col(wb, 'K', 3, 6), col(wb, 'M', 3, 6), col(wb, 'N', 3, 6)], [['Ece', 'Veli', 'Ali', 'Can'], ['a', 'b', 'c', 'd'], [1, 2, 3, 4]], 'yan tablo kıpırdamadı');
  eq(tb(wb, 'Tablo1').fr, [4, 5], 'süzgeç yeniden uygulandı: gizli satırlar Ali, Can ile birlikte');
  ok(!!bg(wb, 'K3') && !bg(wb, 'K4') && !!bg(wb, 'K5'), 'zebra yeniden boyandı');
  // formül satırla kayar
  wb = await T1(); await mustOk(wb, 'make table F 2x3 at P1 columns A, B row1=3 row2=1 row3=2'); for (let r2 = 2; r2 <= 4; r2++) wb.setCell(0, r2, 16, { f: XF.toStore('P' + (r2 + 1) + '*10') }); wb.recalc();
  await mustOk(wb, 'table F sort A'); eq([col(wb, 'P', 3, 5), col(wb, 'Q', 3, 5), fml(wb, 'Q5')], [[1, 2, 3], [10, 20, 30], XF.toStore('P5*10')], 'formül satırıyla kayar');
});
test('here / buraya: sonuç tıklanan hücreye (02.12 kullanıcı: list D when >7 color green here)', async () => {
  const sc = () => mk({ Sayfa1: [['Ürün', 'Fiyat', 'Adet', 'Puan'], ['Kalem', 15, 3, 9], ['Çanta', 2500, 1, 5], ['Defter', 40, 5, 8], ['Laptop', 3500, 2, 10], ['Saat', 2100, 1, 3]] });
  const H8 = { active: { r: 7, c: 7 } }, col = wb => [8, 9, 10, 11].map(r => val(wb, 'H' + r));
  let wb = sc(); await mustOk(wb, 'list D when >7 color green'); ok(bg(wb, 'A2') && !val(wb, 'H8'), 'here yoksa tablo boyanır (eski)');
  wb = sc(); await mustOk(wb, 'list D when >7 color green here', H8); eq(col(wb), [9, 8, 10, null]); ok(bg(wb, 'H8') && !bg(wb, 'A2'), 'yazılan boyanır, tablo değil');
  for (const f of ['list D when > 7 here', 'here list D if D > 7', 'list D buraya if Puan > 7', 'list Puan when > 7 burada']) { wb = sc(); await mustOk(wb, f, H8); eq(col(wb), [9, 8, 10, null], f); }
  wb = sc(); await mustOk(wb, 'list Ürün, Puan if Puan > 7 buraya', H8); eq([val(wb, 'H8'), val(wb, 'I8'), val(wb, 'H10')], ['Kalem', 9, 'Laptop']);
  wb = sc(); await mustOk(wb, 'add Kerem, Ali here', H8); eq([val(wb, 'H8'), val(wb, 'H9')], ['Kerem', 'Ali']);
  wb = sc(); await mustOk(wb, 'list "here" to K'); eq(val(wb, 'K2'), 'here', 'tırnak içi sayılmaz');
  let r = await run(sc(), 'list D here to K', H8); ok(!r.ok); has(r.error, 'birlikte yazılmaz');
  r = await run(sc(), 'list D here'); ok(!r.ok); has(r.error, 'tıklayın');
  ok(XCMD.isCommand('list D when > 7 color green here', sc()), 'komut sayılır'); eq(XCMD.parse('list D when > 7 color green here').errors, []);
});
test('hesap + them / also / except / hücreye hesap (30.11 kullanıcı)', async () => {
  const rows = () => [['Kod', 'Ürün', 'Adet', 'Fiyat', 'Renk', 'Oran'], ['K1', 'Kalem', 3, 10, 'Mavi', 2], ['K2', 'Defter', 5, 25, 'Sarı', 4], ['K3', 'Silgi', 2, 5, 'Ak', 10]];
  const W = () => mk({ Sayfa1: rows() }, 'def Carp(a, b, c): return a * b * c');
  const colJ = w => [val(w, 'J1'), val(w, 'J2'), val(w, 'J3'), val(w, 'J4')];
  // hesap + send them: them = hesabın kendisi (bütün tablo değil)
  for (const [c, want] of [['d*f send them to J', ['d*f', 20, 100, 50]], ['D*F send it to J', ['D*F', 20, 100, 50]], ['d*f send to J', ['d*f', 20, 100, 50]], ['(d+c)*f send them to J', ['(d+c)*f', 26, 120, 70]],
    ['((d+c)*(f-1))/2 send them to J', ['((d+c)*(f-1))/2', 6.5, 45, 31.5]], ['(Fiyat+Adet)*Oran send them to J name Tutar', ['Tutar', 26, 120, 70]], ['(d*f)^2 to J', ['(d*f)**2', 400, 10000, 2500]],
    ['d*%10 send them to J', ['d*(10/100)', 1, 2.5, 0.5]], ['multiply c, d and f to J', ['c*d*f', 60, 500, 100]], ['d*f if c > 2 send them to J', ['d*f', 20, 100, null]]]) {
    const w = W(); await mustOk(w, c); eq(colJ(w), want, c); eq(val(w, 'K1'), null, c + ': yalnız J');
  }
  // also / and ile sürdürme
  let w = W(); await mustOk(w, 'd*f send them to J name Tutar also color green'); eq([val(w, 'J1'), val(w, 'J3'), bg(w, 'J2'), bg(w, 'A2')], ['Tutar', 100, '#c6efce', null]);
  w = W(); await mustOk(w, '(d+c)*f send them to J and also color red also sum them to J6'); eq([val(w, 'J2'), bg(w, 'J4'), val(w, 'J6')], [26, '#ffc7ce', 216]);
  w = W(); await mustOk(w, 'd*f send them to J also list c to L'); eq([val(w, 'J2'), val(w, 'L1'), val(w, 'L2')], [20, 'Adet', 3]);
  // hücreler: tek değer, başka hücreye
  for (const c of ['A4*C5*D6 to H1', 'H1 = A4*C5*D6', 'h1 = (A4+C5)*D6/5*6', 'A4*C5*D6 send them to H1', 'multiply A4, C5 and D6 to H1', 'Carp(A4, C5, D6) to H1', 'H1 = Carp(A4, C5, D6)']) {
    w = mk({ Sayfa1: [['S1', 'S2', 'S3', 'S4'], [1, 2, 3, 4], [5, 6, 7, 8], [2, 2, 2, 2], [3, 3, 3, 3], [4, 4, 5, 4]] }, 'def Carp(a, b, c): return a * b * c');
    await mustOk(w, c); eq([val(w, 'H1'), val(w, 'H2')], [24, null], c);
  }
  // except: yerinde işte hücre / satır / sütun dışarıda kalır
  w = W(); await mustOk(w, 'all color green except D3'); eq([bg(w, 'D2'), bg(w, 'D3'), bg(w, 'C3'), bg(w, 'A4')], ['#c6efce', null, '#c6efce', '#c6efce']);
  w = W(); await mustOk(w, 'color green all except A3, rows 4 and F'); eq([bg(w, 'A2'), bg(w, 'A3'), bg(w, 'B3'), bg(w, 'B4'), bg(w, 'F2'), bg(w, 'E2')], ['#c6efce', null, '#c6efce', null, null, '#c6efce']);
  w = W(); await mustOk(w, 'all except A2:B3 color red'); eq([bg(w, 'A2'), bg(w, 'B3'), bg(w, 'C2'), bg(w, 'A4')], [null, null, '#ffc7ce', '#ffc7ce']);
  w = W(); await mustOk(w, 'clear D except D3'); eq([val(w, 'D2'), val(w, 'D3'), val(w, 'D4')], [null, 25, null]);
  w = W(); await mustOk(w, 'all color green hariç D3'); eq([bg(w, 'D3'), bg(w, 'D2')], [null, '#c6efce']);
  // except: listede sütun / satır çıkar; tek hücre açık hata
  w = W(); await mustOk(w, 'list all to H except B'); eq([val(w, 'H1'), val(w, 'I1'), val(w, 'L1'), val(w, 'M1')], ['Kod', 'Adet', 'Oran', null]);
  w = W(); await mustOk(w, 'list A, D to H except rows 3'); eq([val(w, 'H2'), val(w, 'H3'), val(w, 'H4')], ['K1', 'K3', null]);
  w = W(); await mustOk(w, 'list A to H except A3'); eq([val(w, 'H2'), val(w, 'H3'), val(w, 'H4')], ['K1', 'K3', null], 'listede hücre = o satır');
  // wot A (eski anlam) bozulmadı
  w = W(); await mustOk(w, 'list all wot B to H'); eq([val(w, 'H1'), val(w, 'I1')], ['Kod', 'Adet']);
});
test('matematik işlevleri (math.) + metni yerinde biçimle: title B (30.11 kullanıcı)', async () => {
  const nums = () => [['S1', 'S2', 'S3', 'S4'], [1, 2, 3, 4], [5, 6, 7, 8], [2, 2, 2, 2], [3, 3, 3, 3], [4, 4, 5, 4]];
  for (const [code, want, f] of [
    ['import math\ndef F(a): return math.sqrt(a * 8)', 4, 'SQRT($A$4*8)'],
    ['def F(a): return round(sqrt(a * 8) + math.pi, 4)', 7.1416, 'ROUND(SQRT($A$4*8)+PI(),4)'],
    ['from math import *\ndef F(a):\n    return math.floor(7.8) + math.ceil(7.2) + pow(a, 3) + math.trunc(-2.7)', 21, null],
    ['def F(a): return round(math.log(math.e) + math.log10(1000) + math.log2(8) + math.log(8, 2), 4)', 10, null],
    ['def F(a): return round(math.sin(math.radians(30)) + math.degrees(math.pi), 4)', 180.5, null],
    ['def F(a): return math.factorial(5) + math.gcd(12, 18) + math.lcm(4, 6) + math.hypot(3, 4)', 143, null],
    ['def F(a): return round(math.sinh(a) + math.cosh(a) + math.tanh(a) + math.asinh(a) + math.acosh(a) + math.atanh(a / 4), 4)', 11.663, 'ROUND(((((SINH($A$4)+COSH($A$4))+TANH($A$4))+ASINH($A$4))+ACOSH($A$4))+ATANH($A$4/4),4)'],
    ['def F(a): return round(math.cbrt(a * 4) + math.cbrt(0 - 27) + math.exp2(a) + math.expm1(0) + math.log1p(0), 4)', 3, null],
    ['def F(a): return math.fmod(0 - 7, a) + math.copysign(5, 0 - a) + sign(0 - a) + math.fmod(7.5, a)', -5.5, null],
    ['def F(a): return math.comb(5, a) + math.perm(5, a) + math.perm(4)', 54, '(IF($A$4>5,0,COMBIN(5,$A$4))+IF($A$4>5,0,PERMUT(5,$A$4)))+FACT(4)'],
    ['def F(a): return math.comb(a, 5) + math.perm(a, 5) + 7', 7, null],
    ['def F(a): return math.prod([a, 3, 4]) + math.fsum([0.5, a, 1.5]) + math.dist([0, 0], [3, 4])', 33, null]]) {
    let w = mk({ Sayfa1: nums() }, code); await mustOk(w, 'H1 = F(A4)'); eq(val(w, 'H1'), want, code);
    w = mk({ Sayfa1: nums() }, code); await mustOk(w, 'F(A4) to H1 link'); eq(val(w, 'H1'), want, 'link: ' + code); if (f) eq(fml(w, 'H1'), f);
  }
  let w = mk({ Sayfa1: nums() }, 'def F(a): return math.sqrt(0 - a)'); await mustOk(w, 'H1 = F(A4)'); eq(w.display(0, 0, 7), '#NUM!');
  w = mk({ Sayfa1: nums() }); await mustOk(w, 'list round(math.sqrt(S4), 2) to H'); eq([val(w, 'H2'), val(w, 'H3')], [2, 2.83]);
  const names = () => [['No', 'Ad Soyad', 'Şehir'], [1, 'ali ışık', 'izmir'], [2, 'İPEK ÇAĞLAR', 'IĞDIR'], [3, 'şule öz-kaya', 'uşak']];
  for (const c of ['title B', 'capitalize B', 'B title', 'make B title case', 'title(B) to B', 'title Ad_Soyad']) { w = mk({ Sayfa1: names() }); await mustOk(w, c, { overwrite: true }); eq([val(w, 'B1'), val(w, 'B2'), val(w, 'B3'), val(w, 'B4'), val(w, 'C2')], ['Ad Soyad', 'Ali Işık', 'İpek Çağlar', 'Şule Öz-Kaya', 'izmir'], c); }
  w = mk({ Sayfa1: names() }); await mustOk(w, 'title B, C', { overwrite: true }); eq([val(w, 'B2'), val(w, 'C2'), val(w, 'C3'), val(w, 'C1')], ['Ali Işık', 'İzmir', 'Iğdır', 'Şehir']);
  w = mk({ Sayfa1: names() }); await mustOk(w, 'upper C', { overwrite: true }); eq([val(w, 'C2'), val(w, 'C4')], ['İZMİR', 'UŞAK']);
  w = mk({ Sayfa1: names() }); await mustOk(w, 'lower B', { overwrite: true }); eq(val(w, 'B3'), 'ipek çağlar');
  const r = await run(mk({ Sayfa1: names() }), 'title B'); ok(!r.ok && r.needConfirm, 'üzerine yazmadan önce onay ister');
});
test('aynı sayfada lookup: in yazılmazsa etkin sayfa; tablo aralığı ($A$2:$A$5); döngüsel hedef reddedilir', async () => {
  let wb = siparis(); await mustOk(wb, 'lookup H1 get Adet to I1'); eq(fml(wb, 'I1'), 'IFERROR(INDEX($B$2:$B$5,IFERROR(MATCH($H$1,$A$2:$A$5,0),IFERROR(MATCH(TRIM($H$1),$A$2:$A$5,0),MATCH($H$1,$B$2:$B$5,0)))),"")');
  wb.begin(); wb.patchCell(0, 0, 7, { v: 'Silgi', f: null }); wb.end(); wb.recalc(); eq(val(wb, 'I1'), 4);
  wb = siparis(); await mustOk(wb, 'lookup H1 by Ürün get Adet to I1'); eq(fml(wb, 'I1'), 'IFERROR(INDEX($B$2:$B$5,IFERROR(MATCH($H$1,$A$2:$A$5,0),MATCH(TRIM($H$1),$A$2:$A$5,0))),"")');
  wb = siparis(); await mustOk(wb, 'lookup H1 in Sayfa1 get Adet to I1'); eq(fml(wb, 'I1'), 'IFERROR(INDEX($B$2:$B$5,IFERROR(MATCH($H$1,$A$2:$A$5,0),IFERROR(MATCH(TRIM($H$1),$A$2:$A$5,0),MATCH($H$1,$B$2:$B$5,0)))),"")', 'in EtkinSayfa = in yazmamak');
  // arama hücresi tablonun altında, aranan sütunda (A8): bütün sütun kendini bulurdu; tablo aralığıyla doğru
  wb = siparis(); wb.begin(); wb.patchCell(0, 7, 0, { v: 'Klavye', f: null }); wb.end(); wb.recalc(); await mustOk(wb, 'lookup A8 get Adet to B8'); eq([fml(wb, 'B8'), val(wb, 'B8')], ['IFERROR(INDEX($B$2:$B$5,IFERROR(MATCH($A$8,$A$2:$A$5,0),MATCH(TRIM($A$8),$A$2:$A$5,0))),"")', 1]);
  // sütun boyu, aynı sayfa
  wb = siparis(); await mustOk(wb, 'lookup Ürün get Adet to E name Stok'); eq([val(wb, 'E1'), val(wb, 'E3'), fml(wb, 'E3')], ['Stok', 1, 'IFERROR(INDEX($B$2:$B$5,MATCH(A3,$A$2:$A$5,0)),"")']);
  // döngüsel: hedef aranan / getirilen sütunda
  for (const [t, m] of [['lookup H1 get Adet to B3', 'döngüsel'], ['lookup Ürün get Adet to B', 'döngüsel'], ['lookup Ürün by Ürün get Adet to A', 'aranan']]) { const r = await run(siparis(), t, { overwrite: true }); ok(!r.ok, t); has(r.error, m, t); }
  wb = siparis(); await mustOk(wb, 'lookup Ürün get Adet to C', { overwrite: true }); eq(val(wb, 'C4'), 4, 'tablonun başka (aranmayan) sütunu güvenli');
  for (const t of ['lookup H1 get Adet to I1', 'lookup Ürün get Adet to E', 'bul Ürün in Sayfa2 getir Kategori to C']) ok(XCMD.isCommand(t, siparis()), 'komut: ' + t);
});

// ---------- hücre dili (29.11.2026): hücre kaynağı · özet hedef + koşul · hücre taşıma · it · canlı kural ----------
// A Ad · B Adet · C Fiyat · D Durum · E Tarih — 5 satır; Sayfa2: A Ürün · B Fiyat
const hd = () => mk({
  Sayfa1: [['Ad', 'Adet', 'Fiyat', 'Durum', 'Tarih'], ['Kalem', 10, 5, 'Aktif', D('2026-11-20')], ['Defter', 3, 20, 'Bitti', D('2026-11-21')], ['Silgi', 25, 2, 'Aktif', D('2026-11-22')], ['Çanta', 1, 300, 'Bekliyor', D('2026-11-23')], ['Kitap', 7, 40, 'Aktif', D('2026-11-24')]],
  Sayfa2: [['Ürün', 'Fiyat'], ['Kalem', 6], ['Defter', 22]] });
const HD = { Adet: [10, 3, 25, 1, 7], Fiyat: [5, 20, 2, 300, 40], Durum: ['Aktif', 'Bitti', 'Aktif', 'Bekliyor', 'Aktif'] };
const near = (a, b, msg) => ok(typeof a === 'number' && Math.abs(a - b) < 1e-9, (msg ? msg + ': ' : '') + 'beklenen ' + b + ', gelen ' + J(a));

test('hücre kaynağı: list / get / link / hesap aralıktan; çok sütun, başka sayfa, boş aralık, kötü adres, uyumsuz aralık', async () => {
  let wb = hd(); await mustOk(wb, 'list C2:C4 to K1'); eq([val(wb, 'K1'), val(wb, 'K2'), val(wb, 'K3'), val(wb, 'K4')], [5, 20, 2, null], 'başlık yazılmaz');
  wb = hd(); await mustOk(wb, 'get B2:C3 to K1'); eq([val(wb, 'K1'), val(wb, 'L1'), val(wb, 'K2'), val(wb, 'L2')], [10, 5, 3, 20], 'çok sütun yan yana');
  wb = hd(); await mustOk(wb, 'get Sayfa2!B2 to K1'); eq(val(wb, 'K1'), 6, 'başka sayfa');
  wb = hd(); await mustOk(wb, 'al Sayfa2!B2:B3 to K1'); eq([val(wb, 'K1'), val(wb, 'K2')], [6, 22], 'Türkçe al');
  wb = hd(); await mustOk(wb, 'link C2:C3 to K1'); ok(/C2/.test(fml(wb, 'K1')), 'bağlantı formülü: ' + fml(wb, 'K1'));
  wb.begin(); wb.patchCell(0, 1, 2, { v: 99, f: null }); wb.end(); wb.recalc(); eq(val(wb, 'K1'), 99, 'link canlı');
  wb = hd(); await mustOk(wb, 'C2:C4 * 2 to K1'); eq([val(wb, 'K1'), val(wb, 'K2'), val(wb, 'K3')], [10, 40, 4], 'hesap');
  wb = hd(); await mustOk(wb, 'list C2:C4 * 2 to K1 name İki'); eq([val(wb, 'K1'), val(wb, 'K2')], ['İki', 10], 'name başlık yazar');
  wb = hd(); let r = await run(wb, 'list H2:H4 to K1'); ok(!r.ok || /boş/.test((r.messages || []).join(' ')), 'boş aralık açık'); eq(val(wb, 'K1'), null);
  for (const t of ['list B2:B3, C2:C4 to K1', 'list ZZZZ2:ZZZZ4 to K1', 'list C2:C4, Ad to K1']) { r = await run(hd(), t); ok(!r.ok && r.error, 'açık hata: ' + t); }
  wb = hd(); await mustOk(wb, 'list C3 to K'); eq([val(wb, 'K2'), val(wb, 'K1')], [20, null], 'tek hücre → K sütununun ilk veri hücresi (başlıksız)');
  for (const t of ['get C2:C4 to K1', 'list C2:C4 to K1', 'link Sayfa2!B2 to K1', 'C2:C4 * 2 to K1']) ok(XCMD.isCommand(t, hd()), 'komut: ' + t);
  ok(!XCMD.isCommand('SUM(A1:A3)', hd()), 'formül komut sayılmaz');
});

test('özet: hedefe yazar (tablo kopyalanmaz), koşul ÇOKEĞER… formülüyle, rows / top / choose açık liste; hepsi JS değeriyle aynı', async () => {
  let wb = hd(); await mustOk(wb, 'avg Fiyat to K1');
  ok(/AVERAGE\(C2:C6\)/.test(fml(wb, 'K1')), fml(wb, 'K1')); near(val(wb, 'K1'), 367 / 5); eq([val(wb, 'K2'), val(wb, 'L1'), val(wb, 'A7')], [null, null, null], 'tablo kopyalanmadı, özet satırı eklenmedi');
  wb = hd(); await mustOk(wb, 'avg Fiyat if Durum == "Aktif" to K1'); ok(/AVERAGEIFS/.test(fml(wb, 'K1')), fml(wb, 'K1')); near(val(wb, 'K1'), 47 / 3, 'koşul uygulanır');
  wb.begin(); wb.patchCell(0, 2, 3, { v: 'Aktif', f: null }); wb.end(); wb.recalc(); near(val(wb, 'K1'), 67 / 4, 'formül canlı');
  wb = hd(); await mustOk(wb, 'sum Adet if Durum == "Yok" to K1'); eq(val(wb, 'K1'), 0); ok(/SUMIFS/.test(fml(wb, 'K1')), 'uyan yoksa da canlı formül');
  wb = hd(); await mustOk(wb, 'count Ad if Adet > 5 to K1'); eq(val(wb, 'K1'), 3); ok(/COUNTIFS/.test(fml(wb, 'K1')));
  wb = hd(); await mustOk(wb, 'max Fiyat if Adet > 5 and Durum == "Aktif" to K1'); eq(val(wb, 'K1'), 40); ok(/MAXIFS/.test(fml(wb, 'K1')));
  wb = hd(); await mustOk(wb, 'min Fiyat if Tarih > "2026-11-21" to K1'); eq(val(wb, 'K1'), 2);
  wb = hd(); await mustOk(wb, 'sum Adet * Fiyat to K1'); eq(val(wb, 'K1'), 50 + 60 + 50 + 300 + 280); ok(/SUMPRODUCT/.test(fml(wb, 'K1')));
  wb = hd(); await mustOk(wb, 'sum C2:C4 to K1'); eq(val(wb, 'K1'), 27);
  wb = hd(); await mustOk(wb, 'topla Fiyat if Durum == "Aktif" to K1'); eq(val(wb, 'K1'), 47, 'Türkçe');
  wb = hd(); await mustOk(wb, 'sum Fiyat to Sayfa2!D1'); eq(val(wb, 'D1', 'Sayfa2'), 367, 'başka sayfaya');
  wb = hd(); await mustOk(wb, 'sum Fiyat'); eq(val(wb, 'C7'), 367, 'hedefsiz: tablonun altına'); ok(/SUM\(C2:C6\)/.test(fml(wb, 'C7')));
  wb = hd(); await mustOk(wb, 'sum Fiyat to K1 color green'); eq(bg(wb, 'K1') != null, true, 'color sonuç hücresini boyar');
  // seçili satırlar: açık hücre listesi (sessiz yanlış yok)
  wb = hd(); await mustOk(wb, 'sum Fiyat rows 2:3 to K1'); eq(val(wb, 'K1'), 25, 'rows = sayfa satır numarası');
  wb = hd(); await mustOk(wb, 'sum Fiyat top 2 Adet to K1'); eq(val(wb, 'K1'), 7, 'top: Adet 25 (2) + 10 (5)');
  const r = await run(hd(), 'sum Fiyat * 2'); ok(!r.ok && r.error, 'hesap hedefsiz: açık hata');
});

test('başlıkta komut sözcüğü: name Fiyat Ortalama · name Max Fiyat · name Yeni Fiyat (ad, ikinci komut değil)', async () => {
  for (const [c, h] of [['get C avg them to K name Fiyat Ortalama', 'Fiyat Ortalama'], ['avg C to K name Fiyat Ortalama', 'Fiyat Ortalama'], ['avg C name Fiyat Ortalama to K', 'Fiyat Ortalama'], ['name Fiyat Ortalama avg C to K', 'Fiyat Ortalama'],
    ['avg C to K name ortalama', 'ortalama'], ['sum C to K name Topla', 'Topla'], ['copy C to K name Max Fiyat', 'Max Fiyat'], ['list C to K name Yeni Fiyat', 'Yeni Fiyat'], ['get C avg them to K name Fiyat Ortalama color green', 'Fiyat Ortalama']]) {
    const wb = base(); await mustOk(wb, c); eq(val(wb, 'K1'), h, c);
  }
  let wb = base(); await mustOk(wb, 'get C avg them to K name Fiyat Ortalama'); ok(/AVERAGE/.test(fml(wb, 'K2')), fml(wb, 'K2'));
  // ad başta, komut sonra: komut sözcüğü yine komuttur
  wb = base(); await mustOk(wb, 'name Fazla sum Fiyat to K1'); eq(val(wb, 'K1'), 'Fazla'); ok(/SUM/.test(fml(wb, 'K2')), fml(wb, 'K2'));
  wb = base(); await mustOk(wb, 'name Gerekli append to E color green list A choose if value > 50');
});
test('özet matrisi: sum/avg/min/max/count × (yok · if · and · rows · top) × hedef — sonuç her zaman JS hesabıyla aynı', async () => {
  const scopes = [['', [0, 1, 2, 3, 4]], [' if Durum == "Aktif"', [0, 2, 4]], [' if Adet > 5 and Fiyat < 30', [0, 2]], [' rows 3:5', [1, 2, 3]], [' top 2 Fiyat', [3, 4]], [' if Fiyat > 1000', []]];
  const js = { sum: v => v.reduce((a, b) => a + b, 0), avg: v => v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, min: v => v.length ? Math.min(...v) : 0, max: v => v.length ? Math.max(...v) : 0, count: v => v.length };
  for (const fn of Object.keys(js)) for (const [sc, idx] of scopes) for (const tgt of [' to K1', ' to Sayfa2!F3']) {
    const t = fn + ' Fiyat' + sc + tgt, wb = hd(), r = await run(wb, t);
    if (!r.ok) { ok(r.error, 'açık hata: ' + t); continue; }
    const got = tgt === ' to K1' ? val(wb, 'K1') : val(wb, 'F3', 'Sayfa2'), want = js[fn](idx.map(i => HD.Fiyat[i]));
    if (want == null) ok(got == null || typeof got === 'object' || /DIV|#/.test(String(wb.display(si(wb, tgt === ' to K1' ? null : 'Sayfa2'), tgt === ' to K1' ? 0 : 2, tgt === ' to K1' ? 10 : 5))), 'boş ortalama hata / boş: ' + t);
    else near(got, want, t);
  }
});

test('hücre taşıma: move K1:K3 to M1 kes-yapıştır; formüller yeni yeri gösterir, ezilen #REF!, yön, başka sayfa, onay', async () => {
  let wb = hd(); wb.begin(); wb.patchCell(0, 0, 7, { v: null, f: XF.toStore('C2*2') }); wb.patchCell(0, 1, 7, { v: null, f: XF.toStore('SUM(C2:C3)') }); wb.end(); wb.recalc();
  await mustOk(wb, 'move C2:C3 to K1');
  eq([val(wb, 'K1'), val(wb, 'K2'), val(wb, 'C2'), val(wb, 'C3')], [5, 20, null, null], 'kes-yapıştır');
  eq([fml(wb, 'H1'), fml(wb, 'H2')], ['K1*2', 'SUM(K1:K2)'], 'başvurular taşındı'); eq(val(wb, 'H2'), 25);
  wb = hd(); await mustOk(wb, 'move B2:B3 down 10'); eq([val(wb, 'B12'), val(wb, 'B13'), val(wb, 'B2')], [10, 3, null], 'yön');
  wb = hd(); await mustOk(wb, 'move C2:C3 to Sayfa2!D1'); eq([val(wb, 'D1', 'Sayfa2'), val(wb, 'D2', 'Sayfa2')], [5, 20], 'başka sayfa');
  // dolu hedef: onay sorulur; reddedilirse değişmez
  wb = hd(); let asked = 0; let r = await run(wb, 'move C2:C3 to B2', { confirm: async () => { asked++; return false; } }); ok(asked === 1 && !r.ok, 'dolu hedefte onay'); eq(val(wb, 'C2'), 5);
  wb = hd(); wb.begin(); wb.patchCell(0, 0, 7, { v: null, f: XF.toStore('B3+1') }); wb.end(); wb.recalc(); await mustOk(wb, 'taşı C2:C3 to B2', { overwrite: true }); has(String(fml(wb, 'H1')), '#REF!', 'ezilen hücreye bakan #REF!');
  for (const t of ['move C2:C3, D2 to K1', 'move C2:C3 to ZZZZ1']) { r = await run(hd(), t); ok(!r.ok && r.error, 'açık hata: ' + t); }
  wb = hd(); await mustOk(wb, 'move C2:C3 to K1'); wb.undo(); eq([val(wb, 'C2'), val(wb, 'K1')], [5, null], 'Ctrl+Z tek adım');
});

test('it / bunu: önceki adımın yazdığı hücreler; ilk adımda / hücresiz adımda açık hata', async () => {
  let wb = hd(); await mustOk(wb, 'list Ad if Adet > 5 to K then it color yellow'); eq([bg(wb, 'K2') != null, bg(wb, 'K4') != null, bg(wb, 'K1')], [true, true, null], 'yalnız yazılan hücreler (başlık değil)');
  wb = hd(); await mustOk(wb, 'get C2:C4 to K1 then it color green'); eq([bg(wb, 'K1') != null, bg(wb, 'K3') != null, bg(wb, 'K4')], [true, true, null]);
  wb = hd(); await mustOk(wb, 'sum Fiyat to K1 then it color red'); ok(bg(wb, 'K1') != null, 'özet hücresi');
  wb = hd(); await mustOk(wb, 'get C2:C3 to K1 then move it to M5'); eq([val(wb, 'M5'), val(wb, 'M6'), val(wb, 'K1')], [5, 20, null], 'it taşınır');
  wb = hd(); await mustOk(wb, 'get C2:C4 to K1 then sum it to K10'); eq(val(wb, 'K10'), 27, 'it toplanır');
  wb = hd(); await mustOk(wb, 'list Ad to K sonra bunu kırmızı boya'); ok(bg(wb, 'K2') != null, 'Türkçe bunu … boya');
  wb = hd(); await mustOk(wb, 'get C2:C4 to K1 then rule it > 10 color red'); eq(wb.sheets[0].cf.length, 1, 'it ile kural');
  let r = await run(hd(), 'it color red'); ok(!r.ok && /it|önceki/.test(r.error), 'ilk adım: ' + r.error);
  wb = hd(); await mustOk(wb, 'list Ad then it color red'); ok(bg(wb, 'A2') != null && bg(wb, 'B2') == null, 'hücre yazmayan adım: it = o adımın kaynak sütunu');
  r = await mustOk(hd(), 'list Ad if Adet > 99999 then it color red'); ok(/uyan satır yok/.test(r.messages.join(' ')), 'uyan satır yoksa adım atlanır');
  wb = base(); await mustOk(wb, 'list Ad if Adet > 5 to K and sum Adet to M1'); eq([val(wb, 'K2'), val(wb, 'M1')], ['Ali', 197], 'and + komut + ikinci to = yeni adım');
  ok(XCMD.isCommand('get C2:C4 to K1 then it color yellow', hd()), 'isCommand');
});

test('canlı kural serbest yazım: rule [live] if KOŞUL [HEDEF] color … · rule HEDEF color … if / when KOŞUL', async () => {
  const cfOf = async c => { const wb = hd(); await mustOk(wb, c); return wb.sheets[0].cf.map(x => ({ r: x.range, t: x.type, f: x.formula, s: x.s || x.style })); };
  const self = await cfOf('rule Fiyat > 10 color green'), other = await cfOf('rule Fiyat > 10 color green Ad'), two = await cfOf('rule Fiyat > 10 color green Ad, Adet');
  ok(other.length === 1 && other[0].r.c1 === 0 && other[0].t === 'formula', 'hedef Ad sütunu');
  for (const c of ['rule live if C > 10 Fiyat color green', 'rule if Fiyat > 10 color green', 'rule eğer Fiyat > 10 renk yeşil', 'live rule if Fiyat > 10 color green']) eq(await cfOf(c), self, c);
  for (const c of ['rule live if Fiyat > 10 Ad color green', 'rule Fiyat > 10 Ad color green', 'rule Ad color green if Fiyat > 10', 'rule Ad color green when Fiyat > 10 live', 'rule color green Ad if Fiyat > 10']) eq(await cfOf(c), other, c);
  for (const c of ['rule if Fiyat > 10 Ad, Adet color green', 'rule Ad, Adet color green if Fiyat > 10']) eq(await cfOf(c), two, c);
  eq((await cfOf('rule Fiyat > Adet color green'))[0].f, (await cfOf('rule if Fiyat > Adet color green'))[0].f, 'iki sütun karşılaştırması hedef sayılmaz');
  const wb = hd(); const r = await run(wb, 'rule if color green'); ok(!r.ok, 'koşulsuz if hata vermeli');
});

test('canlı kural: rule · live · rules · del rule; veri değişince renk değişir; türler ve hatalar', async () => {
  let wb = hd(); await mustOk(wb, 'rule Fiyat > 10 color red'); const cf = wb.sheets[0].cf;
  eq(cf.length, 1); eq([cf[0].range.c1, cf[0].range.r1, cf[0].range.r2], [2, 1, 5], 'Fiyat veri alanı'); ok(cf[0].live && cf[0].src, 'kaynak metni saklanır');
  ok(wb.cfStyle(0, 2, 2), 'C3 = 20 boyanır'); ok(!wb.cfStyle(0, 1, 2), 'C2 = 5 boyanmaz');
  wb.begin(); wb.patchCell(0, 1, 2, { v: 50, f: null }); wb.end(); wb.recalc(); ok(wb.cfStyle(0, 1, 2), 'veri değişince boyanır');
  let r = await mustOk(wb, 'rules'); has(r.messages.join(' '), '1');
  await mustOk(wb, 'del rule 1'); eq(wb.sheets[0].cf.length, 0, 'silindi');
  wb = hd(); await mustOk(wb, 'kural Fiyat > 10 renk kırmızı'); eq(wb.sheets[0].cf.length, 1, 'Türkçe');
  wb = hd(); await mustOk(wb, 'rule Durum == "Aktif" color pink row'); const rr = wb.sheets[0].cf[0]; eq([rr.range.c1, rr.range.c2], [0, 4], 'row = bütün satır'); ok(wb.cfStyle(0, 1, 0) && !wb.cfStyle(0, 2, 0));
  wb = hd(); await mustOk(wb, 'rule Fiyat top 2 color green'); ok(wb.cfStyle(0, 4, 2) && wb.cfStyle(0, 5, 2) && !wb.cfStyle(0, 1, 2), 'top 2');
  wb = hd(); await mustOk(wb, 'rule Ad contains "ta" text blue'); ok(wb.cfStyle(0, 4, 0) && wb.cfStyle(0, 5, 0) && !wb.cfStyle(0, 1, 0), 'içerir (Çanta, Kitap)');
  wb = hd(); await mustOk(wb, 'rule Ad ends "m" color yellow'); ok(wb.cfStyle(0, 1, 0) && !wb.cfStyle(0, 2, 0), 'biter');
  wb = hd(); await mustOk(wb, 'rule Fiyat between 10 and 50 bold'); ok(wb.cfStyle(0, 2, 2) && wb.cfStyle(0, 5, 2) && !wb.cfStyle(0, 4, 2), 'arası');
  wb = hd(); await mustOk(wb, 'rule Fiyat icons flags'); const ic = wb.cfStyle(0, 4, 2); ok(ic && ic.icon === 'up' && ic.iconSet, 'simge takımı: ' + J(ic));
  wb = hd(); await mustOk(wb, 'rule Fiyat scale');
  wb = hd(); await mustOk(wb, 'color orange if Adet > 5 live'); ok(wb.sheets[0].cf.length === 1 && wb.cfStyle(0, 1, 0) && !wb.cfStyle(0, 2, 0), 'live = canlı kural');
  eq(bg(wb, 'A2'), null, 'live: hücreye kalıcı boya yazılmaz');
  wb = hd(); await mustOk(wb, 'Fiyat color yellow if Fiyat > 10 canlı'); ok(wb.cfStyle(0, 2, 2) && !wb.cfStyle(0, 2, 0), 'yalnız Fiyat sütunu');
  wb = hd(); await mustOk(wb, 'rule Fiyat > 10 color red then rule Adet top 2 color green then del rule Fiyat'); eq(wb.sheets[0].cf.length, 1, 'sütunla silme');
  await mustOk(wb, 'del rules'); eq(wb.sheets[0].cf.length, 0, 'hepsi');
  wb = hd(); await mustOk(wb, 'rule Fiyat > 10 color red'); await mustOk(wb, 'rule Fiyat > 10 color red'); eq(wb.sheets[0].cf.length, 1, 'aynı kural ikinci kez eklenmez');
  wb = hd(); await mustOk(wb, 'rule Fiyat > 10 color red'); wb.undo(); eq(wb.sheets[0].cf.length, 0, 'Ctrl+Z');
  for (const t of ['rule Fiyat > 10', 'rule Yok > 3 color red', 'list Ad rows 1:2 color red live', 'del rule 9', 'list Ad append to K live']) { r = await run(hd(), t); ok(!r.ok && r.error, 'açık hata: ' + t); }
  ok(XCMD.isCommand('rule Fiyat > 10 color red', hd()) && XCMD.isCommand('rules from Sayfa2', hd()) && XCMD.isCommand('del rule 1', hd()), 'isCommand');
  ok(!XCMD.isCommand('rules', hd()), 'tek kelime hücre metni komut sayılmaz (list gibi)');
});

test('model cfEval: ends · date dönemi · top/bottom yüzde · simge takımı (3/4/5)', async () => {
  const wb = hd(), R = (o, a) => Object.assign({ range: { r1: 1, c1: a, r2: 5, c2: a }, style: { bg: '#f00' } }, o);
  ok(wb.cfEval(0, R({ type: 'ends', a: 'em' }, 0), 'Kalem', 1, 0) && !wb.cfEval(0, R({ type: 'ends', a: 'em' }, 0), 'Silgi', 3, 0), 'ends');
  const top = R({ type: 'top', a: 20, pct: true }, 2); ok(wb.cfEval(0, top, 300, 4, 2) && !wb.cfEval(0, top, 40, 5, 2), 'top %20 = 1 hücre');
  const bot = R({ type: 'bottom', a: 40, pct: true }, 2); ok(wb.cfEval(0, bot, 2, 3, 2) && wb.cfEval(0, bot, 5, 1, 2) && !wb.cfEval(0, bot, 20, 2, 2), 'bottom %40 = 2 hücre');
  const ic = R({ type: 'icons', set: '5Arrows', style: {} }, 2); const a = wb.cfEval(0, ic, 300, 4, 2), b = wb.cfEval(0, ic, 2, 3, 2);
  eq([a.icon, a.iconCount, a.iconLevel, b.icon, b.iconLevel], ['up', 5, 5, 'down', 1]);
  const now = XF.nowSerial ? XF.nowSerial() : null;
  if (now != null) { const d = R({ type: 'date', period: 'today' }, 4); ok(wb.cfEval(0, d, Math.floor(now), 1, 4) && !wb.cfEval(0, d, Math.floor(now) - 3, 1, 4), 'today'); }
});

test('birleşim matrisi: her komut × to / if / rows / top / color / name / then / it / live → doğru ya da açık hata (istisna yok)', async () => {
  const cmds = ['list Ad', 'get C2:C4', 'C2:C4 * 2', 'sum Fiyat', 'avg Fiyat', 'count Ad', 'move C2:C3', 'rule Fiyat > 10', 'color red', 'link C2:C3', 'del rule 1'];
  const sufs = [' to K1', ' if Adet > 5', ' rows 1:2', ' top 2 Adet', ' color green', ' name X', ' then it color yellow', ' live', ' to K1 then it color yellow', ' if Adet > 5 to K1 name X color green'];
  let okN = 0, errN = 0;
  for (const c of cmds) for (const s of sufs) {
    const t = c + s, wb = hd(); let r;
    try { r = await run(wb, t, { overwrite: true }); } catch (e) { throw new Error('istisna: «' + t + '» ' + e.message); }
    if (r.ok) { okN++; ok(Array.isArray(r.messages), t); } else { errN++; ok(typeof r.error === 'string' && r.error.length > 3, 'hata metni boş: ' + t); }
    // özet + hedef: değer JS ile aynı olmalı
    if (r.ok && /^(sum|avg|count) /.test(c) && / to K1/.test(s)) {
      const idx = / if Adet > 5/.test(s) ? [0, 2, 4] : [0, 1, 2, 3, 4], v = idx.map(i => HD.Fiyat[i]);
      const want = c.startsWith('sum') ? v.reduce((a, b) => a + b, 0) : c.startsWith('avg') ? v.reduce((a, b) => a + b, 0) / v.length : v.length;
      near(val(wb, / name X/.test(s) ? 'K2' : 'K1'), want, t);
    }
    if (r.ok && / live$/.test(s)) ok(wb.sheets[0].cf.length >= 1 || /^del rule/.test(c), 'live başarılıysa kural kurulmuş olmalı: ' + t);
  }
  ok(okN > 20 && errN > 5, 'matris dengesi ok=' + okN + ' hata=' + errN);
});

// ---------- sayfalar arası canlı liste + kuralı başka sayfalara uyarlama ----------
function liveBook() {
  return mk({
    Sayfa1: [['Müşteri', 'Tutar', 'Adet'], ['Ali', 5000, 3], ['Veli', 2000, 8], ['Ayşe', 7000, 1], ['Can', 4500, 9], ['Ece', 100, 4]],
    Sayfa2: [],
    Sayfa3: [['Ürün', 'Fiyat'], ['A', 5000], ['B', 100], ['C', 3500]]
  });
}
const YES = { confirm: async () => true };
const IOR = g => XF.addr(g.r1, g.c1) + ':' + XF.addr(g.r2, g.c2);
const col = (wb, sheet, c, r1, r2) => { const i = si(wb, sheet), o = []; for (let r = r1; r <= r2; r++) { const v = wb.value(i, r, c); o.push(v == null ? '' : typeof v === 'object' ? (v.code || '?') : String(v)); } return o; };
const lstate = wb => XCMD.allLives(wb).map(x => XCMD.liveState(wb, x.ti, x.L));
function put(wb, sheet, a, v) { const p = addr(a); wb.begin(); wb.setCell(si(wb, sheet), p.r, p.c, { v }); wb.end(); }

test('canlı liste: list … to Sayfa2!A1 live — değer değişince, satır eklenince, büyüyüp küçülünce güncellenir; Ctrl+Z / yinele', async () => {
  const wb = liveBook();
  const r = await mustOk(wb, 'list Müşteri, Tutar if Tutar > 4000 to Sayfa2!A1 name Müşteri, Tutar live', YES);
  has(r.messages.join(' '), 'Canlı liste');
  eq(col(wb, 'Sayfa2', 0, 0, 4), ['Müşteri', 'Ali', 'Ayşe', 'Can', '']);
  ok(/FILTER\(/.test(fml(wb, 'A2', 'Sayfa2')), 'hedefte dinamik dizi formülü');
  put(wb, 'Sayfa1', 'B3', 9000);                                   // Veli girer
  eq(col(wb, 'Sayfa2', 0, 1, 5), ['Ali', 'Veli', 'Ayşe', 'Can', '']);
  put(wb, 'Sayfa1', 'A7', 'Yeni'); put(wb, 'Sayfa1', 'B7', 8000);  // kaynağa satır eklenir → formül yeniden kurulur
  eq(col(wb, 'Sayfa2', 0, 1, 6), ['Ali', 'Veli', 'Ayşe', 'Can', 'Yeni', '']);
  ok(/\$B\$7/.test(fml(wb, 'A2', 'Sayfa2')), 'formül yeni satırı kapsamalı');
  put(wb, 'Sayfa1', 'B2', 10);                                     // küçülür: eski satır boşalır
  eq(col(wb, 'Sayfa2', 0, 1, 6), ['Veli', 'Ayşe', 'Can', 'Yeni', '', '']);
  wb.undo(); eq(val(wb, 'A2', 'Sayfa2'), 'Ali'); wb.redo(); eq(val(wb, 'A2', 'Sayfa2'), 'Veli');
  // xlsx dışı JSON gidiş-dönüşü: kayıt kalır
  const wb2 = XM.Workbook.fromJSON(wb.toJSON()); wb2.recalc(); eq(wb2.sheets[1].lives.length, 1); eq(lstate(wb2)[0], 'canlı · şu an 4 satır');
});

test('canlı liste: sort · top · unique · choose · hesap · color · new · sütun hedefi · boş sonuç doğru; desteklenmeyen birleşim açık hata', async () => {
  const cases = [
    ['list Müşteri, Tutar sort Tutar desc to Sayfa2!A1 live', 0, ['Ayşe', 'Ali', 'Can', 'Veli', 'Ece']],
    ['list Müşteri top 2 Tutar to Sayfa2!A1 live', 0, ['Ayşe', 'Ali', '']],
    ['list Müşteri if Adet > 2 sort Adet choose 2:3 to Sayfa2!A1 live', 0, ['Ece', 'Veli', '']],
    ['list Tutar * 2 to Sayfa2!A1 live', 0, ['10000', '4000', '14000', '9000', '200']],
    ['list Müşteri if Tutar > 99999 to Sayfa2!A1 live', 0, ['']],
    ['list Müşteri to Sayfa2!C live color yellow', 2, ['Müşteri', 'Ali', 'Veli', 'Ayşe', 'Can', 'Ece', '']]
  ];
  for (const [c, cc, want] of cases) { const wb = liveBook(); await mustOk(wb, c, YES); eq(col(wb, 'Sayfa2', cc, 0, want.length - 1), want, c); }
  { const wb = liveBook(); wb.sheets[0].cells.set(XM.key(6, 0), { v: 'Ali', f: null, s: null }); wb.recalc(); await mustOk(wb, 'list Müşteri unique to Sayfa2!A1 live', YES); eq(col(wb, 'Sayfa2', 0, 0, 5), ['Ali', 'Veli', 'Ayşe', 'Can', 'Ece', '']); }
  { const wb = liveBook(); await mustOk(wb, 'new list Müşteri if Tutar > 4000 live', YES); eq(wb.sheets.length, 4); eq(XCMD.allLives(wb).length, 1); }
  { const wb = liveBook(); await mustOk(wb, 'list Müşteri to Sayfa2!C live color yellow', YES); ok(wb.sheets[1].cf.some(x => x.liveOf), 'canlı listenin renk kuralı'); }
  for (const c of ['list Müşteri append to Sayfa2!A1 live', 'list Müşteri to Sayfa2!A1 live then del live 9', 'list Müşteri if Tutar > 4000 to A3 live']) {
    const wb = liveBook(); const r = await run(wb, c, YES); ok(!r.ok && r.error.length > 5, 'açık hata bekleniyordu: ' + c);
  }
});

test('canlı liste: taşma ezmez · aynı hedefe ikinci komut · çakışma · döngü · kaynak sayfa silme / ad değiştirme · elle üstüne yazma · lives / del live', async () => {
  const wb = liveBook();
  await mustOk(wb, 'list Müşteri if Tutar > 4000 to Sayfa2!A1 live', YES);
  put(wb, 'Sayfa2', 'A5', 'DOKUNMA');
  put(wb, 'Sayfa1', 'B3', 9000); put(wb, 'Sayfa1', 'B6', 9000);   // 5 satıra çıkar → A5 dolu
  eq(val(wb, 'A5', 'Sayfa2'), 'DOKUNMA'); has(lstate(wb)[0], 'TAŞIYOR');
  put(wb, 'Sayfa2', 'A5', null); eq(lstate(wb)[0], 'canlı · şu an 5 satır');
  // aynı hedefe ikinci komut öncekinin yerine geçer; başka canlı listenin alanına binen hata
  await mustOk(wb, 'list Müşteri if Adet > 5 to Sayfa2!A1 live', YES); eq(XCMD.allLives(wb).length, 1); eq(col(wb, 'Sayfa2', 0, 0, 2), ['Veli', 'Can', '']);
  ok(!(await run(wb, 'list Tutar to Sayfa2!A2 live', YES)).ok, 'çakışma hata vermeli');
  ok(!(await run(wb, 'list Müşteri to Sayfa1!A3 live', YES)).ok, 'kendi kaynağına (döngü) hata vermeli');
  // kaynak sayfanın adı değişir → bağ güncellenir; silinir → #REF!, Ctrl+Z geri getirir
  wb.renameSheet(0, 'Satış'); has(fml(wb, 'A1', 'Sayfa2'), 'Satış!'); eq(val(wb, 'A1', 'Sayfa2'), 'Veli');
  wb.removeSheet(0); has(XCMD.liveState(wb, 0, wb.sheets[0].lives[0]), 'kaynak');
  eq(J(wb.value(0, 0, 0)), J({ code: '#REF!' }));
  wb.undo(); eq(val(wb, 'A1', 'Sayfa2'), 'Veli'); eq(lstate(wb)[0], 'canlı · şu an 2 satır');
  // elle üstüne yazılırsa durur; Ctrl+Z yeniden canlı
  put(wb, 'Sayfa2', 'A1', 'elle'); has(lstate(wb)[0], 'durdu'); wb.undo(); has(lstate(wb)[0], 'canlı');
  // lives / del live: değerler kalır, formül kalkar
  const L = await mustOk(wb, 'lives'); eq(L.list.rows.length, 1);
  await mustOk(wb, 'del live 1'); eq(XCMD.allLives(wb).length, 0); eq(val(wb, 'A1', 'Sayfa2'), 'Veli'); eq(fml(wb, 'A1', 'Sayfa2'), null);
});

test('kural başka sayfalarda: in Sayfa2, Sayfa3 · as · in Sayfa3!B2:B9 · rows · copy rule · rules Sayfa3 / all · del rule … in; canlı listeyle büyür', async () => {
  const wb = liveBook();
  let r = await run(wb, 'rule Tutar > 3000 color red in Sayfa1, Sayfa3', YES); ok(!r.ok, 'Sayfa3te Tutar yok'); has(r.error, 'as');
  await mustOk(wb, 'rule Tutar > 3000 color red in Sayfa1, Sayfa3 as Fiyat', YES);
  eq(wb.sheets[0].cf.length, 1); eq(wb.sheets[2].cf.length, 1); eq(wb.sheets[2].cf[0].range.c1, 1);
  ok(wb.cfStyle(2, 1, 1) && !wb.cfStyle(2, 2, 1), 'Sayfa3 B2 kırmızı, B3 değil');
  await mustOk(wb, 'rule Tutar > 3000 color green in Sayfa3!B2:B9', YES); eq(IOR(wb.sheets[2].cf[1].range), 'B2:B9');
  await mustOk(wb, 'rule Tutar > 1000 color yellow rows 2:3'); eq(IOR(wb.sheets[0].cf[1].range), 'B2:B3');
  await mustOk(wb, 'copy rule 1 to Sayfa3 as Fiyat', YES); ok(wb.sheets[2].cf.length >= 2, 'kopya');
  r = await mustOk(wb, 'rules Sayfa3'); eq(r.list.rows.length, wb.sheets[2].cf.length);
  r = await mustOk(wb, 'rules all'); eq(r.list.rows.length, wb.sheets[0].cf.length + wb.sheets[2].cf.length);
  const n3 = wb.sheets[2].cf.length; await mustOk(wb, 'del rule 1 in Sayfa3'); eq(wb.sheets[2].cf.length, n3 - 1);
  // canlı listenin sütunundaki kural liste büyüyünce büyür
  await mustOk(wb, 'list Müşteri, Tutar if Tutar > 4000 to Sayfa2!A1 name Müşteri, Tutar live', YES);
  await mustOk(wb, 'rule Tutar > 6000 color red in Sayfa2', YES);
  const ru = wb.sheets[1].cf[wb.sheets[1].cf.length - 1]; ok(ru.followLive, 'kural canlı listeye bağlı');
  const before = ru.range.r2;
  for (let r0 = 7; r0 <= 40; r0++) { wb.sheets[0].cells.set(XM.key(r0 - 1, 0), { v: 'M' + r0, f: null, s: null }); wb.sheets[0].cells.set(XM.key(r0 - 1, 1), { v: 6500, f: null, s: null }); }
  wb.begin(); wb.end();
  ok(wb.sheets[1].cf[wb.sheets[1].cf.length - 1].range.r2 > before, 'kural alanı büyümeli');
  ok(wb.cfStyle(1, 30, 1), 'yeni satır da kırmızı');
});

test('canlı liste hızı: 10 000 satırlık kaynakta bir hücre değişince yeniden hesap < 3 sn', async () => {
  const rows = [['Müşteri', 'Tutar', 'Durum']]; for (let r = 1; r <= 10000; r++) rows.push(['M' + (r % 300), (r % 97) * 50, r % 3 ? 'Aktif' : 'Bitti']);
  const wb = mk({ Sayfa1: rows, Sayfa2: [] });
  await mustOk(wb, 'list Müşteri, Tutar if Durum == "Aktif" sort Tutar desc to Sayfa2!A1 live', YES);
  let t = Date.now(); put(wb, 'Sayfa1', 'B5', 999999); const ms = Date.now() - t;
  eq(val(wb, 'A1', 'Sayfa2'), 'M4'); console.log(`    10 000 satır canlı liste: düzenleme ${ms} ms`);
  ok(ms < 3000, 'yavaş: ' + ms + ' ms');
});

// =================== Kutu görünümü: cmdSlots / slotSet / slotAdd / slotDel ===================
// kutulardan sırayla yazılan metin: [k, 'set'|'add'|'del', değer, i] adımları; imleç (cur) verilmezse metin sonu
function kutu(wb, t, ops, cur) {
  for (const [k, op, v, i] of ops) {
    const K = XCMD.cmdSlots(t, cur == null ? t.length : cur(t), wb, 0); const o = K.slots.find(s => s.k === k);
    if (!o) throw new Error(`«${t}» metninde ${k} kutusu yok (${K.cmd || K.mode})`);
    const val = XCMD.slotText(o, v);
    t = (op === 'add' ? XCMD.slotAdd(t, o, val) : op === 'del' ? XCMD.slotDel(t, o, i || 0) : XCMD.slotSet(t, o, i || 0, val)).text;
  }
  return t;
}
test('kutu: her şema kutulardan yazılır ve motorda çalışır (round-trip)', async () => {
  const cases = [
    ['lookup ', [['main', 'set', 'B19'], ['get', 'set', 'Ad'], ['get', 'add', 'Fiyat'], ['to', 'set', 'C19'], ['to', 'add', 'D19'], ['by', 'set', 'Ad']], 'lookup B19 by Ad get Ad, Fiyat to C19 and D19',
      w => { put(w, 'Sayfa1', 'B19', 'Ayşe'); }, w => eq([val(w, 'C19'), val(w, 'D19')], ['Ayşe', 20])],
    ['lookup ', [['main', 'set', 'Ad'], ['in', 'set', 'Sayfa2'], ['get', 'set', 'Fiyat'], ['to', 'set', 'G']], 'lookup Ad in Sayfa2 get Fiyat to G', null, w => ok(fml(w, 'G2'), 'G2 formül')],
    ['list ', [['main', 'set', 'Ad'], ['main', 'add', 'Adet'], ['if', 'set', 'Adet > 20'], ['to', 'set', 'K1']], 'list Ad, Adet if Adet > 20 to K1', null, w => eq([val(w, 'K1'), val(w, 'K2'), val(w, 'K3')], ['Veli', 'Ayşe', 'Can'])],
    ['list ', [['if', 'set', 'Durum == "Aktif"'], ['top', 'set', '2 Adet'], ['to', 'set', 'K1'], ['sort', 'set', 'Adet desc']], 'list if Durum == "Aktif" sort Adet desc top 2 Adet to K1', null, w => eq([val(w, 'K1'), val(w, 'K2'), val(w, 'K3')], ['Can', 'Ayşe', null])],
    ['copy ', [['main', 'set', 'Ad'], ['main', 'add', 'Adet'], ['to', 'set', 'Arsiv']], 'copy Ad, Adet to Arsiv', null, w => eq(val(w, 'A2', 'Arsiv'), 'Ali')],
    ['sum ', [['main', 'set', 'Adet'], ['to', 'set', 'K1'], ['if', 'set', 'Durum == "Aktif"']], 'sum Adet if Durum == "Aktif" to K1', null, w => eq(val(w, 'K1'), 160)],
    ['rule ', [['main', 'set', 'Adet > 20'], ['color', 'set', 'red']], 'rule Adet > 20 color red', null, w => ok(w.sheets[0].cf && w.sheets[0].cf.length, 'kural')],
    ['graph ', [['x', 'set', 'Ad'], ['y', 'set', 'Adet'], ['y', 'add', 'Fiyat'], ['to', 'set', 'H2']], 'graph x Ad y Adet, Fiyat to H2', null, w => ok((w.sheets[0].charts || []).length === 1, 'grafik')],
    ['move ', [['main', 'set', 'Durum'], ['to', 'set', 'B']], 'move Durum to B', null, w => eq(val(w, 'B1'), 'Durum')]
  ];
  for (const [t0, ops, want, prep, check] of cases) {
    const wb = base(); const t = kutu(wb, t0, ops); eq(t.trimEnd(), want, t0 + ' metni (sondaki boşluk korunur)');
    const K = XCMD.cmdSlots(t, t.length, wb, 0); ok(K.ready, t + ' hazır olmalı');
    if (prep) prep(wb);
    await mustOk(wb, t, { overwrite: true, confirm: async () => true }); if (check) check(wb);
  }
});
test('kutu: kw yokken ekleme yeri, öğe ekle / sil, son öğe silinince kw de gider, metnin geri kalanı bozulmaz', () => {
  const wb = base();
  eq(kutu(wb, 'lookup B19 get Adet', [['by', 'set', 'Ad']]), 'lookup B19 by Ad get Adet', 'by: get\'in önüne');
  eq(kutu(wb, 'lookup B19 get Adet with list', [['to', 'set', 'C19']]), 'lookup B19 get Adet to C19 with list', 'to: with list\'in önüne');
  eq(kutu(wb, 'lookup B19 get Adet', [['withlist', 'set', 'x']]), 'lookup B19 get Adet with list');
  eq(kutu(wb, 'lookup B19 get Adet with list', [['withlist', 'del']]), 'lookup B19 get Adet');
  eq(kutu(wb, 'lookup B19 get Ad, Adet, Fiyat to C19', [['get', 'del', null, 1]]), 'lookup B19 get Ad, Fiyat to C19', 'ortadaki öğe');
  eq(kutu(wb, 'lookup B19 get Ad, Adet, Fiyat to C19', [['get', 'del', null, 0]]), 'lookup B19 get Adet, Fiyat to C19', 'ilk öğe');
  eq(kutu(wb, 'lookup B19 get Adet to C19 and D19', [['to', 'del', null, 1], ['to', 'del', null, 0]]), 'lookup B19 get Adet', 'son öğe: to da silinir');
  eq(kutu(wb, 'lookup B19 by Ad get Adet', [['by', 'del']]), 'lookup B19 get Adet');
  eq(kutu(wb, 'lookup B19 get Adet', [['get', 'set', 'Birim Fiyat']]), 'lookup B19 get `Birim Fiyat`', 'boşluklu sütun tırnaklı');
  eq(kutu(wb, 'lookup B19 get Adet', [['get', 'set', 'Müşteri Adı'], ['get', 'add', 'Şehir']]), 'lookup B19 get `Müşteri Adı`, Şehir', 'Türkçe karakter');
  eq(kutu(wb, 'lookup ', [['get', 'set', 'Adet'], ['main', 'set', 'B19']]), 'lookup B19 get Adet ', 'arama hücresi komut sözcüğünün ardına');
  eq(kutu(wb, 'lookup B19 get Adet', [['main', 'set', 'Sayfa2!B2']]), 'lookup Sayfa2!B2 get Adet');
  eq(XCMD.cmdSlots('lookup Sayfa2!B2 get Adet', 99, wb, 0).slots.find(o => o.k === 'main').items.map(x => x.text), ['Sayfa2!B2'], 'Sayfa2!B2 tek öğe');
  { const r = kutu(wb, 'sum Adet  ?? not', [['to', 'set', 'K1']]); ok(r.startsWith('sum Adet  ?? not') && r.endsWith(' to K1'), 'bilinmeyen parça bozulmaz: ' + r); }
  eq(XCMD.slotShow({ type: 'col' }, '`Birim Fiyat`'), 'Birim Fiyat'); eq(XCMD.slotText({ type: 'cols' }, 'to'), '`to`', 'anahtar sözcük adlı sütun'); eq(XCMD.slotText({ type: 'text' }, 'Toplam Tutar'), '"Toplam Tutar"', 'başlık metni'); eq(XCMD.slotText({ type: 'cell' }, 'B19'), 'B19');
  // boş / yarım metin: kutular bozulmaz
  for (const t of ['', 'lookup', 'lookup B19 get', 'list if', 'lookup B19 get , to']) { const K = XCMD.cmdSlots(t, t.length, wb, 0); ok(K && Array.isArray(K.slots), JSON.stringify(t)); }
  eq(XCMD.cmdSlots('', 0, wb, 0).choose.list.map(c => c.id).slice(0, 2), ['lookup', 'list'], 'boş: komut seçici');
  eq(XCMD.cmdSlots('lis', 3, wb, 0).choose.list.map(c => c.id), ['list'], 'yarım sözcük süzülür');
  eq(XCMD.cmdSlots('lookup B19 ', 11, wb, 0).next.k, 'get', 'sıradaki zorunlu');
});
test('kutu: ortadaki öğe silinip yeniden yazılınca kendi yerine döner (slotAdd sıra)', () => {
  const wb = base(), S = t => XCMD.cmdSlots(t, t.length, wb, 0), G = t => S(t).slots.find(o => o.k === 'get');
  let t = 'lookup B19 get Ad, Adet, Fiyat to C19';
  t = XCMD.slotDel(t, G(t), 1).text; eq(t, 'lookup B19 get Ad, Fiyat to C19', 'boşaltılan öğe metinden çıkar');
  t = XCMD.slotAdd(t, G(t), 'Durum', 1).text; eq(t, 'lookup B19 get Ad, Durum, Fiyat to C19', 'yeniden yazılan kendi yerinde');
  eq(XCMD.slotAdd(t, G(t), 'Tarih', 0).text, 'lookup B19 get Tarih, Ad, Durum, Fiyat to C19', 'başa');
  eq(XCMD.slotAdd(t, G(t), 'Tarih', 3).text, 'lookup B19 get Ad, Durum, Fiyat, Tarih to C19', 'sona (sıra = öğe sayısı)');
  const T = s => S(s).slots.find(o => o.k === 'to');
  let u = 'lookup B19 get Ad, Adet, Fiyat to C19 and D19 and E19'; u = XCMD.slotDel(u, T(u), 1).text; u = XCMD.slotAdd(u, T(u), 'F19', 1).text;
  eq(u, 'lookup B19 get Ad, Adet, Fiyat to C19 and F19 and E19', 'and ayraçlı hedef');
  let f = '=TOPLA(A1;B1;C1'; f = XCMD.slotDel(f, S(f).slots[0], 1).text; eq(f, '=TOPLA(A1;C1'); f = XCMD.slotAdd(f, S(f).slots[0], 'B2:B5', 1).text; eq(f, '=TOPLA(A1;B2:B5;C1', 'formülde de');
});
test('kutu: çok adımda (->) yalnız imlecin olduğu adım değişir', () => {
  const wb = base(), t = 'list Ad if Adet > 5 to K1 -> lookup B19 get Adet';
  const K1 = XCMD.cmdSlots(t, 3, wb, 0), K2 = XCMD.cmdSlots(t, t.length, wb, 0);
  eq([K1.cmd, K1.step.index, K2.cmd, K2.step.index, K2.step.n], ['list', 0, 'lookup', 1, 2]);
  eq(kutu(wb, t, [['sort', 'set', 'Adet desc']], () => 3), 'list Ad if Adet > 5 sort Adet desc to K1 -> lookup B19 get Adet');
  eq(kutu(wb, t, [['to', 'set', 'C19']]), 'list Ad if Adet > 5 to K1 -> lookup B19 get Adet to C19');
  eq(kutu(wb, 'sum Adet then lookup B19 get Ad', [['to', 'set', 'K1']], () => 2), 'sum Adet to K1 then lookup B19 get Ad');
  eq(XCMD.cmdSlots('list Ad -> ', 11, wb, 0).choose.word, '', 'boş ikinci adım: komut seçici');
});
test('kutu: formül bağımsız değişkenleri (DÜŞEYARA, TOPLA çok, iç içe EĞER, ayraç)', () => {
  const S = (t, c) => XCMD.cmdSlots(t, c == null ? t.length : c);
  let K = S('=DÜŞEYARA(');
  eq([K.mode, K.fn.en, K.slots.map(o => o.req)], ['fx', 'VLOOKUP', [true, true, true, false]], 'eşleşme isteğe bağlı');
  let t = '=DÜŞEYARA(';
  for (const [d, v] of [[0, 'B19'], [1, 'A2:C7'], [2, '3']]) { K = S(t); t = XCMD.slotSet(t, K.slots[d], 0, v).text; }
  eq(t, '=DÜŞEYARA(B19;A2:C7;3', 'sırayla');
  K = S('=DÜŞEYARA(B19'); eq(XCMD.slotSet('=DÜŞEYARA(B19', K.slots[2], 0, '2').text, '=DÜŞEYARA(B19;;2', 'atlanan değişken boş kalır');
  K = S('=DÜŞEYARA(B19;A2:C7;3;YANLIŞ)', 12); eq(XCMD.slotDel('=DÜŞEYARA(B19;A2:C7;3;YANLIŞ)', K.slots[3], 0).text, '=DÜŞEYARA(B19;A2:C7;3)', 'son değişken ayracıyla silinir');
  t = '=TOPLA('; K = S(t); eq([K.slots.length, K.slots[0].many], [1, true]);
  t = XCMD.slotSet(t, K.slots[0], 0, 'B2:B7').text; t = XCMD.slotAdd(t, S(t).slots[0], 'C2').text; t = XCMD.slotAdd(t, S(t).slots[0], 'D2:D3').text;
  eq(t, '=TOPLA(B2:B7;C2;D2:D3', 'sınırsız');
  eq(XCMD.slotDel(t, S(t).slots[0], 1).text, '=TOPLA(B2:B7;D2:D3');
  eq(XCMD.slotDel(t, S(t).slots[0], 0).text, '=TOPLA(C2;D2:D3');
  const n = '=TOPLA(EĞER(A1>5;1;0);B2)';
  K = S(n, n.length); eq(K.fn.en, 'SUM', 'kapanmış işlevin ardında'); eq(K.slots[0].items.map(x => [x.text, x.sub && x.sub.name]), [['EĞER(A1>5;1;0)', 'EĞER'], ['B2', undefined]]);
  K = S(n, K.slots[0].items[0].sub.open + 1); eq([K.fn.en, K.path.map(p => p.name), K.slots.map(o => o.items.map(x => x.text))], ['IF', ['TOPLA', 'EĞER'], [['A1>5'], ['1'], ['0']]], '↳ aç: iç işlev');
  eq(XCMD.slotSet(n, K.slots[2], 0, 'C1*2').text, '=TOPLA(EĞER(A1>5;1;C1*2);B2)', 'yalnız iç değişken değişir');
  K = S('=SUM(A1,'); eq(K.sep, ',', 'virgül ayraç'); eq(XCMD.slotSet('=SUM(A1,', K.slots[0], 1, 'B1').text, '=SUM(A1,B1');
  K = S('=A1+'); ok(K.choose && K.choose.fx && !K.fn, 'işlev yok: işlev seçici');
  K = S('=BİLİNMEZ(A1;B2'); eq(K.slots.map(o => o.items.map(x => x.text)), [['A1'], ['B2']], 'bilinmeyen işlev: değişkenler yine kutu');
  // yazılan formül hesaplanır
  const wb = mk({ Sayfa1: [['A', 'B'], [1, 2], [3, 4], [null, null, '=TOPLA(A2:A3;B2)'], [null, null, '=EĞER(A2>0;"E";"H")']] });
  eq([val(wb, 'C4'), val(wb, 'C5')], [6, 'E']);
});

test('öznesiz koşul + and … them: alt işlem zinciri taşınır', async () => {
  let wb = base();
  await mustOk(wb, 'list B if < 30 color green and copy them to K name Az');
  eq(['K1', 'K2', 'K3', 'K4', 'K5'].map(a => val(wb, a)), ['Az', 10, 0, 7, null]);
  ok(bg(wb, 'B2') && bg(wb, 'B5') && bg(wb, 'B7') && !bg(wb, 'B3'), 'uyan satırlar boyandı');
  wb = base(); await mustOk(wb, 'list Adet if >= 10 and < 100 to K name Orta'); eq(['K1', 'K2', 'K3', 'K4', 'K5'].map(a => val(wb, a)), ['Orta', 10, 30, 50, null]);
  wb = base(); await mustOk(wb, 'list B to K if < 10 or == 100'); eq(['K2', 'K3', 'K4', 'K5'].map(a => val(wb, a)), [0, 100, 7, null]);
  wb = base(); await mustOk(wb, 'color B green when < 30 and sum them to K1'); eq(val(wb, 'K1'), 17, 'aralıklı hücreler tek toplam');
  ok(bg(wb, 'B2') && !bg(wb, 'B3') && !bg(wb, 'A2'));
  wb = base(); await mustOk(wb, 'sum B if > 40 to K1'); eq(val(wb, 'K1'), 150);
  // them adım adım taşınır: süz → süz → kopyala → boya → topla
  wb = base(); await mustOk(wb, 'list B if < 60 then list them if > 5 to K and copy them to M name X and color them yellow and sum them to O1');
  eq(['K2', 'K3', 'K4', 'K5', 'K6'].map(a => val(wb, a)), [10, 30, 50, 7, null]);
  eq(['M1', 'M2', 'M5', 'M6'].map(a => val(wb, a)), ['X', 10, 7, null]); ok(bg(wb, 'M2') && bg(wb, 'M5') && !bg(wb, 'K2')); eq(val(wb, 'O1'), 97);
  // kaynak yazılmadıysa them = o satırların bütün sütunları
  wb = base(); await mustOk(wb, 'if Durum == "Bitti" color red and copy them to K'); eq([val(wb, 'K1'), val(wb, 'K2'), val(wb, 'K3'), val(wb, 'K4')], ['Durum', 'Bitti', 'Bitti', null], 'kaynak yoksa them = koşuldaki sütun');
  // eski davranış sürer: boyama / silme hücre adresleriyle
  wb = base(); await mustOk(wb, 'color B green when < 30 then them color yellow'); eq([bg(wb, 'B2'), bg(wb, 'B3'), bg(wb, 'A2')], ['#fff2a8', null, null]);
  wb = base(); const r = await mustOk(wb, 'list B if < 0 color green and copy them to K'); eq(val(wb, 'K2'), null); has(r.messages.join(' '), 'uyan satır yok');
  // koşul içindeki and adım bölmez
  wb = base(); await mustOk(wb, 'list Ad if Adet > 5 and Durum == "Aktif" to K'); eq(['K2', 'K3', 'K4', 'K5'].map(a => val(wb, a)), ['Ali', 'Ayşe', 'Can', null]);
});

test('konuşma dili (İngilizce): cümle motor diline çevrilir, them her adımda taşınır', async () => {
  const go = async (cmd, o) => { const wb = base(); ok(XCMD.isCommand(cmd, wb), 'isCommand: ' + cmd); const r = await mustOk(wb, cmd, o); return { wb, r }; };
  let { wb, r } = await go('if B < 10 move them to K make color green');
  eq(['K1', 'K2', 'K3', 'K4'].map(a => val(wb, a)), ['Adet', 0, 7, null]); eq([val(wb, 'B5'), val(wb, 'B7'), val(wb, 'B2')], [null, null, 10], 'kaynak boşaldı'); ok(bg(wb, 'K2') && bg(wb, 'K3'));
  has(r.understood, 'then move them to K color green');
  ({ wb } = await go('list b and make them green if B<10 and get them to K')); ok(bg(wb, 'B5') && bg(wb, 'B7') && !bg(wb, 'B2')); eq([val(wb, 'K2'), val(wb, 'K3')], [0, 7]);
  ({ wb } = await go('make B green')); ok(bg(wb, 'B2') && !bg(wb, 'A2'));
  // else / else if: her dal öncekilere uymayan satırlarda
  ({ wb } = await go('if B < 10 make them green else blue')); eq([bg(wb, 'B5'), bg(wb, 'B7'), bg(wb, 'B2'), bg(wb, 'B6'), bg(wb, 'A2')], ['#c6efce', '#c6efce', '#cfe2ff', '#cfe2ff', null]);
  ({ wb } = await go('if B < 10 make them green else if B < 50 make them yellow else blue')); eq([bg(wb, 'B5'), bg(wb, 'B2'), bg(wb, 'B3'), bg(wb, 'B4'), bg(wb, 'B6')], ['#c6efce', '#fff2a8', '#fff2a8', '#cfe2ff', '#cfe2ff']);
  ({ wb } = await go('if B < 10 make them green else if B < 50 yellow else red')); eq([bg(wb, 'B5'), bg(wb, 'B2'), bg(wb, 'B4')], ['#c6efce', '#fff2a8', '#ffc7ce']);
  ({ wb } = await go('if B < 10 copy them to K else to M')); eq([val(wb, 'K2'), val(wb, 'K3'), val(wb, 'K4'), val(wb, 'M2'), val(wb, 'M5'), val(wb, 'M6')], [0, 7, null, 10, 100, null]);
  ({ wb } = await go('if B > 5000 make them green else if B > 4000 make them red else send them to Arsiv')); eq([bg(wb, 'B2'), val(wb, 'A2', 'Arsiv'), val(wb, 'A7', 'Arsiv')], [null, 10, 7], 'boş dallar atlanır');
  ({ wb } = await go('list b and make them green if B < 10 else blue')); eq([bg(wb, 'B5'), bg(wb, 'B2')], ['#c6efce', '#cfe2ff']);
  ({ wb } = await go('if B < 10 make them green otherwise make them red and send them to Arsiv')); eq([bg(wb, 'B5'), bg(wb, 'B2'), val(wb, 'A2', 'Arsiv'), val(wb, 'A5', 'Arsiv'), val(wb, 'A6', 'Arsiv')], ['#c6efce', '#ffc7ce', 10, 100, null]);
  // make = «yap» (emir): ardından komut gelirse o komut
  ({ wb } = await go('if B < 10 make copy them to K')); eq([val(wb, 'K2'), val(wb, 'K3')], [0, 7]);
  ({ wb } = await go('if B < 10 make them move to K and make them yellow')); eq([val(wb, 'K2'), val(wb, 'B5'), bg(wb, 'K2')], [0, null, '#fff2a8']);
  ({ wb } = await go('make a list of B where above 40 into K')); eq([val(wb, 'K2'), val(wb, 'K3'), val(wb, 'K4')], [50, 100, null]);
  ({ wb } = await go('make sum of B to K1')); eq(val(wb, 'K1'), 197);
  ({ wb } = await go('list b and make them color green if b >40')); eq([bg(wb, 'B4') != null, bg(wb, 'B6') != null, bg(wb, 'B2'), bg(wb, 'A4')], [true, true, null, null]);
  ({ wb } = await go('list b and make them color green if b >5000')); eq(bg(wb, 'B4'), null, 'uyan yoksa hiçbir şey boyanmaz');
  ({ wb } = await go('make 2 row green')); ok(bg(wb, 'A2') && bg(wb, 'F2') && !bg(wb, 'A3'));
  ({ wb } = await go('make row 2 to 3 yellow')); ok(bg(wb, 'A3') && !bg(wb, 'A4'));
  ({ wb } = await go('list B if < 30 then send them Arsiv')); eq(['A1', 'A2', 'A3', 'A4', 'A5'].map(a => val(wb, a, 'Arsiv')), ['Adet', 10, 0, 7, null]);
  ({ wb } = await go('if B < 30 send them to Arsiv')); eq(['A2', 'A4'].map(a => val(wb, a, 'Arsiv')), [10, 7]);
  ({ wb } = await go('show B where less than 30 and put them into K')); eq(['K2', 'K3', 'K4', 'K5'].map(a => val(wb, a)), [10, 0, 7, null]);
  ({ wb } = await go('list B greater than 40 to K then add A too')); eq([val(wb, 'K2'), val(wb, 'L1'), val(wb, 'L2'), val(wb, 'L3'), val(wb, 'L4')], [50, 'Ad', 'Ayşe', 'Can', null]);
  ({ wb } = await go('list B if < 30 to K then move the smallest of them to M1')); eq(val(wb, 'M1'), 0);
  ({ wb } = await go('list B if < 30 to K then copy the smallest to M1 and then from the first column add them too')); eq([val(wb, 'M1'), val(wb, 'L2'), val(wb, 'L4'), val(wb, 'L5')], [0, 'Ali', 'Ece', null], 'özet adımından sonra da ilk süzgecin satırları');
  ({ wb } = await go('find B that are at least 50 and highlight them in yellow')); eq([bg(wb, 'B4'), bg(wb, 'B6'), bg(wb, 'B2')], ['#fff2a8', '#fff2a8', null]);
  ({ wb } = await go('take the second column where it is below 10 and send it to Arsiv')); eq(['A2', 'A3', 'A4'].map(a => val(wb, a, 'Arsiv')), [0, 7, null]);
  ({ wb } = await go('list B if < 30 to K called Low and make them red')); eq(val(wb, 'K1'), 'Low'); ok(bg(wb, 'K2'));
  ({ wb } = await go('give me the average of B into K1')); eq(Math.round(val(wb, 'K1')), 33);
  ({ wb } = await go('if Durum equals "Bitti" copy them to K and make them green then add Ad')); eq([val(wb, 'K2'), val(wb, 'L2'), val(wb, 'L3')], ['Bitti', 'Veli', 'Fatma']);
  ({ wb } = await go('list B if < 30 to K and add them to M')); eq([val(wb, 'M2'), val(wb, 'M3'), val(wb, 'M4')], [10, 0, 7], 'add them: değerler eklenir');
  ({ wb } = await go('list B if < 30 to K then move them to M1 color green')); eq([val(wb, 'M1'), val(wb, 'M3'), val(wb, 'K2')], [10, 7, null]); ok(bg(wb, 'M1'));
  // tablonun sütununa taşıma: aynı satır (üzerine yazma onayı ister)
  wb = base(); r = await run(wb, 'if B < 10 move them to D'); ok(r.ok, r.error); eq([val(wb, 'D5'), val(wb, 'D7'), val(wb, 'D2'), val(wb, 'B5')], [0, 7, null, null]);
  // düz metin komut sayılmaz; asıl yazımı çalışan komuta dokunulmaz
  for (const t of ['Total over budget', 'make sure to call Ali', 'Send report to Ali', 'Ali', 'over 5']) ok(!XCMD.isCommand(t, base()), 'komut değil: ' + t);
  r = await mustOk(base(), 'list Ad if Adet > 5 to K'); ok(!r.understood);
});

test('choose A and B get them to I and J: them = aranan sütunlar; çok hedef (and / virgül, bitişik / aralıklı) her parçayla birleşir', async () => {
  // kullanıcı 30.11: «choose A get them to I» tablonun tamamını alıyordu; «choose A and B get them to I and J»
  const T = { chooseTerm: 'Ali' }; let wb, r;
  const row = (wb, r1, cols) => cols.map(c => val(wb, c + r1));
  wb = base(); await mustOk(wb, 'choose A get them to I', T); eq(row(wb, 1, ['I', 'J']), ['Ad', null]); eq(row(wb, 2, ['I', 'J']), ['Ali', null]);
  wb = base(); await mustOk(wb, 'choose all get them to I', T); eq(row(wb, 2, ['I', 'J', 'K']), ['Ali', 10, 5]);
  for (const c of ['choose A and B get them to I and J', 'choose A, B get them to I, J', 'choose A and B then copy them to i and j', 'choose A and B to I and J', 'choose A and B if B > 5 get them to I and J']) {
    wb = base(); await mustOk(wb, c, T); eq(row(wb, 1, ['I', 'J', 'K']), ['Ad', 'Adet', null], c); eq(row(wb, 2, ['I', 'J', 'K']), ['Ali', 10, null], c);
  }
  // istenildiği kadar, aralıklı; koşul + renk + name
  wb = base(); await mustOk(wb, 'choose A, B, C, E get them to I, J, K, L', T); eq(row(wb, 2, ['I', 'J', 'K', 'L', 'M']), ['Ali', 10, 5, 'Aktif', null]);
  wb = base(); await mustOk(wb, 'choose A and B and C get them to I and K and M if B > 5 color green name X, Y, Z', T);
  eq(row(wb, 1, ['I', 'J', 'K', 'L', 'M']), ['X', null, 'Y', null, 'Z']); eq(row(wb, 2, ['I', 'K', 'M']), ['Ali', 10, 5]); eq(bg(wb, 'K2'), '#c6efce');
  // tek adımda aralıklı hedef: arama bir kez sorulur
  wb = base(); let asked = 0; await mustOk(wb, 'choose A and B to I and L', { choose: async () => { asked++; return 'Ali'; } }); eq(asked, 1); eq(row(wb, 2, ['I', 'J', 'L']), ['Ali', null, 10]);
  // choose'suz: list / get, süzgeç + sıralama + sonraki them
  wb = base(); await mustOk(wb, 'get A, B, C to I, K and M if C > 5 sort B'); eq(row(wb, 2, ['I', 'K', 'M']), ['Ece', 7, 8]); eq(row(wb, 3, ['I', 'K', 'M']), ['Veli', 30, 40]);
  wb = base(); await mustOk(wb, 'get A to I and K'); eq(row(wb, 3, ['I', 'J', 'K']), ['Veli', null, 'Veli']);
  wb = base(); await mustOk(wb, 'get A, B to H2 and K2'); eq(row(wb, 2, ['H', 'K']), ['Ali', 10]);
  wb = base(); await mustOk(wb, 'get A, B to I and L then color them green'); ok(bg(wb, 'I2') && bg(wb, 'L7') && !bg(wb, 'J2'));
  wb = base(); await mustOk(wb, 'get A, B to Sayfa2 to F and H'); eq([val(wb, 'F2', 'Sayfa2'), val(wb, 'G2', 'Sayfa2'), val(wb, 'H2', 'Sayfa2')], ['Ali', null, 10]);
  // eski davranışlar: and + komut hedef sayılmaz; sayı uyuşmazlığı açık hata
  wb = base(); await mustOk(wb, 'list A to I and color green'); ok(bg(wb, 'I2')); eq(val(wb, 'J2'), null);
  r = await run(base(), 'get A, B, C to I and J'); ok(!r.ok); has(r.error, '3 kaynak sütun, 2 hedef');
  r = await run(base(), 'get A, B to I and K1'); ok(!r.ok); has(r.error, 'Hedefler karışık');
});

// Satış tablosu (kullanıcının deneyi 30.11): fonksiyon sonucu tablonun dışındaki sütuna (I), koşullu renk yazılan sonuca göre
const SATIS_KOD = ['def Kdvli(Tutar): return Tutar * 1.2', 'def Yarim(Tutar): return Tutar / 2', 'def Ortalama(Tutar): return avg(Tutar)', 'def Fark(Tutar): return Tutar - avg(Tutar)',
  'def Oran(Tutar): return round(sum(Tutar) / count(Tutar), 2)', 'def Toplam(Tutar): return sum(Tutar)', 'def AdOrt(Müşteri): return avg(Müşteri)', 'def Iki(Adet, Fiyat): return max(Adet, Fiyat)'].join('\n');
const satis = () => mk({ Sayfa1: [['Tarih', 'Müşteri', 'Ürün', 'Adet', 'Fiyat', 'Tutar'], ['a', 'Ali', 'Kalem', 2, 10, 20], ['b', 'Veli', 'Silgi', 3, 20, 60], ['c', 'Can', 'Defter', 4, 30, 120]], Rapor: [] }, SATIS_KOD);
const RD = '#ffc7ce', GR = '#c6efce', YL = '#fff2a8';
const bgs = (wb, cells) => cells.map(a => bg(wb, a));

test('fonksiyon sonucunu koşulla boyama: value / öznesiz / başlık adı = yazılan sonuç; them + else zinciri; önceki adımın başlığı', async () => {
  // aynı adımda: value · öznesiz · name başlığı · fonksiyon adı → yalnız 144
  for (const c of ['Kdvli() to I name KDVli color red when value > 100', 'Kdvli() to I color red when > 100', 'Kdvli() to I name KDVli color red when KDVli > 100', 'Kdvli() to I color red when Kdvli > 100',
    'Kdvli() to I color red when I > 100']) {
    const wb = satis(); await mustOk(wb, c); eq([val(wb, 'I4'), ...bgs(wb, ['I2', 'I3', 'I4'])], [144, null, null, RD], c);
  }
  // kaynak tablo sütunu yazılırsa kaynak satırla (eski doğru davranış)
  let wb = satis(); await mustOk(wb, 'Kdvli() to I name KDVli color red when Tutar > 50'); eq(bgs(wb, ['I2', 'I3', 'I4']), [null, RD, RD]);
  wb = satis(); await mustOk(wb, 'list F to I color red when value > 50'); eq(bgs(wb, ['I2', 'I3', 'I4']), [null, RD, RD]);
  // ifade kaynağı: value = yazılan sonuç (Adet değil)
  wb = satis(); await mustOk(wb, 'list Adet * Fiyat to I color red when value > 100'); eq(bgs(wb, ['I2', 'I3', 'I4']), [null, null, RD]);
  // süzgeç + sıkışık satır, hücre hedefi, append, sayfa hedefi, çok fonksiyon
  wb = satis(); await mustOk(wb, 'Kdvli() if Tutar > 50 to I color red when > 100'); eq([val(wb, 'I2'), val(wb, 'I3'), ...bgs(wb, ['I2', 'I3'])], [72, 144, null, RD]);
  wb = satis(); await mustOk(wb, 'Kdvli() to K5 name KDV color red when KDV > 100'); eq([val(wb, 'K5'), val(wb, 'K8'), ...bgs(wb, ['K6', 'K7', 'K8'])], ['KDV', 144, null, null, RD]);
  wb = satis(); await mustOk(wb, 'Kdvli() to I'); await mustOk(wb, 'Kdvli() append to I color red when > 100', { overwrite: true }); eq([val(wb, 'I7'), bg(wb, 'I4'), bg(wb, 'I7'), bg(wb, 'I5')], [144, null, RD, null]);
  wb = satis(); await mustOk(wb, 'Kdvli() to Rapor color red when Kdvli > 100'); eq([bg(wb, 'G2', 'Rapor'), bg(wb, 'G4', 'Rapor')], [null, RD]);
  wb = satis(); await mustOk(wb, 'Kdvli() Yarim() to I name A, B color red when B > 50'); eq(bgs(wb, ['I3', 'I4', 'J4']), [null, RD, RD]);
  // sonraki adım: them = yazılan hücreler, öznesiz / value = hücrenin kendi değeri
  for (const c of ['Kdvli() to I then color them red if > 100', 'Kdvli() to I then color them red if value > 100', 'Kdvli() to I then color I red if I > 100']) { wb = satis(); await mustOk(wb, c); eq(bgs(wb, ['I2', 'I3', 'I4']), [null, null, RD], c); }
  wb = satis(); await mustOk(wb, 'Kdvli() to K5 then color them red if > 100'); eq(bgs(wb, ['K5', 'K6', 'K7']), [null, null, RD], 'tablo dışındaki satırlar da');
  // else / else if zinciri: her dal öncekilere uymayan hücrelerde
  wb = satis(); let r = await mustOk(wb, 'list F to I then color them red if > 50 else green'); eq(bgs(wb, ['I2', 'I3', 'I4', 'D2', 'F3']), [GR, RD, RD, null, null]); eq(r.understood, undefined, 'else zinciri motorun kendi yazımı (çeviri gerekmez)');
  for (const c of ['Kdvli() to I then color them red if > 100 else green', 'Kdvli() to I then color them red if > 100 else color green', 'Kdvli() to I color red if > 100 else green', 'Kdvli() to I name KDV color red if KDV > 100 else green']) {
    wb = satis(); await mustOk(wb, c); eq(bgs(wb, ['I2', 'I3', 'I4']), [GR, GR, RD], c);
  }
  for (const c of ['Kdvli() to I then color them red if > 100 else if > 50 yellow else green', 'Kdvli() to I then color them red if > 100 else if > 50 color yellow else color green']) {
    wb = satis(); await mustOk(wb, c); eq(bgs(wb, ['I2', 'I3', 'I4']), [GR, YL, RD], c);
  }
  wb = satis(); await mustOk(wb, 'Kdvli() if Tutar > 50 to I then color them red if > 100 else green'); eq([val(wb, 'I2'), ...bgs(wb, ['I2', 'I3', 'I4'])], [72, GR, RD, null], 'süzgeçli adım + else');
  wb = satis(); await mustOk(wb, 'Kdvli() append to I then color them red if > 100 else green'); eq(bgs(wb, ['I2', 'I4']), [GR, RD]);
  // doğrudan renk zinciri (boyama adımında): color I2:I4 red when … color green when …
  wb = satis(); await mustOk(wb, 'Kdvli() to I'); await mustOk(wb, 'color I2:I4 red when > 50 color green when not (> 50)'); eq(bgs(wb, ['I2', 'I3', 'I4']), [GR, RD, RD]);
  // önceki adımın (tablonun bitişiğinde olmayan) başlığı: aynı satırda then ile ve sonraki komutta
  wb = satis(); await mustOk(wb, 'Kdvli() to I name KDVli then color KDVli red if KDVli > 100'); eq(bgs(wb, ['I3', 'I4']), [null, RD]);
  wb = satis(); await mustOk(wb, 'Kdvli() to I name KDVli'); await mustOk(wb, 'color KDVli red if > 100'); eq(bgs(wb, ['I3', 'I4']), [null, RD]);
  await mustOk(wb, 'list KDVli if KDVli > 100 to K'); eq([val(wb, 'K1'), val(wb, 'K2'), val(wb, 'K3')], ['KDVli', 144, null]);
  // özet + koşullu renk (when = yazılan özete göre; if = süzgeç, eskisi gibi)
  wb = satis(); await mustOk(wb, 'avg F to I name X color green when > 50'); eq([bg(wb, 'I2'), fml(wb, 'I2')], [GR, 'AVERAGE(F2:F4)']);
  wb = satis(); await mustOk(wb, 'avg F to I name X color green when > 100'); eq(bg(wb, 'I2'), null);
  wb = satis(); await mustOk(wb, 'get F avg them to I name X color green if > 50'); eq([val(wb, 'I2'), bg(wb, 'I2')], [90, GR]);
  // bozulmayanlar: çok renk yalnız koşulla zincir olur
  r = await run(satis(), 'Fiyat color yellow Adet color red'); ok(!r.ok); has(r.error, 'Birden çok `color`');
});

test('def içinde sütun özeti: avg(Tutar) = bütün sütun (tek değer, AVERAGE formülü); karışık satır başına; çok değişken satır bazlı', async () => {
  let wb = satis(), r = await mustOk(wb, 'Ortalama() to I name Tutar Ortalama color green');
  eq([val(wb, 'I1'), fml(wb, 'I2'), bg(wb, 'I2'), val(wb, 'I3')], ['Tutar Ortalama', 'AVERAGE(F2:F4)', GR, null]); ok(Math.abs(val(wb, 'I2') - 200 / 3) < 1e-9);
  wb = satis(); await mustOk(wb, 'Ortalama() if Müşteri == "Ali" to K1 name Ali Ortalama color yellow'); eq([val(wb, 'K1'), val(wb, 'K2'), fml(wb, 'K2'), bg(wb, 'K2')], ['Ali Ortalama', 20, 'AVERAGEIFS(F2:F4,B2:B4,"=Ali")', YL]);
  wb = satis(); r = await mustOk(wb, 'Ortalama() to I1 then color them red if > 50 else green'); eq([val(wb, 'I1'), bg(wb, 'I2'), val(wb, 'I3')], ['Ortalama', RD, null]);
  wb = satis(); await mustOk(wb, 'Ortalama()'); eq([val(wb, 'F5'), fml(wb, 'F5'), val(wb, 'E5')], [200 / 3, 'AVERAGE(F2:F4)', 'Ortalama'], 'hedefsiz: özet satırı');
  wb = satis(); await mustOk(wb, 'Ortalama() to Rapor'); eq([val(wb, 'A1', 'Rapor'), fml(wb, 'A2', 'Rapor')], ['Ortalama', 'AVERAGE(Sayfa1!F2:F4)']);
  wb = satis(); await mustOk(wb, 'Toplam() to K5 name T'); eq([val(wb, 'K5'), val(wb, 'K6'), fml(wb, 'K6')], ['T', 200, 'SUM(F2:F4)']);
  // karmaşık özet: tek değer, mutlak aralıklı formül; süzgeçle yalnız süzülen satırlar
  wb = satis(); await mustOk(wb, 'Oran() to K5'); eq([val(wb, 'K5'), val(wb, 'K6'), fml(wb, 'K6'), val(wb, 'K7')], ['Oran', 66.67, 'ROUND(SUM($F$2:$F$4)/COUNTA($F$2:$F$4),2)', null]);
  wb = satis(); await mustOk(wb, 'Oran() if Tutar > 50 to I'); eq([val(wb, 'I2'), val(wb, 'I3')], [90, null]);
  // karışık: satır başına, özet kısmı mutlak aralık
  wb = satis(); await mustOk(wb, 'Fark() to I color red when value < 0'); eq([fml(wb, 'I2'), bg(wb, 'I2'), bg(wb, 'I4')], ['F2-AVERAGE($F$2:$F$4)', RD, null]); ok(Math.abs(val(wb, 'I4') - (120 - 200 / 3)) < 1e-9);
  wb = satis(); await mustOk(wb, 'Fark() if Tutar > 30 to I'); eq([val(wb, 'I2'), val(wb, 'I3')], [-30, 30], 'özet süzülen satırlarla');
  // iki fonksiyon: ikisi de özetse tek satır; çok değişkenli max satır bazlı kalır
  wb = satis(); await mustOk(wb, 'Oran() Toplam() to K'); eq([val(wb, 'K2'), val(wb, 'L2'), val(wb, 'K3')], [66.67, 200, null]);
  wb = satis(); await mustOk(wb, 'Iki() to I'); eq([val(wb, 'I2'), val(wb, 'I4')], [10, 30]);
  // sayı olmayan sütun: Excel'deki gibi #DIV/0! (çökme yok); özet üstüne özet / hedefsiz karmaşık özet: açık ileti
  wb = satis(); r = await mustOk(wb, 'AdOrt() to I'); ok(XF.isErr(val(wb, 'I2')));
  r = await run(satis(), 'Ortalama() avg'); ok(!r.ok); has(r.error, 'üstüne `avg` gerekmez');
  wb = satis(); await mustOk(wb, 'Oran()'); eq([val(wb, 'G1'), val(wb, 'G2'), fml(wb, 'G2'), val(wb, 'G3')], ['Oran', 66.67, 'ROUND(SUM($F$2:$F$4)/COUNTA($F$2:$F$4),2)', null], 'hedefsiz karmaşık özet: kendi sütununun ilk satırına tek değer');
  // seçimden öneri (options) satır bazlı kalır: product([Adet])
  wb = satis(); wb.code = 'def P(Adet): return product([Adet])'; await mustOk(wb, 'P() to I'); eq([val(wb, 'I2'), val(wb, 'I4')], [2, 4]);
});

// =================== rastgele (random · shuffle · rastgele sayı) + metin biçimi + yeni işlevler (v57, kullanıcı 30.11) ===================
// tohumlu üreteç: sonuçlar her koşuda aynı (XCMD.setRandom); testler yine de özellik denetler (permütasyon, aralık, adet)
function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ADLAR = ['Ali', 'Veli', 'Ayşe', 'Fatma', 'Can', 'Ece'];
const OW = { overwrite: true, confirm: async () => true };
test('random: rastgele satır (list gibi) · sayı başta / sonda / list içinde · koşuldan sonra seçer · 0 / eksi hata · fazla sayı = hepsi', async () => {
  XCMD.setRandom(seeded(7));
  try {
    let wb = base(), r = await mustOk(wb, 'random B, A');
    eq(r.list.headers, ['Adet', 'Ad']); eq(r.list.rows.map(x => x[1]).slice().sort(), ADLAR.slice().sort(), 'hepsi, permütasyon');
    ok(r.list.rows.map(x => x[1]).join() !== ADLAR.join(), 'sıra değişti');
    ok(r.list.rows.every(x => { const i = ADLAR.indexOf(x[1]); return String([10, 30, 50, 0, 100, 7][i]) === x[0]; }), 'satırlar birlikte kalır');
    for (const f of ['random 3 B, A', 'random B, A 3', 'list B, A random 3', 'rastgele 3 B, A', 'list B, A sort random 3']) {
      r = await mustOk(base(), f); eq(r.list.rows.length, 3, f); eq(new Set(r.list.rows.map(x => x[1])).size, 3, f + ': yinelenmez');
    }
    wb = base(); await mustOk(wb, 'random 2 A to K'); ok(ADLAR.includes(val(wb, 'K2')) && ADLAR.includes(val(wb, 'K3')) && val(wb, 'K2') !== val(wb, 'K3') && val(wb, 'K4') == null, 'to K: 2 satır');
    wb = base(); await mustOk(wb, 'list A if Adet > 20 random 2 to K'); ok(['Veli', 'Ayşe', 'Can'].includes(val(wb, 'K2')) && ['Veli', 'Ayşe', 'Can'].includes(val(wb, 'K3')) && val(wb, 'K4') == null, 'önce süz sonra seç');
    wb = base(); r = await mustOk(wb, 'random 10 A to K'); has(r.messages.join(' '), '6 satır var'); eq(colVals(wb, 'K', 2, 7).slice().sort(), ADLAR.slice().sort());
    wb = base(); await mustOk(wb, 'random 1 A to K1'); ok(ADLAR.includes(val(wb, 'K1')) && val(wb, 'K2') == null, 'kura: tek hücre');
    wb = base(); await mustOk(wb, 'list A, B random 3 sort B desc to K'); const ks = colVals(wb, 'L', 2, 4); eq(ks, ks.slice().sort((x, y) => y - x), 'random + sort: seçilenler sıralı');
    for (const f of ['random 0 A', 'random -2 A to K', 'random 1.5 A']) { r = await run(base(), f); ok(!r.ok, f); has(r.error, '1 ya da büyük', f); }
    r = await run(base(), 'list A random 3 to Sayfa2!A1 live'); ok(!r.ok); has(r.error, 'canlı listede');
    r = await run(base(), 'list A random 3 same row to K'); ok(!r.ok); has(r.error, 'random');
    // boyama: rastgele 2 satır
    wb = base(); await mustOk(wb, 'color green random 2'); eq([2, 3, 4, 5, 6, 7].filter(n => bg(wb, 'A' + n)).length, 2);
    // a column named Random still reachable with backticks; random() call still a function
    wb = base(); await mustOk(wb, 'list random() to K'); ok(typeof val(wb, 'K2') === 'number' && val(wb, 'K2') >= 0 && val(wb, 'K2') < 1);
  } finally { XCMD.setRandom(null); }
});
test('random birleşim matrisi: her parça (to · to Sayfa2 to D · to I and K · if · name · color · then) sırayla uygulanır', async () => {
  XCMD.setRandom(seeded(11));
  try {
    const bases = ['random 2 A, B', 'list A, B random 2', 'random A, B 2', 'rastgele 2 A, B'];
    const tails = [
      [' to K', w => ADLAR.includes(val(w, 'K2')) && ADLAR.includes(val(w, 'K3')) && val(w, 'K4') == null && typeof val(w, 'L2') === 'number'],
      [' to K name X, Y', w => val(w, 'K1') === 'X' && val(w, 'L1') === 'Y'],
      [' to K color green', w => bg(w, 'K2') === '#c6efce' && bg(w, 'K3') === '#c6efce' && !bg(w, 'K4')],
      [' to Sayfa2 to F', w => ADLAR.includes(val(w, 'F2', 'Sayfa2')) && ADLAR.includes(val(w, 'F3', 'Sayfa2'))],
      [' to I and K', w => ADLAR.includes(val(w, 'I2')) && typeof val(w, 'K2') === 'number' && val(w, 'J2') == null],
      [' if Adet > 20 to K', w => ['Veli', 'Ayşe', 'Can'].includes(val(w, 'K2')) && ['Veli', 'Ayşe', 'Can'].includes(val(w, 'K3'))],
      [' to K then color them yellow', w => bg(w, 'K2') === '#fff2a8' && bg(w, 'L3') === '#fff2a8'],
      [' to K5', w => ADLAR.includes(val(w, 'K5')) && ADLAR.includes(val(w, 'K6')) && val(w, 'K7') == null]
    ];
    for (const b of bases) for (const [t, chk] of tails) { const wb = base(); await mustOk(wb, b + t, OW); ok(chk(wb), b + t); }
  } finally { XCMD.setRandom(null); }
});
test('shuffle / karıştır / sort random: tablo yerinde karışır (satırlar bütün, formül izler, geri al); if / rows yalnız o satırlar', async () => {
  XCMD.setRandom(seeded(3));
  try {
    const rowsOf = wb => [2, 3, 4, 5, 6, 7].map(n => [val(wb, 'A' + n), val(wb, 'B' + n), val(wb, 'C' + n)]);
    for (const f of ['shuffle', 'karıştır', 'sort random']) {
      const wb = base(); wb.sheets[0].cells.set(XM.key(1, 7), { v: null, f: 'B2*2', s: null }); wb.recalc();
      const before = rowsOf(wb), r = await mustOk(wb, f); has(r.messages.join(' '), 'karıştırıldı', f);
      const after = rowsOf(wb); ok(J(after) !== J(before), f + ': sıra değişti'); eq(after.map(J).sort(), before.map(J).sort(), f + ': satırlar bütün');
      const aliRow = after.findIndex(x => x[0] === 'Ali') + 2; eq(fml(wb, 'H' + aliRow), 'B' + aliRow + '*2', f + ': formül satırıyla gider');
      wb.undo(); eq(rowsOf(wb), before, f + ': geri al');
    }
    let wb = base(); await mustOk(wb, 'shuffle if Durum == "Aktif"');
    eq([3, 5, 7].map(n => val(wb, 'A' + n)), ['Veli', 'Fatma', 'Ece'], 'uymayanlar yerinde'); eq([2, 4, 6].map(n => val(wb, 'A' + n)).sort(), ['Ali', 'Ayşe', 'Can'].sort());
    wb = base(); await mustOk(wb, 'shuffle rows 2:4'); eq([5, 6, 7].map(n => val(wb, 'A' + n)), ['Fatma', 'Can', 'Ece']);
    wb = base(); await mustOk(wb, 'shuffle A, B to K'); eq(colVals(wb, 'A', 2, 7), ADLAR, 'kaynak / hedef yazılınca tablo değişmez'); eq(colVals(wb, 'K', 2, 7).slice().sort(), ADLAR.slice().sort());
    let r = await run(base(), 'shuffle color green'); ok(!r.ok); has(r.error, 'yerinde karıştırır');
    ok(XCMD.isCommand('shuffle', base()) && XCMD.isCommand('sort random', base()) && XCMD.isCommand('karıştır', base()) && XCMD.isCommand('random 2 A, B', base()));
  } finally { XCMD.setRandom(null); }
});
test('rastgele sayı: random 1 100 · 1 to 100 · between · ondalık · 0–1 · tek hücre · aralık · çok hedef · name / color / if · link formülü', async () => {
  XCMD.setRandom(seeded(5));
  try {
    const ints = (a, lo, hi) => a.every(v => Number.isInteger(v) && v >= lo && v <= hi);
    for (const f of ['random 1 100 to K', 'random 1 to 100 to K', 'random between 1 and 100 to K', 'rastgele 1 100 to K', 'random 100 1 to K', 'random 1-100 to K']) {
      const wb = base(); await mustOk(wb, f); ok(ints(colVals(wb, 'K', 2, 7), 1, 100), f); ok(fml(wb, 'K2') == null, f + ': değer (formül değil)');
    }
    let wb = base(); await mustOk(wb, 'random 0.5 2.5 to K'); ok(colVals(wb, 'K', 2, 7).every(v => v >= 0.5 && v <= 2.5 && Math.round(v * 10) === v * 10), 'tek ondalık');
    wb = base(); await mustOk(wb, 'random to K'); ok(colVals(wb, 'K', 2, 7).every(v => v >= 0 && v < 1));
    wb = base(); await mustOk(wb, 'random 1 6 to K5'); ok(ints([val(wb, 'K5')], 1, 6) && val(wb, 'K6') == null && val(wb, 'K4') == null, 'tek hücre');
    wb = base(); await mustOk(wb, 'random 1 6 to K5:K8'); ok(ints(colVals(wb, 'K', 5, 8), 1, 6) && val(wb, 'K9') == null, 'aralık');
    wb = base(); await mustOk(wb, 'random 1 6 to K2:L3'); ok(ints([val(wb, 'K2'), val(wb, 'L2'), val(wb, 'K3'), val(wb, 'L3')], 1, 6) && val(wb, 'K4') == null, 'iki sütunlu aralık');
    wb = base(); await mustOk(wb, 'random 1 100 to I and K'); ok(ints(colVals(wb, 'I', 2, 7), 1, 100) && ints(colVals(wb, 'K', 2, 7), 1, 100) && val(wb, 'J2') == null);
    wb = base(); await mustOk(wb, 'random 1 100 to K name Puan color green'); eq([val(wb, 'K1'), bg(wb, 'K2')], ['Puan', '#c6efce']);
    wb = base(); await mustOk(wb, 'random 1 100 to K if Durum == "Aktif"'); ok(ints(colVals(wb, 'K', 2, 4), 1, 100) && val(wb, 'K5') == null, 'yalnız uyan satır sayısı');
    wb = base(); await mustOk(wb, 'random 1 6 to Sayfa2 to F', OW); ok(ints(colVals(wb, 'F', 2, 7, 'Sayfa2'), 1, 6));
    wb = base(); await mustOk(wb, 'random 1 100 to K then color them red if > 50'); ok([2, 3, 4, 5, 6, 7].every(n => (val(wb, 'K' + n) > 50) === (bg(wb, 'K' + n) === '#ffc7ce')), 'then + öznesiz koşul');
    wb = base(); await mustOk(wb, 'random 1 100 to K link'); eq(fml(wb, 'K2'), 'RANDBETWEEN(1,100)'); ok(ints(colVals(wb, 'K', 2, 7), 1, 100));
    wb = base(); await mustOk(wb, 'random 0.5 2.5 to K link'); eq(fml(wb, 'K2'), 'ROUND(0.5+RAND()*(2.5-0.5),1)');
    // boş sayfa: hücre hedefinde çalışır, sütun hedefinde açık ileti
    wb = base(); wb.active = 2; await mustOk(wb, 'random 1 6 to A1:A3', { si: 2 }); ok(ints(colVals(wb, 'A', 1, 3, 'Arsiv'), 1, 6));
    ok(XCMD.isCommand('random 1 100 to K', base()) && XCMD.isCommand('list randint(1, 6) to K', base()));
  } finally { XCMD.setRandom(null); }
});
test('rastgele işlevler (def + ifade): random randint uniform randrange choice rand randbetween random.randint; formül yalnız link ile', async () => {
  XCMD.setRandom(seeded(9));
  try {
    let wb = base(); await mustOk(wb, 'list randint(1, 6), uniform(2, 3), randrange(0, 100, 10), choice("x", "y"), random(), rand(), randbetween(5, 5) to K');
    for (let n = 2; n <= 7; n++) {
      const [a, b, c, d, e, f, g] = ['K', 'L', 'M', 'N', 'O', 'P', 'Q'].map(L => val(wb, L + n));
      ok(Number.isInteger(a) && a >= 1 && a <= 6 && b >= 2 && b <= 3 && c % 10 === 0 && c >= 0 && c <= 90 && ['x', 'y'].includes(d) && e >= 0 && e < 1 && f >= 0 && f < 1 && g === 5, 'satır ' + n);
    }
    ok(fml(wb, 'K2') == null, 'değer yazılır');
    wb = base(); wb.code = 'import random\ndef Zar(): return random.randint(1, 6)\ndef Kura(Ad): return choice(Ad, "-")'; await mustOk(wb, 'Zar()'); await mustOk(wb, 'Kura()');
    ok(colVals(wb, 'G', 2, 7).every(v => v >= 1 && v <= 6) && fml(wb, 'G2') == null, 'def: değer (formül her hesapta değişirdi)');
    ok([2, 3, 4, 5, 6, 7].every(n => val(wb, 'H' + n) === '-' || val(wb, 'H' + n) === val(wb, 'A' + n)));
    wb = base(); await mustOk(wb, 'list random.randint(1, 6) to K'); ok(colVals(wb, 'K', 2, 7).every(v => v >= 1 && v <= 6));
    wb = base(); await mustOk(wb, 'list choice("a", "b", "c") to K link'); eq(fml(wb, 'K2'), 'CHOOSE(RANDBETWEEN(1,3),"a","b","c")');
    let r = await run(base(), 'list randint(5, 1) to K'); ok(r.ok); eq(val((await (async () => { const w = base(); await run(w, 'list randint(5, 1) to K'); return w; })()), 'K2'), '#NUM!');
    r = await run(base(), 'list randrange(5, 5) to K'); ok(r.ok);
    // tohum: aynı tohum aynı sonuç
    const one = async () => { XCMD.setRandom(seeded(42)); const w = base(); await mustOk(w, 'random 1 1000 to K'); return colVals(w, 'K', 2, 7); };
    eq(await one(), await one());
  } finally { XCMD.setRandom(null); }
});
test('harf biçimi: title / capitalize / proper / make upper / first letter upper / capital / sentence / upper / lower / trim; to · if · then · çok sütun; Türkçe i/İ', async () => {
  const fx = () => mk({ Sayfa1: [['Ad', 'Şehir', 'Not'], ['ahmet yılmaz', 'izmir', '  boş  '], ['İSMAİL ÖZTÜRK', 'İSTANBUL', 'x'], ['ılgaz ışık', 'ığdır', 'y']] });
  const T3 = ['Ahmet Yılmaz', 'İsmail Öztürk', 'Ilgaz Işık'];
  for (const f of ['title Ad', 'capitalize Ad', 'proper Ad', 'make title Ad', 'make first letter upper Ad', 'first letter upper Ad', 'capital Ad', 'capitals Ad', 'make Ad capital', 'uppercase first letter Ad', 'capitalize first letter Ad', 'make the first letters of Ad uppercase', 'title case Ad']) {
    const wb = fx(); await mustOk(wb, f, OW); eq(colVals(wb, 'A', 2, 4), T3, f);
  }
  // sıra serbest: Sütun title (not: «Ad» başlığı `name` sözcüğünün Türkçesi olduğundan «Ad title» başlık yazımı sayılır; öteki sütunlarla)
  for (const f of ['Şehir title', 'Şehir title case', 'Şehir baş harf büyük', 'make Şehir capital']) { const w = fx(); await mustOk(w, f, OW); eq(colVals(w, 'B', 2, 4), ['İzmir', 'İstanbul', 'Iğdır'], f); }
  let wb = fx(); await mustOk(wb, 'upper Ad', OW); eq(colVals(wb, 'A', 2, 4), ['AHMET YILMAZ', 'İSMAİL ÖZTÜRK', 'ILGAZ IŞIK']);
  wb = fx(); await mustOk(wb, 'make Ad all caps', OW); eq(val(wb, 'A2'), 'AHMET YILMAZ');
  for (const f of ['make upper Ad', 'make Ad upper', 'uppercase Ad']) { const w = fx(); await mustOk(w, f, OW); eq(colVals(w, 'A', 2, 4), ['AHMET YILMAZ', 'İSMAİL ÖZTÜRK', 'ILGAZ IŞIK'], f); }
  { const w = fx(); await mustOk(w, 'make Şehir upper', OW); eq(colVals(w, 'B', 2, 4), ['İZMİR', 'İSTANBUL', 'IĞDIR']); }
  wb = fx(); await mustOk(wb, 'lower Ad', OW); eq(colVals(wb, 'A', 2, 4), ['ahmet yılmaz', 'ismail öztürk', 'ılgaz ışık']);
  wb = fx(); await mustOk(wb, 'trim Not', OW); eq(val(wb, 'C2'), 'boş');
  wb = fx(); await mustOk(wb, 'sentence Ad', OW); eq(colVals(wb, 'A', 2, 4), ['Ahmet yılmaz', 'İsmail öztürk', 'Ilgaz ışık'], 'yalnız ilk harf');
  wb = fx(); await mustOk(wb, 'title Ad to K'); eq(colVals(wb, 'K', 2, 4), T3); eq(val(wb, 'A2'), 'ahmet yılmaz', 'kaynak değişmez');
  wb = fx(); await mustOk(wb, 'make upper Ad to K name İsim'); eq([val(wb, 'K1'), val(wb, 'K2')], ['İsim', 'AHMET YILMAZ']);
  wb = fx(); await mustOk(wb, 'make title Ad to K name İsim'); eq([val(wb, 'K1'), val(wb, 'K2')], ['İsim', 'Ahmet Yılmaz']);
  wb = fx(); await mustOk(wb, 'title Ad, Şehir', OW); eq([val(wb, 'A2'), val(wb, 'B2'), val(wb, 'B4')], ['Ahmet Yılmaz', 'İzmir', 'Iğdır']);
  wb = fx(); await mustOk(wb, 'title Ad, Şehir to K'); eq([val(wb, 'K2'), val(wb, 'L2')], ['Ahmet Yılmaz', 'İzmir']);
  wb = fx(); await mustOk(wb, 'upper Ad if Şehir == "izmir"', OW); eq(colVals(wb, 'A', 2, 4), ['AHMET YILMAZ', 'İSMAİL ÖZTÜRK', 'ılgaz ışık'], 'yalnız uyan satır, yerinde');
  wb = fx(); await mustOk(wb, 'title Ad then color it green', OW); eq([val(wb, 'A4'), bg(wb, 'A4')], ['Ilgaz Işık', '#c6efce']);
  wb = fx(); await mustOk(wb, 'list title(Ad), capitalize(Ad), swapcase(Şehir), Ad.capitalize() to K'); eq([val(wb, 'K2'), val(wb, 'L3'), val(wb, 'M2'), val(wb, 'N4')], ['Ahmet Yılmaz', 'İsmail öztürk', 'İZMİR', 'Ilgaz ışık']);
  // yerinde yazma önce sorar (overwrite olmadan)
  const r = await run(fx(), 'title Ad'); ok(r.needConfirm || r.ok);
  ok(XCMD.isCommand('title Ad', fx()) && XCMD.isCommand('make upper Ad', fx()) && !XCMD.isCommand('upper deck', fx()));
});
test('yeni işlevler: metin (left right mid replace contains startswith endswith zfill find count is…) · tarih (weekday weeknum days edate eomonth hour) · değer = Excel formülü', async () => {
  const fx = () => mk({ Sayfa1: [['Ad', 'Tarih', 'No'], ['Kalem', D('2026-11-20'), 7], ['Defter', D('2026-12-31'), 120], ['Silgi', D('2027-01-01'), 5]] });
  let wb = fx(); await mustOk(wb, 'list left(Ad, 2), right(Ad, 2), mid(Ad, 2, 3), replace(Ad, "e", "E"), contains(Ad, "KAL"), startswith(Ad, "de"), endswith(Ad, "gi"), zfill(No, 4) to K');
  eq(['K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R'].map(L => val(wb, L + 2)), ['Ka', 'em', 'ale', 'KalEm', true, false, false, '0007']);
  eq(['K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R'].map(L => val(wb, L + 4)), ['Si', 'gi', 'ilg', 'Silgi', false, false, true, '0005']);
  wb = fx(); await mustOk(wb, 'list Ad.find("l"), Ad.count("e"), str(No).zfill(5), Ad.isalpha(), str(No).isdigit(), Ad.isupper(), Ad.swapcase(), isnumber(No), isblank(No) to K');
  eq(['K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S'].map(L => val(wb, L + 3)), [-1, 2, '00120', true, true, false, 'dEFTER', true, false]);
  wb = fx(); await mustOk(wb, 'list weekday(Tarih), isoweekday(Tarih), weeknum(Tarih), days("31.12.2026", Tarih), edate(Tarih, 1), eomonth(Tarih, 0), hour(Tarih) to K');
  eq(['K', 'L', 'M', 'N', 'P', 'Q'].map(L => val(wb, L + 2)), [4, 5, 47, 41, XF.parseDateLoose('2026-11-30').v, 0]);
  eq([val(wb, 'M3'), val(wb, 'M4')], [53, 53], 'ISO hafta: 31.12.2026 ve 01.01.2027 → 53');
  eq(wb.display(0, 1, 14), '20.12.2026', 'edate tarih biçimli'); eq(wb.display(0, 1, 10), '4', 'weekday düz sayı (Tarih biçimi alınmaz)');
  // def → gerçek Excel formülü (değer JS ile denetlenir)
  wb = fx(); wb.code = 'def Bas(Ad): return capitalize(Ad)\ndef Gun(Tarih): return weekday(Tarih)\ndef Kod(No): return zfill(No, 4)\ndef Var(Ad): return contains(Ad, "e")\ndef Kac(Ad): return Ad.count("e")';
  for (const [f, fx2] of [['Bas()', 'UPPER(LEFT(A2,1))&LOWER(MID(A2,2,LEN(A2)))'], ['Gun()', 'WEEKDAY(B2,2)-1'], ['Kod()', 'REPT("0",MAX(0,4-LEN(C2)))&C2'], ['Var()', 'ISNUMBER(SEARCH("e",A2))']]) { const r = await mustOk(wb, f); eq(r.steps[r.steps.length - 1].formula, fx2, f); }
  // tanınmayan Excel işlevi: Türkçe ileti işlev listesini verir
  const r = await run(fx(), 'list round(VLOOKUP(Ad)) to K'); ok(!r.ok); has(r.error, 'rastgele: random randint');
});
test('Bilgi kartları: her yazım (uses) örnek kitapta gerçekten çalışır; random / rastgele / baş harf / büyük harf aranınca bulunur; her işlevin örneği var', async () => {
  const cards = XCMD.CARDS.filter(c => c.uses);
  ok(cards.length >= 9, 'yazımlı kart sayısı');
  let n = 0;
  XCMD.setRandom(seeded(1));
  try {
    for (const c of cards) for (const [ex] of c.uses) {
      n++;
      const wb = XCMD.sample(); wb.sheets.push(new XM.Sheet('Rapor'));
      let cmd = ex;
      if (XCMD.isDef(ex)) { wb.code += '\n' + ex; cmd = /^def\s+([\p{L}_][\p{L}\p{N}_]*)\(/u.exec(ex)[1] + '()'; }
      const r = await run(wb, cmd, { overwrite: true, confirm: async () => true, pick: async () => [1, 2] });
      ok(r.ok, `kart yazımı çalışmalı [${c.id}]: ${ex} → ${r.error}`);
    }
  } finally { XCMD.setRandom(null); }
  ok(n >= 150, 'yazım sayısı ' + n);
  // her işlev adının (BUILTINS + METHODS) en az bir çalışan örneği var
  const all = cards.map(c => c.uses.map(u => u[0]).join(' ')).join(' ');
  for (const f of XCMD.BUILTINS.filter(f => !['ortalama', 'mean'].includes(f))) ok(new RegExp('(^|[^\\w.])' + f + '\\(').test(all), 'işlev örneği yok: ' + f + '()');
  for (const m of XCMD.METHODS) ok(all.includes('.' + m + '('), 'yöntem örneği yok: .' + m + '()');
  // sözlük araması (kartın başlık / eş / yazımlarında)
  const find = q => XCMD.CARDS.filter(c => (c.title + ' ' + (c.syn || '') + ' ' + c.desc + ' ' + (c.uses || []).map(u => u.join(' ')).join(' ')).toLocaleLowerCase('tr-TR').includes(q)).map(c => c.id);
  for (const q of ['random', 'rastgele', 'baş harf', 'büyük harf', 'shuffle', 'karıştır', 'randint', 'make upper']) ok(find(q).length, 'aranınca bulunmalı: ' + q);
  ok(XCMD.wordInfo('random') && XCMD.wordInfo('shuffle') && XCMD.wordInfo('rastgele'), 'wordInfo');
});

// ---------- çalıştır ----------
(async () => {
  let pass = 0, failN = 0; const t0 = Date.now();
  for (const t of tests) {
    try { await t.fn(); pass++; console.log('  ✓ ' + t.name); }
    catch (e) { failN++; console.log('  ✗ ' + t.name + '\n      ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n      ')); }
  }
  console.log(`\n${pass} geçti, ${failN} kaldı (toplam ${tests.length} test, ${Date.now() - t0} ms)`);
  process.exit(failN ? 1 : 0);
})();
