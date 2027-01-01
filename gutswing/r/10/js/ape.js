// GUTSWING - every creature body: one skinned draw, analytic arm IK, sever/wound/infect. Legless: head, torso with a rounded base, two arms.
// Meshes and textures are sculpted + baked by gutswing-tools/chars (see build_char.py). monster.js builds on createBody().
import * as THREE from 'three';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, M4 = THREE.Matrix4;
const BASE = new URL('../assets/', import.meta.url).href;
const D2R = Math.PI / 180;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const damp = (r, dt) => 1 - Math.exp(-r * dt);

// Relaxed grip -> game hand. Grip space has the palm facing inwards; roll it towards the floor like an ape on its knuckles.
export const HAND_TUNE = { roll: 32 * D2R, pitch: 10 * D2R };

/** Read a GUTS binary: header json + typed arrays. */
export async function loadBin(name) {
  const r = await fetch(BASE + name); if (!r.ok) throw new Error('asset ' + name + ' ' + r.status);
  let buf = await r.arrayBuffer(); buf = await new Response(new Blob([buf.slice(4)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
  const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), off = 4 + n, a = {};
  for (const k in head.a) { const [t, o, c] = head.a[k]; if (t !== 'u2') { a[k] = new Uint8Array(buf, off + o, c); continue; }
    // undo byte planes, zigzag and stride delta
    const B = new Uint8Array(buf, off + o, c * 2), w = a[k] = new Uint16Array(c), st = c % 3 ? 2 : 3; for (let i = 0; i < c; i++) { const z = B[i] | B[c + i] << 8, d = (z >> 1) ^ -(z & 1); w[i] = i < st ? d : w[i - st] + d; } }
  return { head, a };
}
const texLoader = new THREE.TextureLoader();
export async function loadTex(name, srgb, aniso = 4) {
  const t = await texLoader.loadAsync(BASE + name); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
export async function loadCharacter(name) {
  const [bin, c, n, m] = await Promise.all([loadBin(name + '.bin'), loadTex(name + '_c.webp', true), loadTex(name + '_n.webp', false), loadTex(name + '_m.webp', false, 1)]);
  const { head, a } = bin, N = a.pos.length / 3, pos = new Float32Array(a.pos.length);
  for (let i = 0; i < pos.length; i++) pos[i] = a.pos[i] * head.s + head.o[i % 3];
  const at = { position: new THREE.BufferAttribute(pos, 3), uv: new THREE.BufferAttribute(a.uv, 2, true) };
  if (a.si) { at.skinIndex = new THREE.BufferAttribute(a.si, 4); at.skinWeight = new THREE.BufferAttribute(a.sw, 4, true); }
  if (a.ex) at.ex = new THREE.BufferAttribute(a.ex, 4, true);
  return { head, a, N, pos, at, c, n, m, geos: new Map() };
}
/** Geometry that shares every vertex buffer and only owns an index stitched from named groups. */
export function stitch(A, key, groups) {
  let g = A.geos.get(key); if (g) return g;
  let n = 0; for (const k of groups) n += A.a[k].length;
  const ix = new Uint16Array(n); n = 0; for (const k of groups) { ix.set(A.a[k], n); n += A.a[k].length; }
  g = new THREE.BufferGeometry(); for (const k in A.at) g.setAttribute(k, A.at[k]); g.setIndex(new THREE.BufferAttribute(ix, 1));
  g.boundingSphere = new THREE.Sphere(new V3(), 3); A.geos.set(key, g); return g;
}

// ------------------------------------------------------------------ shared creature shader
export const MAXW = 6;
// Bloodshot eyes (imposter, r/10). The ape's right eyeball in bind space (ape_model.py head(): centre and radius after the
// head's HEADK scale; both apes share it, x is mirrored for the left eye). uBS 0..1 turns the whites red with veins that
// fade out with distance instead of shimmering, the iris hot red, the lids raw, plus a red glow so it reads at 6-8 m.
// Only the eyeball itself (low roughness in the mask inside the sphere) and the skin just around it are touched; at uBS 0
// the branch is skipped and nothing else changes. Same draw call, one float uniform.
const EYE = [.0464, .0150, -.1102, .0258];
const EYE_GLSL = `
        if (uBS > .004) { vec3 q = vec3(abs(vB.x), vB.y, vB.z) - uEye.xyz; float d = length(q)/uEye.w;
          if (d < 1.7) {
            float e = (1.0-smoothstep(1.12,1.22,d))*(1.0-smoothstep(.28,.36,mk.g)), lid = (1.0-smoothstep(1.04,1.60,d))*(1.0-e);
            float rr = length(q.xy)/uEye.w, an = atan(q.y, q.x), front = 1.0-smoothstep(-.35,.15,q.z/uEye.w);
            float n1 = an*1.4324 + .10*sin(rr*7.0+an*5.0) + .05*sin(rr*23.0+an*2.0), n2 = an*2.7056 + .14*sin(rr*11.0-an*4.0) + .07*sin(rr*29.0)+.4;   // 9 and 17 veins round the eye
            float w1 = fwidth(n1), w2 = fwidth(n2), v1 = 1.0-smoothstep(.06, .0601+w1*1.5, abs(fract(n1)-.5)), v2 = 1.0-smoothstep(.04, .0401+w2*1.5, abs(fract(n2)-.5));
            float vein = max(v1*(1.0-smoothstep(.12,.40,w1)), v2*smoothstep(.55,.95,rr)*(1.0-smoothstep(.10,.30,w2)))*smoothstep(.30,.70,rr);
            float iris = (1.0-smoothstep(.50,.64,rr))*front, keep = smoothstep(.025,.07,dot(alb,vec3(.333)));      // the pupil stays black
            vec3 sc = mix(vec3(.60,.070,.050), vec3(.26,.006,.008), vein), ir = vec3(.80,.045,.015);
            alb = mix(alb, mix(sc, ir, iris*keep), e*uBS*mix(.92, keep, iris));
            alb = mix(alb, alb*vec3(1.30,.50,.45)+vec3(.045,.0,.0), lid*uBS*.65);
            gBS = e*uBS*mix(1.0,keep,iris)*(.35+.65*iris)*(1.0-.55*vein) + lid*uBS*.05; gRough = mix(gRough, .10, e*uBS); } }`;
export function creatureMaterial(A, opt = {}) {
  const U = opt.U || {
    uN: { value: A.n }, uM: { value: A.m }, uTint: { value: new THREE.Color(1, 1, 1) }, uBlood: { value: 0 }, uWn: { value: 0 },
    uW: { value: Array.from({ length: MAXW }, () => new THREE.Vector4(0, 0, 0, 0)) }, uGlow: { value: opt.glow ?? 1 }, uRim: { value: opt.rim ?? 1 }, uGore: opt.palette ?? gorePalette, uFl: { value: new THREE.Vector4(0, 0, 0, 0) }, uHF: { value: new THREE.Vector3(0, 0, 0) }, uHI: { value: new THREE.Vector2(0, 0) },
    uBS: { value: 0 }, uEye: { value: new THREE.Vector4(EYE[0], EYE[1], EYE[2], EYE[3]) }
  };
  const mat = new THREE.MeshStandardMaterial({ map: opt.px ? A.px : A.c, roughness: 1, metalness: 0, flatShading: true });
  mat.userData.U = U;
  const skinned = opt.skinned !== false, eyes = !!opt.eyes && !opt.px;
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 ex; varying mat3 vSk; varying vec3 vB; varying vec2 vEx;')
      .replace('#include <project_vertex>', `
        vB = position; vEx = ex.yz;
        #ifdef USE_SKINNING
          mat3 sm = mat3(boneMatX)*skinWeight.x + mat3(boneMatY)*skinWeight.y + mat3(boneMatZ)*skinWeight.z + mat3(boneMatW)*skinWeight.w;
        #else
          mat3 sm = mat3(1.0);
          #ifdef USE_INSTANCING
            sm = mat3(instanceMatrix);
          #endif
        #endif
        vSk = normalMatrix * sm; vSk[0] *= ex.x*2.0-1.0;
        #include <project_vertex>`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying mat3 vSk; varying vec3 vB; varying vec2 vEx;
        uniform sampler2D uN, uM; uniform vec3 uTint; uniform float uBlood, uGlow, uRim; uniform int uWn; uniform vec4 uW[${MAXW}]; uniform vec3 uGore[3];
        float gWet, gGlow, gRough;${opt.wax ? ' uniform vec4 uFl; uniform vec3 uHF; uniform vec2 uHI; float gWax;' : ''}${eyes ? ' uniform float uBS; uniform vec4 uEye; float gBS = 0.0;' : ''}`)
      .replace('#include <map_fragment>', `
        vec3 alb = texture2D(map, vMapUv).rgb, mk = texture2D(uM, vMapUv).rgb, nt = texture2D(uN, vMapUv).xyz*2.0-1.0;
        gRough = mk.g; gWet = min(mk.b*2.0,1.0); gGlow = max(mk.b*2.0-1.0,0.0);
        
        #if defined(USE_COLOR) || defined(USE_INSTANCING_COLOR)
          alb *= mix(vec3(1.0), vColor*2.05, mk.r);
        #else
          ${opt.wax ? 'gWax = mk.r;' : 'alb *= mix(vec3(1.0), uTint, mk.r);'}
        #endif
${eyes ? EYE_GLSL + '\n' : ''}        float jag = dot(nt, vec3(.55,.35,-.5)) + (mk.g-.6)*1.5;
        float bl = 0.0, deep = 0.0, lip = 0.0;
        if (uBlood > 0.004) { float e = vEx.x + jag*.30 + .10*sin(vB.x*47.0+vB.y*39.0)*sin(vB.z*53.0-vB.y*27.0); bl = smoothstep(1.06-uBlood*.62, 1.20-uBlood*.62, e)*step(.05,vEx.x); }
        for (int i=0;i<${MAXW};i++) { if (i>=uWn) break; vec3 q = vB-uW[i].xyz; float r = uW[i].w; vec3 s = q; s.y *= s.y<0.0 ? .40 : 1.15; float d = length(s)/r + jag*.42;
          if (d > 1.4) continue; bl = max(bl, 1.0-smoothstep(.55,1.1,d));
          float ph = float(i)*1.7+.6; vec3 A = vec3(cos(ph)*.8,sin(ph),cos(ph)*.6), B = vec3(-sin(ph)*.8,cos(ph),-sin(ph)*.6); float u = dot(q,A)/r+jag*.05, v = dot(q,B)/r;
          float g = abs(fract(u*2.2+.5)-.5)/2.2 - .115*(1.0-v*v*1.5) + step(.68,abs(u))*9.0; // three claw slashes
          lip = max(lip, 1.0-smoothstep(.035,.075,abs(g-.03))); deep = max(deep, 1.0-smoothstep(-.02,.02,g)); }
        vec3 bc = mix(uGore[0], uGore[1], clamp(.5+jag*.8,0.0,1.0));
        alb = mix(alb, bc*(.45+.9*dot(alb,vec3(.6))), bl*.90); alb = mix(alb, uGore[0]*1.15+.04, lip*.75); alb = mix(alb, uGore[2]*(.35+.9*jag*jag), deep);
        nt.xy += deep*.9*vec2(sin(vB.y*260.0+vB.x*90.0),cos(vB.x*240.0-vB.z*110.0));
        gWet = max(gWet, max(bl*.85, deep)); gRough = mix(gRough, .20+.10*jag, max(bl*.85,deep));
        diffuseColor.rgb *= alb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gRough,.12,1.0);')
      .replace('#include <normal_fragment_begin>', opt.px ? 'float faceDirection = 1.0; vec3 normal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); vec3 nonPerturbedNormal = normal;' : 'float faceDirection = 1.0; vec3 normal = normalize(vSk*nt); vec3 nonPerturbedNormal = normal;')
      .replace('#include <normal_fragment_maps>', '')
      .replace('#include <color_fragment>', '').replace('#include <fog_fragment>', THREE.ShaderChunk.fog_fragment.replace('fogFactor );', 'fogFactor*' + (opt.fog ?? 1).toFixed(2) + '*(1.0-.7*gGlow) );'))
      .replace('#include <opaque_fragment>', `
        { vec3 Vd = normalize(vViewPosition); float nv = clamp(dot(normal,Vd),0.0,1.0); vec3 up = (viewMatrix*vec4(0.,1.,0.,0.)).xyz; vec3 rf = reflect(-Vd,normal);
          float fr = pow(1.0-nv,3.0), sky = .5+.5*dot(rf,up);
          vec3 amb = ambientLightColor;
          #if NUM_HEMI_LIGHTS > 0
            amb += mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, .5+.5*dot(normal,up));
          #endif
          outgoingLight += diffuseColor.rgb*dot(amb,vec3(.30,.50,.20))*.34; // colourless fill, so skin does not go black under blue light
          outgoingLight += uRim*fr*(.35+.65*(.5+.5*dot(normal,up)))*(amb*.16+.018)*(diffuseColor.rgb*2.2+.05);
          float gl = (1.0-gRough)*(1.0-gRough); outgoingLight += (amb*.22+.02)*gl*(.10+.9*fr)*smoothstep(.45,.95,sky+.08*jag)*(.35+1.5*gWet);
          outgoingLight += alb*gGlow*uGlow*1.6;${eyes ? `
          if (gBS > 0.0) outgoingLight += vec3(1.0,.045,.025)*gBS;` : ''}
          ${opt.wax ? `{ vec3 q = vB-uFl.xyz; float d2 = dot(q,q); // wax drinks the light of its own wick
            float th = .55+.45*fr; vec3 deepc = vec3(1.0,.36,.07), nearc = vec3(1.0,.70,.32); float g1 = 1.0/(1.0+d2*170.0), g2 = 1.0/(1.0+d2*26.0);
            outgoingLight += alb*(nearc*g1*2.6+deepc*g2*.85)*th*uFl.w*(.18+.82*gWax)*(1.0-gGlow);
            outgoingLight += alb*vec3(1.0,.72,.42)*(amb*.30+.02)*gWax*(.35+.65*(1.0-nv));
            if (uHI.x+uHI.y > .001) { vec3 r1 = vB-uHF, r2 = vB-vec3(-uHF.x,uHF.y,uHF.z); // burning hands light their own wax
              float h = uHI.x/(1.0+dot(r1,r1)*120.0) + uHI.y/(1.0+dot(r2,r2)*120.0); outgoingLight += alb*vec3(1.0,.50,.15)*h*th*(.30+.70*gWax)*(1.0-gGlow); } }` : ''} }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'guts-creature-' + skinned + (opt.fog ?? 1) + (opt.wax ? 'w' : '') + (opt.px ? 'p' : '') + (eyes ? 'e' : '');
  return mat;
}
/** Shared blood colours (gore.js swaps them for goo mode): light, dark, deep. */
export const gorePalette = { value: [new THREE.Color(.42, .012, .010), new THREE.Color(.20, .004, .006), new THREE.Color(.12, .004, .006)] };
/** What tallow bleeds: hot fat, browned fat, soot. */
export const waxPalette = { value: [new THREE.Color(.74, .40, .11), new THREE.Color(.46, .20, .045), new THREE.Color(.10, .035, .015)] };

/** Skeleton stand-in: we author final bone matrices directly, no bone scene graph. */
export function makeRig(n) {
  let s = 4; while (s * s < n * 4) s += 4;
  const data = new Float32Array(s * s * 4), tex = new THREE.DataTexture(data, s, s, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
  const M = Array.from({ length: n }, () => new M4());
  return { M, skel: { bones: [], boneInverses: [], boneMatrices: data, boneTexture: tex, frame: -1, update() { }, computeBoneTexture() { return this; }, dispose() { tex.dispose(); } },
    flush() { for (let i = 0; i < n; i++) M[i].toArray(data, i * 16); tex.needsUpdate = true; } };
}
export function skinnedMesh(geo, mat, rig) {
  const m = new THREE.SkinnedMesh(geo, mat); m.skeleton = rig.skel; m.boundingSphere = new THREE.Sphere(new V3(), 1.3); m.computeBoundingSphere = () => { }; m.raycast = () => { }; return m;
}

// ------------------------------------------------------------------ math scratch (module level: no per frame garbage)
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _e = new V3(), _f = new V3(), _g = new V3(), _h = new V3(), _n = new V3(), _u = new V3(), _w = new V3();
const _q = new Q4(), _q2 = new Q4(), _q3 = new Q4(), _q4 = new Q4(), _m = new M4(), _m2 = new M4();
const UP = new V3(0, 1, 0);
/** out = T(p) * R(q) * stretch(axis,k along, r across) * T(-joint) */
export function boneMat(out, p, q, joint, axis, k = 1, r = 1) {
  const x = q.x, y = q.y, z = q.z, w = q.w, e = out.elements;
  let m00 = 1 - 2 * (y * y + z * z), m01 = 2 * (x * y - w * z), m02 = 2 * (x * z + w * y), m10 = 2 * (x * y + w * z), m11 = 1 - 2 * (x * x + z * z), m12 = 2 * (y * z - w * x), m20 = 2 * (x * z - w * y), m21 = 2 * (y * z + w * x), m22 = 1 - 2 * (x * x + y * y);
  if (k !== 1 || r !== 1) {
    const ax = axis.x, ay = axis.y, az = axis.z, d = k - r, A0 = m00 * ax + m01 * ay + m02 * az, A1 = m10 * ax + m11 * ay + m12 * az, A2 = m20 * ax + m21 * ay + m22 * az;
    m00 = m00 * r + d * A0 * ax; m01 = m01 * r + d * A0 * ay; m02 = m02 * r + d * A0 * az; m10 = m10 * r + d * A1 * ax; m11 = m11 * r + d * A1 * ay; m12 = m12 * r + d * A1 * az; m20 = m20 * r + d * A2 * ax; m21 = m21 * r + d * A2 * ay; m22 = m22 * r + d * A2 * az;
  }
  const jx = joint.x, jy = joint.y, jz = joint.z;
  e[0] = m00; e[1] = m10; e[2] = m20; e[3] = 0; e[4] = m01; e[5] = m11; e[6] = m21; e[7] = 0; e[8] = m02; e[9] = m12; e[10] = m22; e[11] = 0;
  e[12] = p.x - (m00 * jx + m01 * jy + m02 * jz); e[13] = p.y - (m10 * jx + m11 * jy + m12 * jz); e[14] = p.z - (m20 * jx + m21 * jy + m22 * jz); e[15] = 1; return out;
}
/** quaternion taking orthonormal-ish bind pair (a0,b0) to world pair (a1,b1); a is exact, b is made perpendicular */
const _x0 = new V3(), _y0 = new V3(), _z0 = new V3(), _x1 = new V3(), _y1 = new V3(), _z1 = new V3(), _ma = new M4(), _mb = new M4();
export function pairQuat(out, a0, b0, a1, b1) {
  _x0.copy(a0).normalize(); _y0.copy(b0).addScaledVector(_x0, -b0.dot(_x0)).normalize(); _z0.crossVectors(_x0, _y0);
  _x1.copy(a1).normalize(); _y1.copy(b1).addScaledVector(_x1, -b1.dot(_x1)); if (_y1.lengthSq() < 1e-10) { _y1.set(_x1.y, -_x1.x, .01); _y1.addScaledVector(_x1, -_y1.dot(_x1)); } _y1.normalize(); _z1.crossVectors(_x1, _y1);
  _ma.makeBasis(_x1, _y1, _z1); _mb.makeBasis(_x0, _y0, _z0).transpose(); return out.setFromRotationMatrix(_ma.multiply(_mb));
}
/** signed twist of q about unit axis */
const twistOf = (q, ax) => { let t = 2 * Math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w); return t > Math.PI ? t - 2 * Math.PI : t < -Math.PI ? t + 2 * Math.PI : t; };
const near = (t, prev) => { while (t - prev > Math.PI) t -= 2 * Math.PI; while (t - prev < -Math.PI) t += 2 * Math.PI; return Math.abs(t) > 4.0 ? t - Math.sign(t) * 2 * Math.PI : t; };

/** Grip-convention quaternion for a wanted palm: finger direction + outward palm normal. For bots and desktop hands. */
export function gripQuat(out, side, fingers, palmNormal) {
  // undo HAND_TUNE so that the rendered hand ends up exactly there
  const F = _a.copy(fingers).normalize(), N = _b.copy(palmNormal).negate(); N.addScaledVector(F, -N.dot(F)).normalize();
  const s = side === 'left' ? -1 : 1, S = _c.crossVectors(N, F).multiplyScalar(s);
  const cp = Math.cos(HAND_TUNE.pitch), sp = Math.sin(HAND_TUNE.pitch), cr = Math.cos(HAND_TUNE.roll), sr = Math.sin(HAND_TUNE.roll);
  const F0 = _d.copy(F).multiplyScalar(cp).addScaledVector(N, -sp), N1 = _e.copy(N).multiplyScalar(cp).addScaledVector(F, sp);
  const N0 = _f.copy(N1).multiplyScalar(cr).addScaledVector(S, -sr), S0 = _g.copy(S).multiplyScalar(cr).addScaledVector(N1, sr);
  _m.makeBasis(N0.multiplyScalar(s), F0.negate(), S0.negate()); return out.setFromRotationMatrix(_m);
}

// ------------------------------------------------------------------ assets
let CLEAN = null, ROT = null, loading = null;
const loadPx = n => loadTex(n, true).then(t => { t.magFilter = THREE.NearestFilter; return t; });
export function loadApe() { return loading ||= Promise.all([loadCharacter('ape'), loadCharacter('rot'), loadPx('ape_px_c.webp'), loadPx('rot_px_c.webp')]).then(([a, b, pa, pb]) => { CLEAN = wristChain(prep(a)); ROT = wristChain(prep(b)); CLEAN.px = pa; ROT.px = pb; }); }
// Wrist mend (r/9, user: "the hand is only partially connected to the arm"). The wrist is bent ~90 degrees in almost every
// pose (knuckle-walking hands), and its skin was a plain linear blend of two bones that far apart (fore3 and hand): the blend
// band pinched to a thin neck and its inner side folded through itself, so the hand looked stuck on the side of the arm.
// Fix at load time, without touching the asset: WRIST_K extra bones per side sit between fore3 and hand, all pivoting on the
// wrist, each turned part of the way (slerp). A vertex's fore3+hand weight is handed to the two chain bones either side of
// its hand share, so the bend is spread evenly over the same band. Bind pose, vertices outside the band and the look are unchanged.
const WRIST_K = 3;
function wristChain(A) {
  const nb = A.head.bones.length, I = A.I, si = A.at.skinIndex.array, sw = A.at.skinWeight.array, n = si.length / 4, ids = o => Array.from({ length: WRIST_K }, (_, k) => nb + o + k);
  A.WR = { R: ids(0), L: ids(WRIST_K) };
  for (const s of ['R', 'L']) {
    const f3 = I['fore3' + s], h = I['hand' + s], ch = [f3, ...A.WR[s], h];
    for (let v = 0; v < n; v++) { const o = v * 4; let jf = -1, jh = -1; for (let k = 0; k < 4; k++) { if (!sw[o + k]) continue; if (si[o + k] === f3) jf = k; else if (si[o + k] === h) jh = k; }
      if (jf < 0 || jh < 0) continue; const c = sw[o + jf] + sw[o + jh], x = sw[o + jh] / c * (WRIST_K + 1), seg = Math.min(WRIST_K, Math.floor(x)), u = x - seg, wa = Math.round(c * (1 - u));
      si[o + jf] = ch[seg]; sw[o + jf] = wa; si[o + jh] = ch[Math.min(seg + 1, WRIST_K + 1)]; sw[o + jh] = c - wa; }
  }
  A.at.skinIndex.needsUpdate = true; A.at.skinWeight.needsUpdate = true; A.nBones = nb + 2 * WRIST_K; return A;
}
export function prep(A) {
  const h = A.head, I = {}; h.bones.forEach((b, i) => I[b] = i); A.I = I; A.J = h.joints.map(j => new V3().fromArray(j)); A.fn = Object.keys(h.fing);
  A.pivot = h.pivot ? new V3().fromArray(h.pivot) : new V3();
  A.sup = Object.entries(h.sup || {}).filter(([b]) => b === 'chest' || b === 'spine' || b === 'hips').map(([b, p]) => [I[b], new Float32Array(p.flat())]);
  A.ext = (h.ext || []).filter(e => e.kind !== 'mid').map(e => ({ ...e, i: I[e.bone], par: I[e.parent], at: new V3().fromArray(e.at), ax: new V3().fromArray(e.axis || [1, 0, 0]).normalize() }));
  const mk = (s, sg) => { const v = a => new V3(a[0] * sg, a[1], a[2]), j = n => A.J[I[n + s]];
    const o = { s: sg, clav: j('clav'), S: j('upper'), S2: j('upper2'), E: j('fore'), E2: j('fore2'), E3: j('fore3'), W: j('hand'), palm: v(h.palm), F: v(h.HF).normalize(), N: v(h.HN).normalize(), T: v(h.HS).normalize() };
    o.U = o.E.clone().sub(o.S); o.LU = o.U.length(); o.U.normalize(); o.A = o.W.clone().sub(o.E); o.LA = o.A.length(); o.A.normalize();
    o.dSW = o.W.clone().sub(o.S).normalize(); o.pole = o.U.clone().addScaledVector(o.dSW, -o.U.dot(o.dSW)).normalize(); o.n = o.dSW.clone().cross(o.pole).normalize(); o.palmFromW = o.palm.clone().sub(o.W); o.dC = o.S.clone().sub(o.clav); o.LC = o.dC.length(); o.dC.normalize();
    // finger joints and flexion axes in bind space
    o.fing = {}; for (const f of A.fn) {
      const p = h.fing[f].map(v), ax = [];
      for (let k = 0; k < 3; k++) { const d = p[k + 1].clone().sub(p[k]).normalize(); const to = f === 't' ? o.F.clone().multiplyScalar(.25).addScaledVector(o.N, -.62).addScaledVector(o.T, -.75) : o.N.clone().negate(); ax.push(d.clone().cross(to).normalize()); }
      o.fing[f] = { p, ax, b: [1, 2, 3].map(k => I[f + k + s]) };
    }
    o.b = {}; for (const n of ['clav', 'upper', 'upper2', 'fore', 'fore2', 'fore3', 'hand']) o.b[n] = I[n + s]; return o; };
  A.R = mk('R', 1); A.L = mk('L', -1); return A;
}
const CURL = { i: [1.22, 1.55, 1.02], m: [1.28, 1.55, 1.02], t: [.62, .78, .85], r: [1.30, 1.55, 1.02] };

function geometryFor(A, st, lod, px) {
  if (px) return pxGeometry(A, st, lod);
  const g = []; if (!st.local) lod = Math.max(lod, 0); const s = String(lod);
  if (!st.local && !st.sev.left && !st.sev.right && A.a['full' + s]) return stitch(A, 'full' + s, ['full' + s]);
  if (st.local) g.push('cap' + s); else g.push('core' + s, 'head' + s); g.push('ext' + s, (st.sev.right ? 'clawR' : 'armR') + s, (st.sev.left ? 'clawL' : 'armL') + s); return stitch(A, g.join('|'), g);
}

// Low-poly "pixel" hands and arms (Dec 31, from the user's picture): the arms draw as their own group with
// flat facets and a crisp, small texture that has the finger creases painted in. Body and head are unchanged.
// group 0 = body (normal material), group 1 = arms (pixel material). Severed arms keep the normal look.
function pxGeometry(A, st, lod) {
  const s = String(lod), sa = st.local || lod === 0 ? '1' : '2', body = [], arms = [];   // arms: LOD1 up close, LOD2 further out
  if (st.local) body.push('cap' + s); else body.push('core' + s, 'head' + s); body.push('ext' + s);
  for (const [side, k] of [['right', 'R'], ['left', 'L']]) (st.sev[side] ? body : arms).push((st.sev[side] ? 'claw' : 'arm') + k + (st.sev[side] ? s : sa));
  const key = 'px:' + body.join('|') + '/' + arms.join('|'); let g = A.geos.get(key); if (g) return g;
  const all = body.concat(arms); let n = 0; for (const k of all) n += A.a[k].length;
  const ix = new Uint16Array(n); let nb = 0; n = 0; for (const k of all) { ix.set(A.a[k], n); n += A.a[k].length; if (body.includes(k)) nb = n; }
  g = new THREE.BufferGeometry(); for (const k in A.at) g.setAttribute(k, A.at[k]); g.setIndex(new THREE.BufferAttribute(ix, 1));
  g.addGroup(0, nb, 0); g.addGroup(nb, n - nb, 1);
  g.boundingSphere = new THREE.Sphere(new V3(), 3); A.geos.set(key, g); return g;
}
const APE_DEF = { name: 'ape', assets: () => [CLEAN, ROT], mats: [{ eyes: true }, { glow: 1.5, rim: 1.3, eyes: true }], px: true };
/** Imposter eye flashes, the same on every headset for the same clock and seed: 0 most of the time, a ~1.6 s
 *  flash (fast rise, hold, fade) every 10-25 s. t in seconds (e.g. the round's shared clock), seed any number. */
export function bloodshotAt(t, seed = 0) {
  if (!(t >= 0)) return 0; let k = 0, t0 = 0;
  for (; k < 4096; k++) { const h = Math.sin((k + 1) * 12.9898 + seed * 78.233) * 43758.5453, gap = 10 + 15 * (h - Math.floor(h)); if (t < t0 + gap) break; t0 += gap; }
  if (!k) return 0; const x = t - t0; // the k-th flash started at t0
  return x < .18 ? x / .18 : x < 1.1 ? 1 : x < 1.6 ? 1 - (x - 1.1) / .5 : 0;
}
export function createApe({ color = 0x8a4b22, local = false } = {}) {
  if (!CLEAN) throw new Error('await loadApe() first');
  return createBody(APE_DEF, { color, local });
}
/** def: {name, assets():[main, infected?], mats:[material options], color?, curl?, elbow?:'high', lod?} */
export function createBody(def, { color, local = false } = {}) {
  const [CLEAN, ROT] = def.assets(), group = new THREE.Group(); group.name = def.name;
  const rig = makeRig(CLEAN.nBones || CLEAN.head.bones.length), M = rig.M, curlMax = def.curl || CURL, fnames = CLEAN.fn, lk = def.lod || 1;
  const mats = [creatureMaterial(CLEAN, def.mats[0])]; if (ROT) mats.push(creatureMaterial(ROT, def.mats[1]));
  const px = !!(def.px && CLEAN.px), pxm = px ? mats.map((m, i) => creatureMaterial(i ? ROT : CLEAN, { ...def.mats[i], px: true, U: m.userData.U })) : null;
  const matFor = i => px ? [mats[i], pxm[i]] : mats[i];
  const st = { local, infected: false, sev: { left: false, right: false }, lod: local ? 0 : 1, want: local ? 0 : 1, wi: 0, wn: 0, mouth: 0, gape: 0, lift: 0, t: Math.random() * 10, init: false, agit: 0 };
  let A = CLEAN, mesh = skinnedMesh(geometryFor(A, st, st.lod, px), matFor(0), rig); group.add(mesh);
  mesh.onBeforeRender = (r, s, cam) => { if (st.local) return; const e = cam.matrixWorld.elements, c = mesh.boundingSphere.center, d = Math.hypot(e[12] - c.x, e[13] - c.y, e[14] - c.z), l = st.lod; st.want = d < (l === 0 ? 1.7 : 1.4) * lk ? 0 : d < (l === 2 ? 8 : 9) * (1 + (lk - 1) * .3) ? 1 : 2; };
  const refresh = () => { A = st.infected ? ROT : CLEAN; mesh.geometry = geometryFor(A, st, st.lod, px); mesh.material = matFor(st.infected ? 1 : 0); };
  const tint = new THREE.Color();
  const Qb = new Q4(), Qc = new Q4(), Qh = new Q4(), Qhip = new Q4(), headP = new V3(), lastP = new V3(), vel = new V3(), pvel = new V3(), sway = new V3(), swayV = new V3(), neckW = new V3(), B0 = new V3(), lean = new V3();
  let yaw = 0;
  const mkArm = side => ({ side, pole: new V3(), poleOk: false, tu: 0, tf: 0, slack: 0, curl: { i: .2, m: .25, t: .2, r: .25 }, grow: 1, clavQ: new Q4(), wrist: new V3(), elbow: new V3(), sh: new V3(), err: 0, bend: 0, last: new V3(), stretch: 1 });
  // ground clearance (metres below the head). crouch: 0 hanging, 1 with the base on the floor; plant: hands may be on it
  let gnd = HANG, floorY = -1e9, crouch = 0, plant = 0;
  const arms = { left: mkArm('left'), right: mkArm('right') };

  // Arms are kept almost straight: they get shorter or longer with the reach instead of folding at the elbow.
  const ARM = { straight: .985, min: .42, slim: .86 };
  function solveArm(ar, rawP, rawQ, fingers, dt, contactN) {
    const K = ar.side === 'left' ? A.L : A.R, sg = K.s, b = K.b, P = ar.last;
    if (Number.isFinite(rawP.x + rawP.y + rawP.z)) P.copy(rawP);
    _q.copy(rawQ); if (!(_q.lengthSq() > 1e-6)) _q.set(0, 0, 0, 1); _q.normalize();
    // ---- wanted hand frame from grip space: N = back of hand, F = fingers, T = thumb side
    const N = _n.set(sg, 0, 0).applyQuaternion(_q), F = _f.set(0, -1, 0).applyQuaternion(_q), T = _u.set(0, 0, -1).applyQuaternion(_q);
    const cr = Math.cos(HAND_TUNE.roll), sr = Math.sin(HAND_TUNE.roll), cp = Math.cos(HAND_TUNE.pitch), sp = Math.sin(HAND_TUNE.pitch);
    _a.copy(N); N.multiplyScalar(cr).addScaledVector(T, sr); T.multiplyScalar(cr).addScaledVector(_a, -sr); _a.copy(F); F.multiplyScalar(cp).addScaledVector(N, sp); N.multiplyScalar(cp).addScaledVector(_a, -sp);
    if (contactN) { _a.copy(contactN).normalize(); _q2.setFromUnitVectors(N, _a); _q3.identity().slerp(_q2, .85); N.applyQuaternion(_q3); F.applyQuaternion(_q3); }
    // fingers fold flat on touch-down instead of stabbing the floor
    if (plant > 0) { const w = plant * (1 - sstep(.08, .24, P.y - floorY)), lo = -.16; if (w > 0 && F.y < lo) { _a.set(F.x, 0, F.z); if (_a.lengthSq() < .01) _a.set(N.x, 0, N.z).multiplyScalar(-Math.sign(F.y) || 1); if (_a.lengthSq() > 1e-6) { _a.normalize().multiplyScalar(Math.sqrt(1 - lo * lo)); _a.y = lo; _q2.setFromUnitVectors(F, _a); _q3.identity().slerp(_q2, w); F.applyQuaternion(_q3); N.applyQuaternion(_q3); } } }
    const Qhand = pairQuat(_q4, K.F, K.N, F, N);
    // ---- clavicle: shoulder slides towards the hand
    const Cw = _c.copy(K.clav).applyMatrix4(M[A.I.chest]), W = ar.wrist, S = ar.sh, E = ar.elbow;
    W.copy(K.palmFromW).applyQuaternion(Qhand).negate().add(P);
    _d.copy(K.dC).applyQuaternion(Qc); _e.copy(W).sub(Cw); const dl = _e.length(); if (dl > 1e-4) _e.divideScalar(dl); else _e.copy(_d);
    const ang = Math.acos(clamp(_d.dot(_e), -1, 1)), over = sstep((K.LU + K.LA) * .86, (K.LU + K.LA) * 1.12, dl - K.LC * .7);
    const amt = Math.min(ang * (.16 + .34 * over), (22 + 20 * over) * D2R);
    _g.crossVectors(_d, _e); if (_g.lengthSq() > 1e-8 && amt > 1e-4) _q2.setFromAxisAngle(_g.normalize(), amt); else _q2.identity();
    if (st.init) ar.clavQ.slerp(_q2, damp(22, dt)); else ar.clavQ.copy(_q2);
    const Qcl = _q2.copy(ar.clavQ).multiply(Qc); boneMat(M[b.clav], Cw, Qcl, K.clav); S.copy(K.S).applyMatrix4(M[b.clav]);
    // ---- two passes: solve, then relax an over-bent wrist and solve again
    let Qf = _q3, k = 1; const n = _w, Uw = _x, Aw = _y, pole = _z;
    for (let pass = 0; pass < 2; pass++) {
      W.copy(K.palmFromW).applyQuaternion(Qhand).negate().add(P);
      const d = _d.copy(W).sub(S); let L = d.length(); if (L < 1e-4) { d.set(sg * .3, -1, 0).applyQuaternion(Qc); L = 1e-4; } d.normalize();
      const full = K.LU + K.LA; k = Math.max(ARM.min, L / (full * ARM.straight)); const lu = K.LU * k, la = K.LA * k, Lc = Math.max(L, Math.abs(lu - la) + .06);
      if (pass === 0) {
        const upness = clamp(_e.copy(UP).applyQuaternion(Qc).dot(d), -1, 1), hu = sstep(-.1, .9, upness);
        pole.set(sg * (.55 + .35 * hu), -.85 + .25 * hu, .42 - .62 * hu); if (crouch > 0) { _e.set(sg * 1.0, .38, .40); pole.lerp(_e, crouch * (1 - hu)); pole.applyQuaternion(Qb); } else pole.applyQuaternion(Qc);
        if (def.elbow === 'high' && !st.local) { _e.set(sg * .72, 1.30, .22).applyQuaternion(Qb); pole.lerp(_e, .9 * (1 - hu)); } // spider elbows
        pole.addScaledVector(F, -.42);                                // forearm wants to line up with the hand
        pole.addScaledVector(d, -pole.dot(d)); 
        if (ar.poleOk) { _e.copy(ar.pole).addScaledVector(d, -ar.pole.dot(d)); if (_e.lengthSq() > 1e-6) { _e.normalize(); const pl = pole.length(); if (pl > 1e-5 && pole.dot(_e) / pl < -.6) pole.addScaledVector(_g.crossVectors(d, _e), .5 * pl); pole.addScaledVector(_e, .22); pole.normalize(); const an = Math.acos(clamp(pole.dot(_e), -1, 1)); if (an > 1e-4) pole.lerp(_e, 1 - Math.min(damp(15, dt), 7.5 * dt / an)); } }
        pole.addScaledVector(d, -pole.dot(d)); if (pole.lengthSq() < 1e-8) { pole.set(sg, -.3, .5).applyQuaternion(Qc); pole.addScaledVector(d, -pole.dot(d)); } pole.normalize(); ar.pole.copy(pole); ar.poleOk = true;
      } else { pole.copy(ar.pole).addScaledVector(d, -ar.pole.dot(d)); if (pole.lengthSq() < 1e-8) pole.set(d.y, -d.x, .01); pole.normalize(); }
      const ca = clamp((lu * lu + Lc * Lc - la * la) / (2 * lu * Lc), -1, 1), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
      E.copy(S).addScaledVector(d, lu * ca).addScaledVector(pole, lu * sa);
      if (plant > 0) { // elbows never dip through the floor: roll the elbow plane upwards until it clears
        const need = floorY + (def.elbowClear ?? .075); for (let q = 0; q < 6 && E.y < need; q++) { const pt = pole; _g.copy(UP).multiplyScalar(.55); _g.x += sg * Math.cos(yaw) * .35; _g.z -= sg * Math.sin(yaw) * .35; pt.addScaledVector(_g, .6); pt.addScaledVector(d, -pt.dot(d)); if (pt.lengthSq() < 1e-8) break; pt.normalize(); E.copy(S).addScaledVector(d, lu * ca).addScaledVector(pt, lu * sa); } if (pass === 0) ar.pole.copy(pole); }
      Uw.copy(E).sub(S).normalize(); Aw.copy(W).sub(E); const al = Aw.length(); if (al > 1e-5) Aw.divideScalar(al); else Aw.copy(d); ar.ka = al / K.LA;
      n.crossVectors(d, pole).normalize(); pairQuat(Qf, K.A, K.n, Aw, n);
      // wrist swing limit (soft): keeps the skin from folding on itself
      if (pass === 0) {
        const swing = Math.acos(clamp(_e.copy(F).dot(Aw), -1, 1)), onF = plant * (1 - sstep(.10, .26, P.y - floorY)), lim = (62 + 32 * onF) * D2R, soft = 22 * D2R; // a planted hand may bend right back
        if (swing > lim) { const t = lim + soft * (1 - Math.exp(-(swing - lim) / soft)); _g.crossVectors(F, Aw); if (_g.lengthSq() > 1e-8) { _q.setFromAxisAngle(_g.normalize(), swing - t); Qhand.premultiply(_q); F.applyQuaternion(_q);
          if (onF > 0) { _g.copy(K.N).applyQuaternion(Qhand); _qt.setFromUnitVectors(_g, N); _q.identity().slerp(_qt, onF); Qhand.premultiply(_q); F.applyQuaternion(_q); } } // stay flat on the ground: turn, do not dig in
        }
      }
    }
    ar.stretch = k;
    // ---- upper arm: swing from the clavicle, twist spread along the bone
    const Qu = _q; pairQuat(Qu, K.U, K.n, Uw, n);
    _e.copy(K.U).applyQuaternion(Qcl); const Qsw = _qs.setFromUnitVectors(_e, Uw).multiply(Qcl);
    _qt.copy(Qsw).invert().multiply(Qu); ar.tu = near(twistOf(_qt, K.U), ar.tu);
    const g = ar.grow, gr = g === 1 ? 1 : g, slim = clamp(Math.pow(Math.min(ar.stretch, 1), .75), .5, 1) * ARM.slim; // a shortened arm gets thinner as well, not fatter
    _qt.copy(Qf).invert().multiply(Qhand); const T0 = (() => { const t = near(twistOf(_qt, K.A), ar.tf); if (Math.abs(t - ar.tf) > 3) ar.slack += ar.tf - t; ar.tf = t; ar.slack -= Math.sign(ar.slack) * Math.min(Math.abs(ar.slack), 22 * dt); return ar.tf + ar.slack; })();
    _qt.setFromAxisAngle(K.U, ar.tu * .30 + T0 * .10); _qr.copy(Qsw).multiply(_qt); boneMat(M[b.upper], S, _qr, K.S, K.U, k);
    _qt.setFromAxisAngle(K.U, ar.tu * .82 + T0 * .30); _qr.copy(Qsw).multiply(_qt); boneMat(M[b.upper2], S, _qr, K.S, K.U, k, gr * (1 + (slim - 1) * .7));
    // ---- forearm twist
    ar.bend = Math.acos(clamp(F.dot(Aw), -1, 1));
    const ka = ar.ka;
    _qt.setFromAxisAngle(K.A, T0 * .48); _qr.copy(Qf).multiply(_qt); boneMat(M[b.fore], E, _qr, K.E, K.A, ka, gr * (1 + (slim - 1) * 1));
    _qt.setFromAxisAngle(K.A, T0 * .70); _qr.copy(Qf).multiply(_qt); boneMat(M[b.fore2], E, _qr, K.E, K.A, ka, gr * (1 + (slim - 1) * 1));
    _qt.setFromAxisAngle(K.A, T0 * .90); _qr.copy(Qf).multiply(_qt); boneMat(M[b.fore3], E, _qr, K.E, K.A, ka, gr * (1 + (slim - 1) * .75)); const r3 = gr * (1 + (slim - 1) * .75); _wq3.copy(_qr);
    let sq = 0; if (def.clench) { sq = sstep(.62, .98, ar.curl.m) * def.clench; if (sq > .001) { _g.copy(K.N).applyQuaternion(Qhand); _q.setFromAxisAngle(_g, .05 * sq * Math.sin(st.t * 39 + sg)); Qhand.premultiply(_q); } }
    // a regrowing hand grows out of the wrist (it used to shrink towards the palm and float up to 6 cm off the forearm's end)
    if (gr !== 1) boneMat(M[b.hand], W, Qhand, K.W, K.F, gr * (1 + .10 * sq), gr * (1 + .16 * sq)); else boneMat(M[b.hand], P, Qhand, K.palm, K.F, 1 + .10 * sq, 1 + .16 * sq);
    if (A.WR) { // wrist chain: each bone turned t of the way from the forearm's end to the hand, pivoting where both put the wrist
      const wr = A.WR[sg > 0 ? 'R' : 'L'], kh = gr * (1 + .10 * sq), rh = gr * (1 + .16 * sq); _wh.copy(K.W).applyMatrix4(M[b.hand]);
      for (let j = 0; j < wr.length; j++) { const t = (j + 1) / (wr.length + 1); _wq.copy(_wq3).slerp(Qhand, t); _wp.copy(W).lerp(_wh, t); boneMat(M[wr[j]], _wp, _wq, K.W, K.A, ka + (kh - ka) * t, r3 + (rh - r3) * t); } }
    // ---- fingers
    const flat = plant * .14 * (1 - sstep(.07, .16, P.y - floorY)); const fi = fingers, cu = ar.curl, a = damp(26, dt), cl = st.sev[ar.side] ? .45 : 1;
    cu.i += (clamp(fi ? fi.index ?? 0 : .15, 0, 1) - cu.i) * a; cu.m += (clamp(fi ? fi.grip ?? 0 : .2, 0, 1) - cu.m) * a; cu.t += (clamp(fi ? fi.thumb ?? 0 : .2, 0, 1) - cu.t) * a; cu.r = cu.m;
    const tw = def.twitch ? def.twitch * Math.sin(st.t * 9.3 + sg * 2) * Math.sin(st.t * 3.7 + sg) : 0; // burning fingers never stay still
    for (let q = 0; q < fnames.length; q++) { const f = fnames[q], o = K.fing[f], c = clamp(cu[f] + tw * (f === 't' ? -.6 : 1) + sq * .35, 0, 1.25) * (1 - flat * 5.7 * (1 - cu[f])); let par = M[b.hand];
      for (let j = 0; j < 3; j++) { const an = (curlMax[f][j] * c * (j === 2 ? .5 + .5 * c : 1) + (j === 0 ? -(.10 + flat * (f === 't' ? 2.3 : 1)) * (1 - c) : .10 * (1 - c))) * cl; _qt.setFromAxisAngle(o.ax[j], an); boneMat(_m, o.p[j], _qt, o.p[j]); M[o.b[j]].multiplyMatrices(par, _m); par = M[o.b[j]]; } }
    _e.copy(K.palm).applyMatrix4(M[b.hand]); ar.err = _e.distanceTo(P);
  }

  /** jaws, rib doors, back plates, flame: driven by setMouth() and time */
  function moveExtras(dt) {
    st.gape += (st.mouth - st.gape) * damp(st.mouth > st.gape ? 14 : 7, dt); const t = st.t, g = st.gape, fl = def.flame ? .80 + .11 * Math.sin(t * 11.3) + .07 * Math.sin(t * 23.7 + 1) + .05 * Math.sin(t * 41.1 + 2) : 1;
    for (const e of A.ext) {
      if (e.kind === 'flame') { // leans away from the way it travels, licks and stretches
        _a.set(-vel.x * .10 + .10 * Math.sin(t * 7.1 + e.ph) + .05 * Math.sin(t * 17 + e.ph * 2), 1, -vel.z * .10 + .09 * Math.sin(t * 8.3 + e.ph * 3)).normalize(); _b.copy(e.at).applyMatrix4(M[e.par]);
        _q.setFromUnitVectors(UP, _a); boneMat(M[e.i], _b, _q.multiply(Qb), e.at, UP, (.78 + .30 * fl + .45 * g) * (1 + .12 * Math.sin(t * 19 + e.ph * 5)), .92 + .16 * fl + .15 * g); continue;
      }
      let w = clamp(g - (e.lag || 0), 0, 1) / (1 - (e.lag || 0)); if (def.flex && e.bone !== 'jaw') w = Math.max(w, def.flex * (.5 + .5 * Math.sin(t * (def.flexRate || 1.3))) * (1 + st.agit)); // ribs/plates heave on their own
      const rat = def.rattle ? def.rattle * st.agit * Math.sin(t * 61 + e.i * 2.3) : 0; _qt.setFromAxisAngle(e.ax, e.ang * w + (e.idle || 0) * Math.sin(t * 1.7 + (e.ph || 0)) + (e.shiver || 0) * w * Math.sin(t * 47 + (e.ph || 0)) + rat); boneMat(_m, e.at, _qt, e.at); if (e.slide) { _m.elements[12] += e.slide[0] * w; _m.elements[13] += e.slide[1] * w; _m.elements[14] += e.slide[2] * w; }
      M[e.i].multiplyMatrices(M[e.par], _m);
    }
    if (def.flame) { const u = mats[0].userData.U; u.uFl.value.set(def.flame[0], def.flame[1], def.flame[2], fl * (1 + .9 * g)); u.uGlow.value = def.mats[0].glow * (.75 + .35 * fl); }
  }

  const api = {
    group, mesh, state: st, arms, kind: def.name,
    /** 0 shut .. 1 wide open. Apes have no moving mouth. */
    setMouth(x) { st.mouth = clamp(+x || 0, 0, 1); },
    /** World position of the index fingertip, as last drawn. */
    fingertip(side, out) { const o = side === 'left' ? A.L : A.R, f = o.fing.i; return out.copy(f.p[3]).applyMatrix4(M[f.b[2]]); },
    update(dt, pose) {
      dt = clamp(Number.isFinite(dt) ? dt : .014, 0, .1); st.t += dt;
      if (st.want !== st.lod && !st.local) { st.lod = st.want; mesh.geometry = geometryFor(A, st, st.lod, px); }
      const hp = pose.head.pos; if (Number.isFinite(hp.x + hp.y + hp.z)) headP.copy(hp);
      Qh.copy(pose.head.quat); if (!(Qh.lengthSq() > 1e-6)) Qh.set(0, 0, 0, 1); Qh.normalize();
      // ---- body heading: flattened gaze (safe when looking straight up or down), with a dead zone and lag
      _a.set(0, 0, -1).applyQuaternion(Qh); _b.set(0, 1, 0).applyQuaternion(Qh); _a.addScaledVector(_b, -_a.y * 1.0); const fl = Math.hypot(_a.x, _a.z);
      let ty = fl > .05 ? Math.atan2(-_a.x, -_a.z) : yaw;
      if (!st.init) { yaw = ty; lastP.copy(headP); vel.set(0, 0, 0); }
      let dy = ty - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); const dz = st.local ? .12 : .20, ex = Math.max(0, Math.abs(dy) - dz) * Math.sign(dy); yaw += ex * damp(9, dt); 
      dy = ty - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); const lim = 62 * D2R; if (Math.abs(dy) > lim) yaw += dy - Math.sign(dy) * lim;
      // ---- velocity driven sway of the hanging torso
      if (dt > 1e-4) { _a.copy(headP).sub(lastP).divideScalar(dt); if (_a.lengthSq() > 900) _a.set(0, 0, 0); vel.lerp(_a, damp(9, dt)); } lastP.copy(headP);
      // agitation: how hard it just changed course (rib rattle, jaw chatter)
      if (dt > 1e-4 && st.init) st.agit = Math.max(st.agit - dt * 2.2, Math.min(1, pvel.distanceTo(vel) / dt / 45)); pvel.copy(vel);
      _a.copy(vel).multiplyScalar(-.085); _a.y *= .3; if (_a.length() > .62) _a.setLength(.62); const sk = 60, sc = 9; swayV.addScaledVector(_b.copy(_a).sub(sway), sk * dt).multiplyScalar(Math.max(0, 1 - sc * dt)); sway.addScaledVector(swayV, dt); if (sway.length() > .8) sway.setLength(.8);
      Qb.setFromAxisAngle(UP, yaw);
      // ---- the base hangs straight under the head; it swings behind when moving and settles upright near the floor
      { const g0 = pose.ground, tg = Number.isFinite(g0) ? clamp(g0, .30, HANG) : HANG; gnd = !st.init ? tg : tg < gnd ? Math.max(tg, gnd - 9 * dt) : gnd + (tg - gnd) * damp(9, dt);
        crouch = 1 - sstep(.55, .92, gnd); plant = 1 - sstep(.86, 1.06, gnd); floorY = headP.y - gnd; }
      const pitch = (st.local ? .04 : def.pitch ?? .11);
      _a.set(1, 0, 0); _q2.setFromAxisAngle(_a, -pitch); const kSw = (1 - .85 * crouch) * (def.sway ?? 1); _q.setFromUnitVectors(_a.set(0, -1, 0), _b.set(sway.x * .75 * kSw, -1, sway.z * .75 * kSw).normalize()); Qc.copy(_q).multiply(Qb).multiply(_q2);
      // far hands pull the ribcage round
      if (lean.lengthSq() > 1e-8) { const l = lean.length(); _q.setFromAxisAngle(_a.copy(lean).divideScalar(l), Math.min(l, .28)); Qc.premultiply(_q); }
      // neck follows a third of the head
      const J = A.J, I = A.I; const Qn = _q2.copy(Qc).slerp(Qh, .38); if (st.local) Qn.copy(Qc).slerp(Qh, .12);
      if (A.pivot.y !== 0) { _a.copy(A.pivot).applyQuaternion(Qb).add(headP); boneMat(M[I.head], _a, Qh, A.pivot); } else boneMat(M[I.head], headP, Qh, ZERO); neckW.copy(J[I.neck]).applyQuaternion(Qn).add(headP); if (st.local) { _a.set(0, -.012, .055).applyQuaternion(Qb); neckW.add(_a); }
      _a.copy(J[I.neck]).multiplyScalar(.5).addScaledVector(J[I.head], .5); _q.copy(Qc); if (!st.local) _q.slerp(Qh, .5); 
      boneMat(M[I.neck], neckW, _q, J[I.neck]);
      const B = def.breath, br = 1 + (B ? B[0] : .013) * Math.sin(st.t * (B ? B[1] : 2.1)); boneMat(M[I.chest], neckW, Qc, J[I.neck], FWD, br, 1); 
      _q.copy(Qc); _q3.setFromUnitVectors(_a.set(0, -1, 0), _b.set(sway.x * 1.15 * kSw, -1, sway.z * 1.15 * kSw).normalize()); Qhip.copy(_q3).multiply(Qb); 
      _q.slerp(Qhip, .45); _a.copy(J[I.spine]).applyMatrix4(M[I.chest]); boneMat(M[I.spine], _a, _q, J[I.spine]);
      _a.copy(J[I.hips]).applyMatrix4(M[I.spine]); boneMat(M[I.hips], _a, Qhip, J[I.hips]);
      { // the lowest skin of the torso never drops below the body capsule: BOTTOM metres under the head
        let lo = 1e9; for (const [bi, p] of A.sup) { const e = M[bi].elements, y0 = e[13]; for (let i = 0; i < p.length; i += 3) { const y = e[1] * p[i] + e[5] * p[i + 1] + e[9] * p[i + 2] + y0; if (y < lo) lo = y; } }
        const up = Math.max(0, headP.y - BOTTOM - lo); if (up > 0) { neckW.y += up; M[I.neck].elements[13] += up * .5; M[I.chest].elements[13] += up; M[I.spine].elements[13] += up; M[I.hips].elements[13] += up; } st.lift = up; }
      if (I.neck2 !== undefined) { const j2 = J[I.neck2]; _a.copy(j2).applyMatrix4(M[I.chest]); _b.copy(j2).applyMatrix4(M[I.head]); _a.lerp(_b, .55); _q.copy(Qc).slerp(Qh, .55); boneMat(M[I.neck2], _a, _q, j2); }
      if (A.ext.length) moveExtras(dt);
      for (const s of SIDES) { const ar = arms[s]; if (ar.grow !== 1) { ar.gt = (ar.gt || 0) + dt; const x = clamp(ar.gt / .34, 0, 1); ar.grow = x >= 1 ? 1 : .25 + .75 * (1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2)); } solveArm(ar, pose[s].pos, pose[s].quat, pose.fingers && pose.fingers[s], dt, pose[s].normal); }
      // overreach -> lean for next frame
      _a.set(0, 0, 0); for (const s of SIDES) { const ar = arms[s]; const o = Math.max(0, ar.stretch - .97); if (o > 0) { _b.copy(ar.sh).sub(neckW); _c.copy(ar.wrist).sub(ar.sh); _a.addScaledVector(_b.cross(_c), o * 9); } } if (_a.length() > .28) _a.setLength(.28); lean.lerp(_a, damp(8, dt));
      rig.flush(); mesh.boundingSphere.center.copy(neckW).addScaledVector(UP, -.15); st.init = true;
    },
    setColor(hex) { tint.set(hex); if (def.fixed) return; for (const m of mats) { const c = m.userData.U.uTint.value; c.copy(tint).multiplyScalar(2.05); if (m === mats[1]) { const l = .3 * c.r + .5 * c.g + .2 * c.b; c.lerp(_col.setRGB(l * 1.02 + .10, l * 1.0 + .10, l * .72 + .05), .55); } } },
    setInfected(b) { if (!ROT || b === st.infected) return; st.infected = !!b; refresh(); },
    setBlood(x) { for (const m of mats) m.userData.U.uBlood.value = clamp(x, 0, 1); },
    /** Apes only (clean and rot): 0 normal .. 1 fully bloodshot, glowing red eyes. First person has no head: no-op there. */
    setBloodshot(f) { if (st.local || !def.mats[0].eyes) return; f = clamp(+f || 0, 0, 1); for (const m of mats) m.userData.U.uBS.value = f; },
    /** wax only: how brightly each hand's fire lights its own skin, 0..~2 */
    setHandFire(l, r) { for (const m of mats) m.userData.U.uHI.value.set(+r || 0, +l || 0); },
    sever(side) { if (st.sev[side]) return; st.sev[side] = true; arms[side].grow = .25; arms[side].gt = 0; refresh(); },
    regrow(side) { if (!st.sev[side]) return; st.sev[side] = false; arms[side].grow = .25; arms[side].gt = 0; refresh(); },
    /** splits skin at a world point: snapped to the nearest skinned vertex and stored in bind space */
    wound(p, amount = .5) {
      const ix = mesh.geometry.index.array, at = A.at, si = at.skinIndex.array, sw = at.skinWeight.array, pos = A.pos; let best = 1e9, bv = -1; const step = Math.max(3, Math.floor(ix.length / 1500));
      for (let i = 0; i < ix.length; i += step) { const v = ix[i], o = v * 4, bm = M[si[o]].elements, x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2]; const dx = bm[0] * x + bm[4] * y + bm[8] * z + bm[12] - p.x, dy2 = bm[1] * x + bm[5] * y + bm[9] * z + bm[13] - p.y, dz2 = bm[2] * x + bm[6] * y + bm[10] * z + bm[14] - p.z, d = dx * dx + dy2 * dy2 + dz2 * dz2; if (d < best) { best = d; bv = v; } }
      if (bv < 0) return; const r = .045 + .10 * clamp(amount, 0, 1);
      for (const m of mats) { const U = m.userData.U; U.uW.value[st.wi].set(pos[bv * 3], pos[bv * 3 + 1], pos[bv * 3 + 2], r); U.uWn.value = Math.max(U.uWn.value, st.wi + 1); } st.wi = (st.wi + 1) % MAXW;
    },
    clearWounds() { st.wi = 0; for (const m of mats) m.userData.U.uWn.value = 0; },
    /** world position of body landmarks for gore bursts: 'chest' | 'hips' | 'head' | 'shoulderL/R' | 'elbowL/R' */
    point(name, out = new V3()) { if (name === 'head') return out.copy(headP); if (name.startsWith('elbow')) return out.copy(arms[name.endsWith('L') ? 'left' : 'right'].elbow); if (name.startsWith('shoulder')) return out.copy(arms[name.endsWith('L') ? 'left' : 'right'].sh); return out.copy(A.J[A.I[name]] || A.J[A.I.chest]).applyMatrix4(M[A.I[name] ?? A.I.chest]); },
    setVisible(b) { group.visible = !!b; },
    dispose() { group.removeFromParent(); mats.forEach(m => m.dispose()); if (pxm) pxm.forEach(m => m.dispose()); rig.skel.dispose(); }
  };
  Object.defineProperty(api, 'color', { get: () => tint.getHex() });
  if (def.handFire) for (const m of mats) m.userData.U.uHF.value.copy(CLEAN.R.palm);
  api.setColor(color ?? def.color ?? 0x8a4b22); return api;
}
const HANG = 1.3, BOTTOM = .483, SIDES = ['left', 'right'], ZERO = new V3(), FWD = new V3(0, 0, 1), _col = new THREE.Color();
const _x = new V3(), _y = new V3(), _z = new V3(), _qs = new Q4(), _qt = new Q4(), _qr = new Q4();
const _wq = new Q4(), _wq3 = new Q4(), _wp = new V3(), _wh = new V3();
