# -*- coding: utf-8 -*-
"""Asistan (js/ai.js) uçtan uca testleri — Python Playwright, SAHTE taşıyıcıyla (gerçek Claude çağrısı YOK).

Çalıştırma (proje kökünden):  python tests/ai_e2e.py [modern|klasik|…]
- Süreç içinde boş portlu yerel sunucu açar (tests/e2e_modern.py'deki yardımcılar), her test temiz profilde.
- Sonuç: "N geçti, M kaldı"; kalan varsa çıkış kodu 1. Ekran görüntüleri: tests/cikti/ai_*.png
"""
import json
import sys
import time
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from e2e_modern import start_server, launch, ROOT, OUT  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

RESULTS = []
ONLY = set(a.lower() for a in sys.argv[1:])


def ok(name, cond, detail=''):
    RESULTS.append((name, bool(cond), '' if cond else str(detail)))
    print(('  ✓ ' if cond else '  ✗ ') + name + ('' if cond else '  →  ' + str(detail)[:500]))
    return bool(cond)


def eq(name, got, want):
    return ok(name, got == want, f'beklenen {want!r}, gelen {got!r}')


# sahte köprü / API: fetch sarmalayıcısı (sayfa betiklerinden ÖNCE kurulur)
INIT = r"""
(() => {
  const real = window.fetch.bind(window);
  window.__calls = [];
  window.__mock = null;   // (url, opts) => Promise<Response> | undefined
  window.fetch = function (url, opts) {
    const u = String(url && url.url || url);
    if (/^http:\/\/127\.0\.0\.1:\d+\//.test(u) && !u.startsWith(location.origin) || /api\.anthropic\.com/.test(u)) {
      window.__calls.push({ url: u, method: (opts && opts.method) || 'GET', headers: Object.assign({}, opts && opts.headers), body: opts && typeof opts.body === 'string' ? opts.body : null });
      const r = window.__mock && window.__mock(u, opts || {});
      if (r) return r;
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    return real(url, opts);
  };
  navigator.sendBeacon = function (u) { window.__calls.push({ url: String(u), method: 'BEACON' }); return true; };
})();
"""

# sahte taşıyıcı: kuyruktaki yanıtları sırayla döndürür; istekleri kaydeder
FAKE = r"""
(q) => {
  window.__reqs = []; window.__queue = q.slice();
  XAI.setTransport(async req => {
    window.__reqs.push({ kind: req.kind, system: req.system, text: req.text, images: req.images.map(i => ({ mt: i.media_type, len: i.data.length })) });
    const r = window.__queue.shift();
    if (r === undefined) throw Object.assign(new Error('kuyruk boş'), { code: 'error', ai: true });
    if (r && r.__wait) return await new Promise((res, rej) => { req.signal.addEventListener('abort', () => rej(Object.assign(new Error('Durduruldu.'), { code: 'cancelled', ai: true }))); });
    if (r && r.__error) throw Object.assign(new Error(r.__error.message), { code: r.__error.code, ai: true });
    return { text: typeof r === 'string' ? r : JSON.stringify(r) };
  });
}
"""

INVOICE_HTML = """<!doctype html><meta charset=utf-8><body style="font:16px Arial;padding:18px;background:#fff;color:#111">
<h2 style="margin:0 0 10px">FATURA No: 2026-118</h2>
<table border=1 cellspacing=0 cellpadding=7 style="border-collapse:collapse;min-width:520px">
<tr style="background:#eee"><th>Ürün</th><th>Adet</th><th>Birim Fiyat</th></tr>
<tr><td>Kurşun Kalem</td><td>12</td><td>7,50 ₺</td></tr>
<tr><td>Spiralli Defter</td><td>5</td><td>48,00 ₺</td></tr>
<tr><td>Silgi</td><td>20</td><td>3,25 ₺</td></tr>
<tr><td>Cetvel 30 cm</td><td>8</td><td>15,90 ₺</td></tr>
<tr><td>Dosya Klasörü</td><td>3</td><td>1.250,00 ₺</td></tr>
</table></body>"""


def make_invoice_png(browser):
    p = OUT / 'ai_fatura.png'
    if not p.exists():
        pg = browser.new_page(viewport={'width': 620, 'height': 330})
        pg.set_content(INVOICE_HTML)
        pg.screenshot(path=str(p))
        pg.close()
    return p


