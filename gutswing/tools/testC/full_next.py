import sys,os;sys.path.insert(0,'/home/claude/gutswing-tools/testA');os.chdir('/home/claude/gutswing-tools/testA')
from common import *
s=serve(9240,9241,'')
F="""(()=>{for(const k of ['AudioContext','webkitAudioContext']){const A=window[k];if(!A)continue;window[k]=class extends A{constructor(o){super({...o,sampleRate:48000});window.__ac=this}}}})()"""
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=ARGS+['--autoplay-policy=no-user-gesture-required']);c=b.new_context(viewport={'width':900,'height':700});q=c.new_page();errs=[];watch(q,errs)
  q.route('**/gutswing/',lambda r:r.fulfill(body=open('/home/claude/bigmoneyyt.github.io/gutswing/index.html').read().replace('r/3/','r/4/'),content_type='text/html'));import sys;sys.path.insert(0,'/home/claude/gutswing-tools/testC');from overlay import overlay;overlay(q);q.add_init_script(path='node_modules/iwer/build/iwer.min.js');q.add_init_script("window.dev=new IWER.XRDevice(IWER.metaQuest3);dev.installRuntime({forceInstall:true});dev.stereoEnabled=false;");q.add_init_script(F)
  q.goto('http://localhost:9241/gutswing/');ready(q);print(q.inner_text('#vrText'));q.fill('#name','Tester');q.click('#where [data-v=solo]');q.click('#vr');time.sleep(8)
  print(q.evaluate('''async()=>{const g=__gut,w=g.world,V=g.THREE.Vector3;const r={inVR:g.renderer.xr.isPresenting,ctx:__ac.state+' '+__ac.sampleRate};
   for(const n of['slap_bark','monster_growl','menu_open'])g.audio.play(n,{pos:new V(0,1,1)});
   r.menu={before:g.menu.isOpen};g.menu.open(g.loco.head,g.loco.headRotation);r.menu.open=g.menu.isOpen;r.menu.scale=g.menu.group.scale.x;await new Promise(x=>setTimeout(x,1500));r.menu.still=g.menu.isOpen;
   r.spawns={forest:w.monsterSpawns.forest.length,ward:w.monsterSpawns.ward.length,minF:Math.min(...w.monsterSpawns.forest.map(p=>p.distanceTo(new V(-.3,0,-28)))).toFixed(1),minW:Math.min(...w.monsterSpawns.ward.map(p=>p.distanceTo(new V(24,0,0)))).toFixed(1)};
   r.safe=[[0,1,3],[6,1,-15],[0,1,-26],[18,1,5],[23,1,0]].map(a=>w.isSafe(new V(...a))).join()+' | outside: '+[...w.monsterSpawns.forest,...w.monsterSpawns.ward].some(p=>w.isSafe(p));
   const G=g.game.graph;if(G){let ok=0;for(const[i,j]of w.nav.links)if(G.leg(i,j).ok&&G.leg(j,i).ok)ok++;const lab=new Int32Array(G.n).fill(-1),sz=[];for(let i=0;i<G.n;i++){if(lab[i]>=0)continue;const st=[i];lab[i]=1;let k=0;while(st.length){const x=st.pop();k++;for(const y of G.adj[x])if(lab[y]<0&&G.leg(x,y).ok){lab[y]=1;st.push(y)}}sz.push(k)}r.nav=ok+'/'+w.nav.links.length+' links ok, components '+sz.join()}
   r.tris=w.colliderGeometry.index.count/3;return r}'''));q.screenshot(path='/tmp/full.png')
  # draw counts from many viewpoints
  print(q.evaluate('''()=>{const g=__gut,T=g.THREE,R=g.renderer,sc=new T.Scene(),w=g.world,cam=new T.PerspectiveCamera(100,1,.05,300);const p0=w.group.parent;R.setAnimationLoop(null);R.xr.enabled=false;sc.add(w.group);sc.fog=g.scene.fog;const rt=new T.WebGLRenderTarget(32,32);R.setRenderTarget(rt);R.info.autoReset=false;const o={};w.nav.nodes.forEach((n,i)=>{if(i%3)return;cam.position.copy(n.p).addScaledVector(n.n,.6);for(let k=0;k<4;k++){const a=k*1.57+i;cam.lookAt(cam.position.x+Math.cos(a),cam.position.y+.05,cam.position.z+Math.sin(a));cam.updateMatrixWorld();w.update(.01,cam.position);R.info.reset();R.render(sc,cam);const c=R.info.render,q=o[n.area]??={views:0,maxDraws:0,maxTris:0,sumD:0,sumT:0};q.views++;q.maxDraws=Math.max(q.maxDraws,c.calls);q.maxTris=Math.max(q.maxTris,c.triangles);q.sumD+=c.calls;q.sumT+=c.triangles}});for(const k in o){o[k].avgDraws=+(o[k].sumD/o[k].views).toFixed(1);o[k].avgTris=o[k].sumT/o[k].views|0;delete o[k].sumD;delete o[k].sumT}return JSON.stringify(o)}''',))
  print('ERRORS',errs[:6]);b.close()
finally:s.kill()
