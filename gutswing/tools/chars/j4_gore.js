// KIND: ape | choirmaw | knucklewright | tallow
const G=await import('/bigmoneyyt.github.io/gutswing/r/4/js/gore.js'); await G.loadGore(); const MO=await import('/bigmoneyyt.github.io/gutswing/r/4/js/monster.js'); if(KIND!=='ape')await MO.loadMonster();
const s=mkscene(false); s.children.forEach(o=>{if(o.isDirectionalLight)o.position.set(2.2,4,2.6)}); const V=(x,y,z)=>new THREE.Vector3(x,y,z);
const wm=new THREE.MeshStandardMaterial({color:0x6a6a5c,roughness:.9}); const w1=new THREE.Mesh(new THREE.BoxGeometry(6,4,.1),wm); w1.position.set(0,2,-1.65); s.add(w1); const w2=new THREE.Mesh(new THREE.BoxGeometry(.1,4,6),wm); w2.position.set(-1.85,2,1.3); s.add(w2);
const planes=[[V(0,1,0),0],[V(0,0,1),-1.6],[V(1,0,0),-1.8],[V(-1,0,0),-8],[V(0,0,-1),-8]];
const world={killY:-20,raycast(o,d,m){let b=null;for(const [n,c] of planes){const dn=d.dot(n);if(dn>=-1e-6)continue;const t=(c-o.dot(n))/dn;if(t>=0&&t<=m&&(!b||t<b.distance))b={point:o.clone().addScaledVector(d,t),normal:n.clone(),distance:t,faceIndex:0};}return b;}};
const g=G.createGore(s,world); const col=0xc08a2a; const a=KIND==='ape'?APE.createApe({color:col}):MO.createMonsterBody(KIND); s.add(a.group); setPose(a,'climb'); const out=[]; const C=()=>cam([1.7,1.5,2.3],[-.2,.65,-.2],46); const go=t=>{for(let i=0;i<Math.round(t*72);i++)g.update(1/72);}; const S=(c=C())=>out.push(shoot(s,c,560,480));
// severed left and right arms, seen palm-on
a.setVisible(false); g.limb(V(0,1,0),V(0,0,0),a.color,'left'); g.clear(); const cl=g.chunk(({ape:'arm',choirmaw:'carm',knucklewright:'maul',tallow:'warm'})[KIND],V(-.45,.8,0),0,0,0,a.color,1,new THREE.Quaternion()); const cr=g.chunk(cl.type,V(.45,.8,0),0,0,0,a.color,1,new THREE.Quaternion()); cl.mir=true; cl.v.set(0,.14,0); cr.v.set(0,.14,0); cl.w.set(0,0,0); cr.w.set(0,0,0); g.update(1/72); S(cam([0,1.0,1.9],[0,.8,0],40)); g.clear();
a.setVisible(true); setPose(a,'climb'); g.hit(V(.0,.75,-.15),V(-.3,.1,-1).normalize(),.9,a.color); a.wound(V(0,.75,-.25),.8); setPose(a,'climb'); go(.07); S();
g.clear(); a.setVisible(false); g.burst(a,V(-.4,.2,-1).normalize()); go(.1); S(); go(.35); S(); go(1.6); S(); go(2); S(cam([.6,1.0,1.3],[-.2,.1,-.3],52));
console.warn(JSON.stringify(g.stats())); return out;