class P:
    def __init__(self, browser, base, view='modern', w=1400, hgt=900, query=''):
        self.ctx = browser.new_context(viewport={'width': w, 'height': hgt}, locale='tr-TR')
        self.ctx.add_init_script(INIT)
        if view == 'klasik':
            self.ctx.add_init_script("try{localStorage.setItem('excello.ui','\"klasik\"')}catch(e){}")
        self.pg = self.ctx.new_page()
        self.errors = []
        self.pg.on('console', lambda m: self.errors.append(m.text) if m.type == 'error' else None)
        self.pg.on('pageerror', lambda e: self.errors.append('pageerror: ' + str(e)))
        self.view = view
        page = 'klasik.html' if view == 'klasik' else 'index.html'
        for attempt in range(2):   # yerel sunucu yük altında ara sıra bağlantı zaman aşımı verebiliyor: bir kez yeniden dene
            try:
                self.pg.goto(base + '/' + page + query, timeout=30000)
                self.pg.wait_for_function('window.XAI && window.XP && XP.panels && XP.panels.length > 0 && XP.panels[0].host.wb()', timeout=30000)
                break
            except Exception as e:
                if attempt:
                    raise RuntimeError(f'sayfa açılmadı: {e}; konsol: {self.errors[:5]}')
                self.errors.clear()
        self.pg.wait_for_timeout(300)

    def ev(self, js, arg=None):
        return self.pg.evaluate(js, arg) if arg is not None else self.pg.evaluate(js)

    def wbjson(self):
        return self.ev("() => { const w = XP.panels[0].host.wb(); const j = w.toJSON(); delete j.active; return JSON.stringify(j); }")

    def open_ai(self):
        btn = '#btnAI' if self.view == 'klasik' else '.m-aibtn'
        self.pg.locator(btn).first.click()
        self.pg.wait_for_selector('.xp-pane[data-pane="ai"].on .xai-root', timeout=5000)

    def send(self, text):
        ta = self.pg.locator('.xai-input')
        ta.fill(text)
        ta.press('Enter')

    def wait_prev(self, timeout=8000):
        self.pg.wait_for_selector('.xai-prevdlg', timeout=timeout)
        self.pg.wait_for_timeout(250)

    def dlg_btn(self, text):
        self.pg.locator('.xai-prevdlg .dlg-foot .btn', has_text=text).click()
        self.pg.wait_for_timeout(300)

    def close(self):
        self.ctx.close()

    def real_errors(self):
        return [e for e in self.errors if 'Failed to fetch' not in e and 'favicon' not in e]


PLAN_MAIN = {
    "say": "Görseldeki 4 ürünü yeni «Ürünler» sayfasına döktüm, %20 KDV fonksiyonunu yazıp çalıştırdım.",
    "actions": [
        {"type": "set_cells", "start": "new_sheet", "sheet_name": "Ürünler", "headers": ["Ürün", "Tarih", "Adet", "Fiyat"],
         "rows": [["Kurşun Kalem", "28.11.2026", 12, 7.5], ["Defter", "27.11.2026", 60, "1.250,50"], ["Silgi", "2026-11-26", 20, 3.25], ["Cetvel", None, 80, 15.9]],
         "formats": [{"column": "Fiyat", "kind": "para"}, {"column": "Tarih", "kind": "tarih"}]},
        {"type": "def", "code": "def KDV(Fiyat): return Fiyat * 0.20"},
        {"type": "run", "command": "KDV() all"},
        {"type": "run", "command": "color green if Adet > 50"},
        {"type": "run", "command": "append Sayfa2 choose Ürün", "choose_term": "Kulaklık"},
        {"type": "style", "range": "A1:E1", "bg": "#DCFCE7", "bold": True},
    ],
    "questions": []
}


