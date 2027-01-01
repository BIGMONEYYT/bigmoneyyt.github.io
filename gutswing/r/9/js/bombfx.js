// GUTSWING - what the bombs look and sound like. bombs.js decides where they lie, who holds them, where they fly and when they
// go off; this file only draws and sounds them. A bomb is a bundle of three oxblood dynamite sticks with a stained butcher-paper
// label, bound with two bands of dirty twine, and a braided fuse curling off the top. Everything is three draws:
//   1. every bomb: one InstancedMesh (Lambert, one small painted texture); the fuse burns down in the vertex shader
//   2. one pool of soft sprites (sparks, fire, smoke, debris, dust, glow), premultiplied so fire adds light and smoke covers
//   3. one pool of ground decals (shock ring, blast scorch)
// Fixed pools, typed arrays, no allocation per frame, no real-time lights. VR safety: sprites fade as they grow to fill the
// view (nothing becomes a full-screen flash), every flash is one smooth decay, nothing pulses faster than about 1 Hz at size.
import * as THREE from 'three';

const V3 = THREE.Vector3, TAU = Math.PI * 2;
const NB = 24, NP = 768, NDEC = 24; // bombs, sprites, ground decals
const SPARK = 0, EMBER = 1, FIRE = 2, SMOKE = 3, DEBRIS = 4, DUST = 5, GLOW = 6; // particle kinds
const CELL = [1, 1, 0, 0, 2, 0, 3]; // atlas cell per kind: 0 billow, 1 spark, 2 shard, 3 soft glow
const COVER = [9, 9, .8, 1.3, 9, 1.3, .8]; // sprites start fading when their width passes this many times their distance
const SHOCK = 0, SCORCH = 1;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const R = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const fin = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
const vin = (out, a) => { if (a && a.isVector3) out.copy(a); else if (a) out.set(+a[0] || 0, +a[1] || 0, +a[2] || 0); else out.set(0, 0, 0); if (!fin(out)) out.set(0, 0, 0); return out; };

// ---------------------------------------------------------------- the bundle's shape (metres, origin = middle of the bundle)
export const BOMB_SIZE = { stickR: .032, stickH: .23, fuseLen: .15 }; // half height .115, fuse top about .19 above the middle
const SR_ = BOMB_SIZE.stickR, SH_ = BOMB_SIZE.stickH, RING = SR_ * 1.16; // three sticks touching
const STICKS = [0, 1, 2].map((i) => { const a = Math.PI / 2 + i * TAU / 3; return [Math.cos(a) * RING, Math.sin(a) * RING]; });
// fuse: out of the top of stick 0, up, then curling over and drooping a little. 9 points along its length (arc length, like TubeGeometry)
const FUSE = new THREE.CatmullRomCurve3([[0, 0], [0, .035], [.012, .07], [.035, .085], [.058, .072], [.07, .05]].map(([x, y], i) => new V3(STICKS[0][0] + x * .9, SH_ / 2 + y, STICKS[0][1] - x * .35 + (i === 2 ? .006 : 0))));
const FUSE_PTS = Array.from({ length: 9 }, (_, i) => FUSE.getPointAt(i / 8));

