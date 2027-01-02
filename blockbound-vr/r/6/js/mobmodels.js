// BLOCKBOUND night monsters, the models (update 5, helper B): our own blocky undead, in the same chunky low-poly,
// flat-shaded, vertex-painted style as the ape body and the blocks. Two kinds:
//   zombie    a hunched, shambling corpse: mottled ashen skin with bruises, veins and wounds, a torn mustard shirt with
//             holes and ragged hem, patched plum trousers (one leg torn off at the knee, one bare foot, one old boot), rope
//             belt, one ear missing, heavy brow, sunken sockets with glowing amber eyes, slack jaw with broken teeth, arms
//             reaching forward (one longer). Walk: a lame, dragging, lurching shamble. Attack: a lunging two-arm swipe.
//   skeleton  separate bones with gaps: skull (sockets, glowing ice-blue pupils, nasal cavity, teeth, a jaw that chatters),
//             neck and back vertebrae, four pairs of ribs on a sternum plus a floating pair, collar bones, shoulder blades,
//             pelvis, paired forearm and shin bones, knobby joints, finger and toe bones; a ragged loincloth, a leather
//             quiver on its back with fletched arrows, a recurve bow in its left hand. Walk: stiff and twitchy. Aim: turns
//             side-on, raises the bow at the target (follows headPitch), the right hand pulls the string back to the cheek
//             (the string stretches, the bow limbs bend, a nocked arrow shows); aim back to 0 = the string snaps back.
//
//   const models = createMobModels({ scene })
//   const rig = models.create('zombie' | 'skeleton')   rig.object is added to scene (if given). Place it with its feet at
//                                                      the mob's position and rotation.y = yaw; yaw 0 faces +Z.
//   rig.setPose(p)   every frame it is drawn. p = { t (s, any running clock), walk (0..1 speed), phase (metres walked,
//                    optional: keeps the feet from sliding), attack (0..1: a jump up, e.g. set to 1 at the strike, plays
//                    one 0.6 s swing; rising slowly it is used as the swing phase), aim (0..1 bow drawn), hurt (0..1 red
//                    flash + flinch), dead (0..1: falls over by 0.5, fades out 0.6..1, hidden at 1), burn (0..1 embers +
//                    smoke + charring), headYaw (rad, same sense as rotation.y, clamped +-1.2), headPitch (rad, + looks up,
//                    clamped +-0.9) }. Missing fields count as 0.
//   rig.setTint(r, g, b, amount)   mixes the colour toward (r, g, b) (0..1) by amount (0 = off)
//   rig.height (1.9), rig.radius (0.3), rig.kind, rig.mesh, rig.bones, rig.triangles
//   rig.dispose()    removes it and frees its own material/particles (the shared geometry stays with models)
//   models.createArrow() -> Mesh: tip at the origin, shaft along -Z, flying along +Z (arrow.lookAt(ahead)); 0.72 m.
//                    arrow.dispose() just removes it (geometry and material are shared)
//   models.triangles { zombie, skeleton, arrow }    models.dispose() frees every shared geometry and material
//
// Each mob: ONE SkinnedMesh (one draw call, casts shadows) with 13 bones (zombie) / 18 bones (skeleton), plus a second
// small mesh of ember/smoke particles only while burning. Geometry is built once per kind and shared by every mob.
// The material is Lambert + vertex colours with a few uniforms (tint, hurt, burn, fade by screen-door dither so no
// sorting) and a glow attribute (eyes emit). Pure builders (buildZombie, buildSkeleton, buildArrow) run in node.
import * as THREE from 'three';

const V3 = THREE.Vector3;
export const MOB_SIZE = { zombie: { height: 1.9, radius: 0.3 }, skeleton: { height: 1.9, radius: 0.3 } };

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
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const num = (x, d = 0) => (Number.isFinite(x) ? x : d);
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }; // sRGB hex -> linear rgb
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

// ---------------------------------------------------------------- the builder (pure)
// Boxes subdivided into paint cells (a hand-painted pixel look like our block tiles), tapered, slightly jittered so
// nothing is perfectly straight, each rigid on one bone (or per vertex via boneAt). Non-indexed, flat normals.
const FACES = [ // name, normal, t1, t2 with t1 x t2 = normal (counter-clockwise from outside)
  ['px', [1, 0, 0], [0, 1, 0], [0, 0, 1]], ['nx', [-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  ['py', [0, 1, 0], [0, 0, 1], [1, 0, 0]], ['ny', [0, -1, 0], [1, 0, 0], [0, 0, 1]],
  ['pz', [0, 0, 1], [1, 0, 0], [0, 1, 0]], ['nz', [0, 0, -1], [0, 1, 0], [1, 0, 0]],
];
class Builder {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.si = []; this.glow = []; this.k = 1; }
  // o = { b bone, s [w,h,d], at [x,y,z], rot [x,y,z] | q Quaternion, frame Matrix4 (applied after), taper [sx,sz] at the
  //       top (+Y) end, taperB [sx,sz] at the bottom, c colour | paint(ctx) -> rgb | null (hole), cell (m, 0 = 1 cell per
  //       face), jit (m), vary (per-cell shade variation), glow 0..1, skip ['py', ..], boneAt(unitPoint) -> bone }
  box(o) {
    const [w, h, d] = o.s, size = [w, h, d], k = this.k++;
    const q = o.q ? o.q : new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot || [0, 0, 0])));
    const M = new THREE.Matrix4().compose(new V3(...o.at), q, new V3(1, 1, 1));
    if (o.frame) M.premultiply(o.frame);
    const NM = new THREE.Matrix3().getNormalMatrix(M);
    const tT = o.taper || [1, 1], tB = o.taperB || [1, 1], jit = o.jit ?? 0.0035, cell = o.cell || 0, vary = o.vary ?? 0.07;
    const loc = (x, y, z) => {
      const ty = y + 0.5, sx = tB[0] + (tT[0] - tB[0]) * ty, sz = tB[1] + (tT[1] - tB[1]) * ty;
      const p = new V3(x * w * sx, y * h, z * d * sz);
      if (jit) { const qx = Math.round(x * 64), qy = Math.round(y * 64), qz = Math.round(z * 64); p.x += (h3(qx, qy, qz, k * 3) - 0.5) * 2 * jit; p.y += (h3(qx, qy, qz, k * 3 + 1) - 0.5) * 2 * jit; p.z += (h3(qx, qy, qz, k * 3 + 2) - 0.5) * 2 * jit; }
      return p.applyMatrix4(M);
    };
    const paint = typeof o.paint === 'function' ? o.paint : null, flat = o.c ? (Array.isArray(o.c) ? o.c : lin(o.c)) : [1, 0, 1];
    const glow = o.glow || 0, U = new V3(), cen = new V3(), n = new V3(), t1 = new V3(), t2 = new V3();
    for (const [name, N, T1, T2] of FACES) {
      if (o.skip && o.skip.includes(name)) continue;
      n.fromArray(N); t1.fromArray(T1); t2.fromArray(T2);
      const s1 = Math.abs(size[0] * T1[0] + size[1] * T1[1] + size[2] * T1[2]), s2 = Math.abs(size[0] * T2[0] + size[1] * T2[1] + size[2] * T2[2]);
      const cf = name === 'ny' ? 0 : name === 'py' ? cell * 1.5 : cell;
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
        const P = cu.map((e) => loc(e.x, e.y, e.z)), Bn = cu.map((e) => (o.boneAt ? o.boneAt(e) : o.b));
        for (const [a, b, cc] of [[0, 1, 2], [0, 2, 3]]) for (const v of [a, b, cc]) {
          this.pos.push(P[v].x, P[v].y, P[v].z); this.nrm.push(wn.x, wn.y, wn.z); this.col.push(c[0], c[1], c[2]); this.si.push(Bn[v]); this.glow.push(glow);
        }
      }
    }
  }
  // a box from point a to point b (its local Y), th = [x, z] thickness; ext lengthens both ends (overlap at joints)
  bar(a, b, th, o = {}) {
    const A = new V3(...a), Bv = new V3(...b), dir = Bv.clone().sub(A), len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), dir.normalize());
    if (o.twist) q.multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), o.twist));
    const ext = o.ext ?? Math.max(th[0], th[1]) * 0.35;
    this.box({ ...o, s: [th[0], len + ext * 2, th[1]], at: A.clone().add(Bv).multiplyScalar(0.5).toArray(), q });
  }
  // a polyline of bars
  chain(pts, th, o = {}) { for (let i = 0; i + 1 < pts.length; i++) this.bar(pts[i], pts[i + 1], typeof th === 'function' ? th(i) : th, typeof o === 'function' ? o(i) : o); }
  done(bones) {
    const n = this.pos.length / 3, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = this.si[i]; sw[i * 4] = 1; }
    const inverses = bones.map(([, , p]) => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
    return { position: new Float32Array(this.pos), normal: new Float32Array(this.nrm), color: new Float32Array(this.col), skinIndex: si, skinWeight: sw, glow: new Float32Array(this.glow), bones, inverses, triangles: n / 3 };
  }
}

