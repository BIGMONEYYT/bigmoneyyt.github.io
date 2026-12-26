import * as THREE from 'three'; import { MeshBVH } from 'three-mesh-bvh';
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
export async function buildWorld(scene){
  const boxes=[]; const B=(w,h,d,x,y,z,t='bark')=>boxes.push({w,h,d,x,y,z,t}); const nodes=[],links=[]; const N=(p,n,a)=>nodes.push({p,n,area:a});
  const areas=[['lobby',0,0,9],['forest',0,-40,20],['ward',40,0,13]];
  B(130,1,130,20,-.5,-20,'dirt'); let s=5; const R=()=>(s=(s*16807)%2147483647)/2147483647;
  for(const [a,cx,cz,r] of areas){
    for(const [w,d,x,z] of [[2*r+1,.5,cx,cz-r],[2*r+1,.5,cx,cz+r],[.5,2*r+1,cx-r,cz],[.5,2*r+1,cx+r,cz]]) B(w,9,d,x,4.5,z,'concrete');
    const tr=[]; const n=a==='forest'?16:a==='ward'?9:4; while(tr.length<n){const x=cx+(R()*2-1)*(r-3),z=cz+(R()*2-1)*(r-3); if(tr.every(t=>Math.hypot(t[0]-x,t[1]-z)>4)&&Math.hypot(x-cx,z-cz)>2)tr.push([x,z]);}
    for(const [x,z] of tr){ const w=a==='ward'?1.2:.8; B(w,8,w,x,4,z,a==='ward'?'metal':'bark'); B(2.6,.25,.4,x+1.5,3.2,z,'wood'); N(V(x+2.2,3.325,z),V(0,1,0),a); for(let y=1.2;y<7;y+=1.5){N(V(x+w/2,y,z),V(1,0,0),a);N(V(x-w/2,y,z),V(-1,0,0),a);N(V(x,y,z+w/2),V(0,0,1),a);N(V(x,y,z-w/2),V(0,0,-1),a);} }
    for(let x=-r+1.2;x<r-1;x+=1.9)for(let z=-r+1.2;z<r-1;z+=1.9){ if(tr.some(t=>Math.abs(t[0]-cx-x)<1&&Math.abs(t[1]-cz-z)<1))continue; N(V(cx+x,0,cz+z),V(0,1,0),a); }
  }
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++) if(nodes[i].area===nodes[j].area&&nodes[i].p.distanceTo(nodes[j].p)<2.9) links.push([i,j]);
  const pos=[],ix=[],types=[]; for(const b of boxes){const g=new THREE.BoxGeometry(b.w,b.h,b.d); g.translate(b.x,b.y,b.z); const o=pos.length/3; pos.push(...g.attributes.position.array); for(const i of g.index.array)ix.push(i+o); for(let i=0;i<12;i++)types.push(b.t);}
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setIndex(ix); g.computeVertexNormals(); g.boundsTree=new MeshBVH(g,{indirect:true});
  const m=new THREE.Mesh(g.clone().toNonIndexed(),new THREE.MeshLambertMaterial({color:0x7a6555})); m.geometry.computeVertexNormals(); scene.add(m,new THREE.HemisphereLight(0xffeecc,0x332222,2)); scene.background=new THREE.Color(0x1a1210);
  const ray=new THREE.Ray(); const gen=[[36,-6],[46,5],[34,7]].map(([x,z])=>{const o=new THREE.Mesh(new THREE.BoxGeometry(.5,1,.5),new THREE.MeshLambertMaterial({color:0xaa3300}));o.position.set(x,.5,z);scene.add(o);return{pos:V(x,.9,z),object:o,setProgress(p){o.scale.y=1+p*.3},setOn(b){o.material.color.set(b?0x33ff33:0xaa3300)}}});
  return {colliderGeometry:g,surfaceOf:f=>({type:types[f],slip:null}),spawn:{lobby:{pos:V(0,0,3),yaw:0},forest:[0,1,2,3,4,5].map(i=>({pos:V(-7+i*3,0,-23),yaw:0})),ward:[0,1,2,3].map(i=>({pos:V(30,0,-4+i*2.5),yaw:-1.57}))},nav:{nodes,links},areaAt:p=>p.x>25?'ward':p.z<-19?'forest':'lobby',generators:gen,exits:[{pos:V(50.5,.6,-9),setOpen(){}}],terminalPos:V(-3,1,0),killY:-10,update(){},
    raycast(o,d,max){ray.origin.copy(o);ray.direction.copy(d).normalize();const h=g.boundsTree.raycastFirst(ray,THREE.DoubleSide,0,max);return h?{point:h.point,normal:h.face.normal,distance:h.distance,faceIndex:h.faceIndex}:null;}};
}
