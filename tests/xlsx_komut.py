# Komutla eklenen nesneler gerçek Excel'de: (a) grafik (sütun · dağılım / seri başına x · başka sayfadan), (b) görsel (png / jpeg,
# piksel · hücre · sığdır), (c) lookup canlı formülü (+ açılır liste), (d) link ile yazılmış bağlantı formülleri,
# (e) koşullu özet (ÇOKETOPLA / ÇOKEĞERORTALAMA hedef hücreye), (f) canlı renk kuralları (rule / live: koşullu biçim).
# Kitap xlsx'e kaydedilir -> zip denetlenir -> gerçek Excel'de ONARIMSIZ açılır -> formüller #AD? / hata vermez, canlıdır
# -> Excel'in kaydettiği dosya ve Excello'nun kendi dosyası uygulamada yeniden açılır: grafik / görsel / formül korunur.
# Kullanım: python tests/xlsx_komut.py   (tests/xlsx_excel.py de bunu çağırır)
import base64, os, re, sys, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from xlsx_ortak import kapat, excel, com_value, com_retry, repair_logs, app_page, Sayac, CIKTI, KOK

SPEC = {'name': 'komut_nesne', 'active': 0, 'sheets': [
    {'name': 'Sayfa1', 'cells': {
        'A1': 'Ürün', 'B1': 'Adet', 'C1': 'Fiyat', 'D1': 'Tutar',
        'A2': 'Kalem', 'B2': '10', 'C2': '12,5', 'D2': '=B2*C2',
        'A3': 'Defter', 'B3': '4', 'C3': '45', 'D3': '=B3*C3',
        'A4': 'Silgi', 'B4': '25', 'C4': '6', 'D4': '=B4*C4',
        'A5': 'Çanta', 'B5': '2', 'C5': '320', 'D5': '=B5*C5',
        'A6': 'Kalemlik', 'B6': '7', 'C6': '80', 'D6': '=B6*C6',
        'K1': 'Defter'}},
    {'name': 'Sayfa2', 'cells': {
        'A1': 'Ürün', 'B1': 'Fiyat', 'C1': 'Kategori',
        'A2': 'Kalem', 'B2': '12,5', 'C2': 'Kırtasiye',
        'A3': 'Defter', 'B3': '45', 'C3': 'Kırtasiye',
        'A4': 'Çanta', 'B4': '320', 'C4': 'Aksesuar',
        'A5': 'Şişe', 'B5': '150', 'C5': 'Mutfak'}},
    {'name': 'Ek Sayfa', 'cells': {'A1': 'Not', 'A2': 'boş'}},
]}
# (komut, seçenekler) — kullanıcının yazacağı biçimde
CMDS = [
    ('graph x Ürün y Tutar to F1 name Satış size 4x10', {}),
    ('graph F14 x Adet y Tutar color green x1 Fiyat y1 Adet color red scatter name Dağılım', {}),
    ('graph x Ürün y Fiyat from Sayfa2 to F28 pie name Fiyatlar', {}),
    ('add pic to N8 size 120x80 name Logo', {'img': 'png'}),
    ('add pic to N12 fit', {'img': 'jpeg'}),
    ('add pic to N14 size 2x3 name Hücre kaplayan', {'img': 'png', 'iw': 90, 'ih': 50}),
    ('lookup K1 in Sayfa2 get Fiyat, Kategori to L1 with list', {}),
    ('lookup K1 in Sayfa2 by Ürün get all to L3 name Fiyatı, Türü', {}),
    ('list Fiyat, Kategori from Sayfa2 if Ürün == K1 to L6 link', {}),
    ('list Ürün, Tutar to P link name Ü, T', {}),
    ('list Ürün choose 1,2 to Sayfa2!F2 link', {}),
    ('list Sayfa2!Fiyat if Ürün == "Çanta" to "Ek Sayfa"!C2 link', {}),
    ('lookup K1 in Sayfa2 get Kategori to "Ek Sayfa"!D2', {}),
    # (e) koşullu özet hedef hücreye: canlı ÇOKETOPLA / ÇOKEĞERORTALAMA (hücre ölçütlü)
    ('sum Tutar if Adet > 5 to "Ek Sayfa"!F2', {}),
    ('avg Fiyat if Ürün == K1 to "Ek Sayfa"!F3', {}),
    # (f) canlı renk kuralları: Excel koşullu biçimi olarak yazılır, geri okununca tür / alan / kaynak metni korunur
    ('rule Fiyat > 50 color red', {}),
    ('rule Ürün contains "Kal" text blue', {}),
    ('rule Ürün begins "De" color pink', {}),
    ('rule Adet top 2 color green', {}),
    ('rule Adet bottom 20 % color yellow', {}),
    ('rule Tutar above average bold', {}),
    ('rule Fiyat icons flags', {}),
    ('color orange if Adet > 20 live', {}),
    ('rule Kategori dup color yellow from Sayfa2', {}),
]
# Excello kural listesi (karşılaştırma için sade biçim)
CF_JS = '() => window.__wb.sheets.map(s => (s.cf || []).map(r => ({ type: r.type, range: r.range, pct: !!r.pct, set: r.set || null, period: r.period || null, src: r.src || null, live: !!r.live })))'
ERRS = ('#N/A', '#VALUE!', '#REF!', '#DIV/0!', '#NUM!', '#NAME?', '#NULL!')