// ---------------------------------------------------------------- zombie (pure)
// Bones: [name, parent, bind position in model space]. Model: feet at y = 0, faces +Z, its left side is +X.
const ZB = [
  ['root', -1, [0, 0, 0]], ['hips', 0, [0, 0.94, 0]], ['chest', 1, [0, 1.06, 0]], ['head', 2, [0, 1.56, 0.03]], ['jaw', 3, [0, 1.655, 0.03]],
  ['uArmL', 2, [0.3, 1.47, 0]], ['fArmL', 5, [0.3, 1.17, 0]], ['uArmR', 2, [-0.3, 1.49, 0]], ['fArmR', 7, [-0.3, 1.18, 0]],
  ['thighL', 1, [0.115, 0.92, 0]], ['shinL', 9, [0.115, 0.5, 0]], ['thighR', 1, [-0.115, 0.92, 0]], ['shinR', 11, [-0.115, 0.5, 0]],
];
const ZC = {
  skin: lin('#93a27e'), skinDark: lin('#6d7b5b'), skinPale: lin('#b3ba98'), bruise: lin('#7c6a80'), vein: lin('#56586b'),
  wound: lin('#6a2a25'), woundDeep: lin('#3a1614'), stitch: lin('#d9cfa8'),
  shirt: lin('#a2873f'), shirtDirt: lin('#7b6534'), shirtStain: lin('#574a2b'), tornEdge: lin('#463a22'),
  pants: lin('#56394c'), pantsDark: lin('#3b2734'), patch: lin('#7b6a3e'),
  rope: lin('#8d6d3d'), ropeDark: lin('#6a5230'), boot: lin('#3d2c20'), sole: lin('#22190f'),
  hair: lin('#2a231e'), socket: lin('#17120f'), eye: lin('#ffb347'), teeth: lin('#d1c28e'), teethDark: lin('#a7965f'), gum: lin('#5d2c2e'), nail: lin('#3c3a2e'),
};
function skinAt(p, ao = 1) {
  const m = fbm(p, 7, 11);
  let c = mix(ZC.skinDark, ZC.skinPale, smooth(0.25, 0.8, m));
  const b = vnoise(p.x * 4 + 9, p.y * 4, p.z * 4, 3); if (b > 0.64) c = mix(c, ZC.bruise, smooth(0.64, 0.8, b) * 0.75);
  const vn = Math.abs(vnoise(p.x * 11, p.y * 11, p.z * 11, 5) - 0.5); if (vn < 0.035) c = mix(c, ZC.vein, 0.55);
  return mul(c, ao);
}
const aoY = (ctx, lo = 0.78) => lo + (1 - lo) * clamp01(ctx.lp.y + 0.5); // parts darker toward their bottom
function shirtAt(ctx, holes = 0.66, seed = 0) {
  const p = ctx.p, t = vnoise(p.x * 6.5 + seed, p.y * 6.5, p.z * 6.5, 21);
  if (t > holes) return skinAt(p, 0.9);                                  // a tear: skin shows
  if (t > holes - 0.05) return ZC.tornEdge;                              // its frayed edge
  let c = mix(ZC.shirt, ZC.shirtDirt, smooth(0.3, 0.75, fbm(p, 5, 23)));
  if (vnoise(p.x * 3, p.y * 3 + 4, p.z * 3, 25) > 0.7) c = mix(c, ZC.shirtStain, 0.7);
  return mul(c, aoY(ctx, 0.8));
}
function pantsAt(ctx) {
  const p = ctx.p; let c = mix(ZC.pantsDark, ZC.pants, smooth(0.2, 0.75, fbm(p, 6, 31)));
  if ((ctx.face === 'nx' || ctx.face === 'pz') && p.x < -0.1 && p.y > 0.62 && p.y < 0.8 && p.z > 0.0) { // a square patch, stitched round
    const edge = ctx.u < 0.2 || ctx.u > 0.8 || ctx.v < 0.2 || ctx.v > 0.8;
    if (ctx.face === 'pz') c = edge ? ZC.stitch : ZC.patch;
  }
  return mul(c, aoY(ctx, 0.78));
}
export function buildZombie() {
  const Bd = new Builder(), B = Object.fromEntries(ZB.map(([n], i) => [n, i]));
  const skin = (cell = 0.075, lo = 0.8) => ({ cell, paint: (c) => skinAt(c.p, aoY(c, lo)) });
  // ---- legs
  Bd.box({ b: B.hips, s: [0.42, 0.16, 0.25], at: [0, 0.93, 0], cell: 0.07, paint: pantsAt });
  Bd.box({ b: B.hips, s: [0.445, 0.045, 0.27], at: [0, 1.0, 0], cell: 0.045, paint: (c) => ((Math.floor(c.u * 12) + Math.floor(c.v * 3)) & 1 ? ZC.rope : ZC.ropeDark) });
  Bd.box({ b: B.hips, s: [0.06, 0.06, 0.045], at: [0.1, 0.985, 0.145], c: ZC.ropeDark });
  Bd.bar([0.1, 0.965, 0.15], [0.125, 0.86, 0.165], [0.025, 0.025], { b: B.hips, c: ZC.rope });
  Bd.bar([0.09, 0.965, 0.15], [0.075, 0.885, 0.16], [0.022, 0.022], { b: B.hips, c: ZC.ropeDark });
  for (const s of [-1, 1]) Bd.box({ b: s > 0 ? B.thighL : B.thighR, s: [0.19, 0.44, 0.21], at: [s * 0.115, 0.71, 0], taperB: [0.9, 0.9], cell: 0.078, paint: pantsAt });
  // right leg (-X): full trouser leg, ragged hem, an old boot
  Bd.box({ b: B.shinR, s: [0.17, 0.37, 0.19], at: [-0.115, 0.325, 0], taperB: [0.92, 0.92], cell: 0.078, paint: pantsAt });
  [[-0.17, 0.08, 0.07], [-0.1, 0.11, 0.095], [-0.06, 0.07, 0.08]].forEach(([x, h, z], i) => Bd.box({ b: B.shinR, s: [0.05, h, 0.02], at: [x, 0.145 - h / 2, z], rot: [0.1 * i, 0, 0], c: ZC.pantsDark }));
  Bd.box({ b: B.shinR, s: [0.2, 0.135, 0.3], at: [-0.115, 0.0675, 0.035], taper: [0.95, 0.85], cell: 0.06, paint: (c) => (c.lp.y < -0.25 ? ZC.sole : mix(ZC.boot, ZC.sole, fbm(c.p, 9, 41) * 0.6)) });
  Bd.box({ b: B.shinR, s: [0.205, 0.04, 0.215], at: [-0.115, 0.145, 0], c: ZC.sole });
  // left leg (+X): torn off below the knee, bare shin and foot
  Bd.box({ b: B.shinL, s: [0.18, 0.12, 0.2], at: [0.115, 0.45, 0], cell: 0.06, paint: pantsAt });
  [[0.06, 0.1, 0.09], [0.13, 0.065, 0.1], [0.18, 0.12, 0.02], [0.1, 0.09, -0.1]].forEach(([x, h, z], i) => Bd.box({ b: B.shinL, s: [0.05, h, 0.02], at: [x, 0.39 - h / 2, z], rot: [0, i ? 0 : 0.2, 0.08 * (i - 1)], c: i & 1 ? ZC.pants : ZC.pantsDark }));
  Bd.box({ b: B.shinL, s: [0.13, 0.36, 0.14], at: [0.115, 0.22, 0.0], taperB: [0.85, 0.85], ...skin(0.06, 0.82) });
  Bd.box({ b: B.shinL, s: [0.15, 0.075, 0.25], at: [0.115, 0.038, 0.045], cell: 0.05, paint: (c) => (c.face === 'pz' || (c.face === 'py' && c.lp.z > 0.35) ? (c.u * 4 % 1 < 0.25 ? ZC.woundDeep : mul(ZC.skinDark, 0.9)) : skinAt(c.p, 0.85)) });
  // ---- torso (shirt with tears, hump, ragged hem)
  Bd.box({ b: B.chest, s: [0.4, 0.22, 0.25], at: [0, 1.14, 0], cell: 0.078, paint: (c) => shirtAt(c, 0.64, 3) });
  Bd.box({ b: B.chest, s: [0.52, 0.31, 0.3], at: [0, 1.395, -0.01], taperB: [0.8, 0.88], cell: 0.078, paint: (c) => {
    // a big tear on its right front shows skin and the ribs under it
    if (c.face === 'pz' && c.p.x < -0.04 && c.p.x > -0.2 && c.p.y < 1.44 && c.p.y > 1.27) return Math.floor(c.p.y * 28) % 2 ? mul(ZC.skinDark, 0.75) : skinAt(c.p, 1);
    return shirtAt(c, 0.7, 7);
  } });
  Bd.box({ b: B.chest, s: [0.38, 0.17, 0.11], at: [0, 1.45, -0.185], rot: [-0.25, 0, 0], cell: 0.078, paint: (c) => mul(shirtAt(c, 0.75, 13), 0.92) });
  Bd.box({ b: B.chest, s: [0.16, 0.11, 0.16], at: [0, 1.56, 0.03], ...skin(0.055, 0.7) });
  [[-0.16, 0.08, 1], [-0.07, 0.13, 1], [0.03, 0.06, 1], [0.12, 0.11, 1], [-0.12, 0.1, -1], [0.0, 0.07, -1], [0.14, 0.12, -1]].forEach(([x, h, s], i) =>
    Bd.box({ b: B.chest, s: [0.06, h, 0.02], at: [x, 1.035 - h / 2, s * 0.118], rot: [s * (0.12 + 0.05 * (i % 3)), 0, (i % 2 ? 1 : -1) * 0.1], c: i % 3 ? ZC.shirtDirt : ZC.tornEdge }));
  // ---- head
  Bd.box({ b: B.head, s: [0.34, 0.29, 0.33], at: [0, 1.785, 0.05], taperB: [0.92, 0.95], cell: 0.066, paint: (c) => {
    const p = c.p;
    if ((c.face === 'py' || c.lp.y > 0.2 || (c.face === 'nz' && c.lp.y > -0.1)) && vnoise(p.x * 14, p.y * 14, p.z * 14, 51) > 0.45) return mul(ZC.hair, 0.9 + 0.2 * h3(c.u * 9, c.v * 9, 3)); // patchy hair
    if (c.face === 'px' && Math.hypot(p.y - 1.74, p.z - 0.05) < 0.06) return Math.hypot(p.y - 1.74, p.z - 0.05) < 0.03 ? ZC.woundDeep : ZC.wound; // where the left ear was
    if (c.face === 'pz' && Math.abs(p.x + 0.1) < 0.03 && p.y > 1.82) return ZC.stitch; // stitched gash on the brow
    if (c.face === 'pz' && p.x < -0.04 && p.x > -0.17 && p.y > 1.8 && p.y < 1.9) return ZC.wound;
    return skinAt(p, aoY(c, 0.82));
  } });
  Bd.box({ b: B.head, s: [0.355, 0.055, 0.075], at: [0, 1.80, 0.215], rot: [0.18, 0, 0.04], cell: 0.06, paint: (c) => skinAt(c.p, 0.72) });
  Bd.box({ b: B.head, s: [0.1, 0.07, 0.012], at: [0.08, 1.735, 0.219], c: ZC.socket, vary: 0 });
  Bd.box({ b: B.head, s: [0.085, 0.06, 0.012], at: [-0.077, 1.743, 0.219], c: ZC.socket, vary: 0 });
  Bd.box({ b: B.head, s: [0.052, 0.036, 0.012], at: [0.078, 1.735, 0.227], c: ZC.eye, glow: 1, vary: 0 });
  Bd.box({ b: B.head, s: [0.042, 0.032, 0.012], at: [-0.077, 1.745, 0.227], c: ZC.eye, glow: 1, vary: 0 });
  Bd.box({ b: B.head, s: [0.06, 0.075, 0.05], at: [0, 1.70, 0.235], taper: [0.65, 0.6], c: mul(ZC.skinDark, 0.95) });
  Bd.box({ b: B.head, s: [0.045, 0.016, 0.012], at: [0, 1.667, 0.262], c: ZC.socket });
  [-0.07, -0.035, 0, 0.07].forEach((x, i) => Bd.box({ b: B.head, s: [0.03, 0.03 + 0.006 * (i & 1), 0.02], at: [x, 1.66, 0.207], rot: [0, 0, (i - 1.5) * 0.08], c: i & 1 ? ZC.teethDark : ZC.teeth }));
  Bd.box({ b: B.head, s: [0.035, 0.075, 0.055], at: [-0.186, 1.74, 0.05], rot: [0, 0, -0.15], c: ZC.skinDark });
  Bd.box({ b: B.head, s: [0.07, 0.04, 0.09], at: [0.06, 1.94, -0.01], rot: [0.3, 0.2, 0.1], c: ZC.hair });
  Bd.box({ b: B.head, s: [0.06, 0.035, 0.07], at: [-0.09, 1.935, 0.06], rot: [-0.2, -0.3, -0.15], c: ZC.hair });
  // jaw (hinged, slack), gums and teeth on top
  Bd.box({ b: B.jaw, s: [0.29, 0.075, 0.22], at: [0, 1.615, 0.105], taper: [1, 1], taperB: [0.9, 0.95], cell: 0.07, paint: (c) => (c.face === 'py' ? ZC.gum : skinAt(c.p, aoY(c, 0.7))) });
  [-0.06, -0.02, 0.025, 0.065].forEach((x, i) => Bd.box({ b: B.jaw, s: [0.028, 0.028 + 0.008 * (i % 2), 0.02], at: [x, 1.664, 0.195], rot: [0, 0, (i - 1.5) * 0.12], c: i === 2 ? ZC.teethDark : ZC.teeth }));
  // ---- arms (left keeps a ragged sleeve to the elbow; the right sleeve is torn off; the right arm is a bit longer)
  for (const s of [1, -1]) {
    const L = s > 0, x = s * 0.3, up = L ? B.uArmL : B.uArmR, fo = L ? B.fArmL : B.fArmR, yo = L ? 0 : 0.01, xl = L ? 0 : -0.015;
    Bd.box({ b: up, s: [0.18, 0.15, 0.21], at: [x, 1.46 + yo, 0], cell: 0.078, paint: (c) => shirtAt(c, 0.8, 17 + s) });
    if (L) {
      Bd.box({ b: up, s: [0.15, 0.3, 0.16], at: [x, 1.31, 0], taperB: [0.95, 0.95], cell: 0.06, paint: (c) => (c.lp.y < -0.32 && h3(c.u * 7, 1, 5) > 0.5 ? null : shirtAt(c, 0.74, 19)) });
      Bd.box({ b: up, s: [0.045, 0.09, 0.02], at: [x + 0.04, 1.135, 0.08], rot: [0.2, 0, 0.1], c: ZC.shirtDirt });
      Bd.box({ b: up, s: [0.04, 0.07, 0.02], at: [x - 0.03, 1.145, -0.08], rot: [-0.2, 0, -0.1], c: ZC.tornEdge });
    } else {
      Bd.box({ b: up, s: [0.145, 0.31, 0.155], at: [x, 1.325, 0], taperB: [0.92, 0.92], cell: 0.055, paint: (c) => {
        if (c.face === 'pz' && Math.hypot(c.p.y - 1.3, c.u - 0.5) < 0.05) return ZC.woundDeep; // a bite
        if (c.face === 'pz' && Math.hypot(c.p.y - 1.3, (c.u - 0.5) * 0.15) < 0.055) return ZC.wound;
        return skinAt(c.p, aoY(c, 0.8));
      } });
      [[-0.06, 0.07, 0.1], [0.0, 0.1, 0.1], [0.06, 0.06, -0.1]].forEach(([dx, h, z]) => Bd.box({ b: up, s: [0.05, h, 0.02], at: [x + dx, 1.39 - h / 2, z], c: ZC.tornEdge }));
    }
    Bd.box({ b: fo, s: [0.14, 0.29 + (L ? 0 : 0.02), 0.15], at: [x + xl, 1.03 - (L ? 0 : 0.02), 0], taperB: [0.85, 0.85], ...skin(0.07, 0.82) });
    const hy = L ? 0.84 : 0.81;
    Bd.box({ b: fo, s: [0.13, 0.1, 0.14], at: [x + xl, hy, 0.005], taperB: [1.05, 0.95], ...skin(0.05, 0.85) });
    [-0.045, -0.015, 0.015, 0.045].forEach((fx, i) => {
      const len = [0.075, 0.095, 0.09, 0.07][i], top = hy - 0.045;
      Bd.bar([x + xl + fx * s, top, 0.035], [x + xl + fx * s * 1.1, top - len, 0.06], [0.028, 0.032], { b: fo, ext: 0.01, cell: 0.03, paint: (c) => (c.lp.y > 0.3 ? ZC.nail : skinAt(c.p, 0.85)) });
    });
    Bd.bar([x + xl - s * 0.065, hy, 0.02], [x + xl - s * 0.08, hy - 0.07, 0.065], [0.03, 0.032], { b: fo, ext: 0.01, c: ZC.skinDark }); // thumb
  }
  return Bd.done(ZB);
}

