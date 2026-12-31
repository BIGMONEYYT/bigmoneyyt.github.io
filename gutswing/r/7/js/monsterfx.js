// GUTSWING - what the monsters' powers look like. modes.js decides what happens (grabs, the burst's flight and hits, slams);
// this file only draws and sounds them. Everything is two draws: one pool of soft sprites (fire, embers, smoke, dust, grit)
// with premultiplied blending, so fire adds light and smoke covers in the same pass, and one pool of ground decals
// (shockwave, cracks, scorch). Fixed pools, typed arrays, no allocation per frame. No real-time lights: burning hands
// light their own wax in the creature shader (body.setHandFire) and wear a soft glow sprite.
import * as THREE from 'three';

export const FLAME = { speed: 11, range: 16, cooldown: 5, radius: (s) => 0.18 + 0.32 * s }; // s = burst size 0.3..1
export const CRUSH = { radius: (s) => 1.2 + 1.8 * s, cooldown: 4 };

const V3 = THREE.Vector3, TAU = Math.PI * 2, SIDES = ['left', 'right'];
const NP = 768, NDEC = 24, NB = 8; // sprites, ground decals, bursts in flight
const FIRE = 0, EMBER = 1, GLOW = 2, SMOKE = 3, DUST = 4, GRIT = 5; // particle kinds
const CELL = [0, 2, 1, 1, 1, 3]; // atlas cell per kind: 0 tongue, 1 puff, 2 spark, 3 shard
const SHOCK = 0, CRACKS = 1, SCORCH = 2;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const R = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const vin = (out, a) => a && a.isVector3 ? out.copy(a) : a ? out.set(+a[0] || 0, +a[1] || 0, +a[2] || 0) : out.set(0, 0, 0);
// per monster: what comes off it. Bone dust is pale and fine, knuckle grit is dark and falls fast.
const LOOK = { choirmaw: { dust: [.80, .74, .60], grit: [.86, .80, .66] }, knucklewright: { dust: [.36, .29, .22], grit: [.22, .17, .12] }, tallow: { dust: [.20, .17, .15], grit: [.12, .09, .07] } };

// ---------------------------------------------------------------- textures, painted once in plain arrays (no canvas needed)
function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, s) { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
const fbm = (x, y, s) => .55 * vnoise(x, y, s) + .28 * vnoise(x * 2.1, y * 2.1, s + 7) + .17 * vnoise(x * 4.3, y * 4.3, s + 13);
function spriteAtlas() { // 2x2 cells of 64: R = brightness (hot core), A = coverage. Row 0 is the bottom (v = 0).
  const S = 128, C = 64, d = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const cell = (j >= C ? 2 : 0) + (i >= C ? 1 : 0), x = ((i % C) + .5) / C * 2 - 1, y = ((j % C) + .5) / C * 2 - 1; let a = 0, r = 0;
    if (cell === 0) { // flame tongue: wide soft base, licking tip, hotter low down
      const h = (y + 1) / 2, n = fbm(x * 2.2 + 3, y * 2.6 - 1, 3), w = .62 * Math.pow(Math.max(0, 1 - h), .62) * (.72 + .55 * n) * sstep(-.02, .22, h + .05);
      const off = (n - .5) * .28 * h; a = sstep(w, w * .35, Math.abs(x - off)) * sstep(.98, .80, h) * sstep(-1, -.78, y); r = a * (.55 + .75 * sstep(.75, 0, h) * sstep(w, 0, Math.abs(x - off)));
    } else if (cell === 1) { // soft puff, lumpy
      const q = Math.hypot(x, y) + (fbm(x * 2.5 + 9, y * 2.5, 5) - .5) * .55; a = sstep(.95, .15, q) * (.65 + .35 * fbm(x * 4 + 1, y * 4, 6)); r = a;
    } else if (cell === 2) { // spark: hard dot in a glow
      const q = Math.hypot(x, y); a = Math.min(1, Math.exp(-q * q * 22) * 1.2 + Math.exp(-q * q * 5) * .35) * sstep(1, .8, q); r = a;
    } else { // shard: hard edged lump
      const ang = Math.atan2(y, x), q = Math.hypot(x, y) * (1 + .45 * (fbm(Math.cos(ang) * 1.6 + 4, Math.sin(ang) * 1.6, 8) - .5)); a = sstep(.66, .56, q); r = a * (.65 + .35 * fbm(x * 5, y * 5, 2));
    }
    const k = (j * S + i) * 4; d[k] = 255 * clamp(r, 0, 1); d[k + 1] = d[k]; d[k + 2] = d[k]; d[k + 3] = 255 * clamp(a, 0, 1);
  }
  return tex(d, S);
}
function decalAtlas() { // R = cracks from the middle out, G = scorch blotch, B = lumpy noise for breaking up the shock ring
  const S = 128, d = new Uint8Array(S * S * 4), cr = new Float32Array(S * S); let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dot = (x, y, w, v) => { for (let j = Math.floor(y - w); j <= y + w; j++) for (let i = Math.floor(x - w); i <= x + w; i++) { if (i < 0 || j < 0 || i >= S || j >= S) continue; const q = Math.hypot(i - x, j - y) / (w + .01); if (q < 1) cr[j * S + i] = Math.max(cr[j * S + i], v * (1 - q * q)); } };
  const crack = (x, y, a, L, w) => { for (let s = 0; s < L; s += 1) { a += (rnd() - .5) * .45; x += Math.cos(a); y += Math.sin(a); const t = s / L; dot(x, y, w * (1 - .75 * t) + .5, 1 - .4 * t); if (rnd() < .035 && w > .9) crack(x, y, a + (rnd() < .5 ? -1 : 1) * R(.5, 1.1), L * (1 - t) * .55, w * .6); } };
  for (let k = 0; k < 9; k++) crack(64, 64, k / 9 * TAU + rnd() * .5, 34 + rnd() * 26, 1.7 + rnd() * .8);
  for (let k = 0; k < 7; k++) { const a = rnd() * TAU, q = 8 + rnd() * 6; dot(64 + Math.cos(a) * q, 64 + Math.sin(a) * q, 3 + rnd() * 3, .9); } // crushed middle
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = (i + .5) / S * 2 - 1, y = (j + .5) / S * 2 - 1, q = Math.hypot(x, y), k = (j * S + i) * 4;
    d[k] = 255 * clamp(cr[j * S + i] * sstep(1, .8, q), 0, 1);
    d[k + 1] = 255 * clamp(sstep(.92, .25, q + (fbm(x * 3 + 2, y * 3, 4) - .5) * .7) * (.55 + .45 * fbm(x * 7, y * 7, 9)), 0, 1);
    d[k + 2] = 255 * fbm(x * 5 + 6, y * 5, 12); d[k + 3] = 255; }
  return tex(d, S);
}
function tex(d, S) { const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }

