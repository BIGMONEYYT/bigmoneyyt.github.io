// black shapes at 30 m (long lens crop below, true size above)
const MO=await import('/bigmoneyyt.github.io/gutswing/r/4/js/monster.js'); await MO.loadMonster(); const s=new THREE.Scene(); s.background=new THREE.Color(0x9aa5a0); const out=[]; const blk=new THREE.MeshBasicMaterial({color:0});
const all=['choirmaw','knucklewright','tallow'].map(k=>MO.createMonsterBody(k)); all.push(APE.createApe({color:0xa8461c}));
const g=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshBasicMaterial({color:0x6e7872})); g.rotation.x=-Math.PI/2; s.add(g);
for(const [fov,w] of [[60,480],[3.2,480]]) for(const b of all){ s.add(b.group); for(const o of [{hy:.72,ground:.72}]){ setPose(b,'dash',{...o,yaw:25}); b.state.want=2; setPose(b,'dash',{...o,yaw:25}); b.mesh.onBeforeRender=()=>{}; const m=b.mesh.material; b.mesh.material=new THREE.MeshBasicMaterial({color:0}); out.push(shoot(s,cam([0,1.4,-30],[0,.62,0],fov),w,360)); b.mesh.material=m; } s.remove(b.group); }
return out;