// ---------------------------------------------------------------- skeleton (pure)
const SB = [
  ['root', -1, [0, 0, 0]], ['hips', 0, [0, 0.97, 0]], ['chest', 1, [0, 1.07, 0]], ['head', 2, [0, 1.6, 0]], ['jaw', 3, [0, 1.665, 0.04]],
  ['uArmL', 2, [0.245, 1.48, 0]], ['fArmL', 5, [0.245, 1.18, 0]], ['uArmR', 2, [-0.245, 1.48, 0]], ['fArmR', 7, [-0.245, 1.18, 0]],
  ['thighL', 1, [0.1, 0.95, 0]], ['shinL', 9, [0.1, 0.52, 0]], ['thighR', 1, [-0.1, 0.95, 0]], ['shinR', 11, [-0.1, 0.52, 0]],
  ['bow', 6, [0.245, 0.86, 0]], ['tipF', 13, [0.245, 0.87, 0.27]], ['tipB', 13, [0.245, 0.87, -0.27]], ['string', 13, [0.245, 0.955, 0]], ['arrow', 16, [0.245, 0.955, 0]],
];
export const BOW = { pivotZ: 0.27, tipY: 0.095, pull: 0.4 };
const SC = {
  bone: lin('#ddd3b5'), boneShade: lin('#bcaf8d'), boneDark: lin('#8e8366'), crack: lin('#665c48'), socket: lin('#130f0c'), pupil: lin('#8fe6ff'),
  wood: lin('#5c3a22'), woodLight: lin('#7d5431'), wrap: lin('#9c3f26'), string: lin('#e8dfc4'), leather: lin('#4b3427'), leatherDark: lin('#30241b'),
  cloth: lin('#3e3b47'), clothDark: lin('#2a2831'), fletchA: lin('#d2572b'), fletchB: lin('#efe3c6'), flint: lin('#55524e'), shaft: lin('#9b7a4f'),
};
function boneAt(ctx, lo = 0.8) {
  const p = ctx.p, m = fbm(p, 9, 61);
  let c = mix(SC.boneShade, SC.bone, smooth(0.25, 0.75, m));
  const end = Math.abs(ctx.lp.y) > 0.38 ? 0.9 : 1; // knobbly ends a little darker
  return mul(c, end * (lo + (1 - lo) * clamp01(ctx.lp.y + 0.6)));
}
const boneP = (cell = 0) => ({ cell, paint: (c) => boneAt(c) });
// the arrow, as parts (shared by the flying arrow and the ones in the quiver/nocked): tip at 0, along -Z (len 0.72)
function arrowParts(Bd, o, frame) {
  Bd.box({ ...o, frame, s: [0.014, 0.014, 0.64], at: [0, 0, -0.38], c: SC.shaft, vary: 0.04 });
  Bd.box({ ...o, frame, s: [0.034, 0.022, 0.07], at: [0, 0, -0.045], taper: [1, 1], c: SC.flint }); // head: a pyramid-ish block
  Bd.box({ ...o, frame, s: [0.022, 0.014, 0.03], at: [0, 0, -0.005], c: mul(SC.flint, 0.8) });
  Bd.box({ ...o, frame, s: [0.004, 0.05, 0.11], at: [0, 0, -0.64], c: SC.fletchA, vary: 0 }); // fletching: two crossed vanes
  Bd.box({ ...o, frame, s: [0.05, 0.004, 0.11], at: [0, 0, -0.645], c: SC.fletchB, vary: 0 });
  Bd.box({ ...o, frame, s: [0.02, 0.02, 0.02], at: [0, 0, -0.71], c: SC.fletchA });
}
export function buildSkeleton() {
  const Bd = new Builder(), B = Object.fromEntries(SB.map(([n], i) => [n, i]));
  // ---- skull
  Bd.box({ b: B.head, s: [0.29, 0.25, 0.31], at: [0, 1.815, 0.0], taper: [0.92, 0.9], taperB: [0.95, 1], cell: 0.05, paint: (c) => {
    const p = c.p;
    if (c.face === 'pz') {
      for (const sx of [-1, 1]) { const dx = (p.x - sx * 0.065) / 0.05, dy = (p.y - 1.742) / 0.033; if (dx * dx + dy * dy < 1.15) return SC.socket; }
      if (Math.abs(p.x) < 0.028 - (1.725 - p.y) * 0.4 && p.y > 1.69 && p.y < 1.73) return SC.socket; // nasal cavity
    }
    if ((c.face === 'py' || c.face === 'px') && Math.abs(vnoise(p.x * 9, p.y * 9, p.z * 9, 71) - 0.5) < 0.05 && p.x > 0) return SC.crack;
    return boneAt(c, 0.85);
  } });
  Bd.box({ b: B.head, s: [0.3, 0.04, 0.05], at: [0, 1.786, 0.163], rot: [0.15, 0, 0], cell: 0.05, paint: (c) => boneAt(c, 0.9) }); // brow
  Bd.box({ b: B.head, s: [0.28, 0.035, 0.045], at: [0, 1.703, 0.158], cell: 0.05, paint: (c) => (c.face === 'pz' && Math.abs(c.p.x) < 0.022 ? SC.socket : boneAt(c, 0.85)) }); // cheekbones
  for (const sx of [-1, 1]) Bd.box({ b: B.head, s: [0.026, 0.026, 0.01], at: [sx * 0.065, 1.742, 0.157], c: SC.pupil, glow: 1, vary: 0 });
  Bd.box({ b: B.head, s: [0.19, 0.045, 0.1], at: [0, 1.667, 0.105], c: SC.boneShade });
  for (let i = 0; i < 6; i++) Bd.box({ b: B.head, s: [0.021, 0.03, 0.014], at: [-0.055 + i * 0.022, 1.633, 0.15], c: i % 3 === 1 ? SC.boneShade : SC.bone });
  for (const sx of [-1, 1]) Bd.box({ b: B.head, s: [0.02, 0.05, 0.06], at: [sx * 0.15, 1.74, 0.03], c: SC.boneShade }); // cheek arches
  // jaw
  Bd.box({ b: B.jaw, s: [0.17, 0.04, 0.035], at: [0, 1.6, 0.135], c: SC.bone });
  for (const sx of [-1, 1]) { Bd.bar([sx * 0.082, 1.6, 0.13], [sx * 0.1, 1.61, 0.025], [0.028, 0.04], { b: B.jaw, c: SC.boneShade }); Bd.bar([sx * 0.1, 1.61, 0.025], [sx * 0.11, 1.675, 0.03], [0.028, 0.03], { b: B.jaw, c: SC.boneShade }); }
  for (let i = 0; i < 5; i++) Bd.box({ b: B.jaw, s: [0.021, 0.026, 0.014], at: [-0.044 + i * 0.022, 1.631, 0.14], c: i === 3 ? SC.boneShade : SC.bone });
  // ---- neck + spine
  Bd.box({ b: B.chest, s: [0.055, 0.038, 0.05], at: [0, 1.53, -0.03], c: SC.boneShade });
  Bd.box({ b: B.head, s: [0.052, 0.036, 0.048], at: [0, 1.585, -0.03], c: SC.bone });
  Bd.box({ b: B.head, s: [0.05, 0.036, 0.046], at: [0, 1.635, -0.025], c: SC.boneShade });
  for (let i = 0; i < 6; i++) { const y = 1.1 + i * 0.068; Bd.box({ b: B.chest, s: [0.06, 0.042, 0.055], at: [0, y, -0.095], c: i & 1 ? SC.boneShade : SC.bone }); Bd.box({ b: B.chest, s: [0.02, 0.028, 0.035], at: [0, y - 0.006, -0.135], rot: [0.4, 0, 0], c: SC.boneShade }); }
  Bd.box({ b: B.hips, s: [0.062, 0.042, 0.055], at: [0, 1.045, -0.09], c: SC.bone });
  // ---- ribs: four pairs on the sternum, a floating pair below (gaps between every one)
  [[1.43, 0.9, true], [1.36, 1.0, true], [1.29, 1.02, true], [1.22, 0.96, true], [1.155, 0.86, false]].forEach(([y, k, front], r) => {
    for (const s of [-1, 1]) {
      const pts = [[s * 0.03, y, -0.088], [s * 0.115 * k, y - 0.006, -0.078], [s * 0.162 * k, y - 0.024, -0.005], [s * 0.13 * k, y - 0.046, 0.07]];
      if (front) pts.push([s * 0.03, y - 0.055 + r * 0.004, 0.1]);
      Bd.chain(pts, [0.026, 0.024], (i) => ({ b: B.chest, c: i === 3 ? SC.boneShade : (r + i) & 1 ? SC.bone : mul(SC.bone, 0.95) }));
    }
  });
  Bd.bar([0, 1.46, 0.108], [0, 1.2, 0.102], [0.044, 0.024], { b: B.chest, cell: 0.1, paint: (c) => boneAt(c) });
  Bd.box({ b: B.chest, s: [0.07, 0.04, 0.026], at: [0, 1.465, 0.108], c: SC.bone });
  for (const s of [-1, 1]) {
    Bd.bar([s * 0.03, 1.47, 0.095], [s * 0.2, 1.505, 0.005], [0.024, 0.024], { b: B.chest, c: SC.bone });           // collar bone
    Bd.box({ b: B.chest, s: [0.11, 0.13, 0.022], at: [s * 0.125, 1.4, -0.122], rot: [0.05, -s * 0.35, s * 0.1], taperB: [0.55, 1], c: SC.boneShade }); // shoulder blade
  }
  // ---- pelvis + loincloth + belt
  for (const s of [-1, 1]) {
    Bd.box({ b: B.hips, s: [0.13, 0.12, 0.03], at: [s * 0.085, 1.02, -0.02], rot: [0, s * 0.55, -s * 0.25], taperB: [0.6, 1], cell: 0.06, paint: (c) => boneAt(c, 0.85) });
    Bd.bar([s * 0.085, 0.935, 0.03], [s * 0.01, 0.905, 0.07], [0.034, 0.034], { b: B.hips, c: SC.boneShade });
  }
  Bd.box({ b: B.hips, s: [0.085, 0.11, 0.04], at: [0, 0.985, -0.07], taperB: [0.6, 1], c: SC.boneShade });
  for (const [a, b] of [[[-0.14, 0.985, 0.085], [0.14, 0.985, 0.085]], [[-0.13, 0.99, -0.1], [0.13, 0.99, -0.1]], [[0.15, 0.985, 0.075], [0.135, 0.99, -0.09]], [[-0.15, 0.985, 0.075], [-0.135, 0.99, -0.09]]])
    Bd.bar(a, b, [0.022, 0.022], { b: B.hips, c: SC.leatherDark });
  for (const s of [1, -1]) Bd.box({ b: B.hips, s: [0.2, 0.2, 0.014], at: [0, 0.875, s * 0.095], rot: [s * 0.08, 0, 0], cell: 0.04, vary: 0.1,
    paint: (c) => (c.lp.y < -0.5 + 0.6 * vnoise(c.p.x * 30, s * 3, 1, 81) ? null : mix(SC.clothDark, SC.cloth, fbm(c.p, 12, 83))) });
  // ---- quiver on the back (with three fletched arrows) and its strap
  const qf = new THREE.Matrix4().compose(new V3(-0.06, 1.3, -0.205), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, 0, 0.32)), new V3(1, 1, 1));
  Bd.box({ b: B.chest, frame: qf, s: [0.115, 0.44, 0.1], at: [0, 0, 0], taperB: [0.85, 0.85], cell: 0.07, paint: (c) => (Math.abs(c.u - 0.5) < 0.08 && c.face !== 'py' && c.face !== 'ny' ? SC.leatherDark : mix(SC.leatherDark, SC.leather, fbm(c.p, 10, 91))) });
  Bd.box({ b: B.chest, frame: qf, s: [0.13, 0.035, 0.115], at: [0, 0.2, 0], c: SC.leatherDark });
  Bd.box({ b: B.chest, frame: qf, s: [0.13, 0.03, 0.115], at: [0, -0.17, 0], c: SC.leatherDark });
  [[-0.025, 0.02, 0.0], [0.028, -0.015, 0.2], [0.0, 0.028, -0.2]].forEach(([x, z, r], i) => {
    const af = qf.clone().multiply(new THREE.Matrix4().compose(new V3(x, 0.52, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, r, 0)), new V3(1, 1, 1)));
    Bd.box({ b: B.chest, frame: af, s: [0.004, 0.05, 0.11], at: [0, 0, -0.03 - i * 0.015], c: i === 1 ? SC.fletchB : SC.fletchA, vary: 0 });
    Bd.box({ b: B.chest, frame: af, s: [0.05, 0.004, 0.11], at: [0, 0, -0.035 - i * 0.015], c: i === 1 ? SC.fletchA : SC.fletchB, vary: 0 });
    Bd.box({ b: B.chest, frame: af, s: [0.012, 0.012, 0.3], at: [0, 0, 0.1], c: SC.shaft });
  });
  Bd.bar([-0.19, 1.5, 0.06], [0.15, 1.08, 0.125], [0.03, 0.012], { b: B.chest, c: SC.leatherDark, twist: 0.2 });
  Bd.bar([-0.19, 1.5, 0.06], [-0.17, 1.52, -0.1], [0.03, 0.012], { b: B.chest, c: SC.leatherDark });
  Bd.bar([0.15, 1.08, 0.125], [0.17, 1.1, -0.06], [0.03, 0.012], { b: B.chest, c: SC.leatherDark });
  // ---- arms
  for (const s of [1, -1]) {
    const L = s > 0, x = s * 0.245, up = L ? B.uArmL : B.uArmR, fo = L ? B.fArmL : B.fArmR;
    Bd.box({ b: up, s: [0.075, 0.075, 0.08], at: [x, 1.48, 0], c: SC.bone });
    Bd.bar([x, 1.45, 0], [x, 1.215, 0], [0.042, 0.042], { b: up, ext: 0, ...boneP(0.1) });
    Bd.box({ b: fo, s: [0.065, 0.055, 0.07], at: [x, 1.18, -0.005], c: SC.boneShade });
    Bd.bar([x + s * 0.018, 1.155, 0.012], [x + s * 0.018, 0.91, 0.016], [0.024, 0.024], { b: fo, ext: 0, c: SC.bone });
    Bd.bar([x - s * 0.018, 1.155, -0.012], [x - s * 0.016, 0.91, -0.006], [0.027, 0.027], { b: fo, ext: 0, c: mul(SC.bone, 0.93) });
    Bd.box({ b: fo, s: [0.06, 0.025, 0.05], at: [x, 0.9, 0], c: SC.boneShade });
    if (L) { // gripping the bow
      Bd.box({ b: fo, s: [0.03, 0.075, 0.075], at: [x + 0.035, 0.855, 0], c: SC.bone });
      Bd.box({ b: fo, s: [0.03, 0.04, 0.075], at: [x - 0.03, 0.83, 0], c: SC.boneShade });
      Bd.box({ b: fo, s: [0.06, 0.02, 0.075], at: [x, 0.805, 0], c: SC.bone });
    } else {
      Bd.box({ b: fo, s: [0.065, 0.055, 0.028], at: [x, 0.862, 0], c: SC.bone });
      for (let i = 0; i < 3; i++) { const fx = x + (i - 1) * 0.021; Bd.chain([[fx, 0.835, 0], [fx, 0.8, 0.012], [fx, 0.772, 0.03]], [0.014, 0.014], { b: fo, ext: 0.004, c: i & 1 ? SC.boneShade : SC.bone }); }
      Bd.chain([[x + 0.03, 0.865, 0.01], [x + 0.036, 0.835, 0.03], [x + 0.03, 0.81, 0.045]], [0.015, 0.015], { b: fo, ext: 0.004, c: SC.bone });
    }
  }
  // ---- legs
  for (const s of [1, -1]) {
    const x = s * 0.1, th = s > 0 ? B.thighL : B.thighR, sh = s > 0 ? B.shinL : B.shinR;
    Bd.box({ b: th, s: [0.065, 0.065, 0.065], at: [x, 0.95, 0], c: SC.bone });
    Bd.bar([x, 0.925, 0], [x, 0.56, 0.005], [0.048, 0.048], { b: th, ext: 0, ...boneP(0.12) });
    Bd.box({ b: sh, s: [0.075, 0.065, 0.08], at: [x, 0.525, 0.008], c: SC.bone });
    Bd.box({ b: sh, s: [0.04, 0.04, 0.025], at: [x, 0.525, 0.055], c: SC.boneShade }); // knee cap
    Bd.bar([x, 0.495, 0.01], [x, 0.1, 0.005], [0.04, 0.04], { b: sh, ext: 0, ...boneP(0.12) });
    Bd.bar([x + s * 0.03, 0.48, -0.016], [x + s * 0.028, 0.12, -0.012], [0.022, 0.022], { b: sh, ext: 0, c: mul(SC.bone, 0.9) });
    Bd.box({ b: sh, s: [0.065, 0.04, 0.065], at: [x, 0.08, 0], c: SC.boneShade });
    Bd.box({ b: sh, s: [0.08, 0.035, 0.1], at: [x, 0.045, 0.03], c: SC.bone });
    Bd.box({ b: sh, s: [0.05, 0.04, 0.05], at: [x, 0.035, -0.045], c: SC.boneShade });
    for (let i = 0; i < 3; i++) Bd.bar([x + (i - 1) * 0.024, 0.032, 0.08], [x + (i - 1) * 0.028, 0.018, 0.145], [0.018, 0.018], { b: sh, ext: 0.004, c: i & 1 ? SC.boneShade : SC.bone });
  }
  // ---- the bow (in the left hand). Bow space = model space at the grip (bone 'bow'): limbs along Z, string on +Y
  // (toward the archer when the arm is raised), tip bones flex, the string's middle rides the 'string' bone.
  const O = SB[B.bow][2], bf = new THREE.Matrix4().makeTranslation(O[0], O[1], O[2]);
  Bd.bar([0, -0.03, -0.075], [0, -0.03, 0.075], [0.046, 0.04], { b: B.bow, frame: bf, ext: 0, cell: 0.025, paint: (c) => (Math.floor(c.v * 6) & 1 ? SC.wrap : mul(SC.wrap, 0.75)) });
  for (const s of [1, -1]) {
    const tip = s > 0 ? B.tipF : B.tipB, pts = [[0, -0.03, s * 0.07], [0, -0.012, s * 0.19], [0, 0.02, s * BOW.pivotZ], [0, 0.055, s * 0.38], [0, 0.09, s * 0.47], [0, 0.11, s * 0.53], [0, 0.098, s * 0.575]];
    Bd.chain(pts, (i) => [0.03 - i * 0.002, 0.024 - i * 0.002], (i) => ({ b: i < 2 ? B.bow : tip, frame: bf, ext: 0.006, c: i & 1 ? SC.woodLight : SC.wood }));
    Bd.box({ b: tip, frame: bf, s: [0.03, 0.02, 0.02], at: [0, 0.1, s * 0.535], c: SC.wrap }); // string loops
    // the string: tip end on the tip bone, middle end on the string bone (it stretches when drawn)
    Bd.bar([0, BOW.tipY, s * 0.53], [0, BOW.tipY, 0], [0.007, 0.007], { frame: bf, ext: 0.002, c: SC.string, vary: 0, boneAt: (u) => (u.y < 0 ? tip : B.string) });
  }
  // the nocked arrow (bone 'arrow', scaled to 0 unless aiming): nock at the string, pointing along bow -Y
  const af = bf.clone().multiply(new THREE.Matrix4().compose(new V3(-0.028, BOW.tipY - 0.71, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), new V3(1, 1, 1)));
  arrowParts(Bd, { b: B.arrow }, af);
  return Bd.done(SB);
}

