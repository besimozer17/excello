# Excello .xlsx evrensel uyumluluk testi — GERÇEK Excel (COM) ile.
# Kullanım: python tests/xlsx_excel.py        (çıktılar tests/cikti/ altında; sonunda geçen/kalan sayısı; hata varsa çıkış kodu 1)
#
# Akış: index.html (gerçek uygulama) Playwright ile açılır -> kitap kullanıcının yazacağı metinlerle kurulur -> XIO.save(wb,'xlsx')
#  -> zip içindeki <f> metinleri denetlenir (İngilizce ad, "," ayraç, "." ondalık, TRUE/FALSE, _xlfn.) -> Excel COM ile açılır
#  (onarım/açılış hatası yakalanır), CalculateFull, her formülün .Formula2 (İngilizce), .Formula2Local (Türkçe) ve değeri Excello ile
#  karşılaştırılır -> Excel'in kaydettiği dosya Excello'da açılır -> Excello->xlsx->Excello gidiş-dönüş -> katalog fonksiyonları
#  -> JSON / CSV içe-dışa aktarma -> komutla eklenen grafik / görsel / lookup / link kitabı (tests/xlsx_komut.py).
# Not: Bu bilgisayarda yalnız Türkçe Excel var; İngilizce Excel'de açma koşulamaz. İngilizce Excel kanıtı: dosyadaki formül metni
#  dilden bağımsız İngilizce biçimdir (OOXML) ve Excel'in .Formula2 (İngilizce) çıktısı aynı metni verir. LibreOffice kurulu değil.
import base64, html, json, os, re, shutil, subprocess, sys, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from xlsx_ortak import kapat, excel, com_value, com_retry, repair_logs, app_page, Sayac, CIKTI, KOK
from xlsx_fn_sozluk import probe, all_names
import xlsx_toplayici
import xlsx_komut

S = Sayac()
HARNESS = os.path.join(KOK, 'tests', 'xlsx_harness.js')

