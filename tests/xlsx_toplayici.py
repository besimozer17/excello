# Toplayıcı fonksiyonlar (TOPLA, ORTALAMA, BAĞ_DEĞ_SAY, MAK, STDSAPMA...) metin / sayı gibi metin / mantıksal / boş / hata
# değerlerini Excel'le aynı kurallarla mı işliyor? Gerçek Excel (COM) ile karşılaştırır.
# Kullanım: python tests/xlsx_toplayici.py   (tests/xlsx_excel.py de bunu çağırır)
import base64, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from xlsx_ortak import kapat, excel, com_value, com_retry, app_page, Sayac, CIKTI, KOK

FNS = ['SUM', 'PRODUCT', 'GCD', 'LCM', 'AVERAGE', 'COUNT', 'COUNTA', 'MAX', 'MIN', 'MEDIAN', 'MODE', 'STDEV', 'STDEVP', 'VAR', 'VARP',
       'SUMSQ', 'AVERAGEA', 'MAXA', 'MINA', 'STDEV.S', 'STDEV.P', 'VAR.S', 'VAR.P', 'MODE.SNGL', 'GEOMEAN', 'HARMEAN', 'AVEDEV', 'DEVSQ',
       'NPV', 'SUBTOTAL', 'SUMPRODUCT', 'LARGE', 'SMALL', 'CONCAT', 'COUNTBLANK']
PRE = {'NPV': '0.1,', 'SUBTOTAL': '9,'}
POST = {'LARGE': ',1', 'SMALL': ',1'}
SINGLE = {'LARGE', 'SMALL', 'COUNTBLANK'}   # tek alan bağımsız değişkeni
# A1 metin, A2 sayı gibi metin, A3 mantıksal, A4 boş, A5 hata, A6 3, A7 ="" (boş metin), A8 4, A9 2
DATA = {'A1': 'abc', 'A2': "'5", 'A3': 'DOĞRU', 'A5': '=YOKSAY()', 'A6': '3', 'A7': '=""', 'A8': '4', 'A9': '2'}
PATS = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A1:A4,A6', 'A6,A1', 'A6,A2', 'A6,A3', 'A6,A4', 'A6,A7', 'A6,A5',
        '"abc"', '"5"', 'TRUE', '3', 'A6,"5"', 'A6,TRUE', 'A6,"abc"', '{1,"a",TRUE}', 'A6:A9', 'A1:A9', 'A6,A8', 'A1:A4', 'A6,A8,A9', '(A6)', 'A6+0']


def formulas():
    out = []
    for fn in FNS:
        for p in PATS:
            if fn in SINGLE and (',' in p.replace('{1,"a",TRUE}', '') or p in ('"abc"', '"5"', 'TRUE', '3', 'A6+0', '(A6)')):
                if not (fn in ('LARGE', 'SMALL') and p in ('3', '"5"', 'TRUE', '"abc"')):
                    continue
            out.append('%s(%s%s%s)' % (fn, PRE.get(fn, ''), p, POST.get(fn, '')))
    return out


def same(a, b):
    if a[0] == 'err' and a[1] in ('#TAŞMA!',):
        a = ('err', '#SPILL!')
    if a[0] != b[0]:
        return False
    if a[0] == 'num':
        return abs(a[1] - b[1]) <= 1e-9 * max(1, abs(a[1]), abs(b[1]))
    return a[1] == b[1]


def run(page, xl, S):
    fs = formulas()
    cells = dict(DATA)
    addr = {}
    for i, f in enumerate(fs):
        a = 'C%d' % (i + 1); cells[a] = '=' + f; addr[a] = f
    spec = {'name': 'toplayici', 'sheets': [{'name': 'T', 'cells': cells}]}
    r = page.evaluate('spec => XT.build(spec)', spec)
    S.check(not r['errors'], 'Excello girişi reddetti: %s' % r['errors'][:5])
    got = {c['addr']: tuple(c['v']) for c in r['dump']['cells']}
    nofile = {c['addr'] for c in r['dump']['cells'] if c.get('f') is not None and c.get('file') is None}   # Excel'in reddettiği biçim: değer olarak yazıldı
    sv = page.evaluate('() => XT.save("xlsx")')
    path = os.path.join(CIKTI, 'toplayici.xlsx'); open(path, 'wb').write(base64.b64decode(sv['b64']))
    wb = xl.Workbooks.Open(path, 0, True); xl.CalculateFull(); ws = wb.Worksheets('T')
    vals = com_retry(lambda: ws.Range('C1:C%d' % len(fs)).Value2)
    bad = []
    for i, f in enumerate(fs):
        a = 'C%d' % (i + 1); ev = com_value(vals[i][0]); xv = got.get(a, ('empty', None))
        if a in nofile:
            continue
        if not S.check(same(xv, ev), '%s: Excel %r / Excello %r' % (f, ev, xv)):
            bad.append(f)
    kapat(wb)
    # Excel'in reddettiği biçimler (ALTTOPLAM(9;5) gibi) formül olarak yazılırsa dosya HİÇ açılmaz: değer olarak yazılmalı
    S.check(len(nofile) > 0 and len(sv['valueOnly'] or []) == len(nofile), 'başvuru isteyen bağımsız değişken denetimi: %d / %r' % (len(nofile), sv['valueOnly']))
    print('  %d toplayıcı formülü (%d fonksiyon x durum) Excel\'le karşılaştırıldı, uyuşmayan: %d; Excel bu biçimi kabul etmediği için değer yazılan: %d'
          % (len(fs) - len(nofile), len(FNS), len(bad), len(nofile)))
    return bad


def main():
    S = Sayac()
    with app_page() as page:
        page.add_script_tag(path=os.path.join(KOK, 'tests', 'xlsx_harness.js'))
        with excel() as xl:
            run(page, xl, S)
    return S.ozet('xlsx_toplayici.py')


if __name__ == '__main__':
    sys.exit(main())