export function buildArrow() { const Bd = new Builder(); arrowParts(Bd, { b: 0 }, new THREE.Matrix4()); return Bd.done([['root', -1, [0, 0, 0]]]); }

// ---------------------------------------------------------------- material
function mobMaterial(u) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true });
  mat.userData.u = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;\nvarying vec3 vMobP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGlow = glow;\nvMobP = transformed;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uTint;\nuniform float uHurt;\nuniform float uBurn;\nuniform float uFade;\nuniform float uTime;\nvarying float vGlow;\nvarying vec3 vMobP;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (uFade > 0.0) { float dd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (dd < uFade) discard; }')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uTint.rgb, uTint.a);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.12, 0.08), uHurt * 0.38);\ndiffuseColor.rgb *= 1.0 - 0.62 * uBurn * (1.0 - vGlow);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow * diffuseColor.rgb * 1.6 + uHurt * vec3(0.28, 0.03, 0.01);\n' +
        'float eCell = fract(sin(dot(floor(vMobP * 14.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);\n' +
        'totalEmissiveRadiance += uBurn * step(0.86, eCell) * (0.55 + 0.45 * sin(uTime * 11.0 + eCell * 40.0)) * vec3(0.8, 0.26, 0.05);');
  };
  mat.customProgramCacheKey = () => 'blockbound-mob-1';
  return mat;
}
// What the shader does to a vertex colour, on the CPU (tests/previews): -> { rgb, emissive }
export function shadeColour(rgb, glow, u) {
  const t = u.uTint.value, h = u.uHurt.value, b = u.uBurn.value;
  let c = mix(rgb, [t.x, t.y, t.z], t.w); c = mix(c, [0.9, 0.12, 0.08], h * 0.38); c = mul(c, 1 - 0.62 * b * (1 - glow));
  return { rgb: c, emissive: [c[0] * 1.6 * glow + h * 0.28, c[1] * 1.6 * glow + h * 0.03, c[2] * 1.6 * glow + h * 0.01] };
}

