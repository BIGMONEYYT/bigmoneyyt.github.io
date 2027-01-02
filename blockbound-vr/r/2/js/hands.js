// BLOCKBOUND ape hands and arms (update 2). Our own model in the chunky low-poly ape style the player asked for:
// big flat-faceted hands with a thumb and two thick fingers, dark nails, double crease stripes on the pads, a lighter
// palm, a darker back with a tongue of warm dark fur from the wrist, and furry arms up to a shoulder estimated from the
// head. Both hands and both arms are one SkinnedMesh with 22 bones: ONE draw call, about 2.5k triangles. Geometry and
// colours are built in code here (vertex colours; no texture, no files).
//
// The hands are drawn where the collision put them (loco.left.last / loco.right.last, controller rotation), so they
// stop on surfaces, Gorilla style. Everything is loco.scale (the player's size) times the size-1 model below.
//
//   const hands = createHands({ scene, loco, input })
//   hands.update(dt)          after loco.step and the rig update, once a frame
//   hands.anchor(side)        Object3D in the fist; parent a held item to it. It carries the player's size (its world
//                             matrix includes loco.scale), so a held item grows with the player on its own: do NOT
//                             multiply a held item by loco.scale as well. Item axes (unchanged from update 1):
//                               origin  the middle of the closed fist (where a handle passes through)
//                               +Y      up along the fist: out of its thumb end (a handle's length, a blade's way)
//                               +Z      forward out of the fist: the way the knuckles punch (a pick's head, a block's front)
//                               +X      = Y x Z
//                             In grip space (before the small visual tune below) +Y is grip -Z and +Z is grip -Y.
//   hands.tip(side, out)      world point at the front of the knuckles (where a punch lands) -> out (Vector3)
//   hands.touching(side)      -> { id, x, y, z } the block that hand is resting on now (from the movement's contact;
//                             a 0.15 s grace covers the frames a planted hand slides or lifts a hair), or null. Water is
//                             not a block to rest on. The object is reused per hand: read it, don't keep it.
//   hands.hold(side, amount)  optional: keep that hand's fingers closed at least this much (0..1) while holding something
//   hands.setVisible(bool)
//   hands.arm(side)           -> { shoulder, elbow, wrist, reach, straight } this frame's arm (world), read only
import * as THREE from 'three';

// The drawn hand is the controller's grip frame turned a little so a naturally held controller shows a palm that faces
// down and in rather than straight in (roll, about the fingers) and a slightly raised wrist (pitch). Right hand; the
// left hand is its mirror image. xrinput.gripQuat undoes this for the laptop's pretend arms.
export const HAND_TUNE = { roll: 28 * Math.PI / 180, pitch: 8 * Math.PI / 180 };
const _ty = new THREE.Quaternion(), _tz = new THREE.Quaternion(), _ay = new THREE.Vector3(0, 1, 0), _az = new THREE.Vector3(0, 0, 1);
export function tuneQuat(side, out) {
  const s = side === 'left' ? -1 : 1;
  _ty.setFromAxisAngle(_ay, s * HAND_TUNE.roll); _tz.setFromAxisAngle(_az, s * HAND_TUNE.pitch);
  return out.copy(_ty).multiply(_tz);
}

