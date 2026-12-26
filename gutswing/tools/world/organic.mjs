// The Stump + Gutterwood + tunnels as ONE signed distance field (solid<0), so everything is sealed and grows into each other.
import {noise,fbm,smin,smax,ss,mix,clamp,rng,V,catmull,surfaceNets} from './lib.mjs';
export const FC=[0,-62], FH=34;
export const pathF=catmull([[0,1.35,-5.5],[0,1.35,-9.5],[5.6,1.5,-12.8],[6.2,1.3,-17.5],[1.2,1.35,-22],[-.4,1.5,-30]],8);
export const pathW=catmull([[5.5,1.35,0],[9.5,1.35,0],[13,1.45,4.8],[17.6,1.35,5.4],[20.8,1.4,.8],[22.6,1.4,0],[25.5,1.4,0]],8);
const segd=(x,y,z,a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];const t=clamp(((x-a[0])*dx+(y-a[1])*dy+(z-a[2])*dz)/(dx*dx+dy*dy+dz*dz),0,1);const ex=x-a[0]-dx*t,ey=y-a[1]-dy*t,ez=z-a[2]-dz*t;return[Math.sqrt(ex*ex+ey*ey+ez*ez),t]};
const pathd=(P,x,y,z)=>{let m=1e9,ti=0;for(let i=0;i<P.length-1;i++){const[d,t]=segd(x,y,z,P[i],P[i+1]);if(d<m){m=d;ti=(i+t)/(P.length-1)}}return[m,ti]};
export const boundary=(x,z)=>{ // >0 inside forest
 const qx=Math.abs(x-FC[0])-(FH-13),qz=Math.abs(z-FC[1])-(FH-13);const o=Math.hypot(Math.max(qx,0),Math.max(qz,0))+Math.min(Math.max(qx,qz),0);return 13-o+noise(x*.07+3,0,z*.07)*2.6+noise(x*.2,5,z*.2)*.8};
export const groundH=(x,z)=>{const c=Math.hypot(x-FC[0],z-FC[1]);const e=1-ss(5,11,Math.hypot(x+.4,z+31));let h=noise(x*.06,2.2,z*.06)*1.25+noise(x*.17,7,z*.17)*.4;h*=ss(3,13,c)*(1-e);const b=boundary(x,z);h+=ss(5,0,b)*.9*(1-e);
 // dry gutter channel meandering through
 const g=Math.abs(x-9*Math.sin((z+62)*.085)-7)-1.1;h-=ss(1.4,-.6,g)*.75*(1-e)*ss(2,6,b);return h};

