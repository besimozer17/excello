# -*- coding: utf-8 -*-
"""Kutu görünümü (js/blok.js renderSteps + G.XCMD.cmdSlots) uçtan uca testleri — Playwright, index.html ve klasik.html.

Çalıştırma:  python tests/e2e_kutu.py      (sonunda "N geçti, M kaldı"; hata varsa çıkış kodu 1)
Uygulamanın kendi blok şeridi kullanılır (çubuk girdisinin _xb'si). Kitap testte kurulur:
  Arama: Ara | Ürün | Fiyat | Kod  (A2 = K3, B2:D2 boş)      Veri: Kod | Ürün | Fiyat (4 satır)
Ekran görüntüleri: tests/cikti/kutu_*.png
"""
import os, sys, time, traceback

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from e2e_ortak import start_server, stop_server, launch, CONTEXT_OPTS, serve_from_disk, goto_ready, ROOT   # ortak altyapı

OUT = os.path.join(ROOT, 'tests', 'cikti')
os.makedirs(OUT, exist_ok=True)
RESULTS = []

BOOK_JS = """() => { const M = XM, wb = new M.Workbook(); wb.sheets = [];
  const add = (name, rows) => { const sh = new M.Sheet(name); rows.forEach((row, r) => row.forEach((v, c) => { if (v != null) sh.cells.set(M.key(r, c), { v, f: null, s: null }); })); wb.sheets.push(sh); };
  add('Arama', [['Ara', 'Ürün', 'Fiyat', 'Kod'], ['K3', null, null, null]]);
  add('Veri', [['Kod', 'Ürün', 'Fiyat'], ['K1', 'Kalem', 10], ['K2', 'Silgi', 5], ['K3', 'Defter', 25], ['K4', 'Cetvel', 7]]);
  wb.recalc(); wb.format = 'xlsx'; wb.name = 'Kutu testi'; app.attach(wb); return wb.sheets.length; }"""


def ok(c, msg='beklenen koşul sağlanmadı'):
    if not c:
        raise AssertionError(msg)


def eq(a, b, msg=''):
    if a != b:
        raise AssertionError(f'{msg} beklenen {b!r}, gelen {a!r}')