def common_flow(B, base, view, inv_png):
    pre = 'modern' if view == 'modern' else 'klasik'
    p = P(B, base, view)
    try:
        p.open_ai()
        ok(f'{pre}: Asistan sekmesi açıldı', p.pg.locator('.xai-root').is_visible())
        tabs_ok = p.ev("() => [...document.querySelectorAll('.xp-tab')].every(b => { const r = b.getBoundingClientRect(), q = b.parentNode.getBoundingClientRect(); return r.right <= q.right + 1 && r.left >= q.left - 1; })")
        ok(f'{pre}: panel sekmelerinin hepsi görünür (taşma yok)', tabs_ok)
        ok(f'{pre}: örnek istemler görünüyor', p.pg.locator('.xai-chip').count() == 4)
        ok(f'{pre}: gizlilik satırı', 'başka hiçbir yere gönderilmez' in p.pg.locator('.xai-privacy').inner_text())
        p.pg.wait_for_function("document.querySelector('.xai-stxt').textContent.indexOf('denetleniyor') < 0", timeout=8000)
        st = p.pg.locator('.xai-stxt').inner_text()
        ok(f'{pre}: köprü + anahtar yok → "Bağlı değil" ve ne yapılacağı', 'Bağlı değil' in st and 'Excello.exe' in st and 'API anahtarı' in st, st)
        p.pg.locator('.xai-chip').first.click()
        ok(f'{pre}: örnek isteme tıklayınca kutuya geldi', 'KDV' in p.pg.locator('.xai-input').input_value())
        p.pg.screenshot(path=str(OUT / f'ai_{pre}_bos.png'))

        # --- görseller: seçici, sürükle-bırak, yapıştır, büyük görsel küçültme, PDF reddi, kaldır
        p.pg.locator('.xai-file').set_input_files(str(inv_png))
        p.pg.wait_for_function("document.querySelectorAll('.xai-thumb').length === 1", timeout=5000)
        ok(f'{pre}: dosya seçiciyle görsel eklendi', True)
        p.ev("""async () => {
          const cv = document.createElement('canvas'); cv.width = 3000; cv.height = 2000; const g = cv.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 3000, 2000);
          const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
          const dt = new DataTransfer(); dt.items.add(new File([blob], 'buyuk.png', { type: 'image/png' }));
          const root = document.querySelector('.xai-root');
          root.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
          root.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
        }""")
        p.pg.wait_for_function("document.querySelectorAll('.xai-thumb').length === 2", timeout=8000)
        big = p.ev("() => { const im = XAI.state.images[1]; return { w: im.w, h: im.h, type: im.type, resized: im.resized }; }")
        ok(f'{pre}: sürükle-bırak + büyük görsel 1600 px JPEG\'e küçüldü', big == {'w': 1600, 'h': 1067, 'type': 'image/jpeg', 'resized': True}, big)
        p.ev("""async () => {
          const cv = document.createElement('canvas'); cv.width = 40; cv.height = 30; cv.getContext('2d').fillRect(0, 0, 40, 30);
          const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
          const dt = new DataTransfer(); dt.items.add(new File([blob], 'pano.png', { type: 'image/png' }));
          document.querySelector('.xai-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        }""")
        p.pg.wait_for_function("document.querySelectorAll('.xai-thumb').length === 3", timeout=5000)
        ok(f'{pre}: panodan yapıştırılan görsel eklendi', True)
        p.ev("""() => { const dt = new DataTransfer(); dt.items.add(new File(['%PDF-1.4'], 'belge.pdf', { type: 'application/pdf' }));
          const inp = document.querySelector('.xai-file'); Object.defineProperty(inp, 'files', { value: dt.files, configurable: true }); inp.dispatchEvent(new Event('change')); }""")
        p.pg.wait_for_timeout(400)
        toast = p.ev("() => (document.getElementById('toast') || {}).textContent || ''")
        ok(f'{pre}: PDF reddedildi (anlaşılır ileti)', 'PDF desteklenmiyor' in toast and p.pg.locator('.xai-thumb').count() == 3, toast)
        p.pg.locator('.xai-thumb button').nth(2).click()
        p.pg.locator('.xai-thumb button').nth(1).click()
        eq(f'{pre}: küçük resim kaldırıldı', p.pg.locator('.xai-thumb').count(), 1)

        # --- istem → plan → ön izleme → Vazgeç
        p.ev(FAKE, [PLAN_MAIN, PLAN_MAIN])
        before = p.wbjson()
        undo0 = p.ev("() => XP.panels[0].host.wb().undoS.length")
        p.send('Bu resimdeki ürünleri tabloya dök ve %20 KDV hesaplayan fonksiyonu yazıp çalıştır')
        p.wait_prev()
        req = p.ev("() => window.__reqs[0]")
        ok(f'{pre}: istekte görsel base64 gitti', req['images'] and req['images'][0]['mt'] == 'image/png' and req['images'][0]['len'] > 1000, req['images'])
        ok(f'{pre}: bağlam: sayfalar, başlıklar, örnek satırlar, def, tarih', all(s in req['text'] for s in ['SAYFALAR:', 'Ürün', 'Sayfa2', 'MEVCUT FONKSİYONLAR', 'BUGÜN:', 'İSTEK:']), req['text'][:300])
        ok(f'{pre}: sistem istemi CARDS başvurusunu içeriyor', 'append … choose' in req['system'] and 'YALNIZ tek bir JSON' in req['system'])
        ok(f'{pre}: bağlam sınırlı (ilk 30 satır)', len(req['text']) < 12000, len(req['text']))
        ok(f'{pre}: ön izleme klasik ızgara', p.pg.locator('.xai-prevdlg .xp-pg').count() > 0 and p.pg.locator('.xai-prevdlg .xp-pg th', has_text='A').count() > 0)
        ok(f'{pre}: değişen hücreler vurgulu', p.pg.locator('.xai-prevdlg .xp-hl').count() >= 10)
        ok(f'{pre}: ön izlemede def kodu', 'def KDV' in p.pg.locator('.xai-prevdlg .xai-pdefs').inner_text())
        p.pg.screenshot(path=str(OUT / f'ai_{pre}_onizleme.png'))
        p.dlg_btn('Vazgeç')
        eq(f'{pre}: Vazgeç → kitap aynı', p.wbjson() == before, True)
        ok(f'{pre}: mesajda "Uygulanmadı" + yeniden ön izle', p.pg.locator('.xai-reapply').count() == 1)

        # --- Yeniden ön izle → Onayla
        p.pg.locator('.xai-reapply').click()
        p.wait_prev()
        if view == 'klasik':
            p.pg.keyboard.press('Enter')   # klasikte Enter = Onayla
            p.pg.wait_for_timeout(400)
        else:
            p.dlg_btn('Onayla')
        p.pg.wait_for_selector('.xai-undo', timeout=5000)
        r = p.ev("""() => { const w = XP.panels[0].host.wb(); const si = w.sheetIndex('Ürünler'); if (si < 0) return null;
          const c = (r, cc) => { const x = w.cell(si, r, cc); return x ? { v: x.v, f: x.f, nf: x.s && x.s.nf || null, bg: x.s && x.s.bg || null } : null; };
          const d = w.dims(si); const rows = []; for (let r = 0; r < d.rows; r++) { const a = []; for (let cc = 0; cc < d.cols; cc++) a.push(w.display(si, r, cc)); rows.push(a); }
          return { b2: c(1, 1), d2: c(1, 3), d3: c(2, 3), e1: c(0, 4), e2: c(1, 4), b4: c(3, 1), b5: c(4, 1), a3: c(2, 0), a1: c(0, 0), code: w.code, active: w.sheets[w.active].name, rows, undo: w.undoS.length }; }""")
        ok(f'{pre}: «Ürünler» sayfası açıldı ve etkin', r and r['active'] == 'Ürünler', r and r['active'])
        ok(f'{pre}: tarih hücresi sayı + tarih biçimi', r and isinstance(r['b2']['v'], (int, float)) and r['b2']['nf'] and 'yy' in r['b2']['nf'] and r['rows'][1][1] == '28.11.2026', r and r['b2'])
        ok(f'{pre}: ISO tarih de tarih oldu', r and r['rows'][3][1] == '26.11.2026', r and r['rows'][3])
        ok(f'{pre}: para: sayı + ₺ biçimi', r and r['d2']['v'] == 7.5 and '₺' in (r['d2']['nf'] or ''), r and r['d2'])
        ok(f'{pre}: "1.250,50" → 1250.5', r and r['d3']['v'] == 1250.5, r and r['d3'])
        ok(f'{pre}: okunamayan (null) hücre boş', r and (r['b5'] is None or (r['b5']['v'] is None and r['b5']['f'] is None)), r and r['b5'])
        ok(f'{pre}: def wb.code\'a girdi', r and 'def KDV(Fiyat): return Fiyat * 0.20' in r['code'])
        ok(f'{pre}: run KDV() → KDV sütunu formüllü', r and r['e1'] and r['e1']['v'] == 'KDV' and r['e2'] and r['e2']['f'], r and (r['e1'], r['e2']))
        ok(f'{pre}: color: Adet>50 satırı yeşil', r and r['a3'] and r['a3']['bg'], r and r['a3'])
        ok(f'{pre}: append … choose (choose_term) → Kulaklık eklendi', r and any(row[0] == 'Kulaklık' for row in r['rows']), r and r['rows'])
        ok(f'{pre}: style: başlık dolgusu', r and r['a1']['bg'] and r['a1']['bg'].lower() == '#dcfce7', r and r['a1'])
        eq(f'{pre}: TEK geri-al adımı', r and r['undo'] - undo0, 1)
        summ = p.pg.locator('.xai-applied').last.inner_text()
        ok(f'{pre}: sohbette uygulanan eylemlerin özeti', '«Ürünler» sayfası açıldı' in summ and 'hücre dolduruldu' in summ and 'def KDV güncellendi' in summ and 'KDV() all çalıştırıldı' in summ, summ)
        p.pg.screenshot(path=str(OUT / f'ai_{pre}_sonuc.png'))
        p.pg.locator('.xai-undo').click()
        p.pg.wait_for_timeout(400)
        eq(f'{pre}: "Geri al" hepsini geri aldı (hücreler + sayfa + def)', p.wbjson() == before, True)
        ok(f'{pre}: geri alınca etiket', p.pg.locator('.xai-tag', has_text='Geri alındı').count() == 1)
        p.pg.keyboard.press('Escape')

        # --- bozuk JSON → düzeltme turu
        fixed = {"say": "G2'ye toplam yazdım.", "actions": [{"type": "set_formula", "cell": "K2", "formula": "=TOPLA(F2:F15)"}], "questions": []}
        p.ev(FAKE, ['Tabii! İşte plan: {"say": "x", "actions": [ {"type":', fixed])
        p.send('Tutar toplamını K2 hücresine yaz')
        p.wait_prev()
        kinds = p.ev("() => window.__reqs.map(r => r.kind)")
        eq(f'{pre}: bozuk JSON → bir düzeltme turu', kinds, ['ask', 'repair'])
        ok(f'{pre}: düzeltme turunda görsel yeniden gönderilmedi', p.ev("() => window.__reqs[1].images.length") == 0)
        p.dlg_btn('Onayla')
        k2 = p.ev("() => { const w = XP.panels[0].host.wb(); const c = w.cell(0, 1, 10); return c && c.f; }")
        eq(f'{pre}: TR formül İngilizce saklandı', k2, 'SUM(F2:F15)')

        # --- eylem hatası → düzeltme isteği
        bad = {"say": "", "actions": [{"type": "run", "command": "color green if Adt > 50"}], "questions": []}
        good = {"say": "Boyadım.", "actions": [{"type": "run", "command": "color green if Adet > 50"}], "questions": []}
        p.ev(FAKE, [bad, good])
        p.send("Adet 50'den büyük satırları yeşile boya")
        p.wait_prev()
        eq(f'{pre}: hatalı komut → kopyada denenip düzeltme istendi', p.ev("() => window.__reqs.map(r => r.kind)"), ['ask', 'fix'])
        ok(f'{pre}: düzeltme isteğinde hata iletisi var', 'Adt' in p.ev("() => window.__reqs[1].text"))
        p.dlg_btn('Onayla')
        green = p.ev("() => { const w = XP.panels[0].host.wb(); const c = w.cell(0, 1, 0); return c && c.s && c.s.bg; }")
        ok(f'{pre}: color komutu çalıştı', bool(green), green)

        # --- tehlikeli eylem: move + dolu hücrenin üzerine yazma
        danger = {"say": "Bitti olanları taşıyorum.", "actions": [
            {"type": "set_cells", "start": "J1", "rows": [["Not"], ["x"]]},
            {"type": "set_cells", "start": "A2", "rows": [["Kalem (düzeltildi)"]]},
            {"type": "run", "command": "move to Arsiv if Durum == \"Bitti\""}], "questions": []}
        p.ev(FAKE, [danger])
        n0 = p.ev("() => { const w = XP.panels[0].host.wb(); return [w.dims(0).rows, w.undoS.length, w.dims(w.sheetIndex('Arsiv')).rows]; }")
        p.send('Durumu Bitti olanları Arsiv sayfasına taşı')
        p.wait_prev()
        dz = p.pg.locator('.xai-prevdlg .xai-danger').inner_text()
        ok(f'{pre}: tehlike uyarısı (taşıma + üzerine yazma) kırmızı kutuda', 'TAŞINACAK' in dz and 'dolu hücrenin üzerine' in dz, dz)
        ok(f'{pre}: sohbette tehlikeli adım işaretli', p.pg.locator('.xai-acts li.d').count() >= 1)
        p.pg.screenshot(path=str(OUT / f'ai_{pre}_tehlike.png'))
        p.dlg_btn('Onayla')
        n1 = p.ev("() => { const w = XP.panels[0].host.wb(); return [w.dims(0).rows, w.undoS.length, w.dims(w.sheetIndex('Arsiv')).rows, w.display(0, 1, 0)]; }")
        ok(f'{pre}: move: 3 satır Arsiv\'e taşındı', n1[0] == n0[0] - 3 and n1[2] >= 4 and n1[3] == 'Kalem (düzeltildi)', (n0, n1))
        eq(f'{pre}: tehlikeli plan da tek adım', n1[1] - n0[1], 1)
        p.ev("() => XP.panels[0].host.wb().undo()")
        n2 = p.ev("() => { const w = XP.panels[0].host.wb(); return [w.dims(0).rows, w.display(0, 1, 0)]; }")
        ok(f'{pre}: Ctrl+Z (wb.undo) tek adımda geri aldı', n2[0] == n0[0] and n2[1] == 'Kalem', n2)

        # --- choose_term olmadan choose → kullanıcıya kutu
        p.ev(FAKE, [{"say": "", "actions": [{"type": "run", "command": "append Sayfa2 choose Ürün"}], "questions": []}])
        p.send('Sayfa2\'den bir ürün ekle')
        p.pg.wait_for_selector('.xp-cb-inp', timeout=6000)
        inp = p.pg.locator('.xp-cb-inp').first
        inp.fill('Lamba'); p.pg.wait_for_timeout(500); inp.press('Enter')
        p.wait_prev()
        p.dlg_btn('Onayla')
        last = p.ev("() => { const w = XP.panels[0].host.wb(); const d = w.dims(0); for (let r = d.rows - 1; r > 0; r--) { const t = w.display(0, r, 0); if (t) return t; } return ''; }")
        eq(f'{pre}: choose kutusu açıldı, seçilen kayıt eklendi', last, 'Lamba')

        # --- soru → yanıt kutusu → takip isteği
        p.ev(FAKE, [{"say": "Hangi sayfayı kastettiniz?", "actions": [], "questions": ["Hangi sayfa: Sayfa1 mi Sayfa2 mi?"]},
                    {"say": "Tamam.", "actions": [], "questions": []}])
        p.send('Onları kırmızı yap')
        p.pg.wait_for_selector('.xai-qs', timeout=5000)
        ok(f'{pre}: model sorusu gösterildi', 'Sayfa1 mi' in p.pg.locator('.xai-qs').last.inner_text())
        p.pg.locator('.xai-qin').last.fill('Sayfa1')
        p.pg.locator('.xai-qin').last.press('Enter')
        p.pg.wait_for_function("window.__reqs.length === 2", timeout=5000)
        t2 = p.ev("() => window.__reqs[1].text")
        ok(f'{pre}: takip isteğinde önceki konuşma özeti var', 'ÖNCEKİ KONUŞMA' in t2 and 'Hangi sayfa' in t2 and 'Sayfa1' in t2.split('İSTEK:')[1], t2[-400:])

        # --- komut çubuğu "? …" asistana gider
        p.pg.keyboard.press('Escape')
        p.ev(FAKE, [{"say": "Merhaba", "actions": [], "questions": []}])
        bar = '#fInput' if view == 'klasik' else '.xp-cinp'
        p.pg.locator(bar).first.click()
        p.pg.locator(bar).first.fill('? toplamı göster')
        p.pg.locator(bar).first.press('Enter')
        p.pg.wait_for_function("window.__reqs.length === 1", timeout=5000)
        ok(f'{pre}: komut çubuğunda "? …" asistana gitti', 'toplamı göster' in p.ev("() => window.__reqs[0].text"))
        cell_a1 = p.ev("() => XP.panels[0].host.wb().display(0, 0, 0)")
        ok(f'{pre}: "?" metni hücreye yazılmadı', '?' not in cell_a1, cell_a1)

        # --- tabloya doğrudan görsel bırakma
        p.ev("() => XAI._reset()")
        p.ev("""async () => {
          const cv = document.createElement('canvas'); cv.width = 50; cv.height = 50; cv.getContext('2d').fillRect(0, 0, 50, 50);
          const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
          const dt = new DataTransfer(); dt.items.add(new File([blob], 'tablo.png', { type: 'image/png' }));
          const tgt = document.querySelector('#gridWrap, .m-main, #m') || document.body;
          tgt.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
          tgt.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
        }""")
        p.pg.wait_for_function("document.querySelectorAll('.xai-thumb').length === 1", timeout=5000)
        ok(f'{pre}: tabloya bırakılan görsel asistana eklendi', True)

        # --- iptal (Durdur)
        p.ev(FAKE, [{"__wait": True}])
        p.send('uzun iş')
        p.pg.wait_for_selector('.xai-run.on', timeout=3000)
        ok(f'{pre}: çalışırken ilerleme + geçen süre', ' sn' in p.pg.locator('.xai-rtxt').inner_text())
        p.pg.locator('.xai-stop').click()
        p.pg.wait_for_selector('.xai-errbox', timeout=4000)
        ok(f'{pre}: Durdur → "Durduruldu" + Yeniden dene', 'Durduruldu' in p.pg.locator('.xai-errbox').last.inner_text() and p.pg.locator('.xai-retry').count() >= 1)
        p.ev(FAKE, [{"say": "Yeniden denendi", "actions": [], "questions": []}])
        p.pg.locator('.xai-retry').last.click()
        p.pg.wait_for_function("[...document.querySelectorAll('.xai-say')].some(e => e.textContent.includes('Yeniden denendi'))", timeout=4000)
        ok(f'{pre}: "Yeniden dene" aynı isteği gönderdi', 'uzun iş' in p.ev("() => window.__reqs[0].text"))
        errs = p.real_errors()
        ok(f'{pre}: konsolda hata yok', not errs, errs[:5])
    finally:
        p.close()


