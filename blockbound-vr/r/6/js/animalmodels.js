// BLOCKBOUND farm animals, the models (update 6, helper B): our own chunky low-poly animals in the same flat-shaded,
// vertex-painted blocky style as the ape body and the night mobs. Six kinds:
//   sheep    a puffy blocky cream fleece (lumps on the back, collar, topknot), charcoal face with pale eyes and sideways
//            ears, dark legs. setSheared(true): the fleece goes, a thin pinkish shorn body shows.
//   cow      caramel with cream patches and a white blaze, pink muzzle with nostrils, little horn nubs, floppy ears, an
//            udder and a swishing tufted tail.
//   pig      round and pink with a big snout, floppy ears over its eyes and a curly tail that wiggles.
//   goat     lean, pale fawn with a dark back stripe and dark socks, curved ridged horns, a beard, amber slot eyes.
//   chicken  a golden-buff hen: red comb and wattle, little beak, russet wings that flap when running or in the air,
//            dark tail fan. Walks with a head bob, pecks the ground when eating. Its babies are pale yellow chicks.
//   rabbit   a brown crouched loaf with long ears (pink inside), a white puff tail and a twitching nose. It hops.
//
//   const animals = createAnimalModels({ scene })
//   const rig = animals.create(kind)   rig.object is added to scene (if given). Put it with its feet at the animal's
//                                      position and rotation.y = yaw; yaw 0 faces +Z. Sizes in metres (blocks are 1 m).
//   rig.setPose(p)    every frame it is drawn. p = { t (s, any running clock), walk (0..1), run (0..1: faster gait, a
//                     trot/bounce; walk + run both fine), eat (0..1: head down grazing + chewing; the chicken pecks),
//                     hurt (0..1 red flash + flinch), dead (0..1: tips over onto its side by 0.5, fades 0.6..1, hidden at
//                     1), headYaw (rad, same sense as rotation.y, clamped +-1), headPitch (rad, + looks up, +-0.7),
//                     optional: phase (metres walked: the feet don't slide), air (0..1 falling/jumping: the chicken
//                     flaps, legs tuck) }. Missing fields count as 0.
//   rig.setTint(r, g, b, amount)  mixes the colour toward (r, g, b) (0..1) by amount (0 = off)
//   rig.setSheared(bool)  sheep only (others ignore it)      rig.setBaby(bool)  smaller, big head, long legs, no horns
//   rig.height, rig.radius, rig.length (change with setBaby / setSheared), rig.kind, rig.baby, rig.sheared, rig.mesh,
//   rig.bones, rig.triangles, rig.mouth(out Vector3) -> world position of its mouth (for eating crumbs / sounds)
//   rig.dispose()     removes it, frees its own material (the shared geometry stays with the models)
//   animals.triangles { sheep, cow, ... }   animals.dispose() frees every rig, shared geometry and material
//
// Each animal is ONE SkinnedMesh (one draw call, casts shadows) with 23 bones; geometry is built once per kind and
// shared. Shearing scales the fleece bones to nothing (no second mesh, shadows follow). Lambert + vertex colours with
// tint / hurt / screen-door fade uniforms and a coat attribute (the chick's yellow down). Pure builders run in node.
import * as THREE from 'three';

const V3 = THREE.Vector3;
export const KINDS = ['sheep', 'cow', 'chicken', 'pig', 'rabbit', 'goat'];
// height (m, to the top of the head/horns), radius (for hits), length (nose to tail), baby scale. Approximate; each rig
// reports its exact height/length (measured from its model, also for babies).
export const ANIMAL_SIZE = {
  cow: { height: 1.5, radius: 0.45, length: 2.05, baby: 0.5 },
  sheep: { height: 1.33, radius: 0.4, length: 1.5, baby: 0.55 },
  pig: { height: 0.88, radius: 0.38, length: 1.46, baby: 0.55 },
  goat: { height: 1.36, radius: 0.34, length: 1.45, baby: 0.55 },
  chicken: { height: 0.75, radius: 0.19, length: 0.6, baby: 0.5 },
  rabbit: { height: 0.53, radius: 0.17, length: 0.57, baby: 0.6 },
};

// ---------------------------------------------------------------- small maths
function ihash(n) { n = (n ^ 61) ^ (n >>> 16); n = Math.imul(n, 9); n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; }
const h3 = (x, y, z, k = 0) => ihash((Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791) ^ Math.imul(k | 0, 2654435761)) >>> 0);
function vnoise(x, y, z, k = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => h3(xi + dx, yi + dy, zi + dz, k);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
const fbm = (p, f, k = 0) => 0.65 * vnoise(p.x * f, p.y * f, p.z * f, k) + 0.35 * vnoise(p.x * f * 2.3, p.y * f * 2.3, p.z * f * 2.3, k + 7);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const num = (x, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }; // sRGB hex -> linear rgb
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- the builder (pure)
// Boxes subdivided into paint cells (a hand-painted pixel look like our block tiles), tapered, slightly jittered, each
// rigid on one bone. Non-indexed, flat normals.
const FACES = [ // name, normal, t1, t2 with t1 x t2 = normal (counter-clockwise from outside)
  ['px', [1, 0, 0], [0, 1, 0], [0, 0, 1]], ['nx', [-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  ['py', [0, 1, 0], [0, 0, 1], [1, 0, 0]], ['ny', [0, -1, 0], [1, 0, 0], [0, 0, 1]],
  ['pz', [0, 0, 1], [1, 0, 0], [0, 1, 0]], ['nz', [0, 0, -1], [0, 1, 0], [1, 0, 0]],
];
class Builder {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.si = []; this.coat = []; this.k = 1; this.shift = null; }
  // o = { b bone, s [w,h,d], at [x,y,z], rot [x,y,z] | q, taper [sx,sz] top, taperB [sx,sz] bottom, c colour |
  //       paint(ctx) -> rgb | null (hole), cell (m), jit (m), vary, coat 0/1, skip ['py', ..] }
  box(o) {
    const [w, h, d] = o.s, size = [w, h, d], k = this.k++;
    const q = o.q ? o.q : new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot || [0, 0, 0])));
    const sh = this.shift && this.shift[o.b], at = sh ? [o.at[0] + sh[0], o.at[1] + sh[1], o.at[2] + sh[2]] : o.at;
    const M = new THREE.Matrix4().compose(new V3(...at), q, new V3(1, 1, 1));
    const NM = new THREE.Matrix3().getNormalMatrix(M);
    const tT = o.taper || [1, 1], tB = o.taperB || [1, 1], jit = o.jit ?? 0.003, cell = o.cell || 0, vary = o.vary ?? 0.06;
    const loc = (x, y, z) => {
      const ty = y + 0.5, sx = tB[0] + (tT[0] - tB[0]) * ty, sz = tB[1] + (tT[1] - tB[1]) * ty;
      const p = new V3(x * w * sx, y * h, z * d * sz);
      if (jit) { const qx = Math.round(x * 64), qy = Math.round(y * 64), qz = Math.round(z * 64); p.x += (h3(qx, qy, qz, k * 3) - 0.5) * 2 * jit; p.y += (h3(qx, qy, qz, k * 3 + 1) - 0.5) * 2 * jit; p.z += (h3(qx, qy, qz, k * 3 + 2) - 0.5) * 2 * jit; }
      return p.applyMatrix4(M);
    };
    const paint = typeof o.paint === 'function' ? o.paint : null, flat = o.c ? (Array.isArray(o.c) ? o.c : lin(o.c)) : [1, 0, 1];
    const coat = o.coat || 0, U = new V3(), cen = new V3(), n = new V3(), t1 = new V3(), t2 = new V3();
    for (const [name, N, T1, T2] of FACES) {
      if (o.skip && o.skip.includes(name)) continue;
      n.fromArray(N); t1.fromArray(T1); t2.fromArray(T2);
      const s1 = Math.abs(size[0] * T1[0] + size[1] * T1[1] + size[2] * T1[2]), s2 = Math.abs(size[0] * T2[0] + size[1] * T2[1] + size[2] * T2[2]);
      const cf = name === 'ny' ? 0 : name === 'py' ? cell * 1.4 : cell;
      const nu = cf ? Math.max(1, Math.round(s1 / cf)) : 1, nv = cf ? Math.max(1, Math.round(s2 / cf)) : 1;
      const wn = n.clone().applyMatrix3(NM).normalize();
      const unit = (u, v) => U.copy(n).multiplyScalar(0.5).addScaledVector(t1, u - 0.5).addScaledVector(t2, v - 0.5);
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const u0 = i / nu, u1 = (i + 1) / nu, v0 = j / nv, v1 = (j + 1) / nv;
        const uc = unit((u0 + u1) / 2, (v0 + v1) / 2).clone();
        cen.copy(loc(uc.x, uc.y, uc.z));
        let c = paint ? paint({ p: cen, n: wn, u: (i + 0.5) / nu, v: (j + 0.5) / nv, lp: uc, face: name, k }) : flat;
        if (c === null) continue;
        if (vary) c = mul(c, 1 + (h3(i, j, k, FACES.length + name.charCodeAt(1)) - 0.5) * 2 * vary);
        const cu = [unit(u0, v0).clone(), unit(u1, v0).clone(), unit(u1, v1).clone(), unit(u0, v1).clone()];
        const P = cu.map((e) => loc(e.x, e.y, e.z));
        for (const [a, b, cc] of [[0, 1, 2], [0, 2, 3]]) for (const v of [a, b, cc]) {
          this.pos.push(P[v].x, P[v].y, P[v].z); this.nrm.push(wn.x, wn.y, wn.z); this.col.push(c[0], c[1], c[2]); this.si.push(o.b); this.coat.push(coat);
        }
      }
    }
  }
  bar(a, b, th, o = {}) { // a box from point a to point b (its local Y), th = [x, z]
    const A = new V3(...a), Bv = new V3(...b), dir = Bv.clone().sub(A), len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), dir.normalize());
    const ext = o.ext ?? Math.max(th[0], th[1]) * 0.3;
    this.box({ ...o, s: [th[0], len + ext * 2, th[1]], at: A.clone().add(Bv).multiplyScalar(0.5).toArray(), q });
  }
  chain(pts, th, o = {}) { for (let i = 0; i + 1 < pts.length; i++) this.bar(pts[i], pts[i + 1], typeof th === 'function' ? th(i) : th, typeof o === 'function' ? o(i) : o); }
  done(bones, spec) {
    const n = this.pos.length / 3, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = this.si[i]; sw[i * 4] = 1; }
    const inverses = bones.map(([, , p]) => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
    return { position: new Float32Array(this.pos), normal: new Float32Array(this.nrm), color: new Float32Array(this.col), coat: new Float32Array(this.coat), skinIndex: si, skinWeight: sw, bones, inverses, spec, triangles: n / 3 };
  }
}