class Page:
    def __init__(self, browser, base, view, size=(1400, 900), touch=False):
        self.view = view
        path, ready, self.sel = {
            'modern': ('/index.html', "window.app && app.wb && document.querySelector('.xp-cinp') && document.querySelector('.xp-cinp')._xb", '.xp-cinp'),
            'klasik': ('/klasik.html', "window.app && app.wb && app.host && document.querySelector('#fInput')._xb", '#fInput')}[view]
        self.touch = touch
        extra = {'has_touch': True, 'is_mobile': True} if touch else {}
        self.ctx = browser.new_context(viewport={'width': size[0], 'height': size[1]}, locale='tr-TR', **extra, **CONTEXT_OPTS)
        serve_from_disk(self.ctx, base)
        self.pg = self.ctx.new_page()
        self.errs = []
        self._sink = None
        self.pg.on('pageerror', lambda e: self._err('pageerror: ' + str(e)))
        self.pg.on('console', lambda m: self._err('console.error: ' + m.text) if m.type == 'error' else None)
        self.errs.extend(goto_ready(self.pg, base + path, ready, lambda b: setattr(self, '_sink', b)))
        self._sink = None
        self.pg.evaluate(BOOK_JS)
        self.pg.wait_for_timeout(300)

    def _err(self, t):
        (self._sink if self._sink is not None else self.errs).append(t)

    def close(self):
        try:
            self.ctx.close()
        except Exception:
            pass

    def js(self, expr, arg=None):
        return self.pg.evaluate(expr, arg)

    def st(self):
        return self.js(f"document.querySelector('{self.sel}')._xb.state()")

    def bar(self):
        return self.js(f"document.querySelector('{self.sel}').value")

    def kutu(self):
        return self.st()['kutu']

    def items(self, k):
        s = [x for x in self.kutu()['slots'] if x['k'] == k]
        return s[0]['items'] if s else None

    def act(self):
        return self.js("(() => { const a = document.activeElement; return a && a.classList.contains('xk-in') ? a.dataset.k + ':' + a.dataset.i : (a ? a.tagName + '.' + a.className : null); })()")

    def type_bar(self, text):
        self.pg.click(self.sel)
        self.pg.keyboard.press('Control+A')
        if text:
            self.pg.keyboard.type(text, delay=4)
        else:
            self.pg.keyboard.press('Delete')
        self.pg.wait_for_timeout(350)

    def focus_kutu(self, k, i=0):
        self.pg.locator(f'.xk-in[data-k="{k}"][data-i="{i}"]').click()
        self.pg.wait_for_timeout(120)

    def add_opt(self, k):
        self.pg.locator(f'.xk-add[data-k="{k}"]').click()
        self.pg.wait_for_timeout(150)

    # ---- tablo noktaları ----
    def td(self, r, c):
        if self.view == 'modern':
            box = self.pg.locator(f'.m-t tbody td[data-r="{r}"][data-c="{c}"]').bounding_box()
            return [box['x'] + box['width'] / 2, box['y'] + box['height'] / 2]
        return self.js('''([r,c]) => { const g = app.grid; g.scrollTo(r, c); g.geo(); const q = g.cellRect(r, c); const b = g.wrap.getBoundingClientRect();
                          return [b.left + q.x + Math.min(q.w / 2, 28), b.top + q.y + q.h / 2]; }''', [r, c])

    def th(self, c):
        if self.view == 'modern':
            box = self.pg.locator(f'.m-t th[data-col="{c}"] .m-th-t').bounding_box()
            return [box['x'] + box['width'] / 2, box['y'] + box['height'] / 2]
        return self.js('''c => { const g = app.grid; g.scrollTo(0, c); g.geo(); const b = g.wrap.getBoundingClientRect();
                          return [b.left + g.xOf(c) + g.cw(c) / 2, b.top + g.hh() / 2]; }''', c)

    def click(self, xy, wait=250):
        self.pg.mouse.click(xy[0], xy[1])
        self.pg.wait_for_timeout(wait)

    def drag(self, a, b):
        self.pg.mouse.move(a[0], a[1]); self.pg.mouse.down()
        for k in range(1, 6):
            self.pg.mouse.move(a[0] + (b[0] - a[0]) * k / 5, a[1] + (b[1] - a[1]) * k / 5); self.pg.wait_for_timeout(30)
        self.pg.mouse.up(); self.pg.wait_for_timeout(250)

    def tab(self, name):
        if self.view == 'modern':
            self.pg.locator('.m-tab', has_text=name).first.click()
        else:
            self.pg.locator('.stab', has_text=name).first.click()
        self.pg.wait_for_timeout(300)

    def shot(self, name):
        self.pg.screenshot(path=os.path.join(OUT, f'kutu_{name}.png'))


def run(name, fn, *a):
    t0 = time.time()
    try:
        fn(*a)
        RESULTS.append((name, True, ''))
        print(f'  ✓ {name}  ({time.time() - t0:.1f} sn)')
    except Exception as e:
        RESULTS.append((name, False, str(e)))
        print(f'  ✗ {name}: {e}')
        traceback.print_exc(limit=2)