// ---------------------------------------------------------------- textures, painted once in plain arrays (no canvas)
function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, s) { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
const fbm = (x, y, s) => .55 * vnoise(x, y, s) + .28 * vnoise(x * 2.1, y * 2.1, s + 7) + .17 * vnoise(x * 4.3, y * 4.3, s + 13);
function tex(d, W, H, srgb) { const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }
// bomb skin, 128 x 64: A x 0-63 stick paper (u round, v along), B x 64-95 twine, C x 96-127 y 0-31 fuse cord, D x 96-127 y 32-63 stick ends
const UV = { paper: [0, 0, 64, 64], twine: [64, 0, 32, 64], fuse: [96, 0, 32, 32], cap: [96, 32, 32, 32] };
function bombSkin() {
  const W = 128, H = 64, d = new Uint8Array(W * H * 4);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const OX = [128, 26, 16], OXD = [62, 12, 9], PAPER = [216, 196, 156], INK = [36, 16, 16], STAIN = [92, 22, 12], TW = [176, 150, 104], TWD = [92, 74, 48], CORD = [46, 40, 36], CARD = [138, 118, 92];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    let c; const n = fbm(i * .11, j * .11, 3), n2 = fbm(i * .31 + 5, j * .31, 9);
    if (i < 64) { // waxed oxblood paper; a pale label band in the middle, stamped, smeared
      const u = (i + .5) / 64, v = (j + .5) / 64; c = mix(OXD, OX, .55 + .45 * n); c = mix(c, [150, 40, 24], sstep(.62, .9, n2) * .35); // waxy sheen blotches
      if (Math.abs(u - .12) < .012) c = mix(c, OXD, .7); // paper seam
      const lab = sstep(.33, .35, v) * sstep(.67, .65, v) * sstep(.18, .2, u) * sstep(.98, .96, u);
      if (lab > 0) { let p = mix(PAPER, [168, 146, 106], n * .8); const row = Math.floor((v - .38) / .07), col = Math.floor((u - .24) / .055);
        if (row >= 0 && row < 4 && col >= 0 && col < 13 && (row === 1 || hash(col, row, 4) > .32) && (u - .24) % .055 < .04 && (v - .38) % .07 < .045) p = mix(p, INK, .65 + .3 * n2); // blocky stamp "lettering"
        p = mix(p, STAIN, sstep(.58, .78, fbm(u * 5 + 2, v * 7, 21)) * .8); c = mix(c, p, lab); }
      c = mix(c, [24, 12, 10], sstep(.18, 0, v) * .7 + sstep(.82, 1, v) * .7); // grime at the ends
      if (hash(i, j, 31) > .985) c = mix(c, [40, 8, 6], .8); // flecks of dried blood
    } else if (i < 96) { // twine: twisted strands, dirty
      const s = Math.sin((i * 1.3 + j * 2.6) * .9) * .5 + .5; c = mix(TWD, TW, .35 + .65 * s * (.6 + .4 * n)); c = mix(c, [70, 30, 18], sstep(.6, .85, n2) * .6);
    } else if (j < 32) { // fuse: dark braided cord
      const s = Math.abs(Math.sin((i + j * 1.7) * .8)); c = mix([20, 18, 16], CORD, s * (.7 + .3 * n)); c = mix(c, [90, 80, 64], sstep(.75, .95, n2) * .4);
    } else { // stick ends: card disc, a dark plugged hole in the middle
      const x = (i - 96 + .5) / 16 - 1, y = (j - 32 + .5) / 16 - 1, q = Math.hypot(x, y); c = mix([70, 58, 44], CARD, .5 + .5 * n); c = mix(c, OXD, sstep(.78, .9, q)); c = mix(c, [22, 16, 12], sstep(.28, .18, q));
    }
    const k = (j * W + i) * 4; d[k] = clamp(c[0], 0, 255); d[k + 1] = clamp(c[1], 0, 255); d[k + 2] = clamp(c[2], 0, 255); d[k + 3] = 255;
  }
  return tex(d, W, H, true);
}
function spriteAtlas() { // 2x2 cells of 64: R = brightness (hot core), A = coverage. Row 0 is the bottom (v = 0).
  const S = 128, C = 64, d = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const cell = (j >= C ? 2 : 0) + (i >= C ? 1 : 0), x = ((i % C) + .5) / C * 2 - 1, y = ((j % C) + .5) / C * 2 - 1, q = Math.hypot(x, y); let a = 0, r = 0;
    if (cell === 0) { const qq = q + (fbm(x * 2.4 + 9, y * 2.4, 5) - .5) * .6; a = sstep(.95, .2, qq) * (.6 + .4 * fbm(x * 4.5 + 1, y * 4.5, 6)); r = a * (.45 + .55 * sstep(.8, .0, qq)); } // billow, hotter in the middle
    else if (cell === 1) { a = Math.min(1, Math.exp(-q * q * 22) * 1.2 + Math.exp(-q * q * 5) * .35) * sstep(1, .8, q); r = a; } // spark: hard dot in a glow
    else if (cell === 2) { const ang = Math.atan2(y, x), qq = q * (1 + .5 * (fbm(Math.cos(ang) * 1.6 + 4, Math.sin(ang) * 1.6, 8) - .5)); a = sstep(.66, .56, qq); r = a * (.6 + .4 * fbm(x * 5, y * 5, 2)); } // jagged shard
    else { a = Math.exp(-q * q * 3.2) * sstep(1, .85, q); r = a; } // soft round glow
    const k = (j * S + i) * 4; d[k] = 255 * clamp(r, 0, 1); d[k + 1] = d[k]; d[k + 2] = d[k]; d[k + 3] = 255 * clamp(a, 0, 1);
  }
  return tex(d, S, S, false);
}
function decalAtlas() { // R = blast rays streaking out from the middle, G = scorch blotch, B = lumpy noise (breaks up the shock ring)
  const S = 128, d = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = (i + .5) / S * 2 - 1, y = (j + .5) / S * 2 - 1, q = Math.hypot(x, y), a = Math.atan2(y, x), k = (j * S + i) * 4;
    const ray = Math.pow(vnoise(a * 7.6 + 40, .5, 17), 3) * 1.6 + Math.pow(vnoise(a * 19 + 3, 1.5, 23), 4); // spokes of soot thrown out by the blast
    d[k] = 255 * clamp(ray * sstep(1, .45, q) * sstep(.05, .3, q), 0, 1);
    d[k + 1] = 255 * clamp(sstep(.62, .12, q + (fbm(x * 3 + 2, y * 3, 4) - .5) * .55) * (.6 + .4 * fbm(x * 7, y * 7, 9)), 0, 1);
    d[k + 2] = 255 * fbm(x * 5 + 6, y * 5, 12); d[k + 3] = 255; }
  return tex(d, S, S, false);
}