def api_key_flow(B, base, inv_png):
    p = P(B, base, 'modern')
    try:
        p.open_ai()
        p.ev("() => XAI.setTransport(null)")
        # köprü yok + anahtar yok
        p.send('merhaba')
        p.pg.wait_for_selector('.xai-errbox', timeout=5000)
        t = p.pg.locator('.xai-errbox').last.inner_text()
        ok('API: köprü yok + anahtar yok → anlaşılır ileti', 'Bağlı değil' in t and 'Excello.exe' in t, t)
        # ayarlar: kaydet / sil
        p.pg.locator('.xai-gear').click()
        ok('API: ayarlarda anahtar kutusu gizli (password)', p.pg.locator('.xai-key').get_attribute('type') == 'password')
        ok('API: "yalnız api.anthropic.com" notu', 'yalnız api.anthropic.com' in p.pg.locator('.xai-set').inner_text())
        p.pg.locator('.xai-key').fill('sk-ant-test-1234567890abcd')
        p.pg.locator('.xai-keysave').click()
        p.pg.wait_for_timeout(400)
        eq('API: anahtar localStorage\'a kaydedildi', p.ev("() => JSON.parse(localStorage.getItem('excello.ai.key'))"), 'sk-ant-test-1234567890abcd')
        ok('API: kutuda anahtar maskeli', 'sk-ant-…abcd' in p.pg.locator('.xai-saved').inner_text(), p.pg.locator('.xai-saved').inner_text())
        p.pg.wait_for_function("document.querySelector('.xai-stxt').textContent.includes('API anahtarıyla bağlı')", timeout=5000)
        ok('API: durum "API anahtarıyla bağlı"', True)
        ok('API: model seçici (varsayılan Opus 5.5)', p.pg.locator('.xai-apimodel').input_value() == 'claude-opus-5-5')
        p.pg.screenshot(path=str(OUT / 'ai_ayarlar.png'))
        p.pg.locator('.xai-gear').click()
        # 401
        p.ev("() => { window.__calls = []; window.__mock = (u) => /anthropic/.test(u) ? Promise.resolve(new Response(JSON.stringify({type:'error',error:{type:'authentication_error',message:'invalid x-api-key'}}), {status: 401, headers: {'content-type':'application/json'}})) : undefined; }")
        p.send('merhaba')
        p.pg.wait_for_function("document.querySelectorAll('.xai-errbox').length === 2", timeout=5000)
        ok('API: 401 → "API anahtarı geçersiz (401)"', 'geçersiz (401)' in p.pg.locator('.xai-errbox').last.inner_text())
        # istek biçimi + 400 şema reddi → sade istekle yeniden + başarılı plan
        plan = {"say": "Tamam", "actions": [{"type": "set_formula", "cell": "K3", "formula": "=SUM(F2:F15)"}], "questions": []}
        p.ev("""(plan) => { window.__calls = []; let n = 0; window.__mock = (u, o) => { if (!/anthropic/.test(u)) return undefined; n++;
            if (n === 1) return Promise.resolve(new Response(JSON.stringify({type:'error',error:{type:'invalid_request_error',message:'output_config.format: schema too complex'}}), {status: 400}));
            return Promise.resolve(new Response(JSON.stringify({id:'m', type:'message', role:'assistant', model:'claude-opus-5-5', stop_reason:'end_turn', content:[{type:'text', text: JSON.stringify(plan)}]}), {status: 200})); }; }""", plan)
        p.pg.locator('.xai-file').set_input_files(str(inv_png))
        p.pg.wait_for_function("document.querySelectorAll('.xai-thumb').length === 1", timeout=5000)
        p.send('K3\'e toplam')
        p.wait_prev()
        calls = p.ev("() => window.__calls.filter(c => /anthropic/.test(c.url))")
        ok('API: 400 (şema) → sade istekle bir kez daha', len(calls) == 2, len(calls))
        c0 = calls[0]; b0 = json.loads(c0['body']); b1 = json.loads(calls[1]['body'])
        hd = {k.lower(): v for k, v in c0['headers'].items()}
        ok('API: başlıklar (x-api-key, anthropic-version, browser-access, content-type)',
           hd.get('x-api-key') == 'sk-ant-test-1234567890abcd' and hd.get('anthropic-version') == '2026-10-21' and hd.get('anthropic-dangerous-direct-browser-access') == 'true' and hd.get('content-type') == 'application/json', hd)
        ok('API: adres yalnız api.anthropic.com/v1/messages', all(c['url'] == 'https://api.anthropic.com/v1/messages' for c in calls))
        ok('API: model + max_tokens + system', b0['model'] == 'claude-opus-5-5' and b0['max_tokens'] == 16000 and 'YALNIZ tek bir JSON' in b0['system'])
        ok('API: yapılandırılmış çıktı şeması', b0.get('output_config', {}).get('format', {}).get('type') == 'json_schema' and 'actions' in b0['output_config']['format']['schema']['properties'])
        ok('API: fallbacks "default" + beta başlığı', b0.get('fallbacks') == 'default' and hd.get('anthropic-beta') == 'server-side-fallback-2026-07-01')
        cont = b0['messages'][0]['content']
        ok('API: görsel bloğu base64 + metin sonda', cont[0]['type'] == 'image' and cont[0]['source']['type'] == 'base64' and cont[0]['source']['media_type'] == 'image/png' and cont[-1]['type'] == 'text' and 'İSTEK:' in cont[-1]['text'])
        ok('API: ikinci istekte output_config / fallbacks yok', 'output_config' not in b1 and 'fallbacks' not in b1 and 'anthropic-beta' not in {k.lower() for k in calls[1]['headers']})
        p.dlg_btn('Vazgeç')
        # zaman aşımı
        p.ev("() => { XAI.state.timeoutMs = 1200; window.__mock = (u, o) => /anthropic/.test(u) ? new Promise((res, rej) => o.signal.addEventListener('abort', () => rej(o.signal.reason))) : undefined; }")
        p.send('yavaş')
        p.pg.wait_for_function("[...document.querySelectorAll('.xai-errbox')].some(e => e.textContent.includes('Zaman aşımı'))", timeout=6000)
        ok('API: zaman aşımı iletisi', True)
        # iptal
        p.ev("() => { XAI.state.timeoutMs = 200000; }")
        p.send('yavaş 2')
        p.pg.wait_for_selector('.xai-run.on', timeout=3000)
        p.pg.locator('.xai-stop').click()
        p.pg.wait_for_function("[...document.querySelectorAll('.xai-errbox')].some(e => e.textContent.includes('Durduruldu'))", timeout=4000)
        ok('API: Durdur → istek iptal', True)
        # çevrimdışı
        p.ctx.set_offline(True)
        p.send('çevrimdışı')
        p.pg.wait_for_function("[...document.querySelectorAll('.xai-errbox')].some(e => e.textContent.includes('İnternet bağlantısı yok'))", timeout=4000)
        ok('API: çevrimdışı → anlaşılır ileti', True)
        p.ctx.set_offline(False)
        # anahtarı sil
        p.pg.locator('.xai-gear').click()
        p.pg.locator('.xai-keydel').click()
        p.pg.wait_for_timeout(300)
        ok('API: "Sil" anahtarı kaldırdı', p.ev("() => localStorage.getItem('excello.ai.key')") is None)
        p.pg.wait_for_function("document.querySelector('.xai-stxt').textContent.includes('Bağlı değil')", timeout=5000)
        ok('API: silince durum "Bağlı değil"', True)
        errs = p.real_errors()
        ok('API: konsolda hata yok', not errs, errs[:5])
    finally:
        p.close()


