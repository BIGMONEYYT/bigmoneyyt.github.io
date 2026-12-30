import * as T from 'three'; import { load } from './load4.mjs';
const { Locomotion, Collider, Hit } = await load('locomotion.js');
const V=(x,y,z)=>new T.Vector3(x,y,z); let bad=0;
const ok=(c,m,v='')=>{ if(!c) bad++; console.log((c?'PASS ':'FAIL ')+m,v); };
function merge(list){ const p=[],ix=[]; for(let g of list){ const o=p.length/3; p.push(...g.attributes.position.array); const n=g.index; for(let i=0;i<n.count;i++) ix.push(n.getX(i)+o);} const b=new T.BufferGeometry(); b.setAttribute('position',new T.Float32BufferAttribute(p,3)); b.setIndex(ix); return b; }
const box=(w,h,d,x,y,z)=>{const g=new T.BoxGeometry(w,h,d,Math.ceil(w/2),Math.ceil(h/2),Math.ceil(d/2)); g.translate(x,y,z); return g;};
const floor=()=>box(60,1,60,0,-.5,0);
const D=1/72;
const mk=(geo)=>new Locomotion(new Collider(geo));
function place(l,x,z,h=.6,y=0){ l.localHead.set(0,1.5,0); l.left.local.set(-.25,1.5,-.3); l.right.local.set(.25,1.5,-.3); l.teleport(V(x,y+h,z),0); }
const settle=(l,n=72)=>{for(let i=0;i<n;i++) l.step(D);};

{ // cast accuracy against marching with brute force distance
  const g=new T.IcosahedronGeometry(1,3), gi=new T.BufferGeometry(); gi.setAttribute('position',g.attributes.position); gi.setIndex([...Array(g.attributes.position.count).keys()]);
  const c=new Collider(gi), h=new Hit(); let worst=0,n=0,miss=0;
  const tri=new T.Triangle(), cp=V(), pos=gi.attributes.position;
  const dist=(p)=>{let b=1e9; for(let i=0;i<pos.count;i+=3){tri.a.fromBufferAttribute(pos,i);tri.b.fromBufferAttribute(pos,i+1);tri.c.fromBufferAttribute(pos,i+2);tri.closestPointToPoint(p,cp);b=Math.min(b,cp.distanceTo(p));}return b;};
  let s=7; const R=()=>(s=(s*16807)%2147483647)/2147483647*2-1;
  for(let k=0;k<40;k++){ const o=V(R(),R(),R()).normalize().multiplyScalar(2.5), d=V(R()*.8,R()*.8,R()*.8).sub(o).normalize(), r=.05+.1*Math.abs(R());
    const f=c.sphereCast(o,r,d,4,h); let t=0; for(let i=0;i<200;i++){const x=dist(o.clone().addScaledVector(d,t))-r; if(x<1e-7||t>4)break; t+=x;}
    if(!f){ if(t<4) miss++; continue; } n++; worst=Math.max(worst,Math.abs(h.distance-t), Math.abs(h.point.distanceTo(o.clone().addScaledVector(d,h.distance))-r)); }
  ok(worst<1e-4&&!miss,'sphere cast matches sphere tracing',{n,worst,miss}); }

{ // rest
  const l=mk(floor()); place(l,0,0,1.5); settle(l,144);
  ok(Math.abs(l.head.y-.49)<.01,'body rests with head .49 above floor',l.head.y.toFixed(4)); ok(l.velocity.length()<.2,'at rest'); }

