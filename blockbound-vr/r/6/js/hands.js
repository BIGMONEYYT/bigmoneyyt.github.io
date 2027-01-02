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
//   hands.curl(side)          -> { index, grip, thumb } the drawn finger curls (smoothed, hold included), read only
//   hands.dispose()           take it out of the scene and free what it owns (update 3: other players come and go)
//
// Update 4: colour and body.
//   createHands({ scene, loco, input, body, colour })
//     body    optional body.js createBody() result: the arms start at body.shoulders() and bend "down and out" in the
//             body's frame, so they stay attached when you lean or lie down. Call body.update() before hands.update().
//             Without it the shoulders are estimated from the head as before.
//     colour  '#rrggbb' (default DEFAULT_COLOUR). All the model's colours are shades of it.
//   hands.setColour(hex)      tints both hands and arms (the player's grey hand file becomes that colour; pads and
//                             fingertip ends a little darker; the built-in paw keeps a lighter palm, dark nails)
//   Each createHands() has its own material now (other players each have their colour); the geometry stays shared.
//
// Update 3: other players (remote.js) use the same model. createHands({ scene, loco, input, remote: true }) with a
// loco-shaped object ({ scale, head, headRotation, rotation, left/right: { last, rotation } }) and an input-shaped one
// ({ left/right: { fingers } }) filled from their received pose. Remote hands share one geometry and one material, and
// have no near-the-eyes cut (that is only for looking at your own arms).
//
// Update 3b: the player's OWN hand model (assets/player_hand.glb, three fingers, grey matte) is the hand for you and for
// every other player; the built-in paw above stays only as the fallback when that file can't be read. See "the
// player's own hand" below for how it is rigged. Same API, same controller tracking, same arms.
//   await loadHandModel()     once, before the first createHands() (main's boot): fetches ../assets/player_hand.glb
//                             (8 s timeout), parses and rigs it. Never throws: true = the player's hand is in use,
//                             false = the built-in hand (handModelInfo().error says why). In node pass a file: URL or
//                             the file's bytes. Option { armColour: 'match' } draws the arms in the hand's grey
//                             instead of the warm fur.
//   handModelInfo()           -> { source: 'player' | 'builtin', ... }
//   hands.model               'player' | 'builtin' (which one this createHands() got)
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

// Update 4: every colour of the hands and arms is a SHADE (a grey multiplier) of the player's own colour
// (hands.setColour, material colour), so one colour tints hands and arms together and the shapes still read:
// a lighter palm, dark nails and crease stripes, a little variation in the fur.
export const DEFAULT_COLOUR = '#7a4a2a';
const shade = (k) => new THREE.Color(k, k, k);
const COL = {
  palm: shade(1.5), back: shade(1.18), nail: shade(0.28), crease: shade(0.5),
  furA: shade(0.9), furB: shade(1.0), furC: shade(0.8),
};
// the player's own hand file: its parts in these shades (the file is one grey; it becomes the player's colour)
const GLB_SHADE = { hand: 1.0, pad: 0.84, join: 0.9, end: 0.82, wrist: 0.95 };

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

// ================================================================ the player's own hand (update 3b)
// The player sent their own three-finger hand, assets/player_hand.glb (a trimesh export: 18 parts, one grey matte
// material 'FanGame_Matte_Customizable', no textures, no skin). It is used as it is: only scaled, turned and moved.
// It is read by the tiny GLB reader below (no GLTFLoader is vendored) and rigged here, one bone per rigid part:
//   Palm_LowPoly, the three Palm_Finger_Pad knuckle balls and the Wrist_Palm_Join ball -> the hand
//   Finger_*_Base                                   -> that finger's first bone (it hinges in its pad ball)
//   Finger_*_Knuckle, _Tip, _End                    -> that finger's second bone (it hinges in its Knuckle ball)
//   Wrist                                           -> a cuff bone that follows the forearm, hinged in the Wrist_Palm_Join
//                                                      ball, so the arm flows straight out of it and the hand bends there
// and the furry arm (ours, as before) grows out of the Wrist piece's open end with the same eight-sided outline.
// File frame: fingers +Y, across the fingers X, palm in the XY plane. Hand frame (below): file +Y -> -Y (fingers out of
// the fist, away from the wrist, as before), file +X -> +Z (so Finger_Left is on the thumb side and follows the trigger;
// Finger_Middle and Finger_Right follow the grip), file +Z -> +X. Its palm is as wide as the built-in paw (times
// loco.scale) and its closed fist sits where the built-in one does, so anchor() and tip() mean what they did.
// The file holds one symmetric hand: the right hand uses it, the left hand is its mirror image (winding flipped).
export const PLAYER_HAND_URL = new URL('../assets/player_hand.glb', import.meta.url);
const PALM_WIDTH = 0.112 * HAND_SIZE;   // metres at size 1: the built-in paw's width
const CURL = [1.5, 1.62];              // full curl: first and second finger joint (radians)
const CURL_DEAD = 0.14;                // finger input at or below this (resting on the controller: 0.08..0.12) = straight fingers
const GLB_LF = 0.28, GLB_LU = 0.28;    // wrist ball to elbow, elbow to shoulder (metres at size 1, stretched to reach)
const ARM_FUR = [COL.furA, COL.furB, COL.furC];

