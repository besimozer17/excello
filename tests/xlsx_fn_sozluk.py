# Gerçek (Türkçe) Excel'den İngilizce -> Türkçe fonksiyon sözlüğü üretir.
# Her İngilizce ad hücreye .Formula2 ile yazılır, .Formula2Local'dan Excel'in kendi Türkçe adı okunur.
# Çıktı: tests/cikti/excel_fn_sozluk.json  (+ formula.js'e gömülecek sıkıştırılmış metin: excel_fn_sozluk.txt)
# Kullanım: python tests/xlsx_fn_sozluk.py
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from xlsx_ortak import excel, com_value, CIKTI, KOK

# BIFF tablosundaki çalışma sayfası fonksiyonları (vendor/xlsx.full.min.js'teki Ftab; makro/XLM adları Excel'de reddedilir, elenir)
def biff_names():
    s = open(os.path.join(KOK, 'vendor', 'xlsx.full.min.js'), encoding='utf-8').read()
    i = s.index('0:"COUNT",1:"IF"'); j = s.index('}', i)
    return [m for m in re.findall(r'\d+:"([^"]+)"', s[i:j]) if m not in ('User', 'SHEETJS')]

# Excel 2010+ (_xlfn.) ve 365 (dinamik dizi) fonksiyonları
FUTURE = '''ACOT ACOTH AGGREGATE ARABIC BASE BETA.DIST BETA.INV BINOM.DIST BINOM.DIST.RANGE BINOM.INV BITAND BITLSHIFT BITOR BITRSHIFT BITXOR
CEILING.MATH CEILING.PRECISE CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST COMBINA CONCAT CONFIDENCE.NORM CONFIDENCE.T COT COTH
COVARIANCE.P COVARIANCE.S CSC CSCH DAYS DECIMAL ECMA.CEILING ERF.PRECISE ERFC.PRECISE EXPON.DIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FILTERXML
FLOOR.MATH FLOOR.PRECISE FORECAST.ETS FORECAST.ETS.CONFINT FORECAST.ETS.SEASONALITY FORECAST.ETS.STAT FORECAST.LINEAR FORMULATEXT GAMMA GAMMA.DIST
GAMMA.INV GAMMALN.PRECISE GAUSS HYPGEOM.DIST IFNA IFS IMCOSH IMCOT IMCSC IMCSCH IMSEC IMSECH IMSINH IMTAN ISFORMULA ISO.CEILING ISOWEEKNUM
LOGNORM.DIST LOGNORM.INV MAXIFS MINIFS MODE.MULT MODE.SNGL MUNIT NEGBINOM.DIST NETWORKDAYS.INTL NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV
NUMBERVALUE PDURATION PERCENTILE.EXC PERCENTILE.INC PERCENTRANK.EXC PERCENTRANK.INC PERMUTATIONA PHI POISSON.DIST QUARTILE.EXC QUARTILE.INC
QUERYSTRING RANK.AVG RANK.EQ RRI SEC SECH SHEET SHEETS SKEW.P STDEV.P STDEV.S SWITCH T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TEXTJOIN
UNICHAR UNICODE VAR.P VAR.S WEBSERVICE WEIBULL.DIST WORKDAY.INTL XOR Z.TEST ENCODEURL CONCAT
FILTER SORT SORTBY UNIQUE SEQUENCE RANDARRAY XLOOKUP XMATCH LET LAMBDA TEXTBEFORE TEXTAFTER TEXTSPLIT VSTACK HSTACK TAKE DROP CHOOSECOLS CHOOSEROWS
TOCOL TOROW WRAPCOLS WRAPROWS EXPAND ARRAYTOTEXT VALUETOTEXT BYROW BYCOL MAP REDUCE SCAN MAKEARRAY ISOMITTED IMAGE GROUPBY PIVOTBY PERCENTOF
REGEXTEST REGEXEXTRACT REGEXREPLACE TRIMRANGE STOCKHISTORY FIELDVALUE TRANSLATE DETECTLANGUAGE COPILOT
CHIDIST CHIINV CHITEST BETADIST BETAINV BINOMDIST CRITBINOM EXPONDIST FDIST FINV FTEST GAMMADIST GAMMAINV HYPGEOMDIST LOGINV LOGNORMDIST
NEGBINOMDIST NORMDIST NORMINV NORMSDIST NORMSINV POISSON TDIST TINV TTEST WEIBULL ZTEST CONFIDENCE COVAR MODE PERCENTILE PERCENTRANK QUARTILE RANK
STDEV STDEVP VAR VARP FLOOR CEILING FORECAST'''.split()

