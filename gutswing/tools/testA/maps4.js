async()=>{const g=__gut,V=g.THREE.Vector3,T=g.THREE,W=g.world,{Locomotion,Collider,Hit}=await import('/gutswing/r/4/js/locomotion.js'),D=1/72,hit=new Hit(),UP=new V(0,1,0),out=[];
 const sm=x=>x*x*(3-2*x),cyc=(t,T0,ph)=>((t/T0+ph)%1+1)%1;const stroke=(u,duty,A,B,l)=>{const k=u<duty?u/duty:1-sm((u-duty)/(1-duty)),h=u<duty?0:Math.sin(Math.PI*(u-duty)/(1-duty));return A.map((a,i)=>a+(B[i]-a)*k+(l[i]||0)*h)};
 const run=(T0,duty,fx,dep,lift)=>(t,s)=>stroke(cyc(t,T0,s>0?.5:0),duty,[.26*s,-dep,-fx],[.24*s,-dep-.02,fx*.9],[.05*s,lift,0]);
 const flatG=new T.BoxGeometry(400,2,400,40,1,40);flatG.translate(0,-1,0);const flat=new Collider(flatG);
 const wallG=(()=>{const a=new T.BoxGeometry(60,2,60,6,1,6);a.translate(0,-1,0);const b=new T.BoxGeometry(12,40,1,6,20,1);b.translate(0,20,-1);const p=[...a.attributes.position.array,...b.attributes.position.array],o=a.attributes.position.count,ix=[...a.index.array,...[...b.index.array].map(i=>i+o)];const m=new T.BufferGeometry();m.setAttribute('position',new T.Float32BufferAttribute(p,3));m.setIndex(ix);return new Collider(m)})();
 const mk=(col,head,yaw,arms0)=>{const l=new Locomotion(col);l.localHead.set(0,1.5,0);for(const s of [-1,1])(s<0?l.left:l.right).local.set(...arms0(s)).add(l.localHead);l.teleport(head,yaw);return l};
 // straight runs from every spawn in many directions: metres covered before anything is within 1 m ahead
 const goRun=(col,head,yaw,arms,N)=>{const l=mk(col,head,yaw,s=>[.4*s,.1,-.1]);for(let i=0;i<30;i++)l.step(D);const p0=l.head.clone();for(let i=0;i<N;i++){const t=i*D;for(const s of [-1,1]){const a=arms(t,s),w=Math.min(1,t/.2);(s<0?l.left:l.right).local.set(.4*s+(a[0]-.4*s)*w,1.5+.1+(a[1]-.1)*w,-.1+(a[2]+.1)*w);}l.step(D);}const d=l.head.clone().sub(p0);return {d:Math.hypot(d.x,d.z),y:d.y}};
 const med=a=>{a=[...a].sort((x,y)=>x-y);return a[a.length>>1]};
 for(const [name,arms] of [['ordinary run',run(.62,.42,.42,.56,.32)],['fast run',run(.4,.45,.55,.6,.34)]]){
  const N=Math.round(72*1.6),ref=goRun(flat,new V(0,.62,0),0,arms,N).d;
  for(const area of ['lobby','forest','ward']){const nodes=W.nav.nodes.filter(n=>n.area===area&&n.n.y>.97),r=[];let tried=0;
   for(let k=0;k<4000&&r.length<60;k++){const n=nodes[(Math.random()*nodes.length)|0],yaw=Math.random()*6.28,f=new V(-Math.sin(yaw),0,-Math.cos(yaw)),h=n.p.clone();h.y+=.62;
    if(g.collider.sphereCast(h,.3,f,ref+.8,hit))continue;let ok=true,sl=0;for(let d=0;d<=ref+.6;d+=.4){const q=h.clone().addScaledVector(f,d);q.y+=.1;if(!g.collider.rayCast(q,new V(0,-1,0),1.0,hit)||Math.abs(q.y-hit.distance-n.p.y)>.10||hit.normal.y<.97){ok=false;break}}if(!ok)continue;tried++;r.push(goRun(g.collider,h,yaw,arms,N).d/ref*100);}
   out.push([name,area,'n='+r.length,'median '+(r.length?med(r).toFixed(1):'-')+'% of ideal floor','range '+(r.length?Math.min(...r).toFixed(1)+'..'+Math.max(...r).toFixed(1):'')].join(' '));}}
 // run-up and flat wall climb with alternating hands
 const climb=(col,face,n)=>{const yaw=Math.atan2(n.x,n.z),head=face.clone().addScaledVector(n,.6);const l=mk(col,head,yaw,s=>[.22*s,.1,-.2]);l.velocity.copy(n).multiplyScalar(-1.5);l.velocity.y=2.5;const y0=l.head.y;let top=y0;const rel=new V();
  for(let i=0;i<72*2;i++){const t=i*D;rel.subVectors(l.head,face);const dist=rel.dot(n)+l.velocity.dot(n)*D;for(const s of [-1,1]){const u=cyc(t,.5,s>0?.5:0),z=-(dist-.0465);const o=u<.5?[.22*s,.45-2*u,z]:[.22*s,-.55+(u-.5)*2,z+.0035+.25*Math.sin(Math.PI*(u-.5)*2)];(s<0?l.left:l.right).local.set(o[0],1.5+o[1],Math.max(-1,o[2]));}l.step(D);top=Math.max(top,l.head.y);}return top-y0};
 const ideal=climb(wallG,new V(0,.9,-.5),new V(0,0,1));
 for(const area of ['lobby','forest','ward']){const nodes=W.nav.nodes.filter(n=>n.area===area&&n.n.y>.97),r=[];
  for(let k=0;k<6000&&r.length<40;k++){const n=nodes[(Math.random()*nodes.length)|0];if(!n)break;const yw=Math.random()*6.28,o0=n.p.clone();o0.y+=.9;if(!g.collider.rayCast(o0,new V(Math.sin(yw),0,Math.cos(yw)),4,hit)||Math.abs(hit.normal.y)>.12)continue;const nn=hit.normal.clone().setY(0).normalize(),face=hit.point.clone(),side=new V(nn.z,0,-nn.x);let ok=true;
   for(const sx of [-.35,0,.35])for(let y=0;y<=2.7&&ok;y+=.3){const q=face.clone().addScaledVector(nn,.5).addScaledVector(side,sx);q.y+=y;if(!g.collider.rayCast(q,nn.clone().negate(),.7,hit)||Math.abs(hit.distance-.5)>.04)ok=false;}
   if(ok){const h=face.clone().addScaledVector(nn,.45);if(g.collider.sphereCast(h,0.2,UP,3.0,hit))ok=false;}
   if(ok)r.push(climb(g.collider,face,nn)/ideal*100);}
  out.push('flat wall climb '+area+' n='+r.length+' median '+(r.length?med(r).toFixed(1):'-')+'% of ideal ('+ideal.toFixed(2)+' m) range '+(r.length?Math.min(...r).toFixed(1)+'..'+Math.max(...r).toFixed(1):''));}
 // hug-climb real trunks: like a person, look where the trunk's two sides are at hand height on every frame
 const r=[],o=new V();
 const sides=(axis,y,side,nn)=>{const w=[];for(const sg of [-1,1]){o.copy(axis).addScaledVector(side,sg*1.3);o.y=y;if(!g.collider.rayCast(o,side.clone().multiplyScalar(-sg),1.3,hit))return null;w.push(1.3-hit.distance)}return w};
 for(let tr=0;tr<9000&&r.length<30;tr++){const n=W.nav.nodes[(Math.random()*W.nav.nodes.length)|0];if(n.area!=='forest'||Math.abs(n.n.y)>.25)continue;const nn=n.n.clone().setY(0).normalize(),side=new V(nn.z,0,-nn.x);
  let R=.3,ax=null;for(let k=0;k<4;k++){ax=n.p.clone().addScaledVector(nn,-R);const w=sides(ax,n.p.y,side,nn);if(!w){ax=null;break}R=(w[0]+w[1])/2}if(!ax||R<.14||R>.5)continue;
  const h=n.p.clone().addScaledVector(nn,.32),up=new V(0,1,0);if(g.collider.sphereCast(h,.25,up,5,hit))continue; // a clear stretch of trunk above
  const yaw=Math.atan2(nn.x,nn.z),l=mk(g.collider,h,yaw,s=>[.85*s,.4,-.5]);for(const q of [l.left,l.right])l._world(q.local,q.last);const y0=l.head.y;let top=y0,W2=[R,R];const right=new V(1,0,0).applyQuaternion(l.rotation);
  for(let i=0;i<72*3;i++){const t=i*D,u=cyc(t,.7,.78),k=u<.55?0:Math.sin(Math.PI*(u-.55)/.45),y=u<.55?.42-1.0*(u/.55):-.58+1.0*sm((u-.55)/.45);
   // axis follows the trunk: front face straight ahead at hand height
   o.copy(l.head);o.y+=y;if(g.collider.rayCast(o,nn.clone().negate(),1.2,hit)){ax.copy(hit.point).addScaledVector(nn,-R)}const w=sides(ax,l.head.y+y,side,nn);if(w){W2=w;R=Math.min(.5,(w[0]+w[1])/2)}
   for(const s of [-1,1]){const sg=Math.sign(right.dot(side))*s,hw=W2[sg<0?0:1];const c=ax.clone().addScaledVector(side,sg*(hw-.02+.14*k)).addScaledVector(nn,-.05).sub(l.head).applyQuaternion(l.rotation.clone().invert());(s<0?l.left:l.right).local.set(c.x,1.5+y,c.z);}
   l.step(D);top=Math.max(top,l.head.y);}r.push(top-y0);}
 out.push('trunk climb, 3 s (4.1 m on the ideal cylinder): n='+r.length+' median gain '+(r.length?med(r).toFixed(2):'-')+' m, range '+(r.length?Math.min(...r).toFixed(2)+'..'+Math.max(...r).toFixed(2):''));
 out.push('collider triangles '+W.colliderGeometry.index.count/3);return out.join('\n')}
