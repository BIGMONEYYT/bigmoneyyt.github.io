const run=(n)=>{for(let i=0;i<n;i++){g.step(1/72); if(i%6==0) g.present(1/12)}};
const V=g.THREE.Vector3,cam=new V();
const look=(from,to)=>{g.camera.parent.position.set(0,0,0);g.camera.parent.quaternion.identity();g.camera.position.copy(from);g.camera.lookAt(to);g.camera.updateMatrixWorld(true);g.camera.parent.updateMatrixWorld(true)};
run(200); const bots=()=>g.game.sim.list.filter(b=>b.isBot&&!b.dead);
const shoot=(test)=>()=>{for(let k=0;k<9000;k++){run(1); for(const b of bots()){ if(!test(b))continue; const c=b.pos.clone().add(new V(0,-.2,0)); for(let a=0;a<12;a++){ const y=b.yaw+[.5,-.5,.9,-.9,1.4,-1.4,1.8,-1.8,2.3,-2.3,2.9,-2.9][a]; cam.set(-Math.sin(y)*1.7,.45,-Math.cos(y)*1.7).add(b.pos); if(g.game.graph.clear(cam,b.pos,.15)&&g.game.graph.clear(cam,b.hands.left.pos)&&g.game.graph.clear(cam,b.hands.right.pos)){ g.present(1/72); g.game.view.avatars.get(b.id).ape.update(1/72,b.pose); look(cam,c); window.note_=[b.name,b.state]; return;} } }} window.note_='none'};
const N=b=>g.world.nav.nodes[b.node].n;
return [
 ()=>{g.input().pitch=-.55; run(30); g.present(1/72)},
 shoot(b=>b.state==='flight'&&b.t>.08&&b.t<.2), shoot(b=>b.state==='flight'&&b.legT-b.t<.05), shoot(b=>b.state==='push'&&N(b).y>.9),
 shoot(b=>b.state==='perch'&&b.t>.3&&N(b).y>.9), shoot(b=>b.state==='perch'&&b.t>.2&&Math.abs(N(b).y)<.4), shoot(b=>b.hands.left.strike>0&&b.hands.left.strike<.1||b.hands.right.strike>0&&b.hands.right.strike<.1)
];