// ---------------------------------------------------------------- the skeleton, the same 23 bones for every kind
const BN = ['root', 'body', 'neck', 'head', 'jaw', 'earL', 'earR', 'eyes', 'horns', 'tail', 'legFL', 'lowFL', 'legFR', 'lowFR',
  'legBL', 'lowBL', 'legBR', 'lowBR', 'wingL', 'wingR', 'woolBody', 'woolNeck', 'woolHead'];
const B = Object.fromEntries(BN.map((n, i) => [n, i]));
// S = { body [y, z], neck [y, z], head [y, z], jaw [y, z], ear [x, y, z], eyes [y, z], horns [y, z], tail [y, z],
//       legF [x, top, z, knee], legB [x, top, z, knee], wing [x, y, z], legParent, mouth [x, y, z], halfW, eatHead }
function bonesOf(S) {
  const lp = S.legParent === 'body' ? B.body : B.root;
  const L = (leg, s) => [s * leg[0], leg[1], leg[2]], K = (leg, s) => [s * leg[0], leg[3], leg[2]];
  return [
    ['root', -1, [0, 0, 0]], ['body', B.root, [0, S.body[0], S.body[1]]], ['neck', B.body, [0, S.neck[0], S.neck[1]]],
    ['head', B.neck, [0, S.head[0], S.head[1]]], ['jaw', B.head, [0, S.jaw[0], S.jaw[1]]],
    ['earL', B.head, [S.ear[0], S.ear[1], S.ear[2]]], ['earR', B.head, [-S.ear[0], S.ear[1], S.ear[2]]],
    ['eyes', B.head, [0, S.eyes[0], S.eyes[1]]], ['horns', B.head, [0, S.horns[0], S.horns[1]]], ['tail', B.body, [0, S.tail[0], S.tail[1]]],
    ['legFL', lp, L(S.legF, 1)], ['lowFL', B.legFL, K(S.legF, 1)], ['legFR', lp, L(S.legF, -1)], ['lowFR', B.legFR, K(S.legF, -1)],
    ['legBL', lp, L(S.legB, 1)], ['lowBL', B.legBL, K(S.legB, 1)], ['legBR', lp, L(S.legB, -1)], ['lowBR', B.legBR, K(S.legB, -1)],
    ['wingL', B.body, [S.wing[0], S.wing[1], S.wing[2]]], ['wingR', B.body, [-S.wing[0], S.wing[1], S.wing[2]]],
    ['woolBody', B.body, [0, S.body[0], S.body[1]]], ['woolNeck', B.neck, [0, S.neck[0], S.neck[1]]], ['woolHead', B.head, [0, S.head[0], S.head[1]]],
  ];
}

// ---------------------------------------------------------------- shared painting helpers
const aoY = (ctx, lo = 0.8) => lo + (1 - lo) * clamp01(ctx.lp.y + 0.5); // parts darker toward their bottom
const furry = (c, ctx, f = 9, amt = 0.14, lo = 0.82, k = 0) => mul(c, (1 + (fbm(ctx.p, f, k) - 0.5) * 2 * amt) * aoY(ctx, lo));
const EYE = { dark: lin('#1d1714'), hi: lin('#fbf6ea'), white: lin('#efe8d8') };
// a cute blocky eye on the front (+Z) face: a dark pupil with a white highlight; side = 1 on the animal's left (+X)
function eyeFront(Bd, x, y, z, s, o = {}) {
  const b = o.b ?? B.eyes;
  if (o.white) Bd.box({ b, s: [s * 1.5, s * 1.15, 0.012], at: [x, y, z + 0.004], c: o.white, vary: 0, jit: 0 });
  Bd.box({ b, s: [s, s * (o.tall ?? 1.1), 0.014], at: [x + (o.dx || 0), y, z + 0.009], c: o.pupil || EYE.dark, vary: 0, jit: 0 });
  if (o.slot) Bd.box({ b, s: [s * 0.85, s * 0.3, 0.016], at: [x + (o.dx || 0), y, z + 0.011], c: o.slot, vary: 0, jit: 0 });
  Bd.box({ b, s: [s * 0.36, s * 0.36, 0.018], at: [x + (o.dx || 0) + s * 0.2 * Math.sign(x || 1), y + s * 0.26, z + 0.013], c: EYE.hi, vary: 0, jit: 0 });
}
// the same on a side face (px for side = 1, nx for side = -1), the eye facing sideways a little forward
function eyeSide(Bd, side, x, y, z, s, o = {}) {
  const b = o.b ?? B.eyes, X = side * x;
  if (o.white) Bd.box({ b, s: [0.012, s * 1.15, s * 1.5], at: [X + side * 0.004, y, z], c: o.white, vary: 0, jit: 0 });
  Bd.box({ b, s: [0.014, s * (o.tall ?? 1.1), s], at: [X + side * 0.009, y, z + (o.dz || 0)], c: o.pupil || EYE.dark, vary: 0, jit: 0 });
  if (o.slot) Bd.box({ b, s: [0.016, s * 0.3, s * 0.85], at: [X + side * 0.011, y, z + (o.dz || 0)], c: o.slot, vary: 0, jit: 0 });
  Bd.box({ b, s: [0.018, s * 0.36, s * 0.36], at: [X + side * 0.013, y + s * 0.26, z + (o.dz || 0) + s * 0.2], c: EYE.hi, vary: 0, jit: 0 });
}
// a straight leg on two bones: upper from the top (inside the body) to the knee, lower to the ground with a hoof
function quadLeg(Bd, up, low, x, top, knee, z, w, d, o) {
  const cell = o.cell ?? 0.09;
  Bd.box({ b: up, s: [w, top - knee + 0.03, d], at: [x, (top + knee) / 2, z], taperB: [0.92, 0.92], cell, paint: o.upper, skip: ['py'] });
  const hoof = o.hoof ?? 0.07;
  Bd.box({ b: low, s: [w * 0.9, knee - hoof + 0.02, d * 0.9], at: [x, (knee + hoof) / 2, z], taperB: [0.92, 0.92], cell, paint: o.lower, skip: ['py'] });
  Bd.box({ b: low, s: [w * 0.96, hoof, d * 0.98], at: [x, hoof / 2, z + 0.006], c: o.hoofC, skip: ['py'], vary: 0.04 });
  if (o.split) Bd.box({ b: low, s: [0.012, hoof * 0.7, 0.01], at: [x, hoof * 0.4, z + d * 0.49 + 0.006], c: mul(o.hoofC, 0.55), vary: 0 }); // cloven hoof line
}

// move the head (and everything on it) forward by dz: a longer neck
const HEAD_BONES = [B.head, B.jaw, B.earL, B.earR, B.eyes, B.horns, B.woolHead];
const headShiftMap = (dz) => Object.fromEntries(HEAD_BONES.map((b) => [b, [0, 0, dz]]));
function headShift(S, dz) {
  for (const k of ['head', 'jaw', 'eyes', 'horns']) S[k] = [S[k][0], S[k][1] + dz];
  S.ear = [S.ear[0], S.ear[1], S.ear[2] + dz]; S.mouth = [S.mouth[0], S.mouth[1], S.mouth[2] + dz];
  return S;
}

// ---------------------------------------------------------------- cow (pure)
const CC = {
  hide: lin('#b06a35'), hideDark: lin('#8a4f27'), patch: lin('#efe3cc'), muzzle: lin('#e6a39a'), muzzleDark: lin('#b8706a'), nostril: lin('#5c2f2e'),
  hoof: lin('#3b2c24'), horn: lin('#eadfc4'), hornTip: lin('#9c8a6e'), earIn: lin('#d98f86'), udder: lin('#eaa69f'), tuft: lin('#4a3021'),
};
const COW = headShift({ body: [0.93, 0], neck: [1.04, 0.5], head: [1.17, 0.78], jaw: [1.02, 0.98], ear: [0.19, 1.3, 0.86], eyes: [1.27, 1.08], horns: [1.4, 0.9],
  tail: [1.16, -0.65], legF: [0.19, 0.8, 0.44, 0.38], legB: [0.19, 0.8, -0.45, 0.38], wing: [0, 1, 0], legParent: 'root', mouth: [0, 1.02, 1.17], halfW: 0.31, eatHead: 0.6 }, 0.1);