// GLB 2.0 reader: JSON + BIN chunks, node transforms, triangle primitives. data: ArrayBuffer | Uint8Array | Buffer.
// -> { parts: [{ name, mesh, position (Float32Array, xyz, node transform applied), normal (same, or null),
//               index (Uint32Array), color [r, g, b] linear, material }], materials: [names], generator }
export function parseGLB(data) {
  const u8 = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
  if (dv.getUint32(4, true) !== 2) throw new Error('GLB version ' + dv.getUint32(4, true));
  let json = null, bin = null;
  for (let off = 12; off + 8 <= u8.byteLength;) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), body = u8.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body)); else if (type === 0x004e4942 && !bin) bin = body;
    off += 8 + len + ((4 - (len % 4)) % 4);
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  const bdv = bin ? new DataView(bin.buffer, bin.byteOffset, bin.byteLength) : null;
  const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const GET = { 5126: [4, (o) => bdv.getFloat32(o, true)], 5125: [4, (o) => bdv.getUint32(o, true)], 5123: [2, (o) => bdv.getUint16(o, true)],
    5121: [1, (o) => bdv.getUint8(o)], 5122: [2, (o) => bdv.getInt16(o, true)], 5120: [1, (o) => bdv.getInt8(o)] };
  const read = (i, Out) => {
    const a = json.accessors[i], n = SIZE[a.type], g = GET[a.componentType]; if (!a || !n || !g) throw new Error('bad accessor ' + i);
    const out = new Out(a.count * n); if (a.bufferView == null) return out; // all zeros (no sparse support needed here)
    const v = json.bufferViews[a.bufferView]; if (!bdv || (v.buffer || 0) !== 0) throw new Error('accessor ' + i + ' is not in the GLB');
    const stride = v.byteStride || n * g[0], base = (v.byteOffset || 0) + (a.byteOffset || 0);
    if (base + (a.count - 1) * stride + n * g[0] > bin.byteLength) throw new Error('accessor ' + i + ' runs past the buffer');
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = g[1](base + k * stride + c * g[0]);
    return out;
  };
  const parts = [], m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3();
  const visit = (ni, parent) => {
    const node = json.nodes[ni], local = new THREE.Matrix4();
    if (node.matrix) local.fromArray(node.matrix);
    else local.compose(new THREE.Vector3().fromArray(node.translation || [0, 0, 0]), new THREE.Quaternion().fromArray(node.rotation || [0, 0, 0, 1]), new THREE.Vector3().fromArray(node.scale || [1, 1, 1]));
    const world = parent.clone().multiply(local);
    if (node.mesh != null) {
      const mesh = json.meshes[node.mesh]; nm.getNormalMatrix(world);
      mesh.primitives.forEach((p, pi) => {
        if ((p.mode ?? 4) !== 4 || p.attributes.POSITION == null) return; // triangles only
        const pos = read(p.attributes.POSITION, Float32Array), nor = p.attributes.NORMAL != null ? read(p.attributes.NORMAL, Float32Array) : null;
        const idx = p.indices != null ? read(p.indices, Uint32Array) : Uint32Array.from({ length: pos.length / 3 }, (_, k) => k);
        for (let k = 0; k < pos.length; k += 3) { v.fromArray(pos, k).applyMatrix4(world); v.toArray(pos, k); if (nor) { v.fromArray(nor, k).applyMatrix3(nm).normalize(); v.toArray(nor, k); } }
        if (world.determinant() < 0) for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
        const mat = json.materials && p.material != null ? json.materials[p.material] : null, f = mat?.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1];
        parts.push({ name: node.name || mesh.name || 'part' + parts.length, mesh: mesh.name || '', prim: pi, position: pos, normal: nor, index: idx, color: [f[0], f[1], f[2]], material: mat?.name || '' });
      });
    }
    for (const c of node.children || []) visit(c, world);
  };
  const sc = json.scenes ? json.scenes[json.scene || 0] : null, roots = sc ? sc.nodes : (json.nodes || []).map((_, i) => i);
  for (const r of roots || []) visit(r, m);
  return { parts, materials: (json.materials || []).map((x) => x.name || ''), generator: json.asset?.generator || '' };
}

