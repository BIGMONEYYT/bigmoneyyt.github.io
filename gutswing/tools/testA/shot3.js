const V=g.THREE.Vector3; const run=(n)=>{for(let i=0;i<n;i++){g.step(1/72); if(i%2==0) g.present(1/36)}};
const look=(from,to)=>{g.camera.parent.position.set(0,0,0);g.camera.parent.quaternion.identity();g.camera.position.copy(from);g.camera.lookAt(to);g.camera.updateMatrixWorld(true);g.camera.parent.updateMatrixWorld(true)};
run(60); const G=g.game.graph, sees=(c,p)=>G.clear(c,p,.1);
const orbit=(p,r,h)=>{for(let a=0;a<16;a++){const c=new V(Math.sin(a*.7+1)*r,h,Math.cos(a*.7+1)*r).add(p); if(sees(c,p))return c;} return p.clone().add(new V(0,2,r));};
return [
 ()=>{const s=g.game.sim; for(let k=0;k<4000;k++){run(1); const b=s.list.find(b=>b.isBot&&!b.dead&&b.state==='perch'&&G.nodes[b.node].n.y>.9&&b.protect<=0); if(b){ const p=b.pos.clone(); const c=orbit(p,2,.5); g.present(1/72); s.burst(b,new V(.3,.6,.2).normalize(),s.list[0]); run(14); look(c,p); g.game.view.present(0,c); break; }} window.note_='burst'},
 ()=>{const s=g.game.sim; run(200); for(let k=0;k<4000;k++){run(1); const b=s.list.find(b=>b.isBot&&!b.dead&&b.state==='perch'&&G.nodes[b.node].n.y>.9&&b.protect<=0&&!b.claw.left&&!b.claw.right); if(b){ const c=orbit(b.pos,1.7,.3),d=new V(-1,.3,0),q=b.hands.left.pos.clone(); s._contact(s.list.find(x=>x!==b&&!x.dead),'right',b,7,b.pos.clone().add(new V(-.2,-.1,0).applyQuaternion(b.quat)),d); run(5); const e=b.pos.clone(); look(orbit(e,1.7,.3),e); break; }} window.note_='sever'},
 ()=>{g.game.start('ROT'); const s=g.game.sim; let n=0; for(let k=0;k<9000;k++){run(1); if(s.hunter.state==='chase'&&s.hunter.stateT>.5){const h=s.hunter,p=h.feet.clone().add(new V(0,1.1,0)); const c=p.clone().add(new V(-Math.sin(h.yaw)*2.8+.8,.3,-Math.cos(h.yaw)*2.8)); if(sees(c,p)){look(c,p);n=1;break;}}} window.note_='monster '+n},
 ()=>{const s=g.game.sim; run(400); const x=s.gens.find(x=>x.user&&x.user.isBot)||s.gens[0]; for(let k=0;k<6000&&!(x.user&&x.user.isBot&&!x.on);k++)run(1); const p=x.pos.clone(); look(orbit(p,2.2,.8),p); window.note_='crank '+(x.user&&x.user.name)},
];
