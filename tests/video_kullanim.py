# -*- coding: utf-8 -*-
"""Kullanım videosu: uygulamayı Playwright ile sürer, ekranı kaydeder, alt yazı şeridi basar.
Çalıştırma: python tests/video_kullanim.py   → tests/cikti/video/Excello_kullanim.webm (+ sahne görüntüleri)"""
import os, sys, shutil, glob
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from e2e_ortak import start_server, stop_server, launch, serve_from_disk

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests', 'cikti', 'video')
W, H = 1280, 720

CAP_JS = """() => {
  const d = document.createElement('div'); d.id = '__cap';
  d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:rgba(17,24,39,.94);color:#fff;font:600 21px/1.35 Segoe UI,Arial,sans-serif;padding:13px 24px;text-align:center;pointer-events:none;border-top:3px solid #f59e0b;white-space:pre-line';
  document.body.appendChild(d);
  const t = document.createElement('div'); t.id = '__ttl';
  t.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:#0f172a;color:#fff;display:none;align-items:center;justify-content:center;flex-direction:column;font:700 44px/1.3 Segoe UI,Arial,sans-serif;text-align:center;pointer-events:none;white-space:pre-line';
  document.body.appendChild(t);
  window.__cap = s => { d.textContent = s; };
  window.__ttl = s => { t.style.display = s ? 'flex' : 'none'; t.innerHTML = s || ''; };
}"""


class V:
    def __init__(self, browser, base, path, ready):
        self.ctx = browser.new_context(viewport={'width': W, 'height': H}, locale='tr-TR', service_workers='block',
                                       record_video_dir=OUT, record_video_size={'width': W, 'height': H})
        serve_from_disk(self.ctx, base)
        self.pg = self.ctx.new_page()
        self.errs = []
        self.pg.on('pageerror', lambda e: self.errs.append(str(e)))
        self.pg.goto(base + path)
        self.pg.wait_for_function(ready, timeout=20000)
        self.pg.evaluate(CAP_JS)
        self.n = 0

    def cap(self, s, ms=1800):
        self.pg.evaluate("s => __cap(s)", s); self.pg.wait_for_timeout(ms)

    def title(self, s, ms=2600):
        self.pg.evaluate("s => __ttl(s)", s); self.pg.wait_for_timeout(ms); self.pg.evaluate("() => __ttl('')"); self.pg.wait_for_timeout(300)

    def shot(self, name):
        self.n += 1
        self.pg.screenshot(path=os.path.join(OUT, f'{self.n:02d}_{name}.png'))

    def wait(self, ms):
        self.pg.wait_for_timeout(ms)

    def close(self):
        v = self.pg.video
        self.ctx.close()
        return v.path()


