# -*- coding: utf-8 -*-
"""Excello KLASİK görünüm uçtan uca testleri (Playwright, gerçek fare/klavye olaylarıyla).

Çalıştırma:  python tests/e2e_klasik.py          (sonunda "N geçti, M kaldı"; hata varsa çıkış kodu 1)
Yerel sunucu (http.server, boş port, test sürecinin içinde) açar, her test grubu temiz profille (boş IndexedDB) başlar,
bitince sunucu ve tarayıcı kapanır. Ekran görüntüleri: tests/cikti/klasik_*.png
Uygulamanın içinden yalnız DURUM okunur (değer, formül, seçim) ve hücrelerin ekran konumu hesaplanır;
bütün eylemler gerçek tıklama / tuş olaylarıyla yapılır.
"""
import functools, glob, http.server, json, os, socket, sys, tempfile, threading, time, traceback, zipfile

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests', 'cikti')
os.makedirs(OUT, exist_ok=True)
TMP = tempfile.mkdtemp(prefix='excello_e2e_')

RESULTS = []          # (ad, geçti mi, ayrıntı)
CONSOLE = []          # (test, metin)
CUR = {'name': ''}


def ok(cond, msg='beklenen koşul sağlanmadı'):
    if not cond:
        raise AssertionError(msg)


def eq(a, b, msg=''):
    if a != b:
        raise AssertionError(f'{msg} beklenen {b!r}, gelen {a!r}')


# ---------------------------------------------------------------- altyapı
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from e2e_ortak import start_server, stop_server, launch, CONTEXT_OPTS, serve_from_disk   # ortak sunucu / tarayıcı altyapısı


class App:
    """Temiz profille açılmış klasik.html sayfası + yardımcılar."""

    def __init__(self, browser, base, width=1400, height=860, touch=False):
        self.ctx = browser.new_context(viewport={'width': width, 'height': height}, accept_downloads=True, locale='tr-TR', has_touch=touch,
                                       **CONTEXT_OPTS)   # service worker kapalı (sw.js testte istekleri araya alıp eski kopya veriyordu)
        serve_from_disk(self.ctx, base)   # dosyalar diskten (yük altında 127.0.0.1 bağlantı zaman aşımlarına karşı)
        try:
            self.ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=base)
        except Exception:
            pass
        self.pg = self.ctx.new_page()
        self.collect = True
        self.sink = CONSOLE
        self.pg.on('pageerror', lambda e: self.collect and self.sink.append((CUR['name'], 'pageerror: ' + str(e))))
        self.pg.on('console', lambda m: self.collect and m.type == 'error' and self.sink.append((CUR['name'], 'console.error: ' + m.text)))
        for i in range(3):          # yerel sunucu bir dosyayı nadiren geç verirse (altyapı) sayfa yeniden yüklenir
            self.sink = []
            try:
                self.pg.goto(base + '/klasik.html')
                self.pg.wait_for_function('window.app && app.wb && app.wb.sheets.length >= 3 && !!window.XP', timeout=12000)
                CONSOLE.extend(self.sink); self.sink = CONSOLE
                break
            except Exception:
                if i == 2:
                    CONSOLE.extend(self.sink); self.sink = CONSOLE
                    raise
                print('      (sayfa yüklenemedi, yeniden deneniyor:', '; '.join(m for _, m in self.sink[:2]), ')')
        self.pg.wait_for_timeout(300)

    def close(self):
        self.collect = False
        self.ctx.close()

    # --- durum okuma
    def ev(self, js, arg=None):
        return self.pg.evaluate(js, arg)

    def disp(self, r, c, si=None):
        return self.ev('([si,r,c]) => app.wb.display(si == null ? app.wb.active : si, r, c)', [si, r, c])

    def val(self, r, c, si=None):
        return self.ev('([si,r,c]) => { const v = app.wb.value(si == null ? app.wb.active : si, r, c); return v && v.code ? v.code : v; }', [si, r, c])

    def text(self, r, c, si=None):
        return self.ev('([si,r,c]) => app.wb.editText(si == null ? app.wb.active : si, r, c)', [si, r, c])

    def sheets(self):
        return self.ev('app.wb.sheets.map(s => s.name)')

    def active(self):
        return self.ev('app.wb.sheets[app.wb.active].name')

    def rows(self, si=None):
        return self.ev('si => app.wb.dims(si == null ? app.wb.active : si).rows', si)

    # --- ekran konumları (uygulamanın geometrisinden hesaplanır)
    def xy(self, r, c):
        return self.ev('''([r,c]) => { const g = app.grid; g.scrollTo(r, c); g.geo(); const q = g.cellRect(r, c); const b = g.wrap.getBoundingClientRect();
                          return [b.left + q.x + Math.min(q.w / 2, 28), b.top + q.y + q.h / 2]; }''', [r, c])

    def col_xy(self, c):
        return self.ev('''c => { const g = app.grid; g.scrollTo(0, c); g.geo(); const b = g.wrap.getBoundingClientRect();
                          return [b.left + g.xOf(c) + g.cw(c) / 2, b.top + g.hh() / 2]; }''', c)

    def row_xy(self, r):
        return self.ev('''r => { const g = app.grid; g.scrollTo(r, 0); g.geo(); const b = g.wrap.getBoundingClientRect();
                          return [b.left + g.hw() / 2, b.top + g.yOf(r) + g.rh(r) / 2]; }''', r)

    def corner_xy(self):
        return self.ev('(() => { const b = app.grid.wrap.getBoundingClientRect(); return [b.left + 8, b.top + 8]; })()')

    # --- eylemler
    def click(self, xy, ctrl=False, button='left'):
        if ctrl:
            self.pg.keyboard.down('Control')
        self.pg.mouse.click(xy[0], xy[1], button=button)
        if ctrl:
            self.pg.keyboard.up('Control')
        self.pg.wait_for_timeout(60)

    def cell(self, r, c, ctrl=False):
        self.click(self.xy(r, c), ctrl)

    def type_cell(self, r, c, text):
        self.cell(r, c)
        self.pg.keyboard.type(text, delay=5)
        self.pg.wait_for_timeout(80)
        self.pg.keyboard.press('Enter')
        self.pg.wait_for_timeout(150)

    def bar(self, text):
        """Formül çubuğuna yazıp Enter'a basar (komut ya da değer)."""
        self.pg.click('#fInput')
        self.pg.keyboard.press('Control+A')
        self.pg.keyboard.type(text, delay=3)
        self.pg.wait_for_timeout(250)
        self.pg.keyboard.press('Enter')

    def command(self, text, wait_ok=True):
        before = self.ev('XP.state.hist.length ? XP.state.hist[0].t : 0')
        self.bar(text)
        self.pg.wait_for_function('([l, t]) => XP.state.hist[0] && XP.state.hist[0].line === l && XP.state.hist[0].t > t', arg=[text, before], timeout=10000)
        self.pg.wait_for_timeout(200)
        h = self.ev('XP.state.hist[0]')
        if wait_ok:
            ok(h['ok'], f'komut çalışmadı: {text} → {h["msg"]}')
        return h

    def close_dialogs(self):
        for _ in range(4):
            if not self.pg.locator('.dlg-back').count():
                break
            btn = self.pg.locator('.dlg-back .dlg-foot .btn').last
            if btn.count():
                btn.click()
            else:
                self.pg.locator('.dlg-back .dlg-head button').last.click()
            self.pg.wait_for_timeout(220)

    def long_press(self, xy, ms=700):
        """Gerçek dokunmatik uzun basma (CDP Input.dispatchTouchEvent)."""
        cdp = self.ctx.new_cdp_session(self.pg)
        pt = [{'x': xy[0], 'y': xy[1], 'id': 1}]
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt})
        self.pg.wait_for_timeout(ms)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        self.pg.wait_for_timeout(200)
        cdp.detach()

    def tap(self, xy):
        self.pg.touchscreen.tap(xy[0], xy[1]); self.pg.wait_for_timeout(120)

    def menu_click(self, text):
        self.pg.locator('.pop .mi', has_text=text).first.click()
        self.pg.wait_for_timeout(150)

    def tab(self, name):
        self.pg.locator('#sheetTabs .stab', has_text=name).first.click()
        self.pg.wait_for_timeout(150)

    def shot(self, name):
        self.pg.screenshot(path=os.path.join(OUT, name))

    def sheet_json(self, i):
        return self.ev('''i => { const s = app.wb.sheets[i];
            return JSON.stringify({ cells: [...s.cells].sort((a, b) => a[0] - b[0]).map(([k, c]) => [k, c.v, c.f, c.s]), colW: s.colW, rowH: s.rowH,
                                    merges: s.merges, cf: s.cf, dv: s.dv, freezeR: s.freezeR, freezeC: s.freezeC }); }''', i)

    # --- sütuna uygula yardımcıları
    def f(self, r, c, si=None):
        """Hücrenin saklanan (İngilizce) formülü ya da None."""
        return self.ev('([si,r,c]) => { const x = app.wb.cell(si == null ? app.wb.active : si, r, c); return x && x.f != null ? x.f : null; }', [si, r, c])

    def clear_toast(self):
        self.ev("(() => { const t = document.getElementById('toast'); if (t) { t.className = ''; t.innerHTML = ''; } })()")

    def offer(self, wait=300):
        """Görünen eylem düğmeli bildirimin düğme metni (yoksa None)."""
        self.pg.wait_for_timeout(wait)
        return self.ev("(() => { const b = document.querySelector('#toast.show .toast-act'); return b ? b.textContent : null; })()")

    def toast_text(self):
        return self.ev("(() => { const t = document.getElementById('toast'); return t && t.classList.contains('show') ? t.textContent : ''; })()")

    def handle_xy(self):
        return self.ev('''(() => { const g = app.grid, s = app.sel; g.scrollTo(s.r2, s.c2); g.geo(); const b = g.wrap.getBoundingClientRect();
                          return [b.left + g.xOf(s.c2) + g.cw(s.c2) - 1, b.top + g.yOf(s.r2) + g.rh(s.r2) - 1]; })()''')

    def shift_click(self, r, c):
        self.pg.keyboard.down('Shift'); self.click(self.xy(r, c)); self.pg.keyboard.up('Shift')

    def edit_ctrl_enter(self, text):
        self.pg.keyboard.type(text, delay=5); self.pg.wait_for_timeout(80)
        self.pg.keyboard.press('Control+Enter'); self.pg.wait_for_timeout(200)


TESTS = []


def test(name, needs_fresh=True):
    def deco(fn):
        TESTS.append((name, fn, needs_fresh))
        return fn
    return deco


# ---------------------------------------------------------------- testler
@test('Açılış: örnek tablo + TR/EN formüller hatasız')
def t_open(a):
    eq(a.sheets(), ['Sayfa1', 'Sayfa2', 'Arsiv'], 'sayfalar:')
    ok('def Tutar' in a.ev('app.wb.code'), 'örnek def metni yok')
    vals = [a.disp(r, 13) for r in range(1, 13)]
    ok(not any(str(v).startswith('#') for v in vals), f'örnek formüllerde hata var: {vals}')


@test('Formül balonu: formüllü hücreye tıklayınca formül + açıklama + renkli aralıklar; Ctrl+Shift+L filtre')
def t_fx_tip(a):
    tip = "(() => { const t = document.querySelector('.fxtip'); return t && t.style.display !== 'none' && t.style.visibility !== 'hidden' ? t.innerText : null; })()"
    a.click(a.xy(12, 13)); a.pg.wait_for_timeout(150)          # N13: En pahalı ürün — İNDİS+KAÇINCI
    t = a.ev(tip) or ''
    ok('İNDİS(' in t and 'KAÇINCI(' in t and 'MAK(' in t, f'balon formülü yok: {t!r}')
    ok('Tablodaki satır' in t or 'İNDİS:' in t, f'açıklama yok: {t!r}')
    eq(a.ev('(app.grid.refMarks || []).length'), 2, 'renkli aralık sayısı:')
    a.click(a.xy(3, 0)); a.pg.wait_for_timeout(120)             # formülsüz hücre → balon kapanır
    eq(a.ev(tip), None, 'formülsüz hücrede balon:')
    eq(a.ev('app.grid.refMarks'), None, 'çerçeveler kalktı mı:')
    a.click(a.xy(1, 5)); a.pg.wait_for_timeout(120)             # F2: =D2*E2
    t = a.ev(tip) or ''
    ok('D2*E2' in t and 'çarpar' in t, f'D2*E2 balonu: {t!r}')
    a.pg.click('.fxtip-x'); a.pg.wait_for_timeout(80)          # × bu hücrede gizler
    eq(a.ev(tip), None, '× sonrası:')
    a.click(a.xy(1, 13)); a.pg.wait_for_timeout(120)
    ok('TOPLA(' in (a.ev(tip) or ''), 'başka hücrede yeniden açılmalı')
    a.ev("app.act('fxtip')"); a.pg.wait_for_timeout(80)       # Görünüm › Formül balonu: kapat
    eq(a.ev(tip), None, 'kapalıyken:')
    a.ev("app.act('fxtip')"); a.pg.wait_for_timeout(80)
    ok(a.ev(tip), 'yeniden açılmadı')
    a.pg.keyboard.press('F2'); a.pg.wait_for_timeout(80)        # düzenlemede balon görünmez
    eq(a.ev(tip), None, 'düzenlerken:'); a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(80)
    # Ctrl+Shift+L: filtre aç / kapat
    a.click(a.xy(2, 1)); a.pg.keyboard.press('Control+Shift+L'); a.pg.wait_for_timeout(100)
    ok(a.ev('!!app.wb.sheet.filter'), 'Ctrl+Shift+L filtre açmadı')
    a.pg.keyboard.press('Control+Shift+L'); a.pg.wait_for_timeout(100)
    ok(a.ev('!app.wb.sheet.filter'), 'Ctrl+Shift+L filtreyi kapatmadı')
    eq(a.val(1, 13), 549, 'TOPLA:'); eq(a.val(2, 13), 549, 'SUM:')
    eq(a.val(5, 13), 'Büyük', 'EĞER:'); eq(a.val(6, 13), 'Big', 'IF:')
    eq(a.val(7, 13), 'Kırtasiye', 'DÜŞEYARA:'); eq(a.val(8, 13), 'Kırtasiye', 'VLOOKUP:')
    eq(a.val(9, 13), 6, 'EĞERSAY:'); eq(a.val(11, 13), 3, 'ÇOKEĞERSAY (tarih):'); eq(a.val(12, 13), 'Klavye', 'İNDİS+KAÇINCI:')
    eq(a.text(1, 5), '=D2*E2', 'Tutar formülü:')


@test('Hücreye TR ve EN formül yazımı (TOPLA/SUM, EĞER/IF, DÜŞEYARA/VLOOKUP)', needs_fresh=False)
def t_formulas(a):
    cases = [('=TOPLA(D2:D4)', 183), ('=SUM(D2:D4)', 183), ('=EĞER(D2>100;"Büyük";"Küçük")', 'Büyük'), ('=IF(D4>100,"Big","Small")', 'Small'),
             ('=DÜŞEYARA("Çanta";Sayfa2!A:C;3;YANLIŞ)', 'Aksesuar'), ('=VLOOKUP("Mouse",Sayfa2!A:C,3,FALSE)', 'Elektronik')]
    for i, (f, want) in enumerate(cases):
        a.type_cell(19 + i, 10, f)
        eq(a.val(19 + i, 10), want, f'{f}:')
    eq(a.text(20, 10), '=TOPLA(D2:D4)', 'SUM Türkçe gösterilmeli:')
    eq(a.ev('app.wb.cell(0, 20, 10).f'), 'SUM(D2:D4)', 'saklama İngilizce olmalı:')


@test('Bağımlı hücreler otomatik güncellenir', needs_fresh=False)
def t_dependents(a):
    a.type_cell(1, 3, '10')
    eq(a.val(1, 3), 10, 'D2:')
    eq(a.val(1, 5), 125, 'F2 = D2*E2:')
    eq(a.val(1, 13), 549 - 120 + 10, 'N2 = TOPLA(D2:D15):')
    eq(a.val(19, 10), 73, 'K20 = TOPLA(D2:D4):')


@test('Düz metin değer olarak girer (komut sanılmaz); \' kaçışı', needs_fresh=False)
def t_plain(a):
    for i, (t, want) in enumerate([('Ahmet', 'Ahmet'), ('all', 'all'), ('12,5', 12.5), ('new york', 'new york'), ("'list if Adet > 5", 'list if Adet > 5')]):
        a.type_cell(29 + i, 10, t)
        eq(a.val(29 + i, 10), want, f'{t!r}:')
    eq(a.ev('XP.state.hist.length'), 0, 'hiçbir komut çalışmamalıydı;')


@test('Komut: list rows 1: wot A if Adet > 5 (sonuç penceresi, sayfa değişmez)')
def t_list(a):
    n0 = a.ev('app.wb.sheets[0].cells.size')
    a.command('list rows 1: wot A if Adet > 5')
    a.pg.wait_for_selector('.xp-listdlg')
    heads = a.pg.locator('.xp-listdlg thead th').all_inner_texts()
    ok(not any(h.startswith('Ürün') for h in heads), f'wot A: Ürün sütunu görünmemeli {heads}')
    eq(a.pg.locator('.xp-listdlg tbody tr').count(), 9, 'satır sayısı:')
    ok(a.pg.locator('.xp-listdlg tfoot').count() == 1, 'sayısal sütun toplamı yok')
    a.pg.locator('.xp-listdlg tbody tr').first.click()          # satıra tıkla → tabloda seç
    a.pg.wait_for_timeout(200)
    eq(a.ev('app.sel.r'), 1, 'satıra tıklayınca seçim:')
    eq(a.ev('app.wb.sheets[0].cells.size'), n0, 'list sayfayı değiştirmemeli;')
    eq(a.ev('XP.state.lastList.rows.length'), 9, 'son sonuç:')


@test('Komut: new Tutar() all ve sırası değişmiş eşdeğeri all new Tutar()')
def t_new_all(a):
    a.command('new Tutar() all')
    eq(a.active(), 'Sonuç', 'yeni sayfa etkin olmalı:')
    eq(a.rows(), 15, 'Sonuç satırları:')
    a.tab('Sayfa1')
    a.command('all new Tutar()')
    eq(a.active(), 'Sonuç 2', 'ikinci yeni sayfa:')
    eq(a.sheet_json(3), a.sheet_json(4), 'iki sıralama aynı sonucu vermeli;')


@test('Komut: new H() wot A (harfli def, yeni sayfa, A hariç)')
def t_new_wot(a):
    a.command('new H() wot A')
    ok(a.active().startswith('Sonuç'), 'yeni sayfa açılmalı')
    heads = [a.disp(0, c) for c in range(9)]
    ok('Ürün' not in heads and 'Müşteri' in heads, f'başlıklar: {heads}')
    a.tab('Sayfa1')
    eq(a.val(1, 7), 120 * 12.5 * 0.9, 'H (Net) = D*E*0,9:')


@test('Komut: color red if Adet > 50, del if Adet == 0, Tutar() sum, tarih süzgeci, -> zinciri')
def t_cmds(a):
    a.command('color red if Adet > 50')
    ok(a.ev('!!(app.wb.cell(0,1,0).s && app.wb.cell(0,1,0).s.bg)'), 'Adet 120 olan satır boyanmalı')
    ok(not a.ev('!!(app.wb.cell(0,3,0).s && app.wb.cell(0,3,0).s.bg)'), 'Adet 3 olan satır boyanmamalı')
    a.command('list if Tarih == "2026-11-28"')
    a.pg.wait_for_selector('.xp-listdlg')
    eq(a.pg.locator('.xp-listdlg tbody tr').count(), 3, 'tarih süzgeci satır sayısı:')
    a.close_dialogs()
    a.command('list if Adet > 10 -> color green')
    a.pg.wait_for_timeout(200); a.close_dialogs()
    eq(a.ev("[1,2,3,4,5,6,7,8,9,10,11,12,13,14].filter(r => { const s = (app.wb.cell(0,r,0)||{}).s; return s && /^#(16a34a|22c55e|00b050|008000|[0-9a-f]{6})$/i.test(s.bg||'') && (app.wb.value(0,r,3) > 10); }).length"), 7, 'zincir: Adet>10 satırları boyanmalı;')
    a.command('Tutar() sum')
    eq(a.ev('app.wb.cell(0,15,5) && app.wb.cell(0,15,5).f'), 'SUM(F2:F15)', 'özet formülü:')
    a.command('del if Adet == 0')
    eq(a.ev("[...Array(20).keys()].some(r => app.wb.value(0,r,1) === 'Gül Aydın')"), False, 'Adet 0 satırı silinmeli;')


@test('Komut: move to Arsiv if Durum == "Bitti" + geri al tek adımda')
def t_move_undo(a):
    a.command('move to Arsiv if Durum == "Bitti"')
    eq(a.rows(2), 4, 'Arsiv (başlık + 3):')
    eq(a.rows(0), 12, 'Sayfa1 kalan:')
    a.cell(20, 2)                       # odak ızgarada
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq(a.rows(2), 0, 'geri alınca Arsiv boş:')
    eq(a.rows(0), 15, 'geri alınca Sayfa1:')


@test('Komut: move 2 to end ve move Fiyat to end (konuma taşıma)')
def t_move_pos(a):
    a.command('move 2 to end')
    eq(a.val(1, 0), 'Defter', '2. satır (yeni):')
    eq(a.val(14, 0), 'Kalem', 'son satır:')
    a.command('move Fiyat to end')
    eq(a.val(0, 8), 'Fiyat', 'Fiyat son sütunda:')
    eq(a.val(0, 4), 'Tutar', 'E sütunu:')
    eq(a.text(1, 4), '=D2*I2', 'Tutar formülü taşınan sütunu izlemeli:')


@test('Komut: copy all to Yedek (birebir)')
def t_copy_all(a):
    a.command('copy all to Yedek')
    ok('Yedek' in a.sheets(), 'Yedek sayfası yok')
    i = a.sheets().index('Yedek')
    eq(json.loads(a.sheet_json(i))['cells'], json.loads(a.sheet_json(0))['cells'], 'hücreler:')


@test('choose kutusu: canlı liste + Enter → append Sayfa2 choose all satır ekler')
def t_choose(a):
    n = a.rows(0)
    a.bar('append Sayfa2 choose all')
    a.pg.wait_for_selector('.xp-cb')
    a.pg.wait_for_timeout(150)
    ok(a.pg.locator('.xp-cb tbody tr').count() >= 9, 'boş aramada ilk kayıtlar görünmeli')
    a.pg.keyboard.type('Lam', delay=40)
    a.pg.wait_for_timeout(300)
    eq(a.pg.locator('.xp-cb tbody tr').count(), 1, 'canlı süzme:')
    ok(a.pg.locator('.xp-cb tbody mark').count() >= 1, 'eşleşen metin vurgulu değil')
    ok('1 sonuç' in a.pg.inner_text('.xp-cb-meta'), 'sonuç sayısı yazmıyor')
    a.shot('klasik_choose.png')
    a.pg.keyboard.press('Enter')
    a.pg.wait_for_function('XP.state.hist[0] && XP.state.hist[0].line === "append Sayfa2 choose all"')
    a.pg.wait_for_timeout(200)
    eq(a.rows(0), n + 1, 'satır eklenmeli:')
    eq(a.val(n, 0), 'Lamba', 'eklenen ürün:')
    # Esc ile iptal
    a.bar('append Sayfa2 choose all')
    a.pg.wait_for_selector('.xp-cb'); a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(300)
    eq(a.pg.locator('.xp-cb').count(), 0, 'Esc kutuyu kapatmalı;')
    eq(a.rows(0), n + 1, 'iptalde satır eklenmemeli:')


@test('Ctrl ile çoklu hücre seçimi → sağ tık → Seçilenlerden Formül Oluştur → klasik formül')
def t_multi_cells(a):
    a.cell(1, 3); a.cell(3, 3, ctrl=True); a.cell(5, 3, ctrl=True)
    eq(a.ev('app.sels.length'), 2, 'ek parça sayısı:')
    st = a.pg.inner_text('#stats')
    ok('323' in st.replace('.', ''), f'durum çubuğu toplamı (120+3+200): {st}')
    a.click(a.xy(3, 3), button='right')          # seçimin içinde sağ tık seçimi bozmamalı
    eq(a.ev('app.sels.length'), 2, 'sağ tıktan sonra parça sayısı:')
    a.menu_click('Seçilenlerden Formül Oluştur')
    a.pg.wait_for_selector('.pop .mhead')
    a.shot('klasik_coklu_menu.png')
    a.menu_click('Toplam')
    a.pg.wait_for_selector('.xp-applydlg')
    a.pg.locator('.xp-applydlg .btn.primary').click()
    a.pg.wait_for_timeout(300)
    eq(a.ev('app.wb.cell(0,15,3) && app.wb.cell(0,15,3).f'), 'SUM(D2,D4,D6)', 'D16 formülü:')
    eq(a.val(15, 3), 323, 'D16 değeri:')
    # Ctrl+tık seçili parçayı kaldırır
    a.cell(1, 3); a.cell(3, 3, ctrl=True); a.cell(3, 3, ctrl=True)
    eq(a.ev('app.sels.length'), 0, 'Ctrl+tık ile parça kaldırılmalı;')
    # biçim tüm parçalara: kalın
    a.cell(1, 1); a.cell(4, 1, ctrl=True)
    a.pg.keyboard.press('Control+b'); a.pg.wait_for_timeout(150)
    ok(a.ev('!!(app.wb.cell(0,1,1).s||{}).b && !!(app.wb.cell(0,4,1).s||{}).b'), 'Ctrl+B tüm parçalara uygulanmalı')