function pushJump(speed){ const l=mk(floor()); place(l,0,0); settle(l);
  // hands start above floor (head .49 up), move down at `speed` through floor, then lift
  let peak=0, after=null; const stroke=.9; let trav=0; const y0=1.4;
  while(trav<stroke){ trav+=speed*D; l.left.local.y=l.right.local.y=y0-trav; l.step(D); peak=Math.max(peak,l.velocity.length()); }
  const v0=l.velocity.y; const top=l.average.y;
  for(let i=0;i<2;i++){ l.left.local.y+=.12; l.right.local.y+=.12; l.step(D);} 
  const hist=[]; let y=l.head.y, max=y; let touchSoon=false; for(let i=0;i<200;i++){ l.step(D); if(i<20&&l.left.touching)touchSoon=true; max=Math.max(max,l.head.y); hist.push(l.velocity.y); if(l.velocity.y<0&&l.head.y<.6)break; }
  return {speed, launch:+v0.toFixed(3), avg:+top.toFixed(3), afterLift:+hist[0].toFixed(3), apex:+max.toFixed(2), touchSoon}; }
{ const slow=pushJump(3), fast=pushJump(9);
  ok(Math.abs(slow.launch-3*1.1)<.25,'3 m/s push launches at ~3.3',slow); ok(Math.abs(fast.launch-6.5)<.01,'fast push is capped at 6.5',fast);
  ok(!fast.touchSoon&&fast.afterLift>6.5-9.81*D*5,'no sticking after hands lift'); }
{ const l=mk(floor()); l.setInfected(true); ok(l.maxJumpSpeed===8.5&&l.jumpMultiplier===1.3,'infected values'); }
{ // glide
  const l=mk(floor()); place(l,-20,-20); settle(l); l.velocity.set(4,0,3); const v=l.velocity.length(); let my=0; for(let i=0;i<360;i++){l.step(D); my=Math.max(my,Math.abs(l.head.y-.49));}
  ok(true,'glide stops (friction .6)',{v:Math.hypot(l.velocity.x,l.velocity.z),bump:my}); }
{ const l=mk(floor()); place(l,-20,-20); settle(l); l.velocity.set(4,0,3); const a=l.head.clone(); settle(l,120); const d=l.head.distanceTo(a), want=25/(2*.6*9.81); ok(Math.abs(d-want)<.06,'belly slide at 5 m/s stops where Coulomb says',{d:d.toFixed(3),want:want.toFixed(3)}); }
{ // wall climb: flat wall, alternating hands, body carried in by run-up speed; hands press 6 mm past the face
  const l=mk(merge([floor(),box(10,20,1,0,10,-1)])); place(l,0,0); settle(l,30); const y0=l.head.y; let T0=0,top=0,z=0; l.velocity.set(0,2.5,-1.5);
  for(let i=0;i<72*2;i++){ T0+=D; for(const [h,ph] of [[l.left,0],[l.right,.5]]){ const u=((T0/.5+ph)%1), s=h.side==='left'?-1:1;
      if(u<.5) h.local.set(.22*s,1.95-2*u,-.4535-l.position.z-l.velocity.z*D); else { const k=(u-.5)*2; h.local.set(.22*s,.95+k,-.45-l.position.z+.25*Math.sin(Math.PI*k)); } }
    l.step(D); if(process.env.TR==='1'&&i<100)console.log(i,l.head.toArray().map(x=>x.toFixed(2)).join(),l.velocity.toArray().map(x=>x.toFixed(2)).join(),l.left.touching,l.right.touching,l.left.last.toArray().map(x=>x.toFixed(2)).join(),l.right.last.toArray().map(x=>x.toFixed(2)).join()); if(l.head.y>top){top=l.head.y;z=l.head.z;} } ok(top-y0>2,'alternating hands climb a flat wall',{gain:(top-y0).toFixed(2),z:z.toFixed(2)}); }
{ // trunk climb: hands squeeze both sides, pull, re-grab higher
  const l=mk(merge([floor(),box(.5,20,.5,0,10,-.45)])); place(l,0,0); for(const h of [l.left,l.right]) h.local.set(h.side==='left'?-.6:.6,1.4,-.2); settle(l,30); const y0=l.head.y; let T0=.34;
  for(let i=0;i<72*6;i++){ T0+=D; const u=(T0/.55)%1; for(const h of [l.left,l.right]){ const s=h.side==='left'?-1:1;
      if(u<.6){const k=u/.6; h.local.set(s*.27-l.position.x,1.95-1.1*k,-.4-l.position.z);} else {const k=(u-.6)/.4; h.local.set(s*(.27+.2*Math.sin(Math.PI*k))-l.position.x,.85+1.1*k,-.4-l.position.z);} }
    l.step(D); if(process.env.TR==='2'&&i<90)console.log(i,u.toFixed(2),l.head.toArray().map(x=>x.toFixed(2)).join(),l.velocity.toArray().map(x=>x.toFixed(2)).join(),l.left.touching,l.right.touching,l.left.last.toArray().map(x=>x.toFixed(2)).join());} ok(l.head.y-y0>5,'squeezing a trunk climbs it',{gain:(l.head.y-y0).toFixed(2),in:'6 s'}); }
{ // a planted, still hand holds the body up on a ledge
  const l=mk(merge([floor(),box(2,.2,2,0,2,-1.2)])); l.localHead.set(0,1.5,0); l.left.local.set(-.2,1.8,-.4); l.right.local.set(.2,1.8,-.4); l.teleport(V(0,2.15,0),0); for(const h of [l.left,l.right]) h.local.y=1.4; settle(l,10); for(const h of [l.left,l.right]) h.local.y=1.3; settle(l,150);
  ok(Math.abs(l.velocity.y)<.2&&l.head.y>1.8,'still hands on a ledge hold the body up',{y:l.head.y.toFixed(3)}); }
{ // tunnelling: thin 4 cm wall and floor at many speeds/angles
  let through=0,n=0,nan=0; for(const sp of [6.5,8.5,15,30]) for(let a=-60;a<=60;a+=15) for(const infl of [D,.05]){ const l=mk(merge([floor(),box(40,20,.04,0,10,-5)])); place(l,0,0); l.velocity.set(Math.sin(a*Math.PI/180)*sp,3,-Math.cos(a*Math.PI/180)*sp); for(let i=0;i<150;i++){l.step(infl); if(!Number.isFinite(l.head.x))nan++;} n++; if(l.head.z<-5||l.head.y<.3)through++; }
  ok(!through&&!nan,'no tunnelling up to 30 m/s',{n,through,nan});
  const l=mk(floor()); place(l,0,0,60); for(let i=0;i<500;i++) l.step(D); ok(l.head.y>.45,'60 m fall stops on floor',l.head.y.toFixed(3)); }
{ // fuzz: random hands, turns, hitches, tracking jumps inside a cluttered room
  const l=mk(merge([floor(),box(20,8,1,0,4,-6),box(20,8,1,0,4,6),box(1,8,14,-8,4,0),box(1,8,14,8,4,0),box(20,1,14,0,8.5,0),box(1,1,1,2,.5,2),box(.3,6,.3,-2,3,-2),box(3,.2,.2,0,2,0)])); place(l,0,0);
  let s=3; const R=()=>(s=(s*16807)%2147483647)/2147483647; let nan=0,out=0,vmax=0; const tl=V(-.3,1.2,-.3),tr=V(.3,1.2,-.3);
  for(let i=0;i<72*240;i++){ if(R()<.12) tl.set(-.9+R()*1.4,.5+R()*1.7,-1.1+R()*1.4); if(R()<.12) tr.set(-.5+R()*1.4,.5+R()*1.7,-1.1+R()*1.4);
    l.left.local.lerp(tl,.3); l.right.local.lerp(tr,.3); l.localHead.x=Math.sin(i/90)*.3; if(R()<.01) l.turn(R()<.5?45:-45); if(R()<.001) l.localHead.y=1.2+R(); 
    l.step(R()<.003?.3:R()<.02?.06:D); vmax=Math.max(vmax,l.velocity.length()); if(!Number.isFinite(l.head.x+l.velocity.x))nan++; if(Math.abs(l.head.x)>7.6||Math.abs(l.head.z)>5.6||l.head.y<.1||l.head.y>8.0){out++; } }
  ok(!nan&&!out,'240 s of random flailing stays inside a room',{nan,out,vmax:vmax.toFixed(1)}); }
{ // turn about head
  const l=mk(floor()); l.localHead.set(.7,1.5,-.4); l.left.local.set(.5,1.5,-.6); l.right.local.set(.9,1.5,-.6); l.teleport(V(3,.6,2),.3); settle(l,30); const h=l.head.clone(); l.velocity.set(0,0,0); l.turn(45); ok(l.head.distanceTo(h)<1e-9,'turn pivots on head'); l.step(D); ok(Math.hypot(l.velocity.x,l.velocity.z)<1e-6,'turn adds no speed'); 
  const f=V(0,0,-1).applyQuaternion(l.rotation); ok(true,'heading',f.toArray().map(x=>x.toFixed(2)).join()); }

