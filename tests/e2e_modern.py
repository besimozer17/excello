# -*- coding: utf-8 -*-
"""Modern görünüm (index.html) uçtan uca testleri — Python Playwright, gerçek fare / klavye olayları.

Çalıştırma (proje kökünden):  python tests/e2e_modern.py
- Boş bir portta geçici yerel sunucu açar (http.server; süreç içinde, test bitince kapanır), her test temiz bir tarayıcı profilinde (yeni bağlam) çalışır, sonunda kapatır.
- Sonuç: "N geçti, M kaldı"; kalan varsa çıkış kodu 1.
- Ekran görüntüleri: tests/cikti/modern_*.png
"""
import functools
import glob
import http.server
import threading
import json
import os
import sys
import time
import traceback
import zipfile
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'tests' / 'cikti'
OUT.mkdir(parents=True, exist_ok=True)
RESULTS = []          # (ad, geçti mi, ayrıntı)
ALL_ERRORS = []       # konsol hataları (sayfa, metin)
ONLY = set(a.lower() for a in sys.argv[1:])   # isteğe bağlı: yalnız adı geçen testler


def ok(name, cond, detail=''):
    RESULTS.append((name, bool(cond), '' if cond else str(detail)))
    print(('  ✓ ' if cond else '  ✗ ') + name + ('' if cond else '  →  ' + str(detail)[:400]))
    return bool(cond)


def eq(name, got, want):
    return ok(name, got == want, f'beklenen {want!r}, gelen {got!r}')


# ---------------------------------------------------------------- sunucu + tarayıcı
# Ortak altyapı tests/e2e_ortak.py'de; eski adlar (başka testler içe aktarabilir) aynen korunur.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e2e_ortak import QuietHandler as _Quiet, Server as _Server, launch, goto_ready, CONTEXT_OPTS, start_server as _start_server, serve_from_disk


def start_server():
    return _start_server(ROOT)


class Page:
    """Temiz profilde açılmış modern görünüm + yardımcılar."""

    def __init__(self, browser, base, w=1400, hgt=900, name=''):
        self.base = base
        self.ctx = browser.new_context(viewport={'width': w, 'height': hgt}, accept_downloads=True, locale='tr-TR', **CONTEXT_OPTS)
        serve_from_disk(self.ctx, base, ROOT)
        try:
            self.ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=base)
        except Exception:
            pass
        # dosya kaydetme penceresi testte açılmasın: indirme yoluna düşsün
        self.ctx.add_init_script('try { window.showSaveFilePicker = undefined; } catch (e) { }')
        self.pg = self.ctx.new_page()
        self.name = name
        self.errors = []
        self.watch = True
        self.pg.on('pageerror', lambda e: self._err('pageerror: ' + str(e)))
        self.pg.on('console', lambda m: self._err('console.error: ' + m.text) if m.type == 'error' else None)
        self.pg.on('requestfailed', lambda r: self._err('istek başarısız: ' + r.url + ' ' + str(r.failure)))
        self._sink = None
        buf = goto_ready(self.pg, base + '/index.html',
                         "window.app && app.wb && app.wb.sheets.length >= 3 && document.querySelector('.m-t tbody td[data-r]') && document.querySelector('.xp-cinp')",
                         lambda b: setattr(self, '_sink', b))
        self._sink = None
        for t in buf:
            self._err(t)
        self.pg.wait_for_timeout(250)

    def _err(self, t):
        if getattr(self, '_sink', None) is not None:
            self._sink.append(t); return
        if self.watch:
            self.errors.append(t); ALL_ERRORS.append((self.name, t))

    def close(self):
        try:
            self.ctx.close()
        except Exception:
            pass

    # --- değerlendirme
    def js(self, expr, arg=None):
        return self.pg.evaluate(expr, arg) if arg is not None else self.pg.evaluate(expr)

    def book(self):
        return self.js('JSON.stringify(app.wb.toJSON())')

    def val(self, addr, sheet=None):
        return self.js("([a, s]) => { const wb = app.wb; const si = s == null ? wb.active : wb.sheetIndex(s); const g = XIO.refToRange(a); const v = wb.value(si, g.r1, g.c1); return v && v.code ? v.code : v; }", [addr, sheet])

    def fml(self, addr, sheet=None):
        return self.js("([a, s]) => { const wb = app.wb; const si = s == null ? wb.active : wb.sheetIndex(s); const g = XIO.refToRange(a); const c = wb.cell(si, g.r1, g.c1); return c ? c.f : null; }", [addr, sheet])

    def style(self, addr, sheet=None):
        return self.js("([a, s]) => { const wb = app.wb; const si = s == null ? wb.active : wb.sheetIndex(s); const g = XIO.refToRange(a); const c = wb.cell(si, g.r1, g.c1); return c ? c.s : null; }", [addr, sheet])

    def grid(self, sheet):
        return self.js("n => { const wb = app.wb, si = wb.sheetIndex(n); if (si < 0) return null; const d = wb.dims(si), g = []; for (let r = 0; r < d.rows; r++) { const row = []; for (let c = 0; c < d.cols; c++) row.push(wb.display(si, r, c)); g.push(row); } return g; }", sheet)

    def sheets(self):
        return self.js('app.wb.sheets.map(s => s.name)')

    def active(self):
        return self.js('app.wb.sheets[app.wb.active].name')

    def ranges(self):
        return self.js('app.host.ranges()')

    # --- etkileşim
    def td(self, r, c):
        return f'.m-t tbody td[data-r="{r}"][data-c="{c}"]'

    def click_cell(self, addr, mods=None, button='left'):
        g = self.js('a => XIO.refToRange(a)', addr)
        self.pg.click(self.td(g['r1'], g['c1']), modifiers=mods or [], button=button)
        self.pg.wait_for_timeout(60)

    def click_vis(self, ri, ci, mods=None, button='left'):
        self.pg.click(f'.m-t tbody td[data-ri="{ri}"][data-ci="{ci}"]', modifiers=mods or [], button=button)
        self.pg.wait_for_timeout(60)

    def bar(self, text):
        """formül + komut çubuğuna yaz ve Enter (tamamlama açıksa önce kapat)."""
        self.pg.click('.xp-cinp')
        self.pg.keyboard.press('Control+a'); self.pg.keyboard.press('Delete')
        self.pg.keyboard.type(text)
        self.pg.wait_for_timeout(80)
        if self.pg.is_visible('.xp-ac.show'):
            self.pg.keyboard.press('Escape')
        self.pg.keyboard.press('Enter')
        self.pg.wait_for_timeout(250)

    def tab(self, name):
        self.pg.locator('.m-stabs .m-stab', has_text=name).first.click(); self.pg.wait_for_timeout(200)

    def menu(self, text):
        self.pg.locator('.pop .menu .mi', has_text=text).first.click(); self.pg.wait_for_timeout(150)

    def has_preview(self, timeout=5000):
        try:
            self.pg.wait_for_selector('.dlg.xp-prevdlg', state='visible', timeout=timeout); return True
        except Exception:
            return False

    def preview_is_classic(self):
        return self.js("""() => { const d = [...document.querySelectorAll('.dlg.xp-prevdlg')].pop(); if (!d) return false;
            const L = [...d.querySelectorAll('.xp-pg thead th')].map(t => t.textContent.trim());
            const R = [...d.querySelectorAll('.xp-pg tbody th')].map(t => t.textContent.trim());
            return L.includes('A') && R.includes('1') && !!d.querySelector('.xp-pg td'); }""")

    def accept(self, key=True):
        if key:
            self.pg.keyboard.press('Enter')
        else:
            self.pg.click('.dlg.xp-prevdlg .dlg-foot .btn.primary')
        self.pg.wait_for_selector('.dlg.xp-prevdlg', state='detached', timeout=5000)
        self.pg.wait_for_timeout(250)

    def cancel(self, key=True):
        if key:
            self.pg.keyboard.press('Escape')
        else:
            self.pg.locator('.dlg.xp-prevdlg .dlg-foot .btn', has_text='Vazgeç').click()
        self.pg.wait_for_selector('.dlg.xp-prevdlg', state='detached', timeout=5000)
        self.pg.wait_for_timeout(250)

    def shot(self, name):
        self.pg.screenshot(path=str(OUT / f'modern_{name}.png'))

    def close_dialogs(self):
        self.js("() => { let d; while ((d = UI.topDialog())) d.close(null); UI.closePop && UI.closePop(); }")
        self.pg.wait_for_timeout(200)


TESTS = []


def test(fn):
    TESTS.append(fn); return fn


# ================================================================ testler
@test
def t01_acilis(B, base):
    P = Page(B, base, name='açılış')
    try:
        eq('açılış: örnek kitap yüklü', P.js('app.wb.name'), 'Örnek Satış')
        eq('açılış: sayfalar', P.sheets(), ['Sayfa1', 'Sayfa2', 'Arsiv'])
        ok('açılış: def örnekleri hazır', 'def Tutar' in P.js('app.wb.code'))
        heads = P.js("[...document.querySelectorAll('.m-t thead .m-colL')].map(x => x.textContent)")
        ok('tablo başlığında sütun harfleri (A, B, C…)', heads[:4] == ['A', 'B', 'C', 'D'], heads)
        rn = P.js("[...document.querySelectorAll('.m-t tbody td.m-rn .m-rno')].slice(0, 3).map(x => x.textContent)")
        eq('satırlarda sayfa satır numarası', rn, ['2', '3', '4'])
        ok('köşe kutusu var', P.pg.is_visible('.m-t th.m-corner'))
        tabs = P.js("[...document.querySelectorAll('.m-stabs .m-stab')].map(x => x.textContent)")
        eq('alt sekme şeridi: sayfalar + yeni sayfa', tabs, ['Sayfa1', 'Sayfa2', 'Arsiv', ''])
        ok('görünüm anahtarı Klasik | Modern', P.js("!!document.querySelector('.m-uisw-b[data-ui=klasik]') && document.querySelector('.m-uisw-b.on').dataset.ui === 'modern'"))
        ok('İçe aktar / Dışa aktar düğmeleri görünür', P.pg.is_visible('.m-import') and P.pg.is_visible('.m-export'))
        # sağ panel düğmesi + panel
        P.pg.click('.m-panelbtn'); P.pg.wait_for_timeout(300)
        ok('Panel düğmesi sağ paneli açar', P.pg.is_visible('.m-dock .xp-panel.open'))
        tw = P.js("document.querySelector('.m-main').getBoundingClientRect().right <= document.querySelector('.xp-panel').getBoundingClientRect().left + 1")
        ok('panel açıkken tablo daralır, panelin altına taşmaz', tw)
        P.shot('panel')
        P.pg.click('.m-panelbtn'); P.pg.wait_for_timeout(200)
        ok('Panel düğmesi paneli kapatır', not P.pg.is_visible('.m-dock .xp-panel.open'))
    finally:
        P.close()