// ---------------------------------------------------------------- fire particles (embers + blocky smoke), per mob, lazy
const NE = 16, NS = 9, OCT = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, 1], [1, 0, 0], [0, -1, 0], [0, 0, 1],
  [1, 0, 0], [0, 0, -1], [0, 1, 0], [-1, 0, 0], [0, 0, -1], [0, -1, 0], [1, 0, 0], [0, -1, 0], [0, 0, -1], [-1, 0, 0], [0, 1, 0], [0, 0, -1]];
const EMBER_A = lin('#ffd36b'), EMBER_B = lin('#e0401a'), SMOKE_A = lin('#4a4440'), SMOKE_B = lin('#8d8780');
function makeFire(mat) {
  const n = (NE + NS) * 24, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.name = 'mob-fire'; mesh.visible = false;
  return mesh;
}
function updateFire(mesh, t, burn, seed) {
  const P = mesh.geometry.attributes.position, C = mesh.geometry.attributes.color, pa = P.array, ca = C.array;
  for (let i = 0; i < NE + NS; i++) {
    const smoke = i >= NE, L = smoke ? 1.3 + 0.7 * ihash(i * 31 + seed) : 0.6 + 0.5 * ihash(i * 17 + seed);
    const x = (t + ihash(i * 7 + seed) * 5) / L, u = x - Math.floor(x), cyc = Math.floor(x);
    const r = ihash(i * 13 + cyc * 7919 + seed), a = ihash(i * 29 + cyc * 104729 + seed) * Math.PI * 2, rad = (0.08 + 0.2 * Math.sqrt(r));
    const y0 = smoke ? 1.0 + 0.9 * ihash(i * 3 + cyc * 17 + seed) : 0.15 + 1.75 * ihash(i * 5 + cyc * 11 + seed);
    const on = ihash(i * 41 + seed) < burn * 1.15;
    const s = !on ? 0 : smoke ? (0.05 + 0.1 * u) * (1 - u * u) : 0.028 * (1 - u) * (0.7 + 0.6 * r);
    const px = Math.cos(a) * rad + Math.sin(t * 3 + i) * 0.04 * u, pz = Math.sin(a) * rad + Math.cos(t * 2.6 + i) * 0.04 * u, py = y0 + (smoke ? 0.95 : 0.7) * u;
    const c = smoke ? mix(SMOKE_A, SMOKE_B, u) : mix(EMBER_A, EMBER_B, u);
    for (let k = 0; k < 24; k++) { const o = (i * 24 + k) * 3, d = OCT[k]; pa[o] = px + d[0] * s; pa[o + 1] = py + d[1] * s * (smoke ? 0.8 : 1.4); pa[o + 2] = pz + d[2] * s; ca[o] = c[0]; ca[o + 1] = c[1]; ca[o + 2] = c[2]; }
  }
  P.needsUpdate = true; C.needsUpdate = true;
}

