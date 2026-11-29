# -*- coding: utf-8 -*-
"""Blok şeridi (js/blok.js → G.XBLOK) uçtan uca testleri — Playwright, klasik.html ve index.html'de.

Çalıştırma:  python tests/e2e_blok.py      (sonunda "N geçti, M kaldı"; hata varsa çıkış kodu 1)
Uygulama dosyalarına bağlanmadığı için test sayfaya js/blok.js ve css/blok.css'i kendisi ekler ve var olan
komut çubuğu girdisine XBLOK.attach çağırır (klasik: #fInput, modern: .xp-cinp; def modu: panelin .xp-ta'sı).
Ekran görüntüleri: tests/cikti/blok_*.png
"""
import json, os, sys, time, traceback

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from e2e_ortak import start_server, stop_server, launch, CONTEXT_OPTS, serve_from_disk, goto_ready, ROOT   # ortak altyapı

OUT = os.path.join(ROOT, 'tests', 'cikti')
os.makedirs(OUT, exist_ok=True)
JS = os.path.join(ROOT, 'js', 'blok.js')
CSS = os.path.join(ROOT, 'css', 'blok.css')

VIEWS = {
    'klasik': ('/klasik.html', "window.app && app.wb && app.wb.sheets.length >= 3 && !!window.XP && !!app.host", '#fInput'),
    'modern': ('/index.html', "window.app && app.wb && app.wb.sheets.length >= 3 && !!window.XP && document.querySelector('.xp-cinp')", '.xp-cinp'),
}
RESULTS = []
ERRORS = []


def ok(c, msg='beklenen koşul sağlanmadı'):
    if not c:
        raise AssertionError(msg)


def eq(a, b, msg=''):
    if a != b:
        raise AssertionError(f'{msg} beklenen {b!r}, gelen {a!r}')


class Page:
    def __init__(self, browser, base, view, w=1400, h=900):
        self.view = view
        path, ready, sel = VIEWS[view]
        self.sel = sel
        self.ctx = browser.new_context(viewport={'width': w, 'height': h}, locale='tr-TR', **CONTEXT_OPTS)
        serve_from_disk(self.ctx, base)
        self.pg = self.ctx.new_page()
        self.errs = []
        self._sink = None
        self.pg.on('pageerror', lambda e: self._err('pageerror: ' + str(e)))
        self.pg.on('console', lambda m: self._err('console.error: ' + m.text) if m.type == 'error' else None)
        buf = goto_ready(self.pg, base + path, ready, lambda b: setattr(self, '_sink', b))
        self._sink = None
        self.errs.extend(buf)
        self.pg.add_style_tag(path=CSS)
        self.pg.add_script_tag(path=JS)
        self.pg.evaluate("sel => { window.__inp = document.querySelector(sel); window.__xb = XBLOK.attach(__inp, app.host, {}); }", sel)
        self.pg.wait_for_timeout(200)

    def _err(self, t):
        if self._sink is not None:
            self._sink.append(t)
        else:
            self.errs.append(t)

    def close(self):
        try:
            self.ctx.close()
        except Exception:
            pass

    def js(self, expr, arg=None):
        return self.pg.evaluate(expr, arg)

    def st(self, name='__xb'):
        return self.js(f'{name}.state()')

    def kinds(self, name='__xb'):
        return [[b['kind'] for b in s['boxes']] for s in self.st(name)['steps']]

    def text(self):
        return self.js('__inp.value')

    def wait_pv(self, name='__xb', timeout=6000):
        self.pg.wait_for_timeout(60)
        self.pg.wait_for_function(f"() => {{ const s = {name}.state(); return s.open && !s.pvPending && !!s.pv; }}", timeout=timeout)
        return self.st(name)['pv']

    def type_bar(self, text, wait=True):
        self.pg.click(self.sel)
        self.pg.keyboard.press('Control+A')
        if text:
            self.pg.keyboard.type(text, delay=2)
        else:
            self.pg.keyboard.press('Delete')
        if wait:
            return self.wait_pv()

    def root(self, name='__xb'):
        return f'.xb-root[data-xb="{self.js(name + ".el.dataset.xb")}"]'

    def book(self):
        return self.js('JSON.stringify(app.wb.toJSON())')

    def real_counts(self, line):
        return self.js("""async t => { const c = XP.cloneBook(app.wb); const r = await XCMD.run(c, t, { si: app.wb.active });
                          if (!r.ok) return { ok: false, error: r.error };
                          return { ok: true, counts: [XCMD.table(app.wb, app.wb.active).rows.length].concat(r.steps.map(s => s.kind === 'copy' || s.kind === 'duplicate' ? '—' : s.count)), last: r.steps[r.steps.length - 1] }; }""", line)

    def click_box(self, kind, nth=0):
        self.pg.locator(f'{self.root()} .xb-strip .xb-box[data-kind="{kind}"]').nth(nth).click()
        self.pg.wait_for_timeout(80)

    def box_ctl(self, kind, label, nth=0):
        b = self.pg.locator(f'{self.root()} .xb-strip .xb-box[data-kind="{kind}"]').nth(nth)
        b.hover()
        b.locator(f'.xb-cb[aria-label^="{label}"]').click()
        self.pg.wait_for_timeout(80)

    def pal(self, pid, name='__xb'):
        self.pg.locator(f'{self.root(name)} .xb-pal .xb-chip[data-id="{pid}"]').first.click()
        self.pg.wait_for_timeout(80)

    def ed(self, sel):
        return self.pg.locator(f'{self.root()} .xb-ed {sel}')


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


# --------------------------------------------------------------- 1) metin → blok → metin (KULLANIM.txt örnekleri)
EXAMPLES = [
    ('Tutar() rows 5:15 if Adet > 10 -> color green', [['fn', 'rows', 'if'], ['color']]),
    ('list rows 1:', [['list', 'rows']]), ('list rows 5:15', [['list', 'rows']]), ('list rows 2, 7, 12', [['list', 'rows']]),
    ('list rows 2, 5:8, 12', [['list', 'rows']]), ('list rows first 10', [['list', 'rows']]), ('list rows last 5', [['list', 'rows']]),
    ('list if Adet > 50 and Tarih == "2026-11-28"', [['list', 'if']]),
    ('list choose all if UygunMu()', [['list', 'choose', 'all', 'if']]),
    ('new Tutar()', [['new', 'fn']]), ('new Tutar() all', [['new', 'fn', 'all']]), ('all new Tutar()', [['all', 'new', 'fn']]),
    ('new all wot Müşteri, Tarih', [['new', 'all', 'wot']]), ('new all only Ürün, Tutar', [['new', 'all', 'only']]),
    ('to Rapor if Durum == "Aktif"', [['to', 'if']]), ('copy all to Yedek', [['copy']]), ('duplicate', [['duplicate']]), ('duplicate to Kopya', [['duplicate']]),
    ('Tutar() choose Ürün and Müşteri', [['fn', 'choose']]), ('list choose all', [['list', 'choose', 'all']]), ('append Sayfa2 choose Ürün', [['append', 'choose']]),
    ('color green if Durum == "Ödendi"', [['color', 'if']]), ('color none', [['color']]), ('del if Adet == 0', [['del', 'if']]),
    ('move to Arsiv if Durum == "Bitti"', [['move', 'if']]), ('move 2 to end', [['move']]), ('move 2 to 5', [['move']]), ('move 2 to start', [['move']]),
    ('move 5:7 to 2', [['move']]), ('move 5 up', [['move']]), ('move 5 down 2', [['move']]),
    ('move Fiyat to end', [['move']]), ('move A to C', [['move']]), ('move Durum to 2', [['move']]), ('move Fiyat left', [['move']]),
    ('list Ürün, Tutar if Tutar > 1000', [['list', 'if']]), ('Tutar() sum', [['fn', 'sum']]), ('avg Fiyat', [['avg']]), ('count Ürün', [['count']]),
    ('list if Adet > 10 -> color green', [['list', 'if'], ['color']]),
    ('append Sayfa2 choose all -> Tutar() -> color red if Tutar > 500', [['append', 'choose', 'all'], ['fn'], ['color', 'if']]),
    # Türkçe karşılıklar: kutu doğru tanınır, metin Türkçe kalır
    ('sil eğer Adet == 0', [['del', 'if']]), ('listele eğer Durum == "sil"', [['list', 'if']]), ('yeni Tutar() tümü', [['new', 'fn', 'all']]),
    ('renk yeşil eğer Adet > 10', [['color', 'if']]), ('topla Adet', [['sum']]), ('ortalama Fiyat', [['avg']]), ('say Ürün', [['count']]),
    ('ekle Sayfa2 seç Ürün', [['append', 'choose']]), ('taşı 2 to son', [['move']]),
    # tırnak içinde anahtar kelime ve ok, ters tırnaklı / alt çizgili sütun
    ('list if Durum == "new all -> del"', [['list', 'if']]), ('list if Birim_Fiyat > 5 or `Birim Fiyat` < 2', [['list', 'if']]),
]
SIG_JS = """(list) => {
  const sig = t => { const P = XCMD.parse(t); return JSON.stringify({ e: P.errors.map(e => e.msg), s: P.steps.map(st => { const o = {};
    for (const k of Object.keys(st)) if (!['index', 'src', 's', 'spans', 'blocks'].includes(k)) o[k] = st[k]; return o; }) },
    (k, v) => k === 'ast' || k === 's' || k === 'e' ? undefined : v === Infinity ? 'INF' : v); };
  return list.map(t => { const M = XBLOK.parseLine(t); const r = XBLOK.build(M);
    return { t, kinds: M.steps.map(s => s.boxes.map(b => b.kind)), rebuilt: r, same: sig(t) === sig(r), errs: XCMD.parse(t).errors.map(e => e.msg), tr: M.tr,
             texts: M.steps.map(s => s.boxes.map(b => b.text)) }; }); }"""


def t_text_to_blocks(p):
    res = p.js(SIG_JS, [e[0] for e in EXAMPLES])
    bad = []
    for (t, kinds), r in zip(EXAMPLES, res):
        if r['errs']:
            bad.append(f'{t}: motor hatası {r["errs"]}')
        if r['kinds'] != kinds:
            bad.append(f'{t}: kutular {r["kinds"]} (beklenen {kinds})')
        if not r['same']:
            bad.append(f'{t}: yeniden üretilen «{r["rebuilt"]}» motor için eşdeğer değil')
        if r['rebuilt'] != ' '.join(t.split()):
            bad.append(f'{t}: metin değişti → «{r["rebuilt"]}»')
    tr = {r['t']: r['tr'] for r in res}
    ok(tr['sil eğer Adet == 0'] and not tr['del if Adet == 0'], 'Türkçe algılama')
    eq(res[[e[0] for e in EXAMPLES].index('copy all to Yedek')]['texts'], [['copy all to Yedek']], 'copy+to tek kutu:')
    ok(not bad, ' | '.join(bad))
    # koşul kurucu birim denetimleri (metin ↔ satırlar, tırnak kuralı)
    u = p.js("""() => {
      const q = XBLOK.quoteVal; const c = XBLOK.parseClause;
      return { a: q('Aktif', 'text'), b: q('12,5', 'num'), c: q('28.11.2026', 'date'), d: q('"5"', 'any'), e: q('5', 'any'), f: q('1.500,25', 'num'), g: q('x"y', 'text'),
        s: XBLOK.splitCond('Adet > 5 and Durum == "a or b" veya UygunMu()').map(x => [x.join, x.text]),
        p1: c('Durum in ["Aktif", "Ödendi"]'), p2: c('not Adet >= 3'), p3: c('Tutar > Fiyat * 2').type, p4: c('UygunMu()'),
        g1: XBLOK.genCond([{ type: 'cmp', col: 'Durum', op: 'in', val: 'Aktif, Ödendi' }, { type: 'def', name: 'UygunMu', join: 'or' }], () => 'text', true),
        id1: XBLOK.identRef('Birim Fiyat'), id2: XBLOK.identRef('Say'), id3: XBLOK.identRef('Fiyat (₺)'), sh1: XBLOK.sheetRef('Yeni Rapor'), sh2: XBLOK.sheetRef('5'), sh3: XBLOK.sheetRef('Arsiv') }; }""")
    eq(u['a'], '"Aktif"'); eq(u['b'], '12.5'); eq(u['c'], '"28.11.2026"'); eq(u['d'], '"5"'); eq(u['e'], '5'); eq(u['f'], '1500.25'); eq(u['g'], '"x\\"y"')
    eq(u['s'], [[None, 'Adet > 5'], ['and', 'Durum == "a or b"'], ['or', 'UygunMu()']], 'splitCond:')
    eq((u['p1']['type'], u['p1']['op'], u['p1']['val']), ('cmp', 'in', 'Aktif, Ödendi'), 'in:')
    eq((u['p2']['not'], u['p2']['col'], u['p2']['op'], u['p2']['val']), (True, 'Adet', '>=', '3'), 'not:')
    eq(u['p3'], 'raw', 'ifade:'); eq(u['p4']['type'], 'def', 'def koşulu:')
    eq(u['g1'], 'Durum in ["Aktif", "Ödendi"] veya UygunMu()', 'genCond:')
    eq(u['id1'], 'Birim_Fiyat'); eq(u['id2'], '`Say`'); eq(u['id3'], '`Fiyat (₺)`'); eq(u['sh1'], '"Yeni Rapor"'); eq(u['sh2'], '"5"'); eq(u['sh3'], 'Arsiv')