// Rigs the player's hand (parseGLB output) and grows the arm. -> the same shape as buildHandModel(), plus rig: 'glb',
// bones (layout), per (bones a side), fist / knuckles / wrist (hand frame, metres at size 1, right hand), cuffOff,
// foreLen, upperLen, scale (file units -> metres), parts (name -> role), fingers. Pure (no WebGL): node tests use it.
// armColour: 'fur' (default: the warm dark fur arm, as before) or 'match' (the arm in the hand's own colour).
export function buildGlbHandModel(glb, { armColour = 'fur' } = {}) {
  const parts = glb.parts.filter((p) => p.position.length >= 9 && p.index.length >= 3);
  if (!parts.length) throw new Error('the hand file has no triangles');
  const box = (list) => { const b = new THREE.Box3(), v = new THREE.Vector3(); for (const p of list) for (let k = 0; k < p.position.length; k += 3) b.expandByPoint(v.fromArray(p.position, k)); return b; };
  const centre = (b) => b.getCenter(new THREE.Vector3());
  // --- sort the parts
  const fmap = new Map(), pads = [], role = new Map(); let wristPart = null, join = null; const handParts = [];
  for (const p of parts) {
    const f = /finger[\s_-]*([a-z0-9]+)[\s_-]*(base|knuckle|tip|end)/i.exec(p.name);
    if (f) { const key = f[1].toLowerCase(); if (!fmap.has(key)) fmap.set(key, { key, name: f[1], base: [], knuckle: [], tip: [], end: [] }); fmap.get(key)[f[2].toLowerCase()].push(p); continue; }
    if (/pad/i.test(p.name)) pads.push(p);
    else if (/join/i.test(p.name) && /wrist/i.test(p.name)) join = join || p;
    else if (/wrist/i.test(p.name) && !wristPart) { wristPart = p; continue; }
    handParts.push(p);
  }
  const palmParts = handParts.filter((p) => /palm/i.test(p.name) && !/pad|join/i.test(p.name));
  const palmBox = box(palmParts.length ? palmParts : parts), all = box(parts);
  const K = PALM_WIDTH / Math.max(1e-6, palmBox.max.x - palmBox.min.x);
  // fingers, from the thumb side (file -X) across; each: first joint in its pad ball, second in its Knuckle ball
  const fingers = [...fmap.values()].map((F) => {
    const segs = [...F.base, ...F.knuckle, ...F.tip, ...F.end], fb = box(F.base.length ? F.base : segs), fc = centre(fb);
    let pad = null, best = Infinity; for (const p of pads) { const c = centre(box([p])), d = Math.abs(c.x - fc.x); if (d < best && d < (fb.max.x - fb.min.x)) { best = d; pad = c; } }
    const root = pad ? pad.clone() : new THREE.Vector3(fc.x, fb.min.y, fc.z);
    const joint = F.knuckle.length ? centre(box(F.knuckle)) : new THREE.Vector3(fc.x, fb.max.y, fc.z);
    return { ...F, cx: fc.x, root, joint, reach: box(segs).max.y };
  }).sort((a, b) => a.cx - b.cx);
  const pivot = join ? centre(box([join])) : wristPart ? (() => { const b = box([wristPart]); return new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2); })() : new THREE.Vector3(centre(palmBox).x, palmBox.min.y, centre(palmBox).z);
  // --- file -> hand frame: x = Tx + K z, y = Ty - K y, z = Tz + K x (a proper rotation: winding kept)
  const T = new THREE.Vector3(), pc = centre(palmBox);
  const rootY = fingers.length ? fingers.reduce((s, f) => s + f.root.y, 0) / fingers.length : palmBox.max.y;
  T.set(FINGER_X * HAND_SIZE - K * pc.z, KNUCKLE_Y * HAND_SIZE + K * rootY, -K * pc.x);
  const toHand = (x, y, z, out = new THREE.Vector3()) => out.set(T.x + K * z, T.y - K * y, T.z + K * x);
  // bones: hand, two per finger, cuff (the Wrist piece), forearm, upper arm
  const nf = fingers.length, BN = { hand: 0, fingers: fingers.map((_, n) => [1 + 2 * n, 2 + 2 * n]), cuff: 1 + 2 * nf, fore: 2 + 2 * nf, upper: 3 + 2 * nf, per: 4 + 2 * nf };
  // the closed fist (both joints at full curl), in the hand frame: where a handle goes through, and its front
  // a point of finger F (hand frame, straight) with the finger curled c: a second-bone point turns about the knuckle
  // ball first, then the whole finger about its pad ball (toward the palm, -X)
  const rotZ = (q, o, a) => { const dx = q.x - o.x, dy = q.y - o.y, ca = Math.cos(a), sa = Math.sin(a); q.x = o.x + dx * ca + dy * sa; q.y = o.y - dx * sa + dy * ca; return q; };
  const rootOf = (F) => toHand(F.root.x, F.root.y, F.root.z), jointOf = (F) => toHand(F.joint.x, F.joint.y, F.joint.z);
  const bendAt = (F, q, second, c) => { if (second) rotZ(q, jointOf(F), c * CURL[1]); return rotZ(q, rootOf(F), c * CURL[0]); };
  const fistPts = [], tipPts = [];
  const curlPart = (F, p, second, into) => { for (let k = 0; k < p.position.length; k += 3) into.push(bendAt(F, toHand(p.position[k], p.position[k + 1], p.position[k + 2]), second, 1)); };
  for (const F of fingers) {
    for (const p of F.base) curlPart(F, p, false, fistPts);
    for (const p of F.knuckle) curlPart(F, p, true, fistPts);
    for (const p of [...F.tip, ...F.end]) curlPart(F, p, true, tipPts);
  }
  // the handle goes between the palm's inside face and the folded-back finger tips, halfway up them
  const palmFace = toHand(0, 0, palmBox.min.z).x, tb = new THREE.Box3().setFromPoints(tipPts.length ? tipPts : fistPts);
  const fist = new THREE.Vector3((palmFace + tb.max.x) / 2, (tb.min.y + tb.max.y) / 2, 0);
  // line the fist up with the built-in one (so held items, pokes and punches sit where they did)
  const want = FIST.clone().multiplyScalar(HAND_SIZE), shift = new THREE.Vector3(want.x - fist.x, want.y - fist.y, 0);
  T.add(shift); fist.add(shift); for (const q of fistPts) q.add(shift); for (const q of tipPts) q.add(shift);
  // tip(): the front of the closed fist (the way the knuckles punch, hand -Y), across the middle of that front
  const curled = [...fistPts, ...tipPts], front = Math.min(...curled.map((q) => q.y)), near = curled.filter((q) => q.y < front + 0.015);
  const knuckles = new THREE.Vector3((Math.min(...near.map((q) => q.x)) + Math.max(...near.map((q) => q.x))) / 2, front, 0);
  const wrist = toHand(pivot.x, pivot.y, pivot.z);

  // --- triangles
  const tris = [], handCol = new THREE.Color(), v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), vn = new THREE.Vector3();
  const one = (b) => [[b, 1]];
  const addPart = (p, bone, what) => {
    role.set(p.name, what); handCol.setRGB(p.color[0], p.color[1], p.color[2]);
    const k = /pad/i.test(p.name) ? GLB_SHADE.pad : /join/i.test(p.name) ? GLB_SHADE.join : /_end\b|end$/i.test(p.name) ? GLB_SHADE.end : p === wristPart ? GLB_SHADE.wrist : GLB_SHADE.hand;
    const c = shade(k);
    const P = p.position, N = p.normal, I = p.index, pcen = centre(box([p]));
    for (let t = 0; t + 2 < I.length; t += 3) {
      let a = I[t], b = I[t + 1], d = I[t + 2];
      v0.fromArray(P, a * 3); v1.fromArray(P, b * 3); v2.fromArray(P, d * 3);
      n.crossVectors(e1.subVectors(v1, v0), e2.subVectors(v2, v0)); if (n.lengthSq() < 1e-14) continue;
      if (N) vn.fromArray(N, a * 3).add(e1.fromArray(N, b * 3)).add(e2.fromArray(N, d * 3)); else vn.copy(v0).add(v1).add(v2).multiplyScalar(1 / 3).sub(pcen);
      if (n.dot(vn) < 0) { const s = b; b = d; d = s; } // wind it the way the file's normals face (outward)
      tris.push({ p: [a, b, d].map((k) => toHand(P[k * 3], P[k * 3 + 1], P[k * 3 + 2])), w: [one(bone), one(bone), one(bone)], color: c, mask: 0 });
    }
  };
  for (const p of handParts) addPart(p, BN.hand, /pad/i.test(p.name) ? 'pad' : p === join ? 'wrist ball' : 'hand');
  for (const p of pads) if (!handParts.includes(p)) addPart(p, BN.hand, 'pad');
  fingers.forEach((F, i) => {
    const label = i === 0 ? 'index (trigger)' : 'grip finger';
    for (const p of F.base) addPart(p, BN.fingers[i][0], label + ', first bone');
    for (const p of [...F.knuckle, ...F.tip, ...F.end]) addPart(p, BN.fingers[i][1], label + ', second bone');
  });
  // the Wrist piece, on the cuff bone; the arm starts at its open end with the same outline
  let ring = null, ringC = wrist.clone();
  if (wristPart) {
    addPart(wristPart, BN.cuff, 'wrist (follows the forearm)');
    const wb = box([wristPart]), P = wristPart.position, pts = [];
    for (let k = 0; k < P.length; k += 3) if (Math.abs(P[k + 1] - wb.min.y) < 1e-4 * Math.max(1, all.max.y - all.min.y)) pts.push(toHand(P[k], P[k + 1], P[k + 2]));
    if (pts.length >= 3) { ringC = pts.reduce((s, q) => s.add(q), new THREE.Vector3()).multiplyScalar(1 / pts.length); ring = pts.map((q) => q.sub(ringC)).sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x)); }
  }
  if (!ring) { ring = Array.from({ length: 8 }, (_, k) => new THREE.Vector3(Math.cos(k * Math.PI / 4) * 0.033, 0, Math.sin(k * Math.PI / 4) * 0.033)); }
  const cuffOff = ringC.clone().sub(wrist), Lt = Math.max(0.08, GLB_LF - cuffOff.y);
  // forearm + elbow + upper arm: [y from the wrist piece's end, size (x its outline), weights, mask]
  const blend = (a, b, t) => (t <= 0 ? one(a) : t >= 1 ? one(b) : [[a, 1 - t], [b, t]]);
  const R = [
    [0, 1.0, one(BN.fore), 0], [0.018, 1.06, one(BN.fore), 0], [0.06, 1.22, one(BN.fore), 1], [0.11, 1.36, one(BN.fore), 1], [Lt - 0.05, 1.38, one(BN.fore), 1],
    [Lt - 0.018, 1.33, blend(BN.fore, BN.upper, 0.25), 1], [Lt + 0.006, 1.36, blend(BN.fore, BN.upper, 0.55), 1], [Lt + 0.03, 1.4, blend(BN.fore, BN.upper, 0.85), 1],
    [Lt + 0.09, 1.45, one(BN.upper), 1], [Lt + 0.16, 1.52, one(BN.upper), 1], [Lt + GLB_LU - 0.04, 1.62, one(BN.upper), 1], [Lt + GLB_LU, 1.5, one(BN.upper), 1],
  ];
  const furCol = (i, k) => armColour === 'match' ? shade(0.92 + 0.08 * hash(i * 13 + k * 29)) : ARM_FUR[Math.floor(hash(i * 13 + k * 29 + 7) * 3)].clone().multiplyScalar(0.93 + 0.14 * hash(i * 31 + k * 5));
  const rp = R.map(([y, f]) => ring.map((q) => new THREE.Vector3(ringC.x + q.x * f, ringC.y + y, ringC.z + q.z * f)));
  const emit = (p, w, inside, color, mask) => { e1.subVectors(p[1], p[0]); e2.subVectors(p[2], p[0]); n.crossVectors(e1, e2); const cen = p[0].clone().add(p[1]).add(p[2]).multiplyScalar(1 / 3); if (n.dot(cen.sub(inside)) < 0) { p = [p[0], p[2], p[1]]; w = [w[0], w[2], w[1]]; } tris.push({ p, w, color, mask }); };
  const ns = ring.length;
  for (let i = 0; i + 1 < R.length; i++) for (let k = 0; k < ns; k++) {
    const k2 = (k + 1) % ns, mid = new THREE.Vector3(ringC.x, ringC.y + (R[i][0] + R[i + 1][0]) / 2, ringC.z), col = furCol(i, k), mask = Math.max(R[i][3], R[i + 1][3]);
    emit([rp[i][k], rp[i][k2], rp[i + 1][k2]], [R[i][2], R[i][2], R[i + 1][2]], mid, col, mask);
    emit([rp[i][k], rp[i + 1][k2], rp[i + 1][k]], [R[i][2], R[i + 1][2], R[i + 1][2]], mid, col, mask);
  }
  { const last = R.length - 1, apex = new THREE.Vector3(ringC.x, ringC.y + Lt + GLB_LU + 0.045, ringC.z), inside = new THREE.Vector3(ringC.x, ringC.y + Lt + GLB_LU - 0.02, ringC.z);
    for (let k = 0; k < ns; k++) emit([rp[last][k], rp[last][(k + 1) % ns], apex], [R[last][2], R[last][2], R[last][2]], inside, furCol(last + 1, k), 1); }

  // bind matrices (right side), then both sides (the left is the mirror image, as for the built-in hand)
  const bindR = Array.from({ length: BN.per }, () => new THREE.Matrix4());
  fingers.forEach((F, i) => { bindR[BN.fingers[i][0]].makeTranslation(toHand(F.root.x, F.root.y, F.root.z)); bindR[BN.fingers[i][1]].makeTranslation(toHand(F.joint.x, F.joint.y, F.joint.z)); });
  bindR[BN.cuff].makeTranslation(wrist); bindR[BN.fore].makeTranslation(ringC); bindR[BN.upper].makeTranslation(ringC.x, ringC.y + Lt, ringC.z);
  const out = mirrorSides(tris, bindR, BN.per);
  return Object.assign(out, { rig: 'glb', bones: BN, per: BN.per, fist, knuckles, wrist, cuffOff, foreLen: Lt, upperLen: GLB_LU, scale: K, offset: T.clone(), parts: role,
    fingers: fingers.map((F, i) => ({ name: F.name, follows: i === 0 ? 'trigger' : 'grip', root: toHand(F.root.x, F.root.y, F.root.z), joint: toHand(F.joint.x, F.joint.y, F.joint.z), bones: BN.fingers[i] })),
    colour: handCol.clone(), armColour, generator: glb.generator });
}

