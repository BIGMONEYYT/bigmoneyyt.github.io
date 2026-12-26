const s=mkscene(); const b=APE.createApe({color:0xa8461c}), a=APE.createApe({color:0xa8461c,local:true}); const out=[]; s.add(b.group);
const v=(p,g,c,t)=>{ setPose(b,p,{hy:g,ground:g>1.2?null:g}); b.state.want=1; setPose(b,p,{hy:g,ground:g>1.2?null:g}); out.push(shoot(s,cam(c,t||[0,g*.55,.15],36),500,500)); };
v('low',.49,[1.9,.7,-.6]); v('low',.49,[.5,.6,-2]); v('low',.49,[-1.3,.9,1.6]); v('lowrun',.56,[1.7,.7,-1]); v('low',.7,[1.9,.7,-.8]); v('low',.88,[1.9,.7,-.8]); v('low',1.05,[1.9,.7,-.8]);
s.remove(b.group); s.add(a.group); const fp=(p,g,pitch,yaw=0)=>{ setPose(a,p,{pitch,yaw,hy:g,ground:g}); const c=new THREE.PerspectiveCamera(85,1,.05,100); c.position.set(0,g,0); c.rotation.set(pitch*Math.PI/180,yaw*Math.PI/180,0,'YXZ'); c.updateMatrixWorld(); out.push(shoot(s,c,500,500)); };
fp('low',.49,-20); fp('low',.49,-55); fp('low',.49,-88); fp('low',.75,-80); fp('low',1.0,-75);
return out;
