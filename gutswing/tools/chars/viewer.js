import * as THREE from 'three';
import * as APE from '/bigmoneyyt.github.io/gutswing/r/4/js/ape.js';
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
const R=new THREE.WebGLRenderer({canvas:document.getElementById('c'),antialias:true,preserveDrawingBuffer:true}); R.toneMapping=THREE.ACESFilmicToneMapping; R.toneMappingExposure=1.0;
window.THREE=THREE; window.APE=APE; window.R=R;
export function scene(dark){ const s=new THREE.Scene(); s.background=new THREE.Color(dark?0x101512:0x4b5458); s.fog=new THREE.Fog(s.background,6,dark?45:60); const d=new THREE.DirectionalLight(dark?0xffd9b0:0xffe9cf,dark?1.6:2.4); d.position.set(-2.2,4,-2.6); s.add(d); s.add(new THREE.HemisphereLight(dark?0x8fb0a0:0xbdd3e0,dark?0x3a2a20:0x57483c,dark?1.1:1.7));
  const g=new THREE.Mesh(new THREE.PlaneGeometry(80,80),new THREE.MeshStandardMaterial({color:dark?0x2a2620:0x50493f,roughness:.95})); g.rotation.x=-Math.PI/2; s.add(g); return s; }
window.mkscene=scene;
const grip=APE.gripQuat;
const H=(side,p,f,n)=>({pos:V(...p),quat:grip(new THREE.Quaternion(),side,V(...f),V(...n))});
export const POSES={ // head at y 1.05; [palm pos, finger dir, palm normal]
  low:{l:[[-.34,.05,-.26],[-.15,0,-1],[0,-1,0]],r:[[.34,.05,-.26],[.15,0,-1],[0,-1,0]]},
  lowrun:{l:[[-.30,.05,-.48],[-.1,0,-1],[0,-1,0]],r:[[.36,.05,.12],[.1,0,-1],[0,-1,0]],pitch:-6},
  stand:{l:[[-.34,.05,-.20],[-.15,0,-1],[0,-1,0]],r:[[.34,.05,-.20],[.15,0,-1],[0,-1,0]]},
  dash:{l:[[-.30,.05,-.46],[-.1,0,-1],[0,-1,0]],r:[[.42,.24,.30],[.1,-.7,-.5],[0,-.5,.7]],pitch:-6},
  idle:{l:[[-.36,.05,-.22],[-.1,-.1,-1],[0,-1,0]],r:[[.36,.05,-.22],[.1,-.1,-1],[0,-1,0]]},
  run:{l:[[-.34,.05,-.42],[-.1,0,-1],[0,-1,0]],r:[[.42,.28,.28],[.1,-.6,-.6],[0,-.6,.6]],pitch:-8},
  climb:{l:[[-.26,1.42,-.46],[0,1,-.1],[0,.1,-1]],r:[[.30,.95,-.52],[0,1,-.1],[0,0,-1]],pitch:18},
  up:{l:[[-.22,1.80,-.10],[0,1,0],[0,0,-1]],r:[[.22,1.80,-.10],[0,1,0],[0,0,-1]],pitch:20},
  behind:{l:[[-.20,.50,.38],[.6,-.6,.1],[0,0,1]],r:[[.20,.50,.38],[-.6,-.6,.1],[0,0,1]]},
  cross:{l:[[.20,.70,-.30],[.9,0,-.3],[0,-.3,1]],r:[[-.20,.62,-.34],[-.9,0,-.3],[0,-.3,1]]},
  front:{l:[[-.17,.86,-.50],[.15,.1,-1],[0,-1,0]],r:[[.17,.86,-.50],[-.15,.1,-1],[0,-1,0]]},
  palms:{l:[[-.15,.86,-.42],[-.05,1,-.15],[0,.1,1]],r:[[.15,.86,-.42],[.05,1,-.15],[0,.1,1]]},
  fists:{l:[[-.15,.84,-.45],[.2,.1,-1],[.3,-1,0]],r:[[.15,.84,-.45],[-.2,.1,-1],[-.3,-1,0]],f:[1,1,1]},
  point:{l:[[-.17,.80,-.42],[.1,0,-1],[0,-1,0]],r:[[.12,.90,-.50],[-.05,.1,-1],[-.35,-1,0]],f:[0,1,.9]},
  backs:{l:[[-.15,.88,-.42],[.05,1,-.35],[0,-.3,-1]],r:[[.15,.88,-.42],[-.05,1,-.35],[0,-.3,-1]]},
  wide:{l:[[-.95,.85,-.05],[-1,0,-.1],[0,-1,0]],r:[[.95,.85,-.05],[1,0,-.1],[0,-1,0]]},
  over:{l:[[-1.2,1.3,-.5],[-1,0,-.1],[0,-1,0]],r:[[.9,1.9,-.6],[.3,1,-.1],[0,0,-1]]}
};
export function setPose(ape,name,o={}){ const p=POSES[name],hy=o.hy??1.05,hq=new THREE.Quaternion().setFromEuler(new THREE.Euler((o.pitch??p.pitch??0)*Math.PI/180,(o.yaw||0)*Math.PI/180,0,'YXZ')); const f=o.f||p.f||[.12,.15,.15];
  const pose={head:{pos:V(0,hy,0),quat:hq},ground:o.ground,left:H('left',...p.l),right:H('right',...p.r),fingers:{left:{index:f[0],grip:f[1],thumb:f[2]},right:{index:f[0],grip:f[1],thumb:f[2]}}}; for(let i=0;i<60;i++)ape.update(1/72,pose); return pose; }
window.setPose=setPose; window.POSES=POSES;
window.shoot=(s,cam,w,h)=>{ R.setPixelRatio(1); R.setSize(w,h); cam.aspect=w/h; cam.updateProjectionMatrix(); s.updateMatrixWorld(true); R.render(s,cam); return {url:R.domElement.toDataURL('image/png'),calls:R.info.render.calls,tris:R.info.render.triangles}; };
window.cam=(p,t,fov=35)=>{const c=new THREE.PerspectiveCamera(fov,1,.05,200);c.position.set(...p);c.lookAt(...t);c.updateMatrixWorld();return c;};
window.ready=(async()=>{ await APE.loadApe(); })();