@test('Ctrl ile çoklu sütun seçimi → sağ tık → def seçeneği uygulanır', needs_fresh=False)
def t_multi_cols(a):
    a.click(a.col_xy(3)); a.click(a.col_xy(4), ctrl=True)
    eq(a.ev('app.sels.length'), 1, 'sütun parçaları:')
    a.click(a.col_xy(4), button='right')
    a.menu_click('Seçilenlerden Formül Oluştur')
    a.menu_click('Fonksiyon (def)')
    a.pg.wait_for_selector('.xp-applydlg')
    a.pg.locator('.xp-applydlg .btn.primary').click()
    a.pg.wait_for_function("XP.state.hist[0] && /Sonuç\\(\\)/.test(XP.state.hist[0].line)", timeout=8000)
    a.pg.wait_for_timeout(300)
    ok('def Sonuç(Adet, Fiyat)' in a.ev('app.wb.code'), 'def wb.code\'a eklenmeli')
    c = a.ev("[...Array(20).keys()].find(c => app.wb.value(0,0,c) === 'Sonuç')")
    ok(c is not None, 'Sonuç sütunu açılmalı')
    eq(a.val(2, c), 60 + 45, 'Sonuç = Adet + Fiyat (3. satır):')
    # sütun seçimiyle kopyalama (aynı satırlar → yan yana birleşir)
    a.click(a.col_xy(0)); a.click(a.col_xy(3), ctrl=True)
    a.pg.keyboard.press('Control+c'); a.pg.wait_for_timeout(200)
    clip = a.ev('app.clipTSV').split('\n')
    eq(clip[0], 'Ürün\tAdet', 'çoklu sütun kopyası:')


@test('Tüm sayfa: köşe kutusu / Ctrl+A → Ctrl+C → başka sayfa → Ctrl+V birebir')
def t_sheet_copy(a):
    a.click(a.corner_xy())
    ok(a.ev('app.isWholeSheet()'), 'köşe kutusu tüm sayfayı seçmeli')
    a.pg.keyboard.press('Control+c'); a.pg.wait_for_timeout(250)
    ok(a.ev('!!(app.clipData && app.clipData.sheetCopy)'), 'Ctrl+C tüm sayfayı almalı')
    try:
        sysclip = a.ev('navigator.clipboard.readText()')
        ok(sysclip.startswith('Ürün\tMüşteri'), 'sistem panosuna TSV gitmeli')
    except Exception as e:
        if 'AssertionError' in type(e).__name__:
            raise
    a.tab('Arsiv')
    a.cell(0, 0)
    a.pg.keyboard.press('Control+v'); a.pg.wait_for_timeout(400)
    eq(a.sheet_json(2), a.sheet_json(0), 'Arsiv birebir olmalı;')
    eq(a.text(1, 13, 2), '=TOPLA(D2:D15)', 'formül metni aynı kalmalı:')
    eq(a.text(7, 13, 2), '=DÜŞEYARA(A2;Sayfa2!A:C;3;YANLIŞ)', 'sayfalar arası başvuru:')
    # dolu hedef: Ctrl+A → Ctrl+V → onay
    a.tab('Sayfa2')
    a.cell(3, 1); a.pg.keyboard.press('Control+a'); a.pg.wait_for_timeout(100)
    a.pg.keyboard.press('Control+v')
    a.pg.wait_for_selector('.dlg .btn.primary', timeout=4000)
    ok('üzerine' in a.pg.inner_text('.dlg-body').lower(), 'üzerine yazma sorusu yok')
    a.pg.locator('.dlg .btn.primary').click(); a.pg.wait_for_timeout(400)
    eq(a.sheet_json(1), a.sheet_json(0), 'Sayfa2 birebir olmalı;')
    # menüyle: sağ tık → Sayfayı Kopyala → yeni sayfa → Sayfayı Yapıştır
    a.tab('Sayfa1')
    a.click(a.xy(2, 2), button='right'); a.menu_click('Sayfayı Kopyala')
    a.pg.click('#btnAddSheet'); a.pg.wait_for_timeout(200)
    a.click(a.xy(2, 2), button='right'); a.menu_click('Sayfayı Yapıştır'); a.pg.wait_for_timeout(300)
    eq(a.sheet_json(a.ev('app.wb.active')), a.sheet_json(0), 'menüyle yapıştırma birebir olmalı;')


@test('"Çoklu seç" düğmesi (fare): Ctrl\'siz tık seçime ekler, başlıklar da; Esc kapatır')
def t_multi_toggle(a):
    a.cell(1, 3)
    a.pg.click('#btnMulti')
    ok(a.ev("document.getElementById('btnMulti').classList.contains('on')"), 'düğme vurgulu değil')
    a.cell(3, 3); a.cell(5, 3)
    eq(a.ev('app.sels.length'), 2, 'Ctrl\'siz tıkla parça:')
    a.click(a.col_xy(6))
    eq(a.ev('app.sels.length'), 3, 'sütun başlığı parçası:')
    a.click(a.col_xy(6))
    eq(a.ev('app.sels.length'), 2, 'yeniden tık parçayı kaldırmalı:')
    # sürükleyerek aralık ekle
    p1, p2 = a.xy(8, 0), a.xy(10, 1)
    a.pg.mouse.move(*p1); a.pg.mouse.down(); a.pg.mouse.move(*p2, steps=6); a.pg.mouse.up(); a.pg.wait_for_timeout(100)
    eq(a.ev('[app.sels.length, app.sel.r1, app.sel.c1, app.sel.r2, app.sel.c2]'), [3, 8, 0, 10, 1], 'sürüklenen aralık:')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(100)
    ok(not a.ev('app.multiMode') and not a.ev("document.getElementById('btnMulti').classList.contains('on')"), 'Esc kapatmalı')
    eq(a.ev('app.sels.length'), 3, 'kapatınca seçim korunmalı:')
    a.cell(2, 2)
    eq(a.ev('app.sels.length'), 0, 'kapalıyken normal tık seçimi temizler:')
    a.pg.click('#btnMulti'); a.pg.click('#btnMulti')
    ok(not a.ev('app.multiMode'), 'yeniden tık kapatmalı')


@test('"Çoklu seç" dokunmatik: dokunarak ekle/kaldır, uzun basma menüsü seçimi bozmaz → Seçilenlerden Formül', needs_fresh=False)
def t_multi_touch(a):
    pass   # dokunmatik bağlamla run() içinde açılır


@test('Sağ panel: def editörü (yaz, otomatik kayıt, Çalıştır, hata gösterimi)')
def t_panel_def(a):
    a.pg.click('#btnFuncs'); a.pg.wait_for_selector('.xp-panel.open .xp-ta')
    ta = a.pg.locator('.xp-panel .xp-ta')
    ta.click(); a.pg.keyboard.press('Control+End')
    a.pg.keyboard.press('Enter')
    a.pg.keyboard.type('def Kontrol(Adet): return Adet * 2', delay=4)
    a.pg.wait_for_timeout(900)
    ok('def Kontrol(Adet): return Adet * 2' in a.ev('app.wb.code'), 'wb.code otomatik kaydedilmeli')
    row = a.pg.locator('.xp-fn', has=a.pg.locator('.xp-fn-n', has_text='Kontrol'))
    ok(row.count() == 1, 'fonksiyon listesinde Kontrol yok')
    ok('Excel formülü' in row.inner_text(), 'Excel rozeti yok')
    row.locator('.xp-btn', has_text='Çalıştır').click()
    a.pg.wait_for_function('XP.state.hist[0] && XP.state.hist[0].line === "Kontrol()"')
    a.pg.wait_for_timeout(250)
    c = a.ev("[...Array(20).keys()].find(c => app.wb.value(0,0,c) === 'Kontrol')")
    ok(c is not None, 'Kontrol sütunu açılmalı')
    eq(a.val(1, c), 240, 'Kontrol = Adet*2:')
    # hata: iki nokta eksik
    ta.click(); a.pg.keyboard.press('Control+End'); a.pg.keyboard.press('Enter')
    a.pg.keyboard.type('def Bozuk(Adet) return Adet', delay=4)
    a.pg.wait_for_timeout(300)
    err = a.pg.locator('.xp-errs .xp-err').first
    ok(err.count() == 1, 'hata listesi görünmeli')
    ok(a.pg.locator('.xp-gutter .err').count() >= 1, 'hatalı satır numarası işaretli değil')
    line = int(err.locator('b').inner_text().split()[-1])
    err.click(); a.pg.wait_for_timeout(100)
    cur = a.ev("(() => { const t = document.querySelector('.xp-ta'); return t.value.slice(0, t.selectionStart).split('\\n').length; })()")
    eq(cur, line, 'hataya tıklayınca satıra gitmeli:')
    a.pg.locator('.xp-panel .xp-sub').first.click()      # odak editörden çıksın
    a.pg.wait_for_timeout(600)
    a.shot('klasik_panel.png')


@test('Sağ panel: kart ara → tıkla → "Ekle" çubuğa yazar', needs_fresh=False)
def t_cards(a):
    a.cell(25, 2)
    if not a.ev('app.panel.isOpen()'):
        a.pg.click('#btnPanel')
    a.pg.click('.xp-tab[data-tab=cards]')
    a.pg.fill('.xp-search', 'düşeyara')
    a.pg.wait_for_timeout(150)
    cards = a.pg.locator('.xp-card')
    ok(cards.count() >= 1, 'arama sonucu yok')
    cards.first.locator('.xp-card-h').click()
    a.pg.locator('.xp-card.open .xp-btn', has_text='Ekle').first.click()
    a.pg.wait_for_timeout(150)
    eq(a.pg.input_value('#fInput'), '=DÜŞEYARA(A2;Sayfa2!A:C;3;YANLIŞ)', 'çubuk:')
    ok(a.ev('!!app.grid.editing'), 'çubuk düzenleme kipinde olmalı')
    a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(200)
    eq(a.val(25, 2), 'Kırtasiye', 'Enter ile hücreye yazılmalı:')
    # komut kartı: Örneği çalıştır
    a.pg.fill('.xp-search', 'rows first')
    a.pg.locator('.xp-card[data-id="r-first"] .xp-card-h').first.click()
    a.pg.locator('.xp-card.open .xp-btn', has_text='Örneği çalıştır').click()
    a.pg.wait_for_selector('.xp-listdlg')
    eq(a.pg.locator('.xp-listdlg tbody tr').count(), 10, 'list rows first 10:')
    a.close_dialogs()
    a.pg.click('.xp-tab[data-tab=hist]')
    ok(a.pg.locator('.xp-hitem').count() >= 1, 'geçmiş sekmesinde komut görünmeli')


@test('Komut hatası okunur Türkçe kutuda gösterilir', needs_fresh=False)
def t_error(a):
    h = a.command('list if Fiyaat > 5', wait_ok=False)
    ok(not h['ok'], 'hata bekleniyordu')
    a.pg.wait_for_selector('.xp-errbox')
    t = a.pg.inner_text('.xp-errbox')
    ok('Fiyat' in t and 'mı' in t, f'öneri yok: {t}')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(100)
    eq(a.pg.locator('.xp-errbox').count(), 0, 'Esc hata kutusunu kapatmalı;')


@test('Dışa aktarma xlsx/json/csv; xlsx yeniden içe aktarılınca formüller + wb.code korunur')
def t_export(a):
    code0 = a.ev('app.wb.code')
    files = {}
    for fmt in ['xlsx', 'json', 'csv']:
        a.pg.click('#btnMenu'); a.pg.wait_for_selector(f'[data-exp={fmt}]')
        with a.pg.expect_download(timeout=20000) as d:
            a.pg.click(f'[data-exp={fmt}]')
        path = os.path.join(TMP, 'disa.' + fmt); d.value.save_as(path); files[fmt] = path
        ok(os.path.getsize(path) > 100, f'{fmt} boş')
    j = json.load(open(files['json'], encoding='utf-8'))
    eq([s['name'] for s in j['sheets']], ['Sayfa1', 'Sayfa2', 'Arsiv'], 'json sayfaları:')
    ok('def Tutar' in j.get('code', ''), 'json\'da code yok')
    csv = open(files['csv'], encoding='utf-8-sig').read()
    ok('Ürün' in csv and 'Kalem' in csv, 'csv içeriği')
    with zipfile.ZipFile(files['xlsx']) as z:
        wbxml = z.read('xl/workbook.xml').decode('utf-8')
        ok('_excello' in wbxml and 'veryHidden' in wbxml, 'gizli _excello sayfası yok / görünür')
    # içe aktar
    a.pg.click('#btnMenu'); a.pg.wait_for_selector('[data-imp]')
    with a.pg.expect_file_chooser() as fc:
        a.pg.click('[data-imp]')
    fc.value.set_files(files['xlsx'])
    a.pg.wait_for_function("app.wb.sheets[0].name === 'Sayfa1' && app.wb.sheets.length === 3 && app.docId", timeout=20000)
    a.pg.wait_for_timeout(400)
    eq(a.sheets(), ['Sayfa1', 'Sayfa2', 'Arsiv'], 'içe aktarılan sayfalar (gizli sayfa görünmemeli):')
    eq(a.ev('app.wb.code'), code0, 'wb.code korunmalı:')
    eq(a.text(1, 13, 0), '=TOPLA(D2:D15)', 'formül:')
    eq(a.text(7, 13, 0), '=DÜŞEYARA(A2;Sayfa2!A:C;3;YANLIŞ)', 'formül (sayfa arası):')
    eq(a.text(1, 5, 0), '=D2*E2', 'formül (Tutar):')
    eq(a.val(1, 13, 0), 549, 'değer:')
    # json içe aktarma
    a.pg.click('#btnMenu'); a.pg.wait_for_selector('[data-imp]')
    with a.pg.expect_file_chooser() as fc:
        a.pg.click('[data-imp]')
    fc.value.set_files(files['json'])
    a.pg.wait_for_timeout(1200)
    eq(a.ev('app.wb.code'), code0, 'json: wb.code:')
    eq(a.text(1, 13, 0), '=TOPLA(D2:D15)', 'json formül:')


@test('Koyu tema + panel ekran görüntüsü')
def t_dark(a):
    a.pg.click('#btnTheme'); a.pg.wait_for_timeout(200)
    ok(a.ev("document.documentElement.classList.contains('dark')"), 'koyu tema açılmadı')
    a.pg.click('#btnFuncs'); a.pg.wait_for_timeout(400)
    a.cell(1, 3); a.cell(3, 4, ctrl=True)
    a.pg.wait_for_timeout(200)
    a.shot('klasik_koyu.png')
    bg = a.ev("getComputedStyle(document.querySelector('.xp-panel')).backgroundColor")
    ok(bg not in ('rgb(255, 255, 255)',), f'panel koyu temada açık renk kaldı: {bg}')
    a.pg.click('.xp-tab[data-tab=cards]'); a.pg.wait_for_timeout(200)
    a.shot('klasik_koyu_kartlar.png')
    a.pg.click('#btnTheme'); a.pg.wait_for_timeout(100)
    ok(not a.ev("document.documentElement.classList.contains('dark')"), 'açık temaya dönmedi')


AF_ITEMS = "[...document.querySelectorAll('.af .af-rows .af-row')].map(r => [r.querySelector('.af-t').textContent, +r.querySelector('.af-n').textContent, r.querySelector('input').checked])"


def _kf_btn(a, c):
    """Süzgeç başlığındaki ▾ düğmesinin ekran konumu (tuvalde çizilen, hücrenin sağ kenarı)."""
    return a.ev('''c => { const g = app.grid, f = app.wb.sheet.filter; g.scrollTo(f.r1, c); g.geo(); const q = g.cellRect(f.r1, c); const b = g.wrap.getBoundingClientRect();
                  return [b.left + q.x + q.w - 12, b.top + q.y + q.h / 2]; }''', c)


def _kf_open(a, c):
    a.click(_kf_btn(a, c))
    a.pg.wait_for_selector('.af', state='visible', timeout=3000)
    a.pg.wait_for_timeout(250)


def _kf_hidden(a):
    return a.ev('app.wb.sheet.filterR.size')


@test('Süzgeç kutusu: Ctrl+Shift+L → ▾ sütunun ALTINDA açılır; arama, üç durumlu Tümünü seç, Geçerli seçimi ekle, çok sütun, sıralama, kaldırma, Alt+↓, koyu tema, 375 px')
def t_suzgec(a):
    pg = a.pg
    a.cell(2, 1); pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(150)
    f = a.ev('app.wb.sheet.filter')
    ok(f and f['r1'] == 0 and f['c1'] == 0 and f['c2'] >= 8, f'süzgeç alanı: {f}')
    _kf_open(a, 8)
    g = a.ev('''(() => { const A = document.querySelector('.af').getBoundingClientRect(), f = app.wb.sheet.filter, q = app.grid.cellRect(f.r1, 8), b = app.grid.wrap.getBoundingClientRect();
                return { at: A.top, cb: b.top + q.y + q.h, al: A.left, cl: b.left + q.x, ar: A.right, vw: innerWidth, dlg: !!document.querySelector('.dlg-back') }; })()''')
    ok(abs(g['at'] - g['cb'] - 2) <= 2, f'kutu başlık hücresinin altında değil: {g}')
    ok(abs(g['al'] - g['cl']) <= 1 or (g['ar'] <= g['vw'] - 5 and g['al'] < g['cl']), f'kutu sütunla hizalı değil: {g}')
    ok(not g['dlg'], 'ekran ortasında pencere açılmamalı')
    ok(a.ev("document.activeElement === document.querySelector('.af .af-q')"), 'odak arama kutusunda değil')
    eq(a.ev(AF_ITEMS), [['Aktif', 6, True], ['Bekliyor', 1, True], ['Bitti', 3, True], ['Ödendi', 4, True]], 'değer listesi:')
    a.shot('klasik_suzgec.png')
    pg.keyboard.type('akt'); pg.wait_for_timeout(80)
    eq([x[0] for x in a.ev(AF_ITEMS)], ['Aktif'], 'arama:')
    pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
    ok(a.ev("!document.querySelector('.af')"), 'Enter kutuyu kapatmadı')
    eq(a.ev('app.wb.sheet.filter.crit'), {'8': ['Aktif']}, 'ölçüt:')
    eq(_kf_hidden(a), 8, 'gizli satır (Aktif dışı):')
    # öteki sütunun listesi yalnız görünen satırlardan; çok sütun VE
    _kf_open(a, 1)
    eq(a.ev(AF_ITEMS), [['Ahmet Yılmaz', 2, True], ['Elif Çelik', 1, True], ['İsmail Öztürk', 1, True], ['Zeynep Şahin', 2, True]], 'Müşteri listesi (yalnız Aktif satırlar):')
    pg.locator('.af .af-rows .af-row', has_text='Ahmet Yılmaz').click()
    ok(a.ev("document.querySelector('.af .af-all input').indeterminate"), 'Tümünü seç karışık olmalı')
    pg.click('.af .af-ok'); pg.wait_for_timeout(200)
    eq(_kf_hidden(a), 10, 'iki süzgeç VE:')
    # Esc değişiklik yapmaz
    _kf_open(a, 1); pg.keyboard.type('İSMAİL'); pg.wait_for_timeout(60)
    eq([x[0] for x in a.ev(AF_ITEMS)], ['İsmail Öztürk'], 'Türkçe büyük harf araması:')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
    ok(a.ev("!document.querySelector('.af')") and _kf_hidden(a) == 10, 'Esc kapatmalı, süzgeç değişmemeli')
    # Geçerli seçimi süzgece ekle → hepsi seçili → sütun ölçütü kalkar
    _kf_open(a, 1); pg.keyboard.type('ahmet'); pg.wait_for_timeout(60)
    pg.click('.af .af-add'); pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
    eq((a.ev('Object.keys(app.wb.sheet.filter.crit)'), _kf_hidden(a)), (['8'], 8), 'Geçerli seçimi ekle:')
    # hiçbiri işaretli değilken Tamam pasif; dışarı tık kapatır
    _kf_open(a, 8)
    pg.click('.af .af-all'); pg.click('.af .af-all'); pg.wait_for_timeout(50)
    ok(a.ev("document.querySelector('.af .af-ok').disabled"), 'hiçbiri seçiliyken Tamam pasif olmalı')
    a.click(a.xy(6, 2)); pg.wait_for_timeout(150)
    ok(a.ev("!document.querySelector('.af')") and _kf_hidden(a) == 8, 'dışarı tık kapatmalı, değiştirmemeli')
    # aynı ▾'ye ikinci basış kapatır
    _kf_open(a, 8); a.click(_kf_btn(a, 8)); pg.wait_for_timeout(200)
    ok(a.ev("!document.querySelector('.af')"), 'aynı ▾ ikinci basışta kapanmalı')
    # Alt+↓ başlık hücresinde
    a.cell(0, 8); pg.keyboard.press('Alt+ArrowDown'); pg.wait_for_timeout(250)
    ok(a.ev("!!document.querySelector('.af') && document.querySelector('.af .af-title').textContent === 'Durum'"), 'Alt+↓ kutuyu açmadı')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    # sıralama kutudan: süzgeçli satırlar sıralandıktan sonra da doğru satırlar gizli
    _kf_open(a, 3)
    pg.locator('.af .af-act', has_text='Z → A').click(); pg.wait_for_timeout(250)
    vis = a.ev("(() => { const sh = app.wb.sheet, out = []; for (let r = 1; r <= 14; r++) if (!sh.filterR.has(r)) out.push([app.wb.value(0, r, 3), app.wb.display(0, r, 8)]); return out; })()")
    eq([x[0] for x in vis], [200, 120, 25, 8, 6, 1], 'Z→A sonrası görünen Adet:')
    ok(all(x[1] == 'Aktif' for x in vis), f'sıralama sonrası yanlış satırlar gizli: {vis}')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    eq(_kf_hidden(a), 8, 'sıralamayı geri al:')
    # sütun silinince ölçüt kayar, geri al döndürür
    a.ev("app.wb.shift(app.wb.active, 'c', 0, -1)"); pg.wait_for_timeout(150)
    eq(a.ev('app.wb.sheet.filter.crit'), {'7': ['Aktif']}, 'A silindi, ölçüt bir sola:')
    a.ev("app.wb.undo()"); pg.wait_for_timeout(150)
    eq(a.ev('app.wb.sheet.filter.crit'), {'8': ['Aktif']}, 'geri al:')
    # süzgeci kaldır
    _kf_open(a, 8)
    pg.locator('.af .af-act', has_text='süzgecini kaldır').click(); pg.wait_for_timeout(200)
    eq((a.ev('app.wb.sheet.filter.crit'), _kf_hidden(a)), ({}, 0), 'süzgecini kaldır:')
    # koyu tema
    pg.click('#btnTheme'); pg.wait_for_timeout(200)
    _kf_open(a, 1)
    bg = a.ev("getComputedStyle(document.querySelector('.af')).backgroundColor")
    ok(bg != 'rgb(255, 255, 255)', f'koyu temada kutu açık renk: {bg}')
    a.shot('klasik_suzgec_koyu.png')
    pg.keyboard.press('Escape'); pg.click('#btnTheme'); pg.wait_for_timeout(150)
    pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(150)
    ok(a.ev('!app.wb.sheet.filter'), 'Ctrl+Shift+L süzgeci kapatmadı')
    # 375 px: alttan açılan sayfa
    n = App(a.ctx.browser, a.pg.url.rsplit('/', 1)[0], width=375, height=740)
    try:
        n.cell(2, 1); n.pg.keyboard.press('Control+Shift+L'); n.pg.wait_for_timeout(150)
        _kf_open(n, 1)
        g = n.ev("(() => { const A = document.querySelector('.af').getBoundingClientRect(); return [Math.round(A.left), Math.round(A.right), Math.round(A.bottom), innerWidth, innerHeight, document.querySelector('.af').classList.contains('af-sheet')]; })()")
        ok(g[5] and g[0] == 0 and g[1] == g[3] and abs(g[2] - g[4]) <= 1, f'375 px alttan sayfa değil: {g}')
        n.shot('klasik_suzgec_375.png')
        n.pg.locator('.af .af-rows .af-row', has_text='Ayşe Demir').click(); n.pg.click('.af .af-ok'); n.pg.wait_for_timeout(200)
        eq(n.ev('app.wb.sheet.filterR.size'), 2, '375 px süzgeç:')
    finally:
        n.close()