# --------------------------------------------------------------- 2) yazınca açılır, kutular + ok sayıları = gerçek çalıştırma
LINE = 'Tutar() rows 5:15 if Adet > 10 -> color green'


def t_open_and_counts(p):
    before = p.book()
    eq(p.st()['open'], False, 'başta kapalı:')
    pv = p.type_bar(LINE)
    s = p.st()
    ok(s['open'], 'yazınca açılmadı')
    ok(p.pg.locator(p.root()).is_visible(), 'alan görünmüyor')
    eq(p.kinds(), [['fn', 'rows', 'if'], ['color']], 'kutular:')
    real = p.real_counts(LINE)
    ok(real['ok'], real.get('error'))
    eq(s['counts'], real['counts'], 'ok sayıları:')
    shown = p.js(f"[...document.querySelectorAll('{p.root()} .xb-arrow .xb-cnt')].map(x => x.textContent)")
    eq(shown, [str(x) for x in real['counts']], 'oklarda görünen:')
    ok(pv['ok'] and 'boyanacak' in pv['headline'], 'özet: ' + str(pv))
    eq(pv['count'], real['last']['count'], 'ön izleme sayısı:')
    ok(p.pg.locator(f'{p.root()} .xb-pv-t tbody tr').count() >= 1, 'ön izleme ızgarası yok')
    eq(p.book(), before, 'gerçek kitap ön izlemede değişti:')
    p.pg.screenshot(path=os.path.join(OUT, f'blok_genis_{p.view}.png'))


# --------------------------------------------------------------- 3) kutu düzenleme → metin (rows sayıları, ×, ◀ ▶, klavye, sürükleme)
def t_edit_blocks(p):
    p.type_bar(LINE)
    hist0 = p.js('XP.state.hist.length')
    p.click_box('rows')
    ok(p.pg.locator(f'{p.root()} .xb-eds:not(.xb-hide)').is_visible(), 'düzenleyici açılmadı')
    ok('null' not in p.pg.locator(f'{p.root()} .xb-ed').inner_text(), 'düzenleyicide "null" yazısı')
    nums = p.ed('input.xb-num')
    eq(nums.count(), 2, 'aralık için iki sayı kutusu:')
    nums.nth(1).fill('10')
    p.pg.wait_for_timeout(120)
    eq(p.text(), 'Tutar() rows 5:10 if Adet > 10 -> color green', 'rows düzenleme:')
    if p.view == 'klasik':   # alan içine odak geçince hücre düzenlemesi bitmemeli, komut çalışmamalı
        ok(p.js("!!app.grid.editing && app.grid.editing.src === 'fbar'"), 'klasik: çubuk düzenlemesi bitti (blur koruması çalışmadı)')
    p.pg.wait_for_timeout(300)
    eq(p.js('XP.state.hist.length'), hist0, 'düzenlerken komut çalıştı:')
    # first / last
    p.ed('select').first.select_option('first')
    p.pg.wait_for_timeout(80)
    eq(p.text(), 'Tutar() rows first 10 if Adet > 10 -> color green', 'rows first:')
    p.box_ctl('rows', 'Sil')
    eq(p.text(), 'Tutar() if Adet > 10 -> color green', '× sil:')
    p.box_ctl('color', 'Sola')
    eq(p.text(), 'Tutar() if Adet > 10 color green', '◀ önceki adıma:')
    p.box_ctl('fn', 'Sağa')
    eq(p.text(), 'if Adet > 10 Tutar() color green', '▶ sağa:')
    eq(p.js("t => { const a = XCMD.parse(t).steps[0], b = XCMD.parse('Tutar() if Adet > 10 color green').steps[0]; return JSON.stringify([a.fns.map(f => f.name), a.conds.map(c => c.src), a.color]) === JSON.stringify([b.fns.map(f => f.name), b.conds.map(c => c.src), b.color]); }", p.text()), True, 'sıra değişince anlam aynı değil')
    # klavye: kutuya odak, Alt+→ taşı, Delete sil
    p.pg.locator(f'{p.root()} .xb-box[data-kind="if"]').focus()
    p.pg.keyboard.press('Alt+ArrowRight')
    p.pg.wait_for_timeout(100)
    eq(p.text(), 'Tutar() if Adet > 10 color green', 'Alt+→:')
    p.pg.locator(f'{p.root()} .xb-box[data-kind="color"]').focus()
    p.pg.keyboard.press('Delete')
    p.pg.wait_for_timeout(100)
    eq(p.text(), 'Tutar() if Adet > 10', 'Delete:')
    # Tab ile girdiden kutulara
    p.pg.click(p.sel)
    p.pg.keyboard.press('End')
    p.pg.keyboard.press('Tab')
    eq(p.js("document.activeElement && document.activeElement.dataset.kind"), 'fn', 'Tab ilk kutuya:')
    p.pg.keyboard.press('Tab')
    eq(p.js("document.activeElement && document.activeElement.dataset.kind"), 'if', 'Tab sonraki kutuya:')
    p.pg.keyboard.press('Enter')
    ok(p.pg.locator(f'{p.root()} .xb-eds:not(.xb-hide)').is_visible(), 'Enter düzenleyiciyi açmadı')
    # fareyle sürükleme: if kutusunu fn'nin önüne
    p.pg.click(p.sel)
    a = p.pg.locator(f'{p.root()} .xb-box[data-kind="if"]').bounding_box()
    b = p.pg.locator(f'{p.root()} .xb-box[data-kind="fn"]').bounding_box()
    p.pg.mouse.move(a['x'] + a['width'] / 2, a['y'] + a['height'] / 2)
    p.pg.mouse.down()
    p.pg.mouse.move(a['x'] + 5, a['y'] + 10, steps=3)
    p.pg.mouse.move(b['x'] + 4, b['y'] + b['height'] / 2, steps=6)
    p.pg.mouse.up()
    p.pg.wait_for_timeout(120)
    eq(p.text(), 'if Adet > 10 Tutar()', 'sürükle-bırak:')


# --------------------------------------------------------------- 4) palet: ekleme, ikinci rows yok, koşulsuz del rozeti, soluk, arama, Türkçe
def t_palette(p):
    p.type_bar('', wait=False)
    p.pg.wait_for_timeout(150)
    ok(p.st()['open'], 'boş çubukta alan kapandı')
    ok('Başlamak için bir parça seçin' in p.pg.locator(f'{p.root()} .xb-strip').inner_text(), 'boş çubuk iletisi yok')
    p.pal('list')
    eq(p.text(), 'list', 'list:')
    p.pal('if')
    eq(p.text(), 'list if Ürün == "Kalem"', 'if varsayılanı:')
    eq(p.js(f"document.querySelector('{p.root()} .xb-ed-h .xb-k').textContent"), 'Koşul', 'eklenince düzenleyici açılmadı:')
    p.pal('rows')
    t1 = p.text()
    eq(t1, 'list if Ürün == "Kalem" rows 2:15', 'rows:')
    p.pal('rows')
    eq(p.text(), t1, 'ikinci rows eklendi:')
    p.pal('chain')
    eq(p.text(), t1 + ' -> ', 'zincir:')
    eq(p.st()['curStep'], 1, 'yeni adım seçili değil:')
    p.pal('del')
    eq(p.text(), t1 + ' -> del', 'del:')
    ok(p.pg.locator(f'{p.root()} .xb-box[data-kind="del"] .xb-warn').count() == 1, 'koşulsuz del rozeti yok')
    ok('xb-dim' in p.pg.locator(f'{p.root()} .xb-chip[data-id="move"]').get_attribute('class'), 'del adımında move soluk değil')
    pv = p.wait_pv()
    ok(not pv['ok'] and 'koşul' in (pv['error'] or ''), 'koşulsuz del için motor iletisi yok: ' + str(pv))
    ok(p.pg.locator(f'{p.root()} .xb-box[data-kind="del"].xb-rterr').count() == 1, 'hatalı kutu kırmızı değil')
    # arama
    p.pg.fill(f'{p.root()} .xb-q', 'boya')
    vis = p.js(f"[...document.querySelectorAll('{p.root()} .xb-pal .xb-chip')].map(x => x.dataset.id)")
    ok('color' in vis and 'rows' not in vis, 'arama süzmedi: ' + str(vis))
    p.pg.fill(f'{p.root()} .xb-q', '')
    # Türkçe: kutular tanınır, eklenen parça da Türkçe yazılır
    p.type_bar('sil eğer Adet == 0')
    eq(p.kinds(), [['del', 'if']], 'Türkçe kutular:')
    ok(p.st()['tr'], 'Türkçe algılanmadı')
    eq(p.js(f"document.querySelector('{p.root()} .xb-chip[data-id=\"color\"]').textContent"), 'renk', 'palet Türkçe etiket:')
    p.pal('chain'); p.pal('color')
    eq(p.text(), 'sil eğer Adet == 0 -> renk yeşil', 'Türkçe ekleme:')
    eq(p.js("t => XCMD.parse(t).errors.length", p.text()), 0, 'Türkçe metin motorda hatalı:')