SPECIAL = {
    'LET': '=LET(x,1,x)', 'LAMBDA': '=LAMBDA(x,x)(1)', 'BYROW': '=BYROW(1,LAMBDA(x,x))', 'BYCOL': '=BYCOL(1,LAMBDA(x,x))',
    'MAP': '=MAP(1,LAMBDA(x,x))', 'REDUCE': '=REDUCE(0,1,LAMBDA(a,x,a+x))', 'SCAN': '=SCAN(0,1,LAMBDA(a,x,a+x))',
    'MAKEARRAY': '=MAKEARRAY(1,1,LAMBDA(r,c,r))', 'ISOMITTED': '=LAMBDA(x,ISOMITTED(x))(1)',
    'GROUPBY': '=GROUPBY(1,1,SUM)', 'PIVOTBY': '=PIVOTBY(1,1,1,SUM)',
}


def all_names():
    names = []
    for n in biff_names() + FUTURE:
        if n not in names:
            names.append(n)
    return names


def probe(xl, names, extras=False):
    """Her İngilizce adı Excel'e yazıp Türkçe adını okur. {ad: {ok, tr, form, local, val, name_err}}"""
    out = {}; extra = {}
    wb = xl.Workbooks.Add(); ws = wb.Worksheets(1); c = ws.Range('B2')
    def put(f):
        c.Formula2 = f
        return c.Formula2Local
    if extras:
        for e in ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A', '#GETTING_DATA']:
            try:
                extra[e] = put('=' + e)[1:]
            except Exception:
                extra[e] = None
        extra['TRUE'] = put('=TRUE')[1:]; extra['FALSE'] = put('=FALSE')[1:]
        # #SPILL! / #CALC! sabit olarak yazılamıyor: oluşturup ekrandaki metnini oku
        ws.Range('D3').Value2 = 'x'; ws.Range('D2').Formula2 = '=SEQUENCE(2)'; ws.Range('D2').ColumnWidth = 30; extra['#SPILL!'] = ws.Range('D2').Text
        ws.Range('E2').Formula2 = '=FILTER(F1:F2,F1:F2=99)'; ws.Range('E2').ColumnWidth = 30; extra['#CALC!'] = ws.Range('E2').Text
        ws.Range('D2:E3').Clear()
    FN_RE = r'([^\s=(){};,\\+\-*/^&<>"]+)\('
    for n in names:
        forms = [SPECIAL[n]] if n in SPECIAL else (['=%s(%s)' % (n, ','.join(['1'] * k)) for k in range(0, 9)]
                                                   + ['=%s(%s)' % (n, ','.join(['A1:A2'] * k)) for k in range(1, 9)]
                                                   + ['=%s(%s)' % (n, ','.join(['1'] + ['A1:A2'] * (k - 1))) for k in range(2, 9)])
        got = None
        for f in forms:
            try:
                got = (f, put(f)); break
            except Exception:
                continue
        if not got:
            out[n] = {'ok': False}
            continue
        f, loc = got
        en_list = re.findall(FN_RE, f); tr_list = re.findall(FN_RE, loc)
        tr = tr_list[en_list.index(n)] if n in en_list and len(en_list) == len(tr_list) else n
        t, v = com_value(c.Value2)
        out[n] = {'ok': True, 'tr': tr, 'form': f, 'local': loc, 'val': v if t != 'num' else round(v, 6), 'name_err': (t == 'err' and v == '#NAME?')}
    wb.Close(False)
    return out, extra


def main():
    names = all_names()
    with excel() as xl:
        out, extra = probe(xl, names, extras=True)
    res = {'functions': out, 'errors_bools': extra}
    with open(os.path.join(CIKTI, 'excel_fn_sozluk.json'), 'w', encoding='utf-8') as fh:
        json.dump(res, fh, ensure_ascii=False, indent=1)
    good = {k: v['tr'] for k, v in out.items() if v.get('ok') and not v.get('name_err')}
    print('Denenen:', len(names), ' Excel tanıdı:', len(good), ' Türkçe adı farklı:', sum(1 for k, v in good.items() if v != k))
    print('Tanınmayan/geçersiz (XLM makro adları vb.):', ' '.join(k for k, v in out.items() if not v.get('ok') or v.get('name_err')))
    print('Hata/mantıksal:', extra)
    txt = '|'.join('%s=%s' % (k, v) if v != k else k for k, v in sorted(good.items()))
    open(os.path.join(CIKTI, 'excel_fn_sozluk.txt'), 'w', encoding='utf-8').write(txt)
    print('Sözlük metni: tests/cikti/excel_fn_sozluk.txt (js/formula.js içindeki XL_FN_TR ile aynı olmalı)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
