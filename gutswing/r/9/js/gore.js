// GUTSWING - splatstick. Fixed pools: modelled chunks, stretched droplets, soft puffs and instanced wet decals.
import * as THREE from 'three';
import { loadBin, loadTex, creatureMaterial, gorePalette, waxPalette } from './ape.js';
import { MONSTERS } from './monster-list.js';
const V3 = THREE.Vector3, Q4 = THREE.Quaternion, TAU = Math.PI * 2;
const NC = 40, NS = 80, ND = 300, NP = 24, CAP = 12;
const TYPES = ['arm', 'ribs', 'spine', 'jaw', 'organ', 'gut', 'meat', 'eye', 'carm', 'gate', 'cskull', 'maul', 'slab', 'warm', 'wlump', 'wskull'], WAXY = new Set(['warm', 'wlump', 'wskull']);
const BYCOLOR = new Map(MONSTERS.map(m => [m.color, m.id]));
// [chunk, where it comes from, size, how wildly it flies]. Nobody has legs, so nobody drops any.
const ARMOF = { ape: 'arm', choirmaw: 'carm', knucklewright: 'maul', tallow: 'warm' };
const BURST = {
  ape: [['arm', 'elbowL'], ['arm', 'elbowR'], ['ribs', 'chest'], ['ribs', 'chest', .95, 1.3], ['spine', 'chest', 1.0], ['spine', 'hips', .8], ['jaw', 'head', 1.05], ['eye', 'head', 1.1, 1.4], ['eye', 'head', 1.1, 1.4], ['organ', 'chest', 1.1, .8], ['organ', 'hips', .8, 1.2], ['gut', 'hips', 1.1, .6], ['meat', 'shoulderL', 1.2], ['meat', 'shoulderR', 1.1], ['meat', 'hips', 1.3], ['meat', 'hips', 1.0, 1.3], ['meat', 'chest', .9, 1.4]],
  choirmaw: [['carm', 'elbowL'], ['carm', 'elbowR'], ['gate', 'chest', 1, .8], ['gate', 'chest', 1, .8, 1], ['cskull', 'head', 1, .9], ['spine', 'hips', .8], ['spine', 'head', .85, .8], ['organ', 'chest', 1.0, .9], ['organ', 'chest', .75, 1.3], ['gut', 'chest', 1.0, .7], ['gut', 'hips', .8, .9], ['meat', 'shoulderL', .8], ['meat', 'shoulderR', .8], ['meat', 'chest', .7, 1.4], ['eye', 'head', .6, 1.5]],
  knucklewright: [['maul', 'elbowL', 1, .6], ['maul', 'elbowR', 1, .6], ['slab', 'chest', 1.5, .9], ['slab', 'chest', 1.2, 1.2], ['slab', 'shoulderL', 1.3], ['slab', 'shoulderR', 1.4], ['slab', 'hips', 1.1, 1.3], ['slab', 'chest', .8, 1.6], ['spine', 'chest', 1.35, .8], ['ribs', 'chest', 1.3], ['ribs', 'chest', 1.25, .8], ['jaw', 'head', 1.0], ['organ', 'chest', 1.5, .7], ['gut', 'hips', 1.4, .6], ['meat', 'hips', 1.7, .8], ['meat', 'shoulderL', 1.5], ['meat', 'shoulderR', 1.5], ['eye', 'head', .8, 1.5]],
  tallow: [['warm', 'elbowL'], ['warm', 'elbowR'], ['wskull', 'head', 1, .8], ['wlump', 'chest', 1.6, .8], ['wlump', 'chest', 1.3, 1.1], ['wlump', 'hips', 1.7, .7], ['wlump', 'shoulderL', 1.4], ['wlump', 'shoulderR', 1.4], ['wlump', 'hips', .9, 1.4], ['wlump', 'chest', .7, 1.6], ['wlump', 'chest', .6, 1.7], ['ribs', 'chest', 1.0], ['ribs', 'chest', 1.0, 1.2], ['spine', 'chest', 1.0, .8], ['organ', 'chest', .9]]
};
const PAL = { blood: [[.42, .012, .010], [.20, .004, .006], [.12, .004, .006], [.34, .006, .006], [.055, .020, .010]], wax: [[.80, .50, .19], [.46, .25, .085], [.10, .035, .015], [.66, .43, .18], [.50, .37, .20]], goo: [[.25, .95, .06], [.05, .55, .12], [.02, .30, .10], [.16, .85, .05], [.05, .30, .06]],
  char: [[1.0, .40, .07], [.075, .060, .050], [.030, .024, .020], [.10, .075, .060], [.24, .22, .20]] }; // ember, soot, deep, wet char, ash
let A = null, loading = null;
export function loadGore() { return loading ||= Promise.all([loadBin('gore.bin'), loadTex('gore_c.webp', true), loadTex('gore_n.webp', false), loadTex('gore_m.webp', false, 1)]).then(([b, c, n, m]) => { const p = new Float32Array(b.a.pos.length); for (let i = 0; i < p.length; i++) p[i] = b.a.pos[i] * b.head.s + b.head.o[i % 3]; A = { ...b, p, c, n, m }; }); }
const R = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);

