import {workerData as D,parentPort} from 'worker_threads';import * as T from 'three';import {MeshBVH} from 'three-mesh-bvh';import {ss,noise} from './lib.mjs';import {skyRad,SUN,ambient} from './lights.mjs';
const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(D.opos,3));g.setIndex(new T.BufferAttribute(D.oidx,1));const bvh=new MeshBVH(g,{maxLeafTris:6,maxLeafSize:6});
const {pos,nor,a,b,lamps}=D;const out=new Float32Array((b-a)*6);const ray=new T.Ray(),o=ray.origin,d=ray.direction;
const GA=2.399963;const h2=(i)=>{let x=Math.imul(i^0x9E3779B9,0x85ebca6b);x^=x>>>13;x=Math.imul(x,0xc2b2ae35);return((x^x>>>16)>>>0)/4294967296};
for(let i=a;i<b;i++){const px=pos[i*3],py=pos[i*3+1],pz=pos[i*3+2],nx=nor[i*3],ny=nor[i*3+1],nz=nor[i*3+2];const amb=ambient(px,py,pz);const NR=px>23.9&&pz>-20?D.NW2:D.NR;const outdoors=pz<-21;
 let R=0,Gc=0,B=0,dx=nx*.02,dy=ny*.02,dz=nz*.02;const rot=h2(i)*6.2832;
 const sg=nz>=0?1:-1,aa=-1/(sg+nz),bb=nx*ny*aa,tx=1+sg*nx*nx*aa,ty=sg*bb,tz=-sg*nx,ux=bb,uy=sg+ny*ny*aa,uz=-ny;
 const ox=px+nx*.03,oy=py+ny*.03,oz=pz+nz*.03;
 for(let k=0;k<NR;k++){const u=(k+.5)/NR,r=Math.sqrt(u),t=k*GA+rot,c=Math.cos(t)*r,s=Math.sin(t)*r,q=Math.sqrt(1-u);const X=tx*c+ux*s+nx*q,Y=ty*c+uy*s+ny*q,Z=tz*c+uz*s+nz*q;o.set(ox,oy,oz);d.set(X,Y,Z);const h=bvh.raycastFirst(ray,2,0,amb.far);let cr,cg,cb;
  if(!h){if(amb.sky||oy+Y*amb.far>15){const S=skyRad(X,Y,Z);cr=S[0];cg=S[1];cb=S[2]}else{cr=amb.c[0];cg=amb.c[1];cb=amb.c[2]}}else{const f=Math.min(1,h.distance/amb.d);const e=f*f*(3-2*f);cr=amb.b[0]*e;cg=amb.b[1]*e;cb=amb.b[2]*e}
  R+=cr;Gc+=cg;B+=cb;const l=(cr+cg+cb)/3/NR;dx+=X*l;dy+=Y*l;dz+=Z*l}
 R/=NR;Gc/=NR;B/=NR;
 if(outdoors){const n=nx*SUN.d[0]+ny*SUN.d[1]+nz*SUN.d[2];if(n>0){o.set(ox,oy,oz);d.set(SUN.d[0]+(h2(i*3)-.5)*.03,SUN.d[1],SUN.d[2]+(h2(i*7)-.5)*.03).normalize();const h=bvh.raycastFirst(ray,2,0,60);if(!h){R+=SUN.c[0]*n;Gc+=SUN.c[1]*n;B+=SUN.c[2]*n;const l=n*(SUN.c[0]+SUN.c[1]+SUN.c[2])/3;dx+=SUN.d[0]*l;dy+=SUN.d[1]*l;dz+=SUN.d[2]*l}}}
 for(const L of lamps){let X=L.p[0]-px,Y=L.p[1]-py,Z=L.p[2]-pz;const q2=X*X+Y*Y+Z*Z;if(q2>L.r*L.r)continue;const q=Math.sqrt(q2)+1e-6;X/=q;Y/=q;Z/=q;let n=nx*X+ny*Y+nz*Z;n=(n+.12)/1.12;if(n<=0)continue;const w=1-(q/L.r)**4;let e=n*w*w/(1+q2*(L.k||.35));if(L.d){const c=-(X*L.d[0]+Y*L.d[1]+Z*L.d[2]);e*=ss(L.c0??.5,L.c1??.85,c)}if(e<.002)continue;const j=L.j??.12;const jx=L.p[0]+(h2(i*5+1)-.5)*j-ox,jy=L.p[1]+(h2(i*5+2)-.5)*j-oy,jz=L.p[2]+(h2(i*5+3)-.5)*j-oz,jl=Math.hypot(jx,jy,jz);o.set(ox,oy,oz);d.set(jx/jl,jy/jl,jz/jl);if(bvh.raycastFirst(ray,2,0,Math.max(0,jl-(L.s||.25))))continue;
  R+=L.c[0]*e;Gc+=L.c[1]*e;B+=L.c[2]*e;const l=e*(L.c[0]+L.c[1]+L.c[2])/3;dx+=X*l;dy+=Y*l;dz+=Z*l}
 const j=(i-a)*6,m=Math.hypot(dx,dy,dz)||1;out[j]=R;out[j+1]=Gc;out[j+2]=B;out[j+3]=dx/m;out[j+4]=dy/m;out[j+5]=dz/m}
parentPort.postMessage(out,[out.buffer]);
