// usage: node-free scene; KIND, DARK set by the caller
const MO=KIND==='ape'||KIND==='rot'?null:await import('/bigmoneyyt.github.io/gutswing/r/4/js/monster.js'); if(MO) await MO.loadMonster();
const mk=o=>{ if(MO) return MO.createMonsterBody(KIND,o); const a=APE.createApe({color:0xa8461c,...o}); if(KIND==='rot')a.setInfected(true); return a; };
const s=mkscene(DARK); const out=[]; const W=480,H=480;
const wall=new THREE.Mesh(new THREE.BoxGeometry(4,4,.2),new THREE.MeshStandardMaterial({color:DARK?0x3a372f:0x5d5a50,roughness:.95})); wall.position.set(0,1.5,-.62);
const b=mk({}); s.add(b.group);
const go=(p,c,t,f,o={},w)=>{ b.setMouth(o.m||0); if(w)s.add(wall); setPose(b,p,o); b.state.want=o.lod??0; setPose(b,p,o); b.state.want=o.lod??0; out.push(shoot(s,cam(c,t,f),W,H)); s.remove(wall); };
const hy=.72,T=[0,.52,-.03],o={hy,ground:hy};
go('stand',[0,.72,-2.3],T,34,o); go('stand',[1.55,.95,-1.6],T,34,o); go('stand',[2.3,.65,0],T,34,o); go('stand',[-1.3,1.0,1.8],T,34,o); go('stand',[0,.9,2.3],T,34,o);
go('dash',[2.0,.8,-1.2],T,38,o); go('climb',[1.5,1.6,1.7],[0,1.1,-.2],40,{},1); go('up',[.8,1.0,-2.7],[0,1.15,0],40,{});
go('low',[1.3,.7,-1.5],[0,.3,-.05],36,{hy:.49,ground:.49}); go('low',[-1.3,.35,1.5],[0,.3,0],36,{hy:.49,ground:.49}); go('stand',[.45,.95,-1.0],[0,.70,-.03],36,{...o,m:MO?1:0}); go('stand',[.9,.15,-1.6],T,36,{...o,m:MO?1:0});
return out;
