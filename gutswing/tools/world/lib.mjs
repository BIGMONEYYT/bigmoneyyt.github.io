// Geometry toolkit: noise, sparse SDF -> surface nets, sculpted hard-surface primitives.
export const clamp=(x,a,b)=>x<a?a:x>b?b:x, mix=(a,b,t)=>a+(b-a)*t, ss=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x)};
export const smin=(a,b,k)=>{const h=k-Math.abs(a-b);return (a<b?a:b)-(h>0?h*h/(4*k):0)}, smax=(a,b,k)=>-smin(-a,-b,k);
export function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const P=new Uint8Array(1024);{const r=rng(1234),a=[...Array(256).keys()];for(let i=255;i>0;i--){const j=r()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}for(let i=0;i<1024;i++)P[i]=a[i&255]}
const G=new Float32Array(256*3);{const r=rng(99);for(let i=0;i<256;i++){const z=r()*2-1,t=r()*6.2832,s=Math.sqrt(1-z*z);G[i*3]=s*Math.cos(t);G[i*3+1]=s*Math.sin(t);G[i*3+2]=z}}
export function noise(x,y,z){const X=Math.floor(x),Y=Math.floor(y),Z=Math.floor(z);x-=X;y-=Y;z-=Z;const xi=X&255,yi=Y&255,zi=Z&255;
 const u=x*x*x*(x*(x*6-15)+10),v=y*y*y*(y*(y*6-15)+10),w=z*z*z*(z*(z*6-15)+10);
 const X1=xi+1&255,x1=x-1,y1=y-1,z1=z-1;const A=P[xi]+yi,B=P[X1]+yi;let h;
 const A0=P[A]+zi,A1=P[A+1]+zi,B0=P[B]+zi,B1=P[B+1]+zi;
 h=P[A0]*3;const a0=G[h]*x+G[h+1]*y+G[h+2]*z;h=P[B0]*3;const a1=G[h]*x1+G[h+1]*y+G[h+2]*z;h=P[A1]*3;const b0=G[h]*x+G[h+1]*y1+G[h+2]*z;h=P[B1]*3;const b1=G[h]*x1+G[h+1]*y1+G[h+2]*z;
 h=P[A0+1]*3;const c0=G[h]*x+G[h+1]*y+G[h+2]*z1;h=P[B0+1]*3;const c1=G[h]*x1+G[h+1]*y+G[h+2]*z1;h=P[A1+1]*3;const d0=G[h]*x+G[h+1]*y1+G[h+2]*z1;h=P[B1+1]*3;const d1=G[h]*x1+G[h+1]*y1+G[h+2]*z1;
 const p=a0+(a1-a0)*u,q=b0+(b1-b0)*u,r=c0+(c1-c0)*u,s=d0+(d1-d0)*u;const m=p+(q-p)*v,n=r+(s-r)*v;return (m+(n-m)*w)*1.6}
export const fbm=(x,y,z,o=4,g=.5)=>{let s=0,a=1;for(let i=0;i<o;i++){s+=a*noise(x,y,z);x=x*2.03+17.1;y=y*2.03+9.2;z=z*2.03+3.7;a*=g}return s};
export const V={add:(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],sub:(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],mul:(a,s)=>[a[0]*s,a[1]*s,a[2]*s],dot:(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],cross:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len:a=>Math.hypot(a[0],a[1],a[2]),norm:a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return[a[0]/l,a[1]/l,a[2]/l]},mix:(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)]};
export function catmull(pts,n){const o=[];const g=i=>pts[clamp(i,0,pts.length-1)];for(let i=0;i<pts.length-1;i++)for(let k=0;k<n;k++){const t=k/n,a=g(i-1),b=g(i),c=g(i+1),d=g(i+2);o.push(b.map((_,j)=>.5*(2*b[j]+(c[j]-a[j])*t+(2*a[j]-5*b[j]+4*c[j]-d[j])*t*t+(3*b[j]-a[j]-3*c[j]+d[j])*t*t*t)))}o.push([...pts[pts.length-1]]);return o}

