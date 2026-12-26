from common import *
s=serve(9143,9144,sys.argv[1] if len(sys.argv)>1 else 'all'); errs=[]
INFO="()=>{const g=__gut,S=g.state.S;return {net:g.net.state,host:g.net.isHost,room:g.net.room,mode:S&&S.mode,phase:S&&S.phase,t:S&&+g.game.view.t.toFixed(1),ents:S&&S.ents.map(e=>e[1]+(e[6]?'(bot)':'')+(e[3]&1?'!':'')+(e[3]&2?'#':'')),sim:!!g.game.sim,av:[...g.game.view.avatars.values()].map(a=>a.name+':'+a.ok+':'+a.shown+':'+a.pose.head.pos.toArray().map(x=>x.toFixed(1)))}}"
def wait(q,js,ms=25000):
    try: q.wait_for_function(js,timeout=ms); return True
    except Exception as e: print('  TIMEOUT',js); return False
def boot(b,name,url='http://localhost:9144/gutswing/'):
    c=b.new_context(viewport={'width':420,'height':300}); q=c.new_page(); watch(q,errs,name); q.goto(url); ready(q); q.fill('#name',name); q.evaluate("()=>{__gut.renderer.render=()=>{}}"); return q
def play(q,where,code=None):
    q.evaluate("w=>document.querySelector('#where [data-v='+w+']').click()",where)
    if code: q.evaluate("c=>{document.getElementById('code').value=c}",code)
    q.evaluate("document.getElementById('screen').click()")
try:
 with sync_playwright() as p:
  # separate processes: background tabs of one browser would be throttled
  A=boot(p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS),'Alpha'); B=boot(p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS),'Bravo')
  play(A,'public'); wait(A,"__gut.net.state=='online'&&__gut.state.S.ents.length==6"); print('1 A alone in public:',A.evaluate(INFO))
  play(B,'public'); wait(B,"__gut.net.state=='online'&&!__gut.net.isHost&&__gut.state.S&&__gut.state.S.ents.length==6"); time.sleep(2); print('2 A:',A.evaluate(INFO)); print('  B:',B.evaluate(INFO))
  print('3 mode by client refused:',B.evaluate("__gut.game.start('TAG')")); A.evaluate("__gut.game.start('INFECTION')"); wait(B,"__gut.state.S.mode=='INFECTION'&&__gut.state.S.phase=='play'"); time.sleep(8)
  print('  B moved to forest',B.evaluate("__gut.world.areaAt(__gut.loco.head)"),B.evaluate(INFO))
  t=time.time(); before=B.evaluate(INFO); A.evaluate("__gut.net.leave()"); ok=wait(B,"__gut.net.state=='online'&&__gut.net.isHost&&!!__gut.game.sim"); time.sleep(1.5)
  print('4 host left mid-round; took',round(time.time()-t,1),'s before t',before['t'],before['ents']); print('  B now:',B.evaluate(INFO)); print('  A now:',A.evaluate(INFO))
  # private
  play(A,'private','GORE77'); wait(A,"__gut.net.state=='online'&&__gut.net.room.private"); time.sleep(.5); print('5 A private alone:',A.evaluate(INFO)); A.evaluate("__gut.game.start('TAG')"); time.sleep(.3); print('  TAG alone:',A.evaluate("__gut.hud.key"))
  B.evaluate("__gut.net.leave()"); play(B,'private','gore77'); wait(B,"__gut.net.state=='online'&&!__gut.net.isHost&&__gut.state.S&&__gut.state.S.phase=='play'"); time.sleep(3.5); print('6 private pair A:',A.evaluate(INFO)); print('  B:',B.evaluate(INFO))
  # a client hit, validated by the host
  A.evaluate("__gut.game.start('CASUAL')"); time.sleep(5)
  P=A.evaluate("__gut.state.pos")
  B.evaluate("p=>{const g=__gut;g.loco.teleport(new g.THREE.Vector3(p[0]+.55,p[1]+.05,p[2]),0)}",P); time.sleep(1)
  me=A.evaluate("__gut.game.myId")
  st0=A.evaluate("({...__gut.game.sim.stats})"); fx=[]
  for i in range(3):
    pos=B.evaluate("id=>__gut.game.view.avatars.get(id).pose.head.pos.toArray()",me); B.evaluate("([id,p])=>__gut.net.sendEvent('hit',{target:id,side:'right',power:8,p,d:[-1,0,0]})",[me,pos]); time.sleep(.7); fx.append(A.evaluate("(()=>{const r=__gut.state.S.ents.find(e=>e[0]==__gut.game.myId);return r[3]})()"))
  B.evaluate("id=>__gut.net.sendEvent('hit',{target:id,side:'right',power:8,p:[500,0,0],d:[-1,0,0]})",me); time.sleep(.3)
  print('7 three heavy hits: flags',fx,'stats',st0,A.evaluate("__gut.game.sim.stats"),'B sees gore',B.evaluate("__gut.gore.n||0"))
  time.sleep(4); print('  after respawn',A.evaluate(INFO)['ents'],A.evaluate("__gut.state.S.ents.map(e=>e[3])"))
  # migration with three
  C=boot(p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS),'Charlie','http://localhost:9144/gutswing/?room=GORE77'); print('8 link preselects',C.evaluate("[document.querySelector('#where [aria-pressed=true]').textContent,document.getElementById('code').value]")); C.evaluate("document.getElementById('screen').click()"); wait(C,"__gut.net.state=='online'&&__gut.state.S&&__gut.state.S.ents.length==3")
  A.evaluate("__gut.game.start('ROT')"); time.sleep(12); b4=B.evaluate(INFO); print('  before',b4,'monster on client',B.evaluate("(()=>{const m=__gut.game.view.monsterInfo;return m&&[m.state,m.pos.toArray().map(x=>x.toFixed(1))]})()")); pb=B.evaluate("__gut.state.pos"); A.context.browser.close(); t=time.time()
  wait(C,"(__gut.net.state=='online')&&__gut.state.S.ents.length==2",30000); wait(B,"__gut.net.state=='online'&&__gut.net.peers.size==1",30000); print('  host crashed; recovered in',round(time.time()-t,1)); time.sleep(3); print('  B',B.evaluate(INFO),'moved',B.evaluate("p=>Math.hypot(__gut.state.pos[0]-p[0],__gut.state.pos[2]-p[2])",pb)); print('  C',C.evaluate(INFO))
finally: s.kill(); print('errors',len(errs))