def klasik(browser, base):
    v = V(browser, base, '/klasik.html', "window.app && app.wb && app.wb.sheets.length >= 3 && !!window.XP && !!app.host")
    pg = v.pg

    def sel(r, c):
        pg.evaluate("([r, c]) => { app.setSel({ r, c, r1: r, c1: c, r2: r, c2: c }, true); app.grid.render && app.grid.render(); }", [r, c])
        v.wait(350)

    def bar(text, enter=True, delay=55, hold=1600):
        pg.click('#fInput'); pg.keyboard.press('Control+A'); pg.keyboard.press('Delete')
        pg.keyboard.type(text, delay=delay); v.wait(hold)
        if enter:
            pg.keyboard.press('Enter'); v.wait(900)

    def ok_dialog():
        for t in ('Üzerine yaz', 'Evet', 'Tamam', 'Onayla', 'Yaz'):
            b = pg.locator('.dlg button, dialog button, .modal button, [role=dialog] button', has_text=t)
            if b.count():
                b.first.click(); v.wait(700); return True
        return False

    v.title('Excello\n<span style="font-size:26px;font-weight:500;margin-top:14px">Formül · Sütuna uygulama · def · Komutlar · Blok alanı</span>')

    # 1) klasik formül + teklif
    v.cap('1) Klasik formül: hücreyi seçin, = ile yazın, Enter.  (H2 hücresi, Net sütunu)')
    sel(1, 7); bar('=D2*E2*0,9', hold=1200)
    v.cap('Enter\'dan sonra çıkan bildirimde "Bütün sütuna uygula" düğmesi: tek tıkla tablonun sonuna kadar doldurur.', 1500)
    v.shot('teklif')
    b = pg.get_by_role('button', name='Bütün sütuna uygula').or_(pg.locator('button', has_text='Bütün sütuna uygula'))
    if b.count():
        b.first.click(); v.wait(700); ok_dialog()
    v.cap('Net sütununun bütün satırları doldu. Satır numaraları kendiliğinden kaydı (H3 = D3*E3*0,9 …).', 2600)
    v.shot('sutun_doldu')

    # 2) to Sütun
    v.cap('2) En kısası "to Sütun": formülün sonuna hedef sütunu yazın. Hangi hücrede olduğunuz önemli değil.')
    sel(0, 10); bar('=F2*0,2 to KDV', enter=False, hold=2600)
    v.cap('Yazarken altta blok alanı açılır: kaç satıra yazılacağı ve sonuç ön izlemede görünür.', 2800)
    v.shot('to_onizleme')
    pg.keyboard.press('Enter'); v.wait(800); ok_dialog()
    v.cap('KDV sütunu doldu:  =F2*0,2 to KDV', 2400)
    v.shot('to_kdv')

    v.cap('Yalnız belirli satırlar:  rows 5:10   (rows 2, 7, 12 · rows first 10 · rows last 5 de olur)')
    bar('=F2*0,5 to KDV rows 5:10', enter=False, hold=2400)
    pg.keyboard.press('Enter'); v.wait(800); ok_dialog()
    v.cap('Dolu hücrelerin üzerine yazılacaksa önce sorar. Yalnız 5–10. satırlar değişti. Ctrl+Z ile geri alınır.', 2600)
    v.shot('to_rows')
    pg.keyboard.press('Escape'); pg.evaluate("() => app.wb.undo()"); v.wait(900)

    v.cap('Olmayan bir ad yazarsanız tablonun sağına o başlıkla yeni sütun açar:  to Genel_Toplam')
    bar('=F2+G2 to Genel_Toplam', enter=False, hold=2400)
    pg.keyboard.press('Enter'); v.wait(800); ok_dialog()
    v.cap('"Genel Toplam" sütunu eklendi ve bütün satırlara formül yazıldı.', 2600)
    v.shot('to_yeni')

    # 3) def
    v.cap('3) Fonksiyon (def): adı = hedef sütun, parametreler = girdi sütunları. Çalıştırmak için  Tutar()')
    bar('Tutar()', enter=False, hold=2600)
    v.shot('def_cagri')
    pg.keyboard.press('Enter'); v.wait(1500); ok_dialog()

    # 4) komut + blok alanı
    v.cap('4) Komutlar = olmadan yazılır. Yazdıkça satır kutu kutu (blok) görünür, altta canlı ön izleme.')
    bar('color green if Durum == "Ödendi"', enter=False, hold=2800)
    v.shot('blok_color')
    pg.keyboard.press('Enter'); v.wait(1500)
    v.cap('"Ödendi" satırları yeşile boyandı.', 2200)
    v.shot('color_sonuc')

    v.cap('Zincir ( -> ): adımlar sırayla çalışır. Okların üstündeki sayı o adıma giren satır sayısıdır.')
    bar('list rows 2:15 if Adet > 10 -> color yellow', enter=False, hold=3400)
    v.shot('blok_zincir')
    v.cap('Bir kutuya tıklayın: sütunu, işleci, değeri listeden seçin. Tırnakları kendisi koyar.', 1200)
    blk = pg.locator('.xb-strip .xb-step [class*="xb-b"], .xb-strip button').filter(has_text='if')
    if blk.count():
        blk.first.click(); v.wait(2800); v.shot('blok_duzenle')
        pg.keyboard.press('Escape'); v.wait(500)
    v.cap('Alttaki PARÇALAR düğmeleri (rows, if, to, color, move, sum …) tıklanınca satıra eklenir.', 3000)
    v.shot('parcalar')
    pg.click('#fInput'); pg.keyboard.press('End'); pg.keyboard.press('Enter'); v.wait(1600)
    v.cap('10\'dan fazla adetli satırlar sarıya boyandı.', 2400)
    v.shot('zincir_sonuc')
    v.cap('Hepsinin yazımı: KULLANIM.txt   ·   hazır örnekler: sağ panel > Formüller sekmesi', 3200)
    return v


