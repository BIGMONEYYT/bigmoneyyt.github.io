// BLOCKBOUND ape hands: chunky blocky paws with a short furry forearm, drawn where the collision put each hand
// (loco.left.last / loco.right.last, controller rotation) so they stop on surfaces, Gorilla style.
// Every box of both hands is one instance of one InstancedMesh: a single draw call.
//
//   const hands = createHands({ scene, loco, input })
//   hands.update(dt)          after loco.step and the rig update, once a frame
//   hands.anchor(side)        Object3D in the palm; parent a held item to it. Item axes:
//                               origin  the middle of the closed fist (where a handle passes through)
//                               +Y      up along the fist: out of its thumb end (a handle's length, a blade's way)
//                               +Z      forward out of the fist: the way the knuckles punch (a pick's head, a block's front)
//                               +X      = Y x Z
//                             In grip space (before the small visual tune below) +Y is grip -Z and +Z is grip -Y.
//   hands.tip(side, out)      world point at the front of the knuckles (where a punch lands) -> out (Vector3)
//   hands.hold(side, amount)  optional: keep that hand's fingers closed at least this much (0..1) while holding something
//   hands.setVisible(bool)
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

const FUR = new THREE.Color('#8a5330'), FUR_DARK = new THREE.Color('#633b22'), SKIN = new THREE.Color('#d6ab84'), NAIL = new THREE.Color('#b98c67');

// Part layout of the RIGHT hand in its own frame: fingers point -Y, back of the hand +X, thumb toward -Z, palm faces -X.
// Fingers index..pinky sit from -Z to +Z. Metres; a little bigger than a human hand.
const FINGERS = [
  { z: -0.0345, l1: 0.047, l2: 0.037, w: 0.021 },
  { z: -0.0115, l1: 0.051, l2: 0.039, w: 0.021 },
  { z: 0.0115, l1: 0.047, l2: 0.036, w: 0.021 },
  { z: 0.034, l1: 0.039, l2: 0.031, w: 0.019 },
];
const FIST = new THREE.Vector3(-0.014, -0.028, 0);    // anchor origin (right hand)
const KNUCKLES = new THREE.Vector3(0.004, -0.07, -0.004); // tip()
const THUMB_ROOT = new THREE.Vector3(-0.004, 0.016, -0.045);
const THUMB_OPEN = new THREE.Vector3(-0.12, -0.6, -0.79).normalize(), THUMB_SHUT = new THREE.Vector3(-0.55, -0.55, 0.62).normalize();

