# -*- coding: utf-8 -*-
"""GERÇEK köprü denemesi: deneme exe'si (tests/cikti/Excello_test.exe) → tarayıcı → sayfa → köprü → Claude Code (claude -p).
Kullanıcının Claude kotasından düşer: 2 asıl çağrı (+ gerekirse düzeltme turu). Gerekmedikçe koşmayın.

Çalıştırma:  python tests/ai_kopru_gercek.py
- Exe, EXCELLO_TARAYICI / EXCELLO_PROFIL / EXCELLO_EK_ARG ile Playwright'ın Chromium'unu GEÇİCİ profille ve
  uzaktan hata ayıklama portuyla, görünmez (headless) açar; test ona CDP ile bağlanır. Kullanıcının Edge'ine / profiline dokunulmaz.
- Yalnız kendi başlattığı süreçleri kapatır.
"""
import glob
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from playwright.sync_api import sync_playwright  # noqa: E402

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'tests' / 'cikti'
EXE = OUT / 'Excello_test.exe'
RESULTS = []


def ok(name, cond, detail=''):
    RESULTS.append((name, bool(cond)))
    print(('  ✓ ' if cond else '  ✗ ') + name + ('' if cond else '  →  ' + str(detail)[:700]))
    return bool(cond)


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


def chrome_exe():
    base = os.path.join(os.environ.get('LOCALAPPDATA', ''), 'ms-playwright')
    c = sorted(glob.glob(os.path.join(base, 'chromium-*', 'chrome-win64', 'chrome.exe')))
    if not c:
        raise SystemExit('Playwright Chromium bulunamadı')
    return c[-1]


def pids(name):
    r = subprocess.run(['tasklist', '/FI', f'IMAGENAME eq {name}', '/FO', 'CSV', '/NH'], capture_output=True, text=True, errors='replace')
    out = set()
    for line in r.stdout.splitlines():
        parts = [x.strip('"') for x in line.split('","')]
        if len(parts) > 1 and parts[1].isdigit():
            out.add(int(parts[1]))
    return out


def wait_prev(pg, t=240000):
    pg.wait_for_selector('.xai-prevdlg, .xai-errbox, .xai-qs', timeout=t)
    pg.wait_for_timeout(300)


ONLY_CLOSE = "--yalniz-kapanis" in sys.argv   # Claude çağırmadan yalnız yaşam döngüsü (kota harcamaz)


class _SkipAi(Exception):
    pass


def kill_profile_chrome(prof):
    ps = ("Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -like '*" + Path(prof).name +
          "*' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }")
    subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True)


def close_browser(B):
    # kullanıcının pencereyi kapatması gibi: tarayıcı süreci kapanır (connect_over_cdp'de B.close() yalnız bağlantıyı keser)
    try:
        B.new_browser_cdp_session().send('Browser.close')
    except Exception:
        pass