# --------------------------------------------------------------- modern: lookup kutu kutu, tablodan tıklayarak
def t_modern_lookup(P):
    pg = P.pg
    P.type_bar('lookup ')
    s = P.st(); ok(s['open'], 'blok şeridi açılmadı'); k = s['kutu']
    eq([k['cmd'], k['next']], ['lookup', 'main'], 'kutular')
    ok(pg.locator('.xk-slot.xk-next[data-k="main"]').count() == 1, 'sıradaki zorunlu vurgulu değil')
    ok(pg.locator('.xk-add[data-k="by"]').count() == 1 and pg.locator('.xk-add[data-k="withlist"]').count() == 1, 'isteğe bağlı + düğmeleri')
    P.shot('modern_1_bos')
    # tablo, kutu etkin değilken her zamanki gibi: hücreye tıklamak seçer (kutu dolmaz)
    P.focus_kutu('main')
    ok(P.js("document.body.classList.contains('xk-picking') && document.querySelector('.xk-tip').classList.contains('show')"), 'tablodan seçim ipucu')
    P.click(P.td(1, 0))
    eq(P.bar().strip(), 'lookup A2', 'arama hücresi tıklayınca')
    eq(P.act(), 'main:0', 'odak kutuda kalmalı')
    # in: başka sayfaya geç, hücreye tıkla → sayfa adı; çubuktaki komut sayfa değişince bozulmaz
    P.add_opt('in'); eq(P.act(), 'in:0', '+ in kutusu odakta')
    P.tab('Veri')
    eq(P.bar().strip(), 'lookup A2', 'sayfa değişince komut korunmalı')
    P.click(P.td(2, 1))
    eq(P.items('in'), ['Veri'], 'in kutusu')
    # get: iki başlığa tıkla → iki öğe; ＋ ile üçüncü kutu yazılır
    P.focus_kutu('get')
    P.click(P.th(1)); P.click(P.th(2))
    eq(P.items('get'), ['Ürün', 'Fiyat'], 'get iki tık')
    eq(P.act(), 'get:1', 'odak yeni öğede')
    pg.locator('.xk-slot[data-k="get"] .xk-plus').click(); pg.wait_for_timeout(150)
    eq(P.act(), 'get:2', '＋ yeni kutuya odaklanır')
    pg.keyboard.type('Kod', delay=20); pg.wait_for_timeout(250)
    eq(P.items('get'), ['Ürün', 'Fiyat', 'Kod'], 'üçüncü kutu yazılarak')
    # to: komutun sayfasına dön, üç hücreye tıkla (her tık yeni hedef)
    P.add_opt('to'); P.tab('Arama')
    for c in (1, 2, 3):
        P.click(P.td(1, c))
    eq(P.items('to'), ['B2', 'C2', 'D2'], 'to hücreleri (aynı sayfa: önek yok)')
    eq(P.bar().strip(), 'lookup A2 get Ürün, Fiyat, Kod to B2 and C2 and D2 in Veri', 'çubuk metni')
    ok(P.kutu()['ready'] and pg.locator('.xk-run.xk-ready').count() == 1, 'hazır: Çalıştır belirgin')
    P.shot('modern_2_dolu')
    # kutu etkin değilken (Esc) tablo eski davranışında: hücreye tık kutuyu değiştirmez
    pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
    ok(not P.js("document.body.classList.contains('xk-picking')"), 'Esc: seçim kipi kapanır')
    # Çalıştır → ön izleme → onay → hücrelerde formül
    P.focus_kutu('main')
    pg.keyboard.press('Enter'); pg.wait_for_timeout(200)   # bütün zorunlular dolu: Enter çalıştırır
    pg.wait_for_selector('.dlg.xp-prevdlg', state='visible', timeout=6000)
    pg.click('.dlg.xp-prevdlg .dlg-foot .btn.primary')
    pg.wait_for_selector('.dlg.xp-prevdlg', state='detached', timeout=6000); pg.wait_for_timeout(300)
    got = P.js("[1, 2, 3].map(c => [app.wb.value(0, 1, c), !!(app.wb.cell(0, 1, c) || {}).f])")
    eq(got, [['Defter', True], [25, True], ['K3', True]], 'hücrelerde formül + sonuç')
    P.shot('modern_3_sonuc')


