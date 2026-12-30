// Same arm motion into (a) our port on triangle meshes and (b) refsim.mjs on analytic solids. node parity.mjs [--trace name]
import * as T from 'three'; import { load } from './load4.mjs'; import * as R from './refsim.mjs';
const { Locomotion, Collider } = await load('locomotion.js'); const V=(x,y,z)=>new T.Vector3(x,y,z), D=1/72; let bad=0;
const merge=(l)=>{const p=[],ix=[];for(const g of l){const o=p.length/3;p.push(...g.attributes.position.array);for(const i of g.index.array)ix.push(i+o);}const b=new T.BufferGeometry();b.setAttribute('position',new T.Float32BufferAttribute(p,3));b.setIndex(ix);return b;};
const boxG=(c,h)=>{const g=new T.BoxGeometry(h[0]*2,h[1]*2,h[2]*2,...h.map(x=>Math.max(1,Math.round(x*2/1.1))));g.translate(...c);return g;};
const B=(c,h)=>({g:boxG(c,h),f:R.box(c,h)}), floor=()=>B([0,-1,0],[60,1,60]);
const cyl=(a,ax,r,hl)=>{const n=96,g=new T.CylinderGeometry(r/Math.cos(Math.PI/n)**.5,r/Math.cos(Math.PI/n)**.5,hl*2,n,8);g.applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0,1,0),V(...ax)));g.translate(...a);return {g,f:R.tube(a,ax,r,hl)};};
const slope=(deg)=>{const a=deg*Math.PI/180,g=boxG([0,-1,0],[60,1,60]);g.rotateX(a);return {g,f:R.plane([0,Math.cos(a),Math.sin(a)],0)};};
const cyc=(t,T0,ph)=>((t/T0+ph)%1+1)%1, sm=x=>x*x*(3-2*x), S=[-1,1];
// a stroke: planted sweep from A to B during `duty`, then an arc back. Positions are relative to the head.
const stroke=(u,duty,A,Bb,lift)=>{const k=u<duty?u/duty:1-sm((u-duty)/(1-duty)),l=u<duty?0:Math.sin(Math.PI*(u-duty)/(1-duty));return A.map((a,i)=>a+(Bb[i]-a)*k+(lift[i]||0)*l);};
// each pattern: solids, start head, seconds, arms(t, headWorld, side)-> head-relative hand; headLocal(t) optional
const run=(T0,duty,fx,depth,lift)=>(t,H,s)=>stroke(cyc(t,T0,s>0?.5:0),duty,[.26*s,-depth,-fx],[.24*s,-depth-.02,fx*.9],[.05*s,lift,0]);
const P={
 'ordinary run':{solids:[floor()],start:[0,.62,20],secs:12,arms:run(.62,.42,.42,.56,.32),out:'z'},
 'fast run':{solids:[floor()],start:[0,.62,50],secs:12,arms:run(.4,.45,.55,.6,.34),out:'z'},
 'two-hand hops':{solids:[floor()],start:[0,.62,40],secs:12,arms:(t,H,s)=>stroke(cyc(t,.95,0),.26,[.28*s,-.38,-.42],[.26*s,-.72,.34],[.04*s,.1,0]),out:'z'},
 'head bob + yaw run':{solids:[floor()],start:[0,.62,20],secs:12,arms:run(.55,.42,.45,.57,.32),head:t=>({p:[.04*Math.sin(t*5.7),1.5+.05*Math.sin(t*11.4),0],e:[-.35+.2*Math.sin(t*2),.15*Math.sin(t*5.7),0]}),out:'z'},
 'pinch climb between walls':{rest:s=>[.3*s,.3,-.1],solids:[floor(),B([-1.05,20,0],[.5,20,2]),B([1.05,20,0],[.5,20,2])],start:[0,.62,0],secs:10,arms:(t,H,s)=>{const u=cyc(t,.7,.25);return u<.55?[s*.62,.42-1.0*(u/.55),-.12]:[s*(.62-.2*Math.sin(Math.PI*(u-.55)/.45)),-.58+1.0*sm((u-.55)/.45),-.12];},out:'y'},
 'flat wall climb, alternating':{raw:1,solids:[floor(),B([0,20,-1],[6,20,.5])],start:[0,.9,.1],vel:[0,2.5,-1.5],secs:2.2,arms:(t,H,s,v)=>{const u=cyc(t,.5,s>0?.5:0),z=-.4535-H[2]-v[2]*D;return u<.5?[.22*s,.45-2*u,Math.max(-1,z)]:[.22*s,-.55+(u-.5)*2,Math.max(-1,z+.0035+.25*Math.sin(Math.PI*(u-.5)*2))];},out:'top'},
 'wall climb off a corner':{raw:1,solids:[floor(),B([0,20,-1],[6,20,.5]),B([-1.3,20,0],[.5,20,3])],start:[-.2,.9,.05],vel:[-1.4,2.5,-1.2],secs:4,arms:(t,H,s,v)=>{const u=cyc(t,.5,s>0?.5:0),dn=u<.5,y=dn?.45-2*u:-.55+(u-.5)*2,o=dn?0:.0035+.25*Math.sin(Math.PI*(u-.5)*2);return s<0?[Math.max(-1,-.7535-H[0]-v[0]*D+o),y,-.1]:[.15,y,Math.max(-1,-.4535-H[2]-v[2]*D+o)];},out:'top'},
 'wall run':{raw:1,solids:[floor(),B([-1.2,20,0],[.5,20,60])],start:[-.3,1.6,40],vel:[-1.2,1,-5],secs:3.2,arms:(t,H,s)=>{if(s>0)return [.3,-.3,-.3];const u=cyc(t,.42,.6),gx=-.7-H[0];return u<.45?[Math.max(-1.1,gx-.03),.25-.55*(u/.45),-.35+.85*(u/.45)]:[Math.max(-1.1,gx-.03)+.05+.25*Math.sin(Math.PI*(u-.45)/.55),-.3+.55*sm((u-.45)/.55),.5-.85*sm((u-.45)/.55)];},out:'z'},
 'run up a 25 degree slope':{solids:[slope(25)],start:[0,.68,0],secs:8,arms:(t,H,s)=>{const q=run(.55,.45,.45,.55,.32)(t,H,s),k=Math.tan(25*Math.PI/180);return [q[0],q[1]-q[2]*k,q[2]];},out:'z'},
 'slide down a 25 degree slope':{solids:[slope(25)],start:[0,.75,0],vel:[0,0,4],secs:3,arms:(t,H,s)=>[.3*s,.1,-.2],out:'z'},
 'slide down a 40 degree slope':{solids:[slope(40)],start:[0,.9,0],vel:[0,0,1],secs:3,arms:(t,H,s)=>[.3*s,.3,-.2],out:'z'},
 'belly slide to a stop':{solids:[floor()],start:[0,.55,0],vel:[0,0,-5],secs:2.5,arms:(t,H,s)=>[.3*s,.1,-.2],out:'z'},
 'jump off a ledge, land, slide':{solids:[floor(),B([0,1,0],[2,1,2])],start:[0,2.6,-1],vel:[0,1,-4],secs:3,arms:(t,H,s)=>[.3*s,.2,-.2],out:'z'},
 'branch swing':{solids:[floor(),cyl([0,3,0],[1,0,0],.12,4)],start:[0,2.62,.42],secs:1.6,arms:(t,H,s)=>{const w=[.2*s,3.05,.10];/* hooks over the branch, then a hard pull down and past */const k=Math.min(1,t/.42);return t<.42?[.2*s,.52-.95*k*k,-.42+.62*k*k]:[.25*s,-.2,.1];},out:'z'},
 'trunk climb, round tree':{raw:1,solids:[floor(),cyl([0,15,-.62],[0,1,0],.4,15)],start:[0,.62,0],secs:10,arms:(t,H,s)=>{const u=cyc(t,.7,.78),cx=-H[0],cz=-.62-H[2],k=u<.55?0:Math.sin(Math.PI*(u-.55)/.45);const y=u<.55?.42-1.0*(u/.55):-.58+1.0*sm((u-.55)/.45);return [cx+s*(.38+.12*k),y,cz-.06];},out:'y'},
};
// every run starts from open hands and eases into the motion, so neither simulation begins inside a surface
const REST=s=>[.62*s,.2,-.05]; for(const p of Object.values(P)){if(p.raw)continue;const f=p.arms;p.arms=(t,H,s)=>{const w=sm(Math.min(1,t/.2)),a=f(t,H,s),b=(p.rest||REST)(s);return a.map((x,i)=>b[i]+(x-b[i])*w);};}
const only=process.argv[3]; let rows=[];
for(const [name,p] of Object.entries(P)){ if(only&&name!==only)continue;
  const l=new Locomotion(new Collider(merge(p.solids.map(s=>s.g)))), r=new R.Ref(p.solids.map(s=>s.f));
  const hd=(t)=>p.head?p.head(t):{p:[0,1.5,0],e:[0,0,0]}, q0=new T.Quaternion(), eu=new T.Euler(0,0,0,'YXZ');
  const pose=(t,H,v=[0,0,0])=>{const h=hd(t);eu.set(...h.e);q0.setFromEuler(eu);const L=R.add(h.p,p.arms(t,H,-1,v)),Rr=R.add(h.p,p.arms(t,H,1,v));return {h:h.p,q:q0.toArray(),L,R:Rr};};
  const a=pose(0,p.start); l.localHead.set(...a.h);l.localHeadRotation.set(...a.q);l.left.local.set(...a.L);l.right.local.set(...a.R);l.teleport(V(...p.start));l.resetHistories();l._world(l.left.local,l.left.last);l._world(l.right.local,l.right.last);
  r.P=R.sub(p.start,a.h);r.init(a.h,a.q,a.L,a.R);if(p.vel){l.velocity.set(...p.vel);r.v=[...p.vel];}
  const ax=p.out==='top'?1:'xyz'.indexOf(p.out),N=Math.round(p.secs/D),tr=[];let maxE=0,pathL=0,pathR=0,pl=l.head.toArray(),pr=[...p.start],topL=-9,topR=-9,vL=0,vR=0;
  for(let i=1;i<=N;i++){const t=i*D;const hl=l.head.toArray(),hr=R.add(r.P,r.H);
    const A=pose(t,hl,l.velocity.toArray());l.localHead.set(...A.h);l.localHeadRotation.set(...A.q);l.left.local.set(...A.L);l.right.local.set(...A.R);l.step(D);
    const C=pose(t,hr,r.v);r.frame(D,C.h,C.q,C.L,C.R);
    const x=l.head.toArray(),y=R.add(r.P,r.H);maxE=Math.max(maxE,R.len(R.sub(x,y)));pathL+=R.len(R.sub(x,pl));pathR+=R.len(R.sub(y,pr));pl=x;pr=y;topL=Math.max(topL,x[1]);topR=Math.max(topR,y[1]);
    if(i%36===0)tr.push([t.toFixed(1),x[ax].toFixed(3),y[ax].toFixed(3)]);
    if(process.argv[2]==='--trace'&&i<+(process.argv[4]||90))console.log(i,x.map(v=>v.toFixed(4)).join(' '),'|',y.map(v=>v.toFixed(4)).join(' '),'|',l.velocity.toArray().map(v=>v.toFixed(2)).join(' '),'|',r.v.map(v=>v.toFixed(2)).join(' '),+l.left.touching,+l.right.touching,+r.wl,+r.wr); }
  const tp=p.out==='top',dl=tp?topL-p.start[1]:l.head.getComponent(ax)-p.start[ax],dr=tp?topR-p.start[1]:r.P[ax]+r.H[ax]-p.start[ax],pc=Math.abs(dl-dr)/Math.max(.2,Math.abs(dr))*100,ps=Math.abs(pathL-pathR)/pathR*100;
  const good=pc<1&&ps<1;if(!good)bad++;
  console.log((good?'PASS ':'FAIL ')+name.padEnd(32),`${p.out}: ours ${dl.toFixed(3)} ref ${dr.toFixed(3)} (${pc.toFixed(2)}%)  avg speed ${(pathL/p.secs).toFixed(3)} / ${(pathR/p.secs).toFixed(3)} m/s (${ps.toFixed(2)}%)  top ${topL.toFixed(2)}/${topR.toFixed(2)}  max gap ${maxE.toFixed(3)} m`);
  if(process.argv.includes('--curves'))console.log('   '+tr.map(q=>q.join('/')).join('  ')); }
console.log(bad?bad+' outside 1%':'all within 1%');