def modern(browser, base):
    v = V(browser, base, '/index.html', "window.app && app.wb && app.wb.sheets.length >= 3 && !!window.XP && document.querySelector('.xp-cinp')")
    pg = v.pg
    v.title('Modern görünüm\n<span style="font-size:26px;font-weight:500;margin-top:14px">Aynı yazımlar · yazmadan önce ön izleme</span>', 2200)
    v.cap('Modern görünümde alttaki çubuğa yazın. Sayfaya yazmadan önce eski Excel görünümünde ön izleme çıkar.')
    pg.click('.xp-cinp'); pg.keyboard.press('Control+a'); pg.keyboard.press('Delete'); pg.keyboard.type('=D2*E2*0,9 to Net', delay=55); v.wait(2600)
    v.shot('modern_yazim')
    pg.keyboard.press('Enter'); v.wait(1800)
    v.cap('Ön izleme: "Onayla" derseniz yazılır, "Vazgeç" derseniz hiçbir şey değişmez.', 3200)
    v.shot('modern_onizleme')
    b = pg.locator('button', has_text='Onayla')
    if b.count():
        b.first.click(); v.wait(1500)
    v.cap('Net sütunu doldu. İyi çalışmalar!', 2800)
    v.shot('modern_sonuc')
    return v


def yeni(browser, base):
    """v37 ile gelen komutlar: gönderme dili, seçim listesi, fonksiyon gönderme, lookup, graph, sözlük."""
    v = V(browser, base, '/klasik.html', "window.app && app.wb && app.wb.sheets.length >= 3 && !!window.XP && !!app.host")
    pg = v.pg
    pg.evaluate("() => { const wb = app.wb; wb.begin(); for (let r = 0; r < 16; r++) for (let c = 9; c < 15; c++) wb.setCell(0, r, c, null); wb.end(); app.grid.render(); }")

    def sel(r, c):
        pg.evaluate("([r, c]) => { app.setSel({ r, c, r1: r, c1: c, r2: r, c2: c }, true); }", [r, c]); v.wait(350)

    def ok_dialog():
        for t in ('Üzerine yaz', 'Evet', 'Tamam', 'Onayla', 'Yaz'):
            b = pg.locator('.dlg button', has_text=t)
            if b.count():
                b.first.click(); v.wait(600); return True
        return False

    def bar(text, hold=2400, after=1400, enter=True):
        pg.click('#fInput'); pg.keyboard.press('Control+A'); pg.keyboard.press('Delete')
        pg.keyboard.type(text, delay=45); v.wait(hold)
        if enter:
            pg.keyboard.press('Enter'); v.wait(700); ok_dialog(); pg.keyboard.press('Escape'); v.wait(after)

    v.title('Yeni komutlar\n<span style="font-size:26px;font-weight:500;margin-top:14px">kaynak → süzgeç → hedef · konuşur gibi yazın, sıra serbest</span>')

    v.cap('1) Gönder: A sütununu listele, 1. ve 3. öğeyi seç, K sütununa GEREKLİ başlığıyla ekle.')
    bar('list A choose 1,3 append to K name GEREKLİ', hold=3000)
    v.shot('y_gonder'); v.cap('K sütununda "GEREKLİ" başlığı açıldı, altına Kalem ve Çanta geldi.', 2400)

    v.cap('2) Koşul + renk: value = listelenen sütunun değeri.  set = yerine koy,  add to = altına ekle.')
    bar('list Adet choose if value > 50 set L name Gerekli color green', hold=3200)
    v.shot('y_kosul'); v.cap('Adedi 50\'den büyük olanlar L sütununa yazıldı ve yeşile boyandı.', 2400)

    v.cap('3) Sıra serbest: parçaları hangi sırayla yazarsanız yazın aynı sonuç. Başlık çok sözcüklü olabilir.')
    bar('name Dikkatli OL color yellow copy A to M', hold=3000)
    v.shot('y_sira'); v.cap('copy A to M name Dikkatli OL color yellow  ile aynı sonuç.', 2400)

    v.cap('4) Fonksiyonu istediğiniz yere gönderin; def yazmadan satır içinde hesap da olur.')
    bar('Tutar() to N name Toplam', hold=2200, after=900)
    bar('copy Adet * Fiyat to O name Tutar2', hold=2600)
    pg.evaluate("() => app.grid.scrollTo(0, 14)"); v.wait(600)
    v.shot('y_fonksiyon'); v.cap('N: Tutar fonksiyonunun sonucu · O: Adet × Fiyat', 2600)
    pg.evaluate("() => app.grid.scrollTo(0, 0)"); v.wait(400)

    v.cap('5) Yalın choose: işaret kutulu liste açılır; seçtikçe satıra  choose 1,3  yazılır, yazmaya devam edersiniz.')
    bar('list A choose', hold=2600, enter=False)
    cb = pg.locator('.xb-root input[type=checkbox]')
    if cb.count() >= 4:
        cb.nth(1).dispatch_event('click'); v.wait(900); cb.nth(3).dispatch_event('click'); v.wait(1500)
    v.shot('y_secim'); v.cap('Seçim satıra yazıldı. Ardından hedefi yazıp Enter\'a basmanız yeter.', 2600)
    pg.keyboard.press('Escape'); v.wait(300); pg.keyboard.press('Escape'); v.wait(400)

    v.cap('6) Bir hücreyi arama kutusu yapın: K10\'a ne yazarsanız Sayfa2\'de arar, Fiyat ve Kategori\'yi getirir.')
    bar('lookup K10 in Sayfa2 get Fiyat, Kategori to L10', hold=3200)
    sel(9, 10); pg.keyboard.type('Kulaklık', delay=60); pg.keyboard.press('Enter'); v.wait(1200)
    v.shot('y_lookup1'); v.cap('K10 = Kulaklık → fiyatı ve kategorisi yanına geldi.', 2200)
    sel(9, 10); pg.keyboard.type('Defter', delay=60); pg.keyboard.press('Enter'); v.wait(1200)
    v.shot('y_lookup2'); v.cap('K10\'u Defter yapınca sonuç kendiliğinden güncellendi.', 2400)

    v.cap('7) Grafik: x ve y\'yi söyleyin, yeri gösterin. Çoklu seri:  y Tutar, KDV  ya da  y1 … y2 …')
    bar('graph x Ürün, y Tutar to B17 name Satışlar', hold=3000, after=600)
    pg.evaluate("() => app.grid.scrollTo(30, 0)"); v.wait(1500)
    v.shot('y_grafik'); v.cap('Grafik B17 hücresine eklendi. Tür de yazılabilir:  add pie graph …', 3000)
    pg.evaluate("() => app.grid.scrollTo(0, 0)"); v.wait(400)

    v.cap('8) Hepsinin anlamı uygulamanın içinde: sağ panel > Formüller sekmesi (komut sözlüğü).')
    b = pg.locator('button', has_text='Formüller')
    if b.count():
        b.first.click(); v.wait(2200)
    v.shot('y_sozluk')
    q = pg.locator('.xp-search')
    if q.count():
        q.first.click(); pg.keyboard.type('lookup', delay=80); v.wait(2400); v.shot('y_sozluk_ara')
    v.cap('Sözcüğü ya da anlamını arayın; "Çubuğa koy" ve "Dene" düğmeleri var. İyi çalışmalar!', 3200)
    return v



def main():
    only = sys.argv[1] if len(sys.argv) > 1 else None
    if not only:
        shutil.rmtree(OUT, ignore_errors=True)
    os.makedirs(OUT, exist_ok=True)
    srv = start_server(); base = f'http://127.0.0.1:{srv.server_address[1]}'
    with sync_playwright() as pw:
        br = launch(pw)
        for name, fn in (('klasik', klasik), ('modern', modern), ('yeni_komutlar', yeni)):
            if only and only != name:
                continue
            v = fn(br, base); p = v.close()
            dst = os.path.join(OUT, f'Excello_kullanim_{name}.webm'); shutil.move(p, dst)
            print(name, 'video:', dst, os.path.getsize(dst), 'bayt', '| sayfa hataları:', v.errs)
        br.close()
    stop_server(srv)


if __name__ == '__main__':
    main()
