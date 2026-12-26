import * as THREE from 'three'; export function createTerminal(w,s,h){return{group:new THREE.Group(),h,update(){},press(){},setStatus(t){this.status=t}}}