function cowHide(ctx, k = 0) {
  const p = ctx.p, n = fbm({ x: p.x * 0.8 + 3, y: p.y, z: p.z }, 2.6, 101 + k);
  const c = n > 0.6 ? mix(CC.patch, mul(CC.patch, 0.93), fbm(p, 11, 5)) : n > 0.575 ? mix(CC.hide, CC.patch, 0.55) : furry(CC.hide, ctx, 7, 0.1, 1, 3);
  return mul(c, aoY(ctx, 0.8));
}
export function buildCow() {
  const Bd = new Builder(), S = COW; Bd.shift = headShiftMap(0.1);
  Bd.box({ b: B.body, s: [0.62, 0.56, 1.3], at: [0, 0.93, -0.01], taperB: [0.9, 0.96], cell: 0.085, paint: (c) => cowHide(c) });
  Bd.box({ b: B.body, s: [0.56, 0.1, 0.5], at: [0, 1.23, -0.36], cell: 0.09, paint: (c) => cowHide(c), skip: ['ny'] }); // hip bump
  Bd.box({ b: B.body, s: [0.22, 0.1, 0.22], at: [0, 0.61, -0.3], taperB: [0.75, 0.75], c: CC.udder, skip: ['py'] });
  for (const [x, z] of [[-0.05, -0.35], [0.05, -0.35], [-0.05, -0.25], [0.05, -0.25]]) Bd.box({ b: B.body, s: [0.03, 0.05, 0.03], at: [x, 0.545, z], c: CC.muzzleDark, skip: ['py'] });
  // neck + head
  Bd.box({ b: B.neck, s: [0.36, 0.4, 0.44], at: [0, 1.07, 0.72], cell: 0.09, paint: (c) => cowHide(c, 1), skip: ['nz'] });
  Bd.box({ b: B.neck, s: [0.2, 0.16, 0.24], at: [0, 0.86, 0.74], cell: 0.09, paint: (c) => cowHide(c, 1), skip: ['py'] }); // dewlap
  Bd.box({ b: B.head, s: [0.4, 0.36, 0.36], at: [0, 1.22, 0.9], cell: 0.07, paint: (c) => {
    if (c.face === 'pz' && Math.abs(c.p.x) < 0.06 + (c.p.y - 1.08) * 0.25 && c.p.y > 1.16) return mul(CC.patch, aoY(c, 0.9)); // white blaze
    if (c.face === 'py' && Math.abs(c.p.x) < 0.07) return CC.hideDark; // a little fringe
    return mul(furry(CC.hide, c, 8, 0.1, 1, 9), aoY(c, 0.85));
  } });
  Bd.box({ b: B.head, s: [0.36, 0.2, 0.15], at: [0, 1.11, 1.13], cell: 0.06, paint: (c) => (c.face === 'pz' && c.p.y > 1.1 && c.p.y < 1.17 && Math.abs(Math.abs(c.p.x) - 0.08) < 0.035 ? CC.nostril : mul(CC.muzzle, aoY(c, 0.85))) });
  Bd.box({ b: B.jaw, s: [0.3, 0.07, 0.19], at: [0, 0.99, 1.07], c: CC.muzzleDark, skip: ['py'] });
  eyeFront(Bd, 0.125, 1.27, 1.08, 0.06);
  eyeFront(Bd, -0.125, 1.27, 1.08, 0.06);
  for (const s of [1, -1]) {
    Bd.box({ b: s > 0 ? B.earL : B.earR, s: [0.15, 0.05, 0.1], at: [s * 0.27, 1.3, 0.86], rot: [0, 0, s * -0.25], cell: 0.05, paint: (c) => (c.face === 'pz' || c.face === 'py' ? (c.u > 0.3 && c.u < 0.7 ? CC.earIn : CC.hide) : CC.hideDark) });
    Bd.box({ b: B.horns, s: [0.065, 0.09, 0.065], at: [s * 0.13, 1.43, 0.9], rot: [0, 0, s * -0.3], taper: [0.75, 0.75], c: CC.horn });
    Bd.box({ b: B.horns, s: [0.045, 0.03, 0.045], at: [s * 0.146, 1.488, 0.9], rot: [0, 0, s * -0.3], c: CC.hornTip });
  }
  // tail with a tuft
  Bd.bar([0, 1.18, -0.66], [0, 0.72, -0.71], [0.05, 0.05], { b: B.tail, cell: 0.1, paint: (c) => cowHide(c, 2) });
  Bd.box({ b: B.tail, s: [0.085, 0.15, 0.085], at: [0, 0.64, -0.715], taperB: [0.7, 0.7], c: CC.tuft });
  // legs
  const legP = (c) => cowHide(c, 4), lowP = (c) => (c.lp.y < -0.2 ? mul(CC.patch, 0.95) : cowHide(c, 5));
  for (const [sx, f] of [[1, 1], [-1, 1], [1, 0], [-1, 0]]) {
    const L = f ? S.legF : S.legB, up = f ? (sx > 0 ? B.legFL : B.legFR) : (sx > 0 ? B.legBL : B.legBR);
    quadLeg(Bd, up, up + 1, sx * L[0], L[1], L[3], L[2], 0.17, 0.18, { upper: legP, lower: lowP, hoofC: CC.hoof, split: true });
  }
  return Bd.done(bonesOf(S), S);
}

// ---------------------------------------------------------------- sheep (pure)
const SC = {
  wool: lin('#efe8d6'), woolShade: lin('#cfc4aa'), woolDeep: lin('#b3a78c'), face: lin('#433a37'), faceLight: lin('#5a504c'), nose: lin('#221c1b'),
  leg: lin('#3a3331'), hoof: lin('#1f1a19'), skin: lin('#dcc6b0'), skinDark: lin('#bfa48c'), earIn: lin('#a9746c'), eye: lin('#e9cf8a'), pupil: lin('#201814'),
};
const SHEEP = headShift({ body: [0.78, 0], neck: [0.9, 0.3], head: [1.0, 0.55], jaw: [0.96, 0.8], ear: [0.12, 1.14, 0.64], eyes: [1.15, 0.82], horns: [1.2, 0.6],
  tail: [0.95, -0.49], legF: [0.16, 0.62, 0.3, 0.28], legB: [0.16, 0.62, -0.31, 0.28], wing: [0, 1, 0], legParent: 'root', mouth: [0, 0.97, 0.9], halfW: 0.35, halfWShorn: 0.24, eatHead: 0.6 }, 0.07);
function woolAt(ctx, k = 0) {
  const p = ctx.p, n = fbm(p, 13, 201 + k), m = vnoise(p.x * 30, p.y * 30, p.z * 30, 207 + k);
  let c = mix(SC.woolShade, SC.wool, smooth(0.28, 0.62, n));
  if (m > 0.78) c = mul(c, 1.05); else if (m < 0.18) c = mix(c, SC.woolDeep, 0.45);
  return mul(c, aoY(ctx, 0.78));
}
export function buildSheep() {
  const Bd = new Builder(), S = SHEEP, W = B.woolBody; Bd.shift = headShiftMap(0.07);
  // shorn body (hidden inside the fleece until sheared): thin, stubbly, pinkish cream
  const skinP = (c) => mul(mix(SC.skinDark, SC.skin, smooth(0.2, 0.7, fbm(c.p, 18, 211))), aoY(c, 0.82));
  Bd.box({ b: B.body, s: [0.46, 0.44, 0.86], at: [0, 0.78, -0.01], taperB: [0.9, 0.92], cell: 0.1, paint: skinP });
  Bd.box({ b: B.neck, s: [0.22, 0.26, 0.36], at: [0, 0.97, 0.5], cell: 0.1, paint: skinP, skip: ['nz'] });
  // fleece: a big puffy block with lumps on the back, sides, rump and chest
  Bd.box({ b: W, s: [0.7, 0.56, 0.98], at: [0, 0.8, -0.02], taperB: [0.92, 0.94], cell: 0.085, jit: 0.012, paint: (c) => woolAt(c) });
  const lumps = [[0, 1.08, 0.12, 0.34, 0.1, 0.3], [0, 1.09, -0.22, 0.4, 0.1, 0.3], [0.2, 1.05, -0.02, 0.2, 0.08, 0.3], [-0.2, 1.05, -0.05, 0.2, 0.08, 0.32],
    [0.34, 0.86, 0.12, 0.08, 0.26, 0.26], [-0.34, 0.86, -0.12, 0.08, 0.26, 0.3], [0.34, 0.8, -0.26, 0.07, 0.2, 0.2], [-0.34, 0.8, 0.18, 0.07, 0.2, 0.2],
    [0, 0.88, -0.52, 0.5, 0.34, 0.1], [0, 0.78, 0.47, 0.5, 0.36, 0.08]];
  lumps.forEach(([x, y, z, w, h, d], i) => Bd.box({ b: W, s: [w, h, d], at: [x, y, z], cell: 0.08, jit: 0.01, paint: (c) => woolAt(c, i + 1) }));
  // a collar of fleece on the neck, the topknot on the head
  Bd.box({ b: B.woolNeck, s: [0.42, 0.36, 0.34], at: [0, 0.98, 0.5], cell: 0.08, jit: 0.01, paint: (c) => woolAt(c, 20), skip: ['nz'] });
  Bd.box({ b: B.woolHead, s: [0.29, 0.11, 0.27], at: [0, 1.265, 0.64], cell: 0.07, jit: 0.008, paint: (c) => woolAt(c, 21), skip: ['ny'] });
  Bd.box({ b: B.woolHead, s: [0.2, 0.06, 0.07], at: [0, 1.225, 0.79], cell: 0.07, paint: (c) => woolAt(c, 22) });
  // head: charcoal, a slightly lighter muzzle, pale eyes with dark slot pupils, sideways ears
  Bd.box({ b: B.head, s: [0.26, 0.28, 0.3], at: [0, 1.1, 0.66], cell: 0.07, paint: (c) => furry(SC.face, c, 10, 0.1, 0.85, 31) });
  Bd.box({ b: B.head, s: [0.2, 0.16, 0.11], at: [0, 1.03, 0.85], cell: 0.05, paint: (c) => furry(SC.faceLight, c, 10, 0.08, 0.85, 33) });
  for (const s of [1, -1]) Bd.box({ b: B.head, s: [0.03, 0.022, 0.012], at: [s * 0.04, 1.075, 0.907], c: SC.nose, vary: 0 });
  Bd.box({ b: B.head, s: [0.05, 0.01, 0.012], at: [0, 1.0, 0.907], c: SC.nose, vary: 0 });
  Bd.box({ b: B.jaw, s: [0.16, 0.05, 0.12], at: [0, 0.94, 0.83], c: SC.face, skip: ['py'] });
  for (const s of [1, -1]) eyeFront(Bd, s * 0.078, 1.16, 0.81, 0.05, { white: EYE.white, tall: 1.15, dx: -s * 0.006 });
  for (const s of [1, -1]) Bd.box({ b: s > 0 ? B.earL : B.earR, s: [0.15, 0.045, 0.085], at: [s * 0.19, 1.13, 0.64], rot: [0, 0, s * -0.3], cell: 0.05, paint: (c) => (c.face === 'pz' || c.face === 'py' ? (c.u > 0.25 && c.u < 0.75 ? SC.earIn : SC.face) : SC.face) });
  // tail: a little fleece stub
  Bd.box({ b: B.tail, s: [0.12, 0.16, 0.08], at: [0, 0.89, -0.56], cell: 0.08, paint: (c) => woolAt(c, 30) });
  // legs: dark, thin, a tuft of fleece at the top of each (on the body's fleece bone so it shears too)
  const legP = (c) => furry(SC.leg, c, 12, 0.1, 0.85, 41);
  for (const [sx, f] of [[1, 1], [-1, 1], [1, 0], [-1, 0]]) {
    const L = f ? S.legF : S.legB, up = f ? (sx > 0 ? B.legFL : B.legFR) : (sx > 0 ? B.legBL : B.legBR);
    quadLeg(Bd, up, up + 1, sx * L[0], L[1], L[3], L[2], 0.11, 0.12, { upper: legP, lower: legP, hoofC: SC.hoof, hoof: 0.05, cell: 0.1 });
  }
  return Bd.done(bonesOf(S), S);
}

