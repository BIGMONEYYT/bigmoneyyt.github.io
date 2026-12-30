import sys,os;sys.path.insert(0,'/home/claude/gutswing-tools/testA');os.chdir('/home/claude/gutswing-tools/testA')
from common import *
s=serve(9240,9241,'')
F="""(()=>{for(const k of ['AudioContext','webkitAudioContext']){const A=window[k];if(!A)continue;window[k]=class extends A{constructor(o){super({...o,sampleRate:48000});window.__ac=this}}}})()"""
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS+['--autoplay-policy=no-user-gesture-required']);c=b.new_context(viewport={'width':900,'height':700});q=c.new_page();errs=[];watch(q,errs)
  q.route('**/gutswing/',lambda r:r.fulfill(body=open('/home/claude/bigmoneyyt.github.io/gutswing/index.html').read().replace('r/3/','r/4/'),content_type='text/html'));q.add_init_script(path='node_modules/iwer/build/iwer.min.js');q.add_init_script("window.dev=new IWER.XRDevice(IWER.metaQuest3);dev.installRuntime({forceInstall:true});dev.stereoEnabled=false;");q.add_init_script(F)
  q.goto('http://localhost:9241/gutswing/');ready(q);print(q.inner_text('#vrText'));q.fill('#name','Tester');q.click('#where [data-v=solo]');q.click('#vr')
  print(q.evaluate('''async()=>{const g=__gut,L=g.loco,o=[];let last=0;const st=L.step.bind(L);let mx=0,n=0;L.step=d=>{mx=Math.max(mx,d);n++;return st(d)};const t0=performance.now();for(let i=0;i<34;i++){const V=g.THREE.Vector3;const h=g.world.raycast(L.head,new V(0,-1,0),5);o.push(((performance.now()-t0)/1000).toFixed(1)+'s y='+L.head.y.toFixed(2)+' above='+(h?h.distance.toFixed(2):'-')+' local='+L.localHead.y.toFixed(2)+' lh='+L.left.local.y.toFixed(2)+' steps='+n+' maxdt='+mx.toFixed(3));await new Promise(r=>setTimeout(r,300))}return o.join('\\n')}'''))
  print('ERRORS',errs[:6]);b.close()
finally:s.kill()
