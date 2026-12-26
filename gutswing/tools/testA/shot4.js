const V=g.THREE.Vector3; const run=(n)=>{for(let i=0;i<n;i++){g.step(1/72); if(i%4==0) g.present(1/18)}}; run(150);
const inp=g.input();
return [()=>{inp.pitch=-.1;run(30);g.present(.01)},()=>{const t=g.world.terminalPos,h=g.loco.head;inp.yaw+=Math.atan2(-(t.x-h.x),-(t.z-h.z))-Math.atan2(Math.sin(inp.yaw+g.loco.yaw),Math.cos(inp.yaw+g.loco.yaw));run(30);g.present(.01)},
()=>{g.game.start('TAG');run(120);g.present(.01)},()=>{inp.yaw+=1.2;run(100);g.present(.01)},()=>{g.game.start('ROT');run(120);g.present(.01)},()=>{inp.yaw+=1.5;run(20);g.present(.01)}];
