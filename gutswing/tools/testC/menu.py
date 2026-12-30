import sys;sys.path.insert(0,'/home/claude/gutswing-tools/world');import shoot,io
from PIL import Image
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server']);pg=b.new_page(viewport={'width':1200,'height':1080})
    pg.on('console',lambda m:print('CON',m.text[:300]) if m.type in('error','warning') and 'GPU stall' not in m.text else 0);pg.on('pageerror',lambda e:print('ERR',e,e.stack[:500]))
    pg.goto(f'http://127.0.0.1:{shoot.srv.server_port}/tools/testC/menu.html');pg.wait_for_function('window.ready');pg.wait_for_timeout(1200)
    def shot(n,js=''):
        print(n,pg.evaluate('async()=>{'+js+';return view()}'));pg.screenshot(path=f'/tmp/menu_{n}.png')
    shot('a','m.open(head,q);for(let i=0;i<40;i++)m.update(.014,null,null)')
    shot('b','st.isMonster=true;st.kind="tallow";m.close();m.open(head,q);const B=m.buttons().find(b=>b.id=="stump").pos;const ro=new THREE.Vector3(.22,1.25,-.1);for(let i=0;i<40;i++)m.update(.014,[null,null],{origin:ro,dir:B.clone().sub(ro).normalize(),pressed:false})')
    shot('c','st.isMonster=false;st.kind=null;st.canBecome=false;st.reason="WAIT FOR CASUAL";val.volume=0;m.close();m.open(head,q);for(let i=0;i<40;i++)m.update(.014,null,null)')
    print(pg.evaluate('''()=>{const out=[];st={isMonster:false,kind:null,canBecome:true,reason:'',monsters:st.monsters};val.volume=6;const N=new THREE.Vector3();
     const poke=(id,speed,hz=72,off=0)=>{log.length=0;m.close();m.open(head,q);log.length=0;for(let i=0;i<30;i++)m.update(1/hz,[new THREE.Vector3(9,9,9).copy(head).add(new THREE.Vector3(-.3,-.5,-.2)),new THREE.Vector3(.3,1.1,-.2)],null);const b=m.buttons().find(b=>b.id==id);N.set(0,0,1).applyQuaternion(m.group.quaternion);let d=.10+off,phase=0;const tip=new THREE.Vector3();let hold=0;for(let i=0;i<600;i++){tip.copy(b.pos).addScaledVector(N,d);m.update(1/hz,[null,tip],null);if(phase==0){d-=speed/hz;if(d<-.03){phase=1}}else if(phase==1){if(++hold>24)phase=2}else{d+=speed/hz;if(d>.12)break}if(!m.isOpen)break}return id+'@'+speed+': '+log.join(',')+' vol '+val.volume};
     for(const v of [.15,.6,2,4])out.push(poke('main',v));for(const v of[.3,2])for(const id of['card1','card2','stump','minus','plus','close'])out.push(poke(id,v));out.push('36fps '+poke('main',2,36));
     // jitter: finger trembling round the firing depth must give one press
     m.close();m.open(head,q);log.length=0;const b=m.buttons().find(b=>b.id=='plus');N.set(0,0,1).applyQuaternion(m.group.quaternion);const t=new THREE.Vector3();for(let i=0;i<30;i++){t.copy(b.pos).addScaledVector(N,.08-i*.0026);m.update(.014,[null,t],null)}for(let i=0;i<300;i++){t.copy(b.pos).addScaledVector(N,.009-.0075+Math.sin(i*.9)*.0022);m.update(.014,[null,t],null)}out.push('jitter: '+log.join(',')+' vol '+val.volume);
     // laser
     const laser=(id)=>{m.close();m.open(head,q);log.length=0;const b=m.buttons().find(b=>b.id==id).pos,o=new THREE.Vector3(.25,1.2,.1),dir=b.clone().sub(o).normalize();const seq=[[25,1],[5,0],[12,1],[10,0]];let tr=[];for(const[n,p]of seq){for(let i=0;i<n&&m.isOpen;i++)m.update(.014,[null,null],{origin:o,dir,pressed:!!p});tr.push(log.join(','))}return 'laser '+id+' held-at-open:['+tr[0]+'] then pull:['+tr[2]+'] '+(m.isOpen?'':'closed')};for(const id of['main','stump','minus','close','card0'])out.push(laser(id));
     m.close();m.open(head,q);const far=[new THREE.Vector3(3.6,1,0),new THREE.Vector3(3.2,1,0)];for(let i=0;i<20;i++)m.update(.014,far,null);out.push('walked away -> open? '+m.isOpen);return out.join('\\n')}'''))
    b.close()