def bridge_flow(B, base):
    p = P(B, base, 'modern', query='?ai=45678.' + 'ab' * 24)
    try:
        url = p.pg.url
        ok('köprü: belirteç URL\'den alındı ve adresten silindi', 'ai=' not in url and p.ev("() => sessionStorage.getItem('excello.ai.bridge')") == '45678.' + 'ab' * 24, url)
        beats = p.ev("() => window.__calls.filter(c => c.url.includes('/nabiz')).length")
        ok('köprü: açılışta nabız', beats >= 1, beats)
        ok('köprü: nabızda belirteç başlığı', p.ev("() => window.__calls.find(c => c.url.includes('/nabiz')).headers['X-Excello-Token']") == 'ab' * 24)
        # durum: giriş yapılmış
        p.ev("""() => { window.__mock = (u, o) => {
            if (u.endsWith('/durum')) return Promise.resolve(new Response(JSON.stringify({ok:true, cli:true, version:'2.1.332', loggedIn:true, plan:'max'})));
            if (u.endsWith('/nabiz')) return Promise.resolve(new Response('{"ok":true}'));
            if (u.endsWith('/ai')) return Promise.resolve(new Response(JSON.stringify({ok:true, text: JSON.stringify({say:'Köprüden', actions:[], questions:[]}), model:'claude-opus-5-5'})));
            if (u.endsWith('/iptal')) return Promise.resolve(new Response('{"ok":true}'));
          }; }""")
        p.open_ai()
        p.ev("() => XAI.setTransport(null)")
        p.pg.wait_for_function("document.querySelector('.xai-stxt').textContent.includes('Claude hesabınızla bağlı')", timeout=6000)
        ok('köprü: durum "Claude hesabınızla bağlı"', True)
        p.send('selam')
        p.pg.wait_for_function("[...document.querySelectorAll('.xai-say')].some(e => e.textContent.includes('Köprüden'))", timeout=5000)
        call = p.ev("() => window.__calls.filter(c => c.url.endsWith('/ai'))[0]")
        b = json.loads(call['body'])
        ok('köprü: /ai isteği içerik blokları + belirteç', call['headers'].get('X-Excello-Token') == 'ab' * 24 and b['content'][-1]['type'] == 'text' and 'YALNIZ tek bir JSON' in b['content'][-1]['text'])
        # köprü hata kodları
        for code, msg, want in [('login', 'Claude hesabına giriş yapılmamış: bir kez komut isteminde `claude` çalıştırıp giriş yapın.', 'giriş yapılmamış'),
                                ('quota', 'Kota doldu: Claude kullanım sınırına ulaşıldı.', 'Kota doldu'),
                                ('timeout', 'Zaman aşımı: Claude 180 sn içinde yanıt vermedi.', 'Zaman aşımı'),
                                ('not_installed', 'Claude Code kurulu değil: …', 'kurulu değil')]:
            p.ev("""([code, msg]) => { const old = window.__mock; window.__mock = (u, o) => u.endsWith('/ai') ? Promise.resolve(new Response(JSON.stringify({ok:false, code, message: msg}))) : old(u, o); }""", [code, msg])
            p.send('dene ' + code)
            p.pg.wait_for_function("(w) => [...document.querySelectorAll('.xai-errbox')].some(e => e.textContent.includes(w))", arg=want, timeout=5000)
            ok(f'köprü: {code} → "{want}"', True)
            p.ev("() => { const old = window.__mock; window.__mock = (u, o) => u.endsWith('/ai') ? Promise.resolve(new Response(JSON.stringify({ok:true, text:'{\"say\":\"\",\"actions\":[],\"questions\":[]}'}))) : old(u, o); }")
        # köprü kapalı
        p.ev("() => { window.__mock = () => undefined; }")
        p.send('kapalı')
        p.pg.wait_for_function("[...document.querySelectorAll('.xai-errbox')].some(e => e.textContent.includes('başlatıcısı yanıt vermiyor'))", timeout=8000)
        ok('köprü: kapalıysa "başlatıcısı yanıt vermiyor"', True)
        # görünüm geçişi: belirteç taşınıyor
        p.pg.locator('.m-uisw-b[data-ui="klasik"]').click()
        p.pg.wait_for_url('**/klasik.html*', timeout=10000)
        p.pg.wait_for_function('window.XAI', timeout=10000)
        ok('köprü: klasiğe geçince belirteç sessionStorage\'da', p.ev("() => XAI.bridge() && XAI.bridge().port") == 45678)
        p.pg.wait_for_timeout(300)
        ok('köprü: klasikte de nabız', p.ev("() => window.__calls.filter(c => c.url.includes('/nabiz')).length") >= 1)
        p.ev("() => window.dispatchEvent(new PageTransitionEvent('pagehide'))")
        ok('köprü: pagehide → "kapanıyor" işareti (sendBeacon)', p.ev("() => window.__calls.some(c => c.method === 'BEACON' && c.url.includes('kapan=1') && c.url.includes('t='))"))
        errs = p.real_errors()
        ok('köprü: konsolda hata yok', not errs, errs[:5])
    finally:
        p.close()


