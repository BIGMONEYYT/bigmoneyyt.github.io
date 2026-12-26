const s=mkscene(); const a=APE.createApe({color:0xa8461c}); s.add(a.group); const out=[];
const T=[0,.68,0];
for (const [p,c] of [['idle',[0,.8,-2.6]],['idle',[1.7,1,-1.9]],['idle',[2.6,.8,0]],['idle',[-1.4,1.1,2.2]],['run',[2.1,.7,-1.4]],['climb',[1.8,1.2,1.7]],['up',[0,1.1,-3]],['behind',[1.2,.9,2.2]],['cross',[.5,.9,-2.3]],['wide',[0,1,-2.9]],['over',[.8,1.3,-3.2]],['fists',[1.2,1.1,-1.8]]]) { setPose(a,p); a.state.want=0; setPose(a,p); a.state.want=0; out.push(shoot(s,cam(c,T,40),440,440)); }
return out;