// ---------------------------------------------------------------- pig (pure)
const PC = { skin: lin('#eda59b'), skinLight: lin('#f6c2b8'), skinDark: lin('#cf8579'), snout: lin('#f3b0a7'), nostril: lin('#8a3e3c'), hoof: lin('#7a4d45'), ear: lin('#dd8e83'), spot: lin('#c98476') };
const PIG = { body: [0.55, 0], neck: [0.6, 0.42], head: [0.6, 0.46], jaw: [0.47, 0.72], ear: [0.14, 0.82, 0.6], eyes: [0.68, 0.765], horns: [0.8, 0.6],
  tail: [0.7, -0.48], legF: [0.17, 0.4, 0.3, 0.19], legB: [0.17, 0.4, -0.33, 0.19], wing: [0, 1, 0], legParent: 'root', mouth: [0, 0.5, 0.86], halfW: 0.28, eatHead: 0.45 };
const pigSkin = (c, k = 0) => {
  const p = c.p; let col = mix(PC.skinDark, PC.skinLight, smooth(0.25, 0.75, fbm(p, 6, 301 + k)));
  if (vnoise(p.x * 9 + 4, p.y * 9, p.z * 9, 311) > 0.8) col = mix(col, PC.spot, 0.6); // a few freckles
  if (c.face === 'ny' || c.lp.y < -0.42) col = mix(col, PC.skinLight, 0.4);
  return mul(col, aoY(c, 0.82));
};
export function buildPig() {
  const Bd = new Builder(), S = PIG;
  Bd.box({ b: B.body, s: [0.56, 0.5, 0.92], at: [0, 0.55, -0.02], taperB: [0.92, 0.95], taper: [0.96, 0.98], cell: 0.08, paint: (c) => pigSkin(c) });
  Bd.box({ b: B.body, s: [0.5, 0.06, 0.6], at: [0, 0.81, -0.05], cell: 0.09, paint: (c) => pigSkin(c, 1), skip: ['ny'] }); // a rounder back
  Bd.box({ b: B.head, s: [0.44, 0.4, 0.32], at: [0, 0.62, 0.6], cell: 0.07, paint: (c) => pigSkin(c, 2) });
  Bd.box({ b: B.head, s: [0.24, 0.17, 0.1], at: [0, 0.56, 0.81], cell: 0.04, vary: 0.03, paint: (c) => {
    if (c.face === 'pz') { const dx = Math.abs(c.p.x) - 0.055, dy = c.p.y - 0.56; if (Math.abs(dx) < 0.025 && Math.abs(dy) < 0.035) return PC.nostril; }
    return mul(PC.snout, c.face === 'pz' ? 1.05 : aoY(c, 0.85));
  } });
  Bd.box({ b: B.jaw, s: [0.2, 0.05, 0.12], at: [0, 0.455, 0.72], c: PC.skinDark, skip: ['py'] });
  for (const s of [1, -1]) eyeFront(Bd, s * 0.12, 0.68, 0.76, 0.055);
  for (const s of [1, -1]) Bd.box({ b: s > 0 ? B.earL : B.earR, s: [0.14, 0.035, 0.15], at: [s * 0.15, 0.84, 0.68], rot: [0.75, 0, s * -0.3], cell: 0.05, paint: (c) => (c.face === 'ny' ? mul(PC.ear, 0.75) : PC.ear) });
  // the curly tail: a little spiral of bars
  const tp = []; for (let i = 0; i <= 7; i++) { const a = i / 7 * TAU * 1.1; tp.push([0.045 * Math.sin(a), 0.7 + 0.05 * (1 - Math.cos(a)) + 0.012 * i, -0.475 - 0.02 - 0.012 * i + 0.02 * Math.sin(a * 0.5)]); }
  Bd.chain(tp, [0.03, 0.03], { b: B.tail, c: PC.skinDark, ext: 0.008 });
  for (const [sx, f] of [[1, 1], [-1, 1], [1, 0], [-1, 0]]) {
    const L = f ? S.legF : S.legB, up = f ? (sx > 0 ? B.legFL : B.legFR) : (sx > 0 ? B.legBL : B.legBR);
    quadLeg(Bd, up, up + 1, sx * L[0], L[1], L[3], L[2], 0.14, 0.14, { upper: (c) => pigSkin(c, 3), lower: (c) => pigSkin(c, 4), hoofC: PC.hoof, hoof: 0.05, cell: 0.08, split: true });
  }
  return Bd.done(bonesOf(S), S);
}

// ---------------------------------------------------------------- goat (pure)
const GC = { coat: lin('#ddd2bf'), coatShade: lin('#c3b59d'), stripe: lin('#7d6b57'), sock: lin('#6e5f50'), hoof: lin('#2e2723'), horn: lin('#a69679'), hornDark: lin('#7b6c55'),
  muzzle: lin('#eee6d6'), nose: lin('#6b5750'), beard: lin('#b5a68d'), eye: lin('#e0a33a'), earIn: lin('#d8a79a') };
const GOAT = headShift({ body: [0.8, 0], neck: [0.9, 0.3], head: [1.1, 0.5], jaw: [1.0, 0.72], ear: [0.11, 1.18, 0.55], eyes: [1.17, 0.66], horns: [1.24, 0.56],
  tail: [0.98, -0.42], legF: [0.14, 0.68, 0.3, 0.33], legB: [0.14, 0.68, -0.31, 0.33], wing: [0, 1, 0], legParent: 'root', mouth: [0, 1.0, 0.84], halfW: 0.22, eatHead: 0.6 }, 0.07);
const goatCoat = (c, k = 0) => {
  let col = mix(GC.coatShade, GC.coat, smooth(0.25, 0.7, fbm(c.p, 9, 401 + k)));
  if (c.face === 'py' && Math.abs(c.p.x) < 0.05) col = GC.stripe; // the dark stripe along the back
  return mul(col, aoY(c, 0.82));
};
export function buildGoat() {
  const Bd = new Builder(), S = GOAT; Bd.shift = headShiftMap(0.07);
  Bd.box({ b: B.body, s: [0.42, 0.42, 0.84], at: [0, 0.8, 0], taperB: [0.88, 0.95], cell: 0.08, paint: (c) => goatCoat(c) });
  Bd.box({ b: B.body, s: [0.36, 0.08, 0.3], at: [0, 1.03, 0.22], cell: 0.08, paint: (c) => goatCoat(c, 1), skip: ['ny'] }); // withers
  Bd.bar([0, 0.86, 0.28], [0, 1.09, 0.56], [0.18, 0.2], { b: B.neck, cell: 0.08, paint: (c) => goatCoat(c, 2) });
  const hq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0, 0));
  // head with darker face stripes from the eyes down to the muzzle
  Bd.box({ b: B.head, s: [0.22, 0.22, 0.32], at: [0, 1.14, 0.62], q: hq, cell: 0.045, paint: (c) => ((c.face === 'pz' && Math.abs(Math.abs(c.p.x) - 0.065) < 0.03) || ((c.face === 'px' || c.face === 'nx') && c.lp.z > 0.1 && c.lp.y > -0.25 && c.lp.y < 0.15) ? mul(GC.stripe, 1.15) : goatCoat(c, 3)) });
  Bd.box({ b: B.head, s: [0.17, 0.14, 0.13], at: [0, 1.06, 0.79], q: hq, cell: 0.042, paint: (c) => {
    if (c.face === 'pz' && c.lp.y > -0.05 && Math.abs(c.p.x) < 0.06) return GC.nose;
    if (c.face === 'pz' && c.lp.y < -0.3 && Math.abs(c.p.x) < 0.03) return GC.nose;
    if ((c.face === 'px' || c.face === 'nx') && c.lp.y > 0) return mul(GC.stripe, 1.15);
    return mul(mix(GC.muzzle, GC.coat, 0.4), aoY(c, 0.88));
  } });
  Bd.bar([0, 0.99, 0.75], [0, 0.86, 0.73], [0.06, 0.05], { b: B.jaw, c: GC.beard, ext: 0.01 });
  Bd.box({ b: B.jaw, s: [0.14, 0.04, 0.1], at: [0, 0.99, 0.78], c: GC.coatShade, skip: ['py'] });
  for (const s of [1, -1]) {
    eyeSide(Bd, s, 0.112, 1.18, 0.68, 0.062, { pupil: GC.eye, slot: EYE.dark, tall: 0.8, dz: 0.006 });
    Bd.box({ b: s > 0 ? B.earL : B.earR, s: [0.15, 0.04, 0.07], at: [s * 0.18, 1.16, 0.55], rot: [0, 0.15 * s, s * -0.45], cell: 0.05, paint: (c) => (c.face === 'pz' || c.face === 'py' ? (c.u > 0.25 && c.u < 0.75 ? GC.earIn : GC.coat) : GC.coatShade) });
    // curved, ridged horns sweeping back
    const hp = [[s * 0.05, 1.2, 0.6], [s * 0.065, 1.31, 0.53], [s * 0.09, 1.345, 0.42], [s * 0.12, 1.3, 0.32], [s * 0.135, 1.2, 0.28]];
    Bd.chain(hp, (i) => [0.056 - 0.007 * i, 0.06 - 0.008 * i], (i) => ({ b: B.horns, c: i & 1 ? GC.hornDark : GC.horn, ext: 0.012, cell: 0.03, paint: (c) => (Math.floor(c.lp.y * 4 + 2) & 1 ? GC.horn : GC.hornDark) }));
  }
  Bd.box({ b: B.tail, s: [0.07, 0.13, 0.05], at: [0, 1.02, -0.45], rot: [-0.6, 0, 0], c: GC.stripe });
  for (const [sx, f] of [[1, 1], [-1, 1], [1, 0], [-1, 0]]) {
    const L = f ? S.legF : S.legB, up = f ? (sx > 0 ? B.legFL : B.legFR) : (sx > 0 ? B.legBL : B.legBR);
    quadLeg(Bd, up, up + 1, sx * L[0], L[1], L[3], L[2], 0.1, 0.11, { upper: (c) => goatCoat(c, 5), lower: (c) => (c.lp.y < 0.1 ? mul(GC.sock, aoY(c, 0.85)) : goatCoat(c, 6)), hoofC: GC.hoof, hoof: 0.05, cell: 0.09, split: true });
  }
  return Bd.done(bonesOf(S), S);
}