// ---------------------------------------------------------------- the model (size 1, metres, RIGHT hand frame)
// Hand frame: fingers point -Y, the wrist is +Y, the back of the hand is +X (the palm faces -X), the thumb is toward -Z.
export const ARM = {
  shoulder: [0.19, -0.26, 0.06], // from the eyes, in the head's yaw frame (x out to the side, y up, z back), x S
  reach: 0.5,                     // first guess of shoulder-to-wrist with the arm straight (grows to the player's own)
  reachMin: 0.4, reachMax: 0.7,   // the estimate stays in here
  hideNearEyes: 0.25,             // arm parts closer than this (x S) to the eyes are not drawn (never see into your arm)
};
export const HAND_SIZE = 1.45;        // the hand is drawn this much bigger than the model below (big Gilla-style paws)
const WRIST = [0.012, 0.066, 0];      // where the arm meets the hand (model units)
const LF = 0.28, LU = 0.28;           // model forearm and upper arm (the drawn ones stretch to the player's reach)
const KNUCKLE_Y = -0.046, FINGER_X = 0.013;
const FINGERS = [ // index (follows the trigger), then the other finger (follows the grip)
  { z: -0.0265, l: [0.052, 0.040, 0.034], rx: 0.0195, rz: 0.0215 },
  { z: 0.0275, l: [0.050, 0.038, 0.033], rx: 0.019, rz: 0.021 },
];
const THUMB = { root: new THREE.Vector3(-0.002, 0.018, -0.047), l: [0.042, 0.035], rx: 0.019, rz: 0.0205 };
const THUMB_OPEN = new THREE.Vector3(-0.12, -0.6, -0.79).normalize(), THUMB_SHUT = new THREE.Vector3(-0.58, -0.5, 0.64).normalize();
export const FIST = new THREE.Vector3(-0.016, -0.036, 0);      // anchor origin (right hand, model units)
export const KNUCKLES = new THREE.Vector3(0.008, -0.064, -0.002); // tip(): the front of the closed fist (model units)

const COL = {
  palm: new THREE.Color('#c9a590'), back: new THREE.Color('#9d7a69'), nail: new THREE.Color('#2a2220'), crease: new THREE.Color('#4a3129'),
  furA: new THREE.Color('#6a4226'), furB: new THREE.Color('#7e5130'), furC: new THREE.Color('#54331e'),
};

// bones of one side (the left side's are these + PER)
export const BONES = { hand: 0, f0: 1, f1: 4, thumb: 7, fore: 9, upper: 10, per: 11 };
const B = BONES, PER = BONES.per;

// Seeded hash for the facet jitter and shade variation (the same model every load).
function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = Math.imul(n, 9); n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; }

