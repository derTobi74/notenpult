#!/usr/bin/env python3
"""Schreibt desktop.json: Liste der Oberflächen-Dateien für das Selbst-Update der Windows-App.
Vor JEDEM Push ausführen:  python3 tools/desktop-manifest.py"""
import hashlib, json, os, re, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIRS = ['js', 'lib', 'sf2', 'gs', 'icons']
FILES = ['index.html']
out = {}
for f in FILES:
    out[f] = None
for d in DIRS:
    for base, _, names in os.walk(os.path.join(ROOT, d)):
        for n in names:
            rel = os.path.relpath(os.path.join(base, n), ROOT).replace(os.sep, '/')
            out[rel] = None
for rel in sorted(out):
    with open(os.path.join(ROOT, rel), 'rb') as fh:
        out[rel] = hashlib.sha256(fh.read()).hexdigest()
html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
m = re.search(r'Version (\d{2}\.\d{2}\.\d{4} \w)', html)
if not m:
    sys.exit('Versionsnummer in index.html nicht gefunden')
man = {'version': m.group(1), 'build': int(time.strftime('%Y%m%d%H%M', time.gmtime())), 'minShell': 1,
       'files': {k: out[k] for k in sorted(out)}}
open(os.path.join(ROOT, 'desktop.json'), 'w', encoding='utf-8').write(json.dumps(man, ensure_ascii=False, indent=1) + '\n')
print('desktop.json:', man['version'], man['build'], len(out), 'Dateien')
