from common4 import *
s=serve4(0,9209); errs=[]
JS='''async([area,kind])=>{const g=__gut,G=g.game,V=g.THREE.Vector3,L=g.loco,inp=g.input();G.start('CASUAL');inp.keys.clear();for(let i=0;i<60;i++){g.step(1/72);g.present(1/72)}const sp=g.world.spawn[area][1];L.teleport(sp.pos.clone().add(new V(0,.62,0)),sp.yaw);for(let i=0;i<30;i++)g.step(1/72);
 const m=G.sim.mons.find(m=>m.mk===kind&&m.homeArea===area);let n=-1,bd=1e9;for(let i=0;i<G.graph.n;i++){if(m.ban(i)||G.graph.nodes[i].n.y<.7)continue;const d=Math.abs(G.graph.perch[i].distanceTo(L.head)-4);if(d<bd&&G.graph.clear(L.head,G.graph.perch[i],.1)){bd=d;n=i}}
 for(const o of G.sim.mons)if(o!==m)o.awake=false;m.place(n);m.awake=true;m.calm();const M=G.sim._runMonsters.bind(G.sim);let shots=0;window.look=()=>{const d=m.pos.clone().sub(L.head);inp.yaw=Math.atan2(-d.x,-d.z)-L.yaw;inp.pitch=Math.max(-.5,Math.min(.5,Math.atan2(d.y-.25,Math.hypot(d.x,d.z))))};
 for(let i=0;i<72*20;i++){look();g.step(1/72);if(i%2==0)g.present(2/72);if((m.hands.left.strike>0&&m.hands.left.strike<.35)||(m.hands.right.strike>0&&m.hands.right.strike<.35))break;}
 g.present(.016);g.render();return [m.mood,m.pose.mouth.toFixed(2),m.pos.distanceTo(L.head).toFixed(2),g.renderer.info.render.calls,g.renderer.info.render.triangles]}'''
try:
 with sync_playwright() as p:
  b=chrome(p); q=b.new_page(viewport={'width':1100,'height':700}); watch(q,errs); q.goto('http://localhost:9209/gutswing/?manual'); ready(q); q.fill('#name','T'); q.click('#where [data-v=solo]'); q.click('#screen')
  for a,k in [('ward','choirmaw'),('forest','knucklewright'),('forest','tallow')]:
    print(a,k,q.evaluate(JS,[a,k])); q.screenshot(path=f'/tmp/npc_{k}.png')
  q.evaluate('''()=>{const g=__gut,G=g.game,inp=g.input();G.become('knucklewright');for(let i=0;i<120;i++){inp.pitch=-.55;g.step(1/72);if(i%3==0)g.present(3/72)}g.render()}'''); q.screenshot(path='/tmp/self_monster.png')
finally: s.kill(); print('errors',len(errs))