def same(xv, ev):
    t1, v1 = xv; t2, v2 = ev
    if t1 == 'empty' and t2 == 'str' and v2 == '':
        return True
    if t1 == 'str' and v1 == '' and t2 == 'empty':
        return True
    if t1 != t2:
        return t1 == 'empty' and t2 == 'empty'
    if t1 == 'num':
        return abs(v1 - v2) <= 1e-9 * max(1.0, abs(v1), abs(v2))
    return v1 == v2


def open_in_excel(xl, path):
    before = repair_logs()
    try:
        wb = xl.Workbooks.Open(path, 0, True)
    except Exception as e:
        return None, 'açılmadı / onarım gerekti: %s' % (e,)
    new = repair_logs() - before
    if new:
        return wb, 'onarım günlüğü yazıldı: %s' % ', '.join(os.path.basename(x) for x in new)
    return wb, None


def strip_objs(objs):
    """karşılaştırma için: grafik tanımı + veri, görsel konumu / boyutu / açıklaması"""
    out = {}
    for s in objs:
        out[s['name']] = {
            'charts': [{k: c[k] for k in ('id', 'type', 'title', 'x', 'y', 'w', 'h', 'series', 'labels', 'values', 'xs', 'xy')} for c in s['charts']],
            'images': sorted(({k: m[k] for k in ('row', 'col', 'w', 'h', 'alt', 'ext', 'len')} for m in s['images']), key=lambda m: (m['row'], m['col'])),
            'stretch': sorted((m['row'], m['col'], m['stretch']) for m in s['images']),
            'dv': s['dv'],
        }
    return out