// ---------------------------------------------------------------- one merged bundle geometry: position, normal, uv, aFuse (-1, or 0..1 along the fuse)
function bundleGeometry() {
  const P = [], N = [], U = [], F = [], I = []; const _n = new V3();
  const region = (r, u, v) => [(r[0] + .5 + u * (r[2] - 1)) / 128, (r[1] + .5 + v * (r[3] - 1)) / 64];
  function add(g, map, fuse) { const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, base = P.length / 3;
    for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); const t = map(uv.getX(i), uv.getY(i), i); U.push(t[0], t[1]); F.push(fuse ? uv.getX(i) : -1); }
    const ix = g.index; if (ix) for (let i = 0; i < ix.count; i++) I.push(base + ix.getX(i)); else for (let i = 0; i < p.count; i++) I.push(base + i); g.dispose(); }
  const RS = 9; // radial segments per stick
  for (const [k, [x, z]] of STICKS.entries()) { const g = new THREE.CylinderGeometry(SR_, SR_, SH_, RS, 1, false); g.rotateY(k * 2.1); g.translate(x, 0, z); const body = (RS + 1) * 2;
    add(g, (u, v, i) => i < body ? region(UV.paper, u, v) : region(UV.cap, u, v)); }
  // twine bands: the bundle's rounded-triangle outline, a hair proud of the paper
  const hull = (ang, out) => { const cx = Math.cos(ang), cz = Math.sin(ang); let best = -1e9, bx = 0, bz = 0; for (const [x, z] of STICKS) { const s = x * cx + z * cz; if (s > best) { best = s; bx = x; bz = z; } } return out.set(bx + cx * (SR_ + .004), 0, bz + cz * (SR_ + .004)); };
  for (const y0 of [-.062, .055]) { const g = new THREE.BufferGeometry(), M = 36, Q = 9, pos = [], nor = [], uv = [], idx = [], w = .016; // the twine's texture repeats 4 times round, so each quad has its own corners
    for (let s = 0; s < M; s++) { const base = pos.length / 3; for (const e of [0, 1]) { const a = (s + e) / M * TAU; hull(a, _n); for (const dy of [-w / 2, w / 2]) { pos.push(_n.x, y0 + dy, _n.z); nor.push(Math.cos(a), 0, Math.sin(a)); uv.push(((s % Q) + e) / Q, dy > 0 ? 1 : 0); } }
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    add(g, (u, v) => region(UV.twine, u, v)); }
  add(new THREE.TubeGeometry(FUSE, 16, .0058, 5, false), (u, v) => region(UV.fuse, u, v), true);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('aFuse', new THREE.Float32BufferAttribute(F, 1)); g.setIndex(I);
  // winding: three's cylinder/tube face outward; the twine strip above was wound to match (checked in the node test)
  return g;
}

const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const PREMUL = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _p = new V3(), _s = new V3(1, 1, 1), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), UP = new V3(0, 1, 0), DOWN = new V3(0, -1, 0), ZERO = new V3(0, 0, 0);