// ---------------------------------------------------------------- posing (no allocations per frame)
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const _v = new V3(), _v2 = new V3(), _S = new V3(), _T = new V3(), _E = new V3(), _pole = new V3(), _d = new V3(), _DOWN = new V3(0, -1, 0);
const TAU = Math.PI * 2;
// a value that changes in steps (jittery twitches): -1..1
const step = (t, rate, k) => ihash((Math.floor(t * rate) * 7919 + k * 104729) >>> 0) * 2 - 1;
function resetBones(r) { for (const b of r.list) { b.position.copy(b.userData.rest); b.rotation.set(0, 0, 0); b.scale.set(1, 1, 1); } }
// local matrix chain product from the mesh to bone b (exclusive of the mesh itself)
function chain(b, out) { out.identity(); const list = []; for (let x = b; x && x.isBone; x = x.parent) list.push(x); for (let i = list.length - 1; i >= 0; i--) { list[i].updateMatrix(); out.multiply(list[i].matrix); } return out; }
// point the 2-bone limb (upper, fore; bind direction -Y) at target T (upper's parent space), elbow toward pole
function ik(upper, fore, T, pole, l1, l2, k, restU, restF) {
  _S.copy(upper.position); _d.subVectors(T, _S); let d = _d.length(); if (d < 1e-5) return; _d.multiplyScalar(1 / d);
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-3), (l1 + l2) * 0.999);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  _pole.copy(pole).addScaledVector(_d, -pole.dot(_d)); if (_pole.lengthSq() < 1e-8) _pole.set(0, -1, 0); _pole.normalize();
  _E.copy(_S).addScaledVector(_d, a).addScaledVector(_pole, h);
  _v.subVectors(_E, _S).normalize(); _q.setFromUnitVectors(_DOWN, _v);
  upper.quaternion.copy(restU).slerp(_q, k);
  _v2.copy(_S).addScaledVector(_d, d).sub(_E).normalize().applyQuaternion(_q2.copy(upper.quaternion).invert());
  _q.setFromUnitVectors(_DOWN, _v2); fore.quaternion.copy(restF).slerp(_q, k);
}