// Triangles {p:[Vector3 x3], w:[[[bone, weight]..] x3], color, mask} + right-side bind matrices -> both sides' arrays.
function mirrorSides(tris, bindR, per) {
  const pos = [], col = [], si = [], sw = [], arm = [], binds = [], MIR = new THREE.Matrix4().makeScale(-1, 1, 1);
  for (let side = 0; side < 2; side++) {
    const s = side ? -1 : 1, off = side * per, order = s < 0 ? [0, 2, 1] : [0, 1, 2];
    for (const t of tris) for (const q of order) {
      pos.push(t.p[q].x * s, t.p[q].y, t.p[q].z); col.push(t.color.r, t.color.g, t.color.b); arm.push(t.mask);
      const w = t.w[q]; for (let k = 0; k < 4; k++) { si.push(w[k] ? w[k][0] + off : 0); sw.push(w[k] ? w[k][1] : 0); }
    }
    for (let b = 0; b < per; b++) binds.push(s > 0 ? bindR[b].clone() : MIR.clone().multiply(bindR[b]).multiply(MIR));
  }
  return { position: new Float32Array(pos), color: new Float32Array(col), skinIndex: new Uint16Array(si), skinWeight: new Float32Array(sw), armMask: new Float32Array(arm), binds, triangles: pos.length / 9 };
}