def dark_and_narrow(B, base):
    p = P(B, base, 'modern')
    try:
        p.ev("() => document.documentElement.classList.add('dark')")
        p.open_ai()
        p.ev(FAKE, [{"say": "Koyu temada plan.", "actions": [{"type": "run", "command": "del if Adet == 0"}], "questions": []}])
        p.send('Adedi 0 olanları sil')
        p.wait_prev()
        ok('koyu: silme uyarısı', 'SİLİNECEK' in p.pg.locator('.xai-prevdlg .xai-danger').inner_text())
        p.pg.screenshot(path=str(OUT / 'ai_koyu_onizleme.png'))
        p.dlg_btn('Vazgeç')
        p.pg.screenshot(path=str(OUT / 'ai_koyu.png'))
        p.close()
        p = P(B, base, 'modern', w=420, hgt=860)
        p.open_ai()
        p.pg.wait_for_timeout(600)
        p.pg.screenshot(path=str(OUT / 'ai_dar.png'))
        ok('dar ekran: yazı kutusu görünür', p.pg.locator('.xai-input').is_visible())
        errs = p.real_errors()
        ok('koyu/dar: konsolda hata yok', not errs, errs[:5])
    finally:
        p.close()


def unit_parse(B, base):
    p = P(B, base, 'modern')
    try:
        r = p.ev("""() => [
          XAI.parsePlan('```json\\n{"say":"a","actions":[],"questions":[]}\\n```').say,
          XAI.parsePlan('Plan: {"say":"b, {x}","actions":[{"type":"def","code":"def A(B): return B"},],"questions":[]} bitti').actions.length,
          !!XAI.parsePlan('{"say":"c","actions":[{"type":"uçur"}]}').error,
          !!XAI.parsePlan('{"say":"d","actions":[{"type":"set_formula"}]}').error,
          XAI.parsePlan('{"say":"e","actions":[{"type":"set_cells","start":"A1","rows":[[1]],"formats":{"A":"para"}}]}').actions[0].formats[0].kind,
          !!XAI.parsePlan('düz metin').error
        ]""")
        eq('ayıklama: kod bloğu / ön metin / sondaki virgül / bilinmeyen tür / eksik alan / biçim haritası', r, ['a', 1, True, True, 'para', True])
    finally:
        p.close()


TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


def main():
    t0 = time.time()
    srv = start_server()
    base = f'http://127.0.0.1:{srv.server_address[1]}'
    with sync_playwright() as pw:
        B = launch(pw)
        inv = make_invoice_png(B)
        groups = [('parse', lambda: unit_parse(B, base)), ('modern', lambda: common_flow(B, base, 'modern', inv)), ('api', lambda: api_key_flow(B, base, inv)),
                  ('kopru', lambda: bridge_flow(B, base)), ('koyu', lambda: dark_and_narrow(B, base))]
        if (ROOT / 'klasik.html').read_text(encoding='utf-8').find('js/ai.js') >= 0:
            groups.append(('klasik', lambda: common_flow(B, base, 'klasik', inv)))
        else:
            print('  ! klasik.html henüz js/ai.js yüklemiyor: klasik testleri atlandı')
        for name, fn in groups:
            if ONLY and name not in ONLY:
                continue
            print(f'— {name}')
            try:
                fn()
            except Exception as e:
                ok(f'{name}: beklenmeyen hata', False, ''.join(traceback.format_exception_only(type(e), e)).strip())
                traceback.print_exc()
        B.close()
    srv.shutdown()
    n_ok = sum(1 for r in RESULTS if r[1]); n_bad = len(RESULTS) - n_ok
    print(f'\n{n_ok} geçti, {n_bad} kaldı  ({time.time() - t0:.0f} sn)')
    for r in RESULTS:
        if not r[1]:
            print('  ✗', r[0], '→', r[2][:300])
    sys.exit(1 if n_bad else 0)


if __name__ == '__main__':
    main()