def main():
    if not EXE.exists():
        raise SystemExit('Önce: python tests/ai_derle.py')
    inv = OUT / 'ai_fatura.png'
    if not inv.exists():
        raise SystemExit('Önce: python tests/ai_e2e.py (fatura görselini üretir)')
    prof = tempfile.mkdtemp(prefix='excello_kopru_')
    port = free_port()
    env = dict(os.environ, EXCELLO_TARAYICI=chrome_exe(), EXCELLO_PROFIL=prof,
               EXCELLO_EK_ARG=f'--remote-debugging-port={port} --headless=new')
    before_exe = pids('Excello_test.exe')
    launcher = subprocess.Popen([str(EXE)], env=env)
    print('başlatıcı pid', launcher.pid)
    t0 = time.time()
    tc = None
    try:
        with sync_playwright() as pw:
            B = None
            for _ in range(60):
                try:
                    B = pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}'); break
                except Exception:
                    time.sleep(0.5)
            ok('exe tarayıcıyı açtı (CDP bağlandı)', B is not None)
            ctx = B.contexts[0]
            pg = None
            for _ in range(60):
                pages = [p for p in ctx.pages if 'index.html' in p.url or 'klasik.html' in p.url]
                if pages:
                    pg = pages[0]; break
                time.sleep(0.5)
            pg.wait_for_function('window.XAI && XP.panels.length > 0', timeout=30000)
            ok('sayfa file:// üzerinden açıldı', pg.url.startswith('file:///'), pg.url)
            ok('belirteç URL\'den alındı (adresten silindi)', 'ai=' not in pg.url and pg.evaluate("() => !!XAI.bridge()"), pg.url)
            st = pg.evaluate("() => XAI.status(true)")
            ok('durum: Claude hesabınızla bağlı', st['mode'] == 'bridge', st)
            print('   ', st['detail'])
            # /ai çağrılarını say
            pg.evaluate("""() => { window.__ai = []; const f = window.fetch; window.fetch = function (u, o) { if (String(u).endsWith('/ai')) window.__ai.push(Date.now()); return f.apply(this, arguments); }; }""")
            pg.evaluate("() => XAI.open()")
            pg.wait_for_selector('.xai-root', timeout=5000)

            if not ONLY_CLOSE:
                t = time.time()
                pg.fill('.xai-input', "Adet 50'den büyük satırları yeşile boya")
                pg.press('.xai-input', 'Enter')
                wait_prev(pg)
                m = pg.evaluate("() => { const m = XAI.state.msgs.filter(x => x.role !== 'user').pop(); return m && { role: m.role, say: m.say, actions: m.actions, raw: m.raw, text: m.text }; }")
                print(f'    (a) {time.time() - t:.0f} sn · {json.dumps(m, ensure_ascii=False)[:600]}')
                ok('(a) metin istemi → geçerli plan', m and m['role'] == 'assistant' and m['actions'], m)
                raw = (m or {}).get('raw') or ''
                ok('(a) yanıt yalnız JSON (CLAUDE.md etkisi yok: özet dosyası / kota sorusu yok)', raw.strip().startswith('{') and raw.strip().endswith('}') and 'IS_OZET' not in raw and '/usage' not in raw and 'kota' not in raw.lower(), raw[:300])
                ok('(a) plan color komutu içeriyor', any(a.get('type') == 'run' and 'color' in a.get('command', '') and '50' in a.get('command', '') for a in ((m or {}).get('actions') or [])), m and m['actions'])
                if pg.locator('.xai-prevdlg').count():
                    pg.locator('.xai-prevdlg .dlg-foot .btn', has_text='Onayla').click()
                    pg.wait_for_timeout(500)
                green = pg.evaluate("() => { const w = XP.panels[0].host.wb(); const r = []; for (let i = 1; i < 15; i++) { const c = w.cell(0, i, 0); if (c && c.s && c.s.bg) r.push(i + 1); } return r; }")
                ok('(a) Adet>50 satırları boyandı (2, 3, 6, 12)', green == [2, 3, 6, 12], green)

                # (b) gerçek görsel
                t = time.time()
                pg.set_input_files('.xai-file', str(inv))
                pg.wait_for_selector('.xai-thumb', timeout=5000)
                pg.fill('.xai-input', 'Bu resimdeki faturadaki ürünleri yeni bir sayfaya tablo olarak dök (Ürün, Adet, Birim Fiyat).')
                pg.press('.xai-input', 'Enter')
                pg.wait_for_function("XAI.state.msgs.filter(x => x.role !== 'user').length >= 2", timeout=240000)
                wait_prev(pg)
                m = pg.evaluate("() => { const m = XAI.state.msgs.filter(x => x.role !== 'user').pop(); return m && { role: m.role, say: m.say, actions: m.actions, raw: m.raw, text: m.text }; }")
                print(f'    (b) {time.time() - t:.0f} sn · {json.dumps(m, ensure_ascii=False)[:900]}')
                sc = [a for a in ((m or {}).get('actions') or []) if a.get('type') == 'set_cells']
                rows = sc[0]['rows'] if sc else []
                want = [['Kurşun Kalem', 12, 7.5], ['Spiralli Defter', 5, 48], ['Silgi', 20, 3.25], ['Cetvel 30 cm', 8, 15.9], ['Dosya Klasörü', 3, 1250]]
                norm = [[r[0], float(r[1]), float(r[2])] if len(r) >= 3 and isinstance(r[1], (int, float)) and isinstance(r[2], (int, float)) else r for r in rows]
                ok('(b) görseldeki 5 satır birebir (ad, adet, fiyat sayı olarak)', norm == [[a, float(b), float(c)] for a, b, c in want], rows)
                ok('(b) başlıklar görseldeki gibi', sc and [h.strip() for h in sc[0].get('headers', [])][:3] == ['Ürün', 'Adet', 'Birim Fiyat'], sc and sc[0].get('headers'))
                if pg.locator('.xai-prevdlg').count():
                    pg.screenshot(path=str(OUT / 'ai_gercek_gorsel_onizleme.png'))
                    pg.locator('.xai-prevdlg .dlg-foot .btn', has_text='Onayla').click()
                    pg.wait_for_timeout(500)
                pg.screenshot(path=str(OUT / 'ai_gercek_sonuc.png'))
                ncalls = pg.evaluate("() => window.__ai.length")
                print('    köprüye giden /ai çağrısı:', ncalls)
                tmp = Path(os.environ['LOCALAPPDATA']) / 'Excello' / 'ai_tmp'
                ok('ai_tmp temiz (çağrı klasörleri silindi)', not tmp.exists() or not any(tmp.iterdir()), list(tmp.iterdir()) if tmp.exists() else '')

            tc = time.time()
            close_browser(B)
        ok_exit = False
        for _ in range(210):
            if launcher.poll() is not None:
                ok_exit = True; break
            time.sleep(1)
        ok(f'(c) pencere kapanınca başlatıcı çıktı ({time.time() - tc:.0f} sn)', ok_exit)
    finally:
        if launcher.poll() is None:
            launcher.kill()
        # bu testin açtığı tarayıcı süreçleri (yalnız geçici profilli olanlar) — kapandıysa zaten yok
        kill_profile_chrome(prof)
        time.sleep(1)
        shutil.rmtree(prof, ignore_errors=True)
        left = pids('Excello_test.exe') - before_exe
        ok('arkada Excello_test.exe kalmadı', not left, left)
    n = sum(1 for r in RESULTS if r[1])
    print(f'\n{n} geçti, {len(RESULTS) - n} kaldı  ({time.time() - t0:.0f} sn)')
    sys.exit(0 if n == len(RESULTS) else 1)


if __name__ == '__main__':
    main()