// ---------------------------------------------------------------- chicken (pure)
const HC = { plume: lin('#dba65b'), plumeDark: lin('#b77c3c'), breast: lin('#e9c68a'), wing: lin('#a9642f'), wingTip: lin('#5e3a22'), tail: lin('#2f2a28'), tailB: lin('#6d3b20'),
  comb: lin('#d8322a'), combDark: lin('#a9221c'), beak: lin('#e8b23a'), beakDark: lin('#b8842a'), leg: lin('#e0a53a'), legDark: lin('#b7812a') };
const CHICKEN = { body: [0.38, 0], neck: [0.46, 0.12], head: [0.56, 0.16], jaw: [0.6, 0.26], ear: [0, 0.615, 0.265], eyes: [0.645, 0.2], horns: [0.62, 0.2],
  tail: [0.46, -0.18], legF: [0.07, 0.28, 0, 0.17], legB: [0.07, 0.28, 0, 0.17], wing: [0.145, 0.47, 0.06], legParent: 'root', mouth: [0, 0.6, 0.32], halfW: 0.15, eatHead: 0.5 };
const plume = (c, k = 0, base = HC.plume) => mul(mix(mul(base, 0.86), base, smooth(0.25, 0.7, fbm(c.p, 22, 501 + k))), aoY(c, 0.8));
export function buildChicken() {
  const Bd = new Builder(), S = CHICKEN;
  Bd.box({ b: B.body, s: [0.28, 0.27, 0.36], at: [0, 0.38, -0.02], taperB: [0.8, 0.85], cell: 0.045, coat: 1, paint: (c) => (c.lp.y < -0.2 || c.face === 'ny' ? plume(c, 1, HC.breast) : plume(c)) });
  Bd.box({ b: B.body, s: [0.22, 0.2, 0.1], at: [0, 0.37, 0.19], taperB: [0.8, 0.9], cell: 0.045, coat: 1, paint: (c) => plume(c, 2, HC.breast) });
  // tail fan: three feathers fanned up and back
  [[-0.05, -0.18, 0.13], [0, 0, 0.16], [0.05, 0.18, 0.13]].forEach(([x, rz, h], i) =>
    Bd.box({ b: B.tail, s: [0.07, h, 0.04], at: [x, 0.52 + h * 0.3, -0.225], rot: [-0.45, 0, rz], coat: 1, cell: 0.05, paint: (c) => (c.lp.y > 0.2 ? HC.tail : HC.tailB) }));
  Bd.box({ b: B.neck, s: [0.14, 0.16, 0.13], at: [0, 0.52, 0.14], cell: 0.045, coat: 1, paint: (c) => plume(c, 3, mix(HC.plume, HC.breast, 0.4)) });
  Bd.box({ b: B.head, s: [0.15, 0.15, 0.16], at: [0, 0.625, 0.19], cell: 0.045, coat: 1, paint: (c) => plume(c, 4, mix(HC.plume, HC.breast, 0.5)) });
  Bd.box({ b: B.earL, s: [0.065, 0.04, 0.07], at: [0, 0.618, 0.295], taper: [0.8, 0.9], c: HC.beak }); // the upper beak (earL bone: small on chicks)
  Bd.box({ b: B.jaw, s: [0.05, 0.022, 0.05], at: [0, 0.593, 0.285], c: HC.beakDark });
  // comb and wattle (on the horns bone: small on chicks)
  [[0.15, 0.06, 0.05], [0.2, 0.08, 0.05], [0.25, 0.065, 0.045]].forEach(([z, h, w], i) => Bd.box({ b: B.horns, s: [0.035, h, w], at: [0, 0.7 + h / 2 - 0.005, z], c: i & 1 ? HC.comb : HC.combDark }));
  Bd.box({ b: B.horns, s: [0.035, 0.055, 0.03], at: [0, 0.57, 0.275], c: HC.comb });
  for (const s of [1, -1]) eyeSide(Bd, s, 0.075, 0.645, 0.215, 0.034);
  // wings, hinged at the shoulder (flap outward)
  for (const s of [1, -1]) {
    const b = s > 0 ? B.wingL : B.wingR;
    Bd.box({ b, s: [0.045, 0.19, 0.28], at: [s * 0.155, 0.385, -0.03], rot: [0.2, 0, 0], cell: 0.045, coat: 1, paint: (c) => (c.lp.z < -0.15 || c.lp.y < -0.3 ? HC.wingTip : plume(c, 6, HC.wing)) });
    Bd.box({ b, s: [0.05, 0.06, 0.14], at: [s * 0.15, 0.46, 0.05], coat: 1, cell: 0.045, paint: (c) => plume(c, 7, HC.plumeDark) });
  }
  // legs: feathered thigh, yellow shank, three toes forward and one back
  for (const s of [1, -1]) {
    const up = s > 0 ? B.legBL : B.legBR, low = up + 1, x = s * 0.07;
    Bd.box({ b: up, s: [0.08, 0.1, 0.1], at: [x, 0.25, 0], coat: 1, c: HC.plumeDark, skip: ['py'] });
    Bd.bar([x, 0.19, 0], [x, 0.02, 0.01], [0.03, 0.03], { b: low, c: HC.leg, ext: 0.01 });
    for (const a of [-0.45, 0, 0.45]) Bd.bar([x, 0.012, 0.01], [x + Math.sin(a) * 0.065, 0.01, 0.01 + Math.cos(a) * 0.065], [0.022, 0.015], { b: low, c: HC.legDark, ext: 0.005 });
    Bd.bar([x, 0.012, 0.0], [x, 0.012, -0.045], [0.02, 0.015], { b: low, c: HC.legDark, ext: 0.004 });
  }
  return Bd.done(bonesOf(S), S);
}

// ---------------------------------------------------------------- rabbit (pure)
const RC = { fur: lin('#9d7c5c'), furDark: lin('#7a5e44'), furLight: lin('#b8977a'), belly: lin('#eadcc5'), tail: lin('#f7f2e8'), earIn: lin('#e6aaa2'), nose: lin('#d98a8a'), paw: lin('#e3d3bb') };
const RABBIT = { body: [0.17, -0.02], neck: [0.22, 0.12], head: [0.25, 0.15], jaw: [0.275, 0.3], ear: [0.04, 0.35, 0.19], eyes: [0.31, 0.29], horns: [0.3, 0.2],
  tail: [0.2, -0.23], legF: [0.065, 0.13, 0.13, 0.045], legB: [0.1, 0.15, -0.1, 0.06], wing: [0, 1, 0], legParent: 'body', mouth: [0, 0.245, 0.31], halfW: 0.13, eatHead: 0.25 };
const rabFur = (c, k = 0) => {
  const n = fbm(c.p, 20, 601 + k); let col = mix(mix(RC.furDark, RC.fur, 0.5), mix(RC.furLight, RC.fur, 0.3), smooth(0.2, 0.8, n));
  if (c.face === 'ny' || (c.lp.y < -0.3 && c.face !== 'nz')) col = RC.belly;
  return mul(col, aoY(c, 0.84));
};
export function buildRabbit() {
  const Bd = new Builder(), S = RABBIT;
  Bd.box({ b: B.body, s: [0.24, 0.21, 0.3], at: [0, 0.17, -0.02], taper: [0.86, 0.9], cell: 0.04, paint: (c) => rabFur(c) });
  Bd.box({ b: B.body, s: [0.26, 0.21, 0.14], at: [0, 0.165, -0.15], taper: [0.82, 0.8], cell: 0.04, paint: (c) => rabFur(c, 1) });
  Bd.box({ b: B.body, s: [0.18, 0.16, 0.08], at: [0, 0.16, 0.14], cell: 0.04, paint: (c) => (c.face === 'pz' ? mul(RC.belly, aoY(c, 0.85)) : rabFur(c, 2)) });
  Bd.box({ b: B.tail, s: [0.085, 0.085, 0.07], at: [0, 0.21, -0.25], c: RC.tail, vary: 0.05 });
  // head: round cheeks, a cream muzzle, pink twitching nose
  Bd.box({ b: B.head, s: [0.17, 0.16, 0.17], at: [0, 0.29, 0.215], cell: 0.04, paint: (c) => rabFur(c, 3) });
  Bd.box({ b: B.head, s: [0.19, 0.08, 0.1], at: [0, 0.24, 0.245], cell: 0.04, paint: (c) => (c.lp.z > 0.3 && Math.abs(c.p.x) < 0.05 ? RC.belly : rabFur(c, 4)) });
  Bd.box({ b: B.jaw, s: [0.04, 0.028, 0.02], at: [0, 0.278, 0.307], c: RC.nose, vary: 0 });
  Bd.box({ b: B.jaw, s: [0.07, 0.03, 0.02], at: [0, 0.24, 0.302], c: RC.belly, vary: 0 });
  for (const s of [1, -1]) eyeFront(Bd, s * 0.055, 0.315, 0.3, 0.036);
  // long ears, pink inside, dark tips
  for (const s of [1, -1]) Bd.box({ b: s > 0 ? B.earL : B.earR, s: [0.055, 0.18, 0.045], at: [s * 0.045, 0.435, 0.19], rot: [-0.12, 0, s * -0.12], taper: [0.8, 1], taperB: [0.8, 1], cell: 0.03,
    paint: (c) => (c.lp.y > 0.38 ? RC.furDark : c.face === 'pz' && c.u > 0.25 && c.u < 0.75 && c.lp.y > -0.4 ? RC.earIn : rabFur(c, 5)) });
  // haunches and big hind feet; slim front legs
  for (const s of [1, -1]) {
    const up = s > 0 ? B.legBL : B.legBR, low = up + 1, fu = s > 0 ? B.legFL : B.legFR;
    Bd.box({ b: up, s: [0.07, 0.14, 0.16], at: [s * 0.11, 0.13, -0.11], cell: 0.04, paint: (c) => rabFur(c, 6) });
    Bd.box({ b: low, s: [0.065, 0.045, 0.19], at: [s * 0.1, 0.0225, -0.08], cell: 0.04, paint: (c) => (c.face === 'ny' || c.lp.z > 0.3 ? RC.paw : rabFur(c, 7)) });
    Bd.box({ b: fu, s: [0.05, 0.11, 0.05], at: [s * 0.065, 0.085, 0.14], c: RC.furLight, skip: ['py'] });
    Bd.box({ b: fu + 1, s: [0.055, 0.03, 0.07], at: [s * 0.065, 0.015, 0.155], c: RC.paw });
  }
  return Bd.done(bonesOf(S), S);
}