// ---- splat atlas, painted once: height in R (drives gloss), coverage in A. top row: floor bursts, bottom row: wall hits with runs
function paintAtlas() {
  const S = 256, cv = document.createElement('canvas'); cv.width = S * 4; cv.height = S * 3; const g = cv.getContext('2d', { willReadFrequently: true }); let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const H = new Float32Array(S * 4 * S * 3); const W = S * 4;
  const blob = (x, y, rad, h = 1, x0 = 0, y0 = 0, sy = 1) => { const R0 = rad * 1.25; for (let j = Math.max(y0 + 2, Math.floor(y - R0 * sy)); j < Math.min(y0 + S - 2, y + R0 * sy); j++) for (let i = Math.max(x0 + 2, Math.floor(x - R0)); i < Math.min(x0 + S - 2, x + R0); i++) { const d = Math.hypot(i - x, (j - y) / sy) / R0; if (d < 1) H[j * W + i] += h * (1 - d * d) * (1 - d * d); } };
  // meandering ribbon: thins as it flies, beads where it breaks up
  const ribbon = (x, y, a, L, w, x0, y0, h = .42) => { let br = 1; for (let s = 0; s < L; s += 2.2) { const t = s / L; a += (r() - .5) * .10; x += Math.cos(a) * 2.2; y += Math.sin(a) * 2.2; if (r() < .05 * t) br = r() < .5 ? 0 : 1; if (br) blob(x, y, w * (1 - .72 * t) * (.8 + r() * .4) + .7, h, x0, y0); } blob(x, y, w * (.35 + r() * .75) + 1, .9, x0, y0); };
  for (let c = 0; c < 12; c++) { const x0 = (c % 4) * S, y0 = (c >> 2) * S, small = c > 7, wall = small ? c > 9 : c > 3, cx = x0 + S / 2, cy = y0 + (wall ? S * .30 : S / 2), k = small ? .62 : wall ? .66 : 1, bias = r() * TAU;
    const lobes = small ? 5 : 16; for (let i = 0; i < lobes; i++) { const a = r() * TAU, q = Math.pow(r(), .7) * (small ? 20 : 44) * k, e = 1 + .55 * Math.cos(a - bias); blob(cx + Math.cos(a) * q * e, cy + Math.sin(a) * q * e, (small ? 14 + r() * 22 : 11 + r() * 27) * k, .85, x0, y0); }
    const n = small ? 4 : 13; for (let i = 0; i < n; i++) { const a = r() < .7 ? bias + (r() + r() - 1) * 1.7 : r() * TAU, L = (small ? 14 + r() * 34 : 16 + Math.pow(r(), 1.8) * 92) * k; ribbon(cx + Math.cos(a) * 24 * k, cy + Math.sin(a) * 24 * k, a + (r() - .5) * .3, L, (3 + r() * r() * 11) * k, x0, y0); }
    for (let i = 0; i < (small ? 16 : 95); i++) { const a = r() < .65 ? bias + (r() + r() - 1) * 1.5 : r() * TAU, q = (30 + Math.pow(r(), .8) * 92) * k; blob(cx + Math.cos(a) * q, cy + Math.sin(a) * q, 1.0 + Math.pow(r(), 4) * 9, .95, x0, y0); }
    if (wall) for (let i = 0; i < (small ? 2 : 8); i++) { let x = cx + (r() + r() - 1) * (small ? 14 : 58); const L = small ? 60 + r() * 80 : 36 + r() * 120, w = 1.9 + r() * r() * 4; let y = cy + r() * 12, dx = 0; for (let s = 0; s < L; s += 1.5) { dx = dx * .9 + (r() - .5) * .16; x += dx; blob(x, y + s, w * (1 - .3 * s / L) * (.92 + .16 * r()), .34, x0, y0); } blob(x, y + L, w * 1.7, .9, x0, y0, 1.4); } }
  const im = g.createImageData(W, S * 3); for (let i = 0; i < H.length; i++) { const h = H[i], al = Math.min(1, Math.max(0, (h - .16) / .14)); im.data[i * 4] = Math.min(255, 255 * Math.sqrt(Math.min(1, h / 2.2))); im.data[i * 4 + 1] = al * 255; im.data[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(cv); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return t;
}
const HEAD_FADE = 'if (-mvPosition.z < .45) gl_Position = vec4(2.,2.,2.,1.);'; // nothing ever lands on the lens

const _a = new V3(), _b = new V3(), _c = new V3(), _n = new V3(), _d = new V3(), _q = new Q4(), _m = new THREE.Matrix4(), _s = new V3(), _col = new THREE.Color(), UP = new V3(0, 1, 0), Z = new V3(0, 0, 1), SOOT = new THREE.Color(.05, .035, .028);

export function createGore(scene, world) {
  const group = new THREE.Group(); group.name = 'gore'; scene.add(group); let level = 'feral', time = 0; const uT = { value: 0 }, uC = { value: [...PAL.blood, ...PAL.wax, ...PAL.char].map(c => new THREE.Color(...c)) }, uGoo = { value: 0 };
  let mat = 0; // 0 blood, 1 hot wax, 2 burnt (embers, soot): set by whoever is being hurt, read by everything that sprays
  const kindOf = (who, color) => who && who.kind && BURST[who.kind] ? who.kind : BYCOLOR.get(color) || 'ape';
  const ray = (o, d, m) => world && world.raycast ? world.raycast(o, d, m) : null;
  // ---------------------------------------------------------------- decals
  const sg = new THREE.PlaneGeometry(1, 1), sCell = new THREE.InstancedBufferAttribute(new Float32Array(NS * 4), 4); sg.setAttribute('aS', sCell); // cell, birth, wall, life
  const sm = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: .2, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.FrontSide }); const atlas = paintAtlas();
  sm.onBeforeCompile = s => { Object.assign(s.uniforms, { uT, uC, uGoo, uA: { value: atlas } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aS; varying vec2 vU; varying vec4 vS; uniform float uT;')
      .replace('#include <begin_vertex>', 'float age = max(uT-aS.y,0.0); float gr = .40+.60*(1.0-pow(1.0-clamp(age/.16,0.,1.),3.0)); vec3 transformed = position; if (aS.z>.5) { transformed.y -= .20; transformed *= gr; transformed.y += .20; } else transformed *= gr*(1.0+.10*smoothstep(0.,3.,age)); vU = vec2(position.x+.5,.5-position.y); vS = vec4(aS.x,age,aS.z,aS.w); if (age>aS.w || aS.w<=0.0) transformed = vec3(0.0);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vU; varying vec4 vS; uniform sampler2D uA; uniform vec3 uC[15]; uniform float uGoo; float sH;')
      .replace('#include <map_fragment>', `float ci = floor(vS.x+.5); float km = floor(ci/16.0+.01); ci -= km*16.0; int kk = int(km)*5; vec2 cell = vec2(mod(ci,4.0),floor(ci/4.0+.01)); vec4 at = texture2D(uA,(cell+clamp(vU,.01,.99))/vec2(4.0,3.0)); sH = at.r; float al = at.g;
        float runy = .36+.62*(1.0-exp(-vS.y*.55)); if (vS.z>.5) al *= 1.0-smoothstep(runy-.02,runy+.015,vU.y+.03*sin(vU.x*70.0));
        float dry = smoothstep(5.0,26.0,vS.y)*(1.0-uGoo), edge = 1.0-smoothstep(.25,.62,sH); al *= 1.0-smoothstep(vS.w-6.0,vS.w,vS.y); if (al<.02) discard;
        vec3 wet = mix(uC[kk+3],uC[kk+1]*(kk>0?1.5:.75),smoothstep(.40,.95,sH)); diffuseColor.rgb = mix(wet,uC[kk+4]*(.75+.5*edge),dry*(.55+.45*edge)); diffuseColor.a = al*mix(.96,.86,dry);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.16,.78,smoothstep(4.0,22.0,vS.y)*(1.0-uGoo));')
      .replace('#include <normal_fragment_maps>', `{ vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); float hx = dFdx(sH), hy = dFdy(sH); vec3 r1 = cross(dpy,normal), r2 = cross(normal,dpx); float dt = dot(dpx,r1); vec3 gd = sign(dt)*(hx*r1+hy*r2); normal = normalize(abs(dt)*normal - gd*.035); }`)
      .replace('#include <opaque_fragment>', `{ vec3 Vd = normalize(vViewPosition); vec3 up=(viewMatrix*vec4(0.,1.,0.,0.)).xyz; float fr = pow(1.0-clamp(dot(normal,Vd),0.,1.),3.0), sk = smoothstep(.55,1.0,.5+.5*dot(reflect(-Vd,normal),up)); vec3 amb = ambientLightColor;
          #if NUM_HEMI_LIGHTS > 0
            amb += hemisphereLights[0].skyColor;
          #endif
          outgoingLight += (amb*.16+.012)*sk*(.05+.95*fr)*(1.0-roughnessFactor); outgoingLight += diffuseColor.rgb*uGoo*.55; }
        #include <opaque_fragment>`); };
  const splats = new THREE.InstancedMesh(sg, sm, NS); splats.frustumCulled = false; splats.renderOrder = 2; splats.count = 0; group.add(splats); let sHead = 0, tHead = 0; const sPos = Array.from({ length: NS }, () => new V3(1e9, 0, 0)), sBirth = new Float32Array(NS).fill(-1e9);
  function splat(p, n, size, dir) {
    _n.copy(n).normalize(); if (!(_n.lengthSq() > .5)) return; const wall = Math.abs(_n.y) < .62 ? 1 : 0;
    for (let i = 0; i < NS; i++) if (time - sBirth[i] < 1.5 && sPos[i].distanceToSquared(p) < size * size * .012) return; // do not stack in one spot
    const small = size < .24, i = small ? 44 + tHead : sHead; if (small) tHead = (tHead + 1) % (NS - 44); else sHead = (sHead + 1) % 44; let yaw; if (wall) { _b.copy(UP).addScaledVector(_n, -_n.y).normalize(); } else { yaw = R(TAU); _b.set(Math.cos(yaw), 0, Math.sin(yaw)).addScaledVector(_n, -(_b.dot(_n))); _b.normalize(); }
    _a.crossVectors(_b, _n); _m.makeBasis(_a, _b, _n); _q.setFromRotationMatrix(_m); const sz = wall ? size * 1.55 : size * 1.35; _c.copy(p).addScaledVector(_n, .006 + .004 * Math.random()); if (wall) _c.addScaledVector(_b, -.20 * sz); _s.set(wall && Math.random() < .5 ? sz : sz, sz, 1); _m.compose(_c, _q, _s);
    splats.setMatrixAt(i, _m); splats.instanceMatrix.needsUpdate = true; sCell.setXYZW(i, mat * 16 + (small ? 8 + wall * 2 + Math.floor(R(2)) : wall * 4 + Math.floor(R(4))), time, wall, R(48, 70)); sCell.needsUpdate = true; sPos[i].copy(p); sBirth[i] = time; splats.count = Math.max(splats.count, i + 1);
  }
  // ---------------------------------------------------------------- droplets: teardrops stretched along their velocity
  const dg = new THREE.SphereGeometry(1, 7, 5); { const p = dg.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < 0) { const k = 1 - .55 * y * y; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } } dg.computeVertexNormals(); }
  const dK = new THREE.InstancedBufferAttribute(new Float32Array(ND), 1); dg.setAttribute('aK', dK); const dk = new Uint8Array(ND);
  const dm = new THREE.MeshStandardMaterial({ roughness: .12 }); dm.onBeforeCompile = s => { Object.assign(s.uniforms, { uC, uGoo }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aK; varying float vK;').replace('#include <project_vertex>', '#include <project_vertex>\nvK = aK;\n' + HEAD_FADE); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uC[15]; uniform float uGoo; varying float vK;').replace('#include <map_fragment>', 'diffuseColor.rgb = vK > 1.5 ? uC[10] : vK > .5 ? uC[5] : uC[0]*.8;')
    .replace('#include <opaque_fragment>', '{ vec3 Vd=normalize(vViewPosition); vec3 up=(viewMatrix*vec4(0.,1.,0.,0.)).xyz; outgoingLight += diffuseColor.rgb*(.10+uGoo*.6+min(vK,1.0)*.35+step(1.5,vK)*2.2) + vec3(.16)*smoothstep(.72,.95,.5+.5*dot(reflect(-Vd,normal),up)); }\n#include <opaque_fragment>'); };
  const drops = new THREE.InstancedMesh(dg, dm, ND); drops.frustumCulled = false; drops.count = 0; drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(drops);
  const dp = new Float32Array(ND * 3), dv = new Float32Array(ND * 3), dl = new Float32Array(ND * 3), dr = new Float32Array(ND), dt_ = new Float32Array(ND); let dn = 0, probe = 0;
  function drop(p, x, y, z, r, life = 1.6) { let i = dn; if (dn >= ND) i = Math.floor(R(ND)); else dn++; dp[i * 3] = dl[i * 3] = p.x; dp[i * 3 + 1] = dl[i * 3 + 1] = p.y; dp[i * 3 + 2] = dl[i * 3 + 2] = p.z; dv[i * 3] = x; dv[i * 3 + 1] = y; dv[i * 3 + 2] = z; dr[i] = r; dt_[i] = life; dk[i] = mat; }
  function kill(i) { const j = --dn; if (i !== j) { for (let k = 0; k < 3; k++) { dp[i * 3 + k] = dp[j * 3 + k]; dv[i * 3 + k] = dv[j * 3 + k]; dl[i * 3 + k] = dl[j * 3 + k]; } dr[i] = dr[j]; dt_[i] = dt_[j]; dk[i] = dk[j]; } }
  /** cone spray: ribbons of droplets that share a heading so they read as ropes, not as confetti */
  function spray(p, dir, n, speed, spread, size) {
    const D = _d.copy(dir); if (!(D.lengthSq() > 1e-6)) D.set(0, 1, 0); D.normalize(); const rib = Math.max(2, Math.round(n / 7)); let hx = 0, hy = 0, hz = 0;
    for (let i = 0; i < n; i++) { if (i % 7 === 0) { hx = D.x + (R(2) - 1) * spread; hy = D.y + (R(2) - 1) * spread + .12; hz = D.z + (R(2) - 1) * spread; const l = Math.hypot(hx, hy, hz) || 1; hx /= l; hy /= l; hz /= l; } const v = speed * (.45 + .75 * ((i % 7) / 7)) * R(.85, 1.15), j = .10; drop(p, hx * v + (R(2) - 1) * j * v, hy * v + (R(2) - 1) * j * v + .6, hz * v + (R(2) - 1) * j * v, size * (.32 + Math.pow(R(), 3) * 1.5), R(.9, 2.0)); } return rib;
  }
  // ---------------------------------------------------------------- soft red puffs, only for the first instant of a hit
  const pcv = document.createElement('canvas'); pcv.width = pcv.height = 128; { const g = pcv.getContext('2d'); for (let i = 0; i < 40; i++) { const a = R(TAU), q = R() * 34, r = R(10, 28), x = 64 + Math.cos(a) * q, y = 64 + Math.sin(a) * q; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); } }
  const pg = new THREE.PlaneGeometry(1, 1), pA = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4), pB = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4); pg.setAttribute('aP', pA); pg.setAttribute('aV', pB);
  const pm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT, uC, uM: { value: new THREE.CanvasTexture(pcv) } }, vertexShader: 'attribute vec4 aP,aV; uniform float uT; varying vec2 vU; varying float vA, vK; void main(){ float L=abs(aV.w); float sm=step(50.,L); L-=sm*100.; vK=aV.w<0.?1.:sm*2.; float t=(uT-aP.w)/L; vU=uv; vA=0.; if(t<0.||t>1.||L<=0.){gl_Position=vec4(2.,2.,2.,1.);return;} float s=(.12+.55*sqrt(t))*(.6+L)*(1.+sm*1.4); vec4 mv=viewMatrix*vec4(aP.xyz+aV.xyz*(1.-exp(-t*3.))*.33+vec3(0.,sm*.9*t-(1.-sm)*.25*t*t,0.),1.); float a=aP.w*43.; vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy; mv.xy+=q*s; vA=(1.-t)*(1.-t)*smoothstep(.5,1.1,-mv.z); gl_Position=projectionMatrix*mv; }', fragmentShader: 'uniform sampler2D uM; uniform vec3 uC[15]; varying vec2 vU; varying float vA, vK; void main(){ float a=texture2D(uM,vU).a*vA; if(a<.01) discard; gl_FragColor=vec4(vK>1.5?uC[11]*1.6:vK>.5?uC[5]*.8:uC[0]*.55,a*(.75-step(1.5,vK)*.2)); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
  const puffs = new THREE.InstancedMesh(pg, pm, NP); puffs.frustumCulled = false; puffs.renderOrder = 3; puffs.visible = false; group.add(puffs); let pHead = 0, puffEnd = 0;
  function puff(p, v, life) { const i = pHead; pHead = (pHead + 1) % NP; pA.setXYZW(i, p.x + R(-.05, .05), p.y + R(-.05, .05), p.z + R(-.05, .05), time); pB.setXYZW(i, v.x + R(-1, 1), v.y + R(-.6, 1), v.z + R(-1, 1), mat === 2 ? life + 100 : mat ? -life : life); pA.needsUpdate = pB.needsUpdate = true; puffEnd = Math.max(puffEnd, time + life + .2); }
  // ---------------------------------------------------------------- chunks
  const inst = {}, chunks = Array.from({ length: NC }, () => ({ on: false, type: '', slot: 0, p: new V3(), v: new V3(), q: new Q4(), w: new V3(), r: .1, h: .05, sc: 1, t: 0, sleep: false, rest: 0, trail: 0, hits: 0, col: new THREE.Color(1, 1, 1), n: new V3(0, 1, 0) })); let built = false, cMat = null, wMat = null;
  function build() { built = true; const pos = new THREE.BufferAttribute(A.p, 3), uv = new THREE.BufferAttribute(A.a.uv, 2, true), ex = new Uint8Array(A.a.ex); for (let i = 1; i < ex.length; i += 4) ex[i] = 150; for (const t of ['slab', 'maul', 'gate', 'cskull', 'carm']) for (const v of A.a[t]) ex[v * 4 + 1] = 112; const exa = new THREE.BufferAttribute(ex, 4, true); cMat = creatureMaterial({ c: A.c, n: A.n, m: A.m }, { skinned: false }); cMat.side = THREE.DoubleSide; cMat.userData.U.uBlood.value = .95; wMat = creatureMaterial({ c: A.c, n: A.n, m: A.m }, { skinned: false, palette: waxPalette, glow: .8 }); wMat.side = THREE.DoubleSide; wMat.userData.U.uBlood.value = .55;
    for (const t of TYPES) { const g = new THREE.BufferGeometry(); g.setAttribute('position', pos); g.setAttribute('uv', uv); g.setAttribute('ex', exa); g.setIndex(new THREE.BufferAttribute(A.a[t], 1)); g.boundingSphere = new THREE.Sphere(new V3(), 1); const m = new THREE.InstancedMesh(g, WAXY.has(t) ? wMat : cMat, CAP); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3).fill(1), 3); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; m.visible = false; group.add(m); inst[t] = { m, use: new Array(CAP).fill(null) }; } }
  if (A) build(); else loadGore().then(() => built || build());
  function free(c) { if (!c.on) return; c.on = false; const I = inst[c.type]; I.use[c.slot] = null; _m.makeScale(0, 0, 0); I.m.setMatrixAt(c.slot, _m); I.m.instanceMatrix.needsUpdate = true; let hi = 0; for (let i = 0; i < CAP; i++) if (I.use[i]) hi = i + 1; I.m.count = hi; I.m.visible = hi > 0; }
  function oldest(f) { let o = null; for (const c of chunks) if (c.on && (!f || f(c)) && (!o || c.t > o.t)) o = c; return o; }
  function chunk(type, p, vx, vy, vz, color, sc = 1, q) {
    if (!built || level !== 'feral') return null; const I = inst[type]; let slot = I.use.indexOf(null); if (slot < 0) { const o = oldest(c => c.type === type); slot = o.slot; free(o); } let c = chunks.find(x => !x.on); if (!c) { c = oldest(); free(c); }
    c.on = true; c.mir = false; c.type = type; c.slot = slot; I.use[slot] = c; c.p.copy(p); c.v.set(vx, vy, vz); if (q) c.q.copy(q); else c.q.set(R(-1, 1), R(-1, 1), R(-1, 1), R(-1, 1)).normalize(); c.w.set(R(-1, 1), R(-1, 1), R(-1, 1)).multiplyScalar(R(4, 13)); const h = A.head.types[type]; c.r = h.r * sc; c.h = h.h * sc; c.sc = sc; c.t = 0; c.sleep = false; c.rest = 0; c.trail = 0; c.hits = 0;
    c.k = mat; c.fl = 1; if (WAXY.has(type)) _col.setScalar(.488); else _col.set(color ?? 0x8a4b22); if (mat === 2) _col.lerp(SOOT, .82); I.m.setColorAt(slot, _col); I.m.instanceColor.needsUpdate = true; I.m.count = Math.max(I.m.count, slot + 1); I.m.visible = true; put(c); return c;
  }
  function put(c) { const s = c.sc * (c.t > 24 ? Math.max(0, 1 - (c.t - 24) / 1.2) : 1); _m.compose(c.p, c.q, _s.set(c.mir ? -s : s, s, s)); if (c.fl !== 1) { const e = _m.elements; e[1] *= c.fl; e[5] *= c.fl; e[9] *= c.fl; e[13] -= c.h * .8 * (1 - c.fl); } const m = inst[c.type].m; m.setMatrixAt(c.slot, _m); m.instanceMatrix.needsUpdate = true; }
  function stepChunk(c, dt) {
    mat = c.k;
    c.t += dt; if (c.t > 25.2) return free(c); if (c.sleep) { if (c.t > 24) put(c); return; }
    c.v.y -= 9.81 * dt; const sp = c.v.length(), mv = sp * dt; const rad = Math.max(.028, c.h * .8);
    if (mv > 1e-5) { _a.copy(c.v).divideScalar(sp); const hit = ray(c.p, _a, mv + rad);
      if (hit) { const n = _n.copy(hit.normal); const vn = c.v.dot(n); c.n.copy(n); c.p.copy(hit.point).addScaledVector(n, rad + .002); c.hits++;
        if (vn < 0) { const imp = -vn; c.v.addScaledVector(n, -vn * (1 + (imp > .9 ? .34 : 0))); _b.copy(c.v).addScaledVector(n, -c.v.dot(n)); c.v.addScaledVector(_b, -Math.min(1, .38 + 3 * dt)); c.w.multiplyScalar(.62).addScaledVector(_b.cross(n), -3 / Math.max(.05, c.r)); if (c.w.length() > 14) c.w.setLength(14);
          if (imp > 1.1 && c.hits < 5) { _c.copy(hit.point); _d.copy(n); splat(_c, _d, clamp(.22 + imp * .055 + c.r * .6, .2, .75)); spray(_c, _d, 3 + Math.floor(imp), 1.2 + imp * .25, .7, .009); c.p.copy(_c).addScaledVector(_d, rad + .002); } }
        if (c.v.length() < .55) { c.rest += dt + .03; } else c.rest = 0; if (c.rest > .12 && c.n.y > .5) { c.sleep = true; c.v.set(0, 0, 0); settle(c); } }
      else c.p.addScaledVector(c.v, dt); }
    const wl = c.w.length(); if (!c.sleep && wl > 1e-3) { _q.setFromAxisAngle(_a.copy(c.w).divideScalar(wl), wl * dt); c.q.premultiply(_q); } c.w.multiplyScalar(1 - .5 * dt);
    c.trail -= dt; if (!c.sleep && c.trail < 0 && c.t < 1.6 && sp > 1.5 && c.type !== 'eye') { c.trail = .035; drop(c.p, c.v.x * .5 + R(-.4, .4), c.v.y * .5 + R(-.3, .5), c.v.z * .5 + R(-.4, .4), .010 * R(.5, 1.2), 1.2); }
    if (c.p.y < (world && world.killY !== undefined ? world.killY : -60)) return free(c); put(c);
  }
  /** lay a resting piece on its flattest side */
  function settle(c) { const g = inst[c.type].m.geometry, ix = g.index.array, P = A.p; if (!g.userData.flat) { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const i of ix) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); } const e = hi.map((h, k) => h - lo[k]); g.userData.flat = e.indexOf(Math.min(...e)); }
    _a.set(0, 0, 0).setComponent(g.userData.flat, 1).applyQuaternion(c.q); if (_a.dot(c.n) < 0) _a.negate(); _q.setFromUnitVectors(_a, c.n); c.q.premultiply(_q); }
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

  /** o: spray (blood amount, 1), fling (piece speed, 1), flat (pieces squashed to this and thrown low), burnt (pieces charred, trailing embers), splats (false: none) */
  function burstWith(who, dir, color, kind, o = {}) {
      const P = n => who.point ? who.point(n, new V3()) : who.clone().add(OFF[n]); if (who.point && color === undefined) color = who.color; kind = kind || kindOf(who, color); mat = kind === 'tallow' ? 1 : 0; const D = new V3().copy(dir || UP); if (D.lengthSq() > 1e-6) D.normalize(); const chest = P('chest');
      const sk = o.spray ?? 1, fl = o.fling ?? 1, flat = o.flat || 0;
      if (sk > 0) { spray(chest, UP, Math.round(60 * sk), 5.2, .75, .019); spray(chest, D.lengthSq() ? D : UP, Math.round(70 * sk), 6.8, .45, .020); for (let i = 0; i < 3; i++) { _c.set(R(-1, 1), R(.1, .8), R(-1, 1)); spray(chest, _c.clone(), Math.round(26 * sk), 5, .22, .017); } for (let i = 0; i < Math.round(12 * sk); i++) puff(chest, _c.set(D.x * 2 + R(-2.5, 2.5), R(0, 3), D.z * 2 + R(-2.5, 2.5)), R(.45, .8)); }
      const bm = mat; if (o.burnt) mat = 2;
      const go = (t, at, s = 1, pow = 1, mir = 0) => { const p = P(at), ox = p.x - chest.x, oz = p.z - chest.z; p.x += R(-.05, .05); p.y += R(-.04, .06); p.z += R(-.05, .05);
        const c = flat ? chunk(t, p, (D.x * 1.2 + ox * 9 + R(-2.6, 2.6) * pow), .4 + R(1.0), (D.z * 1.2 + oz * 9 + R(-2.6, 2.6) * pow), color, s * 1.12)
          : chunk(t, p, (D.x * 2.6 + ox * 6 + R(-1.7, 1.7) * pow) * fl, (2.4 + R(2.6) * pow + D.y * 2) * fl, (D.z * 2.6 + oz * 6 + R(-1.7, 1.7) * pow) * fl, color, s);
        if (c && flat) { c.fl = flat; put(c); } if (c && (mir || at === 'elbowL')) { c.mir = true; put(c); } };
      for (const g of BURST[kind] || BURST.ape) go(...g);
      mat = bm; if (o.splats === false) return;
      const f = ray(chest, _b.set(0, -1, 0).clone(), 4); if (f) splat(f.point, f.normal, 1.25); for (let i = 0; i < 7; i++) { const a = i / 7 * TAU + R(.6); const h = ray(chest, new V3(Math.cos(a), R(-.55, .15), Math.sin(a)).normalize(), 3.4); if (h) splat(h.point, h.normal, R(.5, 1.0)); } if (D.lengthSq()) { const h = ray(chest, D, 5); if (h) splat(h.point, h.normal, 1.2); }
  }

  const api = {
    group,
    /** kind (optional): 'ape' or a monster id. Tallow is also recognised by its colour. */
    hit(point, dir, power = .5, color, kind) {
      mat = (kind || kindOf(null, color)) === 'tallow' ? 1 : 0;
      const pw = clamp(power, 0, 1); _a.copy(dir); if (!(_a.lengthSq() > 1e-6)) _a.set(0, 1, 0); _a.normalize(); const D = _a.clone();
      spray(point, D, Math.round(8 + 34 * pw), 2.2 + 4.2 * pw, .42, .010 + .009 * pw); if (pw > .35) spray(point, D.clone().negate(), Math.round(10 * pw), 1.4 + 1.6 * pw, .6, .009); for (let i = 0; i < 1 + Math.round(3 * pw); i++) puff(point, D.clone().multiplyScalar(2 + 3 * pw), .28 + .22 * pw);
      const h = ray(point, D, 2.6); if (h) splat(h.point, h.normal, .28 + .50 * pw); const f = ray(point, _b.set(D.x * .35, -1, D.z * .35).normalize(), 3); if (f) splat(f.point, f.normal, .22 + .34 * pw); if (pw > .7 && level === 'feral') chunk(mat ? 'wlump' : 'meat', point, D.x * 2.5 + R(-1, 1), 2 + R(1.5), D.z * 2.5 + R(-1, 1), color, R(.45, .7));
    },
    limb(point, dir, color, side, kind) {
      const who = kind || kindOf(null, color); mat = who === 'tallow' ? 1 : 0;
      _a.copy(dir); if (!(_a.lengthSq() > 1e-6)) _a.set(0, 1, 0); const D = _a.normalize().clone(); spray(point, D, 46, 5.2, .35, .017); spray(point, _b.copy(UP).clone(), 24, 3.6, .45, .014); for (let i = 0; i < 4; i++) puff(point, D.clone().multiplyScalar(3), .5);
      const c = chunk(ARMOF[who] || 'arm', point, D.x * 3.2 + R(-.6, .6), 2.6 + D.y * 1.5, D.z * 3.2 + R(-.6, .6), color, 1); if (c && side === 'left') { c.mir = true; c.w.multiplyScalar(-1); put(c); } // the model is a right arm: mirrored, it is a true left one
      chunk(mat ? 'wlump' : who === 'knucklewright' ? 'slab' : 'meat', point, D.x * 2 + R(-1, 1), 2.2, D.z * 2 + R(-1, 1), color, .6);
      const h = ray(point, D, 3.5); if (h) splat(h.point, h.normal, .85); const f = ray(point, _b.set(0, -1, 0), 3); if (f) splat(f.point, f.normal, .75);
    },
    burst(who, dir, color, kind) { burstWith(who, dir, color, kind); },
    /** A monster's kill. target = a body (as burst) or a point. Each killer leaves its own mess, at every gore level:
     *  choirmaw (BONE GUY) raked open, bone shards; knucklewright (KNUCKLE GUY) pressed flat into the floor; tallow (FIRE GUY) cooked: embers, soot, smoke.
     *  goo = neon slime only (smoke and embers are fire, not gore, so FIRE GUY keeps them); bloody = blood, nobody comes apart; feral = everything. */
    monsterKill(target, dir, victimColor, killerKind) {
      const who = target && target.point ? target : target && target.isVector3 ? target : Array.isArray(target) ? new V3(+target[0] || 0, +target[1] || 0, +target[2] || 0) : null; if (!who) return;
      const D = new V3().copy(dir && dir.isVector3 ? dir : Array.isArray(dir) ? _a.set(+dir[0] || 0, +dir[1] || 0, +dir[2] || 0) : UP); if (!(D.lengthSq() > 1e-6)) D.copy(UP); D.normalize();
      if (who.point && victimColor === undefined) victimColor = who.color; const vk = kindOf(who, victimColor), vmat = vk === 'tallow' ? 1 : 0, chest = who.point ? who.point('chest', new V3()) : who.clone().add(OFF.chest);
      if (killerKind === 'knucklewright') { // pressed flat: a pancake on the floor, a ring of spatter, every piece squashed
        mat = vmat; const f = ray(chest, _b.set(0, -1, 0).clone(), 4), floor = f ? f.point.clone() : chest.clone().add(_c.set(0, -.45, 0)), fn = f ? f.normal.clone() : UP.clone();
        splat(floor, fn, 1.9); for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + R(.5), q = R(.75, 1.5); _c.set(chest.x + Math.cos(a) * q, chest.y + .2, chest.z + Math.sin(a) * q); const h = ray(_c, _b.set(0, -1, 0), 3); if (h) splat(h.point, h.normal, R(.35, .7)); }
        for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + R(.4); spray(floor.clone().addScaledVector(fn, .08), _c.set(Math.cos(a), .06, Math.sin(a)).clone(), 16, R(3.5, 6), .16, .017); }
        spray(chest, D, 26, 3.5, .5, .018); for (let i = 0; i < 8; i++) puff(floor.clone().addScaledVector(fn, .1), _c.set(R(-3, 3), R(0, .5), R(-3, 3)), R(.5, .8));
        for (let i = 0; i < 6; i++) { const a = R(TAU); const h = ray(chest, new V3(Math.cos(a), R(-.2, .1), Math.sin(a)).normalize(), 3); if (h) splat(h.point, h.normal, R(.45, .9)); }
        burstWith(who, D, victimColor, vk, { spray: 0, flat: .34, splats: false }); return;
      }
      if (killerKind === 'tallow') { // cooked: less blood (it is sealed), embers and soot, smoke rolling up, burnt pieces
        burstWith(who, D, victimColor, vk, { spray: .45, burnt: true });
        mat = 2; spray(chest, UP, 46, 3.4, .9, .014); spray(chest, D, 24, 4.5, .5, .012); for (let i = 0; i < 9; i++) puff(chest, _c.set(D.x + R(-1.2, 1.2), R(.5, 2.2), D.z + R(-1.2, 1.2)), R(1.2, 2.2));
        const f = ray(chest, _b.set(0, -1, 0).clone(), 4); if (f) splat(f.point, f.normal, 1.45); const h = ray(chest, D, 4); if (h) splat(h.point, h.normal, 1.0); mat = vmat; return;
      }
      // choirmaw / default: raked open by bone claws, then splintered
      burstWith(who, D, victimColor, vk, { fling: 1.15 }); mat = vmat;
      _c.crossVectors(D, UP); if (_c.lengthSq() < 1e-4) _c.set(1, 0, 0); _c.normalize(); const side = _c.clone();
      for (let k = -1; k <= 1; k++) spray(chest.clone().addScaledVector(side, k * .11), D, 24, 7.2, .14, .017); // three claw ropes
      for (let k = -1; k <= 1; k++) { const h = ray(chest.clone().addScaledVector(side, k * .2), D, 5); if (h) splat(h.point, h.normal, .9); }
      const SH = ['ribs', 'spine', 'jaw', 'ribs', 'spine', 'ribs', 'jaw', 'spine'];
      for (let i = 0; i < SH.length; i++) { const v = R(5, 9); _c.set(D.x + R(-.7, .7), D.y + R(.1, .9), D.z + R(-.7, .7)).normalize(); chunk(SH[i], chest, _c.x * v, _c.y * v + 1.5, _c.z * v, victimColor, R(.30, .48)); }
    },
    /** the world's ray test, for effects that need to find a surface (monsterfx.js) */
    ray: (o, d, m) => ray(o, d, m),
    splat, chunk,
    update(dt) {
      dt = clamp(Number.isFinite(dt) ? dt : .014, 0, .05); time += dt; uT.value = time; if (built) for (const c of chunks) if (c.on) stepChunk(c, dt);
      const g = 9.81 * dt; for (let i = dn - 1; i >= 0; i--) { dt_[i] -= dt; if (dt_[i] <= 0) { kill(i); continue; } const k = i * 3; dv[k + 1] -= dk[i] === 2 ? g * .22 : g; const dr_ = 1 - .35 * dt; dv[k] *= dr_; dv[k + 2] *= dr_; dp[k] += dv[k] * dt; dp[k + 1] += dv[k + 1] * dt; dp[k + 2] += dv[k + 2] * dt; }
      // a dozen droplets a frame get a real collision test, round robin
      for (let q = 0; q < 12 && dn > 0; q++) { probe = (probe + 1) % dn; const i = probe, k = i * 3; _a.set(dl[k], dl[k + 1], dl[k + 2]); _b.set(dp[k], dp[k + 1], dp[k + 2]).sub(_a); const L = _b.length(); if (L < .02) continue; _b.divideScalar(L); const h = ray(_a, _b, L + .02); if (h) { mat = dk[i]; if (dr[i] > .008) splat(h.point, h.normal, R(.07, .10) + dr[i] * 7); kill(i); } else { dl[k] = dp[k]; dl[k + 1] = dp[k + 1]; dl[k + 2] = dp[k + 2]; } }
      for (let i = 0; i < dn; i++) { const k = i * 3; _a.set(dv[k], dv[k + 1], dv[k + 2]); const s = _a.length(), r = dr[i] * Math.min(1, dt_[i] * 5); _q.setFromUnitVectors(UP, s > .01 ? _a.divideScalar(s) : UP); _m.compose(_b.set(dp[k], dp[k + 1], dp[k + 2]), _q, _s.set(r * .62, r * (1 + Math.min(5, s * .60)), r * .62)); drops.setMatrixAt(i, _m); dK.array[i] = dk[i]; }
      if (dn || drops.count) drops.instanceMatrix.needsUpdate = dK.needsUpdate = true; drops.count = dn; drops.visible = dn > 0; splats.visible = splats.count > 0; puffs.visible = time < puffEnd;
    },
    setLevel(l) {
      level = l === 'goo' || l === 'bloody' ? l : 'feral'; const goo = level === 'goo'; (goo ? PAL.goo : PAL.blood).forEach((c, i) => uC.value[i].setRGB(...c)); (goo ? PAL.goo : PAL.wax).forEach((c, i) => uC.value[i + 5].setRGB(...c)); for (let i = 0; i < 3; i++) { gorePalette.value[i].copy(uC.value[i]); waxPalette.value[i].copy(uC.value[i + 5]); } uGoo.value = level === 'goo' ? 1 : 0; if (level !== 'feral' && built) for (const c of chunks) free(c);
    },
    clear() { if (built) for (const c of chunks) free(c); dn = 0; drops.count = 0; splats.count = 0; sHead = tHead = 0; for (let i = 0; i < NS; i++) { sCell.setW(i, 0); sBirth[i] = -1e9; } sCell.needsUpdate = true; puffEnd = 0; for (let i = 0; i < NP; i++) pB.setW(i, 0); pB.needsUpdate = true; },
    stats: () => ({ chunks: chunks.filter(c => c.on).length, awake: chunks.filter(c => c.on && !c.sleep).length, drops: dn, splats: splats.count }),
    dispose() { group.removeFromParent(); }
  };
  api.setLevel('feral'); return api;
}
const OFF = { chest: new V3(0, -.3, .05), hips: new V3(0, -.42, .06), head: new V3(), shoulderL: new V3(-.22, -.22, .05), shoulderR: new V3(.22, -.22, .05), elbowL: new V3(-.4, -.4, .05), elbowR: new V3(.4, -.4, .05) };