# ---------------------------------------------------------------- senaryo kitabı
# (adres, kullanıcının yazdığı metin, seçenekler) — seçenekler: file=beklenen dosya formülü, xl=Excel'de beklenen değer (Excello farklı
# hesaplıyorsa/hesaplamıyorsa), vol=oynak (değer karşılaştırılmaz), name_ok=#NAME? bekleniyor
S1 = [
    ('A1', '10'), ('A2', '20'), ('A3', '150'), ('A4', '40'), ('A5', '50'),
    ('B1', 'Elma'), ('B2', 'Armut'), ('B3', 'Kiraz'), ('B4', 'Elma'), ('B5', 'Muz'),
    ('C1', '1,5'), ('C2', '2'), ('C3', '0,5'), ('C4', '1'), ('C5', '3'),
    ('D1', '=TOPLA(A1:A5)', {'file': 'SUM(A1:A5)'}),
    ('D2', '=topla(A1;A2)', {'file': 'SUM(A1,A2)'}),
    ('D3', '=SUM(A1,A2)'),
    ('D4', '=EĞER(A3>100; "Yüksek"; "Normal")', {'file': 'IF(A3>100,"Yüksek","Normal")'}),
    ('D5', '=eğer(A1>100;"Yüksek";"Normal")'),
    ('D6', '=DÜŞEYARA(B1; Sayfa2!A:C; 3; YANLIŞ)', {'file': 'VLOOKUP(B1,Sayfa2!A:C,3,FALSE)'}),
    ('D7', '=VLOOKUP(B2, Sayfa2!A:C, 3, FALSE)'),
    ('D8', '=eğersay(B1:B5;"Elma")', {'file': 'COUNTIF(B1:B5,"Elma")'}),
    ('D9', '=ÇOKEĞERSAY(B1:B5;"Elma";A1:A5;">5")'),
    ('D10', '=indis(A1:A5;3)', {'file': 'INDEX(A1:A5,3)'}),
    ('D11', '=İNDİS(A1:A5;KAÇINCI(150;A1:A5;0))'),
    ('D12', '=MİN(A1:A5)+min(A1:A5)+mak(A1:A5)', {'file': 'MIN(A1:A5)+MIN(A1:A5)+MAX(A1:A5)'}),
    ('D13', '=birleştir(B1;"-";B2)', {'file': 'CONCATENATE(B1,"-",B2)'}),
    ('D14', '=B1&";"&B2&","&"""tırnak"""', {'file': 'B1&";"&B2&","&"""tırnak"""'}),
    ('D15', '=YUVARLA(1,5*C1;1)', {'file': 'ROUND(1.5*C1,1)'}),
    ('D16', '=1,5+2', {'file': '1.5+2'}),
    ('D17', '=ROUND(2.345,2)'),
    ('D18', '=A1*10%', {'file': 'A1*10%'}),
    ('D19', '=-A1^2', {'file': '-A1^2'}),
    ('D20', '=2^3^2'),
    ('D21', '=TOPLA({1;2;3})', {'file': 'SUM({1,2,3})'}),
    ('D22', '=SUM({1,2;3,4})', {'file': 'SUM({1,2;3,4})'}),
    ('D23', '=TOPLA({1\\2\\3}*2)', {'file': 'SUM({1;2;3}*2)'}),
    ('D24', '=İNDİS({10;20;30};2)', {'file': 'INDEX({10,20,30},2)'}),
    ('D25', '=EĞERHATA(1/0;"hata")'),
    ('D26', '=EHATALIYSA(#YOK)', {'file': 'ISERROR(#N/A)'}),
    ('D27', '=EĞER(DOĞRU;1;2)+VE(DOĞRU;YANLIŞ)+OR(TRUE,FALSE)', {'file': 'IF(TRUE,1,2)+AND(TRUE,FALSE)+OR(TRUE,FALSE)'}),
    ('D28', '=#SAYI/0!', {'file': '#DIV/0!'}),
    ('D29', '=EĞER(A1=10;#YOK;0)', {'file': 'IF(A1=10,#N/A,0)'}),
    ('D30', '=EĞER(A1>100;"A";EĞER(A1>50;"B";EĞER(A1>20;"C";EĞER(A1>10;"D";EĞER(A1>5;"E";"F")))))'),
    ('D31', '=TOPLA(A1:A2)+SUM(A3:A4)+toplA(A5)', {'file': 'SUM(A1:A2)+SUM(A3:A4)+SUM(A5)'}),
    ('D32', "='Mart Satış'!A1*2", {'file': "'Mart Satış'!A1*2"}),
    ('D33', "='2026'!A1+1", {'file': "'2026'!A1+1"}),
    ('D34', '=Sayfa2!$C$1+Satış!A1', {'file': "Sayfa2!$C$1+'Satış'!A1"}),
    ('D35', '=TOPLA(Sayfa2!C:C)', {'file': 'SUM(Sayfa2!C:C)'}),
    ('D36', '=TOPLA(Sayfa2!2:2)', {'file': 'SUM(Sayfa2!2:2)'}),
    ('D37', '=$A$1+A$2+$A3', {'file': '$A$1+A$2+$A3'}),
    ('D38', '=ÇAPRAZARA("Kiraz";B1:B5;A1:A5)', {'file': '_xlfn.XLOOKUP("Kiraz",B1:B5,A1:A5)'}),
    ('D39', '=XLOOKUP("Yok",B1:B5,A1:A5,"yok")', {'file': '_xlfn.XLOOKUP("Yok",B1:B5,A1:A5,"yok")'}),
    ('D40', '=ÇOKEĞER(A1>100;"a";A1>5;"b")', {'file': '_xlfn.IFS(A1>100,"a",A1>5,"b")'}),
    ('D41', '=İLKEŞLEŞEN(B2;"Elma";1;"Armut";2;0)', {'file': '_xlfn.SWITCH(B2,"Elma",1,"Armut",2,0)'}),
    ('D42', '=METİNBİRLEŞTİR(", ";DOĞRU;B1:B3)', {'file': '_xlfn.TEXTJOIN(", ",TRUE,B1:B3)'}),
    ('D43', '=ARALIKBİRLEŞTİR(B1:B2)', {'file': '_xlfn.CONCAT(B1:B2)'}),
    ('D44', '=ÇOKEĞERMAK(A1:A5;B1:B5;"Elma")+MINIFS(A1:A5,B1:B5,"Elma")', {'file': '_xlfn.MAXIFS(A1:A5,B1:B5,"Elma")+_xlfn.MINIFS(A1:A5,B1:B5,"Elma")'}),
    ('D45', '=EĞERYOKSA(DÜŞEYARA("zzz";B1:B5;1;0);"yok")', {'file': '_xlfn.IFNA(VLOOKUP("zzz",B1:B5,1,0),"yok")'}),
    ('D46', '=STDSAPMA.S(A1:A5)+STDEV.P(A1:A5)+VAR.S(A1:A5)', {'file': '_xlfn.STDEV.S(A1:A5)+_xlfn.STDEV.P(A1:A5)+_xlfn.VAR.S(A1:A5)'}),
    ('D47', '=ÇAPRAZEŞLEŞTİR(150;A1:A5)', {'file': '_xlfn.XMATCH(150,A1:A5)'}),
    ('D48', '=GÜNSAY(TARİH(2026;12;31);TARİH(2026;1;1))', {'file': '_xlfn.DAYS(DATE(2026,12,31),DATE(2026,1,1))'}),
    ('D49', '=TAVANAYUVARLA.MATEMATİK(4,2;1)', {'file': '_xlfn.CEILING.MATH(4.2,1)'}),
    ('D50', '=TOPLA(A1:A5*C1:C5)', {'file': 'SUM(A1:A5*C1:C5)', 'arr': True}),
    ('D51', '=TOPLA.ÇARPIM(A1:A5;C1:C5)', {'file': 'SUMPRODUCT(A1:A5,C1:C5)'}),
    ('D52', '=1/0'), ('D53', '=KAREKÖK(-1)'), ('D54', '="a"+1'), ('D55', '=YOKSAY()'),
    ('D56', '=TANIMSIZFONK(1)', {'name_ok': True}), ('D57', '=Toplam*2', {'name_ok': True}),
    ('D58', '=A1>5'), ('D59', '=UZUNLUK("İıŞş")'),
    ('D60', '=TARİH(2026;11;28)'), ('D61', '=BUGÜN()', {'vol': True}), ('D62', '=ŞİMDİ()', {'vol': True}),
    # katalog dışı (Excello hesaplamaz, Excel hesaplar) Türkçe adlar İngilizceye çevrilmeli
    ('D63', '=ÇEVİR(1;"m";"cm")', {'file': 'CONVERT(1,"m","cm")', 'xl': ('num', 100.0)}),
    ('D64', '=TABAN(10;2)', {'file': '_xlfn.BASE(10,2)', 'xl': ('str', '1010')}),
    ('D65', '=BİTVE(12;10)', {'file': '_xlfn.BITAND(12,10)', 'xl': ('num', 8.0)}),
    ('D66', '=TOPLAMA(9;6;A1:A5)', {'file': '_xlfn.AGGREGATE(9,6,A1:A5)', 'xl': ('num', 270.0)}),
    ('D67', '=LET(x;5;x*2)', {'file': '_xlfn.LET(_xlpm.x,5,_xlpm.x*2)', 'xl': ('num', 10.0)}),
    ('D68', '=eğersay(B1:B5;"Elma")+ETOPLA(B1:B5;"Elma";A1:A5)', {'file': 'COUNTIF(B1:B5,"Elma")+SUMIF(B1:B5,"Elma",A1:A5)'}),
    ('D69', '=SAĞDAN(SOLDAN("Excello";4);2)&PARÇAAL("abc";2;1)&BÜYÜKHARF("x")&KÜÇÜKHARF("Y")'),
    ('D70', '=METNEÇEVİR(1234,5;"0,00")', {'file': 'TEXT(1234.5,"0,00")', 'xl': None}),
    ('D71', '=ONDALIKTANİKİLİYE(5)', {'file': 'DEC2BIN(5)'}),
    ('D72', '=SERİAY(TARİH(2026;2;10);0)', {'file': 'EOMONTH(DATE(2026,2,10),0)'}),
    ('D73', '=ESAYIYSA(A1)*1+EMETİNSE(B1)*1'),
    ('D74', '=YATAYARA(150;A1:A5;1;YANLIŞ)', {'file': 'HLOOKUP(150,A1:A5,1,FALSE)'}),
    ('D75', '=EĞERSAY(A1:A5;">"&A2)'),
    # dinamik diziler (taşan sonuçlar)
    ('F1', '=FİLTRE(A1:B5;A1:A5>30)', {'file': '_xlfn._xlws.FILTER(A1:B5,A1:A5>30)'}),
    ('H1', '=SIRALA(A1:A5;1;-1)', {'file': '_xlfn._xlws.SORT(A1:A5,1,-1)'}),
    ('I1', '=BENZERSİZ(B1:B5)', {'file': '_xlfn.UNIQUE(B1:B5)'}),
    ('J1', '=SIRALI(3)', {'file': '_xlfn.SEQUENCE(3)'}),
    ('K10', '=DEVRİK_DÖNÜŞÜM(A1:A3)', {'file': 'TRANSPOSE(A1:A3)'}),
    ('K12', '=SIRALAÖLÇÜT(B1:B5;A1:A5;-1)', {'file': '_xlfn.SORTBY(B1:B5,A1:A5,-1)'}),
    ('L1', '=A1:A3*2', {'file': 'A1:A3*2'}),
    ('M1', '=SATIRSEÇ(A1:B5;2)', {'file': '_xlfn.CHOOSEROWS(A1:B5,2)', 'xl': ('num', 20.0)}),
    # sabit değerler
    ('P1', '28.11.2026'), ('P2', 'DOĞRU'), ('P3', "'00123"), ('P4', '1.234,5'), ('P5', '15%'), ('P6', 'Metin; virgül, "tırnak"'), ('P7', '#N/A'),
    ('P8', '12:30'),
]
STYLES1 = {'A1': {'bg': '#ffeb3b', 'fc': '#d32f2f', 'b': 1}, 'B1': {'bg': '#c8e6c9'}, 'D60': {'nf': 'dd.mm.yyyy'}, 'D72': {'nf': 'dd.mm.yyyy'},
           'D1': {'bg': '#bbdefb', 'nf': '#,##0.00'}}
