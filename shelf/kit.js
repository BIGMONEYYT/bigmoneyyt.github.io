// Shared by every site: sound switch, sound clean-up, light taps, and wood and grain textures.
(()=>{
const get=k=>{try{return localStorage[k]}catch{}},muted=()=>get('shelfMute')=='1',P=window.AudioContext||window.webkitAudioContext,all=[],keep=/rain|beat|focus|workout/.test(location.pathname);
if(P){class A extends P{constructor(...a){super(...a);const g=this.createGain(),c=this.createDynamicsCompressor();c.threshold.value=-10;c.ratio.value=5;c.attack.value=.003;g.gain.value=muted()?0:1;g.connect(c);c.connect(super.destination);if(!/piano|rain|beat|focus/.test(location.pathname)){const v=this.createConvolver(),w=this.createGain(),n=this.sampleRate*.9|0,b=this.createBuffer(2,n,this.sampleRate);for(let k=0;k<2;k++){const d=b.getChannelData(k);for(let i=0;i<n;i++)d[i]=(Math.random()*2-1)*(1-i/n)**4}v.buffer=b;w.gain.value=.11;g.connect(v).connect(w).connect(c)}Object.defineProperty(this,'destination',{value:g});all.push([this,g])}}window.AudioContext=window.webkitAudioContext=A}
if(window.speechSynthesis){const s=speechSynthesis.speak.bind(speechSynthesis);try{speechSynthesis.speak=u=>{if(!muted())s(u)}}catch{}}
addEventListener('storage',e=>{if(e.key=='shelfMute')all.forEach(([a,g])=>g.gain.setTargetAtTime(muted()?0:1,a.currentTime,.05))});
document.addEventListener('visibilitychange',()=>{if(!keep)all.forEach(([a])=>document.hidden?a.suspend():a.resume().catch(()=>{}))});
let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647,mk=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
function noise(n=128,a=.12){const c=mk(n,n),x=c.getContext('2d'),d=x.createImageData(n,n);for(let i=0;i<d.data.length;i+=4){const v=rnd();d.data[i]=d.data[i+1]=d.data[i+2]=v>.5?255:0;d.data[i+3]=Math.abs(v-.5)*2*a*255}x.putImageData(d,0,0);return c}
// Paints real-looking wood into a box. Grain runs along the longer side.
function plank(x,X,Y,w,h,r,col,s=1){seed=(w*31+h*17+X*7+Y*3|0)%99991+11;x.save();x.beginPath();x.roundRect(X,Y,w,h,r);x.clip();x.fillStyle=col;x.fillRect(X,Y,w,h);const L=w>=h,A=L?w:h,B=L?h:w;x.translate(X,Y);if(!L){x.translate(w,0);x.rotate(Math.PI/2)}for(let i=0,n=B/s*.9;i<n;i++){const y=rnd()*B,d=rnd()<.62;x.strokeStyle=d?`rgba(40,14,0,${.05+rnd()*.13})`:`rgba(255,226,180,${.04+rnd()*.1})`;x.lineWidth=s*(.4+rnd()*1.7);x.beginPath();const p=rnd()*6,q=B*.05*rnd()+s;for(let t=0;t<=A+20*s;t+=18*s)x.lineTo(t,y+Math.sin(t/(70*s)+p)*q);x.stroke()}
for(let i=0,n=Math.floor(A*B/(9000*s*s));i<Math.min(n,9);i++){const a=rnd()*A,b=rnd()*B;for(let k=5;k>0;k--){x.strokeStyle=`rgba(50,20,4,${.09+.02*(5-k)})`;x.lineWidth=s;x.beginPath();x.ellipse(a,b,k*3.4*s,k*1.5*s,0,0,7);x.stroke()}}x.restore()}
const url=(w,h,f)=>{const c=mk(w,h);f(c.getContext('2d'));return`url(${c.toDataURL('image/jpeg',.82)})`};
// A table top made of boards, as a page background.
const table=(col,W=900,H=1400,n=5)=>url(W,H,x=>{for(let i=0;i<n;i++){const w=W/n;plank(x,i*w,0,w+1,H,0,col,1.6);x.fillStyle='rgba(20,6,0,.42)';x.fillRect(i*w,0,2.4,H);x.fillStyle='rgba(255,230,190,.13)';x.fillRect(i*w+2.4,0,1.5,H)}const g=x.createRadialGradient(W*.4,H*.22,60,W*.5,H*.5,H*.72);g.addColorStop(0,'rgba(255,240,210,.2)');g.addColorStop(1,'rgba(20,5,0,.42)');x.fillStyle=g;x.fillRect(0,0,W,H)});
window.kit={noise,plank,table,mk,rnd,mix(a,b,f){const h=v=>{if(v.length==4)v='#'+[...v.slice(1)].map(q=>q+q).join('');return[1,3,5].map(i=>parseInt(v.substr(i,2),16))},p=h(a),q=h(b);return'#'+p.map((v,i)=>Math.round(v+(q[i]-v)*f).toString(16).padStart(2,0)).join('')}};
const st=document.createElement('style');st.textContent=`html{overflow-x:clip;-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%}button{touch-action:manipulation;-webkit-touch-callout:none}:root{--grain:url(${noise(140,.035).toDataURL()})}button:not(:disabled):active{filter:brightness(.93)}`;document.head.append(st);
})();
// A small vibration on every press. Android: the vibration motor. iPhone: Safari has no vibration
// command, but a real tap on a label wired to a switch gives a tick, so each button gets an
// invisible label. Never lay the switch itself over a button: it grabs swipes and the page can't scroll.
(()=>{
const off=()=>{try{return localStorage.shelfBuzz=='0'}catch{}},ios=!navigator.vibrate&&/iPhone/.test(navigator.userAgent)&&'switch'in HTMLInputElement.prototype;
const DOWN='[data-n].w,[data-n].b,canvas,.hit',PRESS='button,a[href],summary,select,label,input[type=checkbox],input[type=radio],[role=button]',v=n=>{if(!off())try{navigator.vibrate?.(n)}catch{}};
window.canBuzz=ios||!!navigator.vibrate&&matchMedia('(pointer:coarse)').matches;
if(navigator.vibrate){
 // things you play fire on touch; buttons fire on the finished tap, so scrolling past them stays quiet
 addEventListener('pointerdown',e=>{if(e.target.closest?.(DOWN))v(14)},true);
 addEventListener('click',e=>{const t=e.target;if(e.isTrusted&&t.closest?.(PRESS)&&!t.closest(DOWN))v(18)},true);
 let last='';addEventListener('input',e=>{const t=e.target;if(t.type!='range')return;const k=Math.round((t.value-t.min)/((t.max||100)-t.min)*20);if(k!==last){last=k;v(6)}},true);
}
if(!ios)return;
const st=document.createElement('style');st.textContent=':where(button,a[href],summary){position:relative}:where(button,a[href],summary,[data-n].w,[data-n].b){isolation:isolate}label.hz{all:initial;pointer-events:inherit!important;position:absolute!important;inset:0!important;margin:0!important;padding:0!important;opacity:0!important;z-index:9;display:block!important;cursor:pointer;-webkit-tap-highlight-color:transparent}label.hz>input{all:initial;-webkit-appearance:auto!important;appearance:auto!important;position:absolute!important;left:50%!important;top:50%!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;margin:0!important;visibility:hidden!important;pointer-events:none!important}:disabled>label.hz,.hzoff label.hz{display:none!important}';document.head.append(st);
let q=0;const scan=()=>{q=0;document.documentElement.classList.toggle('hzoff',!!off());document.querySelectorAll('button,a[href],summary,[data-n].w,[data-n].b').forEach(b=>{if(b.lastElementChild?.className=='hz'||b.querySelector(':scope>.hz'))return;const l=document.createElement('label'),i=document.createElement('input');l.className='hz';l.setAttribute('aria-hidden','true');i.type='checkbox';i.setAttribute('switch','');i.className='hzi';i.tabIndex=-1;l.append(i);b.append(l)})},ask=()=>{q=q||requestAnimationFrame(scan)};
// the tap belongs to the button underneath, so pass it on and keep the switch itself out of sight of the page
let dx=0,dy=0,w=null;const pass=()=>{const p=w;w=null;if(!p)return;const[b,e]=p;if(!b.disabled)b.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,composed:true,view:window,detail:e.detail||1,clientX:e.clientX,clientY:e.clientY,button:0}));ask()};
addEventListener('pointerdown',e=>{dx=e.clientX;dy=e.clientY},true);
// order: finger tap on the label, the switch flips (that is the tick), then the button does its job
addEventListener('click',e=>{const t=e.target;if(t.className=='hzi')return e.stopImmediatePropagation();if(t.className!='hz')return;e.stopImmediatePropagation();if(Math.hypot(e.clientX-dx,e.clientY-dy)>14)return e.preventDefault();pass();if(t.parentElement){w=[t.parentElement,e];setTimeout(pass)}},true);
addEventListener('input',e=>{if(e.target.className=='hzi')e.stopImmediatePropagation()},true);
addEventListener('change',e=>{if(e.target.className=='hzi'){e.stopImmediatePropagation();pass()}},true);
new MutationObserver(ask).observe(document.documentElement,{childList:true,subtree:true});addEventListener('storage',ask);addEventListener('change',e=>{if(e.target.className!='hzi')setTimeout(ask)});addEventListener('DOMContentLoaded',scan);ask();
})();
