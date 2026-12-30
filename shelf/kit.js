// Shared by every site: sound switch, sound clean-up, light taps, and wood and grain textures.
(()=>{
const get=k=>{try{return localStorage[k]}catch{}},muted=()=>get('shelfMute')=='1',P=window.AudioContext||window.webkitAudioContext,all=[],keep=/rain|beat|focus|workout/.test(location.pathname);
if(P){class A extends P{constructor(...a){super(...a);const g=this.createGain(),c=this.createDynamicsCompressor();c.threshold.value=-10;c.ratio.value=5;c.attack.value=.003;g.gain.value=muted()?0:1;g.connect(c);c.connect(super.destination);Object.defineProperty(this,'destination',{value:g});all.push([this,g])}}window.AudioContext=window.webkitAudioContext=A}
if(window.speechSynthesis){const s=speechSynthesis.speak.bind(speechSynthesis);try{speechSynthesis.speak=u=>{if(!muted())s(u)}}catch{}}
addEventListener('storage',e=>{if(e.key=='shelfMute')all.forEach(([a,g])=>g.gain.setTargetAtTime(muted()?0:1,a.currentTime,.05))});
document.addEventListener('visibilitychange',()=>{if(!keep)all.forEach(([a])=>document.hidden?a.suspend():a.resume().catch(()=>{}))});
addEventListener('click',e=>{if(e.target.closest?.('button')&&get('shelfBuzz')!='0')try{navigator.vibrate?.(7)}catch{}},true);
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