SPEC = {'name': 'excello_test', 'active': 0, 'sheets': [
    {'name': 'Sayfa1', 'cells': {a: t for a, t, *o in S1}, 'styles': STYLES1,
     'cf': [{'type': 'formula', 'formula': 'EĞERSAY($B$1:$B$5;$B1)>1', 'range': {'r1': 0, 'c1': 1, 'r2': 4, 'c2': 1}, 'style': {'bg': '#ffcdd2'}}],
     'dv': [{'type': 'list', 'src': 'Sayfa2!$A$1:$A$3', 'range': {'r1': 0, 'c1': 16, 'r2': 2, 'c2': 16}, 'msg': ''}]},
    {'name': 'Sayfa2', 'cells': {'A1': 'Elma', 'B1': '5', 'C1': '100', 'A2': 'Armut', 'B2': '7', 'C2': '200', 'A3': 'Kiraz', 'B3': '9', 'C3': '300', 'D2': '1'}},
    {'name': 'Mart Satış', 'cells': {'A1': '7', 'B1': '=A1*3'}},
    {'name': '2026', 'cells': {'A1': '3', 'B1': "='Mart Satış'!A1+A1"}},
    {'name': 'Satış', 'cells': {'A1': '11', 'B1': '=Satış!A1*3', 'B2': '=TOPLA(Sayfa1!A:A)'}},
]}
OPTS = {('Sayfa1', a): (o[0] if o else {}) for a, t, *o in S1}

ERR_MAP = {'#TAŞMA!': '#SPILL!', '#HESAP!': '#CALC!', '#DÖNGÜ!': '#REF!'}


def same(xv, ev):
    """Excello değeri (tür, değer) ile Excel değeri (tür, değer) aynı mı?"""
    t1, v1 = xv; t2, v2 = ev
    if t1 == 'err':
        v1 = ERR_MAP.get(v1, v1)
    if t1 == 'empty' and t2 == 'empty':
        return True
    if t1 != t2:
        return False
    if t1 == 'num':
        return abs(v1 - v2) <= 1e-9 * max(1.0, abs(v1), abs(v2))
    return v1 == v2


def sheet_xml_map(z):
    """sayfa adı -> sayfa xml metni (workbook.xml + rels)"""
    wbx = z.read('xl/workbook.xml').decode('utf-8'); rels = z.read('xl/_rels/workbook.xml.rels').decode('utf-8')
    rmap = dict(re.findall(r'<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"', rels))
    rmap.update({b: a for a, b in re.findall(r'<Relationship[^>]*Target="([^"]+)"[^>]*Id="([^"]+)"', rels)})
    out = []
    for name, rid in re.findall(r'<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"', wbx):
        tgt = rmap[rid].lstrip('/'); tgt = tgt if tgt.startswith('xl/') else 'xl/' + tgt
        out.append((html.unescape(name), z.read(tgt).decode('utf-8')))
    return out


def cells_of(xml):
    """adres -> {attrs, f, fattrs, v}"""
    res = {}
    for m in re.finditer(r'<c ([^>]*?)(/>|>(.*?)</c>)', xml, re.S):
        attrs = m.group(1); body = m.group(3) or ''
        a = re.search(r'\br="([A-Z]+\d+)"', attrs).group(1)
        fm = re.search(r'<f([^>]*)>(.*?)</f>|<f([^>]*)/>', body, re.S)
        vm = re.search(r'<v>(.*?)</v>', body, re.S)
        res[a] = {'attrs': attrs, 'f': html.unescape(fm.group(2)) if fm and fm.group(2) is not None else None,
                  'fattrs': (fm.group(1) or fm.group(3) or '') if fm else '', 'v': html.unescape(vm.group(1)) if vm else None}
    return res


def strip_strings(f):
    f = re.sub(r'"(?:[^"]|"")*"', '""', f)
    return re.sub(r"'(?:[^']|'')+'!", "S!", f)


def lint_en(f):
    """Dosyadaki formül metni İngilizce sözdiziminde mi? Sorun listesi döner."""
    p = []; g = strip_strings(f)
    if re.search(r'[^\x00-\x7f]', g):
        p.append('ASCII dışı karakter (Türkçe ad?)')
    outside = re.sub(r'\{[^}]*\}', '{}', g)
    if ';' in outside:
        p.append('";" ayraç')
    if re.search(r'\b(DOĞRU|YANLIŞ)\b', g):
        p.append('DOĞRU/YANLIŞ')
    if re.search(r'#(YOK|DEĞER!|BAŞV!|SAYI|AD\?|BOŞ!)', g):
        p.append('Türkçe hata adı')
    return p