// ---- sparse surface nets. f(x,y,z,ctx) solid<0. prep(cx,cy,cz,rad)->ctx  (primitive culling)
export function surfaceNets(f,min,max,h,prep){
 const B=16,dim=[0,1,2].map(i=>Math.ceil((max[i]-min[i])/h)),NX=dim[0]+3,NY=dim[1]+3;const pos=[],nor=[],idx=[];const vmap=new Map();const n1=B+1;const val=new Float32Array(n1*n1*n1);
 const key=(i,j,k)=>(k*NY+j)*NX+i;const rad=B*h*.5*Math.sqrt(3);let blocks=0;const quads=[];
 for(let bz=0;bz<dim[2];bz+=B)for(let by=0;by<dim[1];by+=B)for(let bx=0;bx<dim[0];bx+=B){
  const ox=min[0]+bx*h,oy=min[1]+by*h,oz=min[2]+bz*h,c=B*h*.5;const ctx=prep?prep(ox+c,oy+c,oz+c,rad):null;
  if(Math.abs(f(ox+c,oy+c,oz+c,ctx))>rad*1.7+.25)continue;blocks++;let neg=0;
  for(let k=0,q=0;k<n1;k++)for(let j=0;j<n1;j++)for(let i=0;i<n1;i++,q++){const v=f(ox+i*h,oy+j*h,oz+k*h,ctx);val[q]=v;if(v<0)neg++}
  if(!neg||neg===val.length)continue;
  const at=(i,j,k)=>val[(k*n1+j)*n1+i];
  for(let k=0;k<B;k++)for(let j=0;j<B;j++)for(let i=0;i<B;i++){
   let m=0;for(let t=0;t<8;t++)if(at(i+(t&1),j+(t>>1&1),k+(t>>2&1))<0)m|=1<<t;if(m===0||m===255)continue;
   let sx=0,sy=0,sz=0,ct=0;
   for(let a=0;a<8;a++)for(let ax=0;ax<3;ax++){const b=a|1<<ax;if(b===a)continue;if((m>>a&1)===(m>>b&1))continue;const va=at(i+(a&1),j+(a>>1&1),k+(a>>2&1)),vb=at(i+(b&1),j+(b>>1&1),k+(b>>2&1)),t=va/(va-vb);sx+=(a&1)+(ax===0?t:0);sy+=(a>>1&1)+(ax===1?t:0);sz+=(a>>2&1)+(ax===2?t:0);ct++}
   let x=ox+(i+sx/ct)*h,y=oy+(j+sy/ct)*h,z=oz+(k+sz/ct)*h;
   const fx=sx/ct,fy=sy/ct,fz=sz/ct;const c0=at(i,j,k),c1=at(i+1,j,k),c2=at(i,j+1,k),c3=at(i+1,j+1,k),c4=at(i,j,k+1),c5=at(i+1,j,k+1),c6=at(i,j+1,k+1),c7=at(i+1,j+1,k+1);
   let g=[((c1-c0)*(1-fy)+(c3-c2)*fy)*(1-fz)+((c5-c4)*(1-fy)+(c7-c6)*fy)*fz,((c2-c0)*(1-fx)+(c3-c1)*fx)*(1-fz)+((c6-c4)*(1-fx)+(c7-c5)*fx)*fz,((c4-c0)*(1-fx)+(c5-c1)*fx)*(1-fy)+((c6-c2)*(1-fx)+(c7-c3)*fx)*fy];
   {const l2=(g[0]*g[0]+g[1]*g[1]+g[2]*g[2])/(h*h)||1,s=clamp(f(x,y,z,ctx)/l2,-h*.35,h*.35)/h;x-=g[0]*s;y-=g[1]*s;z-=g[2]*s}
   g=V.norm(g);const id=pos.length/3;pos.push(x,y,z);nor.push(g[0],g[1],g[2]);vmap.set(key(bx+i+1,by+j+1,bz+k+1),id);
   // edges at the cell's min corner
   const gi=bx+i+1,gj=by+j+1,gk=bz+k+1,s0=m&1;
   if(s0!==(m>>1&1))quads.push(gi,gj,gk,0,s0);if(s0!==(m>>2&1))quads.push(gi,gj,gk,1,s0);if(s0!==(m>>4&1))quads.push(gi,gj,gk,2,s0)}
 }
 let miss=0;for(let q=0;q<quads.length;q+=5){const i=quads[q],j=quads[q+1],k=quads[q+2],a=quads[q+3],s=quads[q+4];let v;
  if(a===0)v=[key(i,j-1,k-1),key(i,j,k-1),key(i,j,k),key(i,j-1,k)];else if(a===1)v=[key(i-1,j,k-1),key(i-1,j,k),key(i,j,k),key(i,j,k-1)];else v=[key(i-1,j-1,k),key(i,j-1,k),key(i,j,k),key(i-1,j,k)];
  const r=v.map(t=>vmap.get(t));if(r.some(t=>t===undefined)){miss++;continue}if(!s)r.reverse();
  const D=(a,b)=>(pos[a*3]-pos[b*3])**2+(pos[a*3+1]-pos[b*3+1])**2+(pos[a*3+2]-pos[b*3+2])**2;
  if(D(r[0],r[2])<D(r[1],r[3]))idx.push(r[0],r[1],r[2],r[0],r[2],r[3]);else idx.push(r[0],r[1],r[3],r[1],r[2],r[3])}
 console.log('  nets blocks',blocks,'verts',pos.length/3,'tris',idx.length/3,'borderMiss',miss);return{pos,nor,idx}}