def t_modern_keys(P):
    """klavye: Tab / Enter sıradaki boş zorunlu kutu, yazınca anında metin, Ctrl+Z geri alır, Backspace boş kutuyu kapatır; komut seçici"""
    pg = P.pg
    P.type_bar('')
    P.js(f"document.querySelector('{P.sel}')._xb.open()"); pg.wait_for_timeout(250)
    ok(pg.locator('.xk-ch[data-cmd="lookup"]').count() == 1 and pg.locator('.xk-ch[data-cmd="fx"]').count() == 1, 'boş çubukta komut seçici')
    pg.locator('.xk-ch[data-cmd="list"]').click(); pg.wait_for_timeout(250)
    ok(pg.locator('.xk-in[data-k="main"]').count() == 1, 'list: isteğe bağlı sütun kutusu da görünür')
    eq(P.bar(), 'list ', 'komut seçilince yazılır'); eq(P.kutu()['cmd'], 'list')
    P.focus_kutu('main'); pg.keyboard.type('Ürün', delay=15); pg.wait_for_timeout(200)
    eq(P.bar().strip(), 'list Ürün', 'yazınca anında')
    eq(P.act(), 'main:0', 'yazarken odak kutuda')
    pg.keyboard.type(', Fiyat', delay=15); pg.wait_for_timeout(250)
    eq(P.items('main'), ['Ürün', 'Fiyat'], 'virgül: iki öğe')
    P.add_opt('to'); pg.keyboard.type('K1', delay=15); pg.wait_for_timeout(200)
    eq(P.bar().strip(), 'list Ürün, Fiyat to K1')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    eq(P.bar().strip(), 'list Ürün, Fiyat to K', 'Ctrl+Z bir adım geri')
    pg.keyboard.press('Control+y'); pg.wait_for_timeout(200)
    eq(P.bar().strip(), 'list Ürün, Fiyat to K1', 'Ctrl+Y ileri')
    pg.keyboard.press('Shift+Tab'); pg.wait_for_timeout(100)
    ok(P.act().startswith('main:') or 'xk' in P.act(), 'Shift+Tab kutular arası: ' + str(P.act()))
    # komutu değiştir: lookup seçici → komut sözcüğü değişir, gerisi kalır
    pg.locator('.xk-cmd').click(); pg.wait_for_timeout(150)
    pg.locator('.xk-ch[data-cmd="copy"]').click(); pg.wait_for_timeout(250)
    eq(P.bar().strip(), 'copy Ürün, Fiyat to K1', 'komut değişti, parçalar kaldı')
    # dar ekran: kutular satır kırar, yatay taşma yok
    pg.set_viewport_size({'width': 420, 'height': 860}); pg.wait_for_timeout(300)
    over = P.js("(() => { const x = document.querySelector('.xk'); return x ? x.scrollWidth - x.clientWidth : -1; })()")
    ok(0 <= over <= 2, 'dar ekranda kutular taşıyor: ' + str(over))
    P.shot('modern_4_dar')
    pg.set_viewport_size({'width': 1400, 'height': 900}); pg.wait_for_timeout(200)


def t_modern_formula(P):
    """=TOPLA( : argüman kutusuna aralık sürükle; ＋/tık yeni sayı; iç içe EĞER ↳ aç"""
    pg = P.pg
    P.tab('Veri')
    P.type_bar('=TOPLA(')
    P.js(f"document.querySelector('{P.sel}')._xb.open()"); pg.wait_for_timeout(300)
    k = P.kutu(); eq([k['mode'], k['fn'], k['slots'][0]['many']], ['fx', 'SUM', True], 'formül kutuları')
    P.focus_kutu('a0')
    P.drag(P.td(1, 2), P.td(4, 2))
    eq(P.bar(), '=TOPLA(C2:C5', 'sürüklenen aralık')
    P.click(P.td(2, 2))
    eq(P.bar(), '=TOPLA(C2:C5;C3', 'dolu kutuda tık: yeni sayı')
    P.shot('modern_5_topla')
    # iç içe: EĞER kutusu → ↳ aç
    P.type_bar('=TOPLA(EĞER(C2>5;1;0);C3)')
    P.js(f"document.querySelector('{P.sel}')._xb.open()"); pg.wait_for_timeout(300)
    ok(pg.locator('.xk-sub').count() >= 1, '↳ aç düğmesi')
    pg.locator('.xk-sub').first.click(); pg.wait_for_timeout(250)
    eq(P.kutu()['fn'], 'IF', 'iç işlev kutuları')
    P.focus_kutu('a2'); pg.keyboard.press('Control+a'); pg.keyboard.type('2', delay=15); pg.wait_for_timeout(200)
    eq(P.bar(), '=TOPLA(EĞER(C2>5;1;2);C3)', 'yalnız iç değişken')
    pg.locator('.xk-up').first.click(); pg.wait_for_timeout(250)
    eq(P.kutu()['fn'], 'SUM', '↰ üst işlev')