def norm_formula(s):
    s = (s or '').lstrip('=')
    s = re.sub(r'_xlfn\._xlws\.|_xlfn\.|_xlpm\.|_xludf\.', '', s)
    s = re.sub(r"'((?:[^']|'')+)'!", lambda m: m.group(1).replace("''", "'") + '!', s)
    return s


def fn_names(s):
    s = re.sub(r'"(?:[^"]|"")*"', '""', s or '')
    return [x.upper() for x in re.findall(r'([A-Za-zÇĞİÖŞÜçğıöşü_][A-Za-z0-9ÇĞİÖŞÜçğıöşü_.]*)\(', s)]


def bgr(hexc):
    h = hexc.lstrip('#'); r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return r + g * 256 + b * 65536


def open_in_excel(xl, path, label):
    """Normal açılış (CorruptLoad yok). DisplayAlerts kapalıyken onarım gerektiren dosyada Open hata verir; ayrıca %TEMP%'teki
    onarım günlüğü (error*.xml) izlenir."""
    before = repair_logs()
    try:
        wb = xl.Workbooks.Open(path, 0, True)
    except Exception as e:
        return None, 'açılmadı / onarım gerekti: %s' % (e,)
    new = repair_logs() - before
    if new:
        return wb, 'onarım günlüğü yazıldı: %s' % ', '.join(os.path.basename(x) for x in new)
    return wb, None


# ---------------------------------------------------------------- bölümler
def run_node_tests():
    print('\n== 1) Formül dönüşüm birim testleri (node)')
    r = subprocess.run(['node', os.path.join(KOK, 'tests', 'xlsx_formula.test.js')], capture_output=True, text=True, encoding='utf-8')
    print(r.stdout.strip().splitlines()[-1] if r.stdout.strip() else r.stderr)
    if r.returncode:
        print(r.stdout)
    S.check(r.returncode == 0, 'node tests/xlsx_formula.test.js başarısız')


def build_and_save(page):
    print('\n== 2) Kitap kurma ve XIO.save(wb, "xlsx")')
    res = page.evaluate('spec => XT.build(spec)', SPEC)
    S.check(not res['errors'], 'formül girişi reddedildi: %s' % res['errors'])
    dump = res['dump']
    sv = page.evaluate('() => XT.save("xlsx")')
    path = os.path.join(CIKTI, 'excello_test.xlsx')
    open(path, 'wb').write(base64.b64decode(sv['b64']))
    S.check(sv['valueOnly'] is None, 'değer olarak yazılan formül var: %s' % sv['valueOnly'])
    print('  kaydedildi:', path)
    return dump, path


def inspect_zip(dump, path):
    print('\n== 3) Dosya içi formül metinleri (İngilizce Excel kanıtı a)')
    z = zipfile.ZipFile(path)
    names = z.namelist()
    sheets = sheet_xml_map(z)
    S.check([n for n, _ in sheets] == [s['name'] for s in SPEC['sheets']], 'sayfa adları/sırası: %s' % [n for n, _ in sheets])
    xmlcells = {n: cells_of(x) for n, x in sheets}
    nform = 0; narr = 0
    for c in dump['cells']:
        if c.get('f') is None:
            continue
        nform += 1
        x = xmlcells[c['sheet']].get(c['addr'])
        if not S.check(x is not None and x['f'] is not None, '%s!%s: dosyada formül yok' % (c['sheet'], c['addr'])):
            continue
        S.check(x['f'] == c['file'], '%s!%s: dosya formülü %r, beklenen (Excello) %r' % (c['sheet'], c['addr'], x['f'], c['file']))
        exp = OPTS.get((c['sheet'], c['addr']), {}).get('file')
        if exp:
            S.check(x['f'] == exp, '%s!%s: dosya formülü %r, beklenen %r' % (c['sheet'], c['addr'], x['f'], exp))
        lint = lint_en(x['f'])
        S.check(not lint, '%s!%s: %r İngilizce değil: %s' % (c['sheet'], c['addr'], x['f'], lint))
        if c['v'][0] != 'empty' and not (c['v'][0] == 'str' and c['v'][1] == ''):
            S.check(x['v'] is not None, '%s!%s: önbellek sonucu (<v>) yazılmamış' % (c['sheet'], c['addr']))
        if c.get('sp') or c.get('arr'):
            narr += 1
            S.check('t="array"' in x['fattrs'] and 'cm="1"' in x['attrs'], '%s!%s: dinamik dizi işareti yok (%s / %s)' % (c['sheet'], c['addr'], x['attrs'], x['fattrs']))
            if c.get('sp'):
                h, w = c['sp']['h'], c['sp']['w']
                S.check('ref="' in x['fattrs'], '%s!%s: dizi alanı (ref) yok' % (c['sheet'], c['addr']))
        o = OPTS.get((c['sheet'], c['addr']), {})
        if o.get('arr'):
            S.check(c.get('arr'), '%s!%s: dizi formülü olarak işaretlenmeli' % (c['sheet'], c['addr']))
    if narr:
        S.check('xl/metadata.xml' in names, 'xl/metadata.xml yok')
    # taşan hücrelerin değerleri de dosyada (Excel'siz görüntüleyiciler için)
    for c in dump['cells']:
        if c.get('spill') and c['v'][0] not in ('empty', 'err'):
            x = xmlcells[c['sheet']].get(c['addr'])
            S.check(x is not None and x['v'] is not None, '%s!%s: taşan değer dosyada yok' % (c['sheet'], c['addr']))
    print('  %d formül, %d dizi formülü denetlendi' % (nform, narr))