export function createBombFX({ scene, audio, gore, world } = {}) {
  const group = new THREE.Group(); group.name = 'bombfx'; if (scene) scene.add(group); let time = 0, warned = false;
  const ray = (o, d, m) => { try { const h = world && world.raycast ? world.raycast(o, d, m) : gore && gore.ray ? gore.ray(o, d, m) : null; return h && h.point && h.normal && fin(h.point) ? h : null; } catch { return null; } };
  const snd = (name, pos, gain = 1, rate = 1) => { if (!audio || !audio.play || (audio.has && !audio.has(name)) || !fin(pos)) return; audio.play(name, { pos, gain, rate }); };

  // ---------------------------------------------------------------- the bombs: one instanced draw
  const geo = bundleGeometry(), aB = new THREE.InstancedBufferAttribute(new Float32Array(NB * 4), 4); aB.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aB', aB); // x lit 0..1, y phase, z rest glow
  const uTimeB = { value: 0 }, uFP = { value: FUSE_PTS.map((p) => p.clone()) };
  const mat = new THREE.MeshLambertMaterial({ map: bombSkin() });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBT = uTimeB; sh.uniforms.uFP = uFP;
    sh.vertexShader = 'attribute float aFuse; attribute vec4 aB; uniform float uBT; uniform vec3 uFP[9]; varying float vFz; varying float vLift;\n' +
      'vec3 fuseAt(float r) { float x = clamp(r, 0.0, 1.0) * 8.0; int i = int(min(floor(x), 7.0)); return mix(uFP[i], uFP[i + 1], x - float(i)); }\n' +
      sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vFz = 0.0; vLift = aB.z;
        if (aFuse >= 0.0) { float lit = aB.x, rem = lit > 0.0 ? 1.0 - .92 * lit : 1.0; // the burnt part shrinks into the burning point
          if (aFuse > rem) transformed = fuseAt(rem);
          vFz = lit > 0.0 ? smoothstep(rem - .14, rem, aFuse) * (1.2 + .25 * sin(uBT * 9.0 + aB.y)) : smoothstep(.86, 1.0, aFuse) * (.45 + .15 * sin(uBT * 2.4 + aB.y)); }`);
    sh.fragmentShader = 'varying float vFz; varying float vLift;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += vec3(1.0, .36, .07) * vFz * 2.2 + diffuseColor.rgb * .14 * vLift;`); // a burning fuse lights itself; a resting bomb never goes fully black
  };
  mat.customProgramCacheKey = () => 'gutswing-bombfx-1';
  const mesh = new THREE.InstancedMesh(geo, mat, NB); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.count = 0; mesh.frustumCulled = false; mesh.name = 'bombs'; group.add(mesh);
  const ZM = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < NB; i++) mesh.setMatrixAt(i, ZM);
  const slots = Array.from({ length: NB }, (_, i) => ({ i, used: false, id: null, vis: true, lit: 0, p: new V3(), q: new THREE.Quaternion(), own: false, prev: new V3(), v: new V3(), spd: 0, fresh: true, tq: new THREE.Quaternion(), spin: new V3(),
    burn: new V3(), emit: 0, smoke: 0, loop: null, lp: new V3(), yaw: R(TAU), phase: R(TAU), handle: null }));
  const DEAD = { setPos() { }, setLit() { }, setVisible() { }, dispose() { }, get alive() { return false; } };
  function stopLoop(b) { if (b.loop) { try { b.loop.stop(); } catch { /* gone */ } b.loop = null; } }
  function add(id) {
    const b = slots.find((x) => !x.used); if (!b) { if (!warned) { warned = true; console.warn('bombfx: more than', NB, 'bombs'); } return DEAD; }
    const hs = hash(String(id).split('').reduce((x, ch) => (x * 31 + ch.charCodeAt(0)) | 0, 7), 3, 1); // same resting turn on every headset
    b.used = true; b.id = id; b.vis = true; b.lit = 0; b.own = false; b.fresh = true; b.emit = b.smoke = 0; b.spd = 0; b.v.set(0, 0, 0); b.p.set(0, -1e4, 0); b.yaw = hs * TAU; b.phase = hs * 17 % TAU; b.q.setFromAxisAngle(UP, b.yaw); b.tq.copy(b.q); b.spin.set(0, 0, 0);
    const h = {
      setPos(pos, quat) { if (!b.used || b.handle !== h || !pos) return; if (pos.isVector3) b.p.copy(pos); else b.p.set(+pos[0] || 0, +pos[1] || 0, +pos[2] || 0); if (!fin(b.p)) b.p.set(0, -1e4, 0);
        if (quat && Number.isFinite(quat.x + quat.y + quat.z + quat.w) && Math.abs(quat.x * quat.x + quat.y * quat.y + quat.z * quat.z + quat.w * quat.w - 1) < .1) { b.q.copy(quat).normalize(); b.own = true; } else b.own = false; },
      setLit(f) { if (!b.used || b.handle !== h) return; f = +f; b.lit = Number.isFinite(f) ? clamp(f, 0, 1) : 0; },
      setVisible(on) { if (!b.used || b.handle !== h) return; on = !!on; if (on && !b.vis) b.fresh = true; b.vis = on; if (!on) stopLoop(b); }, // shown again (back at its spot): no fake velocity, no tumble
      dispose() { if (!b.used || b.handle !== h) return; stopLoop(b); b.used = false; b.handle = null; b.id = null; mesh.setMatrixAt(b.i, ZM); mesh.instanceMatrix.needsUpdate = true; },
      get alive() { return b.used && b.handle === h; }
    };
    b.handle = h; return h;
  }

  // ---------------------------------------------------------------- sprites (same scheme as monsterfx.js)
  const quad = new THREE.PlaneGeometry(1, 1), pg = new THREE.InstancedBufferGeometry(); pg.index = quad.index; pg.setAttribute('position', quad.attributes.position); pg.instanceCount = 0;
  const bufP = new Float32Array(NP * 4), bufV = new Float32Array(NP * 4), bufC = new Float32Array(NP * 4), bufR = new Float32Array(NP * 4);
  const atP = new THREE.InstancedBufferAttribute(bufP, 4), atV = new THREE.InstancedBufferAttribute(bufV, 4), atC = new THREE.InstancedBufferAttribute(bufC, 4), atR = new THREE.InstancedBufferAttribute(bufR, 4);
  for (const [nm, a] of [['aP', atP], ['aV', atV], ['aC', atC], ['aR', atR]]) { a.setUsage(THREE.DynamicDrawUsage); pg.setAttribute(nm, a); }
  const sprites = new THREE.Mesh(pg, new THREE.ShaderMaterial({ ...PREMUL, uniforms: { uT: { value: spriteAtlas() } },
    vertexShader: `attribute vec4 aP, aV, aC, aR; varying vec2 vU; varying vec4 vC; varying float vM;
      void main() { vM = aR.w; vec4 mv = viewMatrix * vec4(aP.xyz, 1.0); vec3 vv = (viewMatrix * vec4(aV.xyz, 0.0)).xyz; float sp = length(vv.xy);
        vec2 Y = vec2(-sin(aR.y), cos(aR.y)); if (aV.w > 0.0 && sp > 1e-3) Y = vv.xy / sp; vec2 X = vec2(Y.y, -Y.x);
        float s = aP.w, ly = s * (1.0 + aV.w * sp); mv.xy += X * position.x * s + Y * position.y * ly; float d = -mv.z;
        float cover = max(s, ly) / max(d, .02); // how much of the view it would fill: big things right in your face fade out instead of flashing the whole screen
        vC = aC * smoothstep(.10, .30, d) * (1.0 - smoothstep(aR.z, aR.z * 2.4, cover));
        vU = (position.xy + .5 + vec2(mod(aR.x, 2.0), floor(aR.x * .5 + .01))) * .5; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D uT; varying vec2 vU; varying vec4 vC; varying float vM;
      void main() { vec4 t = texture2D(uT, vU); float a = vC.a * t.a; vec3 c = vC.rgb * mix(t.a, t.r * 1.5, vM); if (max(a, max(c.r, c.g)) < .002) discard; gl_FragColor = vec4(c, a);${OUT} }` }));
  sprites.frustumCulled = false; sprites.renderOrder = 4; sprites.matrixAutoUpdate = false; group.add(sprites);
  const P = new Float32Array(NP * 3), V = new Float32Array(NP * 3), C = new Float32Array(NP * 3), AGE = new Float32Array(NP), LIFE = new Float32Array(NP), S0 = new Float32Array(NP), S1 = new Float32Array(NP),
    G = new Float32Array(NP), DR = new Float32Array(NP), FY = new Float32Array(NP), X = new Float32Array(NP), ROT = new Float32Array(NP), SPN = new Float32Array(NP), H = new Float32Array(NP), K = new Uint8Array(NP);
  let n = 0;
  function spawn(kind, x, y, z, vx, vy, vz, life, s0, s1, col, h = 1) {
    let i = n; if (n >= NP) i = (Math.random() * NP) | 0; else n++; // full: steal a random one rather than drop the newest
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; V[i * 3] = vx; V[i * 3 + 1] = vy; V[i * 3 + 2] = vz; AGE[i] = 0; LIFE[i] = Math.max(.02, life); S0[i] = s0; S1[i] = s1; K[i] = kind; H[i] = h;
    if (col) { C[i * 3] = col[0]; C[i * 3 + 1] = col[1]; C[i * 3 + 2] = col[2]; } else C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = 1;
    G[i] = kind === DEBRIS ? 9.8 : kind === SPARK ? 5.5 : kind === EMBER ? 2.2 : kind === FIRE ? -1.4 : kind === SMOKE ? -.35 : kind === DUST ? .15 : 0;
    DR[i] = kind === DUST ? 3.2 : kind === SMOKE ? 1.2 : kind === FIRE ? 4.2 : kind === EMBER ? 1.3 : kind === DEBRIS ? .25 : .5; FY[i] = -1e9;
    X[i] = kind === SPARK ? .055 : kind === EMBER ? .03 : 0; ROT[i] = R(TAU); SPN[i] = kind === DEBRIS ? R(-14, 14) : R(-.8, .8); return i;
  }
  function kill(i) { const j = --n; if (i === j) return; for (let k = 0; k < 3; k++) { P[i * 3 + k] = P[j * 3 + k]; V[i * 3 + k] = V[j * 3 + k]; C[i * 3 + k] = C[j * 3 + k]; }
    AGE[i] = AGE[j]; LIFE[i] = LIFE[j]; S0[i] = S0[j]; S1[i] = S1[j]; G[i] = G[j]; DR[i] = DR[j]; FY[i] = FY[j]; X[i] = X[j]; ROT[i] = ROT[j]; SPN[i] = SPN[j]; H[i] = H[j]; K[i] = K[j]; }
  const FC = [[1.0, .90, .66], [1.0, .55, .15], [.62, .14, .03], [.10, .025, .01]]; // fire by age: white-yellow, orange, deep red, gone to soot
  let w = 0;
  function put(x, y, z, size, vx, vy, vz, stretch, r, g, b, a, cell, rot, cover, hot) {
    if (w >= NP) return; const k = w * 4; bufP[k] = x; bufP[k + 1] = y; bufP[k + 2] = z; bufP[k + 3] = size; bufV[k] = vx; bufV[k + 1] = vy; bufV[k + 2] = vz; bufV[k + 3] = stretch;
    bufC[k] = r; bufC[k + 1] = g; bufC[k + 2] = b; bufC[k + 3] = a; bufR[k] = cell; bufR[k + 1] = rot; bufR[k + 2] = cover; bufR[k + 3] = hot; w++;
  }
  function writeParticle(i) {
    const t = clamp(AGE[i] / LIFE[i], 0, 1), k = K[i], h = H[i]; let r, g, b, a = 0, s = S0[i] + (S1[i] - S0[i]) * Math.sqrt(t), hot = .85;
    if (k === SPARK) { const e = Math.pow(1 - t, 1.3) * h; r = 1.3 * e; g = (.55 + .4 * (1 - t)) * e; b = (.12 + .3 * (1 - t)) * e; }
    else if (k === EMBER) { const e = Math.pow(1 - t, 1.1) * (.75 + .25 * Math.sin(AGE[i] * 17 + i)) * h; r = e; g = .45 * e; b = .1 * e; }
    else if (k === FIRE) { const u = t * 3, j = Math.min(2, u | 0), f = u - j, A0 = FC[j], A1 = FC[j + 1], e = sstep(0, .05, t) * (1 - sstep(.5, 1, t)) * h;
      r = (A0[0] + (A1[0] - A0[0]) * f) * e; g = (A0[1] + (A1[1] - A0[1]) * f) * e; b = (A0[2] + (A1[2] - A0[2]) * f) * e; a = .38 * sstep(.45, .8, t) * (1 - sstep(.8, 1, t)) * h; }
    else if (k === GLOW) { const e = (1 - t) * (1 - t) * h; r = C[i * 3] * e; g = C[i * 3 + 1] * e; b = C[i * 3 + 2] * e; }
    else if (k === DEBRIS) { a = (1 - sstep(.8, 1, t)) * h; const heat = Math.max(0, 1 - AGE[i] * 1.6); r = C[i * 3] * a + heat * .9 * a; g = C[i * 3 + 1] * a + heat * .3 * a; b = C[i * 3 + 2] * a + heat * .05 * a; hot = 0; }
    else { a = sstep(0, .1, t) * Math.pow(1 - t, 1.25) * h; r = C[i * 3] * a; g = C[i * 3 + 1] * a; b = C[i * 3 + 2] * a; hot = 0; }
    put(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], s, V[i * 3], V[i * 3 + 1], V[i * 3 + 2], X[i], r, g, b, a, CELL[k], ROT[i] + AGE[i] * SPN[i], COVER[k], hot);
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
        if (vS.x < .5) { float r = .08 + .92 * sqrt(t), w = .04 + .14 * t; float z = (d - r) / w; a = exp(-z * z) * pow(1.0 - t, 1.3) * (.5 + .65 * m.b) * vS.z * .85; c = vec3(.52, .46, .38) * a; } // dust ring racing out
        else { float soot = max(m.g, m.r * .8); a = soot * (1.0 - smoothstep(.65, 1.0, t)) * vS.z * .9; float hot = pow(max(0.0, 1.0 - vS.w / 2.2), 2.0) * smoothstep(.3, .9, m.g) * (1.0 - m.g * .55);
          c = vec3(.03, .024, .02) * a + vec3(1.0, .34, .06) * hot * 1.2 * vS.z; } // black soot, rays thrown out, the middle glowing for a couple of seconds
        if (a < .004 && c.r < .004) discard; gl_FragColor = vec4(c, a);${OUT} }` }));
  decals.frustumCulled = false; decals.renderOrder = 3; decals.matrixAutoUpdate = false; group.add(decals);
  let dHead = 0, dHi = 0; const dEnd = new Float32Array(NDEC);
  function decal(type, p, nrm, size, life, strength = 1) {
    const i = dHead; dHead = (dHead + 1) % NDEC; D0.setXYZW(i, p.x, p.y, p.z, size); D1.setXYZW(i, nrm.x, nrm.y, nrm.z, type); D2.setXYZW(i, time, life, R(TAU), strength); dEnd[i] = time + life;
    D0.needsUpdate = D1.needsUpdate = D2.needsUpdate = true; dHi = Math.max(dHi, i + 1); dg.instanceCount = dHi;
  }
  /** the ground under a point, or null. Copies out of the world's shared hit. */
  function ground(p, max, outP, outN) { _c.copy(p); _c.y += .3; const h = ray(_c, DOWN, max + .3); if (!h) return -1; outP.copy(h.point); outN.copy(h.normal); if (!fin(outN) || outN.lengthSq() < 1e-6) outN.copy(UP); else outN.normalize(); if (outN.y < 0) outN.negate(); return Math.max(0, h.distance - .3); }

  // ---------------------------------------------------------------- one-shots
  const CHAR = [[.05, .04, .032], [.08, .06, .045], [.30, .06, .04], [.55, .47, .34], [.40, .32, .20]]; // charred, soot, oxblood paper, label, twine
  let lastBlast = -9, blastHeat = 0;
  function blast(at, s) {
    s = clamp(Number.isFinite(+s) ? +s : .8, .5, 1); vin(_p, at); const px = _p.x, py = _p.y, pz = _p.z, Rf = .8 + .9 * s, ring = 3.2 * s;
    const gd = ground(_p, 3.2, _a, _b), floor = gd >= 0 ? _a.y + .02 : -1e9; const gx = _a.x, gy = _a.y, gz = _a.z, nx = _b.x, ny = _b.y, nz = _b.z;
    // flash: one smooth pulse, plus a slower afterglow; both fade by screen coverage up close
    spawn(GLOW, px, py, pz, 0, 0, 0, .22, Rf * 2.0, Rf * 2.6, [1, .80, .52], .85); spawn(GLOW, px, py + .2, pz, 0, 0, 0, .7, Rf * 2.6, Rf * 3.6, [.55, .24, .07], .6);
    for (let q = 0, m = Math.round(22 + 22 * s); q < m; q++) { _c.set(R(-1, 1), R(-.35, 1), R(-1, 1)); if (_c.lengthSq() < 1e-4) _c.set(0, 1, 0); _c.normalize(); const v = R(2.5, 7.5) * (.7 + .5 * s), o = R(0, .25) * Rf; // fireball: puffs thrown out that drag to a stop and roll upward
      const i = spawn(FIRE, px + _c.x * o, Math.max(py + _c.y * o, floor + .1), pz + _c.z * o, _c.x * v, _c.y * v + .6, _c.z * v, R(.45, .95), Rf * R(.25, .4), Rf * R(.7, 1.1), null, R(.85, 1.05)); FY[i] = floor + Rf * .2; } // rolls along the floor instead of sinking into it
    for (let q = 0; q < 5; q++) spawn(FIRE, px + R(-.1, .1), py + R(-.1, .1), pz + R(-.1, .1), R(-.5, .5), R(0, .8), R(-.5, .5), R(.18, .3), Rf * .4, Rf * .8, null, 1.15); // white-hot heart
    for (let q = 0, m = Math.round(36 + 40 * s); q < m; q++) { _c.set(R(-1, 1), R(-.2, 1), R(-1, 1)); if (_c.lengthSq() < 1e-4) _c.set(0, 1, 0); _c.normalize(); const v = R(7, 17) * (.75 + .3 * s), i = spawn(SPARK, px, py, pz, _c.x * v, _c.y * v + 1, _c.z * v, R(.35, .9), R(.018, .03), R(.012, .02), null, 1); FY[i] = floor; }
    for (let q = 0, m = Math.round(16 + 16 * s); q < m; q++) { _c.set(R(-1, 1), R(0, 1), R(-1, 1)).normalize(); const v = R(2, 6), i = spawn(EMBER, px + R(-.3, .3), py + R(0, .3), pz + R(-.3, .3), _c.x * v, _c.y * v, _c.z * v, R(1.2, 2.6), .022, .012, null, 1); FY[i] = floor; }
    for (let q = 0, m = Math.round(14 + 14 * s); q < m; q++) { _c.set(R(-1, 1), R(.15, 1), R(-1, 1)).normalize(); const v = R(3.5, 10) * (.7 + .4 * s), i = spawn(DEBRIS, px, py + .05, pz, _c.x * v, _c.y * v + 1.5, _c.z * v, R(1.6, 2.8), R(.03, .075), R(.025, .06), CHAR[q % 7 < 4 ? q % 2 : 2 + (q % 3)], 1); FY[i] = floor; }
    for (let q = 0, m = Math.round(10 + 10 * s); q < m; q++) { const i = spawn(SMOKE, px + R(-.6, .6) * Rf, Math.max(py + R(-.1, .5) * Rf, floor + Rf * .3), pz + R(-.6, .6) * Rf, R(-.6, .6), R(.5, 1.2), R(-.6, .6), R(2.4, 3.8), Rf * .4, Rf * R(1.1, 1.6), [.09, .08, .07], R(.5, .62)); AGE[i] = -R(.12, .4); }
    if (gd >= 0 && gd < 1.6) { // dust skids out along the floor, then the ring and the scorch
      _d.set(1, 0, 0); if (Math.abs(nx) > .9) _d.set(0, 0, 1); _b.set(nx, ny, nz); const T = _d.cross(_b).normalize(), Tx = T.x, Ty = T.y, Tz = T.z, Bx = ny * Tz - nz * Ty, By = nz * Tx - nx * Tz, Bz = nx * Ty - ny * Tx;
      for (let q = 0, m = Math.round(18 + 16 * s); q < m; q++) { const a = q / m * TAU + R(.3), ca = Math.cos(a), sa = Math.sin(a), v = R(4, 9) * (.6 + .5 * s), ex = Tx * ca + Bx * sa, ey = Ty * ca + By * sa, ez = Tz * ca + Bz * sa;
        const i = spawn(DUST, gx + ex * .3, gy + ey * .3 + .06, gz + ez * .3, ex * v + nx * R(.2, .8), ey * v + ny * R(.2, .8), ez * v + nz * R(.2, .8), R(.9, 1.6), R(.15, .25), R(.5, .9) * (.7 + .5 * s), [.42, .36, .28], R(.4, .55)); G[i] = 0; }
      const near = 1 - gd / 2.2; decal(SHOCK, _a, _b, ring * 2, .5, near); decal(SCORCH, _a, _b, (1.8 + 1.6 * s) * (.55 + .45 * near), 25, .95 * near);
    }
    const dtB = time - lastBlast; blastHeat = dtB < .35 ? blastHeat + 1 : 0; lastBlast = time; // two at once: the second is quieter, so the pair stays under the limiter
    snd('bomb_blast', _p, (.62 + .26 * s) / Math.sqrt(1 + blastHeat), 1.1 - .18 * s);
  }
  function dud(at) {
    vin(_p, at);
    for (let q = 0; q < 7; q++) spawn(SMOKE, _p.x + R(-.06, .06), _p.y + R(0, .06), _p.z + R(-.06, .06), R(-.4, .4), R(.3, .8), R(-.4, .4), R(1, 1.7), .08, R(.3, .5), [.16, .14, .12], .55);
    for (let q = 0; q < 10; q++) spawn(SPARK, _p.x, _p.y, _p.z, R(-2, 2), R(.5, 3), R(-2, 2), R(.15, .4), .016, .01, null, .8);
    for (let q = 0; q < 6; q++) spawn(DEBRIS, _p.x, _p.y, _p.z, R(-1.5, 1.5), R(1, 3), R(-1.5, 1.5), R(1, 1.6), R(.02, .04), .02, CHAR[2 + (q % 3)], 1);
    snd(audio && audio.has && audio.has('bomb_dud') ? 'bomb_dud' : 'bomb_pickup', _p, .7, .8);
  }
  function pickup(at) {
    vin(_p, at);
    for (let q = 0; q < 6; q++) spawn(DUST, _p.x + R(-.05, .05), _p.y + R(-.04, .02), _p.z + R(-.05, .05), R(-.5, .5), R(-.1, .4), R(-.5, .5), R(.6, 1), .03, R(.08, .14), [.45, .4, .32], .5);
    for (let q = 0; q < 5; q++) spawn(SPARK, _p.x, _p.y + .08, _p.z, R(-1.2, 1.2), R(.4, 2), R(-1.2, 1.2), R(.12, .3), .014, .008, null, .9);
    snd('bomb_pickup', _p, .7);
  }

  // ---------------------------------------------------------------- frame
  function stepBomb(b, dt) {
    if (b.fresh || b.prev.distanceToSquared(b.p) > 9) { b.prev.copy(b.p); b.v.set(0, 0, 0); b.spin.set(0, 0, 0); if (!b.own) b.q.setFromAxisAngle(UP, b.yaw); b.fresh = false; } // first frame, shown again, or a teleport
    else { _a.copy(b.p).sub(b.prev).divideScalar(dt); b.v.lerp(_a, Math.min(1, dt * 18)); b.prev.copy(b.p); }
    b.spd = b.v.length();
    if (!b.own) { // nobody gave us a rotation: stand up at rest, tumble end over end in flight
      if (b.spd > 3) { _a.crossVectors(UP, b.v); if (_a.lengthSq() < 1e-6) _a.set(1, 0, 0); _a.normalize(); b.spin.lerp(_a.multiplyScalar(Math.min(14, b.spd * 1.1)), Math.min(1, dt * 8)); }
      else b.spin.multiplyScalar(Math.max(0, 1 - dt * 6));
      const sp = b.spin.length(); if (sp > .05) { _q.setFromAxisAngle(_a.copy(b.spin).divideScalar(sp), sp * dt); b.q.premultiply(_q).normalize(); }
      else { b.tq.setFromAxisAngle(UP, b.yaw); b.q.slerp(b.tq, Math.min(1, dt * 5)); }
    }
    const show = b.vis && b.p.y > -1e3;
    mesh.setMatrixAt(b.i, show ? _m.compose(b.p, b.q, _s) : ZM);
    aB.setXYZW(b.i, show ? b.lit : 0, b.phase, 1, 0);
    if (!show) { stopLoop(b); return; }
    // burning point, in the world
    const rem = b.lit > 0 ? 1 - .92 * b.lit : 1, x = rem * 8, j = Math.min(7, Math.floor(x)); _a.copy(FUSE_PTS[j]).lerp(FUSE_PTS[j + 1], x - j).applyQuaternion(b.q).add(b.p); b.burn.copy(_a);
    if (b.lit > 0) {
      b.emit += dt * (32 + 90 * b.lit); while (b.emit >= 1) { b.emit -= 1; _c.set(R(-1, 1), R(-.2, 1.2), R(-1, 1)); const v = R(.8, 2.6) * (1 + b.lit * .6);
        spawn(SPARK, _a.x, _a.y, _a.z, _c.x * v + b.v.x * .15, _c.y * v + b.v.y * .15, _c.z * v + b.v.z * .15, R(.1, .32), R(.012, .02), .008, null, R(.7, 1)); }
      b.smoke += dt * (4 + (b.spd > 4 ? 22 : 0)); while (b.smoke >= 1) { b.smoke -= 1; spawn(SMOKE, _a.x, _a.y + .02, _a.z, R(-.08, .08), R(.2, .45), R(-.08, .08), R(.7, 1.2), .03, R(.1, .18), [.2, .18, .16], R(.3, .45)); }
      if (audio && audio.loop && (!audio.has || audio.has('bomb_fuse'))) {
        if (!b.loop) { b.lp.copy(_a); b.loop = audio.loop('bomb_fuse', { pos: b.lp, gain: .3 }); }
        if (b.loop) { b.loop.setPos(_a); b.loop.setGain(.3 + .4 * b.lit); if (b.loop.setRate) b.loop.setRate(.85 + .65 * b.lit); } // hisses faster and hotter as it burns down
      }
    } else stopLoop(b);
  }
  function drawBomb(b) {
    if (!b.vis || b.p.y < -1e3) return; const a = b.burn;
    if (b.lit > 0) { const f = b.lit, fl = .88 + .08 * Math.sin(time * 11 + b.phase) + .04 * Math.sin(time * 23.7); // a small hot point: fine to flicker
      put(a.x, a.y, a.z, (.04 + .03 * f) * fl, 0, 0, 0, 0, 1.3, 1.05, .6, 0, 1, 0, 9, .85);
      put(a.x, a.y, a.z, (.32 + .28 * f) * fl, 0, 0, 0, 0, (.32 + .3 * f) * fl, (.15 + .12 * f) * fl, .04, 0, 3, 0, .8, .85);
    } else { const br = .8 + .2 * Math.sin(time * 2.4 + b.phase); // at rest: a coal on the fuse and a slow warm halo, so you can spot it in the dark ward
      put(a.x, a.y, a.z, .022, 0, 0, 0, 0, .9 * br, .3 * br, .06, 0, 1, 0, 9, .85);
      put(b.p.x, b.p.y + .06, b.p.z, .62, 0, 0, 0, 0, .16 * br, .07 * br, .02 * br, 0, 3, 0, .8, .85);
    }
  }
  function update(dt) {
    dt = clamp(Number.isFinite(dt) ? dt : .014, 0, .05); if (dt <= 0) return; time += dt; uTime.value = time; uTimeB.value = time;
    let hi = 0; for (const b of slots) if (b.used) { stepBomb(b, dt); hi = b.i + 1; }
    if (hi || mesh.count) { mesh.count = hi; mesh.instanceMatrix.needsUpdate = true; aB.needsUpdate = true; } mesh.visible = hi > 0;
    for (let i = n - 1; i >= 0; i--) {
      AGE[i] += dt; if (AGE[i] >= LIFE[i]) { kill(i); continue; } if (AGE[i] < 0) continue; const k = i * 3, kd = K[i];
      V[k + 1] -= G[i] * dt; const dr = 1 / (1 + DR[i] * dt); V[k] *= dr; V[k + 1] *= dr; V[k + 2] *= dr;
      if (kd === FIRE || kd === SMOKE) { const a = AGE[i] * 5.1 + i * 1.7; V[k] += Math.sin(a) * dt * .7; V[k + 2] += Math.cos(a * 1.3) * dt * .7; } // roll and curl
      P[k] += V[k] * dt; P[k + 1] += V[k + 1] * dt; P[k + 2] += V[k + 2] * dt;
      if (P[k + 1] < FY[i]) { P[k + 1] = FY[i]; V[k + 1] = Math.abs(V[k + 1]) * (kd === DEBRIS ? .35 : .2); V[k] *= .55; V[k + 2] *= .55; SPN[i] *= .5; if (V[k + 1] < .3) { V[k + 1] = 0; G[i] = 0; DR[i] = 7; SPN[i] = 0; } }
    }
    for (let i = 0; i < NDEC; i++) if (dEnd[i] > 0 && dEnd[i] < time) dEnd[i] = 0; while (dHi > 0 && !(dEnd[dHi - 1] > 0)) dHi--; dg.instanceCount = dHi;
    w = 0; for (const b of slots) if (b.used) drawBomb(b); for (let i = 0; i < n; i++) if (AGE[i] >= 0) writeParticle(i);
    pg.instanceCount = w; sprites.visible = w > 0; decals.visible = dHi > 0;
    if (w) for (const a of [atP, atV, atC, atR]) { a.clearUpdateRanges(); a.addUpdateRange(0, w * 4); a.needsUpdate = true; }
  }
  /** wipe every effect and silence every fuse. Bombs and their handles stay; a bomb's lit state goes cold until setLit is called again. */
  function clear() {
    n = 0; w = 0; pg.instanceCount = 0; sprites.visible = false; dEnd.fill(0); dHi = 0; dHead = 0; dg.instanceCount = 0; decals.visible = false; blastHeat = 0;
    for (const b of slots) { stopLoop(b); b.lit = 0; b.emit = b.smoke = 0; b.spin.set(0, 0, 0); }
  }
  return {
    group, add, pickup, blast, dud, update, clear,
    stats: () => ({ bombs: slots.filter((b) => b.used).length, lit: slots.filter((b) => b.used && b.lit > 0).length, loops: slots.filter((b) => b.loop).length, particles: n, drawn: w, decals: dHi, meshCount: mesh.count }),
    dispose() { clear(); for (const b of slots) if (b.used) b.handle.dispose(); group.removeFromParent(); geo.dispose(); pg.dispose(); dg.dispose(); mat.map.dispose(); mat.dispose(); sprites.material.uniforms.uT.value.dispose(); decals.material.uniforms.uT.value.dispose(); sprites.material.dispose(); decals.material.dispose(); }
  };
}