@test
def t02_formul_cubugu(B, base):
    P = Page(B, base, name='formül çubuğu')
    try:
        P.click_cell('G2')
        eq('ad kutusu sayfa adresini gösterir', P.js("document.querySelector('.xp-namebox').textContent"), 'G2')
        P.bar('=TOPLA(D2:D15)')
        eq('=TOPLA → doğru sonuç', P.val('G2'), 549)
        eq('=TOPLA İngilizce saklanır', P.fml('G2'), 'SUM(D2:D15)')
        tip = "(() => { const t = document.querySelector('.m-fxtip'); return t && t.style.display !== 'none' && t.style.visibility !== 'hidden' ? t.innerText : null; })()"
        P.click_cell('G2'); P.pg.wait_for_timeout(120)
        t = P.js(tip) or ''
        ok('formül balonu: formüllü hücreye tıklayınca formül + açıklama', 'TOPLA(D2:D15)' in t and 'TOPLA:' in t)
        P.click_cell('A3'); P.pg.wait_for_timeout(120)
        ok('formül balonu: formülsüz hücrede kapanır', P.js(tip) is None)
        P.pg.keyboard.press('Control+Shift+L'); P.pg.wait_for_timeout(150)
        ok('Ctrl+Shift+L: süzgeç kipi açılır (başlıklarda ▾)', P.js("document.querySelectorAll('.m-t thead .m-fbtn').length > 3"))
        P.pg.keyboard.press('Control+Shift+L'); P.pg.wait_for_timeout(150)
        ok('Ctrl+Shift+L ikinci kez: süzgeç kipi kapanır', P.js("!document.querySelector('.m-t thead .m-fbtn')"))
        P.click_cell('G3'); P.bar('=SUM(D2:D15)')
        eq('=SUM → doğru sonuç', P.val('G3'), 549)
        P.click_cell('G4'); P.bar('=EĞER(D4>50;"Büyük";"Küçük")')
        eq('=EĞER(…;…;…) → doğru sonuç', P.val('G4'), 'Küçük')
        P.click_cell('G5'); P.bar('=IF(D5>5,"Big","Small")')
        eq('=IF(…,…,…) → doğru sonuç', P.val('G5'), 'Big')
        P.click_cell('G6'); P.bar('=DÜŞEYARA(A6;Sayfa2!A:C;3;YANLIŞ)')
        eq('=DÜŞEYARA(…; Sayfa2!A:C; 3; YANLIŞ) → doğru sonuç', P.val('G6'), 'Kırtasiye')
        P.click_cell('G7'); P.bar('=VLOOKUP(A7,Sayfa2!A:C,3,FALSE)')
        eq('=VLOOKUP → doğru sonuç', P.val('G7'), 'Elektronik')
        # çubuk Türkçe görünüm
        P.click_cell('G4')
        ok('çubuk formülü Türkçe gösterir', P.js("document.querySelector('.xp-cinp').value").startswith('=EĞER('), P.js("document.querySelector('.xp-cinp').value"))
        # bağımlı hücre: D2'yi hücrede yazarak değiştir
        P.click_cell('D2'); P.pg.keyboard.type('100'); P.pg.keyboard.press('Enter'); P.pg.wait_for_timeout(300)
        eq('bağımlı hücre güncellenir (TOPLA)', P.val('G2'), 529)
        eq('bağımlı hücre güncellenir (Tutar = Adet × Fiyat)', P.val('F2'), 1250)
        # formüllü hücreyi çubuktan düzenleme (çift tık → odak çubukta)
        P.pg.dblclick(P.td(2, 5)); P.pg.wait_for_timeout(250)
        ok('formüllü hücrede çift tık odağı çubuğa verir', P.js("document.activeElement === document.querySelector('.xp-cinp') && document.activeElement.value === '=D3*E3'"), P.js("[document.activeElement.className, document.activeElement.value]"))
        P.pg.keyboard.press('End'); P.pg.keyboard.type('*2'); P.pg.keyboard.press('Enter'); P.pg.wait_for_timeout(300)
        eq('formüllü hücre çubuktan düzenlendi', (P.fml('F3'), P.val('F3')), ('D3*E3*2', 5400))
        # düz metin komut sanılmıyor
        n = len(P.sheets())
        P.click_cell('B2'); P.bar('Ahmet ve Ayşe listesi')
        eq('düz metin hücreye yazılır (komut sanılmaz)', P.val('B2'), 'Ahmet ve Ayşe listesi')
        ok('düz metin: yeni sayfa / hata yok', len(P.sheets()) == n and not P.pg.is_visible('.dlg.xp-prevdlg'))
        # geri al (Ctrl+Z)
        P.pg.click('.m-t thead th.m-corner'); P.pg.keyboard.press('Escape')
        P.pg.keyboard.press('Control+z'); P.pg.wait_for_timeout(250)
        eq('geri al (Ctrl+Z) son girişi geri alır', P.val('B2'), 'Ahmet Yılmaz')
        ok('konsolda hata yok (formül çubuğu)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t03_komutlar(B, base):
    P = Page(B, base, name='komutlar')
    try:
        before = P.book()
        P.bar('new KDV() wot A')
        ok('new … wot A: klasik ön izleme açılır', P.has_preview() and P.preview_is_classic())
        P.shot('onizleme')
        P.cancel(key=True)
        eq('new: Vazgeç (Esc) hiçbir şeyi değiştirmez', P.book(), before)
        P.bar('new KDV() wot A')
        ok('new: ön izleme tekrar', P.has_preview()); P.accept(key=True)
        g1 = P.grid('Sonuç')
        ok('new KDV() wot A: Sonuç sayfası, A sütunu yok, KDV var', g1 and 'Ürün' not in g1[0] and 'KDV' in g1[0] and len(g1) == 15, g1 and g1[0])
        eq('Result.activate: yeni sayfaya geçildi', P.active(), 'Sonuç')
        ok('alt sekme şeridinde yeni sayfa etkin', P.js("document.querySelector('.m-stab.on').textContent") == 'Sonuç')
        # geri al: tek adım
        P.pg.click('.m-head button[title="Geri al"]'); P.pg.wait_for_timeout(300)
        eq('geri al düğmesi komutu tek adımda geri alır', P.book(), before)
        P.tab('Sayfa1')
        P.bar('wot A new KDV()')
        ok('sırası değiştirilmiş eşdeğer: ön izleme', P.has_preview()); P.accept()
        eq('sırası değiştirilmiş eşdeğer aynı sonucu verir', P.grid('Sonuç'), g1)
        P.pg.keyboard.press('Control+z'); P.pg.wait_for_timeout(300); P.tab('Sayfa1')
        # list: ön izlemesiz
        b0 = P.book()
        P.bar('list Ürün, Adet if Adet > 5')
        P.pg.wait_for_timeout(300)
        ok('list ön izleme açmaz', not P.pg.is_visible('.dlg.xp-prevdlg'))
        n = P.js("(() => { const d = document.querySelector('.dlg.xp-listdlg'); return d ? d.querySelectorAll('tbody tr').length : -1; })()")
        eq('list … if Adet > 5 → 9 satır', n, 9)
        eq('list kitabı değiştirmez', P.book(), b0)
        P.close_dialogs()
        P.bar('list if Tarih == "2026-11-28"')
        n = P.js("(() => { const d = document.querySelector('.dlg.xp-listdlg'); return d ? d.querySelectorAll('tbody tr').length : -1; })()")
        eq('tarih süzgeci if Tarih == "2026-11-28" → 3 satır', n, 3)
        P.close_dialogs()
        P.bar('list if Durum == "Aktif"')
        n = P.js("(() => { const d = document.querySelector('.dlg.xp-listdlg'); return d ? d.querySelectorAll('tbody tr').length : -1; })()")
        eq('metin süzgeci if Durum == "Aktif" → 6 satır', n, 6)
        P.close_dialogs()
        # color
        P.bar('color red if Adet > 100')
        ok('color: ön izleme', P.has_preview() and P.preview_is_classic()); P.accept(key=False)
        ok('color red if Adet > 100 boyar', (P.style('A2') or {}).get('bg') and (P.style('A6') or {}).get('bg') and not (P.style('A3') or {}).get('bg'), [P.style('A2'), P.style('A3')])
        # del if
        P.bar('del if Adet == 0')
        ok('del: ön izleme', P.has_preview()); P.accept()
        g = P.grid('Sayfa1')
        ok('del if Adet == 0 satırı siler', len([r for r in g if r[0]]) == 14 and not any(r[1] == 'Gül Aydın' for r in g), len(g))
        # move to Arsiv
        P.bar('move to Arsiv if Durum == "Bitti"')
        ok('move: ön izleme', P.has_preview()); P.accept()
        ga = P.grid('Arsiv')
        ok('move to Arsiv if Durum == "Bitti" → 3 satır taşındı', ga and len(ga) == 4 and all(r[8] == 'Bitti' for r in ga[1:]), ga)
        ok('move: kaynaktan silindi', not any(r[8] == 'Bitti' for r in P.grid('Sayfa1')))
        # sum
        P.bar('sum Adet')
        ok('sum: ön izleme', P.has_preview()); P.accept()
        has_sum = P.js("[...app.wb.sheets[0].cells].some(([k, c]) => c.f && /^SUM\\(D2:D\\d+\\)$/.test(c.f) && XM.kc(k) === 3)")
        ok('sum Adet → D sütununun altına TOPLA/SUM formülü', has_sum)
        # -> zinciri
        P.bar('KDV() -> color green if KDV > 1000')
        ok('-> zinciri: ön izleme', P.has_preview()); P.accept()
        ok('-> zinciri: KDV formülü yazıldı ve uyanlar boyandı', P.fml('G2') == 'F2*0.2' and P.js("app.wb.sheets[0].cells.size > 0 && [...app.wb.sheets[0].cells.values()].some(c => c.s && c.s.bg === '#c6efce')"), P.fml('G2'))
        # copy all to
        P.bar('copy all to Yedek')
        ok('copy all to: ön izleme', P.has_preview()); P.accept()
        eq('copy all to Yedek: birebir kopya', P.grid('Yedek'), P.grid('Sayfa1'))
        P.tab('Sayfa1')
        # choose kutusu + append Sayfa2 choose all
        rows0 = len(P.grid('Sayfa1'))
        P.bar('append Sayfa2 choose all')
        P.pg.wait_for_selector('.xp-cb', state='visible', timeout=5000)
        P.pg.keyboard.type('elektronik'); P.pg.wait_for_timeout(300)
        P.shot('choose')
        P.pg.locator('.xp-cb .xp-btn', has_text='Hepsini al').click()
        ok('append … choose all: ön izleme', P.has_preview()); P.accept()
        g = P.grid('Sayfa1')
        names = [r[0] for r in g]
        ok('append Sayfa2 choose all → Kulaklık, Mouse, Klavye eklendi', all(x in names[-6:] for x in ['Kulaklık', 'Mouse', 'Klavye']) and len(g) >= rows0 + 3, names[-6:])
        ok('konsolda hata yok (komutlar)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t04_onizleme_akislari(B, base):
    P = Page(B, base, name='ön izleme akışları')
    try:
        # 1) yeni sayfa (alt şeritteki +)
        before = P.book()
        P.pg.click('.m-stabs .m-stab.add'); P.pg.wait_for_timeout(200)
        P.pg.fill('.dlg .form input >> nth=0', 'Deneme'); P.pg.fill('.dlg .form input >> nth=1', 'Ad, Tutar')
        P.pg.keyboard.press('Enter')
        ok('yeni sayfa: klasik ön izleme', P.has_preview() and P.preview_is_classic())
        P.cancel(key=True)
        eq('yeni sayfa: Vazgeç → kitap aynı', P.book(), before)
        P.pg.locator('.dlg .dlg-foot .btn.primary', has_text='Oluştur').click()
        ok('yeni sayfa: ön izleme (2)', P.has_preview()); P.accept()
        eq('yeni sayfa: Onayla → oluşturuldu, başlıklar yazıldı', (P.active(), P.val('A1'), P.val('B1')), ('Deneme', 'Ad', 'Tutar'))
        # 2) yeni sütun
        P.tab('Sayfa1'); before = P.book()
        P.pg.locator('.m-actions .btn', has_text='Sütun').click(); P.pg.wait_for_timeout(200)
        P.pg.keyboard.type('Not')
        P.pg.keyboard.press('Enter')
        ok('yeni sütun: ön izleme', P.has_preview() and P.preview_is_classic())
        P.cancel(key=False)
        eq('yeni sütun: Vazgeç → kitap aynı', P.book(), before)
        P.pg.locator('.dlg .dlg-foot .btn.primary', has_text='Ekle').click()
        ok('yeni sütun: ön izleme (2)', P.has_preview()); P.accept(key=False)
        ok('yeni sütun: Onayla → başlık yazıldı', 'Not' in P.grid('Sayfa1')[0])
        # 3) yeni kayıt formu
        before = P.book()
        P.pg.click('.m-addrow'); P.pg.wait_for_timeout(250)
        P.pg.fill('.dlg .m-form input.inp >> nth=0', 'Deneme ürünü')
        P.pg.locator('.dlg .dlg-foot .btn.primary', has_text='Ekle').click()
        ok('yeni kayıt: ön izleme', P.has_preview() and P.preview_is_classic())
        P.cancel()
        eq('yeni kayıt: Vazgeç → kitap aynı', P.book(), before)
        P.pg.locator('.dlg .dlg-foot .btn.primary', has_text='Ekle').click()
        ok('yeni kayıt: ön izleme (2)', P.has_preview()); P.accept()
        eq('yeni kayıt: Onayla → A16 yazıldı', P.val('A16'), 'Deneme ürünü')
        ok('yeni kayıt: hesaplanan Tutar formülü kopyalandı', P.fml('F16') == 'D16*E16', P.fml('F16'))
        # 4) Doldur penceresi (G sütunu: KDV, boş)
        before = P.book()
        P.pg.click('.m-t thead th[data-col="6"] .m-th-t'); P.pg.wait_for_timeout(200)
        P.menu('Doldur')
        P.pg.locator('.dlg .dlg-foot .btn.primary', has_text='Doldur').click()
        ok('Doldur: ön izleme', P.has_preview() and P.preview_is_classic())
        P.cancel()
        eq('Doldur: Vazgeç → kitap aynı', P.book(), before)
        P.pg.locator('.dlg .dlg-foot .btn.primary', has_text='Doldur').click()
        ok('Doldur: ön izleme (2)', P.has_preview()); P.accept()
        eq('Doldur: Onayla → 1, 2, 3…', (P.val('G2'), P.val('G3')), (1, 2))
        # 5) Sonuç sayfası
        before = P.book()
        P.pg.locator('.m-actions .btn', has_text='Sonuç sayfası').click()
        ok('Sonuç sayfası: ön izleme', P.has_preview() and P.preview_is_classic())
        P.cancel(); eq('Sonuç sayfası: Vazgeç → kitap aynı', P.book(), before)
        P.pg.locator('.m-actions .btn', has_text='Sonuç sayfası').click()
        ok('Sonuç sayfası: ön izleme (2)', P.has_preview()); P.accept()
        ok('Sonuç sayfası: oluşturuldu', any(n.startswith('Görünüm - ') for n in P.sheets()), P.sheets())
        # 6) Hesaplar (seçimle formül kur → Toplam)
        P.tab('Sayfa1'); before = P.book()
        P.click_cell('D2'); P.pg.click(P.td(4, 3), modifiers=['Shift'])
        P.click_cell('D3', button='right')
        P.menu('Seçimle formül kur'); P.pg.wait_for_timeout(200)
        P.menu('Toplam (TOPLA)')
        ok('Hesaplar: ön izleme', P.has_preview() and P.preview_is_classic())
        P.cancel(); eq('Hesaplar: Vazgeç → kitap aynı', P.book(), before)
        # 7) yapıştırma ile eklenen satırlar
        P.js("navigator.clipboard.writeText('Yeni1\\tA\\nYeni2\\tB\\nYeni3\\tC')")
        last = P.js('app.table(0).r2')
        P.pg.click(P.td(last, 0)); P.pg.wait_for_timeout(80)
        before = P.book()
        P.pg.keyboard.press('Control+v')
        ok('yapıştırma ile eklenen satırlar: ön izleme', P.has_preview() and P.preview_is_classic())
        P.cancel(); eq('yapıştırma: Vazgeç → kitap aynı', P.book(), before)
        P.pg.keyboard.press('Control+v')
        ok('yapıştırma: ön izleme (2)', P.has_preview()); P.accept()
        eq('yapıştırma: Onayla → 2 yeni kayıt eklendi', (P.js(f'app.wb.value(0, {last + 2}, 0)'), P.js('app.table(0).r2')), ('Yeni3', last + 2))
        # 8) Hazır Hesap / sihirbaz sonucu (uygulama yolu)
        before = P.book()
        P.js("app.applyFormula(0, 1, 9, 'D2*2', 1, null, null)")
        ok('Hazır hesap / sihirbaz sonucu: ön izleme', P.has_preview() and P.preview_is_classic())
        P.cancel(); eq('Hazır hesap: Vazgeç → kitap aynı', P.book(), before)
        # 9) Örnek tabloyu aç (ayrı belge, ön izlemeli)
        doc = P.js('app.docId')
        P.pg.click('.m-burger'); P.pg.wait_for_timeout(250)   # sol panel çekmece (☰ ile açılır)
        P.pg.locator('.m-side .m-act', has_text='Örnek tabloyu aç').click()
        ok('Örnek tabloyu aç: ön izleme', P.has_preview() and P.preview_is_classic())
        P.cancel(); eq('Örnek tabloyu aç: Vazgeç → belge değişmedi', P.js('app.docId'), doc)
        ok('konsolda hata yok (ön izleme akışları)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t05_coklu_secim(B, base):
    P = Page(B, base, name='çoklu seçim')
    try:
        P.click_cell('A2'); P.click_cell('D3', mods=['Control']); P.click_cell('D5', mods=['Control'])
        eq('Ctrl+tık: üç ayrı hücre', P.ranges(), [{'r1': 1, 'c1': 0, 'r2': 1, 'c2': 0}, {'r1': 2, 'c1': 3, 'r2': 2, 'c2': 3}, {'r1': 4, 'c1': 3, 'r2': 4, 'c2': 3}])
        eq('çoklu seçim boyanır', P.js("document.querySelectorAll('.m-t td.sel').length"), 3)
        P.click_cell('D3', mods=['Control'])
        eq('Ctrl+tık seçili parçayı kaldırır', len(P.ranges()), 2)
        # Ctrl+sürükle
        box1 = P.pg.locator(P.td(1, 4)).bounding_box(); box2 = P.pg.locator(P.td(3, 4)).bounding_box()
        P.pg.keyboard.down('Control')
        P.pg.mouse.move(box1['x'] + 10, box1['y'] + 10); P.pg.mouse.down(); P.pg.mouse.move(box2['x'] + 10, box2['y'] + 10, steps=5); P.pg.mouse.up()
        P.pg.keyboard.up('Control')
        ok('Ctrl+sürükle: aralık eklenir (E2:E4)', {'r1': 1, 'c1': 4, 'r2': 3, 'c2': 4} in P.ranges(), P.ranges())
        P.click_cell('B2')
        eq('Ctrl\'süz tık seçimi temizler', P.ranges(), [{'r1': 1, 'c1': 1, 'r2': 1, 'c2': 1}])
        # klasik formül: D2 + D4 → Toplam
        P.click_cell('D2'); P.click_cell('D4', mods=['Control'])
        P.click_cell('D4', button='right'); P.pg.wait_for_timeout(150)
        ok('sağ tık çoklu seçimi bozmaz', len(P.ranges()) == 2, P.ranges())
        ok('sağ tık menüsünde "Seçilenlerden Formül Oluştur" + Sayfayı Kopyala / Yapıştır', P.js("(() => { const t = [...document.querySelectorAll('.pop .menu .mi-t')].map(x => x.textContent).join('|'); return t.includes('Seçilenlerden Formül Oluştur') && t.includes('Sayfayı Kopyala') && t.includes('Sayfayı Yapıştır'); })()"))
        P.menu('Seçilenlerden Formül Oluştur'); P.pg.wait_for_timeout(200)
        P.shot('coklu_menu')
        P.menu('Toplam')
        P.pg.wait_for_selector('.dlg.xp-applydlg', timeout=4000)
        P.pg.locator('.dlg.xp-applydlg .dlg-foot .btn.primary').click()
        ok('klasik formül: ön izleme', P.has_preview() and P.preview_is_classic()); P.accept()
        eq('klasik formül uygulandı: D16 = SUM(D2,D4)', (P.fml('D16'), P.val('D16')), ('SUM(D2,D4)', 123))
        P.pg.keyboard.press('Escape'); P.pg.keyboard.press('Control+z'); P.pg.wait_for_timeout(250)
        eq('klasik formül geri alındı', P.fml('D16'), None)
        # çoklu sütun (harf etiketi) → def
        P.pg.click('.m-t thead th[data-col="3"] .m-colL'); P.pg.click('.m-t thead th[data-col="4"] .m-colL', modifiers=['Control'])
        rg = P.ranges()
        ok('harf etiketi: tam sütun seçimi, Ctrl ile çoklu sütun', len(rg) == 2 and all(x.get('col') for x in rg) and [x['c1'] for x in rg] == [3, 4] and rg[0]['r1'] == 0, rg)
        ok('sütun seçimi başlıkta boyanır', P.js("document.querySelectorAll('.m-t thead th.csel').length") == 2)
        P.click_cell('D3', button='right'); P.pg.wait_for_timeout(150)
        ok('sağ tık sütun seçimini bozmaz', len(P.ranges()) == 2)
        P.menu('Seçilenlerden Formül Oluştur'); P.pg.wait_for_timeout(200)
        P.menu('Fonksiyon (def)')
        P.pg.wait_for_selector('.dlg.xp-applydlg', timeout=4000)
        P.pg.locator('.dlg.xp-applydlg .dlg-foot .btn.primary').click()
        ok('def: ön izleme', P.has_preview() and P.preview_is_classic()); P.accept()
        ok('def uygulandı: kod + yeni sütun', 'def Sonuç(Adet, Fiyat)' in P.js('app.wb.code') and P.val('J1') == 'Sonuç' and P.val('J2') == 132.5, [P.val('J1'), P.val('J2')])
        # Dokunmatik "Çoklu seç" düğmesi
        P.pg.keyboard.press('Escape')
        P.pg.locator('.m-actions .m-multi').click()
        P.click_cell('A3'); P.click_cell('A5')
        eq('"Çoklu seç" açıkken Ctrl\'süz dokunuş seçime ekler', len(P.ranges()), 2)
        P.pg.locator('.m-actions .m-multi').click()
        # süzgeç + sıralama açıkken sayfa koordinatı
        P.pg.click('.m-t thead th[data-col="3"] .m-th-t'); P.menu('Büyükten küçüğe sırala'); P.pg.wait_for_timeout(300)
        P.click_vis(0, 0)
        eq('sıralı görünümde ilk görünür satır → sayfa satırı (Silgi, A6)', P.ranges(), [{'r1': 5, 'c1': 0, 'r2': 5, 'c2': 0}])
        eq('ad kutusu sayfa adresi (A6)', P.js("document.querySelector('.xp-namebox').textContent"), 'A6')
        P.pg.click('.m-t tbody td[data-ri="2"][data-ci="0"]', modifiers=['Shift'])
        eq('sıralı görünümde bitişik görünür ama sayfada dağınık satırlar ayrı aralık', P.ranges(), [{'r1': 1, 'c1': 0, 'r2': 1, 'c2': 0}, {'r1': 5, 'c1': 0, 'r2': 5, 'c2': 0}, {'r1': 11, 'c1': 0, 'r2': 11, 'c2': 0}])
        # süzgeç: yalnız "Aktif"
        P.click_cell('I2', button='right'); P.menu('Sadece “Aktif” olanları göster'); P.pg.wait_for_timeout(300)
        vis = P.js('app._vr')
        ok('süzgeç + sıralama: görünür satırlar sayfa satırlarına eşlenir', vis == [5, 1, 8, 4, 9, 13], vis)
        P.click_vis(1, 0); P.click_vis(3, 0, mods=['Control'])
        eq('süzgeç açıkken host.ranges() doğru sayfa hücreleri', P.ranges(), [{'r1': 1, 'c1': 0, 'r2': 1, 'c2': 0}, {'r1': 4, 'c1': 0, 'r2': 4, 'c2': 0}])
        # yanlış hücreye yazma olmamalı: görünür 2. satırın K… yerine G sütununa çubukla yaz
        gci = P.js("app._vc.findIndex(c => c.c === 6)")
        P.click_vis(2, gci)
        eq('süzgeç açıkken ad kutusu doğru sayfa adresi', P.js("document.querySelector('.xp-namebox').textContent"), 'G9')
        P.bar('=D9*0+7')
        eq('süzgeç açıkken formül doğru sayfa hücresine yazılır (G9)', (P.fml('G9'), P.val('G9')), ('D9*0+7', 7))
        ok('başka hücreye yazılmadı', P.js("[...app.wb.sheets[0].cells].filter(([k, c]) => c.f === 'D9*0+7').length") == 1)
        ok('konsolda hata yok (çoklu seçim)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t06_sayfa_kopyala(B, base):
    P = Page(B, base, name='sayfa kopyala')
    try:
        # Sayfa1'e birleşim + genişlik ekle (birebir aktarım denetimi için)
        P.js("(() => { const wb = app.wb; wb.begin(); wb.snapSheet(0); wb.sheets[0].merges.push({ r1: 17, c1: 0, r2: 17, c2: 2 }); wb.patchCell(0, 17, 0, { v: 'Birleşik not', f: null, s: { b: 1, bg: '#fde68a' } }); wb.sheets[0].colW[1] = 177; wb.end(); })()")
        P.pg.wait_for_timeout(200)
        snap = lambda n: P.js("n => { const s = app.wb.sheets[app.wb.sheetIndex(n)]; return JSON.stringify({ cells: [...s.cells].map(([k, c]) => [k, c.v, c.f, c.s]).sort((a, b) => a[0] - b[0]), colW: s.colW, merges: s.merges, freezeR: s.freezeR, cf: s.cf }); }", n)
        src = snap('Sayfa1')
        P.pg.click('.m-t thead th.m-corner')
        ok('köşe kutusu tüm sayfayı seçer', P.js('app.msel && app.msel.all') and P.js("document.querySelector('.m-t').classList.contains('m-allsel')"))
        P.pg.keyboard.press('Control+c'); P.pg.wait_for_timeout(150)
        ok('Ctrl+C: tüm sayfa uygulama panosunda', P.js('app.clip && app.clip.kind') == 'sheet')
        P.tab('Arsiv')
        P.pg.keyboard.press('Control+v')
        ok('Ctrl+V başka sayfaya: ön izleme', P.has_preview() and P.preview_is_classic()); P.accept()
        eq('köşe kutusu → Ctrl+C → Ctrl+V: birebir (formül, stil, genişlik, birleşim)', snap('Arsiv'), src)
        eq('formül metni korunur', P.fml('F2', 'Arsiv'), 'D2*E2')
        # Ctrl+A → Ctrl+C → dolu sayfaya Ctrl+V (onay: üzerine yaz)
        P.tab('Sayfa1'); P.click_cell('A2'); P.pg.keyboard.press('Control+a')
        ok('Ctrl+A tüm sayfayı seçer', P.js('app.msel && app.msel.all'))
        P.pg.keyboard.press('Control+c'); P.tab('Sayfa2')
        before = P.book()
        P.pg.keyboard.press('Control+v')
        ok('dolu hedef: ön izleme + üzerine yazma uyarısı', P.has_preview() and 'üzerine' in P.js("document.querySelector('.dlg.xp-prevdlg .dlg-title').textContent"))
        P.cancel(); eq('dolu hedef: Vazgeç → kitap aynı', P.book(), before)
        P.pg.keyboard.press('Control+v'); P.has_preview(); P.accept(key=False)
        eq('Ctrl+A → Ctrl+C → Ctrl+V birebir', snap('Sayfa2'), src)
        P.pg.keyboard.press('Control+z'); P.pg.wait_for_timeout(250)
        eq('sayfa yapıştırma geri alınır', P.book(), before)
        # sekmede sağ tık: Sayfayı Kopyala / Sayfayı Yapıştır
        P.pg.locator('.m-stabs .m-stab', has_text='Sayfa2').click(button='right'); P.menu('Sayfayı Kopyala')
        P.pg.locator('.m-stabs .m-stab.add').click(); P.pg.wait_for_timeout(200)
        P.pg.fill('.dlg .form input >> nth=0', 'Hedef'); P.pg.keyboard.press('Enter'); P.has_preview(); P.accept()
        P.pg.locator('.dlg .dlg-foot .btn', has_text='Vazgeç').first.click(); P.pg.wait_for_timeout(200)   # boş sayfa → sütun ekle penceresi
        P.pg.locator('.m-stabs .m-stab', has_text='Hedef').click(button='right'); P.menu('Sayfayı Yapıştır')
        ok('menüden Sayfayı Yapıştır: ön izleme', P.has_preview()); P.accept()
        eq('menüden Sayfayı Kopyala / Yapıştır birebir', P.grid('Hedef'), P.grid('Sayfa2'))
        # kısmi kopyala-yapıştır formülü kaydırır
        P.tab('Sayfa1'); P.click_cell('F2'); P.pg.click(P.td(2, 5), modifiers=['Shift'])
        P.pg.keyboard.press('Control+c'); P.click_cell('G5'); P.pg.keyboard.press('Control+v'); P.pg.wait_for_timeout(300)
        eq('kısmi kopyala-yapıştır formülü kaydırır (F2 → G5)', (P.fml('G5'), P.fml('G6')), ('E5*F5', 'E6*F6'))
        eq('biçim de taşınır', (P.style('G5') or {}).get('nf'), (P.style('F2') or {}).get('nf'))
        # dış kaynaktan "=" ile başlayan metin formül olur
        P.js("navigator.clipboard.writeText('=1+2\\tdüz metin')")
        P.click_cell('H2'); P.pg.keyboard.press('Control+v'); P.pg.wait_for_timeout(300)
        eq('dış yapıştırmada "=…" formül olur', (P.fml('H2'), P.val('H2'), P.val('I2')), ('1+2', 3, 'düz metin'))
        ok('konsolda hata yok (sayfa kopyala)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t07_panel(B, base):
    P = Page(B, base, name='panel')
    try:
        P.pg.click('.m-panelbtn'); P.pg.wait_for_timeout(300)
        P.pg.click('.xp-tab[data-tab="funcs"]'); P.pg.wait_for_timeout(300)
        ok('panel: def editörü örnek kodu gösterir', 'def KDV' in P.js("document.querySelector('.xp-ta').value"))
        P.pg.locator('.xp-fn', has=P.pg.locator('.xp-fn-n', has_text='KDV')).locator('.xp-btn', has_text='Çalıştır').click()
        ok('panel "Çalıştır": ön izleme', P.has_preview() and P.preview_is_classic()); P.accept()
        eq('panel "Çalıştır" def uyguladı (KDV = Tutar × 0,2)', (P.fml('G2'), P.val('G2')), ('F2*0.2', 300))
        # editörde yeni def yaz + Çalıştır
        P.pg.click('.xp-ta'); P.pg.keyboard.press('Control+End')
        P.pg.keyboard.type('\ndef Net(Tutar, KDV): return Tutar - KDV')
        P.pg.wait_for_timeout(700)
        ok('editöre yazılan def kitaba kaydedilir', 'def Net(Tutar, KDV)' in P.js('app.wb.code'))
        # not: editör odaktayken "Çalıştır"a basılırsa blur → liste yeniden çiziliyor ve ilk tık kayboluyor (panel.js; raporlandı)
        P.pg.locator('.xp-pane.on .xp-sub', has_text='Tanımlı fonksiyonlar').click(); P.pg.wait_for_timeout(200)
        P.pg.locator('.xp-fn', has=P.pg.locator('.xp-fn-n', has_text='Net')).locator('.xp-btn', has_text='Çalıştır').click()
        ok('yeni def: ön izleme', P.has_preview()); P.accept()
        eq('yeni def çalıştı (H2 = 1500 − 300)', P.val('H2'), 1200)
        # kartlar: "Ekle" komutu çubuğa yazar
        P.pg.click('.xp-tab[data-tab="cards"]'); P.pg.wait_for_timeout(300)
        P.pg.fill('.xp-search', 'list'); P.pg.wait_for_timeout(200)
        card = P.pg.locator('.xp-card').first
        cid = card.get_attribute('data-id')
        card.locator('.xp-card-h').click(); P.pg.wait_for_timeout(150)
        P.pg.locator('.xp-card.open .xp-btn.primary').first.click(); P.pg.wait_for_timeout(200)
        tpl = P.js("id => XCMD.CARDS.find(c => c.id === id).template", cid)
        eq('kart "Ekle" şablonu çubuğa yazar', P.js("document.querySelector('.xp-cinp').value"), tpl)
        ok('çubuk odakta', P.js("document.activeElement === document.querySelector('.xp-cinp')"))
        # panel durumu iki görünümde ortak (localStorage)
        ok('panel açık durumu kalıcı', P.js("localStorage.getItem('excello.xp.open')") == 'true')
        # kart / özet görünümünde çubuk + komut çalışır (seçim yok → tüm sayfa)
        P.pg.locator('.m-views .m-view', has_text='Kartlar').click(); P.pg.wait_for_timeout(300)
        P.bar('color blue if Durum == "Ödendi"')
        ok('Kartlar görünümünde komut: ön izleme', P.has_preview()); P.accept()
        ok('Kartlar görünümünde komut tüm sayfada çalıştı', (P.style('A3') or {}).get('bg') and (P.style('A7') or {}).get('bg'), [P.style('A3'), P.style('A7')])
        ok('konsolda hata yok (panel)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t08_ice_disa_aktarma(B, base):
    P = Page(B, base, name='içe/dışa aktarma')
    try:
        files = {}
        for label, ext in (('Excel (.xlsx)', 'xlsx'), ('JSON', 'json'), ('CSV', 'csv')):
            P.pg.click('.m-export'); P.pg.wait_for_timeout(150)
            with P.pg.expect_download(timeout=20000) as dl:
                P.menu(label)
            d = dl.value
            path = OUT / f'modern_disa.{ext}'
            d.save_as(str(path)); files[ext] = path
            ok(f'dışa aktarma .{ext} indirildi', path.exists() and path.stat().st_size > 50 and d.suggested_filename.endswith('.' + ext), d.suggested_filename)
        ok('xlsx geçerli (zip, sheet1.xml)', zipfile.is_zipfile(files['xlsx']) and any(n.startswith('xl/worksheets/') for n in zipfile.ZipFile(files['xlsx']).namelist()))
        j = json.loads(files['json'].read_text(encoding='utf-8'))
        ok('json: sayfalar ve def kodu var', [s['name'] for s in j['sheets']][:3] == ['Sayfa1', 'Sayfa2', 'Arsiv'] and 'def Tutar' in j.get('code', ''), list(j.keys()))
        csv = files['csv'].read_bytes().decode('utf-8-sig', errors='replace')
        ok('csv: başlık satırı', 'Ürün' in csv.splitlines()[0], csv[:80])
        # yeniden içe aktar (json) — ön izlemeli
        P.js("(() => { app.wb.begin(); app.wb.patchCell(0, 1, 0, { v: 'Değişti', f: null }); app.wb.end(); })()")
        doc = P.js('app.docId'); before = P.book()
        with P.pg.expect_file_chooser() as fc:
            P.pg.click('.m-import')
        fc.value.set_files(str(files['json']))
        ok('içe aktarma: klasik ön izleme', P.has_preview(8000) and P.preview_is_classic())
        P.shot('ice_aktar')
        P.cancel(); eq('içe aktarma: Vazgeç → açık belge aynı', (P.js('app.docId'), P.book()), (doc, before))
        with P.pg.expect_file_chooser() as fc:
            P.pg.click('.m-import')
        fc.value.set_files(str(files['json']))
        P.has_preview(8000); P.accept()
        ok('içe aktarma: Onayla → ayrı belge olarak açıldı', P.js('app.docId') != doc and P.val('A2', 'Sayfa1') == 'Kalem' and 'def Tutar' in P.js('app.wb.code'))
        # xlsx içe aktarma
        with P.pg.expect_file_chooser() as fc:
            P.pg.click('.m-import')
        fc.value.set_files(str(files['xlsx']))
        ok('xlsx içe aktarma: ön izleme', P.has_preview(15000)); P.accept()
        eq('xlsx içe aktarma: formül korunur', P.fml('F2', 'Sayfa1'), 'D2*E2')
        ok('konsolda hata yok (içe/dışa aktarma)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t09_gorunum_tema_dar(B, base):
    P = Page(B, base, name='görünüm/tema')
    try:
        P.pg.click('.m-themebtn'); P.pg.wait_for_timeout(300)
        ok('koyu tema düğmesi', P.js("document.documentElement.classList.contains('dark')"))
        P.pg.click('.m-panelbtn'); P.pg.wait_for_timeout(300)
        P.click_cell('D2'); P.click_cell('D4', mods=['Control'])
        P.shot('koyu')
        P.pg.click('.m-themebtn'); P.pg.wait_for_timeout(200)
        ok('açık temaya dönüş', not P.js("document.documentElement.classList.contains('dark')"))
        P.watch = False   # klasik sayfanın konsolu bu testin konusu değil
        P.pg.click('.m-uisw-b[data-ui="klasik"]')
        P.pg.wait_for_url('**/klasik.html*', timeout=8000)
        ok('görünüm anahtarı klasiğe yönlendirir', 'klasik.html' in P.pg.url and P.js("localStorage.getItem('excello.ui')") == '"klasik"')
    finally:
        P.close()
    D = Page(B, base, w=820, hgt=1000, name='dar ekran')
    try:
        D.shot('dar')
        ow = D.js('document.documentElement.scrollWidth <= innerWidth + 1')
        ok('900px altı: sayfa yatay taşmıyor', ow)
        D.pg.click('.m-panelbtn'); D.pg.wait_for_timeout(350)
        ok('900px altı: panel çekmece (sabit, üstte)', D.js("getComputedStyle(document.querySelector('.xp-panel')).position") == 'fixed')
        D.shot('dar_panel')
        ok('konsolda hata yok (dar ekran)', not D.errors, D.errors)
    finally:
        D.close()


@test
def t10_sutuna_uygula(B, base):
    """Klasik formülü bütün sütuna tek seferde uygulama: teklif, sütun menüsü, çift tık, Ctrl+Enter, host.applyColumn,
    `=… to Sütun`, ilk hücredeki formülü seçilenlere, tek hücreyi çoklu seçime yapıştırma."""
    P = Page(B, base, name='sütuna uygula')
    title = lambda: P.js("(() => { const d = [...document.querySelectorAll('.dlg.xp-prevdlg')].pop(); return d ? d.querySelector('.dlg-title').textContent : ''; })()")
    offer = lambda: P.js("(() => { const o = document.querySelector('.m-offer'); return o ? o.textContent : null; })()")
    col_f = lambda c, r1, r2: [P.js(f'(() => {{ const x = app.wb.cell(app.wb.active, {r}, {c}); return x ? x.f : null; }})()') for r in range(r1, r2 + 1)]
    undo = lambda: (P.pg.keyboard.press('Escape'), P.pg.keyboard.press('Control+z'), P.pg.wait_for_timeout(250))
    try:
        # 1) Enter'dan sonra teklif (H = Net, boş sütun)
        P.click_cell('H5'); P.pg.keyboard.type('=D5*E5*2'); P.pg.keyboard.press('Enter'); P.pg.wait_for_timeout(250)
        t = offer()
        ok('teklif: göreli formülden sonra "Bütün sütuna uygula (14 satır)"', t and 'Bütün sütuna uygula (14 satır)' in t, t)
        ok('teklif düğmesi klavyeyle erişilebilir (button)', P.js("document.querySelector('.m-offer .m-offer-b').tagName") == 'BUTTON')
        before = P.book()
        P.pg.click('.m-offer .m-offer-b')
        ok('teklif → klasik ön izleme', P.has_preview() and P.preview_is_classic())
        ok('ön izleme başlığı: sütun + satır sayısı', 'H (Net) sütununda 13 satıra' in title(), title())
        P.cancel(); eq('teklif: Vazgeç → kitap aynı', P.book(), before)
        ok('teklif tıklanınca kapanır', offer() is None)
        # 2) sütun başlığı menüsü
        P.pg.click('.m-t thead th[data-col="7"] .m-th-t'); P.pg.wait_for_timeout(150)
        P.menu('Formülü bütün sütuna uygula')
        ok('sütun menüsü: ön izleme', P.has_preview()); P.accept()
        eq('sütun menüsü: formüller doğru kaydı (H2, H5, H15)', [P.fml('H2'), P.fml('H5'), P.fml('H15')], ['D2*E2*2', 'D5*E5*2', 'D15*E15*2'])
        eq('sütun menüsü: değer doğru (H2 = 120 × 12,5 × 2)', P.val('H2'), 3000)
        ok('sütun tamamen formül → hesaplanan sütun', P.js('app.table(0).cols.find(c => c.c === 7).computed'))
        undo()
        eq('tek Ctrl+Z hepsini geri alır, kaynak kalır', [P.fml('H2'), P.fml('H15'), P.fml('H5')], [None, None, 'D5*E5*2'])
        # 3) teklif çıkmaması gereken durumlar
        P.js('app.closeOffer()')
        for addr, f, why in (('G3', '=$D$3*2', 'tam sabit başvuru'), ('G4', '=TOPLA(D2:D15)', 'yalnız aralık'), ('G6', '=D$2*2', 'satırı sabit karışık başvuru')):
            P.click_cell(addr); P.bar(f)
            ok('teklif yok: ' + why, offer() is None, offer())
        P.click_cell('G7'); P.bar('=$D7*2')
        ok('teklif var: karışık başvuru ($D7)', offer() is not None)
        P.pg.keyboard.press('Alt+Enter')
        ok('teklif klavyeyle: Alt+Enter → ön izleme', P.has_preview()); P.cancel()
        P.click_cell('H5', button='right'); P.pg.wait_for_timeout(150)
        ok('hücre sağ tık menüsünde "Formülü bütün sütuna uygula"', P.js("[...document.querySelectorAll('.pop .menu .mi-t')].some(x => x.textContent === 'Formülü bütün sütuna uygula')"))
        P.pg.keyboard.press('Escape'); P.close_dialogs()
        P.click_cell('A3', button='right'); P.pg.wait_for_timeout(150)
        ok('formülsüz hücrede madde görünmez', not P.js("[...document.querySelectorAll('.pop .menu .mi-t')].some(x => x.textContent === 'Formülü bütün sütuna uygula')"))
        P.pg.keyboard.press('Escape'); P.close_dialogs()
        P.js('app.closeOffer()')
        P.click_cell('G8'); P.bar('=Sayfa2!B8*D8')
        ok('teklif var: başka sayfaya başvuru (Sayfa2!B8)', offer() is not None)
        P.js('app.closeOffer()')
        P.click_cell('F4'); P.bar('=D4*E4')
        ok('teklif yok: sütun zaten aynı kaydırılmış formülle dolu (Tutar)', offer() is None, offer())
        eq('başlık satırına uygulanmaz', P.js("app.colPlan(0, 0, 6, 'D1*2').error ? 1 : 0"), 1)
        P.js("(() => { const wb = app.wb; wb.begin(); const s = wb.addSheet('Tek'); const i = wb.sheets.indexOf(s); wb.patchCell(i, 0, 0, { v: 'Ad', f: null }); wb.patchCell(i, 0, 1, { v: 'Uzunluk', f: null }); wb.patchCell(i, 1, 0, { v: 'abc', f: null }); wb.active = i; wb.end(); })()")
        P.pg.wait_for_timeout(200)
        P.js("app.host.setCell(1, 1, '=UZUNLUK(A2)')"); P.pg.wait_for_timeout(150)
        ok('teklif yok: tek veri satırı', offer() is None and P.val('B2') == 3, [offer(), P.val('B2')])
        P.tab('Sayfa1')
        # 4) host.applyColumn + süzgeç (gizli satırlar SAYFA satırına göre dahil)
        P.js("(() => { app.vsCur.filters.push({ c: 8, op: '=', val: 'Aktif' }); app.render(); })()"); P.pg.wait_for_timeout(250)
        P.js("() => { window._rv = 'bekliyor'; app.host.applyColumn(1, 6, '=D2+1').then(v => window._rv = v); }")
        ok('host.applyColumn: ön izleme', P.has_preview())
        ok('süzgeç açıkken başlık gizli satırları söyler', 'gizli' in title() and 'dolu hücrenin üzerine' in title(), title())
        P.accept()
        eq('host.applyColumn → true', P.js('window._rv'), True)
        eq('süzülmüş görünümde bütün sayfa satırları yazıldı (G2, G3 gizli, G15)', [P.fml('G2'), P.fml('G3'), P.fml('G15')], ['D2+1', 'D3+1', 'D15+1'])
        P.js("(() => { app.vsCur.filters = []; app.vsCur.sort = { c: 3, dir: -1 }; app.render(); })()"); P.pg.wait_for_timeout(250)
        P.js("() => { window._rv = 'bekliyor'; app.host.applyColumn(4, 9, '=D5-D3').then(v => window._rv = v); }")
        ok('sıralı görünüm + 1. satırın üstüne çıkan başvuru: başlık atlanan satırı söyler', P.has_preview() and '1 satır atlanır' in title(), title()); P.accept()
        eq('bozuk formül yazılmaz, diğerleri kayar (J2 boş, J3 = D3-D1, J15)', [P.fml('J2'), P.fml('J3'), P.fml('J15')], [None, 'D3-D1', 'D15-D13'])
        P.js("() => { window._rv = 'bekliyor'; app.host.applyColumn(0, 9, '=D1').then(v => window._rv = v); }"); P.pg.wait_for_timeout(300)
        ok('host.applyColumn: başlık satırı → false, ön izleme yok', P.js('window._rv') is False and not P.pg.is_visible('.dlg.xp-prevdlg'), P.js('window._rv'))
        P.js("(() => { app.vsCur.sort = null; app.render(); })()"); P.pg.wait_for_timeout(250)
        # 5) Ctrl+Enter: hücre editörü (formül + değer) ve çubuk (formüllü sütun)
        P.js('app.closeOffer()')
        P.click_cell('H2'); P.pg.click(P.td(2, 7), modifiers=['Shift'])
        P.pg.keyboard.type('=D2*3'); P.pg.keyboard.press('Control+Enter')
        ok('Ctrl+Enter (formül, hesaplanan sütun → çubuk): ön izleme', P.has_preview()); P.accept()
        eq('Ctrl+Enter formülü etkin hücreye göre kaydırır', [P.fml('H2'), P.fml('H3')], ['D2*3', 'D3*3'])
        undo(); eq('Ctrl+Enter tek Ctrl+Z', [P.fml('H2'), P.fml('H3')], [None, None])
        P.click_cell('H2'); P.pg.click(P.td(2, 7), modifiers=['Shift'])
        P.pg.keyboard.type('=D2*3'); P.pg.keyboard.press('Control+Enter'); P.has_preview(); P.accept()
        P.click_cell('B2'); P.pg.click(P.td(2, 1), modifiers=['Shift'])
        P.pg.keyboard.type('Deneme'); P.pg.keyboard.press('Control+Enter')
        ok('Ctrl+Enter (değer): ön izleme', P.has_preview()); P.accept()
        eq('Ctrl+Enter değeri aynen yazar', [P.val('B2'), P.val('B3')], ['Deneme', 'Deneme'])
        P.click_cell('B8'); P.pg.click(P.td(8, 1), modifiers=['Shift'])
        P.pg.keyboard.type('=D8*2')
        ok('metin sütununda hücre editörü açık', P.js("!!document.querySelector('.m-cellinp')"))
        P.pg.keyboard.press('Control+Enter')
        ok('Ctrl+Enter (editör, formül): ön izleme', P.has_preview()); P.accept()
        eq('Ctrl+Enter editörden formülü kaydırır (B8, B9)', [P.fml('B8'), P.fml('B9')], ['D8*2', 'D9*2'])
        P.click_cell('G2'); P.pg.click(P.td(3, 6), modifiers=['Shift'])
        P.pg.keyboard.type('=D2*10'); P.pg.wait_for_timeout(100)
        ok('formüllü sütunda yazmak çubuğa gider', P.js("document.activeElement === document.querySelector('.xp-cinp')"))
        P.pg.keyboard.press('Control+Enter')
        ok('Ctrl+Enter (çubuk): ön izleme', P.has_preview()); P.accept()
        eq('Ctrl+Enter çubuktan 3 hücreye', [P.fml('G2'), P.fml('G3'), P.fml('G4')], ['D2*10', 'D3*10', 'D4*10'])
        P.click_cell('H4'); P.pg.keyboard.type('7'); P.pg.keyboard.press('Control+Enter'); P.pg.wait_for_timeout(250)
        ok('tek hücrede Ctrl+Enter = normal Enter (ön izleme yok)', P.val('H4') == 7 and not P.pg.is_visible('.dlg.xp-prevdlg'), P.val('H4'))
        P.click_cell('C2'); P.pg.click(P.td(2, 2), modifiers=['Shift'])
        n0 = P.book()
        P.pg.keyboard.type('12'); P.pg.keyboard.press('Control+Enter'); P.pg.wait_for_timeout(300)
        ok('Ctrl+Enter tarih sütununa sayı yazmaz (doğrulama)', not P.pg.is_visible('.dlg.xp-prevdlg') and P.book() == n0)
        # 6) doldurma tutamacına çift tık: son satıra kadar
        P.click_cell('H2')
        P.pg.dblclick('.m-t td.sel .m-handle')
        ok('tutamaç çift tık: ön izleme', P.has_preview()); P.accept()
        eq('çift tık son satıra kadar doldurdu (H10, H15)', [P.fml('H10'), P.fml('H15')], ['D10*3', 'D15*3'])
        ok('çift tıktan sonra hücre editörü açılmadı', not P.js("!!document.querySelector('.m-cellinp')"))
        # 7) yeni kayıt: formül kendiliğinden devam eder
        P.pg.keyboard.press('Escape'); P.js('app.closeOffer()'); P.pg.wait_for_timeout(100)
        try:
            P.pg.click('.m-addrow', timeout=5000)
        except Exception as e:
            ok('yeni kayıt düğmesine tıklanabilir', False, str(e)[-600:]); raise
        P.pg.wait_for_timeout(250)
        P.pg.fill('.dlg .m-form input.inp >> nth=0', 'Yeni ürün')
        P.pg.locator('.dlg .dlg-foot .btn.primary', has_text='Ekle').click(); P.has_preview(); P.accept()
        eq('yeni satırda formül devam eder (H16 = D16*3)', P.fml('H16'), 'D16*3')
        # 8) `=formül to Sütun`
        P.click_cell('B5'); P.bar('=D2*E2 to Net')
        ok('`to Net`: ön izleme, başlık sütun + satır', P.has_preview() and 'H (Net) sütununda' in title() and 'satıra formül' in title(), title()); P.accept()
        eq('`to Net`: kaydırılmış formüller (H3, H16)', [P.fml('H3'), P.fml('H16')], ['D3*E3', 'D16*E16'])
        ok('`to` etkin hücreye formül yazmadı', P.fml('B5') is None)
        P.bar('=D2*2 to Yeni_Ad')
        ok('`to Yeni_Ad`: ön izleme', P.has_preview()); P.accept()
        ok('`to Yeni_Ad`: tablonun sağına başlıklı yeni sütun', 'Yeni Ad' in P.grid('Sayfa1')[0], P.grid('Sayfa1')[0])
        n0 = P.book(); P.bar('=D2 to ???')
        ok('`to` hatalı sütun: ön izleme yok, kitap aynı', not P.pg.is_visible('.dlg.xp-prevdlg') and P.book() == n0)
        P.js('app.closeOffer()')
        P.pg.keyboard.press('Escape'); P.pg.wait_for_timeout(150)   # hatalı `to` sonrası açık kalan blok alanını kapat (tabloyu örter)
        P.click_cell('B6'); P.pg.keyboard.type('=D2*5 to Net rows 3:4'); P.pg.keyboard.press('Enter')
        ok('editörde `to`: ön izleme', P.has_preview()); P.cancel()
        ok('editörde `to` Vazgeç: hücreye metin yazılmadı', P.fml('B6') is None and P.val('B6') != '=D2*5 to Net rows 3:4')
        # 9) ilk hücredeki formülü seçilenlere + tek hücreyi çoklu seçime yapıştır
        P.js("app.host.setCell(1, 9, '=D2*100')"); P.js('app.closeOffer()')
        P.click_cell('J2'); P.click_cell('J6', mods=['Control']); P.click_cell('J8', mods=['Control'])
        P.click_cell('J8', button='right'); P.pg.wait_for_timeout(150)
        P.menu('İlk hücredeki formülü seçilenlere uygula')
        ok('ilk hücredeki formül: ön izleme', P.has_preview()); P.accept()
        eq('ilk hücredeki formül seçilenlere kaydı (J6, J8)', [P.fml('J6'), P.fml('J8'), P.fml('J7')], ['D6*100', 'D8*100', 'D7-D5'])
        P.pg.keyboard.press('Escape'); P.click_cell('J2'); P.pg.keyboard.press('Control+c'); P.pg.wait_for_timeout(100)
        P.click_cell('J10'); P.pg.click(P.td(11, 9), modifiers=['Shift']); P.pg.keyboard.press('Control+v'); P.pg.wait_for_timeout(300)
        eq('tek hücre çoklu seçime yapıştırılır, formül her hücreye göre kayar', [P.fml('J10'), P.fml('J11'), P.fml('J12')], ['D10*100', 'D11*100', 'D12*100'])
        P.click_cell('A2'); P.pg.keyboard.press('Control+c'); P.pg.wait_for_timeout(100)
        P.click_cell('A10'); P.pg.click(P.td(10, 0), modifiers=['Control'])
        P.click_cell('A13', mods=['Control']); P.pg.keyboard.press('Control+v'); P.pg.wait_for_timeout(300)
        eq('tek değer Ctrl ile seçilmiş parçalara da gider', [P.val('A10'), P.val('A11'), P.val('A13')], ['Kalem', 'Kalem', 'Kalem'])
        # 10) liste dışı görünüm: teklif yok
        P.pg.locator('.m-views .m-view', has_text='Kartlar').click(); P.pg.wait_for_timeout(250)
        P.js("app.host.setCell(1, 6, '=D2*9')"); P.pg.wait_for_timeout(150)
        ok('Kartlar görünümünde teklif çıkmaz', offer() is None)
        P.pg.locator('.m-views .m-view', has_text='Liste').click(); P.pg.wait_for_timeout(250)
        # 11) büyük tablo: tek begin/end, tek geri alma adımı
        P.js("(() => { const wb = app.wb; wb.begin(); const s = wb.addSheet('Büyük'); const i = wb.sheets.indexOf(s); wb.patchCell(i, 0, 0, { v: 'N', f: null }); wb.patchCell(i, 0, 1, { v: 'İki kat', f: null }); for (let r = 1; r <= 3000; r++) wb.patchCell(i, r, 0, { v: r, f: null }); wb.active = i; wb.end(); })()")
        P.pg.wait_for_timeout(300)
        u0 = P.js('app.wb.undoS.length')
        t0 = time.time()
        P.js("() => { window._rv = 'bekliyor'; app.host.applyColumn(1, 1, '=A2*2').then(v => window._rv = v); }")
        ok('büyük tablo: ön izleme', P.has_preview(15000)); P.accept()
        ok('büyük tablo: 3000 satır, tek geri alma adımı, makul süre', P.fml('B3001') == 'A3001*2' and P.val('B3001') == 6000 and P.js('app.wb.undoS.length') == u0 + 1 and time.time() - t0 < 20, [P.fml('B3001'), P.js('app.wb.undoS.length') - u0, round(time.time() - t0, 1)])
        P.shot('sutuna_uygula')
        ok('konsolda hata yok (sütuna uygula)', not P.errors, P.errors)
    finally:
        P.close()


# ================================================================ çalıştırıcı
def _png(w, h, rgb=(220, 60, 40)):
    """Düz renkli gerçek bir PNG (ek kitaplık gerekmez)."""
    import struct, zlib
    raw = (b'\x00' + bytes(rgb) * w) * h
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')


@test
def t11_cubuk_cok_satir(B, base):
    """Çok satırlı, kendiliğinden büyüyen komut çubuğu: büyüme / küçülme, Shift+Enter, Alt+Enter, Enter çalıştırma, renkli katman,
    geçmişte ↑ / ↓ yalnız ilk / son satırda, Geçmiş sekmesinde çok satır."""
    P = Page(B, base, name='çok satırlı çubuk')
    BH = "document.querySelector('.xp-cinp').getBoundingClientRect().height"
    LONG = 'list Ürün, Adet, Fiyat, Tutar if Adet > 5 and Tutar > 100 and Fiyat > 1 and Adet < 100000 and Tutar < 100000000 and Fiyat < 100000000 and Adet != 123456 and Tutar != 654321 and Fiyat != 111111 sort Tutar desc'
    hist_t = lambda: P.js('XP.state.hist.length ? XP.state.hist[0].t : 0')
    try:
        eq('çubuk öğesi textarea (blok şeridi için tagName INPUT)', P.js("[document.querySelector('.xp-cinp').nodeName, document.querySelector('.xp-cinp').tagName]"), ['TEXTAREA', 'INPUT'])
        eq('tek satır yüksekliği 34 px', P.js(BH), 34)
        P.pg.click('.xp-cinp'); P.pg.keyboard.press('Control+a'); P.pg.keyboard.press('Delete')
        P.pg.keyboard.type(LONG, delay=1); P.pg.wait_for_timeout(450)
        h1 = P.js(BH); ok('uzun metinde çubuk büyür', h1 >= 54, h1)
        lay = P.js("""(() => { const c = document.querySelector('.m-cmd').getBoundingClientRect(), b = document.querySelector('.m-body').getBoundingClientRect(), i = document.querySelector('.xp-cinp').getBoundingClientRect(),
            x = document.querySelector('.xb-root.xb-show'); return [Math.round(b.top - c.bottom) >= 0, i.bottom <= c.bottom, x ? Math.round(x.getBoundingClientRect().top - i.bottom) >= 0 : null, document.documentElement.scrollHeight <= innerHeight + 1]; })()""")
        eq('yerleşim: gövde çubuğun altında, çubuk kutusunun içinde, blok alanı altında, sayfa taşmıyor', lay, [True, True, True, True])
        ov = P.js("""(() => { const i = document.querySelector('.xp-cinp'), o = document.querySelector('.xp-cov'); return [document.querySelector('.xp-cin').classList.contains('hl'), Math.abs(o.scrollHeight - i.scrollHeight) <= 2, o.textContent.replace(/\\u200b/g, '') === i.value]; })()""")
        eq('renkli katman girdiyle aynı satırlara sarar', ov, [True, True, True])
        P.shot('cubuk_uzun')
        n0 = P.js('XP.state.hist.length')
        P.pg.keyboard.press('Shift+Enter'); P.pg.keyboard.type('-> color green', delay=1); P.pg.keyboard.press('Alt+Enter'); P.pg.keyboard.type('x', delay=1); P.pg.wait_for_timeout(250)
        v = P.js("document.querySelector('.xp-cinp').value")
        ok('Shift+Enter ve Alt+Enter satır ekler', v.endswith('desc\n-> color green\nx'), repr(v[-30:]))
        eq('satır eklemek komutu çalıştırmaz', [P.js('XP.state.hist.length'), P.pg.locator('.dlg-back').count()], [n0, 0])
        ok('satır eklenince büyür', P.js(BH) > h1, P.js(BH))
        for _ in range(9):
            P.pg.keyboard.press('Shift+Enter')
        P.pg.wait_for_timeout(250)
        eq('en çok 6 satır, sonra kaydırma', [P.js(BH), P.js("getComputedStyle(document.querySelector('.xp-cinp')).overflowY")], [134, 'auto'])
        eq('renkli katman kaydırmayı izler', P.js("(() => { const i = document.querySelector('.xp-cinp'), o = document.querySelector('.xp-cov'); return !document.querySelector('.xp-cin').classList.contains('hl') || Math.abs(o.scrollTop - i.scrollTop) <= 1; })()"), True)
        P.pg.keyboard.press('Control+a'); P.pg.keyboard.type('ab', delay=1); P.pg.wait_for_timeout(250)
        eq('kısalınca tek satıra döner', P.js(BH), 34)
        # basit bir komut (geçmişte ikinci girdi olsun)
        P.pg.keyboard.press('Control+a'); P.pg.keyboard.type('color yellow if Adet > 100', delay=1); P.pg.wait_for_timeout(200)
        if P.pg.is_visible('.xp-ac.show'):
            P.pg.keyboard.press('Escape')
        t0 = hist_t(); P.pg.keyboard.press('Enter')
        if P.has_preview(4000):
            P.accept()
        P.pg.wait_for_function('t => XP.state.hist[0] && XP.state.hist[0].t > t', arg=t0, timeout=8000)
        # çok satırlı komut: Enter çalıştırır
        P.pg.click('.xp-cinp'); P.pg.keyboard.press('Control+a'); P.pg.keyboard.press('Delete')
        P.pg.keyboard.type('list Ürün choose 1,3', delay=2); P.pg.keyboard.press('Shift+Enter'); P.pg.keyboard.type('set P1 name GEREKLİ', delay=2); P.pg.wait_for_timeout(300)
        if P.pg.is_visible('.xp-ac.show'):
            P.pg.keyboard.press('Escape')
        t0 = hist_t(); P.pg.keyboard.press('Enter')
        ok('çok satırlı komut ön izlemeye gelir', P.has_preview())
        P.accept(); P.pg.wait_for_function('t => XP.state.hist[0] && XP.state.hist[0].t > t', arg=t0, timeout=8000); P.pg.wait_for_timeout(250)
        hst = P.js('XP.state.hist[0]')
        eq('çok satırlı komut çalıştı ve geçmişte satırlarıyla durur', [hst['ok'], hst['line']], [True, 'list Ürün choose 1,3\nset P1 name GEREKLİ'])
        eq('komutun sonucu', [P.val('P1'), P.val('P2'), P.val('P3')], ['GEREKLİ', 'Kalem', 'Çanta'])
        eq('çalıştıktan sonra çubuk tek satır', P.js(BH), 34)
        # geçmiş: ↑ son komutu getirir; çok satırlı metinde ↑ yalnız ilk satırdayken daha eskiye gider
        P.pg.click('.xp-cinp'); P.pg.keyboard.press('Control+a'); P.pg.keyboard.press('Delete'); P.pg.wait_for_timeout(100)
        P.pg.keyboard.press('ArrowUp'); P.pg.wait_for_timeout(120)
        eq('↑ son (çok satırlı) komutu getirir', P.js("document.querySelector('.xp-cinp').value"), 'list Ürün choose 1,3\nset P1 name GEREKLİ')
        ok('çok satırlı geçmiş girdisinde çubuk büyür', P.js(BH) >= 54, P.js(BH))
        P.pg.keyboard.press('ArrowUp'); P.pg.wait_for_timeout(120)
        eq('imleç son satırdayken ↑ satırlar arasında gezer (geçmiş değişmez)', P.js("[document.querySelector('.xp-cinp').value.includes('GEREKLİ'), document.querySelector('.xp-cinp').selectionStart <= 20]"), [True, True])
        P.pg.keyboard.press('ArrowUp'); P.pg.wait_for_timeout(120)
        eq('imleç ilk satırdayken ↑ daha eski komuta gider', P.js("document.querySelector('.xp-cinp').value"), 'color yellow if Adet > 100')
        P.pg.keyboard.press('ArrowDown'); P.pg.wait_for_timeout(120)
        eq('↓ yeniye döner', P.js("document.querySelector('.xp-cinp').value"), 'list Ürün choose 1,3\nset P1 name GEREKLİ')
        P.pg.keyboard.press('Escape'); P.pg.wait_for_timeout(150); P.pg.keyboard.press('Escape'); P.pg.wait_for_timeout(150)
        # Geçmiş sekmesi
        P.js("app.panel.open('hist')"); P.pg.wait_for_timeout(350)
        hi = P.js("(() => { const c = [...document.querySelectorAll('.xp-hitem .xp-hmain code')].find(x => x.textContent.includes('GEREKLİ')); if (!c) return null; const cs = getComputedStyle(c); return [c.textContent, cs.whiteSpace, c.getBoundingClientRect().height > parseFloat(cs.lineHeight) * 1.6]; })()")
        eq('Geçmiş sekmesi komutu kesmeden, çok satırlı gösterir', hi, ['list Ürün choose 1,3\nset P1 name GEREKLİ', 'pre-wrap', True])
        P.js("app.panel.close()")
    finally:
        P.close()


@test
def t12_gorseller(B, base):
    """Görseller modern görünümde: bırakma / yapıştırma / düğme ile ekleme (önce ön izleme), şeritte görünme, boyut değiştirme, silme, geri alma,
    büyük görselin küçültülmesi, dar ekran + koyu tema."""
    import base64
    P = Page(B, base, name='görseller')
    b64 = base64.b64encode(_png(200, 100)).decode()
    pics = lambda: P.js("(app.wb.sheet.images || []).map(x => ({ row: x.row, col: x.col, w: x.w || null, h: x.h || null, alt: x.alt || '' }))")
    DROP = """([b64, sel, name]) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const dt = new DataTransfer(); dt.items.add(new File([u], name, { type: 'image/png' })); const t = document.querySelector(sel);
        t.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); t.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }"""
    try:
        eq('başlangıçta görsel şeridi yok', P.pg.locator('.m-pics').count(), 0)
        # 1) hücreye bırak: önce ön izleme, onaylanmadan eklenmez
        P.js(DROP, [b64, P.td(3, 1), 'logo.png'])
        ok('bırakılan görsel için ön izleme açılır', P.has_preview())
        eq('ön izlemede görselin kendisi + hedef hücre, model henüz değişmedi', [P.pg.locator('.dlg.xp-picdlg .xp-picprev-i img').count(), 'B4' in P.js("document.querySelector('.dlg.xp-picdlg').textContent"), len(pics())], [1, True, 0])
        P.shot('gorsel_onizleme')
        P.cancel(); eq('Vazgeç: eklenmez', len(pics()), 0)
        P.js(DROP, [b64, P.td(3, 1), 'logo.png']); ok('yeniden ön izleme', P.has_preview()); P.accept()
        eq('Onayla: bırakılan hücreye eklendi', pics(), [{'row': 3, 'col': 1, 'w': None, 'h': None, 'alt': 'logo.png'}])
        eq('aynı komut yolundan geçti (geçmiş)', P.js('XP.state.hist[0].line'), 'add pic to B4')
        P.pg.wait_for_selector('.m-pics .m-pic')
        card = P.js("(() => { const f = document.querySelector('.m-pics .m-pic'); const r = f.querySelector('img').getBoundingClientRect(); return [document.querySelectorAll('.m-pics .m-pic').length, f.querySelector('.m-pic-cell').textContent, f.querySelector('.m-pic-size').textContent, r.width > 20 && r.height > 20]; })()")
        eq('görsel listenin altındaki şeritte görünür (hücresi, boyutu, küçük resmi)', card, [1, 'B4', 'Hücreye sığar', True])
        # 2) boyut: + / − / yazarak
        P.pg.click('.m-pics .m-pic-plus'); P.pg.wait_for_timeout(300)
        eq('+ büyütür (oran korunur)', [pics()[0]['w'], pics()[0]['h'], P.js("document.querySelector('.m-pics .m-pic-size').textContent")], [250, 125, '250 × 125 px'])
        P.pg.click('.m-pics .m-pic-minus'); P.pg.wait_for_timeout(300)
        eq('− küçültür', [pics()[0]['w'], pics()[0]['h']], [200, 100])
        P.pg.click('.m-pics .m-pic-size'); P.pg.wait_for_selector('.dlg .inp'); P.pg.fill('.dlg .inp', '120 x 90'); P.pg.keyboard.press('Enter'); P.pg.wait_for_timeout(300)
        eq('boyut yazarak değişir', [pics()[0]['w'], pics()[0]['h']], [120, 90])
        P.pg.keyboard.press('Control+z'); P.pg.wait_for_timeout(300)
        eq('boyut değişikliği geri alınır', [pics()[0]['w'], pics()[0]['h']], [200, 100])
        # 3) panodan yapıştırma (etkin hücreye) + büyük görsel küçültülür ve söylenir
        P.click_cell('C6')
        big = base64.b64encode(_png(3200, 800, (240, 200, 40))).decode()
        P.js("""b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
            const dt = new DataTransfer(); dt.items.add(new File([u], 'image.png', { type: 'image/png' }));
            document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""", big)
        ok('yapıştırılan görsel için ön izleme', P.has_preview())
        ok('ön izleme küçültmeyi söyler', 'küçültüldü' in P.js("document.querySelector('.dlg.xp-picdlg').textContent"), P.js("document.querySelector('.dlg.xp-picdlg').textContent"))
        P.accept()
        p = pics(); eq('yapıştırılan görsel etkin hücrede', [len(p), p[1]['row'], p[1]['col']], [2, 5, 2])
        eq('uzun kenar 1600 px', P.js("new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = app.wb.sheet.images[1].data; })"), [1600, 400])
        ok('ileti küçültmeyi söyler', 'küçültüldü' in P.js('XP.state.hist[0].msg'), P.js('XP.state.hist[0].msg'))
        # 4) araç çubuğundaki "Görsel" düğmesi (dosya penceresi)
        f = OUT / 'modern_test_gorsel.png'; f.write_bytes(_png(60, 60, (40, 90, 220)))
        P.click_cell('D8')
        with P.pg.expect_file_chooser() as fc:
            P.pg.click('.m-actions .m-picbtn')
        fc.value.set_files(str(f))
        ok('düğmeyle eklemede de ön izleme', P.has_preview()); P.accept()
        p = pics(); eq('düğmeyle eklenen görsel etkin hücrede', [len(p), p[2]['row'], p[2]['col']], [3, 7, 3])
        eq('şeritte üç görsel', P.pg.locator('.m-pics .m-pic').count(), 3)
        P.pg.locator('.m-pics').scroll_into_view_if_needed(); P.pg.wait_for_timeout(200); P.shot('gorseller')
        # 5) büyük gösterim + silme + geri alma
        P.pg.locator('.m-pics .m-pic-thumb').first.click(); P.pg.wait_for_selector('.dlg.m-picdlg img'); P.close_dialogs()
        P.pg.locator('.m-pics .m-pic-del').first.click(); P.pg.wait_for_selector('.dlg .dlg-foot .btn.primary')
        P.pg.locator('.dlg .dlg-foot .btn.primary', has_text='Sil').click(); P.pg.wait_for_timeout(350)
        eq('silinir (model + şerit)', [len(pics()), P.pg.locator('.m-pics .m-pic').count(), pics()[0]['row']], [2, 2, 5])
        P.pg.keyboard.press('Control+z'); P.pg.wait_for_timeout(350)
        eq('silme geri alınır', [len(pics()), P.pg.locator('.m-pics .m-pic').count()], [3, 3])
        # görsel sayfaya bağlıdır: başka sayfada şerit yok
        P.tab('Sayfa2'); eq('başka sayfada şerit görünmez', P.pg.locator('.m-pics').count(), 0); P.tab('Sayfa1')
        eq('geri dönünce yine görünür', P.pg.locator('.m-pics .m-pic').count(), 3)
        # asistan sekmesi açıkken bırakılan görsel asistana gider (tabloya eklenmez)
        if P.js('!!window.XAI'):
            P.js("app.panel.open('ai')"); P.pg.wait_for_timeout(400)
            P.js(DROP, [b64, P.td(3, 1), 'asistan.png']); P.pg.wait_for_timeout(700)
            eq('asistan açıkken görsel tabloya eklenmez, asistana gider', [len(pics()), P.pg.locator('.dlg.xp-picdlg').count(), P.pg.locator('.xai-thumb').count()], [3, 0, 1])
            P.js("app.panel.close()"); P.pg.wait_for_timeout(200)
        # 6) dar ekran + koyu tema
        P.pg.set_viewport_size({'width': 760, 'height': 900}); P.js("document.documentElement.classList.add('dark')"); P.pg.wait_for_timeout(350)
        P.pg.locator('.m-pics').scroll_into_view_if_needed(); P.pg.wait_for_timeout(200)
        fit = P.js("(() => { const g = document.querySelector('.m-pics').getBoundingClientRect(); return [g.right <= innerWidth + 1, [...document.querySelectorAll('.m-pics .m-pic')].every(f => { const r = f.getBoundingClientRect(); return r.left >= g.left - 1 && r.right <= g.right + 1; }), document.documentElement.scrollWidth <= innerWidth + 1]; })()")
        eq('dar ekranda şerit taşmaz', fit, [True, True, True])
        P.shot('gorseller_dar_koyu')
        P.pg.click('.xp-cinp'); P.pg.keyboard.type('list Ürün, Adet, Tutar if Adet > 5 and Tutar > 100 sort Tutar desc top 3', delay=1); P.pg.wait_for_timeout(450)
        ok('dar ekranda çubuk satır sarar', P.js("document.querySelector('.xp-cinp').getBoundingClientRect().height") >= 54)
        P.shot('cubuk_dar_koyu')
    finally:
        P.close()


FXAC = """() => { const b = document.querySelector('body > .fxac'); if (!b) return null; const it = [...b.querySelectorAll('.fxac-i')];
  return { n: it.length, labels: it.map(e => e.querySelector('.fxac-l b').textContent), tags: it.map(e => { const t = e.querySelector('.fxac-l em'); return t ? t.textContent : ''; }),
           sig: b.querySelector('.fxac-sig code') ? b.querySelector('.fxac-sig code').textContent : null }; }"""


@test
def t_formul_yardimcisi(B, base):
    P = Page(B, base, name='formül yardımcısı')
    st = lambda w=120: (P.pg.wait_for_timeout(w), P.js(FXAC))[1]
    try:
        # formül çubuğu (.xp-cinp): = ile hemen, ( sonrası sütunlar yeriyle, Tab seçer, tabloda sütun vurgusu
        P.click_cell('G5')
        P.pg.click('.xp-cinp'); P.pg.keyboard.press('Control+a'); P.pg.keyboard.press('Delete')
        P.pg.keyboard.type('=', delay=8); s = st()
        ok('çubuk: = yazınca liste hemen açılır', s and s['labels'][0] == 'TOPLA', s)
        P.pg.keyboard.type('TOPLA(Tu', delay=8); s = st()
        eq('çubuk: Tutar sütunu yeriyle', s and [s['labels'][0], s['tags'][0], s['sig']], ['Tutar', '→ F2:F15', 'TOPLA(sayılar; …)'])
        ok('çubuk: seçili sütun tabloda vurgulanır (başlık + hücreler)', P.js("document.querySelectorAll('.m-t td.m-mk[data-c=\"5\"]').length >= 5 && !!document.querySelector('.m-t thead th.m-mk')"))
        P.pg.keyboard.press('Tab'); P.pg.wait_for_timeout(80)
        eq('çubuk: Tab sütun aralığını ekler', P.js("document.querySelector('.xp-cinp').value"), '=TOPLA(F2:F15')
        ok('çubuk: seçimden sonra vurgu kalkar', P.js("document.querySelectorAll('.m-t .m-mk').length") == 0)
        P.pg.keyboard.type(';', delay=8); s = st()
        ok('çubuk: ; sonrası yeniden açılır', s and s['n'] > 0, s)
        P.pg.keyboard.press('Escape'); s = st()
        ok('çubuk: Esc listeyi kapatır, metin kalır', s is None and P.js("document.querySelector('.xp-cinp').value") == '=TOPLA(F2:F15;', s)
        P.pg.keyboard.press('Backspace'); P.pg.keyboard.type(')', delay=8); P.pg.keyboard.press('Enter'); P.pg.wait_for_timeout(300)
        eq('çubuk: Enter formülü yazar', P.fml('G5'), 'SUM(F2:F15)')
        # komut yazarken formül listesi çıkmaz (komutun kendi tamamlaması)
        P.pg.click('.xp-cinp'); P.pg.keyboard.press('Control+a'); P.pg.keyboard.type('list Ad', delay=8)
        ok('çubuk: komutta formül listesi yok', st() is None)
        P.pg.keyboard.press('Escape'); P.pg.keyboard.press('Escape'); P.pg.wait_for_timeout(150)
        # hücre düzenleyicisi: ilk tuş = ile hemen açılır
        P.click_cell('G7'); P.pg.keyboard.type('=', delay=8); s = st()
        ok('hücre: = ile hemen açılır', s and s['n'] > 0, s)
        P.pg.keyboard.type('dus', delay=8); s = st()
        ok('hücre: i/ı/ü duyarsız (dus → DÜŞEYARA)', s and s['labels'][0] == 'DÜŞEYARA', s)
        P.pg.keyboard.press('Escape'); P.pg.keyboard.press('Escape'); P.pg.wait_for_timeout(150)
        # blok şeridi vurgusu: komut parçasının tablodaki karşılığı hücre sınıfıyla
        P.pg.click('.xp-cinp'); P.pg.keyboard.press('Control+a'); P.pg.keyboard.type('list Ürün, Tutar if Tutar > 2000', delay=3)
        P.pg.wait_for_function("document.querySelectorAll('.m-t td.m-mk').length > 0", timeout=6000)
        ok('blok vurgusu: Tutar sütunu hücreleri işaretli', P.js("document.querySelectorAll('.m-t td.m-mk[data-c=\"5\"]').length >= 5"))
        P.pg.keyboard.press('Escape'); P.pg.wait_for_timeout(250)
        eq('blok vurgusu: Esc kaldırır', P.js("document.querySelectorAll('.m-t .m-mk').length"), 0)
        P.pg.keyboard.press('Escape')
        P.shot('formul_yardimcisi')
    finally:
        P.close()


AC_LABELS = "(() => { const x = [...document.querySelectorAll('.xp-ac.show')].pop(); return x ? [...x.querySelectorAll('.xp-ac-i b')].map(b => b.textContent) : []; })()"
INFO_OPEN = "[...document.querySelectorAll('.dlg-back')].filter(d => d.querySelector('.xi-dlg') && !d.classList.contains('hidden')).length"


@test
def t_bilgi_tamamlama(B, base):
    P = Page(B, base, name='bilgi / tamamlama')
    pg = P.pg
    try:
        # Bilgi (?): aç, ara, önce → sonra, Dene → Vazgeç / Uygula
        pg.click('.m-infobtn'); pg.wait_for_selector('.xi-dlg .xi-e'); pg.wait_for_timeout(150)
        ok('Bilgi: düğmeyle açılır, arama kutusu odakta', P.js("document.activeElement === document.querySelector('.xi-q')"))
        pg.keyboard.type('renk', delay=10); pg.wait_for_timeout(300)
        eq('Bilgi: "renk" → ilk girdi color', pg.locator('.xi-e').first.get_attribute('data-id'), 'w-color')
        e = pg.locator('.xi-e[data-id="w-color"]')
        try:
            e.locator('.xi-ba td.xi-ch').first.wait_for(timeout=8000); filled = True
        except Exception:
            filled = False
        ok('Bilgi: örnek çalıştı, önce → sonra tablosu (değişen hücre işaretli)', filled and e.locator('.xi-ba .xi-side').count() == 2)
        snap = P.book()
        e.locator('[data-act=try]').click()
        ok('Bilgi Dene: ön izleme açılır', P.has_preview())
        P.cancel(key=False)
        ok('Bilgi Dene → Vazgeç: tablo değişmez, Bilgi geri gelir', P.book() == snap and P.js(INFO_OPEN) == 1)
        pg.locator('.xi-e[data-id="w-color"] [data-act=try]').click()
        ok('Bilgi Dene (2): ön izleme', P.has_preview()); P.accept(key=False)
        ok('Bilgi Dene → Uygula: tablo değişir, Bilgi kapanır', P.book() != snap and P.js(INFO_OPEN) == 0)
        # F1: imleçteki sözcük
        pg.click('.xp-cinp'); pg.keyboard.press('Control+a'); pg.keyboard.press('Delete'); pg.keyboard.type('list Ürün sort Fiyat', delay=5)
        for _ in range(8):
            pg.keyboard.press('ArrowLeft')
        pg.keyboard.press('F1')
        try:
            pg.wait_for_selector('.xi-e.xi-focus', timeout=4000); fid = P.js("document.querySelector('.xi-e.xi-focus').dataset.id")
        except Exception:
            fid = None
        eq('F1: imleçteki sözcüğün (sort) girdisi', fid, 'w-sort')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
        ok('Esc Bilgi\'yi kapatır, odak çubuğa döner', P.js(INFO_OPEN) == 0 and P.js("document.activeElement === document.querySelector('.xp-cinp')"))
        # çubuk tamamlama
        pg.keyboard.press('Control+a'); pg.keyboard.press('Delete'); pg.keyboard.type('look', delay=15); pg.wait_for_timeout(200)
        ok('çubuk: look → lookup', 'lookup' in P.js(AC_LABELS), P.js(AC_LABELS))
        pg.keyboard.press('Tab'); pg.wait_for_timeout(100)
        eq('çubuk: Tab seçer', P.js("document.querySelector('.xp-cinp').value"), 'lookup')
        pg.keyboard.press('Control+a'); pg.keyboard.press('Delete'); pg.keyboard.type('list Ürün color ', delay=15); pg.wait_for_timeout(200)
        labs = P.js(AC_LABELS)
        ok('çubuk: color sonrası yalnız renkler', 'red' in labs and 'green' in labs and 'list' not in labs, labs)
        pg.keyboard.press('Control+a'); pg.keyboard.press('Delete'); pg.keyboard.type('lookup Ürün in Sayfa2 ', delay=15); pg.wait_for_timeout(200)
        ok('çubuk: in Sayfa2 sonrası o sayfanın başlıkları', P.js(AC_LABELS)[:3] == ['Ürün', 'Fiyat', 'Kategori'], P.js(AC_LABELS))
        pg.keyboard.press('Control+a'); pg.keyboard.press('Delete'); pg.keyboard.type('list Ürün to K', delay=15); pg.wait_for_timeout(250)
        eq('çubuk: `to K` sonrası liste yok (blok şeridi örtülmez)', P.js(AC_LABELS), [])
        pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        # def kod kutusu tamamlama
        pg.click('.m-panelbtn'); pg.wait_for_timeout(300)
        pg.click('.xp-tab[data-tab="funcs"]'); pg.wait_for_timeout(300)
        pg.click('.xp-ta'); pg.keyboard.press('Control+End'); pg.keyboard.press('Enter')
        last = lambda: P.js("document.querySelector('.xp-ta').value.split('\\n').pop()")
        pg.keyboard.type('def Yeni(Ad', delay=15); pg.wait_for_timeout(150)
        eq('def kutusu: Ad → Adet', P.js(AC_LABELS)[:1], ['Adet'])
        pg.keyboard.press('Tab'); pg.keyboard.type('): ret', delay=15); pg.wait_for_timeout(150)
        eq('def kutusu: ret → return', P.js(AC_LABELS)[:1], ['return'])
        pg.keyboard.press('Tab'); pg.keyboard.type('Ürün.up', delay=15); pg.wait_for_timeout(150)
        eq('def kutusu: .up → upper', P.js(AC_LABELS)[:1], ['upper'])
        pg.keyboard.press('Tab'); pg.wait_for_timeout(80)
        eq('def kutusu: satır', last(), 'def Yeni(Adet): return Ürün.upper()')
        pg.keyboard.press('Enter'); pg.wait_for_timeout(80)
        ok('def kutusu: Enter (↑↓ yokken) yeni satır açar', P.js("document.querySelector('.xp-ta').value.endsWith('upper()\\n')"), repr(last()))
        P.js("document.activeElement.blur()"); pg.wait_for_timeout(200)
        ok('konsolda hata yok (bilgi / tamamlama)', not P.errors, P.errors)
    finally:
        P.close()


XB_ST = """(() => { const R = x => { if (!x) return null; const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  const ac = [...document.querySelectorAll('.xp-ac.show')].pop();
  return { strip: R(document.querySelector('.xb-root.xb-float.xb-show')), ac: R(ac), vw: innerWidth, vh: innerHeight }; })()"""


def _overlap(p, q):
    return bool(p and q and p[0] < q[2] - 1 and q[0] < p[2] - 1 and p[1] < q[3] - 1 and q[1] < p[3] - 1)


@test
def t_serit_odak(B, base):
    """def kutusundan tabloya tıklama · öneri listeleri blok şeridini örtmez (1400 + 390) · Bilgi çipleri / pic küçük resmi."""
    P = Page(B, base, name='şerit / odak')
    pg = P.pg
    try:
        # def kod kutusu odaktayken tabloya tıklama: şerit kapanır, metin korunur, odak kutudan çıkar
        pg.click('.m-panelbtn'); pg.wait_for_timeout(300)
        pg.click('.xp-tab[data-tab="funcs"]'); pg.wait_for_timeout(300)
        pg.click('.xp-ta'); pg.keyboard.press('Control+End'); pg.keyboard.press('Enter')
        pg.keyboard.type('def Yeni(Adet): return Ad', delay=8); pg.wait_for_timeout(300)
        s = P.js(XB_ST)
        ok('def: şerit + liste açık, liste şeridi örtmez', s['strip'] and s['ac'] and not _overlap(s['ac'], s['strip']), s)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(120); s = P.js(XB_ST)
        ok('def: 1. Esc yalnız listeyi kapatır', s['ac'] is None and s['strip'], s)
        pg.keyboard.type('et', delay=8); pg.wait_for_timeout(200)
        pg.click(P.td(4, 2)); pg.wait_for_timeout(350); s = P.js(XB_ST)
        ok('def: tabloya tıklayınca şerit / liste kapanır, odak kutudan çıkar', s['strip'] is None and s['ac'] is None and not P.js("document.activeElement === document.querySelector('.xp-ta')"), s)
        ok('def: yazılan metin korunur (kaydedildi)', P.js("app.wb.code").rstrip().endswith('def Yeni(Adet): return Adet') and P.js("document.querySelector('.xp-ta').value").rstrip().endswith('return Adet'), P.js("app.wb.code")[-60:])
        pg.click('.m-panelbtn'); pg.wait_for_timeout(250)
        # komut çubuğu listeleri (masaüstü)
        texts = ['list Ürün color ', 'list Ürün to ', 'lookup Ürün in ', 'list Ür', 'list Ürün if Ad']

        def check(PP, tag):
            bad = []
            for t in texts:
                PP.pg.click('.xp-cinp'); PP.pg.keyboard.press('Control+a'); PP.pg.keyboard.press('Delete'); PP.pg.keyboard.type(t, delay=8); PP.pg.wait_for_timeout(450)
                s = PP.js(XB_ST)
                if not (s['strip'] and s['ac']) or _overlap(s['ac'], s['strip']) or s['ac'][0] < 0 or s['ac'][2] > s['vw'] or s['ac'][1] < 0 or s['ac'][3] > s['vh']:
                    bad.append((t, s))
            ok(f'{tag}: öneri listeleri blok şeridini örtmez, pencereden taşmaz', not bad, bad)
            PP.pg.keyboard.press('Control+a'); PP.pg.keyboard.press('Delete'); PP.pg.keyboard.type('list Ürün to K', delay=8); PP.pg.wait_for_timeout(300)
            eq(f'{tag}: `to K` sonrası liste yok', PP.js(AC_LABELS), [])
            PP.pg.keyboard.press('Escape'); PP.pg.wait_for_timeout(100)
            ok(f'{tag}: Esc sırası: liste yokken şerit kapanır, odak çubukta', PP.js(XB_ST)['strip'] is None and PP.js("document.activeElement === document.querySelector('.xp-cinp')"))
        check(P, '1400')
        # Bilgi: çipler tek Tab durağı, ok tuşu gezer, Enter seçer
        pg.click('.m-infobtn'); pg.wait_for_selector('.xi-dlg .xi-e'); pg.wait_for_timeout(150)
        g = P.js("[...document.querySelectorAll('.xi-chip')].map(b => b.dataset.g)")
        pg.keyboard.press('Tab'); pg.keyboard.press('ArrowRight'); pg.keyboard.press('Enter'); pg.wait_for_timeout(150)
        ok('Bilgi çipleri: Tab → seçili çip, → gezer, Enter seçer; tek Tab durağı',
           P.js("document.querySelector('.xi-chip[aria-selected=true]').dataset.g") == g[1] and P.js("[...document.querySelectorAll('.xi-chip')].filter(b => b.tabIndex === 0).length") == 1, g[:3])
        pg.keyboard.press('Tab')
        ok('Bilgi çipleri: Tab doğrudan girdilere geçer', P.js("document.querySelector('.xi-list').contains(document.activeElement)"))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    finally:
        P.close()
    # 390 px + koyu tema: çubuk listeleri ve Bilgi'de pic küçük resmi
    P = Page(B, base, w=390, hgt=844, name='şerit / odak 390')
    try:
        P.js("document.documentElement.classList.add('dark')")
        check(P, '390')
        P.pg.keyboard.press('Control+a'); P.pg.keyboard.press('Delete'); P.pg.keyboard.type('list Ürün color ', delay=8); P.pg.wait_for_timeout(400)
        P.shot('390_oneri_serit')
        P.pg.keyboard.press('Escape'); P.pg.keyboard.press('Escape'); P.pg.wait_for_timeout(150)
        P.pg.click('.m-infobtn'); P.pg.wait_for_selector('.xi-dlg .xi-e'); P.pg.keyboard.type('pic', delay=8)
        try:
            P.pg.locator('.xi-e[data-id="w-pic"] .xi-ba img.xi-img').first.wait_for(timeout=8000); got = True
        except Exception:
            got = False
        P.pg.wait_for_timeout(200)
        r = P.js("""(() => { const e = document.querySelector('.xi-e[data-id="w-pic"]'); if (!e) return null; const sides = e.querySelectorAll('.xi-ba .xi-side'); const img = sides[1] && sides[1].querySelector('img.xi-img'); if (!img) return null;
          const td = img.closest('td'), tbl = td.closest('table'), R = x => x.getBoundingClientRect();
          return { at: tbl.querySelectorAll('thead th')[td.cellIndex].textContent + td.closest('tr').querySelector('th').textContent, before: sides[0].querySelectorAll('img').length,
                   sw: document.documentElement.scrollWidth, er: R(e).right, inTd: R(img).left >= R(td).left - 1 && R(img).right <= R(td).right + 1 }; })()""")
        tpl = P.js("(XCMD.CARDS.find(c => c.id === 'w-pic') || {}).template || ''")
        import re as _re
        m = _re.search(r'\bto\s+([A-Z]{1,2}\d+)', tpl)
        ok('Bilgi pic (390 koyu): görsel sonra tablosunda hedef hücrede, önce tablosunda yok, taşma yok',
           got and r and m and r['at'] == m.group(1) and r['before'] == 0 and r['sw'] <= 390 and r['er'] <= 390 and r['inTd'], [tpl, r])
        P.pg.locator('.xi-e[data-id="w-pic"]').scroll_into_view_if_needed(); P.pg.wait_for_timeout(150)
        P.shot('390_koyu_bilgi_pic')
        ok('konsolda hata yok (şerit / odak)', not P.errors, P.errors)
    finally:
        P.close()


XF_ST_M = "(() => { const s = document.querySelector('.xf-strip'); if (!s || !s.isConnected) return null; const r = s.getBoundingClientRect(); if (getComputedStyle(s).display === 'none' || !r.width) return null; return { text: s.innerText, bad: [...s.querySelectorAll('.xf-old .xf-bad')].map(x => x.textContent), ins: [...s.querySelectorAll('.xf-fixed .xf-new')].map(x => x.textContent), blok: !!s.closest('.xb-root'), box: [r.left, r.top, r.right, r.bottom] }; })()"


@test
def t_duzelt_m(B, base):
    """Hatalı komut (modern, 390 px, koyu): şerit blok alanının içinde, Düzelt çubuğa yazar, Enter uygular; Enter'daki hata kutusunda öneri; yarım yazarken susar; formül; F1 → Bilgi yanlış → doğru."""
    P = Page(B, base, w=390, hgt=820, name='düzeltme 390 koyu')
    pg = P.pg
    def typ(t, w):
        pg.click('.xp-cinp'); pg.keyboard.press('Control+a'); pg.keyboard.press('Delete'); pg.keyboard.type(t, delay=6); pg.wait_for_timeout(w)
    try:
        P.js("document.documentElement.classList.add('dark')"); pg.wait_for_timeout(200)
        typ('list Ürün if Durum == Akt', 1300)
        ok('yarım yazarken şerit çıkmaz', P.js(XF_ST_M) is None, P.js(XF_ST_M))
        typ('colr yellow if Adet > 100 ', 1800)
        st = P.js(XF_ST_M)
        ok('şerit blok alanının içinde', st and st['blok'], st)
        ok('altı çizili colr · vurgulu color', st and st['bad'] == ['colr'] and st['ins'] == ['color'], st)
        ok('390: şerit ekrana sığıyor, yatay kaydırma yok', st and st['box'][0] >= -1 and st['box'][2] <= 391 and P.js('document.documentElement.scrollWidth <= innerWidth + 1'), st)
        P.shot('390_koyu_duzelt')
        pg.click('.xf-strip .xf-fix'); pg.wait_for_timeout(300)
        ok('Düzelt çubuğa yazar (çalıştırmaz)', pg.input_value('.xp-cinp').strip() == 'color yellow if Adet > 100' and not (P.style('A2') or {}).get('bg'), pg.input_value('.xp-cinp'))
        pg.focus('.xp-cinp'); pg.keyboard.press('Enter')
        ok('Enter: ön izleme penceresi', P.has_preview()); P.accept()
        ok('Enter uygular (Kalem satırı sarı)', (P.style('A2') or {}).get('bg') == '#fff2a8', P.style('A2'))
        # Enter'da hata (tırnaksız metin): hata kutusunda öneri kartı; Düzelt çubuğa yazar, Enter uygular
        P.bar('list Ürün if Durum == Aktif')
        pg.wait_for_selector('.xp-errbox .xf-fix', timeout=8000)
        ok('hata kutusu: öneri tırnaklı değer', '"Aktif"' in pg.inner_text('.xp-errbox'), pg.inner_text('.xp-errbox'))
        pg.click('.xp-errbox .xf-fix'); pg.wait_for_timeout(300)
        ok('hata kutusundan Düzelt çubuğa yazar', pg.input_value('.xp-cinp') == 'list Ürün if Durum == "Aktif"', pg.input_value('.xp-cinp'))
        pg.keyboard.press('Escape'); P.close_dialogs()
        # formül: =TOPL → TOPLA; F1 → Bilgi en üstte yanlış → doğru + tablodaki sonuç
        typ('=TOPL(D2:D15)', 1600)
        st = P.js(XF_ST_M); ok('formül şeridi (TOPLA · 549)', st and 'TOPLA' in st['text'] and '549' in st['text'], st)
        pg.keyboard.press('F1'); pg.wait_for_selector('.xi-mine .xi-ba, .xi-mine .xi-one, .xi-mine .xi-err', timeout=8000)
        t = pg.inner_text('.xi-mine')
        ok('Bilgi: yanlış → doğru + ön izleme', '=TOPLA(D2:D15)' in t and 'TOPL' in t and ('549' in t), t[:300])
        ok('Bilgi 390: yatay taşma yok', P.js("(() => { const d = document.querySelector('.xi-mine'); return d.scrollWidth <= d.clientWidth + 2; })()"))
        pg.wait_for_timeout(450); P.shot('390_koyu_duzelt_bilgi')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    finally:
        P.close()


DLG_TITLES = "[...document.querySelectorAll('.dlg-back.show .dlg-title')].map(x => x.textContent.trim())"
HEAD_BADGES = "[...document.querySelectorAll('.m-t thead th[data-col]')].map(x => [x.querySelector('.m-badge').textContent, x.querySelector('.m-th-t').textContent])"


def _col_dialog(P, name, kind=None, submit='click'):
    """Açık "Sütun ekle" penceresine ad + tür yazar, Ekle'ye basar, ön izlemeyi onaylar."""
    d = P.pg.locator('.dlg-back.show').last
    d.locator('input.inp').first.fill(name)
    if kind:
        d.locator(f'.seg[data-k={kind}]').click()
    if submit == 'enter':
        d.locator('input.inp').first.press('Enter')
    else:
        d.locator('.dlg-foot .btn.primary').click()
    ok_ = P.has_preview()
    if ok_:
        P.accept()
    return ok_


def _new_doc(P):
    P.pg.click('.m-burger'); P.pg.wait_for_timeout(250)   # sol panel çekmece (☰ ile açılır)
    P.pg.locator('.m-act', has_text='Yeni çalışma').first.click()


@test
def t_kesif_yeni_calisma(B, base):
    """Keşif testi (TestSprite): boş çalışmada her türde sütun (başlık simgesi), kendiliğinden açılan pencereyle çakışma,
    çift Enter / çift tık tek ön izleme, kayıt formunda Enter, "%18", hızlı ardışık yazma."""
    P = Page(B, base, name='keşif yeni çalışma')
    pg = P.pg
    try:
        # 1) Yeni çalışma: "Sütun ekle" kendiliğinden açılır; hemen boş durumdaki "Sütun ekle"ye basılırsa İKİNCİ pencere açılmaz
        _new_doc(P); pg.wait_for_timeout(20)
        pg.locator('.m-empty .btn.primary').click(timeout=3000); pg.wait_for_timeout(400)
        eq('yeni çalışma + hızlı "Sütun ekle": tek pencere', P.js(DLG_TITLES), ['Sütun ekle'])
        # 2) beş tür: boş sütunun başlık simgesi seçilen türü gösterir (Sayı = #, önce Aa çıkıyordu)
        kinds = [('Ürün', 'text', 'Aa'), ('Adet', 'num', '#'), ('Fiyat', 'money', '₺'), ('Oran', 'pct', '%'), ('Tarih', 'date', '◷')]
        for i, (nm, k, _) in enumerate(kinds):
            if i:
                pg.locator('.m-actions .btn', has_text='Sütun').first.click(); pg.wait_for_timeout(150)
            _col_dialog(P, nm, k, submit='enter' if i % 2 else 'click')
        eq('boş sütunların başlık simgeleri (Aa # ₺ % ◷)', P.js(HEAD_BADGES), [[b, nm] for nm, _, b in kinds])
        eq('sütunlar A–E sırayla, üst üste yazılmadı', P.grid(P.active())[0], [nm for nm, _, _ in kinds])
        # 3) çift Enter ve çift tık: tek ön izleme, tek sütun
        pg.locator('.m-actions .btn', has_text='Sütun').first.click(); pg.wait_for_timeout(150)
        d = pg.locator('.dlg-back.show').last; d.locator('input.inp').first.fill('Not')
        pg.keyboard.press('Enter'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
        n = P.js("document.querySelectorAll('.dlg.xp-prevdlg').length")
        ok('çift Enter: en çok bir ön izleme (ikinci Enter ya onaylar ya yok sayılır)', n <= 1, n)
        if n:
            P.accept()
        pg.locator('.m-actions .btn', has_text='Sütun').first.click(); pg.wait_for_timeout(150)
        d = pg.locator('.dlg-back.show').last; d.locator('input.inp').first.fill('Kod')
        d.locator('.dlg-foot .btn.primary').dblclick(); pg.wait_for_timeout(500)
        eq('çift tık Ekle: ön izleme açık kalır (ikinci tık perdeye düşüp kapatmaz)', P.js("document.querySelectorAll('.dlg.xp-prevdlg').length"), 1)
        P.accept()
        eq('çift Enter / çift tık: birer sütun', P.grid(P.active())[0], ['Ürün', 'Adet', 'Fiyat', 'Oran', 'Tarih', 'Not', 'Kod'])
        P.close_dialogs()
        # 4) kayıt formu: son alanda Enter = Ekle; "%18" yüzde sayı olur (formun örneği de böyle yazar)
        pg.click('.m-addrow'); pg.wait_for_timeout(200)
        ins = pg.locator('.dlg-back.show').last.locator('.m-form input.inp')
        for i, v in enumerate(['Kalem', '10', '12,5', '%18', '30.10.2026', 'a', 'K1']):
            ins.nth(i).fill(v)
        ins.nth(6).press('Enter')
        ok('kayıt formunda Enter: ön izleme', P.has_preview()); P.accept()
        eq('kayıt eklendi', P.grid(P.active())[1][:5], ['Kalem', '10', '12,50 ₺', '18%', '30.10.2026'])
        eq('"%18" sayı (0,18) olarak saklanır', P.val('D2'), 0.18)
        # 5) hızlı ardışık yazma: Enter'dan hemen sonra yazılan ilk tuş kaybolmaz
        pg.click('.m-addrow'); pg.wait_for_timeout(200)
        ins = pg.locator('.dlg-back.show').last.locator('.m-form input.inp'); ins.nth(0).fill('Silgi'); ins.nth(0).press('Enter'); P.has_preview(); P.accept()
        P.click_cell('B2')
        pg.keyboard.type('7'); pg.keyboard.press('Enter'); pg.keyboard.type('8'); pg.keyboard.press('Enter')
        P.click_cell('F2')
        pg.keyboard.type('Ali'); pg.keyboard.press('Enter'); pg.keyboard.type('Veli'); pg.keyboard.press('Enter')
        pg.wait_for_timeout(300)
        eq('hızlı yazış: Adet 7, 8', [P.val('B2'), P.val('B3')], [7, 8])
        eq('hızlı yazış: Not Ali, Veli (ilk harf kaybolmaz)', [P.val('F2'), P.val('F3')], ['Ali', 'Veli'])
        # sütunda kullanılmış değer önerisi: Enter değeri alır ve girişi bitirir (sonraki yazılan aynı hücreye eklenmez)
        P.click_cell('A3'); pg.keyboard.press('Delete'); pg.wait_for_timeout(200)
        P.click_cell('A3'); pg.keyboard.type('Kal'); pg.wait_for_timeout(250); pg.keyboard.press('Enter'); pg.keyboard.type('X'); pg.keyboard.press('Escape')
        pg.wait_for_timeout(300)
        eq('değer önerisi + Enter: tek adımda yazılır', P.val('A3'), 'Kalem')
        ok('konsolda hata yok (keşif yeni çalışma)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t_kesif_yapistir_sil(B, base):
    """Keşif testi: formül sütununu yeni boş sütuna yapıştır = aynı sayılar (kaynakta 0 olan da), "Formül olarak yapıştır";
    açık çalışmayı sil → Son çalışmalar'da yeniden görünmez; açılır menüler Esc ile kapanır."""
    P = Page(B, base, name='keşif yapıştır/sil')
    pg = P.pg
    try:
        src = [P.val(f'F{r}') for r in range(2, 16)]
        ok('örnekte kaynakta 0 olan bir Tutar var', 0 in src, src)
        pg.locator('.m-actions .btn', has_text='Sütun').first.click(); pg.wait_for_timeout(150)
        _col_dialog(P, 'Kopya', 'num')
        L = P.js("XF.colName(app.T.cols[app.T.cols.length - 1].c)")
        P.click_cell('F2'); P.click_cell('F15', mods=['Shift'])
        pg.keyboard.press('Control+c'); pg.wait_for_timeout(250)
        P.click_cell(L + '2'); pg.keyboard.press('Control+v'); pg.wait_for_timeout(500)
        eq('yapıştırılan sütun kaynakla aynı sayılar (0 → 0, #DEĞER! değil)', [P.val(f'{L}{r}') for r in range(2, 16)], src)
        ok('"Formül olarak yapıştır" düğmesi', P.js("!!document.querySelector('#toast.show .toast-act')"))
        pg.click('#toast.show .toast-act'); pg.wait_for_timeout(300)
        eq('düğme: formüller kayarak gelir', P.fml(L + '2'), 'M2*N2')
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
        eq('geri al: yeniden değerler', [P.fml(L + '2'), P.val(L + '2')], [None, src[0]])
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
        eq('geri al: yapıştırma tamamen gider', P.val(L + '2'), None)
        # açılır menüler Esc ile kapanır
        for sel in ('.m-export', '.m-tmore'):
            pg.click(sel); pg.wait_for_timeout(200)
            n0 = P.js("document.querySelectorAll('body > .pop').length")
            pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
            eq(f'{sel} menüsü Esc ile kapanır', (n0, P.js("document.querySelectorAll('body > .pop').length")), (1, 0))
        # açık çalışmayı sil: yerine açılan boş çalışma listede aynı adla hemen yeniden görünmez
        def recent():
            pg.click('.m-burger'); pg.wait_for_timeout(250)
            pg.locator('.m-act', has_text='Son çalışmalar').first.click(); pg.wait_for_selector('.m-recent', timeout=5000); pg.wait_for_timeout(200)
            return P.js("[...document.querySelectorAll('.m-recrow b')].map(x => x.textContent)")
        _new_doc(P); pg.wait_for_selector('.dlg-back.show .dlg-title:has-text("Sütun ekle")')
        _col_dialog(P, 'Ad'); pg.wait_for_timeout(300)
        eq('Son çalışmalar: yeni + örnek', sorted(recent()), ['Yeni Çalışma (açık)', 'Örnek Satış'])
        pg.locator('.m-recrow', has_text='(açık)').locator('.m-recdel').click(); pg.wait_for_timeout(200)
        pg.locator('.dlg-back.show').last.locator('.dlg-foot .btn.primary').click(); pg.wait_for_timeout(400)
        P.close_dialogs(); pg.wait_for_timeout(250)
        eq('silinen çalışma artık listelenmez', recent(), ['Örnek Satış'])
        P.close_dialogs(); pg.wait_for_timeout(250)
        eq('yerine boş çalışma açık', (P.js('app.wb.name'), P.js('app.wb.sheets[0].cells.size')), ('Yeni Çalışma', 0))
        # boş çalışmaya yazılınca kaydedilir ve listede görünür
        pg.locator('.m-empty .btn.primary').click(); pg.wait_for_timeout(200); _col_dialog(P, 'Ad'); pg.wait_for_timeout(300)
        P.js('app.saveLocal()'); pg.wait_for_timeout(200)
        eq('yazılınca kaydedilir', sorted(recent()), ['Yeni Çalışma (açık)', 'Örnek Satış'])
        P.close_dialogs()
        ok('konsolda hata yok (keşif yapıştır/sil)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t_satir_no_sag_tik(B, base):
    P = Page(B, base, name='satır no sağ tık')
    try:
        a3, a4 = P.val('A3'), P.val('A4')
        rn = P.pg.locator('.m-t tbody td.m-rn').nth(1)          # sayfa satırı 3
        rn.click(button='right'); P.menu('Üste satır ekle'); P.pg.wait_for_timeout(250)
        eq('satır no sağ tık → Üste satır ekle: 3. satır boş, eskisi 4.te', (P.val('A3'), P.val('A4'), P.val('A5')), (None, a3, a4))
        P.pg.locator('.m-t tbody td.m-rn').nth(1).click(button='right'); P.menu('Satırı sil'); P.pg.wait_for_timeout(200)
        P.pg.locator('.dlg .dlg-foot .btn', has_text='Sil').first.click(); P.pg.wait_for_timeout(300)
        eq('satır no sağ tık → Satırı sil: eski hâl', (P.val('A3'), P.val('A4')), (a3, a4))
        P.pg.locator('.m-t tbody td.m-rn').nth(1).click(button='right'); P.menu('Alta satır ekle'); P.pg.wait_for_timeout(250)
        eq('Alta satır ekle: 4. satır boş', (P.val('A3'), P.val('A4'), P.val('A5')), (a3, None, a4))
        P.pg.keyboard.press('Control+z'); P.pg.wait_for_timeout(250)
        eq('geri al', (P.val('A3'), P.val('A4')), (a3, a4))
        ok('konsolda hata yok (satır no sağ tık)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t_sil_normale(B, base):
    """Silince normale döner: Delete içerik + rengi (dolgu, yazı rengi, kalın) siler, sütun türü (sayı biçimi) ve sütunun renk kuralı kalır;
    Ctrl+A + Delete (onaylı) sayfayı tamamen boşaltır (başlık, biçim, kural, süzgeç); geri al / yinele hepsini döndürür."""
    P = Page(B, base, name='sil normale')
    pg = P.pg
    try:
        P.js("(() => { const wb = app.wb, si = wb.active; wb.begin(); wb.snapSheet(si); wb.setStyle(si, 2, 0, { bg: '#fee2e2', fc: '#b91c1c', b: 1 }); wb.setStyle(si, 2, 4, { bg: '#dcfce7' });"
             " wb.sheet.cf.push({ type: 'gt', a: 100, range: { r1: 1, c1: 3, r2: 600, c2: 3 }, style: { bg: '#fee2e2' } }); wb.sheet.filter = { r1: 0, c1: 0, r2: 14, c2: 8, crit: {} }; wb.end(); })()")
        pg.wait_for_timeout(200)
        a3, nfC, nfE = P.val('A3'), (P.style('C3') or {}).get('nf'), (P.style('E3') or {}).get('nf')
        P.click_cell('A3'); P.click_cell('E3', mods=['Shift']); pg.keyboard.press('Delete'); pg.wait_for_timeout(250)
        eq('Delete: değerler gider', [P.val(x) for x in ('A3', 'B3', 'C3', 'D3', 'E3')], [None] * 5)
        eq('Delete: renk / kalın gider, sayı biçimi (sütun türü) kalır', [P.style('A3'), P.style('C3'), P.style('E3')], [None, {'nf': nfC}, {'nf': nfE}])
        eq('Delete: sütunun renk kuralı ve süzgeç kalır', P.js('[app.wb.sheet.cf.length, !!app.wb.sheet.filter]'), [1, True])
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(250)
        eq('geri al: değer + renk döner', [P.val('A3'), (P.style('A3') or {}).get('bg'), (P.style('E3') or {}).get('bg')], [a3, '#fee2e2', '#dcfce7'])
        # Ctrl+A + Delete: sayfa normale döner (onay penceresiyle)
        P.click_cell('B5'); pg.keyboard.press('Control+a'); pg.wait_for_timeout(100); pg.keyboard.press('Delete'); pg.wait_for_timeout(250)
        pg.locator('.dlg .dlg-foot .btn', has_text='Sil').first.click(); pg.wait_for_timeout(350)
        eq('Ctrl+A + Delete: hücre, kural, süzgeç kalmaz', P.js('[app.wb.sheet.cells.size, app.wb.sheet.cf.length, app.wb.sheet.filter]'), [0, 0, None])
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(300)
        eq('geri al: başlık + biçim + kural + süzgeç döner', P.js("[app.wb.value(app.wb.active, 0, 0), ((app.wb.cell(app.wb.active, 0, 0) || {}).s || {}).bg, app.wb.sheet.cf.length, !!app.wb.sheet.filter]"), ['Ürün', '#e8f0fe', 1, True])
        pg.keyboard.press('Control+y'); pg.wait_for_timeout(300)
        eq('yinele: yine boş', P.js('app.wb.sheet.cells.size'), 0)
        ok('konsolda hata yok (sil normale)', not P.errors, P.errors)
    finally:
        P.close()


AF_ITEMS = "[...document.querySelectorAll('.af .af-rows .af-row')].map(r => [r.querySelector('.af-t').textContent, +r.querySelector('.af-n').textContent, r.querySelector('input').checked])"
VROWS = "app._vr.length"


def _af_open(P, c):
    P.pg.click(f'.m-t thead th[data-col="{c}"] .m-fbtn')
    P.pg.wait_for_selector('.af', state='visible', timeout=3000)
    P.pg.wait_for_timeout(80)


def _af_row(P, text):
    P.pg.locator('.af .af-rows .af-row', has_text=text).first.click()
    P.pg.wait_for_timeout(40)


def _af_gone(P):
    return P.js("!document.querySelector('.af')")


@test
def t_suzgec_kutusu(B, base):
    """Excel Otomatik Süzgeç (Ctrl+Shift+L → ▾): sütunun altında açılan kutu, arama, üç durumlu Tümünü seç, değer listesi,
    çok sütun (VE), Geçerli seçimi ekle, sıralama, kaldırma, Alt+↓ / klavye, kaydedilen görünüm, sütun silme + geri al, sonuç sayfası."""
    P = Page(B, base, name='süzgeç kutusu')
    pg = P.pg
    try:
        P.click_cell('B3')
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(250)
        ncol = P.js("document.querySelectorAll('.m-t thead th[data-col]').length")
        eq('Ctrl+Shift+L: her sütun başlığında ▾', P.js("document.querySelectorAll('.m-t thead th[data-col] .m-fbtn').length"), ncol)
        ok('araç çubuğundaki Filtre düğmesi açık görünür', P.js("document.querySelector('.m-filterbtn').classList.contains('on')"))
        bs = P.js("(() => { const b = document.querySelector('.m-fbtn').getBoundingClientRect(); return [b.width, b.height]; })()")
        ok('▾ düğmesi en az 32 px dokunma alanı', bs[0] >= 32 and bs[1] >= 32, bs)
        # --- Durum (I) kutusu: sütunun altında, odak aramada, değerler sıralı + adetli
        _af_open(P, 8)
        g = P.js("""(() => { const a = document.querySelector('.af').getBoundingClientRect(), t = document.querySelector('.m-t thead th[data-col="8"]').getBoundingClientRect();
                    return { at: a.top, tb: t.bottom, al: a.left, tl: t.left, ar: a.right, vw: innerWidth }; })()""")
        ok('kutu sütun başlığının hemen altında', abs(g['at'] - g['tb'] - 2) <= 2, g)
        ok('kutu sütunla hizalı (sığmazsa sola kayar)', abs(g['al'] - g['tl']) <= 1 or (g['ar'] <= g['vw'] - 5 and g['al'] < g['tl']), g)
        ok('açılışta odak arama kutusunda', P.js("document.activeElement === document.querySelector('.af .af-q')"))
        eq('değer listesi: Türkçe sıralı, adetli, hepsi işaretli', P.js(AF_ITEMS), [['Aktif', 6, True], ['Bekliyor', 1, True], ['Bitti', 3, True], ['Ödendi', 4, True]])
        ok('süzgeç yokken "süzgecini kaldır" pasif', P.js("[...document.querySelectorAll('.af .af-act')].find(b => b.textContent.includes('süzgecini kaldır')).disabled"))
        pg.wait_for_timeout(250); P.shot('suzgec_kutu')
        # arama → Enter: yalnız görünen işaretliler
        pg.keyboard.type('akt'); pg.wait_for_timeout(100)
        eq('arama yazdıkça liste daralır', [x[0] for x in P.js(AF_ITEMS)], ['Aktif'])
        ok('aramada "(Arama sonuçlarının tümünü seç)" + "Geçerli seçimi süzgece ekle"', P.js("document.querySelector('.af .af-all').textContent.includes('Arama sonuçlarının') && document.querySelector('.af .af-add').style.display !== 'none'"))
        pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        ok('Enter = Tamam (kutu kapanır)', _af_gone(P))
        eq('Durum = Aktif: 6 kayıt görünür', P.js(VROWS), 6)
        eq('süzgeç değer listesi olarak saklanır', P.js("app.vsCur.filters"), [{'c': 8, 'op': 'in', 'vals': ['Aktif']}])
        ok('süzgeçli sütunun ▾ düğmesi vurgulu (huni)', P.js("document.querySelector('.m-t thead th[data-col=\"8\"] .m-fbtn').classList.contains('on')"))
        ok('yonga: "Durum: Aktif"', P.js("[...document.querySelectorAll('.m-chip')].some(c => c.textContent.includes('Durum: Aktif'))"))
        # --- Müşteri (B): yalnız ötekilerden geçen satırların değerleri (Excel), çok sütun = VE
        _af_open(P, 1)
        eq('ikinci sütunun listesinde yalnız Aktif satırların müşterileri', P.js(AF_ITEMS), [['Ahmet Yılmaz', 2, True], ['Elif Çelik', 1, True], ['İsmail Öztürk', 1, True], ['Zeynep Şahin', 2, True]])
        _af_row(P, 'Ahmet Yılmaz')
        ok('"(Tümünü seç)" karışık durumda', P.js("document.querySelector('.af .af-all input').indeterminate"))
        pg.click('.af .af-ok'); pg.wait_for_timeout(250)
        eq('iki süzgeç VE ile: 4 kayıt', P.js(VROWS), 4)
        ok('yonga: "Müşteri: 3 değer"', P.js("[...document.querySelectorAll('.m-chip')].some(c => c.textContent.includes('Müşteri: 3 değer'))"))
        # Türkçe büyük harf araması, Esc değişiklik yapmaz
        _af_open(P, 1)
        pg.keyboard.type('İSMAİL'); pg.wait_for_timeout(80)
        eq('Türkçe büyük/küçük harf duyarsız arama', [x[0] for x in P.js(AF_ITEMS)], ['İsmail Öztürk'])
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        ok('Esc kutuyu kapatır, süzgeç değişmez', _af_gone(P) and P.js(VROWS) == 4)
        # Geçerli seçimi süzgece ekle: önceki 3 + Ahmet = hepsi → Müşteri süzgeci kalkar
        _af_open(P, 1)
        pg.keyboard.type('ahmet'); pg.wait_for_timeout(80)
        pg.click('.af .af-add'); pg.wait_for_timeout(60)
        pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        eq('"Geçerli seçimi süzgece ekle": hepsi seçili olunca sütun süzgeci kalkar', (P.js(VROWS), len(P.js("app.vsCur.filters"))), (6, 1))
        # üç durumlu Tümünü seç, hiçbiri işaretli değilken Tamam pasif
        _af_open(P, 8)
        ok('kendi süzgeci olan sütunda bütün değerler listede, yalnız seçilen işaretli', [x[2] for x in P.js(AF_ITEMS)] == [True, False, False, False])
        ok('Tümünü seç karışık (indeterminate)', P.js("document.querySelector('.af .af-all input').indeterminate"))
        pg.click('.af .af-all'); pg.wait_for_timeout(50)
        ok('Tümünü seç → hepsi işaretli', all(x[2] for x in P.js(AF_ITEMS)))
        pg.click('.af .af-all'); pg.wait_for_timeout(50)
        ok('Tümünü seç ikinci kez → hiçbiri; Tamam pasif', not any(x[2] for x in P.js(AF_ITEMS)) and P.js("document.querySelector('.af .af-ok').disabled"))
        # dışarı tık kapatır
        P.click_vis(3, 0); pg.wait_for_timeout(150)
        ok('dışarı tık kutuyu kapatır (değişiklik uygulanmaz)', _af_gone(P) and P.js(VROWS) == 6)
        # aynı ▾'ye ikinci basış kapatır
        _af_open(P, 8); pg.click('.m-t thead th[data-col="8"] .m-fbtn'); pg.wait_for_timeout(150)
        ok('aynı ▾ düğmesine ikinci basış kutuyu kapatır', _af_gone(P))
        # sıralama (kutudan) süzgeçle birlikte
        _af_open(P, 3)
        pg.locator('.af .af-act', has_text='Küçükten büyüğe').click(); pg.wait_for_timeout(250)
        eq('kutudan sıralama: Aktif satırlar Adet küçükten büyüğe', P.js("app._vr.map(r => app.wb.value(app.wb.active, r, 3))"), [1, 6, 8, 25, 120, 200])
        # Alt+↓ + klavye: ↓ ilk değere, Boşluk işaret kaldırır, Enter uygular
        P.click_vis(0, 1); pg.wait_for_timeout(80)
        pg.keyboard.press('Alt+ArrowDown'); pg.wait_for_timeout(200)
        ok('Alt+↓ seçili sütunun kutusunu açar', P.js("!!document.querySelector('.af') && document.querySelector('.af .af-title').textContent === 'Müşteri'"))
        pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(40)   # (Tümünü seç) → ilk değer
        pg.keyboard.press('Space'); pg.wait_for_timeout(40)
        pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        eq('klavyeyle ilk müşteri (Ahmet Yılmaz) çıkarıldı', P.js(VROWS), 4)
        # sütunun süzgecini kaldır
        _af_open(P, 1)
        pg.locator('.af .af-act', has_text='süzgecini kaldır').click(); pg.wait_for_timeout(250)
        eq('"süzgecini kaldır": yalnız o sütunun süzgeci kalkar', (P.js(VROWS), P.js("app.vsCur.filters.map(f => f.c)")), (6, [8]))
        # süzgeç kipi sayfa değişince korunur
        P.tab('Sayfa2'); P.tab('Sayfa1')
        ok('sayfa değişip dönünce süzgeç kipi + süzgeç korunur', P.js("!!document.querySelector('.m-t thead .m-fbtn')") and P.js(VROWS) == 6)
        # kaydedilen görünüm (Durum = Bitti)
        # karışık → hepsi → hiçbiri → yalnız Bitti
        _af_open(P, 8); pg.click('.af .af-all'); pg.click('.af .af-all'); _af_row(P, 'Bitti'); pg.click('.af .af-ok'); pg.wait_for_timeout(250)
        eq('Durum = Bitti: 3 kayıt', P.js(VROWS), 3)
        pg.locator('.m-tools .btn', has_text='Görünümler').click(); P.menu('Geçerli görünümü kaydet')
        pg.wait_for_selector('.dlg-back.show input.inp'); pg.fill('.dlg-back.show input.inp', 'Bitenler'); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(250)
        ok('Ctrl+Shift+L kapatınca bütün süzgeçler kalkar, ▾ kaybolur', P.js(VROWS) == 14 and P.js("!document.querySelector('.m-fbtn') && !app.vsCur.filters.length"))
        pg.locator('.m-tools .btn', has_text='Görünümler').click(); P.menu('Kayıtlı görünümleri aç')
        pg.locator('.dlg-back.show .btn.primary', has_text='Uygula').first.click(); pg.wait_for_timeout(300)
        eq('kaydedilen görünüm değer listesi süzgeciyle geri gelir', (P.js(VROWS), P.js("app.vsCur.filters[0].op"), P.js("app.vsCur.filters[0].vals")), (3, 'in', ['Bitti']))
        ok('görünüm uygulanınca süzgeç kipi açık', P.js("!!document.querySelector('.m-t thead .m-fbtn')"))
        # sütun silme süzgeci kaydırır, geri al eski sütuna döndürür
        P.js("app.wb.shift(app.wb.active, 'c', 0, -1)"); pg.wait_for_timeout(250)
        eq('A silindi: Durum süzgeci bir sola kayar (I → H)', (P.js("app.vsCur.filters[0].c"), P.js(VROWS)), (7, 3))
        P.js("app.wb.undo()"); pg.wait_for_timeout(250)
        eq('geri al: süzgeç yine Durum sütununda', (P.js("app.vsCur.filters[0].c"), P.js(VROWS)), (8, 3))
        # liste güncel: hücre değişince yeniden açılan listede adetler değişir
        P.js("(() => { const wb = app.wb; wb.begin(); wb.patchCell(wb.active, 1, 8, { v: 'Bitti', f: null }); wb.end(); })()"); pg.wait_for_timeout(250)
        _af_open(P, 8)
        ok('hücre düzenlenince liste güncel (Aktif 5, Bitti 4)', ['Aktif', 5, False] in P.js(AF_ITEMS) and ['Bitti', 4, True] in P.js(AF_ITEMS), P.js(AF_ITEMS))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        eq('süzgeç açıkken düzenlenen satır (Bitti) görünür', P.js(VROWS), 4)
        # sütun menüsünden de açılır
        pg.click('.m-t thead th[data-col="0"] .m-th-t'); pg.wait_for_timeout(150); P.menu('Bu sütunu süz')
        pg.wait_for_timeout(200)
        ok('sütun menüsü → "Bu sütunu süz…" kutuyu açar', P.js("!!document.querySelector('.af') && document.querySelector('.af .af-title').textContent === 'Ürün'"))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        # sonuç sayfası (FILTER formülü) değer listesi süzgecini taşır
        n0 = len(P.sheets())
        pg.locator('.m-tools .btn', has_text='Sonuç sayfası').click()
        if P.has_preview():
            P.accept()
        pg.wait_for_timeout(300)
        ok('sonuç sayfası eklendi', len(P.sheets()) == n0 + 1, P.sheets())
        nres = P.js("(() => { const wb = app.wb, si = wb.sheets.length - 1; let n = 0; for (let r = 1; r < 30; r++) if (wb.display(si, r, 0) !== '') n++; return n; })()")
        eq('sonuç sayfasında yalnız süzgeçten geçen 4 kayıt', nres, 4)
        P.close_dialogs()
        ok('konsolda hata yok (süzgeç kutusu)', not P.errors, P.errors)
    finally:
        P.close()


@test
def t_suzgec_uc_durumlar(B, base):
    """Süzgeç uç durumları: (Boş) en sonda, "5" metin + 5 sayı tek değer, hata değeri, sayı sırası, çok uzun metin (üç nokta),
    binlerce değer (ilk 500 + uyarı, takılmaz), boş tablo, koyu tema, 375 px alttan açılan sayfa."""
    P = Page(B, base, name='süzgeç uç durumlar')
    pg = P.pg
    try:
        P.js("""(() => { const wb = app.wb; wb.begin(); const s = wb.addSheet('Uç'); const si = wb.sheets.indexOf(s);
            const rows = [['Ad', 'Sayı', 'Hata'], ['a', 5, '=1/0'], ['b', '5', '=2'], [null, 10, null], ['c', 2, '=1/0'], ['x'.repeat(220), 2, null]];
            rows.forEach((row, r) => row.forEach((v, c) => { if (v == null) return; if (typeof v === 'string' && v[0] === '=') wb.patchCell(si, r, c, { f: v.slice(1), v: null }); else wb.patchCell(si, r, c, { v, f: null }); }));
            const b = wb.addSheet('Büyük'); const bi = wb.sheets.indexOf(b); wb.patchCell(bi, 0, 0, { v: 'Kod', f: null });
            for (let i = 1; i <= 3000; i++) wb.patchCell(bi, i, 0, { v: 'K' + String(i).padStart(4, '0'), f: null });
            wb.addSheet('Boş'); wb.end(); })()""")
        pg.wait_for_timeout(300)
        P.tab('Uç')
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(250)
        _af_open(P, 0)
        items = P.js(AF_ITEMS)
        eq('(Boş) en sonda', items[-1][0], '(Boş)')
        ok('çok uzun metin kutuyu taşırmaz (üç nokta)', P.js("(() => { const a = document.querySelector('.af'); const t = [...a.querySelectorAll('.af-rows .af-t')].find(x => x.textContent.length > 200); return a.getBoundingClientRect().width <= 302 && t.scrollWidth > t.clientWidth; })()"))
        pg.keyboard.press('Escape'); _af_open(P, 1)
        eq('"5" metin ve 5 sayı tek değer, sayı sırası', P.js(AF_ITEMS), [['2', 2, True], ['5', 2, True], ['10', 1, True]])
        _af_row(P, '10'); pg.click('.af .af-ok'); pg.wait_for_timeout(250)
        eq('sayı süzgeci: 10 dışındakiler', P.js(VROWS), 4)
        _af_open(P, 2)
        it = [x[0] for x in P.js(AF_ITEMS)]
        ok('hata değeri listede, sayılardan sonra, (Boş) en sonda', it[0] == '2' and it[-1] == '(Boş)' and len(it) == 3 and it[1].startswith('#'), it)
        _af_row(P, it[1]); pg.click('.af .af-ok'); pg.wait_for_timeout(250)
        eq('hata değerini dışarıda bırakan süzgeç', P.js(VROWS), 2)
        # binlerce değer
        P.tab('Büyük')
        t0 = P.js("performance.now()")
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(200)
        _af_open(P, 0)
        dt = P.js("performance.now()") - t0
        eq('binlerce değerde yalnız ilk 500 çizilir', P.js("document.querySelectorAll('.af .af-rows .af-row').length"), 500)
        ok('"2500 değer daha: aramayı daraltın" uyarısı', '2500 değer daha' in P.js("document.querySelector('.af .af-note').textContent"))
        ok('3000 değerli sütunda kutu hızlı açılır (< 3 sn)', dt < 3000, dt)
        pg.keyboard.type('K29'); pg.wait_for_timeout(120)
        eq('aramada eşleşenler (K2900–K2999)', P.js("document.querySelectorAll('.af .af-rows .af-row').length"), 100)
        pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        eq('aramadan Enter: yalnız 100 eşleşen', P.js(VROWS), 100)
        # boş tablo: Ctrl+Shift+L bir şey bozmaz
        P.tab('Boş')
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(200)
        ok('boş tabloda Ctrl+Shift+L hata vermez', not P.errors, P.errors)
        # koyu tema
        P.tab('Sayfa1')
        P.js("app.applyTheme('dark')"); pg.wait_for_timeout(250)
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(250)
        _af_open(P, 1)
        bg = P.js("getComputedStyle(document.querySelector('.af')).backgroundColor")
        ok('koyu temada kutu koyu', bg not in ('rgb(255, 255, 255)',), bg)
        pg.wait_for_timeout(250); P.shot('suzgec_koyu')
        pg.keyboard.press('Escape')
        P.js("app.applyTheme('light')"); pg.wait_for_timeout(150)
        ok('konsolda hata yok (süzgeç uç durumlar)', not P.errors, P.errors)
    finally:
        P.close()
    # 375 px: alttan açılan tam genişlik sayfa
    M = Page(B, base, w=375, hgt=740, name='süzgeç 375')
    try:
        M.pg.keyboard.press('Control+Shift+L'); M.pg.wait_for_timeout(250)
        M.pg.locator('.m-t thead th[data-col="8"] .m-fbtn').scroll_into_view_if_needed()
        _af_open(M, 8); M.pg.wait_for_timeout(300)   # açılış kayması bitsin
        g = M.js("(() => { const a = document.querySelector('.af').getBoundingClientRect(); return [Math.round(a.left), Math.round(a.right), Math.round(a.bottom), innerWidth, innerHeight, document.querySelector('.af').classList.contains('af-sheet'), !!document.querySelector('.af-scrim')]; })()")
        ok('375 px: kutu alttan açılan tam genişlik sayfa', g[5] and g[6] and g[0] == 0 and g[1] == g[3] and abs(g[2] - g[4]) <= 1, g)
        ok('375 px: sayfa yatay taşmaz', M.js("document.documentElement.scrollWidth <= innerWidth + 1"))
        M.shot('suzgec_375')
        M.pg.locator('.af .af-rows .af-row', has_text='Aktif').click(); M.pg.click('.af .af-ok'); M.pg.wait_for_timeout(250)
        eq('375 px: süzgeç uygulanır (Aktif dışındakiler: 8)', M.js(VROWS), 8)
        M.pg.locator('.m-t thead th[data-col="8"] .m-fbtn').scroll_into_view_if_needed()
        _af_open(M, 8); M.pg.click('.af-scrim', position={'x': 10, 'y': 10}); M.pg.wait_for_timeout(150)
        ok('375 px: perdeye dokunmak kapatır', _af_gone(M))
        ok('konsolda hata yok (süzgeç 375)', not M.errors, M.errors)
    finally:
        M.close()


AF_NODES = "[...document.querySelectorAll('.af .af-rows .af-row')].map(r => [r.querySelector('.af-t').textContent, r.querySelector('.af-n').textContent, r.querySelector('input').checked ? 1 : r.querySelector('input').indeterminate ? 2 : 0])"


def _af_node(P, nid):
    return f'.af .af-node[data-id="{nid}"]'


@test
def t_suzgec_tarih_agaci(B, base):
    """Tarih sütununda yıl › ay › gün ağacı: yeni yıl üstte, ay adları, günler, üç durum, saatli tarih güne toplanır, tarih olmayan
    değerler (metin, yalnız saat, boş) altta düz liste; arama (yıl / ay adı / 28.11), klavye (→ ← ↑ ↓ Boşluk), yonga adı, kaydedilen görünüm."""
    P = Page(B, base, name='süzgeç tarih ağacı')
    pg = P.pg
    try:
        P.js("""(() => { const wb = app.wb; wb.begin(); const s = wb.addSheet('Tarihler'); const si = wb.sheets.indexOf(s);
            const ser = (y, m, d) => Date.UTC(y, m - 1, d) / 864e5 + 25569;
            wb.patchCell(si, 0, 0, { v: 'Tarih', f: null }); wb.patchCell(si, 0, 1, { v: 'Ad', f: null });
            const rows = [[ser(2025, 12, 31), 'dd.mm.yyyy'], [ser(2026, 1, 15), 'dd.mm.yyyy'], [ser(2026, 11, 20), 'dd.mm.yyyy'], [ser(2026, 11, 28) + 14.5 / 24, 'dd.mm.yyyy hh:mm'],
                          [ser(2026, 11, 28), 'dd.mm.yyyy'], ['yok', null], [null, null], [0.5, 'hh:mm']];
            rows.forEach(([v, nf], i) => { const r = i + 1; if (v != null) wb.patchCell(si, r, 0, { v, f: null }); wb.setStyle(si, r, 0, { nf: nf || 'General' }); wb.patchCell(si, r, 1, { v: 'k' + r, f: null }); });
            wb.end(); })()""")
        pg.wait_for_timeout(250)
        P.tab('Tarihler')
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(250)
        _af_open(P, 0)
        it = P.js(AF_NODES)
        eq('ağaç: yıllar (yeni üstte) + tarih olmayanlar altta düz liste', [x[0] for x in it], ['2026', '2025', '12:00', 'yok', '(Boş)'])
        eq('yıl düğümünde adet (saatli tarih dahil)', it[0][1], '4')
        ok('yalnız iki yıl düğümü, kapalı', P.js("document.querySelectorAll('.af .af-node').length") == 2 and P.js("document.querySelector('.af .af-node').getAttribute('aria-expanded')") == 'false')
        tw = P.js("(() => { const b = document.querySelector('.af .af-tw').getBoundingClientRect(); return [b.width, b.height]; })()")
        ok('aç / kapa oku en az 32 px', tw[0] >= 32 and tw[1] >= 32, tw)
        pg.click(_af_node(P, 'y2026') + ' .af-tw'); pg.wait_for_timeout(60)
        eq('yıl açılınca ay adları (Ocak, Kasım)', [x[0] for x in P.js(AF_NODES)][:4], ['2026', 'Ocak', 'Kasım', '2025'])
        pg.click(_af_node(P, 'y2026m11') + ' .af-tw'); pg.wait_for_timeout(60)
        eq('ay açılınca günler; saatli 28.11 güne toplanır (adet 2)', [x[:2] for x in P.js(AF_NODES)][:5], [['2026', '4'], ['Ocak', '1'], ['Kasım', '3'], ['20', '1'], ['28', '2']])
        pg.click(_af_node(P, 'y2026m11d20') + ' label'); pg.wait_for_timeout(40)
        st = {x[0]: x[2] for x in P.js(AF_NODES)}
        ok('gün kaldırılınca ay ve yıl karışık (üç durum)', st['20'] == 0 and st['Kasım'] == 2 and st['2026'] == 2 and st['Ocak'] == 1, st)
        P.shot('suzgec_agac')
        pg.click('.af .af-ok'); pg.wait_for_timeout(250)
        eq('20.11 dışarıda: 7 kayıt', P.js(VROWS), 7)
        # yalnız 2026 yılı → yonga "Tarih: 2026"
        _af_open(P, 0); pg.click('.af .af-all'); pg.click('.af .af-all')
        if P.js("document.querySelector('.af .af-all input').checked"):
            pg.click('.af .af-all')
        pg.click(_af_node(P, 'y2026') + ' label'); pg.click('.af .af-ok'); pg.wait_for_timeout(250)
        eq('yıl seç → yalnız o yılın 4 kaydı', P.js(VROWS), 4)
        ok('yonga: "Tarih: 2026"', P.js("[...document.querySelectorAll('.m-chip')].some(c => c.textContent.includes('Tarih: 2026'))"), P.js("[...document.querySelectorAll('.m-chip')].map(c => c.textContent)"))
        # arama "kasım": yıl açık, ay görünür; Enter → Kasım 2026
        _af_open(P, 0); pg.keyboard.type('kasım'); pg.wait_for_timeout(100)
        eq('arama "kasım": yıl (açık) › Kasım', [x[0] for x in P.js(AF_NODES)], ['2026', 'Kasım'])
        pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        eq('arama "kasım" + Enter: 3 kayıt', P.js(VROWS), 3)
        ok('yonga: "Tarih: Kasım 2026"', P.js("[...document.querySelectorAll('.m-chip')].some(c => c.textContent.includes('Tarih: Kasım 2026'))"))
        # arama "28.11": gün dalı açık gösterilir; "2025": yıl eşleşir
        _af_open(P, 0); pg.keyboard.type('28.11'); pg.wait_for_timeout(100)
        eq('arama "28.11": 2026 › Kasım › 28', [x[0] for x in P.js(AF_NODES)], ['2026', 'Kasım', '28'])
        pg.fill('.af .af-q', '2025'); pg.wait_for_timeout(100)
        eq('arama "2025": yalnız yıl', [x[0] for x in P.js(AF_NODES)], ['2025'])
        # Geçerli seçimi ekle: Kasım + 2025
        pg.click('.af .af-add'); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        eq('ağaçta "Geçerli seçimi süzgece ekle": Kasım 2026 + 2025 → 4 kayıt', P.js(VROWS), 4)
        # klavye: ↓ (Tümünü seç) ↓ 2026 → aç, ↓ Ocak, ← üst, ← kapat, Boşluk
        _af_open(P, 0)
        pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(60)
        ok('→ yılı açar', P.js(f"document.querySelector('{_af_node(P, 'y2026')}').getAttribute('aria-expanded')") == 'true')
        pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(30)
        ok('↓ ilk aya iner', P.js("document.activeElement.closest('.af-node') && document.activeElement.closest('.af-node').dataset.id") == 'y2026m1')
        pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(30)
        ok('← üst düğüme çıkar', P.js("document.activeElement.closest('.af-node').dataset.id") == 'y2026')
        pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(60)
        ok('← yılı kapatır', P.js(f"document.querySelector('{_af_node(P, 'y2026')}').getAttribute('aria-expanded')") == 'false')
        pg.keyboard.press('Space'); pg.wait_for_timeout(30)
        eq('Boşluk yıl düğümünü işaretler / kaldırır', P.js(AF_NODES)[0][2], 1)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        # kaydedilen görünüm yonga adını korur
        _af_open(P, 0); pg.fill('.af .af-q', 'kasım'); pg.wait_for_timeout(80); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        pg.locator('.m-tools .btn', has_text='Görünümler').click(); P.menu('Geçerli görünümü kaydet')
        pg.wait_for_selector('.dlg-back.show input.inp'); pg.fill('.dlg-back.show input.inp', 'Kasım'); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(200)
        pg.locator('.m-tools .btn', has_text='Görünümler').click(); P.menu('Kayıtlı görünümleri aç')
        pg.locator('.dlg-back.show .btn.primary', has_text='Uygula').first.click(); pg.wait_for_timeout(300)
        ok('kaydedilen görünüm: 3 kayıt + yonga "Tarih: Kasım 2026"', P.js(VROWS) == 3 and P.js("[...document.querySelectorAll('.m-chip')].some(c => c.textContent.includes('Tarih: Kasım 2026'))"))
        # Sayfa1 tarih sütunu ağaç, Müşteri düz liste
        P.tab('Sayfa1'); pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(250)
        _af_open(P, 2)
        ok('örnek tablonun Tarih sütunu ağaç (tek yıl)', [x[0] for x in P.js(AF_NODES)] == ['2026'])
        pg.keyboard.press('Escape'); _af_open(P, 1)
        ok('metin sütununda ağaç yok', not P.js("!!document.querySelector('.af .af-node')"))
        pg.keyboard.press('Escape')
        # binlerce farklı gün: ağaç kapalı açılır, hızlı
        P.js("""(() => { const wb = app.wb; wb.begin(); const s = wb.addSheet('Günler'); const si = wb.sheets.indexOf(s); wb.patchCell(si, 0, 0, { v: 'Gün', f: null });
            for (let i = 1; i <= 4000; i++) { wb.patchCell(si, i, 0, { v: 40000 + i, f: null }); wb.setStyle(si, i, 0, { nf: 'dd.mm.yyyy' }); } wb.end(); })()""")
        P.tab('Günler'); pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(250)
        t0 = P.js("performance.now()"); _af_open(P, 0); dt = P.js("performance.now()") - t0
        ok('4000 farklı gün: ağaç kapalı (yalnız yıllar) ve hızlı açılır', P.js("document.querySelectorAll('.af .af-row').length") <= 15 and dt < 3000, [P.js("document.querySelectorAll('.af .af-row').length"), dt])
        pg.keyboard.press('Escape')
        # koyu tema + ağaç açık ekran görüntüsü
        P.tab('Tarihler'); P.js("app.applyTheme('dark')"); pg.wait_for_timeout(200)
        _af_open(P, 0); pg.click(_af_node(P, 'y2026') + ' .af-tw'); pg.click(_af_node(P, 'y2026m11') + ' .af-tw'); pg.wait_for_timeout(250)
        P.shot('suzgec_agac_koyu')
        pg.keyboard.press('Escape'); P.js("app.applyTheme('light')")
        ok('konsolda hata yok (tarih ağacı)', not P.errors, P.errors)
    finally:
        P.close()
    M = Page(B, base, w=375, hgt=740, name='süzgeç ağaç 375')
    try:
        M.pg.keyboard.press('Control+Shift+L'); M.pg.wait_for_timeout(250)
        M.pg.locator('.m-t thead th[data-col="2"] .m-fbtn').scroll_into_view_if_needed()
        _af_open(M, 2); M.pg.click(_af_node(M, 'y2026') + ' .af-tw'); M.pg.click(_af_node(M, 'y2026m11') + ' .af-tw'); M.pg.wait_for_timeout(300)
        ok('375 px: ağaç alttan sayfada, yatay taşma yok', M.js("document.querySelector('.af').classList.contains('af-sheet') && document.querySelector('.af-list').scrollWidth <= document.querySelector('.af-list').clientWidth + 1"))
        M.shot('suzgec_agac_375')
        ok('konsolda hata yok (ağaç 375)', not M.errors, M.errors)
    finally:
        M.close()


@test
def t_suzgec_renk_yeniden(B, base):
    """Renge göre süz (dolgu + yazı rengi + renk kuralı), değer listesiyle yer değiştirme, yonga kutucuğu, kaydedilen görünüm,
    Sonuç sayfasında açık uyarı; "Yeniden uygula": düzenlenen / eklenen satır süzgece uymasa da kalır, düğmeyle gider, geri al tutarlı."""
    P = Page(B, base, name='süzgeç renk + yeniden uygula')
    pg = P.pg
    try:
        P.js("""(() => { const wb = app.wb, si = wb.active; wb.begin(); wb.snapSheet(si);
            for (const r of [1, 2, 3]) wb.setStyle(si, r, 8, { bg: '#FDE68A' });
            wb.setStyle(si, 4, 8, { fc: '#dc2626' });
            wb.sheets[si].cf.push({ range: { r1: 1, c1: 3, r2: 14, c2: 3 }, type: 'gt', a: 100, style: { bg: '#bbf7d0' } });
            wb.end(); })()""")
        pg.wait_for_timeout(250)
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(250)
        _af_open(P, 8)
        sw = P.js("[...document.querySelectorAll('.af .af-sw')].map(b => [b.dataset.kind, b.dataset.val, b.querySelector('small').textContent])")
        eq('renk bölümü: dolgu (#fde68a 3, dolgu yok 11) + yazı (#dc2626 1, otomatik 13)', sw, [['fill', '#fde68a', '3'], ['fill', '', '11'], ['font', '#dc2626', '1'], ['font', '', '13']])
        sz = P.js("(() => { const b = document.querySelector('.af .af-sw').getBoundingClientRect(); return [b.width, b.height]; })()")
        ok('renk kutucuğu dokunma alanı ≥ 32 px', sz[0] >= 32 and sz[1] >= 32, sz)
        ok('açık renk kutucuğunun görünür kenarı var', P.js("getComputedStyle(document.querySelector('.af .af-chip')).boxShadow !== 'none'"))
        pg.wait_for_timeout(200); P.shot('suzgec_renk')
        pg.click('.af .af-sw[data-kind="fill"][data-val="#fde68a"]'); pg.wait_for_timeout(250)
        eq('hücre rengine göre: 3 kayıt', P.js(VROWS), 3)
        ok('yonga renk kutucuklu: "Durum: hücre rengi"', P.js("[...document.querySelectorAll('.m-chip')].some(c => c.textContent.includes('Durum: hücre rengi') && c.querySelector('.af-chip'))"))
        _af_open(P, 8)
        ok('seçili renk vurgulu', P.js("document.querySelector('.af .af-sw[data-val=\"#fde68a\"]').classList.contains('on')"))
        pg.click('.af .af-sw[data-kind="font"][data-val="#dc2626"]'); pg.wait_for_timeout(250)
        eq('yazı rengine göre (sütun başına tek renk): 1 kayıt', (P.js(VROWS), P.js("app.vsCur.filters.length")), (1, 1))
        _af_open(P, 8); pg.click('.af .af-sw[data-kind="font"][data-val=""]'); pg.wait_for_timeout(250)
        eq('"Otomatik" yazı rengi: 13 kayıt', P.js(VROWS), 13)
        # değer listesi renk süzgecinin yerine geçer
        _af_open(P, 8); _af_row(P, 'Bekliyor'); pg.click('.af .af-ok'); pg.wait_for_timeout(250)
        eq('değer listesi renk süzgecinin yerine geçer', P.js("app.vsCur.filters.map(f => f.op)"), ['in'])
        _af_open(P, 8); pg.locator('.af .af-act', has_text='süzgecini kaldır').click(); pg.wait_for_timeout(200)
        # renk kuralıyla gelen dolgu
        _af_open(P, 3)
        ok('renk kuralı (Adet > 100) dolgusu listede', P.js("[...document.querySelectorAll('.af .af-sw')].some(b => b.dataset.val === '#bbf7d0' && b.querySelector('small').textContent === '2')"))
        pg.click('.af .af-sw[data-kind="fill"][data-val="#bbf7d0"]'); pg.wait_for_timeout(250)
        eq('renk kuralı rengine göre: 2 kayıt', P.js(VROWS), 2)
        _af_open(P, 0)
        ok('tek renkli sütunda renk bölümü gizli', not P.js("!!document.querySelector('.af .af-colors')"))
        pg.keyboard.press('Escape')
        # kaydedilen görünüm
        pg.locator('.m-tools .btn', has_text='Görünümler').click(); P.menu('Geçerli görünümü kaydet')
        pg.wait_for_selector('.dlg-back.show input.inp'); pg.fill('.dlg-back.show input.inp', 'Yeşiller'); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(200)
        pg.locator('.m-tools .btn', has_text='Görünümler').click(); P.menu('Kayıtlı görünümleri aç')
        pg.locator('.dlg-back.show .btn.primary', has_text='Uygula').first.click(); pg.wait_for_timeout(300)
        eq('kaydedilen görünüm renk süzgeciyle', (P.js(VROWS), P.js("app.vsCur.filters[0].op"), P.js("app.vsCur.filters[0].val")), (2, 'color', '#bbf7d0'))
        # sonuç sayfası: renk formüle alınamaz → açık uyarı
        pg.locator('.m-tools .btn', has_text='Sonuç sayfası').click()
        ok('sonuç sayfası ön izlemesi renk süzgecinin alınmadığını söyler', P.has_preview() and 'renk süzgeci' in P.js("document.querySelector('.dlg.xp-prevdlg').textContent"))
        P.accept(); pg.wait_for_timeout(200)
        ok('oluşturunca uyarı bildirimi', 'renk süzgeci' in (P.js("(document.querySelector('#toast') || {}).textContent || ''")))
        # koyu tema renk bölümü
        P.tab('Sayfa1'); P.js("app.applyTheme('dark')"); pg.wait_for_timeout(200)
        _af_open(P, 3); pg.wait_for_timeout(250); P.shot('suzgec_renk_koyu'); pg.keyboard.press('Escape')
        P.js("app.applyTheme('light')")
        pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(200)   # kapat (bütün süzgeçler kalkar)
        # --- yeniden uygula
        if not P.js("!!document.querySelector('.m-fbtn')"):
            pg.keyboard.press('Control+Shift+L'); pg.wait_for_timeout(200)
        _af_open(P, 8); pg.fill('.af .af-q', 'aktif'); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        eq('Durum = Aktif: 6 kayıt', P.js(VROWS), 6)
        P.click_vis(0, 8); pg.keyboard.type('Bitti'); pg.keyboard.press('Enter'); pg.wait_for_timeout(350)
        eq('düzenlenen satır süzgece uymasa da görünür kalır', P.js(VROWS), 6)
        ok('"Yeniden uygula (1 satır)" düğmesi görünür', '1 satır' in (P.js("(document.querySelector('.m-reapply') || {}).textContent || ''")))
        P.js("app.wb.undo()"); pg.wait_for_timeout(250)
        ok('geri al: değer geri gelir, bekleyen satır kalmaz', P.js(VROWS) == 6 and P.js("!document.querySelector('.m-reapply')"))
        P.js("app.wb.redo()"); pg.wait_for_timeout(250)
        ok('yinele: satır yine görünür bekler', P.js(VROWS) == 6 and P.js("!!document.querySelector('.m-reapply')"))
        pg.click('.m-reapply'); pg.wait_for_timeout(250)
        ok('"Yeniden uygula": satır gider, düğme kalkar', P.js(VROWS) == 5 and P.js("!document.querySelector('.m-reapply')"))
        # yeni kayıt (tablonun sonuna) süzgece uymasa da kalır
        P.js("(() => { const wb = app.wb, si = wb.active; wb.begin(); const r = app.insertRow(app.table(si)); wb.patchCell(si, r, 0, { v: 'Yeni', f: null }); wb.patchCell(si, r, 8, { v: 'Bekliyor', f: null }); wb.end(); })()")
        pg.wait_for_timeout(300)
        ok('yeni eklenen satır (Bekliyor) görünür bekler', P.js(VROWS) == 6 and '1 satır' in (P.js("(document.querySelector('.m-reapply') || {}).textContent || ''")))
        # sayfa değişince yeniden süzülür
        P.tab('Sayfa2'); P.tab('Sayfa1')
        ok('sayfa değişince yeniden uygulanır', P.js(VROWS) == 5 and P.js("!document.querySelector('.m-reapply')"))
        ok('konsolda hata yok (renk + yeniden uygula)', not P.errors, P.errors)
    finally:
        P.close()


def main():
    srv = start_server()
    base = f'http://127.0.0.1:{srv.server_address[1]}'
    t0 = time.time()
    try:
        with sync_playwright() as p:
            B = launch(p)
            try:
                for fn in TESTS:
                    if ONLY and not any(o in fn.__name__.lower() for o in ONLY):
                        continue
                    print(f'\n▶ {fn.__name__}')
                    try:
                        fn(B, base)
                    except Exception as e:
                        ok(f'{fn.__name__}: beklenmeyen hata', False, ''.join(traceback.format_exception_only(type(e), e)).strip())
            finally:
                B.close()
    finally:
        srv.shutdown(); srv.server_close()
    ok('konsolda hata yok (pageerror / console.error, tüm testler)', not ALL_ERRORS, ALL_ERRORS[:5])
    passed = sum(1 for r in RESULTS if r[1]); failed = len(RESULTS) - passed
    print(f'\n{passed} geçti, {failed} kaldı  ({time.time() - t0:.1f} sn)')
    for n, good, d in RESULTS:
        if not good:
            print('  ✗ ' + n + '  →  ' + d[:300])
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