// The built-in hand as a model description (the fallback when the player's file can't be read).
function builtinModel() {
  return Object.assign(buildHandModel(), { rig: 'builtin', bones: BONES, per: BONES.per, fist: FIST.clone().multiplyScalar(HAND_SIZE), knuckles: KNUCKLES.clone().multiplyScalar(HAND_SIZE),
    wrist: new THREE.Vector3(WRIST[0], WRIST[1], WRIST[2]).multiplyScalar(HAND_SIZE), cuffOff: new THREE.Vector3(), foreLen: LF, upperLen: LU, parts: new Map() });
}

// The model in use: the player's hand once loadHandModel() has read it, else the built-in one.
let playerModel = null, loadErr = null;
// Reads the player's hand file and makes it the model for every createHands() after this (yours and other players').
// src: a URL (default assets/player_hand.glb next to js/) or the file's bytes. Never throws: -> true when the player's
// hand is in use, false when it could not be read (the built-in hand is used then, and handModelInfo().error says why).
// Main awaits it once before the first createHands().
export async function loadHandModel(src = PLAYER_HAND_URL, { timeoutMs = 8000, armColour } = {}) {
  try {
    let bytes = src;
    if (!(src instanceof ArrayBuffer || ArrayBuffer.isView(src))) {
      const url = new URL(String(src), import.meta.url);
      if (url.protocol === 'file:') { const fs = await import('node:fs/promises'); bytes = await fs.readFile(url); } // node tests
      else {
        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, timer = ctl && setTimeout(() => ctl.abort(), timeoutMs);
        try { const r = await fetch(url, ctl ? { signal: ctl.signal } : undefined); if (!r.ok) throw new Error('HTTP ' + r.status); bytes = await r.arrayBuffer(); } finally { if (timer) clearTimeout(timer); }
      }
    }
    setHandModel(buildGlbHandModel(parseGLB(bytes), { armColour }));
    return true;
  } catch (e) {
    loadErr = String(e && e.message || e);
    if (typeof console !== 'undefined') console.warn('hands: the player hand model could not be read, using the built-in hand:', loadErr);
    return false;
  }
}
// Use this model description (buildGlbHandModel output) from now on, or null for the built-in hand. Tests use it.
export function setHandModel(model) { playerModel = model || null; shared = null; if (model) loadErr = null; }
export function handModelInfo() { const m = playerModel; return m ? { source: 'player', triangles: m.triangles, bones: m.per * 2, scale: m.scale, fingers: m.fingers.map((f) => f.name + ' -> ' + f.follows) } : { source: 'builtin', error: loadErr }; }