const BUILD = { cow: buildCow, sheep: buildSheep, pig: buildPig, goat: buildGoat, chicken: buildChicken, rabbit: buildRabbit };

// ---------------------------------------------------------------- material
function animalMaterial(u) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true });
  mat.userData.u = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float coat;\nvarying float vCoat;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCoat = coat;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uTint;\nuniform vec4 uCoat;\nuniform float uHurt;\nuniform float uFade;\nvarying float vCoat;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (uFade > 0.0) { float dd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (dd < uFade) discard; }')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uCoat.rgb * (0.75 + 0.35 * diffuseColor.g), uCoat.a * vCoat);\ndiffuseColor.rgb = mix(diffuseColor.rgb, uTint.rgb, uTint.a);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.12, 0.08), uHurt * 0.42);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uHurt * vec3(0.3, 0.03, 0.01);');
  };
  mat.customProgramCacheKey = () => 'blockbound-animal-1';
  return mat;
}
// What the shader does to a vertex colour, on the CPU (tests/previews): -> { rgb, emissive }
export function shadeColour(rgb, coat, u) {
  const t = u.uTint.value, cc = u.uCoat.value, h = u.uHurt.value;
  let c = mix(rgb, mul([cc.x, cc.y, cc.z], 0.75 + 0.35 * rgb[1]), cc.w * coat);
  c = mix(c, [t.x, t.y, t.z], t.w); c = mix(c, [0.9, 0.12, 0.08], h * 0.42);
  return { rgb: c, emissive: [h * 0.3, h * 0.03, h * 0.01] };
}

// ---------------------------------------------------------------- posing
const _v = new V3(), _m = new THREE.Matrix4();
const step = (t, rate, k) => ihash((Math.floor(t * rate) * 7919 + k * 104729) >>> 0) * 2 - 1; // -1..1, changes in steps
const pulse = (t, period, len, k) => { // 0..1: a short blip every ~period s (random-ish), lasting len s
  const n = Math.floor(t / period), f = t - n * period, at = ihash((n * 7331 + k * 92821) >>> 0) * (period - len);
  return f > at && f < at + len ? Math.sin(Math.PI * (f - at) / len) : 0;
};
function fallCurve(d) { if (d < 0.5) { const x = d / 0.5; return x * x; } return 1 - 0.08 * Math.sin(clamp01((d - 0.5) / 0.2) * Math.PI); }
function resetBones(r) { for (const b of r.list) { b.position.copy(b.userData.rest); b.rotation.set(0, 0, 0); b.scale.set(1, 1, 1); } }
// per-kind gait tuning: steps per second at walk / run, stride (m per cycle), leg swing amplitudes, body bounce
const GAIT = {
  cow: { fw: 0.95, fr: 1.7, stride: 1.15, aw: 0.32, ar: 0.55, knee: 0.55, bob: 0.025, bounce: 0.06, pitch: 0.05 },
  sheep: { fw: 1.15, fr: 2.1, stride: 0.85, aw: 0.34, ar: 0.6, knee: 0.6, bob: 0.02, bounce: 0.06, pitch: 0.06 },
  pig: { fw: 1.5, fr: 2.6, stride: 0.6, aw: 0.38, ar: 0.62, knee: 0.6, bob: 0.018, bounce: 0.045, pitch: 0.05 },
  goat: { fw: 1.25, fr: 2.2, stride: 0.85, aw: 0.34, ar: 0.62, knee: 0.65, bob: 0.02, bounce: 0.07, pitch: 0.07 },
  chicken: { fw: 2.4, fr: 4.2, stride: 0.3, aw: 0.5, ar: 0.75, knee: 0.9, bob: 0.012, bounce: 0.03, pitch: 0.05 },
  rabbit: { fw: 1.6, fr: 2.6, stride: 0.45, aw: 0, ar: 0, knee: 0, bob: 0.1, bounce: 0.2, pitch: 0.3 },
};
function look(r, p, eat, scale = 1) {
  const B = r.b, yaw = clamp(num(p.headYaw), -1, 1) * (1 - 0.6 * eat), pitch = clamp(num(p.headPitch), -0.7, 0.7) * (1 - eat);
  B.neck.rotation.y += yaw * 0.45 * scale; B.head.rotation.y += yaw * 0.55 * scale; B.head.rotation.x -= pitch * 0.6; B.neck.rotation.x -= pitch * 0.4;
}
function commonIdle(r, t, idle, eat) {
  const B = r.b, s = r.seed;
  // blink, breathe, ear twitches, glances around while idle
  const blink = pulse(t, 3.6, 0.16, s * 3 + 1); B.eyes.scale.y = 1 - 0.9 * blink;
  const br = Math.sin(t * 1.9 + s); B.body.scale.set(1 + 0.012 * br, 1 + 0.012 * br, 1);
  const tl = pulse(t, 2.7, 0.22, s * 5 + 2), tr = pulse(t, 3.1, 0.22, s * 7 + 3);
  B.earL.rotation.z += 0.45 * tl; B.earR.rotation.z -= 0.45 * tr; B.earL.rotation.x -= 0.15 * tl; B.earR.rotation.x -= 0.15 * tr;
  const gaze = idle * (1 - eat);
  B.neck.rotation.y += gaze * 0.25 * (0.6 * step(t + s, 0.35, s * 11) + 0.4 * Math.sin(t * 0.4 + s));
  B.neck.rotation.x += gaze * 0.06 * step(t + s * 2, 0.27, s * 13);
}
function deadPose(r, d) {
  if (d <= 0) return;
  const B = r.b, f = fallCurve(d), th = f * Math.PI / 2, S = r.spec, hw = (r.sheared ? S.halfWShorn : 0) || S.halfW;
  B.root.rotation.z = th; B.root.position.y += hw * Math.sin(th) * (r.baby ? 0.95 : 1); B.root.position.x += S.body[0] * 0.55 * Math.sin(th);
  const stiff = smooth(0.1, 0.5, d);
  for (const [n, a] of [['legFL', -0.25], ['legFR', -0.1], ['legBL', 0.2], ['legBR', 0.35]]) { B[n].rotation.x += (a - B[n].rotation.x) * stiff; B[n.replace('leg', 'low')].rotation.x *= 1 - stiff; }
  B.neck.rotation.x += (0.15 - B.neck.rotation.x) * stiff; B.head.rotation.z += 0.25 * stiff; B.neck.rotation.y *= 1 - stiff;
  B.eyes.scale.y = 1 - 0.85 * stiff; B.tail.rotation.set(0, 0, 0); B.wingL.rotation.z = 0.5 * stiff; B.wingR.rotation.z = -0.2 * stiff;
}
// four legs: a 4-beat walk (left hind, left fore, right hind, right fore) blending into a trot (diagonal pairs) at a run
const WALK_OFF = { FL: 0.25, FR: 0.75, BL: 0, BR: 0.5 }, TROT_OFF = { FL: 0, FR: 0.5, BL: 0.5, BR: 0 };
function poseQuad(r, p, t) {
  const B = r.b, G = GAIT[r.kind], k = r.kind, walk = clamp01(num(p.walk)), run = clamp01(num(p.run)), gait = clamp01(walk + run), rm = run / Math.max(1e-6, walk + run) * gait;
  const eat = clamp01(num(p.eat)) * (1 - 0.8 * gait), hurt = clamp01(num(p.hurt)), idle = 1 - gait, ph = r.phase, s = r.seed;
  const A = G.aw * gait * (1 - rm) + G.ar * rm;
  for (const leg of ['FL', 'FR', 'BL', 'BR']) {
    const off = WALK_OFF[leg] + (TROT_OFF[leg] - WALK_OFF[leg]) * smooth(0.2, 0.8, rm), a = ph + off * TAU, front = leg[0] === 'F';
    const up = B['leg' + leg], low = B['low' + leg];
    up.rotation.x = -A * Math.sin(a) + (front ? 0 : 0.04 * gait);
    const lift = Math.max(0, Math.cos(a)) * gait;
    low.rotation.x = G.knee * lift * (front ? 1 : 0.7) * (0.7 + 0.5 * rm);
    if (!front) up.rotation.x -= 0.15 * lift * (0.5 + rm);
  }
  // body: bob with each footfall, a rocking bounce at a run, a sway of the hips
  const bob = G.bob * gait * Math.abs(Math.sin(ph * 2)) + G.bounce * rm * Math.abs(Math.sin(ph));
  B.root.position.y += bob * (r.baby ? 1.2 : 1);
  B.body.rotation.x = G.pitch * rm * Math.sin(ph + 0.6);
  eatBase(r, eat);
  B.body.rotation.z = 0.035 * gait * (1 - rm) * Math.sin(ph);
  B.body.rotation.y = 0.03 * gait * Math.sin(ph);
  // neck nods with the walk
  B.neck.rotation.x = 0.06 * gait * Math.sin(ph * 2 + 0.5) - 0.05 * rm;
  // grazing: neck down until the mouth reaches the grass, chewing with small sideways tugs
  const ea = r.eatAngle, chew = 0.5 + 0.5 * Math.sin(t * 8.5 + s), tug = pulse(t, 1.6, 0.35, s + 17);
  B.neck.rotation.x += eat * (ea - 0.03 * tug);
  B.head.rotation.x += eat * (S_EAT(r) - 0.05 * chew);
  B.head.rotation.z += eat * 0.08 * Math.sin(t * 2.1 + s); B.head.rotation.y += eat * 0.12 * tug * Math.sin(t * 9 + s);
  B.jaw.rotation.x = eat * 0.22 * chew + idle * 0.04 * (0.5 + 0.5 * Math.sin(t * 5.3)) * pulse(t, 5, 2, s + 4);
  commonIdle(r, t, idle, eat);
  look(r, p, eat);
  // ears: flick with the gait, lie back when running
  B.earL.rotation.x += -0.35 * rm; B.earR.rotation.x += -0.35 * rm;
  B.earL.rotation.z += 0.08 * gait * Math.sin(ph * 2); B.earR.rotation.z -= 0.08 * gait * Math.sin(ph * 2 + 1);
  // tails: cow swishes slowly, sheep/goat wiggle in bursts, pig's curl wiggles
  if (k === 'cow') { B.tail.rotation.z = 0.28 * Math.sin(t * 1.3 + s) + 0.15 * pulse(t, 4, 0.8, s + 9) * Math.sin(t * 9); B.tail.rotation.x = -0.1 * gait - 0.6 * rm; }
  else if (k === 'pig') { B.tail.rotation.y = 0.5 * Math.sin(t * 7 + s) * (0.3 + 0.7 * Math.max(gait, pulse(t, 2.5, 1, s + 5))); B.tail.rotation.x = 0.1 * Math.sin(t * 3); }
  else { const w = Math.max(0.3 * gait, pulse(t, 2.2, 0.6, s + 6)); B.tail.rotation.y = 0.6 * w * Math.sin(t * 22 + s); B.tail.rotation.x = -0.25 * rm; }
  // hurt: a flinch (jumps, head jerks up, ears back)
  B.root.position.y += 0.05 * hurt * r.hurtHop; B.root.position.z -= 0.04 * hurt; B.head.rotation.x -= 0.35 * hurt; B.earL.rotation.x -= 0.4 * hurt; B.earR.rotation.x -= 0.4 * hurt;
  B.body.rotation.z += 0.08 * hurt * Math.sin(t * 30);
  deadPose(r, clamp01(num(p.dead)));
}
const S_EAT = (r) => r.eatHead;
// grazing: the front dips a little and the neck reaches down/forward (the rest is the neck angle from solveEat)
// pitch (rad), drop (neck moves down, m), fwd (m), sink (the body lowers on bent legs, m), target (mouth height, m)
const EAT = { cow: [0.2, 0.17, 0.06, 0, 0.1], sheep: [0.17, 0.14, 0.04, 0, 0.08], goat: [0.22, 0.2, 0.06, 0, 0.08], pig: [0.08, 0.06, 0.02, 0, 0.07],
  chicken: [0.6, 0.03, 0.01, 0.04, 0.03], rabbit: [0.06, 0.02, 0.0, 0.01, 0.045] };