// Builds both sides: positions (non-indexed triangles, bind space), colours, skin indices/weights, an arm mask (1 where
// the near-the-eyes cut applies) and each bone's bind matrix. Pure (no WebGL): node tests use it.
export function buildHandModel() {
  const bindR = Array.from({ length: PER }, () => new THREE.Matrix4());
  for (let f = 0; f < 2; f++) { const F = FINGERS[f]; let y = KNUCKLE_Y; for (let k = 0; k < 3; k++) { bindR[B.f0 + f * 3 + k].makeTranslation(FINGER_X, y, F.z); y -= F.l[k]; } }
  const qOpen = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), THUMB_OPEN), ONE = new THREE.Vector3(1, 1, 1);
  bindR[B.thumb].compose(THUMB.root, qOpen, ONE);
  bindR[B.thumb + 1].compose(THUMB.root.clone().addScaledVector(THUMB_OPEN, THUMB.l[0]), qOpen, ONE);
  bindR[B.fore].makeTranslation(WRIST[0], WRIST[1], WRIST[2]);
  bindR[B.upper].makeTranslation(WRIST[0], WRIST[1] + LF, WRIST[2]);

  const c = new THREE.Color(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const tris = []; let seed = 1;
  function emit(p, w, inside, color, mask) {
    e1.subVectors(p[1], p[0]); e2.subVectors(p[2], p[0]); n.crossVectors(e1, e2);
    const cen = p[0].clone().add(p[1]).add(p[2]).multiplyScalar(1 / 3);
    if (n.dot(cen.sub(inside)) < 0) { p = [p[0], p[2], p[1]]; w = [w[0], w[2], w[1]]; } // wind outward
    tris.push({ p, w, color: color.clone(), mask });
  }
  // A tube: rings of `sides` points in a frame (axis = the frame's Y), joined by quads, optional cone caps (apex y).
  // ring = { y, rx, rz, cx?, cz?, w: [[bone, weight], ...], mask?, rough? }. shade(face) -> Color.
  function tube(frameM, rings, sides, shade, capStart, capEnd, rot = 0, jitter = 0.08) {
    const pts = rings.map((r, i) => {
      const a = [];
      for (let k = 0; k < sides; k++) {
        const t = rot + (k / sides) * Math.PI * 2, j = 1 + (hash(seed * 977 + i * 31 + k * 7) - 0.5) * 2 * jitter * (r.rough ?? 1);
        a.push(new THREE.Vector3((r.cx || 0) + r.rx * j * Math.cos(t), r.y, (r.cz || 0) + r.rz * j * Math.sin(t)).applyMatrix4(frameM));
      }
      return a;
    });
    seed++;
    const centre = (r) => new THREE.Vector3(r.cx || 0, r.y, r.cz || 0).applyMatrix4(frameM);
    for (let i = 0; i + 1 < rings.length; i++) {
      const A = pts[i], P2 = pts[i + 1], mid = centre(rings[i]).add(centre(rings[i + 1])).multiplyScalar(0.5), mask = Math.max(rings[i].mask || 0, rings[i + 1].mask || 0);
      for (let k = 0; k < sides; k++) {
        const k2 = (k + 1) % sides, face = { ring: i, ang: rot + ((k + 0.5) / sides) * Math.PI * 2, y0: rings[i].y, y1: rings[i + 1].y, k };
        emit([A[k], A[k2], P2[k2]], [rings[i].w, rings[i].w, rings[i + 1].w], mid, shade(face), mask);
        emit([A[k], P2[k2], P2[k]], [rings[i].w, rings[i + 1].w, rings[i + 1].w], mid, shade(face), mask);
      }
    }
    const cap = (i, apexY) => {
      const r = rings[i], P = pts[i], apex = new THREE.Vector3(r.cx || 0, apexY, r.cz || 0).applyMatrix4(frameM), cc = centre(r), inside = cc.clone().lerp(apex, -0.5);
      for (let k = 0; k < sides; k++) emit([P[k], P[(k + 1) % sides], apex], [r.w, r.w, r.w], inside, shade({ ring: i, ang: rot + ((k + 0.5) / sides) * Math.PI * 2, cap: true, k, y0: r.y, y1: apexY }), r.mask || 0);
    };
    if (capStart != null) cap(0, capStart);
    if (capEnd != null) cap(rings.length - 1, capEnd);
  }
  const vary = (base, f, amt = 0.06) => c.copy(base).multiplyScalar(1 + (hash(seed * 131 + f.k * 17 + f.ring * 5 + (f.cap ? 3 : 0)) - 0.5) * 2 * amt);
  const one = (b) => [[b, 1]];
  const blend = (a, b, t) => (t <= 0 ? one(a) : t >= 1 ? one(b) : [[a, 1 - t], [b, t]]);

  // --- palm: a flattened 10-sided block from the wrist to the knuckles
  tube(new THREE.Matrix4(), [
    { y: 0.064, rx: 0.021, rz: 0.040, cx: 0.014 }, { y: 0.040, rx: 0.025, rz: 0.048, cx: 0.014 }, { y: 0.008, rx: 0.027, rz: 0.054, cx: 0.013 },
    { y: -0.022, rx: 0.026, rz: 0.056, cx: 0.012 }, { y: -0.046, rx: 0.022, rz: 0.052, cx: 0.012, rough: 0.5 },
  ].map((r) => ({ ...r, w: one(B.hand) })), 10, (f) => {
    const back = Math.cos(f.ang) > 0.05, midY = (f.y0 + f.y1) / 2;
    if (back && !f.cap && midY > 0.0 && Math.abs(Math.sin(f.ang)) < 0.75) return vary(hash(f.k * 3 + f.ring) > 0.5 ? COL.furA : COL.furB, f, 0.1); // fur tongue
    return vary(back ? COL.back : COL.palm, f);
  }, 0.072, -0.052);

  // --- a digit: 6 sides, n bones, double crease stripes on the pad at each joint, a dark nail over the back of the tip.
  // frameM: bind frame of its first bone (the digit lies along -Y); padAngle: where the pad faces in that frame's XZ.
  const digit = (frameM, l, rx, rz, b0, nBones, padAngle, start = -0.016) => {
    const L = l.reduce((a, b) => a + b, 0), J = []; let acc = 0; for (let k = 0; k < nBones - 1; k++) { acc += l[k]; J.push(acc); }
    const S = [start, 0.0, 0.004, 0.008];
    for (let k = 0; k < J.length; k++) { const j = J[k], prev = k ? J[k - 1] : 0; S.push((prev + j) / 2, j - 0.008, j - 0.0045, j - 0.001, j + 0.0025, j + 0.009); }
    S.push((J.at(-1) + L) / 2 - 0.004, L - 0.0135, L - 0.006);
    const weightAt = (s) => { for (let k = 0; k < J.length; k++) { const j = J[k]; if (s < j - 0.008) return one(b0 + k); if (s <= j + 0.008) return blend(b0 + k, b0 + k + 1, (s - (j - 0.008)) / 0.016); } return one(b0 + nBones - 1); };
    const rings = S.map((s) => {
      const bulge = J.some((j) => Math.abs(s - j) < 0.005) ? 1.06 : 1, taper = 1 - 0.16 * Math.max(0, s) / L, tip = s > L - 0.01 ? 0.78 : 1;
      return { y: -s, rx: rx * bulge * taper * tip, rz: rz * bulge * taper * tip, w: weightAt(s), rough: 0.7 };
    });
    const band = (s0, s1, f) => -f.y0 >= s0 - 1e-6 && -f.y1 <= s1 + 1e-6;
    tube(frameM, rings, 6, (f) => {
      const toPad = Math.cos(f.ang - padAngle), pad = toPad > 0.2, nail = toPad < -0.3;
      if (f.cap) return toPad < 0.2 ? vary(COL.nail, f, 0.04) : vary(COL.palm, f);
      if (toPad < -0.1 && -f.y0 >= L - 0.0135) return vary(COL.nail, f, 0.04);
      if (pad) {
        for (const j of J) if (band(j - 0.008, j - 0.0045, f) || band(j - 0.001, j + 0.0025, f)) return vary(COL.crease, f, 0.05);
        if (band(0.004, 0.008, f)) return vary(COL.crease, f, 0.05);
      }
      return vary(toPad > -0.2 ? COL.palm : COL.back, f);
    }, null, -L - 0.004, padAngle - Math.PI / 6);
  };
  for (let f = 0; f < 2; f++) { const F = FINGERS[f]; digit(new THREE.Matrix4().makeTranslation(FINGER_X, KNUCKLE_Y, F.z), F.l, F.rx, F.rz, B.f0 + f * 3, 3, Math.PI); }
  { // thumb, in its own bind frame (along -Y, turned to point forward-out); its pad faces the palm and the fingers
    const inv = qOpen.clone().invert(), pad = new THREE.Vector3(-0.55, 0.1, 0.83).normalize().applyQuaternion(inv);
    digit(bindR[B.thumb], THUMB.l, THUMB.rx, THUMB.rz, B.thumb, 2, Math.atan2(pad.z, pad.x), -0.03);
  }
  // --- arm: a furry cuff (its lower edge moves with the hand) + forearm + elbow + upper arm, 10 sides of dark warm fur
  tube(bindR[B.fore], [
    { y: -0.036, rx: 0.036, rz: 0.050, cx: 0.004, w: one(B.hand), rough: 2.2 },
    { y: -0.012, rx: 0.044, rz: 0.058, cx: 0.004, w: one(B.hand), rough: 1.6 },
    { y: 0.016, rx: 0.046, rz: 0.057, w: blend(B.hand, B.fore, 0.6), rough: 1.2 },
    { y: 0.05, rx: 0.040, rz: 0.047, w: one(B.fore), mask: 1 },
    { y: 0.11, rx: 0.045, rz: 0.050, w: one(B.fore), mask: 1 },
    { y: 0.17, rx: 0.047, rz: 0.051, w: one(B.fore), mask: 1 },
    { y: LF - 0.05, rx: 0.042, rz: 0.045, w: one(B.fore), mask: 1 },
    { y: LF - 0.018, rx: 0.042, rz: 0.044, w: blend(B.fore, B.upper, 0.25), mask: 1 },
    { y: LF + 0.006, rx: 0.044, rz: 0.045, w: blend(B.fore, B.upper, 0.55), mask: 1 },
    { y: LF + 0.03, rx: 0.045, rz: 0.047, w: blend(B.fore, B.upper, 0.85), mask: 1 },
    { y: LF + 0.09, rx: 0.047, rz: 0.049, w: one(B.upper), mask: 1 },
    { y: LF + 0.16, rx: 0.051, rz: 0.052, w: one(B.upper), mask: 1 },
    { y: LF + LU - 0.04, rx: 0.056, rz: 0.056, w: one(B.upper), mask: 1 },
    { y: LF + LU, rx: 0.05, rz: 0.05, w: one(B.upper), mask: 1 },
  ], 10, (f) => vary([COL.furA, COL.furB, COL.furC][Math.floor(hash(seed * 7 + f.ring * 13 + f.k * 29) * 3)], f, 0.07), null, LF + LU + 0.045, 0.2, 0.1);

  // the right side, then the left as its mirror image (x -> -x, winding flipped, bind matrices mirrored)
  const pos = [], col = [], si = [], sw = [], arm = [], binds = [], MIR = new THREE.Matrix4().makeScale(-1, 1, 1);
  for (let side = 0; side < 2; side++) {
    const s = side ? -1 : 1, off = side * PER, order = s < 0 ? [0, 2, 1] : [0, 1, 2];
    for (const t of tris) for (const q of order) {
      pos.push(t.p[q].x * s, t.p[q].y, t.p[q].z); col.push(t.color.r, t.color.g, t.color.b); arm.push(t.mask);
      const w = t.w[q]; for (let k = 0; k < 4; k++) { si.push(w[k] ? w[k][0] + off : 0); sw.push(w[k] ? w[k][1] : 0); }
    }
    for (let b = 0; b < PER; b++) binds.push(s > 0 ? bindR[b].clone() : MIR.clone().multiply(bindR[b]).multiply(MIR));
  }
  return { position: new Float32Array(pos), color: new Float32Array(col), skinIndex: new Uint16Array(si), skinWeight: new Float32Array(sw), armMask: new Float32Array(arm), binds, triangles: pos.length / 9 };
}

