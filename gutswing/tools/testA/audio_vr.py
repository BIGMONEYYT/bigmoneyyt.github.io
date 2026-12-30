from common import *
s=serve(9163,9165,'')
F="""(()=>{const R=%s;for(const k of ['AudioContext','webkitAudioContext']){const A=window[k];if(!A)continue;window[k]=class extends A{constructor(o){super({...o,sampleRate:R});window.__ac=this}}}
%s})()"""
def go(b,ver,rate,extra='',label=''):
  errs=[];c=b.new_context();q=c.new_page();q.on('pageerror',lambda e:errs.append(str(e)[:140]));q.on('console',lambda m:errs.append(m.text[:140]) if m.type in('error','warning') and 'GPU' not in m.text and 'WebGL' not in m.text else 0)
  if ver!=4:q.route('**/gutswing/',lambda r:r.fulfill(body=open('/home/claude/bigmoneyyt.github.io/gutswing/index.html').read().replace('r/4/',f'r/{ver}/'),content_type='text/html'))
  q.add_init_script(path='node_modules/iwer/build/iwer.min.js');q.add_init_script("window.dev=new IWER.XRDevice(IWER.metaQuest3);dev.installRuntime({forceInstall:true});dev.stereoEnabled=false;");q.add_init_script(F%(rate,extra))
  q.goto('http://localhost:9165/gutswing/');ready(q);q.fill('#name','Tester');q.click('#where [data-v=solo]');q.evaluate("()=>{__gut.renderer.render=()=>{}}");q.click('#vr');time.sleep(6)
  r=q.evaluate('''async()=>{const g=__gut,V=g.THREE.Vector3;let played=0;const st=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...a){played++;return st.apply(this,a)};
   let threw='';try{for(const n of ['slap_bark','burst','scream','key'])for(let i=0;i<3;i++){g.audio.play(n,{pos:new V(0,1,1)});await new Promise(r=>setTimeout(r,60))}g.audio.setHeartbeat(.8);const l=g.audio.loop('generator',{pos:new V(0,1,1)});l.setGain(.3);l.stop()}catch(e){threw=String(e)}
   for(const m of ['TAG','ROT']){g.game.start(m);await new Promise(r=>setTimeout(r,1500))}
   return {inVR:g.renderer.xr.isPresenting,ctx:window.__ac&&__ac.state+' '+__ac.sampleRate,played,threw,mode:g.game.sim.mode,t:+g.state.t?.toFixed?.(1)}}''')
  print(label,r,'ERRORS',errs[:3]);c.close()
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS+['--autoplay-policy=no-user-gesture-required'])
  try:go(b,3,48000,label='PREV 48000')
  except Exception as e:print('OLD 48000 failed:',str(e)[:200])
  for r in (48000,44100,96000):go(b,4,r,label=f'NEW {r}')
  go(b,4,48000,"AudioContext.prototype.createConvolver=()=>{throw new Error('broken on purpose')};",'NEW sound broken')
finally:s.kill()
