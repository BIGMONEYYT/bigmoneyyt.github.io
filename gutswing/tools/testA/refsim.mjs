// Independent reference: Player.cs line by line + a small PhysX stand-in, on analytic convex solids (exact distances).
// Shares no code with js/locomotion.js. Vectors are plain arrays.
export const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]], sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]], mul=(a,k)=>[a[0]*k,a[1]*k,a[2]*k], dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], len=a=>Math.hypot(...a);
const Z=[0,0,0], nz=a=>{const l=len(a);return l>1e-5?mul(a,1/l):Z;};
const qrot=(q,v)=>{const [x,y,z,w]=q,t=[2*(y*v[2]-z*v[1]),2*(z*v[0]-x*v[2]),2*(x*v[1]-y*v[0])];return [v[0]+w*t[0]+y*t[2]-z*t[1],v[1]+w*t[1]+z*t[0]-x*t[2],v[2]+w*t[2]+x*t[1]-y*t[0]];};
// solids: f(p) -> signed distance, exact outside
export const plane=(n,d)=>p=>dot(n,p)-d;
export const box=(c,h)=>p=>{const q=[0,1,2].map(i=>Math.abs(p[i]-c[i])-h[i]);return len(q.map(x=>Math.max(x,0)))+Math.min(0,Math.max(...q));};
export const tube=(a,axis,r,hl)=>p=>{const d=sub(p,a),t=dot(d,axis),e=len(sub(d,mul(axis,t)))-r,c=Math.abs(t)-hl;return Math.hypot(Math.max(e,0),Math.max(c,0))+Math.min(0,Math.max(e,c));};
const grad=(f,p)=>{const e=1e-6;return nz([0,1,2].map(i=>{const a=[...p],b=[...p];a[i]+=e;b[i]-=e;return (f(a)-f(b))/(2*e)}));};
export class Ref{
  constructor(solids,o={}){this.S=solids;this.h=o.h??0.02;this.mu=o.mu??0.6;this.P=[0,0,0];this.v=[0,0,0];this.hist=Array.from({length:8},()=>Z);this.hi=0;this.avg=Z;this.wl=this.wr=false;this.time=0;this.fixedTime=0;}
  init(H,Hq,L,R){this.H=H;this.Hq=Hq;this.simH=H;this.simHq=Hq;this.L=L;this.R=R;this.ll=add(this.P,L);this.lr=add(this.P,R);this.lh=add(this.P,H);this.lp=this.P;this.body=this.P;this.interp=null;}
  // --- casts: one answer per solid, solids overlapped at the start are skipped
  cast(o,r,d,max){const l=len(d);if(l<1e-9||max<=0)return null;const u=mul(d,1/l);let best=null;
    for(const f of this.S){if(f(o)<=r)continue;let t=0,hit=false;for(let i=0;i<4000;i++){const s=f(add(o,mul(u,t)))-r;if(s<1e-8){hit=true;break;}t+=s;if(t>max)break;}
      if(hit&&t<=max&&(!best||t<best.distance)){const c=add(o,mul(u,t)),n=grad(f,c);if(dot(n,u)>=0)continue;best={distance:t,normal:n,point:sub(c,mul(n,r))};}}return best;}
  SphereCast(o,r,d,m){return this.cast(o,r,d,m);} Raycast(o,d,m){return this.cast(o,0,d,m);}
  // --- FixedUpdate: PhysX style. Solve velocities at contacts (speculative margin), then integrate, then unbury.
  shapes(P){const H=add(P,this.simH),c=add(H,qrot(this.simHq,[0,-.24,.06]));return [[H,H],[sub(c,[0,.1,0]),add(c,[0,.1,0])]];}
  near(f,[a,b]){if(a===b)return [f(a),a];let lo=0,hi=1;for(let i=0;i<60;i++){const x=lo+(hi-lo)/3,y=hi-(hi-lo)/3;if(f(add(a,mul(sub(b,a),x)))<=f(add(a,mul(sub(b,a),y))))hi=y;else lo=x;}const p=add(a,mul(sub(b,a),(lo+hi)/2));return [f(p),p];}
  fixed(){const h=this.h;this.v=add(this.v,[0,-9.81*h,0]);const C=[];const reach=.02+len(this.v)*h;
    for(const s of this.shapes(this.body))for(const f of this.S){const [d,p]=this.near(f,s),sep=d-.15;if(sep<reach)C.push({n:grad(f,p),sep:Math.max(0,sep),jn:0,jt:Z});}
    for(let it=0;it<30;it++)for(const c of C){const vn=dot(this.v,c.n),was=c.jn;c.jn=Math.max(0,was-(vn+c.sep/h));this.v=add(this.v,mul(c.n,c.jn-was));
      const vt=sub(this.v,mul(c.n,dot(this.v,c.n))),old=c.jt;let j=sub(old,vt);const l=len(j),m=this.mu*c.jn;if(l>m)j=mul(j,m/l);c.jt=j;this.v=add(this.v,sub(j,old));}
    this.body=add(this.body,mul(this.v,h));
    for(let i=0;i<8;i++){let w=0,wn=null;for(const s of this.shapes(this.body))for(const f of this.S){const [d,p]=this.near(f,s);if(.15-d>w){w=.15-d;wn=grad(f,p);}}if(w<1e-9)break;this.body=add(this.body,mul(wn,w));}}
  frame(dt,H,Hq,L,R){ // physics steps due, interpolation, then Update()
    if(this.moved){this.body=this.P;this.interp=null;this.moved=false;}
    this.time+=dt;while(this.fixedTime+this.h<=this.time+1e-9){this.fixedTime+=this.h;this.interp=this.body;this.fixed();}
    if(this.interp){const a=(this.time-this.fixedTime)/this.h;this.P=add(this.interp,mul(sub(this.body,this.interp),a));}
    this.H=H;this.Hq=Hq;this.L=L;this.R=R;this.simH=H;this.simHq=Hq;this.Update(dt);}
  hand(w){const H=add(this.P,this.H),d=sub(add(this.P,w),H);return len(d)<1.5?add(this.P,w):add(H,mul(nz(d),1.5));}
  Update(dt){let lc=false,rc=false,m,f,a=Z,b=Z;const head=()=>add(this.P,this.H),g=[0,-2*9.8*dt*dt,0],curL=()=>this.hand(this.L),curR=()=>this.hand(this.R);
    f=this.Iter(this.ll,.05,add(sub(curL(),this.ll),g),.995,true);if(f){a=sub(this.wl?this.ll:f,curL());this.v=Z;lc=true;}
    f=this.Iter(this.lr,.05,add(sub(curR(),this.lr),g),.995,true);if(f){b=sub(this.wr?this.lr:f,curR());this.v=Z;rc=true;}
    m=(lc||this.wl)&&(rc||this.wr)?mul(add(a,b),.5):add(a,b);
    f=this.Iter(this.lh,.15,sub(add(head(),m),this.lh),.995,false);
    if(f){m=sub(f,this.lh);const d=add(sub(head(),this.lh),m);if(this.Raycast(this.lh,d,len(d)+.15*.995*.999))m=sub(this.lh,head());}
    if(dot(m,m)>=9.99999944e-11){this.P=add(this.P,m);this.moved=true;}
    this.lh=head();
    f=this.Iter(this.ll,.05,sub(curL(),this.ll),.995,!((lc||this.wl)&&(rc||this.wr)));if(f){this.ll=f;lc=true;}else this.ll=curL();
    f=this.Iter(this.lr,.05,sub(curR(),this.lr),.995,!((lc||this.wl)&&(rc||this.wr)));if(f){this.lr=f;rc=true;}else this.lr=curR();
    this.hi=(this.hi+1)%8;const old=this.hist[this.hi],cv=mul(sub(this.P,this.lp),1/dt);this.avg=add(this.avg,mul(sub(cv,old),1/8));this.hist[this.hi]=cv;this.lp=this.P;
    if(rc||lc){const n=len(this.avg);if(n>.4)this.v=n*1.1>6.5?mul(nz(this.avg),6.5):mul(this.avg,1.1);}
    const stuck=(cur,last)=>{if(len(sub(cur,last))<=1)return false;const d=sub(cur,head());return !this.SphereCast(head(),.05*.995,d,len(d)-.05);};
    if(lc&&stuck(curL(),this.ll)){this.ll=curL();lc=false;} if(rc&&stuck(curR(),this.lr)){this.lr=curR();rc=false;}
    this.wl=lc;this.wr=rc;}
  Iter(s,r,mv,p,single){let c=this.Coll(s,r*p,mv,p);
    if(c){const [first,hit]=c;let pr=sub(add(s,mv),first);pr=mul(sub(pr,mul(hit.normal,dot(pr,hit.normal))),single?.001:.03);
      let q=this.Coll(first,r,pr,p*p);if(q)return q[0];const from=add(pr,first);q=this.Coll(from,r,sub(add(s,mv),from),p*p*p);return q?q[0]:first;}
    c=this.Coll(s,r*p*.66,mul(nz(mv),len(mv)+r*p*.34),p*.66);return c?s:null;}
  Coll(s,r,mv,p){let h=this.SphereCast(s,r*p,mv,len(mv)+r*(1-p));
    if(h){let f=add(h.point,mul(h.normal,r));const d=sub(f,s);let i=this.SphereCast(s,r*p*p,d,len(d)+r*(1-p*p));
      if(i)return [add(s,mul(nz(d),Math.max(0,h.distance-r*(1-p*p)))),i];
      i=this.Raycast(s,d,len(d)+r*p*p*.999);if(i)return [s,i];return [f,h];}
    h=this.Raycast(s,mv,len(mv)+r*p*.999);return h?[s,h]:null;}
}
