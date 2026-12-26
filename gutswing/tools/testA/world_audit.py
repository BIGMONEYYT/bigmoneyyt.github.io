from common import *
s=serve(0,9137,''); errs=[]
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS); q=b.new_page(viewport={'width':640,'height':400}); watch(q,errs); t=time.time(); q.goto('http://localhost:9137/gutswing/?manual'); ready(q); print('ready',round(time.time()-t,1),q.inner_text('#vrText'))
  print(q.evaluate('''async()=>{const g=__gut,w=g.world,c=g.collider,{Hit}=await import('./r/1/js/locomotion.js'),h=new Hit(),V=g.THREE.Vector3,d=new V(),o=new V(),r={};
   r.nodes=w.nav.nodes.length;r.links=w.nav.links.length;r.areas={};let bad=0,back=0; for(const n of w.nav.nodes){r.areas[n.area]=(r.areas[n.area]||0)+1; o.copy(n.p).addScaledVector(n.n,.25);d.copy(n.n).negate(); if(!c.rayCast(o,d,.6,h)){ const u=w.raycast(o,d,.6); if(u)back++; else bad++;}} r.nodesNoSurface=bad;r.nodesBackface=back;
   const G=g.game.graph; let ok=0,t0=performance.now(); for(const [i,j] of w.nav.links) if(G.leg(i,j).ok)ok++; r.linksOk=ok; r.legMs=+(performance.now()-t0).toFixed(0);
   const lab=new Int32Array(G.n).fill(-1); let k=0; const sizes=[]; for(let i=0;i<G.n;i++){ if(lab[i]>=0||!G.adj[i].length)continue; const st=[i];lab[i]=k;let s=0; while(st.length){const x=st.pop();s++;for(const y of G.adj[x])if(lab[y]<0&&G.leg(x,y).ok){lab[y]=k;st.push(y);}} sizes.push(s);k++;} r.components=sizes.sort((a,b)=>b-a).slice(0,8);
   const spots=[w.spawn.lobby,...w.spawn.forest,...w.spawn.ward]; r.spawns=spots.map(s=>{o.copy(s.pos);o.y+=.62; const down=c.rayCast(o,new V(0,-1,0),2,h); return down?+h.distance.toFixed(2):'NONE'}); r.pen=spots.map(s=>{o.copy(s.pos);o.y+=.62;return +c.penetration(o,o,.15,d).toFixed(3)});
   r.gens=g.game.sim.gens.map(x=>[x.pos.toArray().map(v=>+v.toFixed(2)),x.node,x.node>=0?+G.perch[x.node].distanceTo(x.pos).toFixed(2):null]); r.exits=g.game.sim.exits.map(x=>[x.pos.toArray().map(v=>+v.toFixed(2)),x.node,x.node>=0?+G.perch[x.node].distanceTo(x.pos).toFixed(2):null]); r.tris=w.colliderGeometry.index.count/3; r.term=w.terminalPos.toArray(); return r}'''))
finally: s.kill(); print('errors',len(errs))
