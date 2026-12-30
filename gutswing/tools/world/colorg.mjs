// Smooth organic collider source: DET 0 field, vertices exactly on the surface, analytic normals. Cached.
import fs from 'fs';import crypto from 'crypto';import * as O from './organic.mjs';
export function smoothOrganic(h=.14){const src=fs.readFileSync(new URL('organic.mjs',import.meta.url),'utf8');const hash=crypto.createHash('md5').update(src.split('export function material')[0]+src.split('// exact gradient')[1]+h).digest('hex').slice(0,10),cf='/tmp/corg_'+hash;
 if(fs.existsSync(cf)){const b=fs.readFileSync(cf),f=b.buffer.slice(b.byteOffset,b.byteOffset+b.length),q=new Uint32Array(f,0,2);return{pos:new Float32Array(f,8,q[0]*3),nor:new Float32Array(f,8+q[0]*12,q[0]*3),idx:new Uint32Array(f,8+q[0]*24,q[1])}}
 O.setDetail(0,false);const m=O.buildOrganic(h);
 {const map=new Int32Array(m.pos.length/3).fill(-1);let c=0;const P=[],N=[];m.idx=m.idx.map(i=>{if(map[i]<0){map[i]=c++;P.push(m.pos[i*3],m.pos[i*3+1],m.pos[i*3+2]);N.push(0,0,0)}return map[i]});m.pos=P;m.nor=N}
 O.refine(m,2,0,.02);const r={pos:new Float32Array(m.pos),nor:new Float32Array(m.nor),idx:new Uint32Array(m.idx)};fs.writeFileSync(cf,Buffer.concat([Buffer.from(new Uint32Array([r.pos.length/3,r.idx.length]).buffer),Buffer.from(r.pos.buffer),Buffer.from(r.nor.buffer),Buffer.from(r.idx.buffer)]));O.setDetail(1);return r}


// ---- limbs: every trunk, branch, root, rib and beam is one clean tapered tube along its spine
import {V} from './lib.mjs';
export function tube4(C,sidesOf,o={}){ // C: [x,y,z,r] spine; sidesOf(ring)->count. Rings of different counts are zipped together.
 const T=C.map((_,i)=>V.norm(V.sub(C[Math.min(i+1,C.length-1)],C[Math.max(i-1,0)])));let u=V.norm(V.cross(T[0],Math.abs(T[0][1])<.9?[0,1,0]:[1,0,0]));const pos=[],idx=[];const E=C.length-1;
 const ring=(c,t,r,n)=>{const f=1/Math.sqrt(Math.sin(Math.PI/n)/(Math.PI/n));u=V.norm(V.sub(u,V.mul(t,V.dot(u,t))));const w=V.cross(t,u),b=pos.length/3;for(let i=0;i<n;i++){const a=i/n*Math.PI*2,x=Math.cos(a)*r*f,y=Math.sin(a)*r*f;pos.push(c[0]+u[0]*x+w[0]*y,c[1]+u[1]*x+w[1]*y,c[2]+u[2]*x+w[2]*y)}return{b,n}};
 const R=C.map((c,i)=>[c,T[i],c[3],sidesOf(c)]);if(o.round1)R.push([V.add(C[E],V.mul(T[E],C[E][3]*.70)),T[E],C[E][3]*.70,sidesOf(C[E])]);if(o.round0)R.unshift([V.add(C[0],V.mul(T[0],-C[0][3]*.70)),T[0],C[0][3]*.70,sidesOf(C[0])]);
 const B=R.map(r=>ring(...r));for(let j=0;j<B.length-1;j++){const A=B[j],D=B[j+1];let a=0,d=0;while(a<A.n||d<D.n){const na=(a+1)/A.n,nd=(d+1)/D.n;if(d>=D.n||(a<A.n&&(na<nd||(na===nd&&(j&1))))){idx.push(A.b+a,A.b+(a+1)%A.n,D.b+d%D.n);a++}else{idx.push(A.b+a%A.n,D.b+(d+1)%D.n,D.b+d);d++}}}
 const tip=(k,c,t,s)=>{const a=pos.length/3;pos.push(...V.add(c,V.mul(t,s*c[3]*(s>0&&!o.round1?.7:1))));for(let i=0;i<k.n;i++){const x=k.b+i,y=k.b+(i+1)%k.n;s>0?idx.push(x,y,a):idx.push(y,x,a)}};if(!o.open0)tip(B[0],C[0],T[0],-1);if(!o.open1)tip(B[B.length-1],C[E],T[E],1);return{pos,idx}}
export function limbTubes(){return O.chains.map(c=>{const k=c.kind,g=q=>q[1]-(q[2]<-22?O.groundH(q[0],q[2]):0);
  const sides=k==='trunk'?q=>g(q)<8.5?31:20:k==='root'?q=>q[3]>.24?7:5:k==='bone'?()=>7:k==='beam'?q=>q[3]>.4?12:q[3]>.16?9:6:q=>q[1]>7.5?(q[3]>.18?5:4):q[3]>.2?7:q[3]>.125?6:5;
  return{...tube4(c.K,sides,{round1:k==='beam'||k==='bone',open0:k!=='bone',open1:k==='root',round0:false}),kind:k,c}})}
