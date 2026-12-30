const MO=KIND==='ape'||KIND==='rot'?null:await import('/bigmoneyyt.github.io/gutswing/r/4/js/monster.js'); if(MO) await MO.loadMonster();
const mk=o=>{ if(MO) return MO.createMonsterBody(KIND,o); const a=APE.createApe({color:0xa8461c,...o}); if(KIND==='rot')a.setInfected(true); return a; };
const s=mkscene(DARK); const out=[]; const a=mk({local:true}); s.add(a.group);
const fp=(p,pitch,hy=1.05,g=null,yaw=0)=>{ setPose(a,p,{pitch,hy,ground:g,yaw}); const c=new THREE.PerspectiveCamera(88,1,.05,100); c.position.set(0,hy,0); c.rotation.set(pitch*Math.PI/180,yaw*Math.PI/180,0,'YXZ'); c.updateMatrixWorld(); out.push(shoot(s,c,480,480)); };
fp('front',-14); fp('backs',-12); fp('palms',-12); fp('fists',-26); fp('point',-24); fp('stand',-45,.72,.72); fp('stand',-88,.72,.72); fp('low',-60,.49,.49);
if(KIND==='ape'||KIND==='choir'){a.sever('right'); fp('front',-24); a.regrow('right');} return out;