// One geometry for every pair of hands (yours and the other players'); built on first use, never disposed (hands
// made before a model change keep theirs).
let shared = null;
export function handGeometry() {
  if (shared) return shared;
  const model = playerModel || builtinModel();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(model.position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(model.color, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(model.skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(model.skinWeight, 4));
  geo.setAttribute('armMask', new THREE.BufferAttribute(model.armMask, 1));
  geo.computeVertexNormals(); // non-indexed: flat facet normals
  geo.name = model.rig === 'glb' ? 'hands-player' : 'hands-builtin';
  shared = { geo, inverses: model.binds.map((m) => m.clone().invert()), model };
  return shared;
}
// The hands' material. hide = { centre, radius } uniforms: arm parts within radius of centre are not drawn.
function handMaterial(hide) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uHideC = hide.centre; sh.uniforms.uHideR = hide.radius;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float armMask;\nvarying float vArm;\nvarying vec3 vHideP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvArm = armMask;\nvHideP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uHideC;\nuniform float uHideR;\nvarying float vArm;\nvarying vec3 vHideP;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vArm > 0.5 && distance(vHideP, uHideC) < uHideR) discard;');
  };
  mat.customProgramCacheKey = () => 'blockbound-hands-2';
  return mat;
}
// '#rrggbb' / 'rrggbb' / '#rgb' -> '#rrggbb', else null
export function cleanHex(hex) {
  const t = String(hex ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(t)) return '#' + t.toLowerCase();
  if (/^[0-9a-f]{3}$/i.test(t)) return '#' + t.split('').map((c) => c + c).join('').toLowerCase();
  return null;
}