function eatBase(r, e) {
  if (e <= 0) return;
  const B = r.b, [pitch, drop, fwd, sink] = EAT[r.kind];
  B.body.rotation.x += pitch * e; B.neck.position.y -= drop * e; B.neck.position.z += fwd * e; B.body.position.y -= sink * e;
}
function poseChicken(r, p, t) {
  const B = r.b, G = GAIT.chicken, walk = clamp01(num(p.walk)), run = clamp01(num(p.run)), air = clamp01(num(p.air)), gait = clamp01(walk + run), rm = run / Math.max(1e-6, walk + run) * gait;
  const eat = clamp01(num(p.eat)) * (1 - 0.8 * gait), hurt = clamp01(num(p.hurt)), idle = 1 - gait, ph = r.phase, s = r.seed;
  const A = (G.aw * (1 - rm) + G.ar * rm) * gait * (1 - air);
  for (const [leg, off] of [['BL', 0], ['BR', 0.5]]) {
    const a = ph + off * TAU, lift = Math.max(0, Math.cos(a)) * gait;
    B['leg' + leg].rotation.x = -A * Math.sin(a) - 0.3 * lift - 0.5 * air;
    B['low' + leg].rotation.x = G.knee * lift + 0.9 * air;
  }
  B.root.position.y += G.bob * gait * Math.abs(Math.sin(ph)) + 0.03 * rm * Math.abs(Math.sin(ph));
  B.body.rotation.z = 0.08 * gait * Math.sin(ph);
  B.body.rotation.x = 0.25 * rm - 0.1 * air;
  // head bob: holds still then thrusts forward with each step (a sawtooth)
  const saw = ((ph / Math.PI) % 1 + 1) % 1, thrust = gait * (saw < 0.7 ? -0.03 * saw / 0.7 : -0.03 + 0.03 * (saw - 0.7) / 0.3);
  B.neck.position.z += thrust + 0.015 * gait; B.neck.rotation.x -= 0.2 * rm;
  // pecking: tip forward, quick jabs at the ground in bursts
  const burst = Math.max(0, Math.sin(t * 1.3 + s)), jab = Math.pow(Math.max(0, Math.sin(t * 13 + s)), 3) * (0.35 + 0.65 * smooth(0.1, 0.5, burst));
  eatBase(r, eat);
  B.neck.rotation.x += eat * (r.eatAngle - 0.35 + 0.35 * jab);
  B.head.rotation.x += eat * r.eatHead;
  B.jaw.rotation.x = 0.35 * pulse(t, 4, 0.3, s + 3) * idle;
  // idle: jerky head turns
  const jt = idle * (1 - eat);
  B.neck.rotation.y += jt * 0.55 * step(t + s, 0.9, s * 3); B.head.rotation.z += jt * 0.18 * step(t + s, 0.7, s * 5);
  B.eyes.scale.y = 1 - 0.9 * pulse(t, 3, 0.12, s + 1);
  look(r, p, eat, 1.3);
  // wings: tucked with a shuffle now and then, flapping when running or in the air
  const flap = Math.max(rm * 0.8, air), shuffle = pulse(t, 5, 0.5, s + 8) * idle, wf = Math.sin(t * (air > 0.3 ? 26 : 20) + s);
  const wz = flap * (0.5 + 0.55 * wf) + 0.25 * shuffle * Math.sin(t * 25);
  B.wingL.rotation.z = wz; B.wingR.rotation.z = -wz; B.wingL.rotation.x = B.wingR.rotation.x = -0.2 * flap;
  B.tail.rotation.x = -0.1 * rm + 0.05 * Math.sin(t * 2 + s); B.tail.rotation.y = 0.2 * pulse(t, 3, 0.4, s + 2) * Math.sin(t * 30);
  B.root.position.y += 0.06 * hurt * r.hurtHop; B.neck.rotation.x -= 0.5 * hurt; B.wingL.rotation.z += 0.8 * hurt; B.wingR.rotation.z -= 0.8 * hurt;
  deadPose(r, clamp01(num(p.dead)));
}
function poseRabbit(r, p, t) {
  const B = r.b, G = GAIT.rabbit, walk = clamp01(num(p.walk)), run = clamp01(num(p.run)), gait = clamp01(walk + run), rm = run / Math.max(1e-6, walk + run) * gait;
  const eat = clamp01(num(p.eat)) * (1 - 0.8 * gait), hurt = clamp01(num(p.hurt)), air = clamp01(num(p.air)), idle = 1 - gait, s = r.seed;
  // hops: each cycle is an arc (60 %) then a crouch on the ground
  const h = ((r.phase / TAU) % 1 + 1) % 1, inAir = h < 0.6, q = inAir ? h / 0.6 : 0, land = inAir ? 0 : (h - 0.6) / 0.4;
  const H = (G.bob * (1 - rm) + G.bounce * rm) * gait, arc = Math.sin(Math.PI * q);
  B.root.position.y += H * arc;
  const tilt = gait * (inAir ? -Math.cos(Math.PI * q) : Math.cos(Math.PI * land) * 0.5 * (1 - land)) * (0.22 + 0.15 * rm);
  B.body.rotation.x = tilt; B.root.position.y += Math.max(0, tilt) * 0.3 + Math.max(0, -tilt) * 0.2; // pivot on the paws, not the belly
  // hind legs kick back at take-off, fold at landing; fore paws reach ahead
  const kick = gait * (inAir ? Math.max(0, 1 - q * 1.6) : 0), reach = gait * (inAir ? smooth(0.3, 0.9, q) : 1 - land);
  B.legBL.rotation.x = B.legBR.rotation.x = 0.55 * kick - 0.1 * reach;
  B.lowBL.rotation.x = B.lowBR.rotation.x = 0.8 * kick;
  B.legFL.rotation.x = B.legFR.rotation.x = -0.7 * reach + 0.3 * kick;
  // ears lie back in the air, independently swivel while idle
  B.earL.rotation.x = B.earR.rotation.x = -0.5 * gait * arc - 0.35 * rm;
  B.earL.rotation.z = 0.25 * step(t + s, 0.6, s * 3) * idle; B.earR.rotation.z = 0.25 * step(t + s + 0.5, 0.5, s * 5) * idle;
  B.earL.rotation.y = 0.3 * step(t + s, 0.4, s * 7) * idle; B.earR.rotation.y = -0.3 * step(t + s, 0.45, s * 9) * idle;
  // nose twitches all the time; nibbling when eating
  B.jaw.position.y += 0.004 * Math.sin(t * 24) * (0.4 + 0.6 * Math.max(0, Math.sin(t * 1.4 + s)));
  B.jaw.scale.set(1, 1 + 0.15 * Math.max(0, Math.sin(t * 24)), 1);
  eatBase(r, eat); B.neck.rotation.x += eat * r.eatAngle; B.head.rotation.x += eat * (S_EAT(r) + 0.05 * Math.sin(t * 14));
  // sometimes sits up tall and looks around
  const sit = pulse(t + s * 3, 9, 2.2, s + 11) * idle * (1 - eat);
  B.body.rotation.x -= 0.55 * sit; B.legBL.rotation.x += 0.5 * sit; B.legBR.rotation.x += 0.5 * sit; B.lowBL.rotation.x -= 0.5 * sit; B.lowBR.rotation.x -= 0.5 * sit;
  B.neck.rotation.x += 0.3 * sit; B.legFL.rotation.x += 0.4 * sit; B.legFR.rotation.x += 0.4 * sit; B.root.position.y += 0.03 * sit;
  B.earL.rotation.x += 0.2 * sit; B.earR.rotation.x += 0.2 * sit;
  B.eyes.scale.y = 1 - 0.9 * pulse(t, 4.2, 0.14, s + 1);
  B.body.scale.set(1 + 0.02 * Math.sin(t * 4 + s), 1 + 0.02 * Math.sin(t * 4 + s), 1);
  B.tail.rotation.x = -0.3 * gait * arc;
  B.neck.rotation.y += 0.3 * step(t + s, 0.3, s * 13) * idle * (1 - eat);
  look(r, p, eat);
  B.root.position.y += (0.06 * r.hurtHop + 0.02) * hurt; B.earL.rotation.x -= 0.6 * hurt; B.earR.rotation.x -= 0.6 * hurt;
  B.root.position.y += 0.12 * air; B.legBL.rotation.x += 0.4 * air; B.legBR.rotation.x += 0.4 * air; B.legFL.rotation.x -= 0.5 * air; B.legFR.rotation.x -= 0.5 * air;
  deadPose(r, clamp01(num(p.dead)));
}
function babyBones(r) {
  if (!r.baby) return;
  const B = r.b, k = r.kind, S = r.spec;
  const head = { cow: 1.45, sheep: 1.4, pig: 1.35, goat: 1.45, chicken: 1.55, rabbit: 1.3 }[k];
  B.head.scale.multiplyScalar(head);
  B.horns.scale.multiplyScalar(k === 'chicken' ? 0.15 : 0.3); B.tail.scale.multiplyScalar(k === 'chicken' ? 0.35 : 0.8);
  if (k === 'chicken') { B.earL.scale.multiplyScalar(0.6); B.jaw.scale.multiplyScalar(0.6); B.wingL.scale.multiplyScalar(0.75); B.wingR.scale.multiplyScalar(0.75); B.body.scale.multiplyScalar(1.05); }
  if (S.legParent === 'root') { // long-legged young: stretch the legs and lift the body the same amount
    const L = k === 'chicken' ? 1.25 : 1.18, top = S.legF[1];
    for (const n of ['legFL', 'legFR', 'legBL', 'legBR']) B[n].scale.multiplyScalar(L);
    B.root.position.y += top * (L - 1);
    B.body.scale.z *= k === 'chicken' ? 1 : 0.88;
  }
}