SIL_ST = '''(() => { const sh = app.wb.sheet, cs = [...sh.cells.values()];
    return { f: sh.filter ? [sh.filter.r1, sh.filter.r2] : null, hid: sh.filterR.size, bg: cs.filter(c => c.s && c.s.bg).length, val: cs.filter(c => c.v != null || c.f != null).length,
             a1: app.wb.value(0, 0, 0), a1bg: ((app.wb.cell(0, 0, 0) || {}).s || {}).bg || null, cf: sh.cf.length }; })()'''


@test('Silince normale döner: Ctrl+T tablo → Ctrl+A + Delete (süzgeç, renk, kural kalkar) · geri al / yinele · süzgeçte yalnız görünen silinir · başlık satırı silinince ▾ kalkar · kes-yapıştır tabloyu taşır')
def t_sil_normale(a):
    pg = a.pg
    a.cell(2, 1); pg.keyboard.press('Control+t'); pg.wait_for_timeout(250)
    pg.locator('.dlg-back .btn', has_text='Uygula').click(); pg.wait_for_timeout(250)
    a.ev("(() => { const wb = app.wb; wb.begin(); wb.snapSheet(wb.active); wb.sheet.cf.push({ type: 'gt', a: 50, range: { r1: 1, c1: 3, r2: 14, c2: 3 }, style: { bg: '#fee2e2' } }); wb.end(); })()")
    pg.wait_for_timeout(150)
    s0 = a.ev(SIL_ST); rows0 = a.ev('app.wb.dims(app.wb.active).rows')
    ok(s0['f'] == [0, 14] and s0['bg'] > 100 and s0['a1bg'] and s0['cf'] >= 1, f'tablo kurulmadı: {s0}')
    # hepsini seç + Delete: sayfa normale döner
    a.cell(3, 3); pg.keyboard.press('Control+a'); pg.keyboard.press('Delete'); pg.wait_for_timeout(250)
    s1 = a.ev(SIL_ST)
    eq([s1['f'], s1['bg'], s1['val'], s1['cf']], [None, 0, 0, 0], 'Ctrl+A + Delete sonrası (süzgeç, renk, değer, kural):')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(250)
    eq(a.ev(SIL_ST), s0, 'geri al hepsini döndürür:')
    pg.keyboard.press('Control+y'); pg.wait_for_timeout(250)
    eq(a.ev(SIL_ST)['f'], None, 'yinele:')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(250)
    # tek hücre Delete: içerik + biçim gider, tablo kalır
    a.cell(3, 1); pg.keyboard.press('Delete'); pg.wait_for_timeout(200)
    eq([a.ev('app.wb.cell(0, 3, 1) || null'), a.ev(SIL_ST)['f']], [None, [0, 14]], 'tek hücre normal, tablo yerinde:')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    # süzgeç açıkken Delete yalnız görünen satırları temizler
    a.ev("(() => { app.wb.sheet.filter.crit = { 8: ['Aktif'] }; app.applyFilter(); app.grid.render(); })()"); pg.wait_for_timeout(150)
    eq(_kf_hidden(a), 8, 'süzgeç (Aktif):')
    a.ev("app.setSel({ r: 1, c: 0, r1: 1, c1: 0, r2: 14, c2: 8 })"); pg.keyboard.press('Delete'); pg.wait_for_timeout(250)
    vis = a.ev("(() => { const sh = app.wb.sheet; let v = 0, h = 0; for (let r = 1; r <= 14; r++) { if (app.wb.value(0, r, 0) == null) continue; if (sh.filterR.has(r)) h++; else v++; } return [v, h, !!sh.filter]; })()")
    eq(vis, [0, 8, True], 'görünen silindi, gizli 8 satırın verisi duruyor, süzgeç sürer:')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    # başlık satırını sil (satır sil): süzgeç kalkar, gizli satırlar görünür; geri al döndürür
    a.ev("(() => { app.setSel({ r: 0, c: 0, r1: 0, c1: 0, r2: 0, c2: app.grid.nC - 1 }); app.deleteRows(); })()"); pg.wait_for_timeout(250)
    eq([a.ev(SIL_ST)['f'], _kf_hidden(a)], [None, 0], 'başlık satırı silindi:')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    eq([a.ev(SIL_ST)['f'], _kf_hidden(a)], [[0, 14], 8], 'geri al süzgeci döndürür:')
    # süzgeçliyken satır sil: yalnız görünen satırlar silinir
    a.ev("(() => { app.setSel({ r: 1, c: 0, r1: 1, c1: 0, r2: 14, c2: app.grid.nC - 1 }); app.deleteRows(); })()"); pg.wait_for_timeout(250)
    left = a.ev("(() => { const out = []; for (let r = 1; r <= 8; r++) out.push(app.wb.display(0, r, 8)); return [out, app.wb.sheet.filter && app.wb.sheet.filter.r2]; })()")
    ok(left[1] == 8 and all(x and x != 'Aktif' for x in left[0]), f'süzgeçliyken satır sil: gizli satırlar kalmalı: {left}')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    eq(a.ev('app.wb.dims(app.wb.active).rows'), rows0, 'geri al: satırlar döndü')
    # kes-yapıştır: tablo (süzgeç + kural) yeni yere taşınır, eski yer normal kalır
    a.ev("(() => { app.wb.sheet.filter.crit = {}; app.applyFilter(); app.grid.render(); })()")
    a.ev("app.setSel({ r: 0, c: 0, r1: 0, c1: 0, r2: 14, c2: 8 })"); pg.keyboard.press('Control+x'); pg.wait_for_timeout(150)
    a.ev("app.setSel({ r: 20, c: 0, r1: 20, c1: 0, r2: 20, c2: 0 })"); pg.keyboard.press('Control+v'); pg.wait_for_timeout(400)
    s2 = a.ev(SIL_ST); cf = a.ev("app.wb.sheet.cf.map(x => x.range.r1)")
    ok(s2['f'] == [20, 34] and s2['a1'] is None and s2['a1bg'] is None and all(r >= 20 for r in cf), f'kes-yapıştır: {s2} kurallar: {cf}')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(250)
    eq(a.ev(SIL_ST)['f'], [0, 14], 'kes-yapıştır geri al:')


AF_NODES = "[...document.querySelectorAll('.af .af-rows .af-row')].map(r => [r.querySelector('.af-t').textContent, r.querySelector('.af-n').textContent, r.querySelector('input').checked ? 1 : r.querySelector('input').indeterminate ? 2 : 0])"


@test('Süzgeç: tarih ağacı (yıl › ay › gün), renge göre süz, Yeniden uygula (düzenleme satırı gizlemez), xlsx dışa aktarma bozulmaz')
def t_suzgec_agac_renk(a):
    pg = a.pg
    a.cell(2, 1); pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(150)
    # tarih ağacı
    _kf_open(a, 2)
    eq([x[0] for x in a.ev(AF_NODES)], ['2026'], 'Tarih sütunu ağaç (tek yıl):')
    pg.click('.af .af-node[data-id="y2026"] .af-tw'); pg.click('.af .af-node[data-id="y2026m11"] .af-tw'); pg.wait_for_timeout(80)
    nd = a.ev(AF_NODES)
    eq([x[0] for x in nd[:3]], ['2026', 'Kasım', '18'], 'yıl › ay › gün:')
    eq([x[1] for x in nd if x[0] == '28'], ['3'], '28 Kasım adedi:')
    pg.click('.af .af-node[data-id="y2026m11d28"] label'); pg.wait_for_timeout(40)
    st = {x[0]: x[2] for x in a.ev(AF_NODES)}
    ok(st['28'] == 0 and st['Kasım'] == 2 and st['2026'] == 2, f'üç durum: {st}')
    a.shot('klasik_suzgec_agac.png')
    pg.click('.af .af-ok'); pg.wait_for_timeout(200)
    eq(_kf_hidden(a), 3, '28 Kasım gizli:')
    _kf_open(a, 2); pg.keyboard.type('kasım'); pg.wait_for_timeout(80)
    eq([x[0] for x in a.ev(AF_NODES)], ['2026', 'Kasım'], 'arama "kasım":')
    pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
    eq((_kf_hidden(a), a.ev('app.wb.sheet.filter.crit')), (0, {}), 'kasım = hepsi → ölçüt kalkar:')
    # renge göre süz
    a.ev("(() => { const wb = app.wb, si = wb.active; wb.begin(); for (const r of [1, 2, 3]) wb.setStyle(si, r, 8, { bg: '#fde68a' }); wb.setStyle(si, 4, 8, { fc: '#DC2626' }); wb.end(); })()")
    pg.wait_for_timeout(150)
    _kf_open(a, 8)
    sw = a.ev("[...document.querySelectorAll('.af .af-sw')].map(b => [b.dataset.kind, b.dataset.val, b.querySelector('small').textContent])")
    eq(sw, [['fill', '#fde68a', '3'], ['fill', '', '11'], ['font', '#dc2626', '1'], ['font', '', '13']], 'renk kutucukları:')
    a.shot('klasik_suzgec_renk.png')
    pg.click('.af .af-sw[data-kind="fill"][data-val="#fde68a"]'); pg.wait_for_timeout(200)
    eq((_kf_hidden(a), a.ev('app.wb.sheet.filter.colors')), (11, {'8': {'kind': 'fill', 'val': '#fde68a'}}), 'hücre rengine göre:')
    # xlsx dışa aktarma: süzgeç alanı + gizli satırlar yazılır, hata yok
    pg.click('#btnMenu'); pg.wait_for_selector('[data-exp=xlsx]')
    with pg.expect_download(timeout=20000) as d:
        pg.click('[data-exp=xlsx]')
    path = os.path.join(TMP, 'renk_suzgec.xlsx'); d.value.save_as(path)
    with zipfile.ZipFile(path) as z:
        x1 = z.read('xl/worksheets/sheet1.xml').decode('utf-8')
    ok('<autoFilter' in x1 and x1.count('hidden="1"') >= 11, 'xlsx: autoFilter / gizli satırlar yazılmadı')
    # değer listesi rengin yerine geçer; düzenleme satırı gizlemez; Yeniden uygula
    _kf_open(a, 8); pg.keyboard.type('akt'); pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
    eq((a.ev('app.wb.sheet.filter.colors'), _kf_hidden(a)), ({}, 8), 'değer listesi renk ölçütünün yerine:')
    a.type_cell(1, 8, 'Bitti')
    ok(not a.ev('app.wb.sheet.filterR.has(1)') and _kf_hidden(a) == 8, 'düzenlenen satır Yeniden uygula\'ya kadar görünür kalmalı (Excel)')
    _kf_open(a, 8)
    pg.locator('.af .af-act', has_text='Yeniden uygula').click(); pg.wait_for_timeout(200)
    ok(a.ev('app.wb.sheet.filterR.has(1)') and _kf_hidden(a) == 9, 'Yeniden uygula satırı gizlemedi')
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
    eq(_kf_hidden(a), 8, 'Yeniden uygula geri alınır:')
    ok(a.ev("!!document.querySelector('[data-a=\"filterReapply\"]')"), 'Veri şeridinde "Yeniden uygula" düğmesi yok')
    a.ev("app.act('filterReapply')"); pg.wait_for_timeout(150)
    eq(_kf_hidden(a), 9, 'şerit eylemi Yeniden uygula:')
    # koyu tema renk + ağaç
    pg.click('#btnTheme'); pg.wait_for_timeout(200)
    _kf_open(a, 2); pg.click('.af .af-node[data-id="y2026"] .af-tw'); pg.wait_for_timeout(250)
    a.shot('klasik_suzgec_agac_koyu.png')
    pg.keyboard.press('Escape'); pg.click('#btnTheme'); pg.wait_for_timeout(100)


@test('Dar ekranda panel çekmece olur')
def t_narrow(a):
    pass  # ayrı pencere boyutuyla run() içinde açılır


@test('XP ön izleme akışı (host.preview): klasik ızgara, Vazgeç yazmaz, Onayla yazar')
def t_preview(a):
    # modern arayüzün kullanacağı akış: aynı host, preview:true
    start = "window.__pv = XP.runCommand(Object.assign({}, app.host, { preview: true }), 'new Tutar() all'); 0"
    a.ev(start)
    a.pg.wait_for_selector('.xp-prevdlg .xp-pg')
    ok(a.pg.locator('.xp-prevdlg .xp-pg thead th', has_text='A').count() >= 1, 'sütun harfleri yok')
    ok(a.pg.locator('.xp-prevdlg .xp-pg td.xp-hl').count() > 10, 'yeni hücreler vurgulu değil')
    ok('yeni sayfa' in a.pg.inner_text('.xp-prev-sum'), 'özet: ' + a.pg.inner_text('.xp-prev-sum'))
    a.shot('klasik_onizleme.png')
    a.pg.locator('.xp-prevdlg .dlg-foot .btn', has_text='Vazgeç').click()
    a.pg.wait_for_selector('.xp-prevdlg', state='detached')
    eq(a.sheets(), ['Sayfa1', 'Sayfa2', 'Arsiv'], 'Vazgeç sonrası sayfalar:')
    a.ev(start)                                     # Esc = Vazgeç
    a.pg.wait_for_selector('.xp-prevdlg .xp-pg'); a.pg.keyboard.press('Escape')
    a.pg.wait_for_selector('.xp-prevdlg', state='detached')
    eq(a.sheets(), ['Sayfa1', 'Sayfa2', 'Arsiv'], 'Esc sonrası sayfalar:')
    a.ev(start)                                     # düğmeyle Onayla
    a.pg.wait_for_selector('.xp-prevdlg .xp-pg')
    a.pg.locator('.xp-prevdlg .dlg-foot .btn', has_text='Onayla').click()
    a.pg.wait_for_function("app.wb.sheets.length === 4")
    a.pg.wait_for_selector('.xp-prevdlg', state='detached')
    eq(a.sheets()[3], 'Sonuç', 'Onayla sonrası yeni sayfa:')
    a.ev(start)                                     # Enter = Onayla (tek kez)
    a.pg.wait_for_selector('.xp-prevdlg .xp-pg'); a.pg.keyboard.press('Enter')
    a.pg.wait_for_function("app.wb.sheets.length === 5")
    a.pg.wait_for_selector('.xp-prevdlg', state='detached')
    a.pg.wait_for_timeout(300)
    eq(len(a.sheets()), 5, 'Enter tek kez onaylamalı;')
    # yazmayan komut ön izlemesiz
    a.ev("XP.runCommand(Object.assign({}, app.host, { preview: true }), 'list if Adet > 100')")
    a.pg.wait_for_selector('.xp-listdlg')
    eq(a.pg.locator('.xp-prevdlg').count(), 0, 'list için ön izleme açılmamalı;')
    a.close_dialogs()


@test('XP.commandBar bileşeni (modern için): rozet, renklendirme, komut ve formül', needs_fresh=False)
def t_cbar(a):
    a.close_dialogs()
    a.ev("(() => { const el = XP.commandBar(app.host); el.id = 'tbar'; el.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:80'; document.body.append(el); })()")
    a.cell(30, 2)
    a.pg.wait_for_timeout(100)
    a.pg.click('#tbar .xp-cinp'); a.pg.keyboard.press('Control+A')
    a.pg.keyboard.type('list if Adet > 100', delay=5); a.pg.wait_for_timeout(300)
    eq(a.pg.inner_text('#tbar .xp-badge'), 'Komut', 'rozet:')
    ok(a.pg.locator('#tbar .xp-cov .xp-t-kw').count() >= 1, 'renklendirme yok')
    a.pg.keyboard.press('Enter')
    a.pg.wait_for_selector('.xp-listdlg')
    eq(a.pg.locator('.xp-listdlg tbody tr').count(), 2, 'Adet > 100:')
    a.pg.wait_for_timeout(400)
    ok(not a.ev("document.querySelector('.xp-hint').classList.contains('show')"), 'gönderimden sonra ipucu balonu pencerenin üstünde kalmamalı')
    a.close_dialogs()
    a.pg.click('#tbar .xp-cinp'); a.pg.keyboard.press('Control+A')
    a.pg.keyboard.type('=TOPLA(D2:D3)', delay=5); a.pg.wait_for_timeout(200)
    eq(a.pg.inner_text('#tbar .xp-badge'), 'Formül', 'rozet:')
    a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(300)
    eq(a.val(30, 2), 180, 'commandBar formülü hücreye yazmalı:')
    a.ev("document.getElementById('tbar').remove()")