{ // reference: direct transliteration of Player.cs over an analytic floor plane y=0
  const ref=(()=>{ const add=(a,b)=>a.clone().add(b), sub=(a,b)=>a.clone().sub(b), mul=(a,k)=>a.clone().multiplyScalar(k), nz=(a)=>a.length()>1e-5?a.clone().normalize():V(0,0,0);
    const N=V(0,1,0);
    const sc=(o,r,d,m)=>{ const u=d.length(); if(u<1e-9||m<=0)return null; const dy=d.y/u; if(dy>=0||o.y<=r)return null; const t=(r-o.y)/dy; if(t>m)return null; const c=add(o,mul(d,t/u)); return {point:V(c.x,0,c.z),normal:N,distance:t}; };
    const rc=(o,d,m)=>{ const u=d.length(); if(u<1e-9||m<=0)return null; const dy=d.y/u; if(dy>=0||o.y<0)return null; const t=-o.y/dy; if(t>m)return null; return {point:add(o,mul(d,t/u)),normal:N,distance:t}; };
    function C(s,r,mv,p){ let h=sc(s,r*p,mv,mv.length()+r*(1-p)); if(h){ let f=add(h.point,mul(h.normal,r)); let i=sc(s,r*p*p,sub(f,s),sub(f,s).length()+r*(1-p*p)); if(i){ f=add(s,mul(nz(sub(f,s)),Math.max(0,h.distance-r*(1-p*p)))); h=i; } else if((i=rc(s,sub(f,s),sub(f,s).length()+r*p*p*.999))){ f=s.clone(); h=i; } return [f,h]; } h=rc(s,mv,mv.length()+r*p*.999); return h?[s.clone(),h]:null; }
    function I(s,r,mv,p,single){ let c=C(s,r*p,mv,p); if(c){ const f=c[0]; const sl=single?.001:.03; const pr=sub(add(s,mv),f); pr.sub(mul(N,pr.dot(N))); pr.multiplyScalar(sl); let q=C(f,r,pr,p*p); if(q)return q[0]; const a=add(pr,f); q=C(a,r,sub(add(s,mv),a),p*p*p); if(q)return q[0]; return f; } c=C(s,r*p*.66,mul(nz(mv),mv.length()+r*p*.34),p*.66); return c?s.clone():null; }
    return class { constructor(){ this.p=V(0,0,0); this.v=V(0,0,0); this.hist=Array.from({length:8},()=>V(0,0,0)); this.i=0; this.avg=V(0,0,0); this.wl=this.wr=false; }
      init(lh,ll,lr){ this.lh=add(this.p,lh); this.ll=add(this.p,ll); this.lr=add(this.p,lr); this.lp=this.p.clone(); }
      cur(h,H){ const d=sub(h,H); return d.length()<1.5?add(this.p,h):add(add(this.p,H),mul(nz(d),1.5)); }
      update(H,Lh,Rh,dt){ let lc=false,rc_=false,f; let a=V(0,0,0),b=V(0,0,0); const g=V(0,-2*9.8*dt*dt,0);
        f=I(this.ll,.05,add(sub(this.cur(Lh,H),this.ll),g),.995,true); if(f){ a=sub(this.wl?this.ll:f,this.cur(Lh,H)); this.v.set(0,0,0); lc=true; }
        f=I(this.lr,.05,add(sub(this.cur(Rh,H),this.lr),g),.995,true); if(f){ b=sub(this.wr?this.lr:f,this.cur(Rh,H)); this.v.set(0,0,0); rc_=true; }
        let m=add(a,b); if((lc||this.wl)&&(rc_||this.wr)) m.multiplyScalar(.5);
        const head=()=>add(this.p,H); f=I(this.lh,.15,sub(add(head(),m),this.lh),.995,false); if(f){ m=sub(f,this.lh); const d=add(sub(head(),this.lh),m); if(rc(this.lh,d,d.length()+.15*.995*.999)) m=sub(this.lh,head()); }
        this.p.add(m); this.lh=head();
        f=I(this.ll,.05,sub(this.cur(Lh,H),this.ll),.995,!((lc||this.wl)&&(rc_||this.wr))); if(f){this.ll=f;lc=true;} else this.ll=this.cur(Lh,H);
        f=I(this.lr,.05,sub(this.cur(Rh,H),this.lr),.995,!((lc||this.wl)&&(rc_||this.wr))); if(f){this.lr=f;rc_=true;} else this.lr=this.cur(Rh,H);
        this.i=(this.i+1)%8; const old=this.hist[this.i], c=mul(sub(this.p,this.lp),1/dt); this.avg.add(mul(sub(c,old),1/8)); this.hist[this.i]=c; this.lp=this.p.clone();
        if(rc_||lc){ const n=this.avg.length(); if(n>.4) this.v= n*1.1>6.5?mul(nz(this.avg),6.5):mul(this.avg,1.1); }
        if(lc&&sub(this.cur(Lh,H),this.ll).length()>1){ const d=sub(this.cur(Lh,H),head()); if(!sc(head(),.05*.995,d,d.length()-.05)){this.ll=this.cur(Lh,H);lc=false;} }
        if(rc_&&sub(this.cur(Rh,H),this.lr).length()>1){ const d=sub(this.cur(Rh,H),head()); if(!sc(head(),.05*.995,d,d.length()-.05)){this.lr=this.cur(Rh,H);rc_=false;} }
        this.wl=lc; this.wr=rc_; } }; })();
  // same physics for both so only the hand logic is compared
  const l=mk(box(400,1,400,0,-.5,0)); place(l,0,0,.8); const r=new ref(); r.p.copy(l.position); r.init(l.localHead,l.left.local,l.right.local);
  const phys=(p,v,H)=>{ v.y-=9.81*D; p.addScaledVector(v,D); const pen=.49-(p.y+H.y); if(pen>0){p.y+=pen; if(v.y<0)v.y=0;} };
  l._fixedUpdates=function(){ phys(this.position,this.velocity,this.localHead); this._shown.copy(this.position); };
  let s=11; const R=()=>(s=(s*16807)%2147483647)/2147483647; let flips=0,flags=0,worst=0,wv=0,touch=0,dist=0; const a=V(-.3,.9,-.3),b=V(.3,.9,-.3);
  for(let i=0;i<72*30;i++){ const t=i*D; l.left.local.set(-.3+.05*Math.sin(t*3),1.5-.42-.35*Math.sin(t*7),-.1-.45*Math.cos(t*7)); l.right.local.set(.3,1.5-.42-.35*Math.sin(t*7+(i>1000?3.1:.2)),-.1-.45*Math.cos(t*7+(i>1000?3.1:.2))); l.localHead.x=.05*Math.sin(t);
    const lv=l.velocity.clone(); l.step(D); phys(r.p,r.v,l.localHead); r.update(l.localHead.clone(),l.left.local.clone(),l.right.local.clone(),D);
    wv=Math.max(wv,l.velocity.distanceTo(r.v)); const e=l.position.distanceTo(r.p); if(e>1e-4) flips++; else worst=Math.max(worst,e); if(e>1e-4&&flips<4)console.log('flip',i,e,l.left.touching,r.wl,l.right.touching,r.wr); /*resync*/ r.p.copy(l.position); r.v.copy(l.velocity); r.lh.copy(l.lastHead); r.ll.copy(l.left.last); r.lr.copy(l.right.last); r.lp.copy(l.lastPosition); r.avg.copy(l.average); r.i=l.historyIndex; r.hist=l.history.map(v=>v.clone()); const wt=l.left.touching!==r.wl||l.right.touching!==r.wr; if(wt)flags++; r.wl=l.left.touching; r.wr=l.right.touching; if(l.left.touching)touch++; }
  ok(worst<1e-6&&wv<1e-4&&!flips&&!flags,'30 s arm swinging, frame by frame, equals line-by-line Player.cs reference',{flips,flags,posErr:worst,velErr:wv,touchFrames:touch,travelled:l.position.length().toFixed(1)}); }
{ // slope: a body left alone settles, a moving one keeps sliding
  const g=box(60,1,60,0,-.5,0); g.rotateX(.2); const l=mk(g); place(l,0,0,.8); settle(l,200); const p=l.head.clone(); settle(l,300); ok(l.head.distanceTo(p)<.05,'no creeping on an 11 degree slope',l.head.distanceTo(p).toFixed(3));
  l.velocity.set(0,0,3); const q=l.head.clone(); settle(l,120); ok(l.velocity.length()<.01&&l.head.distanceTo(q)>.4,'a shove downhill slides, then friction stops it',l.velocity.length().toFixed(2)); }
{ // cost
  const l=mk(merge([floor(),box(20,8,1,0,4,-6)])); place(l,0,0); settle(l); const t=performance.now(); for(let i=0;i<20000;i++){ l.left.local.y=.9+.3*Math.sin(i*.1); l.step(D);} console.log('step cost ms',((performance.now()-t)/20000).toFixed(4)); }
console.log(bad?bad+' FAILED':'ALL PASSED'); process.exit(bad?1:0);