def run(page, xl, S):
    print('\n== 11) Komutla eklenen grafik / görsel / lookup / link: Excel\'de onarımsız açılış ve gidiş-dönüş')
    res = page.evaluate('spec => XT.build(spec)', SPEC)
    S.check(not res['errors'], 'kitap kurulamadı: %s' % res['errors'])
    for line, o in CMDS:
        r = page.evaluate('([l, o]) => XT.cmd(l, o)', [line, o])
        S.check(r['ok'], 'komut çalışmadı: %s -> %s' % (line, r.get('error')))
    # görseller arayüzde boyutlanmış gibi: N8 oranı korunan 200x60 kutu (64x40 görsel → ortada 96x60), N14 serbest oran (Shift) 180x50
    page.evaluate('''() => { const im = window.__wb.sheets[0].images, at = (r, c) => im.find(x => x.row === r && x.col === c);
        Object.assign(at(7, 13), { w: 200, h: 60 }); delete at(7, 13).stretch; Object.assign(at(13, 13), { w: 180, h: 50, stretch: 1 }); }''')
    dump = page.evaluate('() => XT.dump(window.__wb)')
    objs = page.evaluate('() => XT.objs()')
    o0 = strip_objs(objs)
    s1 = o0['Sayfa1']
    S.check(len(s1['charts']) == 3, 'Sayfa1 grafik sayısı %d (3 beklenir)' % len(s1['charts']))
    S.check(len(s1['images']) == 3, 'Sayfa1 görsel sayısı %d (3 beklenir)' % len(s1['images']))
    if len(s1['charts']) == 3:
        sc = s1['charts'][1]
        S.check(sc['type'] == 'scatter' and sc['xy'] and sc['xs'][0] == [10, 4, 25, 2, 7] and sc['xs'][1] == [12.5, 45, 6, 320, 80], 'dağılım: seri başına x %r' % (sc['xs'],))
        S.check(s1['charts'][2]['series'][0]['y'].get('sheet') == 'Sayfa2' and s1['charts'][2]['values'][0] == [12.5, 45, 320, 150], 'from Sayfa2 grafiği: %r' % (s1['charts'][2]['series'],))
    cf0 = page.evaluate(CF_JS)
    S.check(len(cf0[0]) == 8 and len(cf0[1]) == 1, 'kural sayısı Sayfa1 %d (8) · Sayfa2 %d (1): %r' % (len(cf0[0]), len(cf0[1]), cf0))
    S.check(all(r['live'] and r['src'] for sh in cf0 for r in sh), 'kuralın kaynak metni / canlı işareti yok: %r' % cf0)
    forms = [c for c in dump['cells'] if c.get('f') is not None]
    by = {(c['sheet'], c['addr']): c for c in dump['cells']}
    S.check(by[('Sayfa1', 'L1')]['f'] == 'IFERROR(INDEX(Sayfa2!B:B,IFERROR(MATCH($K$1,Sayfa2!A:A,0),IFERROR(MATCH(TRIM($K$1),Sayfa2!A:A,0),IFERROR(MATCH($K$1,Sayfa2!C:C,0),MATCH($K$1,Sayfa2!B:B,0))))),"")', 'lookup formülü: %r' % by[('Sayfa1', 'L1')].get('f'))
    S.check(by[('Sayfa1', 'L1')]['v'] == ['num', 45] and by[('Sayfa1', 'M1')]['v'] == ['str', 'Kırtasiye'], 'lookup değeri: %r %r' % (by[('Sayfa1', 'L1')]['v'], by[('Sayfa1', 'M1')]['v']))
    S.check(by[('Sayfa1', 'P2')].get('f') == 'A2' and by[('Sayfa1', 'Q3')].get('f') == 'D3', 'link (aynı sayfa): %r %r' % (by[('Sayfa1', 'P2')].get('f'), by[('Sayfa1', 'Q3')].get('f')))
    S.check(by[('Sayfa2', 'F2')].get('f') == 'Sayfa1!A2', 'link (başka sayfa): %r' % by[('Sayfa2', 'F2')].get('f'))
    S.check(by[('Ek Sayfa', 'C2')].get('f') == 'Sayfa2!B4', 'link (boşluklu sayfaya, önekli kaynak): %r' % by[('Ek Sayfa', 'C2')].get('f'))
    S.check('SUMIFS' in (by[('Ek Sayfa', 'F2')].get('f') or '') and by[('Ek Sayfa', 'F2')]['v'] == ['num', 125 + 150 + 560], 'koşullu toplam: %r %r' % (by[('Ek Sayfa', 'F2')].get('f'), by[('Ek Sayfa', 'F2')]['v']))
    S.check('AVERAGEIFS' in (by[('Ek Sayfa', 'F3')].get('f') or '') and by[('Ek Sayfa', 'F3')]['v'] == ['num', 45], 'hücre ölçütlü ortalama: %r %r' % (by[('Ek Sayfa', 'F3')].get('f'), by[('Ek Sayfa', 'F3')]['v']))
    sv = page.evaluate('() => XT.save("xlsx")')
    path = os.path.join(CIKTI, 'komut_nesne.xlsx')
    open(path, 'wb').write(base64.b64decode(sv['b64']))
    S.check(sv['valueOnly'] is None, 'değer olarak yazılan formül var: %s' % sv['valueOnly'])
    # --- zip: gömülü resimler ve formül metinleri
    z = zipfile.ZipFile(path); names = z.namelist()
    media = [n for n in names if n.startswith('xl/media/') and not n.endswith('/')]
    S.check(len(media) == 6, 'gömülü resim sayısı %d (3 grafik + 3 görsel = 6 beklenir): %s' % (len(media), media))
    S.check(any(n.endswith('.jpeg') or n.endswith('.jpg') for n in media) and any(n.endswith('.png') for n in media), 'png + jpeg uzantıları: %s' % media)
    for n in media:
        d = z.read(n)
        S.check(d[:8] == b'\x89PNG\r\n\x1a\n' if n.endswith('.png') else d[:3] == b'\xff\xd8\xff', '%s: resim imzası bozuk' % n)
    S.check(any(re.match(r'xl/drawings/drawing\d+\.xml$', n) for n in names), 'çizim (drawing) parçası yok')
    # --- (a-d) gerçek Excel
    wb, err = open_in_excel(xl, path)
    if not S.check(err is None, 'komut_nesne.xlsx Excel: %s' % err) and wb is None:
        return
    xl.CalculateFull()
    ws = wb.Worksheets('Sayfa1')
    # (f) koşullu biçimler Excel'de: kural sayısı ve Excel'in kendi boyadığı hücreler (DisplayFormat)
    for i, sn in ((0, 'Sayfa1'), (1, 'Sayfa2')):
        n_fc = com_retry(lambda: wb.Worksheets(sn).Cells.FormatConditions.Count)
        S.check(n_fc == len(cf0[i]), '%s Excel koşullu biçim sayısı %d, Excello %d' % (sn, n_fc, len(cf0[i])))
    try:
        red = [a for a in ('C2', 'C3', 'C4', 'C5', 'C6') if ws.Range(a).DisplayFormat.Interior.Color != 16777215]
        S.check('C5' in red and 'C6' in red and 'C2' not in red, "rule Fiyat > 50 Excel'de boyamadı: %r" % red)
        dup = [a for a in ('C2', 'C3', 'C4', 'C5') if wb.Worksheets('Sayfa2').Range(a).DisplayFormat.Interior.Color != 16777215]
        S.check(dup == ['C2', 'C3'], "rule Kategori dup Excel'de: %r" % dup)
    except Exception as e:
        S.check(False, 'DisplayFormat okunamadı: %s' % e)
    S.check([wb.Worksheets(i).Name for i in range(1, wb.Worksheets.Count + 1)][:3] == ['Sayfa1', 'Sayfa2', 'Ek Sayfa'], 'sayfa adları')
    n_sh = com_retry(lambda: ws.Shapes.Count)
    S.check(n_sh == 6, 'Excel Sayfa1 şekil sayısı %d (6 beklenir)' % n_sh)
    tl = sorted(ws.Shapes(i).TopLeftCell.Address for i in range(1, n_sh + 1))
    # grafik piksel konumludur (sonradan büyüyen satırlar hücresini kaydırır): beklenen hücre uygulamadaki güncel konumdan hesaplanır
    want = ['$' + re.sub(r'(\d+)', r'$\1', c['cell']) for c in objs[0]['charts']] + ['$N$8', '$N$12', '$N$14']
    S.check(objs[0]['charts'][0]['cell'] == 'F1', 'ilk grafik F1 hücresinde değil: %s' % objs[0]['charts'][0]['cell'])
    for a in want:
        S.check(a in tl, 'Excel\'de %s hücresinde nesne yok (olanlar: %s)' % (a, tl))
    for i in range(1, n_sh + 1):
        sh = ws.Shapes(i)
        S.check(sh.Type == 13, 'şekil %d resim değil (tür %s)' % (i, sh.Type))     # msoPicture
    # görsel Excel'de uygulamadaki görünümüyle: oranı korunan görsel gerilmez (kutu 200x60 → 96x60), serbest oranlı görsel kutusu kadar
    # (nokta = piksel x 0,75): N8 72x45 · N12 hücreye sığar 64x40 → 28,8x18 px = 21,6x13,5 · N14 gerili 180x50 px = 135x37,5
    for a, (ew, eh) in {'$N$8': (72.0, 45.0), '$N$12': (21.6, 13.5), '$N$14': (135.0, 37.5)}.items():
        hit = [ws.Shapes(i) for i in range(1, n_sh + 1) if ws.Shapes(i).TopLeftCell.Address == a]
        if S.check(len(hit) == 1, '%s hücresinde tek görsel bekleniyordu (%d)' % (a, len(hit))):
            S.check(abs(hit[0].Width - ew) <= 1.6 and abs(hit[0].Height - eh) <= 1.6, '%s görsel boyutu Excel %.1fx%.1f nk, beklenen %.1fx%.1f (oran bozulmamalı)' % (a, hit[0].Width, hit[0].Height, ew, eh))
        S.check(sh.Width > 10 and sh.Height > 10, 'şekil %d boyutu %sx%s' % (i, sh.Width, sh.Height))
    for c in forms:
        rg = com_retry(lambda: wb.Worksheets(c['sheet']).Range(c['addr'])); tag = '%s!%s' % (c['sheet'], c['addr'])
        ev = com_value(rg.Value2)
        S.check(bool(rg.HasFormula), tag + ': Excel\'de formül değil')
        S.check(ev[0] != 'err', '%s: Excel\'de hata %r — %r' % (tag, ev, rg.Formula2))
        S.check(same(tuple(c['v']), ev), '%s: Excel %r / Excello %r (%s)' % (tag, ev, c['v'], rg.Formula2))
        S.check(not re.search(r'[^\x00-\x7f]', re.sub(r'"[^"]*"|\'[^\']*\'!', '', c['file'] or '')), '%s: dosya formülü İngilizce değil %r' % (tag, c['file']))
    # canlılık: arama hücresi değişince lookup / link sonuçları Excel'de de değişir
    exp = {'Kalem': (12.5, 'Kırtasiye'), 'Çanta': (320.0, 'Aksesuar'), 'Şişe': (150.0, 'Mutfak')}
    xl.DisplayAlerts = False
    for key, (price, cat) in exp.items():
        ws.Range('K1').Value2 = key; xl.Calculate()
        S.check(com_value(ws.Range('L1').Value2) == ('num', price) and ws.Range('M1').Value2 == cat, 'lookup canlı değil: K1=%s -> %r %r' % (key, ws.Range('L1').Value2, ws.Range('M1').Value2))
        S.check(com_value(ws.Range('L4').Value2) == ('num', price) and ws.Range('M4').Value2 == cat, 'başlıklı lookup: K1=%s -> %r %r' % (key, ws.Range('L4').Value2, ws.Range('M4').Value2))
        S.check(com_value(ws.Range('L6').Value2) == ('num', price) and ws.Range('M6').Value2 == cat, 'if Ürün == K1 … link: K1=%s -> %r %r' % (key, ws.Range('L6').Value2, ws.Range('M6').Value2))
        S.check(wb.Worksheets('Ek Sayfa').Range('D2').Value2 == cat, 'başka sayfadaki lookup: %r' % wb.Worksheets('Ek Sayfa').Range('D2').Value2)
    ws.Range('K1').Value2 = 'Yok'; xl.Calculate()
    S.check(ws.Range('L1').Value2 == '', 'bulunamayınca boş olmalı: %r' % (ws.Range('L1').Value2,))
    ws.Range('K1').Value2 = 'Defter'; xl.Calculate()
    S.check(ws.Range('L3').Value2 == 'Fiyatı' and ws.Range('M3').Value2 == 'Türü', 'lookup başlıkları: %r %r' % (ws.Range('L3').Value2, ws.Range('M3').Value2))
    try:
        v = ws.Range('K1').Validation
        S.check(v.Type == 3 and 'Sayfa2' in (v.Formula1 or ''), 'with list: açılır liste kaynağı %r (tür %s)' % (v.Formula1, v.Type))
    except Exception as e:
        S.check(False, 'with list: veri doğrulama okunamadı: %s' % e)
    ws.Range('A2').Value2 = 'Kurşun Kalem'; ws.Range('B2').Value2 = 20; xl.Calculate()
    S.check(ws.Range('P2').Value2 == 'Kurşun Kalem' and com_value(ws.Range('Q2').Value2) == ('num', 250.0), 'link canlı değil: %r %r' % (ws.Range('P2').Value2, ws.Range('Q2').Value2))
    S.check(wb.Worksheets('Sayfa2').Range('F2').Value2 == 'Kurşun Kalem', 'başka sayfaya link canlı değil: %r' % wb.Worksheets('Sayfa2').Range('F2').Value2)
    ws.Range('A2').Value2 = 'Kalem'; ws.Range('B2').Value2 = 10; xl.Calculate()
    S.check(ws.Range('P1').Value2 == 'Ü' and ws.Range('Q1').Value2 == 'T', 'link başlıkları')
    # --- Excel'in kaydettiği dosya Excello'da
    out = os.path.join(CIKTI, 'komut_nesne_excel.xlsx')
    if os.path.exists(out):
        os.remove(out)
    wb.SaveAs(out, 51); kapat(wb)
    for label, p in (('Excel kaydı', out), ('Excello kaydı', path)):
        data = base64.b64encode(open(p, 'rb').read()).decode()
        r = page.evaluate('([d, n]) => XT.open(d, n)', [data, os.path.basename(p)])
        if not S.check(r['ok'], '%s Excello\'da açılamadı: %s' % (label, r.get('error'))):
            continue
        S.check(r['dump']['sheets'] == dump['sheets'], '%s: sayfalar %s (gizli üstveri sayfası görünmemeli)' % (label, r['dump']['sheets']))
        got = {(c['sheet'], c['addr']): c for c in r['dump']['cells']}
        for c in dump['cells']:
            g = got.get((c['sheet'], c['addr'])); tag = '%s: %s!%s' % (label, c['sheet'], c['addr'])
            if c['v'][0] == 'empty' and c.get('f') is None:
                continue
            if not S.check(g is not None, tag + ' kayboldu'):
                continue
            if c.get('f') is not None:
                S.check(g.get('f') == c['f'], '%s: formül %r -> %r' % (tag, c['f'], g.get('f')))
            S.check(same(tuple(c['v']), tuple(g['v'])), '%s: değer %r -> %r' % (tag, c['v'], g['v']))
        cf1 = page.evaluate(CF_JS)
        for i in (0, 1):
            a = [{k: r[k] for k in ('type', 'range', 'pct', 'set', 'src', 'live')} for r in cf0[i]]
            b = [{k: r[k] for k in ('type', 'range', 'pct', 'set', 'src', 'live')} for r in (cf1[i] if i < len(cf1) else [])]
            S.check(a == b, '%s: %s kuralları %r -> %r' % (label, dump['sheets'][i], a, b))
        o1 = strip_objs(page.evaluate('() => XT.objs()'))
        for sn in o0:
            a, b = o0[sn], o1.get(sn, {'charts': [], 'images': [], 'dv': []})
            S.check(len(b['charts']) == len(a['charts']), '%s: %s grafik sayısı %d -> %d' % (label, sn, len(a['charts']), len(b['charts'])))
            for ca, cb in zip(a['charts'], b['charts']):
                for k in ('id', 'type', 'title', 'x', 'y', 'w', 'h', 'series', 'labels', 'values', 'xs', 'xy'):
                    S.check(ca[k] == cb[k], '%s: %s grafik «%s» %s: %r -> %r' % (label, sn, ca['title'], k, ca[k], cb[k]))
            S.check(len(b['images']) == len(a['images']), '%s: %s görsel sayısı %d -> %d (grafik resmi görsel olarak geri gelmemeli)' % (label, sn, len(a['images']), len(b['images'])))
            for ma, mb in zip(a['images'], b['images']):
                S.check(a['stretch'] == b['stretch'], '%s: %s serbest oran (stretch) %r -> %r' % (label, sn, a['stretch'], b['stretch']))
                for k in ('row', 'col', 'w', 'h', 'alt', 'ext'):
                    S.check(ma[k] == mb[k], '%s: %s görsel %s%s %s: %r -> %r' % (label, sn, chr(65 + ma['col']), ma['row'] + 1, k, ma[k], mb[k]))
                S.check(mb['len'] > 200, '%s: %s görsel verisi boş' % (label, sn))
            if a['dv']:
                S.check(len(b['dv']) == len(a['dv']) and b['dv'][0]['type'] == 'list' and 'Sayfa2' in (b['dv'][0]['src'] or ''), '%s: %s açılır liste %r' % (label, sn, b['dv']))
        # yeniden açılan kitap yeniden kaydedilince de Excel'de onarımsız açılır (ikinci tur)
        if label == 'Excel kaydı':
            sv2 = page.evaluate('() => XT.save("xlsx")')
            p2 = os.path.join(CIKTI, 'komut_nesne_tur2.xlsx'); open(p2, 'wb').write(base64.b64decode(sv2['b64']))
            z2 = zipfile.ZipFile(p2); m2 = [n for n in z2.namelist() if n.startswith('xl/media/') and not n.endswith('/')]
            S.check(len(m2) == 6, 'ikinci tur gömülü resim sayısı %d (6 beklenir; grafik resmi çoğalmamalı)' % len(m2))
            wb2, err2 = open_in_excel(xl, p2)
            S.check(err2 is None, 'ikinci tur Excel: %s' % err2)
            if wb2 is not None:
                xl.CalculateFull()
                S.check(com_retry(lambda: wb2.Worksheets('Sayfa1').Shapes.Count) == 6, 'ikinci tur şekil sayısı %s' % wb2.Worksheets('Sayfa1').Shapes.Count)
                S.check(com_value(wb2.Worksheets('Sayfa1').Range('L1').Value2) == ('num', 45.0), 'ikinci tur lookup değeri %r' % (wb2.Worksheets('Sayfa1').Range('L1').Value2,))
                kapat(wb2)
    # Excel'de eklenmiş görsel (üstverisiz, başka programın dosyası): tek hücreye sıkışmaz, dosyadaki kutusuyla (gerili) gelir
    png = os.path.join(CIKTI, 'komut_gorsel.png')
    open(png, 'wb').write(next(z.read(n) for n in media if n.endswith('.png')))
    wb3 = xl.Workbooks.Add(); ws3 = wb3.Worksheets(1); ws3.Range('A1').Value2 = 'x'
    ws3.Shapes.AddPicture(png, False, True, 120, 45, 150, 60)
    cell3 = ws3.Shapes(1).TopLeftCell.Address.replace('$', '')
    p3 = os.path.join(CIKTI, 'komut_excel_gorsel.xlsx')
    if os.path.exists(p3):
        os.remove(p3)
    wb3.SaveAs(p3, 51); kapat(wb3)
    r = page.evaluate('([d, n]) => XT.open(d, n)', [base64.b64encode(open(p3, 'rb').read()).decode(), 'komut_excel_gorsel.xlsx'])
    if S.check(r['ok'], 'Excel\'in görselli dosyası açılamadı: %s' % r.get('error')):
        im = page.evaluate('() => XT.objs()')[0]['images']
        if S.check(len(im) == 1, 'Excel görseli sayısı %d' % len(im)):
            m = im[0]
            S.check('%s%d' % (chr(65 + m['col']), m['row'] + 1) == cell3, 'Excel görseli hücresi %s%d, Excel %s' % (chr(65 + m['col']), m['row'] + 1, cell3))
            S.check(m['stretch'] and m['w'] and m['h'] and 150 <= m['w'] <= 330 and 60 <= m['h'] <= 130, 'Excel görseli kutusuyla gelmedi: %r' % {k: m[k] for k in ('w', 'h', 'stretch')})
    print('  %d komut, %d formül hücresi, 3 grafik + 3 görsel denetlendi' % (len(CMDS), len(forms)))