def check_in_excel(xl, dump, path):
    print('\n== 4) Gerçek Excel (Türkçe) ile açma ve hesaplama')
    wb, err = open_in_excel(xl, path, 'excello_test')
    if not S.check(err is None, 'Excel: %s' % err):
        if wb is None:
            return None
    names = [wb.Worksheets(i).Name for i in range(1, wb.Worksheets.Count + 1)]
    S.check(names == [s['name'] for s in SPEC['sheets']], 'Excel sayfa adları/sırası: %s' % names)
    xl.CalculateFull()
    shown = []
    for c in dump['cells']:
        rg = com_retry(lambda: wb.Worksheets(c['sheet']).Range(c['addr']))
        o = OPTS.get((c['sheet'], c['addr']), {})
        ev = com_value(rg.Value2)
        tag = '%s!%s' % (c['sheet'], c['addr'])
        if c.get('f') is not None:
            f2 = rg.Formula2; loc = rg.Formula2Local
            S.check(rg.HasFormula, tag + ': Excel\'de formül değil')
            S.check(norm_formula(f2) == norm_formula(c['file']), '%s: Excel .Formula2 %r, dosyadaki %r' % (tag, f2, c['file']))
            # Türkçe adlar: Excel'in gösterdiği adlar Excello'nun gösterdikleriyle aynı mı
            S.check(fn_names(loc) == fn_names(c['disp']), '%s: TR adlar farklı: Excel %r / Excello %r' % (tag, loc, c['disp']))
            if not o.get('name_ok'):
                S.check(not (ev[0] == 'err' and ev[1] == '#NAME?'), '%s: Excel\'de #AD? (#NAME?) — %r' % (tag, f2))
            if o.get('vol'):
                pass
            elif 'xl' in o:
                if o['xl'] is not None:
                    S.check(same(o['xl'], ev), '%s: Excel değeri %r, beklenen %r' % (tag, ev, o['xl']))
            else:
                S.check(same(c['v'], ev), '%s: Excel %r / Excello %r  (%s)' % (tag, ev, c['v'], f2))
            if len(shown) < 400:
                shown.append('%-14s %-48s | %s' % (tag, f2, loc))
        elif c.get('spill'):
            src_ok = True
            S.check(same(c['v'], ev), '%s (taşan): Excel %r / Excello %r' % (tag, ev, c['v']))
        else:
            xv = ('err', c['v'][1]) if c['v'][0] == 'str' and c['v'][1] in ('#N/A', '#VALUE!', '#REF!', '#DIV/0!', '#NUM!', '#NAME?', '#NULL!') else c['v']
            S.check(same(xv, ev), '%s: değer Excel %r / Excello %r' % (tag, ev, c['v']))
        st = c.get('s') or {}
        if st.get('bg'):
            S.check(int(rg.Interior.Color) == bgr(st['bg']) and rg.Interior.Pattern == 1, '%s: dolgu rengi %s değil (Excel %s)' % (tag, st['bg'], rg.Interior.Color))
        if st.get('fc'):
            S.check(int(rg.Font.Color) == bgr(st['fc']), '%s: yazı rengi %s değil' % (tag, st['fc']))
        if st.get('b'):
            S.check(bool(rg.Font.Bold), '%s: kalın değil' % tag)
        if st.get('nf') and c['v'][0] == 'num':
            # COM .NumberFormat bu Excel'de yerel kodla döner (gg.aa.yyyy); görünen metin karşılaştırılır (sütun daraltmasın diye AutoFit)
            rg.EntireColumn.AutoFit()
            t = rg.Text
            if xl.International[2] == '.' and not re.search(r'\d\.\d{2}\.\d{4}', t):
                # bu bilgisayarda Excel ondalığı "." (Excello gösterimi her zaman TR: ",") — ayraçları çevirip karşılaştır
                t = t.translate(str.maketrans({'.': ',', ',': '.'}))
            S.check(t == c['text'], '%s: biçimli metin Excel %r / Excello %r (biçim %s)' % (tag, rg.Text, c['text'], st['nf']))
    # özel değer denetimleri
    ws = wb.Worksheets('Sayfa1')
    ws.Range('P1').EntireColumn.AutoFit()
    S.check(ws.Range('P1').Text == '28.11.2026' and com_value(ws.Range('P1').Value2) == ('num', 46354.0), 'P1 tarih: %r %r' % (ws.Range('P1').Text, ws.Range('P1').Value2))
    S.check(ws.Range('P2').Value2 is True, 'P2 mantıksal DOĞRU değil')
    S.check(ws.Range('P3').Value2 == '00123', 'P3 metin olarak sayı korunmadı: %r' % ws.Range('P3').Value2)
    S.check(ws.Range('P4').Value2 == 1234.5, 'P4 1.234,5 sayı değil: %r' % ws.Range('P4').Value2)
    S.check(abs(ws.Range('P5').Value2 - 0.15) < 1e-12 and '%' in ws.Range('P5').NumberFormat, 'P5 yüzde: %r %r' % (ws.Range('P5').Value2, ws.Range('P5').NumberFormat))
    S.check(com_value(ws.Range('P7').Value2) == ('err', '#N/A'), 'P7 hata değeri değil: %r' % ws.Range('P7').Value2)
    # koşullu biçim formülü ve veri doğrulama kaynağı (dosyaya İngilizce yazılmalı)
    try:
        fc = ws.Range('B1').FormatConditions
        S.check(fc.Count == 1 and re.search(r'COUNTIF|EĞERSAY', fc(1).Formula1 or ''), 'koşullu biçim formülü: %r' % (fc.Count and fc(1).Formula1))
        S.check(int(ws.Range('B1').DisplayFormat.Interior.Color) == bgr('#ffcdd2'), 'koşullu biçim B1 (yinelenen) rengini uygulamadı')
        S.check(int(ws.Range('B2').DisplayFormat.Interior.Color) != bgr('#ffcdd2'), 'koşullu biçim B2 (tekil) renklendi')
    except Exception as e:
        S.check(False, 'koşullu biçim okunamadı: %s' % e)
    try:
        S.check('Sayfa2' in (ws.Range('Q1').Validation.Formula1 or ''), 'veri doğrulama kaynağı: %r' % ws.Range('Q1').Validation.Formula1)
    except Exception as e:
        S.check(False, 'veri doğrulama okunamadı: %s' % e)
    open(os.path.join(CIKTI, 'excel_formul_gorunumu.txt'), 'w', encoding='utf-8').write('\n'.join(shown))
    return wb