# --------------------------------------------------------------- klasik: kısa hali
def t_klasik(P):
    pg = P.pg
    P.click(P.td(9, 5))   # F10: çubuk boş bir hücrede
    P.type_bar('lookup ')
    ok(P.st()['open'], 'klasik: blok şeridi açılmadı')
    P.focus_kutu('main')
    P.click(P.td(1, 0))
    eq(P.bar().strip(), 'lookup A2', 'klasik: hücre tıklanınca')
    eq(P.act(), 'main:0')
    P.focus_kutu('get')
    P.click(P.th(1)); P.click(P.th(2))
    eq(P.items('get'), ['Ürün', 'Fiyat'], 'klasik: başlık tıkları')
    P.add_opt('in'); pg.keyboard.type('Veri', delay=15); pg.wait_for_timeout(200)
    P.add_opt('to')
    P.click(P.td(1, 1)); P.click(P.td(1, 2))
    eq(P.bar().strip(), 'lookup A2 get Ürün, Fiyat to B2 and C2 in Veri', 'klasik: çubuk')
    P.shot('klasik_1')
    pg.locator('.xk-run').click(); pg.wait_for_timeout(900)
    for _ in range(3):   # olası onay penceresi
        if pg.locator('.dlg-back.show .dlg-foot .btn.primary').count():
            pg.locator('.dlg-back.show .dlg-foot .btn.primary').last.click(); pg.wait_for_timeout(400)
    got = P.js("[1, 2].map(c => [app.wb.value(0, 1, c), !!(app.wb.cell(0, 1, c) || {}).f])")
    eq(got, [['Defter', True], [25, True]], 'klasik: hücrelerde formül')
    # formül: =TOPLA( → aralık sürükle → Enter (parantez kapanır, hücreye yazılır)
    P.click(P.td(9, 6))   # G10
    P.type_bar('=TOPLA(')
    P.js("document.querySelector('#fInput')._xb.open()"); pg.wait_for_timeout(300)
    P.focus_kutu('a0')
    P.tab('Veri'); P.tab('Arama')   # sayfa gidip gelince düzenleme bitmez
    P.focus_kutu('a0')
    P.drag(P.td(0, 0), P.td(0, 3))
    eq(P.bar(), '=TOPLA(A1:D1', 'klasik: sürüklenen aralık')
    pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    eq(P.js("[(app.wb.cell(0, 9, 6) || {}).f, app.wb.value(0, 9, 6)]"), ['SUM(A1:D1)', 0], 'klasik: formül hücrede (parantez kapandı)')
    P.shot('klasik_2')


def t_fx_auto(P):
    """(1) üst çubukta =İŞLEV( yazınca panel ▦'siz açılır (küçük: yalnız kutular), ) ile kapanır; hücre içinde açılmaz"""
    pg = P.pg
    P.type_bar('=TOPLA(')
    s = P.st(); ok(s['open'], P.view + ': =TOPLA( yazınca açılmadı')
    eq([s['kutu']['mode'], s['kutu']['fn']], ['fx', 'SUM'])
    ok(P.js("document.querySelector('.xb-root.xb-show').classList.contains('xk-only')"), 'küçük görünüm (BLOKLAR / PARÇALAR / ÖN İZLEME gizli)')
    P.shot(P.view + '_6_fx_oto')
    pg.keyboard.type('A1)', delay=20); pg.wait_for_timeout(300)
    ok(not P.st()['open'], 'işlev kapanınca panel kapanır')
    pg.keyboard.type('+EĞER(', delay=20); pg.wait_for_timeout(300)
    eq(P.kutu()['fn'] if P.st()['open'] else None, 'IF', 'ikinci işlevde yeniden açılır')


def t_klasik_incell(P):
    """(1) klasik: hücrenin İÇİNE =TOPLA( yazarken panel açılmaz (tabloyu örtmez); formül yardımcısı imzayı gösterir"""
    pg = P.pg
    P.click(P.td(12, 2)); pg.keyboard.type('=TOPLA(', delay=20); pg.wait_for_timeout(400)
    ok(P.js("document.activeElement !== document.querySelector('#fInput') && !!app.grid.editing"), 'hücre içinde yazılıyor olmalı')
    ok(not P.st()['open'], 'hücre içinde panel açılmamalı')
    P.shot('klasik_7_hucre_ici')
    ok(P.js("[...document.querySelectorAll('.fxac-sig')].some(x => x.offsetParent && x.getBoundingClientRect().height > 0)"), 'hücre içinde formül yardımcısı (imza) görünür')
    pg.keyboard.press('Escape')


def t_auto_off(P):
    """Kendiliğinden aç kapalı: =TOPLA( açmaz"""
    pg = P.pg
    P.js(f"document.querySelector('{P.sel}')._xb.open()"); pg.wait_for_timeout(200)
    pg.locator('.xb-root.xb-show .xb-auto').click(); pg.wait_for_timeout(100)
    ok(not P.st()['auto'], 'ayar kapanmadı')
    P.js(f"document.querySelector('{P.sel}')._xb.close()")
    P.type_bar('=TOPLA(')
    ok(not P.st()['open'], 'Kendiliğinden aç kapalıyken açılmamalı')
    P.js(f"document.querySelector('{P.sel}')._xb.open()"); pg.wait_for_timeout(200)
    pg.locator('.xb-root.xb-show .xb-auto').click(); pg.wait_for_timeout(100); ok(P.st()['auto'], 'ayar geri açılmadı')


