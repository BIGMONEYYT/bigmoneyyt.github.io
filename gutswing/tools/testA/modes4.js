async([what,secs])=>{const g=__gut,G=g.game,[mode,arg]=what==='LOBBY'?['CASUAL','lobby']:what.split('-'),V=g.THREE.Vector3,L=g.loco,inp=g.input(),dt=1/72,N=secs*72;
 const {Hit}=await import('/gutswing/r/4/js/locomotion.js'),hit=new Hit(),d=new V(); G.start(mode); const sim=()=>G.sim; if(arg==='monster')G.become(['choirmaw','knucklewright','tallow'][Math.random()*3|0]);
 for(let i=0;i<30;i++)g.step(dt);
 const edge=(ax,sg)=>{const gr=G.graph;let b=0,bd=-1e9;gr.perch.forEach((p,i)=>{if(gr.nodes[i].area!=='lobby'||g.world.areaAt(p)!=='lobby'||gr.nodes[i].n.y<.7)return;const v=sg*p[ax];if(v>bd){bd=v;b=i}});return gr.perch[b].clone()}; const fight=/^f/.test(arg||'')&&arg!=='forest'; const spot={forest:[-.3,.7,-31],ward:[32.2,.7,0],ffight:[6,.7,-52],fward:[32.2,.7,0]}[arg]; let swing=1; if(spot)L.teleport(new V(...spot),0);
 const R={what,nan:0,through:0,stump:0,npcWhileMonster:0,bots:0,mons:0,minFirst:99,moods:{},events:{},hurtInStump:0,deaths:0,travel:0,states:{}},st0={...sim().stats},prev=new Map(),wake=new Map(); let vs=0,vn=0,cs=0,cn=0,chaseRuns=[];
 const b0=G.broadcast; G.broadcast=function(k,x,t){R.events[k]=(R.events[k]||0)+1; if(x&&x.v===G.myId){if(k==='burst')R.deaths++; if((k==='hit'||k==='burst')&&g.world.areaAt(L.head)==='lobby')R.hurtInStump++;} return b0.call(this,k,x,t)};
 const taunt=arg==='taunt',hide=arg==='hide'; const idle=arg==='lobby'||fight||hide; const t0=performance.now(); let p0=L.head.clone(); inp.keys.clear();
 for(let i=0;i<N;i++){ if(!idle&&i%50===0){inp.keys.clear();const r=Math.random();if(r<.6)inp.keys.add('KeyW');else if(r<.8)inp.keys.add('KeyE');if(Math.random()<.25)inp.jump=.5;if(Math.random()<.3)inp.hit=.42;inp.yaw+=(Math.random()-.5)*1.6;}
  if(taunt&&i%(72*14)===0){const k=(i/(72*14))%4;L.teleport(k===0?new V(-.3,.7,-31):k===2?new V(32.2,.7,0):k===1?edge('z',-1):edge('x',1),0);}
  if(hide&&i===72*5)L.teleport(new V(0,.72,3.2),0);
  if(spot&&i%360===0&&g.world.areaAt(L.head)==='lobby')L.teleport(new V(...spot),0);
  if(fight&&(swing-=dt)<=0){for(const m of sim().mons)if(m.awake&&!m.dead&&m.pos.distanceTo(L.head)<1.3){swing=.6;if(Math.random()<.65)G.request({target:m.id,side:'right',power:6.5,p:m.pos.toArray(),d:[0,0,-1]});break;}}
  g.step(dt); if(i%8===0)g.present(dt*8); const S=sim(); const mv=L.head.distanceTo(p0); if(mv<1)R.travel+=mv; p0.copy(L.head);
  const npcs=[...S.list.filter(e=>e.isBot),...S.mons]; R.bots=Math.max(R.bots,S.list.filter(e=>e.isBot).length); R.mons=Math.max(R.mons,S.mons.length);
  if(S.list.some(e=>e.mk)&&npcs.length)R.npcWhileMonster++;
  for(const b of npcs){ const on=!b.dead&&!b.escaped&&(!b.npc||b.awake); if(!on){prev.delete(b.id);continue;}
   if(!Number.isFinite(b.pos.x+b.hands.left.pos.x+b.quat.x))R.nan++; if(g.world.areaAt(b.pos)==='lobby')R.stump++;
   const q=prev.get(b.id); if(!q){ if(b.npc)R.minFirst=Math.min(R.minFirst,b.pos.distanceTo(L.head)); prev.set(b.id,{p:b.pos.clone(),c:0,t:0,l:0});continue;}
   d.subVectors(b.pos,q.p);const l=d.length(); if(l<1){ if(l>1e-4&&g.collider.rayCast(q.p,d,l,hit))R.through++; vs+=l;vn+=dt; if(b.npc&&b.mood==='chase'){cs+=l;cn+=dt;} } q.p.copy(b.pos);
   if(b.npc){const dd=b.pos.distanceTo(L.head);if(dd<.75&&!(G.view.mine.flags&4))R.close=(R.close||0)+1;if(dd<1.6)R.near=(R.near||0)+1;}
   if(b.npc)R.moods[b.mood]=(R.moods[b.mood]||0)+1; } }
 G.broadcast=b0; const sec=k=>+(k/72).toFixed(0); for(const k in R.moods)R.moods[k]=sec(R.moods[k]); R.avgSpeed=+(vs/(vn||1)).toFixed(2);R.chaseSpeed=+(cs/(cn||1)).toFixed(2);R.chaseSec=+cn.toFixed(0);R.travel=+R.travel.toFixed(0);R.minFirst=+R.minFirst.toFixed(1);R.ms=+((performance.now()-t0)/N).toFixed(2);
 const s1=sim().stats;R.sim={};for(const k in s1)R.sim[k]=s1[k]-(st0[k]||0); R.phase=sim().phase;R.hud=g.hud.key; return JSON.stringify(R)}