export function createHands({ scene, loco, input }) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const PER = 2 + 4 + FINGERS.length * 4 + 4 + 2; // palm, pad, 4 knuckles, finger segs+pads, thumb segs+pads, cuff, forearm
  const mesh = new THREE.InstancedMesh(geo, mat, PER * 2);
  mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false; mesh.name = 'hands';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);

  const M = new THREE.Matrix4(), P = new THREE.Matrix4(), S = new THREE.Matrix4(), Q = new THREE.Quaternion(), T = new THREE.Vector3();
  const sc = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), tq = new THREE.Quaternion();
  const d1 = new THREE.Vector3(), d2 = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3();
  const sh = new THREE.Vector3(), wr = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), Zax = new THREE.Vector3(0, 0, 1), NEG_Y = new THREE.Vector3(0, -1, 0);
  let visible = true;

  const makeSide = (side) => {
    const s = side === 'left' ? -1 : 1, root = new THREE.Object3D(), anchor = new THREE.Object3D();
    root.name = 'hand-' + side; root.matrixAutoUpdate = false; anchor.name = 'anchor-' + side;
    anchor.position.set(FIST.x * s, FIST.y, FIST.z);
    // +Y = -Z (thumb end), +Z = -Y (knuckles), +X = -X: the same matrix for both hands (it has no X-mixing terms)
    anchor.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -1, 0)));
    root.add(anchor); scene.add(root);
    return { side, s, root, anchor, hold: 0, curl: { index: 0.2, grip: 0.2, thumb: 0.2 }, base: side === 'left' ? 0 : PER };
  };
  const L = makeSide('left'), R = makeSide('right');
  // colours never change
  for (const h of [L, R]) {
    let i = h.base; const put = (c) => mesh.setColorAt(i++, c);
    put(FUR); put(SKIN); for (let k = 0; k < 4; k++) put(FUR_DARK);
    for (let k = 0; k < FINGERS.length; k++) { put(FUR); put(SKIN); put(FUR); put(NAIL); }
    put(FUR); put(SKIN); put(FUR); put(NAIL); put(FUR_DARK); put(FUR);
  }
  mesh.instanceColor.needsUpdate = true;

  // One box: hand-frame (right-handed layout) transform `local` with size (w, h, d), mirrored for the left hand.
  function box(h, idx, local, w, hh, d) {
    M.copy(local); M.scale(sc.set(w, hh, d));
    if (h.s < 0) mirror(M);
    P.multiplyMatrices(h.root.matrix, M); mesh.setMatrixAt(idx, P);
  }
  // Box at hand-frame position (x,y,z), unrotated.
  function boxAt(h, idx, x, y, z, w, hh, d) { S.makeTranslation(x, y, z); box(h, idx, S, w, hh, d); }

  function side(h, loc, inp, dt) {
    const hand = loco[h.side], k = Math.min(1, dt * 20), f = inp && inp.fingers;
    // curls: grip closes middle/ring/pinky, trigger the index, thumb from the thumb rest
    const gi = f ? f.index : 0.2, gg = f ? f.grip : 0.2, gt = f ? f.thumb : 0.2;
    h.curl.index += (Math.max(gi, h.hold) - h.curl.index) * k; h.curl.grip += (Math.max(gg, h.hold) - h.curl.grip) * k; h.curl.thumb += (Math.max(gt, h.hold * 0.9) - h.curl.thumb) * k;
    // root: collided position, controller rotation, visual tune
    Q.copy(hand.rotation).multiply(tuneQuat(h.side, tq));
    h.root.matrix.compose(hand.last, Q, sc.set(1, 1, 1)); h.root.matrixWorldNeedsUpdate = true; h.root.updateMatrixWorld(true);
    let i = h.base;
    boxAt(h, i++, 0.012, 0, 0, 0.036, 0.1, 0.096);            // palm block
    boxAt(h, i++, -0.0085, 0.004, 0.001, 0.008, 0.084, 0.082); // palm pad
    for (const fg of FINGERS) boxAt(h, i++, 0.031, -0.045, fg.z, 0.012, 0.02, fg.w + 0.002); // knuckle bumps on the back
    for (let n = 0; n < FINGERS.length; n++) {
      const fg = FINGERS[n], c = n === 0 ? h.curl.index : Math.min(1, h.curl.grip * (n === 3 ? 1.08 : 1));
      const a1 = 0.18 + c * 1.38, a2 = 0.12 + c * 1.5;
      // segment 1 hinges at the knuckle, about the knuckle line (Z), toward the palm (-X)
      S.makeRotationZ(-a1); S.setPosition(0.012, -0.05, fg.z);
      M.makeTranslation(0, -fg.l1 / 2, 0); P.multiplyMatrices(S, M); box(h, i++, P, 0.03, fg.l1, fg.w);
      M.makeTranslation(-0.0165, -fg.l1 / 2, 0); P.multiplyMatrices(S, M); box(h, i++, P, 0.005, fg.l1 * 0.78, fg.w - 0.004);
      // segment 2 hinges at the end of segment 1
      M.makeRotationZ(-a2); M.setPosition(0, -fg.l1, 0); S.multiply(M);
      M.makeTranslation(0, -fg.l2 / 2, 0); P.multiplyMatrices(S, M); box(h, i++, P, 0.027, fg.l2, fg.w - 0.001);
      M.makeTranslation(0.0135, -fg.l2 + 0.008, 0); P.multiplyMatrices(S, M); box(h, i++, P, 0.004, 0.014, fg.w - 0.006); // nail
    }
    // thumb: two segments that swing from pointing forward-out to lying across the palm
    const ct = h.curl.thumb;
    d1.copy(THUMB_OPEN).lerp(THUMB_SHUT, ct * 0.85).normalize(); d2.copy(THUMB_OPEN).lerp(THUMB_SHUT, Math.min(1, ct * 1.2 + 0.1)).normalize();
    q1.setFromUnitVectors(NEG_Y, d1); S.makeRotationFromQuaternion(q1); S.setPosition(THUMB_ROOT);
    M.makeTranslation(0, -0.019, 0); P.multiplyMatrices(S, M); box(h, i++, P, 0.027, 0.038, 0.025);
    M.makeTranslation(-0.0145, -0.019, 0); P.multiplyMatrices(S, M); box(h, i++, P, 0.004, 0.03, 0.019);
    T.copy(d1).multiplyScalar(0.038).add(THUMB_ROOT); q2.setFromUnitVectors(NEG_Y, d2); S.makeRotationFromQuaternion(q2); S.setPosition(T);
    M.makeTranslation(0, -0.016, 0); P.multiplyMatrices(S, M); box(h, i++, P, 0.024, 0.032, 0.023);
    M.makeTranslation(0.0125, -0.024, 0); P.multiplyMatrices(S, M); box(h, i++, P, 0.004, 0.013, 0.016);
    // furry cuff at the wrist and a forearm stub that leans toward the shoulder
    boxAt(h, i++, 0.012, 0.066, 0, 0.056, 0.036, 0.104);
    forearm(h, i++);
  }
  // The forearm is built in world space: from the wrist toward a point between the hand's own +Y and the shoulder.
  function forearm(h, idx) {
    const e = h.root.matrix.elements;
    wr.set(0.012 * h.s, 0.07, 0).applyMatrix4(h.root.matrix);
    ay.set(e[4], e[5], e[6]); // hand +Y (toward the wrist)
    sh.set(h.s * 0.17, -0.28, 0.06).applyQuaternion(loco.headRotation).add(loco.head).sub(wr);
    const l = sh.length(); if (l > 1e-4) sh.multiplyScalar(1 / l); else sh.copy(down).negate();
    d1.copy(ay).multiplyScalar(0.5).addScaledVector(sh, 0.5); if (d1.lengthSq() < 1e-6) d1.copy(ay); d1.normalize();
    ax.set(e[0], e[1], e[2]).addScaledVector(d1, -d1.dot(ax.set(e[0], e[1], e[2]))); if (ax.lengthSq() < 1e-6) ax.crossVectors(d1, Zax); ax.normalize();
    az.crossVectors(ax, d1);
    const len = 0.17; T.copy(wr).addScaledVector(d1, len / 2);
    M.makeBasis(ax, d1, az); M.scale(sc.set(0.07, len, 0.082)); M.setPosition(T); mesh.setMatrixAt(idx, M);
  }

  return {
    mesh,
    update(dt) {
      if (input && input.setSwimming) input.setSwimming(!!loco.inWater);
      side(L, loco, input && input.left, dt); side(R, loco, input && input.right, dt);
      mesh.instanceMatrix.needsUpdate = true; mesh.visible = visible;
    },
    anchor(s) { return s === 'left' ? L.anchor : R.anchor; },
    tip(s, out = new THREE.Vector3()) { const h = s === 'left' ? L : R; return out.set(KNUCKLES.x * h.s, KNUCKLES.y, KNUCKLES.z).applyMatrix4(h.root.matrix); },
    hold(s, amount) { (s === 'left' ? L : R).hold = Math.max(0, Math.min(1, +amount || 0)); },
    setVisible(b) { visible = !!b; mesh.visible = visible; L.root.visible = R.root.visible = visible; },
  };
}

// In place: S * m * S with S = diag(-1, 1, 1) (the left hand is the right hand seen in a mirror across its X).
function mirror(m) { const e = m.elements; e[1] = -e[1]; e[2] = -e[2]; e[4] = -e[4]; e[8] = -e[8]; e[12] = -e[12]; }