def t_grid_middle(P):
    """(2) modern: tablo dışı hücre seçicisi (B19, sürükle = aralık) · (3) ortadaki öğe kendi yerinde"""
    pg = P.pg
    P.type_bar('lookup ')
    P.focus_kutu('main')
    pg.locator('.xk-gridbtn[data-k="main"]').click(); pg.wait_for_timeout(250)
    ok(pg.locator('.xk-grid').count() == 1, 'ızgara açılmadı')
    eq(P.act(), 'main:0', 'ızgara açılınca odak kutuda')
    eq(P.js("document.querySelector('.xk-grid td[data-r]').dataset.r"), '2', 'ızgara tablonun altından (3. satır) başlar')
    pg.locator('.xk-grid td[data-r="18"][data-c="1"]').click(); pg.wait_for_timeout(250)
    eq(P.bar().strip(), 'lookup B19', 'tablo dışı hücre B19')
    P.shot('modern_7_izgara')
    # get: üç sütun, ortadakini boşalt → yeri korunur, yeniden yaz → kendi yerinde
    P.focus_kutu('get'); pg.keyboard.type('Ürün, Fiyat, Kod', delay=10); pg.wait_for_timeout(250)
    eq(P.items('get'), ['Ürün', 'Fiyat', 'Kod'])
    P.focus_kutu('get', 1); pg.keyboard.press('Control+a'); pg.keyboard.press('Backspace'); pg.wait_for_timeout(250)
    eq(P.items('get'), ['Ürün', 'Kod'], 'boşaltılan öğe metinden çıktı')
    eq(P.js("[...document.querySelectorAll('.xk-slot[data-k=\"get\"] .xk-in')].map(x => (x.dataset.hole ? '_' : '') + x.value)"), ['Ürün', '_', 'Kod'], 'boş kutu yerinde')
    pg.keyboard.type('Stok', delay=20); pg.wait_for_timeout(250)
    eq(P.items('get'), ['Ürün', 'Stok', 'Kod'], 'yeniden yazılan kendi yerinde')
    P.focus_kutu('get', 1); pg.keyboard.press('Control+a'); pg.keyboard.press('Backspace'); pg.wait_for_timeout(200)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
    eq(P.js("[...document.querySelectorAll('.xk-slot[data-k=\"get\"] .xk-in')].map(x => x.value)"), ['Ürün', 'Kod'], 'boş bırakıp çıkınca öğe silinir')
    # to: ızgarada sürükle → aralık; çok değerli: ikinci seçim yeni öğe
    P.add_opt('to'); pg.locator('.xk-gridbtn[data-k="to"]').click(); pg.wait_for_timeout(250)
    pg.locator('.xk-grid td[data-r="18"][data-c="3"]').scroll_into_view_if_needed()
    a = pg.locator('.xk-grid td[data-r="18"][data-c="2"]').bounding_box(); b = pg.locator('.xk-grid td[data-r="18"][data-c="3"]').bounding_box()
    P.drag([a['x'] + a['width'] / 2, a['y'] + a['height'] / 2], [b['x'] + b['width'] / 2, b['y'] + b['height'] / 2])
    eq(P.items('to'), ['C19:D19'], 'ızgarada sürükleme aralık')
    pg.locator('.xk-grid td[data-r="20"][data-c="2"]').click(); pg.wait_for_timeout(250)
    eq(P.items('to'), ['C19:D19', 'C21'], 'ikinci seçim yeni öğe')
    P.shot('modern_8_orta')