const prims=[];export const trees=[];export const twigs=[];
const add=(a,b,ra,rb,k,g)=>prims.push({a,b,ra,rb,k,g,c:V.mul(V.add(a,b),.5),r:V.len(V.sub(a,b))*.5+Math.max(ra,rb)+.35});
const chain=(pts,rad,k,g,n=3)=>{const c=catmull(pts.map((p,i)=>[...p,rad[i]]),n);for(let i=0;i<c.length-1;i++)add(c[i].slice(0,3),c[i+1].slice(0,3),Math.max(c[i][3],.095),Math.max(c[i+1][3],.095),k,g);return c};
function tree(x,z,r0,H,R,o={}){const y0=groundH(x,z);const lean=R()*6.28,la=R()*.09*H,tw=R()*6.28;const at=t=>[x+Math.cos(lean)*la*t*t+Math.cos(tw+t*4)*.35*t,y0+H*t-.3,z+Math.sin(lean)*la*t*t+Math.sin(tw+t*4)*.35*t];
 const rad=t=>r0*(1-.72*t)*(1+.35*Math.exp(-t*H*.9));const tr=[];for(let i=0;i<=5;i++)tr.push(at(i/5));chain(tr,tr.map((_,i)=>rad(i/5)*(o.snag&&i===5?1.5:1)),.35,0,2);
 const nr=4+(R()*3|0),ra=R()*6.28;for(let i=0;i<nr;i++){const a=ra+i/nr*6.28+R()*.5,L=r0*(2.4+R()*2.2);const p=(d,y)=>[x+Math.cos(a+d*.12)*d,y+groundH(x+Math.cos(a)*d,z+Math.sin(a)*d),z+Math.sin(a+d*.12)*d];chain([p(r0*.35,1.1+R()*.7),p(r0*1.05,.42),p(L*.62,.10),p(L,-.22)],[r0*.42,r0*.36,r0*.24,r0*.1],.32,0,2)}
 const nb=o.snag?3+(R()*2|0):6+(R()*3|0);let a=R()*6.28;for(let i=0;i<nb;i++){const t=mix(o.low||.24,.93,(i+R()*.6)/nb);a+=2.1+R()*.9;const s=at(t),L=mix(3.9,1.5,t)*(.8+R()*.5),br=rad(t)*(.42+R()*.16);const up=.15+R()*.5,k=(R()-.5)*1.3;const q=(d,u)=>[s[0]+Math.cos(a+k*d/L)*d,s[1]+u,s[2]+Math.sin(a+k*d/L)*d];
  const c=chain([s,q(L*.35,L*.05),q(L*.7,L*up*.5),q(L,L*up)],[br,br*.8,br*.55,Math.max(.075,br*.32)],.2,0,2);
  const e=c[c.length-1],e0=c[c.length-3];const m=1+(R()*2|0);for(let j=0;j<=m;j++){const b=j===0?e:(j===1?e0:c[c.length-2]);const aa=a+k+(j===0?0:(R()<.5?-1:1)*(.7+R()*.5)),l=.8+R()*1.1;const w=d=>[b[0]+Math.cos(aa)*d*l+(R()-.5)*.2*d,b[1]+d*l*(.25+R()*.4),b[2]+Math.sin(aa)*d*l+(R()-.5)*.2*d];twigs.push({p:[b.slice(0,3),w(.35),w(.7),w(1)],r:[Math.min(b[3]*.8,.085),.05,.034,.014]})}}
 trees.push({x,z,r:r0,H})}
{const R=rng(4242);
 // forest trees: Poisson scatter with launchable gaps
 const pts=[];let tries=0;while(tries++<9000&&pts.length<56){const x=FC[0]+(R()*2-1)*32,z=FC[1]+(R()*2-1)*32;if(boundary(x,z)<2.6)continue;if(Math.hypot(x+.4,z+30)<6)continue;if(Math.hypot((x-FC[0])/1,(z-FC[1])/1.35)<7.2)continue;if(pts.some(p=>Math.hypot(p[0]-x,p[1]-z)<6.4))continue;pts.push([x,z])}
 pts.forEach(([x,z],i)=>{const big=R();tree(x,z,big>.8?.85+R()*.2:.42+R()*.28,big>.8?14+R()*1.5:9+R()*4.5,R,{snag:R()<.16,low:.2+R()*.1})});
 // fallen logs
 for(const[x,z,a,L,r]of[[-9,-46,.5,7,.5],[11,-50,2.2,8,.55],[-13,-70,1.1,7.5,.48],[14,-78,.2,7,.5],[-2,-80,2.6,6.5,.45],[22,-62,1.5,6,.4]]){const p=t=>{const X=x+Math.cos(a)*L*t,Z=z+Math.sin(a)*L*t;return[X,groundH(X,Z)+r*.62+t*.5,Z]};chain([p(-.5),p(-.15),p(.2),p(.5)],[r*1.1,r,r*.92,r*.8],.22,0,3);const m=p(.2);chain([m,[m[0]+.3,m[1]+.9,m[2]+.5],[m[0]+.2,m[1]+1.7,m[2]+.9]],[r*.4,r*.28,.09],.2,0,2)}
 // boulders
 for(let i=0;i<26;i++){const x=FC[0]+(R()*2-1)*31,z=FC[1]+(R()*2-1)*31;if(boundary(x,z)<.5||Math.hypot(x,z+30)<5||Math.hypot(x,(z+62)/1.4)<6||trees.some(t=>Math.hypot(t.x-x,t.z-z)<2.2))continue;const r=.5+R()*R()*1.5,y=groundH(x,z);const a=R()*6.28;add([x-Math.cos(a)*r*.5,y+r*.1,z-Math.sin(a)*r*.5],[x+Math.cos(a)*r*.5,y+r*.3,z+Math.sin(a)*r*.5],r*.8,r*.62,.3,2)}
 // giant fossil: spine, ribs, half buried skull (axis along z)
 const sp=[];for(let i=0;i<=16;i++){const t=i/16,z=-54.2-t*14.5;sp.push([Math.sin(t*3)*.6,mix(4.3,1.0,ss(.55,1,t))-ss(.18,0,t)*1.9,z])}
 for(let i=0;i<16;i++){add(sp[i],sp[i+1],.2,.2,.12,1);const m=V.mix(sp[i],sp[i+1],.5);add(V.add(m,[-.16,.02,0]),V.add(m,[.16,.02,0]),.30,.30,.12,1);add(m,V.add(m,[0,.62,.2]),.15,.08,.12,1)}
 for(let i=0;i<8;i++){const j=3+i*1.25|0,b=sp[j+1],s=Math.sin((i+1.2)/9*3.14);for(const sd of[-1,1]){if(i===5&&sd===1)continue;const W=1.35+2.35*s,g=groundH(b[0]+sd*W,b[2]);const br=i===2&&sd===-1;const pts=[b,[b[0]+sd*W*.62,b[1]+.25*s,b[2]-.1],[b[0]+sd*W*1.05,b[1]*.62+.1,b[2]+.15],[b[0]+sd*W*.98,b[1]*.25,b[2]+.35]];if(!br)pts.push([b[0]+sd*W*.62,g-.25,b[2]+.6]);chain(pts,[.24,.23,.2,.18,.15],.1,1,3)}}
 const S=[-.1,.9,-51.6];add(V.add(S,[0,.55,-.5]),V.add(S,[0,.35,.9]),1.18,.86,.4,1);add(V.add(S,[0,-.35,1.2]),V.add(S,[0,-.55,2.1]),.78,.6,.4,1);for(const s of[-1,1]){chain([V.add(S,[s*.95,.55,1.1]),V.add(S,[s*1.35,.1,.7]),V.add(S,[s*1.1,-.35,-.1])],[.22,.2,.2],.15,1,3);add(V.add(S,[s*.3,.95,1.35]),V.add(S,[s*.95,.85,1.15]),.24,.2,.2,1);add(V.add(S,[s*.42,-.35,2.6]),V.add(S,[s*.5,-1.1,2.85]),.17,.07,.08,1);for(let k=0;k<3;k++)add(V.add(S,[s*(.12+k*.0+ .0)+s*k*.0+s*.02,-.55,2.62]),V.add(S,[s*.14,-.85,2.72]),.09,.07,.05,1)}
 // ---- lobby climbing playground
 const W=(a,y,r)=>[Math.cos(a)*r,y,Math.sin(a)*r];
 const beam=(a0,y0,a1,y1,r,sag,off=[0,0])=>{const A=W(a0,y0,8.6),B=W(a1,y1,8.6);const M=V.mix(A,B,.5);chain([A,V.add(V.mix(A,B,.28),[off[0]*.7,sag*.7,off[1]*.7]),V.add(M,[off[0],sag,off[1]]),V.add(V.mix(A,B,.74),[off[0]*.6,sag*.6,off[1]*.6]),B],[r*1.9,r*1.1,r*.9,r,r*1.8],.45,0,4)};
 beam(2.5,3.6,.75,4.6,.27,.5,[0,-.6]);beam(3.9,5.2,5.6,4.4,.25,.4,[0,.8]);beam(1.2,7.0,4.1,7.7,.30,.7,[1.2,0]);beam(2.95,8.4,.1,7.4,.24,.4,[0,1.5]);beam(5.2,9.8,1.9,10.4,.27,.3,[-1,0]);
 // stub branches
 for(const[a,y,L,r,u]of[[.42,2.5,2.4,.24,.5],[1.35,3.1,2.2,.22,.6],[2.0,2.2,2.0,.22,.4],[3.3,2.9,1.9,.2,.5],[4.35,2.6,1.7,.2,.5],[5.3,3.2,2.2,.22,.5],[2.7,5.9,2.4,.22,.6],[.9,6.4,2.2,.2,.5],[5.9,6.6,2.6,.22,.5],[4.7,7.0,2.0,.2,.7],[3.4,10.2,2.2,.2,.3],[.7,9.6,2.2,.2,.4]]){const A=W(a,y,8.5),d=a+.25;chain([A,W(a+.02,y+.1,7.0),W(a+.07,y+u*.6,8.0-L),W(d-.1,y+u*1.5,7.4-L)],[r*2.1,r*1.1,r*.85,r*.5],.4,0,3)}
 // big snaking wall root that spirals up like a ramp
 {const p=[],q=[];for(let i=0;i<=16;i++){const t=i/16,a=1.75+t*4.9;p.push(W(a,-.1+t*6.2+Math.sin(t*19)*.16,7.35-t*.35));q.push(mix(.46,.26,t))}chain(p,q,.4,0,2)}
 {const p=[],q=[];for(let i=0;i<=10;i++){const t=i/10,a=4.1-t*3.0;p.push(W(a,6.2+t*4.6,6.95-t*1.15));q.push(mix(.36,.22,t))}chain(p,q,.4,0,2)}
 // floor root ribs
 for(let i=0;i<11;i++){const a=i*.571+.36;if(Math.abs(Math.sin((a-4.712)/2))<.26||Math.abs(Math.sin(a/2))<.24)continue;chain([W(a,1.2,8.1),W(a+.03,.34,6.9),W(a+.09,.05,5.7),W(a+.05,-.2,4.6)],[.5,.36,.24,.13],.45,0,2)}
}
// bracket fungus shelves  {c,r,h,n(outward dir angle)}
export const shelves=[];{const R=rng(77);for(const[a,y,r]of[[2.35,1.5,.75],[2.62,2.6,.8],[2.2,3.7,.7],[3.05,4.5,.85],[3.55,3.9,.65],[1.05,1.6,.7],[.78,2.9,.8],[1.25,4.4,.75],[.95,5.6,.6],[5.5,1.7,.75],[5.15,3.9,.7],[5.75,5.3,.8],[4.3,6.1,.7],[2.0,6.0,.8],[1.7,8.6,.75],[3.0,7.2,.7],[4.6,8.6,.75],[5.4,8.0,.65],[2.4,9.6,.8],[.4,8.6,.7]]){const w=wallR(y);shelves.push({c:[Math.cos(a)*(w+.05),y,Math.sin(a)*(w+.05)],r,h:.2,a})}
 trees.forEach((t,i)=>{if(R()<.55){const n=2+(R()*3|0);let a=R()*6.28;for(let k=0;k<n;k++){const y=1.1+k*.95+R()*.3;a+=.5+R()*.8;const rr=t.r*(1-.72*y/t.H)*1.05;shelves.push({c:[t.x+Math.cos(a)*rr,groundH(t.x,t.z)+y,t.z+Math.sin(a)*rr],r:.34+R()*.28,h:.13,a})}}})}