# --------------------------------------------------------------- 5) koşul kurucu: tırnak kuralı, in, and/or, def koşulu
def t_cond_builder(p):
    p.type_bar('list if Adet > 10')
    p.click_box('if')
    col, op, val = p.ed('select[data-r="col"]'), p.ed('select[data-r="op"]'), p.ed('input[data-r="val"]')
    col.select_option('Durum'); op.select_option('=='); val.fill('Aktif')
    p.pg.wait_for_timeout(80)
    eq(p.text(), 'list if Durum == "Aktif"', 'metin tırnaklı:')
    col.select_option('Adet'); op.select_option('>'); val.fill('12,5')
    p.pg.wait_for_timeout(80)
    eq(p.text(), 'list if Adet > 12.5', 'sayı tırnaksız + ondalık nokta:')
    col.select_option('Tarih'); op.select_option('=='); val.fill('28.11.2026')
    p.pg.wait_for_timeout(80)
    eq(p.text(), 'list if Tarih == "28.11.2026"', 'tarih tırnaklı:')
    col.select_option('Durum'); op.select_option('in'); val.fill('Aktif, Ödendi')
    p.pg.wait_for_timeout(80)
    eq(p.text(), 'list if Durum in ["Aktif", "Ödendi"]', 'in listesi:')
    p.ed('button:has-text("+ and")').click()
    p.pg.wait_for_timeout(80)
    eq(p.text(), 'list if Durum in ["Aktif", "Ödendi"] and Ürün == "Kalem"', '+ and:')
    p.ed('select[data-r="kind"]').nth(1).select_option('def')
    p.pg.wait_for_timeout(80)
    eq(p.text(), 'list if Durum in ["Aktif", "Ödendi"] and UygunMu()', 'def koşulu:')
    p.ed('select[data-r="join"]').select_option('or')
    p.pg.wait_for_timeout(80)
    eq(p.text(), 'list if Durum in ["Aktif", "Ödendi"] or UygunMu()', 'or:')
    pv = p.wait_pv()
    real = p.real_counts(p.text())
    ok(real['ok'], real.get('error'))
    eq(pv['count'], real['last']['count'], 'kurulan koşulun ön izleme sayısı:')


# --------------------------------------------------------------- 6) ön izleme sayıları = gerçek çalıştırma; kitap değişmez; choose sormadan
def t_preview_counts(p):
    before = p.book()
    cases = [('list if Adet > 10', 'liste'), ('del if Adet == 0', 'silinecek'), ('new Tutar() all', 'yeni sayfa'), ('color green if Durum == "Ödendi"', 'boyanacak'),
             ('move to Arsiv if Durum == "Bitti"', 'taşınacak'), ('Tutar() sum', 'özet'), ('list if Adet > 10 -> color green', 'boyanacak')]
    for line, word in cases:
        pv = p.type_bar(line)
        real = p.real_counts(line)
        ok(real['ok'], line + ': ' + str(real.get('error')))
        ok(pv['ok'], f'{line}: ön izleme hatası {pv}')
        eq(pv['count'], real['last']['count'], line + ':')
        eq(p.st()['counts'], real['counts'], line + ' ok sayıları:')
        ok(word in pv['headline'], f'{line}: özet «{pv["headline"]}» içinde «{word}» yok')
    pv = p.type_bar('new Tutar() all')
    ok('Sonuç (14 satır)' in pv['headline'], 'yeni sayfa özeti: ' + pv['headline'])
    pv = p.type_bar('del if Adet == 0')
    eq(pv['headline'], '1 satır silinecek', 'del özeti:')
    ok(p.pg.locator(f'{p.root()} .xb-pv-t tr.xb-strike').count() == 1, 'silinecek satır üstü çizili değil')
    pv = p.type_bar('Tutar() choose Ürün')
    eq(pv['kind'], 'ask', 'choose:')
    ok('sorulacak' in pv['headline'], 'choose iletisi: ' + pv['headline'])
    ok(p.pg.locator('.xp-cb-back').count() == 0, 'ön izleme arama kutusu açtı')
    pv = p.type_bar('list if Adet > 10 -> Tutar() choose Ürün')
    eq(p.st()['counts'][:2], p.real_counts('list if Adet > 10')['counts'], 'choose öncesi adım sayısı:')
    eq(p.book(), before, 'gerçek kitap değişti:')
    eq(p.js('app.wb.sheets.length'), 3, 'sayfa sayısı değişti:')


# --------------------------------------------------------------- 7) hata gösterimi
def t_errors(p):
    p.type_bar('list if Adet >')
    s = p.st()
    msg = p.js("XCMD.parse('list if Adet >').errors[0].msg")
    ok(msg in p.pg.locator(f'{p.root()} .xb-errline').inner_text(), 'motor iletisi gösterilmedi')
    ok(p.pg.locator(f'{p.root()} .xb-box.xb-err[data-kind="if"]').count() == 1, 'hatalı if kutusu kırmızı değil')
    ok(not s['pv']['ok'], 'ön izleme hatayı göstermedi')
    p.type_bar('list if Adet > 10')
    p.type_bar('list if Durum == "Akt', wait=False)
    p.pg.wait_for_timeout(200)
    ok('xb-stale' in p.pg.locator(f'{p.root()} .xb-strip').get_attribute('class'), 'son geçerli hal soluk gösterilmedi')
    ok(p.pg.locator(f'{p.root()} .xb-strip .xb-box[data-kind="list"]').count() == 1, 'son geçerli kutular yok')
    pv = p.type_bar('new Tutarx()')
    ok(not pv['ok'] and 'Tutarx' in pv['error'], 'çalıştırma hatası: ' + str(pv))
    ok(p.pg.locator(f'{p.root()} .xb-box.xb-rterr[data-kind="fn"]').count() == 1, 'hatalı fonksiyon kutusu kırmızı değil')


# --------------------------------------------------------------- 8) def modu: panelin def editörü + çubukta tek satır def
def t_def_mode(p):
    # çubuktaki yarım metin, odak panele geçince klasikte hücreye yazılmasın: düzenlemeyi iptal et (1. Esc alanı, 2. Esc düzenlemeyi kapatır)
    p.type_bar('', wait=False)
    p.pg.keyboard.press('Escape'); p.pg.keyboard.press('Escape')
    a1 = p.js('app.wb.editText(app.wb.active, 0, 0)')
    p.js("app.panel.show('funcs')")
    p.pg.wait_for_selector('.xp-ta', state='visible')
    p.js("() => { window.__ta = document.querySelector('.xp-ta'); window.__xd = XBLOK.attach(__ta, app.host, { mode: 'def' }); }")
    code0 = 'def Seviye(Adet):\n    if Adet >= 100:\n        return "Toptan"'
    p.js("t => { __ta.focus(); __ta.value = t; __ta.setSelectionRange(t.length, t.length); __ta.dispatchEvent(new Event('input', { bubbles: true })); }", code0)
    p.pg.wait_for_timeout(200)
    ok(p.st('__xd')['open'], 'def modunda alan açılmadı')
    grp = p.js(f"[...document.querySelectorAll('{p.root('__xd')} .xb-gt')].map(x => x.textContent)")
    for g in ['Yapı', 'Karşılaştırma', 'Mantık', 'Hazır işlevler', 'Metin işlevleri', 'Sütunlar']:
        ok(g in grp, f'def paletinde «{g}» yok: {grp}')
    p.pal('d-elif', '__xd')
    v = p.js('__ta.value')
    eq(v, code0 + '\n    elif KOŞUL:\n        return ""', 'elif girintisi:')
    eq(p.js('__ta.value.slice(__ta.selectionStart, __ta.selectionEnd)'), 'KOŞUL', 'yer tutucu seçili değil:')
    p.pg.keyboard.type('Adet >= 10')
    p.pal('d-else', '__xd')
    want = code0 + '\n    elif Adet >= 10:\n        return ""\n    else:\n        return ""'
    eq(p.js('__ta.value'), want, 'else bloğun sonuna:')
    # return: "return ''" satırının sonuna değil, girinti korunur; yerleşik işlev imlece
    p.js("() => { const v = __ta.value; const i = v.indexOf('return \"Toptan\"') + 'return '.length; __ta.focus(); __ta.setSelectionRange(i, i + '\"Toptan\"'.length); }")
    p.pal('t-round()', '__xd')
    ok('return round()' in p.js('__ta.value'), 'yerleşik işlev eklenmedi: ' + p.js('__ta.value'))
    p.js("() => { const v = __ta.value.replace('return round()', 'return \"Toptan\"'); __ta.value = v; __ta.dispatchEvent(new Event('input', { bubbles: true })); }")
    errs = p.js("XCMD.parseDefs(__ta.value).errors.map(e => e.msg)")
    eq(errs, [], 'üretilen def hatalı:')
    pv = p.wait_pv('__xd')
    real = p.js("async code => { const c = XP.cloneBook(app.wb); const r = await XCMD.run(c, 'Seviye() all', { si: app.wb.active, code }); return r.ok ? r.steps[0].count : r.error; }", p.js('__ta.value'))
    ok(pv['ok'] and 'Seviye()' in pv['headline'], 'def ön izleme: ' + str(pv))
    eq(pv['count'], real, 'def ön izleme sayısı:')
    ok(any('Excel formülü' in n for n in pv['notes']), 'Excel formülü notu yok: ' + str(pv['notes']))
    p.pg.screenshot(path=os.path.join(OUT, f'blok_def_{p.view}.png'))
    p.js('__xd.detach()')
    p.js("app.panel.close()")
    eq(p.js('app.wb.editText(app.wb.active, 0, 0)'), a1, 'def editörüne geçerken A1 değişti:')
    # çubukta tek satır def
    pv = p.type_bar('def Kar(Tutar): return Tutar * 0.1')
    eq(p.st()['mode'], 'def', 'tek satır def modu:')
    ok(pv['ok'] and 'Kar()' in pv['headline'] and '14 satıra' in pv['headline'], 'tek satır def ön izleme: ' + str(pv))
    ok(any('=F2*0.1' in n for n in pv['notes']), 'formül notu: ' + str(pv['notes']))


# --------------------------------------------------------------- 9) klasik formül `=… to …`
def t_formula_to(p):
    line = '=D2*E2 to Net rows 5:15'
    pv = p.type_bar(line)
    eq(p.st()['mode'], 'formula', 'mod:')
    eq(p.kinds(), [['formula', 'fto', 'frows']], 'formül kutuları:')
    plan = p.js("t => { const p = XCMD.formulaTo(t, app.wb, app.wb.active); return { n: p.cells.length, l: p.letter }; }", line)
    eq(pv['count'], plan['n'], 'formül ön izleme sayısı:')
    ok(str(plan['n']) + ' hücreye formül' in pv['headline'] and plan['l'] in pv['headline'], 'formül özeti: ' + pv['headline'])
    eq(p.st()['counts'], [14, plan['n']], 'formül okları:')
    p.type_bar('=D2*E2', wait=False)
    p.pg.wait_for_timeout(120)
    ok(p.st()['open'], 'alan kapandı')
    p.pal('frows')
    t = p.text()
    ok(t.startswith('=D2*E2 to ') and ' rows 2:15' in t, 'to + rows eklenmedi: ' + t)
    pv = p.wait_pv()
    plan = p.js("t => XCMD.formulaTo(t, app.wb, app.wb.active).cells.length", t)
    eq(pv['count'], plan, 'eklenen to/rows sayısı:')


# --------------------------------------------------------------- 10) Esc / sabitle / aç-kapa
def t_open_close(p):
    p.type_bar('list if Adet > 10')
    p.pg.click(p.sel)
    p.pg.keyboard.press('Escape')
    p.pg.wait_for_timeout(80)
    eq(p.st()['open'], False, 'Esc kapatmadı:')
    p.pg.keyboard.type(' ')
    p.pg.wait_for_timeout(80)
    eq(p.st()['open'], False, 'Esc sonrası yazınca hemen yeniden açıldı:')
    p.pg.click('.xb-tog')
    p.pg.wait_for_timeout(80)
    eq(p.st()['open'], True, 'düğme açmadı:')
    p.pg.click(f'{p.root()} .xb-pin')
    eq(p.js("localStorage.getItem('excello.xb.pin')"), 'true', 'sabitleme kaydedilmedi:')
    p.pg.click(f'{p.root()} .xb-pin')
    eq(p.js("localStorage.getItem('excello.xb.pin')"), 'false', 'sabitleme kaldırılmadı:')
    p.pg.click(f'{p.root()} .xb-auto')
    eq(p.js("localStorage.getItem('excello.xb.auto')"), 'false', 'otomatik açma kapatılmadı:')
    p.pg.click(f'{p.root()} .xb-auto')


