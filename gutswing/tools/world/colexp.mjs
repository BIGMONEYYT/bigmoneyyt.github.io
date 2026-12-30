import {smoothOrganic} from './colorg.mjs';import * as O from './organic.mjs';import {MeshoptSimplifier as MS} from 'meshoptimizer';await MS.ready;O.setDetail(0,false);
const t=Date.now();const m=smoothOrganic();console.log('src',m.idx.length/3,(Date.now()-t)/1000);
export function stats(I,P,nf,lab){const n=I.length/3,N=new Float64Array(n*3),A=new Float64Array(n);let bad=[];const dev=[];let ta=0;for(let t=0;t<n;t++){const[a,b,c]=[I[t*3]*3,I[t*3+1]*3,I[t*3+2]*3];const e=[P[b]-P[a],P[b+1]-P[a+1],P[b+2]-P[a+2]],f=[P[c]-P[a],P[c+1]-P[a+1],P[c+2]-P[a+2]];const k=[e[1]*f[2]-e[2]*f[1],e[2]*f[0]-e[0]*f[2],e[0]*f[1]-e[1]*f[0]],l=Math.hypot(...k)||1e-12;for(let q=0;q<3;q++)N[t*3+q]=k[q]/l;A[t]=l/2;ta+=l/2;
  const g=O.grad((P[a]+P[b]+P[c])/3,(P[a+1]+P[b+1]+P[c+1])/3,(P[a+2]+P[b+2]+P[c+2])/3),gl=Math.hypot(...g)||1;const d=(N[t*3]*g[0]+N[t*3+1]*g[1]+N[t*3+2]*g[2])/gl;dev.push([Math.acos(Math.min(1,Math.max(-1,d)))*57.3,A[t],Math.abs(O.F((P[a]+P[b]+P[c])/3,(P[a+1]+P[b+1]+P[c+1])/3,(P[a+2]+P[b+2]+P[c+2])/3))])}
 const wq=(arr,k,ps)=>{arr.sort((a,b)=>a[k]-b[k]);const T=arr.reduce((s,q)=>s+q[1],0);let s=0,o=[],i=0;for(const p of ps){while(i<arr.length&&s<T*p)s+=arr[i++][1];o.push(arr[Math.min(i,arr.length-1)][k].toFixed(3))}return o};
 console.log(lab,'tris',n,'area',ta|0,'normal dev (area-weighted) p50/90/99/99.9',wq(dev,0,[.5,.9,.99,.999]).join(' '),'surface gap p50/90/99/99.9',wq(dev,2,[.5,.9,.99,.999]).join(' '));}
import {collapse} from './collapse.mjs';import fs from 'fs';
const nor=m.nor;let[I0,e0]=MS.simplifyWithAttributes(m.idx,m.pos,3,nor,3,[.06,.06,.06],null,200000*3,.004,['ErrorAbsolute']);stats(I0,m.pos,0,'pre '+e0);
// compact
const mp=new Int32Array(m.pos.length/3).fill(-1),P=[],N=[],I=[];for(const i of I0){if(mp[i]<0){mp[i]=P.length/3;P.push(m.pos[i*3],m.pos[i*3+1],m.pos[i*3+2]);N.push(nor[i*3],nor[i*3+1],nor[i*3+2])}I.push(mp[i])}
// local limb radius for every vertex
const rad=new Float32Array(P.length/3);for(let i=0;i<rad.length;i++)rad[i]=O.limbRadius(P[i*3],P[i*3+1],P[i*3+2]);
O.setDetail(0,false);const [AT,AB]=[+process.argv[2]||6,+process.argv[3]||14];
const ang=(x,y,z,i)=>{const r=rad[i];if(y>10||(z<-24&&O.boundary(x,z)<-1.5))return AT*2.4;const q=O.parts(x,y,z,O.prep(x,y,z,.3));return q[2]<.05?13:q[3]<.05?9:AT},gap=(x,y,z,i)=>y>10.5?.06:.025;
const t2=Date.now();const c=collapse(P,N,I,{target:+process.argv[4]||34000,ang,gap,gapAt:(x,y,z)=>Math.abs(O.F(x,y,z)),relax:[1,1.25,1.6],log:s=>console.log('  ',s,(Date.now()-t2)/1000)});stats(c.idx,c.pos,0,'MINE');fs.writeFileSync('/tmp/colexp.json',JSON.stringify(c));

import {limbTubes} from './colorg.mjs';const T=limbTubes();const k={};for(const t of T){k[t.kind]??=[0,0];k[t.kind][0]++;k[t.kind][1]+=t.idx.length/3}console.log(JSON.stringify(k));