export function wallR(y){return y<9?mix(8.1,6.9,ss(0,9,y)):6.9*Math.sqrt(Math.max(0.0,1-((y-9)/5.6)**2))}
const shelfd=(s,x,y,z)=>{const X=x-s.c[0],Y=y-s.c[1],Z=z-s.c[2],q=Math.hypot(X,Z);const u=Y>0?s.h*.55:s.h*1.5;const e=Math.sqrt((q/s.r)**2+(Y/u)**2);return (e-1)*Math.min(s.r,u)*(e>1?1:.8)};

export function prep(cx,cy,cz,rad){const L=[],S=[];for(const p of prims){const dx=cx-p.c[0],dy=cy-p.c[1],dz=cz-p.c[2],r=p.r+rad+.4;if(dx*dx+dy*dy+dz*dz<r*r)L.push(p)}for(const p of shelves){if(Math.hypot(cx-p.c[0],cy-p.c[1],cz-p.c[2])<p.r+rad+.6)S.push(p)}return{L,S,lob:Math.hypot(cx,cz)<9.2+rad,tf:cz<-4+rad&&cz>-31-rad&&Math.abs(cx-3)<7+rad,tw:cx>5-rad&&cz>-5-rad,fo:cz<-20+rad}}
const barkD=(x,y,z)=>{const q=noise(x*2.6,y*.42,z*2.6);return (Math.abs(q)*-.17+.05)+noise(x*5,y*.7,z*5)*.02};
export function parts(x,y,z,c){ // returns [air, wood, bone, rockPrim, shelf]
 let air=-9;
 if(c.lob){const r=Math.hypot(x,z),a=Math.atan2(z,x),ca=x/(r||1),sa=z/(r||1);
  const rib=1-Math.abs(noise(ca*3.4+y*.05,y*.10,sa*3.4+9))*2.0;const rib2=1-Math.abs(noise(ca*8+3,y*.22,sa*8))*2;const w=rib*1.15*ss(13.5,9,y)+rib2*.30+fbm(ca*7,y*.55,sa*7,3)*.13;
  let f=y<9?(wallR(y)-r):(1-Math.hypot(r/6.9,(y-9)/5.6))*5.6;f-=w*(1-.45*ss(1.2,.2,y));
  f=smin(f,y-(noise(x*.35,1,z*.35)*.12+noise(x*1.1,3,z*1.1)*.035),.5);if(y>10)f=Math.max(f,1.55+noise(ca*2,y*.6,sa*2)*.35-r);air=f}
 if(c.fo){const b=boundary(x,z);const out=-b;
  // storm-drain terraces: broken concrete courses + strata + buttress ribs
  const s=x*.11+z*.13;let w=b+y*.05;const band=(y0,h,d,sd)=>{const m=ss(-.25,.05,noise(x*.13+sd,sd,z*.13));return m*d*ss(y0-h-.07,y0-h+.03,y)*ss(y0+.05,y0-.05,y)};
  w-=band(3.6,.55,.95,3)+band(6.9,.6,.85,8)+band(10.1,.55,.8,14);w-=(noise(x*.35,y*1.1,z*.35)*.30+fbm(x*.62,y*.8,z*.62,2)*.20);const bt=noise(x*.22+40,0,z*.22);w-=ss(.18,.32,bt)*.75*(1-y*.045);
  let f=smin(w,y-groundH(x,z)-noise(x*1.3,3,z*1.3)*.04,1.1);f=smax(f,y-13-noise(x*.3,0,z*.3)*.8,.3);
  for(const d of drains){const[q]=segd(x,y,z,d.a,d.b);f=smax(f,Math.min(d.r-q,1.9-0),.06)}
  if(out>4.2)f=Math.min(f,4.2-out+.0);air=air>f?air:f}
 if(c.tf){const[d]=pathd(pathF,x,y,z);const rr=1.72+noise(x*.8,y*.8,z*.8)*.28+Math.abs(noise(x*2.2,y*1.2,z*2.2))*.16;air=smax(air,Math.min(rr-d,smin(rr-d,y-noise(x,2,z)*.07,.5)),.35)}
 if(c.tw){const[d]=pathd(pathW,x,y,z);const m=ss(16.5,18.5,x);const rr=1.72+(noise(x*.8,y*.8,z*.8)*.28+Math.abs(noise(x*2.2,y*1.2,z*2.2))*.16)*(1-m)-m*(.10*ss(.80,.92,Math.abs(((x+z*.4)*.55)%1-.5)*2))+m*.06;air=smax(air,smin(rr-d,y+.0-noise(x,2,z)*.07*(1-m),.5-.35*m),.35-.2*m)}
 let wood=9,bone=9,rock=9,wr=.5;const L=c.L;for(let i=0;i<L.length;i++){const p=L[i];const[d,t]=segd(x,y,z,p.a,p.b);const q=d-(p.ra+(p.rb-p.ra)*t);if(p.g===0){if(q<wood)wr=p.ra+(p.rb-p.ra)*t;wood=smin(wood,q,p.k)}else if(p.g===1)bone=smin(bone,q,p.k);else rock=smin(rock,q,p.k)}
 if(wood<1)wood+=barkD(x,y,z)*Math.min(.85,wr*2.1);if(bone<1)bone+=noise(x*2,y*2,z*2)*.03;if(rock<1)rock+=fbm(x*1.3,y*1.3,z*1.3,3)*.13+Math.abs(noise(x*.9,y*.9,z*.9))*.12;
 // skull sockets
 if(z<-49&&z>-55&&bone<1){for(const s of[-1,1]){const d=Math.hypot(x+.1-s*.5,(y-1.42)*1.1,(z+50.15)*.8)-.36;bone=smax(bone,-d,.12)}const n=Math.hypot((x+.1)*1.5,y-.95,z+49.35)-.3;bone=smax(bone,-n,.12)}
 const sh=9;
 return[air,wood,bone,rock,sh]}
