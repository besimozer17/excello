# -*- coding: utf-8 -*-
"""Uçtan uca testlerin ortak altyapısı: yerel sunucu, tarayıcı bulma, sayfayı sağlam yükleme.

- Sunucu test sürecinin içinde (iş parçacığında) çalışır: iş parçacıklı, bekleme kuyruğu geniş (Windows'ta varsayılan 5'lik kuyruk
  dolunca bağlantı zaman aşımı / reddi oluyordu), HTTP/1.1 kalıcı bağlantı (her dosya için yeni TCP bağlantısı açılmaz),
  önbellek kapalı; tarayıcının yarıda kestiği bağlantılar sessizce geçilir.
- Tarayıcı bağlamları service worker'sız açılmalıdır (CONTEXT_OPTS): sw.js her yeni profilde kurulurken istekleri araya alıp
  zaman aşımında index.html veriyordu (rastgele "app yok", "UI yok", ERR_CONNECTION_RESET).
- goto_ready: sayfa hazır olana kadar en çok 3 kez yükler; başarısız denemelerdeki altyapı hataları atılır, yalnız başarılı
  yüklemedeki iletiler sayılır.
"""
import functools
import glob
import http.server
import os
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTEXT_OPTS = {'service_workers': 'block'}


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def handle(self):
        try:
            super().handle()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 256
    daemon_threads = True
    allow_reuse_address = False

    def handle_error(self, request, client_address):   # kesilen bağlantılar için yığın dökümü basma
        pass


def start_server(root=None):
    srv = Server(('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(root or ROOT)))
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    return srv


def stop_server(srv):
    try:
        srv.shutdown(); srv.server_close()
    except Exception:
        pass


def launch(pw):
    try:
        return pw.chromium.launch()
    except Exception:
        # kurulu Playwright sürümü başka bir tarayıcı derlemesi bekliyorsa indirilmiş olanı kullan
        base = os.path.join(os.environ.get('LOCALAPPDATA', ''), 'ms-playwright')
        exes = sorted(glob.glob(os.path.join(base, 'chromium_headless_shell-*', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe')), reverse=True) + \
            sorted(glob.glob(os.path.join(base, 'chromium-*', 'chrome-win64', 'chrome.exe')), reverse=True)
        if not exes:
            raise
        for exe in exes:
            try:
                return pw.chromium.launch(executable_path=exe)
            except Exception:
                continue
        raise


def serve_from_disk(ctx, base, root=None):
    """base kökenine giden bütün istekleri diskten yanıtlar (Playwright route). Yük altında (başka testler,
    başka tarayıcılar) Windows'ta 127.0.0.1 bağlantıları ERR_CONNECTION_TIMED_OUT/RESET verebiliyordu; böylece
    sayfa yine http kökeninde (IndexedDB, pano izinleri aynı) çalışır ama dosyalar TCP'ye bağlı kalmaz."""
    import mimetypes
    from urllib.parse import urlsplit, unquote
    root = str(root or ROOT)

    def handler(route):
        path = unquote(urlsplit(route.request.url).path).lstrip('/') or 'index.html'
        full = os.path.normpath(os.path.join(root, path))
        if not full.startswith(os.path.normpath(root)) or not os.path.isfile(full):
            return route.fulfill(status=404, body='yok')
        ext = os.path.splitext(full)[1].lower()
        ctype = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
                 '.png': 'image/png', '.svg': 'image/svg+xml', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}.get(ext) or mimetypes.guess_type(full)[0] or 'application/octet-stream'
        if ctype.startswith('text/') or ctype in ('application/javascript', 'application/json'):
            ctype += '; charset=utf-8'
        with open(full, 'rb') as fh:
            body = fh.read()
        route.fulfill(status=200, body=body, headers={'Content-Type': ctype, 'Cache-Control': 'no-store'})

    ctx.route(base.rstrip('/') + '/**', handler)


def goto_ready(pg, url, ready_js, set_sink, timeout=15000, tries=3, log=print):
    """url'yi yükler, ready_js doğru olana kadar bekler. set_sink(liste) hata toplayıcısını o denemeye yönlendirir;
    başarılı denemenin listesi döner (çağıran asıl listeye ekler)."""
    last = None
    for i in range(tries):
        buf = []
        set_sink(buf)
        try:
            pg.goto(url, timeout=timeout + 5000)
            pg.wait_for_function(ready_js, timeout=timeout)
            return buf
        except Exception as e:
            last = e
            if i < tries - 1:
                log('      (sayfa yüklenemedi, yeniden deneniyor: ' + '; '.join(buf[:2]) + ')')
    raise last