# --------------------------------------------------------------- 11) başlıksız tablo: harfler
def t_headerless(p):
    p.js("""() => { const wb = app.wb; const sh = new XM.Sheet('Ham'); wb.sheets.push(sh); const si = wb.sheets.length - 1;
             [[1, 5], [2, 7], [3, 9]].forEach((r, i) => r.forEach((v, c) => wb.patchCell(si, i, c, { v, f: null })));
             wb.recalc(); app.host.activate('Ham'); app.host.refresh(); }""")
    p.pg.wait_for_timeout(200)
    p.type_bar('list', wait=False)
    p.pg.wait_for_timeout(150)
    p.js('__xb.open()')
    p.pal('if')
    eq(p.text(), 'list if A == 1', 'başlıksız koşul:')
    opts = p.js(f"[...document.querySelectorAll('{p.root()} .xb-ed select[data-r=\"col\"] option')].map(o => o.textContent)")
    eq(opts, ['A', 'B'], 'harf sütunları:')
    pv = p.wait_pv()
    eq(pv['count'], 1, 'başlıksız ön izleme:')


# --------------------------------------------------------------- 12) koyu tema + dar ekran + uzun zincir: taşma yok
def t_dark_narrow(browser, base, view):
    p = Page(browser, base, view, w=820, h=900)
    try:
        p.js("document.documentElement.classList.add('dark')")
        long = 'list if Adet > 1 -> color green -> list -> color red if Adet > 5 -> list rows 2:10 -> color blue -> list -> color none'
        p.type_bar(long)
        p.click_box('if')
        m = p.js(f"""() => {{ const r = document.querySelector('{p.root()}'), b = r.getBoundingClientRect(), s = r.querySelector('.xb-strip');
                    const pal = r.querySelector('.xb-pals').getBoundingClientRect(), blk = r.querySelector('.xb-blk').getBoundingClientRect();
                    const over = [...r.querySelectorAll('.xb-body *')].filter(e => {{ const q = e.getBoundingClientRect(); return q.width && (q.right > b.right + 1 || q.left < b.left - 1) && !e.closest('.xb-strip') && !e.closest('.xb-pv-sc'); }}).map(e => e.className);
                    return {{ docW: document.documentElement.scrollWidth, vw: innerWidth, left: b.left, right: b.right, rootSW: r.scrollWidth, rootCW: r.clientWidth,
                             stripSW: s.scrollWidth, stripCW: s.clientWidth, stacked: pal.top >= blk.bottom - 1, over: over.slice(0, 5), bg: getComputedStyle(r).backgroundColor }}; }}""")
        ok(m['docW'] <= m['vw'], f'sayfa yatay taşıyor: {m}')
        ok(m['left'] >= 0 and m['right'] <= m['vw'] + 0.5, f'alan ekran dışına taşıyor: {m}')
        ok(m['rootSW'] <= m['rootCW'] + 1, f'alan içi yatay taşma: {m}')
        ok(m['stripSW'] <= m['stripCW'] + 1, f'uzun zincir şeridi yatay taşıyor (satır sarmalı): {m}')
        ok(m['stacked'], 'dar ekranda bölümler alt alta değil')
        ok(not m['over'], f'taşan öğeler: {m["over"]}')
        ok(m['bg'] not in ('rgb(255, 255, 255)', 'rgba(0, 0, 0, 0)'), 'koyu temada arka plan açık: ' + m['bg'])
        eq(len(p.kinds()), 8, 'uzun zincir adım sayısı:')
        p.pg.screenshot(path=os.path.join(OUT, f'blok_dar_koyu_{view}.png'))
        p.pg.locator(p.root()).screenshot(path=os.path.join(OUT, f'blok_dar_koyu_alan_{view}.png'))
        ok(not p.errs, 'konsol hatası: ' + '; '.join(p.errs[:3]))
    finally:
        p.close()


# --------------------------------------------------------------- 9) boru hattı: yeni kutular (kaynak, choose 1,3, to sütun/hücre, append to, name, unique, sort, top, link, ifade, Düzelt, satır içi seçim listesi)
PIPE = [
    ('list A choose 1,3 append to E name GEREKLİ', [['list', 'choose', 'to', 'name']]),
    ('list A choose if value > 50 append to E name Gerekli color green', [['list', 'choose', 'if', 'to', 'name', 'color']]),
    ('name Gerekli append to E color green list A choose if value > 50', [['name', 'to', 'color', 'list', 'choose', 'if']]),
    ('copy A to G name Dikkatli OL color yellow', [['copy', 'to', 'name', 'color']]),
    ('A choose 1,3 to E', [['list', 'choose', 'to']]), ('Tarih > 30.11.2026', [['if']]), ('list Tarih > 30.11.2026', [['list', 'if']]),
    ('list Ürün sort Tutar desc to K link', [['list', 'sort', 'to', 'link']]), ('list Ürün top 3 Tutar to K5', [['list', 'top', 'to']]),
    ('list Müşteri unique to Sayfa2!E', [['list', 'unique', 'to']]), ('list Fiyat * 1.2 to K name Zamlı', [['list', 'to', 'name']]),
    ('Tutar() to K name Toplam', [['fn', 'to', 'name']]), ('new list Ürün and choose', [['new', 'list', 'choose']]),
    ('list Ürün bottom 2 Fiyat to Sayfa2!E5 name En ucuz', [['list', 'bottom', 'to', 'name']]), ('listele Ürün seç 1, 3 ekle to K ad Gerekli', [['list', 'choose', 'to', 'name']]),
]


def t_pipe_blocks(p):
    res = p.js(SIG_JS, [e[0] for e in PIPE])
    bad = []
    for (t, kinds), r in zip(PIPE, res):
        if r['errs']:
            bad.append(f'{t}: motor hatası {r["errs"]}')
        if r['kinds'] != kinds:
            bad.append(f'{t}: kutular {r["kinds"]} (beklenen {kinds})')
        if not r['same']:
            bad.append(f'{t}: yeniden üretilen «{r["rebuilt"]}» eşdeğer değil')
    ok(not bad, ' | '.join(bad))
    p.js("() => { app.host.activate(app.wb.sheets[0].name); app.host.refresh(); }"); p.pg.wait_for_timeout(200)
    # kutu etiketleri: örtük kaynak «Kaynak», append to «Sona ekle», yalın choose «Seç (liste)»
    p.type_bar('A choose 1,3 append to K name GEREKLİ')
    labels = p.js(f"[...document.querySelectorAll('{p.root()} .xb-strip .xb-box .xb-k')].map(x => x.textContent)")
    eq(labels, ['Kaynak', 'Seç (sıra)', 'Sona ekle', 'Başlık'], 'kutu etiketleri:')
    pv = p.wait_pv()
    ok(pv['ok'] and 'hücre yazılacak' in pv['headline'], 'yazma özeti: ' + str(pv))
    ok(p.pg.locator(f'{p.root()} .xb-pv-t tbody tr').count() >= 2, 'yazılacak hücre ızgarası yok')
    # hedef düzenleyici: Hücreden aşağı → metin değişir
    p.click_box('to')
    p.ed('button.xb-chip:has-text("Hücreden aşağı")').click(); p.pg.wait_for_timeout(100)
    eq(p.text(), 'A choose 1,3 append to K2 name GEREKLİ', 'hedef: hücre:')
    p.ed('button.xb-chip:has-text("append")').click(); p.pg.wait_for_timeout(100)
    eq(p.text(), 'A choose 1,3 to K2 name GEREKLİ', 'append kapat:')
    # palet: Gönder grubu
    p.type_bar('list Ürün')
    p.pal('g-sort'); ok(' sort ' in p.text() or ' sırala ' in p.text(), 'sort eklenmedi: ' + p.text())
    p.pal('g-append'); ok(' append to ' in p.text(), 'append to eklenmedi: ' + p.text())
    p.pal('g-name'); ok(' name ' in p.text(), 'name eklenmedi: ' + p.text())
    ok('raw' not in sum(p.kinds(), []), 'anlaşılmayan kutu: ' + str(p.kinds()))
    pv = p.wait_pv(); ok(pv['ok'], 'palet zinciri ön izleme: ' + str(pv))
    # yazım hatası: Düzelt düğmesi
    p.type_bar('list Ürün choose 1 to K clor green')
    p.pg.locator(f'{p.root()} .xb-errline .xb-fix').click(); p.pg.wait_for_timeout(150)
    eq(p.text(), 'list Ürün choose 1 to K color green', 'Düzelt:')
    # yalın choose: ön izlemede işaretli liste; tıklamak metni yazar, odak çubukta
    before = p.book()
    pv = p.type_bar('list Ürün if Adet > 10 choose to K')
    eq(pv['kind'], 'pick', 'yalın choose ön izleme türü:')
    rows = p.pg.locator(f'{p.root()} .xb-pk-t tbody tr')
    eq(rows.count(), p.js("XCMD.table(app.wb, app.wb.active).rows.filter(r => app.wb.value(app.wb.active, r, 3) > 10).length"), 'liste = süzgeç sonrası:')
    rows.nth(0).click(); p.pg.wait_for_timeout(150)
    eq(p.text(), 'list Ürün if Adet > 10 choose 1 to K', 'ilk işaret:')
    p.wait_pv()
    p.pg.locator(f'{p.root()} .xb-pk-t tbody tr').nth(2).click(modifiers=['Shift']); p.pg.wait_for_timeout(150)
    eq(p.text(), 'list Ürün if Adet > 10 choose 1:3 to K', 'Shift aralığı:')
    ok(p.js(f"document.activeElement === document.querySelector('{p.sel}')"), 'odak çubukta kalmadı')
    try:
        p.pg.wait_for_function("() => { const s = __xb.state(); return s.pv && !s.pvPending && s.pv.pick && s.pv.pick.nums.length === 3; }", timeout=6000)
    except Exception:
        pass
    pv = p.st()['pv']
    ok(pv['ok'] and pv['pick'] and pv['pick']['nums'] == [1, 2, 3], 'sayılı choose listesi işaretli değil: ' + str(pv))
    eq(p.book(), before, 'ön izleme kitabı değiştirdi:')


# --------------------------------------------------------------- 13) grafik · görsel · from · lookup (29.11)
OBJ = [
    ('graph x Ürün, y Tutar to K1', [['graph']]), ('graph K1 x A y D', [['graph']]), ('graph to K1 y D x A', [['graph']]),
    ('add pie graph to K1 x Ürün y Tutar name Pay size 6x14', [['graph']]), ('graph K1 x Adet y Tutar x1 Fiyat y1 Adet scatter', [['graph']]),
    ('graph K1 x A2:A15 y D2:D15', [['graph']]), ('graph K1 x 1 y 3 y1 5', [['graph']]), ('add graph', [['graph']]),
    ('x Ürün, y Tutar graph to K1', [['gaxis', 'graph']]), ('name Satış graph x Ürün y Tutar', [['name', 'graph']]),
    ('graph x Ürün y Fiyat from Sayfa2 to K1', [['graph', 'from', 'gaxis']]), ('graph K1 from Sayfa2 x Ürün y Fiyat pie', [['graph', 'from', 'gaxis']]),
    ('graph K1 x Sayfa2!Ürün y Sayfa2!Fiyat', [['graph']]),
    ('list Ürün, Tutar if Tutar > 2000 add graph to K1', [['list', 'if', 'graph']]), ('list A, D to K name X, Y add graph to N1', [['list', 'to', 'name', 'graph']]),
    ('add pic to K2', [['pic']]), ('add pic to K2 size 300x200 name Logo', [['pic']]), ('add pic from clipboard to K2 fit', [['pic']]),
    ('list Fiyat, Kategori from Sayfa2 if Ürün == "Kalem" to K5', [['list', 'from', 'if', 'to']]), ('list from Sayfa2', [['list', 'from']]),
    ('list Sayfa2!Fiyat, Sayfa2!Kategori if Ürün == "Kalem" to K5', [['list', 'if', 'to']]),
    ('lookup K1 in Sayfa2 get Fiyat, Kategori to L1', [['lookup']]), ('lookup K1 in Sayfa2 by Ürün get all name A, B with list', [['lookup']]),
    ('bul K1 in Sayfa2 getir Fiyat', [['lookup']]),
    ('list Ürün if Adet > 50 append to K name Gerekli color green add graph to N1 x A y D add pic to R1', [['list', 'if', 'to', 'name', 'color', 'graph', 'pic']]),
]


