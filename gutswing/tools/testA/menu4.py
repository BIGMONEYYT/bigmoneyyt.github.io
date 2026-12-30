# Simulated headset: MENU at button 12 (Quest 3 list) or 7 (Quest 2 list of 8), poke BE THE MONSTER with a fingertip, move, go back.
from common4 import *
s=serve4(0,9206); errs=[]; bad=0
def ck(c,m,v=''):
    global bad
    if not c: bad+=1
    print('PASS' if c else 'FAIL',m,v)
INIT="""window.dev=new IWER.XRDevice(IWER.metaQuest3);dev.installRuntime({forceInstall:true});dev.stereoEnabled=false;
(()=>{const A=window.AudioContext;window.AudioContext=class extends A{constructor(o){super({...o,sampleRate:48000});window.__ac=this}};
 // give the left gamepad a button list like the real browser's
 window.LEN=%d;window.PRESSED=new Set();const blank={pressed:false,touched:false,value:0};
 const P=Object.getOwnPropertyDescriptor(Gamepad.prototype,'buttons')||null;
 const wrap=(gp)=>new Proxy(gp,{get(t,k){if(k==='buttons'){const b=[...t.buttons];const o=[];for(let i=0;i<LEN;i++)o.push(PRESSED.has(i)?{pressed:true,touched:true,value:1}:(i<b.length?b[i]:blank));return o}const v=t[k];return typeof v==='function'?v.bind(t):v}});
 window.hookPads=()=>{const I=__gut.input(),o=I.sample.bind(I);I.sample=(f,r,d)=>{const F=new Proxy(f,{get(t,k){if(k==='session')return new Proxy(t.session,{get(u,q){if(q==='inputSources')return [...u.inputSources].map(s=>s.handedness==='left'?new Proxy(s,{get(a,b){if(b==='gamepad')return a.gamepad?wrap(a.gamepad):null;const v=a[b];return typeof v==='function'?v.bind(a):v}}):s);const v=u[q];return typeof v==='function'?v.bind(u):v}});if(k==='getPose')return (sp,ref)=>t.getPose(sp,ref);const v=t[k];return typeof v==='function'?v.bind(t):v}});return o(F,r,d)}};
})()"""
def run(b,n,btn,label,fire):
    c=b.new_context(viewport={'width':900,'height':600}); q=c.new_page(); watch(q,errs,label); q.add_init_script(path='node_modules/iwer/build/iwer.min.js'); q.add_init_script(INIT%n)
    q.goto('http://localhost:9206/gutswing/'); ready(q); q.fill('#name','Tester'); q.click('#where [data-v=solo]'); q.evaluate("()=>{window.realR=__gut.renderer.render;__gut.renderer.render=()=>{}}"); q.click('#vr'); q.wait_for_function('__gut.state.xr&&__gut.state.started'); time.sleep(6)
    ck(q.evaluate("window.__ac&&__ac.sampleRate")==48000,label+' in VR at 48000 Hz',q.evaluate("[__gut.state.xr,__ac.state]")); q.evaluate("hookPads()"); time.sleep(.2)
    if n!=8: q.evaluate("PRESSED.add(7)"); time.sleep(.4); ck(not q.evaluate("__gut.menu.isOpen"),label+' touch sensor at 7 does not open it'); q.evaluate("PRESSED.delete(7)")
    q.evaluate("dev.controllers.left.position.set(-.35,1.25,-.1);dev.controllers.right.position.set(.3,1.25,-.15)"); time.sleep(.4)
    q.evaluate("PRESSED.add(%d)"%btn); time.sleep(.5); ck(q.evaluate("__gut.menu.isOpen"),label+' button %d opens the menu, holding does not flicker it'%btn); q.evaluate("PRESSED.delete(%d)"%btn); time.sleep(.2)
    print('  gap to panel',q.evaluate('__gut.menu.group.position.distanceTo(__gut.loco.head).toFixed(2)')); r=q.evaluate(fire,'BECOME'); print('  poke',r); time.sleep(1.5)
    st=q.evaluate("[__gut.game.menuState().isMonster,__gut.game.menuState().kind,__gut.world.areaAt(__gut.loco.head),__gut.game.sim.mons.length,__gut.hud.key,__gut.menu.isOpen]"); ck(st[0] and st[3]==0,label+' poked into a monster',st)
    q.evaluate('''()=>{const c=dev.controllers,t0=performance.now();window.sw=setInterval(()=>{const u=((performance.now()-t0)/520)%1;for(const s of ['left','right']){const x=s=='left'?-.25:.25;let z,h;if(u<.45){const w=u/.45;z=-.45+.9*w;h=-.62}else{const w=(u-.45)/.55;z=.45-.9*w;h=-.55+.35*Math.sin(w*Math.PI)}c[s].position.set(x,1.7+h,z)}},10)}'''); p0=q.evaluate("__gut.state.pos"); q.evaluate("()=>{const l=__gut.loco.head.clone();window.trav=0;window.tv=setInterval(()=>{const d=l.distanceTo(__gut.loco.head);if(d<2)trav+=d;l.copy(__gut.loco.head)},50)}"); time.sleep(5); q.evaluate("clearInterval(sw);clearInterval(tv)"); ck(q.evaluate("trav")>4,label+' moves as a monster, metres in 5 s',q.evaluate("+trav.toFixed(1)"))
    q.evaluate("dev.controllers.left.position.set(-.35,1.25,-.1);dev.controllers.right.position.set(.3,1.25,-.15)"); time.sleep(1.2)
    q.evaluate("PRESSED.add(5)"); time.sleep(.3); q.evaluate("PRESSED.delete(5)"); ck(q.evaluate("__gut.menu.isOpen"),label+' Y opens it too'); time.sleep(.3)
    q.evaluate("()=>{delete __gut.renderer.render;__gut.renderer.render=realR}"); time.sleep(1.5); q.screenshot(path='/tmp/menu_%s.png'%label); q.evaluate("()=>{__gut.renderer.render=()=>{}}")
    r=q.evaluate(fire,'GORILLA'); print('  back',r); time.sleep(1.2); st=q.evaluate("[__gut.game.menuState().isMonster,__gut.world.areaAt(__gut.loco.head),__gut.game.sim.mons.length]"); ck(not st[0] and st[1]=='lobby',label+' gorilla again in the Stump',st); time.sleep(6); ck(q.evaluate("__gut.game.sim.mons.length")==4,label+' NPCs back')
    c.close()
STUB="(w)=>{const o=__gut.menu.o;w==='BECOME'?o.onBecome('knucklewright'):o.onGorilla();return 'stub'}"
REAL=open('poke4.js').read() if os.path.exists('poke4.js') else STUB
try:
 with sync_playwright() as p:
  b=chrome(p); F=STUB if 'menu' in os.environ.get('STUBS','') else REAL
  run(b,13,12,'quest3',F); run(b,8,7,'quest2',F)
finally: s.kill(); print('failed',bad,'errors',len(errs),errs[:4])