# (g) sayfalar arası CANLI LİSTE (list … to Sayfa2!A1 live: hedefte tek dinamik dizi formülü) + kuralı başka sayfalara uyarlama (rule … in … as …)
SPEC_LIVE = {'name': 'canli_liste', 'active': 0, 'sheets': [
    {'name': 'Sayfa1', 'cells': {
        'A1': 'Müşteri', 'B1': 'Adet', 'C1': 'Fiyat', 'D1': 'Tutar',
        'A2': 'Ali', 'B2': '10', 'C2': '500', 'D2': '=B2*C2',
        'A3': 'Veli', 'B3': '2', 'C3': '300', 'D3': '=B3*C3',
        'A4': 'Ayşe', 'B4': '8', 'C4': '700', 'D4': '=B4*C4',
        'A5': 'Can', 'B5': '1', 'C5': '9000', 'D5': '=B5*C5',
        'A6': 'Ece', 'B6': '3', 'C6': '200', 'D6': '=B6*C6'}},
    {'name': 'Sayfa2', 'cells': {}},
    {'name': 'Sayfa3', 'cells': {'A1': 'Ürün', 'B1': 'Bedel', 'A2': 'X', 'B2': '5000', 'A3': 'Y', 'B3': '100', 'A4': 'Z', 'B4': '3500'}},
]}
CMDS_LIVE = [
    'list Müşteri, Tutar if Tutar > 4000 to Sayfa2!A1 name Müşteri, Tutar live',
    'list Müşteri, Fiyat sort Fiyat desc to Sayfa2!D1 name Müşteri, Fiyat live',
    'list Müşteri top 2 Tutar to Sayfa2!G1 live',
    'rule Fiyat > 3000 color red in Sayfa1, Sayfa3 as Bedel',
]
LIVES_JS = '() => window.__wb.sheets.map(s => (s.lives || []).map(L => ({ r: L.r, c: L.c, src: L.src, cmd: L.cmd })))'


