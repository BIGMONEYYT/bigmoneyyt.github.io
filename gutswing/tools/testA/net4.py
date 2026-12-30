from common4 import *
s=serve4(9203,9204); errs=[]; bad=0
def ck(c,m,v=''):
    global bad
    if not c: bad+=1
    print('PASS' if c else 'FAIL',m,v)
def wait(q,js,ms=25000):
    try: q.wait_for_function(js,timeout=ms); return True
    except Exception: return False
def boot(p,name):
    b=chrome(p); q=b.new_page(viewport={'width':420,'height':300}); watch(q,errs,name); q.goto('http://localhost:9204/gutswing/'); ready(q); q.fill('#name',name)
    q.evaluate("""()=>{const g=__gut;g.renderer.render=()=>{};window.flashes=[];const f=g.hud.flash.bind(g.hud);g.hud.flash=(a,b,c)=>{flashes.push((a+' '+b).trim());f(a,b,c)};window.peek=()=>{const S=g.state.S,G=g.game;return {me:G.myId.slice(0,4),host:g.net.isHost,mode:S.mode,rows:S.ents.map(e=>[e[1],e[7]||0,e[3],e[8],e[6]]),mons:G.sim?G.sim.mons.length:-1,npcs:S.ents.filter(e=>e[6]).length,av:[...G.view.avatars.values()].map(a=>[a.name,a.mk,a.ok&&a.shown,+a.pose.head.pos.distanceTo(g.loco.head).toFixed(1)]),area:g.world.areaAt(g.loco.head),pos:g.loco.head.toArray()}};
     window.punch=(name,power)=>{const G=g.game,a=[...G.view.avatars.values()].find(a=>a.name===name);const p=a.pose.head.pos;G.request({target:a.id,side:'right',power,p:p.toArray(),d:[0,.2,-1]})};
     window.near=(name)=>{const a=[...g.game.view.avatars.values()].find(a=>a.name===name);const p=a.pose.head.pos.clone();p.x+=.7;g.loco.teleport(p,0)};
     window.flags=(n)=>{const e=g.state.S.ents.find(e=>e[1]===n);return e?{f:e[3],mk:e[7],hurt:e[8]}:null}}"""); return b,q
def go(q,w,code=None):
    q.evaluate("w=>document.querySelector('#where [data-v='+w+']').click()",w)
    if code: q.evaluate("c=>{document.getElementById('code').value=c}",code)
    q.evaluate("document.getElementById('screen').click()")
