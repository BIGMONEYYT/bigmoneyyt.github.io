from common import *
s=serve(0,9138,''); errs=[]
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS); q=b.new_page(viewport={'width':640,'height':400}); watch(q,errs); q.goto('http://localhost:9138/gutswing/?manual'); ready(q)
  q.click('#where [data-v=solo]'); q.click('#screen')
  print(q.evaluate('''async()=>{const g=__gut,w=g.world,V=g.THREE.Vector3,L=g.loco,out={}; const spots={lobby:[w.spawn.lobby],forest:w.spawn.forest,ward:w.spawn.ward}; const inp=g.input(); const {Locomotion}=await import('./r/1/js/locomotion.js');
  for(const a in spots){ let fell=0,inside=0,maxv=0,top=-99,dist=0,t=0,cost=performance.now(),n=0; const r=new Map();
   for(const s of spots[a]){ L.teleport(s.pos.clone().add(new V(0,.62,0)),s.yaw); inp.yaw=0;inp.pitch=0; L.setInfected(true); const prev=L.head.clone();
    for(let i=0;i<72*60;i++){ if(i%40==0){inp.keys.clear(); const k=Math.random(); if(k<.55)inp.keys.add('KeyW'); else if(k<.9)inp.keys.add('KeyE'); if(Math.random()<.35)inp.jump=.5; inp.yaw+=(Math.random()-.5)*2; inp.pitch=(Math.random()-.4);}
     inp.sample(null,null,1/72); L.localHead.copy(inp.head.pos);L.localHeadRotation.copy(inp.head.quat); for(const h of ['left','right']){L[h].local.copy(inp[h].pos);L[h].localRotation.copy(inp[h].quat);} L.step(1/72); n++;
     maxv=Math.max(maxv,L.velocity.length()); top=Math.max(top,L.head.y); dist+=Math.min(1,L.head.distanceTo(prev)); prev.copy(L.head); if(L.head.y<w.killY+1){fell++; L.teleport(s.pos.clone().add(new V(0,.62,0)),s.yaw);} } }
   out[a]={spawns:spots[a].length,fell,maxv:+maxv.toFixed(1),top:+top.toFixed(1),metres:+dist.toFixed(0),msPerStep:+((performance.now()-cost)/n).toFixed(3)}; }
  return out}'''))
finally: s.kill(); print('errors',len(errs))