def t_touch(P):
    """(4) iPad öykünmesi (dokunma): kutuya dokun → hücreye dokun → doldu; başlık; ＋; Çalıştır → onay"""
    pg = P.pg
    def tap(xy):
        pg.touchscreen.tap(xy[0], xy[1]); pg.wait_for_timeout(300)
    pg.locator(P.sel).tap(); pg.keyboard.press('Control+A'); pg.keyboard.type('lookup ', delay=10); pg.wait_for_timeout(400)
    ok(P.st()['open'], 'dokunma: panel açılmadı')
    pg.locator('.xk-in[data-k="main"]').tap(); pg.wait_for_timeout(200)
    eq(P.act(), 'main:0', 'dokunma: kutu odakta')
    tap(P.td(1, 0))
    eq(P.bar().strip(), 'lookup A2', 'dokunma: hücre')
    eq(P.act(), 'main:0', 'dokunma: odak kaybı yok')
    eq(P.js("document.querySelectorAll('.dlg-back.show, .m-pop, .menu').length"), 0, 'dokunma: tablo menüsü / düzenleyici açılmadı')
    P.add_opt('in'); pg.keyboard.type('Veri', delay=10); pg.wait_for_timeout(200)
    pg.locator('.xk-in[data-k="get"]').tap(); pg.wait_for_timeout(200)
    tap(P.th(1)); tap(P.th(2))
    eq(P.items('get'), ['Ürün', 'Fiyat'], 'dokunma: başlıklar (çift olay yok)')
    pg.locator('.xk-slot[data-k="get"] .xk-plus').tap(); pg.wait_for_timeout(200)
    eq(P.act(), 'get:2', 'dokunma: ＋ yeni kutu')
    pg.keyboard.type('Kod', delay=10); pg.wait_for_timeout(200)
    pg.locator('.xk-add[data-k="to"]').tap(); pg.wait_for_timeout(200)
    for c in (1, 2, 3):
        tap(P.td(1, c))
    eq(P.items('to'), ['B2', 'C2', 'D2'], 'dokunma: hedefler')
    P.shot('dokunma_%dx%d' % tuple(P.pg.viewport_size.values()))
    pg.locator('.xk-run').tap()
    pg.wait_for_selector('.dlg.xp-prevdlg', state='visible', timeout=6000)
    pg.locator('.dlg.xp-prevdlg .dlg-foot .btn.primary').tap()
    pg.wait_for_selector('.dlg.xp-prevdlg', state='detached', timeout=6000); pg.wait_for_timeout(300)
    eq(P.js("[1, 2, 3].map(c => app.wb.value(0, 1, c))"), ['Defter', 25, 'K3'], 'dokunma: sonuç')


def main():
    srv = start_server()
    base = 'http://127.0.0.1:%d' % srv.server_address[1]
    try:
        with sync_playwright() as pw:
            br = launch(pw)
            T = [('modern', 'modern: lookup kutuları + tablodan doldurma + çalıştır', t_modern_lookup, {}), ('modern', 'modern: klavye, komut seçici, Ctrl+Z, dar ekran', t_modern_keys, {}),
                 ('modern', 'modern: =TOPLA( aralık sürükle + iç içe EĞER', t_modern_formula, {}), ('modern', 'modern: =İŞLEV( yazınca kendiliğinden açılır / kapanır', t_fx_auto, {}),
                 ('modern', 'modern: Kendiliğinden aç kapalı', t_auto_off, {}), ('modern', 'modern: tablo dışı hücre ızgarası + ortadaki öğe yerinde', t_grid_middle, {}),
                 ('modern', 'iPad yatay 1024x768 dokunma', t_touch, {'size': (1024, 768), 'touch': True}), ('modern', 'iPad dikey 768x1024 dokunma', t_touch, {'size': (768, 1024), 'touch': True}),
                 ('klasik', 'klasik: lookup + =TOPLA( kısa', t_klasik, {}), ('klasik', 'klasik: =İŞLEV( fx çubuğunda açılır / kapanır', t_fx_auto, {}), ('klasik', 'klasik: hücre içinde açılmaz, imza görünür', t_klasik_incell, {})]
            for view, name, fn, kw in T:
                if True:
                    P = Page(br, base, view, **kw)
                    try:
                        run(name, fn, P)
                        if P.errs:
                            RESULTS.append((name + ' (konsol)', False, '; '.join(P.errs[:3]))); print('  ✗ konsol hatası:', P.errs[:3])
                    finally:
                        P.close()
            br.close()
    finally:
        stop_server(srv)
    bad = [r for r in RESULTS if not r[1]]
    print(f'\n{len(RESULTS) - len(bad)} geçti, {len(bad)} kaldı')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
