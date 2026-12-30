import re
src=open('menu4.py').read(); INITSRC=re.search(r'INIT="""(.*?)"""',src,re.S).group(1)
from common4 import *
s=serve4(0,9210); errs=[]; ok=0
try:
 with sync_playwright() as p:
  b=chrome(p); q=b.new_page(viewport={'width':900,'height':600}); watch(q,errs); q.add_init_script(path='node_modules/iwer/build/iwer.min.js'); q.add_init_script(INITSRC%13)
  q.goto('http://localhost:9210/gutswing/'); ready(q); q.fill('#name','T'); q.click('#where [data-v=solo]'); q.evaluate("()=>{window.realR=__gut.renderer.render;__gut.renderer.render=()=>{}}"); q.click('#vr'); q.wait_for_function('__gut.state.xr&&__gut.state.started'); time.sleep(5); q.evaluate('hookPads()'); F=open('poke4.js').read()
  for i in range(14):
    q.evaluate("k=>__gut.game.become(['tallow','choirmaw','knucklewright'][k%3])",i); time.sleep(1.6); q.evaluate("PRESSED.add(12)"); time.sleep(.3); q.evaluate("PRESSED.delete(12)"); time.sleep(.5)
    r=q.evaluate(F,'GORILLA'); time.sleep(.9); st=q.evaluate("(()=>{const M=__gut.menu,L=__gut.loco,A=__gut.input().aim,f=new __gut.THREE.Vector3(0,0,-1).applyQuaternion(A.quat).applyQuaternion(L.rotation),o=A.pos.clone().applyQuaternion(L.rotation).add(L.position),t=M.buttons().find(b=>b.id==='main').pos.clone();const g=M.group.worldToLocal(o.clone());return {mon:__gut.game.menuState().isMonster,open:M.isOpen,aimErr:+(f.angleTo(t.sub(o))*57.3).toFixed(1),handInPanel:g.toArray().map(x=>+x.toFixed(2)),scale:+M.group.scale.x.toFixed(2),tipL:M.group.worldToLocal(__gut.game.view.mine.ape.fingertip('left',new __gut.THREE.Vector3())).toArray().map(x=>+x.toFixed(2))}})()"); good=not st['mon']; ok+=good; print('ok' if good else 'MISS',st)
    if not good: q.evaluate("__gut.menu.close();__gut.game.gorilla()"); time.sleep(1.2)
finally: s.kill(); print(ok,'of 14; errors',len(errs))
