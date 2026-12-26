const s=mkscene(); const a=APE.createApe({color:0xa8461c,local:true}); const b=APE.createApe({color:0x3d6f8f}); const out=[]; s.add(a.group);
const fp=(p,pitch,o={})=>{setPose(a,p,{pitch,...o});const c=new THREE.PerspectiveCamera(85,1,.05,100);c.position.set(0,o.hy??1.05,0);c.rotation.set(pitch*Math.PI/180,0,0,'YXZ');c.updateMatrixWorld();out.push(shoot(s,c,560,560));};
fp('idle',-60); fp('idle',-88); a.setInfected(true); fp('idle',-88); fp('front',-25); s.remove(a.group); s.add(b.group); b.setInfected(true);
for(const c of [[.6,1.05,-.75],[1.1,1.0,-1.5]]){setPose(b,'idle');b.state.want=0;setPose(b,'idle');out.push(shoot(s,cam(c,[0,c[0]<1?.97:.7,0],38),560,560));} setPose(b,'idle'); b.state.want=2; setPose(b,'idle'); out.push(shoot(s,cam([4,1.6,-8],[0,.7,0],14),560,560)); b.setInfected(false); setPose(b,'run'); b.state.want=2; setPose(b,'run'); out.push(shoot(s,cam([4,1.6,-8],[0,.7,0],14),560,560));
return out;