// ---------------------------------------------------------------- the factory
let rigSeed = 1;
export function createAnimalModels({ scene = null } = {}) {
  const shared = new Map(), rigs = new Set(), eatCache = new Map();
  function geometryOf(kind) {
    if (shared.has(kind)) return shared.get(kind);
    const m = BUILD[kind](), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(m.color, 3));
    geo.setAttribute('coat', new THREE.BufferAttribute(m.coat, 1));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(m.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(m.skinWeight, 4));
    geo.computeBoundingBox(); const bb = geo.boundingBox;
    const sz = ANIMAL_SIZE[kind], R = Math.max(sz.height, sz.length) * 0.75 + 0.1;
    geo.boundingSphere = new THREE.Sphere(new V3(0, sz.height * 0.5, 0), R); geo.name = 'animal-' + kind;
    const s = { geo, model: m, height: bb.max.y, length: bb.max.z - bb.min.z, baby: null }; shared.set(kind, s); return s;
  }
  // a baby's height and length: the skinned model in the baby pose (once per kind)
  function babySize(rig) {
    const s = shared.get(rig.kind); if (s.baby) return s.baby;
    resetBones(rig); babyBones(rig); rig.object.updateMatrixWorld(true);
    const P = s.geo.attributes.position, inv = new THREE.Matrix4().copy(rig.object.matrixWorld).invert(), bb = new THREE.Box3();
    for (let i = 0; i < P.count; i++) { _v.fromBufferAttribute(P, i); rig.mesh.applyBoneTransform(i, _v); bb.expandByPoint(_v.applyMatrix4(rig.mesh.matrixWorld).applyMatrix4(inv)); }
    s.baby = { height: bb.max.y, length: bb.max.z - bb.min.z }; return s.baby;
  }
  // the neck angle that puts the mouth on the grass when eating (found once per kind and age)
  function solveEat(rig) {
    const key = rig.kind + (rig.baby ? ':baby' : ''); if (eatCache.has(key)) return eatCache.get(key);
    const B = rig.b, M = rig.spec.mouth, target = EAT[rig.kind][4], H0 = rig.spec.eatHead;
    const mouthY = (a, h) => {
      resetBones(rig); babyBones(rig); eatBase(rig, 1);
      B.neck.rotation.x = a; B.head.rotation.x = h;
      rig.object.updateMatrixWorld(true);
      return _v.set(M[0], M[1] - rig.spec.head[0], M[2] - rig.spec.head[1]).applyMatrix4(B.head.matrixWorld).applyMatrix4(_m.copy(rig.object.matrixWorld).invert()).y;
    };
    const mem = [rig.object.position.clone(), rig.object.quaternion.clone(), rig.object.scale.clone()];
    rig.object.position.set(0, 0, 0); rig.object.quaternion.identity(); rig.object.scale.set(1, 1, 1);
    // the least head tilt, then the smallest neck angle, that bring the mouth down to the target (else as low as it goes)
    const goal = target / (rig.baby ? ANIMAL_SIZE[rig.kind].baby : 1);
    let res = null, best = [0, H0], bestY = Infinity;
    for (let h = H0; h <= H0 + 0.9 + 1e-9 && !res; h += 0.1) {
      let lo = 0;
      for (let a = 0; a <= 2.0 + 1e-9; a += 0.05) {
        const y = mouthY(a, h); if (y < bestY) { bestY = y; best = [a, h]; }
        if (y <= goal) { let hi = a; for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (mouthY(mid, h) > goal) lo = mid; else hi = mid; } res = [(lo + hi) / 2, h]; break; }
        lo = a;
      }
    }
    rig.object.position.copy(mem[0]); rig.object.quaternion.copy(mem[1]); rig.object.scale.copy(mem[2]);
    res ||= best; eatCache.set(key, res); return res;
  }
  function create(kind) {
    kind = KINDS.includes(kind) ? kind : 'sheep';
    const { geo, model } = geometryOf(kind);
    const bones = model.bones.map(([name, parent, pos]) => { const b = new THREE.Bone(); b.name = name; b.userData.parent = parent; b.userData.bind = pos; return b; });
    bones.forEach((b) => { const pp = b.userData.parent, pos = b.userData.bind, q = pp >= 0 ? model.bones[pp][2] : [0, 0, 0]; b.position.set(pos[0] - q[0], pos[1] - q[1], pos[2] - q[2]); b.userData.rest = b.position.clone(); if (pp >= 0) bones[pp].add(b); });
    const u = { uTint: { value: new THREE.Vector4(1, 1, 1, 0) }, uCoat: { value: new THREE.Vector4(1, 0.9, 0.45, 0) }, uHurt: { value: 0 }, uFade: { value: 0 } };
    const mat = animalMaterial(u), mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.add(bones[0]); mesh.bind(new THREE.Skeleton(bones, model.inverses.map((m) => m.clone())), new THREE.Matrix4());
    mesh.boundingSphere = geo.boundingSphere.clone(); // covers every pose incl. lying down (no per-frame bounds)
    mesh.castShadow = true; mesh.receiveShadow = false; mesh.name = 'animal-' + kind;
    const object = new THREE.Group(); object.name = kind; object.add(mesh);
    const b = Object.fromEntries(bones.map((x) => [x.name, x])), seed = rigSeed++, size = ANIMAL_SIZE[kind];
    let lastT = null, lastPhase = null, disposed = false, lastHurt = 0;
    const rig = {
      kind, object, mesh, bones: b, b, list: bones, spec: model.spec, triangles: model.triangles, uniforms: u,
      height: shared.get(kind).height, radius: size.radius, length: shared.get(kind).length, baby: false, sheared: false,
      phase: (seed * 1.7) % TAU, seed: ((seed * 0.618) % 1) * 10, eatAngle: 0, eatHead: 0, hurtHop: 1,
      setPose(p = {}) {
        if (disposed) return;
        p = p || {};
        const t = num(p.t); let dt = lastT == null ? 0 : t - lastT; if (!(dt >= 0 && dt < 0.25)) dt = 0; lastT = t;
        const G = GAIT[kind], walk = clamp01(num(p.walk)), run = clamp01(num(p.run)), gait = clamp01(walk + run), rm = run / Math.max(1e-6, walk + run) * gait;
        const stride = G.stride * (1 + 0.5 * rm) * (rig.baby ? size.baby * 1.3 : 1);
        if (Number.isFinite(p.phase) && lastPhase != null && Math.abs(p.phase - lastPhase) < 2) rig.phase += (p.phase - lastPhase) / stride * TAU;
        else rig.phase += dt * (G.fw * (1 - rm) + G.fr * rm) * (rig.baby ? 1.3 : 1) * gait * TAU;
        lastPhase = Number.isFinite(p.phase) ? p.phase : null; rig.phase %= TAU * 64;
        const hurt = clamp01(num(p.hurt)); if (hurt > lastHurt + 0.3) rig.hurtHop = 1; lastHurt = hurt;
        resetBones(rig); babyBones(rig);
        (kind === 'chicken' ? poseChicken : kind === 'rabbit' ? poseRabbit : poseQuad)(rig, p, t);
        if (rig.sheared) { const z = 1e-4; b.woolBody.scale.set(z, z, z); b.woolNeck.scale.set(z, z, z); b.woolHead.scale.set(z, z, z); }
        const dead = clamp01(num(p.dead)), fade = smooth(0.6, 1, dead);
        u.uHurt.value = hurt; u.uFade.value = fade;
        mesh.visible = dead < 1; mesh.castShadow = fade < 0.3;
      },
      setTint(r = 1, g = 1, bl = 1, amount = 0) { u.uTint.value.set(num(r, 1), num(g, 1), num(bl, 1), clamp01(num(amount))); },
      setSheared(v) {
        if (kind !== 'sheep') return;
        rig.sheared = !!v; rig.radius = (rig.sheared ? 0.3 : size.radius) * (rig.baby ? size.baby : 1);
        if (lastT != null) rig.setPose({ t: lastT });
      },
      setBaby(v) {
        rig.baby = !!v; const k = rig.baby ? size.baby : 1;
        object.scale.setScalar(k);
        const sh = shared.get(kind), bs = rig.baby ? babySize(rig) : sh;
        rig.height = bs.height * k; rig.length = bs.length * k;
        rig.radius = (rig.sheared ? 0.3 : size.radius) * k;
        u.uCoat.value.w = rig.baby && kind === 'chicken' ? 0.88 : 0;
        [rig.eatAngle, rig.eatHead] = solveEat(rig); rig.setPose({ t: lastT ?? 0 });
      },
      mouth(out = new V3()) {
        object.updateMatrixWorld(true); const M = model.spec.mouth, H = model.spec.head;
        return out.set(M[0] - 0, M[1] - H[0], M[2] - H[1]).applyMatrix4(b.head.matrixWorld);
      },
      dispose() {
        if (disposed) return; disposed = true; rigs.delete(rig);
        if (object.parent) object.parent.remove(object);
        mat.dispose();
      },
    };
    [rig.eatAngle, rig.eatHead] = solveEat(rig);
    rig.setPose({});
    rigs.add(rig);
    if (scene) scene.add(object);
    return rig;
  }
  return {
    create, kinds: KINDS.slice(),
    get triangles() { return Object.fromEntries(KINDS.map((k) => [k, geometryOf(k).model.triangles])); },
    dispose() {
      for (const r of [...rigs]) r.dispose();
      for (const s of shared.values()) s.geo.dispose(); shared.clear();
    },
  };
}
