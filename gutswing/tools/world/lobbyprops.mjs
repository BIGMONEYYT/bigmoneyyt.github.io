import {V,mix,ss,noise,rng} from './lib.mjs';import * as O from './organic.mjs';import {lamp} from './lights.mjs';import {WOOD,PAINT,CLOTH,MEAT,BONE,BARK,ROCK,T,EMI,SKULL,HAUNCH,RUBBLE,put,MUSH,shelf,lantern,rope,plank,J} from './props.mjs';
export function build(S,info){const R=rng(31);const fl=(x,z)=>noise(x*.35,1,z*.35)*.12+noise(x*1.1,3,z*1.1)*.035;const glows=info.glows??=[];const dec=info.decals??=[];
 for(const s of O.shelves)shelf(S,s,s.r>.59&&Math.hypot(s.c[0],s.c[2])<9,R);
 // ---- THE CHOP SHOP (angle ~ 214 deg), local +z faces the room
 const C=[-5.15,0,-3.45],yaw=Math.atan2(-C[0],-C[2]);const B=S.at({p:[C[0],fl(C[0],C[2]),C[2]],yaw});const loc=p=>B.tp(p);
 const DW=T(WOOD,[.74,.60,.50]);for(let i=0;i<9;i++){const x=-1.42+i*.355;B.at({p:[x,.43,.36+noise(i,1,2)*.02],roll:noise(i*3,2,1)*.03}).rbox(.335,.86+noise(i*5,1,1)*.05,.05,.016,T(DW,J(DW.t,R,.8,.4)),{seg:.45,bs:1})}
 for(const x of[-1.62,1.62]){B.at({p:[x,.45,0],pitch:Math.PI/2}).rbox(.09,.7,.92,.02,DW,{seg:.45});B.tube([[x,-.1,.42],[x+.02,.9,.42],[x-.03,1.9,.40],[x,2.75,.34]],[.085,.07,.065,.06],7,T(BARK,[.9,.85,.8],{c:1}),{sub:3})}
 B.at({p:[0,.93,.02]}).rbox(3.5,.13,.98,.045,T(WOOD,[.95,.76,.58],{g:.35}),{seg:.35,bs:2,warp:p=>[p[0],p[1]+noise(p[0]*1.7,3,p[2]*2)*.02-(p[1]>.03?.03*Math.exp(-((p[0]+.6)**2+p[2]**2)*9):0),p[2]+noise(p[0]*2,1,1)*.03]});
 // block, cleaver, sausages, slabs
 const blk=B.at({p:[-.72,1.0,.08]});blk.lathe([[.0001,.17],[.23,.168],[.262,.15],[.275,.10],[.27,0]].reverse(),16,T(WOOD,[.92,.62,.48],{g:.5}));const cl=B.at({p:[-.66,1.30,.06],yaw:.5,roll:-.35});cl.rbox(.012,.17,.30,.005,T(PAINT,[.85,.88,.9],{g:1}),{seg:.2,bs:1});cl.tube([[0,.05,.15],[0,.06,.24],[0,.045,.36]],[.02,.024,.02],6,DW,{sub:2});
 B.at({p:[-.86,1.21,.14],pitch:1.5,s:.55,yaw:.6}).raw(HAUNCH.P,HAUNCH.N,HAUNCH.I,MEAT);B.at({p:[.55,1.06,.12],pitch:1.45,yaw:-1.1,s:.8}).raw(HAUNCH.P,HAUNCH.N,HAUNCH.I,T(MEAT,[.95,.8,.8]));
 {const p=[];for(let i=0;i<=30;i++){const t=i/30;p.push([.85+Math.sin(t*9)*.22+t*.25,1.03+(t>.75?-(t-.75)*2.6:0),.1+Math.cos(t*9)*.16+t*.38])}B.tube(p,.034,6,T(MEAT,[.85,.62,.55]),{shape:(a,b)=>.55+.5*Math.abs(Math.sin(b*Math.PI*11))})}
 // hanging rail + carcasses
 B.tube([[-1.62,2.18,.38],[0,2.12,.40],[1.62,2.18,.38]],.024,6,T(PAINT,[.55,.42,.36],{g:.6}),{sub:4});
 const hook=(x,y)=>B.tube([[x,2.15,.40],[x,2.02,.40],[x+.035,1.97,.42],[x+.02,1.93,.45],[x-.02,1.95,.45]],.009,4,T(PAINT,[.7,.66,.62],{c:0}),{sub:2,open:true});
 for(const[x,s,q]of[[-1.18,.95,.4],[.98,.8,2.2]]){hook(x);const H=B.at({p:[x,1.84,.43],yaw:q,s});put(H,HAUNCH,MEAT)}
 {hook(1.33);const K=B.at({p:[1.32,1.93,.44],yaw:.25});K.tube([[0,0,-.02],[.01,-.25,-.05],[0,-.5,-.02],[-.02,-.66,.02]],[.03,.035,.03,.02],6,T(BONE,[1,.8,.7]),{sub:2});for(let i=0;i<6;i++)for(const s of[-1,1]){const y=-.06-i*.095,w=.13+.05*Math.sin(i*.6);K.tube([[0,y,-.04],[s*w*.8,y-.02,-.03],[s*w,y-.07,.07],[s*w*.5,y-.12,.14]],[.013,.013,.012,.009],4,T(BONE,[1,.86,.76]),{sub:2,open:true})}K.grid((u,v)=>{const a=(u-.5)*3.6;return[Math.sin(a)*.115,-.05-v*.5,-Math.cos(a)*.055+.02+noise(u*6,v*6,1)*.02]},8,5,T(MEAT,[.9,.75,.7],{c:0}),{two:true})}
 // hide awning
 B.grid((u,v)=>{const x=(u-.5)*3.9,z=-.55+v*1.75;return[x,2.86-v*.52-.10*Math.sin(u*Math.PI*5)*Math.sin(u*Math.PI*5)*v+noise(x*1.3,z,2)*.06,z+.0+noise(x*2,5,1)*.08*v]},22,6,T(CLOTH,[1,1,1],{f:(p,n)=>{const q=Math.sin((p[0]*Math.cos(yaw)-p[2]*Math.sin(yaw))*7.5);return{t:q>0?[.62,.13,.09]:[.84,.74,.58]}}}),{two:true});
 // sign boards
 const sb=B.at({p:[0,2.62,1.02],pitch:.10,roll:.02});for(let i=0;i<3;i++)plank(sb.at({p:[noise(i,3,3)*.1,(i-1)*.185,0],roll:noise(i*2,1,1)*.02}),2.35+noise(i,9,1)*.2,.175,.045,T(WOOD,[.62,.50,.42]),i+1);dec.push({id:'chop',p:sb.tp([0,0,.036]),n:sb.tn([0,0,1]),u:sb.tn([0,1,0]),w:2.1,h:.525});for(const x of[-.95,.95])rope(B,[x,2.88,1.0],[x*1.1,3.7,.4],-.05,.016);
 const os=B.at({p:[.12,1.42,.50],roll:-.09});plank(os,1.5,.30,.035,T(CLOTH,[.95,.74,.48],{c:1}),7);dec.push({id:'soon',p:os.tp([0,0,.026]),n:os.tn([0,0,1]),u:os.tn([0,1,0]),w:1.16,h:.29});for(const x of[-.66,.66])rope(B,V.add([.12,1.42,.50],[x,.12-x*.09,0]),[x*2.4,2.0,.42],.02,.012);
 // back wall boards behind counter
 for(let i=0;i<10;i++)B.at({p:[-1.7+i*.375,1.25,-1.02+noise(i,4,4)*.06],roll:noise(i*7,1,1)*.05}).rbox(.36,2.9+noise(i*3,3,1)*.5,.05,.015,T(WOOD,J([.5,.42,.38],R,.8,.4)),{seg:.5,bs:1});
 {const l=loc([.1,2.35,-.1]);lantern(S,l,loc([.1,3.3,-.2]),{c:[1,.24,.12],i:4.2,r:6});glows.push([...l,1,.2,.1,1.1,0])}
 // barrel + crate
 const barrel=(p,s,t,ti=0)=>{const Q=S.at({p,s,roll:ti});Q.lathe([[.0001,0],[.24,0],[.27,.12],[.305,.42],[.27,.74],[.24,.86],[.225,.86],[.22,.80],[.0001,.79]],16,T(WOOD,t));for(const y of[.12,.30,.56,.74])Q.lathe([[.28+.03*Math.sin(y/.86*3.14),y-.022],[.287+.03*Math.sin(y/.86*3.14),y],[.28+.03*Math.sin(y/.86*3.14),y+.022]],16,T(PAINT,[.4,.3,.25],{c:0}))};
 const crate=(p,yw,s,t)=>{const Q=S.at({p,yaw:yw,s});for(let f=0;f<4;f++)for(let i=0;i<3;i++)Q.at({yaw:f*Math.PI/2}).at({p:[0,.13+i*.235,.35],roll:noise(i+f*3,3,1)*.03}).rbox(.70,.215,.035,.01,T(WOOD,J(t,R,.8,.4)),{seg:.5,bs:1});for(let f=0;f<4;f++)Q.at({yaw:f*Math.PI/2+Math.PI/4}).at({p:[0,.36,.485]}).rbox(.07,.74,.07,.015,T(WOOD,t),{bs:1});for(let i=0;i<4;i++)Q.at({p:[-.27+i*.18,.735,0]}).rbox(.165,.035,.74,.01,T(WOOD,J(t,R,.8,.4)),{seg:.5,bs:1})};
 {const b=loc([2.15,0,.2]);barrel([b[0],fl(b[0],b[2])-.03,b[2]],1,[.8,.62,.48],.03);const c=loc([-2.2,0,.15]);crate([c[0],fl(c[0],c[2])-.02,c[2]],yaw+.3,1,[.85,.68,.5]);crate([4.4,fl(4.4,4.7)-.02,4.7],.5,1.1,[.8,.62,.45]);crate([5.35,fl(5.4,3.9),3.95],1.2,.9,[.72,.6,.5]);crate([4.75,fl(4.4,4.7)+.79,4.4],.95,.8,[.9,.66,.44]);barrel([3.4,fl(3.4,5.6)-.03,5.7],1.05,[.7,.55,.45])}
 // ---- terminal stump
 const tp=info.terminal={pos:[-2.05,0,1.35],yaw:0};{const d=Math.atan2(0-tp.pos[0],3.2-tp.pos[2]);tp.yaw=d;const y=fl(tp.pos[0],tp.pos[2]);tp.pos[1]=.36;const Q=S.at({p:[tp.pos[0],0,tp.pos[2]],yaw:d});
  const sh=a=>1+.07*Math.sin(a*3+1)+.045*Math.sin(a*7)+.03*Math.sin(a*13);const rows=[[.78,-.12],[.60,.02],[.50,.14],[.46,.22],[.45,.30],[.452,.345],[.43,.36]];Q.grid((u,v)=>{const a=-u*6.28318,k=Math.round(v*6),[r,h]=rows[k];const q=r*(1+(sh(a)-1)*(k<3?1.9:1));return[Math.cos(a)*q,h,Math.sin(a)*q*.92]},36,6,T(BARK,[.95,.9,.85],{c:1}),{wrap:true});Q.grid((u,v)=>{const a=-u*6.28318,r=(1-v)*.43*sh(a);return[Math.cos(a)*r,.36,Math.sin(a)*r*.92]},36,4,T(WOOD,[1,.8,.6],{f:(p,n)=>{const r=Math.hypot(p[0]-tp.pos[0],p[2]-tp.pos[2]);return{t:[1.05,.80,.56].map(q=>q*(.8+.3*Math.sin(r*70)))}}}),{pole:false});
  // collider proxy for the CRT + keyboard (visual mesh lives in terminal.js)
  Q.at({p:[0,.36+.30,-.17]}).rbox(.58,.56,.44,.05,T(PAINT,[1,1,1],{c:2}));}
 // ---- plank platforms slung on ropes
 const platform=(x,y,z,yw,w,d,ti,anch)=>{const Q=S.at({p:[x,y,z],yaw:yw,roll:ti});const n=Math.round(d/.24);for(let i=0;i<n;i++)plank(Q.at({p:[noise(i+x,1,1)*.12,noise(i*3+x,2,1)*.012,(i-(n-1)/2)*.243],yaw:noise(i*2,x,1)*.03}),w+noise(i*5+x,1,3)*.25,.06,.225,T(WOOD,J([.86,.68,.5],R,.75,.45)),i+x);for(const s of[-1,1])Q.tube([[s*w*.36,-.075,-d*.56],[s*w*.35,-.085,0],[s*w*.36,-.075,d*.56]],.055,6,T(BARK,[.8,.75,.7],{ax:2}),{sub:2});for(const[sx,sz]of[[-1,-1],[1,-1],[1,1],[-1,1]]){const a=Q.tp([sx*w*.36,-.06,sz*d*.5]);rope(S,a,[a[0]+(anch[0]-a[0])*.55,anch[1],a[2]+(anch[2]-a[2])*.55],.0,.022)}};
 platform(3.9,2.25,-3.5,.75,1.9,1.5,.02,[4.2,6.4,-3.8]);platform(-4.1,4.15,3.4,-.85,1.8,1.45,-.03,[-4.2,9.0,3.3]);platform(1.6,5.9,3.9,.35,1.7,1.4,.02,[1.8,10.5,3.6]);platform(-2.3,8.1,-2.6,.9,1.6,1.3,-.02,[-2.2,12.2,-2.5]);
 // vines for climbing
 for(const[x,z,y0,y1]of[[1.9,-5.2,.7,5.2],[-1.0,4.9,1.0,6.8],[5.6,1.9,1.3,6.6],[-2.9,-.6,3.0,8.6]]){const p=[];for(let i=0;i<=8;i++){const t=i/8;p.push([x+noise(t*3+x,1,1)*.25*(1-t*.5),mix(y0,y1,t),z+noise(1,t*3+z,1)*.25*(1-t*.5)])}S.tube(p,p.map((_,i)=>.05+.012*Math.sin(i*2.4)),7,T(BARK,[.85,.95,.62],{c:1}),{sub:3})}
 // ---- hanging bones, skulls, lanterns
 const femur=(Q,L,r)=>Q.tube([[0,0,0],[.004,-L*.08,0],[.0,-L*.5,.012],[-.004,-L*.92,0],[0,-L,0]],[r*1.55,r*1.25,r*.8,r*1.25,r*1.6],6,T(BONE,[1,.95,.85],{c:0}),{sub:2});
 const chime=(x,y,z,top)=>{S.at({p:[x,y,z]}).lathe([[.17,-.012],[.19,0],[.17,.012],[.155,0],[.17,-.012]],12,T(WOOD,[.7,.55,.4],{c:0}));for(let i=0;i<3;i++){const a=i*2.09;rope(S,[x+Math.cos(a)*.17,y,z+Math.sin(a)*.17],[x,y+.4,z],0,.007)}rope(S,[x,y+.4,z],[x,top,z],0,.011);for(let i=0;i<5;i++){const a=i*1.256+.4,l=.18+R()*.35;const p=[x+Math.cos(a)*.16,y,z+Math.sin(a)*.16];rope(S,p,[p[0],y-l,p[2]],0,.005);if(i===2)put(S.at({p:[p[0],y-l-.17,p[2]],yaw:R()*6,s:.72}),SKULL,T(BONE,[1,.94,.82],{c:0}));else femur(S.at({p:[p[0],y-l,p[2]],yaw:R()*6,roll:(R()-.5)*.12}),.22+R()*.16,.021)}};
 chime(2.7,3.7,-.8,7.2);chime(-2.6,3.3,-4.6,7.0);chime(-.2,6.6,1.9,10.2);chime(4.4,5.5,2.4,8.2);chime(-5.2,6.0,.6,9);
 for(const[p,t,i,r]of[[[2.1,3.05,-5.3],6.6,4.2,9],[[5.1,3.3,3.1],7,4.2,9],[[-3.4,3.4,4.8],7.2,4.4,9],[[-.9,5.0,-1.0],9.8,3.8,9.5],[[3.6,7.7,-1.8],10.6,3.4,9],[[-4.2,9.0,-.4],11.5,3.2,8.5]]){lantern(S,p,[p[0],t,p[2]],{i:i*1.35,r});glows.push([...p,1,.58,.24,1.0,R()*9])}
 lamp([0,14.6,0],[2.4,3.5,4.6],19,{k:.012,d:[0,-1,0],c0:.72,c1:.97,s:.1,j:1.6});
 lamp([5.0,1.7,-15],[.28,.40,.62],9,{k:.2,j:.4});lamp([.8,1.8,-21],[.45,.6,.8],8,{k:.2,j:.4});lamp([0,1.8,-26],[.5,.66,.85],9,{k:.2,j:.4});
 for(const p of[[12.6,2.25,4.3],[17.6,2.35,5.4],[21.2,2.35,.9]]){const Q=S.at({p,yaw:p[0]*2});Q.lathe([[.0001,.09],[.10,.07],[.12,0],[.09,-.02]].reverse(),10,T(PAINT,[.4,.5,.4],{c:0}));Q.lathe([[.0001,-.09],[.05,-.075],[.075,-.02],[.075,0]],8,EMI([.55,1,.42],2.4));lamp([p[0],p[1]-.2,p[2]],[.36,.70,.29],7,{s:.35});glows.push([p[0],p[1]-.05,p[2],.5,1,.35,.8,3+R()*9]);rope(S,V.add(p,[0,.07,0]),V.add(p,[0,.9,0]),0,.012)}
 // ---- tunnel signs
 const sign=(p,yw,id,rusty)=>{const Q=S.at({p,yaw:yw,roll:rusty?.03:-.025});if(rusty){Q.rbox(2.35,.52,.05,.02,T(PAINT,[.42,.55,.40],{g:.45}),{seg:.35});for(const x of[-1.05,1.05])for(const y of[-.18,.18])Q.at({p:[x,y,.03],pitch:Math.PI/2}).lathe([[.0001,.018],[.016,.014],[.022,0]].reverse(),6,T(PAINT,[.4,.3,.25],{c:0}))}else for(let i=0;i<3;i++)plank(Q.at({p:[noise(i,8,3)*.12,(i-1)*.19,0],roll:noise(i*2,6,1)*.03}),2.5+noise(i,7,1)*.3,.18,.05,T(WOOD,[.75,.60,.48]),i+11);dec.push({id,p:Q.tp([0,0,.038]),n:Q.tn([0,0,1]),u:Q.tn([0,1,0]),w:2.1,h:.42});for(const x of[-.95,.95])rope(S,Q.tp([x,.25,0]),V.add(Q.tp([x*1.05,1.5,-1.3]),[0,0,0]),0,.02)};
 sign([0,3.38,-5.75],0,'gutterwood',false);sign([5.75,3.38,0],-Math.PI/2,'wardnine',true);
 put(S.at({p:[0,3.95,-5.80],s:1.7}),SKULL,T(BONE,[1,.95,.84]));for(const s of[-1,1]){femur(S.at({p:[s*1.62,4.0,-5.70],roll:s*2.3}),.75,.035)}
 // floor dressing: mushrooms, chips, bones, moss stones
 for(let i=0;i<46;i++){const a=R()*6.283,r=5.6+R()*1.7;if(Math.abs(Math.sin((a-4.712)/2))<.2||Math.abs(Math.sin(a/2))<.2)continue;const x=Math.cos(a)*r,z=Math.sin(a)*r;MUSH(S,x,fl(x,z),z,.8+R()*1.1,R);if(R()<.6)MUSH(S,x+.11,fl(x,z),z+.07,.6+R()*.5,R)}
 for(let i=0;i<22;i++){const a=R()*6.283,r=2.5+R()*4.4,x=Math.cos(a)*r,z=Math.sin(a)*r;if(Math.hypot(x,z-3.2)<1.2)continue;if(R()<.45)femur(S.at({p:[x,fl(x,z)+.03,z],yaw:R()*6,roll:1.5}),.2+R()*.16,.02);else put(S.at({p:[x,fl(x,z)+.02,z],yaw:R()*6,s:.12+R()*.16}),RUBBLE[i%3],T(ROCK,[.8,.75,.65],{c:0}))}
 // a mattress nest + tyre swing
 {const Q=S.at({p:[1.7,fl(1.8,5.6)+.13,5.9],yaw:.4,roll:.03});Q.rbox(1.0,.2,1.75,.08,T(CLOTH,[.82,.76,.66]),{seg:.25,bs:2,warp:p=>[p[0],p[1]+noise(p[0]*3,1,p[2]*3)*.05-(p[1]>0?.05*Math.exp(-(p[0]**2+p[2]**2)*4):0),p[2]]});}
 {const c=[-1.0,1.55,-3.1],Q=S.at({p:c,yaw:.8});Q.grid((u,v)=>{const a=u*6.28318,b=-v*6.28318,q=.33+Math.cos(b)*.12*(Math.cos(b)<0?.7:1);return[Math.cos(a)*q,Math.sin(a)*q,Math.sin(b)*.115]},22,9,T(PAINT,[.10,.10,.10],{g:.25}));rope(S,[c[0],c[1]+.42,c[2]],[c[0]+.1,6.3,c[2]+.2],0,.025,T(WOOD,[.8,.66,.45],{c:1}))}
 info.skyhole=[0,14.7,0];
}