// In place: S * m * S with S = diag(-1, 1, 1) (the left hand is the right hand seen in a mirror across its X).
function mirror(m) { const e = m.elements; e[1] = -e[1]; e[2] = -e[2]; e[4] = -e[4]; e[8] = -e[8]; e[12] = -e[12]; return m; }

export function createHands({ scene, loco, input }) {
  const model = buildHandModel();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(model.position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(model.color, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(model.skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(model.skinWeight, 4));
  geo.setAttribute('armMask', new THREE.BufferAttribute(model.armMask, 1));
  geo.computeVertexNormals(); // non-indexed: flat facet normals
  // The arm is cut away near the eyes, so you never look into your own shoulder.
  const hide = { centre: { value: new THREE.Vector3(0, -1e6, 0) }, radius: { value: 0 } };
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uHideC = hide.centre; sh.uniforms.uHideR = hide.radius;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float armMask;\nvarying float vArm;\nvarying vec3 vHideP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvArm = armMask;\nvHideP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uHideC;\nuniform float uHideR;\nvarying float vArm;\nvarying vec3 vHideP;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vArm > 0.5 && distance(vHideP, uHideC) < uHideR) discard;');
  };
  mat.customProgramCacheKey = () => 'blockbound-hands-2';
  // Bones are not in the scene: their world matrices are written here every frame.
  const bones = Array.from({ length: PER * 2 }, () => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
  const skeleton = new THREE.Skeleton(bones, model.binds.map((m) => m.clone().invert()));
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false; mesh.name = 'hands';
  scene.add(mesh);

  const M = new THREE.Matrix4(), P = new THREE.Matrix4(), T = new THREE.Matrix4(), Q = new THREE.Quaternion(), tq = new THREE.Quaternion(), q1 = new THREE.Quaternion();
  const sc = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), v1 = new THREE.Vector3(), d1 = new THREE.Vector3(), d2 = new THREE.Vector3();
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), NEG_Y = new THREE.Vector3(0, -1, 0);
  const u = new THREE.Vector3(), e = new THREE.Vector3(), o = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), W = new THREE.Vector3();
  const qOpen = new THREE.Quaternion().setFromUnitVectors(NEG_Y, THUMB_OPEN);
  let visible = true;

  const makeSide = (side) => {
    const s = side === 'left' ? -1 : 1, root = new THREE.Object3D(), anchor = new THREE.Object3D();
    root.name = 'hand-' + side; root.matrixAutoUpdate = false; anchor.name = 'anchor-' + side;
    anchor.position.set(FIST.x * s, FIST.y, FIST.z).multiplyScalar(HAND_SIZE);
    // +Y = -Z (thumb end), +Z = -Y (knuckles), +X = -X: the same matrix for both hands (it has no X-mixing terms)
    anchor.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -1, 0)));
    root.add(anchor); scene.add(root);
    return { side, s, root, anchor, hold: 0, curl: { index: 0.2, grip: 0.2, thumb: 0.2 }, off: side === 'left' ? PER : 0,
      reach: ARM.reach, shoulder: new THREE.Vector3(), wrist: new THREE.Vector3(), elbow: new THREE.Vector3(), straight: false, grace: 0,
      touch: { id: -1, x: 0, y: 0, z: 0 } };
  };
  const L = makeSide('left'), R = makeSide('right');

  // Bone world matrix from a pose given in the RIGHT hand frame (mirrored for the left), under the hand's root.
  const HS = new THREE.Matrix4().makeScale(HAND_SIZE, HAND_SIZE, HAND_SIZE);
  function handBone(h, i, local) { M.copy(local); if (h.s < 0) mirror(M); bones[h.off + i].matrixWorld.multiplyMatrices(h.root.matrix, M.premultiply(HS)); }

  function side(h, dt) {
    const hand = loco[h.side], S = loco.scale || 1, inp = input && input[h.side], f = inp && inp.fingers, k = Math.min(1, dt * 20);
    // curls: the trigger closes the index, the grip the other finger, the thumb follows A/B/stick touches
    const gi = f ? f.index : 0.2, gg = f ? f.grip : 0.2, gt = f ? f.thumb : 0.2;
    h.curl.index += (Math.max(gi, h.hold) - h.curl.index) * k; h.curl.grip += (Math.max(gg, h.hold) - h.curl.grip) * k; h.curl.thumb += (Math.max(gt, h.hold * 0.9) - h.curl.thumb) * k;
    // root: collided position, controller rotation, visual tune, the player's size
    Q.copy(hand.rotation).multiply(tuneQuat(h.side, tq));
    h.root.matrix.compose(hand.last, Q, sc.set(S, S, S)); h.root.matrixWorldNeedsUpdate = true; h.root.updateMatrixWorld(true);
    bones[h.off + B.hand].matrixWorld.multiplyMatrices(h.root.matrix, HS);
    // fingers: each joint hinges about the knuckle line (Z) toward the palm (-X)
    for (let n = 0; n < 2; n++) {
      const F = FINGERS[n], c = n === 0 ? h.curl.index : h.curl.grip;
      P.makeTranslation(FINGER_X, KNUCKLE_Y, F.z);
      for (let j = 0; j < 3; j++) { if (j) P.multiply(T.makeTranslation(0, -F.l[j - 1], 0)); P.multiply(T.makeRotationZ(-[0.12 + c * 1.45, 0.1 + c * 1.55, 0.06 + c * 1.05][j])); handBone(h, B.f0 + n * 3 + j, P); }
    }
    // thumb: swings from pointing forward-out to lying across the palm, its tip joint bending further
    const ct = h.curl.thumb;
    d1.copy(THUMB_OPEN).lerp(THUMB_SHUT, ct * 0.82).normalize(); d2.copy(THUMB_OPEN).lerp(THUMB_SHUT, Math.min(1, ct * 1.15 + 0.08)).normalize();
    q1.setFromUnitVectors(THUMB_OPEN, d1).multiply(qOpen); P.compose(THUMB.root, q1, ONE); handBone(h, B.thumb, P);
    v1.copy(THUMB.root).addScaledVector(d1, THUMB.l[0]); q1.setFromUnitVectors(THUMB_OPEN, d2).multiply(qOpen); P.compose(v1, q1, ONE); handBone(h, B.thumb + 1, P);
    arm(h, S, dt);
    // the block this hand rests on (for "open the station your hand is on")
    const sf = hand.surface;
    if (hand.touching && sf && sf.id >= 0 && sf.type !== 'water') { h.touch.id = sf.id; h.touch.x = sf.x; h.touch.y = sf.y; h.touch.z = sf.z; h.grace = 0.15; }
    else h.grace = Math.max(0, h.grace - dt);
  }

  // Arm: shoulder from the head (yaw only), wrist at the drawn hand, two-bone IK with the elbow bending down and away from
  // the body, never in across it. Straight (stretched if need be) whenever the wrist is at or past the arm's reach.
  function arm(h, S, dt) {
    const s = h.s;
    fwd.set(0, 0, -1).applyQuaternion(loco.headRotation); fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) { fwd.set(0, 0, -1).applyQuaternion(loco.rotation); fwd.y = 0; }
    fwd.normalize(); right.crossVectors(fwd, UP).normalize();
    h.shoulder.copy(loco.head).addScaledVector(right, s * ARM.shoulder[0] * S).addScaledVector(UP, ARM.shoulder[1] * S).addScaledVector(fwd, -ARM.shoulder[2] * S);
    h.wrist.set(WRIST[0] * s, WRIST[1], WRIST[2]).multiplyScalar(HAND_SIZE).applyMatrix4(h.root.matrix);
    u.subVectors(h.wrist, h.shoulder); const d = u.length(); if (d > 1e-6) u.multiplyScalar(1 / d); else u.set(0, -1, 0);
    // the player's own reach: grows at once to a longer straight arm, drifts slowly back toward what it sees
    const dn = d / S;
    if (dn > h.reach) h.reach += (Math.min(ARM.reachMax, dn) - h.reach) * Math.min(1, dt * 3);
    else h.reach += (Math.max(ARM.reachMin, dn) - h.reach) * Math.min(1, dt * 0.03);
    const half = h.reach * S / 2;
    h.straight = d >= 2 * half;
    if (h.straight) h.elbow.copy(h.shoulder).addScaledVector(u, d / 2);
    else {
      // bend direction: down and out, a little back; any part of it toward the body (inward) is taken out
      o.copy(right).multiplyScalar(s); e.set(0, -1, 0).addScaledVector(o, 0.9).addScaledVector(fwd, -0.25);
      e.addScaledVector(u, -e.dot(u));
      X.copy(o).addScaledVector(u, -o.dot(u)); const ol = X.length();
      if (ol > 1e-3) { X.multiplyScalar(1 / ol); const kk = e.dot(X); if (kk < 0) e.addScaledVector(X, -kk); }
      if (e.lengthSq() < 1e-8) { if (ol > 1e-3) e.copy(X); else e.set(0, -1, 0).addScaledVector(u, u.y); }
      e.normalize();
      h.elbow.copy(h.shoulder).addScaledVector(u, d / 2).addScaledVector(e, Math.sqrt(Math.max(0, half * half - d * d / 4)));
    }
    // forearm bone: origin at the wrist, +Y to the elbow (stretched to its length), +X the hand's own X (so the cuff and
    // the hand don't twist apart); upper arm: origin at the elbow, +Y to the shoulder, +X carried over from the forearm.
    const rm = h.root.matrix.elements;
    Y.subVectors(h.elbow, h.wrist); let lf = Y.length(); if (lf < 1e-6) { Y.set(rm[4], rm[5], rm[6]).normalize(); lf = 1e-6; } else Y.multiplyScalar(1 / lf);
    X.set(rm[0], rm[1], rm[2]).normalize(); X.addScaledVector(Y, -X.dot(Y));
    if (X.lengthSq() < 1e-6) { X.set(rm[8], rm[9], rm[10]).normalize(); X.addScaledVector(Y, -X.dot(Y)); }
    X.normalize(); Z.crossVectors(X, Y);
    setBone(bones[h.off + B.fore].matrixWorld, h.wrist, X, Y, Z, S, lf / LF);
    Y.subVectors(h.shoulder, h.elbow); let lu = Y.length(); if (lu < 1e-6) { lu = 1e-6; Y.copy(u).negate(); } else Y.multiplyScalar(1 / lu);
    X.addScaledVector(Y, -X.dot(Y)); if (X.lengthSq() < 1e-6) X.crossVectors(Y, fwd); X.normalize(); Z.crossVectors(X, Y);
    setBone(bones[h.off + B.upper].matrixWorld, h.elbow, X, Y, Z, S, lu / LU);
  }
  function setBone(m, p, x, y, z, s, along) {
    const a = m.elements;
    a[0] = x.x * s; a[1] = x.y * s; a[2] = x.z * s; a[3] = 0;
    a[4] = y.x * along; a[5] = y.y * along; a[6] = y.z * along; a[7] = 0;
    a[8] = z.x * s; a[9] = z.y * s; a[10] = z.z * s; a[11] = 0;
    a[12] = p.x; a[13] = p.y; a[14] = p.z; a[15] = 1;
  }

  return {
    mesh,
    update(dt) {
      if (input && input.setSwimming) input.setSwimming(!!loco.inWater);
      side(L, dt); side(R, dt);
      hide.centre.value.copy(loco.head); hide.radius.value = ARM.hideNearEyes * (loco.scale || 1);
      mesh.visible = visible;
    },
    anchor(s) { return s === 'left' ? L.anchor : R.anchor; },
    tip(s, out = new THREE.Vector3()) { const h = s === 'left' ? L : R; return out.set(KNUCKLES.x * h.s, KNUCKLES.y, KNUCKLES.z).multiplyScalar(HAND_SIZE).applyMatrix4(h.root.matrix); },
    touching(s) { const h = s === 'left' ? L : R; return h.grace > 0 && h.touch.id >= 0 ? h.touch : null; },
    arm(s) { const h = s === 'left' ? L : R; return { shoulder: h.shoulder, elbow: h.elbow, wrist: h.wrist, reach: h.reach * (loco.scale || 1), straight: h.straight }; },
    hold(s, amount) { (s === 'left' ? L : R).hold = Math.max(0, Math.min(1, +amount || 0)); },
    setVisible(b) { visible = !!b; mesh.visible = visible; L.root.visible = R.root.visible = visible; },
    _hide: hide, _bones: bones,
  };
}