const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const PREMUL = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };

const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _e = new V3(), _p = new V3(), _s = new V3(), UP = new V3(0, 1, 0);

export function createMonsterFX({ scene, audio, gore, world } = {}) {
  const group = new THREE.Group(); group.name = 'monsterfx'; if (scene) scene.add(group); let time = 0;
  const ray = (o, d, m) => world && world.raycast ? world.raycast(o, d, m) : gore && gore.ray ? gore.ray(o, d, m) : null;
  const snd = (name, pos, gain = 1, rate = 1) => { if (!audio || !audio.play || (audio.has && !audio.has(name))) return; audio.play(name, { pos, gain, rate }); };

  // ---------------------------------------------------------------- sprites
  const quad = new THREE.PlaneGeometry(1, 1), pg = new THREE.InstancedBufferGeometry(); pg.index = quad.index; pg.setAttribute('position', quad.attributes.position); pg.instanceCount = 0;
  const bufP = new Float32Array(NP * 4), bufV = new Float32Array(NP * 4), bufC = new Float32Array(NP * 4), bufR = new Float32Array(NP * 4);
  const atP = new THREE.InstancedBufferAttribute(bufP, 4), atV = new THREE.InstancedBufferAttribute(bufV, 4), atC = new THREE.InstancedBufferAttribute(bufC, 4), atR = new THREE.InstancedBufferAttribute(bufR, 4);
  for (const [n, a] of [['aP', atP], ['aV', atV], ['aC', atC], ['aR', atR]]) { a.setUsage(THREE.DynamicDrawUsage); pg.setAttribute(n, a); }
  const sprites = new THREE.Mesh(pg, new THREE.ShaderMaterial({ ...PREMUL, uniforms: { uT: { value: spriteAtlas() } },
    vertexShader: `attribute vec4 aP, aV, aC, aR; varying vec2 vU; varying vec4 vC; varying float vM;
      void main() { vM = aR.w; vec4 mv = viewMatrix * vec4(aP.xyz, 1.0); vec3 vv = (viewMatrix * vec4(aV.xyz, 0.0)).xyz; float sp = length(vv.xy);
        vec2 Y = vec2(-sin(aR.y), cos(aR.y)); if (aV.w > 0.0 && sp > 1e-3) Y = vv.xy / sp; vec2 X = vec2(Y.y, -Y.x);
        float s = aP.w, ly = s * (1.0 + aV.w * sp); vec2 q = position.xy; q.y += aR.z * .5; // aR.z: anchor the base instead of the middle (tongues)
        mv.xy += X * q.x * s + Y * q.y * ly; float d = -mv.z; vC = aC * smoothstep(.10, .30, d); // nothing glows on the lens
        vU = (position.xy + .5 + vec2(mod(aR.x, 2.0), floor(aR.x * .5 + .01))) * .5; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D uT; varying vec2 vU; varying vec4 vC; varying float vM;
      void main() { vec4 t = texture2D(uT, vU); float a = vC.a * t.a; vec3 c = vC.rgb * mix(t.a, t.r * 1.5, vM); if (max(a, max(c.r, c.g)) < .002) discard; gl_FragColor = vec4(c, a);${OUT} }` }));
  sprites.frustumCulled = false; sprites.renderOrder = 4; sprites.matrixAutoUpdate = false; group.add(sprites);
  // particle state
  const P = new Float32Array(NP * 3), V = new Float32Array(NP * 3), C = new Float32Array(NP * 3), AGE = new Float32Array(NP), LIFE = new Float32Array(NP), S0 = new Float32Array(NP), S1 = new Float32Array(NP),
    G = new Float32Array(NP), DR = new Float32Array(NP), FY = new Float32Array(NP), X = new Float32Array(NP), ROT = new Float32Array(NP), H = new Float32Array(NP), K = new Uint8Array(NP);
  let n = 0;
  function spawn(kind, x, y, z, vx, vy, vz, life, s0, s1, col, h = 1) {
    let i = n; if (n >= NP) { i = (Math.random() * NP) | 0; } else n++; // full: steal a random one rather than drop the newest
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; V[i * 3] = vx; V[i * 3 + 1] = vy; V[i * 3 + 2] = vz; AGE[i] = 0; LIFE[i] = life; S0[i] = s0; S1[i] = s1; K[i] = kind; H[i] = h;
    if (col) { C[i * 3] = col[0]; C[i * 3 + 1] = col[1]; C[i * 3 + 2] = col[2]; } else C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = 1;
    G[i] = kind === GRIT ? 9.8 : kind === EMBER ? 2.2 : kind === FIRE ? -1.2 : kind === SMOKE ? -.45 : kind === DUST ? .25 : 0; DR[i] = kind === DUST ? 2.4 : kind === SMOKE ? 1.1 : kind === FIRE ? 1.6 : .4; FY[i] = -1e9;
    X[i] = kind === EMBER ? .045 : kind === FIRE ? .10 : 0; ROT[i] = kind === FIRE ? R(-.35, .35) : R(TAU); return i;
  }
  function kill(i) { const j = --n; if (i === j) return; for (let k = 0; k < 3; k++) { P[i * 3 + k] = P[j * 3 + k]; V[i * 3 + k] = V[j * 3 + k]; C[i * 3 + k] = C[j * 3 + k]; }
    AGE[i] = AGE[j]; LIFE[i] = LIFE[j]; S0[i] = S0[j]; S1[i] = S1[j]; G[i] = G[j]; DR[i] = DR[j]; FY[i] = FY[j]; X[i] = X[j]; ROT[i] = ROT[j]; H[i] = H[j]; K[i] = K[j]; }
  // fire colour by age: white-yellow core, orange, deep red, gone (a little smoke at the very end covers instead of adding)
  const FC = [[1.0, .86, .52], [1.0, .50, .12], [.62, .12, .025], [.12, .02, .01]];
  let w = 0; // sprites written this frame
  function put(x, y, z, size, vx, vy, vz, stretch, r, g, b, a, cell, rot, anchor) {
    if (w >= NP) return; const k = w * 4; bufP[k] = x; bufP[k + 1] = y; bufP[k + 2] = z; bufP[k + 3] = size; bufV[k] = vx; bufV[k + 1] = vy; bufV[k + 2] = vz; bufV[k + 3] = stretch;
    bufC[k] = r; bufC[k + 1] = g; bufC[k + 2] = b; bufC[k + 3] = a; bufR[k] = cell; bufR[k + 1] = rot; bufR[k + 2] = anchor; bufR[k + 3] = cell === 3 || (a > 0 && cell === 1) ? 0 : .85; w++;
  }
  function writeParticle(i) {
    const t = clamp(AGE[i] / LIFE[i], 0, 1), k = K[i], h = H[i]; let r, g, b, a = 0, s = S0[i] + (S1[i] - S0[i]) * Math.sqrt(t);
    if (k === FIRE) { const u = t * 3, j = Math.min(2, u | 0), f = u - j, A0 = FC[j], A1 = FC[j + 1], e = sstep(0, .07, t) * (1 - sstep(.55, 1, t)) * h; r = (A0[0] + (A1[0] - A0[0]) * f) * e; g = (A0[1] + (A1[1] - A0[1]) * f) * e; b = (A0[2] + (A1[2] - A0[2]) * f) * e; a = .16 * sstep(.6, .85, t) * (1 - sstep(.85, 1, t)) * h; s *= .75 + .5 * Math.sin(Math.PI * Math.min(1, t * 1.3)); }
    else if (k === EMBER) { const e = Math.pow(1 - t, 1.2) * (.75 + .25 * Math.sin(AGE[i] * 31 + i)) * h; r = e; g = .48 * e; b = .12 * e; }
    else if (k === GLOW) { const e = (1 - t) * (1 - t) * h; r = C[i * 3] * e; g = C[i * 3 + 1] * e; b = C[i * 3 + 2] * e; }
    else { a = (k === GRIT ? 1 - sstep(.75, 1, t) : sstep(0, .12, t) * Math.pow(1 - t, 1.3)) * h; r = C[i * 3] * a; g = C[i * 3 + 1] * a; b = C[i * 3 + 2] * a; }
    put(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], s, V[i * 3], V[i * 3 + 1], V[i * 3 + 2], X[i], r, g, b, a, CELL[k], ROT[i] + (k === FIRE ? 0 : AGE[i] * (k === GRIT ? 6 : .6)), 0);
  }

  // ---------------------------------------------------------------- ground decals
  const dg = new THREE.InstancedBufferGeometry(); dg.index = quad.index; dg.setAttribute('position', quad.attributes.position); dg.instanceCount = 0;
  const D0 = new THREE.InstancedBufferAttribute(new Float32Array(NDEC * 4), 4), D1 = new THREE.InstancedBufferAttribute(new Float32Array(NDEC * 4), 4), D2 = new THREE.InstancedBufferAttribute(new Float32Array(NDEC * 4), 4);
  dg.setAttribute('aD0', D0); dg.setAttribute('aD1', D1); dg.setAttribute('aD2', D2); const uTime = { value: 0 };
  const decals = new THREE.Mesh(dg, new THREE.ShaderMaterial({ ...PREMUL, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { uT: { value: decalAtlas() }, uTime },
    vertexShader: `attribute vec4 aD0, aD1, aD2; uniform float uTime; varying vec2 vQ; varying vec4 vS;
      void main() { vec3 n = normalize(aD1.xyz), t = normalize(cross(n, abs(n.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), b = cross(n, t); float c = cos(aD2.z), s = sin(aD2.z);
        vec3 T = t * c + b * s, B = b * c - t * s; float age = uTime - aD2.x; vS = vec4(aD1.w, age / aD2.y, aD2.w, age); vQ = position.xy * 2.0;
        vec3 p = aD0.xyz + (T * position.x + B * position.y) * aD0.w + n * .012; if (age < 0.0 || age > aD2.y) p = vec3(0.0); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform sampler2D uT; varying vec2 vQ; varying vec4 vS;
      void main() { float d = length(vQ), t = vS.y; vec4 m = texture2D(uT, vQ * .5 + .5); vec3 c; float a;
        if (vS.x < .5) { float r = .12 + .88 * sqrt(t), w = .05 + .16 * t; float z = (d - r) / w; a = exp(-z * z) * pow(1.0 - t, 1.4) * (.55 + .6 * m.b) * vS.z * .8; c = vec3(.50, .45, .38) * a; }
        else if (vS.x < 1.5) { float grow = smoothstep(d - .1, d + .02, vS.w * 7.0); a = m.r * grow * (1.0 - smoothstep(.7, 1.0, t)) * vS.z * .92; c = vec3(.025, .02, .016) * a; }
        else { a = m.g * (1.0 - smoothstep(.6, 1.0, t)) * vS.z * .82; float hot = pow(max(0.0, 1.0 - vS.w / 1.6), 2.0) * smoothstep(.35, .9, m.g) * (1.0 - m.g * .6); c = vec3(.035, .028, .024) * a + vec3(1.0, .36, .06) * hot * 1.3 * vS.z; }
        if (a < .004 && c.r < .004) discard; gl_FragColor = vec4(c, a);${OUT} }` }));
  decals.frustumCulled = false; decals.renderOrder = 3; decals.matrixAutoUpdate = false; group.add(decals);
  let dHead = 0, dHi = 0; const dEnd = new Float32Array(NDEC);
  function decal(type, p, nrm, size, life, strength = 1) {
    const i = dHead; dHead = (dHead + 1) % NDEC; D0.setXYZW(i, p.x, p.y, p.z, size); D1.setXYZW(i, nrm.x, nrm.y, nrm.z, type); D2.setXYZW(i, time, life, R(TAU), strength); dEnd[i] = time + life;
    D0.needsUpdate = D1.needsUpdate = D2.needsUpdate = true; dHi = Math.max(dHi, i + 1); dg.instanceCount = dHi;
  }
  /** where a ground effect lands: the surface under (or in front of) a point. Falls back to flat ground at that height. */
  function surface(p, dir, outP, outN) {
    _e.copy(dir || UP); if (!(_e.lengthSq() > 1e-6)) _e.set(0, -1, 0); _e.normalize(); _c.copy(p).addScaledVector(_e, -.35); const h = ray(_c, _e, 1.4);
    if (h && h.point && h.normal) { outP.copy(h.point); outN.copy(h.normal); if (outN.dot(_e) > 0) outN.negate(); return true; }
    outP.copy(p); outN.copy(UP); return false;
  }

  // ---------------------------------------------------------------- avatars with a permanent look
  const recs = new Map(); // body -> record
  function rec(body) { let r = recs.get(body); if (!r) { r = { body, kind: null, local: false, on: false, charge: { left: 0, right: 0 }, chargeT: 0, hand: { left: { p: new V3(), v: new V3(), tip: new V3(), emit: 0, ember: 0, smoke: 0, grip: 0, ok: false }, right: { p: new V3(), v: new V3(), tip: new V3(), emit: 0, ember: 0, smoke: 0, grip: 0, ok: false } }, loop: null, lp: new V3(), rattle: 0, flick: 0 }; recs.set(body, r); } return r; }
  const alive = (b) => b && b.group && b.group.visible && b.group.parent;
  const palm = (b, side, out) => b.arms && b.arms[side] ? out.copy(b.arms[side].last) : out.set(0, -1e4, 0);

  function emitFire(r, side, dt) {
    const h = r.hand[side], sp = h.v.length(), ch = r.charge[side], loc = r.local ? .75 : 1, wr = r.body.arms[side].wrist; // your own hands: fewer, smaller (fill rate right in front of the eyes)
    h.emit += dt * (30 + Math.min(14, sp) * 11) * (1 + ch * 1.2) * (r.local ? .55 : 1); const life = .42 / (1 + sp * .12);
    while (h.emit >= 1) { h.emit -= 1; const f = R(.1, 1.05); _a.copy(wr).lerp(h.tip, f); _a.x += R(-.03, .03); _a.y += R(-.02, .03); _a.z += R(-.03, .03);
      const s = R(.05, .095) * loc * (1 + ch * .5); spawn(FIRE, _a.x, _a.y, _a.z, R(-.18, .18) - h.v.x * .12, R(.55, 1.05), R(-.18, .18) - h.v.z * .12, life * R(.7, 1.15), s * .7, s * 1.25, null, R(.75, 1.05)); }
    h.ember += dt * (6 + sp * 2 + ch * 25); while (h.ember >= 1) { h.ember -= 1; spawn(EMBER, h.p.x + R(-.04, .04), h.p.y + R(0, .06), h.p.z + R(-.04, .04), R(-.5, .5), R(.9, 2.1), R(-.5, .5), R(.5, 1.0), .016, .010, null, R(.6, 1)); }
    if (!r.local) { h.smoke += dt * 2.5; while (h.smoke >= 1) { h.smoke -= 1; spawn(SMOKE, h.p.x, h.p.y + .16, h.p.z, R(-.1, .1), R(.3, .6), R(-.1, .1), R(.9, 1.5), .08, .26, LOOK.tallow.dust, .30); } }
    if (ch > .05) { for (let q = 0; q < 2; q++) if (Math.random() < ch * dt * 30) { const a = R(TAU), e = R(-.8, .8), rr = R(.16, .28); _a.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).multiplyScalar(rr).add(h.p); // sparks drawn into the hand
        const i = spawn(EMBER, _a.x, _a.y, _a.z, (h.p.x - _a.x) * 6, (h.p.y - _a.y) * 6, (h.p.z - _a.z) * 6, .16, .018, .008, null, 1); G[i] = 0; DR[i] = 0; } }
  }
  function emitDust(r, side, dt) {
    const h = r.hand[side], sp = h.v.length(), L = LOOK[r.kind], b = r.body, ar = b.arms[side];
    if (r.kind === 'choirmaw') { // bone dust sifts off the forearms when it swings, and off the rack when it jolts
      h.emit += dt * (sstep(2.2, 8, sp) * 16 + (b.state ? b.state.agit : 0) * 6) * (r.local ? .5 : 1);
      while (h.emit >= 1) { h.emit -= 1; _a.copy(ar.elbow).lerp(ar.wrist, R()); spawn(DUST, _a.x + R(-.03, .03), _a.y, _a.z + R(-.03, .03), h.v.x * .15 + R(-.15, .15), R(-.3, .05), h.v.z * .15 + R(-.15, .15), R(.9, 1.6), R(.018, .03), R(.05, .09), L.dust, R(.35, .6)); }
    } else { // grit and dust shaken out of the boulder fists; a hard clench crunches a little out
      h.emit += dt * sstep(2.5, 9, sp) * 22 * (r.local ? .5 : 1);
      while (h.emit >= 1) { h.emit -= 1; _a.copy(h.p); spawn(Math.random() < .55 ? GRIT : DUST, _a.x + R(-.06, .06), _a.y + R(-.03, .04), _a.z + R(-.06, .06), h.v.x * .25 + R(-.3, .3), R(-.2, .5), h.v.z * .25 + R(-.3, .3), R(.6, 1.2), R(.014, .026), R(.03, .12), Math.random() < .5 ? L.grit : L.dust, R(.5, .85)); }
      const g = b.arms[side].curl ? b.arms[side].curl.m : 0; if (g > .85 && h.grip <= .85) for (let q = 0; q < 5; q++) spawn(GRIT, h.p.x + R(-.05, .05), h.p.y + R(-.02, .03), h.p.z + R(-.05, .05), R(-.5, .5), R(.2, 1), R(-.5, .5), R(.5, .9), R(.012, .022), .015, L.grit, .9); h.grip = g;
    }
  }

  function attach(kind, body, { local = false } = {}) {
    if (!body || !LOOK[kind]) return { update() { }, dispose() { } };
    const r = rec(body); r.kind = kind; r.local = !!local; r.on = true; for (const s of SIDES) r.hand[s].ok = false;
    return {
      update(dt, pose) {
        if (!r.on || !alive(body) || !body.arms || (body.state && !body.state.init)) { if (r.loop) r.loop.setGain(0); return; } dt = clamp(Number.isFinite(dt) ? dt : .014, 0, .1); if (dt <= 0) return;
        for (const s of SIDES) { const h = r.hand[s]; palm(body, s, _p); if (h.ok) { _b.copy(_p).sub(h.p).divideScalar(dt); if (_b.lengthSq() < 900) h.v.lerp(_b, Math.min(1, dt * 14)); } else h.v.set(0, 0, 0); h.p.copy(_p); h.ok = true; if (body.fingertip) body.fingertip(s, h.tip); else h.tip.copy(_p); }
        if (kind === 'tallow') {
          for (const s of SIDES) emitFire(r, s, dt);
          r.flick = .82 + .10 * Math.sin(time * 13.1) + .06 * Math.sin(time * 27.3 + 1) + .05 * Math.sin(time * 5.3);
          if (body.setHandFire) body.setHandFire(r.flick * (1 + 1.4 * r.charge.left), r.flick * (1 + 1.4 * r.charge.right));
          if (!r.loop && audio && audio.loop && (!audio.has || audio.has('fire_crackle'))) { r.lp.copy(r.hand.left.p).lerp(r.hand.right.p, .5); r.loop = audio.loop('fire_crackle', { pos: r.lp, gain: local ? .22 : .38 }); }
          if (r.loop) { r.lp.copy(r.hand.left.p).lerp(r.hand.right.p, .5); r.loop.setPos(r.lp); r.loop.setGain(local ? .22 : .38); }
        } else {
          for (const s of SIDES) emitDust(r, s, dt);
          if (kind === 'choirmaw' && body.state) { r.rattle -= dt; if (body.state.agit > .75 && r.rattle <= 0) { r.rattle = R(1.1, 2.0); snd('bone_rattle', pose && pose.head ? pose.head.pos : r.hand.left.p, local ? .22 : .45, R(.92, 1.08)); } }
        }
      },
      dispose() { if (!r.on) return; r.on = false; r.kind = null; if (r.loop) { r.loop.stop(); r.loop = null; } if (body.setHandFire) body.setHandFire(0, 0); if (!r.charge.left && !r.charge.right) recs.delete(body); }
    };
  }
  function drawRecs() {
    for (const r of recs.values()) {
      const b = r.body; if (!alive(b) || !b.arms || (b.state && !b.state.init)) continue; const fire = r.on && r.kind === 'tallow';
      for (const s of SIDES) { const ch = r.charge[s]; if (!fire && ch <= 0) continue; palm(b, s, _p); const h = r.hand[s], fl = r.flick || 1, loc = r.local ? .8 : 1;
        if (fire) { // glow round the hand, then two tongues rooted on it that lean away from the swing
          put(_p.x, _p.y + .03, _p.z, (.40 + .25 * ch) * fl * loc, 0, 0, 0, 0, .30 * fl * (1 + ch), .12 * fl * (1 + ch), .03 * fl, 0, 1, time * .3, 0);
          for (let q = 0; q < 2; q++) { const ph = q * 2.1 + (s === 'left' ? 1 : 0), sz = (.13 + .03 * Math.sin(time * 17 + ph)) * loc * (1 + ch * .4), e = .85 + .15 * Math.sin(time * 23 + ph * 3);
            put(_p.x + (q - .5) * .035, _p.y - .01, _p.z, sz, -h.v.x * .3 + .25 * Math.sin(time * 9 + ph), 1.3, -h.v.z * .3 + .25 * Math.cos(time * 8 + ph), .14, 1 * e, .62 * e, .22 * e, 0, 0, 0, 1); }
        }
        if (ch > 0) { const c = Math.min(1, ch), pul = .85 + .15 * Math.sin(time * (18 + 20 * c)); // a white-hot knot in the palm
          put(_p.x, _p.y, _p.z, (.05 + .13 * c) * pul, 0, 0, 0, 0, 1.2 * c, .95 * c, .55 * c, 0, 2, 0, 0);
          put(_p.x, _p.y, _p.z, (.22 + .40 * c) * pul, 0, 0, 0, 0, .45 * c, .20 * c, .05 * c, 0, 1, time, 0); }
      }
    }
  }
  function charge(body, side, s) {
    if (!body || (side !== 'left' && side !== 'right')) return; s = clamp(+s || 0, 0, 1); const r = rec(body), was = r.charge[side]; r.charge[side] = s;
    if (s > .05 && was <= .05 && time - r.chargeT > .8) { r.chargeT = time; palm(body, side, _p); snd('flame_charge', _p, .65); }
    if (s <= 0 && !r.on && !r.charge.left && !r.charge.right) recs.delete(body);
  }

  // ---------------------------------------------------------------- flame bursts
  const bursts = Array.from({ length: NB }, () => ({ on: false, id: null, p: new V3(), d: new V3(), s: .5, dist: 0, emit: 0 }));
  const after = Array.from({ length: 6 }, () => ({ t: 0, p: new V3(), s: 0, emit: 0 })); // flames that cling to whoever was hit
  const find = (id) => { if (id === null || id === undefined) return null; for (const b of bursts) if (b.on && b.id === id) return b; return null; };
  function flame(id, from, dir, s) {
    s = clamp(+s || .5, .3, 1); let b = find(id) || bursts.find((x) => !x.on); if (!b) { b = bursts[0]; for (const x of bursts) if (x.dist > b.dist) b = x; }
    b.on = true; b.id = id; vin(b.p, from); vin(b.d, dir); if (!(b.d.lengthSq() > 1e-8)) b.d.set(0, 0, -1); b.d.normalize(); b.s = s; b.dist = 0; b.emit = 0;
    const rad = FLAME.radius(s); // a cough of fire out of the hand
    for (let q = 0; q < 6 + 8 * s; q++) spawn(FIRE, b.p.x + R(-.05, .05), b.p.y + R(-.05, .05), b.p.z + R(-.05, .05), b.d.x * R(1, 3) + R(-.5, .5), b.d.y * R(1, 3) + R(-.2, .8), b.d.z * R(1, 3) + R(-.5, .5), R(.18, .32), rad * .5, rad * 1.1, null, 1);
    spawn(GLOW, b.p.x, b.p.y, b.p.z, 0, 0, 0, .16, rad * 3, rad * 3.6, [1, .55, .2], .7);
    snd('flame_whoosh', b.p, .55 + .45 * s, 1.12 - .22 * s); return b;
  }
  function endBurst(b) { b.on = false; b.id = null; }
  function fizzle(b) { for (let q = 0; q < 4; q++) spawn(SMOKE, b.p.x, b.p.y, b.p.z, R(-.3, .3), R(.2, .6), R(-.3, .3), R(.8, 1.3), .1, .4, LOOK.tallow.dust, .45); for (let q = 0; q < 6; q++) spawn(EMBER, b.p.x, b.p.y, b.p.z, b.d.x * 2 + R(-1, 1), R(-.2, 1.2), b.d.z * 2 + R(-1, 1), R(.3, .7), .016, .01, null, .8); endBurst(b); }
  function stepBursts(dt) {
    for (const b of bursts) { if (!b.on) continue; const step = FLAME.speed * dt, rad = FLAME.radius(b.s); b.p.addScaledVector(b.d, step); b.dist += step;
      b.emit += dt * (70 + 90 * b.s); while (b.emit >= 1) { b.emit -= 1; const k = R(); spawn(FIRE, b.p.x - b.d.x * step * k + R(-1, 1) * rad * .35, b.p.y - b.d.y * step * k + R(-1, 1) * rad * .35, b.p.z - b.d.z * step * k + R(-1, 1) * rad * .35, -b.d.x * 1.2 + R(-.4, .4), -b.d.y * 1.2 + R(0, .7), -b.d.z * 1.2 + R(-.4, .4), R(.16, .30), rad * R(.6, .9), rad * R(1.0, 1.5), null, R(.7, 1)); }
      if (Math.random() < dt * 25) spawn(EMBER, b.p.x, b.p.y, b.p.z, -b.d.x * 2 + R(-1, 1), R(-.5, 1), -b.d.z * 2 + R(-1, 1), R(.3, .6), .016, .01, null, .9);
      if (b.dist >= FLAME.range) fizzle(b); }
    for (const f of after) { if (f.t <= 0) continue; f.t -= dt; f.emit += dt * 40 * f.s; while (f.emit >= 1) { f.emit -= 1; spawn(FIRE, f.p.x + R(-.12, .12), f.p.y + R(-.1, .1), f.p.z + R(-.12, .12), R(-.1, .1), R(.6, 1.1), R(-.1, .1), R(.25, .45), .06, .12, null, Math.min(1, f.t * 2)); } }
  }
  function drawBursts() {
    for (const b of bursts) { if (!b.on) continue; const rad = FLAME.radius(b.s), fl = .9 + .1 * Math.sin(time * 40 + b.dist);
      put(b.p.x, b.p.y, b.p.z, rad * 3.4 * fl, 0, 0, 0, 0, .40, .17, .04, 0, 1, time, 0); // heat glow
      put(b.p.x, b.p.y, b.p.z, rad * 1.5, b.d.x * FLAME.speed, b.d.y * FLAME.speed, b.d.z * FLAME.speed, .06, 1, .70, .30, 0, 1, 0, 0); // streak
      put(b.p.x, b.p.y, b.p.z, rad * 1.05 * fl, 0, 0, 0, 0, 1.1, .95, .70, 0, 2, 0, 0); } // white core
  }
  function impact(id, at, s, onBody) {
    s = clamp(+s || .5, .3, 1); const b = find(id); if (at) vin(_p, at); else if (b) _p.copy(b.p); else return; const dir = b ? _d.copy(b.d) : _d.set(0, -1, 0); if (b) endBurst(b);
    const rad = FLAME.radius(s), px = _p.x, py = _p.y, pz = _p.z;
    spawn(GLOW, px, py, pz, 0, 0, 0, .22, rad * 4, rad * 5.5, [1, .58, .22], 1);
    for (let q = 0, m = Math.round(10 + 24 * s); q < m; q++) { _a.set(R(-1, 1), R(-.4, 1), R(-1, 1)).normalize(); const v = R(1.2, 3.4) * (.6 + s * .7); spawn(FIRE, px + _a.x * rad * .3, py + _a.y * rad * .3, pz + _a.z * rad * .3, _a.x * v, _a.y * v + .5, _a.z * v, R(.35, .7), rad * R(.7, 1.0), rad * R(1.3, 2.0), null, R(.8, 1.05)); }
    for (let q = 0, m = Math.round(8 + 22 * s); q < m; q++) { _a.set(R(-1, 1), R(-.2, 1), R(-1, 1)).normalize(); const v = R(2, 6.5) * (.6 + .5 * s); const i = spawn(EMBER, px, py, pz, _a.x * v - dir.x * 1.5, _a.y * v - dir.y, _a.z * v - dir.z * 1.5, R(.5, 1.2), .02, .012, null, 1); G[i] = 6; }
    for (let q = 0, m = Math.round(3 + 7 * s); q < m; q++) { const i = spawn(SMOKE, px + R(-.2, .2) * rad, py + R(0, .3) * rad, pz + R(-.2, .2) * rad, R(-.4, .4), R(.4, .9), R(-.4, .4), R(1.4, 2.4), rad * 1.0, rad * R(2.2, 3.2), LOOK.tallow.dust, .5); AGE[i] = -R(.08, .25); }
    if (onBody) { const f = after.find((x) => x.t <= 0) || after[0]; f.p.copy(_p); f.t = .6 + .5 * s; f.s = s; f.emit = 0; }
    else if (surface(_p, dir, _a, _b)) decal(SCORCH, _a, _b, rad * 2.6, 14, .75 + .25 * s);
    snd('flame_hit', _p, .45 + .55 * s, 1.15 - .3 * s);
  }

  // ---------------------------------------------------------------- knuckle slam, grabs
  function crush(at, s) {
    s = clamp(+s || .5, 0, 1); vin(_p, at); const R0 = CRUSH.radius(s), hit = surface(_p, _s.set(0, -1, 0), _a, _b), cx = _a.x, cy = _a.y, cz = _a.z; _c.copy(_b);
    decal(SHOCK, _a, _c, R0 * 2, .55, 1); decal(CRACKS, _a, _c, .9 + 1.1 * s, 7, .85 + .15 * s);
    // ring of dust skidding out along the floor, grit thrown up and falling back
    _e.set(1, 0, 0); if (Math.abs(_c.x) > .9) _e.set(0, 0, 1); const T = _e.cross(_c).normalize(), B = _d.crossVectors(_c, T);
    for (let q = 0, m = Math.round(16 + 22 * s); q < m; q++) { const a = q / m * TAU + R(.25), ca = Math.cos(a), sa = Math.sin(a), v = R(2.4, 4.8) * (.65 + .55 * s), o = R(.1, .35);
      const i = spawn(DUST, cx + (T.x * ca + B.x * sa) * o, cy + (T.y * ca + B.y * sa) * o + .05, cz + (T.z * ca + B.z * sa) * o, (T.x * ca + B.x * sa) * v + _c.x * R(.2, .8), (T.y * ca + B.y * sa) * v + _c.y * R(.2, .8), (T.z * ca + B.z * sa) * v + _c.z * R(.2, .8), R(.9, 1.6), R(.12, .2), R(.4, .75) * (.7 + .5 * s), LOOK.knucklewright.dust, R(.45, .7)); DR[i] = 2.8; G[i] = 0; }
    for (let q = 0, m = Math.round(10 + 16 * s); q < m; q++) { const a = R(TAU), ca = Math.cos(a), sa = Math.sin(a), v = R(1.5, 4.5);
      const i = spawn(GRIT, cx, cy + .04, cz, (T.x * ca + B.x * sa) * v + _c.x * R(2, 5), (T.y * ca + B.y * sa) * v + _c.y * R(2, 5), (T.z * ca + B.z * sa) * v + _c.z * R(2, 5), R(.8, 1.4), R(.022, .045), .02, LOOK.knucklewright.grit, 1); if (_c.y > .7) FY[i] = cy + .02; }
    spawn(GLOW, cx, cy + .1, cz, 0, 0, 0, .12, R0 * .6, R0 * .9, [.55, .45, .32], .35);
    snd('crush_slam', _a, .55 + .45 * s, 1.08 - .16 * s); return hit;
  }
  function grab(at, kind) {
    vin(_p, at); const L = LOOK[kind] || LOOK.choirmaw;
    if (kind === 'tallow') { for (let q = 0; q < 12; q++) spawn(FIRE, _p.x + R(-.08, .08), _p.y + R(-.06, .06), _p.z + R(-.08, .08), R(-.8, .8), R(.4, 1.6), R(-.8, .8), R(.25, .45), .06, .14, null, 1); for (let q = 0; q < 10; q++) spawn(EMBER, _p.x, _p.y, _p.z, R(-2, 2), R(.5, 3), R(-2, 2), R(.4, .9), .018, .01, null, 1); spawn(SMOKE, _p.x, _p.y + .1, _p.z, 0, .5, 0, 1.4, .12, .45, L.dust, .5); snd('flame_whoosh', _p, .3, 1.35); }
    else for (let q = 0; q < 10; q++) spawn(q % 3 ? DUST : GRIT, _p.x + R(-.06, .06), _p.y + R(-.05, .05), _p.z + R(-.06, .06), R(-1, 1), R(-.2, 1.2), R(-1, 1), R(.6, 1.1), R(.02, .04), q % 3 ? R(.08, .16) : .02, q % 3 ? L.dust : L.grit, .8);
    if (kind === 'choirmaw') snd('bone_rattle', _p, .5);
    snd('grab_squelch', _p, kind === 'knucklewright' ? .9 : .75, kind === 'knucklewright' ? .82 : 1);
  }
  function release(at, kind) {
    vin(_p, at); const L = LOOK[kind] || LOOK.choirmaw;
    for (let q = 0; q < 6; q++) spawn(kind === 'tallow' ? EMBER : DUST, _p.x, _p.y, _p.z, R(-.8, .8), R(0, 1), R(-.8, .8), R(.5, .9), kind === 'tallow' ? .016 : .03, kind === 'tallow' ? .01 : .11, L.dust, .7);
    snd('grab_squelch', _p, .35, 1.25);
  }

  // ---------------------------------------------------------------- frame
  function update(dt) {
    dt = clamp(Number.isFinite(dt) ? dt : .014, 0, .05); time += dt; uTime.value = time;
    stepBursts(dt);
    for (let i = n - 1; i >= 0; i--) {
      AGE[i] += dt; if (AGE[i] >= LIFE[i]) { kill(i); continue; } if (AGE[i] < 0) continue; const k = i * 3, kd = K[i];
      V[k + 1] -= G[i] * dt; const dr = 1 / (1 + DR[i] * dt); V[k] *= dr; V[k + 1] *= dr; V[k + 2] *= dr;
      if (kd === FIRE || kd === SMOKE) { const a = AGE[i] * 6.3 + i * 1.7; V[k] += Math.sin(a) * dt * .9; V[k + 2] += Math.cos(a * 1.3) * dt * .9; } // lick and curl
      P[k] += V[k] * dt; P[k + 1] += V[k + 1] * dt; P[k + 2] += V[k + 2] * dt;
      if (P[k + 1] < FY[i]) { P[k + 1] = FY[i]; V[k + 1] = Math.abs(V[k + 1]) * .3; V[k] *= .55; V[k + 2] *= .55; if (V[k + 1] < .3) { V[k + 1] = 0; G[i] = 0; DR[i] = 6; } }
    }
    for (let i = 0; i < NDEC; i++) if (dEnd[i] > 0 && dEnd[i] < time) dEnd[i] = 0; while (dHi > 0 && !(dEnd[dHi - 1] > 0)) dHi--; dg.instanceCount = dHi;
    w = 0; drawRecs(); drawBursts(); for (let i = 0; i < n; i++) if (AGE[i] >= 0) writeParticle(i);
    pg.instanceCount = w; sprites.visible = w > 0; decals.visible = dHi > 0;
    if (w) for (const a of [atP, atV, atC, atR]) { a.clearUpdateRanges(); a.addUpdateRange(0, w * 4); a.needsUpdate = true; }
  }
  function clear() {
    n = 0; w = 0; pg.instanceCount = 0; sprites.visible = false; for (const b of bursts) endBurst(b); for (const f of after) f.t = 0;
    dEnd.fill(0); dHi = 0; dHead = 0; dg.instanceCount = 0; decals.visible = false;
    for (const r of recs.values()) { r.charge.left = r.charge.right = 0; if (!r.on) recs.delete(r.body); }
  }
  return {
    group, attach, charge, flame, impact, crush, grab, release, update, clear,
    stats: () => ({ particles: n, drawn: w, decals: dHi, bursts: bursts.filter((b) => b.on).length, avatars: recs.size }),
    dispose() { clear(); for (const r of recs.values()) if (r.loop) r.loop.stop(); recs.clear(); group.removeFromParent(); pg.dispose(); dg.dispose(); sprites.material.uniforms.uT.value.dispose(); decals.material.uniforms.uT.value.dispose(); sprites.material.dispose(); decals.material.dispose(); }
  };
}