// spine with as few straight pieces as a tolerance allows; drawn limb and collider tube share it exactly
export function reduceSpine(C,tol){const keep=new Set([0,C.length-1]);const go=(a,b)=>{let m=0,mi=0;for(let i=a+1;i<b;i++){const A=C[a],D=V.sub(C[b],A),L=V.dot(D,D)||1e-9,t=clamp(V.dot(V.sub(C[i],A),D)/L,0,1);const e=Math.hypot(C[i][0]-A[0]-D[0]*t,C[i][1]-A[1]-D[1]*t,C[i][2]-A[2]-D[2]*t)+Math.abs(C[i][3]-mix(A[3],C[b][3],t))*.8;if(e>m){m=e;mi=i}}if(m>tol){keep.add(mi);go(a,mi);go(mi,b)}};go(0,C.length-1);return C.filter((_,i)=>keep.has(i))}
// ---- mesh soup. layer weights w[4], tint rgb, gloss, emi (emissive multiplier), col (collide 0/1/2=collider only)
export class Soup{constructor(){this.pos=[];this.nor=[];this.w=[];this.tint=[];this.gloss=[];this.emi=[];this.ax=[];this.idx=[];this.tset=[];this.tcol=[];this.m=null;this.colMesh=[];this.colBox=[]}
 // ---- collider side: boxes and tubes are recorded as clean primitives, never as their dressed-up visual mesh
 ctype(M){const m=(M.w||[1,0,0,0]),k=m.indexOf(Math.max(...m)),set=M.set??2;return set===1?[1,1,1,3][k]:set===0||set===3?[0,7,1,2][k]:[6,3,1,4][k]}
 cmesh(pos,idx,ty,o={}){const P=[];for(let i=0;i<pos.length;i+=3)P.push(...this.tp([pos[i],pos[i+1],pos[i+2]]));this.colMesh.push({pos:P,idx:[...idx],ty,...o})}
 cbox(w,h,d,r,ty,oy=0){const H=[w/2,h/2,d/2],c=r>.085?r*.5:0;const inv=[[0,0,0],[1,0,0],[0,1,0],[0,0,1]].map(p=>this.tp([p[0],p[1]+oy,p[2]]));
  const pos=[],idx=[],q=(a,b,c2,e)=>{const n=pos.length/3;for(const p of[a,b,c2,e])if(p)pos.push(p[0],p[1]+oy,p[2]);idx.push(n,n+1,n+2);if(e)idx.push(n,n+2,n+3)};
  for(let ax=0;ax<3;ax++)for(const s of[-1,1]){const u=(ax+1)%3,v=(ax+2)%3,A=H[u]-c,B=H[v]-c;const P=(a,b)=>{const p=[0,0,0];p[ax]=s*H[ax];p[u]=a;p[v]=b;return p};const f=[P(-A,-B),P(A,-B),P(A,B),P(-A,B)];if(s<0)f.reverse();q(...f)}
  if(c){for(let ax=0;ax<3;ax++){const u=(ax+1)%3,v=(ax+2)%3,L=H[ax]-c;for(const su of[-1,1])for(const sv of[-1,1]){const P=(a,k)=>{const p=[0,0,0];p[ax]=a;p[u]=su*(H[u]-(k?c:0));p[v]=sv*(H[v]-(k?0:c));return p};const f=[P(-L,0),P(L,0),P(L,1),P(-L,1)];if(su*sv<0)f.reverse();const n=V.cross(V.sub(f[1],f[0]),V.sub(f[2],f[0]));const o=[0,0,0];o[u]=su;o[v]=sv;if(V.dot(n,o)<0)f.reverse();q(...f)}}
   for(const x of[-1,1])for(const y of[-1,1])for(const z of[-1,1]){const f=[[x*H[0],y*(H[1]-c),z*(H[2]-c)],[x*(H[0]-c),y*H[1],z*(H[2]-c)],[x*(H[0]-c),y*(H[1]-c),z*H[2]]];const n=V.cross(V.sub(f[1],f[0]),V.sub(f[2],f[0]));if(V.dot(n,[x,y,z])<0)f.reverse();q(...f)}}
  this.cmesh(pos,idx,ty,{box:{o:inv[0],x:V.sub(inv[1],inv[0]),y:V.sub(inv[2],inv[0]),z:V.sub(inv[3],inv[0]),H}})}
 at(o={}){const s=o.s??1,[x,y,z]=o.p||[0,0,0],yaw=o.yaw||0,pitch=o.pitch||0,roll=o.roll||0;const cy=Math.cos(yaw),sy=Math.sin(yaw),cx=Math.cos(pitch),sx=Math.sin(pitch),cz=Math.cos(roll),sz=Math.sin(roll);
  // R = Ry*Rx*Rz
  const R=[cy*cz+sy*sx*sz,-cy*sz+sy*sx*cz,sy*cx,cx*sz,cx*cz,-sx,-sy*cz+cy*sx*sz,sy*sz+cy*sx*cz,cy*cx];const parent=this.m;const S=Object.create(this);S.m={R,s,t:[x,y,z],parent};return S}
 tp(p){let m=this.m,q=p;while(m){const R=m.R,a=q[0]*m.s,b=q[1]*m.s,c=q[2]*m.s;q=[R[0]*a+R[1]*b+R[2]*c+m.t[0],R[3]*a+R[4]*b+R[5]*c+m.t[1],R[6]*a+R[7]*b+R[8]*c+m.t[2]];m=m.parent}return q}
 tn(n){let m=this.m,q=n;while(m){const R=m.R,[a,b,c]=q;q=[R[0]*a+R[1]*b+R[2]*c,R[3]*a+R[4]*b+R[5]*c,R[6]*a+R[7]*b+R[8]*c];m=m.parent}return q}
 v(p,n,M){const q=this.tp(p),k=this.tn(n);this.pos.push(...q);this.nor.push(...k);const a=M.f?{...M,...M.f(q,k)}:M;this.w.push(...(a.w||[1,0,0,0]));this.tint.push(...(a.t||[1,1,1]));this.gloss.push(a.g??.15);this.emi.push(a.e||0);this.ax.push(a.ax||0);return this.pos.length/3-1}
 tri(a,b,c,M){this.idx.push(a,b,c);this.tset.push(M.set??2);this.tcol.push(M.c??1)}
 raw(pos,nor,idx,M,flip){if((M.c??1)>0&&(M.c??1)<3){const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];for(let i=0;i<pos.length;i++){mn[i%3]=Math.min(mn[i%3],pos[i]);mx[i%3]=Math.max(mx[i%3],pos[i])}const sz=Math.max(mx[0]-mn[0],mx[1]-mn[1],mx[2]-mn[2])*(this.m?this.m.s:1);if(sz<.34){if(M.c===2)return;return this.raw(pos,nor,idx,{...M,c:0},flip)}const I=[];for(let i=0;i<idx.length;i+=3)flip?I.push(idx[i],idx[i+2],idx[i+1]):I.push(idx[i],idx[i+1],idx[i+2]);this.cmesh(pos,I,this.ctype(M.f?{...M,...M.f([pos[0],pos[1],pos[2]],[nor[0],nor[1],nor[2]])}:M),{soft:M.soft??.014});if(M.c===2)return;M={...M,c:0}}const o=[];for(let i=0;i<pos.length;i+=3)o.push(this.v([pos[i],pos[i+1],pos[i+2]],[nor[i],nor[i+1],nor[i+2]],M));for(let i=0;i<idx.length;i+=3)flip?this.tri(o[idx[i]],o[idx[i+2]],o[idx[i+1]],M):this.tri(o[idx[i]],o[idx[i+1]],o[idx[i+2]],M)}
 grid(fn,nu,nv,M,o={}){ // fn(u,v)->p ; smooth normals (area weighted); wrapU
  const P=[];for(let j=0;j<=nv;j++)for(let i=0;i<=nu;i++)P.push(fn(i/nu,j/nv));const W=nu+1,N=P.map(()=>[0,0,0]);const I=[];
  for(let j=0;j<nv;j++)for(let i=0;i<nu;i++){const a=j*W+i,b=a+1,c=a+W,d=c+1;const T=(x,y,z)=>{const n=V.cross(V.sub(P[y],P[x]),V.sub(P[z],P[x]));if(V.len(n)<1e-10)return;for(const q of[x,y,z])N[q]=V.add(N[q],n);I.push(x,y,z)};T(a,b,d);T(a,d,c)}
  if(o.wrap)for(let j=0;j<=nv;j++){const a=j*W,b=a+nu,n=V.add(N[a],N[b]);N[a]=N[b]=n}
  if(o.pole)for(const j of[0,nv]){let n=[0,0,0];for(let i=0;i<=nu;i++)n=V.add(n,N[j*W+i]);for(let i=0;i<=nu;i++)N[j*W+i]=n}
  const pos=P.flat(),nor=N.map(V.norm).flat();this.raw(pos,nor,I,M,false);if(o.two)this.raw(pos,nor.map(x=>-x),I,{...M,c:0},true)}
 tube(pts,rad,sides,M,o={}){if((M.c??1)===1&&(Array.isArray(rad)?Math.max(...rad):rad)<.029)M={...M,c:0};const cc=M.c??1;const n=o.sub||1;let C=n>1?catmull(pts.map((p,i)=>[...p,Array.isArray(rad)?rad[i]:rad]),n):pts.map((p,i)=>[...p,Array.isArray(rad)?rad[i]:rad]);
  // hemispherical-ish caps
  if(!o.open){const e=(a,b)=>{const d=V.norm(V.sub(a,b)),r=a[3];return[[...V.add(a,V.mul(d,r*.35)),r*.72],[...V.add(a,V.mul(d,r*.5)),.0001]]};const s=e(C[0],C[1]),t=e(C[C.length-1],C[C.length-2]);C=[s[1],s[0],...C,...t]}
  if(cc===1||cc===2){const mr=Math.max(...C.map(c=>c[3]));const N=mr<.036?4:mr<.075?6:mr<.13?8:mr<.2?10:14;const K=reduceSpine(C,.028);const F=1/Math.sqrt(Math.sin(Math.PI/N)/(Math.PI/N));const TT=K.map((_,i)=>V.norm(V.sub(K[Math.min(i+1,K.length-1)],K[Math.max(i-1,0)])));let q=V.norm(V.cross(TT[0],Math.abs(TT[0][1])<.9?[0,1,0]:[1,0,0]));const pos=[],idx=[];K.forEach((c,j)=>{q=V.norm(V.sub(q,V.mul(TT[j],V.dot(q,TT[j]))));const w=V.cross(TT[j],q);for(let i=0;i<N;i++){const a=i/N*Math.PI*2,x=Math.cos(a)*c[3]*F*(o.sx||1),y=Math.sin(a)*c[3]*F*(o.sy||1);pos.push(...V.add(c,V.add(V.mul(q,x),V.mul(w,y))))}if(j)for(let i=0;i<N;i++){const a=(j-1)*N+i,b=(j-1)*N+(i+1)%N,d=a+N,e=b+N;idx.push(a,b,e,a,e,d)}});this.cmesh(pos,idx,this.ctype(M),{tube:1});if(cc===2)return;M={...M,c:0}}
  const T=C.map((_,i)=>V.norm(V.sub(C[Math.min(i+1,C.length-1)],C[Math.max(i-1,0)])));let u=V.norm(V.cross(T[0],Math.abs(T[0][1])<.9?[0,1,0]:[1,0,0]));const U=T.map(t=>{u=V.norm(V.sub(u,V.mul(t,V.dot(u,t))));return u});
  this.grid((a,b)=>{const j=Math.round(b*(C.length-1)),t=a*Math.PI*2,c=C[j],x=U[j],y=V.cross(T[j],x);let r=c[3];if(o.shape)r*=o.shape(a,b);return V.add(c,V.add(V.mul(x,Math.cos(t)*r*(o.sx||1)),V.mul(y,Math.sin(t)*r*(o.sy||1))))},sides,C.length-1,M,{wrap:true,pole:!o.open})}
 lathe(prof,sides,M,o={}){this.grid((a,b)=>{const i=Math.round(b*(prof.length-1)),t=-a*Math.PI*2*(o.arc||1);return[Math.cos(t)*prof[i][0],prof[i][1],Math.sin(t)*prof[i][0]]},sides,prof.length-1,M,{wrap:!o.arc})}
 rbox(w,h,d,r,M,o={}){ // rounded box centred on origin (o.base => sits on y=0)
  const H=[w/2,h/2,d/2];r=Math.min(r,H[0]*.98,H[1]*.98,H[2]*.98);const bs=o.bs||2,ms=o.seg||9,oy=o.base?H[1]:0;{const cc=M.c??1;if(cc===1||cc===2){this.cbox(w,h,d,r,this.ctype(M.f?{...M,...M.f([0,0,0],[0,1,0])}:M),oy);if(cc===2)return;M={...M,c:0}}}
  const line=q=>{const a=[],I=H[q]-r;for(let i=0;i<bs;i++)a.push(-I-r*(1-i/bs));const n=Math.max(1,Math.ceil(2*I/ms));for(let i=0;i<=n;i++)a.push(-I+2*I*i/n);for(let i=1;i<=bs;i++)a.push(I+r*i/bs);return a};const Ls=[line(0),line(1),line(2)];
  for(let ax=0;ax<3;ax++)for(const sg of[-1,1]){if(o.skip&&o.skip.includes((sg<0?'-':'+')+'xyz'[ax]))continue;const u=(ax+1)%3,v=(ax+2)%3,A=Ls[u],B=Ls[v];const pos=[],nor=[],I=[];
   for(const b of B)for(const a of A){const p=[0,0,0];p[ax]=sg*H[ax];p[u]=a;p[v]=b;const q=p.map((x,i)=>clamp(x,-(H[i]-r),H[i]-r));let n=V.norm(V.sub(p,q));let P=V.add(q,V.mul(n,r));P[1]+=oy;if(o.warp){P=o.warp(P)}pos.push(...P);nor.push(...n)}
   for(let j=0;j<B.length-1;j++)for(let i=0;i<A.length-1;i++){const a=j*A.length+i,b=a+1,c=a+A.length,e=c+1;I.push(a,b,e,a,e,c)}this.raw(pos,nor,I,M,sg<0)}}
}
export {P as PERM};