def excel_saveas_roundtrip(xl, wb, page, dump):
    print('\n== 5) Excel\'in kaydettiği dosya Excello\'da (paylaşımlı formüller, _xlfn. temizliği)')
    ws = wb.Worksheets.Add(After=wb.Worksheets(wb.Worksheets.Count)); ws.Name = 'Paylasim'
    ws.Range('A1:A5').Value2 = ((1,), (2,), (3,), (4,), (5,))
    ws.Range('B1:B5').Formula = '=A1*2'            # Excel bunu paylaşımlı formül olarak yazar
    ws.Range('C1').Formula2 = '=SEQUENCE(3)'
    ws.Range('D1').Formula2 = '=XLOOKUP(3,A1:A5,B1:B5)'
    ws.Range('E1').Formula2 = '=SUM(A1:A5*B1:B5)'
    ws.Range('F1').Formula2 = '=LET(x,2,x*A1)'
    xl.CalculateFull()
    out = os.path.join(CIKTI, 'excel_kaydetti.xlsx')
    if os.path.exists(out):
        os.remove(out)
    wb.SaveAs(out, 51)
    kapat(wb)
    z = zipfile.ZipFile(out)
    px = [x for n, x in sheet_xml_map(z) if n == 'Paylasim'][0]
    S.check('t="shared"' in px, 'Excel paylaşımlı formül yazmadı (test koşulu)')
    data = base64.b64encode(open(out, 'rb').read()).decode()
    r = page.evaluate('([d, n]) => XT.open(d, n)', [data, 'excel_kaydetti.xlsx'])
    if not S.check(r['ok'], 'Excello Excel dosyasını açamadı: %s' % r.get('error')):
        return
    got = {(c['sheet'], c['addr']): c for c in r['dump']['cells']}
    for c in dump['cells']:
        g = got.get((c['sheet'], c['addr']))
        tag = '%s!%s' % (c['sheet'], c['addr'])
        if c.get('f') is not None:
            if not S.check(g is not None and g.get('f') is not None, tag + ': Excel kaydından sonra formül kayboldu'):
                continue
            S.check(g['f'] == c['f'], '%s: formül %r -> %r' % (tag, c['f'], g['f']))
            o = OPTS.get((c['sheet'], c['addr']), {})
            if not o.get('vol'):
                S.check(same(c['v'], tuple(g['v'])), '%s: değer %r -> %r' % (tag, c['v'], g['v']))
        elif not c.get('spill'):
            S.check(g is not None and same(c['v'], tuple(g['v'])), '%s: değer %r -> %r' % (tag, c['v'], g and g['v']))
    exp = {'B1': ('A1*2', 2.0), 'B3': ('A3*2', 6.0), 'B5': ('A5*2', 10.0), 'C1': ('SEQUENCE(3)', 1.0), 'D1': ('XLOOKUP(3,A1:A5,B1:B5)', 6.0),
           'E1': ('SUM(A1:A5*B1:B5)', 110.0), 'F1': ('LET(x,2,x*A1)', None)}
    for a, (f, v) in exp.items():
        g = got.get(('Paylasim', a))
        if not S.check(g is not None and g.get('f') == f, 'Paylasim!%s: formül %r, beklenen %r' % (a, g and g.get('f'), f)):
            continue
        if v is not None:
            S.check(same(('num', v), tuple(g['v'])), 'Paylasim!%s: değer %r, beklenen %r' % (a, g['v'], v))
    g = got.get(('Paylasim', 'C3'))
    S.check(g is not None and same(('num', 3.0), tuple(g['v'])), 'Paylasim!C3 (SEQUENCE taşması) %r' % (g and g['v']))


def excello_roundtrip(page, dump, path):
    print('\n== 6) Excello -> xlsx -> Excello gidiş-dönüş')
    data = base64.b64encode(open(path, 'rb').read()).decode()
    r = page.evaluate('([d, n]) => XT.open(d, n)', [data, 'excello_test.xlsx'])
    if not S.check(r['ok'], 'Excello kendi dosyasını açamadı: %s' % r.get('error')):
        return
    S.check(r['dump']['sheets'] == dump['sheets'], 'sayfalar: %s' % r['dump']['sheets'])
    got = {(c['sheet'], c['addr']): c for c in r['dump']['cells']}
    for c in dump['cells']:
        g = got.get((c['sheet'], c['addr'])); tag = '%s!%s' % (c['sheet'], c['addr'])
        if not S.check(g is not None, tag + ': gidiş-dönüşte kayboldu'):
            continue
        if c.get('f') is not None:
            S.check(g.get('f') == c['f'], '%s: formül %r -> %r' % (tag, c['f'], g.get('f')))
        o = OPTS.get((c['sheet'], c['addr']), {})
        if not o.get('vol'):
            S.check(same(c['v'], tuple(g['v'])), '%s: değer %r -> %r' % (tag, c['v'], g['v']))
        st = c.get('s') or {}; gs = g.get('s') or {}
        for k in ('bg', 'fc', 'b', 'nf'):
            if st.get(k):
                S.check(gs.get(k) == st[k], '%s: stil %s %r -> %r' % (tag, k, st[k], gs.get(k)))


def xltx_test(xl, page):
    print('\n== 7a) Şablon (.xltx) kaydı Excel\'de açılıyor mu')
    page.evaluate('spec => XT.build(spec)', SPEC)
    sv = page.evaluate('() => XT.save("xltx")')
    p = os.path.join(CIKTI, 'excello_test.xltx'); open(p, 'wb').write(base64.b64decode(sv['b64']))
    wb, err = open_in_excel(xl, p, 'xltx')
    S.check(err is None, 'xltx: %s' % err)
    if wb is not None:
        xl.CalculateFull()
        S.check(com_value(wb.Worksheets('Sayfa1').Range('D50').Value2) == ('num', 320.0), 'xltx D50 = %r' % (wb.Worksheets('Sayfa1').Range('D50').Value2,))
        kapat(wb)


