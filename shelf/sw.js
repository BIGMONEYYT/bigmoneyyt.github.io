// Made by build.py. Opens instantly from the saved copy; a new version downloads in full, then takes over.
const C="website-shelf-5.2-9da3026c58",FONTS='website-shelf-fonts',F=["./", "apple-touch-icon.png", "beat.html", "bill.html", "blocks.html", "brain.html", "calc.html", "cards.html", "climb.html", "convert.html", "days.html", "draw.html", "focus.html", "four.html", "garden.html", "golf.html", "hockey.html", "hoops.html", "icon-192.png", "icon-512.png", "icon-maskable.png", "imposter.html", "index.html", "kit.js", "manifest.webmanifest", "merge.html", "mines.html", "notes.html", "pancake.html", "piano.html", "pixel.html", "rain.html", "sand.html", "solitaire.html", "type.html", "wheel.html", "word.html", "workout.html"];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'}))))));
self.addEventListener('message',e=>{if(e.data==='update')self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('website-shelf-')&&n!==C&&n!==FONTS).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const u=new URL(e.request.url);
 if(/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)){e.respondWith(caches.open(FONTS).then(c=>c.match(e.request).then(m=>m||fetch(e.request).then(r=>{if(r.ok||r.type==='opaque')e.waitUntil(c.put(e.request,r.clone()));return r}))));return}
 if(u.origin!==location.origin)return;
 e.respondWith(caches.open(C).then(c=>c.match(e.request,{ignoreSearch:true})).then(m=>m||fetch(e.request)));
});
