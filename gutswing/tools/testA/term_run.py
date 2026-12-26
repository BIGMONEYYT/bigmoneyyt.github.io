from common import *
s=serve(9143,9145,'');errs=[]
JS='''async(keys)=>{const G=__gut,T=G.terminal,V=G.THREE.Vector3;const log=[];
 // stand at the computer, head 0.65 m from it; freeze locomotion, drive the simulated VR controller like a real finger
 const k0=T.keyWorld('G');const head=k0.clone();head.y+=.55;head.add(new V(0,0,.0));
 return {k0:k0.toArray()}}'''
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS);q=b.new_page(viewport={'width':900,'height':600});watch(q,errs)
  q.add_init_script(path='node_modules/iwer/build/iwer.min.js');q.add_init_script("window.dev=new IWER.XRDevice(IWER.metaQuest3);dev.installRuntime({forceInstall:true});dev.stereoEnabled=false;")
  q.goto('http://localhost:9145/gutswing/');ready(q);q.fill('#name','Tester');q.click('#where [data-v=solo]')
  q.evaluate("()=>{__gut.renderer.render=()=>{}}");q.click('#vr');time.sleep(4)
  r=q.evaluate('''async()=>{const G=__gut,T=G.terminal,V=G.THREE.Vector3,W=ms=>new Promise(r=>setTimeout(r,ms));window.said=[];
   G.net.joinPrivate=c=>{said.push('private '+c);return Promise.resolve(true)};G.net.joinPublic=()=>{said.push('public');return Promise.resolve(true)};
   const pr=T.press;const c=dev.controllers.right,L=G.loco;dev.controllers.left.position.set(-.3,1.3,-.1);
   // face the computer: its key deck centre
   const kc=T.keyWorld('H').add(T.keyWorld('G')).multiplyScalar(.5);const fwd=T.keyWorld('B').sub(T.keyWorld('T')).setY(0).normalize();
   const place=()=>{const want=kc.clone().addScaledVector(fwd,.42);want.y=kc.y+.42;L.velocity.set(0,0,0);const d=want.sub(L.head);L.position.add(d);L.resetHistories&&L.resetHistories();};
   const yaw=Math.atan2(fwd.x,fwd.z);L.turn((yaw-L.yaw)*57.29578);place();const stay=setInterval(place,8);await W(400);
   c.quaternion.set(-.25,0,0,.968);c.position.set(.12,1.35,-.35);await W(400);
   const me=G.game.view.mine,tip=new V();const steer=async(target,n=60)=>{for(let i=0;i<n;i++){me.ape.fingertip('right',tip);const e=target.clone().sub(tip);if(e.length()<.004)return e.length();e.applyQuaternion(L.rotation.clone().invert());if(e.length()>.04)e.setLength(.04);c.position.x+=e.x*.7;c.position.y+=e.y*.7;c.position.z+=e.z*.7;await W(45)}me.ape.fingertip('right',tip);return target.distanceTo(tip)};
   const out=[];const pressKey=async id=>{const k=T.keyWorld(id);if(!k)return out.push('no key '+id);const a=await steer(k.clone().add(new V(0,.06,0)));const b=await steer(k.clone().add(new V(0,-.004,0)),30);await W(60);await steer(k.clone().add(new V(0,.06,0)),30);out.push(id+' '+a.toFixed(3)+' '+b.toFixed(3))};
   const tabs=['MODE', 'COLOR', 'TURN', 'GORE', 'ROOM', 'PLAYERS', 'HELP'];await steer(kc.clone().add(new V(0,.08,0)),90);
   for(const id of ['TAB'+tabs.indexOf('ROOM'),'G','O','R','E','4','2','ENTER'])await pressKey(id);const rm=said.slice();
   for(const id of ['TAB'+tabs.indexOf('MODE'),'2'])await pressKey(id);
   clearInterval(stay);return {out,rm,mode:G.game.sim.S&&G.game.sim.S.mode,set:G.settings.get('mode'),touch:L.right.touching};}''');print(r)
  print(q.evaluate('[__gut.game.sim.phase,JSON.stringify(__gut.state.S).slice(0,200)]'))
  q.evaluate('()=>{delete __gut.renderer.render}');time.sleep(2);q.screenshot(path='/tmp/vrterm.png')
finally:s.kill();print('errors',len(errs))