function poseZombie(r, p, dt) {
  const B = r.b, t = num(p.t), walk = clamp01(num(p.walk)), hurt = clamp01(num(p.hurt)), dead = clamp01(num(p.dead)), burn = clamp01(num(p.burn));
  const yaw = Math.max(-1.2, Math.min(1.2, num(p.headYaw))), pitch = Math.max(-0.9, Math.min(0.9, num(p.headPitch)));
  const ph = r.phase, sw = walk * (1 - smooth(0, 0.35, dead)), idle = 1 - walk;
  const sR = Math.sin(ph), cR = Math.cos(ph), sL = Math.sin(ph + Math.PI + 0.3), cL = Math.cos(ph + Math.PI + 0.3);
  const a = r.sw, wind = a >= 0 ? smooth(0, 0.14, a) * (1 - smooth(0.14, 0.32, a)) : 0, strike = a >= 0 ? smooth(0.14, 0.3, a) * (1 - smooth(0.45, 1, a)) : 0;
  const sway = Math.sin(t * 1.3 + r.seed), sway2 = Math.sin(t * 0.83 + r.seed * 2);
  // legs: the right one steps, the left one drags (short stride, turned out, stiff knee)
  B.thighR.rotation.set(-0.08 - 0.55 * sw * sR, 0, -0.04);
  B.shinR.rotation.x = 0.12 + 0.75 * sw * Math.max(0, cR) ;
  B.thighL.rotation.set(-0.05 - 0.3 * sw * sL, 0.22, 0.07);
  B.shinL.rotation.x = 0.08 + 0.25 * sw * Math.max(0, cL);
  // hips: bob, lame-side drop, twist
  B.hips.position.y += -0.03 * sw * Math.abs(cR) - 0.02;
  B.hips.rotation.set(0.04, 0.12 * sw * sR + 0.03 * idle * sway2, 0.05 + 0.09 * sw * sR);
  // torso: hunched, rolling against the hips, a slow breath
  B.chest.rotation.set(0.36 + 0.06 * sw * Math.sin(2 * ph) + 0.025 * Math.sin(t * 1.7 + r.seed) - 0.3 * hurt - 0.22 * wind + 0.42 * strike,
    -0.7 * B.hips.rotation.y + 0.05 * sway, -0.55 * B.hips.rotation.z + 0.07 + 0.03 * idle * sway);
  // head: lolls to one side, looks where it is told (undoing the hunch)
  B.head.rotation.set(-0.3 - pitch - 0.25 * hurt + 0.05 * Math.sin(t * 0.9 + r.seed), yaw + 0.08 * sw * sR, 0.16 + 0.06 * sway2);
  // jaw: slack, with a groan now and then, snarls on the swing
  const groan = smooth(0.55, 0.8, Math.sin(t * 0.7 + r.seed * 3));
  B.jaw.rotation.x = 0.1 + 0.07 * (0.5 + 0.5 * Math.sin(t * 2.3)) + 0.22 * groan + 0.35 * (wind + strike) + 0.2 * hurt;
  // arms: reaching forward (the right higher and longer), bobbing with the steps, raised then slammed down in the swing
  const flail = burn * Math.sin(t * 9 + r.seed) * 0.35;
  B.uArmL.rotation.set(-1.68 + 0.1 * sw * Math.sin(ph + 1) + 0.05 * sway - 0.95 * wind + 1.0 * strike + flail, 0.05, 0.13 - 0.3 * strike);
  B.fArmL.rotation.set(-0.28 - 0.45 * wind + 0.25 * strike, 0, 0.04);
  B.uArmR.rotation.set(-1.86 + 0.1 * sw * Math.sin(ph) + 0.05 * sway2 - 0.95 * wind + 1.05 * strike - flail, -0.05, -0.1 + 0.3 * strike);
  B.fArmR.rotation.set(-0.18 - 0.45 * wind + 0.2 * strike, 0, -0.05);
  B.root.position.z += 0.14 * strike - 0.05 * hurt;
  // dead: knees buckle, falls on its face, arms go limp
  if (dead > 0) {
    const f = fallCurve(dead), buckle = Math.sin(Math.PI * clamp01(dead / 0.5));
    B.root.rotation.x = f * 1.5; B.root.position.y += f * 0.14; B.root.position.z += f * 0.06;
    B.thighL.rotation.x -= 0.5 * buckle; B.thighR.rotation.x -= 0.6 * buckle; B.shinL.rotation.x += 0.7 * buckle; B.shinR.rotation.x += 0.8 * buckle;
    const limp = smooth(0.2, 0.55, dead);
    B.uArmL.rotation.x += (-0.6 - B.uArmL.rotation.x) * limp * 0.5; B.uArmR.rotation.x += (-0.9 - B.uArmR.rotation.x) * limp * 0.5;
    B.chest.rotation.x *= 1 - 0.6 * limp; B.head.rotation.z += 0.3 * limp; B.jaw.rotation.x += 0.2 * limp;
  }
}
function fallCurve(d) { // 0..1: accelerating fall by 0.5, then a small bounce that settles
  if (d < 0.5) { const x = d / 0.5; return x * x; }
  return 1 - 0.07 * Math.sin(clamp01((d - 0.5) / 0.18) * Math.PI);
}
function poseSkeleton(r, p, dt) {
  const B = r.b, t = num(p.t), walk = clamp01(num(p.walk)), hurt = clamp01(num(p.hurt)), dead = clamp01(num(p.dead)), aim = clamp01(num(p.aim));
  const yaw = Math.max(-1.2, Math.min(1.2, num(p.headYaw))), pitch = Math.max(-0.9, Math.min(0.9, num(p.headPitch)));
  const ph = r.phase, sw = walk * (1 - smooth(0, 0.35, dead)), k = r.seed * 13;
  const J = (i, amp) => step(t, 9 + (i % 3) * 2, k + i) * amp * (0.6 + 0.6 * walk + 1.2 * hurt) * (1 - dead); // twitches
  const raise = smooth(0.02, 0.3, aim), pull = smooth(0.2, 0.95, aim);
  const a = r.sw, swipe = a >= 0 ? smooth(0, 0.2, a) * (1 - smooth(0.35, 1, a)) : 0; // a bony swat if asked to attack
  // legs: stiff swinging, little knee
  B.thighL.rotation.set(-0.5 * sw * Math.sin(ph) + J(1, 0.04) - 0.2 * raise, 0.1 * raise, 0.03 + 0.1 * raise);
  B.shinL.rotation.x = 0.06 + 0.5 * sw * Math.max(0, Math.cos(ph)) + 0.15 * raise;
  B.thighR.rotation.set(-0.5 * sw * Math.sin(ph + Math.PI) + J(2, 0.04) + 0.15 * raise, 0.05 * raise, -0.03 - 0.06 * raise);
  B.shinR.rotation.x = 0.06 + 0.5 * sw * Math.max(0, Math.cos(ph + Math.PI)) + 0.08 * raise;
  B.hips.position.y += -0.025 * sw * Math.abs(Math.cos(ph)) - 0.02 * raise;
  B.hips.rotation.set(0, 0.1 * sw * Math.sin(ph) - 0.35 * raise, 0.05 * sw * Math.sin(ph));
  // torso: upright, twitchy; side-on when aiming (left shoulder toward the target), flinches when hurt
  B.chest.rotation.set(0.06 + J(3, 0.03) - 0.3 * hurt + 0.3 * swipe, -0.15 * sw * Math.sin(ph) - 0.5 * raise + J(4, 0.03), -0.6 * B.hips.rotation.z + J(5, 0.02));
  // head: looks where told (while aiming it keeps facing the target through the turned body), cocks and twitches
  const cock = step(t, 0.7, k + 9) > 0.5 ? 0.22 : 0;
  B.head.rotation.set(-pitch * (1 - 0.5 * raise) + J(6, 0.08) - 0.25 * hurt, yaw + 0.85 * raise + J(7, 0.1), cock * (1 - raise) + J(8, 0.05));
  // jaw: chatters in bursts (always while drawing)
  const burst = step(t, 1.4, k + 11) > 0.1 || aim > 0.5 || hurt > 0.2;
  B.jaw.rotation.x = 0.05 + (burst ? 0.13 * Math.abs(Math.sin(t * 27 + r.seed)) : 0.02) + 0.35 * smooth(0.3, 0.7, dead);
  // arms, walking: the bow arm a little forward, the free arm swinging
  B.uArmL.rotation.set(-0.25 + 0.25 * sw * Math.sin(ph) + J(9, 0.05), 0, 0.08);
  B.fArmL.rotation.set(-0.25 + J(10, 0.05), 0, 0);
  B.uArmR.rotation.set(0.3 * sw * Math.sin(ph + Math.PI) + J(11, 0.06) - 1.3 * swipe, 0, -0.1 - 0.3 * swipe);
  B.fArmR.rotation.set(-0.3 + J(12, 0.06) - 0.4 * swipe, 0, 0);
  // the bow at rest
  B.tipF.rotation.x = -0.28 * pull; B.tipB.rotation.x = 0.28 * pull;
  B.string.position.y += BOW.pull * pull;
  B.arrow.scale.setScalar(aim > 0.1 && dead === 0 ? 1 : 1e-4);
  if (raise > 0) {
    // the bow arm points at the target: forward (model +Z) tipped up by the pitch, in the chest's space
    _qc.copy(B.hips.quaternion).multiply(B.chest.quaternion).invert();
    _v.set(0.0, Math.sin(pitch), Math.cos(pitch)).applyQuaternion(_qc).normalize();
    _q.setFromUnitVectors(_DOWN, _v); B.uArmL.quaternion.slerp(_q, raise);
    B.fArmL.quaternion.slerp(_q2.identity(), raise);
    // the draw hand goes to the string (nock) with a two-bone IK; the elbow out, back and level
    B.chest.updateMatrix(); chain(B.string, _m); _T.setFromMatrixPosition(_m); chain(B.chest, _m2).invert(); _T.applyMatrix4(_m2);
    _T.x -= 0.02; // hold the string from the inner side
    _pole.set(-1, 0.15, -0.8);
    r.restU.copy(B.uArmR.quaternion); r.restF.copy(B.fArmR.quaternion);
    ik(B.uArmR, B.fArmR, _T, _pole, 0.3, 0.305, smooth(0.0, 0.25, aim), r.restU, r.restF);
  }
  B.root.position.z += -0.04 * hurt;
  if (dead > 0) { // falls back, the legs fold, the bow arm flops
    const f = fallCurve(dead), buckle = Math.sin(Math.PI * clamp01(dead / 0.5));
    B.root.rotation.x = -f * 1.5; B.root.position.y += f * 0.09; B.root.position.z -= f * 0.05;
    B.thighL.rotation.x -= 0.7 * buckle; B.thighR.rotation.x -= 0.5 * buckle; B.shinL.rotation.x += 0.9 * buckle; B.shinR.rotation.x += 0.7 * buckle;
    B.uArmL.rotation.z += 0.5 * smooth(0.1, 0.5, dead); B.uArmR.rotation.z -= 0.6 * smooth(0.1, 0.5, dead); B.head.rotation.z += 0.35 * smooth(0.2, 0.6, dead);
  }
}