def repair_detector_selftest(xl, path):
    print('\n== 7) Onarım dedektörü öz-denetimi (bozuk dosya yakalanıyor mu)')
    bad = os.path.join(CIKTI, 'bozuk_kontrol.xlsx')
    zin = zipfile.ZipFile(path)
    with zipfile.ZipFile(bad, 'w', zipfile.ZIP_DEFLATED) as zout:
        for it in zin.infolist():
            d = zin.read(it.filename)
            if it.filename.endswith('sheet1.xml'):
                d = re.sub(rb'<f>SUM\(A1:A5\)</f>', b'<f>TOPLA(A1:A5;</f>', d, count=1)
            zout.writestr(it, d)
    wb, err = open_in_excel(xl, bad, 'bozuk')
    S.check(err is not None, 'bozuk dosya fark edilmedi (dedektör çalışmıyor)')
    print('  bozuk dosya sonucu:', err)
    if wb is not None:
        kapat(wb)


def catalog_tests(xl, page):
    print('\n== 8) Katalog fonksiyonları: Türkçe adlar ve dosyada #NAME? olmaması')
    fn = page.evaluate('() => Object.fromEntries(Object.keys(XF.FN).map(k => [k, XF.FN[k].tr]))')
    emb = page.evaluate('() => XF.XL_EN2TR')
    res, _ = probe(xl, list(fn))
    bad = []
    for en, tr in fn.items():
        p = res.get(en)
        if not p or not p.get('ok') or p.get('name_err'):
            bad.append('%s: Excel\'de yok' % en); continue
        if p['tr'] != tr:
            bad.append('%s: katalog %s / Excel %s' % (en, tr, p['tr']))
    S.check(not bad, 'katalog TR adları: %s' % bad)
    print('  %d katalog fonksiyonu gerçek Excel\'le doğrulandı, uyuşmayan: %d' % (len(fn), len(bad)))
    # gömülü çeviri sözlüğü güncel mi (bütün bilinen Excel fonksiyonları)
    full, _ = probe(xl, all_names())
    good = {k: v['tr'] for k, v in full.items() if v.get('ok') and not v.get('name_err')}
    diff = sorted(set(good.items()) ^ set(emb.items()))
    S.check(not diff, 'gömülü XL sözlüğü Excel\'den farklı: %s' % diff[:20])
    print('  gömülü sözlük: %d ad, Excel: %d ad, fark: %d' % (len(emb), len(good), len(diff)))
    # her katalog fonksiyonu Excello'dan dosyaya yazılıp Excel'de açılır
    cells = {}; forms = {}
    row = 1
    for en in sorted(fn):
        p = res.get(en)
        if not p or not p.get('ok'):
            continue
        cells['B%d' % row] = p['form']; forms['B%d' % row] = en; row += 1
    spec = {'name': 'katalog', 'sheets': [{'name': 'Katalog', 'cells': dict(cells, **{'A1': '1', 'A2': '2'})}]}
    r = page.evaluate('spec => XT.build(spec)', spec)
    S.check(not r['errors'], 'katalog formülleri Excello\'ya girilemedi: %s' % r['errors'][:10])
    sv = page.evaluate('() => XT.save("xlsx")')
    path = os.path.join(CIKTI, 'katalog.xlsx'); open(path, 'wb').write(base64.b64decode(sv['b64']))
    wb, err = open_in_excel(xl, path, 'katalog')
    if not S.check(err is None, 'katalog.xlsx: %s' % err) and wb is None:
        return
    xl.CalculateFull(); ws = wb.Worksheets('Katalog')
    names = []; diffs = []
    dump = {c['addr']: c for c in r['dump']['cells']}
    for a, en in forms.items():
        rg = ws.Range(a); ev = com_value(rg.Value2)
        if ev == ('err', '#NAME?'):
            names.append('%s %s' % (en, rg.Formula2))
        c = dump.get(a)
        if c and en not in ('RAND', 'RANDBETWEEN', 'RANDARRAY', 'NOW', 'TODAY') and not same(tuple(c['v']), ev):
            diffs.append('%s: Excel %r / Excello %r' % (rg.Formula2, ev, c['v']))
    S.check(not names, 'Excel\'de #NAME? veren katalog fonksiyonları: %s' % names)
    kapat(wb)
    print('  %d fonksiyon dosyadan Excel\'de hesaplandı; #NAME?: %d' % (len(forms), len(names)))
    print('  (bilgi) yapay bağımsız değişkenlerle değer farkı: %d — hesap motoru konusu, uyumluluk hatası sayılmadı' % len(diffs))
    open(os.path.join(CIKTI, 'katalog_deger_farklari.txt'), 'w', encoding='utf-8').write('\n'.join(diffs))


