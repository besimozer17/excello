# Excello xlsx testleri için ortak yardımcılar (Excel COM, Playwright).
# Güvenlik: yalnız KENDİ açtığımız Excel örneğini (DispatchEx = ayrı süreç) kapatırız; başka EXCEL süreçlerine dokunmayız.
import contextlib, os, sys, glob, tempfile, time

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CIKTI = os.path.join(KOK, 'tests', 'cikti')
os.makedirs(CIKTI, exist_ok=True)

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

# COM'un döndürdüğü hata tamsayıları -> Excel hata kodu
COM_ERR = {   # CVErr(xlErr...) = -2146828288 + hata no
    -2146826281: '#DIV/0!', -2146826246: '#N/A', -2146826259: '#NAME?', -2146826288: '#NULL!',
    -2146826252: '#NUM!', -2146826265: '#REF!', -2146826273: '#VALUE!', -2146826245: '#GETTING_DATA',
    -2146826243: '#SPILL!', -2146826242: '#CONNECT!', -2146826241: '#BLOCKED!', -2146826240: '#UNKNOWN!',
    -2146826239: '#FIELD!', -2146826238: '#CALC!', -2146826237: '#BUSY!',
}


def com_value(v):
    """COM Value2 -> (tür, değer)."""
    if isinstance(v, int) and v in COM_ERR:
        return ('err', COM_ERR[v])
    if isinstance(v, bool):
        return ('bool', v)
    if isinstance(v, (int, float)):
        return ('num', float(v))
    if v is None:
        return ('empty', None)
    return ('str', str(v))


def com_retry(fn, n=6):
    """Excel meşgulken COM çağrısı geçici olarak reddedilebiliyor (RPC_E_CALL_REJECTED / DISP_E_MEMBERNOTFOUND): kısa bekleyip yeniden dene."""
    for i in range(n):
        try:
            return fn()
        except Exception as e:
            code = getattr(e, 'hresult', None) or (e.args[0] if e.args else None)
            if i == n - 1 or code not in (-2147418111, -2147352573, -2147417846):
                raise
            time.sleep(0.3 * (i + 1))


@contextlib.contextmanager
def excel():
    import pythoncom
    import win32com.client as W
    pythoncom.CoInitialize()
    xl = W.DispatchEx('Excel.Application')  # her zaman YENİ süreç
    try:
        xl.Visible = False
        xl.DisplayAlerts = False
        xl.ScreenUpdating = False
        try:
            xl.AutomationSecurity = 3  # makroları kapat (msoAutomationSecurityForceDisable)
        except Exception:
            pass
        yield xl
    finally:
        try:
            for i in range(xl.Workbooks.Count, 0, -1):
                try:
                    xl.Workbooks(i).Close(False)
                except Exception:
                    pass
        except Exception:
            pass
        try:
            xl.Quit()
        except Exception:
            pass
        del xl
        import gc; gc.collect()
        pythoncom.CoUninitialize()


def kapat(wb):
    """Kitabı kaydetmeden kapatır. pywin32 geç bağlamada (Excel meşgulken tür bilgisi alınamazsa) `wb.Close` özelliği okunurken
    yöntem bağımsız değişkensiz çağrılıp kitap kapanabiliyor ve dönen True 'çağrılamaz' hatası veriyor: o durumda kitap zaten kapalıdır."""
    try:
        wb.Close(False)
    except TypeError:
        pass


def repair_logs():
    """Excel onarım yaptığında %TEMP% altına error*.xml günlüğü yazar."""
    t = tempfile.gettempdir()
    return set(glob.glob(os.path.join(t, 'error*.xml')))


def _launch(p):
    """Playwright'ın beklediği sürüm yoksa kurulu başka bir Chromium'u (ms-playwright altında) ya da Edge'i kullan."""
    try:
        return p.chromium.launch()
    except Exception as first:
        base = os.path.join(os.environ.get('LOCALAPPDATA', ''), 'ms-playwright')
        exes = sorted(glob.glob(os.path.join(base, 'chromium_headless_shell-*', '*', 'chrome-headless-shell.exe')) +
                      glob.glob(os.path.join(base, 'chromium-*', '*', 'chrome.exe')), reverse=True)
        for exe in exes:
            try:
                return p.chromium.launch(executable_path=exe)
            except Exception:
                continue
        try:
            return p.chromium.launch(channel='msedge')
        except Exception:
            raise first


@contextlib.contextmanager
def app_page():
    """index.html'i (gerçek uygulama) açar; sayfa nesnesi verir."""
    from playwright.sync_api import sync_playwright
    # file:// kullanılır (yerel sunucu bu ortamda zaman zaman bağlantı zaman aşımına düşüyordu; uygulama zaten internetsiz/dosyadan çalışır)
    with sync_playwright() as p:
        br = _launch(p)
        try:
            ctx = br.new_context(service_workers='block', accept_downloads=True)
            page = ctx.new_page()
            errs = []
            page.on('pageerror', lambda e: errs.append(str(e)))
            page.goto('file:///' + KOK.replace('\\', '/') + '/index.html')
            page.wait_for_function('window.XIO && window.XM && window.XF')
            page.evaluate('XIO.needExcelJS().then(() => XIO.needSheetJS())')
            page.wait_for_function('window.ExcelJS && window.XLSX')
            page.errs = errs
            yield page
        finally:
            br.close()


class Sayac:
    def __init__(self):
        self.ok = 0
        self.fail = 0
        self.fails = []

    def check(self, cond, msg):
        if cond:
            self.ok += 1
        else:
            self.fail += 1
            self.fails.append(msg)
            print('  KALDI:', msg)
        return cond

    def ozet(self, ad):
        print('\n%s: %d geçti, %d kaldı' % (ad, self.ok, self.fail))
        return 0 if self.fail == 0 else 1
