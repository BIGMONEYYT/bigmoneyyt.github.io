import * as THREE from 'three';
export function createMenu(o){const group=new THREE.Group(),m=new THREE.Mesh(new THREE.PlaneGeometry(.7,.5),new THREE.MeshBasicMaterial({color:0x552211}));group.add(m);group.visible=false;let open=false;
return{group,o,get isOpen(){return open},open(p,q){open=true;group.visible=true;const f=new THREE.Vector3(0,0,-1).applyQuaternion(q);f.y=0;f.normalize();group.position.copy(p).addScaledVector(f,.65);group.lookAt(p)},close(){open=false;group.visible=false},toggle(p,q){open?this.close():this.open(p,q)},update(){}}}