// ---------------------------------------------------------------- the factory
let rigSeed = 1;
export function createMobModels({ scene = null } = {}) {
  const shared = new Map(); let arrowGeo = null, arrowMat = null, fireMat = null; const rigs = new Set();
  function geometryOf(kind) {
    if (shared.has(kind)) return shared.get(kind);
    const m = kind === 'skeleton' ? buildSkeleton() : buildZombie(), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(m.color, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(m.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(m.skinWeight, 4));
    geo.setAttribute('glow', new THREE.BufferAttribute(m.glow, 1));
    geo.boundingSphere = new THREE.Sphere(new V3(0, 0.95, 0.2), 2.05); geo.name = 'mob-' + kind;
    const s = { geo, model: m }; shared.set(kind, s); return s;
  }
  function create(kind) {
    kind = kind === 'skeleton' ? 'skeleton' : 'zombie';
    const { geo, model } = geometryOf(kind);
    const bones = model.bones.map(([name, parent, pos]) => { const b = new THREE.Bone(); b.name = name; b.userData.parent = parent; b.userData.bind = pos; return b; });
    bones.forEach((b) => { const pp = b.userData.parent, pos = b.userData.bind, q = pp >= 0 ? model.bones[pp][2] : [0, 0, 0]; b.position.set(pos[0] - q[0], pos[1] - q[1], pos[2] - q[2]); b.userData.rest = b.position.clone(); if (pp >= 0) bones[pp].add(b); });
    const u = { uTint: { value: new THREE.Vector4(1, 1, 1, 0) }, uHurt: { value: 0 }, uBurn: { value: 0 }, uFade: { value: 0 }, uTime: { value: 0 } };
    const mat = mobMaterial(u), mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.add(bones[0]); mesh.bind(new THREE.Skeleton(bones, model.inverses.map((m) => m.clone())), new THREE.Matrix4());
    mesh.boundingSphere = new THREE.Sphere(new V3(0, 0.95, 0.2), 2.05); // covers every pose incl. lying down (no per-frame bounds)
    mesh.castShadow = true; mesh.receiveShadow = false; mesh.name = 'mob-' + kind;
    const object = new THREE.Group(); object.name = kind; object.add(mesh);
    const b = Object.fromEntries(bones.map((x) => [x.name, x]));
    const seed = rigSeed++;
    let fire = null, lastT = null, lastA = 0, lastPhase = null, disposed = false;
    const rig = {
      kind, object, mesh, bones: b, height: MOB_SIZE[kind].height, radius: MOB_SIZE[kind].radius, triangles: model.triangles, uniforms: u,
      b, list: bones, phase: (seed * 1.7) % TAU, swing: -1, sw: -1, seed: (seed * 0.618) % 1 * 10, restU: new THREE.Quaternion(), restF: new THREE.Quaternion(),
      get fire() { return fire; },
      setPose(p = {}) {
        if (disposed) return;
        const t = num(p.t); let dt = lastT == null ? 0 : t - lastT; if (!(dt >= 0 && dt < 0.25)) dt = 0; lastT = t;
        // stride phase: from the metres walked when given (feet don't slide), else from speed
        const stride = kind === 'zombie' ? 1.25 : 1.35, walk = clamp01(num(p.walk));
        if (Number.isFinite(p.phase) && lastPhase != null && Math.abs(p.phase - lastPhase) < 2) rig.phase += (p.phase - lastPhase) / stride * TAU;
        else rig.phase += dt * (0.6 + 1.5 * walk) * walk * TAU;
        lastPhase = Number.isFinite(p.phase) ? p.phase : null; rig.phase %= TAU * 64;
        // attack: a jump plays a swing of our own (0.6 s); a slow rise is used as the swing phase itself
        const a = clamp01(num(p.attack));
        if (a > lastA + 0.3) rig.swing = 0;
        if (rig.swing >= 0) { rig.swing += dt / 0.6; if (rig.swing >= 1) rig.swing = -1; }
        rig.sw = rig.swing >= 0 ? rig.swing : a > lastA && a > 0 ? a : -1;
        lastA = a;
        resetBones(rig);
        (kind === 'zombie' ? poseZombie : poseSkeleton)(rig, p, dt);
        const dead = clamp01(num(p.dead)), burn = clamp01(num(p.burn)), fade = smooth(0.6, 1, dead);
        u.uHurt.value = clamp01(num(p.hurt)); u.uBurn.value = Math.max(burn, 0.5 * smooth(0.3, 1, dead) * (burn > 0 ? 1 : 0)); u.uFade.value = fade; u.uTime.value = t;
        mesh.visible = dead < 1; mesh.castShadow = fade < 0.3;
        if (burn > 0.001 && dead < 1) {
          if (!fire) { fireMat ||= new THREE.MeshBasicMaterial({ vertexColors: true }); fire = makeFire(fireMat); object.add(fire); }
          fire.visible = true; updateFire(fire, t, burn * (1 - fade), seed * 101);
        } else if (fire) fire.visible = false;
      },
      setTint(r = 1, g = 1, bl = 1, amount = 0) { u.uTint.value.set(num(r, 1), num(g, 1), num(bl, 1), clamp01(num(amount))); },
      dispose() {
        if (disposed) return; disposed = true; rigs.delete(rig);
        if (object.parent) object.parent.remove(object);
        mat.dispose(); if (fire) { fire.geometry.dispose(); object.remove(fire); fire = null; }
      },
    };
    rig.setPose({});
    rigs.add(rig);
    if (scene) scene.add(object);
    return rig;
  }
  function createArrow() {
    if (!arrowGeo) {
      const m = buildArrow(); arrowGeo = new THREE.BufferGeometry();
      arrowGeo.setAttribute('position', new THREE.BufferAttribute(m.position, 3)); arrowGeo.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
      arrowGeo.setAttribute('color', new THREE.BufferAttribute(m.color, 3)); arrowGeo.computeBoundingSphere(); arrowGeo.name = 'mob-arrow';
      arrowMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    }
    const a = new THREE.Mesh(arrowGeo, arrowMat); a.name = 'arrow'; a.castShadow = true; a.userData.length = 0.72;
    a.dispose = () => { if (a.parent) a.parent.remove(a); };
    return a;
  }
  return {
    create, createArrow,
    get triangles() { return { zombie: geometryOf('zombie').model.triangles, skeleton: geometryOf('skeleton').model.triangles, arrow: buildArrow().triangles }; },
    dispose() {
      for (const r of [...rigs]) r.dispose();
      for (const s of shared.values()) s.geo.dispose(); shared.clear();
      if (arrowGeo) { arrowGeo.dispose(); arrowMat.dispose(); arrowGeo = arrowMat = null; }
      if (fireMat) { fireMat.dispose(); fireMat = null; }
    },
  };
}