def home(p):
    p.js("() => { app.host.activate(app.wb.sheets[0].name); app.host.refresh(); }"); p.pg.wait_for_timeout(150)


def set_ed(p, sel, value=None, index=None, fill=None):
    """düzenleyicideki alanı değiştir, metnin yazılmasını bekle"""
    loc = p.ed(sel)
    if fill is not None:
        loc.fill(fill)
    elif index is not None:
        loc.select_option(index=index)
    elif value is not None:
        loc.select_option(value)
    else:
        loc.click()
    p.pg.wait_for_timeout(90)
    return p.text()


def engine_ok(p, line=None):
    """çubuktaki metin motorda hatasız ayrışıyor ve kitabın kopyasında çalışıyor mu"""
    r = p.js("""async t => { const P = XCMD.parse(t); if (P.errors.length) return { ok: false, error: P.errors.map(e => e.msg).join(' | ') };
        const c = XP.cloneBook(app.wb); const r = await XCMD.run(c, t, { si: app.wb.active, confirm: async () => true });
        return { ok: r.ok, error: r.error || null, charts: c.sheets.map(s => (s.charts || []).filter(g => g.series).map(g => ({ type: g.type, title: g.title || '', w: g.w, h: g.h, series: g.series }))), msg: (r.messages || []).join(' ') }; }""", line or p.text())
    ok(r['ok'], f'motor «{line or p.text()}»: {r.get("error")}')
    return r


def t_obj_blocks(p):
    home(p)
    res = p.js(SIG_JS, [e[0] for e in OBJ])
    bad = []
    for (t, kinds), r in zip(OBJ, res):
        if r['errs']:
            bad.append(f'{t}: motor hatası {r["errs"]}')
        if r['kinds'] != kinds:
            bad.append(f'{t}: kutular {r["kinds"]} (beklenen {kinds})')
        if r['rebuilt'] != t:
            bad.append(f'{t}: yeniden üretilen «{r["rebuilt"]}» aynı değil')
        if not r['same']:
            bad.append(f'{t}: yeniden üretilen metin eşdeğer değil')
    ok(not bad, ' | '.join(bad))
    # iki farklı sayfa: açık hata, ilgili kutu kırmızı, alan yine kutuları gösterir
    pv = p.type_bar('list Sayfa2!Fiyat, Arsiv!Kategori to K5')
    ok(not pv['ok'] and 'tek kaynak sayfa' in pv['error'] and 'Sayfa2' in pv['error'] and 'Arsiv' in pv['error'], 'karışık sayfa hatası: ' + str(pv))
    ok('tek kaynak sayfa' in p.pg.locator(f'{p.root()} .xb-errline').inner_text(), 'hata satırında yok')
    # kutu etiketleri
    p.type_bar('x Ürün, y Fiyat from Sayfa2 graph to K1')
    labels = p.js(f"[...document.querySelectorAll('{p.root()} .xb-strip .xb-box .xb-k')].map(x => x.textContent)")
    eq(labels, ['Grafik parçası', 'Kaynak sayfa', 'Grafik'], 'kutu etiketleri:')
    p.type_bar('lookup K1 in Sayfa2 get Fiyat -> add pic to K9')
    labels = p.js(f"[...document.querySelectorAll('{p.root()} .xb-strip .xb-box .xb-k')].map(x => x.textContent)")
    eq(labels, ['Bul ve getir', 'Görsel'], 'kutu etiketleri (lookup, pic):')
    # açıklamalar tek kaynaktan: palet ipucu ve kutu ipucu = XCMD.CARDS'taki metin; blok.js'te ikinci liste yok
    p.type_bar('graph x Ürün, y Tutar to K1 from Sayfa2')
    chk = p.js(f"""() => {{ const C = new Map(XCMD.CARDS.map(c => [c.id, c])); const bad = [];
        for (const c of document.querySelectorAll('{p.root()} .xb-pal .xb-chip[data-id]')) {{ const k = XBLOK.CARD_OF[c.dataset.id], card = C.get(k); if (!card) bad.push(c.dataset.id + ': sözlük girdisi yok (' + k + ')'); else if (!c.title.includes(card.desc)) bad.push(c.dataset.id + ': ipucu sözlükten değil'); }}
        for (const b of document.querySelectorAll('{p.root()} .xb-strip .xb-box[data-kind]')) {{ const card = C.get(XBLOK.CARD_OF[b.dataset.kind]); if (!card || !b.title.includes(card.desc)) bad.push('kutu ' + b.dataset.kind + ': ipucu sözlükten değil'); }}
        return {{ bad, n: document.querySelectorAll('{p.root()} .xb-pal .xb-chip[data-id]').length }}; }}""")
    ok(chk['n'] >= 40 and not chk['bad'], 'palet / kutu ipuçları: ' + str(chk))
    src = p.js("fetch('js/blok.js').then(r => r.text())")
    ok('const DESC' not in src and 'cardInfo' in src, 'blok.js içinde ayrı açıklama listesi (DESC) kalmış')
    p.pg.locator(f'{p.root()} .xb-pal .xb-chip[data-id="x-lookup"]').hover(); p.pg.wait_for_timeout(80)
    ok(p.js("XCMD.CARDS.find(c => c.id === 'w-lookup').desc") in p.pg.locator(f'{p.root()} .xb-desc').inner_text(), 'palet açıklama kutusu sözlük metnini göstermiyor')
    # `Sayfa2!Sütun` → liste düzenlenince kaynak sayfa `from Sayfa2` olarak korunur; seçici o sayfanın sütunlarını gösterir
    p.type_bar('list Sayfa2!Fiyat, Sayfa2!Kategori if Ürün == "Kalem" to K5')
    p.click_box('list')
    eq(p.ed('.xb-chip').all_inner_texts(), ['tüm sütunlar', 'Ürün', 'Fiyat', 'Kategori'], 'kaynak sayfanın sütunları:')
    p.ed('.xb-chip:has-text("Ürün")').click(); p.pg.wait_for_timeout(120)
    eq(p.text(), 'list Fiyat, Kategori, Ürün if Ürün == "Kalem" to K5 from Sayfa2', 'önek → from:')
    pv = p.wait_pv(); ok(pv['ok'] and '3 hücre yazılacak' in pv['headline'], 'önekli liste ön izleme: ' + str(pv))


