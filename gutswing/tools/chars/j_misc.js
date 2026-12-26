const s=mkscene(true); const a=APE.createApe({color:0xa8461c,local:true}); s.add(a.group); const b=APE.createApe({color:0x3d6f8f}); const out=[];
const fp=(p,pitch,yaw=0,f,fov=80,w=600)=>{ setPose(a,p,{pitch,yaw,f}); const c=new THREE.PerspectiveCamera(fov,1,.05,100); c.position.set(0,1.05,0); c.rotation.set(pitch*Math.PI/180,yaw*Math.PI/180,0,'YXZ'); c.updateMatrixWorld(); out.push(shoot(s,c,w,w)); };
fp('idle',-70); a.sever('right'); fp('front',-22); a.setBlood(.8); fp('backs',-16,0,null,60); 
s.remove(a.group); s.add(b.group); b.sever('left'); b.setBlood(.6); setPose(b,'front'); setPose(b,'front'); out.push(shoot(s,cam([-1.2,1.1,-1.5],[0,.75,-.1],38),600,600)); 
b.regrow('left'); setPose(b,'idle'); b.wound(new THREE.Vector3(.1,.75,-.2),.9); b.wound(new THREE.Vector3(-.1,1.15,-.1),.4); b.wound(new THREE.Vector3(.3,.7,0),.5); setPose(b,'idle'); out.push(shoot(s,cam([.6,1.1,-1.7],[0,.7,0],38),600,600));
b.clearWounds(); b.setInfected(true); b.setBlood(.2); setPose(b,'run'); setPose(b,'run'); out.push(shoot(s,cam([.9,1.0,-1.6],[0,.75,0],38),600,600)); setPose(b,'climb'); out.push(shoot(s,cam([-1.1,1.3,1.7],[0,.75,0],42),600,600)); setPose(b,'idle',{yaw:-20});  out.push(shoot(s,cam([.55,1.1,-.75],[0,.95,0],38),600,600)); out.push(shoot(s,cam([-1.1,1.0,-1.5],[0,.7,0],38),600,600));
return out;
