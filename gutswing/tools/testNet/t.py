import subprocess,time
from playwright.sync_api import sync_playwright
s=subprocess.Popen(['node','srv.cjs']);time.sleep(1.5)
INIT='''async([name,key])=>{await new Promise(r=>{const s=document.createElement('script');s.src='/gutswing/vendor/peerjs.min.js';s.onload=r;document.head.append(s)});
const M=await import('/gutswing/js/net.js');const P=window.Peer;class LP extends P{constructor(id,o){super(id,{...o,host:'localhost',port:9123,path:'/',secure:false,config:{iceServers:[]}})}}
window.log=[];window.net=M.createNet({getProfile:()=>({name,color:[9,1,1]}),Peer:LP,storageKey:'gid',banUrl:location.origin+'/bans-test.json'});
for(const e of ['join','leave','event','world','host','status','kicked'])net.on(e,(...a)=>log.push([e,...a.map(x=>x&&x.id?x.name:x)]));return await net.init()}'''
POSE='''x=>{clearInterval(window.iv);window.iv=setInterval(()=>net.sendPose({h:[x,1.5,Math.sin(performance.now()/500),0,0,0,1],l:[1,2,3,0,0,0,1],r:[4,5,6,0,.7071,0,.7071],f:[.5,0,0,0,0,1],s:3}),50)}'''
GET='''id=>{const v=()=>({v:[],set(...a){this.v=a.map(q=>+q.toFixed(3))}});const o={head:{pos:v(),quat:v()},left:{pos:v(),quat:v()},right:{pos:v(),quat:v()}};const k=net.getPose(id,o);return[k,o.head.pos.v,o.right.quat.v,o.fingers,o.flags]}'''
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--disable-features=WebRtcHideLocalIpsWithMdns'])
  pg=[];ids=[]
  for n in 'Alpha Bravo Charlie'.split():
   c=b.new_context();q=c.new_page();q.on('console',lambda m:print('C',m.text) if m.type=='error' else 0);q.on('pageerror',lambda e:print('ERR',e));q.goto('http://localhost:9124/t.html');ids.append(q.evaluate(INIT,[n,'k']));pg.append(q)
  A,B,C=pg;pl=lambda q:q.evaluate("[net.state,net.isHost,net.room,net.players().map(x=>x.name+(x.isHost?'*':''))]")
  print('ids',ids)
  for q in pg:t=time.time();print('join',q.evaluate("net.joinPrivate('gore 42')"),round(time.time()-t,2))
  time.sleep(1);[print(pl(q)) for q in pg]
  for i,q in enumerate(pg):q.evaluate(POSE,i+10)
  A.evaluate("net.setWorldState({mode:'rot',phase:2})");B.evaluate("net.sendEvent('hit',{p:1})");A.evaluate("net.sendEvent('fx',{k:'burst'})")
  A.evaluate('''()=>{const V=(x,y,z)=>({x,y,z});setInterval(()=>net.setNpcPoses([{id:'m',kind:'monster',name:'CHOIRMAW',color:[1,1,1],monsterState:{pos:V(1,2,3),vel:V(0,0,2),yaw:1.2,state:'chase',climbNormal:V(0,1,0)}}]),66)}''')
  time.sleep(1.5)
  print('C sees B',C.evaluate(GET,ids[1]));print('A sees C',A.evaluate(GET,ids[2]))
  print('npc',C.evaluate("()=>{const V=()=>({set(...a){this.v=a}});const o={pos:V(),vel:V(),climbNormal:V()};return[net.getNpc('m',o),o]}"))
  print('A log',A.evaluate('log'));print('C log',C.evaluate('log'))
  print('udp',B.evaluate("1"))
  t=time.time();A.evaluate("net.leave()")
  while time.time()-t<15 and not (B.evaluate("net.isHost&&net.players().length==2") and C.evaluate("net.state=='online'&&net.players().length==2")):time.sleep(.2)
  print('migrated in',round(time.time()-t,1),pl(B),pl(C),B.evaluate("log.slice(-3)"))
  time.sleep(2);print('A rejoin by code',A.evaluate("net.joinPrivate('GORE42')"),pl(A))
  B.evaluate(f"net.kick('{ids[0]}')");time.sleep(.8);print('kicked',A.evaluate("log.slice(-2)"),pl(B),'rejoin',A.evaluate("net.joinPrivate('GORE42')"),A.evaluate("log.slice(-1)"))
  for q in pg:q.evaluate("net.leave()")
  time.sleep(.5)
  print('pub',[q.evaluate("net.joinPublic()") for q in pg]);time.sleep(.6);print(pl(A),pl(C))
  A.evaluate(f"fetch('/setban?{ids[2][:8]}')");C.evaluate("net.leave()");time.sleep(.3)
  print('banned join',C.evaluate("net.joinPublic()"),C.evaluate("log.slice(-1)"),pl(C),pl(A))
  # forged client ignoring its own ban list: same key, stale list
  C.evaluate("()=>{const f=window.fetch;window.fetch=(u,...a)=>String(u).includes('bans')?Promise.reject():f(u,...a);}")
  D=b.contexts[2].new_page();D.goto('http://localhost:9124/t.html');D.evaluate("()=>{window.fetch=()=>Promise.reject()}");D.evaluate(INIT,['Sneaky','k'])
  A.evaluate("net.leave()");B.evaluate("net.leave()");time.sleep(.5);A.evaluate("net.joinPublic()");print('modified client',D.evaluate("net.joinPublic()"),D.evaluate("log.slice(-1)"),pl(A))
finally:s.kill()