def t_graph_editor(p):
    home(p)
    before = p.book()
    pv = p.type_bar('graph x Ürün, y Tutar to K1')
    ok(pv['ok'] and pv['kind'] == 'graph' and 'grafik eklenecek' in pv['headline'] and 'K1' in pv['headline'], 'grafik özeti: ' + str(pv))
    eq([(c['type'], c['series'], c['points'], c['anchor']) for c in pv['charts']], [('column', 1, 14, 'K1')], 'grafik taslağı verisi:')
    # taslak gerçekten çizilmiş mi (uygulamanın XC.draw çizicisi): tuvalde arka plandan farklı yeterince piksel
    ink = p.js(f"""() => {{ const cv = document.querySelector('{p.root()} .xb-pv canvas.xb-pv-chart'); if (!cv) return -1; const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2]) n++; return n; }}""")
    ok(ink > 800, f'grafik taslağı boş (farklı piksel: {ink})')
    eq(p.st()['counts'], [14, '—'], 'ok sayıları (grafik adımı):')
    p.click_box('graph')
    # metin → düzenleyici
    eq([p.ed('input[data-g="pos"]').input_value(), p.ed('select[data-g="type"]').input_value(), p.ed('select[data-g="x"]').input_value(), p.ed('select[data-g="y0"]').input_value(), p.ed('.xb-ser').count()],
       ['K1', '', 'Ürün', 'Tutar', 1], 'düzenleyici alanları:')
    # düzenleyici → metin (her adımda motor hatasız)
    eq(set_ed(p, 'select[data-g="type"]', 'pie'), 'graph x Ürün y Tutar pie to K1', 'tür:')
    eq(set_ed(p, 'input[data-g="title"]', fill='Satış Payı'), 'graph x Ürün y Tutar pie name Satış Payı to K1', 'başlık:')
    eq(set_ed(p, 'input[data-g="title"]', fill='Pasta to K9'), 'graph x Ürün y Tutar pie name "Pasta to K9" to K1', 'başlıkta komut sözcüğü → tırnak:')
    r = engine_ok(p); eq([(c['type'], c['title']) for c in r['charts'][0]], [('pie', 'Pasta to K9')], 'tırnaklı başlık motorda:')
    set_ed(p, 'input[data-g="title"]', fill='Satış')
    eq(set_ed(p, 'select[data-g="size-mode"]', 'cell'), 'graph x Ürün y Tutar pie name Satış size 6x14 to K1', 'boyut (hücre):')
    eq(set_ed(p, 'input[data-g="size-w"]', fill='8'), 'graph x Ürün y Tutar pie name Satış size 8x14 to K1', 'boyut genişliği:')
    eq(set_ed(p, 'select[data-g="size-mode"]', 'px'), 'graph x Ürün y Tutar pie name Satış size 480x300 to K1', 'boyut (piksel):')
    eq(set_ed(p, 'select[data-g="size-mode"]', 'def'), 'graph x Ürün y Tutar pie name Satış to K1', 'boyut (varsayılan):')
    eq(set_ed(p, 'input[data-g="pos"]', fill='sayfa2!m3'), 'graph x Ürün y Tutar pie name Satış to Sayfa2!M3', 'konum (Sayfa!hücre, kitaptaki yazımla):')
    engine_ok(p)
    t0 = p.text(); set_ed(p, 'input[data-g="pos"]', fill='zzz')
    eq(p.text(), t0, 'geçersiz konum metni bozmamalı:'); ok('xb-bad' in p.ed('input[data-g="pos"]').get_attribute('class'), 'geçersiz konum işaretlenmedi')
    eq(set_ed(p, 'input[data-g="pos"]', fill='K1'), 'graph x Ürün y Tutar pie name Satış to K1', 'konum:')
    # seri ekle · kendi x'i · renk · sırala · sil
    eq(set_ed(p, 'button[data-g="add"]'), 'graph x Ürün y Tutar y1 Adet pie name Satış to K1', 'seri ekle:')
    eq(set_ed(p, 'select[data-g="y1"]', 'Fiyat'), 'graph x Ürün y Tutar y1 Fiyat pie name Satış to K1', 'serinin y kaynağı:')
    eq(set_ed(p, 'select[data-g="color1"]', index=2), 'graph x Ürün y Tutar y1 Fiyat color green pie name Satış to K1', 'seri rengi:')
    eq(set_ed(p, 'select[data-g="sx1-mode"]', 'col'), 'graph x Ürün y Tutar x1 Adet y1 Fiyat color green pie name Satış to K1', 'kendi x\'i:')
    eq(set_ed(p, 'select[data-g="sx1"]', 'Tutar'), 'graph x Ürün y Tutar x1 Tutar y1 Fiyat color green pie name Satış to K1', 'kendi x sütunu:')
    eq(set_ed(p, 'select[data-g="x"]', 'Adet'), 'graph x Adet y Tutar x1 Tutar y1 Fiyat color green pie name Satış to K1', 'ortak x:')
    eq(set_ed(p, 'select[data-g="type"]', 'scatter'), 'graph x Adet y Tutar x1 Tutar y1 Fiyat color green scatter name Satış to K1', 'dağılım:')
    r = engine_ok(p); ok('kendi x-y' in r['msg'], 'dağılım iletisi: ' + r['msg'])
    pv = p.wait_pv(); eq([(c['type'], c['series'], c['xy']) for c in pv['charts']], [('scatter', 2, True)], 'dağılım taslağı (gerçek x-y):')
    eq(p.pg.locator(f'{p.root()} .xb-pv canvas.xb-pv-chart').get_attribute('data-xy'), '1', 'taslak tuvali:')
    p.pg.locator(f'{p.root()} .xb-pv canvas.xb-pv-chart').scroll_into_view_if_needed()
    p.pg.screenshot(path=os.path.join(OUT, f'blok29_{p.view}_grafik_taslak.png'))
    p.pg.locator(f'{p.root()} .xb-ed').scroll_into_view_if_needed()
    p.pg.screenshot(path=os.path.join(OUT, f'blok29_{p.view}_grafik_duzenleyici.png'))
    eq(set_ed(p, 'button[data-g="up1"]'), 'graph x Tutar y Fiyat color green x1 Adet y1 Tutar scatter name Satış to K1', 'seri sırası (▲):')
    engine_ok(p)
    eq(set_ed(p, 'button[data-g="del0"]'), 'graph x Adet y Tutar scatter name Satış to K1', 'seri sil:')
    # x kaynağı: aralık · satır no · yok
    eq(set_ed(p, 'select[data-g="x-mode"]', 'range'), 'graph x A2:A15 y Tutar scatter name Satış to K1', 'x aralık:')
    eq(set_ed(p, 'input[data-g="x"]', fill='Sayfa2!A2:A10'), 'graph x Sayfa2!A2:A10 y Tutar scatter name Satış to K1', 'x başka sayfadan aralık:')
    t0 = p.text(); set_ed(p, 'input[data-g="x"]', fill='A2:C9'); eq(p.text(), t0, 'dikdörtgen aralık kabul edilmemeli:')
    eq(set_ed(p, 'select[data-g="x-mode"]', 'row'), 'graph x 1 y Tutar scatter name Satış to K1', 'x satır no:')
    eq(set_ed(p, 'select[data-g="x-mode"]', 'none'), 'graph y Tutar scatter name Satış to K1', 'x yok:')
    engine_ok(p)
    eq(set_ed(p, 'button[data-g="auto"]'), 'graph scatter name Satış to K1', 'eksenler kendiliğinden:')
    eq(set_ed(p, 'select[data-g="type"]', ''), 'add graph name Satış to K1', 'tür kendiliğinden (ardından başlık: add ile):')
    engine_ok(p)
    # metin → düzenleyici: zengin bir satır
    p.type_bar('add bar graph to Sayfa2!F2 x Ürün y Adet color red y1 Tutar x2 Adet y2 Fiyat color #112233 name Üç Seri size 500x320')
    p.click_box('graph')
    eq([p.ed('input[data-g="pos"]').input_value(), p.ed('select[data-g="type"]').input_value(), p.ed('input[data-g="title"]').input_value(), p.ed('select[data-g="size-mode"]').input_value(),
        p.ed('input[data-g="size-w"]').input_value(), p.ed('.xb-ser').count(), p.ed('select[data-g="y2"]').input_value(), p.ed('select[data-g="sx2"]').input_value(), p.ed('select[data-g="sx1-mode"]').input_value(),
        p.ed('select[data-g="color0"]').input_value(), p.ed('select[data-g="color2"]').input_value()],
       ['Sayfa2!F2', 'bar', 'Üç Seri', 'px', '500', 3, 'Fiyat', 'Adet', 'none', '#dc2626', '#112233'], 'metin → düzenleyici:')
    eq(set_ed(p, 'input[data-g="title"]', fill='Üç'), 'add graph x Ürün y Adet color red y1 Tutar x2 Adet y2 Fiyat color #112233 bar name Üç size 500x320 to Sayfa2!F2', 'yeniden yazım (eşdeğer):')
    engine_ok(p)
    # dağınık yazılmış grafik: öndeki eksenler + from + sonraki tür tek kutuda toplanır; seçiciler kaynak sayfanın sütunlarını gösterir
    p.type_bar('x Ürün, y Fiyat from Sayfa2 graph to K1 pie')
    eq(p.kinds(), [['gaxis', 'from', 'graph']], 'dağınık grafik kutuları:')
    p.click_box('graph')
    eq(p.ed('select[data-g="y0"] option').all_inner_texts(), ['Ürün (A)', 'Fiyat (B)', 'Kategori (C)'], 'from sayfasının sütunları:')
    eq([p.ed('select[data-g="x"]').input_value(), p.ed('select[data-g="y0"]').input_value(), p.ed('select[data-g="type"]').input_value(), p.text()], ['Ürün', 'Fiyat', 'pie', 'x Ürün, y Fiyat from Sayfa2 graph to K1 pie'], 'yalnız bakınca metin değişmez:')
    eq(set_ed(p, 'input[data-g="title"]', fill='Fiyatlar'), 'from Sayfa2 graph x Ürün y Fiyat pie name Fiyatlar to K1', 'toplanmış grafik:')
    eq(p.kinds(), [['from', 'graph']], 'toplandıktan sonra kutular:')
    eq(set_ed(p, 'select[data-g="type"]', 'doughnut'), 'from Sayfa2 graph x Ürün y Fiyat doughnut name Fiyatlar to K1', 'toplandıktan sonra düzenleme sürer:')
    r = engine_ok(p); eq([len(r['charts'][0]), len(r['charts'][1]), r['charts'][0][0]['series'][0]['y'].get('sheet')], [1, 0, 'Sayfa2'], 'graph + from: grafik etkin sayfada, veri Sayfa2\'den:')
    # önekli eksenler (Sayfa2!Sütun) düzenlenince önek korunur
    p.type_bar('graph K1 x Sayfa2!Ürün y Sayfa2!Fiyat'); p.click_box('graph')
    eq(set_ed(p, 'select[data-g="type"]', 'line'), 'graph x Sayfa2!Ürün y Sayfa2!Fiyat line to K1', 'önekli eksen korunur:')
    engine_ok(p)
    # süzülmüş veriden grafik: aynı adımda liste + grafik → ok sayısı listeden, taslak süzülen satırlardan
    pv = p.type_bar('list Ürün, Tutar if Tutar > 2000 add graph to K1')
    n = p.js("XCMD.table(app.wb, 0).rows.filter(r => app.wb.value(0, r, 5) > 2000).length")
    eq([p.st()['counts'], pv['charts'][0]['points']], [[14, n], n], 'liste + grafik sayıları:')
    eq(p.book(), before, 'ön izleme / düzenleyici kitabı değiştirdi:')


def t_obj_editors(p):
    home(p)
    before = p.book()
    # ---- görsel
    pv = p.type_bar('add pic to K2')
    ok(pv['ok'] and pv['kind'] == 'pic' and 'çalıştırınca seçilecek' in pv['headline'], 'görsel özeti: ' + str(pv))
    p.click_box('pic')
    eq(set_ed(p, '[data-g="src-clipboard"]'), 'add pic from clipboard to K2', 'kaynak pano:')
    eq(set_ed(p, '[data-g="src-url"]'), 'add pic to K2', 'kaynak adres (adres yazılana dek dosya):')
    eq(set_ed(p, 'input[data-g="url"]', fill='https://ornek.test/logo.png'), 'add pic "https://ornek.test/logo.png" to K2', 'adres:')
    engine_ok(p)
    eq(set_ed(p, '[data-g="src-file"]'), 'add pic to K2', 'kaynak dosya:')
    eq(set_ed(p, 'select[data-g="size-mode"]', 'px'), 'add pic to K2 size 300x200', 'boyut piksel:')
    eq(set_ed(p, 'select[data-g="size-mode"]', 'cell'), 'add pic to K2 size 4x6', 'boyut hücre:')
    eq(set_ed(p, 'input[data-g="size-h"]', fill='3'), 'add pic to K2 size 4x3', 'boyut yüksekliği:')
    eq(set_ed(p, 'select[data-g="size-mode"]', 'fit'), 'add pic to K2 fit', 'sığdır:')
    eq(set_ed(p, 'input[data-g="title"]', fill='Logo'), 'add pic to K2 fit name Logo', 'açıklama:')
    eq(set_ed(p, 'input[data-g="pos"]', fill='Sayfa2!e4'), 'add pic to Sayfa2!E4 fit name Logo', 'konum:')
    engine_ok(p)
    p.type_bar('pic K3 "x.png" size 120x80 name Ürün görseli'); p.click_box('pic')
    eq([p.ed('input[data-g="pos"]').input_value(), p.ed('input[data-g="url"]').input_value(), p.ed('select[data-g="size-mode"]').input_value(), p.ed('input[data-g="size-w"]').input_value(), p.ed('input[data-g="title"]').input_value()],
       ['K3', 'x.png', 'px', '120', 'Ürün görseli'], 'görsel: metin → düzenleyici:')
    p.pg.screenshot(path=os.path.join(OUT, f'blok29_{p.view}_gorsel_duzenleyici.png'))
    # ---- from: yalnız var olan sayfalar
    p.type_bar('list Fiyat, Kategori from Sayfa2 if Ürün == "Kalem" to K5'); p.click_box('from')
    eq(p.ed('.xb-chip').all_inner_texts(), p.js('app.wb.sheets.map(s => s.name).filter(n => n !== app.wb.sheets[app.wb.active].name)'), 'from sayfa seçici (var olan öteki sayfalar):')
    ok('on' in p.ed('.xb-chip:has-text("Sayfa2")').get_attribute('class'), 'seçili sayfa işaretli değil')
    eq(p.ed('input').count(), 0, 'from: yeni sayfa adı kutusu olmamalı:')
    p.click_box('if'); ok('Kategori (C)' in p.ed('select[data-r="col"] option').all_inner_texts(), 'koşul kurucu kaynak sayfanın sütunlarını göstermiyor')
    p.click_box('from'); eq(set_ed(p, '.xb-chip:has-text("Arsiv")'), 'list Fiyat, Kategori from Arsiv if Ürün == "Kalem" to K5', 'from değiştir:')
    p.type_bar('list Ad from Yok to K5'); p.click_box('from'); eq(p.ed('.xb-chip.xb-bad').all_inner_texts(), ['Yok ?'], 'olmayan sayfa işareti:')
    # ---- lookup
    pv = p.type_bar('lookup P1 in Sayfa2 get Fiyat, Kategori to Q1')
    ok(pv['ok'] and pv['kind'] == 'lookup' and 'P1 arama kutusu' in pv['headline'] and 'Q1:R1' in pv['headline'] and pv['grid'], 'lookup özeti: ' + str(pv))
    p.click_box('lookup')
    eq([p.ed('input[data-g="cell"]').input_value(), p.ed('input[data-g="pos"]').input_value(), p.ed('select[data-g="by"]').input_value(), p.ed('[data-g="get"] .xb-chip.on').all_inner_texts(), p.ed('[data-g="sheets"] .xb-chip.on').all_inner_texts()],
       ['P1', 'Q1', '', ['Fiyat', 'Kategori'], ['Sayfa2']], 'lookup: metin → düzenleyici:')
    eq(set_ed(p, '[data-g="list"]'), 'lookup P1 in Sayfa2 get Fiyat, Kategori to Q1 with list', 'with list:')
    eq(set_ed(p, 'select[data-g="by"]', 'Ürün'), 'lookup P1 in Sayfa2 by Ürün get Fiyat, Kategori to Q1 with list', 'by:')
    eq(set_ed(p, '[data-g="get"] .xb-chip[data-c="Kategori"]'), 'lookup P1 in Sayfa2 by Ürün get Fiyat to Q1 with list', 'sütun çıkar:')
    eq(set_ed(p, '[data-g="get"] .xb-chip[data-c="Ürün"]'), 'lookup P1 in Sayfa2 by Ürün get Fiyat, Ürün to Q1 with list', 'sütun ekle:')
    eq(set_ed(p, '[data-g="get"] .xb-chip[data-all]'), 'lookup P1 in Sayfa2 by Ürün get all to Q1 with list', 'hepsi:')
    eq(set_ed(p, 'input[data-g="names"]', fill='Fiyatı, Türü size'), 'lookup P1 in Sayfa2 by Ürün get all to Q1 name Fiyatı, "Türü size" with list', 'başlıklar:')
    engine_ok(p)
    eq(set_ed(p, 'input[data-g="names"]', fill=''), 'lookup P1 in Sayfa2 by Ürün get all to Q1 with list', 'başlık sil:')
    eq(set_ed(p, 'input[data-g="pos"]', fill=''), 'lookup P1 in Sayfa2 by Ürün get all with list', 'hedef boş:')
    eq(set_ed(p, 'input[data-g="cell"]', fill='r3'), 'lookup R3 in Sayfa2 by Ürün get all with list', 'arama hücresi:')
    eq(set_ed(p, '[data-g="list"]'), 'lookup R3 in Sayfa2 by Ürün get all', 'with list kapat:')
    r = engine_ok(p); ok('arama kutusu oldu' in r['msg'], 'lookup iletisi: ' + r['msg'])
    eq(set_ed(p, '[data-g="sheets"] .xb-chip[data-n="Sayfa1"]'), 'lookup R3 in Sayfa1 get all', 'kaynak sayfa değişince by / get sıfırlanır:')
    ok('Müşteri' in p.ed('[data-g="get"] .xb-chip').all_inner_texts(), 'yeni kaynak sayfanın sütunları gelmedi')
    p.type_bar('bul P1 in Sayfa2 getir Fiyat'); p.click_box('lookup')
    eq(set_ed(p, '[data-g="list"]'), 'bul P1 in Sayfa2 getir Fiyat with list', 'Türkçe yazım korunur:')
    p.pg.screenshot(path=os.path.join(OUT, f'blok29_{p.view}_lookup_duzenleyici.png'))
    # ---- palet: yeni grup
    p.type_bar('list Ürün, Fiyat')
    grp = p.js(f"[...document.querySelectorAll('{p.root()} .xb-pal .xb-gt')].map(x => x.textContent)")
    ok('Grafik · görsel · başka sayfa' in grp, 'palet grubu yok: ' + str(grp))
    p.pal('x-graph'); eq(p.text(), 'list Ürün, Fiyat add graph to K1', 'palet grafik (kaynak varken veri ondan):')
    ok(p.st()['sel'] is not None and p.ed('select[data-g="type"]').count() == 1, 'eklenen grafiğin düzenleyicisi açılmadı')
    p.pal('x-from'); eq(p.text(), 'list Ürün, Fiyat add graph to K1 from Sayfa2', 'palet from:')
    p.pal('x-from'); eq(p.text(), 'list Ürün, Fiyat add graph to K1 from Sayfa2', 'from ikinci kez eklenmez:')
    p.pal('x-pic'); eq(p.text(), 'list Ürün, Fiyat add graph to K1 from Sayfa2 add pic to K2', 'palet görsel:')
    p.pal('x-lookup'); eq(p.text(), 'list Ürün, Fiyat add graph to K1 from Sayfa2 add pic to K2 -> lookup K1 in Sayfa2 get all', 'palet lookup yeni adım açar:')
    eq(p.kinds(), [['list', 'graph', 'from', 'pic'], ['lookup']], 'palet sonrası kutular:')
    ok('xb-dim' in p.pg.locator(f'{p.root()} .xb-pal .xb-chip[data-id="if"]').get_attribute('class'), 'lookup adımında öteki parçalar soluk olmalı')
    engine_ok(p)
    eq(p.book(), before, 'ön izleme / düzenleyici kitabı değiştirdi:')
    # boş çubukta palet grafiği eksenleriyle gelir
    p.type_bar('', wait=False); p.js('__xb.open()'); p.pg.wait_for_timeout(150)
    p.pal('x-graph'); eq(p.text(), 'graph x Ürün y Adet to K1', 'palet grafik (boş çubuk):')
    engine_ok(p)