export function createHands({ scene, loco, input, remote = false, body = null, colour = DEFAULT_COLOUR }) {
  const { geo, inverses, model } = handGeometry();
  const glb = model.rig === 'glb', NB = model.per, BN = model.bones;
  // The arm is cut away near the eyes, so you never look into your own shoulder (not for other players: radius 0).
  const hide = { centre: { value: new THREE.Vector3(0, -1e6, 0) }, radius: { value: 0 } };
  // Each pair of hands has its own material (update 4: its own colour); the shader program is shared.
  const mat = handMaterial(hide);
  const setColour = (hex) => { const c = cleanHex(hex); if (c) mat.color.set(c); return !!c; };
  setColour(colour) || setColour(DEFAULT_COLOUR);
  // Bones are not in the scene: their world matrices are written here every frame.
  const bones = Array.from({ length: NB * 2 }, () => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
  const skeleton = new THREE.Skeleton(bones, inverses.map((m) => m.clone()));
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false; mesh.name = remote ? 'remote-hands' : 'hands';
  scene.add(mesh);

  const M = new THREE.Matrix4(), P = new THREE.Matrix4(), T = new THREE.Matrix4(), Q = new THREE.Quaternion(), tq = new THREE.Quaternion(), q1 = new THREE.Quaternion();
  const sc = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), v1 = new THREE.Vector3(), d1 = new THREE.Vector3(), d2 = new THREE.Vector3();
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0), NEG_Y = new THREE.Vector3(0, -1, 0);
  const u = new THREE.Vector3(), e = new THREE.Vector3(), o = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), W = new THREE.Vector3();
  const qOpen = new THREE.Quaternion().setFromUnitVectors(NEG_Y, THUMB_OPEN);
  let visible = true;

  const makeSide = (side) => {
    const s = side === 'left' ? -1 : 1, root = new THREE.Object3D(), anchor = new THREE.Object3D();
    root.name = 'hand-' + side; root.matrixAutoUpdate = false; anchor.name = 'anchor-' + side;
    anchor.position.set(model.fist.x * s, model.fist.y, model.fist.z);
    // +Y = -Z (thumb end), +Z = -Y (knuckles), +X = -X: the same matrix for both hands (it has no X-mixing terms)
    anchor.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -1, 0)));
    root.add(anchor); scene.add(root);
    return { side, s, root, anchor, hold: 0, curl: { index: 0.2, grip: 0.2, thumb: 0.2 }, off: side === 'left' ? NB : 0,
      reach: ARM.reach, shoulder: new THREE.Vector3(), wrist: new THREE.Vector3(), elbow: new THREE.Vector3(), straight: false, grace: 0,
      touch: { id: -1, x: 0, y: 0, z: 0 } };
  };
  const L = makeSide('left'), R = makeSide('right');

  // Bone world matrix from a pose given in the RIGHT hand frame (mirrored for the left), under the hand's root. The
  // built-in model is in size-1 model units (x HAND_SIZE); the player's is already in metres.
  const HS = new THREE.Matrix4().makeScale(HAND_SIZE, HAND_SIZE, HAND_SIZE);
  function handBone(h, i, local) { M.copy(local); if (h.s < 0) mirror(M); if (!glb) M.premultiply(HS); bones[h.off + i].matrixWorld.multiplyMatrices(h.root.matrix, M); }
  const straightOf = (c) => Math.max(0, (c - CURL_DEAD) / (1 - CURL_DEAD));

  function side(h, dt) {
    const hand = loco[h.side], S = loco.scale || 1, inp = input && input[h.side], f = inp && inp.fingers, k = Math.min(1, dt * 20);
    // curls: the trigger closes the index, the grip the other finger(s), the thumb follows A/B/stick touches
    const gi = f ? f.index : 0.2, gg = f ? f.grip : 0.2, gt = f ? f.thumb : 0.2;
    h.curl.index += (Math.max(gi, h.hold) - h.curl.index) * k; h.curl.grip += (Math.max(gg, h.hold) - h.curl.grip) * k; h.curl.thumb += (Math.max(gt, h.hold * 0.9) - h.curl.thumb) * k;
    // root: collided position, controller rotation, visual tune, the player's size
    Q.copy(hand.rotation).multiply(tuneQuat(h.side, tq));
    h.root.matrix.compose(hand.last, Q, sc.set(S, S, S)); h.root.matrixWorldNeedsUpdate = true; h.root.updateMatrixWorld(true);
    if (glb) {
      bones[h.off + BN.hand].matrixWorld.copy(h.root.matrix);
      // the player's fingers: straight out when open; both joints hinge about the knuckle line (Z) toward the palm (-X)
      model.fingers.forEach((F, n) => {
        const c = straightOf(n === 0 ? h.curl.index : h.curl.grip);
        P.makeTranslation(F.root.x, F.root.y, F.root.z).multiply(T.makeRotationZ(-c * CURL[0])); handBone(h, F.bones[0], P);
        P.multiply(T.makeTranslation(F.joint.x - F.root.x, F.joint.y - F.root.y, F.joint.z - F.root.z)).multiply(T.makeRotationZ(-c * CURL[1])); handBone(h, F.bones[1], P);
      });
    } else {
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
    }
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
    if (body && body.ready) {
      // update 4: the shoulder is on the body (which leans and lies down with you); "down and out" is the body's
      body.shoulders(h.side === 'left' ? h.shoulder : null, h.side === 'left' ? null : h.shoulder);
      fwd.copy(body.frame.fwd); right.copy(body.frame.right); down.copy(body.frame.up).negate();
    } else {
      fwd.set(0, 0, -1).applyQuaternion(loco.headRotation); fwd.y = 0;
      if (fwd.lengthSq() < 1e-4) { fwd.set(0, 0, -1).applyQuaternion(loco.rotation); fwd.y = 0; }
      fwd.normalize(); right.crossVectors(fwd, UP).normalize(); down.set(0, -1, 0);
      h.shoulder.copy(loco.head).addScaledVector(right, s * ARM.shoulder[0] * S).addScaledVector(UP, ARM.shoulder[1] * S).addScaledVector(fwd, -ARM.shoulder[2] * S);
    }
    h.wrist.set(model.wrist.x * s, model.wrist.y, model.wrist.z).applyMatrix4(h.root.matrix);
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
      o.copy(right).multiplyScalar(s); e.copy(down).addScaledVector(o, 0.9).addScaledVector(fwd, -0.25);
      e.addScaledVector(u, -e.dot(u));
      X.copy(o).addScaledVector(u, -o.dot(u)); const ol = X.length();
      if (ol > 1e-3) { X.multiplyScalar(1 / ol); const kk = e.dot(X); if (kk < 0) e.addScaledVector(X, -kk); }
      if (e.lengthSq() < 1e-8) { if (ol > 1e-3) e.copy(X); else e.copy(down).addScaledVector(u, -u.dot(down)); }
      e.normalize();
      h.elbow.copy(h.shoulder).addScaledVector(u, d / 2).addScaledVector(e, Math.sqrt(Math.max(0, half * half - d * d / 4)));
    }
    // forearm bone: origin at the wrist, +Y to the elbow (stretched to its length), +X the hand's own X (so the cuff and
    // the hand don't twist apart); upper arm: origin at the elbow, +Y to the shoulder, +X carried over from the forearm.
    // The player's hand: its Wrist piece rides on a cuff bone (the forearm's frame, not stretched) hinged in the wrist
    // ball, and the forearm starts at the Wrist piece's open end (cuffOff further along), so arm and wrist never part.
    const rm = h.root.matrix.elements;
    Y.subVectors(h.elbow, h.wrist); let lf = Y.length(); if (lf < 1e-6) { Y.set(rm[4], rm[5], rm[6]).normalize(); lf = 1e-6; } else Y.multiplyScalar(1 / lf);
    X.set(rm[0], rm[1], rm[2]).normalize(); X.addScaledVector(Y, -X.dot(Y));
    if (X.lengthSq() < 1e-6) { X.set(rm[8], rm[9], rm[10]).normalize(); X.addScaledVector(Y, -X.dot(Y)); }
    X.normalize(); Z.crossVectors(X, Y);
    if (glb) {
      const c = model.cuffOff;
      setBone(bones[h.off + BN.cuff].matrixWorld, h.wrist, X, Y, Z, S, S);
      W.copy(h.wrist).addScaledVector(X, c.x * s * S).addScaledVector(Y, c.y * S).addScaledVector(Z, c.z * S);
      setBone(bones[h.off + BN.fore].matrixWorld, W, X, Y, Z, S, Math.max(0.05 * S, W.distanceTo(h.elbow)) / model.foreLen);
    } else setBone(bones[h.off + BN.fore].matrixWorld, h.wrist, X, Y, Z, S, lf / model.foreLen);
    Y.subVectors(h.shoulder, h.elbow); let lu = Y.length(); if (lu < 1e-6) { lu = 1e-6; Y.copy(u).negate(); } else Y.multiplyScalar(1 / lu);
    X.addScaledVector(Y, -X.dot(Y)); if (X.lengthSq() < 1e-6) X.crossVectors(Y, fwd); X.normalize(); Z.crossVectors(X, Y);
    setBone(bones[h.off + BN.upper].matrixWorld, h.elbow, X, Y, Z, S, lu / model.upperLen);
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
    model: glb ? 'player' : 'builtin',
    update(dt) {
      if (!remote && input && input.setSwimming) input.setSwimming(!!loco.inWater);
      side(L, dt); side(R, dt);
      if (!remote) { hide.centre.value.copy(loco.head); hide.radius.value = ARM.hideNearEyes * (loco.scale || 1); }
      mesh.visible = visible;
    },
    anchor(s) { return s === 'left' ? L.anchor : R.anchor; },
    tip(s, out = new THREE.Vector3()) { const h = s === 'left' ? L : R; return out.set(model.knuckles.x * h.s, model.knuckles.y, model.knuckles.z).applyMatrix4(h.root.matrix); },
    touching(s) { const h = s === 'left' ? L : R; return h.grace > 0 && h.touch.id >= 0 ? h.touch : null; },
    arm(s) { const h = s === 'left' ? L : R; return { shoulder: h.shoulder, elbow: h.elbow, wrist: h.wrist, reach: h.reach * (loco.scale || 1), straight: h.straight }; },
    hold(s, amount) { (s === 'left' ? L : R).hold = Math.max(0, Math.min(1, +amount || 0)); },
    setVisible(b) { visible = !!b; mesh.visible = visible; L.root.visible = R.root.visible = visible; },
    setColour,                 // update 4: '#rrggbb' tints both hands and arms (the player's hand file too)
    get colour() { return mat.color; },
    body,
    curl(s) { return (s === 'left' ? L : R).curl; },
    dispose() { scene.remove(mesh); scene.remove(L.root); scene.remove(R.root); skeleton.dispose(); mat.dispose(); },
    _hide: hide, _bones: bones, _model: model,
  };
}
