const s=mkscene(); const a=APE.createApe({color:0xa8461c,local:true}); s.add(a.group); const b=APE.createApe({color:0xa8461c}); const out=[];
const fp=(p,pitch,yaw=0,f,fov=80,w=700)=>{ setPose(a,p,{pitch,yaw,f}); const c=new THREE.PerspectiveCamera(fov,1,.05,100); c.position.set(0,1.05,0); c.rotation.set(pitch*Math.PI/180,yaw*Math.PI/180,0,'YXZ'); c.updateMatrixWorld(); out.push(shoot(s,c,w,w)); };
fp('palms',-18,0,null,45); fp('backs',-18,0,null,45); fp('fists',-24,0,null,50); fp('point',-20,0,null,50); fp('idle',-66); fp('idle',-88); 
s.remove(a.group); s.add(b.group); setPose(b,'idle'); setPose(b,'idle'); out.push(shoot(s,cam([.5,1.1,-1.1],[0,.98,0],32),700,700)); out.push(shoot(s,cam([.3,.75,-2.2],[0,.55,0],35),700,700)); out.push(shoot(s,cam([-.8,1.2,1.3],[0,.75,0],40),700,700));
return out;