@test('Sütuna uygula: Enter sonrası teklif → bütün veri satırları, özet satırı korunur, gizli satır dolar, tek Ctrl+Z')
def t_col_offer(a):
    a.type_cell(15, 6, '=TOPLA(G2:G15)')                    # G16: özet satırı (asla yazılmamalı)
    eq(a.offer(), None, 'aralık formülünde teklif olmamalı:')
    a.type_cell(9, 6, '5')                                  # G10 dolu → üzerine yazma onayı
    a.ev("app.wb.sheets[0].filterR.add(4)")                 # 5. satır süzgeçle gizli
    a.ev("(() => { app.wb.begin(); app.wb.setStyle(0, 2, 6, { nf: '#,##0.00 ₺' }); app.wb.end(); })()")
    a.clear_toast()
    a.type_cell(2, 6, '=F3*0,2')
    eq(a.ev('app.sel.r'), 3, 'Enter sonrası imleç bir alta inmeli:')
    btn = a.offer()
    ok(btn and '14 satır' in btn and '1 dolu' in btn, f'teklif düğmesi: {btn!r}')
    a.shot('klasik_sutuna_uygula_teklif.png')
    a.pg.click('#toast .toast-act')
    a.pg.wait_for_selector('.dlg .btn.primary')
    ok('1 dolu' in a.pg.inner_text('.dlg-body'), 'onayda dolu hücre sayısı yok')
    a.pg.locator('.dlg .btn.primary').click(); a.pg.wait_for_timeout(300)
    for r in range(1, 15):
        eq(a.f(r, 6), f'F{r + 1}*0.2', f'G{r + 1}:')
    eq(a.f(15, 6), 'SUM(G2:G15)', 'özet satırı değişmemeli:')
    eq(a.ev("(app.wb.cell(0, 1, 6).s || {}).nf"), '#,##0.00 ₺', 'sayı biçimi taşınmalı:')
    eq(a.ev("(app.wb.cell(0, 9, 6).s || {}).nf"), '#,##0.00 ₺', 'dolu hücreye de biçim:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq(a.f(1, 6), None, 'Ctrl+Z: G2 boşalmalı;'); eq(a.f(14, 6), None, 'Ctrl+Z: G15:')
    eq(a.val(9, 6), 5, 'Ctrl+Z: G10 eski değer:'); eq(a.f(2, 6), 'F3*0.2', 'Ctrl+Z: kaynak formül kalmalı:')
    # teklif çıkmayan durumlar
    for (r, c, t, why) in [(4, 5, '=D5*E5', 'sütun zaten aynı'), (2, 7, '=$F$3*2', 'tam sabit başvuru'), (3, 7, '=TOPLA(D2:D15)', 'yalnız aralık'), (0, 10, '=F1', 'tablo dışı / başlık')]:
        a.clear_toast(); a.type_cell(r, c, t)
        eq(a.offer(), None, f'{why} ({t}) teklif olmamalı:')
    a.clear_toast(); a.type_cell(5, 7, '=$D6*E$2')             # karışık: satırı göreli $D6 → teklif
    ok(a.offer(), 'karışık başvuruda ($D6) teklif çıkmalı')
    # yukarı kaydırmada 1. satırın üstüne çıkan başvuru: o satırlar atlanır ve sayılır
    a.clear_toast(); a.type_cell(5, 9, '=D2*E6')
    ok(a.offer(), 'J6 teklifi yok')
    a.pg.click('#toast .toast-act'); a.pg.wait_for_timeout(300)
    ok('3 satır atlandı' in a.toast_text(), 'atlanan satır sayısı: ' + a.toast_text())
    eq([a.f(r, 9) for r in (1, 2, 3)], [None, None, None], 'bozuk formül yazılmamalı:')
    eq(a.f(4, 9), 'D1*E5', 'J5:'); eq(a.f(14, 9), 'D11*E15', 'J15:')


@test('Sütuna uygula: tek satırlı tablo, başka sayfa başvurusu, sayfadaki ikinci tablo, boş sayfa')
def t_col_cases(a):
    a.tab('Arsiv')
    for c, t in enumerate(['Ad', 'Adet', 'Kat']):
        a.type_cell(0, c, t)
    a.type_cell(1, 0, 'x'); a.type_cell(1, 1, '3')
    a.clear_toast(); a.type_cell(1, 2, '=B2*2')
    eq(a.offer(), None, 'tek veri satırında teklif olmamalı:')
    a.type_cell(2, 0, 'y'); a.type_cell(2, 1, '4')
    a.clear_toast(); a.type_cell(1, 2, '=B2*3')
    btn = a.offer(); ok(btn and '2 satır' in btn, f'iki satırlı tablo teklifi: {btn!r}')
    a.pg.click('#toast .toast-act'); a.pg.wait_for_timeout(250)
    eq(a.f(2, 2), 'B3*3', 'C3:')
    a.clear_toast(); a.type_cell(1, 3, '=Sayfa1!D2*B2')
    ok(a.offer(), 'başka sayfa başvurulu formülde teklif çıkmalı')
    a.pg.click('#toast .toast-act'); a.pg.wait_for_timeout(250)
    eq(a.f(2, 3), 'Sayfa1!D3*B3', 'D3 (başka sayfa):')
    # aynı sayfada ikinci tablo (ilk tablonun altında)
    for c, t in enumerate(['Urun', 'Fiyat', 'Cift']):          # (Playwright ızgarada ilk harf Ç/Ü olunca tuş olayı göndermiyor)
        a.type_cell(10, c, t)
    a.type_cell(11, 0, 'a'); a.type_cell(11, 1, '2'); a.type_cell(12, 0, 'b'); a.type_cell(12, 1, '5')
    a.clear_toast(); a.type_cell(11, 2, '=B12*2')
    ok(a.offer(), 'ikinci tabloda teklif çıkmalı')
    a.pg.click('#toast .toast-act'); a.pg.wait_for_timeout(250)
    eq(a.f(12, 2), 'B13*2', 'ikinci tablo C13:'); eq(a.val(10, 2), 'Cift', 'başlık değişmemeli:')
    # boş sayfa: formül yazılır, teklif yok, çift tık bildirim verir
    a.pg.click('#btnAddSheet'); a.pg.wait_for_timeout(200)
    a.clear_toast(); a.type_cell(0, 0, '=B1*2')
    eq(a.offer(), None, 'boş sayfada teklif olmamalı:')
    a.cell(0, 0); a.pg.mouse.dblclick(*a.handle_xy()); a.pg.wait_for_timeout(200)
    ok('doldurulacak satır yok' in a.toast_text(), 'boş sayfada çift tık bildirimi: ' + a.toast_text())


@test('Sütuna uygula: 20 000 satırlık tablo hızlı, tek Ctrl+Z')
def t_col_big(a):
    a.ev('''(() => { const wb = app.wb; wb.addSheet('Büyük'); const si = wb.active; wb.begin();
        ['A', 'B', 'C'].forEach((t, c) => wb.setCell(si, 0, c, { v: t }));
        for (let r = 1; r <= 20000; r++) { wb.setCell(si, r, 0, { v: r }); wb.setCell(si, r, 1, { v: 2 }); }
        wb.end(); wb.undoS = []; app.refreshSheet(); app.updateUndo(); })()''')
    a.clear_toast()
    t0 = time.time(); a.type_cell(1, 2, '=A2*B2')
    btn = a.offer(100); t1 = time.time()
    ok(btn and '20000 satır' in btn, f'teklif: {btn!r}')
    a.pg.click('#toast .toast-act')
    a.pg.wait_for_function('app.wb.value(app.wb.active, 20000, 2) === 40000', timeout=15000)
    t2 = time.time()
    print(f'      (20 000 satır: yazma+teklif {t1 - t0:.2f} sn, uygulama {t2 - t1:.2f} sn)')
    ok(t2 - t1 < 5, f'uygulama yavaş: {t2 - t1:.1f} sn')
    eq(a.f(20000, 2), 'A20001*B20001', 'son satır:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(400)
    eq(a.f(20000, 2), None, 'tek Ctrl+Z son satırı boşaltmalı;'); eq(a.f(1, 2), 'A2*B2', 'kaynak kalmalı:')


@test('Doldurma tutamacına çift tık: tablonun son veri satırına kadar (özet hariç), tablo dışında yan sütuna kadar')
def t_dbl_handle(a):
    a.command('Tutar() sum')                                # F16 = SUM(F2:F15) özet satırı
    a.type_cell(1, 6, '=F2*0,2'); a.clear_toast()
    a.cell(1, 6)
    a.pg.mouse.dblclick(*a.handle_xy()); a.pg.wait_for_timeout(300)
    eq(a.f(14, 6), 'F15*0.2', 'G15:'); eq(a.f(15, 6), None, 'özet satırına (G16) yazılmamalı:')
    eq(a.ev('[app.sel.r1, app.sel.r2]'), [1, 14], 'doldurulan alan seçili olmalı:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq(a.f(5, 6), None, 'Ctrl+Z:'); eq(a.f(1, 6), 'F2*0.2', 'kaynak kalmalı:')
    # tablo dışı (Sayfa2'de uzakta küçük blok): yan sütunun dolu olduğu yere kadar
    a.tab('Sayfa2')
    for i in range(5):
        a.type_cell(19 + i, 4, str(i + 1))
    a.type_cell(19, 5, '=E20*2'); a.clear_toast()
    a.cell(19, 5); a.pg.mouse.dblclick(*a.handle_xy()); a.pg.wait_for_timeout(300)
    eq(a.f(23, 5), 'E24*2', 'F24:'); eq(a.f(24, 5), None, 'F25 boş kalmalı:')
    a.cell(29, 7); a.pg.mouse.dblclick(*a.handle_xy()); a.pg.wait_for_timeout(200)
    ok('doldurulacak satır yok' in a.toast_text(), 'yalnız hücrede bildirim: ' + a.toast_text())


@test('Ctrl+Enter: tek aralık, Ctrl ile çoklu seçim, değer, bütün sütun (başlık/özet hariç), tek hücre, komut')
def t_ctrl_enter(a):
    a.cell(1, 6); a.shift_click(4, 6)
    a.edit_ctrl_enter('=F2*2')
    eq([a.f(r, 6) for r in range(1, 5)], ['F2*2', 'F3*2', 'F4*2', 'F5*2'], 'G2:G5:')
    eq(a.ev('[app.sel.r, app.sel.r1, app.sel.r2, !!app.grid.editing]'), [1, 1, 4, False], 'seçim yerinde kalmalı:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq([a.f(r, 6) for r in range(1, 5)], [None] * 4, 'tek Ctrl+Z:')
    a.cell(1, 7); a.cell(4, 7, ctrl=True); a.cell(8, 7, ctrl=True)
    a.edit_ctrl_enter('=D9+1')
    eq([a.f(1, 7), a.f(4, 7), a.f(8, 7)], ['D2+1', 'D5+1', 'D9+1'], 'çoklu seçim (etkin hücreye göre kayma):')
    eq(a.f(2, 7), None, 'seçilmeyen hücre:')
    a.cell(1, 9); a.cell(3, 9, ctrl=True)
    a.edit_ctrl_enter('Tamam')
    eq([a.val(1, 9), a.val(3, 9), a.val(2, 9)], ['Tamam', 'Tamam', None], 'değer:')
    a.click(a.col_xy(6))
    a.edit_ctrl_enter('=F1*10')
    eq(a.val(0, 6), 'KDV', 'başlık değişmemeli:'); eq(a.f(1, 6), 'F2*10', 'G2:'); eq(a.f(14, 6), 'F15*10', 'G15:'); eq(a.f(15, 6), None, 'tablo altı:')
    a.cell(19, 6); a.edit_ctrl_enter('abc')
    eq(a.val(19, 6), 'abc', 'tek hücre:'); eq(a.ev('app.sel.r'), 19, 'tek hücrede imleç yerinde:')
    a.cell(1, 10); a.shift_click(2, 10)
    a.edit_ctrl_enter('list if Adet > 100')
    a.pg.wait_for_selector('.xp-listdlg')
    eq(a.val(1, 10), None, 'komut hücreye yazılmamalı:')
    a.close_dialogs()


@test('Panel kartı: "Sütuna uygula" (örnek satır etkin satıra taşınır), aralık kartında düğme yok, tek Ctrl+Z')
def t_card_column(a):
    a.cell(4, 6)
    if not a.ev('app.panel.isOpen()'):
        a.pg.click('#btnPanel')
    a.pg.click('.xp-tab[data-tab=cards]')
    a.pg.fill('.xp-search', 'yuvarla'); a.pg.wait_for_timeout(150)
    a.pg.locator('.xp-card .xp-card-h').first.click()
    a.pg.locator('.xp-card.open [data-act=column]').click(); a.pg.wait_for_timeout(300)
    eq(a.f(4, 6), 'ROUND(F5*0.2,2)', 'G5 (etkin):'); eq(a.f(1, 6), 'ROUND(F2*0.2,2)', 'G2:'); eq(a.f(14, 6), 'ROUND(F15*0.2,2)', 'G15:')
    a.pg.fill('.xp-search', 'topla'); a.pg.wait_for_timeout(150)
    a.pg.locator('.xp-card .xp-card-h').first.click()
    eq(a.pg.locator('.xp-card.open [data-act=column]').count(), 0, 'TOPLA(D2:D15) kartında Sütuna uygula olmamalı;')
    a.cell(25, 2); a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq([a.f(4, 6), a.f(1, 6)], [None, None], 'tek Ctrl+Z hepsini geri almalı:')
    # şerit: Doldur → Sütuna uygula (etkin hücredeki formül)
    a.type_cell(1, 7, '=D2*3'); a.clear_toast(); a.cell(1, 7)
    a.pg.locator('#tabs .tab', has_text='Veri').click(); a.pg.wait_for_timeout(100)
    a.pg.click('[data-a=fillMenu]'); a.menu_click('Sütuna uygula'); a.pg.wait_for_timeout(300)
    eq(a.f(14, 7), 'D15*3', 'şerit Sütuna uygula H15:')


@test('`=formül to Sütun`: harf, başlık adı + rows, yeni sütun, üzerine yazma onayı, hata, formül çubuğu')
def t_formula_to(a):
    a.type_cell(29, 10, '=D2*E2 to G'); a.pg.wait_for_timeout(300)
    eq(a.f(29, 10), None, 'yazılan hücre boş kalmalı:')
    eq([a.f(1, 6), a.f(14, 6)], ['D2*E2', 'D15*E15'], 'to G:')
    eq(a.ev('[app.sel.r1, app.sel.c1, app.sel.r2]'), [1, 6, 14], 'sütun seçilmeli:')
    ok('14 satıra' in a.toast_text(), 'bildirim: ' + a.toast_text())
    a.type_cell(29, 10, '=D2*E2 to Net rows 5:15'); a.pg.wait_for_timeout(300)
    eq([a.f(3, 7), a.f(4, 7), a.f(14, 7)], [None, 'D5*E5', 'D15*E15'], 'to Net rows 5:15:')
    a.type_cell(29, 10, '=D2*2 to Yeni_Ad'); a.pg.wait_for_timeout(300)
    eq(a.val(0, 9), 'Yeni Ad', 'yeni sütun başlığı:'); eq(a.f(1, 9), 'D2*2', 'yeni sütun J2:')
    a.type_cell(29, 10, '=D2*E2*2 to Tutar')
    a.pg.wait_for_selector('.dlg .btn.primary')
    ok('14 dolu' in a.pg.inner_text('.dlg-body'), 'onay metni: ' + a.pg.inner_text('.dlg-body'))
    a.pg.locator('.dlg .dlg-foot .btn', has_text='Vazgeç').click(); a.pg.wait_for_timeout(250)
    eq(a.f(1, 5), 'D2*E2', 'Vazgeç: Tutar değişmemeli:')
    a.cell(29, 10); a.pg.keyboard.type('=D2 to 5x', delay=5); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(250)
    ok('sütun bulunamadı' in a.toast_text(), 'hata bildirimi: ' + a.toast_text())
    ok(a.ev('!!app.grid.editing'), 'hatada düzenleme sürmeli')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(100)
    # formül çubuğu: rozet + Enter, tek Ctrl+Z
    a.cell(29, 10); a.pg.click('#fInput'); a.pg.keyboard.press('Control+A')
    a.pg.keyboard.type('=D2*3 to H rows first 3', delay=4); a.pg.wait_for_timeout(350)
    eq(a.pg.inner_text('#fbar .xp-badge'), 'Formül → sütun', 'rozet:')
    ok('3 satıra yazılır' in a.pg.inner_text('.xp-hint.show'), 'ipucu: ' + a.pg.inner_text('.xp-hint.show'))
    a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(300)
    eq([a.f(1, 7), a.f(3, 7)], ['D2*3', 'D4*3'], 'çubuktan to H rows first 3:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq([a.f(1, 7), a.f(3, 7), a.f(4, 7)], [None, None, 'D5*E5'], 'tek Ctrl+Z:')


def wait_hist(a, line, before):
    a.pg.wait_for_function('([l, t]) => XP.state.hist[0] && XP.state.hist[0].line === l && XP.state.hist[0].t > t', arg=[line, before], timeout=10000)
    a.pg.wait_for_timeout(150)
    return a.ev('XP.state.hist[0]')


@test('Boru hattı: boş hücreye komut oraya yazar, to K name, üzerine yazma onayı, Düzelt düğmesi, yalın choose penceresi')
def t_pipe(a):
    # 1) tablo dışındaki boş hücreye yazılan komut: sonuç o hücreden aşağı
    t0 = a.ev('XP.state.hist.length ? XP.state.hist[0].t : 0')
    a.type_cell(19, 10, 'list Ürün choose 1,3')
    h = wait_hist(a, 'list Ürün choose 1,3', t0); ok(h['ok'], 'etkin hücre: ' + h['msg'])
    eq([a.val(19, 10), a.val(20, 10), a.val(21, 10)], ['Kalem', 'Çanta', None], 'K20:K21:')
    ok("K20'den aşağı 2 değer" in h['msg'], 'ileti: ' + h['msg'])
    # 2) to K name Seçilen (çubuktan) + tek Ctrl+Z
    a.command('list Ürün choose 1,2 to K name Seçilen')
    eq([a.val(0, 10), a.val(1, 10), a.val(2, 10)], ['Seçilen', 'Kalem', 'Defter'], 'to K name:')
    # 3) dolu hücrenin üzerine: onay kutusu; Vazgeç yazmaz, Üzerine yaz yazar
    a.bar('list Müşteri choose 1 to K')
    a.pg.wait_for_selector('.dlg .btn.primary', timeout=8000)
    ok('dolu hücrenin üzerine' in a.pg.inner_text('.dlg-body'), 'onay metni: ' + a.pg.inner_text('.dlg-body'))
    a.pg.locator('.dlg .dlg-foot .btn', has_text='Vazgeç').click(); a.pg.wait_for_timeout(300)
    eq(a.val(1, 10), 'Kalem', 'Vazgeç: K2 değişmemeli:')
    m1 = a.val(1, 1)
    a.bar('list Müşteri choose 1 to K')
    a.pg.wait_for_selector('.dlg .btn.primary', timeout=8000)
    a.pg.locator('.dlg .dlg-foot .btn', has_text='Üzerine yaz').click(); a.pg.wait_for_timeout(400)
    eq(a.val(1, 10), m1, 'Üzerine yaz: K2 = 1. müşteri:')
    a.pg.keyboard.press('Escape')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq(a.val(1, 10), 'Kalem', 'tek Ctrl+Z:')
    # 4) yazım hatası: "Düzelt: color" düğmesi düzeltilmiş komutu ÇUBUĞA yazar (kendiliğinden çalıştırmaz), Enter uygular
    a.bar('list Ürün choose 1 to L clor green')
    a.pg.wait_for_selector('.xp-errbox .xp-fix', timeout=8000)
    ok('`color` mı?' in a.pg.inner_text('.xp-errbox'), 'hata kutusu: ' + a.pg.inner_text('.xp-errbox'))
    eq(a.val(1, 11), None, 'hatalı komut yazmamalı:')
    eq(a.pg.inner_text('.xp-errbox .xp-fix'), 'Düzelt: color')
    t0 = a.ev('XP.state.hist[0].t')
    a.pg.click('.xp-errbox .xp-fix'); a.pg.wait_for_timeout(300)
    eq(a.pg.input_value('#fInput'), 'list Ürün choose 1 to L color green', 'Düzelt çubuğa yazmalı:')
    eq(a.val(1, 11), None, 'Düzelt kendiliğinden çalıştırmamalı:')
    a.pg.focus('#fInput'); a.pg.keyboard.press('Enter')
    h = wait_hist(a, 'list Ürün choose 1 to L color green', t0); ok(h['ok'], 'düzeltilmiş: ' + h['msg'])
    eq(a.val(1, 11), 'Kalem'); ok(a.ev("(app.wb.cell(0,1,11)||{s:{}}).s.bg") == '#c6efce', 'L2 yeşil olmalı')
    # 5) yalın choose: işaretli liste penceresi → Çalıştır
    a.bar('list Ürün choose append to L')
    a.pg.wait_for_selector('.xp-pickdlg .xp-pk-tbl tbody tr', timeout=8000)
    a.pg.locator('.xp-pickdlg .xp-pk-tbl tbody tr').nth(1).click()
    a.pg.locator('.xp-pickdlg .xp-pk-tbl tbody tr').nth(3).click(modifiers=['Shift'])
    ok('3 seçili' in a.pg.inner_text('.xp-pickdlg .xp-pk-cnt'), 'sayaç: ' + a.pg.inner_text('.xp-pickdlg .xp-pk-cnt'))
    a.pg.locator('.dlg .dlg-foot .btn', has_text='Çalıştır').click(); a.pg.wait_for_timeout(500)
    eq([a.val(2, 11), a.val(3, 11), a.val(4, 11), a.val(5, 11)], ['Defter', 'Çanta', a.val(4, 0), None], 'yalın choose + Shift aralığı L3:L5:')
    # 6) "Koda yaz ve devam et": metin çubuğa yazılır, çalıştırılmaz
    a.bar('list Ürün choose to P')
    a.pg.wait_for_selector('.xp-pickdlg .xp-pk-tbl tbody tr', timeout=8000)
    a.pg.locator('.xp-pickdlg .xp-pk-tbl tbody tr').nth(0).click()
    a.pg.locator('.xp-pickdlg .xp-pk-tbl tbody tr').nth(2).click()
    a.pg.locator('.dlg .dlg-foot .btn', has_text='Koda yaz').click(); a.pg.wait_for_timeout(400)
    eq(a.ev("document.querySelector('#fInput').value"), 'list Ürün choose 1, 3 to P', 'koda yazıldı:')
    eq(a.val(1, 15), None, 'çalıştırılmamalı:')


@test('Formülü yaz → Ctrl ile seç → "İlk hücredeki formülü seçilenlere uygula"; tek hücre Ctrl+V çoklu seçime')
def t_first_to_sel(a):
    a.type_cell(1, 6, '=F2*0,2'); a.clear_toast()
    a.cell(1, 6); a.cell(4, 6, ctrl=True); a.cell(6, 6, ctrl=True); a.click(a.col_xy(7), ctrl=True)
    eq(a.ev('app.sels.length'), 3, 'parça sayısı:')
    a.click(a.xy(4, 6), button='right')
    a.menu_click('İlk hücredeki formülü seçilenlere uygula'); a.pg.wait_for_timeout(300)
    eq([a.f(4, 6), a.f(6, 6), a.f(5, 6)], ['F5*0.2', 'F7*0.2', None], 'G5, G7 (G6 seçilmedi):')
    eq([a.val(0, 7), a.f(1, 7), a.f(14, 7), a.f(15, 7)], ['Net', 'G2*0.2', 'G15*0.2', None], 'bütün H sütunu → yalnız veri satırları:')
    a.cell(25, 2); a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq([a.f(4, 6), a.f(1, 7), a.f(1, 6)], [None, None, 'F2*0.2'], 'tek Ctrl+Z:')
    # menü maddesi yalnız ilk parça formüllü tek hücreyken
    a.cell(1, 0); a.cell(3, 0, ctrl=True); a.click(a.xy(3, 0), button='right')
    eq(a.pg.locator('.pop .mi', has_text='İlk hücredeki formülü').count(), 0, 'formülsüz ilk parçada madde olmamalı;')
    a.pg.keyboard.press('Escape'); a.ev('UI.closePop()')
    # Ctrl+C tek hücre → Ctrl ile çoklu seçim → Ctrl+V her parçaya
    a.cell(1, 5); a.pg.keyboard.press('Control+c'); a.pg.wait_for_timeout(200)
    a.cell(1, 9); a.cell(4, 9, ctrl=True); a.cell(8, 9, ctrl=True)
    a.pg.keyboard.press('Control+v'); a.pg.wait_for_timeout(400)
    # 29.11.2026: kayan formül boş hücrelere bakacaksa (H, I boş) DEĞER yapışır; düğmeyle formüle çevrilir
    v0 = a.ev('app.wb.value(0, 1, 5)')
    eq([a.f(1, 9), a.f(4, 9), a.f(8, 9), a.f(2, 9)], [None, None, None, None], 'çoklu seçime yapıştırma (değer):')
    eq([a.ev('app.wb.value(0, %d, 9)' % r) for r in (1, 4, 8)], [v0, v0, v0], 'değerler kaynakla aynı:')
    a.pg.locator('#toast .toast-act').click(); a.pg.wait_for_timeout(300)
    eq([a.f(1, 9), a.f(4, 9), a.f(8, 9)], ['H2*I2', 'H5*I5', 'H9*I9'], 'Formül olarak yapıştır:')


@test('Hücreye yazılan kural komutu: rule live if F > 2000 Tutar color green → panel açılır (başlığı örtmez), ön izleme boyanacak hücreleri gösterir, Enter çalıştırır')
def t_rule_in_cell(a):
    n0 = a.ev('app.wb.sheet.cf.length')
    a.cell(4, 9); a.pg.keyboard.type('rule live if F > 2000 Tutar color green', delay=8); a.pg.wait_for_timeout(1300)
    ok(a.ev("!!document.querySelector('.xb-root.xb-float.xb-show')"), 'hücreye yazarken blok paneli açılmadı')
    top = a.ev("document.querySelector('.xb-root.xb-float.xb-show').getBoundingClientRect().top"); hdr = a.xy(1, 0)[1]
    ok(top > hdr + 40, 'panel başlık satırını / ilk satırları örtüyor: top=%s' % top)
    a.pg.wait_for_function("document.querySelectorAll('.xb-root.xb-show .xb-pv-t tbody tr').length > 0", timeout=6000)
    ok(a.ev("document.querySelectorAll('.xb-root.xb-show .xb-pv-t td.xb-chg').length") >= 5, 'ön izlemede boyanacak hücreler yok')
    a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(700)
    eq([a.ev('app.wb.sheet.cf.length'), a.val(4, 9)], [n0 + 1, None], 'kural eklenmeli, hücreye yazı düşmemeli:')
    ok(not a.ev("!!document.querySelector('.xb-root.xb-float.xb-show')"), 'düzenleme bitince panel kapanmadı')
    # anlaşılmayan ama komut gibi görünen satır hücreye yazı olarak düşmez
    a.cell(6, 9); a.pg.keyboard.type('rule Tutar >> 2000 color green', delay=8); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(700)
    eq(a.val(6, 9), None, 'hatalı komut hücreye yazılmamalı:')
    a.pg.keyboard.press('Escape'); a.close_dialogs()


@test('Serbest kopyala-yapıştır: hizasız parçalar, her parçaya, katına yineleme, başka sayfa')
def t_free_paste(a):
    cv = lambda: (a.pg.keyboard.press('Control+v'), a.pg.wait_for_timeout(400))
    cc = lambda: (a.pg.keyboard.press('Control+c'), a.pg.wait_for_timeout(200))
    # 1) hizasız iki parça (A2 ve C4): yerleşim korunur, aradaki hücrelere dokunulmaz
    a.type_cell(18, 16, 'dokunma'); a.clear_toast()
    a.cell(1, 0); a.cell(3, 2, ctrl=True); cc()
    a.cell(17, 15); cv()
    eq([a.disp(17, 15), a.disp(19, 17), a.disp(18, 16), a.disp(17, 17), a.disp(19, 15)], ['Kalem', '22.11.2026', 'dokunma', '', ''], 'hizasız kopya:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq([a.disp(17, 15), a.disp(19, 17), a.disp(18, 16)], ['', '', 'dokunma'], 'tek Ctrl+Z:')
    # 2) blok (A2:A3) Ctrl ile seçilen iki yere de yapışır
    a.cell(1, 0); a.shift_click(2, 0); cc()
    a.cell(21, 15); a.cell(24, 17, ctrl=True); cv()
    eq([a.disp(21, 15), a.disp(22, 15), a.disp(24, 17), a.disp(25, 17)], ['Kalem', 'Defter', 'Kalem', 'Defter'], 'her parçaya:')
    # 3) hedef kopyanın katıysa yinelenir (2 hücre → 6 hücre)
    a.cell(1, 0); a.shift_click(2, 0); cc()
    a.cell(28, 15); a.shift_click(33, 15); cv()
    eq([a.disp(r, 15) for r in range(28, 35)], ['Kalem', 'Defter', 'Kalem', 'Defter', 'Kalem', 'Defter', ''], 'katına yineleme:')
    # 4) formül başka sayfaya göreli kayarak gider; kaynak sayfa değişmez
    a.cell(1, 0); a.shift_click(2, 2); cc()
    a.ev('app.switchSheet(1)'); a.pg.wait_for_timeout(250)
    a.cell(13, 4); cv()
    eq([a.disp(13, 4, 1), a.disp(14, 5, 1), a.disp(14, 6, 1), a.disp(15, 4, 1)], ['Kalem', 'Ayşe Demir', '21.11.2026', ''], 'başka sayfa:')
    a.ev('app.switchSheet(0)'); a.pg.wait_for_timeout(200)


@test('Formüllü hücre / sütun başka yere yapışınca 0 olmaz: değer kalır, "Formül olarak yapıştır" seçeneği, aşağı doldurma formül kalır')
def t_paste_keeps_values(a):
    cv = lambda: (a.pg.keyboard.press('Control+v'), a.pg.wait_for_timeout(400))
    cc = lambda: (a.pg.keyboard.press('Control+c'), a.pg.wait_for_timeout(200))
    f = lambda r, c: a.ev('(() => { const x = app.wb.cell(app.wb.active, %d, %d); return x ? x.f : null; })()' % (r, c))
    val = lambda r, c: a.ev('app.wb.value(app.wb.active, %d, %d)' % (r, c))
    for r, (p, q) in enumerate([(5, 3), (2, 4), (7, 6)]):
        a.type_cell(40 + r, 20, str(p)); a.type_cell(40 + r, 21, str(q)); a.type_cell(40 + r, 22, '=U%d*V%d' % (41 + r, 41 + r))
    eq([val(40, 22), val(41, 22), val(42, 22)], [15, 8, 42], 'kaynak:')
    # 1) üç formüllü hücre boş bir sütuna: 0 değil, değerler; formül yok
    a.clear_toast(); a.cell(40, 22); a.shift_click(42, 22); cc()
    a.cell(40, 25); cv()
    eq([val(40, 25), val(41, 25), val(42, 25)], [15, 8, 42], 'başka sütuna değer:')
    eq([f(40, 25), f(42, 25)], [None, None], 'formül kalmadı:')
    assert a.pg.locator('#toast .toast-act').count() == 1, 'Formül olarak yapıştır düğmesi yok'
    # 2) düğme: formüller geri gelir (kaymış haliyle)
    a.pg.locator('#toast .toast-act').click(); a.pg.wait_for_timeout(300)
    assert f(40, 25) is not None, 'düğme formülü yazmadı'
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(200); a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq([val(40, 25), f(40, 25)], [None, None], 'geri al:')
    # 3) aynı sütunda, verisi olan satıra: formül kalır (aşağı doldurma bozulmaz)
    a.type_cell(43, 20, '10'); a.type_cell(43, 21, '10'); a.clear_toast()
    a.cell(40, 22); cc(); a.cell(43, 22); cv()
    eq(val(43, 22), 100, 'aşağı formül:'); assert f(43, 22) is not None, 'aşağı yapıştırmada formül kayboldu'
    # 4) bütün sütun seçilip kopyalanınca (başlığa tıkla) boş sütuna: yine değerler
    a.ev('app.setSel({ r: 0, c: 22, r1: 0, c1: 22, r2: (app.grid.nR || 200) - 1, c2: 22 })'); cc()
    a.cell(0, 27); cv()
    eq([val(40, 27), val(41, 27), val(42, 27), val(43, 27)], [15, 8, 42, 100], 'bütün sütun:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250); a.clear_toast()


@test('Komutla grafik ve görsel: graph x / y, yazım hatası Düzelt, add pic (dosya penceresi), geri al')
def t_graph_pic(a):
    import base64, tempfile
    n0 = a.pg.locator('.chart').count()
    h = a.command('graph x Ürün, y Tutar to K1 name Satışlar')
    ok('Grafik eklendi' in h['msg'], h['msg'])
    a.pg.wait_for_timeout(300)
    eq([a.pg.locator('.chart').count(), a.ev('app.wb.sheet.charts.length')], [n0 + 1, n0 + 1], 'ekrandaki / modeldeki grafik sayısı (ön izleme gerçek kitaba sızmamalı):')
    g = a.ev("app.wb.sheet.charts.filter(c => c.series)[0]")
    eq([g['type'], g['title'], g['series'][0]['name'], g['series'][0]['y']], ['column', 'Satışlar', 'Tutar', {'r1': 1, 'c1': 5, 'r2': 14, 'c2': 5}], 'grafik tanımı:')
    ok(a.ev("(() => { const cv = document.querySelector('.chart[data-id=\"' + app.wb.sheet.charts.filter(c => c.series)[0].id + '\"] canvas'); const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100 && d[i + 2] > 180) n++; return n; })()") > 200, 'grafikte sütunlar çizilmedi')
    a.shot('klasik_komut_grafik.png')
    # çoklu seri + süzülmüş veri
    a.command('list Ürün, Adet, Tutar if Tutar > 2000 add pie graph to K20')
    eq(a.ev("app.wb.sheet.charts.filter(c => c.series).length"), 2, 'ikinci grafik:')
    eq(a.pg.locator('.dlg-back').count(), 0, 'liste penceresi açılmamalı;')
    # yazım hatası → Düzelt düğmesi
    a.bar('add grap to K40 x A y D'); a.pg.wait_for_timeout(500)
    a.pg.wait_for_selector('.xp-errbox .xp-fix', timeout=8000)
    fix = a.pg.locator('.xp-errbox .xp-fix'); ok(fix.count() >= 1, 'Düzelt düğmesi yok')
    fix.first.click(); a.pg.wait_for_timeout(300)
    eq(a.pg.input_value('#fInput'), 'add graph to K40 x A y D', 'Düzelt çubuğa yazmalı:')
    a.pg.focus('#fInput'); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(700)
    eq(a.ev("app.wb.sheet.charts.filter(c => c.series).length"), 3, 'Düzelt sonrası grafik:')
    a.cell(25, 2); a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq(a.ev("app.wb.sheet.charts.filter(c => c.series).length"), 2, 'geri al:')
    # görsel: dosya penceresi
    png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
    f = os.path.join(tempfile.gettempdir(), 'excello_test_logo.png'); open(f, 'wb').write(png)
    with a.pg.expect_file_chooser() as fc:
        a.bar('add pic to P30 size 120x90 name Logo')
    fc.value.set_files(f); a.pg.wait_for_timeout(900)
    im = a.ev("app.wb.sheet.images")
    eq([len(im), im[0]['row'], im[0]['col'], im[0]['alt'], a.ev("app.wb.sheet.colW[15]"), a.ev("app.wb.sheet.rowH[29]")], [1, 29, 15, 'Logo', 128, 98], 'görsel:')
    a.cell(25, 2); a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq(len(a.ev("app.wb.sheet.images || []")), 0, 'görsel geri al:')


@test('Komut sözlüğü (anlam, arama, Dene), imleçteki sözcüğün anlamı, set / add to, from, lookup')
def t_dict_set_lookup(a):
    a.cell(25, 2)
    if not a.ev('app.panel.isOpen()'):
        a.pg.click('#btnPanel')
    a.pg.click('.xp-tab[data-tab=cards]'); a.pg.wait_for_timeout(250)
    ok(a.pg.locator('.xp-how').count() == 1, '"Nasıl okunur" kutusu yok')
    a.pg.fill('.xp-search', 'renk'); a.pg.wait_for_timeout(200)
    eq(a.pg.locator('.xp-card b').first.text_content(), 'color', 'Türkçe karşılıkla arama:')
    a.pg.fill('.xp-search', 'altına ekle'); a.pg.wait_for_timeout(200)
    ok(a.pg.locator('.xp-card[data-id="w-add"]').count() == 1 and a.pg.locator('.xp-card[data-id="w-append"]').count() == 1, 'anlam metninde arama')
    a.pg.fill('.xp-search', ''); a.pg.wait_for_timeout(200)
    a.pg.locator('.xp-card[data-id="w-list"] .xp-card-h').click(); a.pg.wait_for_timeout(200)
    eq(a.ev("[...document.querySelectorAll('.xp-card.open .xp-btn')].map(b => b.textContent.trim())"), ['Çubuğa koy', 'Dene', 'Kopyala'], 'sözlük düğmeleri:')
    a.pg.locator('.xp-card.open .xp-btn', has_text='Dene').click(); a.pg.wait_for_selector('.xp-listdlg'); a.close_dialogs()
    a.pg.locator('.xp-card.open .xp-btn', has_text='Çubuğa koy').click(); a.pg.wait_for_timeout(200)
    eq(a.pg.input_value('#fInput'), 'list Ürün, Tutar', 'Çubuğa koy:')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(150)
    # imleçteki sözcüğün anlamı
    a.pg.click('#fInput'); a.pg.keyboard.press('Control+A'); a.pg.keyboard.type('list Adet choose if value > 50 sort', delay=3); a.pg.wait_for_timeout(450)
    hint = a.ev("(document.querySelector('.xp-hint.show .xp-hint-word') || {}).textContent || ''")
    ok(hint.startswith('sort') and 'Sıralar' in hint, 'ipucu: ' + hint)
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(150)
    # set = baştan yaz, add to = altına ekle
    a.command('list Ürün choose 1,3 set P1 name GEREKLİ')
    eq([a.disp(0, 15), a.disp(1, 15), a.disp(2, 15), a.disp(3, 15)], ['GEREKLİ', 'Kalem', 'Çanta', ''], 'set:')
    a.command('list Ürün choose 2 add to P')
    eq(a.disp(3, 15), 'Defter', 'add to (altına):')
    # from + lookup (canlı)
    a.command('list Fiyat, Kategori from Sayfa2 if Ürün == "Kalem" to P8')
    eq([a.disp(7, 15), a.disp(7, 16)], ['12,50 ₺', 'Kırtasiye'], 'from:')
    a.command('lookup P10 in Sayfa2 get Fiyat, Kategori to Q10')
    eq([a.f(9, 16), a.disp(9, 16)], ['IFERROR(INDEX(Sayfa2!B:B,IFERROR(MATCH($P$10,Sayfa2!A:A,0),IFERROR(MATCH(TRIM($P$10),Sayfa2!A:A,0),IFERROR(MATCH($P$10,Sayfa2!C:C,0),MATCH($P$10,Sayfa2!B:B,0))))),"")', ''], 'lookup formülü:')
    a.type_cell(9, 15, 'Mouse')
    eq([a.disp(9, 16), a.disp(9, 17)], ['349,00 ₺', 'Elektronik'], 'arama hücresine yazınca:')


def make_png(w, h, rgb=(220, 60, 40), rgb2=None):
    """Düz renkli (isteğe bağlı sağ yarısı ikinci renk) gerçek bir PNG üretir (ek kitaplık gerekmez)."""
    import struct, zlib
    left = bytes(rgb) * (w // 2 if rgb2 else w); right = bytes(rgb2) * (w - w // 2) if rgb2 else b''
    raw = (b'\x00' + left + right) * h
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')


def png_file(name, w, h, **kw):
    f = os.path.join(TMP, name); open(f, 'wb').write(make_png(w, h, **kw)); return f


BAR_H = "document.querySelector('#fInput').getBoundingClientRect().height"
LONG_CMD = 'list Ürün, Adet, Fiyat, Tutar if Adet > 5 and Tutar > 100 and Fiyat > 1 and Adet < 100000 and Tutar < 100000000 and Fiyat < 100000000 and Adet != 123456 and Tutar != 654321 and Fiyat != 111111 and Adet != 222222 and Tutar != 333333 sort Tutar desc'


@test('Çok satırlı çubuk: uzun metinde büyür / kısalınca küçülür, Shift+Enter ve Alt+Enter satır ekler, Enter çalıştırır, Geçmiş çok satırlı')
def t_bar_multiline(a):
    eq(a.ev("[document.querySelector('#fInput').nodeName, document.querySelector('#fInput').tagName]"), ['TEXTAREA', 'INPUT'], 'öğe (blok şeridi tek satır kipinde kalsın diye tagName INPUT):')
    a.cell(25, 2)
    h0 = a.ev(BAR_H); eq(h0, 34, 'tek satır yüksekliği:')
    top0 = a.ev("document.querySelector('#gridWrap').getBoundingClientRect().top")
    a.pg.click('#fInput'); a.pg.keyboard.type(LONG_CMD, delay=1); a.pg.wait_for_timeout(450)
    h1 = a.ev(BAR_H); ok(h1 >= 54, f'uzun metinde büyümedi: {h1}')
    g = a.ev("(() => { const w = document.querySelector('#gridWrap').getBoundingClientRect(), f = document.querySelector('#fbar').getBoundingClientRect(), cv = document.querySelector('#cv').getBoundingClientRect(); return [Math.round(w.top - f.bottom), Math.round(cv.height - w.height), Math.round(app.grid.H - w.height), Math.round(w.top)]; })()")
    eq(g[:3], [0, 0, 0], 'ızgara çubuğun hemen altında ve yeniden boyutlanmış olmalı:')
    ok(g[3] > top0, f'ızgara aşağı kaymadı: {top0} → {g[3]}')
    xb = a.ev("(() => { const r = document.querySelector('.xb-root.xb-show'); return r ? Math.round(r.getBoundingClientRect().top - document.querySelector('#fInput').getBoundingClientRect().bottom) : null; })()")
    ok(xb is not None and xb >= 0, f'blok alanı çubuğun altında olmalı (aralık {xb})')
    ok(a.ev("(() => { const h = document.querySelector('.xp-hint.show'); return !h || !h.getClientRects().length || h.getBoundingClientRect().top >= document.querySelector('#fInput').getBoundingClientRect().bottom; })()"), 'ipucu şeridi çubuğun üstüne bindi')
    a.shot('klasik_cubuk_uzun.png')
    # Shift+Enter ve Alt+Enter: yeni satır, onaylamaz
    a.pg.keyboard.press('Shift+Enter'); a.pg.keyboard.type('-> color green', delay=1); a.pg.keyboard.press('Alt+Enter'); a.pg.keyboard.type('x', delay=1); a.pg.wait_for_timeout(250)
    v = a.pg.input_value('#fInput'); ok(v.endswith('desc\n-> color green\nx'), 'satır sonları: ' + repr(v[-30:]))
    ok(a.ev('!!app.grid.editing'), 'Shift+Enter düzenlemeyi bitirmemeli'); eq(a.text(25, 2), '', 'hücreye yazılmamalı:')
    eq(a.ev("document.querySelector('#editor').value"), v, 'hücre içi düzenleyiciyle eşleme:')
    h2 = a.ev(BAR_H); ok(h2 > h1, f'satır eklenince büyümedi: {h1} → {h2}')
    # en çok 6 satır, sonra dikey kaydırma
    for _ in range(9):
        a.pg.keyboard.press('Shift+Enter')
    a.pg.wait_for_timeout(250)
    eq([a.ev(BAR_H), a.ev("getComputedStyle(document.querySelector('#fInput')).overflowY")], [134, 'auto'], '6 satır sınırı + kaydırma:')
    a.shot('klasik_cubuk_6satir.png')
    # kısalınca küçülür
    a.pg.keyboard.press('Control+A'); a.pg.keyboard.type('ab', delay=1); a.pg.wait_for_timeout(250)
    eq([a.ev(BAR_H), a.ev("getComputedStyle(document.querySelector('#fInput')).overflowY")], [34, 'hidden'], 'kısalınca:')
    esc_edit(a)
    eq([a.text(25, 2), a.ev('!!app.grid.editing')], ['', False], 'Esc sonrası hücre boş:')
    # çok satırlı komut: Enter çalıştırır (satır sonu boşluk sayılır)
    before = a.ev('XP.state.hist.length ? XP.state.hist[0].t : 0')
    a.pg.click('#fInput'); a.pg.keyboard.press('Control+A')
    a.pg.keyboard.type('list Ürün choose 1,3', delay=2); a.pg.keyboard.press('Shift+Enter'); a.pg.keyboard.type('set P1 name GEREKLİ', delay=2); a.pg.wait_for_timeout(300)
    a.pg.keyboard.press('Enter')
    a.pg.wait_for_function('t => XP.state.hist[0] && XP.state.hist[0].t > t', arg=before, timeout=10000); a.pg.wait_for_timeout(300)
    hst = a.ev('XP.state.hist[0]'); ok(hst['ok'], 'çok satırlı komut çalışmadı: ' + hst['msg'])
    eq(hst['line'], 'list Ürün choose 1,3\nset P1 name GEREKLİ', 'geçmiş komutu kesmeden / satırlarıyla saklamalı:')
    eq([a.disp(0, 15), a.disp(1, 15), a.disp(2, 15)], ['GEREKLİ', 'Kalem', 'Çanta'], 'komutun sonucu:')
    eq(a.ev(BAR_H), 34, 'çalıştıktan sonra çubuk tek satıra dönmeli:')
    # uzun zincir: `->` satır başında
    a.cell(25, 2); before = a.ev('XP.state.hist[0].t')
    a.pg.click('#fInput'); a.pg.keyboard.press('Control+A')
    a.pg.keyboard.type('list Ürün, Adet if Adet > 50 to R1 name Çok', delay=2); a.pg.keyboard.press('Alt+Enter'); a.pg.keyboard.type('-> color yellow if Adet > 100', delay=2); a.pg.wait_for_timeout(300)
    a.pg.keyboard.press('Enter')
    a.pg.wait_for_function('t => XP.state.hist[0] && XP.state.hist[0].t > t', arg=before, timeout=10000); a.pg.wait_for_timeout(300)
    hst = a.ev('XP.state.hist[0]'); ok(hst['ok'] and '\n->' in hst['line'], 'zincir: ' + hst['msg'])
    eq(a.disp(0, 17), 'Çok', 'zincirin ilk adımı yazdı:')
    # Geçmiş sekmesi: çok satırlı gösterim
    if not a.ev('app.panel.isOpen()'):
        a.pg.click('#btnPanel')
    a.pg.click('.xp-tab[data-tab=hist]'); a.pg.wait_for_timeout(300)
    hi = a.ev("(() => { const c = [...document.querySelectorAll('.xp-hitem .xp-hmain code')].find(x => x.textContent.includes('GEREKLİ')); if (!c) return null; const cs = getComputedStyle(c); return [c.textContent, cs.whiteSpace, c.getBoundingClientRect().height > parseFloat(cs.lineHeight) * 1.6]; })()")
    eq(hi, ['list Ürün choose 1,3\nset P1 name GEREKLİ', 'pre-wrap', True], 'Geçmiş sekmesinde çok satır:')
    a.shot('klasik_gecmis_coksatir.png')
    # uzun içerikli hücre seçiliyken çubuk büyümez (gezinirken ızgara zıplamasın), odaklanınca büyür
    a.pg.click('#btnPanel'); a.pg.wait_for_timeout(250)
    a.ev("(() => { app.wb.begin(); app.wb.patchCell(app.wb.active, 27, 2, { v: 'uzun '.repeat(80), f: null }); app.wb.end(); })()")
    a.cell(27, 2); a.pg.wait_for_timeout(150)
    eq(a.ev(BAR_H), 34, 'yalnız seçiliyken:')
    a.pg.click('#fInput'); a.pg.wait_for_timeout(250)
    ok(a.ev(BAR_H) > 34, 'odaklanınca büyümeli')
    esc_edit(a); a.pg.wait_for_timeout(150)
    eq(a.ev(BAR_H), 34, 'Esc sonrası:')


@test('Çubukta yarım metin varken odak panele / blok alanına geçince hücreye YAZILMAZ (bekler); ✓ yazar, ✗ vazgeçer')
def t_bar_hold(a):
    if not a.ev('app.panel.isOpen()'):
        a.pg.click('#btnPanel')
    a.pg.click('.xp-tab[data-tab=funcs]'); a.pg.wait_for_timeout(250)
    a.cell(25, 2)
    a.pg.click('#fInput'); a.pg.keyboard.type('yarım metin', delay=2); a.pg.wait_for_timeout(150)
    a.pg.click('.xp-ta'); a.pg.wait_for_timeout(500)          # odak doğrudan panelin def editörüne
    ok(a.ev("document.activeElement.classList.contains('xp-ta')"), 'odak panel editöründe değil')
    eq([a.text(25, 2), a.text(0, 0) != 'yarım metin', a.pg.input_value('#fInput'), a.ev('!!app.grid.editing')], ['', True, 'yarım metin', True], 'odak panele geçince (hücre, A1, çubuk, düzenleme):')
    ok(a.ev("document.querySelector('#fbar').classList.contains('editing')"), 'onay / vazgeç düğmeleri görünmeli')
    a.shot('klasik_yarim_metin_bekliyor.png')
    a.pg.click('#fCancel'); a.pg.wait_for_timeout(200)
    eq([a.text(25, 2), a.ev('!!app.grid.editing')], ['', False], '✗ sonrası:')
    # ✓ ile yazılır
    a.cell(25, 2); a.pg.click('#fInput'); a.pg.keyboard.type('tamam', delay=2)
    a.pg.click('.xp-ta'); a.pg.wait_for_timeout(450)
    eq(a.text(25, 2), '', 'beklerken:')
    a.pg.click('#fOk'); a.pg.wait_for_timeout(250)
    eq(a.text(25, 2), 'tamam', '✓ sonrası:')
    # panelden çıkıp hücreye tıklamak (Excel gibi) yazar
    a.cell(26, 2); a.pg.click('#fInput'); a.pg.keyboard.type('tık', delay=2)
    a.pg.click('.xp-ta'); a.pg.wait_for_timeout(450); a.cell(28, 2); a.pg.wait_for_timeout(200)
    eq(a.text(26, 2), 'tık', 'ızgaraya tıklayınca:')
    # blok alanı: komut yazarken alanın arama kutusuna geçmek komutu çalıştırmaz / hücreye yazmaz
    a.pg.click('#btnPanel'); a.pg.wait_for_timeout(200)
    a.cell(29, 2); n0 = a.ev('XP.state.hist.length')
    a.pg.click('#fInput'); a.pg.keyboard.type('list Ürün if Adet > 5', delay=2); a.pg.wait_for_timeout(500)
    ok(a.pg.locator('.xb-root.xb-show').count() == 1, 'blok alanı açılmadı')
    a.pg.click('.xb-root.xb-show .xb-q'); a.pg.wait_for_timeout(500)
    eq([a.text(29, 2), a.ev('XP.state.hist.length'), a.pg.input_value('#fInput'), a.ev('!!app.grid.editing')], ['', n0, 'list Ürün if Adet > 5', True], 'odak blok alanında:')
    a.pg.click('#fInput'); esc_edit(a)
    eq([a.text(29, 2), a.ev('!!app.grid.editing')], ['', False], 'Esc sonrası:')


def esc_edit(a):
    """Düzenlemeyi Esc ile bitirir (blok alanı açıksa ilk Esc onu kapatır)."""
    for _ in range(3):
        if not a.ev('!!app.grid.editing'):
            break
        a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(150)


def pic_rect(a, i=None):
    """Görselin ekran dikdörtgeni [x, y, w, h] (i verilmezse seçili / son görsel)."""
    return a.ev('''i => { const g = app.grid, L = app.wb.sheet.images, im = i == null ? (app.picSel || L[L.length - 1]) : L[i]; g.geo(); const q = g.picRect(im), b = g.wrap.getBoundingClientRect();
                         return [b.left + q.x, b.top + q.y, q.w, q.h]; }''', i)


def pic_view(a, i=0):
    """Görseli ızgaranın sol üstüne yakın getirir (tamamı görünsün) ve ekran dikdörtgenini döndürür."""
    a.ev('''i => { const g = app.grid, im = app.wb.sheet.images[i]; g.geo(); g.scroller.scrollLeft = Math.max(0, g.colX[im.col] - 60); g.scroller.scrollTop = Math.max(0, g.rowY[im.row] - 40); }''', i)
    a.pg.wait_for_timeout(150)
    return pic_rect(a, i)


def pics(a):
    return a.ev("(app.wb.sheet.images || []).map(x => ({ row: x.row, col: x.col, w: x.w || null, h: x.h || null, stretch: x.stretch || 0, alt: x.alt || '' }))")


def drag(a, x0, y0, x1, y1, shift=False):
    a.pg.mouse.move(x0, y0); a.pg.mouse.down()
    if shift:
        a.pg.keyboard.down('Shift')
    for k in range(1, 7):
        a.pg.mouse.move(x0 + (x1 - x0) * k / 6, y0 + (y1 - y0) * k / 6); a.pg.wait_for_timeout(15)
    a.pg.mouse.up()
    if shift:
        a.pg.keyboard.up('Shift')
    a.pg.wait_for_timeout(200)


@test('Görsel nesnesi: ekle, seç, sürükle (hücreye sabitlenir), köşeden boyutla (oran / Shift serbest), sağ tık menüsü, kopyala-yapıştır, sil, geri al')
def t_pic_object(a):
    f = png_file('logo.png', 200, 100)
    a.cell(25, 2)
    with a.pg.expect_file_chooser() as fc:
        a.bar('add pic to H20 name Logo')
    fc.value.set_files(f); a.pg.wait_for_timeout(900)
    eq(pics(a), [{'row': 19, 'col': 7, 'w': None, 'h': None, 'stretch': 0, 'alt': 'Logo'}], 'eklenen görsel:')
    u0 = a.ev('app.wb.undoS.length')
    # tıkla: seçilir (hücre de bağlı hücreye gider)
    r = pic_view(a, 0)
    a.pg.mouse.click(r[0] + r[2] / 2, r[1] + r[3] / 2); a.pg.wait_for_timeout(150)
    eq([a.ev('app.picSel === app.wb.sheet.images[0]'), a.ev('[app.sel.r, app.sel.c]'), a.ev('app.wb.undoS.length')], [True, [19, 7], u0], 'tıklayınca seçim (geri-al adımı açılmamalı):')
    # tuvalde gerçekten çizildi mi (kırmızı pikseller)
    red = a.ev('''(() => { const g = app.grid, q = g.picRect(app.picSel), d = g.dpr; const im = g.ctx.getImageData(Math.round((q.x + 8) * d), Math.round((q.y + 8) * d), Math.round((q.w - 16) * d), Math.round((q.h - 16) * d)).data;
                          let n = 0; for (let i = 0; i < im.length; i += 4) if (im[i] > 180 && im[i + 1] < 110 && im[i + 2] < 90) n++; return n; })()''')
    ok(red > 3000, f'görsel tuvale çizilmedi (kırmızı piksel: {red})')
    a.shot('klasik_gorsel_secili.png')
    # sürükle: en yakın hücreye sabitlenir, boyutu korunur
    tx = a.ev('''(() => { const g = app.grid, b = g.wrap.getBoundingClientRect(); return [b.left + g.xOf(9) + 6, b.top + g.yOf(23) + 4]; })()''')
    drag(a, r[0] + 30, r[1] + 20, tx[0] + 30, tx[1] + 20)
    p = pics(a)[0]
    eq([p['row'], p['col'], p['w'], p['h']], [23, 9, 200, 100], 'sürükleyip bırakınca (J24, kutu görselin boyutunu alır):')
    eq(a.ev('app.wb.undoS.length'), u0 + 1, 'taşıma tek geri-al adımı:')
    eq(a.ev('[app.sel.r, app.sel.c, !!app.picSel]'), [23, 9, True], 'taşınınca seçim onunla gider:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq([pics(a)[0]['row'], pics(a)[0]['col'], pics(a)[0]['w']], [19, 7, None], 'taşımayı geri al:')
    a.pg.keyboard.press('Control+y'); a.pg.wait_for_timeout(250)
    eq([pics(a)[0]['row'], pics(a)[0]['col']], [23, 9], 'yinele:')
    # köşeden boyutla: oran korunur
    a.pg.keyboard.press('Escape'); r = pic_view(a, 0); a.pg.mouse.click(r[0] + 20, r[1] + 20); a.pg.wait_for_timeout(120)
    drag(a, r[0] + r[2] - 2, r[1] + r[3] - 2, r[0] + r[2] + 98, r[1] + r[3] + 10)
    p = pics(a)[0]; eq([p['w'], p['h'], p['stretch'], p['row'], p['col']], [300, 150, 0, 23, 9], 'köşeden boyutlama (2:1 oran korunur):')
    # Shift: serbest
    r = pic_view(a, 0)
    drag(a, r[0] + r[2] - 2, r[1] + r[3] - 2, r[0] + r[2] - 102, r[1] + r[3] + 48, shift=True)
    p = pics(a)[0]; eq([p['w'], p['h'], p['stretch']], [200, 200, 1], 'Shift ile serbest boyutlama:')
    a.shot('klasik_gorsel_boyut.png')
    # sağ tık menüsü
    r = pic_view(a, 0); a.pg.mouse.click(r[0] + 40, r[1] + 40, button='right'); a.pg.wait_for_selector('.pop .mi')
    items = a.ev("[...document.querySelectorAll('.pop .mi .mi-t')].map(x => x.textContent)")
    eq(items, ['Kes', 'Kopyala', 'Öne getir', 'Arkaya gönder', 'Hücreye sığdır', 'Özgün boyut', 'Değiştir…', 'Sil'], 'görsel menüsü:')
    a.shot('klasik_gorsel_menu.png')
    a.menu_click('Özgün boyut'); p = pics(a)[0]; eq([p['w'], p['h'], p['stretch']], [200, 100, 0], 'Özgün boyut:')
    r = pic_view(a, 0); a.pg.mouse.click(r[0] + 40, r[1] + 40, button='right'); a.pg.wait_for_selector('.pop .mi'); a.menu_click('Hücreye sığdır')
    eq([pics(a)[0]['w'], pics(a)[0]['h']], [None, None], 'Hücreye sığdır:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(200)
    eq(pics(a)[0]['w'], 200, 'menü işlemi geri alınır:')
    # Değiştir…
    f2 = png_file('yeni.png', 100, 100, rgb=(40, 90, 220))
    r = pic_view(a, 0); a.pg.mouse.click(r[0] + 40, r[1] + 40, button='right'); a.pg.wait_for_selector('.pop .mi')
    with a.pg.expect_file_chooser() as fc:
        a.menu_click('Değiştir…')
    fc.value.set_files(f2); a.pg.wait_for_timeout(700)
    p = pics(a)[0]; eq([p['row'], p['col'], p['w'], p['h'], p['alt']], [23, 9, 200, 200, 'Logo'], 'Değiştir (yer ve ad kalır, kutu yeni orana uyar):')
    # Ctrl+C / Ctrl+V: çoğalt
    r = pic_view(a, 0); a.pg.mouse.click(r[0] + 40, r[1] + 40); a.pg.wait_for_timeout(120)
    a.pg.keyboard.press('Control+c'); a.pg.wait_for_timeout(200)
    a.cell(30, 7); a.pg.keyboard.press('Control+v'); a.pg.wait_for_timeout(350)
    p = pics(a); eq([len(p), p[1]['row'], p[1]['col'], p[1]['w'], p[1]['h'], p[1]['alt']], [2, 30, 7, 200, 200, 'Logo'], 'kopyala-yapıştır:')
    eq(a.ev('app.picSel === app.wb.sheet.images[1]'), True, 'yapıştırılan seçili:')
    # Öne / arkaya
    r = pic_view(a, 1); a.pg.mouse.click(r[0] + 40, r[1] + 40, button='right'); a.pg.wait_for_selector('.pop .mi'); a.menu_click('Arkaya gönder')
    eq([x['row'] for x in pics(a)], [30, 23], 'Arkaya gönder (sıra):')
    # Delete: yalnız görsel silinir; tek Ctrl+Z geri getirir
    a.type_cell(30, 6, 'yanında'); r = pic_view(a, 0); a.pg.mouse.click(r[0] + 40, r[1] + 40); a.pg.wait_for_timeout(120)
    a.pg.keyboard.press('Delete'); a.pg.wait_for_timeout(250)
    eq([len(pics(a)), a.text(30, 6)], [1, 'yanında'], 'Delete:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq(len(pics(a)), 2, 'silmeyi geri al:')
    # satır ekleme / silme: bağlı hücreyle kayar; sütun genişliği: konumu izler
    a.click(a.row_xy(20)); a.click(a.row_xy(20), button='right'); a.pg.wait_for_selector('.pop .mi'); a.menu_click('Üste satır ekle')
    eq(sorted(x['row'] for x in pics(a)), [24, 31], 'satır eklenince:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250)
    eq(sorted(x['row'] for x in pics(a)), [23, 30], 'geri al:')
    x0 = pic_view(a, 1)[0]
    a.ev('(() => { app.wb.sheet.colW[3] = (app.wb.sheet.colW[3] || 88) + 60; app.markGeo(); })()'); a.pg.wait_for_timeout(200)
    eq(round(pic_rect(a, 1)[0] - x0), 60, 'soldaki sütun genişleyince görsel kayar:')
    # Esc seçimi bırakır; ok tuşu hücrede sürer
    r = pic_view(a, 1); a.pg.mouse.click(r[0] + 40, r[1] + 40); a.pg.wait_for_timeout(120); ok(a.ev('!!app.picSel'), 'seçilmedi')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(100); ok(not a.ev('!!app.picSel'), 'Esc seçimi bırakmadı')
    eq(len(pics(a)), 2, 'Esc silmemeli:')


@test('Görsel: panodan yapıştırma, dosyayı sayfaya bırakma, büyük görseli küçültme (ileti), dokunmatikte sürükleme / tutamaç')
def t_pic_paste_drop(a):
    import base64
    a.cell(31, 15)
    b64 = base64.b64encode(make_png(120, 60, rgb=(30, 160, 60))).decode()
    # 1) gerçek pano: resmi sistem panosuna yaz, Ctrl+V
    wrote = a.ev('''async b64 => { try { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([u], { type: 'image/png' }) })]); return true; } catch (e) { return String(e); } }''', b64)
    if wrote is True:
        a.pg.keyboard.press('Control+v'); a.pg.wait_for_timeout(900)
    if wrote is not True or not pics(a):
        # tarayıcı sistem panosundaki resmi vermiyorsa: aynı olay, dosyalı pano verisiyle
        a.ev('''b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
            const dt = new DataTransfer(); dt.items.add(new File([u], 'image.png', { type: 'image/png' }));
            document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }''', b64)
        a.pg.wait_for_timeout(900)
    p = pics(a); eq([len(p), p[0]['row'], p[0]['col']], [1, 31, 15], 'panodan yapıştırılan görsel etkin hücrede:')
    eq(a.ev('XP.state.hist[0].line'), 'add pic to P32', 'aynı komut yolundan geçmeli (geçmişte görünür):')
    ok(a.ev('!!app.picSel'), 'eklenen görsel seçili olmalı')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(250); eq(len(pics(a)), 0, 'tek geri al:')
    # 2) sürükle-bırak: bırakılan hücreye; büyük görsel küçültülür ve iletide söylenir
    big = base64.b64encode(make_png(3200, 800, rgb=(240, 200, 40))).decode()
    xy = a.xy(36, 16)
    a.ev('''([b64, x, y]) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const dt = new DataTransfer(); dt.items.add(new File([u], 'afis.png', { type: 'image/png' }));
        const t = document.elementFromPoint(x, y); t.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
        t.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true })); }''', [big, xy[0], xy[1]])
    a.pg.wait_for_function('(app.wb.sheet.images || []).length === 1', timeout=8000); a.pg.wait_for_timeout(500)
    p = pics(a)[0]; eq([p['row'], p['col'], p['alt']], [36, 16, 'afis.png'], 'bırakılan hücre:')
    nat = a.ev("new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = app.wb.sheet.images[0].data; })")
    eq(nat, [1600, 400], 'uzun kenar 1600 px\'e küçültülmeli:')
    msg = a.ev('XP.state.hist[0].msg'); ok('küçültüldü' in msg and '3200×800' in msg and '1600×400' in msg, 'ileti: ' + msg)
    a.shot('klasik_gorsel_birakildi.png')
    # 3) dokunmatik: sürükleme ve tutamaç (ayrı, dokunmatik bağlam)
    base = a.pg.url.split('/klasik.html')[0]
    m = App(a.ctx.browser, base, touch=True)
    try:
        m.ev('''b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
            return XP.addImages(app.host, [new File([u], 'dokun.png', { type: 'image/png' })], { r: 16, c: 3 }).then(r => !!(r && r.ok)); }''', b64)
        m.pg.wait_for_function('(app.wb.sheet.images || []).length === 1', timeout=8000); m.pg.wait_for_timeout(300)
        cdp = m.ctx.new_cdp_session(m.pg)

        def touch_drag(x0, y0, x1, y1):
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y0, 'id': 1}]}); m.pg.wait_for_timeout(60)
            for k in range(1, 7):
                cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * k / 6, 'y': y0 + (y1 - y0) * k / 6, 'id': 1}]}); m.pg.wait_for_timeout(25)
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); m.pg.wait_for_timeout(250)
        r = pic_rect(m, 0)
        m.tap([r[0] + r[2] / 2, r[1] + r[3] / 2]); ok(m.ev('!!app.picSel'), 'dokununca seçilmedi')
        tx = m.ev('''(() => { const g = app.grid, b = g.wrap.getBoundingClientRect(); return [b.left + g.xOf(5) + 4, b.top + g.yOf(18) + 3]; })()''')
        touch_drag(r[0] + 20, r[1] + 15, tx[0] + 20, tx[1] + 15)
        p = pics(m)[0]; eq([p['row'], p['col'], p['w'], p['h']], [18, 5, 120, 60], 'dokunarak sürükleme:')
        r = pic_rect(m, 0)
        touch_drag(r[0] + r[2] - 3, r[1] + r[3] - 3, r[0] + r[2] + 57, r[1] + r[3] + 5)
        p = pics(m)[0]; eq([p['w'], p['h']], [180, 90], 'dokunarak tutamaçtan boyutlama:')
        # uzun basma: menü
        r = pic_rect(m, 0); m.long_press([r[0] + 30, r[1] + 30]); m.pg.wait_for_selector('.pop .mi')
        ok(m.pg.locator('.pop .mi', has_text='Hücreye sığdır').count() == 1, 'uzun basınca görsel menüsü açılmadı')
        m.shot('klasik_gorsel_dokunmatik.png')
        m.pg.locator('.pop .mi', has_text='Sil').first.tap(); m.pg.wait_for_timeout(250)
        eq(len(pics(m)), 0, 'menüden Sil:')
        cdp.detach()
    finally:
        m.close()


FXAC = """() => { const b = document.querySelector('body > .fxac'); if (!b) return null; const it = [...b.querySelectorAll('.fxac-i')];
  return { n: it.length, labels: it.map(e => e.querySelector('.fxac-l b').textContent), kinds: it.map(e => (e.className.match(/k-(\\w+)/) || [])[1]),
           tags: it.map(e => { const t = e.querySelector('.fxac-l em'); return t ? t.textContent : ''; }), on: it.findIndex(e => e.classList.contains('on')),
           sig: b.querySelector('.fxac-sig code') ? b.querySelector('.fxac-sig code').textContent : null,
           cur: b.querySelector('.fxac-sig .fxac-on') ? b.querySelector('.fxac-sig .fxac-on').textContent : null,
           box: (r => [r.left, r.right, r.top, r.bottom])(b.getBoundingClientRect()) }; }"""


def fx_state(a, wait=120):
    a.pg.wait_for_timeout(wait)
    return a.ev(FXAC)


def fx_edit(a, r, c, keys):
    """Boş hücreye tıklayıp tuşları yazar (yalnız gerçek klavye olayları)."""
    a.ev('app.grid.editing && app.grid.cancelEdit()')
    a.cell(r, c)
    a.pg.keyboard.type(keys, delay=8)
    return fx_state(a)


@test('Formül yardımcısı: = ile hemen açılır, harf / ; / ( sonrası, Tab ile işlev + sütun aralığı, Sayfa2! başlıkları, tırnakta açılmaz, Esc / Ctrl+Boşluk, F2, çubuk')
def t_fx_helper(a):
    s = fx_edit(a, 20, 8, '=')
    ok(s and s['n'] >= 8 and s['labels'][0] == 'TOPLA', f'= yazınca liste hemen açılmadı: {s}')
    a.pg.keyboard.type('TO', delay=8); s = fx_state(a)
    eq(s['labels'][0], 'TOPLA', '=TO ilk öneri:')
    a.pg.keyboard.press('Tab'); s = fx_state(a)
    eq(a.ev('app.grid.editor.value'), '=TOPLA(', 'Tab işlevi seçmedi:')
    eq([s['sig'], s['cur']], ['TOPLA(sayılar; …)', 'sayılar'], 'imza / kalın argüman:')
    ok(s['kinds'][0] == 'col' and s['labels'][:3] == ['Ürün', 'Müşteri', 'Tarih'], f'parantez içinde önce sütunlar gelmeli: {s}')
    a.pg.keyboard.type('Tu', delay=8); s = fx_state(a)
    eq([s['labels'][0], s['tags'][0]], ['Tutar', '→ F2:F15'], 'Tutar sütunu yeriyle:')
    eq(a.ev("JSON.stringify((app.grid.pvMarks || {}).fx)"), '[{"color":"#f59e0b","si":0,"r1":1,"r2":14,"c1":5,"c2":5,"label":"Tutar · F2:F15"}]', 'tabloda önizleme çerçevesi:')
    a.pg.keyboard.press('ArrowDown'); s = fx_state(a, 60); eq(s['on'], 1, '↓ gezinmedi:')
    a.pg.keyboard.press('ArrowUp'); a.pg.keyboard.press('Tab'); a.pg.wait_for_timeout(80)
    eq(a.ev('app.grid.editor.value'), '=TOPLA(F2:F15', 'sütun seçimi aralık eklemedi:')
    a.pg.keyboard.type(')', delay=8); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(150)
    eq(a.f(20, 8), 'SUM(F2:F15)', 'formül yazılmadı:')
    eq(a.ev("app.grid.pvMarks && app.grid.pvMarks.fx ? 1 : 0"), 0, 'düzenleme bitince önizleme kalktı mı:')
    # satır içinde (tablonun veri satırı): üst düzeyde sütun → aynı satırın hücresi; Enter yarım adı seçer
    s = fx_edit(a, 4, 8, '=Fi')
    eq([s['labels'][0], s['tags'][0]], ['Fiyat', '→ E5 (bu satır)'], 'satır bağlamında hücre başvurusu:')
    a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(80)
    eq(a.ev('app.grid.editor.value'), '=E5', 'Enter yarım adı seçmedi:')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape')
    # boş sorguda (işlem işaretinden sonra) Enter öneri SEÇMEZ (hücreyi onaylamaya çalışır)
    s = fx_edit(a, 21, 8, '=D2+')
    ok(s and s['n'] > 0, f'+ sonrası liste açılmadı: {s}')
    a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(150)
    ok(not a.ev("(app.grid.editing ? app.grid.activeInput().value : app.wb.editText(0, 21, 8)).includes('TOPLA')"), 'boş sorguda Enter öneri ekledi')
    a.close_dialogs(); a.ev('app.grid.editing && app.grid.cancelEdit()')
    # Türkçe karakter / küçük harf / İngilizce ad / i-ı duyarsız
    for keys, want in (('=topla', 'TOPLA'), ('=EĞ', 'EĞER'), ('=DÜŞ', 'DÜŞEYARA'), ('=dus', 'DÜŞEYARA'), ('=ÇOK', 'ÇOKETOPLA'), ('=İN', 'İNDİS'), ('=indis', 'İNDİS'), ('=sum', 'TOPLA'), ('=vlook', 'DÜŞEYARA')):
        s = fx_edit(a, 20, 9, keys)
        ok(s and want in s['labels'][:3], f'{keys}: {want} ilk üçte yok: {s and s["labels"][:5]}')
    # tırnak içinde liste açılmaz (imza kalır)
    s = fx_edit(a, 20, 9, '=EĞER(A1="Top (')
    ok(s is None or s['n'] == 0, f'tırnak içinde liste açıldı: {s}')
    a.pg.keyboard.type('";', delay=8); s = fx_state(a)
    ok(s and s['n'] > 0 and s['cur'] == 'doğruysa', f'tırnak kapanıp ; sonrası liste / 2. argüman: {s}')
    # Esc kapatır (düzenleme sürer), yazınca yeniden açılır; Esc Esc düzenlemeden çıkar
    s = fx_edit(a, 20, 9, '=EĞ')
    a.pg.keyboard.press('Escape'); s = fx_state(a)
    ok(s is None and a.ev('!!app.grid.editing'), f'Esc listeyi kapatıp düzenlemede kalmalı: {s}')
    a.pg.keyboard.type('E', delay=8); s = fx_state(a)
    ok(s and s['labels'][0].startswith('EĞE'), f'yazınca yeniden açılmadı: {s}')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(80)
    ok(not a.ev('!!app.grid.editing'), 'ikinci Esc düzenlemeden çıkmadı')
    # Ctrl+Boşluk: başvuru yazılırken (liste kendiliğinden açılmaz) elle açar
    s = fx_edit(a, 20, 9, '=A1')
    ok(s is None, f'=A1 başvurusunda liste açılmamalı: {s}')
    a.pg.keyboard.press('Control+Space'); s = fx_state(a)
    ok(s and s['n'] > 0, 'Ctrl+Boşluk listeyi açmadı')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape')
    # imleç ok tuşuyla formülün ortasına → imza o argümanı gösterir
    s = fx_edit(a, 20, 9, '=DÜŞEYARA(A2;B2:C3;2)')
    for _ in range(3):
        a.pg.keyboard.press('ArrowLeft')
    s = fx_state(a, 150)
    ok(s and s['sig'] and s['sig'].startswith('DÜŞEYARA(') and s['cur'] == 'tablo', f'imleç ortadayken imza / argüman: {s}')
    a.pg.keyboard.press('Escape')
    # Backspace ile silince yeniden öneri
    s = fx_edit(a, 20, 9, '=TOPLAX')
    ok(s is None or s['n'] == 0, f'eşleşmeyen adda liste: {s}')
    a.pg.keyboard.press('Backspace'); s = fx_state(a)
    ok(s and s['labels'][0] == 'TOPLA', f'Backspace sonrası öneri: {s}')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape')
    # sayfa adları: Sayfa2 → Sayfa2! → o sayfanın başlıkları kendi aralığıyla; boşluklu sayfa adı tırnaklı
    a.ev("(() => { const wb = app.wb; const s = wb.addSheet('Satış 2026'); const si = wb.sheets.indexOf(s); wb.setCell(si, 0, 0, { v: 'Bölge' }); wb.setCell(si, 0, 1, { v: 'Ciro' }); for (let r = 1; r <= 4; r++) { wb.setCell(si, r, 0, { v: 'B' + r }); wb.setCell(si, r, 1, { v: r * 10 }); } wb.active = 0; app.refreshSheet(); })()")
    a.pg.wait_for_timeout(150)
    s = fx_edit(a, 20, 9, '=TOPLA(Say')
    ok(s and 'Sayfa2' in s['labels'] and s['kinds'][s['labels'].index('Sayfa2')] == 'sheet', f'sayfa önerisi yok: {s}')
    a.pg.keyboard.press('Tab'); s = fx_state(a)
    eq(a.ev('app.grid.editor.value'), '=TOPLA(Sayfa2!', 'sayfa seçimi:')
    ok(s and s['labels'][:3] == ['Ürün', 'Fiyat', 'Kategori'], f'Sayfa2! sonrası o sayfanın başlıkları: {s}')
    a.pg.keyboard.type('Fi', delay=8); s = fx_state(a)
    eq(s['tags'][0], '→ Sayfa2!B2:B10', 'Sayfa2 sütununun aralığı:')
    a.pg.keyboard.press('Tab'); a.pg.wait_for_timeout(80)
    eq(a.ev('app.grid.editor.value'), '=TOPLA(Sayfa2!B2:B10', 'Sayfa2 sütun seçimi:')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape')
    s = fx_edit(a, 20, 9, '=TOPLA(Sat')
    ok(s and 'Satış 2026' in s['labels'], f'boşluklu sayfa önerisi: {s}')
    a.pg.keyboard.press('Tab'); s = fx_state(a)
    eq(a.ev('app.grid.editor.value'), "=TOPLA('Satış 2026'!", 'boşluklu sayfa tırnaklı eklenmeli:')
    ok(s and s['labels'] == ['Bölge', 'Ciro'], f"'Satış 2026'! başlıkları: {s}")
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape')
    s = fx_edit(a, 20, 9, "='Ar")
    eq(s and s['labels'], ['Arsiv'], "tırnakla başlayan sayfa adı:")
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape')
    # F2 ile var olan formül: imleç parantez içine gelince imza
    a.ev("app.commitInput(0, 22, 9, '=TOPLA(D2:D5)')")
    a.ev('app.grid.editing && app.grid.cancelEdit()'); a.cell(22, 9); a.pg.keyboard.press('F2'); a.pg.keyboard.press('ArrowLeft')
    s = fx_state(a, 150)
    ok(s and s['sig'] == 'TOPLA(sayılar; …)', f'F2 + ← sonrası imza: {s}')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape')
    # formül çubuğu: = ile hemen, çok satırlı (Shift+Enter) çubukta parantez içinde yeni satırda da
    a.ev('app.grid.editing && app.grid.cancelEdit()'); a.cell(23, 9)
    a.pg.click('#fInput'); a.pg.keyboard.press('Control+A'); a.pg.keyboard.type('=', delay=8); s = fx_state(a)
    ok(s and s['labels'][0] == 'TOPLA', f'çubukta = ile açılmadı: {s}')
    a.pg.keyboard.type('EĞER(', delay=8); a.pg.keyboard.press('Shift+Enter'); a.pg.keyboard.type('Ad', delay=8); s = fx_state(a)
    ok(s and s['labels'][0] == 'Adet' and s['cur'] == 'koşul', f'çok satırlı çubukta öneri: {s}')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(100)
    # komut yazarken (= ile başlamayan) formül listesi çıkmaz
    a.pg.click('#fInput'); a.pg.keyboard.press('Control+A'); a.pg.keyboard.type('list Ad', delay=8)
    s = fx_state(a)
    ok(s is None or all(k == 'val' for k in s['kinds']), f'komutta formül listesi açıldı: {s}')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(100)
    # dar ekran + koyu tema: liste ekrana sığar
    a.ev("document.documentElement.classList.add('dark')"); a.pg.set_viewport_size({'width': 390, 'height': 800}); a.pg.wait_for_timeout(300)
    s = fx_edit(a, 3, 1, '=TOPLA(')
    ok(s and s['box'][0] >= 0 and s['box'][1] <= 391, f'dar ekranda liste taşıyor: {s and s["box"]}')
    a.shot('klasik_formul_yardimcisi_dar_koyu.png')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape')
    a.ev("document.documentElement.classList.remove('dark')"); a.pg.set_viewport_size({'width': 1400, 'height': 860})


@test('Formül yardımcısı: 20 000 satırlık tabloda tuş başına gecikme yok (başlıklar önbellekte)')
def t_fx_big(a):
    a.ev("""(() => { const wb = app.wb; wb.begin(); const s = wb.addSheet('Büyük'); const si = wb.sheets.indexOf(s); const H = ['Kod', 'Ad', 'Adet', 'Fiyat', 'Tutar', 'Bölge'];
             H.forEach((h, c) => wb.setCell(si, 0, c, { v: h }));
             for (let r = 1; r <= 20000; r++) { wb.setCell(si, r, 0, { v: 'K' + r }); wb.setCell(si, r, 1, { v: 'Ürün ' + (r % 50) }); wb.setCell(si, r, 2, { v: r % 9 }); wb.setCell(si, r, 3, { v: r % 100 }); wb.setCell(si, r, 4, { v: r }); wb.setCell(si, r, 5, { v: 'B' + (r % 4) }); }
             wb.end(); app.refreshSheet(); })()""")
    a.pg.wait_for_timeout(300)
    a.ev('app.grid.editing && app.grid.cancelEdit()'); a.cell(3, 8)
    a.pg.keyboard.type('=', delay=5); a.pg.wait_for_timeout(100)
    t = a.ev("""(() => { const ed = app.grid.editor, out = []; for (const v of ['=TOPLA(', '=TOPLA(T', '=TOPLA(Tu', '=TOPLA(Tut', '=TOPLA(Tuta']) {
                 const t0 = performance.now(); ed.value = v; ed.setSelectionRange(v.length, v.length); ed.dispatchEvent(new Event('input', { bubbles: true })); out.push(performance.now() - t0); }
                 const b = document.querySelector('body > .fxac em'); return { t: out, tag: b ? b.textContent : null }; })()""")
    eq(t['tag'], '→ E2:E20001', '20 000 satırlık sütunun aralığı:')
    ok(t['t'][0] < 600, f'ilk hesap çok yavaş: {t}')
    ok(max(t['t'][1:]) < 40, f'tuş başına gecikme (önbellekli) fazla: {t}')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape')


@test('Blok şeridi vurgusu: komut yazarken kaynak sütun / süzgeç satırları / hedef tabloda çerçeveli; Esc kaldırır')
def t_xb_marks(a):
    a.pg.click('#fInput'); a.pg.keyboard.press('Control+A')
    a.pg.keyboard.type('list Ürün, Tutar if Tutar > 2000', delay=3)
    a.pg.wait_for_function("app.grid.pvMarks && app.grid.pvMarks.xb && app.grid.pvMarks.xb.some(m => m.r1 !== 1 || m.r2 !== 14)", timeout=6000)
    m = a.ev("app.grid.pvMarks.xb.map(m => [m.r1, m.c1, m.r2, m.c2, m.label || ''])")
    ok(any(x[1] == 5 and x[3] == 5 and x[0] == 1 and x[2] == 14 for x in m), f'Tutar sütunu (F2:F15) vurgulanmadı: {m}')
    rows = a.ev("""(() => { const r = []; for (let i = 1; i <= 14; i++) { const v = app.wb.value(0, i, 5); if (typeof v === 'number' && v > 2000) r.push(i); } return r; })()""")
    lit = sorted({r for x in m if x[1] == 0 and x[3] >= 5 for r in range(x[0], x[2] + 1)})
    eq(lit, rows, 'koşula uyan satırlar (ön izleme kaydından):')
    ok(any(x[4].startswith('Koşul') for x in m), f'imlecin parçası etiketli değil: {m}')
    ok(a.ev("!!document.querySelector('.xb-root.xb-show .xb-box.xb-lit[data-kind=\"if\"]')"), 'şeritte vurgulanan kutu işaretli değil')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(200)
    eq(a.ev("app.grid.pvMarks && app.grid.pvMarks.xb ? 1 : 0"), 0, 'Esc sonrası vurgu kalktı mı:')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(100)


INFO_DLGS = "[...document.querySelectorAll('.dlg-back')].filter(d => d.querySelector('.xi-dlg')).length"


@test('Bilgi (?): aç, ara "renk", önce → sonra, hatalı örnek görünür, Dene → Vazgeç / Uygula, F1 bağlamı, Esc')
def t_info(a):
    pg = a.pg
    a.ev("""XCMD.CARDS.push({ id: 't-bozuk', dict: true, kind: 'command', cat: 'Sözlük · Test', title: 'bozukornek', desc: 'Test girdisi.', template: 'list Olmayan_Sutun' })""")
    try:
        pg.click('#btnInfo'); pg.wait_for_selector('.xi-dlg .xi-e')
        pg.wait_for_timeout(150)
        ok(a.ev("document.activeElement === document.querySelector('.xi-q')"), 'arama kutusu açılışta odakta değil')
        ok(a.ev("document.querySelectorAll('.xi-e').length") >= 100, 'sözlük girdileri yüklenmedi')
        pg.keyboard.type('renk', delay=10); pg.wait_for_timeout(300)
        eq(pg.locator('.xi-e').first.get_attribute('data-id'), 'w-color', '"renk" aramasında ilk girdi:')
        e = pg.locator('.xi-e[data-id="w-color"]')
        e.locator('.xi-ba td.xi-ch').first.wait_for(timeout=8000)       # tembel dolum: örnek çalıştı, sonra tablosunda değişen hücre
        ok(e.locator('.xi-ba .xi-side').count() == 2 and e.locator('td.xi-will').count() > 0, 'önce → sonra tablosu eksik')
        # hatalı örnek gizlenmez: motorun hata iletisi görünür
        pg.fill('.xi-q', 'bozukornek'); pg.wait_for_timeout(200)
        bad = pg.locator('.xi-e[data-id="t-bozuk"]')
        ok(bad.count() == 1, 'hatalı örnekli girdi gizlendi')
        bad.locator('.xi-err').wait_for(timeout=8000)
        ok(bad.locator('.xi-err').is_visible() and len(bad.locator('.xi-err').inner_text()) > 20, 'hata iletisi görünmüyor')
        # Dene → ön izleme → Vazgeç: tablo değişmez, Bilgi geri gelir
        snap = a.sheet_json(0)
        pg.fill('.xi-q', 'renk'); pg.wait_for_timeout(200)
        pg.locator('.xi-e[data-id="w-color"] [data-act=try]').click()
        pg.wait_for_selector('.xp-prevdlg .xp-pg')
        pg.locator('.xp-prevdlg .dlg-foot .btn', has_text='Vazgeç').click(); pg.wait_for_timeout(350)
        eq(a.sheet_json(0) == snap, True, 'Vazgeç sonrası tablo değişmemeli:')
        ok(a.ev("(() => { const d = document.querySelector('.xi-dlg'); return !!d && !d.closest('.dlg-back').classList.contains('hidden'); })()"), 'Vazgeç sonrası Bilgi geri gelmeli')
        # Uygula: tablo değişir, Bilgi kapanır
        pg.locator('.xi-e[data-id="w-color"] [data-act=try]').click()
        pg.wait_for_selector('.xp-prevdlg .xp-pg')
        pg.locator('.xp-prevdlg .dlg-foot .btn.primary').click(); pg.wait_for_timeout(400)
        ok(a.sheet_json(0) != snap, 'Uygula tabloyu değiştirmeli')
        eq(a.ev(INFO_DLGS), 0, 'Uygula sonrası Bilgi kapanmalı:')
        # F1: imleç sütun adında ("Adet") → soldaki sözlük sözcüğünün (if) girdisi; Esc → çubuğa, imleç yerinde
        pg.click('#fInput'); pg.keyboard.press('Control+A'); pg.keyboard.type('list Ürün if Adet > 5', delay=3)
        for _ in range(6):
            pg.keyboard.press('ArrowLeft')
        pg.keyboard.press('F1'); pg.wait_for_selector('.xi-e.xi-focus')
        eq(a.ev("document.querySelector('.xi-e.xi-focus').dataset.id"), 'w-if', 'F1 bağlamı:')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
        eq(a.ev(INFO_DLGS), 0, 'Esc Bilgi\'yi kapatmalı:')
        eq(a.ev("document.activeElement.id + ':' + document.activeElement.selectionStart"), 'fInput:15', 'Esc sonrası odak çubukta, imleç yerinde:')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    finally:
        a.ev("(() => { const i = XCMD.CARDS.findIndex(c => c.id === 't-bozuk'); if (i >= 0) XCMD.CARDS.splice(i, 1); })()")
        a.close_dialogs()


AC_LABELS = "(() => { const x = [...document.querySelectorAll('.xp-ac.show')].pop(); return x ? [...x.querySelectorAll('.xp-ac-i b')].map(b => b.textContent) : []; })()"


@test('Tamamlama: def kutusu (Ad → Adet, ret → return, .up → upper()) + çubuk (look → lookup, color sonrası renk)')
def t_complete(a):
    pg = a.pg
    # komut çubuğu
    pg.click('#fInput'); pg.keyboard.press('Control+A'); pg.keyboard.type('look', delay=15); pg.wait_for_timeout(200)
    ok('lookup' in a.ev(AC_LABELS), f'look → lookup önerilmedi: {a.ev(AC_LABELS)}')
    pg.keyboard.press('Tab'); pg.wait_for_timeout(100)
    eq(pg.input_value('#fInput'), 'lookup', 'Tab seçmeli:')
    pg.keyboard.press('Control+A'); pg.keyboard.type('list Ürün color ', delay=15); pg.wait_for_timeout(200)
    labs = a.ev(AC_LABELS)
    ok('red' in labs and 'green' in labs and 'list' not in labs, f'color sonrası renk listesi yok: {labs}')
    pg.keyboard.type('gr', delay=15); pg.wait_for_timeout(150)
    eq(a.ev(AC_LABELS)[0], 'green', 'color gr → ilk öneri:')
    pg.keyboard.press('Tab'); pg.wait_for_timeout(100)
    eq(pg.input_value('#fInput'), 'list Ürün color green', 'Tab renk:')
    pg.keyboard.press('Control+A'); pg.keyboard.type('list Ürün to K', delay=15); pg.wait_for_timeout(250)
    eq(a.ev(AC_LABELS), [], '`to K` sonrası liste blok şeridini örtmemeli:')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
    # def kod kutusu
    pg.click('#btnFuncs'); pg.wait_for_selector('.xp-panel.open .xp-ta')
    pg.click('.xp-ta'); pg.keyboard.press('Control+End'); pg.keyboard.press('Enter')
    last = lambda: a.ev("document.querySelector('.xp-ta').value.split('\\n').pop()")
    pg.keyboard.type('def Yeni(Ad', delay=15); pg.wait_for_timeout(150)
    eq(a.ev(AC_LABELS)[:1], ['Adet'], 'def kutusu Ad →')
    pg.keyboard.press('Tab'); pg.wait_for_timeout(80)
    eq(last(), 'def Yeni(Adet', 'Tab sütunu seçmeli:')
    pg.keyboard.type('): ret', delay=15); pg.wait_for_timeout(150)
    eq(a.ev(AC_LABELS)[:1], ['return'], 'ret →')
    pg.keyboard.press('Tab'); pg.keyboard.type('Ürün.up', delay=15); pg.wait_for_timeout(150)
    eq(a.ev(AC_LABELS)[:1], ['upper'], '.up →')
    pg.keyboard.press('Tab'); pg.wait_for_timeout(80)
    eq(last(), 'def Yeni(Adet): return Ürün.upper()', 'def satırı:')
    eq(a.ev("(() => { const t = document.querySelector('.xp-ta'); return t.value.length - t.selectionStart; })()"), 0, 'upper() sonrası imleç sonda:')
    # Enter yalnız ↑↓ sonrası seçer; Esc kapatır; Ctrl+Boşluk elle açar
    pg.keyboard.press('Enter'); pg.keyboard.type('def B(x): return Ye', delay=15); pg.wait_for_timeout(150)
    ok(len(a.ev(AC_LABELS)) >= 1, 'Ye → öneri yok')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(80)
    eq(a.ev(AC_LABELS), [], 'Esc listeyi kapatmalı:')
    pg.keyboard.press('Control+Space'); pg.wait_for_timeout(120)
    ok(len(a.ev(AC_LABELS)) >= 1, 'Ctrl+Boşluk listeyi açmalı')
    pg.keyboard.press('Escape')
    a.ev("document.activeElement.blur()"); pg.wait_for_timeout(250)


XB_ST = """(() => { const R = x => { if (!x) return null; const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  const ac = [...document.querySelectorAll('.xp-ac.show')].pop();
  return { strip: R(document.querySelector('.xb-root.xb-float.xb-show')), ac: R(ac), vw: innerWidth, vh: innerHeight, ae: document.activeElement && (document.activeElement.id || document.activeElement.className) }; })()"""


def overlap(p, q):
    return bool(p and q and p[0] < q[2] - 1 and q[0] < p[2] - 1 and p[1] < q[3] - 1 and q[1] < p[3] - 1)


def ac_strip_check(a, texts, tag):
    """Çubuğa yazılan her metinde: öneri listesi açık blok şeridini örtmez, pencere dışına taşmaz."""
    pg = a.pg
    for t in texts:
        pg.click('#fInput'); pg.keyboard.press('Control+A'); pg.keyboard.type(t, delay=8); pg.wait_for_timeout(450)
        s = a.ev(XB_ST)
        ok(s['strip'], f'{tag} {t!r}: blok şeridi açılmadı')
        ok(s['ac'], f'{tag} {t!r}: öneri listesi açılmadı')
        ok(not overlap(s['ac'], s['strip']), f'{tag} {t!r}: öneri listesi blok şeridini örtüyor: {s}')
        ok(s['ac'][0] >= 0 and s['ac'][2] <= s['vw'] and s['ac'][1] >= 0 and s['ac'][3] <= s['vh'], f'{tag} {t!r}: liste pencereden taşıyor: {s}')
    pg.keyboard.press('Control+A'); pg.keyboard.type('list Ürün to K', delay=8); pg.wait_for_timeout(300)
    eq(a.ev(AC_LABELS), [], f'{tag} `to K` sonrası liste yok:')


AC_TEXTS = ['list Ürün color ', 'list Ürün to ', 'lookup Ürün in ', 'list Ür', 'list Ürün if Ad']


@test('def kutusu odaktayken ızgaraya tıklama: odak ızgarada, def şeridi kapanır, def metni korunur; Esc sırası liste → şerit')
def t_def_click(a):
    pg = a.pg
    pg.click('#btnFuncs'); pg.wait_for_selector('.xp-panel.open .xp-ta')
    pg.click('.xp-ta'); pg.keyboard.press('Control+End'); pg.keyboard.press('Enter')
    pg.keyboard.type('def Yeni(Adet): return Ad', delay=8); pg.wait_for_timeout(300)
    s = a.ev(XB_ST)
    ok(s['strip'] and s['ac'], f'def yazarken şerit + liste açık olmalı: {s}')
    ok(not overlap(s['ac'], s['strip']), f'def listesi şeridi örtüyor: {s}')
    # Esc önce yalnız listeyi kapatır
    pg.keyboard.press('Escape'); pg.wait_for_timeout(120); s = a.ev(XB_ST)
    ok(s['ac'] is None and s['strip'], f'1. Esc yalnız listeyi kapatmalı: {s}')
    pg.keyboard.type('et', delay=8); pg.wait_for_timeout(250)
    # ızgaraya tıklama
    a.click(a.xy(4, 2)); pg.wait_for_timeout(350)
    s = a.ev(XB_ST)
    ok(s['strip'] is None and s['ac'] is None, f'tıklayınca şerit / liste kapanmalı: {s}')
    ok(not a.ev("document.activeElement === document.querySelector('.xp-ta')"), 'odak def kutusunda kaldı')
    ok(a.ev("app.wb.code").rstrip().endswith('def Yeni(Adet): return Adet'), f'def metni kaydedilmedi: {a.ev("app.wb.code")[-60:]!r}')
    ok(a.ev("document.querySelector('.xp-ta').value").rstrip().endswith('def Yeni(Adet): return Adet'), 'kod kutusundaki metin kayboldu')
    eq(a.ev('[app.sel.r1, app.sel.c1]'), [4, 2], 'tıklanan hücre seçili:')
    pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(100)
    eq(a.ev('[app.sel.r1, app.sel.c1]'), [5, 2], 'ok tuşu ızgarada gezmeli:')
    # kutuya dönünce yazmak şeridi yeniden açar; liste yokken Esc şeridi kapatır, odak kutuda kalır
    pg.click('.xp-ta'); pg.keyboard.press('Control+End'); pg.keyboard.type(' ', delay=8); pg.wait_for_timeout(250)
    ok(a.ev(XB_ST)['strip'], 'kutuya dönüp yazınca şerit açılmalı')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(120); s = a.ev(XB_ST)
    ok(s['strip'] is None and a.ev("document.activeElement === document.querySelector('.xp-ta')"), f'Esc şeridi kapatmalı, odak kutuda: {s}')
    # sabitlenmiş şerit tıklamayla kapanmaz (bilinçli seçim)
    pg.click('.xp-panel .xb-tog'); pg.wait_for_timeout(200)
    pg.click('.xb-root.xb-show .xb-pin'); a.click(a.xy(6, 2)); pg.wait_for_timeout(300)
    ok(a.ev(XB_ST)['strip'], 'sabitli şerit açık kalmalı')
    pg.click('.xb-root.xb-show .xb-pin'); pg.click('.xb-root.xb-show .xb-x'); pg.wait_for_timeout(150)
    a.ev("localStorage.removeItem('excello.xb.pin')")


@test('Öneri listeleri blok şeridini örtmez (masaüstü + 390 px; renk / to / in / sütun listeleri)')
def t_ac_strip(a):
    ac_strip_check(a, AC_TEXTS, '1400')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape')
    base = a.pg.url.rsplit('/', 1)[0]
    n = App(a.ctx.browser, base, width=390, height=844)
    try:
        ac_strip_check(n, AC_TEXTS, '390')
        w = n.ev("document.getElementById('fInput').getBoundingClientRect().width")
        ok(w >= 140, f'390 px: yazarken çubuk çok dar ({w:.0f} px)')
        n.pg.keyboard.press('Control+A'); n.pg.keyboard.type('list Ürün color ', delay=8); n.pg.wait_for_timeout(400)
        n.shot('klasik_390_oneri_serit.png')
    finally:
        n.close()


@test('Bilgi: grup çipleri tek Tab durağı (←/→ · Home/End gezer, Enter / Boşluk seçer, Tab girdilere geçer)')
def t_info_chips(a):
    pg = a.pg
    try:
        pg.click('#btnInfo'); pg.wait_for_selector('.xi-dlg .xi-e'); pg.wait_for_timeout(150)
        chips = "[...document.querySelectorAll('.xi-chip')]"
        ok(a.ev("document.querySelector('.xi-chips').getAttribute('role')") == 'tablist' and a.ev(chips + ".every(b => b.getAttribute('role') === 'tab')"), 'ARIA rolleri (tablist / tab) eksik')
        n = a.ev(chips + ".length"); ok(n >= 3, f'çip sayısı: {n}')
        eq(a.ev(chips + ".filter(b => b.tabIndex === 0).length"), 1, 'tek Tab durağı:')
        AE = "document.activeElement.classList.contains('xi-chip') ? document.activeElement.dataset.g : '#' + document.activeElement.className"
        SEL = "document.querySelector('.xi-chip[aria-selected=true]').dataset.g"
        g = a.ev(chips + ".map(b => b.dataset.g)")
        pg.keyboard.press('Tab'); eq(a.ev(AE), g[0], 'aramadan Tab → seçili çip:')
        pg.keyboard.press('ArrowRight'); eq(a.ev(AE), g[1], '→:')
        eq(a.ev(SEL), g[0], 'ok tuşu yalnız gezer, seçmez:')
        pg.keyboard.press('End'); eq(a.ev(AE), g[-1], 'End:')
        pg.keyboard.press('ArrowRight'); eq(a.ev(AE), g[0], 'sondan → başa döner:')
        pg.keyboard.press('ArrowLeft'); eq(a.ev(AE), g[-1], '← sona döner:')
        pg.keyboard.press('Home'); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight')
        pg.keyboard.press('Enter'); pg.wait_for_timeout(150)
        eq(a.ev(SEL), g[2], 'Enter seçer:')
        heads = a.ev("[...document.querySelectorAll('.xi-list .xi-g')].map(x => x.textContent)")
        ok(heads == [g[2]], f'seçilen grubun girdileri: {heads}')
        eq(a.ev(chips + ".filter(b => b.tabIndex === 0).map(b => b.dataset.g)"), [g[2]], 'Tab durağı seçili çipte:')
        pg.keyboard.press('ArrowLeft'); pg.keyboard.press('Space'); pg.wait_for_timeout(150)
        eq(a.ev(SEL), g[1], 'Boşluk seçer:')
        ok(a.ev("document.querySelectorAll('.xi-dlg').length") == 1, 'Enter / Boşluk pencereyi kapatmamalı')
        pg.keyboard.press('Tab')
        ok(a.ev("document.querySelector('.xi-list').contains(document.activeElement)"), f'çiplerden Tab girdilere geçmeli: {a.ev(AE)}')
        pg.keyboard.press('Shift+Tab'); eq(a.ev(AE), g[1], 'Shift+Tab seçili çipe döner:')
        pg.keyboard.press('Shift+Tab'); ok(a.ev("document.activeElement === document.querySelector('.xi-q')"), 'Shift+Tab (2) arama kutusuna dönmeli')
    finally:
        a.close_dialogs()


@test('Bilgi: `pic` örneği görseli sonra tablosunda doğru hücrede küçük resim olarak gösterir (koyu + 390 px taşmaz)')
def t_info_pic(a):
    pg = a.pg
    try:
        tpl = a.ev("(XCMD.CARDS.find(c => c.id === 'w-pic') || {}).template || ''")
        import re as _re
        m = _re.search(r'\bto\s+([A-Z]{1,2})(\d+)', tpl); ok(m, f'pic örneğinde hedef hücre yok: {tpl!r}')
        col, row = m.group(1), m.group(2)
        pg.click('#btnInfo'); pg.wait_for_selector('.xi-dlg .xi-e'); pg.keyboard.type('pic', delay=8)
        e = pg.locator('.xi-e[data-id="w-pic"]'); e.locator('.xi-ba img.xi-img').first.wait_for(timeout=8000)
        where = a.ev("""(() => { const e = document.querySelector('.xi-e[data-id="w-pic"]'); const sides = e.querySelectorAll('.xi-ba .xi-side');
          const at = img => { const td = img.closest('td'), tr = td.closest('tr'), tbl = td.closest('table'); return [tbl.querySelectorAll('thead th')[td.cellIndex].textContent, tr.querySelector('th').textContent]; };
          return { before: sides[0].querySelectorAll('img.xi-img').length, after: [...sides[1].querySelectorAll('img.xi-img')].map(at), ok: [...sides[1].querySelectorAll('img.xi-img')].every(i => i.complete && i.naturalWidth > 0) }; })()""")
        eq(where['before'], 0, 'önce tablosunda görsel olmamalı:')
        eq(where['after'], [[col, row]], 'sonra tablosunda görsel hücresi:')
        ok(where['ok'], 'görsel yüklenmedi')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
    finally:
        a.close_dialogs()
    base = a.pg.url.rsplit('/', 1)[0]
    n = App(a.ctx.browser, base, width=390, height=844)
    try:
        n.pg.click('#btnTheme'); n.pg.wait_for_timeout(150)
        n.pg.click('#btnInfo'); n.pg.wait_for_selector('.xi-dlg .xi-e'); n.pg.keyboard.type('pic', delay=8)
        n.pg.locator('.xi-e[data-id="w-pic"] .xi-ba img.xi-img').first.wait_for(timeout=8000)
        n.pg.locator('.xi-e[data-id="w-pic"]').scroll_into_view_if_needed(); n.pg.wait_for_timeout(200)
        r = n.ev("""(() => { const e = document.querySelector('.xi-e[data-id="w-pic"]'), img = e.querySelector('.xi-ba img.xi-img'), td = img.closest('td'), R = x => x.getBoundingClientRect();
          return { sw: document.documentElement.scrollWidth, ew: R(e).right, img: [R(img).left, R(img).right, R(img).height], td: [R(td).left, R(td).right], dark: document.documentElement.classList.contains('dark') }; })()""")
        ok(r['dark'], 'koyu tema açılmadı')
        ok(r['sw'] <= 390 and r['ew'] <= 390, f'390 px: girdi taşıyor: {r}')
        ok(r['img'][0] >= r['td'][0] - 1 and r['img'][1] <= r['td'][1] + 1 and 0 < r['img'][2] <= 48, f'küçük resim hücresinden taşıyor: {r}')
        n.shot('klasik_390_koyu_bilgi_pic.png')
    finally:
        n.close()


XF_ST = "(() => { const s = document.querySelector('.xf-strip'); if (!s || !s.isConnected) return null; const r = s.getBoundingClientRect(); const v = getComputedStyle(s).display !== 'none' && r.width > 0; return v ? { text: s.innerText, bad: [...s.querySelectorAll('.xf-old .xf-bad')].map(x => x.textContent), ins: [...s.querySelectorAll('.xf-fixed .xf-new')].map(x => x.textContent), blok: !!s.closest('.xb-root'), live: !!document.querySelector('.xf-sr[aria-live]') } : null; })()"


def type_fbar(a, text, wait=0):
    a.pg.click('#fInput'); a.pg.keyboard.press('Control+A'); a.pg.keyboard.type(text, delay=4)
    if wait:
        a.pg.wait_for_timeout(wait)


@test('Hatalı kod: düzeltme şeridi (altı çizili + öneri + Ctrl+.), yazarken susar, Esc, Ctrl+Z, Bilgi yanlış → doğru, formül, def, niyet')
def t_duzelt(a):
    # 1) yazarken susar: hatalı sözcük hâlâ yazılıyorsa (imleç sonunda) şerit çıkmaz
    type_fbar(a, 'list Ürün if Durum == Akt', 1300)
    eq(a.ev(XF_ST), None, 'yarım yazarken şerit çıkmamalı:')
    # 2) hata ortada: kısa duraklamadan sonra şerit (altı çizili sözcük + vurgulu öneri + ön izleme sayısı)
    type_fbar(a, 'colr red if Fiyat > 1000', 1600)
    st = a.ev(XF_ST); ok(st, 'şerit çıkmadı')
    eq(st['bad'], ['colr'], 'altı çizili:'); eq(st['ins'], ['color'], 'vurgulu öneri:')
    ok('color red if Fiyat > 1000' in st['text'] and 'boyan' in st['text'], 'öneri / ön izleme: ' + st['text'])
    ok(st['live'], 'ekran okuyucu bölgesi (aria-live) yok')
    a.shot('klasik_duzelt_serit.png')
    # 3) Ctrl+. düzeltir (çubuğa yazar, çalıştırmaz) · Ctrl+Z geri getirir · yeniden Ctrl+. + Enter uygular
    a.pg.keyboard.press('Control+.'); a.pg.wait_for_timeout(300)
    eq(a.pg.input_value('#fInput'), 'color red if Fiyat > 1000', 'Ctrl+. çubuğa yazmalı:')
    eq((a.ev("(app.wb.cell(0,7,4)||{}).s") or {}).get('bg'), None, 'Ctrl+. kendiliğinden çalıştırmamalı:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(200)
    eq(a.pg.input_value('#fInput'), 'colr red if Fiyat > 1000', 'Ctrl+Z eski metni getirmeli:')
    a.pg.keyboard.press('Control+.'); a.pg.wait_for_timeout(400)
    eq(a.pg.input_value('#fInput'), 'color red if Fiyat > 1000', 'ikinci Ctrl+.:')
    t0 = a.ev('XP.state.hist.length ? XP.state.hist[0].t : 0')
    a.pg.keyboard.press('Enter'); h = wait_hist(a, 'color red if Fiyat > 1000', t0); ok(h['ok'], h['msg'])
    eq(a.ev("app.wb.cell(0,7,0).s && app.wb.cell(0,7,0).s.bg"), '#ffc7ce', 'Enter sonrası Klavye satırı kırmızı:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(200)
    # 4) Esc sırası: şerit açıkken ilk Esc yalnız şeridi kapatır, çubuktaki metin durur
    type_fbar(a, 'list Fiat if Fiyat > 100', 1600)
    ok(a.ev(XF_ST), 'şerit (list Fiat)')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(150)
    eq(a.ev(XF_ST), None, '1. Esc şeridi kapatmalı:'); eq(a.pg.input_value('#fInput'), 'list Fiat if Fiyat > 100', 'metin durmalı:')
    # 5) F1 / Nasıl yazılır: Bilgi en üstte kullanıcının kendi komutu (yanlış → doğru) + tablosundaki ön izleme
    a.pg.keyboard.press('F1')
    a.pg.wait_for_selector('.xi-mine .xi-ba, .xi-mine .xi-err, .xi-mine .xi-one', timeout=8000)
    t = a.pg.inner_text('.xi-mine')
    ok('list Fiyat if Fiyat > 100' in t and 'Fiat' in t, 'Bilgi yanlış → doğru: ' + t[:300])
    eq(a.ev("[...document.querySelectorAll('.xi-mine .xf-old .xf-bad')].map(x => x.textContent)"), ['Fiat'], 'Bilgi altı çizili:')
    ok(a.ev("!!document.querySelector('.xi-list .xi-e.xi-focus')"), 'ilgili sözlük girdisi işaretli değil')
    a.shot('klasik_duzelt_bilgi.png')
    a.pg.click('.xi-mine .xf-fix'); a.pg.wait_for_timeout(400)
    eq(a.pg.locator('.xi-dlg').count(), 0, 'Düzelt ve çubuğa yaz pencereyi kapatmalı;')
    eq(a.pg.input_value('#fInput'), 'list Fiyat if Fiyat > 100', 'Bilgi → çubuk:')
    a.pg.keyboard.press('Escape'); a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(150)
    # 6) niyet: çalışan ama son satırı kaçıran aralık → uyarı + "Bu sefer sorma"
    a.click(a.xy(20, 10)); a.pg.keyboard.type('=TOPLA(D2:D14)', delay=4); a.pg.wait_for_timeout(1600)
    st = a.ev(XF_ST); ok(st and 'şüpheli' in st['text'] and 'D2:D15' in st['text'], 'niyet uyarısı: ' + str(st))
    a.pg.click('.xf-strip .xf-dis'); a.pg.wait_for_timeout(150); eq(a.ev(XF_ST), None, 'Bu sefer sorma:')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(150)
    # 7) formül (hücrede): =TOPL → =TOPLA; Ctrl+. + Enter hücreye yazar
    a.click(a.xy(19, 10)); a.pg.keyboard.type('=TOPL(D2:D15)', delay=4); a.pg.wait_for_timeout(1600)
    st = a.ev(XF_ST); ok(st and 'TOPLA' in st['text'] and '549' in st['text'], 'formül şeridi: ' + str(st))
    a.pg.keyboard.press('Control+.'); a.pg.wait_for_timeout(250); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(300)
    eq(a.val(19, 10), 549, 'K20 = TOPLA:')
    # 8) def kutusu: yanlış sütun adı → öneri kartı hata listesinin altında; Düzelt kodu düzeltir
    a.ev("app.panel.open('funcs')"); a.pg.wait_for_timeout(300)
    a.pg.click('.xp-ta'); a.pg.keyboard.press('Control+End'); a.pg.keyboard.press('Enter')
    a.pg.keyboard.type('def Yeni(Adet): return Adett * 2', delay=4); a.pg.keyboard.press('Home'); a.pg.wait_for_timeout(1800)
    ok(a.ev("!!document.querySelector('.xp-fixslot .xf-card')"), 'def öneri kartı yok')
    a.pg.click('.xp-fixslot .xf-fix'); a.pg.wait_for_timeout(300)
    ok(a.pg.input_value('.xp-ta').rstrip().endswith('def Yeni(Adet): return Adet * 2'), 'def düzeltilmedi: ' + a.pg.input_value('.xp-ta')[-50:])


def _new_book(a, rows=None):
    """Dosya › Yeni ile boş kitap; rows verilirse A1'den Tab / Enter ile (yeni kullanıcı gibi) yazılır."""
    a.pg.click('#btnMenu'); a.pg.wait_for_timeout(250)
    a.pg.locator('.ditem', has_text='Yeni').first.click(); a.pg.wait_for_timeout(400)
    if rows:
        a.cell(0, 0)
        for row in rows:
            for j, v in enumerate(row):
                a.pg.keyboard.type(v, delay=3)
                a.pg.keyboard.press('Tab' if j < len(row) - 1 else 'Enter')
        a.pg.wait_for_timeout(200)


_KESIF = [['Urun', 'Durum', 'Adet', 'Fiyat'], ['Defter', 'Aktif', '12', '45'], ['Kalem', 'Pasif', '40', '12,5'], ['Canta', 'Aktif', '3', '3650'],
          ['Silgi', 'Aktif', '60', '6'], ['Kitap', 'Pasif', '5', '120']]


@test('Yeni kitap: Tab ile satır yazıp Enter → başlanan sütunun altı; biçimli boş hücreye yazma (% · metin · tarih sütunu)')
def t_kesif_tab_enter_nf(a):
    _new_book(a, _KESIF)
    eq([[a.val(r, c) for c in range(4)] for r in range(3)], [['Urun', 'Durum', 'Adet', 'Fiyat'], ['Defter', 'Aktif', 12, 45], ['Kalem', 'Pasif', 40, 12.5]], 'Tab/Enter tablosu:')
    eq(a.ev('[app.sel.r, app.sel.c]'), [6, 0], 'son Enter sonrası seçim (A7):')
    a.cell(8, 0); a.pg.keyboard.press('Tab'); a.pg.keyboard.press('ArrowDown'); a.pg.keyboard.press('Enter')
    eq(a.ev('[app.sel.r, app.sel.c]'), [10, 1], 'ok tuşu Tab dönüşünü bitirmeli:')
    a.pg.locator('#tabs .tab', has_text='Giriş').click()
    a.cell(1, 6); a.pg.click('.panel.on [data-a="nfPct"]'); a.pg.keyboard.type('18'); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(150)
    eq(a.val(1, 6), 0.18, 'yüzde biçimli boş hücreye 18:')
    a.cell(2, 6); a.pg.click('.panel.on [data-a="nfPct"]'); a.pg.keyboard.type('0,25'); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(150)
    eq(a.val(2, 6), 0.25, 'yüzde biçimli hücreye 0,25:')
    a.cell(3, 6); a.pg.click('.panel.on [data-a="nf"]'); a.pg.wait_for_timeout(150); a.menu_click('Kısa tarih')
    a.pg.keyboard.type('30.10.2026'); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(150)
    eq(a.disp(3, 6), '30.10.2026', 'tarih:')
    a.cell(5, 6); a.pg.click('.panel.on [data-a="nf"]'); a.pg.wait_for_timeout(150); a.menu_click('Metin')
    a.pg.keyboard.type('123'); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(150)
    eq(a.val(5, 6), '123', 'metin biçimli hücre (aynı sütunda tarih var):')
    a.type_cell(7, 6, '45'); eq(a.val(7, 6), 45, 'tarihin altında başka satırda yalın sayı:')
    a.type_cell(4, 6, '5'); ok(a.val(4, 6) is None and 'tam tarih' in a.toast_text(), 'tarihin hemen altına sayı uyarmalı')
    a.pg.keyboard.press('Escape')


@test('Kes-yapıştır: kesilen alana bakan formüller yeni yere bakar (aynı / başka sayfa), tek Ctrl+Z geri alır')
def t_kesif_cut_refs(a):
    _new_book(a, _KESIF)
    a.type_cell(1, 4, '=C2*D2'); a.clear_toast()
    a.cell(1, 4); a.shift_click(5, 4); a.pg.keyboard.press('Control+d'); a.pg.wait_for_timeout(200)
    a.type_cell(6, 3, '=TOPLA(D2:D6)'); a.clear_toast()
    a.type_cell(0, 6, '=E2+1'); a.clear_toast()
    total = a.val(6, 3)
    a.cell(1, 3); a.shift_click(5, 3); a.pg.keyboard.press('Control+x'); a.pg.wait_for_timeout(150)
    a.cell(1, 9); a.pg.keyboard.press('Control+v'); a.pg.wait_for_timeout(400)
    eq((a.f(1, 4), a.val(1, 4), a.f(6, 3), a.val(6, 3)), ('C2*J2', 540, 'SUM(J2:J6)', total), 'Fiyat J\'ye taşındı:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(300)
    eq((a.f(1, 4), a.f(6, 3), a.val(1, 3), a.val(1, 9)), ('C2*D2', 'SUM(D2:D6)', 45, None), 'tek Ctrl+Z:')
    a.cell(1, 4); a.pg.keyboard.press('Control+x'); a.pg.wait_for_timeout(150)
    a.pg.click('#btnAddSheet'); a.pg.wait_for_timeout(300)
    a.cell(0, 0); a.pg.keyboard.press('Control+v'); a.pg.wait_for_timeout(400)
    eq((a.f(0, 0, 1), a.val(0, 0, 1)), ('Sayfa1!C2*Sayfa1!D2', 540), 'başka sayfaya taşınan formül kaynağına bakmalı:')
    eq(a.f(0, 6, 0), 'Sayfa2!A1+1', 'taşınan hücreye bakan formül:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(300)
    eq((a.f(1, 4, 0), a.f(0, 6, 0), a.f(0, 0, 1)), ('C2*D2', 'E2+1', None), 'başka sayfa kesme geri alındı:')


@test('Sıralama alttaki toplam satırını yerinde bırakır; sütun genişliği sürükleme Ctrl+Z ile geri alınır')
def t_kesif_sort_total_width(a):
    _new_book(a, _KESIF)
    a.type_cell(6, 3, '=TOPLA(D2:D6)'); a.clear_toast()
    a.cell(2, 3); a.pg.locator('#tabs .tab', has_text='Veri').click(); a.pg.click('.panel.on [data-a="sortD"]'); a.pg.wait_for_timeout(200)
    eq([a.val(r, 3) for r in range(1, 7)], [3650, 120, 45, 12.5, 6, 3833.5], 'Z→A Fiyat (toplam altta):')
    eq(a.f(6, 3), 'SUM(D2:D6)', 'toplam formülü bozulmamalı:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(200)
    eq(a.val(1, 0), 'Defter', 'sıralama geri alındı:')
    n0 = a.ev('app.wb.undoS.length'); w0 = a.ev('app.grid.cw(2)')
    bx = a.ev('(() => { const g = app.grid; g.geo(); const b = g.wrap.getBoundingClientRect(); return [b.left + g.xOf(2) + g.cw(2), b.top + g.hh() / 2]; })()')
    a.pg.mouse.move(bx[0] - 1, bx[1]); a.pg.mouse.down(); a.pg.mouse.move(bx[0] + 60, bx[1], steps=5); a.pg.mouse.up(); a.pg.wait_for_timeout(200)
    ok(a.ev('app.grid.cw(2)') > w0 + 40, 'sütun genişlemedi')
    eq(a.ev('app.wb.undoS.length'), n0 + 1, 'genişlik tek geri alma adımı olmalı:')
    a.pg.keyboard.press('Control+z'); a.pg.wait_for_timeout(200)
    eq(a.ev('app.grid.cw(2)'), w0, 'Ctrl+Z genişliği geri almalı:')
    eq(a.val(1, 0), 'Defter', 'Ctrl+Z başka adımı geri almamalı:')
    a.pg.keyboard.press('Control+y'); a.pg.wait_for_timeout(200)
    ok(a.ev('app.grid.cw(2)') > w0 + 40, 'Ctrl+Y genişliği yinelemeli')


@test('Sekme menüsü: başka sayfayı taşı / sil görüntülenen sayfayı ve seçimini korur; Esc penceredeki kutuda da kapatır')
def t_kesif_tabs_esc(a):
    _new_book(a, _KESIF[:2])
    a.pg.click('#btnAddSheet'); a.pg.wait_for_timeout(300)
    a.pg.click('#btnAddSheet'); a.pg.wait_for_timeout(300)
    a.tab('Sayfa2'); a.cell(5, 5)
    a.pg.locator('#sheetTabs .stab', has_text='Sayfa1').first.click(button='right'); a.pg.wait_for_timeout(250)
    a.menu_click('Sağa taşı'); a.pg.wait_for_timeout(300)
    eq((a.sheets(), a.active(), a.ev('[app.sel.r, app.sel.c]')), (['Sayfa2', 'Sayfa1', 'Sayfa3'], 'Sayfa2', [5, 5]), 'taşıma sonrası:')
    a.pg.keyboard.type('x'); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(150)
    eq(a.val(5, 5, 0), 'x', 'yazılan görüntülenen sayfaya gitmeli:')
    a.pg.locator('#sheetTabs .stab', has_text='Sayfa1').first.click(button='right'); a.pg.wait_for_timeout(250)
    a.menu_click('Sayfayı sil'); a.pg.wait_for_timeout(300)
    a.pg.locator('.dlg-back .dlg-foot .btn').last.click(); a.pg.wait_for_timeout(300)
    eq((a.sheets(), a.active()), (['Sayfa2', 'Sayfa3'], 'Sayfa2'), 'silme sonrası:')
    a.pg.keyboard.press('Control+f'); a.pg.wait_for_timeout(300)
    eq(a.ev("document.activeElement.tagName"), 'INPUT', 'Bul kutusu odakta değil')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(300)
    eq(a.ev("document.querySelectorAll('.dlg-back').length"), 0, 'Bul penceresi Esc ile kapanmalı:')
    a.pg.click('#nameBox'); a.pg.wait_for_timeout(300); a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(300)
    eq(a.ev("document.querySelectorAll('.dlg-back').length"), 0, 'Git penceresi Esc ile kapanmalı:')
    a.pg.locator('#sheetTabs .stab', has_text='Sayfa3').first.dblclick(); a.pg.wait_for_timeout(250)
    a.menu_click('Yeniden adlandır'); a.pg.wait_for_timeout(300); a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(300)
    eq((a.ev("document.querySelectorAll('.dlg-back').length"), a.sheets()), (0, ['Sayfa2', 'Sayfa3']), 'Yeniden adlandır Esc:')
    # pencere odaklanmadan hızlı yazma: harfler kutuya gider, Enter ikinci pencere açmaz
    a.cell(5, 5); a.pg.click('#nameBox'); a.pg.keyboard.type('C3'); a.pg.keyboard.press('Enter'); a.pg.wait_for_timeout(400)
    eq((a.ev('[app.sel.r, app.sel.c]'), a.ev("document.querySelectorAll('.dlg-back').length")), ([2, 2], 0), 'Git hemen yazınca:')
    a.pg.keyboard.press('Control+f'); a.pg.keyboard.type('Defter'); a.pg.wait_for_timeout(300)
    eq(a.ev("(() => { const i = document.querySelector('.dlg-back input'); return i && i.value; })()"), 'Defter', 'Ctrl+F hemen yazınca:')
    eq(a.val(2, 2), None, 'harf hücreye yazılmamalı:')
    a.pg.keyboard.press('Escape'); a.pg.wait_for_timeout(300)


@test('390 px + koyu: üst çubuk taşmaz, Geri al / Kaydet kaydırarak erişilir, pencereler ekrana sığar ve Esc ile kapanır')
def t_kesif_phone_topbar(a):
    n = App(a.ctx.browser, a.pg.url.rsplit('/', 1)[0], width=390, height=780, touch=True)
    try:
        n.pg.tap('#btnTheme'); n.pg.wait_for_timeout(200)
        ok(n.ev("document.documentElement.classList.contains('dark')"), 'koyu tema açılmadı')
        J = "({bw: document.body.scrollWidth, dw: document.documentElement.scrollWidth, tb: document.querySelector('.topbar').scrollWidth})"
        s = n.ev(J); eq((s['bw'], s['dw']), (390, 390), 'sayfa genişliği:'); ok(s['tb'] > 390, 'üst çubuk kaymalı (içerik geniş)')
        n.pg.locator('#btnUndo').scroll_into_view_if_needed(); n.pg.wait_for_timeout(200)
        r = n.ev("(() => { const b = document.getElementById('btnSave').getBoundingClientRect(); return [b.left, b.right, document.body.scrollLeft]; })()")
        ok(r[0] >= 0 and r[1] <= 390 and r[2] == 0, f'Kaydet görünmüyor / gövde kaydı: {r}')
        for tab, act in [('Giriş', 'rules'), ('Veri', 'sortX'), ('Veri', 'find'), ('Hesapla', 'fx')]:
            n.pg.locator('#tabs .tab', has_text=tab).tap(); n.pg.wait_for_timeout(100)
            el = n.pg.locator(f'.panel.on [data-a="{act}"]'); el.scroll_into_view_if_needed(); el.tap(); n.pg.wait_for_timeout(400)
            b = n.ev("(() => { const d = document.querySelector('.dlg-back .dlg'); const r = d && d.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom] : null; })()")
            ok(b and b[0] >= 0 and b[1] >= 0 and b[2] <= 390.5 and b[3] <= 780.5, f'{act} penceresi ekrana sığmıyor: {b}')
            n.pg.keyboard.press('Escape'); n.pg.wait_for_timeout(300)
            eq(n.ev("document.querySelectorAll('.dlg-back').length"), 0, f'{act} Esc ile kapanmalı:')
            eq(n.ev('document.body.scrollWidth'), 390, f'{act} sonrası sayfa genişliği:')
        n.shot('klasik_390_koyu.png')
    finally:
        n.close()


@test('Satır numarasına sağ tık: tıklanan satır seçilir, Üste / Alta satır ekle ve Satırı sil o satırda çalışır')
def t_row_header_menu(a):
    a.cell(6, 2)                                   # seçim başka yerde
    v2, v3 = a.val(2, 0), a.val(3, 0)
    a.click(a.row_xy(2), button='right'); a.menu_click('Üste satır ekle')
    eq((a.val(2, 0), a.val(3, 0), a.val(4, 0)), (None, v2, v3), 'üste ekle (tıklanan satırda):')
    a.click(a.row_xy(2), button='right'); a.menu_click('Satırı sil')
    eq((a.val(2, 0), a.val(3, 0)), (v2, v3), 'sil:')
    a.cell(6, 2); a.click(a.row_xy(2), button='right'); a.menu_click('Alta satır ekle')
    eq((a.val(2, 0), a.val(3, 0), a.val(4, 0)), (v2, None, v3), 'alta ekle:')
    a.click(a.row_xy(3), button='right'); a.menu_click('Satırı sil')
    eq((a.val(2, 0), a.val(3, 0)), (v2, v3), 'eski hâl:')


@test('Görünüm anahtarı moderne geçirir')
def t_switch(a):
    a.collect = False          # modern sayfanın kendi iletileri bu testin konusu değil
    with a.pg.expect_navigation(timeout=10000):
        a.pg.click('#vModern')
    ok(a.pg.url.endswith('/index.html'), f'adres: {a.pg.url}')
    eq(a.ev("localStorage.getItem('excello.ui')"), '"modern"', 'tercih:')


# ---------------------------------------------------------------- çalıştırıcı
def main():
    srv = start_server()
    base = f'http://127.0.0.1:{srv.server_address[1]}'
    t0 = time.time()
    try:
        with sync_playwright() as pw:
            browser = launch(pw)
            app = None
            try:
                for name, fn, fresh in TESTS:
                    CUR['name'] = name
                    try:
                        if fn is t_multi_touch:
                            m = App(browser, base, touch=True)
                            try:
                                m.tap(m.xy(1, 3))        # kapalıyken normal dokunma: tek hücre
                                m.pg.tap('#btnMulti'); m.pg.wait_for_timeout(150)
                                ok(m.ev('app.multiMode'), 'dokunarak açılmadı')
                                m.tap(m.xy(3, 3)); m.tap(m.xy(5, 3))
                                eq(m.ev('app.sels.length'), 2, 'dokunarak parça:')
                                m.tap(m.xy(3, 3))
                                eq(m.ev('app.sels.length'), 1, 'seçili parçaya dokunma kaldırmalı:')
                                m.tap(m.xy(3, 3))
                                eq(m.ev('app.sels.length'), 2, 'yeniden ekleme:')
                                m.long_press(m.xy(3, 3))
                                m.pg.wait_for_selector('.pop .mi')
                                eq(m.ev('app.sels.length'), 2, 'uzun basma seçimi bozmamalı:')
                                m.pg.locator('.pop .mi', has_text='Seçilenlerden Formül Oluştur').first.tap(); m.pg.wait_for_timeout(200)
                                m.pg.wait_for_selector('.pop .mhead')
                                m.shot('klasik_dokunmatik_menu.png')
                                m.pg.locator('.pop .mi', has_text='Toplam').first.tap()
                                m.pg.wait_for_selector('.xp-applydlg')
                                m.pg.locator('.xp-applydlg .btn.primary').tap(); m.pg.wait_for_timeout(300)
                                eq(m.ev('app.wb.cell(0,15,3) && app.wb.cell(0,15,3).f'), 'SUM(D2,D4,D6)', 'D16:')
                                m.pg.tap('#btnMulti'); m.pg.wait_for_timeout(100)
                                ok(not m.ev('app.multiMode'), 'dokunarak kapanmadı')
                            finally:
                                m.close()
                            RESULTS.append((name, True, '')); print('  ✓', name); continue
                        if fn is t_narrow:
                            n = App(browser, base, width=760, height=900)
                            try:
                                n.pg.click('#btnPanel'); n.pg.wait_for_timeout(350)
                                pos = n.ev("getComputedStyle(document.querySelector('.xp-panel')).position")
                                eq(pos, 'fixed', 'dar ekranda panel konumu:')
                                ok(n.ev("document.querySelector('.xp-scrim').classList.contains('show')"), 'perde yok')
                                n.shot('klasik_dar_panel.png')
                                n.pg.mouse.click(30, 450); n.pg.wait_for_timeout(250)
                                ok(not n.ev('app.panel.isOpen()'), 'perdeye tıklayınca kapanmalı')
                            finally:
                                n.close()
                            RESULTS.append((name, True, '')); print('  ✓', name); continue
                        if fresh or app is None:
                            if app:
                                app.close()
                            app = App(browser, base)
                        fn(app)
                        RESULTS.append((name, True, ''))
                        print('  ✓', name)
                    except Exception as e:
                        RESULTS.append((name, False, f'{type(e).__name__}: {e}'))
                        print('  ✗', name, '\n     ', f'{type(e).__name__}: {e}')
                        if not isinstance(e, AssertionError):
                            traceback.print_exc(limit=3)
                        try:
                            if app:
                                app.shot('klasik_hata_' + str(len(RESULTS)) + '.png')
                                app.close_dialogs()
                        except Exception:
                            pass
            finally:
                if app:
                    try:
                        app.close()
                    except Exception:
                        pass
                browser.close()
        # konsol
        CUR['name'] = 'konsol'
        if CONSOLE:
            RESULTS.append(('Konsolda hata yok', False, '; '.join(f'[{t}] {m}' for t, m in CONSOLE[:8])))
            print('  ✗ Konsolda hata yok')
            for t, m in CONSOLE[:12]:
                print('      ', t, '→', m)
        else:
            RESULTS.append(('Konsolda hata yok', True, '')); print('  ✓ Konsolda hata yok')
    finally:
        stop_server(srv)
        for f in glob.glob(os.path.join(TMP, '*')):
            try:
                os.remove(f)
            except OSError:
                pass
        try:
            os.rmdir(TMP)
        except OSError:
            pass
    passed = sum(1 for r in RESULTS if r[1]); failed = len(RESULTS) - passed
    print(f'\n{passed} geçti, {failed} kaldı  ({time.time() - t0:.0f} sn)')
    return 1 if failed else 0


if __name__ == '__main__':
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    sys.exit(main())