export const drains=[{a:[33,1.7,-52],b:[38.6,1.95,-50.8],r:1.35},{a:[-32,1.6,-74],b:[-38,1.8,-75.8],r:1.4},{a:[-12,5.6,-94],b:[-12.7,5.8,-100],r:1.25},{a:[14,1.7,-95],b:[14.7,1.95,-100.5],r:1.4},{a:[-32,5.4,-48],b:[-38,5.6,-47.4],r:1.2}];
export const field=(x,y,z,c)=>{const p=parts(x,y,z,c);return smin(smin(smin(p[0],p[1],.30),p[2],.12),p[3],.2)};
export function material(x,y,z,n){const c=prep(x,y,z,.3);const[air,wood,bone,rock,sh]=parts(x,y,z,c);const lob=Math.hypot(x,z)<9.5&&z>-9.5&&x<9.5,forest=z<-24;
 const w=[0,0,0,0];const E=d=>Math.exp(-Math.max(d,0)*14);const up=n[1];let wd=E(wood),wb=E(bone),wr=E(rock),wsh=sh<.05?2.2:0,wa=E(air);let tint=[1,1,1],g=.10;
 if(lob){w[0]+=wa*ss(.75,.35,up)*1.1+wd;w[1]+=wa*ss(.35,.8,up)*ss(2,.6,y)}
 else if(forest){const wallW=ss(.8,.45,up)*ss(-.2,.9,y-groundH(x,z))+(y>2.5?1:0);w[1]+=wa*(1-clamp(wallW,0,1));w[2]+=wa*clamp(wallW,0,1);w[0]+=wd}
 else{const m=x>8?ss(16.5,18.2,x):0;w[0]+=wa*(1-m)*ss(.8,.3,up)*.9+wd;w[1]+=wa*(1-m)*ss(.3,.75,up);w[2]+=wa*m}
 w[2]+=wr*1.2;w[3]+=wb*1.5+wsh;const s=w[0]+w[1]+w[2]+w[3]||1;for(let i=0;i<4;i++)w[i]/=s;
 const v=fbm(x*.5,y*.5,z*.5,3);tint=tint.map(q=>q*(1+v*.28));
 if(sh<.05){const t=fbm(x*3,y*3,z*3,2);tint=lob?[1.02+t*.1,.62+t*.12,.38]:[.72,.80+t*.1,.50];if(up<-.2)tint=[1.05,.92,.72]}
 else{ // moss / rot creeping on upward + damp faces
  const ms=ss(.05,.5,fbm(x*.7+4,y*.35,z*.7,4)+up*.32-.12)*(w[0]+w[2]*.7);const mc=lob?[.72,.86,.42]:[.52,.86,.62];tint=tint.map((q,i)=>mix(q,q*mc[i]*1.05,ms));
  // gutter-red seepage under the drains + down some bark
  const sp=ss(.36,.6,noise(x*.9+20,y*.12,z*.9))*.75*(1-Math.abs(up))*(w[0]*.7+w[2]);tint=[tint[0]*mix(1,1.05,sp),tint[1]*mix(1,.42,sp),tint[2]*mix(1,.36,sp)];g+=sp*.5}
 if(forest&&w[1]>.3){const a=ss(-.15,.45,fbm(x*.16+9,1,z*.16,3)),b=ss(.05,.5,fbm(x*.33,4,z*.33+7,3));tint=tint.map((q,i)=>q*mix(1,[.50,.66,.50][i],a));tint=tint.map((q,i)=>q*mix(1,[.62,.50,.46][i],b));g+=b*.35;}
 if(forest&&w[1]>.5){const gx=Math.abs(x-9*Math.sin((z+62)*.085)-7);const m=ss(1.7,.7,gx);tint=tint.map(q=>q*mix(1,.62,m));g+=m*.75}
 if(w[1]>.4&&!forest)g+=.15;let ax=0;if(wd>.25){let bd=9;for(const p of c.L)if(p.g===0){const[d,t]=segd(x,y,z,p.a,p.b);const q=d-(p.ra+(p.rb-p.ra)*t);if(q<bd){bd=q;const dx=Math.abs(p.b[0]-p.a[0]),dy=Math.abs(p.b[1]-p.a[1]),dz=Math.abs(p.b[2]-p.a[2]);ax=dy>Math.max(dx,dz)*.9?0:dx>dz?1:2}}}
 return{w,t:tint.map(q=>clamp(q,0,1.3)),g:clamp(g,0,1),ax}}
export function buildOrganic(h=.12){const m=surfaceNets(field,[-45.5,-2.4,-108],[45.5,16.2,10],h,prep);
 // drop unseen outer skin
 const{pos,idx}=m,out=[];for(let i=0;i<idx.length;i+=3){let x=0,y=0,z=0;for(let k=0;k<3;k++){const a=idx[i+k]*3;x+=pos[a]/3;y+=pos[a+1]/3;z+=pos[a+2]/3}if(z>-20&&x>24.12)continue;if(z<-20){const b=boundary(x,z);if(y>11&&b<-3)continue;if(b<-4&&y<11&&pathd(pathF,x,y,z)[0]>3.2&&!drains.some(d=>segd(x,y,z,d.a,d.b)[0]<2.2))continue}if(y>15.9)continue;out.push(idx[i],idx[i+1],idx[i+2])}m.idx=out;return m}
