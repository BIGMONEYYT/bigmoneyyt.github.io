#!/usr/bin/env python3
"""Run after changing anything in this folder: python3 shelf/build.py [version]
Stamps the version into index.html and rewrites sw.js. Phones only pick up an update when sw.js changes."""
import datetime, glob, hashlib, json, os, re, sys
os.chdir(os.path.dirname(os.path.abspath(__file__)))
ver = sys.argv[1] if len(sys.argv) > 1 else datetime.date.today().strftime('%Y.%m.%d')
s = open('index.html', encoding='utf-8').read()
s, n = re.subn(r"const VER='[^']*'", "const VER='%s'" % ver, s)
assert n == 1
open('index.html', 'w', encoding='utf-8').write(s)
files = sorted(glob.glob('*.html') + glob.glob('*.js') + glob.glob('*.png') + glob.glob('*.webmanifest'))
files = [f for f in files if f != 'sw.js']
h = hashlib.sha256()
for f in files:
    h.update(f.encode() + open(f, 'rb').read())
cache = 'website-shelf-%s-%s' % (ver, h.hexdigest()[:10])
open('sw.js', 'w', encoding='utf-8').write('''// Made by build.py. Opens instantly from the saved copy; a new version downloads in full, then takes over.
const C=%s,FONTS='website-shelf-fonts',F=%s;
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'}))))));
self.addEventListener('message',e=>{if(e.data==='update')self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('website-shelf-')&&n!==C&&n!==FONTS).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const u=new URL(e.request.url);
 if(/^fonts\\.(googleapis|gstatic)\\.com$/.test(u.hostname)){e.respondWith(caches.open(FONTS).then(c=>c.match(e.request).then(m=>m||fetch(e.request).then(r=>{if(r.ok||r.type==='opaque')e.waitUntil(c.put(e.request,r.clone()));return r}))));return}
 if(u.origin!==location.origin)return;
 e.respondWith(caches.open(C).then(c=>c.match(e.request,{ignoreSearch:true})).then(m=>m||fetch(e.request)));
});
''' % (json.dumps(cache), json.dumps(['./'] + files)))
print(cache, len(files), 'files')
