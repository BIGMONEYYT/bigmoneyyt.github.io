from common import *
stubs=sys.argv[1] if len(sys.argv)>1 else 'all'; secs=int(sys.argv[2]) if len(sys.argv)>2 else 95
s=serve(0,9134,stubs); errs=[]
RUN='''async([mode,secs])=>{const g=__gut; g.game.start(mode); const inp=g.input(); inp.keys.clear(); const dt=1/72, N=secs*72; let maxStep=0,through=0,maxBot=0,states={},nan=0,cut=0,still=0,bt=0; const prev=new Map(); const kinds={}; const V=g.THREE.Vector3; const d=new V(),h={}; const {Hit}=await import('./r/1/js/locomotion.js'); const hit=new Hit(); let vsum=0,vn=0,pm=0,t0=performance.now(), phases={}, tags0={...g.game.sim.stats}, hunt={}, minAll=[], plant=0,slide=0; const hp=new Map(); let idleMax=0; const idle=new Map(); let p0=g.loco.head.clone(), pd=0;
 for(let i=0;i<N;i++){ if(i%50==0){inp.keys.clear(); const r=Math.random(); if(r<.6)inp.keys.add('KeyW'); else if(r<.8)inp.keys.add('KeyE'); if(Math.random()<.25)inp.jump=.5; if(Math.random()<.3)inp.hit=.42; inp.yaw+=(Math.random()-.5)*1.6;}
  g.step(dt); if(i%8==0) g.present(dt*8); const sim=g.game.sim; phases[sim.phase]=(phases[sim.phase]||0)+1; pd+=g.loco.head.distanceTo(p0)>1?0:g.loco.head.distanceTo(p0); p0.copy(g.loco.head);
  for(const b of sim.list){ if(!b.isBot)continue; if(b.dead||b.escaped){prev.delete(b.id);hp.delete(b.id);continue;} if(b.state==='perch'&&b.goal.type!=='hold'){const z=(idle.get(b.id)||0)+1;idle.set(b.id,z);idleMax=Math.max(idleMax,z);}else idle.set(b.id,0); if(!Number.isFinite(b.pos.x+b.hands.left.pos.x+b.quat.x))nan++; const q=prev.get(b.id); kinds[b.state]=(kinds[b.state]||0)+1; kinds['g_'+b.goal.type]=(kinds['g_'+b.goal.type]||0)+1;
   if(q&&q.life===b.stats.life0&&q.pl===b._pl){ d.subVectors(b.pos,q.p); const l=d.length(); if(l>1.0){ /*respawn*/ } else { maxStep=Math.max(maxStep,l/dt); vsum+=l/dt; vn++; if(l>1e-4&&g.collider.rayCast(q.p,d,l,hit))through++; } q.p.copy(b.pos);} else prev.set(b.id,{p:b.pos.clone(),life:b.stats.life0,pl:b._pl});
   for(const s of ['left','right']){const k=b.id+s,H=b.hands[s],o=hp.get(k); if(o&&H.planted&&o.pl){plant++; if(H.pos.distanceTo(o.p)>.002&&b.goal.type!=='hold')slide++;} if(o){o.p.copy(H.pos);o.pl=H.planted;}else hp.set(k,{p:H.pos.clone(),pl:H.planted});} }
  if(sim.hunterOn) hunt[sim.hunter.state]=(hunt[sim.hunter.state]||0)+1; }
 const sim=g.game.sim; const st={}; for(const b of sim.list)if(b.isBot)for(const k in b.stats)st[k]=(st[k]||0)+b.stats[k];
 return {mode,ms_per_step:+((performance.now()-t0)/N).toFixed(3),nan,through,idleMaxS:+(idleMax/72).toFixed(1),maxBotSpeed:+maxStep.toFixed(2),avgBotSpeed:+(vsum/vn).toFixed(2),playerTravel:+pd.toFixed(1),phases,kinds,bot:st,sim:sim.stats,hunt,gens:sim.gens.map(x=>x.progress.toFixed(2)),plantSlide:slide+'/'+plant,hud:g.hud.key}}'''
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS); q=b.new_page(viewport={'width':640,'height':400}); watch(q,errs); t=time.time(); q.goto('http://localhost:9134/gutswing/?manual'); ready(q); print('ready',round(time.time()-t,1),q.inner_text('#note'))
  q.fill('#name','Tester'); q.click('#where [data-v=solo]'); q.click('#screen'); print('nodes',q.evaluate("[__gut.world.nav.nodes.length,__gut.world.nav.links.length]"))
  for m in (sys.argv[3].split(',') if len(sys.argv)>3 else ['CASUAL','TAG','INFECTION','ROT']): print(q.evaluate(RUN,[m,secs]))
  if len(sys.argv)>4:
    q.evaluate("()=>{__gut.present(.016);__gut.render()}"); q.screenshot(path=sys.argv[4])
finally: s.kill(); print('errors',len(errs))
