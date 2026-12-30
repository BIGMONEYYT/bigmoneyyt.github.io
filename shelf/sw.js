// Newest version when online, saved copy when offline.
const C='website-shelf-v1',F=["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable.png", "apple-touch-icon.png", "beat.html", "bill.html", "blocks.html", "brain.html", "cards.html", "climb.html", "convert.html", "days.html", "draw.html", "focus.html", "four.html", "garden.html", "golf.html", "imposter.html", "pancake.html", "pixel.html", "rain.html", "sand.html", "type.html", "wheel.html", "word.html", "workout.html"];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('website-shelf-')&&n!==C).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const u=new URL(e.request.url),font=/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
 if(u.origin!==location.origin&&!font)return;
 const net=()=>fetch(e.request).then(r=>{if(r.ok||font&&r.type==='opaque'){const k=r.clone();e.waitUntil(caches.open(C).then(c=>c.put(e.request,k)))}return r});
 e.respondWith(font?caches.match(e.request).then(m=>m||net()):net().catch(()=>caches.match(e.request,{ignoreSearch:true}).then(m=>m||Response.error())));
});
