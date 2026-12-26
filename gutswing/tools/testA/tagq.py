from common import *
s=serve(0,9134,sys.argv[1] if len(sys.argv)>1 else 'all'); errs=[]
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS); q=b.new_page(viewport={'width':640,'height':400}); watch(q,errs); q.goto('http://localhost:9134/gutswing/?manual'); ready(q)
  q.click('#where [data-v=solo]'); q.click('#screen')
  print(q.evaluate('''()=>{const g=__gut; g.game.start('TAG'); const sim=g.game.sim; sim.ents.get(g.game.myId).protect=1e9; while(sim.list.find(e=>e.it).isPlayer) sim._makeIt(sim.list[1],null); const gaps=[]; let last=0,n=0,dists=[],vis=0,ch=0; const st={}; for(let i=0;i<72*170;i++){ g.step(1/72); const it=sim.list.find(e=>e.it); if(sim.stats.tags!==n){n=sim.stats.tags; gaps.push(+((i-last)/72).toFixed(1)); last=i;} if(it&&it.goal){ st[it.state+':'+it.goal.type]=(st[it.state+':'+it.goal.type]||0)+1; if(it.goal.type=='chase'&&i%72==0){dists.push(+it.goal.dist.toFixed(1));} } } return {gaps,dists:dists.join(' '),st}}'''))
finally: s.kill()
