from common import *
s=serve(0,9135,sys.argv[1] if len(sys.argv)>1 else 'all'); errs=[]
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS); q=b.new_page(viewport={'width':1280,"height":760}); watch(q,errs)
  q.add_init_script(path='node_modules/iwer/build/iwer.min.js'); q.add_init_script("window.dev=new IWER.XRDevice(IWER.metaQuest3);dev.installRuntime({forceInstall:true});dev.stereoEnabled=false;")
  q.goto('http://localhost:9135/gutswing/'); ready(q); print(q.inner_text('#vrText'),'|',q.inner_text('#note')); q.screenshot(path='/tmp/landing.png')
  q.click('#vr'); print('no-name guard:',q.inner_text('#note')); q.fill('#name','Tester'); q.click('#where [data-v=solo]')
  q.evaluate("()=>{const r=__gut.renderer;window.realRender=r.render.bind(r);r.render=()=>{window.nr=(window.nr||0)+1}; __gut.dbg=[]}")
  q.click('#vr'); time.sleep(4); print(q.inner_text('#note'),q.evaluate('[__gut.state.xr,__gut.state.started]'))
  print('in xr',q.evaluate("[__gut.state.pos.map(x=>+x.toFixed(2)),nr,document.body.className]"))
  # swing both controllers: plant ahead, sweep back
  q.evaluate('''()=>{const c=dev.controllers,t0=performance.now();window.top_=0;window.pulses=0;const X=__gut.input();const op=X.pulse.bind(X);X.pulse=(...a)=>{pulses++;op(...a)};
   window.swing=setInterval(()=>{const u=((performance.now()-t0)/480)%1;const y=1.7;for(const s of ['left','right']){const x=s=='left'?-.25:.25;let z,h; if(u<.45){const w=u/.45;z=-.45+.9*w;h=-.62}else{const w=(u-.45)/.55;z=.45-.9*w;h=-.55+.35*Math.sin(w*Math.PI)} c[s].position.set(x,y+h,z);} top_=Math.max(top_,__gut.loco.velocity.length())},10)}''')
  p0=q.evaluate("__gut.state.pos"); time.sleep(6); p1=q.evaluate("__gut.state.pos"); print('swing travel',round(((p0[0]-p1[0])**2+(p0[2]-p1[2])**2)**.5,2),'top speed',q.evaluate("[top_.toFixed(2),pulses]"))
  q.evaluate("clearInterval(swing)")
  yaw=q.evaluate("__gut.loco.yaw"); q.evaluate("dev.controllers.right.updateAxes('thumbstick',1,0)"); time.sleep(.5); q.evaluate("dev.controllers.right.updateAxes('thumbstick',0,0)"); time.sleep(.3); print('snap turn deg',round((q.evaluate("__gut.loco.yaw")-yaw)*57.2958,1))
  q.evaluate("dev.controllers.left.updateButtonValue('trigger',1)"); time.sleep(.5); print('finger curl',q.evaluate("JSON.stringify(__gut.input().left.fingers)"))
  q.evaluate("dev.controllers.left.connected=false"); time.sleep(.6); print('left gone',q.evaluate("[__gut.input().left.connected,Number.isFinite(__gut.loco.head.x)]")); q.evaluate("dev.controllers.left.connected=true"); time.sleep(.4); print('left back',q.evaluate("__gut.input().left.connected"))
  a=q.evaluate("[__gut.game.sim.now,(dev.updateVisibilityState?dev.updateVisibilityState('visible-blurred'):dev.visibilityState='visible-blurred',0)]"); time.sleep(.2); t1=q.evaluate("__gut.game.sim.now"); time.sleep(1); t2=q.evaluate("__gut.game.sim.now"); print('paused',q.evaluate("__gut.state.paused"),'sim advanced',round(t2-t1,3)); q.evaluate("dev.updateVisibilityState?dev.updateVisibilityState('visible'):dev.visibilityState='visible'"); time.sleep(.6); print('resumed',not q.evaluate("__gut.state.paused"),q.evaluate("__gut.state.pos.map(x=>+x.toFixed(2))"))
  q.evaluate("dev.position.set(.6,1.7,.4);dev.quaternion.set(0,.38,0,.92)"); time.sleep(.3); q.evaluate("__gut.loco.velocity.set(0,0,0)"); h0=q.evaluate("__gut.state.pos"); print('vel',q.evaluate("__gut.loco.velocity.length()")); q.evaluate("dev.recenter()"); time.sleep(.4); h1=q.evaluate("__gut.state.pos"); print('recentre moved',round(sum((a-b)**2 for a,b in zip(h0,h1))**.5,3))
  for m in ['TAG','ROT']:
    q.evaluate("m=>__gut.game.start(m)",m); time.sleep(6); print(m,q.evaluate("[__gut.hud.key,__gut.state.pos.map(x=>+x.toFixed(1)),__gut.game.sim.phase]"))
  q.evaluate("()=>{const r=__gut.renderer;r.render=realRender}"); time.sleep(3); q.evaluate("()=>{const r=__gut.renderer;r.render=()=>{}}"); print('drew xr frames; calls',q.evaluate("__gut.renderer.info.render.calls"))
  q.evaluate("dev.activeSession?dev.activeSession.end():__gut.renderer.xr.getSession().end()"); time.sleep(.6); print('after exit',q.inner_text('#vrText'),'|',q.inner_text('#note'),q.is_visible('#page'))
  q.click('#vr'); time.sleep(1.5); print('re-entered',q.evaluate("__gut.state.xr"))
finally: s.kill(); print('errors',len(errs))
