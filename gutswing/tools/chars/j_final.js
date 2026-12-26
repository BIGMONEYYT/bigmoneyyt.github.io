const s=mkscene(); const b=APE.createApe({color:0xa8461c}); s.add(b.group); const out=[]; const go=(p,c,t=[0,.72,0],f=38,o)=>{setPose(b,p,o);b.state.want=0;setPose(b,p,o);out.push(shoot(s,cam(c,t,f),560,560));};
go('behind',[1.2,.9,2.2]); go('cross',[.5,.9,-2.3]); go('run',[2.1,.7,-1.4]); go('climb',[1.8,1.2,1.7]); go('climb',[-1.5,1.0,-2]); go('up',[.8,1.2,-3],[0,.95,0]);
const l=APE.createApe({color:0x2f6f5a,local:true}); s.remove(b.group); s.add(l.group); const fp=(p,pitch,o={})=>{setPose(l,p,{pitch,...o});const c=new THREE.PerspectiveCamera(85,1,.05,100);c.position.set(0,o.hy??1.05,0);c.rotation.set(pitch*Math.PI/180,0,0,'YXZ');c.updateMatrixWorld();out.push(shoot(s,c,560,560));};
fp('front',-25); fp('palms',-25); fp('fists',-28); fp('point',-28); l.sever('left'); l.setBlood(.5); fp('backs',-25); fp('up',55);
return out;