try:
 with sync_playwright() as p:
  bA,A=boot(p,'Alpha'); bB,B=boot(p,'Bravo')
  go(A,'public'); wait(A,"__gut.net.state=='online'"); go(B,'public'); ck(wait(B,"__gut.net.state=='online'&&!__gut.net.isHost&&__gut.state.S&&__gut.state.S.ents.length==6"),'B joined; casual has 2 players + 4 monsters',B.evaluate('peek()')['rows'])
  ck(all(r[1] for r in B.evaluate('peek()')['rows'] if r[4]),'no ape bots in public casual'); time.sleep(2)
  B.evaluate("__gut.game.become('tallow')"); ok=wait(A,"flags('Bravo')&&flags('Bravo').mk=='tallow'"); time.sleep(2.5); a=A.evaluate('peek()'); b=B.evaluate('peek()')
  ck(ok and a['mons']==0 and a['npcs']==0 and b['npcs']==0,'client became tallow, all NPCs gone',a['rows']); ck(b['area'] in('forest','ward'),'it woke up in its own map',b['area']); av=[x for x in a['av'] if x[0]=='Bravo'][0]; ck(av[1]=='tallow' and av[2],'host draws Bravo as tallow',av)
  ck([x for x in b['av'] if x[0]=='Bravo'][0][1]=='tallow','Bravo has the tallow body locally'); print('  A read:',A.evaluate('flashes')[-2:],'B read:',B.evaluate('flashes')[-2:]); print('  tag:',A.evaluate("[...__gut.game.view.avatars.values()].find(a=>a.name==='Bravo').tag.text"))
  # hits both ways
  A.evaluate("near('Bravo')"); time.sleep(3.5)
  B.evaluate("near('Alpha')"); time.sleep(.6); B.evaluate("punch('Alpha',2.8)"); ck(wait(B,"(flags('Alpha').f&48)!=0",3000),'monster slap at 2.8 m/s takes an arm',B.evaluate("flags('Alpha')")); time.sleep(.6); B.evaluate("near('Alpha')"); time.sleep(.5); B.evaluate("punch('Alpha',2.8)"); ck(wait(B,"(flags('Alpha').f&4)!=0",3000),'the second bursts',B.evaluate("flags('Alpha')")); time.sleep(4)
  hurts=[]; 
  for i in range(6):
    A.evaluate("near('Bravo')"); time.sleep(3.2 if i==0 else .75); A.evaluate("punch('Bravo',6.5)"); time.sleep(.35); f=A.evaluate("flags('Bravo')"); hurts.append((f['hurt'],bool(f['f']&4),f['f']&48))
  ck(hurts[-1][1] and not hurts[-2][1] and all(h[2]==0 for h in hurts),'six heavy ape hits burst a player monster, no claw arms',hurts); time.sleep(4.2); f=A.evaluate("flags('Bravo')"); ck(f['mk']=='tallow' and not f['f']&4,'back after 3 s, still the monster',f)
  B.evaluate("__gut.game.gorilla()"); wait(A,"!flags('Bravo').mk"); t=time.time(); time.sleep(1.5); ck(A.evaluate('peek()')['npcs']==0,'gorilla again; NPCs wait',B.evaluate('peek()')['area']); ok=wait(A,"peek().npcs==4",9000); ck(ok and 4<time.time()-t<7.5,'NPCs return after about 5 s',round(time.time()-t,1)); ck(B.evaluate('peek()')['area']=='lobby','gorilla wakes in the Stump')
  # round modes
  B.evaluate("__gut.game.become('choirmaw')"); wait(A,"flags('Bravo').mk=='choirmaw'"); A.evaluate("__gut.game.start('TAG')"); ck(wait(B,"__gut.state.S.mode=='TAG'&&!flags('Bravo').mk"),'a round turns the monster back',B.evaluate('peek()')['npcs']); time.sleep(.5)
  print('  menu says',B.evaluate("(({canBecome,reason,isMonster})=>({canBecome,reason,isMonster}))(__gut.game.menuState())")); B.evaluate("__gut.game.become('choirmaw')"); time.sleep(1); ck(not B.evaluate("flags('Bravo').mk") and any('WAIT FOR CASUAL' in x for x in B.evaluate('flashes')),'client in a round is told to wait')
  A.evaluate("__gut.game.become('knucklewright')"); ck(wait(B,"__gut.state.S.mode=='CASUAL'&&flags('Alpha').mk=='knucklewright'"),'host becoming one ends the round',B.evaluate('peek()')['rows']); time.sleep(1)
  # host leaves while someone is the monster, three browsers
  bC,C=boot(p,'Charlie'); go(C,'public'); ck(wait(C,"__gut.net.state=='online'&&__gut.state.S&&flags('Alpha')&&flags('Alpha').mk=='knucklewright'"),'late joiner sees the monster',C.evaluate('peek()')['av']); A.evaluate("__gut.game.gorilla()"); time.sleep(1.2); B.evaluate("__gut.game.become('choirmaw')"); wait(C,"flags('Bravo').mk=='choirmaw'"); time.sleep(1.5); p0=B.evaluate('peek()')['pos']
  A.evaluate("__gut.net.leave()"); t=time.time(); wait(C,"__gut.net.state=='online'&&__gut.net.peers.size==1&&__gut.state.S.ents.length==2",30000); wait(B,"__gut.net.state=='online'&&__gut.net.peers.size==1",30000); print('  recovered in',round(time.time()-t,1)); time.sleep(2.5)
  b=B.evaluate('peek()'); c=C.evaluate('peek()'); ck([r for r in c['rows'] if r[0]=='Bravo'][0][1]=='choirmaw' and [r for r in b['rows'] if r[0]=='Bravo'][0][1]=='choirmaw','still the monster after the host left',(b['rows'],c['rows'])); ck(b['npcs']==0 and c['npcs']==0,'still no NPCs'); ck(sum((x-y)**2 for x,y in zip(p0,b['pos']))**.5<3,'and still in the same place')
  bB.close(); ck(wait(C,"__gut.net.isHost&&__gut.state.S.ents.length==5",30000),'monster player crashed out; C hosts alone and NPCs come back',C.evaluate('peek()')['rows'])
  # NPC monster replication: C walks into the forest, D watches
  bD,Dd=boot(p,'Delta'); go(Dd,'public'); wait(Dd,"__gut.net.state=='online'&&__gut.state.S&&__gut.state.S.ents.length==6"); C.evaluate("__gut.loco.teleport(new __gut.THREE.Vector3(-.3,.7,-31),0)"); time.sleep(3); v=Dd.evaluate("(()=>{const G=__gut.game;return [...G.view.avatars.values()].filter(a=>a.npc).map(a=>[a.id,a.mk,a.ok&&a.shown,a.pose.head.pos.toArray().map(x=>+x.toFixed(1))])})()"); h=C.evaluate("__gut.game.sim.mons.map(m=>[m.id,m.mk,m.awake,m.pos.toArray().map(x=>+x.toFixed(1))])"); ck(sum(x[2] for x in v)==2 and sum(x[2] for x in h)==2,'forest pair awake on host and visible on a client',(h,v))
  # the host waits in the Stump while a client alone in the forest is hunted by the host's NPCs, and hits back
  C.evaluate("__gut.loco.teleport(new __gut.THREE.Vector3(0,.72,3.2),0)"); Dd.evaluate("__gut.loco.teleport(new __gut.THREE.Vector3(6,.75,-52),0)"); time.sleep(1); C.evaluate("(()=>{const g=__gut.game,s=g.sim;setTimeout(()=>{const m=s.mons[0],p=new __gut.THREE.Vector3(6,.6,-45);if(m.awake)m.place(s.graph.nearest(p,8,false,i=>!m.ban(i)))},1500)})()")
  ck(wait(Dd,"flashes.some(f=>f.startsWith('ARM OFF')||f.startsWith('BURST'))",90000),'an NPC monster hurts a client',Dd.evaluate("flashes.slice(-3)")); time.sleep(3.5)
  Dd.evaluate("(()=>{const G=__gut.game;window.hb=setInterval(()=>{if(__gut.world.areaAt(__gut.loco.head)==='lobby')__gut.loco.teleport(new __gut.THREE.Vector3(6,.75,-52),0);for(const a of G.view.avatars.values())if(a.npc&&a.ok&&a.shown&&a.pose.head.pos.distanceTo(__gut.loco.head)<2)G.request({target:a.id,side:'right',power:6.5,p:a.pose.head.pos.toArray(),d:[0,.2,-1]})},500)})()"); ck(wait(C,"__gut.game.sim.stats.npcBursts>0",120000),'a client bursts an NPC monster',C.evaluate("__gut.game.sim.stats")); ck(C.evaluate("flashes.filter(f=>f.startsWith('ARM OFF')||f.startsWith('BURST ')).length")==0,'the host waiting in the Stump was never touched')
finally: s.kill(); print('failed',bad,'errors',len(errs),errs[:4])