def t_error_strip(p):
    home(p)
    full = None
    p.type_bar('list Ürün to K')
    full = p.pg.locator(p.root()).bounding_box()
    ok(full['height'] > 250, 'tam panel yüksekliği beklenmedik: ' + str(full))
    # `=D2 to ???`: Enter → alan tabloyu örtmez, ince hata şeridine iner; ileti görünür
    pv = p.type_bar('=D2 to ???')
    ok(not pv['ok'], 'hatalı formül ön izlemesi: ' + str(pv))
    ok(not p.st()['compact'], 'yazarken (Enter\'sız) hata şeridine inmemeli')
    p.pg.keyboard.press('Enter'); p.pg.wait_for_timeout(500)
    s = p.st()
    ok(s['open'] and s['compact'] and p.text() == '=D2 to ???', 'Enter sonrası hata şeridi: ' + str({k: s[k] for k in ('open', 'compact', 'text')}))
    box = p.pg.locator(p.root()).bounding_box()
    ok(box['height'] < 90 and box['height'] < full['height'] / 3, f'hata şeridi ince değil: {box} (tam panel {full["height"]})')
    ok('sütun bulunamadı' in p.pg.locator(f'{p.root()} .xb-cbar').inner_text(), 'hata iletisi şeritte yok: ' + p.pg.locator(f'{p.root()} .xb-cbar').inner_text())
    ok(not p.pg.locator(f'{p.root()} .xb-body').is_visible() and not p.pg.locator(f'{p.root()} .xb-head').is_visible(), 'tam panel gizlenmedi')
    p.pg.screenshot(path=os.path.join(OUT, f'blok29_{p.view}_hata_seridi.png'))
    # «Blokları göster» tam paneli geri getirir
    p.pg.locator(f'{p.root()} .xb-cbar .xb-cbar-open').click(); p.pg.wait_for_timeout(150)
    s = p.st(); ok(s['open'] and not s['compact'] and p.pg.locator(f'{p.root()} .xb-body').is_visible(), 'Blokları göster çalışmadı')
    # yeniden Enter → şerit; yazmaya devam edince tam panel
    p.pg.click(p.sel); p.pg.keyboard.press('End'); p.pg.keyboard.press('Enter'); p.pg.wait_for_timeout(500)
    ok(p.st()['compact'], 'ikinci Enter şeride indirmedi')
    p.pg.keyboard.press('Backspace'); p.pg.wait_for_timeout(450)
    s = p.st(); ok(s['open'] and not s['compact'], 'yazınca tam panel dönmedi: ' + str(s['compact']))
    # Esc şeridi de kapatır
    p.pg.keyboard.type('?'); p.pg.wait_for_timeout(450); p.pg.keyboard.press('Enter'); p.pg.wait_for_timeout(500)
    ok(p.st()['compact'], 'üçüncü Enter şeride indirmedi')
    p.pg.keyboard.press('Escape'); p.pg.wait_for_timeout(150)
    s = p.st(); ok(not s['open'] and not s['compact'], 'Esc hata şeridini kapatmadı')
    ok(not p.pg.locator(p.root()).is_visible(), 'alan görünür kaldı')
    # sabitlenmiş alanda hatalı komut (ayrıştırma hatası): şerit + Düzelt düğmesi (metin çubukta kalıyorsa)
    p.type_bar('list Ürün', wait=False); p.js('__xb.open()'); p.wait_pv()   # Esc alanı yeniden odaklanana dek kapalı tutar: elle aç
    p.js("() => { try { localStorage.removeItem('excello.xb.pin'); } catch (e) { } }")
    p.pg.locator(f'{p.root()} .xb-pin').click(); p.pg.wait_for_timeout(80)
    try:
        ok(p.st()['pinned'], 'sabitlenmedi')
        typed = 'list Ürün choose 1 to K clor green'
        p.type_bar(typed)
        p.pg.keyboard.press('Enter'); p.pg.wait_for_timeout(600)
        if p.text() == typed:
            s = p.st(); ok(s['open'] and s['compact'], 'sabit alanda ayrıştırma hatası şeride inmedi: ' + str({k: s[k] for k in ('open', 'compact')}))
            ok('color' in p.pg.locator(f'{p.root()} .xb-cbar').inner_text(), 'şeritte öneri yok')
            p.pg.locator(f'{p.root()} .xb-cbar .xb-fix').click(); p.pg.wait_for_timeout(450)
            eq(p.text(), 'list Ürün choose 1 to K color green', 'şeritteki Düzelt:')
            s = p.st(); ok(s['open'] and not s['compact'], 'düzeltince tam panel dönmedi')
        else:
            # klasikte çubuk hücrenin içeriğine döner: şeritte eski komutun hatası kalmamalı
            ok(not p.st()['compact'], 'metin değiştiği halde hata şeridi kaldı')
    finally:
        p.js(f"""() => {{ const b = document.querySelector('{p.root()} .xb-pin'); if (__xb.state().pinned && b) b.click(); try {{ localStorage.removeItem('excello.xb.pin'); }} catch (e) {{ }} }}""")
        p.pg.keyboard.press('Escape'); p.pg.wait_for_timeout(100)
    ok(not p.st()['pinned'], 'sabitleme geri alınamadı')
    # doğru komut yazarken şerit çıkmaz
    p.type_bar('list Ürün if Adet > 10', wait=False); p.js('__xb.open()'); pv = p.wait_pv()
    ok(pv['ok'] and not p.st()['compact'], 'doğru komutta hata şeridi')


