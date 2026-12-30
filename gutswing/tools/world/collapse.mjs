// Quadric edge collapse that keeps every facet's normal close to the true surface normal at its corners.
// pos/nor: vertices on the surface + analytic normals. maxAng(x,y,z) degrees, maxGap(x,y,z) metres. gapAt(x,y,z)=|signed distance|.
export function collapse(P,N,I,{target,ang,gap,gapAt,relax=[1],log=()=>{}}){
 const nv=P.length/3,nt=I.length/3;const T=Int32Array.from(I),alive=new Uint8Array(nt).fill(1),VT=Array.from({length:nv},()=>[]);for(let t=0;t<nt;t++)for(let k=0;k<3;k++)VT[T[t*3+k]].push(t);
 const Q=new Float64Array(nv*10),TN=new Float64Array(nt*3),TA=new Float64Array(nt);const o=[0,0,0,0];
 const tn=(a,b,c)=>{a*=3;b*=3;c*=3;const e0=P[b]-P[a],e1=P[b+1]-P[a+1],e2=P[b+2]-P[a+2],f0=P[c]-P[a],f1=P[c+1]-P[a+1],f2=P[c+2]-P[a+2];const x=e1*f2-e2*f1,y=e2*f0-e0*f2,z=e0*f1-e1*f0,l=Math.sqrt(x*x+y*y+z*z);o[0]=x/(l||1);o[1]=y/(l||1);o[2]=z/(l||1);o[3]=l/2;
  const g0=P[c]-P[b],g1=P[c+1]-P[b+1],g2=P[c+2]-P[b+2];o.L=Math.sqrt(Math.max(e0*e0+e1*e1+e2*e2,f0*f0+f1*f1+f2*f2,g0*g0+g1*g1+g2*g2));return o};
 const TG=new Float32Array(nt);const TD=new Float64Array(nt);// worst corner deviation (cos)
 const dev=(n0,n1,n2,a,b,c)=>Math.min(n0*N[a*3]+n1*N[a*3+1]+n2*N[a*3+2],n0*N[b*3]+n1*N[b*3+1]+n2*N[b*3+2],n0*N[c*3]+n1*N[c*3+1]+n2*N[c*3+2]);
 for(let t=0;t<nt;t++){const a=T[t*3],b=T[t*3+1],c=T[t*3+2];tn(a,b,c);TN[t*3]=o[0];TN[t*3+1]=o[1];TN[t*3+2]=o[2];TA[t]=o[3];TD[t]=dev(o[0],o[1],o[2],a,b,c)}
 const addPlane=(v,x,y,z,d,w)=>{const q=v*10;Q[q]+=w*x*x;Q[q+1]+=w*x*y;Q[q+2]+=w*x*z;Q[q+3]+=w*x*d;Q[q+4]+=w*y*y;Q[q+5]+=w*y*z;Q[q+6]+=w*y*d;Q[q+7]+=w*z*z;Q[q+8]+=w*z*d;Q[q+9]+=w*d*d};
 for(let v=0;v<nv;v++){let w=0;for(const t of VT[v])w+=TA[t]/3;const x=N[v*3],y=N[v*3+1],z=N[v*3+2];addPlane(v,x,y,z,-(x*P[v*3]+y*P[v*3+1]+z*P[v*3+2]),w)}
 const ecnt=new Map();const ek=(a,b)=>a<b?a*nv+b:b*nv+a;for(let t=0;t<nt;t++)for(let k=0;k<3;k++){const e=ek(T[t*3+k],T[t*3+(k+1)%3]);ecnt.set(e,(ecnt.get(e)||0)+1)}
 const border=new Uint8Array(nv);for(const[e,c]of ecnt)if(c!==2){border[Math.floor(e/nv)]=1;border[e%nv]=1}
 const cost=(u,v)=>{const x=P[v*3],y=P[v*3+1],z=P[v*3+2],q=u*10;const c=Q[q]*x*x+2*Q[q+1]*x*y+2*Q[q+2]*x*z+2*Q[q+3]*x+Q[q+4]*y*y+2*Q[q+5]*y*z+2*Q[q+6]*y+Q[q+7]*z*z+2*Q[q+8]*z+Q[q+9];const dx=P[u*3]-x,dy=P[u*3+1]-y,dz=P[u*3+2]-z;return Math.max(0,c)+1e-6*(dx*dx+dy*dy+dz*dz)};
 // binary heap
 let H=new Float64Array(1<<20),HU=new Int32Array(1<<20),HV=new Int32Array(1<<20),HS=new Int32Array(1<<20),hn=0;const stamp=new Int32Array(nv);const dead=new Uint8Array(nv);
 const push=(c,u,v)=>{if(hn>=H.length){const g=(A,C)=>{const B=new C(A.length*2);B.set(A);return B};H=g(H,Float64Array);HU=g(HU,Int32Array);HV=g(HV,Int32Array);HS=g(HS,Int32Array)}let i=hn++;const s=stamp[u]+stamp[v];while(i>0){const p=i-1>>1;if(H[p]<=c)break;H[i]=H[p];HU[i]=HU[p];HV[i]=HV[p];HS[i]=HS[p];i=p}H[i]=c;HU[i]=u;HV[i]=v;HS[i]=s};
 const pop=()=>{const r=[HU[0],HV[0],HS[0]];hn--;const c=H[hn],u=HU[hn],v=HV[hn],s=HS[hn];let i=0;for(;;){let k=2*i+1;if(k>=hn)break;if(k+1<hn&&H[k+1]<H[k])k++;if(H[k]>=c)break;H[i]=H[k];HU[i]=HU[k];HV[i]=HV[k];HS[i]=HS[k];i=k}H[i]=c;HU[i]=u;HV[i]=v;HS[i]=s;return r};
 const nb=v=>{const s=new Set();if(!VT[v])throw new Error('bad vertex '+v);for(const t of VT[v])for(let k=0;k<3;k++)if(T[t*3+k]!==v)s.add(T[t*3+k]);return s};
 let live=nt;let relaxK=1;
 const tryC=(u,v)=>{if(border[u]&&!border[v])return false;if(border[u])return false;const nu=nb(u),nw=nb(v);let sh=0;for(const x of nu)if(nw.has(x))sh++;if(sh!==2)return false;
  const px=P[v*3],py=P[v*3+1],pz=P[v*3+2];let cur=1;for(const t of VT[u])cur=Math.min(cur,TD[t]);const A=ang(P[u*3],P[u*3+1],P[u*3+2],u)*relaxK,lim=Math.min(Math.cos(A*Math.PI/180),cur+1e-9),g0=gap(P[u*3],P[u*3+1],P[u*3+2],u)*Math.min(relaxK,1.15);let gl=g0;if(gapAt)for(const t of VT[u])gl=Math.max(gl,Math.min(g0*1.2,TG[t]||0));const keep=[];
  for(const t of VT[u]){let a=T[t*3],b=T[t*3+1],c=T[t*3+2];if(a===v||b===v||c===v)continue;if(a===u)a=v;else if(b===u)b=v;else c=v;tn(a,b,c);if(o[3]<1e-6||2*o[3]/o.L<.008*Math.min(1,o.L*2))return false;const n0=o[0],n1=o[1],n2=o[2];if(n0*TN[t*3]+n1*TN[t*3+1]+n2*TN[t*3+2]<.2)return false;const d=dev(n0,n1,n2,a,b,c);if(d<lim)return false;keep.push([t,a,b,c,n0,n1,n2,o[3],d])}
  if(gapAt){for(const[t,a,b,c]of keep){const x=(P[a*3]+P[b*3]+P[c*3])/3,y=(P[a*3+1]+P[b*3+1]+P[c*3+1])/3,z=(P[a*3+2]+P[b*3+2]+P[c*3+2])/3;let g=gapAt(x,y,z);if(g>gl)return false;const L=Math.max(Math.hypot(P[a*3]-P[b*3],P[a*3+1]-P[b*3+1],P[a*3+2]-P[b*3+2]),Math.hypot(P[c*3]-P[b*3],P[c*3+1]-P[b*3+1],P[c*3+2]-P[b*3+2]),Math.hypot(P[a*3]-P[c*3],P[a*3+1]-P[c*3+1],P[a*3+2]-P[c*3+2]));if(L>.7){const q=L>2?5:4;for(let i=0;i<=q;i++)for(let j=0;j<=q-i;j++){if((i===0&&(j===0||j===q))||i===q)continue;const u1=i/q,u2=j/q,u0=1-u1-u2,h=gapAt(P[a*3]*u0+P[b*3]*u1+P[c*3]*u2,P[a*3+1]*u0+P[b*3+1]*u1+P[c*3+1]*u2,P[a*3+2]*u0+P[b*3+2]*u1+P[c*3+2]*u2);if(h>gl)return false;if(h>g)g=h}}TG[t]=g}for(const x of nu)if(x!==v&&!nw.has(x)){if(gapAt((P[x*3]+px)/2,(P[x*3+1]+py)/2,(P[x*3+2]+pz)/2)>gl)return false}}
  for(const t of VT[u]){if(T[t*3]===v||T[t*3+1]===v||T[t*3+2]===v){alive[t]=0;live--;for(let k=0;k<3;k++){const x=T[t*3+k];if(x!==u)VT[x].splice(VT[x].indexOf(t),1)}}}
  for(const[t,a,b,c,n0,n1,n2,ar,d]of keep){T[t*3]=a;T[t*3+1]=b;T[t*3+2]=c;TN[t*3]=n0;TN[t*3+1]=n1;TN[t*3+2]=n2;TA[t]=ar;TD[t]=d;VT[v].push(t)}
  VT[u]=[];dead[u]=1;for(let k=0;k<10;k++)Q[v*10+k]+=Q[u*10+k];stamp[v]++;stamp[u]=1e8;return true};
 for(const r of relax){relaxK=r;hn=0;for(let v=0;v<nv;v++)if(!dead[v])for(const x of nb(v))push(cost(v,x),v,x);let ok=0,no=0;
  while(hn&&live>target){const[u,v,s]=pop();if(dead[u]||dead[v]||s!==stamp[u]+stamp[v])continue;if(tryC(u,v)){ok++;const n=nb(v);for(const x of n){push(cost(v,x),v,x);push(cost(x,v),x,v)}}else no++}log(`relax ${r}: live ${live} ok ${ok} rejected ${no}`);if(live<=target)break}
 // flip edges where that lowers the worst corner deviation
 let flips=0;for(let it=0;it<6;it++){let f=0;const E=new Map(),EA=new Map();for(let t=0;t<nt;t++)if(alive[t])for(let k=0;k<3;k++){const a=T[t*3+k],b=T[t*3+(k+1)%3],e=ek(a,b);const q=E.get(e);if(q===undefined)E.set(e,t);else E.set(e,[q,t])}
  const touched=new Set();for(const[e,q]of E){if(!Array.isArray(q)||q.length!==2||touched.has(q[0])||touched.has(q[1]))continue;const[t,s]=q;let k=0;while(k<3&&ek(T[t*3+k],T[t*3+(k+1)%3])!==e)k++;if(k===3)continue;const a=T[t*3+k],b=T[t*3+(k+1)%3],c=T[t*3+(k+2)%3];const d=[T[s*3],T[s*3+1],T[s*3+2]].find(x=>x!==a&&x!==b);if(d===undefined||d===c||nb(c).has(d))continue;
   tn(a,d,c);if(2*o[3]/o.L<.008)continue;const r1=[a,d,c,o[0],o[1],o[2],o[3],dev(o[0],o[1],o[2],a,d,c)];tn(d,b,c);if(2*o[3]/o.L<.008)continue;const r2=[d,b,c,o[0],o[1],o[2],o[3],dev(o[0],o[1],o[2],d,b,c)];if(Math.min(r1[7],r2[7])<=Math.min(TD[t],TD[s])+2e-4)continue;
   for(const[x,tt]of[[b,t],[a,s]])VT[x].splice(VT[x].indexOf(tt),1);VT[d].push(t);VT[c].push(s);[[t,r1],[s,r2]].forEach(([w,r])=>{T[w*3]=r[0];T[w*3+1]=r[1];T[w*3+2]=r[2];TN[w*3]=r[3];TN[w*3+1]=r[4];TN[w*3+2]=r[5];TA[w]=r[6];TD[w]=r[7]});touched.add(t);touched.add(s);f++}
  flips+=f;if(!f)break}log('flips '+flips);
 const map=new Int32Array(nv).fill(-1),OP=[],ON=[],OI=[];for(let t=0;t<nt;t++)if(alive[t])for(let k=0;k<3;k++){const v=T[t*3+k];if(map[v]<0){map[v]=OP.length/3;OP.push(P[v*3],P[v*3+1],P[v*3+2]);ON.push(N[v*3],N[v*3+1],N[v*3+2])}OI.push(map[v])}return{pos:OP,nor:ON,idx:OI}}
