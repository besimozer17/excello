# -*- coding: utf-8 -*-
"""Deneme exe'si derler (yalnız tests/cikti/ altına; dist/ ve kökteki Excello.exe'ye dokunmaz).

Çalıştırma (proje kökünden):  python tests/ai_derle.py
1) Proje dosyalarından tests/cikti/app.zip (kökte index.html; yollar '/' ile; tests, IS_OZET, exe, dist, *.md, *.xlsx hariç)
2) csc.exe ile tests/cikti/Excello_test.exe
"""
import os
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'tests' / 'cikti'
CSC = r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
FILES = ['index.html', 'klasik.html', 'manifest.webmanifest', 'sw.js']
DIRS = ['css', 'js', 'icons', 'vendor']


def make_zip(dst):
    with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in FILES:
            if (ROOT / f).exists():
                z.write(ROOT / f, f)
        for d in DIRS:
            for p in sorted((ROOT / d).rglob('*')):
                if p.is_file() and p.suffix.lower() not in ('.md', '.xlsx'):
                    z.write(p, p.relative_to(ROOT).as_posix())
    return dst


def build(exe_name='Excello_test.exe'):
    OUT.mkdir(parents=True, exist_ok=True)
    zp = make_zip(OUT / 'app.zip')
    exe = OUT / exe_name
    cmd = [CSC, '/nologo', '/target:winexe', '/out:' + str(exe), '/win32icon:' + str(ROOT / 'icons' / 'excello.ico'),
           '-resource:' + str(zp) + ',app.zip',
           '-r:System.IO.Compression.dll', '-r:System.IO.Compression.FileSystem.dll', '-r:System.Windows.Forms.dll',
           '-r:System.Web.Extensions.dll', str(ROOT / 'exe' / 'Excello.cs')]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace')
    print(r.stdout.strip() or '(derleyici çıktısı yok)')
    if r.returncode != 0:
        print(r.stderr)
        sys.exit(1)
    print('Derlendi:', exe, f'{exe.stat().st_size // 1024} KB')
    return exe


if __name__ == '__main__':
    try:
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass
    build()