# --------------------------------------------------------------- 17) çok satırlı komut çubuğu (Shift+Enter) + etiket adından bağımsızlık
def t_multiline_bar(p):
    home(p)
    # karar seçenekten: etiket adı ne olursa olsun komut çubuğu «komut», def editörü (mode: 'def') «çok satırlı kod»
    src = p.js("fetch('js/blok.js').then(r => r.text())")
    ok("tagName === 'TEXTAREA'" not in src and 'opts.multi' in src, 'blok.js hâlâ girdinin tagName\'ine bakıyor')
    if not p.js('__inp instanceof HTMLTextAreaElement'):
        print('      (bu görünümde çubuk textarea değil: çok satır yazılamaz, yalnız tek satır eşdeğerliği denetlendi)')
        r = p.js("(t => { const M = XBLOK.parseLine(t); return [XBLOK.build(M), M.steps.map(s => s.boxes.map(b => b.kind))]; })('list Ürün, Tutar\\n  if Tutar > 2000\\n-> color green')")
        eq(r, ['list Ürün, Tutar\n  if Tutar > 2000\n-> color green', [['list', 'if'], ['color']]], 'çok satırlı metin modeli:')
        return
    before = p.book()
    p.pg.click(p.sel); p.pg.keyboard.press('Control+A'); p.pg.keyboard.press('Delete')
    for k, part in enumerate(['list Ürün, Tutar', '  if Tutar > 2000', '-> color green']):
        if k:
            p.pg.keyboard.press('Shift+Enter')
        p.pg.keyboard.type(part, delay=2)
    typed = 'list Ürün, Tutar\n  if Tutar > 2000\n-> color green'
    eq(p.text(), typed, 'Shift+Enter yeni satır açmadı (ya da komutu çalıştırdı):')
    pv = p.wait_pv()
    eq(p.kinds(), [['list', 'if'], ['color']], 'çok satırlı kutular:')
    n = p.js("XCMD.table(app.wb, 0).rows.filter(r => app.wb.value(0, r, 5) > 2000).length")
    ok(pv['ok'] and f'{n} satır boyanacak' in pv['headline'], 'çok satırlı ön izleme: ' + str(pv))
    eq(p.st()['counts'], [14, n, n], 'ok sayıları:')
    eq(p.st()['mode'], 'command', 'kip:')
    # imleç hangi satırdaysa o adım etkin (parça o adıma eklenir)
    eq(p.st()['curStep'], 1, 'imleç son satırda: etkin adım')
    p.js("() => { __inp.setSelectionRange(5, 5); __inp.dispatchEvent(new Event('keyup')); }"); p.pg.wait_for_timeout(80)
    eq(p.st()['curStep'], 0, 'imleç ilk satırda: etkin adım')
    # kutu düzenleme: satırlar korunur, imleç düzenlenen kutunun sonunda
    p.click_box('if')
    p.ed('input[data-r="val"]').fill('1000'); p.pg.wait_for_timeout(120)
    t = 'list Ürün, Tutar\n  if Tutar > 1000\n-> color green'
    eq(p.text(), t, 'düzenleme satırları korur:')
    eq(p.js('__inp.selectionStart'), t.index('\n-> '), 'imleç düzenlenen kutunun sonunda:')
    # palet: etkin adıma ekler; yeni adım; satır yapısı bozulmaz
    p.pal('rows'); ok(p.text().startswith('list Ürün, Tutar\n  if Tutar > 1000 rows ') and p.text().endswith('\n-> color green'), 'palet (1. adım): ' + repr(p.text()))
    p.click_box('rows'); p.box_ctl('rows', 'Sil')
    eq(p.text(), t, 'kutu silince satırlar korunur:')
    p.click_box('color'); p.ed('.xb-sw[data-c="red"]').click(); p.pg.wait_for_timeout(120)
    eq(p.text(), 'list Ürün, Tutar\n  if Tutar > 1000\n-> color red', 'ikinci satırdaki adım:')
    p.box_ctl('if', 'Sola'); eq(p.text(), 'if Tutar > 1000 list Ürün, Tutar\n-> color red', 'taşıma (satır başına geçen kutu):')
    eq(XSIG(p, p.text()), XSIG(p, 'list Ürün, Tutar if Tutar > 1000 -> color red'), 'motor eşdeğerliği:')
    # grafik düzenleyicisi çok satırda
    p.pg.click(p.sel); p.pg.keyboard.press('Control+A'); p.pg.keyboard.press('Delete')
    p.pg.keyboard.type('list Ürün, Tutar if Tutar > 2000', delay=2); p.pg.keyboard.press('Shift+Enter'); p.pg.keyboard.type('add graph to K1', delay=2)
    p.wait_pv(); p.click_box('graph')
    eq(set_ed(p, 'select[data-g="type"]', 'pie'), 'list Ürün, Tutar if Tutar > 2000\nadd graph pie to K1', 'çok satırda grafik düzenleyici:')
    pv = p.wait_pv(); eq([(c['type'], c['points']) for c in pv['charts']], [('pie', n)], 'çok satırda grafik taslağı:')
    p.pg.screenshot(path=os.path.join(OUT, f'blok29_{p.view}_cok_satir.png'))
    eq(p.book(), before, 'kitap değişti:')
    p.pg.click(p.sel); p.pg.keyboard.press('Control+A'); p.pg.keyboard.press('Delete')


def XSIG(p, t):
    return p.js("""t => { const P = XCMD.parse(t); return JSON.stringify({ e: P.errors.map(e => e.msg), s: P.steps.map(st => { const o = {};
        for (const k of Object.keys(st)) if (!['index', 'src', 's', 'spans', 'blocks', 'text'].includes(k)) o[k] = st[k]; return o; }) }, (k, v) => k === 'ast' || k === 's' || k === 'e' ? undefined : v === Infinity ? 'INF' : v); }""", t)


# --------------------------------------------------------------- uzun komut: bloklar satır sarar, şerit kendi içinde kayar
LONG = 'list Ürün, Tutar if Tutar > 2000 to K name Kalem, Fazla color yellow -> K color green -> list Müşteri, Adet if Adet > 5 sort Adet desc top 3 Adet to M name Kişi, Sayı'


def t_long_wrap(browser, base, view):
    p = Page(browser, base, view, w=375, h=760)
    try:
        p.type_bar(LONG)
        geo = """() => { const r = document.querySelector('%s'), s = r.querySelector('.xb-strip'), sr = s.getBoundingClientRect();
                  const bx = [...s.querySelectorAll('.xb-box')].map(b => { const q = b.getBoundingClientRect(); return [b.dataset.kind, q.left >= sr.left - 1 && q.right <= sr.right + 1, q.top >= sr.top - 1 && q.bottom <= sr.bottom + 1]; });
                  return { bx, sw: s.scrollWidth, cw: s.clientWidth, sh: s.scrollHeight, ch: s.clientHeight, docW: document.documentElement.scrollWidth, vw: innerWidth }; }""" % p.root()
        g = p.js(geo)
        kinds = [k for k, _, _ in g['bx']]
        for k in ('list', 'if', 'to', 'name', 'color', 'sort', 'top'):
            ok(k in kinds, f'{k} kutusu yok: {kinds}')
        ok(all(x for _, x, _ in g['bx']), f'yatayda görünmeyen kutu var: {g["bx"]}')
        ok(g['sw'] <= g['cw'] + 1 and g['docW'] <= g['vw'], f'yatay taşma: {g}')
        ok(g['sh'] <= g['ch'] + 1 or g['sh'] > g['ch'], 'şerit ölçülemedi')
        # son adımın kutusu (imleç sonda) görünür alanda; ilk adımın kutusu seçilince ona kayar
        last = [v for _, _, v in g['bx']][-1]
        ok(last, f'imlecin bulunduğu son adım görünür alanda değil: {g["bx"][-3:]}')
        p.click_box('if', 0)
        g2 = p.js(geo)
        ok(g2['bx'][[k for k, _, _ in g2['bx']].index('if')][2], 'seçilen kutu görünür alana kaymadı')
        p.pg.screenshot(path=os.path.join(OUT, f'blok_uzun_375_{view}.png'))
        ok(not p.errs, 'konsol hatası: ' + '; '.join(p.errs[:3]))
    finally:
        p.close()


# --------------------------------------------------------------- tablo vurgusu: imlecin / seçili kutunun parçası tabloda
def t_marks(p):
    marks = "(() => { if (window.app && app.grid) return JSON.stringify((app.grid.pvMarks || {}).xb || null); return JSON.stringify(app._marks && app._marks.xb || null); })()"
    get = lambda: json.loads(p.js(marks))
    p.type_bar('list Ürün, Tutar if Tutar > 2000 to K')
    p.pg.wait_for_timeout(300)
    m = get()
    ok(m, 'vurgu yok')
    # imleç sonda → hedef kutusu (to K): K sütunu, kaynak tablonun veri satırları
    ok(any(x['c1'] == 10 and x['c2'] >= 10 and (x.get('label') or '').startswith('Hedef') for x in m), f'hedef (K… yazılacak hücreler) vurgulanmadı: {m}')
    ok(any((x.get('label') or '').startswith('Hedef') for x in m), f'hedef etiketi yok: {m}')
    # kaynak sütunlar: Ürün (A) ve Tutar (F) veri aralığı
    ok(any(x['c1'] == 0 and x['c2'] == 0 and x['r1'] == 1 and x['r2'] == 14 for x in m), f'Ürün sütunu (A2:A15) yok: {m}')
    ok(any(x['c1'] == 5 and x['c2'] == 5 and x['r1'] == 1 and x['r2'] == 14 for x in m), f'Tutar sütunu (F2:F15) yok: {m}')
    # süzgeç: uyan satırlar (ön izleme kaydı) — gerçek değerlerle karşılaştır
    want = p.js("(() => { const r = []; for (let i = 1; i <= 14; i++) { const v = app.wb.value(app.wb.active, i, 5); if (typeof v === 'number' && v > 2000) r.push(i); } return r; })()")
    lit = sorted({r for x in m if x['c1'] == 0 and x['c2'] >= 5 for r in range(x['r1'], x['r2'] + 1)})
    eq(lit, want, 'koşula uyan satırlar:')
    # renk her parça türünde ayrı, şeritteki kutunun rengiyle aynı
    cols = {x['color'] for x in m}
    ok(len(cols) >= 2, f'parça renkleri ayrışmıyor: {cols}')
    # kutuya tıklayınca o parça (koşul) etiketli olur, şeritte işaretlenir
    p.click_box('if'); p.pg.wait_for_timeout(200)
    m = get()
    ok(any((x.get('label') or '').startswith('Koşul') for x in m), f'seçili kutu etiketi: {m}')
    ok(p.js(f"!!document.querySelector('{p.root()} .xb-box.xb-lit[data-kind=\"if\"]')"), 'şeritte vurgulanan kutu işaretli değil')
    # çubuk boşalınca vurgu kalkar
    p.type_bar('', wait=False); p.pg.wait_for_timeout(500)
    eq(get(), None, 'boş çubukta vurgu:')


def main():
    srv = start_server()
    base = f'http://127.0.0.1:{srv.server_address[1]}'
    t0 = time.time()
    with sync_playwright() as pw:
        browser = launch(pw)
        try:
            for view in ('modern', 'klasik'):
                print(f'\n== {view} ==')
                p = Page(browser, base, view)
                try:
                    for nm, fn in [('metin → blok → metin (KULLANIM örnekleri)', t_text_to_blocks), ('yazınca açılır + ok sayıları', t_open_and_counts),
                                   ('kutu düzenleme → metin', t_edit_blocks), ('palet', t_palette), ('koşul kurucu / tırnak kuralı', t_cond_builder),
                                   ('ön izleme = gerçek çalıştırma, kitap değişmez', t_preview_counts), ('hata gösterimi', t_errors), ('def modu', t_def_mode),
                                   ('=… to … ön izlemesi', t_formula_to), ('Esc / sabitle / aç-kapa', t_open_close), ('başlıksız tablo', t_headerless),
                                   ('boru hattı kutuları', t_pipe_blocks), ('grafik · görsel · from · lookup kutuları, tek kaynak açıklama', t_obj_blocks),
                                   ('grafik düzenleyici + taslak', t_graph_editor), ('görsel · from · lookup düzenleyicileri + palet', t_obj_editors), ('hata şeridi', t_error_strip), ('çok satırlı komut çubuğu', t_multiline_bar), ('tablo vurgusu (parça parça)', t_marks)]:
                        run(f'{view}: {nm}', fn, p)
                    run(f'{view}: konsol hatası yok', lambda: ok(not p.errs, '; '.join(p.errs[:4])))
                finally:
                    p.close()
                run(f'{view}: koyu tema + dar ekran + uzun zincir', t_dark_narrow, browser, base, view)
                run(f'{view}: uzun komut 375 px: bütün bloklar görünür / kaydırılabilir', t_long_wrap, browser, base, view)
        finally:
            browser.close()
            stop_server(srv)
    n_ok = sum(1 for r in RESULTS if r[1])
    n_bad = len(RESULTS) - n_ok
    print(f'\n{n_ok} geçti, {n_bad} kaldı  ({time.time() - t0:.0f} sn)')
    for r in RESULTS:
        if not r[1]:
            print('  KALDI:', r[0], '—', r[2][:300])
    sys.exit(1 if n_bad else 0)


if __name__ == '__main__':
    main()