def col_vals(ws, letter, r1, r2):
    out = []
    for r in range(r1, r2 + 1):
        t, v = com_value(ws.Range('%s%d' % (letter, r)).Value2)
        out.append(None if t == 'empty' or v == '' else v)
    return out


def run_live(page, xl, S):
    print("\n== 11b) Canlı liste (sayfalar arası) + başka sayfaya kural: Excel'de onarımsız, canlı, gidiş-dönüş")
    res = page.evaluate('spec => XT.build(spec)', SPEC_LIVE)
    S.check(not res['errors'], 'kitap kurulamadı: %s' % res['errors'])
    for line in CMDS_LIVE:
        r = page.evaluate('([l, o]) => XT.cmd(l, o)', [line, {}])
        S.check(r['ok'], 'komut çalışmadı: %s -> %s' % (line, r.get('error')))
    dump = page.evaluate('() => XT.dump(window.__wb)')
    lv0 = page.evaluate(LIVES_JS); cf0 = page.evaluate(CF_JS)
    S.check(len(lv0[1]) == 3, 'Sayfa2 canlı liste sayısı %d (3)' % len(lv0[1]))
    S.check(len(cf0[0]) == 1 and len(cf0[2]) == 1 and cf0[2][0]['range']['c1'] == 1, 'çok sayfalı kural: %r' % cf0)
    by = {(c['sheet'], c['addr']): c for c in dump['cells']}
    S.check('FILTER' in (by[('Sayfa2', 'A2')].get('f') or ''), 'canlı liste formülü: %r' % by.get(('Sayfa2', 'A2')))
    S.check([by.get(('Sayfa2', 'A%d' % r), {}).get('v') for r in (2, 3, 4)] == [['str', 'Ali'], ['str', 'Ayşe'], ['str', 'Can']], 'canlı liste değeri (Excello)')
    sv = page.evaluate('() => XT.save("xlsx")')
    path = os.path.join(CIKTI, 'canli_liste.xlsx'); open(path, 'wb').write(base64.b64decode(sv['b64']))
    S.check(sv['valueOnly'] is None, 'değer olarak yazılan formül var: %s' % sv['valueOnly'])
    wb, err = open_in_excel(xl, path)
    if not S.check(err is None, 'canli_liste.xlsx Excel: %s' % err) and wb is None:
        return
    xl.CalculateFull()
    w1, w2, w3 = wb.Worksheets('Sayfa1'), wb.Worksheets('Sayfa2'), wb.Worksheets('Sayfa3')
    for a in ('A2', 'D2', 'G1'):
        rg = w2.Range(a)
        S.check(bool(rg.HasFormula) and bool(rg.HasSpill), "Sayfa2!%s Excel'de taşan formül değil: %r" % (a, rg.Formula2))
        S.check(com_value(rg.Value2)[0] != 'err', "Sayfa2!%s Excel'de hata: %r" % (a, rg.Formula2))
    # Excel değerleri Excello ile aynı (taşan hücreler dahil)
    for c in dump['cells']:
        if c['sheet'] != 'Sayfa2':
            continue
        ev = com_value(w2.Range(c['addr']).Value2)
        S.check(same(tuple(c['v']), ev), 'Sayfa2!%s: Excel %r / Excello %r' % (c['addr'], ev, c['v']))
    # canlılık Excel'de: kaynak değişince listeler değişir
    xl.DisplayAlerts = False
    w1.Range('B3').Value2 = 20; xl.Calculate()                     # Veli 20*300 = 6000 > 4000 → listeye girer
    S.check(col_vals(w2, 'A', 2, 6) == ['Ali', 'Veli', 'Ayşe', 'Can', None], "Excel'de canlı liste güncellenmedi: %r" % col_vals(w2, 'A', 2, 6))
    w1.Range('C6').Value2 = 9999; xl.Calculate()                   # Ece en pahalı → sıralı listenin başına
    S.check(col_vals(w2, 'D', 2, 3) == ['Ece', 'Can'], "Excel'de sıralı canlı liste: %r" % col_vals(w2, 'D', 2, 3))
    try:
        S.check(com_retry(lambda: w3.Cells.FormatConditions.Count) == 1, 'Sayfa3 koşullu biçim sayısı')
        red = [a for a in ('B2', 'B3', 'B4') if w3.Range(a).DisplayFormat.Interior.Color != 16777215]
        S.check(red == ['B2', 'B4'], "Sayfa3 kuralı (as Bedel) Excel'de: %r" % red)
    except Exception as e:
        S.check(False, 'DisplayFormat okunamadı: %s' % e)
    w1.Range('B3').Value2 = 2; w1.Range('C6').Value2 = 200; xl.Calculate()
    out = os.path.join(CIKTI, 'canli_liste_excel.xlsx')
    if os.path.exists(out):
        os.remove(out)
    wb.SaveAs(out, 51); kapat(wb)
    for label, p in (('Excel kaydı', out), ('Excello kaydı', path)):
        r = page.evaluate('([d, n]) => XT.open(d, n)', [base64.b64encode(open(p, 'rb').read()).decode(), os.path.basename(p)])
        if not S.check(r['ok'], "%s Excello'da açılamadı: %s" % (label, r.get('error'))):
            continue
        got = {(c['sheet'], c['addr']): c for c in r['dump']['cells']}
        for a in ('A2', 'D2', 'G1'):
            S.check(got.get(('Sayfa2', a), {}).get('f') == by[('Sayfa2', a)]['f'], '%s: Sayfa2!%s formülü %r' % (label, a, got.get(('Sayfa2', a), {}).get('f')))
        S.check(page.evaluate(LIVES_JS) == lv0, '%s: canlı liste kayıtları %r' % (label, page.evaluate(LIVES_JS)))
        st = page.evaluate('() => XCMD.allLives(window.__wb).map(x => XCMD.liveState(window.__wb, x.ti, x.L))')
        S.check(all(x.startswith('canlı') for x in st), '%s: canlı liste durumu %r' % (label, st))
        # Excello'da da canlı: kaynağa satır eklenince formül yeniden kurulur
        page.evaluate("() => { const wb = window.__wb; wb.begin(); wb.setCell(0, 6, 0, { v: 'Yeni' }); wb.setCell(0, 6, 1, { v: 1 }); wb.setCell(0, 6, 2, { v: 8000 }); wb.setCell(0, 6, 3, { f: 'B7*C7', v: null }); wb.end(); }")
        S.check(page.evaluate('() => window.__wb.display(1, 4, 0)') == 'Yeni', '%s: yeni kaynak satırı listeye gelmedi' % label)
    print('  %d komut, 3 canlı liste + 2 sayfalı kural denetlendi' % len(CMDS_LIVE))


def main():
    S = Sayac()
    with app_page() as page:
        page.add_script_tag(path=os.path.join(KOK, 'tests', 'xlsx_harness.js'))
        with excel() as xl:
            run(page, xl, S)
            run_live(page, xl, S)
        if page.errs:
            S.check(False, 'sayfa hataları: %s' % page.errs[:5])
    return S.ozet('xlsx_komut.py')


if __name__ == '__main__':
    sys.exit(main())
