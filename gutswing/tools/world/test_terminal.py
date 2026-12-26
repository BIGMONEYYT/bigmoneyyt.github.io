import shoot,sys
js='''async()=>{const {createTerminal}=await import('/gutswing/js/terminal.js');const {settings}=await import('/gutswing/js/settings.js');const log=[];let S={state:'offline',code:null,private:false,isHost:true,players:[{id:'a',shortId:'7F2C',name:'BigApe',isHost:true,isMe:true},{id:'b',shortId:'A19D',name:'skullcrusher',isHost:false}]};
const H={tipRadius:.01,startMode:m=>log.push('mode '+m),joinPrivate:c=>log.push('priv '+c),joinPublic:()=>log.push('pub'),leave:()=>log.push('leave'),kick:i=>log.push('kick '+i),isHost:()=>S.isHost,getStatus:()=>S,sound:()=>{H.n=(H.n||0)+1}};
const t=createTerminal(w,settings,H);scene.add(t.group);window.t=t;const V=THREE.Vector3,n=t.normal(),far=new V(0,50,0);
const tap=(id,depth=.012,h=0,steps=10)=>{const p=t.keyWorld(id),q=new V();for(const dir of [1,-1])for(let i=0;i<=steps;i++){const k=dir>0?i/steps:1-i/steps;q.copy(p).addScaledVector(n,.05-(.05+depth)*k+.01);t.update(1/72,h?[far,q]:[q,far])}};
const r=[];const ok=(m,c)=>r.push((c?'PASS ':'FAIL ')+m);
tap('TAB4');ok('tab key opens ROOM',t.tab==='ROOM');for(const c of 'APE42')tap(c);ok('types APE42 -> '+t.code,t.code==='APE42');
let a=t.code.length;tap('Q',.005);ok('5 mm brush does not fire',t.code.length===a);
{const p=t.keyWorld('A'),e=t.keyWorld('L'),q=new V();q.copy(p).addScaledVector(n,.06);t.update(1/72,[q,far]);for(let i=0;i<=60;i++){q.copy(p).lerp(e,i/60).addScaledVector(n,-.004);t.update(1/72,[q,far])}ok('sideways swipe adds <=1 letter ('+(t.code.length-a)+')',t.code.length-a<=1)}
while(t.code.length>5)tap('BACK');{const p=t.keyWorld('X'),q=new V();q.copy(p).addScaledVector(n,.06);t.update(1/72,[q,far]);for(let i=0;i<90;i++){q.copy(p).addScaledVector(n,.01-.012+Math.sin(i)*.0015);t.update(1/72,[q,far])}ok('held + jitter = one letter',t.code==='APE42X')}
tap('BACK');tap('BACK',.012,1);ok('either hand',t.code==='APE4');tap('ENTER');ok('join '+log.at(-1),log.at(-1)==='priv APE4');tap('DOWN');tap('ENTER');ok('random '+log.at(-1),/^priv [A-Z0-9]{6}$/.test(log.at(-1)));tap('DOWN');tap('ENTER');ok('public',log.at(-1)==='pub');tap('DOWN');tap('ENTER');ok('leave',log.at(-1)==='leave');
tap('TAB5');tap('DOWN');tap('ENTER');const l=log.length;tap('ENTER');ok('kick needs 2 presses',log.length===l+1&&log.at(-1)==='kick b');S={...S,isHost:false};tap('ENTER');tap('ENTER');ok('client cannot kick',log.length===l+1);tap('TAB0');tap('3');ok('client cannot pick mode',log.length===l+1);S={...S,isHost:true};tap('4');ok('mode '+log.at(-1),log.at(-1)==='mode ROT');
tap('TAB1');tap('9');tap('0');tap('4');ok('color '+['R','G','B'].map(k=>settings.get('color'+k)),settings.get('colorR')===9&&settings.get('colorG')===0&&settings.get('colorB')===4);tap('TAB2');tap('2');tap('UP');ok('turn '+settings.get('turnMode')+settings.get('turnSpeed'),settings.get('turnMode')==='SMOOTH');tap('TAB3');tap('1');ok('gore '+settings.get('gore'),settings.get('gore')==='goo');tap('3');
const o=t.keyWorld('G').addScaledVector(n,.4);ok('mouse ray',t.pointer(o,n.clone().negate(),false)==='G');ok('sounds '+H.n,H.n>20);
S={state:'online',code:'APE42',private:true,isHost:true,players:S.players};window.setTab=(k,typed)=>{t.press('TAB'+k);for(const c of typed||'')t.press(c);t.update(1,null)};window.H=H;return r.join('\\n')}'''
import math
def go():
    P=[-2.05,.36,1.35];d=[2.05,1.85];l=math.hypot(*d);f=[d[0]/l,d[1]/l]
    at=lambda r,h,ty,side=0:([P[0]+f[0]*r-f[1]*side,h,P[2]+f[1]*r+f[0]*side],[P[0],ty,P[2]])
    shoot.V.update({'t0':[(*at(1.0,1.0,.62),60)],'t1':[(*at(1.5,.95,.64),45)],'t2':[(*at(.62,.85,.52),65)],'t3':[(*at(1.2,.75,.6,.8),55)]})
    from playwright.sync_api import sync_playwright
    out=[]
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server']);pg=b.new_page(viewport={'width':1100,'height':700});pg.set_default_timeout(200000);pg.on('pageerror',lambda e:print('ERR',e));pg.on('console',lambda m:print('CON',m.text[:300]) if m.type=='error' else 0)
        pg.goto(f'http://127.0.0.1:{shoot.srv.server_port}/tools/view.html');pg.wait_for_function('window.ready');print(pg.evaluate(js))
        from PIL import Image;import io
        ims=[]
        for k,(v,tab,ty) in enumerate([('t0',0,''),('t1',4,'SPLAT7'),('t2',5,''),('t3',1,''),('t1',2,''),('t0',6,'')]):
            pg.evaluate('a=>setTab(a[0],a[1])',[tab,ty]);pg.evaluate('a=>shot(...a)',list(shoot.V[v][0]));ims.append(Image.open(io.BytesIO(pg.screenshot())).convert('RGB'))
        t=Image.new('RGB',(1800,1719));[t.paste(im.resize((900,573)),((i%2)*900,(i//2)*573)) for i,im in enumerate(ims)];t.save('/tmp/s_term.png');b.close()
go()
