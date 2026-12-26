from common import *
s=serve(0,9139,''); errs=[]
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS); q=b.new_page(); watch(q,errs); q.goto('http://localhost:9139/gutswing/?manual'); ready(q)
  print(q.evaluate('''()=>{const g=__gut,w=g.world,G=g.game.graph,o={n:0,straightClear13:0,straightClear08:0,perchShort:0,far:0,up:0,byLen:{}},ex=[];for(const [i,j] of w.nav.links){const a=G.leg(i,j).ok,b=G.leg(j,i).ok;if(a&&b)continue;o.n++;const A=G.perch[i],B=G.perch[j],d=A.distanceTo(B);o.byLen[Math.round(d)]=(o.byLen[Math.round(d)]||0)+1;const s=G.clear(A,B,.13);if(s)o.straightClear13++;if(G.clear(A,B,.08))o.straightClear08++;if(Math.min(A.distanceTo(w.nav.nodes[i].p),B.distanceTo(w.nav.nodes[j].p))<.4)o.perchShort++;if(Math.abs(B.y-A.y)>1.5)o.up++; if(ex.length<8)ex.push([w.nav.nodes[i].p.toArray().map(x=>+x.toFixed(1)),w.nav.nodes[i].n.toArray().map(x=>+x.toFixed(1)),w.nav.nodes[j].p.toArray().map(x=>+x.toFixed(1)),w.nav.nodes[j].n.toArray().map(x=>+x.toFixed(1)),s]);}return [o,ex]}'''))
finally: s.kill()