def json_csv_tests(page, xl):
    print('\n== 9) JSON ve CSV')
    # JSON dışa/içe
    page.evaluate('spec => XT.build(spec)', SPEC)
    sv = page.evaluate('() => XT.save("json")')
    S.check(sv['name'].endswith('.json') and sv['mime'] == 'application/json', 'JSON adı/türü: %s %s' % (sv['name'], sv['mime']))
    raw = base64.b64decode(sv['b64']).decode('utf-8'); j = json.loads(raw)
    S.check([s['name'] for s in j['sheets']] == [s['name'] for s in SPEC['sheets']], 'JSON sayfaları')
    S.check(page.evaluate('() => !!XIO.FORMATS.json'), 'FORMATS.json yok')
    r = page.evaluate('([t, n]) => XT.openText(t, n)', [raw, 'kitap.json'])
    S.check(r['ok'] and len(r['dump']['cells']) > 50, 'Excello JSON geri açılamadı: %s' % r.get('error'))
    cases = [
        ('[{"Ürün":"Elma","Adet":3,"Fiyat":1.5},{"Ürün":"Armut","Adet":5,"Not":"=B3*2"}]', 'veri.json',
         {'A1': ('str', 'Ürün'), 'B1': ('str', 'Adet'), 'D1': ('str', 'Not'), 'A2': ('str', 'Elma'), 'C2': ('num', 1.5), 'B3': ('num', 5.0), 'D3': ('num', 10.0)}),
        ('[["a",1],["b",2,true]]', 'dizi.json', {'A1': ('str', 'a'), 'B2': ('num', 2.0), 'C2': ('bool', True)}),
        ('{"Ocak":[{"x":1}],"Şubat":[[5,6]]}', 'sayfalar.json', {'Ocak!A1': ('str', 'x'), 'Ocak!A2': ('num', 1.0), 'Şubat!B1': ('num', 6.0)}),
        ('{"ad":"Excello","sürüm":2}', 'nesne.json', {'A2': ('str', 'ad'), 'B3': ('num', 2.0)}),
        ('[{"t":"2026-11-28","k":"00123"}]', 'tarih.json', {'A2': ('num', 46354.0), 'B2': ('str', '00123')}),
    ]
    for text, name, exp in cases:
        r = page.evaluate('([t, n]) => XT.openText(t, n)', [text, name])
        if not S.check(r['ok'], '%s açılamadı: %s' % (name, r.get('error'))):
            continue
        got = {}
        for c in r['dump']['cells']:
            got['%s!%s' % (c['sheet'], c['addr'])] = tuple(c['v'])
            if c['sheet'] == r['dump']['sheets'][0]:
                got[c['addr']] = tuple(c['v'])
        for a, v in exp.items():
            S.check(a in got and same(v, got[a]), '%s %s: %r, beklenen %r' % (name, a, got.get(a), v))
    r = page.evaluate('([t, n]) => XT.openText(t, n)', ['{"a": [1, 2', 'bozuk.json'])
    S.check(not r['ok'] and 'okunamadı' in r.get('error', ''), 'bozuk JSON Türkçe hata vermedi: %r' % r)
    # CSV içe aktarma
    csvs = [
        ('﻿Ürün;Fiyat;Not\r\nElma;1,5;"a;b"\r\nArmut;1.234,56;"çok\nsatırlı ""tırnak"""\r\n"=TOPLA(B2;B3)";=SUM(B2:B3);00123\r\n28.11.2026;DOĞRU;%15\r\n', 'tr.csv',
         {'A1': ('str', 'Ürün'), 'B2': ('num', 1.5), 'C2': ('str', 'a;b'), 'B3': ('num', 1234.56), 'C3': ('str', 'çok\nsatırlı "tırnak"'),
          'A4': ('num', 1236.06), 'B4': ('num', 1236.06), 'C4': ('str', '00123'), 'A5': ('num', 46354.0), 'B5': ('bool', True)}),
        ('Name,Price,Qty\nApple,1.5,"1,234"\nPear,12.25,3\n"x, y",0.5,2\n', 'en.csv',
         {'B2': ('num', 1.5), 'C2': ('num', 1234.0), 'B3': ('num', 12.25), 'A4': ('str', 'x, y')}),
        ('a\tb\tc\n1,5\t2\t3\n', 'sekme.tsv', {'A2': ('num', 1.5), 'C2': ('num', 3.0)}),
        ('a;b\n1.5;2.25\n3.75;4\n', 'nokta.csv', {'A2': ('num', 1.5), 'B2': ('num', 2.25), 'A3': ('num', 3.75)}),
    ]
    for text, name, exp in csvs:
        r = page.evaluate('([t, n]) => XT.openText(t, n)', [text, name])
        if not S.check(r['ok'], '%s açılamadı: %s' % (name, r.get('error'))):
            continue
        got = {c['addr']: tuple(c['v']) for c in r['dump']['cells']}
        for a, v in exp.items():
            S.check(a in got and same(v, got[a]), '%s %s: %r, beklenen %r' % (name, a, got.get(a), v))
    # CSV dışa aktarma (etkin sayfa değerleri) ve Türkçe Excel'de açılış
    page.evaluate('spec => XT.build(spec)', {'name': 'csv', 'sheets': [{'name': 'S', 'cells': {
        'A1': 'Ürün', 'B1': 'Fiyat', 'C1': 'Tarih', 'A2': 'Elma; kırmızı', 'B2': '1,5', 'C2': '28.11.2026', 'A3': 'Armut "taze"', 'B3': '=B2*2', 'C3': 'DOĞRU'}}]})
    sv = page.evaluate('() => XT.save("csv")')
    raw = base64.b64decode(sv['b64'])
    S.check(raw.startswith(b'\xef\xbb\xbf'), 'CSV BOM yok')
    txt = raw.decode('utf-8-sig')
    exp = 'Ürün;Fiyat;Tarih\r\n"Elma; kırmızı";1,5;28.11.2026\r\n"Armut ""taze""";3;DOĞRU'
    S.check(txt == exp, 'CSV içeriği %r, beklenen %r' % (txt, exp))
    p = os.path.join(CIKTI, 'excello_test.csv'); open(p, 'wb').write(raw)
    try:
        wb = xl.Workbooks.Open(p, 0, True, Local=True)
        ws = wb.Worksheets(1)
        S.check(ws.Range('A2').Value2 == 'Elma; kırmızı' and ws.Range('B3').Value2 == 3 and ws.Range('A3').Value2 == 'Armut "taze"',
                'Türkçe Excel CSV\'yi farklı okudu: %r %r %r' % (ws.Range('A2').Value2, ws.Range('B3').Value2, ws.Range('A3').Value2))
        print('  (bilgi) Excel CSV B2 = %r (bu bilgisayarda Excel ondalığı "%s")' % (ws.Range('B2').Value2, xl.DecimalSeparator))
        kapat(wb)
    except Exception as e:
        S.check(False, 'CSV Excel\'de açılamadı: %s' % e)


def main():
    run_node_tests()
    with app_page() as page:
        page.add_script_tag(path=HARNESS)
        dump, path = build_and_save(page)
        inspect_zip(dump, path)
        with excel() as xl:
            wb = check_in_excel(xl, dump, path)
            if wb is not None:
                excel_saveas_roundtrip(xl, wb, page, dump)
            excello_roundtrip(page, dump, path)
            xltx_test(xl, page)
            repair_detector_selftest(xl, path)
            catalog_tests(xl, page)
            json_csv_tests(page, xl)
            print('\n== 10) Toplayıcılar: metin / sayı gibi metin / mantıksal / boş / hata (Excel kuralları)')
            xlsx_toplayici.run(page, xl, S)
            xlsx_komut.run(page, xl, S)   # 11) komutla eklenen grafik / görsel / lookup / link
        if page.errs:
            S.check(False, 'sayfa hataları: %s' % page.errs[:5])
    print('\nÇıktılar: %s' % CIKTI)
    print('Koşulamayan: İngilizce Excel (kurulu değil; kanıt: dosyadaki İngilizce <f> metni + Excel .Formula2), LibreOffice (kurulu değil).')
    return S.ozet('xlsx_excel.py')


if __name__ == '__main__':
    sys.exit(main())
