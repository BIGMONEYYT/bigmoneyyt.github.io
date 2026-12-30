import sys,os;sys.path.insert(0,'/home/claude/gutswing-tools/testA');os.chdir('/home/claude/gutswing-tools/testA')
from common import *
s=serve(9240,9241,'')
F="""(()=>{for(const k of ['AudioContext','webkitAudioContext']){const A=window[k];if(!A)continue;window[k]=class extends A{constructor(o){super({...o,sampleRate:48000});window.__ac=this}}}})()"""
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS+['--autoplay-policy=no-user-gesture-required']);c=b.new_context(viewport={'width':900,'height':700});q=c.new_page();errs=[];watch(q,errs)
  q.route('**/gutswing/',lambda r:r.fulfill(body=open('/home/claude/bigmoneyyt.github.io/gutswing/index.html').read().replace('r/3/','r/4/'),content_type='text/html'));q.add_init_script(path='node_modules/iwer/build/iwer.min.js');q.add_init_script("window.dev=new IWER.XRDevice(IWER.metaQuest3);dev.installRuntime({forceInstall:true});dev.stereoEnabled=false;");q.add_init_script(F)
  q.goto('http://localhost:9241/gutswing/');ready(q);print(q.inner_text('#vrText'));q.fill('#name','Tester');q.click('#where [data-v=solo]');q.click('#vr');time.sleep(8)
  for k in range(5):
    print(q.evaluate('''()=>{const g=__gut,V=g.THREE.Vector3,h=g.loco.head,f=new V(0,0,-1).applyQuaternion(g.loco.headRotation);g.menu.open(h,g.loco.headRotation);const out={head:h.toArray().map(x=>+x.toFixed(2)),fwd:f.toArray().map(x=>+x.toFixed(2)),scale:+g.menu.group.scale.x.toFixed(2)};const F=f.clone();F.y=0;F.normalize();out.rays=[];for(const a of[0,.6,-.6,1.2,-1.2,2,-2,3.14]){const r=[];for(const o of[0,.45,-.45])for(const y of[.06,-.38]){const d=F.clone().applyAxisAngle(new V(0,1,0),a+o).multiplyScalar(.65);d.y=y;const l=d.length(),q=g.world.raycast(h,d,1.6);r.push(q?+(q.distance/l*.65).toFixed(2):9)}out.rays.push(a+':'+r.join())}g.menu.close();return JSON.stringify(out)}'''));time.sleep(1.5)
  print('ERRORS',errs[:6]);b.close()
finally:s.kill()
