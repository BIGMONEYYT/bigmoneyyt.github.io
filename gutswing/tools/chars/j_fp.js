const s=mkscene(); const a=APE.createApe({color:0xa8461c,local:true}); s.add(a.group); const out=[];
const fp=(p,pitch,yaw=0,f,fov=80)=>{ setPose(a,p,{pitch,yaw,f}); const c=new THREE.PerspectiveCamera(fov,1,.05,100); c.position.set(0,1.05,0); c.rotation.set(pitch*Math.PI/180,yaw*Math.PI/180,0,'YXZ'); c.updateMatrixWorld(); out.push(shoot(s,c,560,560)); };
fp('front',-12); fp('palms',-10); fp('backs',-10); fp('fists',-14); fp('point',-14); fp('idle',-60); fp('idle',-88); fp('climb',18); fp('cross',-40); 
return out;
