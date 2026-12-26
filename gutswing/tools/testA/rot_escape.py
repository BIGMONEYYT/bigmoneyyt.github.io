from common import *
s=serve(0,9140,''); errs=[]
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS); q=b.new_page(); watch(q,errs); q.goto('http://localhost:9140/gutswing/?manual'); ready(q); q.click('#where [data-v=solo]'); q.click('#screen')
  print(q.evaluate('''()=>{const g=__gut,G=g.game,out={};G.start('ROT');const s=G.sim;const ev=[];const b0=G.broadcast.bind(G);G.broadcast=(k,d,t)=>{ev.push([+s.phaseT.toFixed(0),k,d.v||d.n||d.out]);b0(k,d,t)};let hs=0,launch=0;s.hunterOn=false; // monster parked: can bots finish the job alone?
   for(let i=0;i<72*400&&s.phase!=='over';i++){g.step(1/72);for(const b of s.list)if(b.isBot&&b.state==='flight'&&b.t<.02){launch=Math.max(launch,b.v1.length());} }
   return {t:s.phaseT,ev:ev.filter(e=>!['hit','respawn','scream'].includes(e[1])).slice(0,30),out:s.list.filter(e=>e.escaped).length,launch:+launch.toFixed(2),hud:g.hud.key}}'''))
finally: s.kill(); print('errors',len(errs))
